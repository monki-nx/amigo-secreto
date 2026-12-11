import { normalizarRut, rutValido } from './lib/rut.js';
import { descifrar, derivarToken } from './lib/cripto.js';
import { crearPreferencias, MAX_PREFERENCIA } from './preferencias.js';
import { crearLector, crearEditor } from './pistas.js';
import { dibujarRuleta, girar } from './ruleta.js';
import { lanzarConfeti } from './confeti.js';

const $ = (selector) => document.querySelector(selector);

// ?demo carga datos ficticios (datos.ejemplo.json) para probar sin tocar el sorteo real.
const DEMO = new URLSearchParams(location.search).has('demo');
const BAJADA = '¡Bienvenido al sorteo de este año! En un minuto vas a saber a quién te toca regalarle.';
const CLAVE_SESION = 'amigo-secreto-sesion';
// + nombre: ya completó el sorteo en este dispositivo (el demo usa su propia marca).
const CLAVE_HECHO = DEMO ? 'amigo-secreto-demo-hecho:' : 'amigo-secreto-hecho:';

let datos = null;
let preferencias = crearPreferencias('');
let pantallaActual = 'bienvenida';
let modoSanti = false; // easter egg: no es parte del sorteo oficial
let girosActivos = 0; // ruletas girando en este momento

// Sesión (se abre con el RUT; nunca se guarda el RUT).
let actual = null; // nombre oficial de quien usa la página
let receptor = null; // a quién le regala
let tokenPref = null; // permite publicar pistas (propias y de sus mascotas)
let girado = false; // ya giró la ruleta del amigo secreto
let misMascotas = []; // [{ nombre, para }] mascotas de su hogar y a quién le regalan
let girosMascotas = []; // [bool] cuáles ruletas de mascotas ya giraron

let etiquetasRuleta = [];
let objetivoRuleta = null;

const bebe = () => datos?.modoSanti?.bebe ?? 'Santi';
const participante = (nombre) => datos.participantes.find((p) => p.nombre === nombre);
/** Nombre que se ve en pantalla: el apodo oficial o, en Modo Santi, como lo llama el Santi. */
const visible = (nombre) => (modoSanti ? participante(nombre)?.santi ?? nombre : nombre);
/** En Modo Santi todos los perritos son "Guauguau" (easter egg: para ver los reales hay que salir del modo). */
const GUAU = 'Guauguau';
const visibleMascota = (nombre) => (modoSanti ? GUAU : nombre);
const conPistas = () => preferencias.activo && Boolean(tokenPref);
const girando = () => girosActivos > 0;

// ---------- Navegación ----------

/** Vista anterior de cada pantalla, para el botón ←. */
function anterior(pantalla) {
  switch (pantalla) {
    case 'tutorial': return 'bienvenida';
    case 'nombres': return 'tutorial';
    case 'rut': return 'nombres';
    case 'ruleta': return 'rut';
    case 'mascotas': return 'ruleta';
    case 'resumen': return misMascotas.length ? 'mascotas' : 'ruleta';
    default: return null;
  }
}
// Volver hasta la pantalla del RUT (o antes) cierra la sesión.
const SIN_SESION = new Set(['bienvenida', 'tutorial', 'nombres', 'rut']);

function ir(pantalla) {
  pantallaActual = pantalla;
  $('#btn-inicio').hidden = pantalla === 'bienvenida';
  $('#btn-atras').hidden = !anterior(pantalla);
  $('.tarjeta').classList.toggle('ancha', pantalla === 'mascotas');
  for (const p of document.querySelectorAll('.pantalla')) p.classList.toggle('activa', p.id === `p-${pantalla}`);
  scrollTo({ top: 0 });
  document.querySelector(`#p-${pantalla} [tabindex="-1"]`)?.focus({ preventScroll: true });
  if (actual && receptor) guardarSesion();
}

function bloquear(si) {
  for (const id of ['#btn-santi', '#btn-inicio', '#btn-atras']) $(id).disabled = si;
}

