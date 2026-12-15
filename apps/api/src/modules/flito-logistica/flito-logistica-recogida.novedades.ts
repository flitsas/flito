// Épica #15021 (ADR-0062, bloque 2, B2a; delta docs/diseno/epica-15021-bloque2-ruta-delta.md §2 G5) — Novedades de la
// ruta: las crean el extra y la corrección «La recogí» (duplicado, extra sin trámite, reubicado y «lo físico manda»), las
// lista «Hoy» y las resuelve Operaciones.
//
// Reglas:
//   · Una sola abierta por documento y tipo (`uq_flito_log_rec_novedades_documento_abierta`): el INSERT va con
//     ON CONFLICT DO NOTHING sobre ese objetivo; un reescaneo no crea otra ni repite el aviso (nota N5 de `albert`).
//   · Aviso `novedad_recogida` (bloque 5) en la misma transacción, llave `novedad_recogida:<novedadId>`, para Operaciones y
//     el líder (`DESTINATARIOS_AVISO_LOGISTICA`); el push se patea después del commit (lo hace quien abrió la transacción).
//   · [P10] «Novedades de la ruta» lista TODAS las abiertas, sin filtro de fecha ni tope, la más vieja primero
//     (`creado_en, id`). Al proveedor, solo las de OT de su proveedor.
//   · [P4] Resoluciones manuales por tipo (`RESOLUCIONES_POR_TIPO_NOVEDAD`, 422 fuera de ellas); `extra_sin_tramite` se
//     cierra solo, en la transacción de «Asignar trámite» de «LT pendientes» (que no tiene «Devolver»: la rama `devuelto`
//     de `cerrarNovedadesSinTramite` no tiene llamador hoy). Las resoluciones solo registran: no mueven documentos ni
//     crean tramos.
//   · G5, contexto del duplicado: con ítem `recogido` anterior, su `marcado_en`, su recogida y su mensajero; sin ítem
//     (flujo viejo, «Recoger licencias»), `fecha` = el primer evento del documento que lo dejó en `recogido`
//     (`flito_logistica_eventos.creado_en`), y recogida y mensajero en null.
//   · Sin propietario, cédula ni contacto del titular (sin `logPiiAccess`): placa, trámite y compañía, como «Hoy».
import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  RESOLUCIONES_POR_TIPO_NOVEDAD, type ContextoNovedadDto, type NovedadRecogidaDto, type ResolucionManualNovedad,
  type TipoExclusionRecogida, type TipoNovedadRecogida,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaRecogidaExclusiones, flitoLogisticaRecogidaItems,
  flitoLogisticaRecogidaNovedades, flitoLogisticaRecogidaOts, flitoLogisticaRecogidas, flitoTramites, organismosTransitoConfig,
  users, vehicles,
} from '../../db/schema.js';
import { condicionPorProveedor } from '../../shared/alcance-filas.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { nombreDocumentoSql } from './flito-logistica-documentos-catalogo.service.js';
import type { DbOrTx, LogisticaCtx, Tx } from './flito-logistica.base.js';
import { NovedadNoEncontradaError, NovedadResueltaError, ResolucionNoPermitidaError } from './flito-logistica-recogida.errors.js';
import { nombreParaAlcance } from './flito-logistica-recogida.ots.js';

const N = flitoLogisticaRecogidaNovedades;
const O = flitoLogisticaRecogidaOts;
const R = flitoLogisticaRecogidas;
const I = flitoLogisticaRecogidaItems;
const D = flitoLogisticaDocumentos;
const E = flitoLogisticaRecogidaExclusiones;

// ── Crear (con su aviso) ────────────────────────────────────────────────────────────────────────────────────────────

export interface NuevaNovedad {
  ot: { id: string; proveedorLogisticaId: string; organismoCodigo: string };
  tipo: TipoNovedadRecogida;
  documentoId: string;
  /** `duplicado`: el documento que ya estaba (CHECK `ck_flito_log_rec_novedades_duplicado`). */
  documentoExistenteId?: string | null;
  exclusionId?: string | null;
  itemRelacionadoId?: string | null;
}

