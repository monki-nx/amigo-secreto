// Bloques reutilizables de pistas de regalo: uno para leer las de otro y uno para editar las propias
// (de una persona o de una mascota). Todo el texto entra con textContent.

import { MAX_PREFERENCIA } from './preferencias.js';

function el(tag, clase, texto) {
  const nodo = document.createElement(tag);
  if (clase) nodo.className = clase;
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

/** Caja de solo lectura: "Pistas de X" + el texto (o un aviso si no hay). */
export function crearLector({ titulo, cargar, vacio }) {
  const caja = el('div', 'caja-pref');
  const parrafo = el('p', 'pref-texto', 'Cargando…');
  caja.append(el('h3', '', titulo), parrafo);
  cargar().then(
    (texto) => {
      if (texto.trim()) {
        parrafo.textContent = texto;
      } else {
        parrafo.textContent = vacio;
        parrafo.classList.add('vacio');
      }
    },
    () => {
      parrafo.textContent = 'No se pudieron cargar las pistas. Intenta de nuevo más tarde.';
      parrafo.classList.add('vacio');
    },
  );
  return caja;
}

let contador = 0;

/** Formulario para escribir y publicar pistas. `guardar(texto)` debe lanzar un Error si falla. */
export function crearEditor({ titulo, ayuda, placeholder, cargar, guardar, listo }) {
  const id = `pistas-${++contador}`;
  const form = el('form', 'caja-pref');
  const area = el('textarea');
  area.id = id;
  area.maxLength = MAX_PREFERENCIA;
  area.rows = 3;
  area.placeholder = placeholder ?? '';
  const etiqueta = el('label', 'oculto', titulo);
  etiqueta.htmlFor = id;
  const cuenta = el('p', 'contador', `0/${MAX_PREFERENCIA}`);
  const estado = el('p', 'estado');
  estado.setAttribute('role', 'status');
  const boton = el('button', 'btn btn-sec', 'Publicar');
  boton.type = 'submit';
  form.append(el('h3', '', titulo));
  if (ayuda) form.append(el('p', 'ayuda', ayuda));
  form.append(etiqueta, area, cuenta, estado, boton);

  const actualizar = () => { cuenta.textContent = `${area.value.length}/${MAX_PREFERENCIA}`; };
  const rotular = (texto) => { boton.textContent = texto.trim() ? 'Actualizar' : 'Publicar'; };
  area.addEventListener('input', actualizar);
  cargar().then((texto) => { area.value = texto; actualizar(); rotular(texto); }, () => {});

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const texto = area.value.trim().slice(0, MAX_PREFERENCIA);
    boton.disabled = true;
    estado.textContent = 'Publicando…';
    estado.classList.remove('error');
    try {
      await guardar(texto);
      estado.textContent = texto ? listo : 'Listo: se borraron las pistas.';
      rotular(texto);
    } catch (error) {
      estado.textContent = `No se pudo publicar: ${error.message}`;
      estado.classList.add('error');
    } finally {
      boton.disabled = false;
    }
  });
  return form;
}