// ---------- Sesión ----------

function guardarSesion() {
  try {
    sessionStorage.setItem(CLAVE_SESION, JSON.stringify({
      actual, receptor, token: tokenPref, girado, misMascotas, girosMascotas, pantalla: pantallaActual,
    }));
  } catch { /* navegación privada sin almacenamiento: la sesión vive solo en memoria */ }
}

function leerSesion() {
  try {
    const s = JSON.parse(sessionStorage.getItem(CLAVE_SESION) ?? 'null');
    if (s && participante(s.actual) && participante(s.receptor)) return s;
  } catch { /* nada guardado o ilegible */ }
  return null;
}

function marcarHecho() {
  try { localStorage.setItem(CLAVE_HECHO + actual, '1'); } catch { /* sin almacenamiento */ }
}

function yaHecho(nombre) {
  try { return localStorage.getItem(CLAVE_HECHO + nombre) === '1'; } catch { return false; }
}

/** Cierra la sesión. Con `conservarNombre` recuerda quién eres (al volver a la pantalla del RUT). */
function cerrarSesion({ conservarNombre = false } = {}) {
  if (!conservarNombre) actual = null;
  receptor = null;
  tokenPref = null;
  girado = false;
  misMascotas = [];
  girosMascotas = [];
  try { sessionStorage.removeItem(CLAVE_SESION); } catch { /* sin almacenamiento */ }
  $('#rut').value = '';
  $('#rut-error').textContent = '';
  $('#receptor').textContent = '';
  $('#pref-mia').value = '';
  $('#pref-estado').textContent = '';
  $('#prefs').hidden = true;
  $('#resultado').hidden = true;
  $('#columnas-mascotas').replaceChildren();
  $('#contenido-resumen').replaceChildren();
  pintarNombreActual();
}

function volver() {
  const destino = anterior(pantallaActual);
  if (girando() || !destino) return;
  if (SIN_SESION.has(destino)) cerrarSesion({ conservarNombre: destino === 'rut' });
  if (destino === 'ruleta') mostrarRuletaFinal();
  if (destino === 'mascotas') prepararMascotas();
  ir(destino);
}

function terminar() {
  if (girando()) return;
  cerrarSesion();
  ir('bienvenida');
}

// ---------- Utilidades de pantalla ----------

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

function frase(de, para, verbo = 'le regala a') {
  const p = document.createElement('p');
  p.className = 'frase';
  const a = document.createElement('strong');
  const b = document.createElement('strong');
  a.textContent = de;
  b.textContent = para;
  p.append(a, ` ${verbo} `, b);
  return p;
}

const listaNombres = (nombres) =>
  (nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres[0] ?? '');

// ---------- Modo Santi (easter egg) ----------

function aplicarModo() {
  document.body.classList.toggle('santi', modoSanti);
  $('#btn-santi').setAttribute('aria-pressed', String(modoSanti));
  const titulo = modoSanti
    ? datos.modoSanti?.titulo ?? `Amigo secreto según el ${bebe()}`
    : datos.evento?.titulo ?? 'Amigo secreto familiar';
  $('#titulo').textContent = titulo; // los saltos de línea se respetan (white-space: pre-line)
  document.title = titulo.replace(/\s*\n\s*/g, ' ');
  $('#icono').textContent = modoSanti ? '🍼' : '🎁';
  $('#bajada').textContent = modoSanti
    ? `Modo Santi activado: aquí todos se llaman como los llama el ${bebe()}. 👶`
    : BAJADA;
  pintarNombres();
  pintarNombreActual();
  if (pantallaActual === 'ruleta' && receptor) {
    if (!modoSanti && girado) mostrarRuletaFinal();
    else prepararRuleta();
  }
  if (pantallaActual === 'mascotas' && misMascotas.length) prepararMascotas();
  if (pantallaActual === 'resumen') pintarResumen();
}

function alternarModoSanti() {
  if (girando()) return;
  modoSanti = !modoSanti;
  aplicarModo();
}

