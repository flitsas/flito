// FLITO SOAT — interruptor y hora de la verificación diaria de vigencia RUNT (Épica #14596, bloque 6, D6).
// Diseño: `docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md`; adenda del bloque 6 de ADR-0055 y
// nota en ADR-0013. Tabla `flito_soat_vigencia_interruptor` (0335). Reemplaza a `SOAT_VIGENCIA_CRON_ENABLED`,
// que no vuelve. Réplica del interruptor del detector (`flito-adquirido-detector.interruptor.service.ts`):
// mismo contrato y mismas reglas, con su tabla, su log y sus textos de auditoría. Se replica en vez de
// generalizar el del detector para no tocar código ya probado (decisión del diseño, D6).
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-V1  Una fila (`id = 1`), sembrada APAGADA a las 00:10. Fila ausente = apagado, con un `warn` sin PII:
//        lo que este interruptor desata son consultas al RUNT por cada SOAT con comprobante, así que la
//        duda cierra. Un ERROR de base al leer no se traga: se propaga. Quien falla cerrado es el cron.
// RN-V2  Sin caché: se lee por PK en cada latido del cron (`leerConfiguracionVigencia`).
// RN-V3  Guardar (PUT) lee el valor anterior con `FOR UPDATE` y hace upsert en la misma transacción: dos
//        PUT a la vez se serializan y cada uno conoce su par anterior/nuevo para la auditoría. Guardar el
//        mismo valor también escribe (quién y cuándo) y también se audita.
// RN-V4  La HORA (`hora_corrida`, `HH:MM` en Bogotá) vive en la misma fila, acotada a 00:00–19:00 (CHECK
//        de la 0335, el mismo rango que el detector: `HORA_DETECTOR_ADQUIRIDO`).

import { eq } from 'drizzle-orm';
import type { InterruptorDetectorAdquirido } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoSoatVigenciaInterruptor, users } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-soat-vigencia-interruptor');

/** Hora sembrada (RN-V4), la que se informa si la fila no existe. */
export const HORA_VIGENCIA_POR_DEFECTO = '00:10';

const T = flitoSoatVigenciaInterruptor;
/** La única fila de la tabla (CHECK `id = 1`). */
const ID_FILA = 1;

/** `time` de PostgreSQL (`HH:MM:SS`) → `HH:MM`. */
const aHoraMinuto = (v: unknown): string => {
  const m = /^(\d{2}):(\d{2})/.exec(String(v ?? ''));
  return m ? `${m[1]}:${m[2]}` : HORA_VIGENCIA_POR_DEFECTO;
};

/**
 * Lo que el cron de la vigencia necesita en cada latido: si está encendida y a qué hora arranca
 * (RN-V1, RN-V2, RN-V4). Propaga el error de base: el cron decide fallar cerrado.
 */
export async function leerConfiguracionVigencia(): Promise<{ encendido: boolean; hora: string }> {
  const [fila] = await db.select({ encendido: T.encendido, horaCorrida: T.horaCorrida })
    .from(T).where(eq(T.id, ID_FILA)).limit(1);
  if (!fila) {
    log.warn('interruptor de la vigencia SOAT sin fila: se trata como apagado');
    return { encendido: false, hora: HORA_VIGENCIA_POR_DEFECTO };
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

/** El interruptor como lo ve la tarjeta Sincronización. Fila ausente = apagado y sin autor (RN-V1). */
export async function leerInterruptorVigencia(): Promise<InterruptorDetectorAdquirido> {
  const fila = await leerFila();
  if (!fila) {
    log.warn('interruptor de la vigencia SOAT sin fila: se informa apagado');
    return { encendido: false, hora: HORA_VIGENCIA_POR_DEFECTO, actualizadoEn: null, actualizadoPor: null };
  }
  return {
    encendido: fila.encendido,
    hora: aHoraMinuto(fila.horaCorrida),
    actualizadoEn: iso(fila.updatedAt),
    actualizadoPor: fila.autorNombre ?? null,
  };
}

/** `PUT /vigencia-soat/interruptor` (RN-V3). Devuelve el valor anterior y el interruptor ya persistido. */
export async function guardarInterruptorVigencia(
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
  return { anterior, actual: await leerInterruptorVigencia() };
}

/** `PUT /vigencia-soat/hora` (RN-V4 + RN-V3). `hora` llega validada (`HH:MM`, 00:00–19:00). */
export async function guardarHoraVigencia(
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
    return previa ? aHoraMinuto(previa.horaCorrida) : HORA_VIGENCIA_POR_DEFECTO;
  });
  return { anterior, actual: await leerInterruptorVigencia() };
}

/** Detalle de auditoría de la hora: «hh:mm → hh:mm». Sin datos de persona. */
export function detalleAuditoriaHoraVigencia(anterior: string, nueva: string): string {
  return `Hora de la verificación de vigencia SOAT: ${anterior} → ${nueva}${anterior === nueva ? ' (sin cambio)' : ''}`;
}

/** Detalle de auditoría: el par anterior → nuevo. Sin nombres ni datos de persona. */
export function detalleAuditoriaVigencia(anterior: boolean, nuevo: boolean): string {
  const txt = (v: boolean) => (v ? 'encendida' : 'apagada');
  return `Verificación de vigencia SOAT: ${txt(anterior)} → ${txt(nuevo)}${anterior === nuevo ? ' (sin cambio)' : ''}`;
}
