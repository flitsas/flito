// Épica #15021, N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md` §2–§4; diseño §3.9–§3.12 y §7.3) — los servicios de
// la API de FLIT que no crean tramos: «En camino» (G1), la recepción de un mensajero con «No llegó» (G2), «En FLIT» (G4,
// armado con `leerDocumentosEnFlit`, contrato con S1), los mensajeros para programar (G5), «La transportadora entregó»
// (G8), aplicar tarifa (G9), el tramo de cada acta (G11) y el despacho desde FLIT solo sin enlace (G12, P14). Los que
// crean tramos (G3, G6, G7) están en `flito-logistica-tramos-auto.service.ts`.
//
// RN-FL1  Alcance: sin enlace, todo; el proveedor, sus actas (`condicionActasLogistica`), sus documentos
//         (`condicionDocumentosLogistica`) y sus compañías (`condicionCompaniasLogistica`). Los nombres de personas de
//         FLITO o de otro proveedor le llegan vacíos (`nombreParaAlcance`). Las escrituras son `soloSinEnlace()`.
// RN-FL2  Bloqueos (§3.12): compañías `FOR SHARE` → tramos `ORDER BY id FOR UPDATE` → líneas → documentos `ORDER BY id`.
// RN-FL3  PII: ninguna lectura proyecta propietario, cédula, contacto ni teléfono. «En FLIT» proyecta la dirección de la
//         ficha (`clients.address`/`city`, personales en `clients.pii.ts`): su lectura queda en `pii_access_log` (R7,
//         falla abierto). Los motivos de «No llegó» no van a logs ni a `audit()`.
// RN-FL4  `audit()` solo con ids y conteos.
// RN-FL5  G2, `[DECIDIDO-EQUIPO P4]`: lo que «No llegó» deja la línea pendiente y marcada (`no_llego_*`, la marca queda
//         como historia si una recepción posterior lo trae). Un tramo sin líneas pendientes se cierra con la firma de la
//         sesión. Aviso `llegada_flit:<trasladoId>:<ref>` por tramo con algo recibido, al proveedor estampado, sin push.
// RN-FL6  G9, `[DECIDIDO-EQUIPO C2]`: la tarifa vigente AL APLICAR. Las líneas `incluido` que cuelgan de ella no cambian.
//         Los trámites se bloquean `FOR SHARE` antes de mirar la liquidación: `liquidar()` toma `FOR UPDATE`, así que
//         una línea no gana precio mientras su trámite se sella sin ella.

import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import {
  EstadoActaLogistica, EstadoDocumentoLogistica,
  type AplicarTarifaCuerpo, type AplicarTarifaDto, type DocumentoEnCaminoDto, type DocumentoEnFlitDto,
  type DocumentoPorCorreoDto, type EnCaminoDto, type EnFlitDto, type EntregadoTransportadoraDto, type EstadoTrasladoLogistica,
  type EventoOrigenTramo, type GrupoEnCaminoDto, type GrupoEnFlitDto, type LlegadaEnFlitDto, type MedioTramo,
  type MensajerosEntregaDto, type MiRutaDto, type RecepcionDto, type RecibirEnFlitCuerpo, type RecogerEnFlitDto,
  type RefOrganismoDto, type RefProveedorDto, type RutaDocumento, type TramoDeActaDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLiquidaciones, flitoLogisticaActas, flitoLogisticaDocumentos, flitoLogisticaEventos,
  flitoLogisticaRecogidaOts, flitoLogisticaTrasladoLts, flitoLogisticaTraslados, flitoProveedores, flitoTramites,
  organismosTransitoConfig, users, vehicles,
} from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import type { AlcanceResuelto } from '../../shared/middleware/frontera-enlace.js';
import type { PiiAuditOpts } from '../../shared/pii-audit.js';
import { COLUMNAS_TRAMITE_DE_DOCUMENTO, exigirDocumentosVivos } from '../../shared/tramite-vigente.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { registrarAccesoCliente } from '../siigo/siigo.pii.js';
import { condicionActasLogistica, condicionCompaniasLogistica, condicionDocumentosLogistica } from './flito-logistica.alcance.js';
import { companiaConLogisticaSql, gestionaLogistica, tramitesConExcepcionLogistica } from './flito-logistica.gestion.js';
import { bloquearCompania, log, pasarAlProveedorVigente, transicionar, type DbOrTx, type LogisticaCtx } from './flito-logistica.base.js';
import { generarActaPdf } from './flito-logistica.acta-pdf.js';
import { diasDesdeEntrada, fechaBogota } from './flito-logistica.dias-habiles.js';
import { mensajerosParaActa } from './flito-logistica.mensajeros.js';
import { precioTramoDe, type PrecioTramo } from './flito-logistica-precios.js';
import { documentosDelPool } from './flito-logistica-recogida.pool.js';
import { festivosEntre, nombreParaAlcance } from './flito-logistica-recogida.ots.js';
import { leerParametros } from './flito-logistica-recogida.service.js';
import { nombresDocumento } from './flito-logistica-documentos-catalogo.service.js';
import { insertarFirmaSesion } from './flito-logistica-traslados.nucleo.js';
import {
  CompaniaNoEncontradaTrasladoError, DespachoSoloFlitError, ExcepcionFueraDeRecepcionError, RecepcionVaciaError,
  TrasladoNoEncontradoError, TrasladoNoEnRutaError, TrasladoNoEnTransitoError,
} from './flito-logistica-traslados.errors.js';

const D = flitoLogisticaDocumentos;
const L = flitoLogisticaTrasladoLts;
const T = flitoLogisticaTraslados;
const A = flitoLogisticaActas;
const E = flitoLogisticaEventos;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOTE_IDS = 1000;
const RECURSO_TRASLADO = 'flito_logistica_traslado';

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
const porTexto = (a: string, b: string): number => a.localeCompare(b, 'es');

async function enTrozos<X>(ids: readonly string[], fn: (trozo: string[]) => Promise<X[]>): Promise<X[]> {
  const salida: X[] = [];
  for (let i = 0; i < ids.length; i += LOTE_IDS) salida.push(...await fn(ids.slice(i, i + LOTE_IDS)));
  return salida;
}

/** Nombre (alias) de cada organismo; sin alias, el código. */
async function organismosDe(exec: DbOrTx, codigos: Iterable<string | null>): Promise<Map<string, RefOrganismoDto>> {
  const unicos = [...new Set([...codigos].filter((c): c is string => !!c))];
  if (!unicos.length) return new Map();
  const filas = await exec.select({ codigo: organismosTransitoConfig.codigo, alias: organismosTransitoConfig.alias })
    .from(organismosTransitoConfig).where(inArray(organismosTransitoConfig.codigo, unicos));
  const nombre = new Map(filas.map((f) => [f.codigo, f.alias]));
  return new Map(unicos.map((c) => [c, { codigo: c, nombre: nombre.get(c) || c }]));
}

