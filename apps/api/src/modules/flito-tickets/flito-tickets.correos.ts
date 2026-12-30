// La cola de correos de los tickets (Épica #15202, §3.5 y §8.5): encolar, tomar, enviar y cerrar.
//
// RN-TCK-47 · La fila guarda referencias, no la dirección ni el texto: `flito-tickets.correos.armado.ts` los resuelve al enviar.
// RN-TCK-48 · Clave única por suceso: repetir una acción no repite su correo.
// RN-TCK-49 · Se toma una fila a la vez, con `FOR UPDATE SKIP LOCKED`. Tomarla cuenta el intento y la aparta `TOMADA_MS`: si el proceso
//   muere, vuelve sola a la cola. Hasta 5 intentos, con espera creciente. La garantía es «al menos una vez»: si muere entre enviar y
//   anotarlo, ese correo puede salir dos veces. De un mismo enlace se envía un correo a la vez: si fallan dos juntos, el segundo repondría
//   el token del primero, que nadie recibió.
// RN-TCK-50 · Hasta 25 por minuto ENTRE TODOS los procesos. Exchange Online admite 30 por minuto y buzón, y rechaza el resto
//   («Exchange Online limits», Message rate limit); el margen es para los demás correos de FLITO, que salen del mismo buzón.
// RN-TCK-51 · Sin servidor de correo, sin remitente o sin `TICKETS_CORREO_DOMINIOS_PRUEBA` no se toma ninguna fila: esperan en la cola.
// RN-TCK-52 · Al log solo van ids, plantilla y códigos propios. El mensaje del servidor SMTP puede llevar la dirección.
// RN-TCK-67 · Un correo que no sale no le quita el acceso al responsable: el enlace que ya tenía sigue sirviendo, y uno vencido sigue
//   vencido y se puede renovar. Solo lo reemplaza el que salió. No cubre que el proceso muera entre guardar el token y enviar: el anterior no
//   sirve hasta el reintento, unos 10 minutos (`TOMADA_MS`); si era el quinto intento, hay que reenviarlo a mano.
import { and, asc, count, eq, gt, gte, isNotNull, isNull, lt, lte, notInArray, or, sql } from 'drizzle-orm';
import type { EditarCorreoAjustesBody, TicketCorreoAjustesDto } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoTicketAjustes, flitoTicketCorreos } from '../../db/schema.js';
import { isSmtpConfigured, sendEmail } from '../../services/email.js';
import { loggerFor } from '../../shared/logger.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { prepararCorreo } from './flito-tickets.correos.armado.js';
import { errorSinDatos } from './flito-tickets.http.js';

const log = loggerFor('flito-tickets-correos');
const c = flitoTicketCorreos;
type Correo = typeof c.$inferSelect;

export const POR_MINUTO = 25;
export const INTENTOS_MAX = 5;
const MINUTO = 60_000;
/** Mucho más de lo que tarda un envío con todos sus tiempos de espera agotados. */
const TOMADA_MS = 10 * MINUTO;
/** Tras el intento 1, 2, 3 y 4. */
const ESPERAS_MS = [MINUTO, 5 * MINUTO, 30 * MINUTO, 120 * MINUTO];
const NOMBRE_REMITENTE = 'Soporte de FLIT';

// ── Encolar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type NuevoCorreo = Pick<Correo, 'clave' | 'plantilla' | 'destinatario' | 'ticketId'>
  & Partial<Pick<Correo, 'eventoId' | 'asignableId' | 'enlaceId'>>;

export async function encolarCorreo(tx: Tx, correo: NuevoCorreo): Promise<void> {
  await tx.insert(c).values(correo).onConflictDoNothing({ target: c.clave });
}

// ── Ajustes ──────────────────────────────────────────────────────────────────────────────────────────────────────────

async function remitente(): Promise<string | null> {
  const [fila] = await db.select({ remitente: flitoTicketAjustes.remitente }).from(flitoTicketAjustes).where(eq(flitoTicketAjustes.id, 1));
  return fila?.remitente ?? null;
}

/** La dirección desde la que salen; NULL si falta configurar algo y no sale ninguno (RN-TCK-51). */
export const remitenteListo = async (): Promise<string | null> =>
  (env.TICKETS_CORREO_DOMINIOS_PRUEBA.length === 0 || !isSmtpConfigured() ? null : remitente());

export async function leerAjustesCorreo(): Promise<TicketCorreoAjustesDto> {
  const dominios = env.TICKETS_CORREO_DOMINIOS_PRUEBA;
  return {
    remitente: await remitente(),
    servidorConfigurado: isSmtpConfigured(),
    envio: dominios === '*' ? 'abierto' : dominios.length ? 'restringido' : 'apagado',
  };
}

export async function editarAjustesCorreo(b: EditarCorreoAjustesBody): Promise<TicketCorreoAjustesDto> {
  await db.update(flitoTicketAjustes).set({ remitente: b.remitente, actualizadoEn: sql`now()` }).where(eq(flitoTicketAjustes.id, 1));
  return leerAjustesCorreo();
}

// ── Tomar y cerrar ───────────────────────────────────────────────────────────────────────────────────────────────────

const pendiente = () => and(eq(c.estado, 'pendiente'), lte(c.proximoIntentoEn, sql`now()`));

