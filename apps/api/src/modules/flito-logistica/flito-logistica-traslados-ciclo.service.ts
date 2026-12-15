// HU #14115 (Feature C2 #14092, Épica #13758, ADR-0030 C2.2 / Q5b) — ciclo del traslado:
// despachar → entregar (parcial) | devolver; anular en `registrado`; reversa de línea entregada.
// HU #14122: la llegada a FLIT es la rama `destino = 'flit'` de entregar (firma de la sesión, sin cédula).
// Liquidación (C2.5): no. Precio congelado: no se borra.
//
// PII: la cédula del receptor de CLIENTE se cifra en `acta_firmas` rol `recibe` (`protegerDocumento`).
// La llegada a FLIT no llama `protegerDocumento` ni `logPiiAccess`: `documento_cifrado` queda null.
// Épica #15021 (N1, ADR-0062 (e)): despacho sin trazo = firma de la sesión (`modo = 'sesion'`, AC8); la llegada a
// FLIT también admite la sesión (`confirmarLlegadaFlitConSesion`). Si sale la línea que cobra de un trámite y queda
// viva otra del mismo tramo, el cobro pasa a esa (`trasladarCobro`, §3.10).

import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { EstadoActaLogistica, EstadoDocumentoLogistica, type EstadoDocumentoLogistica as TEstadoDoc } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoLogisticaActaFirmas, flitoLogisticaActas, flitoLogisticaDocumentos,
  flitoLogisticaTrasladoLts, flitoLogisticaTraslados,
} from '../../db/schema.js';
import { uploadEntityDocument } from '../../services/storage.js';
import { audit } from '../../shared/middleware/audit.js';
import { patearDespachoPush } from '../flito-avisos/flito-avisos-push.despacho.js';
import { descartarPushPendientes, encolarAvisoLogistica } from '../flito-avisos/flito-avisos.escritura.js';
import { bloquearCompania, bufDesdeDataUrl, log, LogisticaError, pasarAlProveedorVigente, transicionar, type DbOrTx, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { generarActaPdf } from './flito-logistica.acta-pdf.js';
import { exigirMensajeroAsignable } from './flito-logistica.mensajeros.js';
import { protegerDocumento } from './flito-logistica.cifrado.js';
import {
  incluidasVivasDe, insertarFirmaSesion, TIENE_INCLUIDAS_VIVAS, trasladarCobro, type DocumentoCobro,
} from './flito-logistica-traslados.nucleo.js';
import {
  DatosInvalidosTrasladoError, EntregaSinEntregadasError, FirmaLlegadaRequeridaError,
  TrasladoActaNoEncontradaError, TrasladoEstadoNoAdmisibleError, TrasladoLtsNoCoincidenError,
  TrasladoNoEncontradoError,
} from './flito-logistica-traslados.errors.js';
import { COLUMNAS_TRAMITE_DE_DOCUMENTO, exigirDocumentosVivos } from '../../shared/tramite-vigente.js';

export interface DespachoTrasladoInput { mensajeroId: number; firmaEntrega?: string | null; entregaNombre?: string | null }

export interface EntregaTrasladoInput {
  receptorNombre: string; receptorDocumento: string; firma?: string;
  foto?: string | null; lat?: string | null; lng?: string | null;
  ltsDevueltas?: string[]; ltsEntregadas?: string[];
}

/** Llegada a FLIT (HU #14122). Sin cédula, sin nombre de receptor y sin `firmante`. */
export interface LlegadaFlitInput {
  firma: string;
  lat?: string | null;
  lng?: string | null;
  ltsDevueltas?: string[];
  ltsEntregadas?: string[];
}

/** Épica #15021 (ADR-0062 (e)): la llegada confirmada con la sesión, sin trazo. */
export type LlegadaFlitSesionInput = Omit<LlegadaFlitInput, 'firma'>;

export interface ResultadoCicloTraslado {
  documentos: number;
  trasladoId: string;
  estado: string;
  entregados?: number;
  devueltos?: number;
  firmaId?: string;
}

interface TrasladoMin {
  id: string; companiaId: number; destino: string; origen: string; estado: string; mensajeroId: number | null;
}
interface ActaMin { id: string; estado: string; mensajeroId: number | null; proveedorId: string | null }
interface LineaMin {
  id: string; documentoId: string; estado: string; precio: string | null; motivoLlegadaId: string | null;
  conceptoPrecio: string | null; tarifaVigenciaId: string | null; cobraEnLineaId: string | null;
}
interface DocMin { id: string; estado: string; tipo?: string | null; tramiteEstado?: string | null }

const ESTADOS_LINEA_VIVOS = new Set(['registrado', 'en_ruta', 'entregado']);

function estadoTrasRegreso(origen: string): TEstadoDoc {
  return origen === 'flit' ? EstadoDocumentoLogistica.EN_FLIT : EstadoDocumentoLogistica.CLASIFICADO;
}

/** Lectura sin bloqueo para la guarda de `POST /entregar` (404 antes del 403 de función). */
export async function destinoDeTraslado(id: string): Promise<'cliente' | 'flit' | null> {
  const [t] = await db.select({ destino: flitoLogisticaTraslados.destino })
    .from(flitoLogisticaTraslados).where(eq(flitoLogisticaTraslados.id, id)).limit(1);
  if (!t) return null;
  return t.destino === 'flit' ? 'flit' : 'cliente';
}

async function cargarTraslado(exec: DbOrTx, id: string): Promise<TrasladoMin> {
  const [t] = await exec.select({
    id: flitoLogisticaTraslados.id, companiaId: flitoLogisticaTraslados.companiaId, destino: flitoLogisticaTraslados.destino,
    origen: flitoLogisticaTraslados.origen, estado: flitoLogisticaTraslados.estado,
    mensajeroId: flitoLogisticaTraslados.mensajeroId,
  }).from(flitoLogisticaTraslados).where(eq(flitoLogisticaTraslados.id, id)).limit(1).for('update');
  if (!t) throw new TrasladoNoEncontradoError();
  return t;
}

async function actaDeTraslado(exec: DbOrTx, trasladoId: string): Promise<ActaMin> {
  const [a] = await exec.select({
    id: flitoLogisticaActas.id, estado: flitoLogisticaActas.estado, mensajeroId: flitoLogisticaActas.mensajeroId,
    proveedorId: flitoLogisticaActas.proveedorLogisticaId,
  }).from(flitoLogisticaActas).where(eq(flitoLogisticaActas.trasladoId, trasladoId)).limit(1);
  if (!a) throw new TrasladoActaNoEncontradaError();
  return a;
}

/** Viaje que se cierra: el cliente va después del viaje y antes de líneas y licencias (ADR-0039 §6.3). */
async function cargarTrasladoQueCierra(tx: Tx, id: string): Promise<TrasladoMin> {
  const t = await cargarTraslado(tx, id);
  await bloquearCompania(tx, t.companiaId);
  return t;
}

/** Variante tolerante: un viaje sin acta asociada devuelve null en vez de lanzar. */
async function actaOpcionalDeTraslado(exec: DbOrTx, trasladoId: string): Promise<ActaMin | null> {
  const [a] = await exec.select({
    id: flitoLogisticaActas.id, estado: flitoLogisticaActas.estado, mensajeroId: flitoLogisticaActas.mensajeroId,
    proveedorId: flitoLogisticaActas.proveedorLogisticaId,
  }).from(flitoLogisticaActas).where(eq(flitoLogisticaActas.trasladoId, trasladoId)).limit(1);
  return a ?? null;
}

async function lineasDe(exec: DbOrTx, trasladoId: string): Promise<LineaMin[]> {
  return exec.select({
    id: flitoLogisticaTrasladoLts.id, documentoId: flitoLogisticaTrasladoLts.documentoId,
    estado: flitoLogisticaTrasladoLts.estado, precio: flitoLogisticaTrasladoLts.precio,
    motivoLlegadaId: flitoLogisticaTrasladoLts.motivoLlegadaId,
    conceptoPrecio: flitoLogisticaTrasladoLts.conceptoPrecio, tarifaVigenciaId: flitoLogisticaTrasladoLts.tarifaVigenciaId,
    cobraEnLineaId: flitoLogisticaTrasladoLts.cobraEnLineaId,
  }).from(flitoLogisticaTrasladoLts).where(eq(flitoLogisticaTrasladoLts.trasladoId, trasladoId))
    .orderBy(flitoLogisticaTrasladoLts.documentoId).for('update');
}

async function docsDe(exec: DbOrTx, ids: string[]): Promise<DocMin[]> {
  if (!ids.length) return [];
  // Épica #14707: con el estado del trámite de cada LT (`exigirDocumentosVivos`), sin otra lectura.
  // Épica #15021: y el tipo (orden del traslado del cobro).
  return exec.select({
    id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado, tipo: flitoLogisticaDocumentos.tipo,
    ...COLUMNAS_TRAMITE_DE_DOCUMENTO,
  })
    .from(flitoLogisticaDocumentos).where(inArray(flitoLogisticaDocumentos.id, ids))
    .orderBy(flitoLogisticaDocumentos.id).for('update');
}

async function desvincularActa(exec: DbOrTx, documentoIds: string[]): Promise<void> {
  if (!documentoIds.length) return;
  await exec.update(flitoLogisticaDocumentos)
    .set({ actaId: null, updatedAt: new Date() })
    .where(inArray(flitoLogisticaDocumentos.id, documentoIds));
}

function exigirPropia(ctx: LogisticaCtx, mensajeroId: number | null, accion: string): void {
  if (!ctx.operaAjenas && mensajeroId !== ctx.userId) {
    throw new LogisticaError(`Solo puedes ${accion} tus propios viajes`, 403);
  }
}

async function regenerarPdf(actaId: string, que: string, ctx: LogisticaCtx): Promise<void> {
  try { await generarActaPdf(actaId, ctx.req); }
  catch (e) { log.warn({ actaId, err: (e as Error).message }, `no se pudo regenerar el PDF del acta tras ${que}`); }
}

/**
 * §3.10: las líneas que salen ceden su cobro a las `incluido` vivas del mismo tramo. `estadoDe`: el estado de cada
 * documento de `docs` DESPUÉS del movimiento (va en la bitácora `cobro_trasladado`). Sin `incluido` vivas no escribe.
 */
async function cederCobro(
  tx: DbOrTx, d: {
    trasladoId: string; lineas: LineaMin[]; salen: LineaMin[]; docs: DocMin[];
    estadoDe: (documentoId: string) => string; ctx: LogisticaCtx;
  },
): Promise<void> {
  const salen = new Set(d.salen.map((l) => l.id));
  const vivas = d.lineas.filter((l) => !salen.has(l.id) && ESTADOS_LINEA_VIVOS.has(l.estado));
  if (!vivas.some((l) => l.cobraEnLineaId && salen.has(l.cobraEnLineaId))) return;
  const documentos = new Map<string, DocumentoCobro>(
    d.docs.map((doc) => [doc.id, { tipo: doc.tipo, estado: d.estadoDe(doc.id) }]),
  );
  // Una viva que el llamador no cargó (la devolución solo lee las `en_ruta`) no se movió en esta operación: su tipo
  // ordena el traslado y su estado actual es el de la base. Lectura sin bloqueo: el evento no cambia el documento.
  const faltan = vivas.map((l) => l.documentoId).filter((id) => !documentos.has(id));
  if (faltan.length) {
    const leidos = await tx.select({
      id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado, tipo: flitoLogisticaDocumentos.tipo,
    }).from(flitoLogisticaDocumentos).where(inArray(flitoLogisticaDocumentos.id, faltan));
    for (const doc of leidos) documentos.set(doc.id, { tipo: doc.tipo, estado: doc.estado });
  }
  await trasladarCobro(tx, { trasladoId: d.trasladoId, salen: d.salen, vivas, documentos, ctx: d.ctx });
}

/**
 * `registrado` → `en_ruta`. Firma de Operaciones opcional (sin cédula). Reusa el permiso
 * `logistica.actas.despachar`.
 */
export async function despacharTraslado(
  trasladoId: string, datos: DespachoTrasladoInput, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  const firma = datos.firmaEntrega?.trim();
  const firmaKey = firma
    ? await uploadEntityDocument('flito-logistica-firmas-entrega', trasladoId, 'firma-entrega.png', bufDesdeDataUrl(firma), 'image/png')
    : null;
  const res = await db.transaction(async (tx) => {
    const t = await cargarTraslado(tx, trasladoId);
    if (t.estado !== 'registrado') throw new TrasladoEstadoNoAdmisibleError(t.estado, 'despachar');
    const acta = await actaDeTraslado(tx, t.id);
    await exigirMensajeroAsignable(tx, datos.mensajeroId, ctx.alcance, acta.proveedorId);
    const lineas = await lineasDe(tx, t.id);
    const docs = await docsDe(tx, lineas.map((l) => l.documentoId));
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409)
    const ahora = new Date();
    // Con trazo, el nombre acompaña la imagen dibujada. Sin trazo la entrega es de la sesión: el nombre es el del
    // usuario, nunca el del body (nada lo respalda) — el acta y la firma `modo = 'sesion'` dicen lo mismo.
    const nombre = firmaKey ? (datos.entregaNombre?.trim() || ctx.username) : ctx.username;
    if (firmaKey) {
      await tx.insert(flitoLogisticaActaFirmas).values({
        id: randomUUID(), actaId: acta.id, rol: 'entrega', nombre,
        documentoCifrado: null, documentoUltimos: null, firmaStorageKey: firmaKey, usuarioId: ctx.userId,
      });
    } else {
      // Épica #15021 (AC8, ADR-0062 (e)): sin trazo, la entrega queda confirmada con la sesión. La IP y la hora
      // las guarda el `audit()` de la ruta.
      await insertarFirmaSesion(tx, { actaId: acta.id, rol: 'entrega', ctx });
    }
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.DESPACHADA, mensajeroId: datos.mensajeroId,
      firmaEntregaStorageKey: firmaKey, entregaNombre: nombre, updatedAt: ahora,
    }).where(eq(flitoLogisticaActas.id, acta.id));
    await tx.update(flitoLogisticaTraslados).set({
      estado: 'en_ruta', mensajeroId: datos.mensajeroId, updatedAt: ahora,
    }).where(eq(flitoLogisticaTraslados.id, t.id));
    if (lineas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'en_ruta' })
        .where(and(eq(flitoLogisticaTrasladoLts.trasladoId, t.id), eq(flitoLogisticaTrasladoLts.estado, 'registrado')));
    }
    for (const d of docs) {
      await transicionar(tx, d, EstadoDocumentoLogistica.DESPACHADO, ctx, {
        tipo: 'salida', trasladoId: t.id, actaId: acta.id, destino: t.destino,
        payload: { trasladoId: t.id, actaId: acta.id },
      });
    }
    return { documentos: docs.length, trasladoId: t.id, estado: 'en_ruta' as const, actaId: acta.id };
  });
  await regenerarPdf(res.actaId, 'despacho', ctx);
  return { documentos: res.documentos, trasladoId: res.trasladoId, estado: res.estado };
}

