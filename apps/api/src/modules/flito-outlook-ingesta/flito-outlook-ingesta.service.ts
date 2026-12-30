/**
 * Épica #15147 (ADR-0066, PR 1) — Conexión OAuth del buzón de Outlook y remitentes permitidos. Sin cron ni lectura de
 * correo todavía (PR 2).
 *
 * RN-OUT-1 · Una conexión por usuario (`UNIQUE usuario_id`). Conectar es un upsert: guarda SOLO el refresh token, cifrado con
 *   `OUTLOOK_ENC_KEY`; el access token se descarta tras leer el UPN del buzón.
 * RN-OUT-2 · Reconectar tras `pausada_auth` conserva el avance de lectura (`last_poll_at`, `historico_desde`) para no
 *   perder lo llegado durante la pausa. Conectar tras `desconectada`, o con OTRO buzón, empieza de nuevo: histórico de 7 días.
 * RN-OUT-3 · Desconectar BORRA el paquete cifrado y el buzón y deja `desconectada`; los remitentes se conservan (son una
 *   preferencia de la persona). Es idempotente. No se revoca nada en Entra: el refresh token queda inutilizable al
 *   perderse, y quien quiera revocarlo lo hace desde su cuenta Microsoft.
 * RN-OUT-4 · Remitentes: correo exacto o `@dominio`, en minúsculas, único por conexión sin distinguir mayúsculas; el PUT
 *   reemplaza la lista y es idempotente (solo toca la diferencia). Tope {@link REMITENTES_OUTLOOK_MAX}. Una lista VACÍA es
 *   válida y significa «todos los remitentes» (RN-OUT-8 del motor, decisión de la persona del 2026-12-21 sin DMARC).
 * RN-OUT-5 · Frecuencia ≥ 5 min (Zod y CHECK), ≤ 1440.
 * RN-OUT-6 · Ley 1581: el buzón (UPN) y los remitentes son cuasi-PII; la lista de OTROS usuarios deja registro en
 *   `pii_access_log`. Nada de esto ni ningún token entra en un log o en un mensaje de error.
 */
import type { Request } from 'express';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  HISTORICO_OUTLOOK_DIAS,
  type ConexionAdminOutlookDto, type ConexionOutlookDto, type EditarConexionOutlookBody, type ErrorCallbackOutlook,
  type EstadoConexionOutlook, type HistorialCorreoOutlookDto, type RemitenteOutlookDto,
  type RespuestaAdminConexionesOutlook, type RespuestaHistorialOutlook, type ResultadoCorreoOutlook,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoOutlookConexiones, flitoOutlookMensajesProcesados, flitoOutlookRemitentes, users } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { cifrarRefreshToken, OutlookEncKeyError } from './flito-outlook-ingesta.cifrado.js';
import {
  OutlookConexionNoEncontradaError, OutlookIntercambioError, OutlookNoConfiguradoError, OutlookStateInvalidoError,
} from './flito-outlook-ingesta.errors.js';
import { validarPatrones } from './flito-outlook-ingesta.esquemas.js';
import { atarNavegador, configOutlook, consumirState, crearBoleto, intercambiarCodigo, leerBuzonUpn } from './flito-outlook-ingesta.oauth.js';

const log = loggerFor('flito-outlook-ingesta');

type FilaConexion = typeof flitoOutlookConexiones.$inferSelect;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** DTO público: jamás lleva el paquete cifrado ni el `aad_nonce`. */
function aDto(f: FilaConexion): ConexionOutlookDto {
  return {
    id: f.id,
    estado: f.estado as EstadoConexionOutlook,
    mailbox: f.estado === 'desconectada' ? null : f.mailboxUpn,
    intervaloMinutos: f.intervaloMinutos,
    historicoDesde: iso(f.historicoDesde),
    ultimaLecturaEn: iso(f.lastPollAt),
    ultimoErrorCodigo: f.lastErrorCode,
    conectadoEn: iso(f.conectadoEn),
    actualizadoEn: f.actualizadoEn.toISOString(),
  };
}

