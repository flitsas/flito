// FLITO Logística — línea de tiempo del trámite y de la LT (HU #14124; Épica #15021, bloque 5, delta §6).
// Extraída de `flito-logistica.consulta.ts`, que la re-exporta: `flito-logistica.routes.ts` no cambia (guardas,
// `enAlcanceLogistica('tramite', …)`, 404 y `no-store` siguen en la ruta).
//
// ── Reglas (delta §6.3) ─────────────────────────────────────────────────────────────────────────────────────────────
// [§6.3 una línea] Una sola línea por trámite: los eventos de TODOS sus documentos (licencia y placa), por el índice
//          `(documento_id, created_at)`, más los hitos sintéticos.
// [§6.3 fusión] Dos eventos con el mismo tipo efectivo, el mismo `created_at` (exacto, en microsegundos), el mismo
//          `actor_id`, `traslado_id`, `acta_id`, `destino` y motivo son UN hito con `documentos` = la unión. Los eventos
//          de una transacción comparten `now()` (`defaultNow()` de la tabla: ningún emisor pasa `createdAt` desde JS).
//          El `id` del hito fusionado es el del evento de la licencia.
// [§6.3 sintéticos] `entrada` (fecha `fechaEntradaSql`; documentos = la licencia, y la placa si el tipo de trámite la
//          trae), `cierre_historico` y `cierre_historico_revertido` (`hitosDeCierre`). No se guardan: `tipo` null en la
//          entrada; los del cierre conservan su tipo de siempre.
// [§6.3 no_llego] «No llegó a FLIT» (N2, B3U P4) NO es un evento: es la marca `no_llego_*` de la línea del tramo
//          (`flito_logistica_traslado_lts`). Cada línea marcada de un documento del trámite es un hito sintético
//          (fecha `no_llego_en`, actor `no_llego_por_id`, mensajero del tramo, motivo `no_llego_motivo`), fusionado como
//          los eventos (mismo instante exacto, actor, tramo y motivo → un hito con los dos documentos y el id de la línea
//          de la licencia). Limitación: otra recepción limpia la marca y el hito desaparece (no se historiza). Solo en
//          la línea del TRÁMITE: `lineaTiempoDocumento` sigue sin sintéticos.
// [Épica #15055, ADR-0064, Q7] `agregado_a_cuenta` y `quitado_de_cuenta`: la excepción de logística del trámite, viva o
//          revocada (`hitosDeCuenta`), la haya creado el muro de la cuenta o Trámites. Hitos del TRÁMITE, sin documento; como
//          los demás sintéticos, no salen en `lineaTiempoDocumento`. Sin motivo: el de Trámites es texto libre.
// [§6.3 clase] `claseDeHito(evento, tramo)` es PURA: la tabla del §6.3, fila por fila. Lo que no encaja es `otro` (la web
//          lo rotula con `rotuloEvento`).
// [§6.3 alcance] Al usuario de un proveedor: `actorNombre` y `mensajeroNombre` nulos si el actor es de otro proveedor
//          (ADR-0039 §7.2, `ajenoAlProveedor`) y `proveedorNombre` nulo (es el suyo). Sin costo: los tramos no proyectan
//          precio ni líneas. Nada del titular: el payload solo se lee aquí (ids y códigos) y no sale en el DTO.
import { and, desc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  tipoEventoEfectivo,
  type ClaseHitoLinea, type ContextoHitoDto, type EventoDocumentoLogisticaTipo, type HitoLineaTiempoLogistica,
  type DocumentoRefDto, type LineaTiempoLogistica, type MedioTramo,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoExcepcionesAutogestion, flitoLogisticaCierresHistoricos, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaMotivosLlegada,
  flitoLogisticaRecogidaOts, flitoLogisticaRecogidas, flitoLogisticaTrasladoLts, flitoLogisticaTraslados, flitoProveedores,
  flitoTramites,
  organismosTransitoConfig, users,
} from '../../db/schema.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import { ajenoAlProveedor } from './flito-logistica.alcance.js';
import { LT, LogisticaError } from './flito-logistica.base.js';
import { clavesPorDefecto, fechaEntradaSql } from './flito-logistica.elegibilidad.js';
import { mapaCatalogoDocumentos, nombreDocumentoDe, ordenDocumentoDe, type MapaCatalogo } from './flito-logistica-documentos-catalogo.service.js';

