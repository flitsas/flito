// FLITO Logística — base compartida (HU #14108, ADR-0030 §11): contexto, error de dominio, tipos de
// transacción, constantes y helpers que usan los demás archivos del módulo. Sin dependencias de ellos, salvo las hojas
// `flito-logistica.aprobado.ts` y `flito-logistica.gestion.ts`.

import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { tipoEventoEfectivo, type EstadoDocumentoLogistica as TEstadoDoc } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaActaLineas, flitoLogisticaActas, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaRecogidaItems,
  flitoLogisticaRecogidaOts,
} from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { gestionaLogistica, tramitesConExcepcionLogistica } from './flito-logistica.gestion.js';

export const log = loggerFor('flito-logistica');

/**
 * HU #13425: `operaAjenas` = el usuario tiene `logistica.actas.operar_ajenas` (lo calcula la ruta con
 * `tieneFuncion`; el servicio no consulta permisos). Sin ella, solo opera SUS actas (CA-11). Ninguna
 * regla de este servicio lee el nombre del rol: `role` viaja solo como dato de auditoría.
 */
export interface LogisticaCtx {
  userId: number; username: string; role: string; operaAjenas: boolean;
  /** HU #14347 y #14351 (ADR-0039 §6.4): el alcance del usuario. Con `operaAjenas`, «todas las de mi alcance». */
  alcance: AlcanceResuelto;
  /** AC10 de #14351: para registrar en `logPiiAccess` la generación del PDF que esta petición provoca. No se persiste ni se loguea. */
  req?: Request;
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbOrTx = typeof db | Tx;

export const LT = 'licencia_transito' as const;

// HU #14127: definidos en `flito-logistica.aprobado.ts` (los comparte el registro masivo de viajes); se reexportan
// aquí para que el resto del módulo siga importándolos de la base.
export { normPlaca, aprobadoSql } from './flito-logistica.aprobado.js';

/** Error de negocio con estado HTTP sugerido (lo traduce la ruta). */
export class LogisticaError extends Error {
  constructor(message: string, readonly status = 400, readonly extra?: unknown, readonly codigo?: string) { super(message); }
}

// ── Transición genérica (deja evento; sostiene CA-07/RN-04/RN-07) ────────────

export interface DocMin { id: string; estado: string }
export interface TransOpts {
  motivo?: string | null; lat?: string | null; lng?: string | null; origen?: 'api' | 'usuario';
  /** HU #14114: evento tipificado (ADR-0030). Payload solo ids/códigos, nunca PII. */
  tipo?: string | null; trasladoId?: string | null; actaId?: string | null; destino?: string | null;
  payload?: Record<string, unknown> | null;
}

/**
 * Inserta un evento de bitácora. Auto-fill 1:1 de `tipo` desde estadoNuevo si `opts.tipo` no viene
 * (HU #14117). No adivina clasificado/en_flit/generado. Payload tal cual (el caller arma el literal).
 */
export async function insertarEvento(
  exec: DbOrTx, doc: { id: string; estado: string | null }, estadoNuevo: string, ctx: LogisticaCtx, opts: TransOpts = {},
): Promise<void> {
  await exec.insert(flitoLogisticaEventos).values({
    documentoId: doc.id, estadoAnterior: doc.estado, estadoNuevo, actorId: ctx.userId,
    lat: opts.lat ?? null, lng: opts.lng ?? null, motivo: opts.motivo ?? null, origen: opts.origen ?? 'usuario',
    tipo: tipoEventoEfectivo(opts.tipo ?? null, estadoNuevo),
    trasladoId: opts.trasladoId ?? null, actaId: opts.actaId ?? null,
    destino: opts.destino ?? null, payload: opts.payload ?? null,
  });
}

export async function transicionar(exec: DbOrTx, doc: DocMin, estadoNuevo: TEstadoDoc, ctx: LogisticaCtx, opts: TransOpts = {}): Promise<void> {
  const set: Record<string, unknown> = { estado: estadoNuevo, updatedAt: new Date() };
  // El motivo del documento es el de ESTA transición (o NULL): no se arrastra a estados posteriores. El historial vive en eventos.
  set.motivo = opts.motivo ?? null;
  if (opts.actaId) set.actaId = opts.actaId;
  await exec.update(flitoLogisticaDocumentos).set(set).where(eq(flitoLogisticaDocumentos.id, doc.id));
  await insertarEvento(exec, doc, estadoNuevo, ctx, opts);
}

/** Decodifica un dataURL (o base64 pelado) a Buffer. */
export function bufDesdeDataUrl(dataUrl: string): Buffer {
  const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  return Buffer.from(b64, 'base64');
}

/** ADR-0030 §17.2: una LT sin trámite resuelto no entra a un traslado, a un acta de compañía ni genera cobro. */
export class LtPendienteDeTramiteError extends LogisticaError {
  constructor(documentoIds: string[]) {
    super('Una o más LT están pendientes de trámite: resuelve el trámite antes de usarlas', 409, { documentoIds }, 'LT_PENDIENTE_DE_TRAMITE');
  }
}

/**
 * Puerta única para todo flujo que meta LT en un traslado/viaje o en un acta de compañía, FLIT o cliente:
 * lanza `LT_PENDIENTE_DE_TRAMITE` (409) si alguna tiene `tramite_id` NULL. Va ANTES de escribir o cobrar nada.
 */
export async function exigirTramiteResuelto(exec: DbOrTx, documentoIds: string[]): Promise<void> {
  if (!documentoIds.length) return;
  const pend = await exec.select({ id: flitoLogisticaDocumentos.id }).from(flitoLogisticaDocumentos)
    .where(and(inArray(flitoLogisticaDocumentos.id, documentoIds), isNull(flitoLogisticaDocumentos.tramiteId)));
  if (pend.length) throw new LtPendienteDeTramiteError(pend.map((d) => d.id));
}

// ── Dueño de la LT (HU #14346, ADR-0039 §6.3) ───────────────────────────────
//
// Orden de bloqueo: cliente antes que licencias. El PATCH de compañía toma el cliente `FOR UPDATE` y luego actualiza
// sus LT, así que quien ya tiene una LT bloqueada no puede pedir después el cliente: se tomaría el ciclo inverso.
// Esto incluye el FK `compania_id` de un INSERT, que pide `FOR KEY SHARE` y choca con ese `FOR UPDATE`.

// Autogestionada = sin proveedor: la compañía conserva el que tenía asignado (RN-PLOGC-1), pero sus licencias no llevan
// dueño (decisión del agente en F4.2, declarada al humano): ningún tercero ve las de una compañía cuya logística no gestiona
// FLITO. ADR-0064: salvo las de un trámite agregado a la cuenta, cuyo dueño es el proveedor que la compañía conserva.

/**
 * Toma el cliente `FOR SHARE` y devuelve su proveedor vigente; con `tramiteId`, el de ese trámite (ADR-0064). Va antes de
 * bloquear o escribir licencias.
 */
export async function bloquearCompania(tx: Tx, companiaId: number, tramiteId?: string): Promise<string | null> {
  const [c] = await tx.select({ proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable }).from(clients)
    .where(eq(clients.id, companiaId)).for('share');
  if (!c) return null;
  const conExcepcion = tramiteId !== undefined && c.autogestionable && (await tramitesConExcepcionLogistica(tx, [tramiteId])).has(tramiteId);
  return gestionaLogistica(c.autogestionable, conExcepcion) ? c.proveedorId : null;
}

export interface CompaniaDeDocumentos {
  id: number;
  /** El proveedor de los documentos gestionados (`null` si la compañía no tiene o si no hay ninguno). */
  proveedorId: string | null;
  /** Los documentos cuya logística gestiona FLITO: todos, o solo los de trámites agregados si la compañía autogestiona. */
  gestionados: string[];
}

/** Bloquea las compañías de estas licencias, en orden de id. La lectura de `compania_id` es sin bloqueo: no cambia en una LT con compañía. */
export async function bloquearCompaniasDeDocumentos(tx: Tx, docIds: string[]): Promise<CompaniaDeDocumentos[]> {
  if (!docIds.length) return [];
  const filas = await tx.select({
    id: flitoLogisticaDocumentos.id, companiaId: flitoLogisticaDocumentos.companiaId, tramiteId: flitoLogisticaDocumentos.tramiteId,
  }).from(flitoLogisticaDocumentos)
    .where(inArray(flitoLogisticaDocumentos.id, docIds));
  const companias = [...new Set(filas.flatMap((f) => (f.companiaId === null ? [] : [f.companiaId])))];
  if (!companias.length) return [];
  const bloqueadas = await tx.select({ id: clients.id, proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable }).from(clients)
    .where(inArray(clients.id, companias)).orderBy(clients.id).for('share');
  const autogestionadas = new Set(bloqueadas.filter((c) => c.autogestionable).map((c) => c.id));
  const conExcepcion = await tramitesConExcepcionLogistica(tx, filas.flatMap((f) => (
    f.tramiteId !== null && f.companiaId !== null && autogestionadas.has(f.companiaId) ? [f.tramiteId] : [])));
  return bloqueadas.map((c) => {
    const gestionados = filas
      .filter((f) => f.companiaId === c.id && gestionaLogistica(c.autogestionable, f.tramiteId !== null && conExcepcion.has(f.tramiteId)))
      .map((f) => f.id);
    return { id: c.id, proveedorId: gestionados.length ? c.proveedorId : null, gestionados };
  });
}

/** La LT no está en un acta abierta, ni por `acta_id` (acta sin viaje) ni por las líneas del acta. */
export const sinActaAbierta = sql`NOT EXISTS (SELECT 1 FROM ${flitoLogisticaActas} WHERE ${flitoLogisticaActas.id} = ${flitoLogisticaDocumentos.actaId} AND ${flitoLogisticaActas.estado} IN ('generada', 'despachada'))
  AND NOT EXISTS (SELECT 1 FROM ${flitoLogisticaActaLineas} JOIN ${flitoLogisticaActas} ON ${flitoLogisticaActas.id} = ${flitoLogisticaActaLineas.actaId}
    WHERE ${flitoLogisticaActaLineas.documentoId} = ${flitoLogisticaDocumentos.id} AND ${flitoLogisticaActas.estado} IN ('generada', 'despachada'))`;

/**
 * Épica #15055 (David, 2026-12-15): una OT viva cuenta como un acta abierta, así que sus documentos no cambian de dueño. Es
 * el criterio de `estadoRecogidaDe`: `esperado` (solo lo hay en una OT enviada o iniciada) o `recogido` en una de esas dos.
 * El que el mensajero marcó como «No estaba», el devuelto y el reubicado ya no van en ella.
 */
export const sinOtViva = sql`NOT EXISTS (SELECT 1 FROM ${flitoLogisticaRecogidaItems}
    WHERE ${flitoLogisticaRecogidaItems.documentoId} = ${flitoLogisticaDocumentos.id} AND ${flitoLogisticaRecogidaItems.estado} = 'esperado')
  AND NOT EXISTS (SELECT 1 FROM ${flitoLogisticaRecogidaItems} JOIN ${flitoLogisticaRecogidaOts} ON ${flitoLogisticaRecogidaOts.id} = ${flitoLogisticaRecogidaItems.recogidaOtId}
    WHERE ${flitoLogisticaRecogidaItems.documentoId} = ${flitoLogisticaDocumentos.id} AND ${flitoLogisticaRecogidaItems.estado} = 'recogido'
      AND ${flitoLogisticaRecogidaOts.estado} IN ('enviada', 'iniciada'))`;

/**
 * Al cerrarse un acta, o al salir de una OT sin recogerse: lo no entregado pasa a su proveedor vigente (el de su compañía, si
 * FLITO gestiona el trámite); lo entregado se queda con quien lo entregó. Sin proveedor vigente (o con el documento aún en
 * otra acta abierta o en una OT viva), el dueño no cambia. `en_flit` no es entregado: falta el viaje al cliente, y lo hace el
 * proveedor vigente.
 */
export async function pasarAlProveedorVigente(tx: Tx, docIds: string[]): Promise<void> {
  const D = flitoLogisticaDocumentos;
  for (const c of await bloquearCompaniasDeDocumentos(tx, docIds)) {
    if (c.proveedorId === null) continue;
    await tx.update(D).set({ proveedorLogisticaId: c.proveedorId, updatedAt: new Date() }).where(and(
      inArray(D.id, c.gestionados), eq(D.companiaId, c.id), ne(D.estado, 'entregado'), sinActaAbierta, sinOtViva,
      or(isNull(D.proveedorLogisticaId), ne(D.proveedorLogisticaId, c.proveedorId)),
    ));
  }
}