// ── G1: «En camino» ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Líneas pendientes de tramos `en_ruta` a FLIT, por el mensajero del acta, y lo que llega por correo (la MISMA lectura
 * del pool que «Hoy»). `organismo` y `salioEn` salen de la OT si el tramo es de un cierre de OT; si no, del despacho.
 */
export async function enCamino(alcance: AlcanceResuelto, o: { ahora?: Date; exec?: DbOrTx } = {}): Promise<EnCaminoDto> {
  const exec = o.exec ?? db;
  const nombreDocumento = await nombresDocumento(exec);
  const ahora = o.ahora ?? new Date();
  const OT = flitoLogisticaRecogidaOts;
  const mensajero = alias(users, 'mensajero_en_camino');
  const marco = alias(users, 'marco_no_llego');
  const provMensajero = alias(flitoProveedores, 'prov_mensajero');
  const esCierreOt: SQL = sql`${T.eventoOrigen} = 'cierre_ot'`;
  const filas = await exec.select({
    documentoId: D.id, trasladoId: T.id, tramiteId: D.tramiteId, idFlit: flitoTramites.idFlit,
    tipoTramite: flitoTramites.tipoTramite, tipoDocumento: D.tipo, placa: vehicles.plate,
    companiaId: clients.id, companiaNombre: clients.name,
    organismoCodigo: sql<string | null>`CASE WHEN ${esCierreOt} THEN ${OT.organismoCodigo} ELSE ${D.organismoCodigo} END`,
    // Cada documento del tramo deja su propia `salida` (núcleo y despacho): correlacionar también por documento usa
    // `idx_flito_log_eventos_documento` en vez de recorrer los eventos por `traslado_id`, que no tiene índice.
    salioEn: sql<Date>`COALESCE(CASE WHEN ${esCierreOt} THEN ${OT.cerradaEn} END,
      (SELECT max(e.created_at) FROM flito_logistica_documento_eventos e
        WHERE e.documento_id = ${D.id} AND e.traslado_id = ${T.id} AND e.tipo = 'salida'),
      ${T.registradoEn})`.mapWith(T.registradoEn),
    mensajeroId: mensajero.id, mensajeroNombre: mensajero.name, mensajeroProveedor: mensajero.flitoProveedorId,
    proveedorNombre: provMensajero.nombre,
    noLlegoMotivo: L.noLlegoMotivo, noLlegoEn: L.noLlegoEn, marcoNombre: marco.name, marcoProveedor: marco.flitoProveedorId,
  }).from(L)
    .innerJoin(T, eq(T.id, L.trasladoId))
    .innerJoin(A, eq(A.trasladoId, T.id))
    .innerJoin(D, eq(D.id, L.documentoId))
    .leftJoin(flitoTramites, eq(flitoTramites.id, D.tramiteId))
    .innerJoin(vehicles, eq(vehicles.id, D.vehiculoId))
    .innerJoin(clients, eq(clients.id, T.companiaId))
    .leftJoin(OT, and(esCierreOt, eq(OT.id, T.eventoRef)))
    .leftJoin(mensajero, eq(mensajero.id, sql`COALESCE(${A.mensajeroId}, ${T.mensajeroId})`))
    .leftJoin(provMensajero, eq(provMensajero.id, mensajero.flitoProveedorId))
    .leftJoin(marco, eq(marco.id, L.noLlegoPorId))
    .where(and(eq(L.estado, 'en_ruta'), eq(T.estado, 'en_ruta'), eq(T.destino, 'flit'), condicionActasLogistica(alcance)));

  const organismos = await organismosDe(exec, filas.map((f) => f.organismoCodigo));
  const grupos = new Map<number, { g: GrupoEnCaminoDto; organismos: Set<string> }>();
  for (const f of filas) {
    const id = f.mensajeroId ?? 0;
    let grupo = grupos.get(id);
    if (!grupo) {
      grupo = {
        g: {
          mensajero: { id, nombre: nombreParaAlcance(alcance, f.mensajeroNombre, f.mensajeroProveedor) },
          proveedor: f.mensajeroProveedor ? { id: f.mensajeroProveedor, nombre: f.proveedorNombre ?? '' } : null,
          ultimoSalioEn: iso(f.salioEn), organismos: 0, documentos: [],
        },
        organismos: new Set(),
      };
      grupos.set(id, grupo);
    }
    const salio = iso(f.salioEn);
    if (salio > grupo.g.ultimoSalioEn) grupo.g.ultimoSalioEn = salio;
    if (f.organismoCodigo) grupo.organismos.add(f.organismoCodigo);
    const doc: DocumentoEnCaminoDto = {
      documentoId: f.documentoId, trasladoId: f.trasladoId, tramiteId: f.tramiteId ?? '', idFlit: f.idFlit ?? '',
      tipoTramite: f.tipoTramite ?? '', tipoDocumento: f.tipoDocumento, nombreDocumento: nombreDocumento(f.tipoDocumento), placa: f.placa ?? '',
      compania: { id: f.companiaId, nombre: f.companiaNombre }, organismo: f.organismoCodigo ? organismos.get(f.organismoCodigo) ?? null : null,
      salioEn: salio,
      noLlego: f.noLlegoMotivo && f.noLlegoEn
        ? { motivo: f.noLlegoMotivo, porNombre: nombreParaAlcance(alcance, f.marcoNombre, f.marcoProveedor), en: iso(f.noLlegoEn) }
        : null,
    };
    grupo.g.documentos.push(doc);
  }
  const listaGrupos = [...grupos.values()].map(({ g, organismos: o2 }) => ({
    ...g, organismos: o2.size,
    documentos: g.documentos.sort((a, b) => porTexto(a.compania.nombre, b.compania.nombre) || porTexto(a.placa, b.placa)
      || porTexto(a.documentoId, b.documentoId)),
  })).sort((a, b) => a.ultimoSalioEn.localeCompare(b.ultimoSalioEn) || a.mensajero.id - b.mensajero.id);

  const porCorreo: DocumentoPorCorreoDto[] = (await documentosDelPool(exec, { alcance }))
    .filter((d) => d.situacion === 'por_correo')
    .map((d) => ({
      llave: { tramiteId: d.tramiteId, tipoDocumento: d.tipoDocumento },
      documentoId: d.documentoId, nombreDocumento: d.nombreDocumento, idFlit: d.idFlit, tipoTramite: d.tipoTramite ?? '', placa: d.placa ?? '',
      compania: { id: d.companiaId, nombre: d.companiaNombre, proveedorLogisticaId: d.proveedorLogisticaId },
      organismo: d.organismoCodigo ? { codigo: d.organismoCodigo, nombre: d.organismoNombre ?? d.organismoCodigo } : null,
      porque: d.exclusion?.tipo === 'por_correo'
        ? {
          tipo: 'exclusion' as const, motivo: d.exclusion.motivo,
          porNombre: nombreParaAlcance(alcance, d.exclusion.creadaPorNombre, d.exclusion.creadaPorProveedor),
          en: d.exclusion.creadaEn.toISOString(),
        }
        : { tipo: 'organismo_fuera_de_ruta' as const, desde: d.entroEn.toISOString() },
    }))
    .sort((a, b) => porTexto(a.compania.nombre, b.compania.nombre) || porTexto(a.placa, b.placa)
      || porTexto(`${a.llave.tramiteId}|${a.llave.tipoDocumento}`, `${b.llave.tramiteId}|${b.llave.tipoDocumento}`));

  return { generadoEn: ahora.toISOString(), grupos: listaGrupos, porCorreo };
}

