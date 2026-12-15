// Épica #15021 (ADR-0062 a.1; diseño §3.3) — Entrada a la logística y documentos esperados. Épica #15055, B1a (ADR-0063):
// los documentos esperados son las claves del catálogo (`D`, más abajo), ya no solo LT y placa.
//
// ÚNICA definición de «el trámite entra a la logística» (`tramiteEnLogisticaSql`) y ÚNICO camino que crea documentos
// esperados (`asegurarDocumentos`). Ninguna consulta nueva copia el predicado: «Hoy» (`poolHoy`), el envío, el lote y la
// consola lo importan de aquí.
//
// No hay corte ni cron de entrada: un trámite aprobado de una compañía con la logística habilitada aparece en «Hoy» en la
// siguiente lectura. Los documentos se MATERIALIZAN al primer toque (lote, envío, extras, recepción por correo), en
// `generado`; materializar no es una transición y no deja evento.
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { LlaveDocumento } from '@operaciones/shared-types';
import {
  clients, flitoLogisticaCierresHistoricos, flitoLogisticaDocumentos, flitoLogisticaDocumentosCatalogo, flitoLogisticaRecogidaParametros,
  flitoTramites, vehicles,
} from '../../db/schema.js';
import { TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { aprobadoSql } from './flito-logistica.aprobado.js';
import { LogisticaError, type DbOrTx, type Tx } from './flito-logistica.base.js';
import { mapaCatalogoDocumentos, type MapaCatalogo } from './flito-logistica-documentos-catalogo.service.js';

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

// ── Documentos esperados (Épica #15055, B1a; ADR-0063 §Reglas 2) ────────────────────────────────────────────────────
//
// `D` = las claves que se recogen por defecto: entradas del catálogo `activo AND por_defecto`. SOLO en B1a, por
// convivencia, `D` incluye también `placa` cuando está activa y el tipo de trámite figura en
// `tipos_tramite_con_placa` (la lista se retira en B1b).
//   · Materializados: cualquier documento del trámite en `generado` (o `gestion_cliente`, en «Hoy») se espera siempre,
//     aunque su entrada esté inactiva o haya dejado de ser por defecto.
//   · Virtuales: cada clave de `D` sin fila, solo si el trámite NO HA SALIDO (ningún documento suyo fuera de
//     `generado`). Generaliza la regla (b) de la placa: no resucitar trámites cuya licencia ya salió.

/** El trámite ya salió: algún documento suyo está fuera de `generado`. Exige `flito_tramites` en el FROM. */
export const tramiteSalioSql = (): SQL => sql`EXISTS (SELECT 1 FROM ${flitoLogisticaDocumentos} sd
  WHERE sd.tramite_id = ${flitoTramites.id} AND sd.estado <> 'generado')`;

/** Las claves de `D` para el trámite de la fila (subconsulta de una columna `clave`). Exige `flito_tramites` en el FROM. */
export const clavesPorDefectoSql = (): SQL => sql`(SELECT dc.clave FROM ${flitoLogisticaDocumentosCatalogo} dc
  WHERE dc.activo AND (dc.por_defecto OR (dc.clave = 'placa' AND ${flitoTramites.tipoTramite} = ANY (COALESCE(
    (SELECT dp.tipos_tramite_con_placa FROM ${flitoLogisticaRecogidaParametros} dp LIMIT 1), '{}'::text[])))))`;

/** Hay alguna clave de `D` sin documento y el trámite no ha salido: queda al menos un documento virtual. */
const virtualPorDefectoSql = (): SQL => sql`(NOT ${tramiteSalioSql()} AND EXISTS (SELECT 1 FROM ${clavesPorDefectoSql()} vk(clave)
  WHERE NOT EXISTS (SELECT 1 FROM ${flitoLogisticaDocumentos} vd WHERE vd.tramite_id = ${flitoTramites.id} AND vd.tipo = vk.clave)))`;

/**
 * El trámite tiene algún documento PENDIENTE de recogida (materializado en `generado`, o virtual de `D`). Es el
 * predicado de la consola («Pendiente de recogida» / «Sin recogida»), junto a `tramiteEnLogisticaSql`. Sustituye a
 * `ltPendienteSql` (ADR-0063, riesgo 6).
 */
export const documentoPendienteSql = (): SQL => sql`(EXISTS (SELECT 1 FROM ${flitoLogisticaDocumentos} pd
  WHERE pd.tramite_id = ${flitoTramites.id} AND pd.estado = 'generado') OR ${virtualPorDefectoSql()})`;

/**
 * Para «Hoy» (prefiltro de `documentosDelPool`): lo pendiente MÁS lo que gestiona el cliente (`gestion_cliente`,
 * situación `in_house`), que sigue en el pool hasta que se revierte o sale de la ventana de 30 días (§3.5).
 */
export const documentoEsperadoSql = (): SQL => sql`(EXISTS (SELECT 1 FROM ${flitoLogisticaDocumentos} ed
  WHERE ed.tramite_id = ${flitoTramites.id} AND ed.estado IN ('generado', 'gestion_cliente')) OR ${virtualPorDefectoSql()})`;

/** Estados de un documento materializado que siguen en «Hoy». */
export const ESTADOS_ESPERADOS_HOY: readonly string[] = ['generado', 'gestion_cliente'];

/**
 * `D` en memoria, con el mismo criterio que `clavesPorDefectoSql`: las claves por defecto de un trámite según su tipo.
 * `catalogo` completo (de `mapaCatalogoDocumentos`), `tiposConPlaca` de `tiposTramiteConPlaca` (B1a).
 */
export function clavesPorDefecto(catalogo: MapaCatalogo, tiposConPlaca: readonly string[], tipoTramite: string | null): string[] {
  const placaPorLista = tipoTramite !== null && tiposConPlaca.includes(tipoTramite);
  return [...catalogo.values()]
    .filter((c) => c.activo && (c.porDefecto || (c.clave === 'placa' && placaPorLista)))
    .sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave))
    .map((c) => c.clave);
}

