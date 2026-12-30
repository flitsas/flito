// Los sistemas que pueden crear tickets y sus credenciales (Épica #15202, §6.1). Solo el Administrador.
//
// RN-TCK-23 · El secreto se entrega una vez, al emitirlo. Se guardan su SHA-256 y los últimos cuatro caracteres. Tiene 32 bytes
//   aleatorios: un hash rápido basta, no hay nada que adivinar.
// RN-TCK-24 · Máximo dos vigentes por sistema: rotar es emitir la segunda, cambiarla en el producto y revocar la primera. Se cuentan
//   con la fila del sistema bloqueada. Las vencidas no cuentan.
// RN-TCK-25 · El prefijo lleva el ambiente. Sin `DEPLOY_ENVIRONMENT` no se emite: no se sabría de dónde es una clave filtrada.
// RN-TCK-26 · Revocar un sistema (inactivarlo) o una credencial tiene efecto en la petición siguiente: no hay caché.
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, count, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  TICKET_CREDENCIALES_VIGENTES_MAX,
  type CrearSistemaTicketBody, type EditarSistemaTicketBody, type EmitirCredencialTicketBody, type TicketAlcance,
  type TicketCredencialDto, type TicketCredencialEmitidaDto, type TicketSistemaAccesoDto,
} from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoTicketCredenciales, flitoTicketSistemaDestinos, flitoTicketSistemas } from '../../db/schema.js';
import type { Tx } from './flito-tickets.bitacora.js';
import { SISTEMA_FLITO } from './flito-tickets.catalogos.js';
import { TicketConflictoError, TicketNoEncontradoError, TicketReferenciaError } from './flito-tickets.errors.js';

const VIGENCIA_MESES = 12;

const s = flitoTicketSistemas;
const c = flitoTicketCredenciales;
type Credencial = typeof c.$inferSelect;

export const hashSecreto = (secreto: string): string => createHash('sha256').update(secreto).digest('hex');

/** La única definición de «vigente», para mostrarla y para autenticar. */
export function estadoCredencial(x: Pick<Credencial, 'revocadaEn' | 'venceEn'>, ahora = new Date()): TicketCredencialDto['estado'] {
  if (x.revocadaEn !== null) return 'revocada';
  return x.venceEn > ahora ? 'vigente' : 'vencida';
}

/** Lista blanca: el hash no sale. */
const aDto = (x: Credencial): TicketCredencialDto => ({
  id: x.id,
  sistemaId: x.sistemaId,
  etiqueta: x.etiqueta,
  pista: x.pista,
  alcances: x.alcances as TicketAlcance[],
  estado: estadoCredencial(x),
  creadaEn: x.creadaEn.toISOString(),
  venceEn: x.venceEn.toISOString(),
  revocadaEn: x.revocadaEn?.toISOString() ?? null,
  ultimoUsoEn: x.ultimoUsoEn?.toISOString() ?? null,
});

// ── Sistemas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function listarSistemas(id?: string): Promise<TicketSistemaAccesoDto[]> {
  const sistemas = await db.select().from(s).where(id ? eq(s.id, id) : undefined).orderBy(asc(s.nombre));
  const ids = sistemas.map((x) => x.id);
  if (ids.length === 0) return [];
  const destinos = await db.select().from(flitoTicketSistemaDestinos).where(inArray(flitoTicketSistemaDestinos.canalId, ids));
  const credenciales = await db.select().from(c).where(inArray(c.sistemaId, ids)).orderBy(desc(c.creadaEn));
  return sistemas.map((x) => ({
    id: x.id, codigo: x.codigo, nombre: x.nombre, esCanal: x.esCanal, activo: x.activo, limitePorMinuto: x.limitePorMinuto,
    destinoIds: destinos.filter((d) => d.canalId === x.id).map((d) => d.sistemaId),
    credenciales: credenciales.filter((k) => k.sistemaId === x.id).map(aDto),
  }));
}

/** Reemplaza la lista autorizada de un canal. Con la fila del canal bloqueada por quien llama. */
async function fijarDestinos(tx: Tx, canalId: string, destinoIds: string[]): Promise<void> {
  if (destinoIds.length) {
    const validos = await tx.select({ id: s.id }).from(s).where(and(inArray(s.id, destinoIds), eq(s.esCanal, false)));
    if (validos.length !== destinoIds.length) {
      throw new TicketReferenciaError('destinoIds', 'Un canal solo puede reportar fallas de sistemas que existan y no sean canales.');
    }
  }
  await tx.delete(flitoTicketSistemaDestinos).where(eq(flitoTicketSistemaDestinos.canalId, canalId));
  if (destinoIds.length) await tx.insert(flitoTicketSistemaDestinos).values(destinoIds.map((sistemaId) => ({ canalId, sistemaId })));
}

const SOLO_CANALES = 'Solo un canal lleva sistemas autorizados.';

