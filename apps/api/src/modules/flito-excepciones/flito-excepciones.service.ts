// FLITO — desbloqueo excepcional de la autogestión, por trámite (HU #10980).
//
// Una compañía que autogestiona un concepto no aparece en las colas de FLITO. Pero a veces pide que
// FLITO le gestione N trámites puntuales —Renting autogestiona y aun así encarga unos cuantos— y
// cambiarle la bandera a toda la compañía sería mentir sobre los otros cientos.
//
// Lo importante, y lo que hace que esto NO sea una bandera que filtra: cuando la compañía
// autogestiona, el registro NO EXISTE. El sync se salta la creación de `flito_soat` /
// `flito_impuestos`. Así que desbloquear es CREAR el registro que faltaba y marcarlo.
//
// Dónde va la marca:
//   soat / impuesto — en el propio registro creado. Las colas consultan `flito_soat → clients` sin
//                     pasar por `flito_tramites`, así que una marca en el trámite sería invisible.
//   logistica       — no tiene registro propio; su frontera resuelve por EXISTS sobre la tabla de
//                     excepciones.
//
// Dos consecuencias que hay que mirar de frente:
//   1. El SOAT es por VIN, no por trámite. Desbloquear uno crea el SOAT del vehículo, y ese SOAT
//      sirve a todos los trámites que compartan VIN. Es inherente al modelo, no algo que el diseño
//      pueda evitar; se advierte en la UI.
//   2. Crear un impuesto en 'pendiente' devuelve el trámite de «listo para entregar» a bloqueado en
//      la compuerta. Es correcto —ahora sí falta pagar ese impuesto— pero cambia lo que ve
//      Operaciones, así que también se advierte.

import { and, eq, isNull, sql } from 'drizzle-orm';
import { EstadoImpuesto, EstadoSoat, type CodigoErrorMuro } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  auditLogs, clients, flitoExcepcionesAutogestion, flitoImpuestos, flitoLogisticaDocumentos, flitoSoat, flitoTramites,
  flitoTramiteViajesLogistica, vehicles,
} from '../../db/schema.js';
import { modalidadVigente } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import {
  anioGravableEnCurso, impuestoBloqueantePorVehiculo,
} from '../flito-impuestos/impuesto-por-vehiculo.js';
import { exigirClienteOperable } from '../clients/cliente-operable.js';
import { loggerFor } from '../../shared/logger.js';
import { soatActualDelVin } from '../flito-soat/flito-soat-actual.js';
import { exigirTramiteVivo } from '../../shared/tramite-vigente.js';
// Solo piezas de abajo de Logística (base y candados): el muro de la cuenta importa este servicio, nunca al revés.
import { pasarAlProveedorVigente } from '../flito-logistica/flito-logistica.base.js';
import { estadoRecogidaDe, tomarCandadoPool } from '../flito-logistica/flito-logistica-recogida.comun.js';

const log = loggerFor('flito-excepciones');

export const CONCEPTO_EXCEPCION = { SOAT: 'soat', IMPUESTO: 'impuesto', LOGISTICA: 'logistica' } as const;
export type ConceptoExcepcion = (typeof CONCEPTO_EXCEPCION)[keyof typeof CONCEPTO_EXCEPCION];

const CONCEPTOS: readonly string[] = Object.values(CONCEPTO_EXCEPCION);
export const esConceptoExcepcion = (v: unknown): v is ConceptoExcepcion =>
  typeof v === 'string' && CONCEPTOS.includes(v);

/** Mínimo del motivo, igual que el que ya exige el cambio de modalidad de un organismo (CA-04). */
export const MOTIVO_MINIMO = 5;

export class ExcepcionError extends Error {
  /** El `codigo` del cuerpo, solo si la pantalla distingue ese caso. */
  readonly codigo?: string;
  constructor(public status: number, message: string) { super(message); }
}

/**
 * ADR-0064: la excepción de logística no se revoca con los documentos del trámite ya en recogida. Clase propia para que el
 * muro de la cuenta la traduzca a su error; en Trámites sale como cualquier `ExcepcionError`.
 */
export class LogisticaEnRecogidaError extends ExcepcionError {
  constructor() {
    super(409, 'No se puede revocar la logística de este trámite: sus documentos ya salieron a recogida o ya se gestionaron.');
  }
}

/**
 * ADR-0065 (R22): el trámite tiene viajes adicionales. Fuera de la cuenta nadie los cobraría: la liquidación solo suma los
 * de la logística que gestiona FLITO. El mismo mensaje y el mismo código en Trámites y en el muro.
 */