const SIN_ENLACE: AlcanceResuelto = { enlace: 'ninguno' };
const D = flitoLogisticaDocumentos;
const E = flitoLogisticaEventos;
const UUID_TEXTO = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
/** El documento del chip: su clave y su nombre del catálogo (Épica #15055, ADR-0063). */
const refDe = (cat: MapaCatalogo, clave: string): DocumentoRefDto => ({ clave, nombre: nombreDocumentoDe(cat, clave) });
/** Fusión de chips: la unión por clave, en el `orden` del catálogo (la licencia, orden 10, primero). */
function unirDocumentos(cat: MapaCatalogo, previos: readonly DocumentoRefDto[], nuevo: DocumentoRefDto): DocumentoRefDto[] {
  if (previos.some((d) => d.clave === nuevo.clave)) return [...previos];
  return [...previos, nuevo].sort((a, b) => ordenDocumentoDe(cat, a.clave) - ordenDocumentoDe(cat, b.clave) || a.clave.localeCompare(b.clave));
}

// ── Clase del hito (pura) ───────────────────────────────────────────────────────────────────────────────────────────

/** Lo que `claseDeHito` mira del evento: su tipo EFECTIVO (`tipoEventoEfectivo`). */
export interface EventoParaClase { tipo: EventoDocumentoLogisticaTipo | null }
/** Lo que mira del tramo del evento (`traslado_id`), si lo tiene. */
export interface TramoParaClase { eventoOrigen: string }

/** Las filas de la tabla del §6.3 que no dependen del tramo. */
const CLASE_POR_TIPO: Readonly<Partial<Record<EventoDocumentoLogisticaTipo, ClaseHitoLinea>>> = {
  enviado_a_ot: 'envio_ot',
  devuelto_de_ot: 'devuelto_de_ot',
  exclusion_creada: 'exclusion',
  exclusion_revertida: 'exclusion_revertida',
  no_estaba_en_ot: 'no_estaba', // «No estaba» (B2a)
  recogida: 'recogida', // con OT (B2a, `payload.otId`) o el evento viejo
  llegada: 'recepcion', // N2
  entrega: 'entrega',
};

/** Tramos cuya `salida` es el hito «tramo» (correo recibido o salida por transportadora: N1/N2). */
const ORIGENES_TRAMO_EXTERNO: ReadonlySet<string> = new Set(['recepcion_correo', 'salida_externa']);

/**
 * [§6.3 clase] Del evento a la clase. Pura: la tabla del §6.3. `destino_registrado` es `lote` solo si su tramo nació del
 * cierre de una OT (`evento_origen = 'cierre_ot'`); `salida` es `tramo` solo en un tramo `recepcion_correo` o
 * `salida_externa`. Cualquier otro tipo (o sin tipo) es `otro`.
 */
export function claseDeHito(evento: EventoParaClase, tramo: TramoParaClase | null): ClaseHitoLinea {
  const t = evento.tipo;
  if (t === 'destino_registrado') return tramo?.eventoOrigen === 'cierre_ot' ? 'lote' : 'otro';
  if (t === 'salida') return tramo && ORIGENES_TRAMO_EXTERNO.has(tramo.eventoOrigen) ? 'tramo' : 'otro';
  return (t && CLASE_POR_TIPO[t]) || 'otro';
}

// ── Lectura de eventos ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Motivo del hito: la columna `motivo` si trae texto. Si viene vacía y `payload.motivoLlegadaId`
 * es un uuid del catálogo, el nombre (aunque el motivo esté inactivo). Id que no resuelve → null.
 * El cast va detrás del formato: un jsonb sucio no puede convertirse en 22P02. La nota libre no sale.
 */
