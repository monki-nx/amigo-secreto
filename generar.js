#!/usr/bin/env node
// Genera datos.json: hace el sorteo y cifra el resultado de cada persona con su RUT.
// No muestra los pares en pantalla: ni quien lo corre los ve.
//
// Uso:  node generar.js [sorteo.local.json] [--salida datos.json]

import { readFile, writeFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { normalizarRut, rutValido } from './lib/rut.js';
import { cifrar, descifrar, derivarToken, sha256Hex, salAleatoria, ITERACIONES } from './lib/cripto.js';
import { sortear, cumpleReglas } from './lib/sorteo.js';

/** Lee los argumentos de la línea de comandos: [entrada] [--salida archivo]. */
export function leerArgumentos(args) {
  const iSalida = args.indexOf('--salida');
  const salida = iSalida >= 0 ? args[iSalida + 1] : 'datos.json';
  const entrada = args.find((a, i) => !a.startsWith('--') && (iSalida < 0 || i !== iSalida + 1)) ?? 'sorteo.local.json';
  return { entrada, salida };
}

export async function generar(config, { iteraciones = ITERACIONES, azar = randomInt } = {}) {
  const participantes = config.participantes ?? [];
  for (const p of participantes) {
    if (!p.nombre || !String(p.nombre).trim()) throw new Error('Hay un participante sin nombre.');
    if (!rutValido(p.rut)) throw new Error(`El RUT de ${p.nombre} no es válido (revisa el dígito verificador).`);
  }
  const ruts = participantes.map((p) => normalizarRut(p.rut));
  if (new Set(ruts).size !== ruts.length) throw new Error('Hay RUTs repetidos.');

  const nombres = participantes.map((p) => String(p.nombre).trim().normalize('NFC'));
  const nfc = (n) => String(n).trim().normalize('NFC');
  const reglas = { ...(config.reglas ?? {}) };
  if (reglas.prohibidos) reglas.prohibidos = reglas.prohibidos.map((par) => (Array.isArray(par) ? par.map(nfc) : par));
  const asignacion = sortear(nombres, reglas, azar);

  const sobres = [];
  for (let i = 0; i < nombres.length; i++) {
    const texto = JSON.stringify({ para: asignacion.get(nombres[i]) });
    const santi = participantes[i].santi ? { santi: String(participantes[i].santi).trim() } : {};
    const prefSal = salAleatoria();
    const prefHash = await sha256Hex(await derivarToken(ruts[i], prefSal, iteraciones));
    sobres.push({
      nombre: nombres[i],
      ...santi,
      ...(await cifrar(ruts[i], nombres[i], texto, iteraciones)),
      prefSal,
      prefHash,
    });
  }

  // Comprobación final sin mostrar nada: cada sobre se abre con su RUT y el conjunto cumple las reglas.
  const reconstruida = new Map();
  for (let i = 0; i < sobres.length; i++) {
    const texto = await descifrar(ruts[i], nombres[i], sobres[i], iteraciones);
    if (!texto) throw new Error('Falló la comprobación del cifrado.');
    reconstruida.set(nombres[i], JSON.parse(texto).para);
  }
  if (!cumpleReglas(nombres, reconstruida, reglas)) throw new Error('Falló la comprobación del sorteo.');

  // Se mantiene el orden de la configuración (el orden familiar con que aparecen en pantalla).
  const datos = { version: 1, iteraciones, evento: config.evento ?? {}, participantes: sobres };
  if (config.modoSanti) datos.modoSanti = config.modoSanti;
  return datos;
}

async function main() {
  const { entrada, salida } = leerArgumentos(process.argv.slice(2));

  let config;
  try {
    config = JSON.parse(await readFile(entrada, 'utf8'));
  } catch (error) {
    console.error(`No pude leer ${entrada}: ${error.message}`);
    console.error('Copia sorteo.ejemplo.json a sorteo.local.json y llénalo con los nombres y RUTs reales.');
    process.exit(1);
  }

  try {
    const datos = await generar(config);
    await writeFile(salida, JSON.stringify(datos, null, 2) + '\n', 'utf8');
    console.log(`Listo: ${salida} con ${datos.participantes.length} participantes.`);
    console.log('Los pares no se mostraron. Cada uno ve el suyo con su RUT en la página.');
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
