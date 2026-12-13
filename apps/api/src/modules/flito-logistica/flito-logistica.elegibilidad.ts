// Épica #15021 (ADR-0062 a.1; diseño §3.3) — Entrada a la logística y documentos esperados.
//
// ÚNICA definición de «el trámite entra a la logística» (`tramiteEnLogisticaSql`) y ÚNICO camino que crea documentos
// esperados (`asegurarDocumentos`). Ninguna consulta nueva copia el predicado: «Hoy» (`poolHoy`), el envío, el lote y la
// consola lo importan de aquí.
//
// No hay corte ni cron de entrada: un trámite aprobado de una compañía con la logística habilitada aparece en «Hoy» en la
// siguiente lectura. Los documentos se MATERIALIZAN al primer toque (lote, envío, extras, recepción por correo), en
// `generado`; materializar no es una transición y no deja evento.
import { and, eq, inArray, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { LlaveDocumento, TipoDocumentoRecogida } from '@operaciones/shared-types';
import {
  clients, flitoLogisticaCierresHistoricos, flitoLogisticaDocumentos, flitoLogisticaRecogidaParametros, flitoTramites, vehicles,
} from '../../db/schema.js';
import { TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { aprobadoSql } from './flito-logistica.aprobado.js';
import type { DbOrTx, Tx } from './flito-logistica.base.js';

/** Un documento (o su alias en un JOIN): lo justo para los predicados de «pendiente». */
interface ColsDocumento { id: AnyColumn; estado: AnyColumn }

/**
 * El trámite está en logística (§3.3). Exige `clients` en el FROM, unido por `flito_tramites.compania_id`.
 *   · compañía conocida, trámite aprobado y no retenido (`aprobadoSql`) y vivo (`TRAMITE_VIVO`);
 *   · compañía con la logística habilitada (`logistica_autogestionable = false`);
 *   · [P-C] lo aprobado ANTES de encender la logística no entra (`logistica_habilitada_en` NULL = sin restricción: el
 *     histórico lo cubre la depuración);
 *   · sin cierre histórico vivo (depuración P-B, reversible uno a uno).
 */
export const tramiteEnLogisticaSql = (): SQL => sql`(${flitoTramites.companiaId} IS NOT NULL
  AND ${aprobadoSql}
  AND ${TRAMITE_VIVO()}
  AND ${clients.logisticaAutogestionable} = false
  AND (${clients.logisticaHabilitadaEn} IS NULL
       OR COALESCE(${flitoTramites.fechaAprobacion}, ${flitoTramites.createdAt}) >= ${clients.logisticaHabilitadaEn})
  AND NOT EXISTS (SELECT 1 FROM ${flitoLogisticaCierresHistoricos} h
                   WHERE h.tramite_id = ${flitoTramites.id} AND h.revertido_en IS NULL))`;

/** La LT sigue pendiente de recogida: sin documento, o en `generado` (LEFT JOIN de documentos con tipo LT). */
export const ltPendienteSql = (lt: ColsDocumento = flitoLogisticaDocumentos): SQL =>
  sql`(${lt.id} IS NULL OR ${lt.estado} = 'generado')`;

/**
 * Q1: la placa se espera si el tipo de trámite está en la lista de parámetros y (a) ya tiene fila en `generado`, o
 * (b) aún no tiene fila y la LT sigue pendiente. (b) evita resucitar placas de trámites cuya licencia ya salió.
 * `tipos` vacío = ninguna placa (la lista arranca vacía).
 */
export const placaPendienteSql = (pl: ColsDocumento, lt: ColsDocumento, tipos: readonly string[]): SQL => (tipos.length === 0
  ? sql`false`
  : sql`(${inArray(flitoTramites.tipoTramite, [...tipos])} AND (${pl.estado} = 'generado' OR (${pl.id} IS NULL AND ${ltPendienteSql(lt)})))`);

/**
 * Para «Hoy»: lo pendiente MÁS lo que gestiona el cliente (`gestion_cliente`, situación `in_house`), que sigue en el pool
 * hasta que se revierte o sale de la ventana de 30 días de la lectura sin filtro (§3.5).
 */
export const ltEsperadaSql = (lt: ColsDocumento): SQL => sql`(${lt.id} IS NULL OR ${lt.estado} IN ('generado', 'gestion_cliente'))`;

export const placaEsperadaSql = (pl: ColsDocumento, lt: ColsDocumento, tipos: readonly string[]): SQL => (tipos.length === 0
  ? sql`false`
  : sql`(${inArray(flitoTramites.tipoTramite, [...tipos])}
         AND (${pl.estado} IN ('generado', 'gestion_cliente') OR (${pl.id} IS NULL AND ${ltPendienteSql(lt)})))`);

/**
 * Entrada a la logística [P-C]: la aprobación (o la creación, si FLIT no trajo la fecha: sobrecuenta a la vista, §14) o
 * el encendido de la logística, lo que sea posterior. `GREATEST` ignora los NULL.
 */
export const fechaEntradaSql = (): SQL =>
  sql`GREATEST(COALESCE(${flitoTramites.fechaAprobacion}, ${flitoTramites.createdAt}), ${clients.logisticaHabilitadaEn})`;

/** Q1: la lista de tipos de trámite que también llevan placa (una fila de parámetros; sin fila, ninguno). */
export async function tiposTramiteConPlaca(exec: DbOrTx): Promise<string[]> {
  const [p] = await exec.select({ tipos: flitoLogisticaRecogidaParametros.tiposTramiteConPlaca }).from(flitoLogisticaRecogidaParametros).limit(1);
  return p?.tipos ?? [];
}

// ── Materialización al primer toque ─────────────────────────────────────────────────────────────────────────────────

export const claveDocumento = (l: LlaveDocumento): string => `${l.tramiteId}|${l.tipoDocumento}`;

/** Quita los duplicados de una lista de llaves, conservando el primer orden. */
export function llavesUnicas(llaves: readonly LlaveDocumento[]): LlaveDocumento[] {
  const vistas = new Set<string>();
  return llaves.filter((l) => {
    const k = claveDocumento(l);
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

export interface DocumentosAsegurados {
  /** `claveDocumento` → id del documento (también la placa hermana materializada en el mismo toque). */
  ids: Map<string, string>;
  /** Llaves que no se pueden materializar: trámite sin organismo o sin compañía (`organismo_codigo` es NOT NULL). */
  sinDatos: LlaveDocumento[];
}

/**
 * Crea los documentos esperados que falten, en `generado`, con `ON CONFLICT (tramite_id, tipo) DO NOTHING`: es idempotente.
 * Copia del trámite y de la compañía el organismo, la compañía, el NIT, el vehículo (y su placa como identificador, como
 * el escaneo) y el proveedor que gestiona la compañía (ADR-0039 §6.3). Si se espera la placa hermana de una LT, la
 * materializa también: así una LT que se marca in-house deja su placa esperada (AC4).
 *
 * Bloqueo: toma las compañías `FOR SHARE`, en orden de id, ANTES de insertar (regla «cliente antes que licencias» de
 * `flito-logistica.base.ts`, la misma del escaneo): el proveedor estampado es el vigente y un PATCH de compañía en curso
 * espera, o termina antes. Se llama SIN documentos bloqueados todavía.
 */
export async function asegurarDocumentos(tx: Tx, llaves: readonly LlaveDocumento[]): Promise<DocumentosAsegurados> {
  const unicas = llavesUnicas(llaves);
  const ids = new Map<string, string>();
  if (!unicas.length) return { ids, sinDatos: [] };
  const tramiteIds = [...new Set(unicas.map((l) => l.tramiteId))];
  const tipos = await tiposTramiteConPlaca(tx);
  const lt = alias(flitoLogisticaDocumentos, 'lt');
  const pl = alias(flitoLogisticaDocumentos, 'pl');
  const tramites = await tx.select({
    tramiteId: flitoTramites.id, organismoCodigo: flitoTramites.organismoCodigo, companiaId: flitoTramites.companiaId,
    companiaNit: flitoTramites.companiaNit, vehiculoId: flitoTramites.vehiculoId, placa: vehicles.plate,
    llevaPlaca: (tipos.length ? sql<boolean>`${inArray(flitoTramites.tipoTramite, tipos)}` : sql<boolean>`false`),
    ltId: lt.id, ltEstado: lt.estado, plId: pl.id,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .leftJoin(lt, and(eq(lt.tramiteId, flitoTramites.id), eq(lt.tipo, 'licencia_transito')))
    .leftJoin(pl, and(eq(pl.tramiteId, flitoTramites.id), eq(pl.tipo, 'placa')))
    .where(inArray(flitoTramites.id, tramiteIds));
  const porTramite = new Map(tramites.map((t) => [t.tramiteId, t]));

  const companias = [...new Set(tramites.flatMap((t) => (t.companiaId === null ? [] : [t.companiaId])))].sort((a, b) => a - b);
  const proveedorDe = new Map<number, string | null>();
  if (companias.length) {
    const filas = await tx.select({ id: clients.id, proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable })
      .from(clients).where(inArray(clients.id, companias)).orderBy(clients.id).for('share');
    // Autogestionada = sin proveedor en sus licencias (mismo criterio que `bloquearCompania`).
    for (const c of filas) proveedorDe.set(c.id, c.autogestionable ? null : c.proveedorId);
  }

  const sinDatos: LlaveDocumento[] = [];
  const porCrear = new Map<string, LlaveDocumento>();
  for (const l of unicas) {
    const t = porTramite.get(l.tramiteId);
    if (!t || t.organismoCodigo === null || t.companiaId === null) { sinDatos.push(l); continue; }
    porCrear.set(claveDocumento(l), l);
    const placaHermana = l.tipoDocumento === 'licencia_transito' && t.llevaPlaca && t.plId === null
      && (t.ltId === null || t.ltEstado === 'generado');
    if (placaHermana) porCrear.set(claveDocumento({ tramiteId: l.tramiteId, tipoDocumento: 'placa' }), { tramiteId: l.tramiteId, tipoDocumento: 'placa' });
  }
  const valores = [...porCrear.values()].map((l) => {
    const t = porTramite.get(l.tramiteId)!;
    return {
      tramiteId: l.tramiteId, tipo: l.tipoDocumento as TipoDocumentoRecogida, estado: 'generado' as const,
      organismoCodigo: t.organismoCodigo!, companiaId: t.companiaId, companiaNit: t.companiaNit, vehiculoId: t.vehiculoId,
      identificador: t.placa, proveedorLogisticaId: proveedorDe.get(t.companiaId!) ?? null,
    };
  });
  if (valores.length) {
    await tx.insert(flitoLogisticaDocumentos).values(valores)
      .onConflictDoNothing({ target: [flitoLogisticaDocumentos.tramiteId, flitoLogisticaDocumentos.tipo] });
    const existentes = await tx.select({ id: flitoLogisticaDocumentos.id, tramiteId: flitoLogisticaDocumentos.tramiteId, tipo: flitoLogisticaDocumentos.tipo })
      .from(flitoLogisticaDocumentos)
      .where(and(inArray(flitoLogisticaDocumentos.tramiteId, [...new Set(valores.map((v) => v.tramiteId))]),
        inArray(flitoLogisticaDocumentos.tipo, ['licencia_transito', 'placa'])));
    for (const d of existentes) {
      if (d.tramiteId && porCrear.has(`${d.tramiteId}|${d.tipo}`)) ids.set(`${d.tramiteId}|${d.tipo}`, d.id);
    }
  }
  return { ids, sinDatos };
}
