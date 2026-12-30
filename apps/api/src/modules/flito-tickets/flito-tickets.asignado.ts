// Lo que puede hacer el asignado con su enlace, sin sesión (Épica #15202, §9.2 y §6.5).
//
// RN-TCK-56 · El token se comprueba en cada petición contra su hash, y además que el ticket siga abierto, que él siga siendo el responsable,
//   que esté activo, que su correo sea el mismo al que salió (RN-TCK-66) y que no pueda entrar ya a la consola. Todo lo que no
//   cumpla es el MISMO 404. Solo si venció por tiempo, 410.
// RN-TCK-57 · Ve una lista cerrada de campos: nunca una nota interna, un archivo del equipo o de un asignado anterior, el nombre o el contacto
//   de quien reporta, ni otro ticket.
// RN-TCK-58 · Su respuesta es un evento interno y no cambia el estado. Un archivo por respuesta.
// RN-TCK-59 · Antes de escribir se vuelve a comprobar con el ticket bloqueado: si lo reasignaron o resolvieron mientras tanto, 404.
// RN-TCK-60 · Renovar solo sirve con uno vencido por tiempo y escribe solo al correo registrado: 3 por ticket cada 24 horas, contadas con el
//   ticket bloqueado.
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gt, inArray, isNull, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  TICKET_ENLACE_RENOVACIONES_MAX, type TicketAdjuntoMime, type TicketEnlaceDto,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import {
  flitoTicketAdjuntos, flitoTicketAsignables, flitoTicketCorreos, flitoTicketEnlaces, flitoTicketEventos, flitoTicketModulos,
  flitoTicketPrioridades, flitoTickets, flitoTicketSistemas, flitoTicketTextos, users,
} from '../../db/schema.js';
import { abrirAdjunto, guardarAdjunto, type AdjuntoAbierto } from './flito-tickets.adjuntos.js';
import { avisarRespuestaDelAsignado } from './flito-tickets.avisos.js';
import { registrarEventos, type Tx } from './flito-tickets.bitacora.js';
import { encolarCorreo } from './flito-tickets.correos.js';
import { hashSecreto } from './flito-tickets.credenciales.js';
import { asignableActivo, correoAsignable, equipoDeSoporte, puedenVer } from './flito-tickets.directorio.js';
import { emitirEnlace, FORMATO_TOKEN, huellaCorreo } from './flito-tickets.enlaces.js';
import { EnlaceError, enlaceNoValido } from './flito-tickets.errors.js';

const e = flitoTicketEnlaces;
const t = flitoTickets;
const a = flitoTicketAdjuntos;
const v = flitoTicketEventos;

export interface EnlaceAbierto {
  id: string; hash: string; ticketId: string; numero: number; asignableId: string; usuarioId: number | null; venceEn: Date;
}

/** RN-TCK-56, en una sola condición. La usan la primera comprobación y la que se repite con el ticket bloqueado. */
const sirve = (hash: string): SQL => and(
  eq(e.tokenHash, hash), isNull(e.revocadoEn), eq(t.asignableId, e.asignableId), inArray(t.estado, ['nuevo', 'en_gestion', 'en_espera']))!;
/** La otra parte: salió a la dirección que la persona tiene hoy (RN-TCK-66). */
const DIRECCION = { correoHash: e.correoHash, correo: correoAsignable };
const esSuCorreo = (f: { correoHash: string | null; correo: string | null }): boolean => f.correo !== null && f.correoHash === huellaCorreo(f.correo);

async function leer(token: string): Promise<EnlaceAbierto> {
  if (!FORMATO_TOKEN.test(token)) throw enlaceNoValido();
  const hash = hashSecreto(token);
  const [f] = await db.select({
    id: e.id, ticketId: e.ticketId, numero: t.numero, asignableId: e.asignableId, usuarioId: flitoTicketAsignables.usuarioId, venceEn: e.venceEn,
    activo: asignableActivo, ...DIRECCION,
  }).from(e).innerJoin(t, eq(t.id, e.ticketId)).innerJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, e.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId)).where(sirve(hash));
  if (!f?.activo || !esSuCorreo(f)) throw enlaceNoValido();
  if (f.usuarioId !== null && (await puedenVer()).has(f.usuarioId)) {
    // Ya entra con su usuario. Se revoca para que no reviva si un día le quitan el permiso; el nuevo nace sin token.
    await db.transaction(async (tx) => {
      const [actual] = await tx.select({ id: t.id }).from(t).where(eq(t.id, f.ticketId)).for('no key update');
      if (actual && await sigueSirviendo(tx, hash)) await emitirEnlace(tx, f.ticketId, f.asignableId, 'con_acceso');
    });
    throw enlaceNoValido();
  }
  return { id: f.id, hash, ticketId: f.ticketId, numero: f.numero, asignableId: f.asignableId, usuarioId: f.usuarioId, venceEn: f.venceEn! };
}

