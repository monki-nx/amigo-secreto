// Servidor solo para probar en local: sirve la página e imita el servicio de preferencias de Apps Script
// (mismas reglas: GET ?nombre= y POST con token), guardando en memoria. Lee los hashes de datos.ejemplo.json.
//
// Uso: node dev/servidor-prueba.js   y abre http://127.0.0.1:8765/?demo

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PUERTO = Number(process.env.PUERTO ?? 8765);
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const guardadas = new Map();

const responderJson = (res, objeto) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(objeto));
};

async function participante(nombre) {
  const datos = JSON.parse(await readFile(join(RAIZ, 'datos.ejemplo.json'), 'utf8'));
  return datos.participantes.find((p) => p.nombre === nombre);
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/preferencias') {
    if (req.method === 'GET') {
      const nombre = (url.searchParams.get('nombre') ?? '').normalize('NFC');
      if (!(await participante(nombre))) return responderJson(res, { ok: false, error: 'Nombre desconocido.' });
      return responderJson(res, { ok: true, texto: guardadas.get(nombre) ?? '' });
    }
    let cuerpo = '';
    for await (const trozo of req) cuerpo += trozo;
    const { nombre = '', token = '', texto = '' } = JSON.parse(cuerpo || '{}');
    const p = await participante(String(nombre).normalize('NFC'));
    if (!p) return responderJson(res, { ok: false, error: 'Nombre desconocido.' });
    if (createHash('sha256').update(String(token)).digest('hex') !== p.prefHash) {
      return responderJson(res, { ok: false, error: 'No autorizado.' });
    }
    guardadas.set(p.nombre, String(texto).slice(0, 500));
    return responderJson(res, { ok: true });
  }
  if (url.pathname === '/config.json') {
    return responderJson(res, { preferenciasUrl: '/api/preferencias' });
  }
  const ruta = normalize(join(RAIZ, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
  if (!ruta.startsWith(normalize(RAIZ)) || ruta.endsWith('.local.json')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const contenido = await readFile(ruta);
    res.writeHead(200, { 'Content-Type': TIPOS[extname(ruta)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(contenido);
  } catch {
    res.writeHead(404).end();
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Prueba en http://127.0.0.1:${PUERTO}/?demo`));
