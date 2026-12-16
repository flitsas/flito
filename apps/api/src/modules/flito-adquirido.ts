// FLITO «adquirido» (Épica #14596, ADR-0055 §3-4): construye el bloque `adquiridoEn` / `sinSoporte` que los
// DTO de SOAT, impuestos y derechos exponen a la pantalla.
//
// Solo LECTURA. «Adquirido» lo escribe el detector (Bloque 2); aquí la marca se DERIVA en cada lectura, nunca
// se persiste. El predicado de SOAT e impuestos vive en shared-types (`adquiridoSinSoporte`) para que API y web
// no lo reimplementen. Derechos tiene su propia regla: depende de la existencia de `flito_derechos_tramite`.

import { adquiridoSinSoporte, type ConceptoAdquirido } from '@operaciones/shared-types';

/** Instante tal como llega de Drizzle (`timestamptz` → Date) o ya serializado. */
type Instante = Date | string | null | undefined;

function aIsoONull(v: Instante): string | null {
  if (v == null) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

/**
 * SOAT e impuestos. `sinSoporte` = `adquirido_en` poblado Y estado no `pagado` ni `descartado`.
 * Sin `adquirido_en` devuelve `{ adquiridoEn: null, sinSoporte: false }`.
 */
export function conceptoAdquirido(estado: string | null | undefined, adquiridoEn: Instante): ConceptoAdquirido {
  const iso = aIsoONull(adquiridoEn);
  return { adquiridoEn: iso, sinSoporte: adquiridoSinSoporte(estado, iso) };
}

/**
 * Derechos. `sinSoporte` = `adquirido_en` poblado Y no existe `flito_derechos_tramite` para el trámite
 * (la existencia de la fila de derechos ES el soporte, ADR-0055 §3).
 */
export function conceptoAdquiridoDerecho(adquiridoEn: Instante, tieneSoporte: boolean): ConceptoAdquirido {
  const iso = aIsoONull(adquiridoEn);
  return { adquiridoEn: iso, sinSoporte: iso !== null && !tieneSoporte };
}
