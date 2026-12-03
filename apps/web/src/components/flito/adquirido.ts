// Épica #14596 (ADR-0055): copy único de la marca «adquirido sin soporte» (SOAT, impuestos y derechos).
// Cualquier vista que la pinte la importa de aquí: nada de texto literal duplicado en componentes.
// La marca es derivada (la calcula el API) y no sustituye «Valor pagado», que sigue naciendo de la factura.

/** Rótulo del chip que va junto a «Valor pagado» cuando el concepto está adquirido y sin comprobante. */
export const ETIQUETA_ADQUIRIDO_SIN_SOPORTE = 'Adquirido · falta comprobante';

/**
 * Detalle de la marca: cuándo confirmó el RUNT la compra. `fecha` llega ya formateada por la vista
 * (el formato de fecha de cada pantalla no es asunto de este módulo).
 */
export function detalleAdquiridoSinSoporte(fecha: string): string {
  return `Confirmado en el RUNT el ${fecha}; falta cargar el comprobante`;
}
