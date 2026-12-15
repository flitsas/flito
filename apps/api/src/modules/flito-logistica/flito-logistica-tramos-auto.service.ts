// Épica #15021, N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md` G3, G6, G7 y §4) — los caminos automáticos que
// CREAN tramos desde la consola de FLIT: la recepción por correo (G3), la entrega programada (G6) y la salida externa
// (G7: paquetería o un tercero). Todos van por `crearTramo` (núcleo) en una transacción, con el orden de bloqueos del
// §3.12, y encolan su aviso (§4) en ella; la patada al push va después del commit.
//
// RN-TA1  G3, todo o nada: candado del pool (1a) → `asegurarDocumentos` (compañías `FOR SHARE`) → documentos
//         `ORDER BY id FOR UPDATE` → nueva verificación de exclusión y OT → un tramo `correo_externo` por compañía, que
//         nace `entregado` y se firma con la sesión. Lo in-house: lo físico manda (revierte la exclusión, crea la
//         `por_correo`, `gestion_cliente → generado → en_flit`, con bitácora). El proveedor del tramo es el vigente de la
//         compañía, explícito: lo que llega por correo no lo tuvo ningún proveedor en la mano (decisión N2).
// RN-TA2  G6 y G7, las mismas reglas de documentos: existen (422), de la compañía (422 mixta), vivos (409), `en_flit`
//         (409) y sin línea viva a cliente (409). G6 corre R14 con el proveedor de la compañía; G7 no lleva mensajero.
// RN-TA3  Dirección (B4): `resolverDireccionEntrega` en la misma transacción, nunca texto compuesto con contacto ni
//         teléfono. `guardar: true` exige `logistica.direcciones.gestionar` (lo mira el handler) y el alta va a
//         `audit()` con alias y compañía, sin dirección ni contacto. Un 409 de alias o de tope revierte todo.
// RN-TA4  G7 tercero (R8): la firma es un biométrico. Se valida (PNG/JPEG real, tamaño) y se sube ANTES de la
//         transacción, al almacenamiento de la firma del receptor; si falla, no se crea nada (falla cerrado). Nunca va a
//         logs ni a `audit()`, y no hay cédula.
// RN-TA5  `sinTarifa` solo viaja sin enlace (P12: sin vigencia, la línea queda `sin_tarifa` y responde 200).

