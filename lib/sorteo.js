// Sorteo de amigo secreto con reglas. Función pura: el azar se inyecta para poder probarla.

const MAX_INTENTOS = 200_000;

function barajar(lista, azar) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = azar(i + 1);
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

/** Verifica que la configuración tenga sentido. Lanza un Error con un mensaje claro si no. */
export function validarReglas(nombres, reglas = {}) {
  if (nombres.length < 3) throw new Error('Se necesitan al menos 3 participantes.');
  if (new Set(nombres).size !== nombres.length) throw new Error('Hay nombres repetidos.');
  for (const par of reglas.prohibidos ?? []) {
    if (!Array.isArray(par) || par.length !== 2) throw new Error(`Regla mal escrita: ${JSON.stringify(par)}`);
    for (const nombre of par) {
      if (!nombres.includes(nombre)) throw new Error(`La regla menciona a "${nombre}", que no está en la lista.`);
    }
  }
}

/** true si la asignación cumple todas las reglas. `asignacion` es un Map dador -> receptor. */
export function cumpleReglas(nombres, asignacion, reglas = {}) {
  const receptores = new Set(asignacion.values());
  if (asignacion.size !== nombres.length || receptores.size !== nombres.length) return false;
  for (const dador of nombres) {
    const receptor = asignacion.get(dador);
    if (!receptor || receptor === dador || !nombres.includes(receptor)) return false;
  }
  for (const [a, b] of reglas.prohibidos ?? []) {
    if (asignacion.get(a) === b || asignacion.get(b) === a) return false;
  }
  if (reglas.cicloUnico) {
    let actual = nombres[0];
    for (let paso = 1; paso < nombres.length; paso++) {
      actual = asignacion.get(actual);
      if (actual === nombres[0]) return false;
    }
  }
  return true;
}

/**
 * Sortea quién le regala a quién.
 * reglas.prohibidos: pares [a, b] que no se regalan entre sí (en ningún sentido).
 * reglas.cicloUnico: si es true, forma una sola cadena A -> B -> ... -> A.
 * azar(n): entero aleatorio en [0, n).
 */
export function sortear(nombres, reglas = {}, azar) {
  validarReglas(nombres, reglas);
  for (let intento = 0; intento < MAX_INTENTOS; intento++) {
    const asignacion = new Map();
    if (reglas.cicloUnico) {
      const orden = barajar(nombres, azar);
      orden.forEach((dador, i) => asignacion.set(dador, orden[(i + 1) % orden.length]));
    } else {
      const receptores = barajar(nombres, azar);
      nombres.forEach((dador, i) => asignacion.set(dador, receptores[i]));
    }
    if (cumpleReglas(nombres, asignacion, reglas)) return asignacion;
  }
  throw new Error('Con estas reglas no hay sorteo posible. Revisa los pares prohibidos.');
}