// ── G2: recepción de un mensajero con «No llegó» ────────────────────────────────────────────────────────────────────

interface Recibido { dto: RecepcionDto; cerradas: string[] }

/** RN-FL5. Una transacción; 409 `TRASLADO_NO_EN_RUTA`, 422 `RECEPCION_VACIA` y `EXCEPCION_FUERA_DE_RECEPCION`. */
export async function recibirDeMensajero(cuerpo: RecibirEnFlitCuerpo, ctx: LogisticaCtx): Promise<RecepcionDto> {
  const ref = randomUUID();
  const trasladoIds = [...new Set(cuerpo.trasladoIds.map((id) => id.toLowerCase()))].sort();
  const motivoDe = new Map(cuerpo.excepciones.map((x) => [x.documentoId.toLowerCase(), x.motivo.trim()]));

  const r: Recibido = await db.transaction(async (tx) => {
    // `compania_id` de un tramo no cambia: se lee sin bloqueo para tomar las compañías antes que los tramos (§3.12).
    const companias = [...new Set((await tx.select({ c: T.companiaId }).from(T).where(inArray(T.id, trasladoIds))).map((f) => f.c))];
    if (companias.length) {
      await tx.select({ id: clients.id }).from(clients).where(inArray(clients.id, companias)).orderBy(clients.id).for('share');
    }
    const tramos = await tx.select({ id: T.id, estado: T.estado, destino: T.destino, companiaId: T.companiaId, mensajeroId: T.mensajeroId })
      .from(T).where(inArray(T.id, trasladoIds)).orderBy(T.id).for('update');
    const actas = tramos.length
      ? await tx.select({ id: A.id, trasladoId: A.trasladoId, mensajeroId: A.mensajeroId, proveedorId: A.proveedorLogisticaId })
        .from(A).where(inArray(A.trasladoId, trasladoIds))
      : [];
    const actaDe = new Map(actas.map((a) => [a.trasladoId, a]));
    const tramoDe = new Map(tramos.map((t) => [t.id, t]));
    const ajenos = trasladoIds.filter((id) => {
      const t = tramoDe.get(id);
      const a = actaDe.get(id);
      return !t || !a || t.estado !== 'en_ruta' || t.destino !== 'flit' || (a.mensajeroId ?? t.mensajeroId) !== cuerpo.mensajeroId;
    });
    if (ajenos.length) throw new TrasladoNoEnRutaError(ajenos);

    const lineas = await tx.select({
      id: L.id, trasladoId: L.trasladoId, documentoId: L.documentoId, estado: L.estado, motivoLlegadaId: L.motivoLlegadaId,
    }).from(L).where(inArray(L.trasladoId, trasladoIds)).orderBy(L.id).for('update');
    const pendientes = lineas.filter((l) => l.estado === 'en_ruta');
    const pendienteDe = new Map(pendientes.map((l) => [l.documentoId.toLowerCase(), l]));
    const fuera = [...motivoDe.keys()].filter((d) => !pendienteDe.has(d));
    if (fuera.length) throw new ExcepcionFueraDeRecepcionError(fuera);
    const recibidas = pendientes.filter((l) => !motivoDe.has(l.documentoId.toLowerCase()));
    if (!recibidas.length) throw new RecepcionVaciaError();

    const docs = await tx.select({ id: D.id, estado: D.estado, ...COLUMNAS_TRAMITE_DE_DOCUMENTO }).from(D)
      .where(inArray(D.id, recibidas.map((l) => l.documentoId))).orderBy(D.id).for('update');
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409).
    const docDe = new Map(docs.map((d) => [d.id, d]));
    const ahora = new Date();

    for (const [documentoId, motivo] of motivoDe) {
      await tx.update(L).set({ noLlegoMotivo: motivo, noLlegoPorId: ctx.userId, noLlegoEn: ahora }).where(eq(L.id, pendienteDe.get(documentoId)!.id));
    }
    await tx.update(L).set({ estado: 'entregado' }).where(inArray(L.id, recibidas.map((l) => l.id)));
    for (const l of recibidas) {
      const d = docDe.get(l.documentoId);
      const actaId = actaDe.get(l.trasladoId)!.id;
      if (d) {
        await transicionar(tx, d, EstadoDocumentoLogistica.EN_FLIT, ctx, {
          tipo: 'llegada', trasladoId: l.trasladoId, actaId, destino: 'flit',
          payload: { trasladoId: l.trasladoId, actaId, motivoLlegadaId: l.motivoLlegadaId },
        });
      }
    }

    const cerradas: string[] = [];
    for (const t of tramos) {
      const acta = actaDe.get(t.id)!;
      const suyas = recibidas.filter((l) => l.trasladoId === t.id);
      const quedan = pendientes.some((l) => l.trasladoId === t.id && motivoDe.has(l.documentoId.toLowerCase()));
      if (!quedan) {
        await tx.update(T).set({ estado: 'entregado', updatedAt: ahora }).where(eq(T.id, t.id));
        await tx.update(A).set({ estado: EstadoActaLogistica.ENTREGADA, entregadoEn: ahora, updatedAt: ahora }).where(eq(A.id, acta.id));
        await insertarFirmaSesion(tx, { actaId: acta.id, rol: 'recibe', ctx });
        await pasarAlProveedorVigente(tx, lineas
          .filter((l) => l.trasladoId === t.id && (l.estado === 'entregado' || l.estado === 'en_ruta'))
          .map((l) => l.documentoId));
        cerradas.push(acta.id);
      }
      if (suyas.length) {
        await encolarAvisoLogistica(tx, {
          tipo: 'llegada_flit', clave: `llegada_flit:${t.id}:${ref}`, proveedorLogisticaId: acta.proveedorId ?? null,
          ref: { tipo: 'traslado', id: t.id }, companiaId: t.companiaId, cantidad: suyas.length,
        });
      }
    }
    return { dto: { recibidos: recibidas.length, excepciones: motivoDe.size, trasladoIds }, cerradas };
  });

  for (const actaId of r.cerradas) await regenerarPdf(actaId, 'la recepción en FLIT', ctx);
  if (ctx.req) {
    await audit(ctx.req, {
      action: 'update', resource: RECURSO_TRASLADO, resourceId: trasladoIds.join(','),
      detail: `Recepción en FLIT del mensajero ${cuerpo.mensajeroId}: ${r.dto.recibidos} recibido(s), `
        + `${r.dto.excepciones} «No llegó», ${trasladoIds.length} viaje(s), ${r.cerradas.length} cerrado(s)`,
    });
  }
  return r.dto;
}

