import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { normalizarRut, rutValido, digitoVerificador } from '../lib/rut.js';
import { cifrar, descifrar } from '../lib/cripto.js';
import { sortear, cumpleReglas } from '../lib/sorteo.js';
import { generar, leerArgumentos } from '../generar.js';

const POCAS = 1_000; // iteraciones bajas para que los tests sean rápidos

test('normaliza RUT con puntos, espacios y k minúscula', () => {
  assert.equal(normalizarRut('12.345.678-5'), '12345678-5');
  assert.equal(normalizarRut(' 12345678 5 '), '12345678-5');
  assert.equal(normalizarRut('123456785'), '12345678-5');
  assert.equal(normalizarRut('10000013-k'), '10000013-K');
  assert.equal(normalizarRut('abc'), null);
  assert.equal(normalizarRut(''), null);
});

test('valida el dígito verificador, incluidos 0 y K', () => {
  assert.ok(rutValido('12345678-5'));
  assert.ok(!rutValido('12345678-4'));
  let conK = null;
  let conCero = null;
  for (let c = 10_000_000; (!conK || !conCero) && c < 10_001_000; c++) {
    const dv = digitoVerificador(String(c));
    if (dv === 'K' && !conK) conK = `${c}-k`;
    if (dv === '0' && !conCero) conCero = `${c}-0`;
  }
  assert.ok(rutValido(conK));
  assert.ok(rutValido(conCero));
});

const NOMBRES = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elena', 'Felipe', 'Gabriela', 'Hugo', 'Isabel'];

test('el sorteo nunca asigna a uno mismo y cada uno recibe una vez', () => {
  for (let i = 0; i < 2_000; i++) {
    const a = sortear(NOMBRES, {}, randomInt);
    assert.ok(cumpleReglas(NOMBRES, a, {}));
  }
});

test('respeta pares prohibidos en ambos sentidos', () => {
  const reglas = { prohibidos: [['Ana', 'Bruno'], ['Carla', 'Diego']] };
  for (let i = 0; i < 2_000; i++) {
    const a = sortear(NOMBRES, reglas, randomInt);
    assert.notEqual(a.get('Ana'), 'Bruno');
    assert.notEqual(a.get('Bruno'), 'Ana');
    assert.notEqual(a.get('Carla'), 'Diego');
    assert.notEqual(a.get('Diego'), 'Carla');
  }
});

test('ciclo único forma una sola cadena', () => {
  for (let i = 0; i < 500; i++) {
    const a = sortear(NOMBRES, { cicloUnico: true }, randomInt);
    const vistos = new Set();
    let actual = 'Ana';
    do { vistos.add(actual); actual = a.get(actual); } while (actual !== 'Ana');
    assert.equal(vistos.size, NOMBRES.length);
  }
});

test('reglas imposibles o mal escritas dan un error claro', () => {
  const todos = ['A', 'B', 'C'];
  assert.throws(() => sortear(todos, { prohibidos: [['A', 'B'], ['A', 'C']] }, randomInt), /no hay sorteo posible/);
  assert.throws(() => sortear(todos, { prohibidos: [['A', 'Z']] }, randomInt), /no está en la lista/);
  assert.throws(() => sortear(['A', 'A', 'B'], {}, randomInt), /repetidos/);
});

test('el sobre se abre solo con el RUT y el nombre correctos', async () => {
  const sobre = await cifrar('12345678-5', 'Bruno', '{"para":"Carla"}', POCAS);
  assert.equal(await descifrar('12345678-5', 'Bruno', sobre, POCAS), '{"para":"Carla"}');
  assert.equal(await descifrar('11111111-1', 'Bruno', sobre, POCAS), null);
  assert.equal(await descifrar('12345678-5', 'Ana', sobre, POCAS), null);
});

test('generar produce un datos.json válido sin RUTs a la vista', async () => {
  const config = JSON.parse(await readFile(new URL('../sorteo.ejemplo.json', import.meta.url), 'utf8'));
  const datos = await generar(config, { iteraciones: POCAS });
  const texto = JSON.stringify(datos);
  for (const p of config.participantes) {
    assert.ok(!texto.includes(p.rut), `el RUT de ${p.nombre} no debe aparecer`);
    assert.ok(!texto.includes(p.rut.split('-')[0]), `el cuerpo del RUT de ${p.nombre} no debe aparecer`);
  }
  const asignacion = new Map();
  for (const p of config.participantes) {
    const sobre = datos.participantes.find((s) => s.nombre === p.nombre);
    asignacion.set(p.nombre, JSON.parse(await descifrar(p.rut, p.nombre, sobre, POCAS)).para);
  }
  assert.ok(cumpleReglas(NOMBRES, asignacion, config.reglas));
});

test('generar rechaza RUT inválido o repetido', async () => {
  const base = { participantes: [
    { nombre: 'A', rut: '11111111-1' }, { nombre: 'B', rut: '22222222-2' }, { nombre: 'C', rut: '12345678-5' },
  ] };
  const malo = structuredClone(base); malo.participantes[0].rut = '11111111-2';
  await assert.rejects(generar(malo, { iteraciones: POCAS }), /no es válido/);
  const repetido = structuredClone(base); repetido.participantes[1].rut = '11.111.111-1';
  await assert.rejects(generar(repetido, { iteraciones: POCAS }), /repetidos/);
});

test('lee los argumentos de la línea de comandos', () => {
  assert.deepEqual(leerArgumentos([]), { entrada: 'sorteo.local.json', salida: 'datos.json' });
  assert.deepEqual(leerArgumentos(['x.json']), { entrada: 'x.json', salida: 'datos.json' });
  assert.deepEqual(leerArgumentos(['--salida', 'y.json', 'x.json']), { entrada: 'x.json', salida: 'y.json' });
  assert.deepEqual(leerArgumentos(['x.json', '--salida', 'y.json']), { entrada: 'x.json', salida: 'y.json' });
});
