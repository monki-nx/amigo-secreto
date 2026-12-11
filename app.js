import { normalizarRut, rutValido } from './lib/rut.js';
import { descifrar, derivarToken } from './lib/cripto.js';
import { crearPreferencias, MAX_PREFERENCIA } from './preferencias.js';
import { dibujarRuleta, girar } from './ruleta.js';
import { lanzarConfeti } from './confeti.js';

const $ = (selector) => document.querySelector(selector);

// ?demo carga datos ficticios (datos.ejemplo.json) para probar sin tocar el sorteo real.
const DEMO = new URLSearchParams(location.search).has('demo');
const BAJADA = '¡Bienvenido al sorteo de este año! En un minuto vas a saber a quién te toca regalarle. ¡Luego podrás compartir sugerencias de lo que quieres!';

let datos = null;
let actual = null; // nombre oficial de quien usa la página
let receptor = null; // a quién le regala (solo en memoria; no se guarda en el navegador)
let modoSanti = false; // easter egg: no es parte del sorteo oficial
let girando = false;
let etiquetasRuleta = [];
let preferencias = crearPreferencias('');
let tokenPref = null; // permite publicar mis preferencias (solo en memoria)
let objetivoRuleta = null;

const bebe = () => datos?.modoSanti?.bebe ?? 'Santi';
const participante = (nombre) => datos.participantes.find((p) => p.nombre === nombre);
/** Nombre que se ve en pantalla: el apodo oficial o, en Modo Santi, como lo llama el Santi. */
const visible = (nombre) => (modoSanti ? participante(nombre)?.santi ?? nombre : nombre);

// Vista anterior de cada pantalla, para el botón ←.
const ANTERIOR = { tutorial: 'bienvenida', nombres: 'tutorial', rut: 'nombres', ruleta: 'rut' };
// Volver a estas pantallas cierra la sesión (quién eres, tu resultado y el permiso para publicar sugerencias).
// El RUT se escribe una sola vez por sesión; volver hasta la pantalla del RUT (o antes) la cierra.
const SIN_SESION = new Set(['bienvenida', 'tutorial', 'nombres', 'rut']);
const CLAVE_SESION = 'amigo-secreto-sesion';
let girado = false; // si ya se giró la ruleta oficial en esta sesión

/** Guarda la sesión en la pestaña (sessionStorage) para sobrevivir recargas. No guarda el RUT. */
function guardarSesion() {
  try {
    sessionStorage.setItem(CLAVE_SESION, JSON.stringify({ actual, receptor, token: tokenPref, girado }));
  } catch { /* navegación privada sin almacenamiento: la sesión vive solo en memoria */ }
}

function leerSesion() {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? 'null');
    if (s && participante(s.actual) && participante(s.receptor)) return s;
  } catch { /* nada guardado o ilegible */ }
  return null;
}
let pantallaActual = 'bienvenida';

function ir(pantalla) {
  pantallaActual = pantalla;
  $('#btn-inicio').hidden = pantalla === 'bienvenida';
  $('#btn-atras').hidden = !ANTERIOR[pantalla];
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

function pintarNombres() {
  const lista = $('#lista-nombres');
  lista.replaceChildren();
  for (const { nombre } of datos.participantes) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.textContent = visible(nombre);
    boton.addEventListener('click', () => elegir(nombre));
    lista.append(boton);
  }
}

function pintarNombreActual() {
  for (const el of document.querySelectorAll('.nombre-actual')) el.textContent = actual ? visible(actual) : '';
}

function aplicarModo() {
  document.body.classList.toggle('santi', modoSanti);
  $('#btn-santi').setAttribute('aria-pressed', String(modoSanti));
  const titulo = modoSanti
    ? datos.modoSanti?.titulo ?? `Amigo secreto según el ${bebe()}`
    : datos.evento?.titulo ?? 'Amigo secreto familiar';
  $('#titulo').textContent = titulo;
  document.title = titulo;
  $('#icono').textContent = modoSanti ? '🍼' : '🎁';
  $('#bajada').textContent = modoSanti
    ? `Modo Santi activado: aquí todos se llaman como los llama el ${bebe()}. 👶`
    : BAJADA;
  pintarNombres();
  pintarNombreActual();
  if ($('#p-ruleta').classList.contains('activa') && receptor) prepararRuleta();
}

function alternarModoSanti() {
  if (girando) return;
  modoSanti = !modoSanti;
  aplicarModo();
}