function partirLineas(
  lineas: LineaMin[], input: { ltsDevueltas?: string[]; ltsEntregadas?: string[] },
): { entregadas: LineaMin[]; devueltas: LineaMin[] } {
  const enRuta = lineas.filter((l) => l.estado === 'en_ruta');
  const idsRuta = new Set(enRuta.map((l) => l.documentoId));
  const devIds = new Set(input.ltsDevueltas ?? []);
  const entIds = input.ltsEntregadas ? new Set(input.ltsEntregadas) : null;
  if ([...devIds].some((id) => !idsRuta.has(id))) throw new TrasladoLtsNoCoincidenError();
  if (entIds && [...entIds].some((id) => !idsRuta.has(id))) throw new TrasladoLtsNoCoincidenError();
  if (entIds && [...devIds].some((id) => entIds.has(id))) throw new TrasladoLtsNoCoincidenError();
  if (entIds) {
    const cubiertos = new Set([...entIds, ...devIds]);
    if (cubiertos.size !== idsRuta.size) throw new TrasladoLtsNoCoincidenError();
    return {
      entregadas: enRuta.filter((l) => entIds.has(l.documentoId)),
      devueltas: enRuta.filter((l) => devIds.has(l.documentoId)),
    };
  }
  return {
    entregadas: enRuta.filter((l) => !devIds.has(l.documentoId)),
    devueltas: enRuta.filter((l) => devIds.has(l.documentoId)),
  };
}