export class LogisticaConViajesError extends ExcepcionError {
  override readonly codigo: CodigoErrorMuro = 'CON_VIAJES_ADICIONALES';
  constructor() {
    super(409, 'No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite');
  }
}

export interface ExcepcionCtx { userId: number; username: string }

export interface ExcepcionDto {
  id: string; tramiteId: string; concepto: ConceptoExcepcion; motivo: string;
  creadoEn: string; creadoPorNombre: string | null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function auditEnTx(tx: Tx, ctx: ExcepcionCtx, resourceId: string, detail: string): Promise<void> {
  await tx.insert(auditLogs).values({
    userId: ctx.userId, userEmail: ctx.username, action: 'update',
    resource: 'flito_excepcion_autogestion', resourceId, detail,
  });
}

interface FilaTramite {
  tramiteId: string; idFlit: string; vin: string | null; vehiculoId: number | null;
  companiaId: number | null; organismoCodigo: string | null; soatId: string | null;
  soatAutogestionable: boolean | null; impuestosAutogestionable: boolean | null;
  logisticaAutogestionable: boolean | null;
  valorImpuestoLiquidado: string | null;
}

async function cargarTramite(tramiteId: string): Promise<FilaTramite> {
  const [f] = await db.select({
    tramiteId: flitoTramites.id,
    idFlit: flitoTramites.idFlit,
    vin: vehicles.vin,
    vehiculoId: flitoTramites.vehiculoId,
    companiaId: flitoTramites.companiaId,
    organismoCodigo: flitoTramites.organismoCodigo,
    soatId: flitoTramites.soatId,
    soatAutogestionable: clients.soatAutogestionable,
    impuestosAutogestionable: clients.impuestosAutogestionable,
    logisticaAutogestionable: clients.logisticaAutogestionable,
    valorImpuestoLiquidado: flitoTramites.valorImpuestoLiquidado,
  }).from(flitoTramites)
    // El VIN vive en el vehículo, no en el trámite: es la llave del SOAT (RN-01).
    .innerJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .leftJoin(clients, eq(flitoTramites.companiaId, clients.id))
    .where(eq(flitoTramites.id, tramiteId)).limit(1);

  if (!f) throw new ExcepcionError(404, 'El trámite no existe');
  return f;
}

/** ¿La compañía autogestiona ESE concepto? Si no, no hay nada que desbloquear. */
function autogestiona(f: FilaTramite, concepto: ConceptoExcepcion): boolean {
  if (concepto === CONCEPTO_EXCEPCION.SOAT) return f.soatAutogestionable === true;
  if (concepto === CONCEPTO_EXCEPCION.IMPUESTO) return f.impuestosAutogestionable === true;
  return f.logisticaAutogestionable === true;
}

/**
 * ADR-0064: crea la excepción de logística del trámite, con su fila de auditoría. La usan `desbloquear` (Trámites) y
 * «Agregar a la cuenta» (el muro de Logística). `null` si ya había una viva: el índice parcial
 * `idx_flito_excepciones_vigente` lo decide, así que dos peticiones a la vez crean una sola.
 *
 * No valida que la compañía autogestione: eso es de `desbloquear`. El muro también agrega trámites de una compañía
 * encendida, aprobados antes de encenderla. Los documentos que el trámite ya tenga pasan al proveedor vigente, como al
 * encender la logística de una compañía (ADR-0039 §6.3): si no, su proveedor no los vería.
 */
export async function insertarExcepcionLogistica(
  tx: Tx, e: { tramiteId: string; idFlit: string; motivo: string }, ctx: ExcepcionCtx,
): Promise<{ id: string; creadoEn: Date } | null> {
  const [fila] = await tx.insert(flitoExcepcionesAutogestion).values({
    tramiteId: e.tramiteId, concepto: CONCEPTO_EXCEPCION.LOGISTICA, motivo: e.motivo, creadoPorId: ctx.userId,
  }).onConflictDoNothing().returning();
  if (!fila) return null;
  const D = flitoLogisticaDocumentos;
  const docs = await tx.select({ id: D.id }).from(D).where(eq(D.tramiteId, e.tramiteId));
  await pasarAlProveedorVigente(tx, docs.map((d) => d.id));
  // Logística no tiene registro propio: la excepción por sí sola abre la frontera.
  await auditEnTx(tx, ctx, e.tramiteId,
    `Desbloqueo excepcional de logistica en ${e.idFlit}: ${e.motivo} La logística se habilita por la excepción; no crea registro propio.`);
  return { id: fila.id, creadoEn: fila.createdAt };
}

/**
 * Desbloquea un concepto para un trámite concreto: crea el registro que la autogestión impidió y lo
 * marca como excepción.
 */
export async function desbloquear(
  tramiteId: string, concepto: ConceptoExcepcion, motivo: string, ctx: ExcepcionCtx,
): Promise<ExcepcionDto> {
  const razon = motivo.trim();
  if (razon.length < MOTIVO_MINIMO) {
    throw new ExcepcionError(400, `El motivo es obligatorio (mínimo ${MOTIVO_MINIMO} caracteres): queda en la auditoría del desbloqueo.`);
  }

  const f = await cargarTramite(tramiteId);
  if (f.companiaId === null) throw new ExcepcionError(400, 'El trámite no tiene compañía asociada');
  if (!autogestiona(f, concepto)) {
    // No es un error del sistema: es que no hacía falta. Decirlo evita crear una excepción inútil
    // que después nadie sabe por qué está.
    throw new ExcepcionError(400, `La compañía no autogestiona ${concepto}: FLITO ya lo gestiona y no hay nada que desbloquear.`);
  }

  const [yaHay] = await db.select({ id: flitoExcepcionesAutogestion.id })
    .from(flitoExcepcionesAutogestion)
    .where(and(
      eq(flitoExcepcionesAutogestion.tramiteId, tramiteId),
      eq(flitoExcepcionesAutogestion.concepto, concepto),
      isNull(flitoExcepcionesAutogestion.revocadoEn),
    )).limit(1);
  if (yaHay) throw new ExcepcionError(409, 'Ese concepto ya está desbloqueado para este trámite');

  return db.transaction(async (tx) => {
    await exigirTramiteVivo(tx, tramiteId); // Épica #14707: un trámite muerto no se desbloquea (409).
    if (concepto === CONCEPTO_EXCEPCION.LOGISTICA) {
      const creada = await insertarExcepcionLogistica(tx, { tramiteId, idFlit: f.idFlit, motivo: razon }, ctx);
      if (!creada) throw new ExcepcionError(409, 'Ese concepto ya está desbloqueado para este trámite');
      log.info({ tramiteId, idFlit: f.idFlit, concepto }, 'Autogestión desbloqueada excepcionalmente');
      return { id: creada.id, tramiteId, concepto, motivo: razon, creadoEn: creada.creadoEn.toISOString(), creadoPorNombre: ctx.username };
    }
    const detalleRegistro = concepto === CONCEPTO_EXCEPCION.SOAT
      ? await crearSoatExcepcional(tx, f, ctx)
      : await crearImpuestoExcepcional(tx, f, ctx);

    const [e] = await tx.insert(flitoExcepcionesAutogestion).values({
      tramiteId, concepto, motivo: razon, creadoPorId: ctx.userId,
    }).returning();

    await auditEnTx(tx, ctx, tramiteId,
      `Desbloqueo excepcional de ${concepto} en ${f.idFlit}: ${razon} ${detalleRegistro}`);
    log.info({ tramiteId, idFlit: f.idFlit, concepto }, 'Autogestión desbloqueada excepcionalmente');

    return {
      id: e.id, tramiteId, concepto, motivo: razon,
      creadoEn: e.createdAt.toISOString(), creadoPorNombre: ctx.username,
    };
  });
}

/**
 * Crea el SOAT que la autogestión impidió. Si el VIN ya tiene uno —otro trámite del mismo vehículo
 * ya se desbloqueó—, se marca el existente en vez de duplicar: el SOAT actual del VIN (RN-01, ADR-0031).
 */
async function crearSoatExcepcional(tx: Tx, f: FilaTramite, ctx: ExcepcionCtx): Promise<string> {
  // Sin VIN no hay llave con la que buscar ni con la que crear: el SOAT se ancla al vehículo.
  if (f.vin === null) throw new ExcepcionError(400, 'El trámite no tiene VIN: el SOAT se ancla al vehículo');
  // ADR-0031: el SOAT ACTUAL del VIN (abierto primero; si no, el último terminal).
  const existente = await soatActualDelVin(tx, f.vin);

  if (existente) {
    await tx.update(flitoSoat).set({ excepcionAutogestion: true, updatedAt: new Date() })
      .where(eq(flitoSoat.id, existente.id));
    if (f.soatId !== existente.id) {
      await tx.update(flitoTramites).set({ soatId: existente.id, updatedAt: new Date() })
        .where(eq(flitoTramites.id, f.tramiteId));
    }
    await auditEnTx(tx, ctx, existente.id, `SOAT existente del VIN ${f.vin} marcado como excepción.`);
    return `El VIN ya tenía SOAT (${existente.estado}): se marcó como excepción en vez de duplicarlo.`;
  }

  if (f.vin === null || f.vehiculoId === null || f.organismoCodigo === null) {
    throw new ExcepcionError(400, 'El trámite no tiene VIN, vehículo u organismo resueltos: no se puede crear el SOAT');
  }
  // HU #13947: un cliente inactivo no admite SOAT nuevos (marcar el existente, arriba, no crea nada).
  await exigirClienteOperable(tx, f.companiaId, 'SOAT');

  const [soat] = await tx.insert(flitoSoat).values({
    vin: f.vin, vehiculoId: f.vehiculoId, estado: EstadoSoat.PENDIENTE,
    companiaId: f.companiaId!, organismoCodigo: f.organismoCodigo,
    proveedorSoatId: null, proveedorSobrescrito: false, excepcionAutogestion: true,
  }).returning();
  await tx.update(flitoTramites).set({ soatId: soat.id, updatedAt: new Date() })
    .where(eq(flitoTramites.id, f.tramiteId));
  await auditEnTx(tx, ctx, soat.id, `SOAT creado por excepción para VIN ${f.vin}.`);
  return `SOAT creado en Pendiente. Al ser por VIN, cubre a todos los trámites del vehículo ${f.vin}.`;
}

/** Crea el impuesto que la autogestión impidió, en 'pendiente' (listo para enviar al gestor). */
async function crearImpuestoExcepcional(tx: Tx, f: FilaTramite, ctx: ExcepcionCtx): Promise<string> {
  const [existente] = await tx.select().from(flitoImpuestos)
    .where(eq(flitoImpuestos.tramiteId, f.tramiteId)).limit(1);

  if (existente) {
    await tx.update(flitoImpuestos).set({ excepcionAutogestion: true, updatedAt: new Date() })
      .where(eq(flitoImpuestos.id, existente.id));
    await auditEnTx(tx, ctx, existente.id, 'Impuesto existente marcado como excepción.');
    return `El trámite ya tenía impuesto (${existente.estado}): se marcó como excepción.`;
  }

  if (f.organismoCodigo === null) {
    throw new ExcepcionError(400, 'El trámite no tiene organismo resuelto: no se puede crear el impuesto');
  }

  // El impuesto es del vehículo y del año. Si otro trámite del mismo vehículo ya lo pidió o lo pagó,
  // crear otro abriría un segundo desembolso por el mismo concepto. Es el mismo criterio con el que
  // `crearSoatExcepcional` reutiliza el SOAT del VIN en vez de duplicarlo.
  if (f.vehiculoId !== null) {
    const anio = anioGravableEnCurso();
    const bloqueante = await impuestoBloqueantePorVehiculo(tx, f.vehiculoId, anio, f.tramiteId);
    if (bloqueante) {
      await auditEnTx(tx, ctx, bloqueante.id, `Alta por excepción bloqueada: el vehículo ya tiene impuesto en "${bloqueante.estado}" para ${anio} (trámite ${bloqueante.tramiteId}).`);
      return `El vehículo ya tiene su impuesto de ${anio} en estado "${bloqueante.estado}" en otro trámite: no se crea uno nuevo.`;
    }
  }

  // HU #13947: un cliente inactivo no admite impuestos nuevos.
  await exigirClienteOperable(tx, f.companiaId, 'impuestos');
  const modalidad = await modalidadVigente(f.organismoCodigo);
  const [impuesto] = await tx.insert(flitoImpuestos).values({
    tramiteId: f.tramiteId, estado: EstadoImpuesto.PENDIENTE, organismoCodigo: f.organismoCodigo,
    companiaId: f.companiaId!, modalidadAplicada: modalidad,
    valorLiquidado: f.valorImpuestoLiquidado, excepcionAutogestion: true,
  }).returning();
  await auditEnTx(tx, ctx, impuesto.id, 'Impuesto creado por excepción, en pendiente.');
  return 'Impuesto creado en Pendiente: el trámite deja de estar listo para entregar hasta que se pague.';
}

/**
 * ADR-0064 (R6): el trámite no sale de la cuenta con sus documentos ya en recogida: alguno fuera de `generado`, o esperado o
 * recogido en una OT abierta. ADR-0065 (R22): tampoco con viajes adicionales, y se mira después. Se comprueba DENTRO de la
 * transacción y con dos bloqueos que la sostienen hasta el commit:
 *   · el candado del pool, que toman «Mandar a recoger», el lote y la recepción por correo antes de mirar el pool;
 *   · la compañía `FOR NO KEY UPDATE`, que espera a quien la tiene `FOR SHARE`: quien estampa el proveedor (escaneo, extras,
 *     cierre) y quien registra un viaje. Por eso el conteo no necesita bloquear el trámite.
 * Mismo orden que el envío: candado → compañía → documentos.
 */
async function exigirQueSePuedaQuitar(tx: Tx, tramiteId: string, companiaId: number | null): Promise<void> {
  await tomarCandadoPool(tx);
  if (companiaId !== null) await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, companiaId)).for('no key update');
  const D = flitoLogisticaDocumentos;
  const docs = await tx.select({ id: D.id, estado: D.estado }).from(D).where(eq(D.tramiteId, tramiteId));
  if (docs.some((d) => d.estado !== 'generado')) throw new LogisticaEnRecogidaError();
  if ((await estadoRecogidaDe(tx, docs.map((d) => d.id))).enOt.size) throw new LogisticaEnRecogidaError();
  const [viaje] = await tx.select({ hay: sql<number>`1` }).from(flitoTramiteViajesLogistica)
    .where(eq(flitoTramiteViajesLogistica.tramiteId, tramiteId)).limit(1);
  if (viaje) throw new LogisticaConViajesError();
}

