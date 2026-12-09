// Validación y normalización de RUT chileno. Se usa igual en el navegador y en Node.

/** Devuelve el RUT como "12345678-9" (K mayúscula), o null si no tiene forma de RUT. */
export function normalizarRut(entrada) {
  const limpio = String(entrada ?? '').replace(/[.\s-]/g, '').toUpperCase();
  if (!/^\d{6,8}[\dK]$/.test(limpio)) return null;
  return `${limpio.slice(0, -1).replace(/^0+/, '')}-${limpio.slice(-1)}`;
}

/** Dígito verificador (módulo 11) de un cuerpo de RUT. */
export function digitoVerificador(cuerpo) {
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  if (resto === 11) return '0';
  if (resto === 10) return 'K';
  return String(resto);
}

/** true si la entrada es un RUT con dígito verificador correcto. */
export function rutValido(entrada) {
  const rut = normalizarRut(entrada);
  if (!rut) return false;
  const [cuerpo, dv] = rut.split('-');
  return digitoVerificador(cuerpo) === dv;
}
