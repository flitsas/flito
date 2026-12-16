// FLITO Logística — confirmar la recogida con el acta de ORGANISMO (HU #14110, ADR-0030 §5/§7/§9/§10).
//
// ADR-0030 §17.1: UNA acta de organismo POR COMPAÑÍA, y la firma del funcionario se pide UNA vez: vive en una sola
// fila de `flito_logistica_recogida_firmantes` (cédula CIFRADA + últimos 4) que referencian todas las actas
// (`actas.firmante_id`). La LT pendiente de trámite (`tramite_id` NULL) lleva la firma (`recogida_firmante_id`)
// pero NO acta. RN: el acta de organismo NO bloquea nada — apaga `acta_organismo_pendiente` y nada más.
// Nunca se loguea ni se audita nombre, cédula ni firma.
//
// Épica #15021, bloque 2 (delta §9.2 y §5 paso 5): el firmante y las actas de organismo salen a
// `registrarFirmanteYActasOrganismo(tx, …)`, que reusa el cierre de la OT del mensajero. [P3] La cédula es opcional: el
// cierre de la ruta no la pide, y en «Recoger licencias» solo se valida si viene.

import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoLogisticaActaLineas, flitoLogisticaActas, flitoLogisticaDocumentos, flitoLogisticaEventos, flitoLogisticaRecogidaFirmantes } from '../../db/schema.js';
import { uploadEntityDocument } from '../../services/storage.js';
import { LogisticaError, bloquearCompaniasDeDocumentos, log, type LogisticaCtx, type Tx } from './flito-logistica.base.js';
import { imagenDesdeDataUrl } from './flito-logistica.imagen.js';
import { limpiarDocumento, protegerDocumento } from './flito-logistica.cifrado.js';

/** [P3] `documento` (la cédula) es opcional desde el bloque 2; si viene, mínimo 4 caracteres útiles. */
export interface FirmanteOrganismo { nombre: string; documento?: string; firma: string }
export interface ConfirmarRecogidaInput {
  organismoCodigo: string; documentoIds: string[]; firmante: FirmanteOrganismo; lat?: string; lng?: string;
}
export interface RecogidaConfirmada {
  firmanteId: string; actas: Array<{ actaId: string; companiaId: number; documentos: number }>; pendientesTramite: number;
}

/** Estados en los que aún tiene sentido firmar la recogida (ADR-0030 §17.4). */
export const ESTADOS_CONFIRMABLES = ['recogido', 'clasificado', 'en_acta', 'despachado', 'en_flit'] as const;

export class LtYaEnActaOrganismoError extends LogisticaError {
  constructor(documentoIds: string[]) { super('Una o más LT ya están en un acta de organismo', 409, { documentoIds }, 'LT_YA_EN_ACTA_ORGANISMO'); }
}
export class FirmanteIncompletoError extends LogisticaError {
  constructor(mensaje = 'El nombre y la firma del funcionario son obligatorios; la cédula, si se escribe, debe tener al menos 4 dígitos') {
    super(mensaje, 422, undefined, 'FIRMANTE_INCOMPLETO');
  }
}
class LtNoEncontradaError extends LogisticaError {
  constructor(faltan: string[]) { super('Una o más LT no existen', 422, { documentoIds: faltan }, 'LT_NO_ENCONTRADA'); }
}
class LtOtroOrganismoError extends LogisticaError {
  constructor(ids: string[]) { super('Una o más LT no pertenecen al organismo indicado', 422, { documentoIds: ids }, 'LT_DE_OTRO_ORGANISMO'); }
}
class LtEstadoNoConfirmableError extends LogisticaError {
  constructor(ids: string[]) { super('Una o más LT no están en un estado en el que se pueda confirmar la recogida', 409, { documentoIds: ids }, 'LT_ESTADO_NO_CONFIRMABLE'); }
}
class LtAjenaError extends LogisticaError {
  constructor() { super('Solo puedes confirmar la recogida de las LT que recogiste tú', 403, undefined, 'LT_AJENA'); }
}

const esUnicaViolada = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === '23505' || err?.cause?.code === '23505';
};

/** HU #14346 (AC4): el dueño, si todas las LT son del mismo; si no, NULL (solo Operaciones). Una pendiente, sin dueño, cuenta como distinta. */
function proveedorComun(docs: Array<{ proveedorId: string | null }>): string | null {
  const distintos = new Set(docs.map((d) => d.proveedorId));
  return distintos.size === 1 ? [...distintos][0]! : null;
}