/**
 * `en_ruta` → `entregado` (si ≥1 línea entregada) o se rechaza si no hay entregadas.
 * Cada línea: `entregado` (cobra, C2.5) o `devuelto` (no cobra; LT vuelve a clasificado/en_flit).
 * Cédula del receptor: cifrada; no se escribe en claro en el acta.
 */
export async function entregarTraslado(
  trasladoId: string, datos: EntregaTrasladoInput, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  if (!datos.receptorNombre?.trim() || !datos.receptorDocumento?.trim()) {
    throw new LogisticaError('La entrega requiere nombre y documento del receptor (RN-03)');
  }
  if (!datos.firma?.trim()) throw new LogisticaError('La entrega requiere la firma del receptor (RN-03)');

  const firmaKey = await uploadEntityDocument(
    'flito-logistica-firmas', trasladoId, 'firma.png', bufDesdeDataUrl(datos.firma), 'image/png',
  );
  const fotoKey = datos.foto?.trim()
    ? await uploadEntityDocument('flito-logistica-evidencia', trasladoId, 'evidencia.jpg', bufDesdeDataUrl(datos.foto), 'image/jpeg')
    : null;

  const res = await db.transaction(async (tx) => {
    const t = await cargarTrasladoQueCierra(tx, trasladoId);
    if (t.destino === 'flit') throw new DatosInvalidosTrasladoError();
    if (t.estado !== 'en_ruta') throw new TrasladoEstadoNoAdmisibleError(t.estado, 'entregar');
    const acta = await actaDeTraslado(tx, t.id);
    exigirPropia(ctx, t.mensajeroId ?? acta.mensajeroId, 'entregar');
    const lineas = await lineasDe(tx, t.id);
    const { entregadas, devueltas } = partirLineas(lineas, datos);
    if (entregadas.length === 0) throw new EntregaSinEntregadasError();
    const docs = await docsDe(tx, lineas.map((l) => l.documentoId));
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409)
    const porId = new Map(docs.map((d) => [d.id, d]));
    const ahora = new Date();
    const firmaId = randomUUID();
    const prot = protegerDocumento(datos.receptorDocumento, firmaId);
    await tx.insert(flitoLogisticaActaFirmas).values({
      id: firmaId, actaId: acta.id, rol: 'recibe', nombre: datos.receptorNombre.trim(),
      documentoCifrado: prot.cifrado, documentoUltimos: prot.ultimos, firmaStorageKey: firmaKey,
      lat: datos.lat ?? null, lng: datos.lng ?? null,
    });
    const estadoTraslado = 'entregado';
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.ENTREGADA, receptorNombre: datos.receptorNombre.trim(),
      firmaStorageKey: firmaKey, fotoStorageKey: fotoKey,
      entregadoLat: datos.lat ?? null, entregadoLng: datos.lng ?? null, entregadoEn: ahora, updatedAt: ahora,
    }).where(eq(flitoLogisticaActas.id, acta.id));
    await tx.update(flitoLogisticaTraslados).set({ estado: estadoTraslado, updatedAt: ahora })
      .where(eq(flitoLogisticaTraslados.id, t.id));
    if (entregadas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'entregado' })
        .where(inArray(flitoLogisticaTrasladoLts.id, entregadas.map((l) => l.id)));
    }
    if (devueltas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'devuelto' })
        .where(inArray(flitoLogisticaTrasladoLts.id, devueltas.map((l) => l.id)));
    }
    for (const l of entregadas) {
      const d = porId.get(l.documentoId);
      if (d) {
        await transicionar(tx, d, EstadoDocumentoLogistica.ENTREGADO, ctx, {
          tipo: 'entrega', trasladoId: t.id, actaId: acta.id, destino: t.destino,
          lat: datos.lat, lng: datos.lng, payload: { trasladoId: t.id, actaId: acta.id },
        });
      }
    }
    const idsDev = devueltas.map((l) => l.documentoId);
    await desvincularActa(tx, idsDev);
    const destDev = estadoTrasRegreso(t.origen);
    for (const l of devueltas) {
      const d = porId.get(l.documentoId);
      if (d) {
        await transicionar(tx, d, destDev, ctx, {
          tipo: 'devolucion', trasladoId: t.id, actaId: acta.id, destino: t.destino,
          payload: { trasladoId: t.id, actaId: acta.id, linea: 'devuelto' },
        });
      }
    }
    const idsDevSet = new Set(idsDev);
    await cederCobro(tx, {
      trasladoId: t.id, lineas, salen: devueltas, docs, ctx,
      estadoDe: (id) => (idsDevSet.has(id) ? destDev : EstadoDocumentoLogistica.ENTREGADO),
    });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    return {
      documentos: docs.length, trasladoId: t.id, estado: estadoTraslado, actaId: acta.id,
      entregados: entregadas.length, devueltos: devueltas.length, firmaId,
    };
  });
  await regenerarPdf(res.actaId, 'entrega', ctx);
  const { actaId: _a, ...out } = res;
  return out;
}

