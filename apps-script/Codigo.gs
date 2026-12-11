/**
 * Servicio de preferencias de regalo del amigo secreto (Google Apps Script, gratis).
 *
 * Va pegado en el editor de Apps Script de una Google Sheet (Extensiones > Apps Script) y se publica como
 * aplicación web. Guarda una fila por persona en la hoja "Preferencias": nombre | texto | actualizado.
 *
 * - GET  ?nombre=Maca                              -> { ok, texto }   (pistas de una persona)
 * - GET  ?mascota=Vicky                            -> { ok, texto }   (pistas de una mascota)
 * - POST {"nombre","token","texto"}                -> { ok }          (texto plano con JSON)
 * - POST {"mascota","autor","token","texto"}       -> { ok }          (autor = uno de los dueños)
 *
 * Para escribir, SHA-256(token) debe calzar con el prefHash de la persona (o del dueño que escribe) en datos.json
 * (publicado en GitHub Pages). El token solo se obtiene con el RUT. El servicio no conoce los sorteos.
 * Las pistas de mascotas se guardan con la clave "mascota:<nombre>".
 */

const DATOS_URL = 'https://monki-nx.github.io/amigo-secreto/datos.json';
const HOJA = 'Preferencias';
const MAX_TEXTO = 500;

function doGet(e) {
  try {
    const parametros = (e && e.parameter) || {};
    let clave;
    if (parametros.mascota) {
      const mascota = String(parametros.mascota).normalize('NFC');
      if (!buscarMascota_(mascota)) return responder_({ ok: false, error: 'Mascota desconocida.' });
      clave = 'mascota:' + mascota;
    } else {
      const nombre = String(parametros.nombre || '').normalize('NFC');
      if (!buscarParticipante_(nombre)) return responder_({ ok: false, error: 'Nombre desconocido.' });
      clave = nombre;
    }
    const fila = buscarFila_(clave);
    return responder_({ ok: true, texto: fila ? String(fila.valores[1]) : '' });
  } catch (error) {
    return responder_({ ok: false, error: 'Error del servicio.' });
  }
}

function doPost(e) {
  const candado = LockService.getScriptLock();
  try {
    const cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const token = String(cuerpo.token || '');
    const texto = String(cuerpo.texto || '').slice(0, MAX_TEXTO);

    let clave;
    let quienEscribe;
    if (cuerpo.mascota) {
      const mascota = buscarMascota_(String(cuerpo.mascota).normalize('NFC'));
      if (!mascota) return responder_({ ok: false, error: 'Mascota desconocida.' });
      const autor = String(cuerpo.autor || '').normalize('NFC');
      if ((mascota.duenos || []).map(function (d) { return String(d).normalize('NFC'); }).indexOf(autor) < 0) {
        return responder_({ ok: false, error: 'No autorizado.' });
      }
      quienEscribe = buscarParticipante_(autor);
      clave = 'mascota:' + String(mascota.nombre).normalize('NFC');
    } else {
      const nombre = String(cuerpo.nombre || '').normalize('NFC');
      quienEscribe = buscarParticipante_(nombre);
      if (!quienEscribe) return responder_({ ok: false, error: 'Nombre desconocido.' });
      clave = nombre;
    }
    if (!quienEscribe || !/^[0-9a-f]{64}$/.test(token) || sha256Hex_(token) !== quienEscribe.prefHash) {
      return responder_({ ok: false, error: 'No autorizado.' });
    }

    candado.waitLock(10000);
    const hoja = hoja_();
    const fila = buscarFila_(clave);
    const valores = [[clave, texto, new Date()]];
    if (fila) hoja.getRange(fila.numero, 1, 1, 3).setValues(valores);
    else hoja.appendRow(valores[0]);
    return responder_({ ok: true });
  } catch (error) {
    return responder_({ ok: false, error: 'Error del servicio.' });
  } finally {
    try { candado.releaseLock(); } catch (e) { /* no estaba tomado */ }
  }
}

function responder_(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

function hoja_() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(HOJA);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA);
    hoja.appendRow(['nombre', 'preferencias', 'actualizado']);
  }
  return hoja;
}

function buscarFila_(nombre) {
  const valores = hoja_().getDataRange().getValues();
  for (let i = 1; i < valores.length; i++) {
    if (String(valores[i][0]).normalize('NFC') === nombre) return { numero: i + 1, valores: valores[i] };
  }
  return null;
}

/** datos.json, con caché de 10 minutos. `fresco` lo vuelve a leer (por ejemplo, si apareció una mascota nueva). */
function datos_(fresco) {
  const cache = CacheService.getScriptCache();
  let texto = fresco ? null : cache.get('datos');
  if (!texto) {
    texto = UrlFetchApp.fetch(DATOS_URL + '?t=' + Date.now(), { muteHttpExceptions: false }).getContentText();
    cache.put('datos', texto, 600);
  }
  return JSON.parse(texto);
}

function participantes_() {
  return datos_(false).participantes || [];
}

/** Busca en datos.json; si no encuentra, lo relee sin caché una vez (por si se acaba de publicar). */
function buscarEn_(lista, nombre) {
  if (!nombre) return null;
  const igual = function (x) { return String(x.nombre).normalize('NFC') === nombre; };
  return (datos_(false)[lista] || []).find(igual) || (datos_(true)[lista] || []).find(igual) || null;
}

function buscarParticipante_(nombre) {
  return buscarEn_('participantes', nombre);
}

function buscarMascota_(nombre) {
  return buscarEn_('mascotas', nombre);
}

function sha256Hex_(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8)
    .map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); })
    .join('');
}

/** Ejecútalo una vez desde el editor para crear la hoja y autorizar los permisos. */
function prepararHoja() {
  hoja_();
  participantes_();
}
