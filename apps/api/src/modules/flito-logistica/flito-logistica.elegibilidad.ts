// Épica #15021 (ADR-0062 a.1; diseño §3.3) — Entrada a la logística y documentos esperados. Épica #15055, B1a (ADR-0063):
// los documentos esperados son las claves del catálogo (`D`, más abajo), ya no solo LT y placa.
//
// ÚNICA definición de «el trámite entra a la logística» (`tramiteEnLogisticaSql`) y ÚNICO camino que crea documentos
// esperados (`asegurarDocumentos`). Ninguna consulta nueva copia el predicado: «Hoy» (`poolHoy`), el envío, el lote y la
// consola lo importan de aquí.
//
// No hay corte ni cron de entrada: un trámite Entregado o Aprobado de una compañía con la logística habilitada, o agregado a
// la cuenta (ADR-0064), aparece en «Hoy» en la siguiente lectura. Los documentos se MATERIALIZAN al primer toque (lote, envío, extras, recepción por correo), en
// `generado`; materializar no es una transición y no deja evento.
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { LlaveDocumento, MotivoNoEntra } from '@operaciones/shared-types';
import {
  clients, flitoExcepcionesAutogestion, flitoLogisticaCierresHistoricos, flitoLogisticaDocumentos, flitoLogisticaDocumentosCatalogo, flitoTramites, vehicles,
} from '../../db/schema.js';
import { TRAMITE_VIVO } from '../../shared/tramite-vigente.js';
import { excepcionLogisticaViva } from '../flito-liquidacion/gestiona-logistica.js';
import { estadoPoolSql } from './flito-logistica.aprobado.js';
import { LogisticaError, type Tx } from './flito-logistica.base.js';
import { excepcionLogisticaVivaSql, gestionaLogistica, tramitesConExcepcionLogistica } from './flito-logistica.gestion.js';
import { mapaCatalogoDocumentos, type MapaCatalogo } from './flito-logistica-documentos-catalogo.service.js';

// ── La cuenta de logística, por trámite (ADR-0064) ──────────────────────────────────────────────────────────────────
//
// «FLITO gestiona este trámite» (compañía encendida o excepción viva) se define en `flito-logistica.gestion.ts`, y aquí se
// reexporta. Los predicados de abajo exigen `clients` en el FROM, unido por `flito_tramites.compania_id`.
export { excepcionLogisticaVivaSql, proveedorVigenteTramiteSql, tramiteGestionadoSql } from './flito-logistica.gestion.js';

/** Fecha del estado del trámite: la aprobación o, si FLIT no la trajo, la creación (sobrecuenta a la vista, §14). */
export const fechaEstadoSql = (): SQL => sql`COALESCE(${flitoTramites.fechaAprobacion}, ${flitoTramites.createdAt})`;

/**
 * El trámite entra por la regla de su compañía: logística encendida y [P-C] lo aprobado ANTES de encenderla no entra
 * (`logistica_habilitada_en` NULL = sin restricción: el histórico lo cubre la depuración).
 */
export const reglaCompaniaSql = (): SQL => sql`(${clients.logisticaAutogestionable} = false
  AND (${clients.logisticaHabilitadaEn} IS NULL OR ${fechaEstadoSql()} >= ${clients.logisticaHabilitadaEn}))`;

/** El trámite lo cerró la depuración P-B y nadie lo ha reabierto. */
const cierreHistoricoVivoSql = (): SQL => sql`EXISTS (SELECT 1 FROM ${flitoLogisticaCierresHistoricos} h
  WHERE h.tramite_id = ${flitoTramites.id} AND h.revertido_en IS NULL)`;

/**
 * El trámite está en logística (§3.3 y ADR-0064 §Reglas 2):
 *   · compañía conocida, trámite Entregado o Aprobado y no retenido (`estadoPoolSql`) y vivo (`TRAMITE_VIVO`);
 *   · entra por la regla de su compañía (`reglaCompaniaSql`) o porque lo agregaron a la cuenta (excepción viva), que salta
 *     la compañía apagada y [P-C];
 *   · sin cierre histórico vivo (depuración P-B, reversible uno a uno): la excepción NO lo salta.
 */
export const tramiteEnLogisticaSql = (): SQL => sql`(${flitoTramites.companiaId} IS NOT NULL
  AND ${estadoPoolSql}
  AND ${TRAMITE_VIVO()}
  AND (${reglaCompaniaSql()} OR ${excepcionLogisticaVivaSql()})
  AND NOT ${cierreHistoricoVivoSql()})`;

/**
 * Por qué un trámite NO entra (ADR-0064 §Reglas 3), o NULL si entra. Gana la primera condición que aplica. Supone un
 * trámite ya filtrado por `estadoPoolSql` y `TRAMITE_VIVO` (el muro).
 */
export const motivoNoEntraSql = (): SQL<MotivoNoEntra | null> => sql<MotivoNoEntra | null>`CASE
  WHEN ${flitoTramites.companiaId} IS NULL THEN 'sin_compania'
  WHEN ${cierreHistoricoVivoSql()} THEN 'cerrado_por_depuracion'
  WHEN ${reglaCompaniaSql()} OR ${excepcionLogisticaVivaSql()} THEN NULL
  WHEN ${clients.logisticaAutogestionable} THEN 'logistica_apagada'
  ELSE 'aprobado_antes_de_habilitar' END`;

