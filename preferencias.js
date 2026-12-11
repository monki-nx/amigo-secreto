// Cliente del servicio de preferencias de regalo (Google Apps Script + Google Sheet).
// El servicio no sabe quién le regala a quién: solo guarda "nombre -> texto".
// Leer es libre; escribir exige el token que se deriva del RUT (el servicio compara su SHA-256).

export const MAX_PREFERENCIA = 500;

/**
 * Pistas de prueba para el demo publicado: se guardan solo en este navegador (localStorage), sin tocar la planilla
 * real ni verificar tokens.
 */
function crearPreferenciasDemo() {
  const clave = (k) => `amigo-secreto-demo-pistas:${k}`;
  const leer = async (k) => { try { return localStorage.getItem(clave(k)) ?? ''; } catch { return ''; } };
  const guardar = async (k, texto) => {
    try { localStorage.setItem(clave(k), texto.slice(0, MAX_PREFERENCIA)); } catch { throw new Error('el navegador no permite guardar.'); }
  };
  return {
    activo: true,
    leer: (nombre) => leer(nombre),
    leerMascota: (mascota) => leer(`mascota:${mascota}`),
    guardar: (nombre, _token, texto) => guardar(nombre, texto),
    guardarMascota: (mascota, _autor, _token, texto) => guardar(`mascota:${mascota}`, texto),
    demo: true,
    // En el demo no se envía ningún correo.
    enviarCorreo: async () => { await new Promise((r) => setTimeout(r, 400)); },
  };
}

export function crearPreferencias(url) {
  if (url === 'demo') return crearPreferenciasDemo();
  const activo = Boolean(url);

  async function pedir(respuesta) {
    let cuerpo;
    try {
      cuerpo = await respuesta.json();
    } catch {
      throw new Error('El servicio de preferencias no respondió bien.');
    }
    if (!respuesta.ok || !cuerpo.ok) throw new Error(cuerpo.error ?? 'El servicio de preferencias falló.');
    return cuerpo;
  }

  return {
    activo,
    async leer(nombre) {
      const respuesta = await fetch(`${url}?nombre=${encodeURIComponent(nombre)}`, { cache: 'no-store' });
      return (await pedir(respuesta)).texto ?? '';
    },
    async leerMascota(mascota) {
      const respuesta = await fetch(`${url}?mascota=${encodeURIComponent(mascota)}`, { cache: 'no-store' });
      return (await pedir(respuesta)).texto ?? '';
    },
    /** Pistas de una mascota: las escribe uno de sus dueños (autor) con su propio token. */
    async guardarMascota(mascota, autor, token, texto) {
      const respuesta = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ mascota, autor, token, texto: texto.slice(0, MAX_PREFERENCIA) }),
      });
      await pedir(respuesta);
    },
    /** Pide al servicio que envíe el resumen final al correo indicado. */
    async enviarCorreo({ nombre, token, correo, receptor, mascotas }) {
      const respuesta = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ accion: 'correo', nombre, token, correo, receptor, mascotas }),
      });
      await pedir(respuesta);
    },
    async guardar(nombre, token, texto) {
      // Cuerpo como texto plano: así el navegador no hace preflight CORS (Apps Script no lo soporta).
      const respuesta = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ nombre, token, texto: texto.slice(0, MAX_PREFERENCIA) }),
      });
      await pedir(respuesta);
    },
  };
}