function elegir(nombre) {
  actual = nombre;
  receptor = null;
  pintarNombreActual();
  $('#rut').value = '';
  $('#rut-error').textContent = '';
  ir('rut');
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
    const yo = participante(actual);
    const [texto, token] = await Promise.all([
      descifrar(rut, actual, yo, datos.iteraciones),
      preferencias.activo && yo.prefSal ? derivarToken(rut, yo.prefSal, datos.iteraciones) : null,
    ]);
    if (!texto) {
      error.textContent = `Ese RUT no corresponde a ${visible(actual)}.`;
      return;
    }
    receptor = JSON.parse(texto).para;
    tokenPref = token;
    girado = false;
    guardarSesion();
    prepararRuleta();
    ir('ruleta');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Comprobar';
  }
}

function prepararRuleta() {
  const otros = datos.participantes.filter((p) => p.nombre !== actual);
  if (modoSanti) {
    // Broma: el Santi entra a la ruleta y a todos les toca él.
    etiquetasRuleta = barajar([...otros.map((p) => p.santi ?? p.nombre), bebe()]);
    objetivoRuleta = bebe();
  } else {
    etiquetasRuleta = barajar(otros.map((p) => p.nombre));
    objetivoRuleta = receptor;
  }
  dibujarRuleta($('#ruleta'), etiquetasRuleta, { destacar: modoSanti ? bebe() : null });
  $('#btn-girar').disabled = false;
  $('#btn-girar').textContent = 'Girar';
  $('#resultado').hidden = true;
  $('#t-ruleta').hidden = false;
}

async function girarRuleta() {
  const boton = $('#btn-girar');
  girando = true;
  boton.disabled = true;
  $('#btn-santi').disabled = true;
  $('#btn-inicio').disabled = true;
  $('#btn-atras').disabled = true;
  boton.textContent = '…';
  await girar($('#ruleta'), etiquetasRuleta.indexOf(objetivoRuleta), etiquetasRuleta.length);
  girando = false;
  if (!modoSanti) {
    girado = true;
    guardarSesion();
  }
  $('#btn-santi').disabled = false;
  $('#btn-inicio').disabled = false;
  $('#btn-atras').disabled = false;
  mostrarResultado({ celebrar: true });
}

