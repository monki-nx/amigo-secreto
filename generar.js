#!/usr/bin/env node
// Genera datos.json: hace el sorteo y cifra el resultado de cada persona con su RUT.
// No muestra los pares en pantalla: ni quien lo corre los ve.
//
// Uso:  node generar.js [sorteo.local.json] [--salida datos.json] [--conservar datos.json]
//
// --conservar: mantiene el amigo secreto (y los prefSal/prefHash) de un datos.json anterior. Lo recupera abriendo
// cada sobre con los RUT de la configuración, sin mostrarlo. Sirve para agregar o rehacer el sorteo de mascotas
// sin cambiar el de personas.

import { readFile, writeFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { normalizarRut, rutValido } from './lib/rut.js';
import { cifrar, descifrar, derivarToken, sha256Hex, salAleatoria, ITERACIONES } from './lib/cripto.js';
import { sortear, cumpleReglas, validarReglas } from './lib/sorteo.js';

const nfc = (n) => String(n).trim().normalize('NFC');

/** Lee los argumentos de la línea de comandos: [entrada] [--salida archivo] [--conservar archivo]. */
export function leerArgumentos(args) {
  const valorDe = (bandera) => {
    const i = args.indexOf(bandera);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const usados = new Set();
  for (const bandera of ['--salida', '--conservar']) {
    const i = args.indexOf(bandera);
    if (i >= 0) usados.add(i).add(i + 1);
  }
  const entrada = args.find((a, i) => !a.startsWith('--') && !usados.has(i)) ?? 'sorteo.local.json';
  return { entrada, salida: valorDe('--salida') ?? 'datos.json', conservar: valorDe('--conservar') };
}

/** Valida la sección de mascotas y devuelve { hogares, nombres, reglas } normalizados. */
export function prepararMascotas(config, nombresPersonas) {
  const hogares = (config.mascotas?.hogares ?? []).map((h) => ({
    duenos: (h.duenos ?? []).map(nfc),
    mascotas: (h.mascotas ?? []).map(nfc),
  }));
  if (hogares.length === 0) return null;
  const nombres = hogares.flatMap((h) => h.mascotas);
  const vistos = new Set();
  for (const h of hogares) {
    if (h.duenos.length === 0 || h.mascotas.length === 0) throw new Error('Cada hogar necesita dueños y mascotas.');
    for (const d of h.duenos) {
      if (!nombresPersonas.includes(d)) throw new Error(`El dueño "${d}" no está entre los participantes.`);
      if (vistos.has(d)) throw new Error(`"${d}" aparece en más de un hogar.`);
      vistos.add(d);
    }
  }
  for (const m of nombres) {
    if (nombresPersonas.includes(m)) throw new Error(`La mascota "${m}" se llama igual que una persona.`);
  }
  // Las mascotas de un mismo hogar no se regalan entre sí (en ningún sentido).
  const prohibidos = hogares.flatMap((h) =>
    h.mascotas.flatMap((a, i) => h.mascotas.slice(i + 1).map((b) => [a, b])));
  const reglas = { prohibidos };
  validarReglas(nombres, reglas);
  return { hogares, nombres, reglas };
}

/** Recupera el amigo secreto de un datos.json anterior abriendo cada sobre con su RUT. No imprime nada. */
async function recuperarAnterior(anterior, nombres, ruts) {
  const asignacion = new Map();
  const prefs = new Map();
  for (let i = 0; i < nombres.length; i++) {
    const sobre = (anterior.participantes ?? []).find((p) => nfc(p.nombre) === nombres[i]);
    if (!sobre) throw new Error(`El datos.json anterior no tiene a ${nombres[i]}.`);
    const texto = await descifrar(ruts[i], nombres[i], sobre, anterior.iteraciones);
    if (!texto) throw new Error(`El RUT de ${nombres[i]} no abre su sobre anterior: no se puede conservar.`);
    asignacion.set(nombres[i], JSON.parse(texto).para);
    prefs.set(nombres[i], { prefSal: sobre.prefSal, prefHash: sobre.prefHash });
  }
  return { asignacion, prefs };
}

export async function generar(config, { iteraciones = ITERACIONES, azar = randomInt, anterior = null } = {}) {
  const participantes = config.participantes ?? [];
  for (const p of participantes) {
    if (!p.nombre || !String(p.nombre).trim()) throw new Error('Hay un participante sin nombre.');
    if (!rutValido(p.rut)) throw new Error(`El RUT de ${p.nombre} no es válido (revisa el dígito verificador).`);
  }
  const ruts = participantes.map((p) => normalizarRut(p.rut));
  if (new Set(ruts).size !== ruts.length) throw new Error('Hay RUTs repetidos.');

  const nombres = participantes.map((p) => nfc(p.nombre));
  const reglas = { ...(config.reglas ?? {}) };
  if (reglas.prohibidos) reglas.prohibidos = reglas.prohibidos.map((par) => (Array.isArray(par) ? par.map(nfc) : par));

  // Amigo secreto: nuevo, o el mismo de antes con --conservar.
  let asignacion;
  let prefsAnteriores = new Map();
  if (anterior) {
    ({ asignacion, prefs: prefsAnteriores } = await recuperarAnterior(anterior, nombres, ruts));
    if (!cumpleReglas(nombres, asignacion, reglas)) throw new Error('El sorteo anterior no cumple las reglas actuales.');
  } else {
    asignacion = sortear(nombres, reglas, azar);
  }

  // Mascotas: sorteo propio, entre mascotas, sin regalos dentro del mismo hogar.
  const mascotas = prepararMascotas(config, nombres);
  const asignacionMascotas = mascotas ? sortear(mascotas.nombres, mascotas.reglas, azar) : null;
  const hogarDe = new Map();
  for (const h of mascotas?.hogares ?? []) for (const d of h.duenos) hogarDe.set(d, h);

  const sobres = [];
  for (let i = 0; i < nombres.length; i++) {
    const contenido = { para: asignacion.get(nombres[i]) };
    const hogar = hogarDe.get(nombres[i]);
    if (hogar) contenido.mascotas = hogar.mascotas.map((m) => ({ nombre: m, para: asignacionMascotas.get(m) }));
    const santi = participantes[i].santi ? { santi: String(participantes[i].santi).trim() } : {};
    let pref = prefsAnteriores.get(nombres[i]);
    if (!pref) {
      const prefSal = salAleatoria();
      pref = { prefSal, prefHash: await sha256Hex(await derivarToken(ruts[i], prefSal, iteraciones)) };
    }
    sobres.push({
      nombre: nombres[i],
      ...santi,
      ...(await cifrar(ruts[i], nombres[i], JSON.stringify(contenido), iteraciones)),
      ...pref,
    });
  }

  // Comprobación final sin mostrar nada: cada sobre se abre con su RUT, los sorteos cumplen sus reglas y los dos
  // dueños de un hogar ven exactamente lo mismo de sus mascotas.
  const reconstruida = new Map();
  const reconstruidaMascotas = new Map();
  for (let i = 0; i < sobres.length; i++) {
    const texto = await descifrar(ruts[i], nombres[i], sobres[i], iteraciones);
    if (!texto) throw new Error('Falló la comprobación del cifrado.');
    const contenido = JSON.parse(texto);
    reconstruida.set(nombres[i], contenido.para);
    for (const m of contenido.mascotas ?? []) {
      if (reconstruidaMascotas.has(m.nombre) && reconstruidaMascotas.get(m.nombre) !== m.para) {
        throw new Error('Los dueños de un hogar no ven lo mismo.');
      }
      reconstruidaMascotas.set(m.nombre, m.para);
    }
  }
  if (!cumpleReglas(nombres, reconstruida, reglas)) throw new Error('Falló la comprobación del sorteo.');
  if (mascotas && !cumpleReglas(mascotas.nombres, reconstruidaMascotas, mascotas.reglas)) {
    throw new Error('Falló la comprobación del sorteo de mascotas.');
  }
  if (anterior) {
    for (const n of nombres) if (reconstruida.get(n) !== asignacion.get(n)) throw new Error('No se conservó el sorteo.');
  }

  // Se mantiene el orden de la configuración (el orden familiar con que aparecen en pantalla).
  const datos = { version: 1, iteraciones, evento: config.evento ?? {}, participantes: sobres };
  if (config.modoSanti) datos.modoSanti = config.modoSanti;
  if (mascotas) {
    datos.mascotas = mascotas.hogares.flatMap((h) => h.mascotas.map((m) => ({ nombre: m, duenos: h.duenos })));
  }
  return datos;
}

async function main() {
  const { entrada, salida, conservar } = leerArgumentos(process.argv.slice(2));

  let config;
  try {
    config = JSON.parse(await readFile(entrada, 'utf8'));
  } catch (error) {
    console.error(`No pude leer ${entrada}: ${error.message}`);
    console.error('Copia sorteo.ejemplo.json a sorteo.local.json y llénalo con los nombres y RUTs reales.');
    process.exit(1);
  }

  try {
    let anterior = null;
    if (conservar) anterior = JSON.parse(await readFile(conservar, 'utf8'));
    const opciones = anterior ? { anterior, iteraciones: anterior.iteraciones } : {};
    const datos = await generar(config, opciones);
    await writeFile(salida, JSON.stringify(datos, null, 2) + '\n', 'utf8');
    console.log(`Listo: ${salida} con ${datos.participantes.length} participantes` +
      (datos.mascotas ? ` y ${datos.mascotas.length} mascotas.` : '.'));
    if (anterior) console.log('Se conservó el amigo secreto anterior (y las claves de preferencias).');
    console.log('Los pares no se mostraron. Cada uno ve el suyo con su RUT en la página.');
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
