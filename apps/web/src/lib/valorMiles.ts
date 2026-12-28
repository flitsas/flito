// Épica #15136 — valor entero COP con punto de miles (solo UI).
// El API recibe el entero. No admite decimales: la coma no es decimal ni miles.

export const PLACEHOLDER_VALOR_MILES = '236.700';

export const MSG_VALOR_COMA = 'La coma no separa los miles. Usa el punto: 236.700.';
export const MSG_VALOR_AGRUPACION = 'Ese punto no separa miles. Escribe 236.700 o 236700.';
export const MSG_VALOR_CARACTERES = 'Escribe el valor con números. El punto separa los miles: 236.700.';
export const MSG_VALOR_CERO = 'El valor debe ser mayor que cero.';

export type ValidacionValorMiles = { ok: true; valor: number } | { ok: false; mensaje: string };

/** `236700` → `236.700`. Nunca deja un punto al final. */
export function formatearMiles(entero: number | string): string {
  const digitos = String(entero).replace(/\D/g, '');
  if (!digitos) return '';
  return digitos.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function agrupacionMilesValida(texto: string): boolean {
  const t = texto.trim();
  if (t === '') return false;
  if (/^\d+$/.test(t)) return true;
  return /^\d{1,3}(\.\d{3})+$/.test(t);
}

const contarPuntos = (texto: string) => texto.split('.').length - 1;

/**
 * Mientras se escribe: dígitos → grupos de 3.
 * `anterior` es lo que mostraba el campo: sirve para distinguir el punto que escribe la persona
 * del que pone el campo. El texto se deja tal cual (y `validarValorMiles` decide) cuando:
 * trae coma u otros caracteres; es un pegado con agrupación inválida; trae más puntos que
 * `anterior` (la persona escribió uno); o conserva un punto y `anterior` no era el formato del
 * campo (se está editando un punto propio). Así teclear `236.70` queda `236.70`, mientras que
 * añadir o borrar dígitos sobre `236.700` reagrupa (`2.367.000`, `23.670`).
 */
export function alEscribirValorMiles(texto: string, anterior: string, inputType?: string): string {
  if (texto.includes(',') || /[^\d.]/.test(texto)) return texto;
  const pegado = inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
  if (pegado && texto.includes('.') && !agrupacionMilesValida(texto)) return texto;
  if (contarPuntos(texto) > contarPuntos(anterior)) return texto;
  const anteriorPropio = anterior.includes('.') && anterior !== formatearMiles(anterior);
  if (anteriorPropio && texto.includes('.')) return texto;
  return formatearMiles(texto);
}

export function validarValorMiles(texto: string): ValidacionValorMiles {
  const t = texto.trim();
  if (t === '') return { ok: false, mensaje: MSG_VALOR_CERO };
  if (t.includes(',')) return { ok: false, mensaje: MSG_VALOR_COMA };
  if (/[^\d.]/.test(t)) return { ok: false, mensaje: MSG_VALOR_CARACTERES };
  if (t.includes('.') && !agrupacionMilesValida(t)) return { ok: false, mensaje: MSG_VALOR_AGRUPACION };
  if (!agrupacionMilesValida(t) && !/^\d+$/.test(t)) return { ok: false, mensaje: MSG_VALOR_CARACTERES };
  const entero = Number(t.replace(/\./g, ''));
  if (!Number.isFinite(entero) || entero <= 0 || !Number.isInteger(entero)) {
    return { ok: false, mensaje: MSG_VALOR_CERO };
  }
  return { ok: true, valor: entero };
}

export function toastValorGuardado(entero: number): string {
  return `Se guardó ${formatearMiles(entero)}. El número es ${entero}.`;
}

const CONCEPTOS_CON_AVISO = ['soat', 'impuesto', 'derecho'];

/** Antepone «Se guardó …» a `resto` en SOAT, impuesto o derecho con valor válido; si no, deja `resto` igual. */
export function avisoConValorGuardado(concepto: string, texto: string | undefined, resto: string): string {
  const v = validarValorMiles(texto ?? '');
  return CONCEPTOS_CON_AVISO.includes(concepto) && v.ok ? `${toastValorGuardado(v.valor)} ${resto}` : resto;
}

/** Pista en vivo bajo el campo cuando el texto ya es un entero válido. */
export function pistaValorMiles(texto: string): string | null {
  const v = validarValorMiles(texto);
  if (!v.ok) return null;
  return `Se guarda ${v.valor}. En pantalla: ${formatearMiles(v.valor)}.`;
}

export function rotuloValorMiles(concepto: string | null | undefined): string {
  if (concepto === 'soat') return 'Valor del SOAT';
  if (concepto === 'impuesto') return 'Valor del impuesto';
  if (concepto === 'derecho') return 'Valor del soporte';
  return 'Valor';
}

/** Lo leído por OCR, para pintar con punto de miles si ya es un entero válido. */
export function textoValorMilesInicial(crudo: string | null | undefined): string {
  if (!crudo?.trim()) return crudo ?? '';
  const v = validarValorMiles(crudo);
  return v.ok ? formatearMiles(v.valor) : crudo;
}