async function regenerarPdf(actaId: string, que: string, ctx: LogisticaCtx): Promise<void> {
  try { await generarActaPdf(actaId, ctx.req); }
  catch (e) { log.warn({ actaId, err: (e as Error).message }, `no se pudo regenerar el PDF del acta tras ${que}`); }
}

// ── G4: «En FLIT» ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Contrato con S1 (B5L lo importa para la alerta `alerta_en_flit`). `proveedorLogisticaId` es el dueño de la LT
 * (`flito_logistica_documentos.proveedor_logistica_id`, uuid; `null` = solo Operaciones, ADR-0039 §6.3).
 */
export interface DocumentoEnFlitLeido {
  documentoId: string; tramiteId: string; companiaId: number; proveedorLogisticaId: string | null;
  llegoEn: Date; dias: number; alerta: boolean;
}

/** Sin línea viva en un tramo `registrado` o `en_ruta`: lo programado sale (`[DECIDIDO-EQUIPO P8]`). */
const SIN_LINEA_VIVA = sql`NOT EXISTS (SELECT 1 FROM flito_logistica_traslado_lts lv
  JOIN flito_logistica_traslados tv ON tv.id = lv.traslado_id
  WHERE lv.documento_id = ${D.id} AND lv.estado IN ('registrado', 'en_ruta') AND tv.estado IN ('registrado', 'en_ruta'))`;

/**
 * El cierre de la línea que lo trajo a FLIT: el último evento `llegada` hacia `en_flit` (una anulación o una devolución
 * que lo regresan no reinician la cuenta); si llegó antes de los tramos, su último paso a `en_flit`; si no hay bitácora,
 * la última actualización del documento.
 */
const LLEGO_EN = sql<Date>`COALESCE(
  (SELECT max(e.created_at) FROM flito_logistica_documento_eventos e WHERE e.documento_id = ${D.id} AND e.estado_nuevo = 'en_flit' AND e.tipo = 'llegada'),
  (SELECT max(e.created_at) FROM flito_logistica_documento_eventos e WHERE e.documento_id = ${D.id} AND e.estado_nuevo = 'en_flit'),
  ${D.updatedAt})`.mapWith(D.updatedAt);

/**
 * Lo `en_flit` sin línea viva en un tramo `registrado`/`en_ruta`, con sus días hábiles en FLIT (`diasDesdeEntrada`: 0
 * el día que llegó) y la alerta con la misma regla `>=` que «Hoy» (`dias_alerta_en_flit`).
 */
export async function leerDocumentosEnFlit(
  tx: DbOrTx,
  opciones: { alcance: AlcanceResuelto; hoy?: string; companiaIds?: number[] },
): Promise<{ umbralAlerta: number; documentos: DocumentoEnFlitLeido[] }> {
  const { diasAlertaEnFlit: umbralAlerta } = await leerParametros(tx, opciones.alcance);
  if (opciones.companiaIds && !opciones.companiaIds.length) return { umbralAlerta, documentos: [] };
  const hoy = opciones.hoy ?? relojBogota(new Date()).dia;
  const filas = await tx.select({
    documentoId: D.id, tramiteId: D.tramiteId, companiaId: D.companiaId, proveedorLogisticaId: D.proveedorLogisticaId, llegoEn: LLEGO_EN,
  })
    .from(D).where(and(
      eq(D.estado, EstadoDocumentoLogistica.EN_FLIT), isNotNull(D.tramiteId), isNotNull(D.companiaId), SIN_LINEA_VIVA,
      condicionDocumentosLogistica(opciones.alcance),
      opciones.companiaIds ? inArray(D.companiaId, opciones.companiaIds) : undefined,
    ));
  const desde = filas.reduce((min, f) => { const d = fechaBogota(f.llegoEn); return d < min ? d : min; }, hoy);
  const festivos = await festivosEntre(tx, desde, hoy);
  return {
    umbralAlerta,
    documentos: filas.map((f) => {
      const dias = diasDesdeEntrada(f.llegoEn, hoy, festivos);
      return {
        documentoId: f.documentoId, tramiteId: f.tramiteId!, companiaId: f.companiaId!, proveedorLogisticaId: f.proveedorLogisticaId ?? null,
        llegoEn: f.llegoEn, dias, alerta: dias >= umbralAlerta,
      };
    }),
  };
}

/** Columnas personales de la ficha que «En FLIT» entrega (R7): nombre, dirección y municipio de la compañía. */
const CAMPOS_PII_EN_FLIT: readonly string[] = [clients.name.name, clients.address.name, clients.city.name];

