import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { normalizarRut, rutValido, digitoVerificador } from '../lib/rut.js';
import { cifrar, descifrar, derivarToken, sha256Hex } from '../lib/cripto.js';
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
  const sin = (o) => ({ entrada: o.entrada, salida: o.salida });
  assert.deepEqual(sin(leerArgumentos([])), { entrada: 'sorteo.local.json', salida: 'datos.json' });
  assert.deepEqual(sin(leerArgumentos(['x.json'])), { entrada: 'x.json', salida: 'datos.json' });
  assert.deepEqual(sin(leerArgumentos(['--salida', 'y.json', 'x.json'])), { entrada: 'x.json', salida: 'y.json' });
  assert.deepEqual(sin(leerArgumentos(['x.json', '--salida', 'y.json'])), { entrada: 'x.json', salida: 'y.json' });
  assert.deepEqual(leerArgumentos(['--conservar', 'viejo.json', 'x.json']),
    { entrada: 'x.json', salida: 'datos.json', conservar: 'viejo.json' });
});

test('generar mantiene el orden, publica apodos Santi y un prefHash que solo calza con el RUT', async () => {
  const config = JSON.parse(await readFile(new URL('../sorteo.ejemplo.json', import.meta.url), 'utf8'));
  const datos = await generar(config, { iteraciones: POCAS });
  assert.deepEqual(datos.participantes.map((p) => p.nombre), config.participantes.map((p) => p.nombre));
  assert.deepEqual(datos.participantes.map((p) => p.santi), config.participantes.map((p) => p.santi));
  assert.equal(datos.modoSanti.bebe, 'Santi');
  const bruno = datos.participantes.find((p) => p.nombre === 'Bruno');
  assert.equal(await sha256Hex(await derivarToken('12345678-5', bruno.prefSal, POCAS)), bruno.prefHash);
  assert.notEqual(await sha256Hex(await derivarToken('11111111-1', bruno.prefSal, POCAS)), bruno.prefHash);
  const token = await derivarToken('12345678-5', bruno.prefSal, POCAS);
  assert.ok(!JSON.stringify(datos).includes(token), 'el token no se publica, solo su hash');
});

test('las reglas calzan aunque el acento venga en otra forma Unicode', async () => {
  const config = { participantes: [
    { nombre: 'Mam\u00e1', rut: '11111111-1' }, { nombre: 'Pap\u00e1', rut: '22222222-2' },
    { nombre: 'Nico', rut: '12345678-5' }, { nombre: 'Andr\u00e9s', rut: '7654321-6' },
  ], reglas: { prohibidos: [['Mama\u0301', 'Papa\u0301']] } };
  for (let i = 0; i < 20; i++) {
    const datos = await generar(config, { iteraciones: 10 });
    const mama = datos.participantes.find((p) => p.nombre === 'Mam\u00e1');
    const para = JSON.parse(await descifrar('11111111-1', 'Mam\u00e1', mama, 10)).para;
    assert.notEqual(para, 'Pap\u00e1');
  }
});

async function abrirTodos(config, datos, iteraciones) {
  const out = new Map();
  for (const p of config.participantes) {
    const sobre = datos.participantes.find((s) => s.nombre === p.nombre);
    out.set(p.nombre, JSON.parse(await descifrar(p.rut, p.nombre, sobre, iteraciones)));
  }
  return out;
}

test('sorteo de mascotas: sin regalos dentro del hogar y ambos dueños ven lo mismo', async () => {
  const config = JSON.parse(await readFile(new URL('../sorteo.ejemplo.json', import.meta.url), 'utf8'));
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const datos = await generar(config, { iteraciones: 10 });
    assert.deepEqual(datos.mascotas.map((m) => m.nombre), ['Toby', 'Luna', 'Rocky', 'Nala', 'Max']);
    assert.deepEqual(datos.mascotas[0].duenos, ['Ana', 'Bruno']);
    const abiertos = await abrirTodos(config, datos, 10);
    assert.deepEqual(abiertos.get('Ana').mascotas, abiertos.get('Bruno').mascotas);
    assert.equal(abiertos.get('Gabriela').mascotas, undefined, 'quien no tiene mascotas no recibe sorteo de mascotas');
    const hogar = { Toby: 1, Luna: 1, Rocky: 2, Nala: 2, Max: 3 };
    const todas = [...abiertos.values()].flatMap((c) => c.mascotas ?? []);
    const unicas = new Map(todas.map((m) => [m.nombre, m.para]));
    assert.equal(unicas.size, 5);
    assert.equal(new Set(unicas.values()).size, 5, 'cada mascota recibe una vez');
    for (const [de, para] of unicas) {
      assert.notEqual(de, para);
      assert.notEqual(hogar[de], hogar[para], `${de} no puede regalarle a ${para} (mismo hogar)`);
    }
  }
});

test('--conservar mantiene el amigo secreto y las claves de preferencias', async () => {
  const config = JSON.parse(await readFile(new URL('../sorteo.ejemplo.json', import.meta.url), 'utf8'));
  const sinMascotas = { ...config, mascotas: undefined };
  const anterior = await generar(sinMascotas, { iteraciones: 10 });
  const antes = await abrirTodos(config, anterior, 10);
  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const nuevo = await generar(config, { iteraciones: 10, anterior });
    const despues = await abrirTodos(config, nuevo, 10);
    for (const p of config.participantes) {
      assert.equal(despues.get(p.nombre).para, antes.get(p.nombre).para);
      const a = anterior.participantes.find((s) => s.nombre === p.nombre);
      const b = nuevo.participantes.find((s) => s.nombre === p.nombre);
      assert.equal(b.prefHash, a.prefHash);
      assert.equal(b.prefSal, a.prefSal);
    }
    assert.ok(despues.get('Ana').mascotas, 'se agregó el sorteo de mascotas');
  }
});

test('--conservar falla si un RUT no abre su sobre anterior', async () => {
  const config = JSON.parse(await readFile(new URL('../sorteo.ejemplo.json', import.meta.url), 'utf8'));
  const anterior = await generar(config, { iteraciones: 10 });
  const otro = structuredClone(config);
  otro.participantes[0].rut = '10000013-K';
  await assert.rejects(generar(otro, { iteraciones: 10, anterior }), /no abre su sobre anterior/);
});