export interface NovedadCreada { id: string; nueva: boolean; push: boolean }

/** Crea la novedad y su aviso `novedad_recogida`, o devuelve la abierta del mismo documento y tipo (sin aviso nuevo). */
export async function crearNovedad(tx: Tx, n: NuevaNovedad, ctx: LogisticaCtx): Promise<NovedadCreada> {
  const [creada] = await tx.insert(N).values({
    recogidaOtId: n.ot.id, tipo: n.tipo, documentoId: n.documentoId, documentoExistenteId: n.documentoExistenteId ?? null,
    exclusionId: n.exclusionId ?? null, itemRelacionadoId: n.itemRelacionadoId ?? null, creadoPorId: ctx.userId,
  }).onConflictDoNothing({ target: [N.documentoId, N.tipo], where: sql`resuelta_en IS NULL AND documento_id IS NOT NULL` })
    .returning({ id: N.id });
  if (!creada) {
    const [abierta] = await tx.select({ id: N.id }).from(N)
      .where(and(eq(N.documentoId, n.documentoId), eq(N.tipo, n.tipo), isNull(N.resueltaEn))).limit(1);
    if (!abierta) throw new Error('Invariante rota: la novedad abierta del documento no aparece tras el conflicto');
    return { id: abierta.id, nueva: false, push: false };
  }
  const aviso = await encolarAvisoLogistica(tx, {
    tipo: 'novedad_recogida', clave: `novedad_recogida:${creada.id}`, proveedorLogisticaId: n.ot.proveedorLogisticaId,
    ref: { tipo: 'novedad', id: creada.id }, organismoCodigo: n.ot.organismoCodigo,
  });
  return { id: creada.id, nueva: true, push: aviso.pushPendientes > 0 };
}

// ── Leer ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Las novedades que cumplen `donde` (con el alcance del proveedor aplicado), la más vieja primero. */
async function novedadesDto(exec: DbOrTx, donde: SQL, alcance: AlcanceResuelto): Promise<NovedadRecogidaDto[]> {
  const creador = alias(users, 'creador');
  const filas = await exec.select({
    id: N.id, tipo: N.tipo, creadaEn: N.creadoEn, documentoId: N.documentoId, exclusionId: N.exclusionId, itemRelacionadoId: N.itemRelacionadoId,
    placa: vehicles.plate, tipoDocumento: D.tipo, nombreDocumento: nombreDocumentoSql(D.tipo) as SQL<string | null>,
    tramiteId: flitoTramites.id, tramiteNumero: flitoTramites.idFlit, tramiteTipo: flitoTramites.tipoTramite,
    companiaId: clients.id, companiaNombre: clients.name,
    organismoCodigo: O.organismoCodigo, organismoNombre: organismosTransitoConfig.alias,
    recogidaId: R.id, recogidaNumero: R.numero, enviadaEn: R.enviadaEn,
    creadorId: N.creadoPorId, creadorNombre: creador.name, creadorProveedor: creador.flitoProveedorId,
  }).from(N)
    .innerJoin(O, eq(O.id, N.recogidaOtId))
    .innerJoin(R, eq(R.id, O.recogidaId))
    .innerJoin(creador, eq(creador.id, N.creadoPorId))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, O.organismoCodigo))
    .leftJoin(D, eq(D.id, N.documentoId))
    .leftJoin(vehicles, eq(vehicles.id, D.vehiculoId))
    .leftJoin(flitoTramites, eq(flitoTramites.id, D.tramiteId))
    .leftJoin(clients, eq(clients.id, D.companiaId))
    .where(and(donde, condicionPorProveedor(O.proveedorLogisticaId, alcance)))
    .orderBy(asc(N.creadoEn), asc(N.id));
  if (!filas.length) return [];
  const contextos = await contextosDe(exec, filas, alcance);
  return filas.map((f) => ({
    id: f.id, tipo: f.tipo as TipoNovedadRecogida, creadaEn: f.creadaEn.toISOString(),
    placa: f.placa ?? null, tipoDocumento: f.tipoDocumento ?? null, nombreDocumento: f.nombreDocumento ?? null,
    tramite: f.tramiteId ? { id: f.tramiteId, numero: f.tramiteNumero ?? '', tipo: f.tramiteTipo ?? '' } : null,
    compania: f.companiaId != null ? { id: f.companiaId, nombre: f.companiaNombre ?? '' } : null,
    organismo: { codigo: f.organismoCodigo, nombre: f.organismoNombre ?? f.organismoCodigo },
    recogida: { id: f.recogidaId, numero: f.recogidaNumero, enviadaEn: f.enviadaEn.toISOString() },
    mensajero: { id: f.creadorId, nombre: nombreParaAlcance(alcance, f.creadorNombre, f.creadorProveedor) },
    contexto: contextos.get(f.id) ?? null,
  }));
}

