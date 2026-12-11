// FLITO Revisiones — cola de resolución del OCR (Fase 5 P1). Porta
// packages/server/src/revision/revision.servicio.ts.
//
// La regla que gobierna todo el servicio: un dato extraído bajo el umbral NUNCA se persiste como
// válido sin confirmación humana (RN-04 de SOAT, RN-05 de Impuestos). Resolver no es "aceptar lo que
// dijo el OCR": es que una persona escriba o confirme cada campo, y ese acto queda firmado en el
// propio campo (`confirmadoPor`, `confirmadoEn`). Los gestores NO resuelven esta cola: si el gestor
// que cargó la factura pudiera resolver su propia revisión, el umbral de OCR no serviría de nada.
//
// Bug #14815: el impuesto resuelto a mano (no pasa por `conciliar`) descuenta la bolsa con
// `cobrarPagoImpuesto` en la misma tx, ANTES de escribir `pagado` (bloquea el trámite primero, RN-P4).

import { and, desc, eq, isNull, type SQL } from 'drizzle-orm';
import {
  CampoDerechoTramite, CampoImpuesto, CampoSoat, CAMPOS_REVISION_FACTURA_VENTA,
  EstadoImpuesto, EstadoSoat, FlujoRevision,
  type CampoExtraido, type ExtraccionDerechoTramite, type ExtraccionFacturaVenta,
  type CandidatoRevisionDto, type ExtraccionImpuesto, type ExtraccionSoat,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { auditLogs, flitoImpuestos, flitoRevisiones, flitoSoat, flitoSoportes } from '../../db/schema.js';
import { marcarPagado } from '../flito-soat/flito-soat.service.js';
import { registrarDesdeRevision } from '../flito-derechos/flito-derechos.service.js';
import { programarEnvioComprobante } from '../flito-impuestos/flito-impuestos.envio-flit2.service.js';
import { exigirTramiteVivo } from '../../shared/tramite-vigente.js';
import { cobrarPagoImpuesto } from '../flito-bolsas/flito-bolsas.descuento-pago.js';

export interface RevisionCtx { userId: number; username: string; role: string }

/**
 * Estado en que tiene que estar el registro para que un documento de cada flujo se ate a él (Bug
 * #14569). Una sola fuente para las guardas de `aplicarFacturaSoat` / `resolverFacturaVenta` /
 * `resolverImpuesto` y para el buscador de candidatos (`flito-revisiones.candidatos.ts`): si el
 * buscador ofreciera registros de otro estado, la persona elegiría uno que el resolver rechaza.
 * Derechos no está: su condición es el estado de FLIT del trámite (`sqlEstadosConDerecho`).
 */
export const ESTADO_CANDIDATO = {
  [FlujoRevision.SOAT]: EstadoSoat.SOLICITADO,
  [FlujoRevision.IMPUESTOS]: EstadoImpuesto.SOLICITADO,
  [FlujoRevision.FACTURA_VENTA]: EstadoImpuesto.PENDIENTE,
} as const;

export class RevisionError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'RevisionError';
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Extraccion = ExtraccionSoat | ExtraccionImpuesto | ExtraccionFacturaVenta | ExtraccionDerechoTramite;

async function auditEnTx(tx: Tx, ctx: RevisionCtx, resource: string, resourceId: string, detail: string, action: 'update' | 'delete' = 'update'): Promise<void> {
  await tx.insert(auditLogs).values({ userId: ctx.userId, userEmail: ctx.username, action, resource, resourceId, detail });
}

export interface RevisionItem {
  id: string;
  modulo: string;
  motivo: string;
  detalle: string;
  registroId: string | null;
  placaSugerida: string | null;
  extraccion: unknown;
  resuelto: boolean;
  creadoEn: string;
  /**
   * Trámite que la revisión ya apunta (null sin `registroId` o si ya no existe). Viaja en el listado
   * para que quien solo ve la cola (auditor, sin `revisiones.revision.resolver`) lo vea sin el buscador.
   */
  registroActual: CandidatoRevisionDto | null;
  soporte: {
    id: string;
    nombreArchivo: string;
    contentType: string;
    tipo: string;
    subidoPorNombre: string;
    subidoEn: string;
  };
}

/** Cola de revisión, opcionalmente filtrada por módulo. Las resueltas se ocultan salvo que se pidan. */
export async function listar(modulo?: FlujoRevision, incluirResueltas = false): Promise<RevisionItem[]> {
  const conds: SQL[] = [];
  if (modulo) conds.push(eq(flitoRevisiones.modulo, modulo));
  if (!incluirResueltas) conds.push(eq(flitoRevisiones.resuelto, false));
  return itemsDonde(conds);
}

/** Una revisión con la misma forma del listado (null si no existe). La usa el reintento de lectura. */
export async function obtenerItem(id: string): Promise<RevisionItem | null> {
  const [item] = await itemsDonde([eq(flitoRevisiones.id, id)]);
  return item ?? null;
}

async function itemsDonde(conds: SQL[]): Promise<RevisionItem[]> {
  const rows = await db.select({
    id: flitoRevisiones.id,
    modulo: flitoRevisiones.modulo,
    motivo: flitoRevisiones.motivo,
    detalle: flitoRevisiones.detalle,
    registroId: flitoRevisiones.registroId,
    placaSugerida: flitoRevisiones.placaSugerida,
    extraccion: flitoRevisiones.extraccion,
    resuelto: flitoRevisiones.resuelto,
    creadoEn: flitoRevisiones.createdAt,
    soporteId: flitoSoportes.id,
    nombreArchivo: flitoSoportes.nombreArchivo,
    contentType: flitoSoportes.contentType,
    tipo: flitoSoportes.tipo,
    subidoPorNombre: flitoSoportes.subidoPorNombre,
    subidoEn: flitoSoportes.subidoEn,
  }).from(flitoRevisiones)
    .innerJoin(flitoSoportes, eq(flitoRevisiones.soporteId, flitoSoportes.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(flitoRevisiones.createdAt);

  const items = rows.map((r) => ({
    id: r.id,
    modulo: r.modulo,
    motivo: r.motivo,
    detalle: r.detalle,
    registroId: r.registroId,
    placaSugerida: r.placaSugerida,
    extraccion: r.extraccion,
    resuelto: r.resuelto,
    creadoEn: r.creadoEn.toISOString(),
    soporte: {
      id: r.soporteId,
      nombreArchivo: r.nombreArchivo,
      contentType: r.contentType,
      tipo: r.tipo,
      subidoPorNombre: r.subidoPorNombre,
      subidoEn: r.subidoEn.toISOString(),
    },
  }));
  // Import dinámico: candidatos.ts importa de este servicio (ESTADO_CANDIDATO, RevisionError).
  const { conRegistroActual } = await import('./flito-revisiones.candidatos.js');
  return conRegistroActual(items);
}

/**
 * Campos que la interfaz debe pedir según el flujo, para no adivinar en el cliente.
 *
 * ── Por qué la factura de venta NO usa `Object.values(CampoFacturaVenta)` (HU #12092) ────────────
 *
 * Las otras tres ramas sí lo hacen porque su enum ES la lista de esta cola. El de la factura de
 * venta dejó de serlo cuando la HU #12092 le añadió los nueve campos del COMPRADOR para que el canal
 * Cliente los leyera del PDF: `Object.values` los habría arrastrado hasta aquí y esta pantalla —la
 * cola de revisión de Operaciones, que resuelve el CRUCE de un documento con un trámite— se habría
 * convertido, con el build verde y sin que nadie tocara este archivo, en un formulario donde un
 * admin teclea nombre, cédula, dirección y celular de un titular sobre una fila que ni siquiera es
 * del canal. Los cinco de {@link CAMPOS_REVISION_FACTURA_VENTA} son exactamente los que esta cola
 * pedía antes de esa HU, y los únicos que su extracción persiste.
 */
export function camposEsperados(modulo: FlujoRevision): string[] {
  if (modulo === FlujoRevision.SOAT) return Object.values(CampoSoat);
  if (modulo === FlujoRevision.FACTURA_VENTA) return [...CAMPOS_REVISION_FACTURA_VENTA];
  if (modulo === FlujoRevision.DERECHOS) return Object.values(CampoDerechoTramite);
  return Object.values(CampoImpuesto);
}

/**
 * Marca como confirmados por una persona los campos que esa persona escribió.
 *
 * `confianza: 1` no dice "el OCR estuvo seguro": dice que ya no depende del OCR. `confirmadoPor` es lo
 * que separa un dato validado de uno adivinado, y por eso viaja pegado al campo y no en una bandera
 * del registro. Los campos que el humano no tocó conservan su confianza original y siguen sin ser
 * confiables: confirmarlos en bloque sería el "dar por válido sin confirmación" que la regla prohíbe.
 */
export function confirmar(original: Extraccion, campos: Record<string, string>, userId: number): Extraccion {
  const ahora = new Date().toISOString();
  const resultado: Record<string, CampoExtraido> = { ...(original as Record<string, CampoExtraido>) };
  for (const [campo, valor] of Object.entries(campos)) {
    resultado[campo] = {
      valor: valor === '' ? null : valor,
      confianza: 1,
      confiable: valor !== '',
      confirmadoPor: String(userId),
      confirmadoEn: ahora,
    };
  }
  return resultado as Extraccion;
}

function aNumero(valor: string | null | undefined): string | null {
  if (valor === null || valor === undefined) return null;
  const limpio = Number(String(valor).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(limpio) ? String(limpio) : null;
}

/**
 * Resuelve una revisión: la persona confirma a qué registro pertenece el documento y qué dice. Ramifica
 * por módulo y delega en el flujo correspondiente sin duplicar la vía a Pagado.
 */
export async function resolver(id: string, registroId: string, campos: Record<string, string>, motivo: string, ctx: RevisionCtx): Promise<void> {
  const [revision] = await db.select().from(flitoRevisiones).where(eq(flitoRevisiones.id, id)).limit(1);
  if (!revision) throw new RevisionError(404, 'La revisión no existe');
  if (revision.resuelto) throw new RevisionError(400, 'Esa revisión ya fue resuelta');
  if (!motivo?.trim()) throw new RevisionError(400, 'Deja constancia de qué validaste y con base en qué');
  if (!registroId) throw new RevisionError(400, 'Indica a qué registro pertenece el documento');

  const extraccion = confirmar(revision.extraccion as Extraccion, campos, ctx.userId);

  if (revision.modulo === FlujoRevision.SOAT) {
    await resolverSoat(revision.id, revision.soporteId, registroId, extraccion as ExtraccionSoat, motivo, ctx);
  } else if (revision.modulo === FlujoRevision.DERECHOS) {
    await resolverDerecho(revision.id, revision.soporteId, revision.motivo, registroId, extraccion as ExtraccionDerechoTramite, motivo, ctx);
  } else if (revision.modulo === FlujoRevision.FACTURA_VENTA) {
    await resolverFacturaVenta(revision.id, revision.soporteId, revision.motivo, registroId, extraccion as ExtraccionFacturaVenta, motivo, ctx);
  } else {
    await resolverImpuesto(revision.id, revision.soporteId, revision.motivo, registroId, extraccion as ExtraccionImpuesto, motivo, ctx);
  }

  await db.update(flitoRevisiones).set({
    resuelto: true, resueltoPorId: ctx.userId, resueltoEn: new Date(),
    extraccion, registroId,
  }).where(eq(flitoRevisiones.id, id));
}

async function resolverSoat(revisionId: string, soporteId: string, soatId: string, extraccion: ExtraccionSoat, motivo: string, ctx: RevisionCtx): Promise<void> {
  await aplicarFacturaSoat(soporteId, soatId, extraccion, motivo, ctx, `Revisión resuelta a mano (${revisionId}): documento atado al SOAT.`);
}

/**
 * La ÚNICA vía manual a `pagado` de un SOAT (ADR-0018 §4, D1 de la Épica #12245): la usa la cola de
 * revisión (`resolverSoat`) y el módulo de comprobantes universales (HU #12630). Ata el soporte al SOAT
 * y delega el pago en `marcarPagado` —historial, auditoría y RN-03 viven allí, no aquí—. El SOAT tiene
 * que estar `solicitado`; `nota` encabeza el audit del atado (cada llamante dice de dónde viene).
 */
export async function aplicarFacturaSoat(
  soporteId: string, soatId: string, extraccion: ExtraccionSoat, motivo: string, ctx: RevisionCtx,
  nota = 'Comprobante aplicado: documento atado al SOAT.',
): Promise<void> {
  const [soat] = await db.select().from(flitoSoat).where(eq(flitoSoat.id, soatId)).limit(1);
  if (!soat) throw new RevisionError(404, 'El SOAT indicado no existe');
  if (soat.estado !== ESTADO_CANDIDATO[FlujoRevision.SOAT]) {
    throw new RevisionError(400, 'Solo se puede conciliar un documento contra un SOAT en adquisición');
  }

  // El soporte pudo cargarse sin saber a qué registro pertenecía (llave ilegible). Al resolver, se ata
  // a su SOAT; marcarPagado lo localiza por soatId+tipo y hace el pago atómico en su propia tx.
  await db.transaction(async (tx) => {
    await tx.update(flitoSoportes).set({ soatId }).where(eq(flitoSoportes.id, soporteId));
    await auditEnTx(tx, ctx, 'flito_soat', soatId, `${nota} ${motivo.trim()}`);
  });

  // `companiaId: null` — quien resuelve una revisión es Operaciones, no un usuario de compañía
  // (Feature #11912). Sin proveedor ni compañía, este contexto no aplica ninguna frontera;
  // `proyeccionCliente: false` por lo mismo: la bandeja de revisiones no se abre a ningún enlace.
  await marcarPagado(soatId, extraccion, {
    userId: ctx.userId, username: ctx.username, role: ctx.role, proyeccionCliente: false, alcance: 'todo' as const, proveedorSoatId: null, companiaId: null,
  });
}

/**
 * Resuelve una factura de venta que el OCR no pudo cruzar sola: la persona dice a qué trámite pertenece.
 * Aquí no se vuelve a verificar el cruce contra el registro — el humano ya decidió, y volver a exigir
 * que el OCR concuerde haría imposible resolver justo los casos que llegan aquí porque el OCR no cruzó.
 */
async function resolverFacturaVenta(revisionId: string, soporteId: string, motivoOriginal: string, impuestoId: string, extraccion: ExtraccionFacturaVenta, motivo: string, ctx: RevisionCtx): Promise<void> {
  const [impuesto] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  if (!impuesto) throw new RevisionError(404, 'El impuesto indicado no existe');
  if (impuesto.estado !== ESTADO_CANDIDATO[FlujoRevision.FACTURA_VENTA]) {
    throw new RevisionError(400, 'La factura de venta solo se ata antes del envío (impuesto en Pendiente).');
  }

  await db.transaction(async (tx) => {
    await tx.update(flitoSoportes).set({ impuestoId }).where(eq(flitoSoportes.id, soporteId));
    await tx.update(flitoImpuestos).set({
      facturaVentaSoporteId: soporteId, extraccionFacturaVenta: extraccion, updatedAt: new Date(),
    }).where(eq(flitoImpuestos.id, impuestoId));
    await auditEnTx(tx, ctx, 'flito_impuesto', impuestoId,
      `Factura de venta atada a mano. Revisión ${revisionId} (${motivoOriginal}). Soporte ${soporteId}. ${motivo.trim()}`);
  });
}

/**
 * Resuelve un recibo de derecho de tránsito. Aquí `registroId` es el **trámite** elegido (no un
 * registro previo): el caso típico de esta cola es justo el contrario al de SOAT/impuestos — el
 * documento llega bien leído pero la placa tiene varios trámites vivos, y lo que aporta la persona
 * es decidir a cuál corresponde el pago. El registro del derecho nace de esa decisión.
 */
async function resolverDerecho(revisionId: string, soporteId: string, motivoOriginal: string, tramiteId: string, extraccion: ExtraccionDerechoTramite, motivo: string, ctx: RevisionCtx): Promise<void> {
  await exigirTramiteVivo(db, tramiteId); // Épica #14707 (T): un derecho no se ata a un trámite muerto (409).
  const derechoId = await registrarDesdeRevision(tramiteId, extraccion, soporteId, ctx);

  // La placa ya quedó asociada: sus pendientes dejan de reintentarse contra un trámite que ya pagó.
  const placa = extraccion[CampoDerechoTramite.PLACA]?.valor;

  await db.transaction(async (tx) => {
    await auditEnTx(tx, ctx, 'flito_derecho_tramite', derechoId,
      `Derecho de tránsito registrado a mano desde la cola de revisión ${revisionId} (${motivoOriginal}). ` +
      `Soporte ${soporteId}. ${motivo.trim()}`);
  });
}

async function resolverImpuesto(revisionId: string, soporteId: string, motivoOriginal: string, impuestoId: string, extraccion: ExtraccionImpuesto, motivo: string, ctx: RevisionCtx): Promise<void> {
  const [impuesto] = await db.select().from(flitoImpuestos).where(eq(flitoImpuestos.id, impuestoId)).limit(1);
  if (!impuesto) throw new RevisionError(404, 'El impuesto indicado no existe');

  // Una diferencia de valor ya está pagada: la revisión es contable y solo se cierra, sin tocar estado.
  if (impuesto.estado === EstadoImpuesto.PAGADO) {
    await db.transaction(async (tx) => {
      await auditEnTx(tx, ctx, 'flito_impuesto', impuestoId, `Revisión contable cerrada (${revisionId}, ${motivoOriginal}). ${motivo.trim()}`);
    });
    return;
  }

  if (impuesto.estado !== ESTADO_CANDIDATO[FlujoRevision.IMPUESTOS]) {
    throw new RevisionError(400, 'Solo se puede conciliar un documento contra un impuesto en gestión');
  }

  const valorPagado = aNumero(extraccion[CampoImpuesto.VALOR_TOTAL]?.valor);
  await db.transaction(async (tx) => {
    await cobrarPagoImpuesto(tx, impuestoId, valorPagado, ctx); // Bug #14815
    await tx.update(flitoSoportes).set({ impuestoId }).where(eq(flitoSoportes.id, soporteId));
    // Comparación de diferencias apagada por ahora (D-5, ver conciliar() en recibos).
    await tx.update(flitoImpuestos).set({
      estado: EstadoImpuesto.PAGADO, extraccion, valorPagado, marcadoPorDiferencia: false,
      pagadoEn: new Date(), updatedAt: new Date(),
    }).where(eq(flitoImpuestos.id, impuestoId));
    await auditEnTx(tx, ctx, 'flito_impuesto', impuestoId,
      `Revisión resuelta (en_gestion→pagado). Valor pagado ${valorPagado ?? '—'}, liquidado ${impuesto.valorLiquidado ?? '—'}. ` +
      `Revisión ${revisionId} (${motivoOriginal}). Soporte ${soporteId}. ${motivo.trim()}`);
    // HU #13268 (AC1): pagado por revisión OCR → programa el envío a FLIT 2 dentro de la misma tx.
    await programarEnvioComprobante(tx, impuestoId);
  });
}

/**
 * Descarta un documento que no debía estar ahí — un archivo suelto, un recibo de otro trámite, un PDF
 * equivocado. El soporte NO se borra: se deja huérfano y trazado. Borrarlo eliminaría la evidencia de
 * que alguien cargó algo que no correspondía.
 */
export async function descartar(id: string, motivo: string, ctx: RevisionCtx): Promise<void> {
  const [revision] = await db.select().from(flitoRevisiones).where(eq(flitoRevisiones.id, id)).limit(1);
  if (!revision) throw new RevisionError(404, 'La revisión no existe');
  if (revision.resuelto) throw new RevisionError(400, 'Esa revisión ya fue resuelta');
  if (!motivo?.trim() || motivo.trim().length < 5) throw new RevisionError(400, 'Descartar un documento exige explicar por qué');

  await db.transaction(async (tx) => {
    await tx.update(flitoRevisiones).set({
      resuelto: true, resueltoPorId: ctx.userId, resueltoEn: new Date(),
    }).where(eq(flitoRevisiones.id, id));
    // Libera el hash del soporte descartado: así el gestor puede recargar el mismo archivo (no es duplicado).
    await tx.update(flitoSoportes).set({ descartado: true }).where(eq(flitoSoportes.id, revision.soporteId));
    await auditEnTx(tx, ctx, 'flito_revision', revision.id,
      `Descarte de documento en revisión (${revision.modulo}, ${revision.motivo}). Soporte ${revision.soporteId}. ${motivo.trim()}`, 'delete');
  });
}

/** Forma de un uuid, sin exigir versión ni variante: traduce un 22P02 en un 404. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Storage key del soporte para servir su archivo (visor PDF de la cola). null si no existe.
 *
 * **HU #11678, AC7 — el comprobante de una boleta NO sale por aquí.** Esta función resuelve
 * cualquier soporte por su id, y la sirven dos rutas genéricas abiertas a `admin` y `auditor`
 * (`GET /flito/revisiones/soporte/:id/archivo` y `GET /flito/derechos/soporte/:id`). Eso venía
 * siendo aceptable mientras lo que colgaba de la tabla eran facturas y recibos de los flujos que
 * esos dos roles ya ven; deja de serlo cuando cuelga un COMPROBANTE DE PAGO de la financiera, que
 * el Feature #11623 reserva a Administración y Financiera —y que el AC5 de esta HU le niega
 * expresamente a `auditor`—.
 *
 * El guarda es una condición y no una lista de tipos permitidos a propósito: la pregunta que hay
 * que responder es «¿este soporte tiene dueño en otro módulo?», y `conciliacion_boleta_id` es esa
 * respuesta. No cambia el comportamiento de una sola fila existente —hoy todas la tienen en NULL—,
 * y el comprobante se sirve por las dos rutas donde el dueño es parte de la dirección:
 * `…/conciliacion/boletas/:id/comprobante` y `GET /flito/soat/:id/soportes`.
 */
export async function storageKeySoporte(soporteId: string): Promise<{ storageKey: string; nombreArchivo: string; contentType: string } | null> {
  // Un id que no tiene forma de uuid no es «no existe»: comparado contra una columna `uuid` es un
  // 22P02, o sea un 500. Mismo guarda que `storageKeySoporteDeBolsa`, su gemela: endurecer una sola
  // de las dos deja la otra devolviendo errores de servidor por una entrada mal formada.
  if (!UUID_RE.test(soporteId)) return null;

  const [s] = await db.select({
    storageKey: flitoSoportes.storageKey, nombreArchivo: flitoSoportes.nombreArchivo, contentType: flitoSoportes.contentType,
  }).from(flitoSoportes)
    .where(and(eq(flitoSoportes.id, soporteId), isNull(flitoSoportes.conciliacionBoletaId)))
    .limit(1);
  return s ?? null;
}