const vencido = (x: EnlaceAbierto) => x.venceEn.getTime() <= Date.now();

export async function abrirEnlace(token: string): Promise<EnlaceAbierto> {
  const x = await leer(token);
  if (vencido(x)) throw new EnlaceError(410, 'enlace_vencido', 'Este enlace venció. Pida uno nuevo: llega al mismo correo.');
  return x;
}

async function sigueSirviendo(tx: Tx, hash: string): Promise<boolean> {
  const [f] = await tx.select(DIRECCION).from(e).innerJoin(t, eq(t.id, e.ticketId))
    .innerJoin(flitoTicketAsignables, eq(flitoTicketAsignables.id, e.asignableId))
    .leftJoin(users, eq(users.id, flitoTicketAsignables.usuarioId)).where(sirve(hash));
  return f !== undefined && esSuCorreo(f);
}

/** RN-TCK-59. Reasignar y resolver actualizan el ticket: con él bloqueado, ocurren antes o después, no en medio. */
async function bloquearYComprobar(tx: Tx, x: EnlaceAbierto): Promise<void> {
  await tx.select({ id: t.id }).from(t).where(eq(t.id, x.ticketId)).for('no key update');
  if (!await sigueSirviendo(tx, x.hash)) throw enlaceNoValido();
}

// ── Ver ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Los de quien reporta y los que él mismo envió (RN-TCK-57). */
const archivosQueVe = (x: EnlaceAbierto): SQL =>
  or(inArray(a.origen, ['api', 'flito', 'cliente']), and(eq(a.visibilidad, 'asignado'), eq(a.asignableId, x.asignableId)))!;

export async function consultarEnlace(x: EnlaceAbierto): Promise<TicketEnlaceDto> {
  const sub = alias(flitoTicketModulos, 'submodulo');
  const [f] = await db.select({
    numero: t.numero, titulo: t.titulo, detalle: t.detalle, estado: t.estado, prioridad: flitoTicketPrioridades.nombre,
    sistema: flitoTicketSistemas.nombre, modulo: flitoTicketModulos.nombre, submodulo: sub.nombre, creadoEn: t.creadoEn,
  }).from(t).innerJoin(flitoTicketSistemas, eq(flitoTicketSistemas.id, t.sistemaId))
    .innerJoin(flitoTicketPrioridades, eq(flitoTicketPrioridades.codigo, t.prioridad))
    .leftJoin(flitoTicketModulos, eq(flitoTicketModulos.id, t.moduloId)).leftJoin(sub, eq(sub.id, t.submoduloId))
    .where(eq(t.id, x.ticketId));
  // La última asignación es la suya: si no, el enlace ya no serviría.
  const [instruccion] = await db.select({ texto: flitoTicketTextos.cuerpo }).from(v)
    .leftJoin(flitoTicketTextos, eq(flitoTicketTextos.id, v.textoId))
    .where(and(eq(v.ticketId, x.ticketId), eq(v.tipo, 'asignacion'), eq(v.valorNuevo, x.asignableId))).orderBy(desc(v.orden)).limit(1);
  const respuestas = await db.select({ id: v.id, visibilidad: v.visibilidad, texto: flitoTicketTextos.cuerpo, creadoEn: v.creadoEn }).from(v)
    .innerJoin(flitoTicketTextos, eq(flitoTicketTextos.id, v.textoId))
    .where(and(eq(v.ticketId, x.ticketId), or(
      and(eq(v.visibilidad, 'publica'), inArray(v.tipo, ['respuesta_publica', 'resuelto'])),
      and(eq(v.tipo, 'nota_interna'), eq(v.actorAsignableId, x.asignableId))))).orderBy(asc(v.orden));
  const adjuntos = await db.select({ id: a.id, nombre: a.nombre, mime: a.mime, bytes: a.bytes, origen: a.origen, creadoEn: a.creadoEn }).from(a)
    .where(and(eq(a.ticketId, x.ticketId), isNull(a.retiradoEn), archivosQueVe(x))).orderBy(asc(a.creadoEn), asc(a.id));
  await db.update(e).set({ ultimoUsoEn: new Date() }).where(eq(e.id, x.id));
  return {
    numero: f!.numero, titulo: f!.titulo, detalle: f!.detalle, estado: f!.estado, prioridad: f!.prioridad, sistema: f!.sistema,
    modulo: f!.modulo, submodulo: f!.submodulo, creadoEn: f!.creadoEn.toISOString(),
    instruccion: instruccion?.texto ?? null,
    adjuntos: adjuntos.map(({ origen, ...x2 }) => ({
      ...x2, mime: x2.mime as TicketAdjuntoMime, de: origen === 'asignado' ? 'usted' as const : 'quien_reporta' as const, creadoEn: x2.creadoEn.toISOString(),
    })),
    respuestas: respuestas.map((r) => ({
      id: r.id, de: r.visibilidad === 'publica' ? 'equipo' as const : 'usted' as const, texto: r.texto, creadoEn: r.creadoEn.toISOString(),
    })),
    venceEn: x.venceEn.toISOString(),
  };
}