/** G4. Al proveedor, `tarifaFlitCliente` no viaja (ADR-0039 D4). */
export async function enFlit(alcance: AlcanceResuelto, o: { ahora?: Date; exec?: DbOrTx } = {}): Promise<EnFlitDto> {
  const exec = o.exec ?? db;
  const ahora = o.ahora ?? new Date();
  const { umbralAlerta, documentos } = await leerDocumentosEnFlit(exec, { alcance, hoy: relojBogota(ahora).dia });
  if (!documentos.length) return { generadoEn: ahora.toISOString(), umbralAlerta, grupos: [] };
  const nombreDocumento = await nombresDocumento(exec);
  const ids = documentos.map((d) => d.documentoId);

  const detalles = await enTrozos(ids, (trozo) => exec.select({
    id: D.id, tipo: D.tipo, organismoCodigo: D.organismoCodigo, idFlit: flitoTramites.idFlit,
    tipoTramite: flitoTramites.tipoTramite, placa: vehicles.plate,
  }).from(D).innerJoin(flitoTramites, eq(flitoTramites.id, D.tramiteId)).innerJoin(vehicles, eq(vehicles.id, D.vehiculoId))
    .where(inArray(D.id, trozo)));
  const llegadas = await llegadasDe(exec, ids, alcance);
  const organismos = await organismosDe(exec, detalles.map((d) => d.organismoCodigo));
  const detalleDe = new Map(detalles.map((d) => [d.id, d]));

  const companiaIds = [...new Set(documentos.map((d) => d.companiaId))];
  const companias = await exec.select({
    id: clients.id, nombre: clients.name, direccion: clients.address, municipio: clients.city,
    proveedorId: clients.flitoProveedorLogisticaId, autogestionable: clients.logisticaAutogestionable, proveedorNombre: flitoProveedores.nombre,
  }).from(clients).leftJoin(flitoProveedores, eq(flitoProveedores.id, clients.flitoProveedorLogisticaId))
    .where(inArray(clients.id, companiaIds));
  // ADR-0064: el grupo de una compañía apagada lleva su proveedor si algún documento es de un trámite agregado a la cuenta.
  const apagadas = new Set(companias.filter((c) => c.autogestionable).map((c) => c.id));
  const conExcepcion = await tramitesConExcepcionLogistica(exec, documentos.flatMap((d) => (apagadas.has(d.companiaId) ? [d.tramiteId] : [])));
  const sinEnlace = alcance.enlace === 'ninguno';
  const tarifas = new Map<number, number | null>();
  if (sinEnlace) {
    for (const c of companias) {
      const p = await precioTramoDe(c.id, { origen: 'flit', destino: 'cliente', medio: 'mensajero' }, ahora);
      tarifas.set(c.id, p ? p.valor : null);
    }
  }

  const grupos: GrupoEnFlitDto[] = [];
  for (const c of companias) {
    const docs: DocumentoEnFlitDto[] = documentos.filter((d) => d.companiaId === c.id).flatMap((d) => {
      const det = detalleDe.get(d.documentoId);
      if (!det) return [];
      const organismo = organismos.get(det.organismoCodigo) ?? null;
      return [{
        documentoId: d.documentoId, tramiteId: d.tramiteId, idFlit: det.idFlit, tipoTramite: det.tipoTramite ?? '',
        tipoDocumento: det.tipo, nombreDocumento: nombreDocumento(det.tipo), placa: det.placa ?? '', llegoEn: d.llegoEn.toISOString(),
        llegada: llegadaDto(llegadas.get(d.documentoId), organismo), dias: d.dias, alerta: d.alerta,
      }];
    }).sort((a, b) => b.dias - a.dias || porTexto(a.placa, b.placa) || porTexto(a.documentoId, b.documentoId));
    if (!docs.length) continue;
    const gestionado = docs.some((d) => gestionaLogistica(c.autogestionable, conExcepcion.has(d.tramiteId)));
    const proveedor: RefProveedorDto | null = gestionado && c.proveedorId ? { id: c.proveedorId, nombre: c.proveedorNombre ?? '' } : null;
    grupos.push({
      compania: { id: c.id, nombre: c.nombre }, proveedor,
      direccionFicha: { direccion: c.direccion || null, municipio: c.municipio || null },
      ...(sinEnlace ? { tarifaFlitCliente: tarifas.get(c.id) ?? null } : {}),
      diasMax: Math.max(...docs.map((d) => d.dias)), conAlerta: docs.filter((d) => d.alerta).length, documentos: docs,
    });
  }
  grupos.sort((a, b) => b.diasMax - a.diasMax || porTexto(a.compania.nombre, b.compania.nombre) || a.compania.id - b.compania.id);
  return { generadoEn: ahora.toISOString(), umbralAlerta, grupos };
}

/** R7: la lectura de «En FLIT» proyecta la ficha de las compañías; queda en `pii_access_log` (falla abierto). */
export async function registrarLecturaEnFlit(req: Request, dto: EnFlitDto): Promise<void> {
  if (dto.grupos.length) await registrarAccesoCliente(req, { accion: 'search', campos: CAMPOS_PII_EN_FLIT, filas: dto.grupos.length });
}

/** «En camino» y «Recoger en FLIT» (G14) proyectan el nombre de la compañía (`clients.name`). */
const CAMPOS_PII_NOMBRE_COMPANIA: readonly string[] = [clients.name.name];

/** Como R7: con documentos, la lectura de «En camino» queda en `pii_access_log`, una fila por compañía distinta (falla abierto). */
export async function registrarLecturaEnCamino(req: Request, dto: EnCaminoDto): Promise<void> {
  const companias = new Set([
    ...dto.grupos.flatMap((g) => g.documentos.map((d) => d.compania.id)), ...dto.porCorreo.map((d) => d.compania.id),
  ]);
  if (companias.size) await registrarAccesoCliente(req, { accion: 'search', campos: CAMPOS_PII_NOMBRE_COMPANIA, filas: companias.size });
}

interface LlegadaLeida { medio: MedioTramo; transportadora: string | null; mensajeroNombre: string }

/** El tramo del último evento `llegada` de cada documento: medio, transportadora y mensajero (con `nombreParaAlcance`). */
async function llegadasDe(exec: DbOrTx, ids: readonly string[], alcance: AlcanceResuelto): Promise<Map<string, LlegadaLeida>> {
  const mensajero = alias(users, 'mensajero_llegada');
  const filas = await enTrozos(ids, (trozo) => exec.select({
    documentoId: E.documentoId, en: E.createdAt, medio: T.medio, transportadora: T.transportadora,
    nombre: mensajero.name, proveedor: mensajero.flitoProveedorId,
  }).from(E).innerJoin(T, eq(T.id, E.trasladoId)).leftJoin(A, eq(A.trasladoId, T.id))
    .leftJoin(mensajero, eq(mensajero.id, sql`COALESCE(${A.mensajeroId}, ${T.mensajeroId})`))
    .where(and(inArray(E.documentoId, trozo), eq(E.tipo, 'llegada'), eq(E.estadoNuevo, 'en_flit'))));
  const ultima = new Map<string, (typeof filas)[number]>();
  for (const f of filas) {
    const previa = ultima.get(f.documentoId);
    if (!previa || new Date(f.en).getTime() > new Date(previa.en).getTime()) ultima.set(f.documentoId, f);
  }
  return new Map([...ultima].map(([id, f]) => [id, {
    medio: f.medio as MedioTramo, transportadora: f.transportadora, mensajeroNombre: nombreParaAlcance(alcance, f.nombre, f.proveedor),
  }]));
}

