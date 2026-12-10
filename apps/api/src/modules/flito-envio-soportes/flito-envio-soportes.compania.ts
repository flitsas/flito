// Épica #14712 (decisión D4, solo contrato de servicio) — correos de la compañía para el envío de soportes
// (`clients.correos_envio_soportes`). Se ven en la config del envío Y en la ficha del cliente, así que su cambio entra
// al historial del cliente: el mismo `audit_logs` con `resource = 'client'` que ya usa `PATCH /api/clients/:id`.
// La ruta HTTP y la UI son del bloque 3; aquí vive la regla (validación, normalización, idempotencia e historial).
//
// PII: los correos NO van al detalle del historial (solo cuántos se agregaron y quitaron) ni a los logs.
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { auditLogs, clients } from '../../db/schema.js';
import { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';

/** Lista de correos de la compañía: ≤ 10, formato de correo, sin espacios. La ruta del bloque 3 reutiliza el esquema. */
export const correosCompaniaEnvioSoportesSchema = z.array(z.string().trim().toLowerCase().email().max(254))
  .max(LIMITES_ENVIO_SOPORTES.maxCorreosCompania);

/** Normaliza (minúsculas, sin espacios) y quita repetidos conservando el orden en que llegaron. */
export function normalizarCorreosCompania(correos: readonly string[]): string[] {
  const r = correosCompaniaEnvioSoportesSchema.safeParse([...new Set(correos.map((c) => c.trim().toLowerCase()))]);
  if (!r.success) {
    throw new FlitoEnvioSoportesError(
      `Revisa los correos de la compañía: formato de correo y máximo ${LIMITES_ENVIO_SOPORTES.maxCorreosCompania}`,
      'DATOS_INVALIDOS', 400);
  }
  return r.data;
}

/** Diferencia sin PII para el historial: cuántos se agregaron y cuántos se quitaron. */
export function detalleCambioCorreosCompania(antes: readonly string[], despues: readonly string[]): string {
  const agregados = despues.filter((c) => !antes.includes(c)).length;
  const quitados = antes.filter((c) => !despues.includes(c)).length;
  return `Correos para envío de soportes: ${antes.length} → ${despues.length} (agregados ${agregados}, quitados ${quitados})`;
}

/** Quién hizo el cambio (lo arma la ruta desde `req`, como `audit()`). */
export interface ActorCambioCorreos {
  userId: number | null;
  userEmail: string | null;
  ip: string | null;
}

/**
 * Fija los correos de la compañía y deja la entrada en el historial del cliente, en UNA transacción (`FOR UPDATE`
 * sobre el cliente: dos guardados simultáneos no pierden historial). Idempotente: la misma lista (mismo conjunto) no
 * escribe ni deja historial. 404 si la compañía no existe.
 */
export async function fijarCorreosEnvioSoportesCompania(entrada: {
  companiaId: number;
  correos: readonly string[];
  actor: ActorCambioCorreos;
}): Promise<{ correos: string[]; cambio: boolean }> {
  const correos = normalizarCorreosCompania(entrada.correos);
  return db.transaction(async (tx) => {
    const [actual] = await tx.select({ correos: clients.correosEnvioSoportes }).from(clients)
      .where(eq(clients.id, entrada.companiaId)).for('update');
    if (!actual) throw new FlitoEnvioSoportesError('Compañía no encontrada', 'no_encontrado', 404);
    const antes = actual.correos ?? [];
    const mismoConjunto = antes.length === correos.length && correos.every((c) => antes.includes(c));
    if (mismoConjunto) return { correos: antes, cambio: false };
    await tx.update(clients).set({ correosEnvioSoportes: correos }).where(eq(clients.id, entrada.companiaId));
    await tx.insert(auditLogs).values({
      userId: entrada.actor.userId,
      userEmail: entrada.actor.userEmail,
      action: 'update',
      resource: 'client',
      resourceId: String(entrada.companiaId),
      detail: detalleCambioCorreosCompania(antes, correos),
      ipAddress: entrada.actor.ip,
    });
    return { correos, cambio: true };
  });
}