export const descargarConEnlace = (x: EnlaceAbierto, adjuntoId: string): Promise<AdjuntoAbierto> =>
  abrirAdjunto(x.ticketId, adjuntoId, archivosQueVe(x));

// ── Responder ────────────────────────────────────────────────────────────────────────────────────────────────────────

const actorDe = (x: EnlaceAbierto) => ({ tipo: 'asignable' as const, asignableId: x.asignableId });

export async function responderConEnlace(x: EnlaceAbierto, mensaje: string): Promise<{ respuestaId: string }> {
  const equipo = await equipoDeSoporte();
  return db.transaction(async (tx) => {
    await bloquearYComprobar(tx, x);
    const [nota] = await registrarEventos(tx, x.ticketId, actorDe(x), [{ tipo: 'nota_interna', texto: mensaje }]);
    await avisarRespuestaDelAsignado(tx, { ticketId: x.ticketId, eventoId: nota!.id, usuarioId: x.usuarioId, equipo });
    return { respuestaId: nota!.id };
  });
}

/** Los eventos no cambian: basta comprobarla una vez, antes de leer el archivo. */
export async function exigirRespuestaPropia(x: EnlaceAbierto, respuestaId: string): Promise<void> {
  const [f] = await db.select({ id: v.id }).from(v)
    .where(and(eq(v.id, respuestaId), eq(v.ticketId, x.ticketId), eq(v.tipo, 'nota_interna'), eq(v.actorAsignableId, x.asignableId)));
  if (!f) throw enlaceNoValido();
}

export const adjuntarConEnlace = async (x: EnlaceAbierto, respuestaId: string, archivo: Express.Multer.File): Promise<{ repetido: boolean }> => {
  const { repetido } = await guardarAdjunto({ id: x.ticketId, numero: x.numero }, archivo, {
    origen: 'asignado',
    actor: actorDe(x),
    fila: { visibilidad: 'asignado', asignableId: x.asignableId, eventoId: respuestaId },
    comprobar: async (tx, sha256) => {
      if (!await sigueSirviendo(tx, x.hash)) throw enlaceNoValido();
      const [otro] = await tx.select({ sha256: a.sha256 }).from(a).where(and(eq(a.ticketId, x.ticketId), eq(a.eventoId, respuestaId)));
      if (otro && otro.sha256 !== sha256) throw new EnlaceError(409, 'respuesta_con_archivo', 'Esa respuesta ya tiene su archivo. Escriba otra para enviar uno más.');
    },
  });
  return { repetido };
};

// ── Renovar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const DIA_MS = 86_400_000;

export async function renovarEnlace(token: string): Promise<void> {
  const x = await leer(token);
  if (!vencido(x)) throw new EnlaceError(409, 'enlace_vigente', 'Este enlace todavía sirve.');
  await db.transaction(async (tx) => {
    await bloquearYComprobar(tx, x);
    const c = flitoTicketCorreos;
    const [{ n }] = await tx.select({ n: count() }).from(c)
      .where(and(eq(c.ticketId, x.ticketId), eq(c.plantilla, 'renovacion'), gt(c.creadoEn, new Date(Date.now() - DIA_MS)))) as [{ n: number }];
    if (n >= TICKET_ENLACE_RENOVACIONES_MAX) {
      throw new EnlaceError(429, 'renovaciones_agotadas', 'Ya pidió varios enlaces hoy. Revise su correo o intente mañana.');
    }
    await encolarCorreo(tx, {
      clave: `renovacion:${randomUUID()}`, plantilla: 'renovacion', destinatario: 'asignado', ticketId: x.ticketId, asignableId: x.asignableId, enlaceId: x.id,
    });
  });
}