import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, notInArray, or } from 'drizzle-orm';
import {
  EstadoDocumentoLogistica,
  type DireccionEntregaCuerpo, type LlaveDocumento, type ProgramarEntregaCuerpo, type RecepcionCorreoCuerpo,
  type RecepcionDto, type SalidaExternaCuerpo, type TrasladoCreadoDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  clients, flitoLogisticaActaFirmas, flitoLogisticaActas, flitoLogisticaDocumentos, flitoLogisticaRecogidaExclusiones,
  flitoLogisticaTrasladoLts,
} from '../../db/schema.js';
import { removeEntityDocument, uploadEntityDocument } from '../../services/storage.js';
import { huellaClave, nombreDeError } from '../../services/storage-errores.js';
import { audit } from '../../shared/middleware/audit.js';
import { COLUMNAS_TRAMITE_DE_DOCUMENTO, exigirDocumentosVivos } from '../../shared/tramite-vigente.js';
import { patearDespachoPush } from '../flito-avisos/flito-avisos-push.despacho.js';
import { encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { condicionCompaniasLogistica } from './flito-logistica.alcance.js';
import { bloquearCompaniasDeDocumentos, log, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { generarActaPdf } from './flito-logistica.acta-pdf.js';
import { resolverDireccionEntrega } from './flito-logistica.direccion-entrega.js';
import { claveDocumento, asegurarDocumentos, llavesUnicas } from './flito-logistica.elegibilidad.js';
import { imagenDesdeDataUrl } from './flito-logistica.imagen.js';
import { exigirMensajeroAsignable } from './flito-logistica.mensajeros.js';
import { RECURSO_DIRECCIONES, libretaSoloLectura } from './flito-logistica-direcciones.service.js';
import { idMotivoLlegadaDelSistema } from './flito-logistica-motivos.service.js';
import { bloquearDocumentos, estadoRecogidaDe, insertarEventosRecogida, tomarCandadoPool, type EventoRecogida } from './flito-logistica-recogida.comun.js';
import { clasificarLlaves } from './flito-logistica-recogida.pool.js';
import { crearTramo, exigirDocumentosGestionados, insertarFirmaSesion, type CrearTramoInput, type DocumentoDeTramo, type TramoCreado } from './flito-logistica-traslados.nucleo.js';
import {
  CompaniaNoEncontradaTrasladoError, DocumentoEnOtError, DocumentoNoPendienteError,
  LtNoEnFlitError, LtNoEncontradaTrasladoError, LtYaEnTrasladoError, TrasladoCompaniaMixtaError,
} from './flito-logistica-traslados.errors.js';

const D = flitoLogisticaDocumentos;
const L = flitoLogisticaTrasladoLts;
const X = flitoLogisticaRecogidaExclusiones;
const RECURSO_TRASLADO = 'flito_logistica_traslado';
/** G3: el motivo de la exclusión `por_correo` que crea la recepción (y de la reversión del in-house). */
export const MOTIVO_RECIBIDO_POR_CORREO = 'Recibido por correo en FLIT';

function esUnicaViolada(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
}

async function pdfBase(actaId: string, ctx: LogisticaCtx): Promise<void> {
  try { await generarActaPdf(actaId, ctx.req); }
  catch (e) { log.warn({ actaId, err: (e as Error).message }, 'no se pudo generar el PDF base del acta'); }
}

/** `soloLectura`: quien programa no puede agregar a la libreta de esta compañía (ADR-0065, R41). */
interface CompaniaDeTramo { id: number; nombre: string; documento: string | null; proveedorId: string | null; soloLectura: boolean }

/**
 * La compañía `FOR SHARE` (§3.12), en el alcance (404 fuera de él), con la logística de los documentos gestionada por FLITO
 * (`exigirDocumentosGestionados`, ADR-0064).
 */
async function companiaDeTramo(tx: Tx, companiaId: number, documentoIds: readonly string[], ctx: LogisticaCtx): Promise<CompaniaDeTramo> {
  const [c] = await tx.select({
    id: clients.id, nombre: clients.name, documento: clients.document, autogestionable: clients.logisticaAutogestionable,
    proveedorId: clients.flitoProveedorLogisticaId,
  }).from(clients).where(and(eq(clients.id, companiaId), isNull(clients.deletedAt), condicionCompaniasLogistica(ctx.alcance)))
    .limit(1).for('share');
  if (!c) throw new CompaniaNoEncontradaTrasladoError();
  await exigirDocumentosGestionados(tx, c, documentoIds);
  return {
    id: c.id, nombre: c.nombre, documento: c.documento, proveedorId: c.proveedorId,
    soloLectura: libretaSoloLectura(ctx.alcance, c.autogestionable),
  };
}

/**
 * G6 y G7: los documentos `ORDER BY id FOR UPDATE`, con las reglas de RN-TA2 en el orden del delta. Devuelve la
 * entrada de `crearTramo`.
 */
async function documentosEnFlit(tx: Tx, ids: string[], companiaId: number): Promise<DocumentoDeTramo[]> {
  const docs = await tx.select({
    id: D.id, estado: D.estado, tipo: D.tipo, tramiteId: D.tramiteId, companiaId: D.companiaId,
    proveedorId: D.proveedorLogisticaId, ...COLUMNAS_TRAMITE_DE_DOCUMENTO,
  }).from(D).where(inArray(D.id, ids)).orderBy(D.id).for('update');
  const hallados = new Set(docs.map((d) => d.id));
  const faltan = ids.filter((id) => !hallados.has(id));
  if (faltan.length) throw new LtNoEncontradaTrasladoError(faltan);
  const ajenos = docs.filter((d) => d.companiaId !== companiaId).map((d) => d.id);
  if (ajenos.length) throw new TrasladoCompaniaMixtaError(ajenos);
  exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto sale (409).
  const fuera = docs.filter((d) => d.estado !== EstadoDocumentoLogistica.EN_FLIT).map((d) => d.id);
  if (fuera.length) throw new LtNoEnFlitError(fuera);
  // La red de la BD es `uq_flito_log_traslado_lt_vivo` (documento × destino, salvo devuelto/anulado): se mira antes.
  const vivas = await tx.select({ documentoId: L.documentoId }).from(L).where(and(
    inArray(L.documentoId, ids),
    or(inArray(L.estado, ['registrado', 'en_ruta']), and(eq(L.destino, 'cliente'), notInArray(L.estado, ['devuelto', 'anulado']))),
  ));
  if (vivas.length) throw new LtYaEnTrasladoError([...new Set(vivas.map((v) => v.documentoId))].sort());
  return docs.map((d) => ({ id: d.id, estado: d.estado, tipo: d.tipo, tramiteId: d.tramiteId, proveedorId: d.proveedorId }));
}

const idsDe = (documentoIds: readonly string[]): string[] => [...new Set(documentoIds.map((id) => id.toLowerCase()))].sort();
const sinTarifaDe = (t: TramoCreado): boolean => t.lineas.some((l) => l.concepto === 'sin_tarifa');

function respuesta(t: TramoCreado, documentos: number, ctx: LogisticaCtx): TrasladoCreadoDto {
  return {
    trasladoId: t.trasladoId, actaId: t.actaId, documentos,
    ...(ctx.alcance.enlace === 'ninguno' ? { sinTarifa: sinTarifaDe(t) } : {}),
  };
}

/** RN-TA3: el alta en la libreta que hizo `guardar: true`, con alias y compañía (sin dirección ni contacto). */
async function auditarDireccionGuardada(
  ctx: LogisticaCtx, cuerpo: DireccionEntregaCuerpo, companiaId: number, direccionId: string | null,
): Promise<void> {
  if (!ctx.req || !cuerpo || !('libre' in cuerpo) || !cuerpo.guardar || !direccionId) return;
  await audit(ctx.req, {
    action: 'create', resource: RECURSO_DIRECCIONES, resourceId: direccionId,
    detail: `Dirección de entrega «${cuerpo.libre.alias?.trim() ?? ''}» de la compañía ${companiaId}: agregada al programar una salida`,
  });
}

// ── G3: recepción por correo ────────────────────────────────────────────────────────────────────────────────────────

/** RN-TA1. 409 `DOCUMENTO_EN_OT` / `DOCUMENTO_NO_PENDIENTE` (con `documentos`), 422 compañía mixta o sin proveedor. */
export async function recibirPorCorreo(cuerpo: RecepcionCorreoCuerpo, ctx: LogisticaCtx): Promise<RecepcionDto> {
  const ref = randomUUID();
  const secciones = [...cuerpo.porCompania]
    .map((s) => ({ companiaId: s.companiaId, costo: s.costo, llaves: llavesUnicas(s.documentos) }))
    .sort((a, b) => a.companiaId - b.companiaId);
  const todas = secciones.flatMap((s) => s.llaves);
  const ahora = new Date();
  try {
    const r = await db.transaction(async (tx) => {
      await tomarCandadoPool(tx);
      // 1. Contra el pool de 1a (sin ventana): lo que no está, no está pendiente.
      const pool = await clasificarLlaves(tx, todas);
      const enOt: LlaveDocumento[] = [];
      const noPendientes: LlaveDocumento[] = [];
      const mixtas: Array<{ id: string; llave: LlaveDocumento }> = [];
      for (const s of secciones) {
        for (const l of s.llaves) {
          const d = pool.get(claveDocumento(l));
          if (!d) noPendientes.push(l);
          else if (d.situacion === 'en_ot') enOt.push(l);
          else if (d.companiaId !== s.companiaId) mixtas.push({ id: d.documentoId ?? claveDocumento(l), llave: l });
        }
      }
      if (enOt.length) throw new DocumentoEnOtError(enOt);
      if (noPendientes.length) throw new DocumentoNoPendienteError(noPendientes);
      // Con las llaves (`documentos`), como los 409: la UI desmarca sin comparar textos (sin materializar, no hay id).
      if (mixtas.length) throw new TrasladoCompaniaMixtaError(mixtas.map((x) => x.id), mixtas.map((x) => x.llave));

      // 2. Materializa (compañías FOR SHARE) y bloquea; nueva verificación con los documentos bloqueados.
      const { ids, sinDatos } = await asegurarDocumentos(tx, todas, { fisico: true }); // la recepción no se bloquea por el catálogo (ADR-0063 §4)
      // Decisión N2: un trámite sin organismo o sin compañía no se materializa; para la recepción, no está pendiente.
      if (sinDatos.length) throw new DocumentoNoPendienteError(sinDatos);
      const idDe = (l: LlaveDocumento): string => ids.get(claveDocumento(l))!;
      const bloqueados = await bloquearDocumentos(tx, todas.map(idDe));
      // Épica #14707 (T), como G2/G6/G7/G8: con los documentos bloqueados, ninguna LT de un trámite muerto entra (409).
      exigirDocumentosVivos(await tx.select({ ...COLUMNAS_TRAMITE_DE_DOCUMENTO }).from(D).where(inArray(D.id, [...bloqueados.keys()])));
      const estado = await estadoRecogidaDe(tx, [...bloqueados.keys()]);
      const enOtAhora = todas.filter((l) => estado.enOt.has(idDe(l)));
      if (enOtAhora.length) throw new DocumentoEnOtError(enOtAhora);
      const noPendientesAhora = todas.filter((l) => {
        const d = bloqueados.get(idDe(l));
        return !d || (d.estado !== 'generado' && d.estado !== 'gestion_cliente');
      });
      if (noPendientesAhora.length) throw new DocumentoNoPendienteError(noPendientesAhora);

      // 3. Exclusiones: lo físico manda.
      await prepararExclusiones(tx, todas.map(idDe), bloqueados, estado.exclusionViva, ctx);
      // Lo que llega por correo no tiene firma del organismo que recoger: sin la marca (que la materialización pone por
      // defecto) no entra en «pendientes de firma» (`condicionPendientesFirma`) ni en su confirmación.
      await tx.update(D).set({ actaOrganismoPendiente: false, updatedAt: new Date() }).where(inArray(D.id, todas.map(idDe)));

      // 4. Un tramo por compañía, que nace `entregado`, firmado con la sesión.
      const motivoId = await idMotivoLlegadaDelSistema(tx, 'correo_externo');
      // El proveedor vigente de los documentos de cada compañía (ADR-0064: por trámite, no por compañía).
      const proveedorDe = new Map((await bloquearCompaniasDeDocumentos(tx, todas.map(idDe))).map((c) => [c.id, c.proveedorId]));
      const companias = await tx.select({ id: clients.id, nombre: clients.name, documento: clients.document }).from(clients).where(inArray(clients.id, secciones.map((s) => s.companiaId))).orderBy(clients.id).for('share');
      const companiaDe = new Map(companias.map((c) => [c.id, c]));
      const trasladoIds: string[] = [];
      const actaIds: string[] = [];
      for (const s of secciones) {
        const c = companiaDe.get(s.companiaId);
        if (!c) throw new CompaniaNoEncontradaTrasladoError();
        const proveedorId = proveedorDe.get(c.id) ?? null;
        const documentos: DocumentoDeTramo[] = s.llaves.map((l) => {
          const d = bloqueados.get(idDe(l))!;
          return { id: d.id, estado: 'generado', tipo: d.tipo, tramiteId: d.tramiteId };
        });
        const entrada: CrearTramoInput = {
          companiaId: c.id, compania: { nombre: c.nombre, documento: c.documento, proveedorId },
          proveedorLogisticaId: proveedorId, origen: 'organismo', destino: 'flit', medio: 'correo_externo', documentos,
          mensajeroId: null, evento: { origen: 'recepcion_correo', ref },
          motivos: new Map(documentos.map((d) => [d.id, { id: motivoId, nota: null }])),
          direccion: null, costo: s.costo, transportadora: cuerpo.transportadora, guia: cuerpo.guia ?? null,
          estadoInicial: 'entregado', ahora,
        };
        const tramo = await crearTramo(tx, entrada, ctx);
        await insertarFirmaSesion(tx, { actaId: tramo.actaId, rol: 'recibe', ctx });
        await encolarAvisoLogistica(tx, {
          tipo: 'llegada_flit', clave: `llegada_flit:${tramo.trasladoId}`, proveedorLogisticaId: null,
          ref: { tipo: 'traslado', id: tramo.trasladoId }, companiaId: c.id, cantidad: documentos.length,
        });
        trasladoIds.push(tramo.trasladoId);
        actaIds.push(tramo.actaId);
      }
      return { dto: { recibidos: todas.length, excepciones: 0, trasladoIds }, actaIds };
    });
    for (const actaId of r.actaIds) await pdfBase(actaId, ctx);
    if (ctx.req) {
      await audit(ctx.req, {
        action: 'create', resource: RECURSO_TRASLADO, resourceId: r.dto.trasladoIds.join(','),
        detail: `Recepción por correo en FLIT: ${r.dto.recibidos} documento(s) de ${r.dto.trasladoIds.length} compañía(s)`,
      });
    }
    return r.dto;
  } catch (e) {
    if (esUnicaViolada(e)) throw new LtYaEnTrasladoError();
    throw e;
  }
}

/**
 * G3, paso 3. Sin exclusión: se crea la `por_correo`. Con la `por_correo` viva: queda. In-house (`gestion_cliente` o
 * exclusión `in_house`): se revierte, el documento vuelve a `generado` (sin acta al organismo pendiente: llegó por
 * correo, no hay firma del organismo que recoger) y se crea la `por_correo`. Todo con bitácora; `crearTramo` lo lleva
 * después a `en_flit`.
 */
async function prepararExclusiones(
  tx: Tx, ids: string[], bloqueados: Map<string, { estado: string }>,
  vivas: Map<string, { id: string; tipo: string }>, ctx: LogisticaCtx,
): Promise<void> {
  const motivo = MOTIVO_RECIBIDO_POR_CORREO;
  const eventos: EventoRecogida[] = [];
  const inHouse = ids.filter((id) => bloqueados.get(id)!.estado === 'gestion_cliente' || vivas.get(id)?.tipo === 'in_house');
  const aRevertir = inHouse.flatMap((id) => { const v = vivas.get(id); return v ? [v.id] : []; });
  if (aRevertir.length) {
    await tx.update(X).set({ revertidaEn: new Date(), revertidaPorId: ctx.userId, motivoReversion: motivo })
      .where(and(inArray(X.id, aRevertir), isNull(X.revertidaEn)));
  }
  const desdeCliente = inHouse.filter((id) => bloqueados.get(id)!.estado === 'gestion_cliente');
  if (desdeCliente.length) {
    await tx.update(D).set({ estado: 'generado', actaOrganismoPendiente: false, motivo, updatedAt: new Date() })
      .where(inArray(D.id, desdeCliente));
  }
  for (const id of inHouse) {
    const v = vivas.get(id);
    eventos.push({
      documentoId: id, estadoAnterior: bloqueados.get(id)!.estado, estadoNuevo: 'generado', tipo: 'exclusion_revertida', motivo,
      payload: { exclusionId: v?.id ?? null, tipo: v?.tipo ?? 'in_house' },
    });
  }
  const crear = ids.filter((id) => inHouse.includes(id) || !vivas.get(id));
  if (crear.length) {
    const creadas = await tx.insert(X).values(crear.map((documentoId) => ({ documentoId, tipo: 'por_correo', motivo, creadoPorId: ctx.userId })))
      .returning({ id: X.id, documentoId: X.documentoId });
    const exclusionDe = new Map(creadas.map((c) => [c.documentoId, c.id]));
    for (const id of crear) {
      eventos.push({
        documentoId: id, estadoAnterior: 'generado', estadoNuevo: 'generado', tipo: 'exclusion_creada', motivo,
        payload: { exclusionId: exclusionDe.get(id) ?? null, tipo: 'por_correo' },
      });
    }
  }
  await insertarEventosRecogida(tx, eventos, ctx);
}

// ── G6: programar entrega ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * RN-TA2/RN-TA3/RN-TA5. Aviso `entrega_programada` al mensajero, con push.
 * `despacharAhora: true` → el tramo nace `en_ruta` (acta despachada); omitido/false → `registrado` (Por despachar).
 */
export async function programarEntrega(cuerpo: ProgramarEntregaCuerpo, ctx: LogisticaCtx): Promise<TrasladoCreadoDto> {
  const ids = idsDe(cuerpo.documentoIds);
  const ahora = new Date();
  const despacharAhora = cuerpo.despacharAhora === true;
  try {
    const r = await db.transaction(async (tx) => {
      const c = await companiaDeTramo(tx, cuerpo.companiaId, ids, ctx);
      const documentos = await documentosEnFlit(tx, ids, c.id);
      // R14 con el proveedor de la compañía; sin proveedor responde el núcleo (PROVEEDOR_LOGISTICA_REQUERIDO).
      if (c.proveedorId != null) await exigirMensajeroAsignable(tx, cuerpo.mensajeroId, ctx.alcance, c.proveedorId);
      const direccionEntrega = await resolverDireccionEntrega(tx, { companiaId: c.id, cuerpo: cuerpo.direccion, usuarioId: ctx.userId, soloLectura: c.soloLectura });
      const tramo = await crearTramo(tx, {
        companiaId: c.id, compania: { nombre: c.nombre, documento: c.documento, proveedorId: c.proveedorId },
        origen: 'flit', destino: 'cliente', medio: 'mensajero', documentos, mensajeroId: cuerpo.mensajeroId,
        evento: { origen: 'entrega_programada', ref: null }, direccion: null,
        ...(direccionEntrega ? { direccionEntrega } : {}),
        estadoInicial: despacharAhora ? 'en_ruta' : 'registrado', ahora,
      }, ctx);
      const aviso = await encolarAvisoLogistica(tx, {
        tipo: 'entrega_programada', clave: `entrega_programada:${tramo.trasladoId}`, proveedorLogisticaId: c.proveedorId,
        ref: { tipo: 'traslado', id: tramo.trasladoId }, companiaId: c.id, cantidad: documentos.length,
        usuarioIds: [cuerpo.mensajeroId],
      });
      return { tramo, documentos: documentos.length, pushPendientes: aviso.pushPendientes, direccionId: direccionEntrega?.direccionId ?? null };
    });
    if (r.pushPendientes > 0) patearDespachoPush();
    await pdfBase(r.tramo.actaId, ctx);
    if (ctx.req) {
      await audit(ctx.req, {
        action: 'create', resource: RECURSO_TRASLADO, resourceId: r.tramo.trasladoId,
        detail: despacharAhora
          ? `Entrega programada y despachada desde FLIT: ${r.documentos} documento(s) de la compañía ${cuerpo.companiaId}, mensajero ${cuerpo.mensajeroId}`
          : `Entrega programada desde FLIT: ${r.documentos} documento(s) de la compañía ${cuerpo.companiaId}, mensajero ${cuerpo.mensajeroId}`,
      });
    }
    await auditarDireccionGuardada(ctx, cuerpo.direccion, cuerpo.companiaId, r.direccionId);
    return respuesta(r.tramo, r.documentos, ctx);
  } catch (e) {
    if (esUnicaViolada(e)) throw new LtYaEnTrasladoError();
    throw e;
  }
}

// ── G7: salida externa ──────────────────────────────────────────────────────────────────────────────────────────────

/** RN-TA2/RN-TA3/RN-TA4. Paquetería: `en_ruta` hasta G8, sin aviso. Tercero: nace `entregado`, aviso `entregado`. */
export async function registrarSalidaExterna(cuerpo: SalidaExternaCuerpo, ctx: LogisticaCtx): Promise<TrasladoCreadoDto> {
  const ids = idsDe(cuerpo.documentoIds);
  const ref = randomUUID();
  const ahora = new Date();
  // RN-TA4: la firma se valida y se sube antes de la transacción; si falla, no hay tramo. Ni su contenido ni su llave
  // van a un log.
  let firmaKey: string | null = null;
  if (cuerpo.medio === 'tercero') {
    const { buf, mime } = imagenDesdeDataUrl(cuerpo.receptor.firma);
    firmaKey = await uploadEntityDocument('flito-logistica-firmas', ref, mime === 'image/png' ? 'firma.png' : 'firma.jpg', buf, mime);
  }
  let confirmada = false;
  try {
    const r = await db.transaction(async (tx) => {
      const c = await companiaDeTramo(tx, cuerpo.companiaId, ids, ctx);
      const documentos = await documentosEnFlit(tx, ids, c.id);
      const base = {
        companiaId: c.id, compania: { nombre: c.nombre, documento: c.documento, proveedorId: c.proveedorId },
        origen: 'flit' as const, destino: 'cliente' as const, documentos, mensajeroId: null,
        evento: { origen: 'salida_externa' as const, ref }, ahora,
      };
      if (cuerpo.medio === 'paqueteria') {
        const direccionEntrega = await resolverDireccionEntrega(tx, { companiaId: c.id, cuerpo: cuerpo.direccion, usuarioId: ctx.userId, soloLectura: c.soloLectura });
        const tramo = await crearTramo(tx, {
          ...base, medio: 'paqueteria', direccion: null, ...(direccionEntrega ? { direccionEntrega } : {}),
          costo: cuerpo.costo, transportadora: cuerpo.transportadora, guia: cuerpo.guia, estadoInicial: 'en_ruta',
        }, ctx);
        return { tramo, documentos: documentos.length, direccionId: direccionEntrega?.direccionId ?? null };
      }
      const tramo = await crearTramo(tx, { ...base, medio: 'tercero', direccion: null, estadoInicial: 'entregado' }, ctx);
      const nombre = cuerpo.receptor.nombre.trim();
      await tx.insert(flitoLogisticaActaFirmas).values({
        id: randomUUID(), actaId: tramo.actaId, rol: 'recibe', nombre, modo: 'dibujada',
        documentoCifrado: null, documentoUltimos: null, firmaStorageKey: firmaKey,
      });
      await tx.update(flitoLogisticaActas).set({ receptorNombre: nombre, firmaStorageKey: firmaKey, updatedAt: ahora })
        .where(eq(flitoLogisticaActas.id, tramo.actaId));
      await encolarAvisoLogistica(tx, {
        tipo: 'entregado', clave: `entregado:${tramo.trasladoId}`, proveedorLogisticaId: c.proveedorId,
        ref: { tipo: 'traslado', id: tramo.trasladoId }, companiaId: c.id, cantidad: documentos.length,
      });
      return { tramo, documentos: documentos.length, direccionId: null };
    });
    confirmada = true;
    await pdfBase(r.tramo.actaId, ctx);
    if (ctx.req) {
      await audit(ctx.req, {
        action: 'create', resource: RECURSO_TRASLADO, resourceId: r.tramo.trasladoId,
        detail: cuerpo.medio === 'paqueteria'
          ? `Salida externa por paquetería: ${r.documentos} documento(s) de la compañía ${cuerpo.companiaId}`
          : `Salida externa, la recoge un tercero con firma: ${r.documentos} documento(s) de la compañía ${cuerpo.companiaId}`,
      });
    }
    if (cuerpo.medio === 'paqueteria') await auditarDireccionGuardada(ctx, cuerpo.direccion, cuerpo.companiaId, r.direccionId);
    return respuesta(r.tramo, r.documentos, ctx);
  } catch (e) {
    // R8: sin commit, la firma subida no la referencia ninguna fila. Tras el commit la referencian el acta y su firma:
    // un fallo de lo que sigue (PDF, audit) no la toca.
    if (firmaKey && !confirmada) await borrarFirmaSinReferencia(firmaKey);
    if (esUnicaViolada(e)) throw new LtYaEnTrasladoError();
    throw e;
  }
}

/** R8: borrado best-effort de la firma de una salida que no se confirmó. Nunca lanza; el log no lleva la llave. */
async function borrarFirmaSinReferencia(key: string): Promise<void> {
  try {
    await removeEntityDocument(key);
  } catch (e) {
    log.warn({ claveHash: huellaClave(key), err: nombreDeError(e) }, 'salida externa: no se pudo borrar la firma sin referencia');
  }
}