export async function confirmarRecogida(input: ConfirmarRecogidaInput, ctx: LogisticaCtx): Promise<RecogidaConfirmada> {
  const nombre = input.firmante.nombre?.trim();
  // [P3] Sin cédula vale; con cédula, mínimo 4 dígitos (se guarda cifrada y con los últimos 4).
  const documento = limpiarDocumento(input.firmante.documento ?? '');
  if (!nombre || (documento.length > 0 && documento.length < 4) || !input.firmante.firma?.trim()) throw new FirmanteIncompletoError();
  const { buf, mime } = imagenDesdeDataUrl(input.firmante.firma); // 422 antes de abrir transacción ni tocar el storage
  const ids = [...new Set(input.documentoIds)].sort(); // orden estable de bloqueo (sin deadlocks)

  try {
    return await db.transaction(async (tx) => {
      // Cliente antes que licencias (ADR-0039 §6.3): el INSERT del acta pide el FK de la compañía, y el PATCH del proveedor la tiene en FOR UPDATE.
      await bloquearCompaniasDeDocumentos(tx, ids);
      // Bloqueo ordenado por id y relectura del estado dentro de la tx (carrera → el perdedor ve la línea).
      const docs = await tx.select({
        id: flitoLogisticaDocumentos.id, estado: flitoLogisticaDocumentos.estado,
        organismoCodigo: flitoLogisticaDocumentos.organismoCodigo, companiaId: flitoLogisticaDocumentos.companiaId,
        tramiteId: flitoLogisticaDocumentos.tramiteId, firmanteId: flitoLogisticaDocumentos.recogidaFirmanteId,
        proveedorId: flitoLogisticaDocumentos.proveedorLogisticaId,
      }).from(flitoLogisticaDocumentos).where(inArray(flitoLogisticaDocumentos.id, ids))
        .orderBy(flitoLogisticaDocumentos.id).for('update');

      const hallados = new Set(docs.map((d) => d.id));
      const faltan = ids.filter((i) => !hallados.has(i));
      if (faltan.length) throw new LtNoEncontradaError(faltan);
      const otros = docs.filter((d) => d.organismoCodigo !== input.organismoCodigo).map((d) => d.id);
      if (otros.length) throw new LtOtroOrganismoError(otros);
      const admitidos: readonly string[] = ESTADOS_CONFIRMABLES;
      const fueraDeEstado = docs.filter((d) => !admitidos.includes(d.estado)).map((d) => d.id);
      if (fueraDeEstado.length) throw new LtEstadoNoConfirmableError(fueraDeEstado);

      if (!ctx.operaAjenas) {
        // Propia = la recogió este usuario (primer evento del documento, el del escaneo).
        const propias = await tx.select({ id: flitoLogisticaEventos.documentoId }).from(flitoLogisticaEventos)
          .where(and(inArray(flitoLogisticaEventos.documentoId, ids), eq(flitoLogisticaEventos.actorId, ctx.userId), sql`${flitoLogisticaEventos.estadoAnterior} IS NULL`));
        const mias = new Set(propias.map((p) => p.id));
        if (ids.some((i) => !mias.has(i))) throw new LtAjenaError();
      }

      const yaEn = await tx.select({ id: flitoLogisticaActaLineas.documentoId }).from(flitoLogisticaActaLineas)
        .where(and(inArray(flitoLogisticaActaLineas.documentoId, ids), eq(flitoLogisticaActaLineas.punto, 'organismo')));
      // Una LT ya firmada (también la pendiente de trámite, que aún no tiene línea) no se vuelve a confirmar.
      const yaFirmadas = docs.filter((d) => d.firmanteId !== null).map((d) => d.id);
      const repetidas = [...new Set([...yaEn.map((r) => r.id), ...yaFirmadas])];
      if (repetidas.length) throw new LtYaEnActaOrganismoError(repetidas);

      // LT sin trámite (o sin compañía): llevan la firma, no acta (dentro de la función).
      const r = await registrarFirmanteYActasOrganismo(tx, {
        organismoCodigo: input.organismoCodigo, documentos: docs, nombre, documento: documento || null, imagen: { buf, mime },
        lat: input.lat ?? null, lng: input.lng ?? null, mensajeroId: ctx.userId, ahora: new Date(),
      }, ctx);
      const { firmanteId, actas } = r;
      log.info({ firmanteId, actas: actas.length, documentos: docs.length, pendientesTramite: r.pendientesTramite }, 'recogida confirmada con acta de organismo por compañía');
      return { firmanteId, actas, pendientesTramite: r.pendientesTramite };
    });
  } catch (e) {
    // Red de la BD (uq_flito_log_actas_firmante_compania / uq_flito_log_acta_linea_organismo): la carrera perdida también es 409.
    if (esUnicaViolada(e)) throw new LtYaEnActaOrganismoError([]);
    throw e;
  }
}

/** Documento ya bloqueado por el llamador (`FOR UPDATE`, en orden de id), con lo que necesita el acta. */
export interface DocumentoAFirmar { id: string; estado: string; companiaId: number | null; tramiteId: string | null; proveedorId: string | null }

export interface FirmaDeOrganismo {
  organismoCodigo: string;
  documentos: readonly DocumentoAFirmar[];
  nombre: string;
  /** [P3] La cédula ya limpia, o null: el cierre de la ruta no la pide. */
  documento: string | null;
  imagen: { buf: Buffer; mime: string };
  lat: string | null; lng: string | null;
  /** Quien recogió: el usuario en «Recoger licencias»; el mensajero de la OT en el cierre de la ruta. */
  mensajeroId: number;
  /** El proveedor del firmante y de las actas. Sin él, el común de los documentos (HU #14346, AC4); el cierre pasa el de la OT. */
  proveedorLogisticaId?: string | null;
  ahora: Date;
}