function llegadaDto(l: LlegadaLeida | undefined, organismo: RefOrganismoDto | null): LlegadaEnFlitDto | null {
  if (!l) return null;
  if (l.medio === 'correo_externo') return { medio: 'correo_externo', transportadora: l.transportadora ?? '', organismo };
  return { medio: 'mensajero', mensajeroNombre: l.mensajeroNombre, organismo };
}

// ── G5: mensajeros para programar ───────────────────────────────────────────────────────────────────────────────────

/** Los de FLITO y los del proveedor de la compañía (R13); al proveedor, solo los suyos. 404 fuera de su alcance. */
export async function mensajerosParaProgramar(companiaId: number, alcance: AlcanceResuelto): Promise<MensajerosEntregaDto> {
  const [c] = await db.select({
    id: clients.id, proveedorNombre: flitoProveedores.nombre,
    proveedorId: sql<string | null>`CASE WHEN ${companiaConLogisticaSql()} THEN ${clients.flitoProveedorLogisticaId} END`,
  }).from(clients).leftJoin(flitoProveedores, eq(flitoProveedores.id, clients.flitoProveedorLogisticaId))
    .where(and(eq(clients.id, companiaId), isNull(clients.deletedAt), condicionCompaniasLogistica(alcance))).limit(1);
  if (!c) throw new CompaniaNoEncontradaTrasladoError();
  const proveedor: RefProveedorDto | null = c.proveedorId ? { id: c.proveedorId, nombre: c.proveedorNombre ?? '' } : null;
  const lista = await mensajerosParaActa(alcance, c.proveedorId);
  return {
    companiaId: c.id, proveedor,
    // Al proveedor, `mensajerosParaActa` solo trae los suyos (sin `grupo`): son del proveedor de la compañía.
    mensajeros: lista.map((m) => ({
      id: m.id, nombre: m.nombre, proveedor: alcance.enlace === 'proveedor' || m.grupo === 'proveedor' ? proveedor : null,
    })),
  };
}

// ── G8: «La transportadora entregó» ─────────────────────────────────────────────────────────────────────────────────

/** Cierra un tramo de paquetería `en_ruta` con la sesión de quien confirma (`[DECIDIDO-EQUIPO P7]`). */
export async function entregadoPorTransportadora(trasladoId: string, ctx: LogisticaCtx): Promise<EntregadoTransportadoraDto> {
  if (!UUID.test(trasladoId)) throw new TrasladoNoEncontradoError();
  const r = await db.transaction(async (tx) => {
    // RN-FL2: la compañía antes que el tramo. Su `compania_id` no cambia: se lee sin bloqueo, como en G2.
    const [deTramo] = await tx.select({ companiaId: T.companiaId }).from(T).where(eq(T.id, trasladoId)).limit(1);
    if (!deTramo) throw new TrasladoNoEncontradoError();
    await bloquearCompania(tx, deTramo.companiaId);
    const [t] = await tx.select({ id: T.id, companiaId: T.companiaId, estado: T.estado, medio: T.medio })
      .from(T).where(eq(T.id, trasladoId)).limit(1).for('update');
    if (!t) throw new TrasladoNoEncontradoError();
    if (t.medio !== 'paqueteria' || t.estado !== 'en_ruta') throw new TrasladoNoEnTransitoError();
    const [acta] = await tx.select({ id: A.id }).from(A).where(eq(A.trasladoId, t.id)).limit(1);
    if (!acta) throw new TrasladoNoEncontradoError();
    const lineas = await tx.select({ id: L.id, documentoId: L.documentoId }).from(L)
      .where(and(eq(L.trasladoId, t.id), eq(L.estado, 'en_ruta'))).orderBy(L.id).for('update');
    const docs = lineas.length
      ? await tx.select({ id: D.id, estado: D.estado, ...COLUMNAS_TRAMITE_DE_DOCUMENTO }).from(D)
        .where(inArray(D.id, lineas.map((l) => l.documentoId))).orderBy(D.id).for('update')
      : [];
    exigirDocumentosVivos(docs);
    const ahora = new Date();
    if (lineas.length) await tx.update(L).set({ estado: 'entregado' }).where(inArray(L.id, lineas.map((l) => l.id)));
    for (const d of docs) {
      await transicionar(tx, d, EstadoDocumentoLogistica.ENTREGADO, ctx, {
        tipo: 'entrega', trasladoId: t.id, actaId: acta.id, destino: 'cliente', payload: { trasladoId: t.id, actaId: acta.id },
      });
    }
    await tx.update(T).set({ estado: 'entregado', updatedAt: ahora }).where(eq(T.id, t.id));
    await tx.update(A).set({ estado: EstadoActaLogistica.ENTREGADA, entregadoEn: ahora, updatedAt: ahora }).where(eq(A.id, acta.id));
    await insertarFirmaSesion(tx, { actaId: acta.id, rol: 'recibe', ctx });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    return { actaId: acta.id, dto: { trasladoId: t.id, entregadoEn: ahora.toISOString(), documentos: docs.length } };
  });
  await regenerarPdf(r.actaId, 'la entrega de la transportadora', ctx);
  if (ctx.req) {
    await audit(ctx.req, {
      action: 'update', resource: RECURSO_TRASLADO, resourceId: trasladoId,
      detail: `La transportadora entregó: ${r.dto.documentos} documento(s), confirmado con la sesión`,
    });
  }
  return r.dto;
}

// ── G9: aplicar tarifa ──────────────────────────────────────────────────────────────────────────────────────────────

