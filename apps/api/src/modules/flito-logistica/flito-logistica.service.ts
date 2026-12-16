// FLITO Logística — trazabilidad de la Licencia de Tránsito (LT) y consola de Operaciones.
//
// MODELO (corregido): la consola muestra TODOS los trámites en estado FLIT 'Aprobado' (lo que se
// espera para entrega). La LT NO nace del sync: nace cuando el mensajero ESCANEA el PDF417 del
// reverso de la LT en el organismo. El escaneo se empareja por placa+VIN contra un trámite aprobado
// y crea el documento en 'recogido' (o 'novedad' si el VIN no coincide). El n.º de LT (que no viaja
// en el código) se captura manual. Operaciones valida y, por empresa, cierra el lote → acta con las
// columnas Placa | Secretaría | Propietario | N.º licencia | N.º LT y DOS firmas: entrega (Operaciones,
// en consola, al despachar) y recibe (receptor, en campo). El PDF del acta combina ambas.
// Ojo (§9.7): el 'entregado' de logística ≠ EstadoTramiteFlito.ENTREGADO (compuerta SOAT+Impuestos).

import { eq } from 'drizzle-orm';
import {
  EstadoActaLogistica, EstadoDocumentoLogistica, ESTADO_ACTA_LOGISTICA_LABEL,
  type EstadoDocumentoLogistica as TEstadoDoc,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoLogisticaActas, flitoLogisticaDocumentos } from '../../db/schema.js';
import { uploadEntityDocument } from '../../services/storage.js';
import { LogisticaError, bloquearCompania, bufDesdeDataUrl, log, pasarAlProveedorVigente, transicionar, type DbOrTx, type LogisticaCtx } from './flito-logistica.base.js';
import { generarActaPdf } from './flito-logistica.acta-pdf.js';
import { exigirMensajeroAsignable } from './flito-logistica.mensajeros.js';
import { exigirCompaniaRegistrable, idsClasificadosDe, registrarTraslado } from './flito-logistica-traslados.service.js';
import { SinLtClasificadasError } from './flito-logistica-traslados.errors.js';
import { ReversaGestionClienteError } from './flito-logistica-recogida.errors.js';
import {
  anularLineaEntregadaSiHay, devolverTraslado, despacharTraslado, entregarTraslado, trasladoIdDeActaCliente, trasladoIdDeActaViaje,
} from './flito-logistica-traslados-ciclo.service.js';
import { COLUMNAS_TRAMITE_DE_DOCUMENTO, exigirDocumentosVivos } from '../../shared/tramite-vigente.js';

// HU #14108 (ADR-0030 §11): barrel. Los importadores (rutas, soportes, tests) siguen importando este archivo.
export * from './flito-logistica.base.js';
export * from './flito-logistica.escaneo.js';
export * from './flito-logistica.consulta.js';
export * from './flito-logistica.acta-pdf.js';
export * from './flito-logistica.idempotencia.js';
export * from './flito-logistica-traslados.service.js';
export * from './flito-logistica-traslados.errors.js';
export * from './flito-logistica-traslados-ciclo.service.js';
export * from './flito-logistica-precios.js';
export * from './flito-logistica.entregas.js';
export * from './flito-logistica.mensajeros.js';

// ── Novedad sobre una LT ya escaneada ────────────────────────────────────────

async function cargarDocumento(exec: DbOrTx, id: string): Promise<{ id: string; estado: string; companiaId: number | null } | undefined> {
  const [d] = await exec.select({ id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado, companiaId: flitoLogisticaDocumentos.companiaId })
    .from(flitoLogisticaDocumentos).where(eq(flitoLogisticaDocumentos.id, id)).limit(1);
  return d;
}

/**
 * Estados desde los que no se reporta novedad: lo entregado y lo que gestiona el cliente ya terminaron, y lo `generado` aún
 * no se ha recogido. Reabrirlos desde aquí devolvería al proveedor el alcance de una compañía apagada (ADR-0064 §Reglas 4).
 */
const SIN_NOVEDAD: readonly string[] = ['generado', 'entregado', 'gestion_cliente'];

