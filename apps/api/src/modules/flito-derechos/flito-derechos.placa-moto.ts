// FLITO Derechos — corrección DETERMINISTA de la placa de moto tras el OCR (Bug #15068, Ítem 5).
//
// El OCR confunde con frecuencia la ÚLTIMA posición de una placa de moto (3 letras + 2 dígitos + 1 LETRA)
// con un dígito parecido: «IXC15I» se lee «IXC151». Una placa de auto (LLLDDD) y una de moto (LLLDDL)
// comparten los primeros cinco caracteres, así que el patrón solo no decide: hace falta EVIDENCIA de que
// el vehículo es una moto (la clase leída en el documento o un trámite ya conocido con esa placa). Sin
// evidencia NO se adivina: la placa queda como salió y se marca dudosa para revisión humana.
//
// Módulo puro (sin BD): el cruce con trámites conocidos lo hace el servicio y usa `placaMotoEquivalente`.

const DIGITO_A_LETRA: Readonly<Record<string, string>> = { '1': 'I', '0': 'O', '8': 'B', '5': 'S', '2': 'Z', '6': 'G' };

const PATRON_AUTO = /^[A-Z]{3}\d{3}$/;
const PATRON_MOTO = /^[A-Z]{3}\d{2}[A-Z]$/;
const CINCO_PRIMEROS = /^[A-Z]{3}\d{2}$/;

const normalizar = (p: string): string => p.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const esPlacaAuto = (p: string): boolean => PATRON_AUTO.test(normalizar(p));
export const esPlacaMoto = (p: string): boolean => PATRON_MOTO.test(normalizar(p));

/** ¿La clase leída en el documento es una motocicleta? («MOTOCICLETA», «MOTO», «MOTOCARRO» no cuenta.) */
export function claseEsMoto(clase: string | null | undefined): boolean {
  const c = (clase ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  return /\bMOTO(CICLETA)?\b/.test(c) && !/MOTOCARRO|MOTOTRICICLO|CUATRIMOTO/.test(c);
}

/**
 * La placa de moto que resultaría de leer la última posición como letra, o `null` si la placa no
 * tiene la forma «LLLDD + dígito parecido a letra». No decide por sí sola: es solo la propuesta.
 */
export function placaMotoEquivalente(placa: string): string | null {
  const p = normalizar(placa);
  if (!PATRON_AUTO.test(p)) return null;
  const letra = DIGITO_A_LETRA[p[5]];
  if (!letra || !CINCO_PRIMEROS.test(p.slice(0, 5))) return null;
  return `${p.slice(0, 5)}${letra}`;
}

export interface CorreccionPlaca {
  /** La placa a usar en el cruce (corregida o la original normalizada). */
  placa: string;
  /** La placa como la entregó el OCR, normalizada. */
  original: string;
  corregida: boolean;
  /** Pudo ser moto (última posición parecida a letra) pero no hay evidencia: no se adivinó. */
  dudosa: boolean;
}

/**
 * Corrige la placa con la evidencia del DOCUMENTO (la clase). Patrón válido de moto → no se toca.
 * Patrón de auto con última posición ambigua: solo pasa a moto si la clase es motocicleta.
 */
export function corregirPlacaPorClase(placaOcr: string, clase: string | null | undefined): CorreccionPlaca {
  const original = normalizar(placaOcr);
  const base: CorreccionPlaca = { placa: original, original, corregida: false, dudosa: false };
  const alterna = placaMotoEquivalente(original);
  if (!alterna) return base;
  if (claseEsMoto(clase)) return { ...base, placa: alterna, corregida: true };
  return { ...base, dudosa: true };
}