function motivoDeHito(): SQL<string | null> {
  const idTexto = sql`${E.payload}->>'motivoLlegadaId'`;
  const idUuid = sql`CASE WHEN (${idTexto}) ~ ${UUID_TEXTO} THEN (${idTexto})::uuid ELSE NULL END`;
  return sql<string | null>`CASE
    WHEN btrim(coalesce(${E.motivo}, '')) <> '' THEN ${E.motivo}
    ELSE (
      SELECT ${flitoLogisticaMotivosLlegada.nombre}
      FROM ${flitoLogisticaMotivosLlegada}
      WHERE ${flitoLogisticaMotivosLlegada.id} = (${idUuid})
      LIMIT 1
    )
  END`;
}

/** `payload.otId` si es un uuid (B2a y el bloque 1 lo escriben); si no, null. Solo se usa para leer la OT. */
const OT_ID_PAYLOAD = sql<string | null>`CASE WHEN (${E.payload}->>'otId') ~ ${UUID_TEXTO} THEN ${E.payload}->>'otId' ELSE NULL END`;

interface OtDelHito {
  recogidaNumero: number; recogidaEnviadaEn: Date; organismoNombre: string | null;
  mensajeroNombre: string | null; mensajeroProveedor: string | null; proveedorNombre: string | null;
}
interface TramoDelHito {
  eventoOrigen: string; origen: string; medio: string; transportadora: string | null; guia: string | null;
  companiaNombre: string | null; mensajeroNombre: string | null; mensajeroProveedor: string | null;
}

async function otsDe(ids: readonly string[]): Promise<Map<string, OtDelHito>> {
  if (!ids.length) return new Map();
  const O = flitoLogisticaRecogidaOts;
  const R = flitoLogisticaRecogidas;
  const filas = await db.select({
    id: O.id, recogidaNumero: R.numero, recogidaEnviadaEn: R.enviadaEn, organismoNombre: organismosTransitoConfig.alias,
    mensajeroNombre: users.name, mensajeroProveedor: users.flitoProveedorId, proveedorNombre: flitoProveedores.nombre,
  }).from(O).innerJoin(R, eq(R.id, O.recogidaId))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, O.organismoCodigo))
    .leftJoin(users, eq(users.id, O.mensajeroId))
    .leftJoin(flitoProveedores, eq(flitoProveedores.id, O.proveedorLogisticaId))
    .where(inArray(O.id, [...ids]));
  return new Map(filas.map(({ id, ...f }) => [id, f]));
}

/** Los tramos de los hitos. Sin `costo` ni líneas (§6.3: sin costo). */
async function tramosDe(ids: readonly string[]): Promise<Map<string, TramoDelHito>> {
  if (!ids.length) return new Map();
  const T = flitoLogisticaTraslados;
  const filas = await db.select({
    id: T.id, eventoOrigen: T.eventoOrigen, origen: T.origen, medio: T.medio, transportadora: T.transportadora, guia: T.guia,
    companiaNombre: clients.name, mensajeroNombre: users.name, mensajeroProveedor: users.flitoProveedorId,
  }).from(T).leftJoin(clients, eq(clients.id, T.companiaId)).leftJoin(users, eq(users.id, T.mensajeroId))
    .where(inArray(T.id, [...ids]));
  return new Map(filas.map(({ id, ...f }) => [id, f]));
}

type FilaEvento = Awaited<ReturnType<typeof leerEventos>>[number];

