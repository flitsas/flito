// Bug #14908 (Épica #14783, ADR-0052, decisión de David del 9-dic-2026) — comparación liquidación ↔ pago de un impuesto.
//
// Regla: el PAGO (`recibo_impuesto`) que se carga por fase o se reemplaza tiene que coincidir con `valor_liquidado` dentro de
// la tolerancia de la compañía (`clients.flito_tolerancia_valor_impuesto`, 0 = exacto), SIN mirar el flag del organismo
// (`flitoDiferenciaValorActiva`, que sigue gobernando solo la marca blanda de la carga masiva y del recibo de caja):
//   - sin `valor_liquidado`                     → nada que comparar: se acepta (como antes)
//   - con `valor_liquidado` y pago no legible   → `valor_no_legible` (no se puede validar; se pide copia legible)
//   - |pago − liquidado| > tolerancia           → `valor_no_coincide` (nada se escribe)
//   - dentro de la tolerancia                   → se acepta
// Reemplazar la LIQUIDACIÓN con un valor distinto sí se permite: deja la marca y el aviso (`flito-impuestos.valor-cambio.ts`).
// Funciones puras: sin base, sin PII (los textos solo citan valores en pesos).
import { CampoImpuesto, type ExtraccionImpuesto, type RechazoValorComprobante } from '@operaciones/shared-types';

const aNumeroFinito = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * ¿`a` y `b` difieren en valor absoluto más que `tolerancia`? Una tolerancia vacía o inválida vale 0 (exacto). Si alguno
 * de los dos no es un número finito no hay comparación posible y devuelve false: quien llama decide qué hacer con eso.
 */
export function difiereMasQueTolerancia(a: string | number | null, b: string | number | null, tolerancia: string | number | null): boolean {
  const x = aNumeroFinito(a);
  const y = aNumeroFinito(b);
  if (x === null || y === null) return false;
  const tol = aNumeroFinito(tolerancia) ?? 0;
  return Math.abs(x - y) > tol;
}

/** `1250000.00` → `$1.250.000` (pesos sin decimales, separador de miles con punto). Sin depender del ICU del runtime. */
export function formatoPesos(valor: string | number): string {
  const n = aNumeroFinito(valor);
  if (n === null) return String(valor);
  const entero = Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 ? '-' : ''}$${entero}`;
}

export const DETALLE_VALOR_NO_LEGIBLE =
  'No se pudo leer el valor del pago para compararlo con la liquidación; carga una copia legible.';

export const detalleValorNoCoincide = (pago: string | number, liquidado: string | number): string =>
  `El valor del pago (${formatoPesos(pago)}) no coincide con el de la liquidación (${formatoPesos(liquidado)}). ` +
  'Carga un pago por el valor liquidado o reemplaza primero la liquidación.';

export interface RechazoPorValor { resultado: RechazoValorComprobante; detalle: string; valorPago: string | null }

/**
 * El veredicto de valor de un PAGO frente a la liquidación del impuesto. `null` = se acepta. Usa el valor total del OCR
 * solo si se leyó con confianza (el `confiable` ya re-marcado con el umbral del organismo).
 */
export function rechazoPorValorDelPago(
  extraccion: ExtraccionImpuesto, valorLiquidado: string | null, tolerancia: string | null,
): RechazoPorValor | null {
  if (aNumeroFinito(valorLiquidado) === null) return null;
  const total = extraccion[CampoImpuesto.VALOR_TOTAL];
  const pago = total?.confiable ? aNumeroFinito(total.valor) : null;
  if (pago === null) return { resultado: 'valor_no_legible', detalle: DETALLE_VALOR_NO_LEGIBLE, valorPago: null };
  if (!difiereMasQueTolerancia(pago, valorLiquidado, tolerancia)) return null;
  return { resultado: 'valor_no_coincide', detalle: detalleValorNoCoincide(pago, valorLiquidado!), valorPago: String(pago) };
}