/** Deshace un desbloqueo. El registro creado se marca como no excepcional y vuelve a quedar fuera. */
export async function revocar(
  tramiteId: string, concepto: ConceptoExcepcion, motivo: string, ctx: ExcepcionCtx,
): Promise<void> {
  const razon = motivo.trim();
  if (razon.length < MOTIVO_MINIMO) {
    throw new ExcepcionError(400, `El motivo es obligatorio (mínimo ${MOTIVO_MINIMO} caracteres).`);
  }

  const [vigente] = await db.select().from(flitoExcepcionesAutogestion)
    .where(and(
      eq(flitoExcepcionesAutogestion.tramiteId, tramiteId),
      eq(flitoExcepcionesAutogestion.concepto, concepto),
      isNull(flitoExcepcionesAutogestion.revocadoEn),
    )).limit(1);
  if (!vigente) throw new ExcepcionError(404, 'Ese concepto no está desbloqueado para este trámite');

  const f = await cargarTramite(tramiteId);

  await db.transaction(async (tx) => {
    if (concepto === CONCEPTO_EXCEPCION.LOGISTICA) await exigirQueSePuedaQuitar(tx, tramiteId, f.companiaId);
    if (concepto === CONCEPTO_EXCEPCION.SOAT && f.soatId) {
      await tx.update(flitoSoat).set({ excepcionAutogestion: false, updatedAt: new Date() })
        .where(eq(flitoSoat.id, f.soatId));
    }
    if (concepto === CONCEPTO_EXCEPCION.IMPUESTO) {
      await tx.update(flitoImpuestos).set({ excepcionAutogestion: false, updatedAt: new Date() })
        .where(eq(flitoImpuestos.tramiteId, tramiteId));
    }
    // Solo si sigue viva: otra petición pudo revocarla después de leerla (el segundo clic responde 404 y no audita).
    const revocadas = await tx.update(flitoExcepcionesAutogestion).set({
      revocadoEn: new Date(), revocadoPorId: ctx.userId, revocadoMotivo: razon,
    }).where(and(eq(flitoExcepcionesAutogestion.id, vigente.id), isNull(flitoExcepcionesAutogestion.revocadoEn)))
      .returning({ id: flitoExcepcionesAutogestion.id });
    if (!revocadas.length) throw new ExcepcionError(404, 'Ese concepto no está desbloqueado para este trámite');

    await auditEnTx(tx, ctx, tramiteId, `Revocado el desbloqueo de ${concepto} en ${f.idFlit}: ${razon}`);
  });

  log.info({ tramiteId, concepto }, 'Excepción de autogestión revocada');
}

/** Excepciones vigentes de un trámite, para pintarlas en la fila. */
export async function excepcionesDe(tramiteId: string): Promise<ExcepcionDto[]> {
  const filas = await db.select({
    id: flitoExcepcionesAutogestion.id,
    tramiteId: flitoExcepcionesAutogestion.tramiteId,
    concepto: flitoExcepcionesAutogestion.concepto,
    motivo: flitoExcepcionesAutogestion.motivo,
    createdAt: flitoExcepcionesAutogestion.createdAt,
  }).from(flitoExcepcionesAutogestion)
    .where(and(
      eq(flitoExcepcionesAutogestion.tramiteId, tramiteId),
      isNull(flitoExcepcionesAutogestion.revocadoEn),
    ));

  return filas.map((f) => ({
    id: f.id, tramiteId: f.tramiteId, concepto: f.concepto as ConceptoExcepcion,
    motivo: f.motivo, creadoEn: f.createdAt.toISOString(), creadoPorNombre: null,
  }));
}