const aRemitenteDto = (f: typeof flitoOutlookRemitentes.$inferSelect): RemitenteOutlookDto =>
  ({ id: f.id, patron: f.patron, creadoEn: f.creadoEn.toISOString() });

async function filaPropia(userId: number): Promise<FilaConexion | null> {
  const [fila] = await db.select().from(flitoOutlookConexiones).where(eq(flitoOutlookConexiones.usuarioId, userId)).limit(1);
  return fila ?? null;
}

// ── Conexión propia ─────────────────────────────────────────────────────────────────────────────────────────────────
export async function obtenerConexionPropia(userId: number): Promise<ConexionOutlookDto | null> {
  const fila = await filaPropia(userId);
  return fila ? aDto(fila) : null;
}

/** `POST /oauth/iniciar`: a dónde hacer el salto y con qué boleto. 503 si falta configuración o Redis. */
export async function iniciarConexion(userId: number): Promise<{ url: string; boleto: string }> {
  return crearBoleto(userId);
}

export type ResultadoArranque = { ok: true; urlEntra: string; nonce: string } | { ok: false; codigo: ErrorCallbackOutlook };

/** `POST /oauth/arrancar` (RN-OUT-S). Nunca lanza: es una navegación y el resultado decide a dónde redirigir. */
export async function arrancarNavegador(boleto: string | undefined): Promise<ResultadoArranque> {
  try {
    return { ok: true, ...(await atarNavegador(boleto)) };
  } catch (err) {
    if (err instanceof OutlookNoConfiguradoError) return { ok: false, codigo: 'no_configurado' };
    if (err instanceof OutlookStateInvalidoError) return { ok: false, codigo: 'state_invalido' };
    log.error({ operacion: 'oauth_arrancar', err: err instanceof Error ? err.name : 'desconocido' }, 'fallo en el salto de Outlook');
    return { ok: false, codigo: 'intercambio_fallido' };
  }
}

export type ResultadoCallback = { ok: true } | { ok: false; codigo: ErrorCallbackOutlook };

/**
 * `GET /oauth/callback`: no hay JWT; el `state` más la cookie del navegador que hizo el salto SON la autenticación y fijan
 * a qué usuario se conecta el buzón. Nunca lanza:
 * el navegador volvería a una pantalla de error del API. El resultado decide la redirección a la SPA.
 */
export async function procesarCallback(
  q: { code?: string; state?: string; error?: string }, nonce: string | undefined,
): Promise<ResultadoCallback> {
  let userId: number | null = null;
  try {
    await configOutlook();
    const dato = await consumirState(q.state, nonce);
    userId = dato.userId;
    if (q.error) return { ok: false, codigo: 'acceso_denegado' };
    if (!q.code) return { ok: false, codigo: 'intercambio_fallido' };

    const [usuario] = await db.select({ active: users.active }).from(users).where(eq(users.id, userId)).limit(1);
    if (!usuario?.active) return { ok: false, codigo: 'state_invalido' };

    const tokens = await intercambiarCodigo(q.code, dato.verificador);
    const upn = await leerBuzonUpn(tokens.accessToken);
    const paquete = cifrarRefreshToken(tokens.refreshToken, userId);
    await guardarConexion(userId, upn, paquete);
    log.info({ operacion: 'oauth_conectar', userId }, 'buzón de Outlook conectado');
    return { ok: true };
  } catch (err) {
    if (err instanceof OutlookNoConfiguradoError || err instanceof OutlookEncKeyError) return { ok: false, codigo: 'no_configurado' };
    if (err instanceof OutlookStateInvalidoError) return { ok: false, codigo: 'state_invalido' };
    if (err instanceof OutlookIntercambioError) {
      log.warn({ operacion: 'oauth_callback', userId, codigo: err.codigo, entra: err.codigoEntra }, 'intercambio con Entra/Graph fallido');
      return { ok: false, codigo: err.codigo };
    }
    // Solo el tipo de error: su mensaje podría traer valores de la consulta.
    log.error({ operacion: 'oauth_callback', userId, err: err instanceof Error ? err.name : 'desconocido' }, 'fallo inesperado en el callback de Outlook');
    return { ok: false, codigo: 'intercambio_fallido' };
  }
}

