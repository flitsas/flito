// Finanzas — Desglose de solo lectura de los viajes de logística de un trámite (HU #12627, Feature
// #12618, Épica #12244).
//
// La columna «Logística» del reporte es la tarifa (viaje 1) MÁS los viajes adicionales, y una celda
// no cuenta de qué se compone. Este archivo arma ese desglose SIN recalcular nada: lo que la
// liquidación ya resuelve —`liquidacionDe` si está sellada, `calcular` si no— es la única fuente,
// así que la celda del reporte, la previsualización y este desglose dicen lo mismo. Ninguna
// consulta a `flito_tramite_viajes_logistica` ni a `flito_logistica_traslado_lts` aquí: la lectura
// de la tabla viva y la del snapshot ya están en `flito-liquidacion.service.ts`, y la de las líneas
// que el desglose `vigente` enseña, en `lineasVisiblesDe` (logística). `traslados` y
// `totalTraslados` se proyectan del concepto; no se recalcula `totalLogistica`.
//
// Épica #15021, N2 (G10): en `vigente`, `traslados` trae también las líneas `incluido` y
// `sin_tarifa`; `totalTraslados` suma solo las liquidables (`esConceptoLineaLiquidable`) con precio.
// Un sello (viejo o nuevo) se enseña tal cual (R1).
//
// Lectura, no mutación: sin `audit`; el rastro de quién mira el reporte lo lleva el reporte.

import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoTramites, vehicles } from '../../db/schema.js';
import { esUuid } from '../../shared/utils/uuid.js';
import {
  calcular, liquidacionDe, LiquidacionError, type ConceptoLogistica,
} from '../flito-liquidacion/flito-liquidacion.service.js';
import { lineasVisiblesDe } from '../flito-logistica/flito-logistica-traslados-liquidacion.js';
import {
  esConceptoLineaLiquidable, type DesgloseViajesLogistica, type LineaTrasladoLogistica,
} from '@operaciones/shared-types';

/** El trámite no existe (404). Un id que no es uuid es el mismo caso: el id es opaco. */
export class TramiteNoEncontradoError extends Error {
  constructor() {
    super('El trámite no existe');
    this.name = 'TramiteNoEncontradoError';
  }
}

/**
 * El desglose de `logistica` de la liquidación (sellada o calculada) como respuesta del GET.
 *
 * Pura para poder afirmarla sola. Reglas (HU #12627):
 *  - `sin_desglose` ⇔ sellada con `viajes === null` (sello anterior a la HU #12626): solo el total.
 *  - `gestionaLogistica`: con lo vigente, `totalViajes !== 0` (`conceptoLogistica` pone 0 cuando la
 *    compañía autogestiona); con lo sellado, `valor !== null` (un sello sin logística la dejó en NULL).
 *  - `totalLogistica` es `valor` tal cual: no se recalcula con viajes ni con traslados.
 *  - G10: `visibles` (solo sin liquidar y si gestiona) reemplaza a `traslados` en lo que se enseña; la regla de
 *    cobro y `totalTraslados` siguen contando solo las liquidables con precio.
 */
