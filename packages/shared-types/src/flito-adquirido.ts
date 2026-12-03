// Épica #14596 (ADR-0055): «adquirido» separado de «valor pagado».
// «Adquirido» = el RUNT confirma que el concepto (SOAT, impuesto o derecho) se compró. No exige soporte.
// «Valor pagado» / `pagado` sigue naciendo solo de la factura (RN-03). Son hechos ortogonales: el adquirido
// no es un estado nuevo y no toca `estado`.

/** Fuente que confirma la compra. Vocabulario cerrado: cada concepto tiene la suya. */
export const FUENTES_ADQUIRIDO = ['runt_vigencia', 'runt_impuesto', 'runt_derecho'] as const;
export type FuenteAdquirido = (typeof FUENTES_ADQUIRIDO)[number];

/** Lo que la API expone de un concepto respecto de su compra. */
export interface ConceptoAdquirido {
  /** Instante ISO en que el RUNT confirmó la compra; `null` si no consta. */
  adquiridoEn: string | null;
  /** `true` cuando está adquirido y todavía no tiene soporte (ver `adquiridoSinSoporte`). */
  sinSoporte: boolean;
}

/** Estados en los que el concepto ya no está «adquirido sin soporte»: o ya se pagó, o se descartó. */
const ESTADOS_FUERA_DE_MARCA_ADQUIRIDO: readonly string[] = ['pagado', 'descartado'];

/**
 * Predicado puro de la marca «adquirido sin soporte» (ADR-0055, derivado, nunca persistido).
 * Aplica a SOAT e impuestos: `adquirido_en` poblado y el estado no es `pagado` ni `descartado`.
 * Derechos no usa este predicado: su marca depende de la cola `flito_derechos_por_verificar`
 * y de la ausencia de `flito_derechos_tramite`.
 */
export function adquiridoSinSoporte(
  estado: string | null | undefined,
  adquiridoEn: string | null | undefined,
): boolean {
  return adquiridoEn != null && !ESTADOS_FUERA_DE_MARCA_ADQUIRIDO.includes(estado ?? '');
}