/** Upsert de la conexión del usuario (RN-OUT-1/2). */
async function guardarConexion(userId: number, upn: string, p: ReturnType<typeof cifrarRefreshToken>): Promise<void> {
  const ahora = new Date();
  const historico = new Date(ahora.getTime() - HISTORICO_OUTLOOK_DIAS * 24 * 60 * 60 * 1000);
  const t = flitoOutlookConexiones;
  const empiezaDeNuevo = sql`(${t.estado} = 'desconectada' OR ${t.mailboxUpn} IS DISTINCT FROM ${upn})`;
  await db.insert(t).values({
    usuarioId: userId, estado: 'activa', mailboxUpn: upn,
    refreshCipher: p.cipher, refreshIv: p.iv, refreshTag: p.authTag, refreshKeyVersion: p.keyVersion, aadNonce: p.aadNonce,
    historicoDesde: historico, conectadoEn: ahora, actualizadoEn: ahora,
  }).onConflictDoUpdate({
    target: t.usuarioId,
    set: {
      estado: 'activa', mailboxUpn: upn,
      refreshCipher: p.cipher, refreshIv: p.iv, refreshTag: p.authTag, refreshKeyVersion: p.keyVersion, aadNonce: p.aadNonce,
      lastErrorCode: null, conectadoEn: ahora, actualizadoEn: ahora,
      historicoDesde: sql`CASE WHEN ${empiezaDeNuevo} THEN ${historico.toISOString()}::timestamptz ELSE ${t.historicoDesde} END`,
      lastPollAt: sql`CASE WHEN ${empiezaDeNuevo} THEN NULL ELSE ${t.lastPollAt} END`,
    },
  });
}

/** `POST /desconectar` (RN-OUT-3). Idempotente: sin conexión, no hace nada. */
export async function desconectarPropia(userId: number, req: Request): Promise<void> {
  const t = flitoOutlookConexiones;
  const [fila] = await db.update(t).set({
    estado: 'desconectada', mailboxUpn: null,
    refreshCipher: null, refreshIv: null, refreshTag: null, refreshKeyVersion: null, aadNonce: null,
    lastPollAt: null, historicoDesde: null, lastErrorCode: null, conectadoEn: null, actualizadoEn: new Date(),
  }).where(eq(t.usuarioId, userId)).returning({ id: t.id });
  if (fila) await audit(req, { action: 'update', resource: 'flito_outlook_conexiones', resourceId: fila.id, detail: 'desconectar' });
}

/** `PATCH /conexion` (RN-OUT-5). 404 si el usuario nunca conectó. */
export async function editarConexionPropia(userId: number, body: EditarConexionOutlookBody, req: Request): Promise<ConexionOutlookDto> {
  const t = flitoOutlookConexiones;
  const cambios: Partial<typeof t.$inferInsert> = { actualizadoEn: new Date() };
  if (body.intervaloMinutos !== undefined) cambios.intervaloMinutos = body.intervaloMinutos;
  const [fila] = await db.update(t).set(cambios).where(eq(t.usuarioId, userId)).returning();
  if (!fila) throw new OutlookConexionNoEncontradaError();
  await audit(req, { action: 'update', resource: 'flito_outlook_conexiones', resourceId: fila.id, detail: `intervalo=${fila.intervaloMinutos}` });
  return aDto(fila);
}

// ── Remitentes ──────────────────────────────────────────────────────────────────────────────────────────────────────
async function listarRemitentes(conexionId: string): Promise<RemitenteOutlookDto[]> {
  const filas = await db.select().from(flitoOutlookRemitentes)
    .where(eq(flitoOutlookRemitentes.conexionId, conexionId))
    .orderBy(asc(flitoOutlookRemitentes.patron));
  return filas.map(aRemitenteDto);
}

export async function listarRemitentesPropios(userId: number): Promise<RemitenteOutlookDto[]> {
  const fila = await filaPropia(userId);
  return fila ? listarRemitentes(fila.id) : [];
}