/** Los eventos de esos documentos, el más reciente primero y, en el mismo instante, la licencia antes que la placa. */
function leerEventos(documentoIds: readonly string[]) {
  return db.select({
    id: E.id, tipoDocumento: D.tipo, tipo: E.tipo, estadoNuevo: E.estadoNuevo,
    fecha: E.createdAt,
    /** El instante exacto (microsegundos): la fusión no puede confundir dos transacciones del mismo milisegundo. */
    instante: sql<string>`${E.createdAt}::text`,
    actorId: E.actorId, actorNombre: users.name, actorProveedorId: users.flitoProveedorId,
    trasladoId: E.trasladoId, actaId: E.actaId, destino: E.destino, motivo: motivoDeHito(),
    otId: OT_ID_PAYLOAD, payloadTipo: sql<string | null>`${E.payload}->>'tipo'`,
    organismoNombre: organismosTransitoConfig.alias,
  }).from(E)
    .innerJoin(D, eq(D.id, E.documentoId))
    .leftJoin(users, eq(E.actorId, users.id))
    .leftJoin(organismosTransitoConfig, eq(organismosTransitoConfig.codigo, D.organismoCodigo))
    .where(inArray(E.documentoId, [...documentoIds]))
    .orderBy(desc(E.createdAt), D.tipo, E.id);
}

const exclusionDe = (t: string | null): ContextoHitoDto['exclusion'] => (t === 'in_house' || t === 'por_correo' ? t : null);

/** [§6.3 clase] El contexto que el texto del §8.2 de la spec necesita, con las reglas de alcance. */
function contextoDe(
  clase: ClaseHitoLinea, f: FilaEvento, ot: OtDelHito | undefined, tramo: TramoDelHito | undefined, alcance: AlcanceResuelto,
): ContextoHitoDto {
  const mensajeroDeOt = ot ? (ajenoAlProveedor(alcance, ot.mensajeroProveedor) ? null : ot.mensajeroNombre) : null;
  const mensajeroDeTramo = tramo ? (ajenoAlProveedor(alcance, tramo.mensajeroProveedor) ? null : tramo.mensajeroNombre) : null;
  const recogida = { recogidaNumero: ot?.recogidaNumero ?? null, recogidaEnviadaEn: ot ? ot.recogidaEnviadaEn.toISOString() : null };
  const medio = (tramo?.medio ?? null) as MedioTramo | null;
  switch (clase) {
    case 'envio_ot':
      return {
        ...recogida, mensajeroNombre: mensajeroDeOt, organismoNombre: ot?.organismoNombre ?? null,
        proveedorNombre: alcance.enlace === 'proveedor' ? null : ot?.proveedorNombre ?? null,
      };
    case 'devuelto_de_ot':
      return recogida;
    case 'exclusion':
    case 'exclusion_revertida':
      return { exclusion: exclusionDe(f.payloadTipo) };
    case 'no_estaba':
      return { organismoNombre: ot?.organismoNombre ?? f.organismoNombre ?? null, mensajeroNombre: mensajeroDeOt };
    case 'recogida':
      return { organismoNombre: ot?.organismoNombre ?? f.organismoNombre ?? null, ...recogida };
    case 'lote':
      return { mensajeroNombre: mensajeroDeTramo, companiaNombre: tramo?.companiaNombre ?? null };
    case 'tramo':
      return {
        medio, transportadora: tramo?.transportadora ?? null, guia: tramo?.guia ?? null,
        organismoNombre: tramo?.origen === 'organismo' ? f.organismoNombre ?? null : null,
      };
    case 'recepcion':
      return { medio, transportadora: tramo?.transportadora ?? null, guia: tramo?.guia ?? null };
    case 'entrega':
      return { companiaNombre: tramo?.companiaNombre ?? null, medio, actaId: f.actaId ?? null };
    default:
      return {};
  }
}

/** [§6.3 fusión] La clave: tipo efectivo, instante exacto, actor, tramo, acta, destino y motivo. */
const claveFusion = (tipo: string | null, f: FilaEvento): string =>
  JSON.stringify([tipo, f.instante, f.actorId, f.trasladoId, f.actaId, f.destino, f.motivo]);

