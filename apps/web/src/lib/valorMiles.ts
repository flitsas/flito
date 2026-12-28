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

/**
 * Mientras se escribe: dígitos → grupos de 3.
 * Un pegado con agrupación inválida (`236.70`) se deja tal cual para bloquear al guardar.
 */
export function alEscribirValorMiles(texto: string, inputType?: string): string {
  if (texto.includes(',') || /[^\d.,]/.test(texto)) return texto;
  const pegado = inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
  if (pegado && texto.includes('.') && !agrupacionMilesValida(texto.trim())) return texto;
  const digitos = texto.replace(/\./g, '');
  if (!digitos) return '';
  if (!/^\d+$/.test(digitos)) return texto;
  return formatearMiles(digitos);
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
