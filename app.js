import { normalizarRut, rutValido } from './lib/rut.js';
import { descifrar } from './lib/cripto.js';
import { dibujarRuleta, girar } from './ruleta.js';
import { lanzarConfeti } from './confeti.js';

const $ = (selector) => document.querySelector(selector);

let datos = null;
let actual = null; // nombre de quien está usando la página
let receptor = null; // a quién le regala (solo en memoria; no se guarda en el navegador)

function ir(pantalla) {
  for (const p of document.querySelectorAll('.pantalla')) p.classList.toggle('activa', p.id === `p-${pantalla}`);
  scrollTo({ top: 0 });
  document.querySelector(`#p-${pantalla} [tabindex="-1"]`)?.focus({ preventScroll: true });
}

function mostrarEvento(dl, evento) {
  const filas = [['Monto', evento.monto], ['Fecha', evento.fecha], ['Lugar', evento.lugar]].filter(([, v]) => v);
  dl.replaceChildren();
  for (const [etiqueta, valor] of filas) {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = etiqueta;
    dd.textContent = valor;
    dl.append(dt, dd);
  }
  dl.hidden = filas.length === 0;
}

function barajar(lista) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function elegir(nombre) {
  actual = nombre;
  receptor = null;
  for (const el of document.querySelectorAll('.nombre-actual')) el.textContent = nombre;
  $('#rut').value = '';
  $('#rut-error').textContent = '';
  ir('rut');
}

function pintarNombres() {
  const lista = $('#lista-nombres');
  lista.replaceChildren();
  for (const { nombre } of datos.participantes) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.textContent = nombre;
    boton.addEventListener('click', () => elegir(nombre));
    lista.append(boton);
  }
}

async function comprobarRut(evento) {
  evento.preventDefault();
  const error = $('#rut-error');
  const boton = $('#btn-rut');
  const rut = normalizarRut($('#rut').value);
  if (!rut) {
    error.textContent = 'Escríbelo sin puntos y con guión, por ejemplo 12345678-9.';
    return;
  }
  if (!rutValido(rut)) {
    error.textContent = 'Ese RUT no es válido. Revisa el número que va después del guión.';
    return;
  }
  error.textContent = '';
  boton.disabled = true;
  boton.textContent = 'Comprobando…';
  try {
    const sobre = datos.participantes.find((p) => p.nombre === actual);
    const texto = await descifrar(rut, actual, sobre, datos.iteraciones);
    if (!texto) {
      error.textContent = `Ese RUT no corresponde a ${actual}.`;
      return;
    }
    receptor = JSON.parse(texto).para;
    prepararRuleta();
    ir('ruleta');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Comprobar';
  }
}

let nombresRuleta = [];

function prepararRuleta() {
  nombresRuleta = barajar(datos.participantes.map((p) => p.nombre).filter((n) => n !== actual));
  dibujarRuleta($('#ruleta'), nombresRuleta);
  $('#btn-girar').disabled = false;
  $('#btn-girar').textContent = 'Girar';
  $('#resultado').hidden = true;
  $('#t-ruleta').hidden = false;
}

async function girarRuleta() {
  const boton = $('#btn-girar');
  boton.disabled = true;
  boton.textContent = '…';
  await girar($('#ruleta'), nombresRuleta.indexOf(receptor), nombresRuleta.length);
  boton.textContent = '🎁';
  $('#receptor').textContent = receptor;
  mostrarEvento($('#evento-resultado'), datos.evento ?? {});
  $('#t-ruleta').hidden = true;
  $('#resultado').hidden = false;
  navigator.vibrate?.(200);
  lanzarConfeti($('#confeti'));
  $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function terminar() {
  actual = null;
  receptor = null;
  $('#rut').value = '';
  $('#receptor').textContent = '';
  ir('bienvenida');
}

async function iniciar() {
  for (const boton of document.querySelectorAll('[data-ir]')) {
    boton.addEventListener('click', () => ir(boton.dataset.ir));
  }
  $('#form-rut').addEventListener('submit', comprobarRut);
  $('#btn-girar').addEventListener('click', girarRuleta);
  $('#btn-terminar').addEventListener('click', terminar);

  const empezar = $('#btn-empezar');
  try {
    if (!globalThis.crypto?.subtle) throw new Error('Tu navegador es muy antiguo o la página no se abrió con https.');
    const respuesta = await fetch('datos.json', { cache: 'no-store' });
    if (!respuesta.ok) throw new Error('Todavía no hay sorteo publicado.');
    datos = await respuesta.json();
    const titulo = datos.evento?.titulo;
    if (titulo) {
      $('#titulo').textContent = titulo;
      document.title = titulo;
    }
    mostrarEvento($('#evento'), datos.evento ?? {});
    pintarNombres();
    empezar.disabled = false;
    empezar.textContent = 'Empezar';
  } catch (error) {
    const aviso = $('#error-carga');
    aviso.textContent = `No se pudo cargar el sorteo. ${error.message}`;
    aviso.hidden = false;
    empezar.textContent = 'No disponible';
  }
}

iniciar();
