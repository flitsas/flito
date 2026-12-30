// El enlace del asignado que no entra a la consola (Épica #15202, §9.2): nacer, reemplazarse y revocarse.
//
// RN-TCK-39 · Un enlace por ticket, como mucho. Nace con la asignación, para cualquier responsable y sin token: si llega a hacer falta
//   lo dice el permiso de la persona al enviar el correo, que es también cuando se genera el token. Aquí solo queda su SHA-256.
// RN-TCK-40 · Se revoca al reasignar, resolver, desactivar a la persona, vincular su cuenta, darle permiso o a mano. Uno revocado no
//   vuelve a servir: el que haga falta después es otro.
import { randomBytes } from 'node:crypto';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { flitoTicketEnlaces } from '../../db/schema.js';
import type { MotivoRevocacion } from '../../db/schema/flito-tickets-correos.js';
import type { Tx } from './flito-tickets.bitacora.js';

const e = flitoTicketEnlaces;

export const nuevoToken = (): string => randomBytes(32).toString('base64url');
/** Los 32 bytes de `nuevoToken`. */
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

async function revocar(tx: Tx, donde: SQL, motivo: MotivoRevocacion): Promise<{ ticketId: string; asignableId: string }[]> {
  return tx.update(e).set({ revocadoEn: sql`now()`, motivoRevocacion: motivo })
    .where(and(donde, isNull(e.revocadoEn))).returning({ ticketId: e.ticketId, asignableId: e.asignableId });
}

export const revocarEnlaceDelTicket = (tx: Tx, ticketId: string, motivo: MotivoRevocacion) => revocar(tx, eq(e.ticketId, ticketId), motivo);
export const revocarEnlacesDe = (tx: Tx, asignableId: string, motivo: MotivoRevocacion) => revocar(tx, eq(e.asignableId, asignableId), motivo);

/** Revoca el que hubiera y deja uno nuevo, sin token. Quien llama ya cambió o bloqueó el ticket. */
export async function emitirEnlace(tx: Tx, ticketId: string, asignableId: string, motivo: MotivoRevocacion): Promise<string> {
  await revocarEnlaceDelTicket(tx, ticketId, motivo);
  const [nuevo] = await tx.insert(e).values({ ticketId, asignableId }).returning({ id: e.id });
  return nuevo!.id;
}

/** El que tenía deja de servir en todos sus tickets; si sigue sin permiso, el próximo correo le lleva uno nuevo. */
export async function reemplazarEnlacesDe(tx: Tx, asignableId: string, motivo: MotivoRevocacion): Promise<void> {
  const eran = await revocarEnlacesDe(tx, asignableId, motivo);
  if (eran.length) await tx.insert(e).values(eran);
}

export async function enlaceVivo(tx: Tx, ticketId: string): Promise<string | null> {
  const [fila] = await tx.select({ id: e.id }).from(e).where(and(eq(e.ticketId, ticketId), isNull(e.revocadoEn)));
  return fila?.id ?? null;
}