/** Novedad (dañada/inconsistente) sobre una LT ya recogida y sin terminar. Motivo obligatorio; bloquea (RN-04). 409 en otro estado. */
export async function registrarNovedad(documentoId: string, motivo: string, ctx: LogisticaCtx): Promise<void> {
  const m = motivo?.trim();
  if (!m) throw new LogisticaError('La novedad requiere motivo');
  await db.transaction(async (tx) => {
    // Con bloqueo: una entrega a la vez no queda sobrescrita por la novedad.
    const [d] = await tx.select({ id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado })
      .from(flitoLogisticaDocumentos).where(eq(flitoLogisticaDocumentos.id, documentoId)).limit(1).for('update');
    if (!d) throw new LogisticaError('Documento no encontrado', 404);
    if (SIN_NOVEDAD.includes(d.estado)) {
      throw new LogisticaError('No se puede reportar una novedad: el documento ya se entregó, lo gestiona el cliente o aún no se ha recogido.', 409, undefined, 'NOVEDAD_NO_ADMITIDA');
    }
    await transicionar(tx, d, EstadoDocumentoLogistica.NOVEDAD, ctx, { motivo: m });
  });
}

// ── Actas (cerrar lote → adaptador de registrarTraslado, despachar, entregar, devolver) ──

export interface ResultadoCerrarLote { actaId: string; documentos: number }

/**
 * @deprecated HU #14114: adaptador de `registrarTraslado` con destino `cliente` sobre las LT
 * `clasificado` de la compañía. Conserva el contrato `{ actaId, documentos }` para no romper la web
 * actual (se retira en C2.3). Sin LT listas → 400; compañía autogestionada → 409; sin precio o
 * sin proveedor → 422 (ya no se inserta un acta con proveedor nulo).
 */
export async function cerrarLote(companiaId: number, ctx: LogisticaCtx): Promise<ResultadoCerrarLote> {
  const ids = await idsClasificadosDe(companiaId);
  if (ids.length === 0) {
    await exigirCompaniaRegistrable(companiaId);
    throw new SinLtClasificadasError();
  }
  const r = await registrarTraslado({
    companiaId, destino: 'cliente', lts: ids.map((documentoId) => ({ documentoId })),
  }, ctx);
  return { actaId: r.actaId, documentos: r.documentos };
}

async function docsDeActa(exec: DbOrTx, actaId: string): Promise<Array<{ id: string; estado: string; tramiteEstado?: string | null }>> {
  // Épica #14707: con el estado del trámite de cada LT (`exigirDocumentosVivos`), sin otra lectura.
  return exec.select({ id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado, ...COLUMNAS_TRAMITE_DE_DOCUMENTO })
    .from(flitoLogisticaDocumentos).where(eq(flitoLogisticaDocumentos.actaId, actaId));
}

async function cargarActa(exec: DbOrTx, actaId: string): Promise<{ id: string; companiaId: number; estado: string; mensajeroId: number | null; proveedorId: string | null; punto: string | null }> {
  const [acta] = await exec.select({ id: flitoLogisticaActas.id, companiaId: flitoLogisticaActas.companiaId, estado: flitoLogisticaActas.estado, mensajeroId: flitoLogisticaActas.mensajeroId, proveedorId: flitoLogisticaActas.proveedorLogisticaId, punto: flitoLogisticaActas.punto })
    .from(flitoLogisticaActas).where(eq(flitoLogisticaActas.id, actaId)).limit(1);
  if (!acta) throw new LogisticaError('Acta no encontrada', 404);
  return acta;
}

/**
 * HU #14351 (N4, ADR-0039 §6.5): el camino sin viaje de `/actas/:id/entregar` y `/devolucion` no es una puerta trasera para
 * un acta a FLIT ni de organismo: el proveedor cierra por aquí solo un acta de cliente. Mismo 403 que el resto de la frontera.
 */
function exigirActaDeClienteAlProveedor(ctx: LogisticaCtx, punto: string | null): void {
  if (ctx.alcance?.enlace === 'proveedor' && punto !== 'cliente') throw new LogisticaError('Sin permisos', 403);
}

export interface DespachoInput { mensajeroId: number; firmaEntrega?: string | null; entregaNombre?: string | null }

/**
 * Adaptador HU #14115: si el acta es de viaje (cliente o FLIT) con traslado, despacha el viaje. Firma de Operaciones
 * opcional (sin cédula, N4). El resto (actas sin traslado) conserva el camino legado.
 */
