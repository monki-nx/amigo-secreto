/**
 * Servicio de preferencias de regalo del amigo secreto (Google Apps Script, gratis).
 *
 * Va pegado en el editor de Apps Script de una Google Sheet (Extensiones > Apps Script) y se publica como
 * aplicación web. Guarda una fila por persona en la hoja "Preferencias": nombre | texto | actualizado.
 *
 * - GET  ?nombre=Maca                     -> { ok, texto }
 * - POST {"nombre","token","texto"}       -> { ok }   (texto plano con JSON)
 *
 * Para escribir, SHA-256(token) debe calzar con el prefHash de esa persona en datos.json (publicado en GitHub
 * Pages). El token solo se obtiene con el RUT de la persona. El servicio no conoce el sorteo.
 */

const DATOS_URL = 'https://monki-nx.github.io/amigo-secreto/datos.json';
const HOJA = 'Preferencias';
const MAX_TEXTO = 500;

function doGet(e) {
  try {
    const nombre = String((e && e.parameter && e.parameter.nombre) || '').normalize('NFC');
    if (!buscarParticipante_(nombre)) return responder_({ ok: false, error: 'Nombre desconocido.' });
    const fila = buscarFila_(nombre);
    return responder_({ ok: true, texto: fila ? String(fila.valores[1]) : '' });
  } catch (error) {
    return responder_({ ok: false, error: 'Error del servicio.' });
  }
}

function doPost(e) {
  const candado = LockService.getScriptLock();
  try {
    const cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const nombre = String(cuerpo.nombre || '').normalize('NFC');
    const token = String(cuerpo.token || '');
    const texto = String(cuerpo.texto || '').slice(0, MAX_TEXTO);

    const participante = buscarParticipante_(nombre);
    if (!participante) return responder_({ ok: false, error: 'Nombre desconocido.' });
    if (!/^[0-9a-f]{64}$/.test(token) || sha256Hex_(token) !== participante.prefHash) {
      return responder_({ ok: false, error: 'No autorizado.' });
    }

    candado.waitLock(10000);
    const hoja = hoja_();
    const fila = buscarFila_(nombre);
    const valores = [[nombre, texto, new Date()]];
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

/** Participantes de datos.json, con caché de 10 minutos. */
function participantes_() {
  const cache = CacheService.getScriptCache();
  let texto = cache.get('datos');
  if (!texto) {
    texto = UrlFetchApp.fetch(DATOS_URL, { muteHttpExceptions: false }).getContentText();
    cache.put('datos', texto, 600);
  }
  return JSON.parse(texto).participantes || [];
}

function buscarParticipante_(nombre) {
  if (!nombre) return null;
  return participantes_().find(function (p) { return String(p.nombre).normalize('NFC') === nombre; }) || null;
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