export async function crearSistema({ destinoIds, ...datos }: CrearSistemaTicketBody): Promise<TicketSistemaAccesoDto> {
  if (destinoIds?.length && !datos.esCanal) throw new TicketReferenciaError('destinoIds', SOLO_CANALES);
  const id = await db.transaction(async (tx) => {
    const [fila] = await tx.insert(s).values(datos).onConflictDoNothing().returning({ id: s.id });
    if (!fila) throw new TicketConflictoError('duplicado', 'Ya existe un sistema con ese código.');
    if (destinoIds?.length) await fijarDestinos(tx, fila.id, destinoIds);
    return fila.id;
  });
  return (await listarSistemas(id))[0]!;
}

export async function editarSistema(id: string, { destinoIds, ...cambios }: EditarSistemaTicketBody): Promise<TicketSistemaAccesoDto> {
  await db.transaction(async (tx) => {
    const sistema = await bloquearSistema(tx, id);
    if (sistema.codigo === SISTEMA_FLITO && cambios.activo === false) {
      throw new TicketConflictoError('en_uso', 'FLITO no se puede suspender: es el origen de los tickets de la consola.');
    }
    if (destinoIds !== undefined) {
      if (!sistema.esCanal) throw new TicketReferenciaError('destinoIds', SOLO_CANALES);
      await fijarDestinos(tx, id, destinoIds);
    }
    if (Object.values(cambios).some((v) => v !== undefined)) await tx.update(s).set(cambios).where(eq(s.id, id));
  });
  return (await listarSistemas(id))[0]!;
}

/** Primero en el orden de bloqueo del módulo (sistema → módulo → submódulo → ticket). NO KEY: no frena a quien crea tickets. */
async function bloquearSistema(tx: Tx, id: string): Promise<typeof s.$inferSelect> {
  const [sistema] = await tx.select().from(s).where(eq(s.id, id)).for('no key update');
  if (!sistema) throw new TicketNoEncontradoError('El sistema no existe.');
  return sistema;
}

// ── Credenciales ─────────────────────────────────────────────────────────────────────────────────────────────────────

export async function emitirCredencial(sistemaId: string, b: EmitirCredencialTicketBody, usuarioId: number): Promise<TicketCredencialEmitidaDto> {
  if (!env.DEPLOY_ENVIRONMENT) {
    throw new TicketConflictoError('ambiente_sin_configurar', 'Este ambiente no tiene DEPLOY_ENVIRONMENT. Configúrelo antes de emitir claves.');
  }
  const secreto = `flk_${env.DEPLOY_ENVIRONMENT.toLowerCase()}_${randomBytes(32).toString('base64url')}`;
  const venceEn = b.venceEn ? new Date(b.venceEn) : new Date();
  if (!b.venceEn) venceEn.setMonth(venceEn.getMonth() + VIGENCIA_MESES);

  const credencial = await db.transaction(async (tx) => {
    const sistema = await bloquearSistema(tx, sistemaId);
    if (sistema.codigo === SISTEMA_FLITO) throw new TicketConflictoError('en_uso', 'FLITO crea sus tickets con la sesión de cada persona: no usa claves.');
    if (!sistema.activo) throw new TicketConflictoError('sistema_inactivo', 'El sistema está suspendido. Actívelo antes de emitir una clave.');
    const [{ n }] = await tx.select({ n: count() }).from(c)
      .where(and(eq(c.sistemaId, sistemaId), isNull(c.revocadaEn), gt(c.venceEn, sql`now()`))) as [{ n: number }];
    if (n >= TICKET_CREDENCIALES_VIGENTES_MAX) {
      throw new TicketConflictoError('limite_credenciales', 'Ese sistema ya tiene dos claves vigentes. Revoque una antes de crear otra.');
    }
    const [fila] = await tx.insert(c).values({
      sistemaId, etiqueta: b.etiqueta, alcances: b.alcances, venceEn, creadaPorId: usuarioId,
      secretoHash: hashSecreto(secreto), pista: secreto.slice(-4),
    }).returning();
    return fila!;
  });
  return { credencial: aDto(credencial), secreto };
}

/** Emite la siguiente con la misma etiqueta y los mismos alcances. La anterior sigue sirviendo hasta que se revoque. */
export async function rotarCredencial(id: string, b: { venceEn?: string }, usuarioId: number): Promise<TicketCredencialEmitidaDto> {
  const [actual] = await db.select().from(c).where(eq(c.id, id));
  if (!actual) throw new TicketNoEncontradoError('La clave no existe.');
  return emitirCredencial(actual.sistemaId, { etiqueta: actual.etiqueta, alcances: actual.alcances as TicketAlcance[], venceEn: b.venceEn }, usuarioId);
}

/** Revocar dos veces deja la primera fecha y el primer responsable. */
export async function revocarCredencial(id: string, usuarioId: number): Promise<TicketCredencialDto> {
  await db.update(c).set({ revocadaEn: sql`now()`, revocadaPorId: usuarioId }).where(and(eq(c.id, id), isNull(c.revocadaEn)));
  const [fila] = await db.select().from(c).where(eq(c.id, id));
  if (!fila) throw new TicketNoEncontradoError('La clave no existe.');
  return aDto(fila);
}