/**
 * Llegada a FLIT: `en_ruta` → líneas `entregado` y LT `en_flit`. Firma rol `recibe` de la sesión
 * (`usuario_id` NOT NULL, `documento_cifrado` null). No cifra cédula ni audita PII.
 * El reparto parcial reutiliza `partirLineas`: lo devuelto vuelve a `clasificado` (origen organismo).
 */
export async function firmarLlegadaFlit(
  trasladoId: string, datos: LlegadaFlitInput, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  const firma = datos.firma?.trim();
  if (!firma) throw new FirmaLlegadaRequeridaError();
  const firmaKey = await uploadEntityDocument(
    'flito-logistica-firmas-llegada', trasladoId, 'firma-llegada.png', bufDesdeDataUrl(firma), 'image/png',
  );
  return cerrarLlegadaFlit(trasladoId, datos, ctx, firmaKey);
}

/**
 * Épica #15021 (ADR-0062 (e)): la llegada a FLIT confirmada con la sesión, sin trazo (firma `recibe`,
 * `modo = 'sesion'`). Mismo ciclo que `firmarLlegadaFlit`. Deja `audit()` (usuario, hora e IP) si llega la
 * petición en `ctx.req`: la ruta que la consuma no audita otra vez.
 */
export async function confirmarLlegadaFlitConSesion(
  trasladoId: string, datos: LlegadaFlitSesionInput, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  const res = await cerrarLlegadaFlit(trasladoId, datos, ctx, null);
  if (ctx.req) {
    await audit(ctx.req, {
      action: 'update', resource: 'flito_logistica_traslado', resourceId: trasladoId,
      detail: `Llegada a FLIT confirmada con la sesión: ${res.entregados ?? 0} entregada(s), ${res.devueltos ?? 0} devuelta(s)`,
    });
  }
  return res;
}

