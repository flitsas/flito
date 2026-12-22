// Comprobantes universales — Bug #15217: vuelve a intentar los pendientes que esperaban a su trámite (que apareciera, se
// aprobara o quedara uno solo que admita el pago). Decide con la lectura GUARDADA: ni OCR ni descarga del archivo.
//
//   · Quién entra: `CONDICION_REINTENTO`. Lo anterior al Bug #15217 (`auto_estado` NULL) y lo que una persona desaplicó
//     (`bloqueado`) no entran nunca.
//   · Decide con el mismo `cruzarLectura` + `decidirAutoAplicar` de la carga y aplica con el mismo `aplicar`, que vuelve a
//     comprobar todo bajo bloqueo: ahí está la garantía contra el doble pago, no en el candado del cron.
//   · Con otro recibo pendiente de la misma placa y concepto no aplica ninguno (`flito-comprobantes.otro-recibo.ts`).
//   · Solo un rechazo de negocio suma `auto_fallos` (en SOAT y derecho la bolsa se mueve y se revierte en cada uno). Un fallo
//     nuestro (almacenamiento, base, red o sin clasificar) no gasta intento; tres seguidos cortan la corrida. Una fila que solo da fallos nuestros se espacia (`SIN_CASTIGO`).
//   · Logs y auditoría: ids, conceptos y códigos. Nunca placa ni contenido leído (Habeas Data).

import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { CodigoErrorComprobante, EstadoComprobante } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { auditLogs, flitoComprobantes, users } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { TramiteNoVigenteError } from '../../shared/tramite-vigente.js';
import { BolsaError } from '../flito-bolsas/flito-bolsas.libro.js';
import { DerechoError } from '../flito-derechos/flito-derechos.service.js';
import { ImpuestoError } from '../flito-impuestos/flito-factura-venta.service.js';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { RevisionError } from '../flito-revisiones/flito-revisiones.service.js';
import { SoatError } from '../flito-soat/flito-soat-vigente.js';
import { aplicar } from './flito-comprobantes.aplicar.js';
import { decidirAutoAplicar, resumenFallo } from './flito-comprobantes.auto.js';
import { cruzarLectura } from './flito-comprobantes.cruce.js';
import { CONDICION_REINTENTO } from './flito-comprobantes.expr.js';
import type { ExtraccionDestino, LecturaSubDocumento } from './flito-comprobantes.ocr.js';
import { hayOtroRecibo, llavesDeRecibo } from './flito-comprobantes.otro-recibo.js';
import { columnasDeLectura, ComprobanteError } from './flito-comprobantes.service.js';

const log = loggerFor('flito-comprobantes-reintento');

export const LOTE_REINTENTO = 100;
/** Tope de una corrida: por debajo del candado, para que no lo pierda a mitad. */
export const PRESUPUESTO_REINTENTO_MS = 5 * 60_000;

/** Fallos nuestros seguidos que cortan la corrida: con el almacenamiento caído, cada intento movería y revertiría una bolsa. */
export const MAX_FALLOS_INTERNOS_SEGUIDOS = 3;

/** Fallos nuestros seguidos de UNA fila desde los que se intenta cada 24 h: cada intento puede dejar un archivo huérfano. */
export const FALLOS_INTERNOS_PARA_ESPACIAR = 3;

/** Solo en la consulta del cron y no en `CONDICION_REINTENTO`: la fila espaciada sigue en el reintento y la pantalla lo dice. */
const SIN_CASTIGO = sql`(${flitoComprobantes.autoFallosInternos} < ${sql.raw(String(FALLOS_INTERNOS_PARA_ESPACIAR))}
  or ${flitoComprobantes.autoEvaluadoEn} < now() - interval '24 hours')`;

/** `fallido`: rechazo de negocio, suma intento. `fallo_interno`: fallo nuestro, no suma. `omitido`: dejó de ser elegible entre la consulta y el intento (una persona o la carga se adelantó). */
export type ResultadoReintento = 'aplicado' | 'en_espera' | 'fallido' | 'fallo_interno' | 'omitido';
export type ResumenReintento = Record<ResultadoReintento, number>;

