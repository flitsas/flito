// FLITO adquirido — interruptor de sistema del detector nocturno de adquirido (Épica #14596, bloque 3).
// Diseño: `docs/diseno/epica-14596-b3-interruptor-detector-slim.md`; adenda de ADR-0055. Tabla
// `flito_adquirido_detector_interruptor` (0332). Reemplaza la variable `ADQUIRIDO_DETECTOR_CRON_ENABLED`.
// Calco del interruptor de sincronización (`flito-sync-interruptor.service.ts`, HU #13237), con la regla
// de la fila ausente invertida.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-I1  Una fila (`id = 1`), sembrada APAGADA. Fila ausente = apagado, con un `warn` sin PII. Va al revés
//        que sync (RN-02 de allá: ausente = encendida), y a propósito: lo que este interruptor desata son
//        consultas al RUNT por cada vehículo, así que la duda cierra.
//        Un ERROR de base al leer no se traga: se propaga. Quien falla cerrado es el cron, no el servicio.
// RN-I2  Sin caché: se lee por PK en cada disparo del cron. Una caché no se invalidaría entre procesos y
//        alargaría el «apagado» que un admin acaba de pedir.
// RN-I3  Guardar (PUT) lee el valor anterior con `FOR UPDATE` y hace upsert en la misma transacción: dos
//        PUT a la vez se serializan y cada uno conoce su par anterior/nuevo para la auditoría. Guardar el
//        mismo valor también escribe (quién y cuándo) y también se audita.
// RN-I4  La HORA de arranque (`hora_corrida`, `HH:MM` en Bogotá) vive en la misma fila, sembrada 00:10 y
//        acotada a 00:00–19:00 (CHECK de la 0332): ventana y tres reintentos caen el mismo día, con margen. Se lee
//        junto con `encendido` en cada latido (`leerConfiguracionDetector`), con la misma regla: fila
//        ausente = apagado y hora sembrada; error de base = se propaga. Guardarla sigue RN-I3.

import { eq } from 'drizzle-orm';
import type { InterruptorDetectorAdquirido } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoAdquiridoDetectorInterruptor, users } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-adquirido-detector-interruptor');

/** Hora sembrada (RN-I4), la que se informa si la fila no existe. */
export const HORA_DETECTOR_POR_DEFECTO = '00:10';

const T = flitoAdquiridoDetectorInterruptor;
/** La única fila de la tabla (CHECK `id = 1`). */
const ID_FILA = 1;

/** `time` de PostgreSQL (`HH:MM:SS`) → `HH:MM`. */
const aHoraMinuto = (v: unknown): string => {
  const m = /^(\d{2}):(\d{2})/.exec(String(v ?? ''));
  return m ? `${m[1]}:${m[2]}` : HORA_DETECTOR_POR_DEFECTO;
};

/**
 * Lo que el cron necesita en cada latido: si está encendido y a qué hora arranca (RN-I1, RN-I2, RN-I4).
 * Propaga el error de base: el cron decide fallar cerrado.
 */
export async function leerConfiguracionDetector(): Promise<{ encendido: boolean; hora: string }> {
  const [fila] = await db.select({ encendido: T.encendido, horaCorrida: T.horaCorrida })
    .from(T).where(eq(T.id, ID_FILA)).limit(1);
  if (!fila) {
    log.warn('interruptor del detector de adquirido sin fila: se trata como apagado');
    return { encendido: false, hora: HORA_DETECTOR_POR_DEFECTO };
  }
  return { encendido: fila.encendido, hora: aHoraMinuto(fila.horaCorrida) };
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Proyección explícita: valor, cuándo y el nombre visible de quién. Nada más del usuario. */
async function leerFila() {
  const [fila] = await db.select({
    encendido: T.encendido,
    horaCorrida: T.horaCorrida,
    updatedAt: T.updatedAt,
    autorNombre: users.name,
  }).from(T)
    .leftJoin(users, eq(users.id, T.updatedBy))
    .where(eq(T.id, ID_FILA));
  return fila;
}

/** El interruptor como lo ve el panel. Fila ausente = apagado y sin autor (RN-I1). */
export async function leerInterruptorDetector(): Promise<InterruptorDetectorAdquirido> {
  const fila = await leerFila();
  if (!fila) {
    log.warn('interruptor del detector de adquirido sin fila: se informa apagado');
    return { encendido: false, hora: HORA_DETECTOR_POR_DEFECTO, actualizadoEn: null, actualizadoPor: null };
  }
  return {
    encendido: fila.encendido,
    hora: aHoraMinuto(fila.horaCorrida),
    actualizadoEn: iso(fila.updatedAt),
    actualizadoPor: fila.autorNombre ?? null,
  };
}

/** `PUT /detector-adquirido/interruptor` (RN-I3). Devuelve el valor anterior y el interruptor ya persistido. */
export async function guardarInterruptorDetector(
  encendido: boolean, userId: number | null,
): Promise<{ anterior: boolean; actual: InterruptorDetectorAdquirido }> {
  const anterior = await db.transaction(async (tx) => {
    const [previa] = await tx.select({ encendido: T.encendido })
      .from(T).where(eq(T.id, ID_FILA)).for('update');
    const ahora = new Date();
    // Fila ausente (alguien la borró a mano): se recrea; el anterior es el default sembrado (apagado).
    await tx.insert(T)
      .values({ id: ID_FILA, encendido, updatedAt: ahora, updatedBy: userId })
      .onConflictDoUpdate({ target: T.id, set: { encendido, updatedAt: ahora, updatedBy: userId } });
    return previa?.encendido ?? false;
  });
  return { anterior, actual: await leerInterruptorDetector() };
}

/** `PUT /detector-adquirido/hora` (RN-I4 + RN-I3). `hora` llega validada (`HH:MM`, 00:00–19:00). */
export async function guardarHoraDetector(
  hora: string, userId: number | null,
): Promise<{ anterior: string; actual: InterruptorDetectorAdquirido }> {
  const anterior = await db.transaction(async (tx) => {
    const [previa] = await tx.select({ horaCorrida: T.horaCorrida })
      .from(T).where(eq(T.id, ID_FILA)).for('update');
    const ahora = new Date();
    // Fila ausente: se recrea apagada (default de la columna) con la hora pedida.
    await tx.insert(T)
      .values({ id: ID_FILA, horaCorrida: hora, updatedAt: ahora, updatedBy: userId })
      .onConflictDoUpdate({ target: T.id, set: { horaCorrida: hora, updatedAt: ahora, updatedBy: userId } });
    return previa ? aHoraMinuto(previa.horaCorrida) : HORA_DETECTOR_POR_DEFECTO;
  });
  return { anterior, actual: await leerInterruptorDetector() };
}

/** Detalle de auditoría de la hora: «hh:mm → hh:mm». Sin datos de persona. */
export function detalleAuditoriaHoraDetector(anterior: string, nueva: string): string {
  return `Hora del detector nocturno de adquirido: ${anterior} → ${nueva}${anterior === nueva ? ' (sin cambio)' : ''}`;
}

/** Detalle de auditoría: el par anterior → nuevo. Sin nombres ni datos de persona. */
export function detalleAuditoriaDetector(anterior: boolean, nuevo: boolean): string {
  const txt = (v: boolean) => (v ? 'encendido' : 'apagado');
  return `Detector nocturno de adquirido: ${txt(anterior)} → ${txt(nuevo)}${anterior === nuevo ? ' (sin cambio)' : ''}`;
}
