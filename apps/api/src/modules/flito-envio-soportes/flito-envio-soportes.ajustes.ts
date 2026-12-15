// Épica #14712 — ajustes globales del motor de envío de soportes (interruptor + remitente), editables por `admin`.
// Prioridad: si hay fila en `flito_envio_soportes_ajustes`, manda la fila (aunque la variable diga otra cosa); sin fila
// valen ENVIO_SOPORTES_CRON y SMTP_FROM. Sin fila y sin variables = apagado y sin remitente.
// Los resolutores cachean ~15 s en memoria (el cron late cada 60 s; no una consulta por correo) y se invalidan al guardar.
import { eq } from 'drizzle-orm';
import type { AjustesMotorEnvioSoportes, GuardarAjustesMotorEnvioSoportesBody } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoEnvioSoportesAjustes, users } from '../../db/schema.js';
import { fromEnvioSoportes, isValidEmail } from '../../services/email.js';

export const TTL_CACHE_AJUSTES_MS = 15_000;
export const MAX_REMITENTE = 254;

type Fila = { habilitado: boolean; remitente: string | null; actualizadoPor: number | null; actualizadoEn: Date } | null;
let cache: { fila: Fila; hasta: number } | null = null;

/** Invalida la caché (al guardar y en tests). */
export function invalidarCacheAjustesMotor(): void {
  cache = null;
}

async function filaAjustes(ahora = Date.now()): Promise<Fila> {
  if (cache && cache.hasta > ahora) return cache.fila;
  const [f] = await db.select({
    habilitado: flitoEnvioSoportesAjustes.habilitado,
    remitente: flitoEnvioSoportesAjustes.remitente,
    actualizadoPor: flitoEnvioSoportesAjustes.actualizadoPor,
    actualizadoEn: flitoEnvioSoportesAjustes.actualizadoEn,
  }).from(flitoEnvioSoportesAjustes).where(eq(flitoEnvioSoportesAjustes.id, 1)).limit(1);
  const fila = f ?? null;
  cache = { fila, hasta: ahora + TTL_CACHE_AJUSTES_MS };
  return fila;
}

const remitenteValido = (r: string | null | undefined): string | null => {
  const t = r?.trim();
  return t && t.length <= MAX_REMITENTE && isValidEmail(t) ? t : null;
};

/** ¿El cron debe encolar y drenar? Solo el cron lo respeta; el encolado manual no depende de él. */
export async function motorEnvioHabilitado(): Promise<boolean> {
  const f = await filaAjustes();
  return f ? f.habilitado : env.ENVIO_SOPORTES_CRON;
}

/** Remitente efectivo: el del registro si es válido; si no, SMTP_FROM válido; si no, `null` (el motor falla cerrado). */
export async function remitenteEnvioSoportes(): Promise<string | null> {
  const f = await filaAjustes();
  return remitenteValido(f?.remitente) ?? fromEnvioSoportes();
}

export async function leerAjustesMotor(): Promise<AjustesMotorEnvioSoportes> {
  const f = await filaAjustes();
  let actualizadoPor: string | null = null;
  if (f?.actualizadoPor != null) {
    const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, f.actualizadoPor)).limit(1);
    actualizadoPor = u?.name ?? null;
  }
  return {
    habilitado: f ? f.habilitado : env.ENVIO_SOPORTES_CRON,
    remitente: remitenteValido(f?.remitente) ?? fromEnvioSoportes(),
    // Lo guardado en la fila (lo que edita la pantalla); `remitente` es el efectivo y puede venir de SMTP_FROM.
    remitentePropio: f?.remitente ?? null,
    origen: f ? 'sistema' : 'entorno',
    actualizadoPor,
    actualizadoEn: f ? f.actualizadoEn.toISOString() : null,
  };
}

/** Upsert del singleton. El body ya viene validado por la ruta (Zod); aquí se normaliza (trim, vacío = null). */
export async function guardarAjustesMotor(body: GuardarAjustesMotorEnvioSoportesBody, userId: number): Promise<AjustesMotorEnvioSoportes> {
  const remitente = body.remitente?.trim() ? body.remitente.trim() : null;
  const valores = { habilitado: body.habilitado, remitente, actualizadoPor: userId, actualizadoEn: new Date() };
  await db.insert(flitoEnvioSoportesAjustes).values({ id: 1, ...valores })
    .onConflictDoUpdate({ target: flitoEnvioSoportesAjustes.id, set: valores });
  invalidarCacheAjustesMotor();
  return leerAjustesMotor();
}