/** Cierre de la llegada a FLIT. `firmaKey` null = confirmada con la sesión. */
async function cerrarLlegadaFlit(
  trasladoId: string, datos: LlegadaFlitSesionInput, ctx: LogisticaCtx, firmaKey: string | null,
): Promise<ResultadoCicloTraslado> {
  const res = await db.transaction(async (tx) => {
    const t = await cargarTrasladoQueCierra(tx, trasladoId);
    if (t.destino !== 'flit') throw new DatosInvalidosTrasladoError();
    if (t.estado !== 'en_ruta') throw new TrasladoEstadoNoAdmisibleError(t.estado, 'entregar');
    const acta = await actaDeTraslado(tx, t.id);
    exigirPropia(ctx, t.mensajeroId ?? acta.mensajeroId, 'firmar la llegada de');
    const lineas = await lineasDe(tx, t.id);
    const { entregadas, devueltas } = partirLineas(lineas, datos);
    if (entregadas.length === 0) throw new EntregaSinEntregadasError();
    const docs = await docsDe(tx, lineas.map((l) => l.documentoId));
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409)
    const porId = new Map(docs.map((d) => [d.id, d]));
    const ahora = new Date();
    let firmaId: string;
    if (firmaKey) {
      firmaId = randomUUID();
      await tx.insert(flitoLogisticaActaFirmas).values({
        id: firmaId, actaId: acta.id, rol: 'recibe', nombre: ctx.username,
        documentoCifrado: null, documentoUltimos: null, firmaStorageKey: firmaKey, usuarioId: ctx.userId,
        lat: datos.lat ?? null, lng: datos.lng ?? null,
      });
    } else {
      firmaId = await insertarFirmaSesion(tx, { actaId: acta.id, rol: 'recibe', ctx, lat: datos.lat, lng: datos.lng });
    }
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.ENTREGADA, firmaStorageKey: firmaKey,
      entregadoLat: datos.lat ?? null, entregadoLng: datos.lng ?? null, entregadoEn: ahora, updatedAt: ahora,
    }).where(eq(flitoLogisticaActas.id, acta.id));
    await tx.update(flitoLogisticaTraslados).set({ estado: 'entregado', updatedAt: ahora })
      .where(eq(flitoLogisticaTraslados.id, t.id));
    if (entregadas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'entregado' })
        .where(inArray(flitoLogisticaTrasladoLts.id, entregadas.map((l) => l.id)));
    }
    if (devueltas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'devuelto' })
        .where(inArray(flitoLogisticaTrasladoLts.id, devueltas.map((l) => l.id)));
    }
    for (const l of entregadas) {
      const d = porId.get(l.documentoId);
      if (d) {
        await transicionar(tx, d, EstadoDocumentoLogistica.EN_FLIT, ctx, {
          tipo: 'llegada', trasladoId: t.id, actaId: acta.id, destino: t.destino,
          lat: datos.lat, lng: datos.lng,
          payload: { trasladoId: t.id, actaId: acta.id, motivoLlegadaId: l.motivoLlegadaId },
        });
      }
    }
    const idsDev = new Set(devueltas.map((l) => l.documentoId));
    await desvincularActa(tx, [...idsDev]);
    const destDev = estadoTrasRegreso(t.origen);
    for (const l of devueltas) {
      const d = porId.get(l.documentoId);
      if (d) {
        await transicionar(tx, d, destDev, ctx, {
          tipo: 'devolucion', trasladoId: t.id, actaId: acta.id, destino: t.destino,
          payload: { trasladoId: t.id, actaId: acta.id, linea: 'devuelto' },
        });
      }
    }
    await cederCobro(tx, {
      trasladoId: t.id, lineas, salen: devueltas, docs, ctx,
      estadoDe: (id) => (idsDev.has(id) ? destDev : EstadoDocumentoLogistica.EN_FLIT),
    });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    return {
      documentos: docs.length, trasladoId: t.id, estado: 'entregado' as const, actaId: acta.id,
      entregados: entregadas.length, devueltos: devueltas.length, firmaId,
    };
  });
  await regenerarPdf(res.actaId, 'llegada a FLIT', ctx);
  const { actaId: _a, ...out } = res;
  return out;
}

