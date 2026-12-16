// FLITO Trámites — filtros y campos de fila del lote «entregado» para FLIT 2 (Épica #14782, ADR-0057 §5).
// Vive aparte por el techo de líneas de `flito-tramites.service.ts`: `construirCondiciones` añade
// `...condicionesLote(f)` y `proyeccion()` añade `...CAMPOS_LOTE_FILA`.
//
// RN-LOT-07: «Asignado desde» y la antigüedad en Asignado salen de `ENTRADA_ESTADO_ACTUAL` (RN-TRA-B1: último cambio
//   de `flit_estado` en el historial, o la creación) y solo valen cuando `flit_estado` es HOY «Asignado».
// RN-LOT-08: `lote=sin|abierto` mira el lote VIGENTE (pendiente y sin vencer, `EN_LOTE_ABIERTO`); `lote=<uuid>` trae
//   todos los ítems de ese lote, con cualquier resultado. `listosLote` = la regla de entrada (`ELEGIBLE_LOTE`).
//
// Requiere los joins del listado (`clients`, `vehicles`, `flito_soat`, `flito_impuestos`). Sin PII: nada de esto es
// dato del titular, así que viaja por la query del GET de la bandeja.
import { sql, type SQL } from 'drizzle-orm';
import { codigoLote, type EstadoLoteDeFila } from '@operaciones/shared-types';
import { flitoLotesCambioEstado, flitoLotesCambioEstadoItems, flitoTramites } from '../../db/schema.js';
import { ELEGIBLE_LOTE, EN_LOTE_ABIERTO, FLIT_ESTADO_ASIGNADO } from '../flito-lotes/flito-lotes.elegibilidad.js';
import { ENTRADA_ESTADO_ACTUAL } from './flito-tramites.borrador.js';

const T = flitoTramites, L = flitoLotesCambioEstado, IT = flitoLotesCambioEstadoItems;

export const UUID_LOTE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FiltrosLote {
  /** Fecha de entrada a «Asignado», inclusiva por día (`yyyy-mm-dd`). */
  asignadoDesde?: string; asignadoHasta?: string;
  /** Antigüedad en «Asignado», en días cumplidos (≥ 0). */
  asignadoDiasMin?: number; asignadoDiasMax?: number;
  /** `sin` = no está en un lote vigente; `abierto` = sí; uuid = ítems de ese lote (cualquier resultado). */
  lote?: string;
  /** Vista rápida «Listos para entregar»: cumple la regla de entrada al lote. */
  listosLote?: boolean;
}

/** Valor válido del filtro `lote`, o nada (un valor desconocido se ignora, como el resto de filtros de la bandeja). */
export const loteDeQuery = (v: unknown): string | undefined =>
  v === 'sin' || v === 'abierto' || (typeof v === 'string' && UUID_LOTE.test(v)) ? (v as string) : undefined;

/** Entero ≥ 0, o nada. */
export const diasDeQuery = (v: unknown): number | undefined => {
  if (typeof v !== 'string' || !/^\d{1,5}$/.test(v)) return undefined;
  return Number(v);
};

export function condicionesLote(f: FiltrosLote): SQL[] {
  const conds: SQL[] = [];
  const entrada = ENTRADA_ESTADO_ACTUAL;
  const enAsignado = f.asignadoDesde || f.asignadoHasta || f.asignadoDiasMin !== undefined || f.asignadoDiasMax !== undefined;
  if (enAsignado) conds.push(FLIT_ESTADO_ASIGNADO);
  if (f.asignadoDesde) conds.push(sql`${entrada} >= ${f.asignadoDesde}::date`);
  if (f.asignadoHasta) conds.push(sql`${entrada} < ${f.asignadoHasta}::date + INTERVAL '1 day'`);
  // Días cumplidos: dias ≥ min ⇔ entrada ≤ now − min; dias ≤ max ⇔ entrada > now − (max + 1).
  if (f.asignadoDiasMin !== undefined) conds.push(sql`${entrada} <= now() - make_interval(days => ${f.asignadoDiasMin})`);
  if (f.asignadoDiasMax !== undefined) conds.push(sql`${entrada} > now() - make_interval(days => ${f.asignadoDiasMax + 1})`);
  if (f.lote === 'sin') conds.push(sql`NOT ${EN_LOTE_ABIERTO}`);
  else if (f.lote === 'abierto') conds.push(EN_LOTE_ABIERTO);
  else if (f.lote && UUID_LOTE.test(f.lote)) {
    conds.push(sql`EXISTS (SELECT 1 FROM ${IT} WHERE ${IT.tramiteId} = ${T.id} AND ${IT.loteId} = ${f.lote}::uuid)`);
  }
  if (f.listosLote) conds.push(ELEGIBLE_LOTE);
  return conds;
}

const ITEM_VIGENTE = sql`FROM ${IT} JOIN ${L} ON ${L.id} = ${IT.loteId}
  WHERE ${IT.tramiteId} = ${T.id} AND ${IT.resultado} = 'pendiente' AND ${L.venceEn} > now() LIMIT 1`;

/** Campos de fila de la bandeja. Subconsultas escalares por el índice único parcial (a lo sumo un ítem pendiente). */
export const CAMPOS_LOTE_FILA = {
  loteElegible: ELEGIBLE_LOTE,
  loteAbiertoId: sql<string | null>`(SELECT ${IT.loteId} ${ITEM_VIGENTE})`,
  loteAbiertoNumero: sql<number | null>`(SELECT ${L.numero} ${ITEM_VIGENTE})`,
  // ISO UTC desde SQL: el driver devuelve el timestamptz crudo de una expresión como texto de Postgres.
  loteAsignadoDesde: sql<string | null>`(CASE WHEN ${FLIT_ESTADO_ASIGNADO}
    THEN to_char(${ENTRADA_ESTADO_ACTUAL} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END)`,
} as const;

interface FilaConLote { loteElegible: boolean | null; loteAbiertoId: string | null; loteAbiertoNumero: number | null; loteAsignadoDesde: string | null }

/** `lote` y `asignadoDesde` de `TramiteFila`. */
export function loteDeFila(f: FilaConLote): { lote: EstadoLoteDeFila; asignadoDesde: string | null } {
  return {
    lote: {
      elegible: f.loteElegible === true,
      abierto: f.loteAbiertoId && f.loteAbiertoNumero != null
        ? { id: f.loteAbiertoId, codigo: codigoLote(Number(f.loteAbiertoNumero)) } : null,
    },
    asignadoDesde: f.loteAsignadoDesde ?? null,
  };
}