/** La siguiente fila, ya apartada para `quien`; NULL si no hay o si este minuto está completo (RN-TCK-49 y 50). */
export async function tomarCorreo(quien: string): Promise<Correo | null> {
  return db.transaction(async (tx) => {
    // Sin este candado, dos procesos cuentan a la vez y entre los dos pasan del tope.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('flito_ticket_correos'))`);
    const [{ n }] = await tx.select({ n: count() }).from(c).where(gt(c.tomadoEn, new Date(Date.now() - MINUTO))) as [{ n: number }];
    if (n >= POR_MINUTO) return null;
    const enEnvio = await tx.select({ enlaceId: c.enlaceId }).from(c)
      .where(and(eq(c.estado, 'pendiente'), isNotNull(c.tomadoPor), gt(c.proximoIntentoEn, sql`now()`), isNotNull(c.enlaceId)));
    const [libre] = await tx.select().from(c).where(and(
      pendiente(), lt(c.intentos, INTENTOS_MAX), or(isNull(c.enlaceId), notInArray(c.enlaceId, enEnvio.map((x) => x.enlaceId!)))))
      .orderBy(asc(c.proximoIntentoEn), asc(c.creadoEn)).limit(1).for('update', { skipLocked: true });
    if (!libre) return null;
    const ahora = Date.now();
    const tomada = {
      intentos: libre.intentos + 1, tomadoPor: quien, tomadoEn: new Date(ahora), proximoIntentoEn: new Date(ahora + TOMADA_MS),
    };
    await tx.update(c).set(tomada).where(eq(c.id, libre.id));
    return { ...libre, ...tomada };
  });
}

/** Solo si la fila sigue siendo de este intento: otro proceso pudo tomarla al vencer el plazo. */
async function cerrar(correo: Correo, cambios: Partial<typeof c.$inferInsert>): Promise<void> {
  await db.update(c).set(cambios)
    .where(and(eq(c.id, correo.id), eq(c.estado, 'pendiente'), eq(c.tomadoPor, correo.tomadoPor!), eq(c.intentos, correo.intentos)));
}

/** Los que agotaron sus intentos sin que nadie anotara el resultado: el proceso murió en el último. */
const cerrarAbandonados = () => db.update(c).set({ estado: 'error', ultimoCodigo: 'sin_confirmar' })
  .where(and(pendiente(), gte(c.intentos, INTENTOS_MAX)));

type Resultado = 'enviado' | 'omitido' | 'fallido' | 'sin_configurar';

async function despachar(correo: Correo, desde: string): Promise<Resultado> {
  let reponer: (() => Promise<void>) | undefined;
  const fallar = async (codigo: string): Promise<Resultado> => {
    await reponer?.();
    const agotado = correo.intentos >= INTENTOS_MAX;
    log.warn({ correoId: correo.id, plantilla: correo.plantilla, intento: correo.intentos, resultado: codigo, agotado }, 'no salió un correo de tickets');
    await cerrar(correo, agotado
      ? { estado: 'error', ultimoCodigo: codigo }
      : { ultimoCodigo: codigo, tomadoPor: null, proximoIntentoEn: new Date(Date.now() + ESPERAS_MS[correo.intentos - 1]!) });
    return 'fallido';
  };
  try {
    const listo = await prepararCorreo(correo);
    if ('omitir' in listo) {
      await cerrar(correo, { estado: 'omitido', ultimoCodigo: listo.omitir });
      return 'omitido';
    }
    reponer = listo.reponer;
    const { asunto, html, text } = listo.correo;
    const r = await sendEmail({ to: listo.para, subject: asunto, html, text, from: desde, fromName: NOMBRE_REMITENTE });
    if (r.ok) {
      reponer = undefined; // Salió: aunque falle anotarlo, el enlace que vale es el que lleva.
      await cerrar(correo, { estado: 'enviado', enviadoEn: new Date(), ultimoCodigo: null, messageId: r.messageId?.slice(0, 255) });
      return 'enviado';
    }
    if (r.code === 'smtp_no_config' || r.code === 'sin_from') {
      await reponer?.();
      await cerrar(correo, { intentos: correo.intentos - 1, tomadoPor: null, proximoIntentoEn: new Date(), ultimoCodigo: r.code });
      return 'sin_configurar';
    }
    return await fallar(r.code ?? 'error_smtp');
  } catch (e) {
    log.error({ correoId: correo.id, err: errorSinDatos(e).message }, 'fallo interno al preparar un correo de tickets');
    return fallar('error_interno');
  }
}

export interface Drenaje { enviado: number; omitido: number; fallido: number }

/** Envía lo que esté vencido, hasta el tope del minuto. NULL si falta configurar algo (RN-TCK-51). */
export async function drenarCorreos(quien: string): Promise<Drenaje | null> {
  const desde = await remitenteListo();
  if (!desde) return null;
  await cerrarAbandonados();
  const total: Drenaje = { enviado: 0, omitido: 0, fallido: 0 };
  for (let correo = await tomarCorreo(quien); correo; correo = await tomarCorreo(quien)) {
    const r = await despachar(correo, desde);
    if (r === 'sin_configurar') break;
    total[r] += 1;
  }
  return total;
}