/** Devolución de TODO el viaje en ruta. LT vuelve a clasificado / en_flit. Precio intacto. */
export async function devolverTraslado(
  trasladoId: string, motivo: string, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  const m = motivo?.trim();
  if (!m) throw new LogisticaError('La devolución requiere motivo (RN-04)');
  return db.transaction(async (tx) => {
    const t = await cargarTrasladoQueCierra(tx, trasladoId);
    if (t.estado !== 'en_ruta') throw new TrasladoEstadoNoAdmisibleError(t.estado, 'devolver');
    const acta = await actaDeTraslado(tx, t.id);
    exigirPropia(ctx, t.mensajeroId ?? acta.mensajeroId, 'registrar devoluciones de');
    const lineas = await lineasDe(tx, t.id);
    const enRuta = lineas.filter((l) => l.estado === 'en_ruta');
    const docs = await docsDe(tx, enRuta.map((l) => l.documentoId));
    const ahora = new Date();
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.DEVUELTA, motivoDevolucion: m, updatedAt: ahora,
    }).where(eq(flitoLogisticaActas.id, acta.id));
    await tx.update(flitoLogisticaTraslados).set({ estado: 'devuelto', updatedAt: ahora })
      .where(eq(flitoLogisticaTraslados.id, t.id));
    if (enRuta.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'devuelto' })
        .where(inArray(flitoLogisticaTrasladoLts.id, enRuta.map((l) => l.id)));
    }
    await desvincularActa(tx, docs.map((d) => d.id));
    const dest = estadoTrasRegreso(t.origen);
    for (const d of docs) {
      await transicionar(tx, d, dest, ctx, {
        tipo: 'devolucion', motivo: m, trasladoId: t.id, actaId: acta.id, destino: t.destino,
        payload: { trasladoId: t.id, actaId: acta.id },
      });
    }
    // §3.10: sale todo el tramo; solo cedería si quedara viva otra línea suya (hoy no puede: no escribe).
    await cederCobro(tx, { trasladoId: t.id, lineas, salen: enRuta, docs, ctx, estadoDe: () => dest });
    // D2 (ADR-0039 §6.3, decisión del equipo 2026-12-13): al cerrarse el acta, lo que ya llegó a FLIT en una recepción
    // parcial (línea `entregado`) también pasa al proveedor vigente, como en el cierre de G2. Sin tocar su línea, su
    // estado ni su cobro (R2). Va con el acta ya `devuelta`: abierta, `sinActaAbierta` lo dejaría fuera.
    const llegadas = lineas.filter((l) => l.estado === 'entregado').map((l) => l.documentoId);
    await pasarAlProveedorVigente(tx, [...docs.map((d) => d.id), ...llegadas]);
    return { documentos: docs.length, trasladoId: t.id, estado: 'devuelto', devueltos: docs.length };
  });
}

