// El enlace del asignado que no entra a la consola (Épica #15202, §9.2): nacer, reemplazarse y revocarse.
//
// RN-TCK-39 · Un enlace por ticket, como mucho. Nace con la asignación, para cualquier responsable y sin token: si llega a hacer falta
//   lo dice el permiso de la persona al enviar el correo, que es también cuando se genera el token. Aquí solo queda su SHA-256.
// RN-TCK-40 · Se revoca al reasignar, resolver, desactivar a la persona, darle permiso o a mano. Uno revocado no vuelve a servir: el que
//   haga falta después es otro. Vincular su cuenta no lo revoca: le quita el token, y el que salió deja de servir.
// RN-TCK-66 · Sirve solo mientras la dirección a la que salió siga siendo el correo de la persona. Si se lo corrigen en el directorio o le
//   vinculan una cuenta sin permiso, le llega otro por cada ticket abierto; si se lo cambian en Usuarios, hay que reenviarlo a mano.
import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { flitoTicketCorreos, flitoTicketEnlaces, flitoTickets } from '../../db/schema.js';
import type { MotivoRevocacion } from '../../db/schema/flito-tickets-correos.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { hashSecreto } from './flito-tickets.credenciales.js';

const e = flitoTicketEnlaces;

export const nuevoToken = (): string => randomBytes(32).toString('base64url');
/** Los 32 bytes de `nuevoToken`. */
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const huellaCorreo = (correo: string): string => hashSecreto(correo.toLowerCase());
/** Salió a la dirección que la persona tiene hoy (RN-TCK-66). */
export const esSuCorreo = (f: { correoHash: string | null; correo: string | null }): boolean =>
  f.correo !== null && f.correoHash === huellaCorreo(f.correo);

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

/** El que ya salió deja de servir. La fila es la misma, para que los correos en cola la encuentren y le pongan otro token. */
async function vaciar(tx: Tx, donde: SQL): Promise<void> {
  await tx.update(e).set({ tokenHash: null, correoHash: null, emitidoEn: null, venceEn: null }).where(and(donde, isNull(e.revocadoEn)));
}

export const vaciarEnlace = (tx: Tx, id: string) => vaciar(tx, eq(e.id, id));
export const vaciarEnlacesDe = (tx: Tx, asignableId: string) => vaciar(tx, eq(e.asignableId, asignableId));

/**
 * Los correos que esperan en la cola con esos enlaces salen en el próximo latido, con todos sus intentos. Devuelve de qué enlaces eran. El que
 * se está enviando no se toca. Si el despachador lo está tomando, esto espera y ya no lo cuenta; al revés, él lo salta. No hay interbloqueo: al
 * tomar una fila no bloquea ni la persona ni el ticket.
 */
export async function adelantarCorreos(tx: Tx, de: { enlaceId: string; ticketId: string }[], plantilla?: 'asignado'): Promise<Set<string>> {
  const c = flitoTicketCorreos;
  const filas = await tx.update(c).set({ intentos: 0, proximoIntentoEn: sql`now()` }).where(and(
    inArray(c.ticketId, de.map((x) => x.ticketId)), inArray(c.enlaceId, de.map((x) => x.enlaceId)),
    eq(c.estado, 'pendiente'), isNull(c.tomadoPor), plantilla && eq(c.plantilla, plantilla))).returning({ enlaceId: c.enlaceId });
  return new Set(filas.map((x) => x.enlaceId!));
}

/**
 * Un correo ya para cada ticket abierto de la persona: adelanta el que esperaba o encola «asignado». Uno que se está enviando no cuenta: pudo
 * salir a la dirección anterior. Quien llama actualizó la fila de la persona, así que ningún envío pone un token mientras tanto. No bloquea
 * los tickets: asignar bloquea primero a la persona, y sería un interbloqueo.
 */
export async function reenviarEnlacesDe(tx: Tx, asignableId: string): Promise<void> {
  const t = flitoTickets;
  const vivos = await tx.select({ enlaceId: e.id, ticketId: e.ticketId }).from(e).innerJoin(t, eq(t.id, e.ticketId))
    .where(and(eq(e.asignableId, asignableId), isNull(e.revocadoEn), eq(t.asignableId, asignableId), ne(t.estado, 'resuelto')));
  if (vivos.length === 0) return;
  const adelantados = await adelantarCorreos(tx, vivos);
  const faltan = vivos.filter((x) => !adelantados.has(x.enlaceId));
  if (faltan.length === 0) return;
  await tx.insert(flitoTicketCorreos).values(faltan.map((x) => ({
    ...x, clave: `reenvio:${randomUUID()}`, plantilla: 'asignado' as const, destinatario: 'asignado' as const, asignableId,
  })));
}

export async function enlaceVivo(tx: Tx, ticketId: string): Promise<string | null> {
  const [fila] = await tx.select({ id: e.id }).from(e).where(and(eq(e.ticketId, ticketId), isNull(e.revocadoEn)));
  return fila?.id ?? null;
}