/** Reemplaza la lista tocando solo la diferencia (RN-OUT-4): repetir el PUT no cambia nada. */
async function reemplazarRemitentes(conexionId: string, patrones: string[], actorId: number): Promise<RemitenteOutlookDto[]> {
  const r = flitoOutlookRemitentes;
  await db.transaction(async (tx) => {
    const existentes = await tx.select({ patron: r.patron }).from(r).where(eq(r.conexionId, conexionId));
    const actuales = new Set(existentes.map((e) => e.patron));
    const nuevos = new Set(patrones);
    const sobran = [...actuales].filter((p) => !nuevos.has(p));
    const faltan = patrones.filter((p) => !actuales.has(p));
    if (sobran.length > 0) await tx.delete(r).where(and(eq(r.conexionId, conexionId), inArray(r.patron, sobran)));
    if (faltan.length > 0) {
      await tx.insert(r).values(faltan.map((patron) => ({ conexionId, patron, creadoPorId: actorId })));
    }
  });
  return listarRemitentes(conexionId);
}

export async function guardarRemitentesPropios(userId: number, crudos: string[], req: Request): Promise<RemitenteOutlookDto[]> {
  const patrones = validarPatrones(crudos);
  const fila = await filaPropia(userId);
  if (!fila) throw new OutlookConexionNoEncontradaError();
  const lista = await reemplazarRemitentes(fila.id, patrones, userId);
  await audit(req, { action: 'update', resource: 'flito_outlook_remitentes', resourceId: fila.id, detail: `remitentes=${lista.length}` });
  return lista;
}

// ── Administración (otros usuarios) ─────────────────────────────────────────────────────────────────────────────────
/** `GET /admin/conexiones`: paginado, sin tokens; deja registro PII porque proyecta buzones y remitentes ajenos. */
export async function listarConexionesAdmin(limite: number, desde: number, req: Request): Promise<RespuestaAdminConexionesOutlook> {
  const t = flitoOutlookConexiones;
  const [{ total }] = await db.select({ total: count() }).from(t);
  const filas = await db.select({ c: t, nombre: users.name }).from(t)
    .innerJoin(users, eq(users.id, t.usuarioId))
    .orderBy(asc(users.name), asc(t.id))
    .limit(limite).offset(desde);

  const porConexion = new Map<string, RemitenteOutlookDto[]>();
  if (filas.length > 0) {
    const remitentes = await db.select().from(flitoOutlookRemitentes)
      .where(inArray(flitoOutlookRemitentes.conexionId, filas.map((f) => f.c.id)))
      .orderBy(asc(flitoOutlookRemitentes.patron));
    for (const r of remitentes) porConexion.set(r.conexionId, [...(porConexion.get(r.conexionId) ?? []), aRemitenteDto(r)]);
  }
  await logPiiAccess(req, {
    resourceTipo: 'flito_outlook_conexiones', accion: 'read', camposAccedidos: ['mailbox_upn', 'remitentes'],
    motivo: `listado de conexiones de Outlook (${filas.length})`,
  });
  const conexiones: ConexionAdminOutlookDto[] = filas.map((f) => ({
    ...aDto(f.c), usuarioId: f.c.usuarioId, usuarioNombre: f.nombre, remitentes: porConexion.get(f.c.id) ?? [],
  }));
  return { conexiones, total: Number(total), limite, desde };
}

/** `PUT /admin/conexiones/:id/remitentes`: el admin edita los remitentes de OTRA conexión. 404 si no existe. */
export async function guardarRemitentesAjenos(conexionId: string, crudos: string[], actorId: number, req: Request): Promise<RemitenteOutlookDto[]> {
  const patrones = validarPatrones(crudos);
  const [fila] = await db.select({ id: flitoOutlookConexiones.id }).from(flitoOutlookConexiones)
    .where(eq(flitoOutlookConexiones.id, conexionId)).limit(1);
  if (!fila) throw new OutlookConexionNoEncontradaError();
  const lista = await reemplazarRemitentes(conexionId, patrones, actorId);
  await logPiiAccess(req, {
    resourceTipo: 'flito_outlook_remitentes', accion: 'read', camposAccedidos: ['remitentes'], motivo: 'edición de remitentes ajenos',
  });
  await audit(req, { action: 'update', resource: 'flito_outlook_remitentes', resourceId: conexionId, detail: `remitentes=${lista.length} (admin)` });
  return lista;
}