interface FilaContexto { id: string; tipo: string; documentoId: string | null; exclusionId: string | null; itemRelacionadoId: string | null }

/** El contexto de cada novedad (G5), en tres consultas por lote: ítems relacionados, exclusiones y fechas del flujo viejo. */
async function contextosDe(exec: DbOrTx, filas: readonly FilaContexto[], alcance: AlcanceResuelto): Promise<Map<string, ContextoNovedadDto>> {
  const salida = new Map<string, ContextoNovedadDto>();
  const itemIds = [...new Set(filas.flatMap((f) => (f.itemRelacionadoId ? [f.itemRelacionadoId] : [])))];
  const exclusionIds = [...new Set(filas.flatMap((f) => (f.exclusionId ? [f.exclusionId] : [])))];
  const mensajero = alias(users, 'mensajero');
  const items = itemIds.length ? await exec.select({
    id: I.id, marcadoEn: I.marcadoEn, recogidaNumero: R.numero, nombre: mensajero.name, proveedor: mensajero.flitoProveedorId,
  }).from(I).innerJoin(O, eq(O.id, I.recogidaOtId)).innerJoin(R, eq(R.id, O.recogidaId)).innerJoin(mensajero, eq(mensajero.id, O.mensajeroId))
    .where(inArray(I.id, itemIds)) : [];
  const exclusiones = exclusionIds.length ? await exec.select({
    id: E.id, tipo: E.tipo, creadaEn: E.creadoEn, nombre: users.name, proveedor: users.flitoProveedorId,
  }).from(E).innerJoin(users, eq(users.id, E.creadoPorId)).where(inArray(E.id, exclusionIds)) : [];
  // Duplicado del flujo viejo (sin ítem): la primera vez que el documento quedó `recogido`.
  const sinItem = [...new Set(filas.flatMap((f) => (f.tipo === 'duplicado' && !f.itemRelacionadoId && f.documentoId ? [f.documentoId] : [])))];
  const viejas = sinItem.length ? await exec.select({
    documentoId: flitoLogisticaEventos.documentoId, fecha: sql<Date>`min(${flitoLogisticaEventos.createdAt})`.mapWith(flitoLogisticaEventos.createdAt),
  }).from(flitoLogisticaEventos)
    .where(and(inArray(flitoLogisticaEventos.documentoId, sinItem), sql`${flitoLogisticaEventos.estadoNuevo} = 'recogido'`))
    .groupBy(flitoLogisticaEventos.documentoId) : [];
  const itemDe = new Map(items.map((x) => [x.id, x]));
  const exclusionDe = new Map(exclusiones.map((x) => [x.id, x]));
  const fechaViejaDe = new Map(viejas.map((x) => [x.documentoId, x.fecha]));
  const iso = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString() : null);
  for (const f of filas) {
    const it = f.itemRelacionadoId ? itemDe.get(f.itemRelacionadoId) : undefined;
    if (f.tipo === 'duplicado') {
      salida.set(f.id, it
        ? { tipo: 'recogida_anterior', fecha: iso(it.marcadoEn), recogidaNumero: it.recogidaNumero, mensajeroNombre: nombreParaAlcance(alcance, it.nombre, it.proveedor) }
        : { tipo: 'recogida_anterior', fecha: iso(f.documentoId ? fechaViejaDe.get(f.documentoId) : null), recogidaNumero: null, mensajeroNombre: null });
    } else if (f.tipo === 'recogido_excluido' && f.exclusionId && exclusionDe.has(f.exclusionId)) {
      const x = exclusionDe.get(f.exclusionId)!;
      salida.set(f.id, { tipo: 'exclusion_revertida', exclusion: x.tipo as TipoExclusionRecogida, creadaPorNombre: nombreParaAlcance(alcance, x.nombre, x.proveedor), creadaEn: x.creadaEn.toISOString() });
    } else if (f.tipo === 'extra_reubicado' && it) {
      salida.set(f.id, { tipo: 'ot_origen', recogidaNumero: it.recogidaNumero, mensajeroNombre: nombreParaAlcance(alcance, it.nombre, it.proveedor) });
    }
  }
  return salida;
}