/** Los hitos de los eventos de esos documentos, clasificados, con su contexto y fusionados. */
async function hitosDeDocumentos(documentoIds: readonly string[], alcance: AlcanceResuelto): Promise<HitoLineaTiempoLogistica[]> {
  if (!documentoIds.length) return [];
  const filas = await leerEventos(documentoIds);
  const cat = await mapaCatalogoDocumentos(db);
  const otIds = [...new Set(filas.flatMap((f) => (f.otId ? [f.otId] : [])))];
  const trasladoIds = [...new Set(filas.flatMap((f) => (f.trasladoId ? [f.trasladoId] : [])))];
  const [ots, tramos] = await Promise.all([otsDe(otIds), tramosDe(trasladoIds)]);

  const porClave = new Map<string, HitoLineaTiempoLogistica>();
  for (const f of filas) {
    const tipo = tipoEventoEfectivo(f.tipo, f.estadoNuevo);
    const documento = refDe(cat, f.tipoDocumento);
    const clave = claveFusion(tipo, f);
    const previo = porClave.get(clave);
    if (previo) {
      // Fusión: el primero que llegó da el `id` (orden de `leerEventos`); los demás documentos solo suman su chip.
      previo.documentos = unirDocumentos(cat, previo.documentos, documento);
      continue;
    }
    const tramo = f.trasladoId ? tramos.get(f.trasladoId) : undefined;
    const clase = claseDeHito({ tipo }, tramo ?? null);
    porClave.set(clave, {
      id: f.id,
      tipo,
      fecha: f.fecha.toISOString(),
      actorNombre: ajenoAlProveedor(alcance, f.actorProveedorId) ? null : f.actorNombre, // §6.5: solo si el actor es de P
      destino: f.destino,
      motivo: f.motivo,
      estadoNuevo: f.estadoNuevo,
      clase,
      documentos: [documento],
      contexto: contextoDe(clase, f, f.otId ? ots.get(f.otId) : undefined, tramo, alcance),
    });
  }
  return [...porClave.values()];
}

/** Eventos de esa LT, también si sigue pendiente de trámite (`tramiteId` null). Sin hitos sintéticos. */
export async function lineaTiempoDocumento(documentoId: string, alcance: AlcanceResuelto = SIN_ENLACE): Promise<LineaTiempoLogistica> {
  const [doc] = await db.select({ id: D.id, tramiteId: D.tramiteId }).from(D)
    .where(and(eq(D.id, documentoId), eq(D.tipo, LT)))
    .limit(1);
  if (!doc) throw new LogisticaError('La LT no existe', 404);
  return { documentoId: doc.id, tramiteId: doc.tramiteId, hitos: await hitosDeDocumentos([doc.id], alcance) };
}

/**
 * Épica #15021 (§9.1): el cierre histórico de la depuración y su reapertura, como hitos del TRÁMITE (no son eventos de
 * un documento: el trámite puede no tener LT). La depuración no tiene actor; el de la reapertura sigue ADR-0039 §7.2.
 */
async function hitosDeCierre(tramiteId: string, alcance: AlcanceResuelto): Promise<HitoLineaTiempoLogistica[]> {
  const H = flitoLogisticaCierresHistoricos;
  const filas = await db.select({
    id: H.id, cerradoEn: H.cerradoEn, motivo: H.motivo, revertidoEn: H.revertidoEn, motivoReversion: H.motivoReversion,
    revertidoPorNombre: users.name, revertidoPorProveedor: users.flitoProveedorId,
  }).from(H).leftJoin(users, eq(users.id, H.revertidoPorId)).where(eq(H.tramiteId, tramiteId));
  return filas.flatMap((c) => {
    const cierre: HitoLineaTiempoLogistica = {
      id: c.id, tipo: 'cierre_historico', fecha: c.cerradoEn.toISOString(), actorNombre: null, destino: null,
      motivo: c.motivo, estadoNuevo: 'cierre_historico',
      clase: 'cierre_historico', documentos: [], contexto: {}, // §6.2: hito del trámite, sin documento
    };
    if (!c.revertidoEn) return [cierre];
    return [cierre, {
      id: `${c.id}:reabierto`, tipo: 'cierre_historico_revertido', fecha: c.revertidoEn.toISOString(),
      actorNombre: ajenoAlProveedor(alcance, c.revertidoPorProveedor) ? null : c.revertidoPorNombre,
      destino: null, motivo: c.motivoReversion, estadoNuevo: 'cierre_historico_revertido',
      clase: 'cierre_historico_revertido', documentos: [], contexto: {},
    }];
  });
}