// ── Documentos esperados (Épica #15055, B1a; ADR-0063 §Reglas 2) ────────────────────────────────────────────────────
//
// `D` = las claves que se recogen por defecto: entradas del catálogo `activo AND por_defecto`. Desde B1b (ADR-0063
// §Reglas 5) la placa ya no se agrega por tipo de trámite: `tipos_tramite_con_placa` no se lee ni se escribe. Las placas
// ya materializadas siguen su ciclo; las virtuales por la lista desaparecen (sin backfill).
//   · Solicitados (B1b, solo el envío): una clave activa que el operador suma en «Mandar a recoger» es un documento
//     virtual más del trámite (`documentosDelPool` con `solicitadas`); `asegurarDocumentos` la materializa.
//   · Materializados: cualquier documento del trámite en `generado` (o `gestion_cliente`, en «Hoy») se espera siempre,
//     aunque su entrada esté inactiva o haya dejado de ser por defecto.
//   · Virtuales: cada clave de `D` sin fila, solo si el trámite NO HA SALIDO (ningún documento suyo fuera de
//     `generado`). Generaliza la regla (b) de la placa: no resucitar trámites cuya licencia ya salió.

/** El trámite ya salió: algún documento suyo está fuera de `generado`. Exige `flito_tramites` en el FROM. */
export const tramiteSalioSql = (): SQL => sql`EXISTS (SELECT 1 FROM ${flitoLogisticaDocumentos} sd
  WHERE sd.tramite_id = ${flitoTramites.id} AND sd.estado <> 'generado')`;

/** Las claves de `D` (subconsulta de una columna `clave`): iguales para todo trámite. */
export const clavesPorDefectoSql = (): SQL => sql`(SELECT dc.clave FROM ${flitoLogisticaDocumentosCatalogo} dc
  WHERE dc.activo AND dc.por_defecto)`;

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
 * `D` en memoria, con el mismo criterio que `clavesPorDefectoSql`: las claves activas y por defecto, en el orden del
 * catálogo. `catalogo` completo (de `mapaCatalogoDocumentos`).
 */
export function clavesPorDefecto(catalogo: MapaCatalogo): string[] {
  return [...catalogo.values()]
    .filter((c) => c.activo && c.porDefecto)
    .sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave))
    .map((c) => c.clave);
}

/**
 * Entrada a la logística [P-C]: la fecha del estado o el encendido de la logística, lo que sea posterior. Si el trámite
 * entra SOLO por la excepción (ADR-0064 §Reglas 5), cuenta desde que lo agregaron: así un aprobado de hace 60 días no llega
 * a «Hoy» ya en alerta. `GREATEST` ignora los NULL.
 */
export const fechaEntradaSql = (): SQL => sql`CASE
  WHEN ${reglaCompaniaSql()} IS NOT TRUE AND ${excepcionLogisticaVivaSql()}
    THEN GREATEST(${fechaEstadoSql()}, (SELECT max(${flitoExcepcionesAutogestion.createdAt}) FROM ${flitoExcepcionesAutogestion}
      WHERE ${excepcionLogisticaViva()}))
  ELSE GREATEST(${fechaEstadoSql()}, ${clients.logisticaHabilitadaEn}) END`;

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
 * el escaneo) y el proveedor vigente del trámite (ADR-0039 §6.3; ADR-0064 §Reglas 4).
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
  const catalogo = await mapaCatalogoDocumentos(tx);
  const tramites = await tx.select({
    tramiteId: flitoTramites.id, organismoCodigo: flitoTramites.organismoCodigo, companiaId: flitoTramites.companiaId,
    companiaNit: flitoTramites.companiaNit, vehiculoId: flitoTramites.vehiculoId, placa: vehicles.plate,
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
    for (const c of clavesPorDefecto(catalogo)) {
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
  const companiaDe = new Map<number, { proveedorId: string | null; autogestionable: boolean }>();
  if (companias.length) {
    const filas = await tx.select({ id: clients.id, proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable })
      .from(clients).where(inArray(clients.id, companias)).orderBy(clients.id).for('share');
    for (const c of filas) companiaDe.set(c.id, c);
  }
  // Compañía autogestionada = sin proveedor en sus licencias, salvo las de un trámite agregado a la cuenta (mismo criterio
  // que `bloquearCompania`). La excepción se lee con la compañía ya bloqueada.
  const conExcepcion = await tramitesConExcepcionLogistica(tx, valores.flatMap((v) => (companiaDe.get(v.companiaId!)?.autogestionable ? [v.tramiteId] : [])));
  for (const v of valores) {
    const c = companiaDe.get(v.companiaId!);
    v.proveedorLogisticaId = c && gestionaLogistica(c.autogestionable, conExcepcion.has(v.tramiteId)) ? c.proveedorId : null;
  }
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