/**
 * Entrada a la logística [P-C]: la aprobación (o la creación, si FLIT no trajo la fecha: sobrecuenta a la vista, §14) o
 * el encendido de la logística, lo que sea posterior. `GREATEST` ignora los NULL.
 */
export const fechaEntradaSql = (): SQL =>
  sql`GREATEST(COALESCE(${flitoTramites.fechaAprobacion}, ${flitoTramites.createdAt}), ${clients.logisticaHabilitadaEn})`;

/** Q1: la lista de tipos de trámite que también llevan placa (una fila de parámetros; sin fila, ninguno). Solo B1a. */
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
  /** `claveDocumento` → id del documento (también las hermanas de `D` materializadas en el mismo toque). */
  ids: Map<string, string>;
  /** Llaves que no se pueden materializar: trámite sin organismo o sin compañía (`organismo_codigo` es NOT NULL). */
  sinDatos: LlaveDocumento[];
}

/** 409: se pidió materializar una clave inactiva o desconocida del catálogo, sin documento previo (ADR-0063 §Reglas 3). */
export class DocumentoCatalogoInactivoError extends LogisticaError {
  constructor(llaves: LlaveDocumento[]) {
    super('Uno o más documentos ya no se recogen (el catálogo los desactivó). Recargue «Hoy» y vuelva a intentarlo.', 409,
      { documentos: llaves }, 'DOCUMENTO_CATALOGO_INACTIVO');
  }
}

/**
 * Crea los documentos esperados que falten, en `generado`, con `ON CONFLICT (tramite_id, tipo) DO NOTHING`: es idempotente.
 * Copia del trámite y de la compañía el organismo, la compañía, el NIT, el vehículo (y su placa como identificador, como
 * el escaneo) y el proveedor que gestiona la compañía (ADR-0039 §6.3).
 *
 * Catálogo (ADR-0063 §Reglas 3): solo se CREAN documentos de claves activas; una clave inactiva o desconocida sin fila
 * previa lanza `DocumentoCatalogoInactivoError` (409). Las filas existentes se devuelven siempre. Con `fisico: true` (un
 * documento que el mensajero ya tiene en la mano: extras, recepción) la clave inactiva SÍ se materializa: lo físico no se
 * bloquea (§Reglas 4); la desconocida sigue fallando (la FK la rechazaría).
 * Hermanas (generaliza la placa hermana, AC4): al materializar un documento de un trámite que no ha salido, también crea
 * las claves de `D` que falten. Así una LT que se marca in-house deja esperado lo que se recoge por defecto.
 *
 * Bloqueo: toma las compañías `FOR SHARE`, en orden de id, ANTES de insertar (regla «cliente antes que licencias» de
 * `flito-logistica.base.ts`, la misma del escaneo): el proveedor estampado es el vigente y un PATCH de compañía en curso
 * espera, o termina antes. Se llama SIN documentos bloqueados todavía.
 */