/**
 * ADR-0064 (Q7): cuándo se agregó el trámite a la cuenta y cuándo se quitó, de sus excepciones de logística (todas: un
 * trámite agregado y quitado varias veces da todos sus hitos). El actor sigue ADR-0039 §7.2, como los vecinos.
 */
async function hitosDeCuenta(tramiteId: string, alcance: AlcanceResuelto): Promise<HitoLineaTiempoLogistica[]> {
  const X = flitoExcepcionesAutogestion;
  const creo = alias(users, 'cuenta_creo');
  const revoco = alias(users, 'cuenta_revoco');
  const filas = await db.select({
    id: X.id, creadoEn: X.createdAt, creoNombre: creo.name, creoProveedor: creo.flitoProveedorId,
    revocadoEn: X.revocadoEn, revocoNombre: revoco.name, revocoProveedor: revoco.flitoProveedorId,
  }).from(X).leftJoin(creo, eq(creo.id, X.creadoPorId)).leftJoin(revoco, eq(revoco.id, X.revocadoPorId))
    .where(and(eq(X.tramiteId, tramiteId), eq(X.concepto, 'logistica')))
    .orderBy(desc(X.createdAt), X.id);
  const hito = (
    id: string, clase: 'agregado_a_cuenta' | 'quitado_de_cuenta', fecha: Date, nombre: string | null, proveedorId: string | null,
  ): HitoLineaTiempoLogistica => ({
    id, tipo: null, fecha: fecha.toISOString(), actorNombre: ajenoAlProveedor(alcance, proveedorId) ? null : nombre,
    destino: null, motivo: null, estadoNuevo: clase, clase, documentos: [], contexto: {},
  });
  // Quitado antes que agregado: la línea va del más reciente al más antiguo, también en el mismo instante.
  return filas.flatMap((f) => [
    ...(f.revocadoEn ? [hito(`${f.id}:quitado`, 'quitado_de_cuenta', f.revocadoEn, f.revocoNombre, f.revocoProveedor)] : []),
    hito(`${f.id}:agregado`, 'agregado_a_cuenta', f.creadoEn, f.creoNombre, f.creoProveedor),
  ]);
}

/** [§6.3 sintéticos] La entrada a la logística ([P-C], `fechaEntradaSql`), con los documentos esperados. */
function hitoEntrada(tramiteId: string, entrada: Date, documentos: DocumentoRefDto[]): HitoLineaTiempoLogistica {
  return {
    id: `${tramiteId}:entrada`, tipo: null, fecha: entrada.toISOString(), actorNombre: null, destino: null, motivo: null,
    estadoNuevo: 'entrada', clase: 'entrada', documentos,
    contexto: {},
  };
}

/**
 * [§6.3 no_llego] Las líneas marcadas «No llegó» de esos documentos, en una sola lectura (sin N+1). El orden (instante,
 * licencia primero) hace que el hito fusionado lleve el id de la línea de la licencia. Sin costo: del tramo solo el
 * mensajero.
 */