export async function despachar(actaId: string, datos: DespachoInput, ctx: LogisticaCtx): Promise<{ documentos: number }> {
  const trasladoId = await trasladoIdDeActaViaje(db, actaId);
  if (trasladoId) return despacharTraslado(trasladoId, datos, ctx);

  const acta0 = await cargarActa(db, actaId);
  if (acta0.estado !== EstadoActaLogistica.GENERADA) throw new LogisticaError(`El acta no se puede despachar en estado "${acta0.estado}"`);
  const firma = datos.firmaEntrega?.trim();
  const firmaKey = firma
    ? await uploadEntityDocument('flito-logistica-firmas-entrega', actaId, 'firma-entrega.png', bufDesdeDataUrl(firma), 'image/png')
    : null;

  const res = await db.transaction(async (tx) => {
    const acta = await cargarActa(tx, actaId);
    if (acta.estado !== EstadoActaLogistica.GENERADA) throw new LogisticaError(`El acta no se puede despachar en estado "${acta.estado}"`);
    await exigirMensajeroAsignable(tx, datos.mensajeroId, ctx.alcance, acta.proveedorId);
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.DESPACHADA, mensajeroId: datos.mensajeroId,
      firmaEntregaStorageKey: firmaKey, entregaNombre: datos.entregaNombre?.trim() || ctx.username,
      updatedAt: new Date(),
    }).where(eq(flitoLogisticaActas.id, actaId));
    const docs = await docsDeActa(tx, actaId);
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409)
    for (const d of docs) await transicionar(tx, d, EstadoDocumentoLogistica.DESPACHADO, ctx);
    return { documentos: docs.length };
  });
  try { await generarActaPdf(actaId, ctx.req); }
  catch (e) { log.warn({ actaId, err: (e as Error).message }, 'no se pudo regenerar el PDF del acta tras despacho'); }
  return res;
}

export interface EntregaInput {
  receptorNombre: string; receptorDocumento: string; firma?: string;
  foto?: string | null; lat?: string | null; lng?: string | null;
  ltsDevueltas?: string[]; ltsEntregadas?: string[];
}

/**
 * Adaptador HU #14115: acta de cliente → `entregarTraslado` (firma del receptor cifrada; parcial vía
 * `ltsDevueltas`). Camino legado: no escribe cédula en claro tampoco.
 */
export async function entregar(actaId: string, datos: EntregaInput, ctx: LogisticaCtx): Promise<{ documentos: number; firmaId?: string }> {
  if (!datos.receptorNombre?.trim() || !datos.receptorDocumento?.trim()) throw new LogisticaError('La entrega requiere nombre y documento del receptor (RN-03)');
  if (!datos.firma?.trim()) throw new LogisticaError('La entrega requiere la firma del receptor (RN-03)');

  const trasladoId = await trasladoIdDeActaCliente(db, actaId);
  if (trasladoId) return entregarTraslado(trasladoId, datos, ctx);

  const acta0 = await cargarActa(db, actaId);
  exigirActaDeClienteAlProveedor(ctx, acta0.punto);
  if (acta0.estado !== EstadoActaLogistica.DESPACHADA) throw new LogisticaError(`El acta no se puede entregar en estado "${acta0.estado}"`);
  if (!ctx.operaAjenas && acta0.mensajeroId !== ctx.userId) throw new LogisticaError('Solo puedes entregar tus propias actas', 403);

  const firmaKey = await uploadEntityDocument('flito-logistica-firmas', actaId, 'firma.png', bufDesdeDataUrl(datos.firma), 'image/png');
  const fotoKey = datos.foto?.trim() ? await uploadEntityDocument('flito-logistica-evidencia', actaId, 'evidencia.jpg', bufDesdeDataUrl(datos.foto), 'image/jpeg') : null;

  const res = await db.transaction(async (tx) => {
    const acta = await cargarActa(tx, actaId);
    if (acta.estado !== EstadoActaLogistica.DESPACHADA) throw new LogisticaError(`El acta no se puede entregar en estado "${acta.estado}"`);
    await bloquearCompania(tx, acta.companiaId); // ADR-0039 §6.3: cliente antes que licencias
    await tx.update(flitoLogisticaActas).set({
      estado: EstadoActaLogistica.ENTREGADA, receptorNombre: datos.receptorNombre.trim(),
      firmaStorageKey: firmaKey, fotoStorageKey: fotoKey,
      entregadoLat: datos.lat ?? null, entregadoLng: datos.lng ?? null, entregadoEn: new Date(), updatedAt: new Date(),
    }).where(eq(flitoLogisticaActas.id, actaId));
    const docs = await docsDeActa(tx, actaId);
    exigirDocumentosVivos(docs); // Épica #14707 (T): ninguna LT de un trámite muerto avanza (409)
    for (const d of docs) await transicionar(tx, d, EstadoDocumentoLogistica.ENTREGADO, ctx, { lat: datos.lat, lng: datos.lng });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    return { documentos: docs.length };
  });
  try { await generarActaPdf(actaId, ctx.req); }
  catch (e) { log.warn({ actaId, err: (e as Error).message }, 'no se pudo regenerar el PDF firmado del acta'); }
  return res;
}