/** RN-FL6. `omitidas`: no existen, ya no estaban `sin_tarifa` o su trámite está liquidado. */
export async function aplicarTarifa(cuerpo: AplicarTarifaCuerpo, ctx: LogisticaCtx): Promise<AplicarTarifaDto> {
  const pedidas = [...new Set(cuerpo.lineaIds.map((id) => id.toLowerCase()))].sort();
  const r = await db.transaction(async (tx) => {
    const lineas = await tx.select({
      id: L.id, concepto: L.conceptoPrecio, tramiteId: D.tramiteId, companiaId: T.companiaId,
      origen: T.origen, destino: T.destino, medio: T.medio,
    }).from(L).innerJoin(T, eq(T.id, L.trasladoId)).innerJoin(D, eq(D.id, L.documentoId))
      .where(inArray(L.id, pedidas)).orderBy(L.id).for('update', { of: L });
    const tramites = [...new Set(lineas.flatMap((l) => (l.tramiteId ? [l.tramiteId] : [])))].sort();
    if (tramites.length) {
      await tx.select({ id: flitoTramites.id }).from(flitoTramites).where(inArray(flitoTramites.id, tramites)).orderBy(flitoTramites.id).for('share');
    }
    const liquidados = new Set(tramites.length
      ? (await tx.select({ id: flitoLiquidaciones.tramiteId }).from(flitoLiquidaciones).where(inArray(flitoLiquidaciones.tramiteId, tramites))).map((f) => f.id)
      : []);
    const lineaDe = new Map(lineas.map((l) => [l.id, l]));
    const ahora = new Date();
    const precios = new Map<string, PrecioTramo | null>();
    const dto: AplicarTarifaDto = { aplicadas: 0, sinVigencia: [], omitidas: [] };
    for (const id of pedidas) {
      const l = lineaDe.get(id);
      if (!l || l.concepto !== 'sin_tarifa' || (l.tramiteId && liquidados.has(l.tramiteId))) { dto.omitidas.push(id); continue; }
      const ruta = { origen: l.origen as 'organismo' | 'flit', destino: l.destino as 'cliente' | 'flit', medio: l.medio as MedioTramo };
      const clave = `${l.companiaId}|${ruta.origen}|${ruta.destino}|${ruta.medio}`;
      if (!precios.has(clave)) precios.set(clave, await precioTramoDe(l.companiaId, ruta, ahora));
      const p = precios.get(clave) ?? null;
      if (!p) { dto.sinVigencia.push(id); continue; }
      await tx.update(L).set({
        conceptoPrecio: p.concepto, precio: p.valor.toFixed(2), tarifaVigenciaId: p.vigenciaId,
        precioFijadoPorId: ctx.userId, precioFijadoEn: ahora,
      }).where(and(eq(L.id, id), eq(L.conceptoPrecio, 'sin_tarifa')));
      dto.aplicadas += 1;
    }
    return dto;
  });
  if (ctx.req) {
    await audit(ctx.req, {
      action: 'update', resource: 'flito_logistica_traslado_lts',
      detail: `Aplicar tarifa vigente: ${r.aplicadas} aplicada(s), ${r.sinVigencia.length} sin vigencia, ${r.omitidas.length} omitida(s)`,
    });
  }
  return r;
}

// ── G11: el tramo de cada acta ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Completa las filas de `GET /actas` con su tramo (una consulta, sin N+1). `null`: acta sin traslado o viaje del
 * legado. No proyecta el contacto ni el teléfono del acta.
 */
export async function conTramoDeActa<F extends { id: string; trasladoId?: string | null }>(
  filas: F[], exec: DbOrTx = db,
): Promise<Array<F & { tramo: TramoDeActaDto | null }>> {
  const ids = [...new Set(filas.flatMap((f) => (f.trasladoId ? [f.id] : [])))];
  const tramos = ids.length
    ? await enTrozos(ids, (trozo) => exec.select({
      actaId: A.id, origen: T.origen, medio: T.medio, estado: T.estado, eventoOrigen: T.eventoOrigen,
      registradoEn: T.registradoEn, transportadora: T.transportadora, guia: T.guia, legado: T.legado,
      direccionEntrega: A.direccionEntrega, direccionMunicipio: A.direccionMunicipio,
    }).from(A).innerJoin(T, eq(T.id, A.trasladoId)).where(inArray(A.id, trozo)))
    : [];
  const tramoDe = new Map(tramos.map((t) => [t.actaId, t]));
  return filas.map((f) => {
    const t = f.trasladoId ? tramoDe.get(f.id) : undefined;
    if (!t || t.legado) return { ...f, tramo: null };
    const eventoOrigen = t.eventoOrigen as EventoOrigenTramo;
    return {
      ...f,
      tramo: {
        origen: t.origen as 'organismo' | 'flit', medio: t.medio as MedioTramo, estado: t.estado as EstadoTrasladoLogistica,
        eventoOrigen, programadaEn: eventoOrigen === 'entrega_programada' ? iso(t.registradoEn) : null,
        direccionEntrega: t.direccionEntrega ?? null, direccionMunicipio: t.direccionMunicipio ?? null,
        transportadora: t.transportadora ?? null, guia: t.guia ?? null,
      },
    };
  });
}

// ── G12: el despacho de lo que sale de FLIT ─────────────────────────────────────────────────────────────────────────

/**
 * `[DECIDIDO-EQUIPO P14]`: un tramo con `origen = 'flit'` lo despacha solo personal de FLIT (sin enlace); a cualquier
 * otro alcance, 403 `DESPACHO_SOLO_FLIT`. Sin enlace no consulta nada. Va después de `exigirPropioLogistica`; si el
 * tramo o el acta no existen, no decide (el servicio responde su 404).
 */
export async function exigirDespachoDesdeFlitSinEnlace(
  ref: { trasladoId: string } | { actaId: string }, alcance: AlcanceResuelto, exec: DbOrTx = db,
): Promise<void> {
  if (alcance.enlace === 'ninguno') return;
  const id = 'trasladoId' in ref ? ref.trasladoId : ref.actaId;
  if (!UUID.test(id)) return;
  const [f] = 'trasladoId' in ref
    ? await exec.select({ origen: T.origen }).from(T).where(eq(T.id, id)).limit(1)
    : await exec.select({ origen: T.origen }).from(A).innerJoin(T, eq(T.id, A.trasladoId)).where(eq(A.id, id)).limit(1);
  if (f?.origen === 'flit') throw new DespachoSoloFlitError();
}

// ── G14: «Recoger en FLIT y entregar» en la ruta del mensajero ──────────────────────────────────────────────────────

/**
 * G14 (P9): completa el `MiRutaDto` de S1 sin tocar `miRuta`. `recogerEnFlit`: los tramos `registrado` de FLIT al
 * cliente programados desde FLIT (`evento_origen = 'entrega_programada'`) cuya acta `generada` es del usuario; con
 * `operaAjenas`, todos los de su alcance, como `entregas`. B4-UI (UX B4 §2): cada tarjeta lleva la dirección y el
 * municipio de la copia del acta; sin contacto ni teléfono. `origen` de cada entrega: el de su tramo, en una consulta por
 * los `trasladoId`; `null` sin traslado. Los dos campos viajan siempre.
 */