async function hitosNoLlego(documentoIds: readonly string[], alcance: AlcanceResuelto): Promise<HitoLineaTiempoLogistica[]> {
  if (!documentoIds.length) return [];
  const L = flitoLogisticaTrasladoLts;
  const T = flitoLogisticaTraslados;
  const marco = alias(users, 'no_llego_actor');
  const mensajero = alias(users, 'no_llego_mensajero');
  const filas = await db.select({
    id: L.id, tipoDocumento: D.tipo, trasladoId: L.trasladoId, motivo: L.noLlegoMotivo, actorId: L.noLlegoPorId,
    fecha: L.noLlegoEn, instante: sql<string>`${L.noLlegoEn}::text`,
    actorNombre: marco.name, actorProveedorId: marco.flitoProveedorId,
    mensajeroNombre: mensajero.name, mensajeroProveedorId: mensajero.flitoProveedorId,
  }).from(L)
    .innerJoin(D, eq(D.id, L.documentoId))
    .innerJoin(T, eq(T.id, L.trasladoId))
    .leftJoin(marco, eq(marco.id, L.noLlegoPorId))
    .leftJoin(mensajero, eq(mensajero.id, T.mensajeroId))
    .where(and(inArray(L.documentoId, [...documentoIds]), isNotNull(L.noLlegoEn)))
    .orderBy(desc(L.noLlegoEn), D.tipo, L.id);
  const cat = await mapaCatalogoDocumentos(db);

  const porClave = new Map<string, HitoLineaTiempoLogistica>();
  for (const f of filas) {
    if (!f.fecha) continue; // el CHECK `noLlegoCk` lo impide; el filtro ya lo excluye
    const documento = refDe(cat, f.tipoDocumento);
    const clave = JSON.stringify([f.instante, f.actorId, f.trasladoId, f.motivo]);
    const previo = porClave.get(clave);
    if (previo) {
      previo.documentos = unirDocumentos(cat, previo.documentos, documento);
      continue;
    }
    porClave.set(clave, {
      id: `${f.id}:no_llego`, tipo: null, fecha: f.fecha.toISOString(),
      actorNombre: ajenoAlProveedor(alcance, f.actorProveedorId) ? null : f.actorNombre,
      destino: null, motivo: f.motivo, estadoNuevo: 'no_llego', clase: 'no_llego', documentos: [documento],
      contexto: { mensajeroNombre: ajenoAlProveedor(alcance, f.mensajeroProveedorId) ? null : f.mensajeroNombre },
    });
  }
  return [...porClave.values()];
}

/** Más reciente primero; en el mismo instante conserva el orden de llegada (`sort` es estable). */
const porFechaDesc = (hitos: HitoLineaTiempoLogistica[]): HitoLineaTiempoLogistica[] =>
  hitos.sort((a, b) => b.fecha.localeCompare(a.fecha));

/**
 * [§6.3 una línea] La línea del trámite: los eventos de su licencia y de su placa (fusionados), sus «No llegó», su
 * entrada, sus altas y bajas en la cuenta y su cierre histórico. `documentoId` es el de la LT (null si aún no existe). 404 si el trámite no existe.
 */
export async function lineaTiempoTramite(tramiteId: string, alcance: AlcanceResuelto = SIN_ENLACE): Promise<LineaTiempoLogistica> {
  const [t] = await db.select({
    id: flitoTramites.id, tipoTramite: flitoTramites.tipoTramite,
    entrada: sql<Date | null>`${fechaEntradaSql()}`.mapWith(flitoTramites.createdAt),
  }).from(flitoTramites).leftJoin(clients, eq(clients.id, flitoTramites.companiaId))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);
  if (!t) throw new LogisticaError('El trámite no existe', 404);
  // Épica #15055 (ADR-0063): todos los documentos del trámite, de cualquier clave del catálogo.
  const docs = await db.select({ id: D.id, tipo: D.tipo }).from(D).where(eq(D.tramiteId, t.id));
  const docIds = docs.map((d) => d.id);
  const [eventos, noLlego, cierres, cuenta, cat] = await Promise.all([
    hitosDeDocumentos(docIds, alcance), hitosNoLlego(docIds, alcance), hitosDeCierre(t.id, alcance), hitosDeCuenta(t.id, alcance),
    mapaCatalogoDocumentos(db),
  ]);
  // La entrada lleva los documentos que se recogen por defecto (`D`; desde B1b sin la placa por tipo de trámite).
  const esperados = clavesPorDefecto(cat).map((c) => refDe(cat, c));
  const entrada = t.entrada ? [hitoEntrada(t.id, t.entrada, esperados)] : [];
  return {
    documentoId: docs.find((d) => d.tipo === LT)?.id ?? null,
    tramiteId: t.id,
    hitos: porFechaDesc([...eventos, ...noLlego, ...entrada, ...cuenta, ...cierres]),
  };
}