/** Adaptador HU #14115: acta de cliente → devolver el viaje. Motivo obligatorio (CA-10). */
export async function registrarDevolucion(actaId: string, motivo: string, ctx: LogisticaCtx): Promise<{ documentos: number }> {
  const m = motivo?.trim();
  if (!m) throw new LogisticaError('La devolución requiere motivo (RN-04)');
  const trasladoId = await trasladoIdDeActaCliente(db, actaId);
  if (trasladoId) return devolverTraslado(trasladoId, m, ctx);
  return db.transaction(async (tx) => {
    const acta = await cargarActa(tx, actaId);
    exigirActaDeClienteAlProveedor(ctx, acta.punto);
    if (acta.estado !== EstadoActaLogistica.DESPACHADA) throw new LogisticaError(`El acta no se puede devolver en estado "${acta.estado}"`);
    if (!ctx.operaAjenas && acta.mensajeroId !== ctx.userId) throw new LogisticaError('Solo puedes registrar devoluciones de tus propias actas', 403);
    await bloquearCompania(tx, acta.companiaId); // ADR-0039 §6.3: cliente antes que licencias
    await tx.update(flitoLogisticaActas).set({ estado: EstadoActaLogistica.DEVUELTA, motivoDevolucion: m, updatedAt: new Date() }).where(eq(flitoLogisticaActas.id, actaId));
    const docs = await docsDeActa(tx, actaId);
    for (const d of docs) await transicionar(tx, d, EstadoDocumentoLogistica.DEVUELTO, ctx, { motivo: m });
    await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
    return { documentos: docs.length };
  });
}

/**
 * Reversa (RN-08). Si la LT tiene línea entregada, la anula (precio intacto) y tipifica el evento.
 * Épica #15021, decisión A: `gestion_cliente` no es origen ni destino de la reversa (409 `REVERSA_GESTION_CLIENTE`). A
 * ese estado se entra y se sale solo por las acciones de la recogida, que llevan su exclusión y su traza.
 */
export async function reversar(documentoId: string, estadoDestino: TEstadoDoc, motivo: string, ctx: LogisticaCtx): Promise<void> {
  const m = motivo?.trim();
  if (!m) throw new LogisticaError('La reversa requiere justificación (RN-08)');
  if (estadoDestino === EstadoDocumentoLogistica.GESTION_CLIENTE) throw new ReversaGestionClienteError();
  await db.transaction(async (tx) => {
    const d = await cargarDocumento(tx, documentoId);
    if (!d) throw new LogisticaError('Documento no encontrado', 404);
    if (d.estado === EstadoDocumentoLogistica.GESTION_CLIENTE) throw new ReversaGestionClienteError();
    if (d.companiaId !== null) await bloquearCompania(tx, d.companiaId); // ADR-0039 §6.3: cliente antes que licencias
    // Decisión A bajo bloqueo (compañía → documento, el orden del lote): el lote pudo marcarlo in-house mientras tanto.
    const [vivo] = await tx.select({ estado: flitoLogisticaDocumentos.estado }).from(flitoLogisticaDocumentos)
      .where(eq(flitoLogisticaDocumentos.id, documentoId)).for('update');
    if (vivo?.estado === EstadoDocumentoLogistica.GESTION_CLIENTE) throw new ReversaGestionClienteError();
    await tx.update(flitoLogisticaDocumentos).set({ actaId: null, updatedAt: new Date() }).where(eq(flitoLogisticaDocumentos.id, documentoId));
    const anulo = await anularLineaEntregadaSiHay(tx, documentoId, ctx, m, estadoDestino);
    if (!anulo) await transicionar(tx, d, estadoDestino, ctx, { motivo: m, origen: 'usuario', tipo: 'reversa' });
    await pasarAlProveedorVigente(tx, [documentoId]);
  });
}

export { ESTADO_ACTA_LOGISTICA_LABEL };