/** Solo si la fila sigue siendo del reintento; `false` = se adelantó alguien. */
async function actualizar(id: string, cambios: Partial<typeof flitoComprobantes.$inferInsert> | { autoFallos: SQL }): Promise<boolean> {
  const filas = await db.update(flitoComprobantes).set(cambios)
    .where(and(eq(flitoComprobantes.id, id), eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE), eq(flitoComprobantes.autoEstado, 'habilitado')))
    .returning({ id: flitoComprobantes.id });
  return filas.length > 0;
}

/** Constancia de lo que el sistema hizo con el comprobante; `autor` solo si una persona lo autorizó (script del acumulado). */
export async function auditarSistema(id: string, detail: string, autor: { userId: number; username: string } | null = null): Promise<void> {
  try {
    await db.insert(auditLogs).values({ userId: autor?.userId ?? null, userEmail: autor?.username ?? 'sistema', action: 'update', resource: 'flito_comprobante', resourceId: id, detail });
  } catch (e) {
    // El cambio ya está hecho: perder esta constancia no lo convierte en un intento fallido.
    log.error({ comprobanteId: id, err: (e as Error)?.name }, 'Comprobante actualizado sin su registro de auditoría');
  }
}

/**
 * ¿Lo rechazó una regla (4xx del comprobante o de su dueño)? Lo que no se reconoce es fallo nuestro. `aplicar` envuelve en un
 * 409 todo lo que lanza el dueño tras el commit, también una caída de la base: ahí decide la causa.
 */
export function esRechazoDeNegocio(e: unknown): boolean {
  if (e instanceof ComprobanteError && e.cause !== undefined) return esRechazoDeNegocio(e.cause);
  const conStatus = [ComprobanteError, SoatError, ImpuestoError, DerechoError, RevisionError, TramiteNoVigenteError].some((c) => e instanceof c);
  const status = conStatus ? (e as { status: number }).status : e instanceof BolsaError ? e.estado : null;
  return status !== null && status >= 400 && status < 500;
}

async function reintentar(id: string): Promise<ResultadoReintento> {
  // Se vuelve a leer con la condición: la lista se tomó al empezar y la corrida puede durar minutos.
  const [f] = await db.select({
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino, evidencia: flitoComprobantes.evidencia,
    tramiteId: flitoComprobantes.tramiteId, cruce: flitoComprobantes.cruce, motivoPendiente: flitoComprobantes.motivoPendiente,
    subidoPorId: flitoComprobantes.subidoPorId, subidoPorNombre: flitoComprobantes.subidoPorNombre, rol: users.role,
  }).from(flitoComprobantes).innerJoin(users, eq(users.id, flitoComprobantes.subidoPorId)).where(and(eq(flitoComprobantes.id, id), CONDICION_REINTENTO)).limit(1);
  if (!f) return 'omitido';

  const lectura: LecturaSubDocumento = {
    extraccion: f.extraccion, extraccionDestino: (f.extraccionDestino as ExtraccionDestino | null) ?? null,
    evidencia: f.evidencia ?? null, tipoDestino: null, claudeFallo: false,
  };
  const cruce = await cruzarLectura(lectura.extraccion);
  const decision = decidirAutoAplicar(lectura, cruce, umbralPara(null));
  const columnas = columnasDeLectura(lectura, cruce);
  const { tramiteId, cruce: porLlave, motivoPendiente } = columnas;
  const ahora = new Date();
  const cambia = tramiteId !== f.tramiteId || porLlave !== f.cruce;

  if ('razon' in decision) {
    const cambios = cambia || motivoPendiente !== f.motivoPendiente ? { tramiteId, cruce: porLlave, motivoPendiente, updatedAt: ahora } : {};
    return await actualizar(id, { ...cambios, autoEvaluadoEn: ahora }) ? 'en_espera' : 'omitido';
  }

  // La sugerencia va ANTES: `aplicar` exige motivo si el trámite no es el de la fila. El motivo pendiente se conserva, para
  // que la fila siga siendo elegible si el intento falla o si hay otro recibo igual.
  if (!await actualizar(id, { ...(cambia ? { tramiteId, cruce: porLlave, updatedAt: ahora } : {}), autoEvaluadoEn: ahora })) return 'omitido';
  if (await hayOtroRecibo(llavesDeRecibo(id, columnas, cruce))) return 'en_espera';
  try {
    await aplicar(id, decision.body, { userId: f.subidoPorId, username: f.subidoPorNombre, role: f.rol }, { automatico: true });
  } catch (e) {
    if (e instanceof ComprobanteError && e.codigo === CodigoErrorComprobante.YA_RESUELTO) return 'omitido';
    if (!esRechazoDeNegocio(e)) {
      log.error({ comprobanteId: id, ...resumenFallo(e instanceof ComprobanteError && e.cause !== undefined ? e.cause : e) }, 'Reintento de comprobante interrumpido por un fallo interno');
      return 'fallo_interno';
    }
    await actualizar(id, { autoFallos: sql`${flitoComprobantes.autoFallos} + 1` });
    log.warn({ comprobanteId: id, ...resumenFallo(e) }, 'Reintento de comprobante fallido');
    return 'fallido';
  }
  await auditarSistema(id, `Aplicado automáticamente por el reintento: ${decision.body.concepto}, trámite ${decision.body.tramiteId}.`);
  return 'aplicado';
}

