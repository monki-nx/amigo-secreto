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
 *
 * - POST {"accion":"correo","nombre","token","correo","receptor","mascotas":[{"nombre","para"}]} -> { ok }
 *   Envía (desde la cuenta dueña del script) una copia del resumen final al correo indicado. El servicio no conoce
 *   el sorteo: el resumen lo manda la página de quien lo pide, y se valida que sean personas y mascotas reales.
 */

const DATOS_URL = 'https://monki-nx.github.io/amigo-secreto/datos.json';
const HOJA = 'Preferencias';
const MAX_TEXTO = 500;
const SITIO_URL = 'https://monki-nx.github.io/amigo-secreto/';
const MAX_CORREOS = 5; // por persona cada 6 horas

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
    if (cuerpo.accion === 'correo') return enviarCorreo_(cuerpo);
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

function escapar_(texto) {
  return String(texto).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function pistas_(clave) {
  const fila = buscarFila_(clave);
  return fila ? String(fila.valores[1] || '') : '';
}

/** Envía por correo el resumen final de una persona (su amigo secreto, sus perritos y las pistas de cada uno). */
function enviarCorreo_(cuerpo) {
  const nombre = String(cuerpo.nombre || '').normalize('NFC');
  const quien = buscarParticipante_(nombre);
  const token = String(cuerpo.token || '');
  if (!quien || !/^[0-9a-f]{64}$/.test(token) || sha256Hex_(token) !== quien.prefHash) {
    return responder_({ ok: false, error: 'No autorizado.' });
  }
  const correo = String(cuerpo.correo || '').trim();
  if (correo.length > 120 || !/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]{2,}$/.test(correo)) {
    return responder_({ ok: false, error: 'Ese correo no parece válido.' });
  }
  const receptor = String(cuerpo.receptor || '').normalize('NFC');
  if (!buscarParticipante_(receptor) || receptor === nombre) return responder_({ ok: false, error: 'Datos no válidos.' });
  const mascotas = [];
  for (const m of (Array.isArray(cuerpo.mascotas) ? cuerpo.mascotas : []).slice(0, 4)) {
    const propia = buscarMascota_(String(m.nombre || '').normalize('NFC'));
    const destino = buscarMascota_(String(m.para || '').normalize('NFC'));
    const nfcLista = function (l) { return (l || []).map(function (d) { return String(d).normalize('NFC'); }); };
    // La mascota tiene que ser de quien pide, y la de destino, de otro hogar.
    if (!propia || !destino || nfcLista(propia.duenos).indexOf(nombre) < 0 || nfcLista(destino.duenos).indexOf(nombre) >= 0) {
      return responder_({ ok: false, error: 'Datos no válidos.' });
    }
    mascotas.push({ nombre: String(propia.nombre), para: String(destino.nombre) });
  }

  const cache = CacheService.getScriptCache();
  const claveCuota = 'correo:' + nombre;
  const enviados = Number(cache.get(claveCuota) || 0);
  if (enviados >= MAX_CORREOS) {
    return responder_({ ok: false, error: 'Ya enviaste varios correos. Intenta de nuevo en unas horas.' });
  }

  const datos = datos_(false);
  const evento = datos.evento || {};
  const titulo = String(evento.titulo || 'Amigo secreto').replace(/\s*\n\s*/g, ' '); // en una línea
  const ASUNTO = 'Amigo secreto - Familia Ridal - Resumen';
  const filasEvento = [['Monto', evento.monto], ['Fecha', evento.fecha], ['Lugar', evento.lugar]]
    .filter(function (f) { return f[1]; });
  const bloquePistas = function (quienRecibe, texto) {
    return '<div style="background:#fffaf0;border:1px solid #eadfcd;border-radius:10px;padding:10px 12px;margin:6px 0 14px">' +
      '<b>Pistas de ' + escapar_(quienRecibe) + ':</b><br>' +
      (texto ? escapar_(texto).replace(/\n/g, '<br>') : '<i>Todavía no deja pistas.</i>') + '</div>';
  };
  let html = '<div style="font-family:Arial,sans-serif;max-width:520px;color:#2b2420">' +
    '<h2 style="margin:0 0 6px">' + escapar_(titulo) + '</h2>' +
    '<p style="color:#6f625a;margin:0 0 16px">Tu resumen, ' + escapar_(nombre) + '. 🤫 Guárdalo en secreto.</p>';
  if (filasEvento.length) {
    html += '<p style="margin:0 0 16px">' + filasEvento.map(function (f) {
      return escapar_(f[0]) + ': <b>' + escapar_(f[1]) + '</b>';
    }).join('<br>') + '</p>';
  }
  html += '<h3 style="margin:0 0 4px">🎁 Tu amigo secreto</h3>' +
    '<p style="margin:0">Le regalas a <b style="color:#c0392b">' + escapar_(receptor) + '</b></p>' +
    bloquePistas(receptor, pistas_(receptor));
  let texto = titulo + '\nTu resumen, ' + nombre + '. Guárdalo en secreto.\n\n' +
    filasEvento.map(function (f) { return f[0] + ': ' + f[1]; }).join('\n') +
    '\n\nTu amigo secreto: le regalas a ' + receptor + '\nPistas: ' + (pistas_(receptor) || '(todavía no deja pistas)');
  if (mascotas.length) {
    html += '<h3 style="margin:8px 0 4px">🐶 Tus perritos</h3>';
    texto += '\n\nTus perritos:';
    mascotas.forEach(function (m) {
      const p = pistas_('mascota:' + m.para);
      html += '<p style="margin:0">' + escapar_(m.nombre) + ' le regala a <b style="color:#c0392b">' +
        escapar_(m.para) + '</b></p>' + bloquePistas(m.para, p);
      texto += '\n- ' + m.nombre + ' le regala a ' + m.para + '. Pistas: ' + (p || '(todavía no deja pistas)');
    });
  }
  html += '<p style="color:#6f625a;font-size:13px;margin-top:18px">Las pistas pueden cambiar: revísalas en ' +
    '<a href="' + SITIO_URL + '">' + SITIO_URL + '</a> con tu RUT.</p></div>';
  texto += '\n\nLas pistas pueden cambiar: revísalas en ' + SITIO_URL + ' con tu RUT.';

  MailApp.sendEmail({ to: correo, subject: ASUNTO, htmlBody: html, body: texto, name: titulo });
  cache.put(claveCuota, String(enviados + 1), 21600);
  return responder_({ ok: true });
}

/** Ejecútalo una vez desde el editor para autorizar el permiso de enviar correos. */
function autorizarCorreo() {
  Logger.log('Correos que quedan hoy: ' + MailApp.getRemainingDailyQuota());
}

/** Ejecútalo una vez desde el editor para crear la hoja y autorizar los permisos. */
function prepararHoja() {
  hoja_();
  participantes_();
}
