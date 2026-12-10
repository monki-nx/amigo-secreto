// Cifrado de cada resultado con el RUT de su dueño (PBKDF2-SHA256 + AES-GCM).
// Usa WebCrypto, que existe igual en el navegador y en Node 20+.

export const ITERACIONES = 600_000;

const codificador = new TextEncoder();
const decodificador = new TextDecoder();

const aBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const deBase64 = (texto) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

async function derivarClave(rut, sal, iteraciones) {
  const base = await crypto.subtle.importKey('raw', codificador.encode(rut), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Cifra `texto` con el RUT normalizado. El nombre del dueño va como dato asociado:
 * un sobre solo se abre bajo el nombre para el que se generó.
 */
export async function cifrar(rut, nombre, texto, iteraciones = ITERACIONES) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const clave = await derivarClave(rut, sal, iteraciones);
  const cifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: codificador.encode(nombre) },
    clave,
    codificador.encode(texto),
  );
  return { sal: aBase64(sal), iv: aBase64(iv), cifrado: aBase64(new Uint8Array(cifrado)) };
}

/** Devuelve el texto descifrado, o null si el RUT (o el nombre) no corresponde. */
export async function descifrar(rut, nombre, sobre, iteraciones = ITERACIONES) {
  const clave = await derivarClave(rut, deBase64(sobre.sal), iteraciones);
  try {
    const texto = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: deBase64(sobre.iv), additionalData: codificador.encode(nombre) },
      clave,
      deBase64(sobre.cifrado),
    );
    return decodificador.decode(texto);
  } catch {
    return null;
  }
}

/**
 * Token para publicar preferencias: PBKDF2(RUT, sal propia). Es distinto de la clave de descifrado.
 * El servidor de preferencias solo conoce SHA-256(token), publicado en datos.json.
 */
export async function derivarToken(rut, salBase64, iteraciones = ITERACIONES) {
  const base = await crypto.subtle.importKey('raw', codificador.encode(rut), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: deBase64(salBase64), iterations: iteraciones },
    base,
    256,
  );
  return aHex(new Uint8Array(bits));
}

export async function sha256Hex(texto) {
  return aHex(new Uint8Array(await crypto.subtle.digest('SHA-256', codificador.encode(texto))));
}

export function salAleatoria() {
  return aBase64(crypto.getRandomValues(new Uint8Array(16)));
}

function aHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