function verOficial() {
  modoSanti = false;
  aplicarModo();
  $('#t-ruleta').focus({ preventScroll: true });
}

// ---------- Nombre y RUT ----------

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
    error.textContent = 'Escríbelo sin puntos ni guión, por ejemplo 123456789 (si termina en K, escríbela al final).';
    return;
  }
  if (!rutValido(rut)) {
    error.textContent = 'Ese RUT no es válido. Revisa el último dígito.';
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
    const contenido = JSON.parse(texto);
    receptor = contenido.para;
    misMascotas = contenido.mascotas ?? [];
    tokenPref = token;
    $('#rut').value = '';
    if (yaHecho(actual)) {
      // Ya hizo el sorteo en este dispositivo: directo al resumen (con botón para repetir).
      girado = true;
      girosMascotas = misMascotas.map(() => true);
      ir('resumen');
      pintarResumen();
    } else {
      girado = false;
      girosMascotas = misMascotas.map(() => false);
      prepararRuleta();
      ir('ruleta');
    }
  } finally {
    boton.disabled = false;
    boton.textContent = 'Comprobar';
  }
}

// ---------- Ruleta del amigo secreto ----------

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

/** La ruleta oficial ya girada, con el resultado a la vista (al volver o restaurar). */
function mostrarRuletaFinal() {
  prepararRuleta();
  if (modoSanti) return; // en Modo Santi queda la ruleta de broma, lista para girar
  girar($('#ruleta'), etiquetasRuleta.indexOf(objetivoRuleta), etiquetasRuleta.length, { instantaneo: true });
  mostrarResultado({ celebrar: false });
}

async function girarRuleta() {
  const boton = $('#btn-girar');
  girosActivos++;
  bloquear(true);
  boton.disabled = true;
  boton.textContent = '…';
  await girar($('#ruleta'), etiquetasRuleta.indexOf(objetivoRuleta), etiquetasRuleta.length);
  girosActivos--;
  bloquear(false);
  if (!modoSanti) {
    girado = true;
    guardarSesion();
  }
  mostrarResultado({ celebrar: true });
}