/** Solo `registrado` → `anulado`. Línea `anulado`, precio intacto, LT a clasificado/en_flit. */
export async function anularTraslado(
  trasladoId: string, motivo: string, ctx: LogisticaCtx,
): Promise<ResultadoCicloTraslado> {
  const m = motivo?.trim();
  if (!m) throw new LogisticaError('La anulación requiere motivo');
  const r = await db.transaction(async (tx) => {
    const t = await cargarTrasladoQueCierra(tx, trasladoId);
    if (t.estado !== 'registrado') throw new TrasladoEstadoNoAdmisibleError(t.estado, 'anular');
    const acta = await actaOpcionalDeTraslado(tx, t.id);
    const lineas = await lineasDe(tx, t.id);
    const docs = await docsDe(tx, lineas.map((l) => l.documentoId));
    const ahora = new Date();
    await tx.update(flitoLogisticaTraslados).set({ estado: 'anulado', updatedAt: ahora })
      .where(eq(flitoLogisticaTraslados.id, t.id));
    if (lineas.length) {
      await tx.update(flitoLogisticaTrasladoLts).set({ estado: 'anulado' })
        .where(eq(flitoLogisticaTrasladoLts.trasladoId, t.id));
    }
    // El acta del viaje anulado se cierra como devuelta (el enum no tiene `anulada`), con el motivo.
    if (acta) {
      await tx.update(flitoLogisticaActas).set({
        estado: EstadoActaLogistica.DEVUELTA, motivoDevolucion: `Anulado: ${m}`, updatedAt: ahora,
      }).where(eq(flitoLogisticaActas.id, acta.id));
    }
    await desvincularActa(tx, docs.map((d) => d.id));
    // Épica #15021, N2 (G13): un tramo que sale de FLIT devuelve sus documentos a `en_flit` («En FLIT»).
    const dest = estadoTrasRegreso(t.origen);
    for (const d of docs) {
      await transicionar(tx, d, dest, ctx, {
        tipo: 'anulacion', motivo: m, trasladoId: t.id, actaId: acta?.id, destino: t.destino,
        payload: { trasladoId: t.id, actaId: acta?.id },
      });
    }
    // §3.10: se anulan todas las líneas del tramo; ninguna queda viva para recibir el cobro (no escribe).
    await cederCobro(tx, { trasladoId: t.id, lineas, salen: lineas, docs, ctx, estadoDe: () => dest });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    const pushPendientes = await avisarEntregaAnulada(tx, t, acta, docs.length);
    return { res: { documentos: docs.length, trasladoId: t.id, estado: 'anulado' as const }, pushPendientes };
  });
  if (r.pushPendientes > 0) patearDespachoPush();
  return r.res;
}

/**
 * Épica #15021, N2 (G13, `[DECIDIDO-EQUIPO P13]`): anular una entrega PROGRAMADA (antes del despacho) avisa al
 * mensajero del acta (`entrega_anulada`, campana + push, mismo `tag` que la programación). Dentro de la transacción;
 * la patada va tras el commit. Proveedor del aviso: el estampado en el acta, el del mensajero programado (decisión N2).
 * El push de la programación que siga en cola (p. ej. en reintento) se cierra sin enviar (RN-AL3): saldría después y,
 * con el mismo `tag`, taparía al de la anulación.
 */