// ── Historial propio (correos procesados) ───────────────────────────────────────────────────────────────────────────
/**
 * `GET /historial`: una fila por correo (agrupa adjuntos del mismo `graph_message_id`), paginado.
 * Proyecta remitente/asunto → `pii_access_log`. Sin conexión propia → lista vacía (no 404).
 */
export async function listarHistorialPropio(userId: number, limite: number, desde: number, req: Request): Promise<RespuestaHistorialOutlook> {
  const conexion = await filaPropia(userId);
  if (!conexion) return { items: [], total: 0, limite, desde };

  const m = flitoOutlookMensajesProcesados;
  const agrupado = db
    .select({
      mensajeId: m.graphMessageId,
      fecha: sql<Date>`min(${m.procesadoEn})`.as('fecha'),
      remitente: sql<string | null>`max(${m.correoRemitente})`.as('remitente'),
      asunto: sql<string | null>`max(${m.correoAsunto})`.as('asunto'),
      pdfs: sql<number>`count(*)::int`.as('pdfs'),
      rechazados: sql<number>`(count(*) filter (where ${m.resultado} = 'rechazado'))::int`.as('rechazados'),
      motivos: sql<unknown>`jsonb_agg(distinct ${m.motivo} order by ${m.motivo}) filter (where ${m.motivo} is not null)`.as('motivos'),
    })
    .from(m)
    .where(eq(m.conexionId, conexion.id))
    .groupBy(m.graphMessageId)
    .as('hist');

  const [{ total }] = await db.select({ total: count() }).from(agrupado);
  const filas = await db.select().from(agrupado).orderBy(desc(agrupado.fecha)).limit(limite).offset(desde);

  if (filas.length > 0) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_outlook_mensajes_procesados',
      accion: 'read',
      camposAccedidos: ['correo_remitente', 'correo_asunto'],
      motivo: `historial Outlook propio (${filas.length})`,
    });
  }

  const items = filas.map(itemHistorialOutlook);
  return { items, total: Number(total), limite, desde };
}

/** Fila agrupada por correo tal como la devuelve la consulta del historial. */
export interface FilaHistorialOutlook {
  mensajeId: string;
  fecha: Date | string;
  remitente: string | null;
  asunto: string | null;
  /** Total de adjuntos registrados del correo (cargados + rechazados). */
  pdfs: number | string;
  rechazados: number | string;
  /** `jsonb_agg` de los motivos distintos (array, o `null` sin rechazos). */
  motivos: unknown;
}

/** `cargado` si no hubo rechazos, `rechazado` si todos lo fueron, `parcial` si hay de ambos. */
export function resultadoCorreoOutlook(pdfs: number, rechazados: number): ResultadoCorreoOutlook {
  if (rechazados <= 0) return 'cargado';
  return rechazados >= pdfs ? 'rechazado' : 'parcial';
}

const motivosDe = (v: unknown): string[] => {
  const lista = typeof v === 'string' ? (JSON.parse(v) as unknown) : v;
  if (!Array.isArray(lista)) return [];
  return [...new Set(lista.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))].sort();
};

/** Fila agrupada → DTO del historial (RN-OUT-9: cargados y rechazados). */
export function itemHistorialOutlook(f: FilaHistorialOutlook): HistorialCorreoOutlookDto {
  const pdfs = Number(f.pdfs) || 0;
  const rechazados = Number(f.rechazados) || 0;
  return {
    mensajeId: f.mensajeId,
    fecha: (f.fecha instanceof Date ? f.fecha : new Date(f.fecha)).toISOString(),
    remitente: f.remitente?.trim() || '',
    asunto: f.asunto?.trim() || '',
    pdfs,
    resultado: resultadoCorreoOutlook(pdfs, rechazados),
    motivos: rechazados > 0 ? motivosDe(f.motivos) : [],
  };
}
