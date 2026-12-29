/**
 * Épica #15147 (ADR-0066) — Configuración GLOBAL de la ingesta de Outlook: una por instalación/ambiente, en la fila única de
 * `flito_outlook_config` (0381). Manda la pantalla: ni el id de aplicación, ni el tenant, ni el interruptor se leen del ambiente.
 *
 * RN-OUT-C1 · Aquí viven SOLO `client_id`, `tenant_id` e `ingesta_activa`. El secreto del cliente, el redirect y la llave
 *   (`OUTLOOK_CLIENT_SECRET`, `OUTLOOK_REDIRECT_URI`, `OUTLOOK_ENC_KEY`) se quedan en el ambiente: ni entran por la API ni salen
 *   en una respuesta o un log; de ellos solo se informa el booleano {@link entornoCompleto}.
 * RN-OUT-C2 · Fail cerrado: sin id/tenant en BD, o sin lo del ambiente, conectar responde 503 y el latido no toca ningún buzón.
 * RN-OUT-C3 · El interruptor se lee de BD en CADA latido: encender o apagar surte efecto en el siguiente tick, sin redeploy.
 * RN-OUT-C4 · Cambiar id o tenant NO borra conexiones: sus refresh tokens quedan emitidos para la app anterior, así que dejan
 *   de servir (Entra responde `invalid_grant`/`invalid_client`) y el latido pausa cada conexión (`pausada_auth`); sus dueños
 *   deben reconectar. Por eso `GET /config` informa cuántas conexiones con autorización existen.
 */
import type { Request } from 'express';
import { count, eq, inArray } from 'drizzle-orm';
import type { ConfigGlobalOutlookDto, EstadoEntornoOutlook, GuardarConfigOutlookBody } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoOutlookConexiones, flitoOutlookConfig } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { llaveOutlookDisponible } from './flito-outlook-ingesta.cifrado.js';

const ID_UNICO = 1;

export interface ConfigGlobalOutlook {
  clientId: string | null;
  tenantId: string | null;
  ingestaActiva: boolean;
  actualizadoEn: Date | null;
  actualizadoPorId: number | null;
}

/** La fila única; sin fila (migración sin correr o borrada a mano) equivale a «nada configurado, apagado». */
export async function leerConfigGlobal(): Promise<ConfigGlobalOutlook> {
  const [fila] = await db.select().from(flitoOutlookConfig).where(eq(flitoOutlookConfig.id, ID_UNICO)).limit(1);
  if (!fila) return { clientId: null, tenantId: null, ingestaActiva: false, actualizadoEn: null, actualizadoPorId: null };
  return {
    clientId: fila.clientId, tenantId: fila.tenantId, ingestaActiva: fila.ingestaActiva,
    actualizadoEn: fila.updatedAt, actualizadoPorId: fila.updatedBy,
  };
}

/** El kill-switch del latido: se lee de BD en cada tick. Si la lectura falla, lanza (el latido lo traduce a `fallo`). */
export async function ingestaActivaEnBd(): Promise<boolean> {
  const [fila] = await db.select({ activa: flitoOutlookConfig.ingestaActiva }).from(flitoOutlookConfig)
    .where(eq(flitoOutlookConfig.id, ID_UNICO)).limit(1);
  return fila?.activa === true;
}

/** ¿Tiene el ambiente lo que NO se edita en pantalla (secreto, redirect y llave)? Solo un booleano; nunca los valores. */
export function entornoCompleto(): boolean {
  return Boolean(env.OUTLOOK_CLIENT_SECRET) && Boolean(env.OUTLOOK_REDIRECT_URI) && llaveOutlookDisponible();
}

/** `entorno` de `GET /conexion`: sin valores, para quien solo tiene `ver`. */
export async function estadoEntorno(): Promise<EstadoEntornoOutlook> {
  const cfg = await leerConfigGlobal();
  const configurado = Boolean(cfg.clientId && cfg.tenantId);
  const completo = entornoCompleto();
  return { configurado, entornoCompleto: completo, ingestaActiva: cfg.ingestaActiva, conectable: configurado && completo };
}

async function conexionesConAutorizacion(): Promise<number> {
  const [r] = await db.select({ n: count() }).from(flitoOutlookConexiones)
    .where(inArray(flitoOutlookConexiones.estado, ['activa', 'pausada_auth']));
  return Number(r?.n ?? 0);
}

/** `GET /config`: el id y el tenant en claro, solo para quien tiene `configurar`. */
export async function obtenerConfigGlobal(): Promise<ConfigGlobalOutlookDto> {
  const cfg = await leerConfigGlobal();
  return {
    clientId: cfg.clientId, tenantId: cfg.tenantId, ingestaActiva: cfg.ingestaActiva,
    entornoCompleto: entornoCompleto(), conexionesConAutorizacion: await conexionesConAutorizacion(),
    actualizadoEn: cfg.actualizadoEn ? cfg.actualizadoEn.toISOString() : null, actualizadoPorId: cfg.actualizadoPorId,
  };
}

/**
 * `PUT /config`: reemplaza la configuración (idempotente: repetirlo deja lo mismo). Upsert de la fila única. `audit()` sin
 * valores secretos; el id de aplicación y el tenant no son secretos, pero tampoco se vuelcan en el log: solo qué cambió.
 */
export async function guardarConfigGlobal(body: GuardarConfigOutlookBody, userId: number, req: Request): Promise<ConfigGlobalOutlookDto> {
  const antes = await leerConfigGlobal();
  const t = flitoOutlookConfig;
  const valores = {
    clientId: body.clientId, tenantId: body.tenantId, ingestaActiva: body.ingestaActiva, updatedAt: new Date(), updatedBy: userId,
  };
  await db.insert(t).values({ id: ID_UNICO, ...valores }).onConflictDoUpdate({ target: t.id, set: valores });
  const cambios = [
    antes.clientId !== body.clientId ? 'client_id' : null,
    antes.tenantId !== body.tenantId ? 'tenant_id' : null,
    antes.ingestaActiva !== body.ingestaActiva ? `ingesta_activa=${body.ingestaActiva}` : null,
  ].filter((c): c is string => c !== null);
  await audit(req, {
    action: 'update', resource: 'flito_outlook_config', resourceId: String(ID_UNICO),
    detail: cambios.length > 0 ? `cambió: ${cambios.join(', ')}` : 'sin cambios',
  });
  return obtenerConfigGlobal();
}