async function avisarEntregaAnulada(tx: Tx, t: TrasladoMin, acta: ActaMin | null, cantidad: number): Promise<number> {
  if (!acta?.mensajeroId) return 0;
  const [f] = await tx.select({ eventoOrigen: flitoLogisticaTraslados.eventoOrigen }).from(flitoLogisticaTraslados)
    .where(eq(flitoLogisticaTraslados.id, t.id)).limit(1);
  if (f?.eventoOrigen !== 'entrega_programada') return 0;
  await descartarPushPendientes(tx, { tipo: 'entrega_programada', ref: { tipo: 'traslado', id: t.id }, usuarioIds: [acta.mensajeroId] });
  const { pushPendientes } = await encolarAvisoLogistica(tx, {
    tipo: 'entrega_anulada', clave: `entrega_anulada:${t.id}`, proveedorLogisticaId: acta.proveedorId ?? null,
    ref: { tipo: 'traslado', id: t.id }, companiaId: t.companiaId, cantidad, usuarioIds: [acta.mensajeroId],
  });
  return pushPendientes;
}

/**
 * Si la LT tiene una línea `entregado` viva, la pasa a `anulado` (precio intacto) y deja evento
 * tipificado `reversa`. El destino del documento lo elige el caller (contrato vigente de `reversar`).
 */
export async function anularLineaEntregadaSiHay(
  exec: DbOrTx, documentoId: string, ctx: LogisticaCtx, motivo: string, estadoDestino: TEstadoDoc,
): Promise<boolean> {
  const [linea] = await exec.select({
    id: flitoLogisticaTrasladoLts.id, trasladoId: flitoLogisticaTrasladoLts.trasladoId,
    estado: flitoLogisticaTrasladoLts.estado, precio: flitoLogisticaTrasladoLts.precio,
    // Épica #15021 (§3.10): lo que se cede si la línea cobra por su trámite y quedan `incluido` vivas.
    conceptoPrecio: flitoLogisticaTrasladoLts.conceptoPrecio, tarifaVigenciaId: flitoLogisticaTrasladoLts.tarifaVigenciaId,
    tieneIncluidas: TIENE_INCLUIDAS_VIVAS,
  }).from(flitoLogisticaTrasladoLts)
    .where(and(
      eq(flitoLogisticaTrasladoLts.documentoId, documentoId),
      eq(flitoLogisticaTrasladoLts.estado, 'entregado'),
    )).limit(1).for('update');
  if (!linea) return false;
  await exec.update(flitoLogisticaTrasladoLts).set({ estado: 'anulado' })
    .where(eq(flitoLogisticaTrasladoLts.id, linea.id));
  const [d] = await exec.select({ id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado })
    .from(flitoLogisticaDocumentos).where(eq(flitoLogisticaDocumentos.id, documentoId)).limit(1);
  if (d) {
    await transicionar(exec, d, estadoDestino, ctx, {
      tipo: 'reversa', motivo, origen: 'usuario', trasladoId: linea.trasladoId,
      payload: { trasladoId: linea.trasladoId, lineaId: linea.id },
    });
  }
  if (linea.tieneIncluidas) {
    const vivas = await incluidasVivasDe(exec, linea.id);
    const documentos = new Map<string, DocumentoCobro>([
      [documentoId, { tipo: null, estado: estadoDestino }],
      ...vivas.map((v): [string, DocumentoCobro] => [v.documentoId, { tipo: v.tipo, estado: v.estadoDocumento }]),
    ]);
    await trasladarCobro(exec, {
      trasladoId: linea.trasladoId, salen: [{ ...linea, documentoId }], vivas, documentos, ctx,
    });
  }
  return true;
}

/** Resolución AC8: acta de cliente con `trasladoId` → el ciclo corre sobre el traslado. */
export async function trasladoIdDeActaCliente(exec: DbOrTx, actaId: string): Promise<string | null> {
  const [a] = await exec.select({
    id: flitoLogisticaActas.id, punto: flitoLogisticaActas.punto, trasladoId: flitoLogisticaActas.trasladoId,
  }).from(flitoLogisticaActas).where(eq(flitoLogisticaActas.id, actaId)).limit(1);
  if (!a) throw new LogisticaError('Acta no encontrada', 404);
  return a.punto === 'cliente' && a.trasladoId ? a.trasladoId : null;
}

/**
 * Resolución del despacho: acta de viaje (cliente **o FLIT**) con `trasladoId` → el ciclo corre sobre el
 * traslado (registrado → en_ruta, LT en_ruta). Solo para `despachar`: entregar/devolver siguen usando
 * `trasladoIdDeActaCliente` (el viaje a FLIT cierra con `firmarLlegadaFlit`). Organismo/legado → null.
 */
export async function trasladoIdDeActaViaje(exec: DbOrTx, actaId: string): Promise<string | null> {
  const [a] = await exec.select({
    id: flitoLogisticaActas.id, punto: flitoLogisticaActas.punto, trasladoId: flitoLogisticaActas.trasladoId,
  }).from(flitoLogisticaActas).where(eq(flitoLogisticaActas.id, actaId)).limit(1);
  if (!a) throw new LogisticaError('Acta no encontrada', 404);
  return (a.punto === 'cliente' || a.punto === 'flit') && a.trasladoId ? a.trasladoId : null;
}