export function desgloseDe(
  base: { tramiteId: string; idFlit: string; placa: string | null },
  logistica: ConceptoLogistica, liquidadoEn: string | null,
  visibles: LineaTrasladoLogistica[] | null = null,
): DesgloseViajesLogistica {
  const liquidado = liquidadoEn !== null;
  if (liquidado && logistica.viajes === null) {
    return {
      ...base, gestionaLogistica: logistica.valor !== null, liquidado, liquidadoEn, origen: 'sin_desglose',
      tarifa: null, totalViajes: null, totalLogistica: logistica.valor, items: null,
      traslados: null, totalTraslados: null,
    };
  }
  const gestionaLogistica = liquidado ? logistica.valor !== null : logistica.totalViajes !== 0;
  const { traslados, totalTraslados } = proyectarTraslados(
    !liquidado && gestionaLogistica && visibles ? visibles : logistica.traslados,
  );
  if (!gestionaLogistica) {
    return {
      ...base, gestionaLogistica: false, liquidado, liquidadoEn, origen: liquidado ? 'sellado' : 'vigente',
      tarifa: null, totalViajes: 0, totalLogistica: null, items: [],
      traslados, totalTraslados,
    };
  }
  // Regla de cobro: con líneas de traslado que cobran, la tarifa base no se cobra (el viaje a cliente
  // o a FLIT es una línea) y el «viaje 1» deja de ser la tarifa: `tarifa` null y `totalViajes` solo
  // cuenta los adicionales. Un sello anterior a la regla (valor = tarifa + líneas) conserva su forma.
  const lineas = logistica.traslados ?? [];
  const adicionales = (logistica.viajes ?? []).reduce((a, v) => a + v.valor, 0);
  const sumaNueva = sumaLiquidable(lineas) + adicionales;
  const sinTarifaBase = lineas.length > 0 && logistica.valor !== null && Math.abs(logistica.valor - sumaNueva) < 0.01;
  return {
    ...base, gestionaLogistica: true, liquidado, liquidadoEn, origen: liquidado ? 'sellado' : 'vigente',
    tarifa: sinTarifaBase ? null : logistica.tarifa,
    totalViajes: sinTarifaBase ? (logistica.viajes ?? []).length : logistica.totalViajes,
    totalLogistica: logistica.valor,
    items: logistica.viajes ?? [],
    traslados, totalTraslados,
  };
}

/** Σ de las líneas que cobran: liquidables con precio. `incluido` y `sin_tarifa` no suman (G10). */
export function sumaLiquidable(lineas: readonly LineaTrasladoLogistica[]): number {
  return lineas.reduce((a, t) => (esConceptoLineaLiquidable(t.conceptoPrecio) && t.precio !== null ? a + t.precio : a), 0);
}

/** Σ de precios que cobran. Sin clave (`null` / ausente) no se inventa `[]` ni un cero. */
function proyectarTraslados(lineas: LineaTrasladoLogistica[] | null | undefined): Pick<DesgloseViajesLogistica, 'traslados' | 'totalTraslados'> {
  if (!Array.isArray(lineas)) return { traslados: null, totalTraslados: null };
  return { traslados: lineas, totalTraslados: Math.round(sumaLiquidable(lineas) * 100) / 100 };
}

/** GET: el desglose del trámite. `TramiteNoEncontradoError` si no existe o el id no es uuid. */
export async function desgloseViajesLogistica(tramiteId: string): Promise<DesgloseViajesLogistica> {
  if (!esUuid(tramiteId)) throw new TramiteNoEncontradoError();
  const [t] = await db.select({ tramiteId: flitoTramites.id, idFlit: flitoTramites.idFlit, placa: vehicles.plate })
    .from(flitoTramites).leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!t) throw new TramiteNoEncontradoError();
  try {
    // Sellada manda: lo congelado, sin reconsultar la tabla viva. Sin sello, la previsualización.
    const sellada = await liquidacionDe(tramiteId);
    const calculo = sellada ?? await calcular(tramiteId);
    // G10: sin sello, se enseñan también las `incluido` y `sin_tarifa` (lo sellado no se reconsulta).
    const visibles = sellada ? null : await lineasVisiblesDe(db, tramiteId);
    return desgloseDe(
      { tramiteId: t.tramiteId, idFlit: t.idFlit, placa: t.placa ?? null },
      calculo.logistica, sellada?.liquidadoEn ?? null, visibles,
    );
  } catch (e) {
    // `calcular` dice «El trámite no existe» si desapareció entre la lectura de arriba y esta.
    if (e instanceof LiquidacionError && e.message === 'El trámite no existe') throw new TramiteNoEncontradoError();
    throw e;
  }
}