/**
 * El contador de cada fila, al cerrar la corrida. Si se cortó, el fallo era general y no de esas filas: no se les suma.
 */
async function anotarFallosInternos(conFallo: string[], sinFallo: string[], cortada: boolean): Promise<void> {
  if (sinFallo.length > 0) await db.update(flitoComprobantes).set({ autoFallosInternos: 0 }).where(inArray(flitoComprobantes.id, sinFallo));
  if (cortada || conFallo.length === 0) return;
  await db.update(flitoComprobantes).set({ autoFallosInternos: sql`${flitoComprobantes.autoFallosInternos} + 1` })
    .where(and(inArray(flitoComprobantes.id, conFallo), eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE), eq(flitoComprobantes.autoEstado, 'habilitado')));
}

/** Una corrida: hasta 100 pendientes, primero los nunca evaluados y luego los evaluados hace más tiempo. */
export async function reintentarPendientes(): Promise<ResumenReintento> {
  const resumen: ResumenReintento = { aplicado: 0, en_espera: 0, fallido: 0, fallo_interno: 0, omitido: 0 };
  let internosSeguidos = 0;
  let cortada = false;
  const conFallo: string[] = [];
  const sinFallo: string[] = [];
  const limite = Date.now() + PRESUPUESTO_REINTENTO_MS;
  const pendientes = await db.select({ id: flitoComprobantes.id, internos: flitoComprobantes.autoFallosInternos }).from(flitoComprobantes).where(and(CONDICION_REINTENTO, SIN_CASTIGO))
    .orderBy(sql`${flitoComprobantes.autoEvaluadoEn} asc nulls first`, asc(flitoComprobantes.createdAt)).limit(LOTE_REINTENTO);
  for (const [i, { id, internos }] of pendientes.entries()) {
    if (Date.now() >= limite) break;
    let resultado: ResultadoReintento;
    try {
      resultado = await reintentar(id);
    } catch (e) {
      // Una fila que no se puede evaluar no detiene a las demás; se la marca para que no encabece la cola siempre.
      resultado = 'fallo_interno';
      log.error({ comprobanteId: id, ...resumenFallo(e) }, 'No se pudo evaluar un comprobante pendiente');
      await actualizar(id, { autoEvaluadoEn: new Date() });
    }
    resumen[resultado]++;
    if (resultado === 'fallo_interno') conFallo.push(id);
    else if (resultado !== 'omitido' && internos > 0) sinFallo.push(id);
    // Una fila en espera no toca el almacenamiento ni el dueño: no demuestra que ya respondan, así que no reinicia la cuenta.
    if (resultado === 'fallo_interno') internosSeguidos++;
    else if (resultado === 'aplicado' || resultado === 'fallido') internosSeguidos = 0;
    if (internosSeguidos >= MAX_FALLOS_INTERNOS_SEGUIDOS) {
      log.error({ seguidos: internosSeguidos, sinEvaluar: pendientes.length - i - 1 }, 'Reintento de comprobantes cortado: fallos internos seguidos');
      cortada = true;
      break;
    }
  }
  await anotarFallosInternos(conFallo, sinFallo, cortada);
  return resumen;
}