/** [P10] Todas las abiertas, sin filtro de fecha ni tope, la más vieja primero. */
export async function listarNovedades(alcance: AlcanceResuelto): Promise<NovedadRecogidaDto[]> {
  return novedadesDto(db, isNull(N.resueltaEn), alcance);
}

// ── Resolver ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** [P4] Operaciones resuelve: 404, 409 si ya está resuelta, 422 si la resolución no aplica al tipo. Solo registra. */
export async function resolverNovedad(
  id: string, c: { resolucion: ResolucionManualNovedad; nota?: string }, ctx: LogisticaCtx,
): Promise<NovedadRecogidaDto> {
  await db.transaction(async (tx) => {
    const [n] = await tx.select({ tipo: N.tipo, resueltaEn: N.resueltaEn }).from(N).where(eq(N.id, id)).for('update');
    if (!n) throw new NovedadNoEncontradaError();
    if (n.resueltaEn) throw new NovedadResueltaError();
    const permitidas: readonly string[] = RESOLUCIONES_POR_TIPO_NOVEDAD[n.tipo as TipoNovedadRecogida] ?? [];
    if (!permitidas.includes(c.resolucion)) throw new ResolucionNoPermitidaError();
    await tx.update(N).set({ resueltaEn: new Date(), resueltaPorId: ctx.userId, resolucion: c.resolucion, notaResolucion: c.nota ?? null })
      .where(eq(N.id, id));
  });
  const [dto] = await novedadesDto(db, eq(N.id, id), ctx.alcance);
  if (!dto) throw new NovedadNoEncontradaError();
  return dto;
}

/**
 * Cierre automático de `extra_sin_tramite` (G5): en la transacción de «Asignar trámite» (`asignado_tramite`) de «LT
 * pendientes». `devuelto` no tiene llamador hoy («LT pendientes» no tiene «Devolver»): la rama queda para cuando lo tenga.
 * Solo las abiertas del documento. Devuelve cuántas cerró.
 */
export async function cerrarNovedadesSinTramite(tx: Tx, documentoId: string, resolucion: 'asignado_tramite' | 'devuelto', ctx: LogisticaCtx): Promise<number> {
  const cerradas = await tx.update(N).set({ resueltaEn: new Date(), resueltaPorId: ctx.userId, resolucion })
    .where(and(eq(N.documentoId, documentoId), sql`${N.tipo} = 'extra_sin_tramite'`, isNull(N.resueltaEn)))
    .returning({ id: N.id });
  return cerradas.length;
}