export interface FirmaRegistrada { firmanteId: string; actas: RecogidaConfirmada['actas']; pendientesTramite: number }

/**
 * Un firmante y un acta de organismo por compañía (ADR-0030 §17.1), con sus líneas y su evento `acta_organismo`. La LT
 * sin trámite o sin compañía lleva la firma y no acta. El llamador ya validó los documentos y los bloqueó, en el orden
 * de ADR-0039 §6.3 (compañías `FOR SHARE` antes que licencias). Sube la firma al storage: va al final de las
 * validaciones del llamador. Nunca loguea nombre, cédula ni firma.
 */
export async function registrarFirmanteYActasOrganismo(tx: Tx, f: FirmaDeOrganismo, ctx: LogisticaCtx): Promise<FirmaRegistrada> {
  const docs = f.documentos;
  const conActa = docs.filter((d) => d.tramiteId !== null && d.companiaId !== null);
  const pendientes = docs.filter((d) => d.tramiteId === null || d.companiaId === null);
  const proveedorDe = (grupo: readonly DocumentoAFirmar[]) => (f.proveedorLogisticaId !== undefined ? f.proveedorLogisticaId : proveedorComun([...grupo]));
  const firmanteId = randomUUID(); // AAD del cifrado: se necesita ANTES del INSERT
  const firmaKey = await uploadEntityDocument('flito-logistica-firmas-organismo', firmanteId, f.imagen.mime === 'image/png' ? 'firma.png' : 'firma.jpg', f.imagen.buf, f.imagen.mime);
  const prot = f.documento ? protegerDocumento(f.documento, firmanteId) : null;
  await tx.insert(flitoLogisticaRecogidaFirmantes).values({
    id: firmanteId, organismoCodigo: f.organismoCodigo, nombre: f.nombre.slice(0, 150),
    documentoCifrado: prot?.cifrado ?? null, documentoUltimos: prot?.ultimos ?? null, firmaStorageKey: firmaKey,
    registradoPorId: ctx.userId, firmadoEn: f.ahora, lat: f.lat, lng: f.lng,
    proveedorLogisticaId: proveedorDe(docs),
  });

  const porCompania = new Map<number, DocumentoAFirmar[]>();
  for (const d of conActa) porCompania.set(d.companiaId!, [...(porCompania.get(d.companiaId!) ?? []), d]);
  const actas: RecogidaConfirmada['actas'] = [];
  for (const companiaId of [...porCompania.keys()].sort((a, b) => a - b)) {
    const grupo = porCompania.get(companiaId)!;
    const [acta] = await tx.insert(flitoLogisticaActas).values({
      companiaId, punto: 'organismo', organismoCodigo: f.organismoCodigo, firmanteId, proveedorLogisticaId: proveedorDe(grupo),
      // Terminal desde el nacimiento: el acta de organismo es una constancia, no entra al despacho.
      estado: 'entregada', mensajeroId: f.mensajeroId, entregadoEn: f.ahora,
      entregadoLat: f.lat, entregadoLng: f.lng,
    }).returning({ id: flitoLogisticaActas.id });
    await tx.insert(flitoLogisticaActaLineas).values(grupo.map((d) => ({ actaId: acta.id, documentoId: d.id, punto: 'organismo', companiaId })));
    // Evento sin cambio de estado; el payload solo lleva ids (nunca PII).
    await tx.insert(flitoLogisticaEventos).values(grupo.map((d) => ({
      documentoId: d.id, estadoAnterior: d.estado, estadoNuevo: d.estado, actorId: ctx.userId,
      lat: f.lat, lng: f.lng, origen: 'usuario',
      tipo: 'acta_organismo', actaId: acta.id, payload: { actaId: acta.id, firmanteId, organismoCodigo: f.organismoCodigo },
    })));
    actas.push({ actaId: acta.id, companiaId, documentos: grupo.length });
  }
  if (conActa.length) {
    await tx.update(flitoLogisticaDocumentos).set({ actaOrganismoPendiente: false, recogidaFirmanteId: firmanteId, updatedAt: f.ahora })
      .where(inArray(flitoLogisticaDocumentos.id, conActa.map((d) => d.id)));
  }
  if (pendientes.length) {
    // La firma queda capturada; el acta nace cuando se resuelva el trámite (`acta_organismo_pendiente` sigue en true).
    await tx.update(flitoLogisticaDocumentos).set({ recogidaFirmanteId: firmanteId, updatedAt: f.ahora })
      .where(inArray(flitoLogisticaDocumentos.id, pendientes.map((d) => d.id)));
    await tx.insert(flitoLogisticaEventos).values(pendientes.map((d) => ({
      documentoId: d.id, estadoAnterior: d.estado, estadoNuevo: d.estado, actorId: ctx.userId,
      lat: f.lat, lng: f.lng, origen: 'usuario',
      tipo: 'acta_organismo', payload: { firmanteId, organismoCodigo: f.organismoCodigo, pendienteTramite: true },
    })));
  }
  return { firmanteId, actas, pendientesTramite: pendientes.length };
}