function mostrarResultado({ celebrar }) {
  $('#btn-girar').disabled = true;
  $('#btn-girar').textContent = modoSanti ? '👶' : '🎁';
  $('#receptor').textContent = modoSanti ? `${bebe()} 👶` : visible(receptor);
  $('#res-santi').hidden = !modoSanti;
  $('#res-oficial').hidden = modoSanti;
  mostrarEvento($('#evento-resultado'), modoSanti ? {} : datos.evento ?? {});
  $('#btn-seguir').textContent = misMascotas.length ? 'Espera, ¡hay más!' : 'Ver resumen final';
  $('#t-ruleta').hidden = true;
  $('#resultado').hidden = false;
  if (!modoSanti) cargarPreferencias();
  if (!celebrar) return;
  navigator.vibrate?.(200);
  lanzarConfeti($('#confeti'));
  $('#resultado').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function seguir() {
  if (misMascotas.length) {
    prepararMascotas();
    ir('mascotas');
  } else {
    irResumen();
  }
}

// ---------- Pistas de la persona (pantalla del resultado) ----------

async function cargarPreferencias() {
  const caja = $('#prefs');
  caja.hidden = !conPistas();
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

// Bloques de pistas reutilizables.
const lectorPersona = (nombre) => crearLector({
  titulo: `Pistas de ${visible(nombre)}`,
  cargar: () => preferencias.leer(nombre),
  vacio: `${visible(nombre)} todavía no deja pistas. Vuelve a mirar más adelante.`,
});
const lectorMascota = (mascota) => crearLector({
  titulo: `Pistas de ${visibleMascota(mascota)}`,
  cargar: () => preferencias.leerMascota(mascota),
  vacio: `${visibleMascota(mascota)} todavía no deja pistas. Vuelve a mirar más adelante.`,
});
const editorMascota = (mascota) => crearEditor({
  titulo: `Pistas de ${visibleMascota(mascota)}`,
  ayuda: `¿Qué le gustaría recibir a ${visibleMascota(mascota)}? Lo ven ambos dueños y quien le regale.`,
  placeholder: 'Ej.: juguetes que suenan, snacks de pollo, una cama nueva…',
  cargar: () => preferencias.leerMascota(mascota),
  guardar: (texto) => preferencias.guardarMascota(mascota, actual, tokenPref, texto),
  listo: `¡Listo! Quien le regale a ${visibleMascota(mascota)} ya puede ver sus pistas. 🐾`,
});

// ---------- Ruletas de mascotas ----------

function prepararMascotas() {
  const propias = new Set(misMascotas.map((m) => m.nombre));
  const candidatas = (datos.mascotas ?? []).map((m) => m.nombre).filter((n) => !propias.has(n));
  const nombres = misMascotas.map((m) => visibleMascota(m.nombre));
  $('#t-mascotas-1').textContent = 'La Marti dice: ¡los perritos también participan! 🐩🐾';
  $('#t-mascotas-2').textContent = nombres.length > 1
    ? `Giren la ruleta, ${listaNombres(nombres)}`
    : `Gira la ruleta, ${nombres[0]}`;
  const columnas = $('#columnas-mascotas');
  columnas.replaceChildren();
  columnas.classList.toggle('una', misMascotas.length === 1);

  misMascotas.forEach((mascota, i) => {
    const columna = document.createElement('div');
    columna.className = 'columna';
    const caja = document.createElement('div');
    caja.className = 'ruleta-caja chica';
    const puntero = document.createElement('div');
    puntero.className = 'puntero';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ruleta-svg');
    svg.setAttribute('viewBox', '-104 -104 208 208');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Ruleta de ${mascota.nombre}`);
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'centro';
    boton.textContent = 'Girar';
    caja.append(puntero, svg, boton);
    const nombre = document.createElement('p');
    nombre.className = 'nombre-mascota';
    nombre.textContent = `🐶 ${visibleMascota(mascota.nombre)}`;
    const resultado = document.createElement('div');
    resultado.className = 'resultado-mascota';
    resultado.hidden = true;
    columna.append(nombre, caja, resultado);
    columnas.append(columna);

    const etiquetas = barajar(candidatas); // nombres reales: definen dónde se detiene la ruleta
    dibujarRuleta(svg, etiquetas.map(visibleMascota));
    const destino = etiquetas.indexOf(mascota.para);

    const revelar = () => {
      boton.disabled = true;
      boton.textContent = '🐾';
      resultado.replaceChildren(frase(visibleMascota(mascota.nombre), visibleMascota(mascota.para)));
      resultado.hidden = false;
    };

    if (girosMascotas[i]) {
      girar(svg, destino, etiquetas.length, { instantaneo: true });
      revelar();
    } else {
      boton.addEventListener('click', async () => {
        boton.disabled = true;
        boton.textContent = '…';
        girosActivos++;
        bloquear(true);
        await girar(svg, destino, etiquetas.length);
        girosActivos--;
        if (!girando()) bloquear(false);
        girosMascotas[i] = true;
        guardarSesion();
        revelar();
        if (girosMascotas.every(Boolean)) {
          mostrarMascotasFinal();
          lanzarConfeti($('#confeti'));
          navigator.vibrate?.(200);
        }
      });
    }
  });
  if (girosMascotas.length && girosMascotas.every(Boolean)) mostrarMascotasFinal();
  else $('#btn-resumen').hidden = true;
}

/** Cuando giraron todas: título final, pistas de cada mascota sorteada y editor de las propias, por columna. */
function mostrarMascotasFinal() {
  $('#t-mascotas-1').textContent = '¡Listo! Así quedaron los regalos de tus perritos 🐾';
  $('#t-mascotas-2').textContent = 'Son independientes de a quién le regalan sus dueños.';
  const resultados = document.querySelectorAll('#columnas-mascotas .resultado-mascota');
  misMascotas.forEach((mascota, i) => {
    const caja = resultados[i];
    if (!caja || caja.querySelector('.caja-pref') || !conPistas()) return;
    caja.append(lectorMascota(mascota.para), editorMascota(mascota.nombre));
  });
  $('#btn-resumen').hidden = false;
}

// ---------- Resumen final ----------

function irResumen() {
  marcarHecho();
  ir('resumen');
  pintarResumen();
}

function seccion(titulo) {
  const s = document.createElement('section');
  s.className = 'bloque-resumen';
  const h = document.createElement('h3');
  h.textContent = titulo;
  s.append(h);
  return s;
}

function pintarResumen() {
  const cont = $('#contenido-resumen');
  cont.replaceChildren();
  pintarNombreActual();

  const evento = document.createElement('dl');
  evento.className = 'evento';
  mostrarEvento(evento, datos.evento ?? {});
  cont.append(evento);

  const amigo = seccion('🎁 Tu amigo secreto');
  amigo.append(frase('Tú', visible(receptor), 'le regalas a'));
  if (conPistas()) amigo.append(lectorPersona(receptor));
  cont.append(amigo);

  if (misMascotas.length) {
    const perritos = seccion('🐶 Tus perritos');
    for (const m of misMascotas) {
      perritos.append(frase(visibleMascota(m.nombre), visibleMascota(m.para)));
      if (conPistas()) perritos.append(lectorMascota(m.para));
    }
    cont.append(perritos);
  }

  if (conPistas()) {
    const editar = seccion(misMascotas.length ? 'Tus pistas y las de tus perritos' : 'Tus pistas');
    editar.classList.add('editar-pistas');
    // Un desplegable por editor, cerrados al inicio.
    const desplegable = (titulo, editor) => {
      const d = document.createElement('details');
      d.className = 'desplegable';
      const sum = document.createElement('summary');
      sum.textContent = titulo;
      d.append(sum, editor);
      return d;
    };
    editar.append(desplegable('✏️ Tus pistas', crearEditor({
      titulo: 'Tus pistas',
      ayuda: 'Lo que te gustaría recibir. La página se lo muestra a quien te regala.',
      placeholder: 'Ej.: libros, talla M, nada de chocolates',
      cargar: () => preferencias.leer(actual),
      guardar: (texto) => preferencias.guardar(actual, tokenPref, texto),
      listo: '¡Listo! Tu amigo secreto ya puede ver tus pistas. 🎁',
    })));
    for (const m of misMascotas) {
      editar.append(desplegable(`🐶 Pistas de ${visibleMascota(m.nombre)}`, editorMascota(m.nombre)));
    }
    cont.append(editar);
    cont.append(tarjetaCorreo());
  }
}

/** Tarjeta final: envía una copia del resumen (amigo secreto, perritos y pistas) al correo que se indique. */
function tarjetaCorreo() {
  const caja = seccion('📧 Recibe una copia por correo');
  caja.classList.add('tarjeta-correo');
  const form = document.createElement('form');
  form.className = 'form-correo';
  form.noValidate = true;
  const etiqueta = document.createElement('label');
  etiqueta.className = 'oculto';
  etiqueta.htmlFor = 'correo';
  etiqueta.textContent = 'Tu correo';
  const entrada = document.createElement('input');
  entrada.id = 'correo';
  entrada.type = 'email';
  entrada.autocomplete = 'email';
  entrada.inputMode = 'email';
  entrada.placeholder = 'tucorreo@gmail.com';
  entrada.maxLength = 120;
  const estado = document.createElement('p');
  estado.className = 'estado';
  estado.setAttribute('role', 'status');
  const boton = document.createElement('button');
  boton.type = 'submit';
  boton.className = 'btn btn-sec';
  boton.textContent = 'Enviar copia';
  form.append(etiqueta, entrada, estado, boton);
  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const correo = entrada.value.trim();
    estado.classList.remove('error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(correo)) {
      estado.textContent = 'Revisa el correo: debe ser algo como nombre@gmail.com.';
      estado.classList.add('error');
      return;
    }
    boton.disabled = true;
    estado.textContent = 'Enviando…';
    try {
      await preferencias.enviarCorreo({
        nombre: actual,
        token: tokenPref,
        correo,
        receptor,
        mascotas: misMascotas.map((m) => ({ nombre: m.nombre, para: m.para })),
      });
      estado.textContent = preferencias.demo
        ? `Modo demo: aquí se habría enviado a ${correo}.`
        : `¡Listo! Revisa ${correo} (y la carpeta de spam, por si acaso).`;
    } catch (error) {
      estado.textContent = `No se pudo enviar: ${error.message}`;
      estado.classList.add('error');
    } finally {
      boton.disabled = false;
    }
  });
  caja.append(form);
  return caja;
}

function repetir() {
  if (girando()) return;
  girado = false;
  girosMascotas = misMascotas.map(() => false);
  prepararRuleta();
  ir('ruleta');
}

// ---------- Inicio ----------

/** URL del servicio de preferencias (config.json). En demo solo se usa el servidor de prueba local. */
async function urlPreferencias() {
  try {
    const config = await (await fetch('config.json', { cache: 'no-store' })).json();
    const url = config.preferenciasUrl ?? '';
    // En el demo publicado, pistas de prueba en el navegador; en local, el servidor de prueba (/api/...).
    return DEMO && !url.startsWith('/') ? 'demo' : url;
  } catch {
    return DEMO ? 'demo' : '';
  }
}

/** Si la pestaña ya tenía una sesión (por ejemplo, tras una recarga), vuelve donde estaba sin pedir el RUT. */
function restaurarSesion() {
  const s = leerSesion();
  if (!s) return;
  actual = s.actual;
  receptor = s.receptor;
  tokenPref = s.token;
  girado = Boolean(s.girado);
  misMascotas = Array.isArray(s.misMascotas) ? s.misMascotas : [];
  girosMascotas = Array.isArray(s.girosMascotas) ? s.girosMascotas : misMascotas.map(() => false);
  pintarNombreActual();
  if (s.pantalla === 'resumen') {
    ir('resumen');
    pintarResumen();
  } else if (s.pantalla === 'mascotas' && misMascotas.length) {
    prepararMascotas();
    ir('mascotas');
  } else if (girado) {
    mostrarRuletaFinal();
    ir('ruleta');
  } else {
    prepararRuleta();
    ir('ruleta');
  }
}

/** Copos de nieve cayendo detrás de la tarjeta (se omiten si el sistema pide reducir el movimiento). */
function nevar() {
  const capa = $('#nieve');
  if (!capa || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cuantos = innerWidth < 600 ? 28 : 50;
  for (let i = 0; i < cuantos; i++) {
    const c = document.createElement('span');
    c.className = 'copo';
    c.textContent = Math.random() < 0.5 ? '❄' : '•';
    c.style.left = `${Math.random() * 100}%`;
    c.style.fontSize = `${7 + Math.random() * 12}px`;
    c.style.opacity = String(0.5 + Math.random() * 0.5);
    c.style.animationDuration = `${8 + Math.random() * 10}s`;
    c.style.animationDelay = `${-Math.random() * 18}s`;
    c.style.setProperty('--d', `${-40 + Math.random() * 80}px`);
    capa.append(c);
  }
}

async function iniciar() {
  nevar();
  for (const boton of document.querySelectorAll('[data-ir]')) {
    boton.addEventListener('click', () => ir(boton.dataset.ir));
  }
  $('#form-rut').addEventListener('submit', comprobarRut);
  $('#btn-girar').addEventListener('click', girarRuleta);
  $('#btn-seguir').addEventListener('click', seguir);
  $('#btn-resumen').addEventListener('click', irResumen);
  $('#btn-terminar').addEventListener('click', terminar);
  $('#btn-repetir').addEventListener('click', repetir);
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