export async function completarRutaFlit(ruta: MiRutaDto, ctx: LogisticaCtx, exec: DbOrTx = db): Promise<MiRutaDto> {
  const deProveedor = ctx.alcance?.enlace === 'proveedor';
  const tramos = await exec.select({
    trasladoId: T.id, actaId: A.id, companiaNombre: clients.name, direccionEntrega: A.direccionEntrega,
    direccionMunicipio: A.direccionMunicipio, registradoEn: T.registradoEn,
  }).from(T)
    .innerJoin(A, eq(A.trasladoId, T.id))
    .leftJoin(clients, eq(clients.id, T.companiaId))
    .where(and(
      eq(T.estado, 'registrado'), eq(T.origen, 'flit'), eq(T.eventoOrigen, 'entrega_programada'),
      eq(A.estado, EstadoActaLogistica.GENERADA),
      ctx.operaAjenas ? undefined : eq(A.mensajeroId, ctx.userId),
      deProveedor ? condicionActasLogistica(ctx.alcance) : undefined,
    ))
    .orderBy(T.registradoEn, T.id);
  const documentos = tramos.length
    ? await enTrozos(tramos.map((t) => t.trasladoId), (trozo) => exec.select({
      trasladoId: L.trasladoId, id: D.id, placa: vehicles.plate, idFlit: flitoTramites.idFlit, numeroLt: D.numeroLt,
    }).from(L)
      .innerJoin(D, eq(D.id, L.documentoId))
      .leftJoin(flitoTramites, eq(flitoTramites.id, D.tramiteId))
      .innerJoin(vehicles, eq(vehicles.id, D.vehiculoId))
      .where(and(inArray(L.trasladoId, trozo), eq(L.estado, 'registrado'), deProveedor ? condicionDocumentosLogistica(ctx.alcance) : undefined)))
    : [];
  const documentosDe = new Map<string, RutaDocumento[]>();
  for (const { trasladoId, ...d } of documentos) documentosDe.set(trasladoId, [...(documentosDe.get(trasladoId) ?? []), d]);

  const conTramo = [...new Set(ruta.entregas.flatMap((e) => (e.trasladoId ? [e.trasladoId] : [])))];
  const origenes = conTramo.length
    ? await enTrozos(conTramo, (trozo) => exec.select({ id: T.id, origen: T.origen }).from(T).where(inArray(T.id, trozo)))
    : [];
  const origenDe = new Map(origenes.map((o) => [o.id, o.origen as 'organismo' | 'flit']));
  const recogerEnFlit: RecogerEnFlitDto[] = tramos.map((t) => ({
    trasladoId: t.trasladoId, actaId: t.actaId, companiaNombre: t.companiaNombre ?? null, direccionEntrega: t.direccionEntrega ?? null,
    direccionMunicipio: t.direccionMunicipio ?? null, programadaEn: iso(t.registradoEn), documentos: documentosDe.get(t.trasladoId) ?? [],
  }));
  return {
    ...ruta,
    entregas: ruta.entregas.map((e) => ({ ...e, origen: e.trasladoId ? origenDe.get(e.trasladoId) ?? null : null })),
    recogerEnFlit,
  };
}

/** B4-UI: columna de `flito_logistica_actas` de cada campo de «Dónde entregar»; este orden es el de `camposAccedidos`. */
const COLUMNA_PII_DONDE_ENTREGAR = {
  direccionEntrega: 'direccion_entrega', direccionMunicipio: 'direccion_municipio', direccionIndicaciones: 'direccion_indicaciones',
  contactoNombre: 'contacto_nombre', contactoTelefono: 'contacto_telefono',
} as const;
type CampoPiiDondeEntregar = keyof typeof COLUMNA_PII_DONDE_ENTREGAR;
const CAMPOS_PII_ENTREGA = Object.keys(COLUMNA_PII_DONDE_ENTREGAR) as CampoPiiDondeEntregar[];
/** La tarjeta de «Recoger en FLIT» muestra dirección y municipio, sin contacto ni teléfono. */
const CAMPOS_PII_TARJETA: readonly CampoPiiDondeEntregar[] = ['direccionEntrega', 'direccionMunicipio'];

/**
 * B4-UI, AGENTS.md §16: la ÚNICA fila de `pii_access_log` de `GET /mi-ruta` por la copia del acta; `null` = nada que
 * registrar. Cuenta las entregas con algún campo de «Dónde entregar» (`n`) y las tarjetas con dirección o municipio
 * (`m`); `camposAccedidos` = las columnas que vinieron con algún valor no nulo, en el orden fijo de arriba. El motivo
 * (`mi-ruta:entregas=<n>[,recoger_en_flit=<m>]`) lleva solo conteos: sin ids ni PII. `undefined` cuenta como `null`.
 */
export function filaPiiMiRuta(ruta: MiRutaDto): PiiAuditOpts | null {
  const leidos = new Set<CampoPiiDondeEntregar>();
  const conValor = (fila: Partial<Record<CampoPiiDondeEntregar, string | null>>, campos: readonly CampoPiiDondeEntregar[]): boolean => {
    const presentes = campos.filter((c) => (fila[c] ?? null) !== null);
    for (const c of presentes) leidos.add(c);
    return presentes.length > 0;
  };
  const entregas = ruta.entregas.filter((e) => conValor(e, CAMPOS_PII_ENTREGA)).length;
  const tarjetas = (ruta.recogerEnFlit ?? []).filter((t) => conValor(t, CAMPOS_PII_TARJETA)).length;
  if (!entregas && !tarjetas) return null;
  return {
    resourceTipo: 'flito_logistica_acta', accion: 'read',
    camposAccedidos: CAMPOS_PII_ENTREGA.filter((c) => leidos.has(c)).map((c) => COLUMNA_PII_DONDE_ENTREGAR[c]),
    motivo: `mi-ruta:entregas=${entregas}${tarjetas ? `,recoger_en_flit=${tarjetas}` : ''}`,
  };
}

/**
 * G14, AGENTS.md §16: cada tarjeta de «Recoger en FLIT» muestra el nombre de la compañía (`clients.name`). Con tarjetas,
 * la lectura queda en `pii_access_log` con una fila por tarjeta, como R7 y «En camino» (falla abierto). La dirección y el
 * municipio los registra el handler de `/mi-ruta` en la fila de `entregas` (`filaPiiMiRuta`).
 */
export async function registrarLecturaRecogerEnFlit(req: Request, ruta: MiRutaDto): Promise<void> {
  const filas = ruta.recogerEnFlit?.length ?? 0;
  if (filas) await registrarAccesoCliente(req, { accion: 'search', campos: CAMPOS_PII_NOMBRE_COMPANIA, filas });
}