export async function asegurarDocumentos(
  tx: Tx, llaves: readonly LlaveDocumento[], o: { fisico?: boolean } = {},
): Promise<DocumentosAsegurados> {
  const unicas = llavesUnicas(llaves);
  const ids = new Map<string, string>();
  if (!unicas.length) return { ids, sinDatos: [] };
  const tramiteIds = [...new Set(unicas.map((l) => l.tramiteId))];
  const [catalogo, tiposConPlaca] = [await mapaCatalogoDocumentos(tx), await tiposTramiteConPlaca(tx)];
  const tramites = await tx.select({
    tramiteId: flitoTramites.id, organismoCodigo: flitoTramites.organismoCodigo, companiaId: flitoTramites.companiaId,
    companiaNit: flitoTramites.companiaNit, vehiculoId: flitoTramites.vehiculoId, placa: vehicles.plate,
    tipoTramite: flitoTramites.tipoTramite,
  }).from(flitoTramites)
    .innerJoin(vehicles, eq(vehicles.id, flitoTramites.vehiculoId))
    .where(inArray(flitoTramites.id, tramiteIds));
  const porTramite = new Map(tramites.map((t) => [t.tramiteId, t]));
  const previos = await tx.select({ tramiteId: flitoLogisticaDocumentos.tramiteId, tipo: flitoLogisticaDocumentos.tipo, estado: flitoLogisticaDocumentos.estado })
    .from(flitoLogisticaDocumentos).where(inArray(flitoLogisticaDocumentos.tramiteId, tramiteIds));
  const existe = new Set(previos.map((d) => `${d.tramiteId}|${d.tipo}`));
  const salio = new Set(previos.flatMap((d) => (d.estado !== 'generado' && d.tramiteId ? [d.tramiteId] : [])));

  const sinDatos: LlaveDocumento[] = [];
  const inactivas: LlaveDocumento[] = [];
  const porCrear = new Map<string, LlaveDocumento>();
  for (const l of unicas) {
    const t = porTramite.get(l.tramiteId);
    if (!t || t.organismoCodigo === null || t.companiaId === null) { sinDatos.push(l); continue; }
    const entrada = catalogo.get(l.tipoDocumento);
    if (!existe.has(claveDocumento(l)) && (!entrada || (!entrada.activo && o.fisico !== true))) { inactivas.push(l); continue; }
    porCrear.set(claveDocumento(l), l);
    if (salio.has(l.tramiteId)) continue;
    for (const c of clavesPorDefecto(catalogo, tiposConPlaca, t.tipoTramite)) {
      const hermana = { tramiteId: l.tramiteId, tipoDocumento: c };
      if (!existe.has(claveDocumento(hermana))) porCrear.set(claveDocumento(hermana), hermana);
    }
  }
  if (inactivas.length) throw new DocumentoCatalogoInactivoError(inactivas);
  const valores = [...porCrear.values()].map((l) => {
    const t = porTramite.get(l.tramiteId)!;
    return {
      tramiteId: l.tramiteId, tipo: l.tipoDocumento, estado: 'generado' as const,
      organismoCodigo: t.organismoCodigo!, companiaId: t.companiaId, companiaNit: t.companiaNit, vehiculoId: t.vehiculoId,
      identificador: t.placa, proveedorLogisticaId: null as string | null,
    };
  });
  // Compañías de TODOS los trámites pedidos, como antes del catálogo: los llamadores releen el proveedor bajo este bloqueo.
  const companias = [...new Set(tramites.flatMap((t) => (t.companiaId === null ? [] : [t.companiaId])))].sort((a, b) => a - b);
  const proveedorDe = new Map<number, string | null>();
  if (companias.length) {
    const filas = await tx.select({ id: clients.id, proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable })
      .from(clients).where(inArray(clients.id, companias)).orderBy(clients.id).for('share');
    // Autogestionada = sin proveedor en sus licencias (mismo criterio que `bloquearCompania`).
    for (const c of filas) proveedorDe.set(c.id, c.autogestionable ? null : c.proveedorId);
  }
  for (const v of valores) v.proveedorLogisticaId = proveedorDe.get(v.companiaId!) ?? null;
  if (valores.length) {
    await tx.insert(flitoLogisticaDocumentos).values(valores)
      .onConflictDoNothing({ target: [flitoLogisticaDocumentos.tramiteId, flitoLogisticaDocumentos.tipo] });
    const existentes = await tx.select({ id: flitoLogisticaDocumentos.id, tramiteId: flitoLogisticaDocumentos.tramiteId, tipo: flitoLogisticaDocumentos.tipo })
      .from(flitoLogisticaDocumentos)
      .where(and(inArray(flitoLogisticaDocumentos.tramiteId, [...new Set(valores.map((v) => v.tramiteId))]),
        inArray(flitoLogisticaDocumentos.tipo, [...new Set(valores.map((v) => v.tipo))])));
    for (const d of existentes) {
      if (d.tramiteId && porCrear.has(`${d.tramiteId}|${d.tipo}`)) ids.set(`${d.tramiteId}|${d.tipo}`, d.id);
    }
  }
  return { ids, sinDatos };
}
