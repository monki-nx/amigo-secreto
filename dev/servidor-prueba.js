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

async function leerDatos() {
  return JSON.parse(await readFile(join(RAIZ, 'datos.ejemplo.json'), 'utf8'));
}
async function participante(nombre) {
  return (await leerDatos()).participantes.find((p) => p.nombre === nombre);
}
async function mascota(nombre) {
  return ((await leerDatos()).mascotas ?? []).find((m) => m.nombre === nombre);
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/api/preferencias') {
    if (req.method === 'GET') {
      const m = url.searchParams.get('mascota');
      if (m) {
        if (!(await mascota(m.normalize('NFC')))) return responderJson(res, { ok: false, error: 'Mascota desconocida.' });
        return responderJson(res, { ok: true, texto: guardadas.get(`mascota:${m.normalize('NFC')}`) ?? '' });
      }
      const nombre = (url.searchParams.get('nombre') ?? '').normalize('NFC');
      if (!(await participante(nombre))) return responderJson(res, { ok: false, error: 'Nombre desconocido.' });
      return responderJson(res, { ok: true, texto: guardadas.get(nombre) ?? '' });
    }
    let cuerpo = '';
    for await (const trozo of req) cuerpo += trozo;
    const json = JSON.parse(cuerpo || '{}');
    if (json.accion === 'correo') {
      // Imita el envío: valida el token y el correo, y no manda nada.
      const p = await participante(String(json.nombre ?? '').normalize('NFC'));
      if (!p || createHash('sha256').update(String(json.token)).digest('hex') !== p.prefHash) {
        return responderJson(res, { ok: false, error: 'No autorizado.' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(json.correo ?? ''))) {
        return responderJson(res, { ok: false, error: 'Ese correo no parece válido.' });
      }
      console.log(`[correo simulado] a ${json.correo}: ${json.nombre} -> ${json.receptor}`);
      return responderJson(res, { ok: true });
    }
    const { nombre = '', mascota: nombreMascota = '', autor = '', token = '', texto = '' } = json;
    let clave;
    let quien;
    if (nombreMascota) {
      const m = await mascota(String(nombreMascota).normalize('NFC'));
      if (!m) return responderJson(res, { ok: false, error: 'Mascota desconocida.' });
      if (!m.duenos.includes(String(autor).normalize('NFC'))) return responderJson(res, { ok: false, error: 'No autorizado.' });
      quien = await participante(String(autor).normalize('NFC'));
      clave = `mascota:${m.nombre}`;
    } else {
      quien = await participante(String(nombre).normalize('NFC'));
      if (!quien) return responderJson(res, { ok: false, error: 'Nombre desconocido.' });
      clave = quien.nombre;
    }
    if (!quien || createHash('sha256').update(String(token)).digest('hex') !== quien.prefHash) {
      return responderJson(res, { ok: false, error: 'No autorizado.' });
    }
    guardadas.set(clave, String(texto).slice(0, 500));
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