/** Muestra el resultado bajo la ruleta. Al restaurar una sesión se muestra sin confeti. */
function mostrarResultado({ celebrar }) {
  $('#btn-girar').disabled = true;
  $('#btn-girar').textContent = modoSanti ? '👶' : '🎁';
  $('#receptor').textContent = modoSanti ? `${bebe()} 👶` : receptor;
  $('#res-santi').hidden = !modoSanti;
  $('#res-oficial').hidden = modoSanti;
  mostrarEvento($('#evento-resultado'), modoSanti ? {} : datos.evento ?? {});
  $('#t-ruleta').hidden = true;
  $('#resultado').hidden = false;
  if (!modoSanti) cargarPreferencias();
  if (!celebrar) return;
  navigator.vibrate?.(200);
  lanzarConfeti($('#confeti'));
  $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function cargarPreferencias() {
  const caja = $('#prefs');
  caja.hidden = !(preferencias.activo && tokenPref);
  if (caja.hidden) return;
  for (const el of document.querySelectorAll('.nombre-receptor')) el.textContent = receptor;
  const delReceptor = $('#pref-receptor');
  delReceptor.textContent = 'Cargando…';
  delReceptor.classList.remove('vacio');
  $('#pref-estado').textContent = '';
  const [suya, mia] = await Promise.allSettled([preferencias.leer(receptor), preferencias.leer(actual)]);
  if (suya.status === 'fulfilled' && suya.value.trim()) {
    delReceptor.textContent = suya.value;
  } else {
    delReceptor.textContent = suya.status === 'fulfilled'
      ? `${receptor} todavía no deja pistas. Vuelve a mirar más adelante.`
      : 'No se pudieron cargar las pistas. Intenta de nuevo más tarde.';
    delReceptor.classList.add('vacio');
  }
  if (mia.status === 'fulfilled') {
    $('#pref-mia').value = mia.value;
    actualizarContador();
    $('#btn-pref').textContent = mia.value.trim() ? 'Actualizar mis preferencias' : 'Publicar mis preferencias';
  }
}

function actualizarContador() {
  $('#pref-cuenta').textContent = String($('#pref-mia').value.length);
}

async function publicarPreferencias(evento) {
  evento.preventDefault();
  const estado = $('#pref-estado');
  const boton = $('#btn-pref');
  const texto = $('#pref-mia').value.trim().slice(0, MAX_PREFERENCIA);
  boton.disabled = true;
  estado.textContent = 'Publicando…';
  estado.classList.remove('error');
  try {
    await preferencias.guardar(actual, tokenPref, texto);
    estado.textContent = texto
      ? '¡Listo! Tu amigo secreto ya puede ver tus pistas. 🎁'
      : 'Listo: borraste tus preferencias.';
    boton.textContent = texto ? 'Actualizar mis preferencias' : 'Publicar mis preferencias';
  } catch (error) {
    estado.textContent = `No se pudo publicar: ${error.message}`;
    estado.classList.add('error');
  } finally {
    boton.disabled = false;
  }
}

function verOficial() {
  modoSanti = false;
  aplicarModo(); // vuelve a dibujar la ruleta oficial, lista para girar
  $('#t-ruleta').focus({ preventScroll: true });
}

/**
 * Cierra la sesión: olvida tu resultado y el permiso para publicar sugerencias. Con `conservarNombre` recuerda quién
 * eres (al volver a la pantalla del RUT, para escribirlo de nuevo).
 */
function cerrarSesion({ conservarNombre = false } = {}) {
  if (!conservarNombre) actual = null;
  receptor = null;
  tokenPref = null;
  girado = false;
  try { sessionStorage.removeItem(CLAVE_SESION); } catch { /* sin almacenamiento */ }
  $('#rut').value = '';
  $('#rut-error').textContent = '';
  $('#receptor').textContent = '';
  $('#pref-mia').value = '';
  $('#pref-estado').textContent = '';
  $('#prefs').hidden = true;
  $('#resultado').hidden = true;
  pintarNombreActual();
}

function volver() {
  if (girando || !ANTERIOR[pantallaActual]) return;
  const destino = ANTERIOR[pantallaActual];
  if (SIN_SESION.has(destino)) cerrarSesion({ conservarNombre: destino === 'rut' });
  ir(destino);
}

function terminar() {
  if (girando) return;
  cerrarSesion();
  ir('bienvenida');
}

/** URL del servicio de preferencias (config.json). En demo solo se usa el servidor de prueba local. */
async function urlPreferencias() {
  try {
    const config = await (await fetch('config.json', { cache: 'no-store' })).json();
    const url = config.preferenciasUrl ?? '';
    return DEMO && !url.startsWith('/') ? '' : url;
  } catch {
    return '';
  }
}

/** Si la pestaña ya tenía una sesión (por ejemplo, tras una recarga), vuelve a la ruleta sin pedir el RUT. */
function restaurarSesion() {
  const s = leerSesion();
  if (!s) return;
  actual = s.actual;
  receptor = s.receptor;
  tokenPref = s.token;
  girado = Boolean(s.girado);
  pintarNombreActual();
  prepararRuleta();
  ir('ruleta');
  if (girado) {
    girar($('#ruleta'), etiquetasRuleta.indexOf(objetivoRuleta), etiquetasRuleta.length, { instantaneo: true });
    mostrarResultado({ celebrar: false });
  }
}

async function iniciar() {
  for (const boton of document.querySelectorAll('[data-ir]')) {
    boton.addEventListener('click', () => ir(boton.dataset.ir));
  }
  $('#form-rut').addEventListener('submit', comprobarRut);
  $('#btn-girar').addEventListener('click', girarRuleta);
  $('#btn-terminar').addEventListener('click', terminar);
  $('#btn-inicio').addEventListener('click', terminar);
  $('#btn-atras').addEventListener('click', volver);
  $('#btn-oficial').addEventListener('click', verOficial);
  $('#btn-santi').addEventListener('click', alternarModoSanti);
  $('#form-pref').addEventListener('submit', publicarPreferencias);
  $('#pref-mia').addEventListener('input', actualizarContador);

  const empezar = $('#btn-empezar');
  try {
    if (!globalThis.crypto?.subtle) throw new Error('Tu navegador es muy antiguo o la página no se abrió con https.');
    const respuesta = await fetch(DEMO ? 'datos.ejemplo.json' : 'datos.json', { cache: 'no-store' });
    if (!respuesta.ok) throw new Error('Todavía no hay sorteo publicado.');
    datos = await respuesta.json();
    preferencias = crearPreferencias(await urlPreferencias());
    if (DEMO) $('#aviso-demo').hidden = false;
    $('#btn-santi').hidden = !datos.modoSanti;
    aplicarModo();
    mostrarEvento($('#evento'), datos.evento ?? {});
    empezar.disabled = false;
    empezar.textContent = 'Empezar';
    restaurarSesion();
  } catch (error) {
    const aviso = $('#error-carga');
    aviso.textContent = `No se pudo cargar el sorteo. ${error.message}`;
    aviso.hidden = false;
    empezar.textContent = 'No disponible';
  }
}

iniciar();
