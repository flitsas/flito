// FLITO avisos — web push (Épica #15021, ADR-0062 (f) W1; diseño §7.5, §12 y §13.1). Configuración VAPID, suscripciones
// (alta y baja), clave pública y envío con `web-push` (VAPID + payload cifrado, RFC 8291). La cola, los reintentos y
// los disparadores viven en `flito-avisos-push.despacho.ts`.
//
// ── Reglas de negocio ────────────────────────────────────────────────────────────────────────────
//
// RN-PU1  Push APAGADO si falta alguna de las tres variables VAPID o si son inválidas: la clave pública es `null`, los
//         avisos nacen con `push_estado = 'no_aplica'` y la campana sigue igual. El arranque lo registra; nunca lo
//         tumba (`env.ts` no las valida a propósito).
// RN-PU2  Anti-SSRF: el servidor hace POST al `endpoint` que entrega el cliente, así que solo se acepta https, sin
//         usuario ni puerto propio, con host de un servicio de push: `fcm.googleapis.com`,
//         `*.push.services.mozilla.com`, `*.push.apple.com` o `*.notify.windows.com`. Si no, 400. El endpoint se
//         guarda y se compara en su forma CANÓNICA (`new URL(endpoint).href`: host en minúsculas y punycode, sin el
//         `:443`, sin tabuladores ni saltos de línea, ASCII) y el largo y el host se validan sobre ella: una fila por
//         dispositivo aunque cambie la grafía, la baja encuentra la fila guardada y un endpoint multibyte no rompe el
//         límite de 2704 bytes del btree del índice único.
// RN-PU3  Suscribir es un upsert por `endpoint`: si otro usuario se suscribe desde el mismo navegador, la fila cambia de
//         dueño (sus fallos vuelven a 0 y su último éxito se olvida). Tope de `MAX_SUSCRIPCIONES_PUSH_POR_USUARIO` por
//         usuario: al pasarlo sale la más vieja (cada aviso se envía a todas las suscripciones de su usuario).
// RN-PU4  Baja: solo las propias, con el endpoint en el body, canónico y validado como en el alta (si no es un endpoint
//         permitido, 400). La respuesta es la misma exista o no (no es un oráculo).
// RN-PU5  El endpoint y las claves son una CAPACIDAD: nunca se loguean ni se devuelven. Los logs llevan conteos, ids y
//         el código HTTP del servicio de push, nunca el error de `web-push` entero (trae el endpoint). Un fallo de BD
//         en el alta o la baja sale de la ruta como un error genérico con solo el nombre del error: el
//         `DrizzleQueryError` trae el endpoint y las claves en `params`.
// RN-PU6  Purga (cron diario de avisos), en lotes acotados: se borran las suscripciones con
//         `MAX_FALLOS_SUSCRIPCION_PUSH` o más fallos consecutivos y las de usuarios inactivos (`active = false`) o con
//         baja lógica (`deleted_at`): sin usuario vigente no hay a quién avisar. Un 404/410 del servicio de push la
//         borra en el acto (despacho).
// RN-PU7  Payload (ADR-0062 (f) W1): tipo, cantidad, alias del organismo (o `null`), ruta interna y `tag`. Nunca el
//         nombre de la compañía: con un cliente persona natural, `clients.name` es su nombre completo y saldría en la
//         pantalla bloqueada del mensajero. Con `null`, el service worker pinta un texto genérico. El `tag` es por
//         OBJETO referenciado (`logistica-<ref_id>`; sin referencia, `aviso-<id>`): dos avisos del mismo objeto se
//         reemplazan en el celular (Épica #15021: `entrega_anulada` pisa a `entrega_programada` del mismo tramo).
import { and, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { sendNotification, setVapidDetails } from 'web-push';
import {
  MAX_LARGO_ENDPOINT_PUSH, RUTA_AVISO_LOGISTICA,
  type PayloadPushAviso, type SuscripcionPushCuerpo, type TipoAvisoLogistica,
} from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoPushSuscripciones, users } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';

const S = flitoPushSuscripciones;
const log = loggerFor('flito-avisos-push');

/** RN-PU3. */
export const MAX_SUSCRIPCIONES_PUSH_POR_USUARIO = 10;
/** RN-PU6. */
export const MAX_FALLOS_SUSCRIPCION_PUSH = 5;
/** Filas por sentencia de purga de suscripciones. */
export const LOTE_PURGA_SUSCRIPCIONES = 5000;
/** Vida del mensaje en el servicio de push si el dispositivo está apagado (diseño §4.2: 12 h). */
export const TTL_PUSH_SEGUNDOS = 12 * 60 * 60;
/** Tope de socket por envío: un servicio de push lento no retiene el lote. */
export const TIMEOUT_PUSH_MS = 10_000;

/** RN-PU2. */
const HOSTS_PUSH_EXACTOS: ReadonlySet<string> = new Set(['fcm.googleapis.com']);
const SUFIJOS_HOST_PUSH: readonly string[] = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];

export class EndpointPushNoPermitidoError extends Error {
  constructor() {
    super('El endpoint de la suscripción no es de un servicio de notificaciones permitido.');
    this.name = 'EndpointPushNoPermitidoError';
  }
}

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

// ── Configuración VAPID (RN-PU1) ─────────────────────────────────────────────────────────────────────

export const VARIABLES_VAPID = ['WEB_PUSH_VAPID_PUBLIC_KEY', 'WEB_PUSH_VAPID_PRIVATE_KEY', 'WEB_PUSH_SUBJECT'] as const;

export interface EstadoConfigPush {
  encendido: boolean;
  /** Nombres (nunca valores) de las variables que faltan. */
  faltan: string[];
  /** Están las tres pero `web-push` las rechazó (formato de clave o subject). */
  invalidas: boolean;
}

let estado: EstadoConfigPush | null = null;
let clavePublica: string | null = null;

/** Resuelve la configuración una vez por proceso. La privada queda solo dentro de `web-push` (`setVapidDetails`). */
export function estadoConfigPush(): EstadoConfigPush {
  if (estado) return estado;
  const valores = {
    WEB_PUSH_VAPID_PUBLIC_KEY: env.WEB_PUSH_VAPID_PUBLIC_KEY,
    WEB_PUSH_VAPID_PRIVATE_KEY: env.WEB_PUSH_VAPID_PRIVATE_KEY,
    WEB_PUSH_SUBJECT: env.WEB_PUSH_SUBJECT,
  };
  const faltan = VARIABLES_VAPID.filter((k) => !valores[k]);
  if (faltan.length > 0) {
    estado = { encendido: false, faltan, invalidas: false };
    return estado;
  }
  try {
    setVapidDetails(String(valores.WEB_PUSH_SUBJECT), String(valores.WEB_PUSH_VAPID_PUBLIC_KEY),
      String(valores.WEB_PUSH_VAPID_PRIVATE_KEY));
    clavePublica = String(valores.WEB_PUSH_VAPID_PUBLIC_KEY);
    estado = { encendido: true, faltan: [], invalidas: false };
  } catch (e) {
    // Solo el nombre del error: su mensaje puede citar el subject.
    log.error({ err: nombreDeError(e) }, 'web push: las claves VAPID o el subject no son válidos; el push queda APAGADO');
    estado = { encendido: false, faltan: [], invalidas: true };
  }
  return estado;
}

export function pushEncendido(): boolean {
  return estadoConfigPush().encendido;
}

/** `GET /push/clave-publica`: `null` = push apagado en el ambiente. */
export function clavePublicaPush(): string | null {
  return estadoConfigPush().encendido ? clavePublica : null;
}

/** Solo para tests: vuelve a leer la configuración en la próxima llamada. */
export function reiniciarConfigPush(): void {
  estado = null;
  clavePublica = null;
}

// ── Anti-SSRF (RN-PU2) ──────────────────────────────────────────────────────────────────────────────

/**
 * RN-PU2: la forma canónica del endpoint (`URL.href`, ASCII) si es de un servicio de push permitido; si no, `null`.
 * El largo y el host se validan sobre el `href`, que es lo que se guarda y se compara.
 */
export function endpointPushCanonico(endpoint: string): string | null {
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return null;
  }
  const href = u.href;
  if (href.length > MAX_LARGO_ENDPOINT_PUSH) return null;
  // `port` es '' con el 443 implícito o explícito; cualquier otro puerto se rechaza.
  if (u.protocol !== 'https:' || u.username !== '' || u.password !== '' || u.port !== '') return null;
  const host = u.hostname.toLowerCase();
  const permitido = HOSTS_PUSH_EXACTOS.has(host)
    || SUFIJOS_HOST_PUSH.some((s) => host.length > s.length && host.endsWith(s));
  return permitido ? href : null;
}

export function endpointPushPermitido(endpoint: string): boolean {
  return endpointPushCanonico(endpoint) !== null;
}

// ── Suscripciones (RN-PU3, RN-PU4, RN-PU6) ──────────────────────────────────────────────────────────

/** Alta o cambio de dueño por `endpoint` canónico. Lanza `EndpointPushNoPermitidoError` (→ 400) fuera de la lista. */
export async function suscribirPush(usuarioId: number, c: SuscripcionPushCuerpo): Promise<void> {
  const endpoint = endpointPushCanonico(c.endpoint);
  if (endpoint === null) throw new EndpointPushNoPermitidoError();
  const plataforma = c.plataforma ?? null;
  await db.transaction(async (tx) => {
    await tx.insert(S).values({ usuarioId, endpoint, p256dh: c.keys.p256dh, auth: c.keys.auth, plataforma })
      .onConflictDoUpdate({
        target: S.endpoint,
        // En el SET, `usuario_id` sin calificar es el dueño ANTERIOR (Postgres evalúa contra la fila vieja).
        set: {
          usuarioId, p256dh: c.keys.p256dh, auth: c.keys.auth, plataforma, fallosConsecutivos: 0,
          creadaEn: sql`CASE WHEN ${S.usuarioId} = excluded.usuario_id THEN ${S.creadaEn} ELSE now() END`,
          ultimoExitoEn: sql`CASE WHEN ${S.usuarioId} = excluded.usuario_id THEN ${S.ultimoExitoEn} ELSE NULL END`,
        },
      });
    const sobrantes = tx.select({ id: S.id }).from(S).where(eq(S.usuarioId, usuarioId))
      .orderBy(desc(S.creadaEn), desc(S.id)).offset(MAX_SUSCRIPCIONES_PUSH_POR_USUARIO);
    await tx.delete(S).where(inArray(S.id, sobrantes));
  });
}

/**
 * Baja de una suscripción PROPIA por su endpoint canónico (RN-PU2, RN-PU4). Devuelve cuántas borró (0 o 1); la ruta
 * responde igual en los dos casos. Lanza `EndpointPushNoPermitidoError` (→ 400) si no es un endpoint permitido.
 */
export async function darDeBajaPush(usuarioId: number, endpoint: string): Promise<number> {
  const canonico = endpointPushCanonico(endpoint);
  if (canonico === null) throw new EndpointPushNoPermitidoError();
  const filas = await db.delete(S).where(and(eq(S.usuarioId, usuarioId), eq(S.endpoint, canonico)))
    .returning({ id: S.id });
  return filas.length;
}

export interface SuscripcionDestino {
  id: string;
  usuarioId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Las suscripciones de esos usuarios, agrupadas por usuario. */
export async function suscripcionesDeUsuarios(usuarioIds: readonly number[]): Promise<Map<number, SuscripcionDestino[]>> {
  const porUsuario = new Map<number, SuscripcionDestino[]>();
  if (usuarioIds.length === 0) return porUsuario;
  const filas = await db.select({ id: S.id, usuarioId: S.usuarioId, endpoint: S.endpoint, p256dh: S.p256dh, auth: S.auth })
    .from(S).where(inArray(S.usuarioId, [...usuarioIds])).orderBy(S.usuarioId, S.creadaEn, S.id);
  for (const f of filas) {
    const lista = porUsuario.get(f.usuarioId) ?? [];
    lista.push(f);
    porUsuario.set(f.usuarioId, lista);
  }
  return porUsuario;
}

export async function registrarExitoSuscripcion(id: string, ahora: Date): Promise<void> {
  await db.update(S).set({ ultimoExitoEn: ahora, fallosConsecutivos: 0 }).where(eq(S.id, id));
}

export async function registrarFalloSuscripcion(id: string): Promise<void> {
  // Tope en el máximo de `smallint`: una suscripción olvidada no desborda la columna.
  await db.update(S).set({ fallosConsecutivos: sql`LEAST(${S.fallosConsecutivos} + 1, 32767)` }).where(eq(S.id, id));
}

export async function borrarSuscripcion(id: string): Promise<void> {
  await db.delete(S).where(eq(S.id, id));
}

export interface ResultadoPurgaSuscripcionesPush {
  /** Con `MAX_FALLOS_SUSCRIPCION_PUSH` o más fallos consecutivos. */
  fallidas: number;
  /** De usuarios inactivos o con baja lógica. */
  usuariosInactivos: number;
}

/** RN-PU6: una corrida de la purga de suscripciones. Cada sentencia borra como mucho `lote` filas. */
export async function purgarSuscripcionesPush(o: { lote?: number } = {}): Promise<ResultadoPurgaSuscripcionesPush> {
  const lote = o.lote ?? LOTE_PURGA_SUSCRIPCIONES;
  const idsFallidas = db.select({ id: S.id }).from(S)
    .where(gte(S.fallosConsecutivos, MAX_FALLOS_SUSCRIPCION_PUSH)).limit(lote);
  const fallidas = await db.delete(S).where(inArray(S.id, idsFallidas)).returning({ id: S.id });

  const idsInactivos = db.select({ id: S.id }).from(S).innerJoin(users, eq(users.id, S.usuarioId))
    .where(or(eq(users.active, false), isNotNull(users.deletedAt))).limit(lote);
  const inactivas = await db.delete(S).where(inArray(S.id, idsInactivos)).returning({ id: S.id });

  return { fallidas: fallidas.length, usuariosInactivos: inactivas.length };
}

// ── Envío (RN-PU5) ──────────────────────────────────────────────────────────────────────────────────

export interface DatosPayloadPush {
  id: string;
  tipo: TipoAvisoLogistica;
  cantidad: number | null;
  organismoNombre: string | null;
  /** `ref_id` del aviso (uuid del objeto referenciado) o `null`. */
  refId: string | null;
}

/**
 * RN-PU7: payload de la notificación (ADR-0062 (f) W1): tipo, cantidad, alias del organismo o `null` y la ruta
 * interna, más un `tag` por objeto referenciado: `logistica-<refId>` si el aviso referencia uno, si no `aviso-<id>`.
 * Así dos avisos del mismo objeto se reemplazan en el sistema operativo (la anulación de una entrega pisa a su
 * programación) y un duplicado del «al menos una vez» se colapsa igual. Nada más: nunca el nombre de la compañía
 * (con un cliente persona natural es su nombre completo, en la pantalla bloqueada), ni placa, ni personas, ni
 * direcciones. Con `nombre: null` el service worker pinta un texto genérico.
 */
export function payloadPushAviso(a: DatosPayloadPush): PayloadPushAviso {
  return {
    tipo: a.tipo,
    cantidad: a.cantidad,
    nombre: a.organismoNombre ?? null,
    ruta: RUTA_AVISO_LOGISTICA[a.tipo],
    tag: a.refId ? `logistica-${a.refId}` : `aviso-${a.id}`,
  };
}

export type ResultadoEnvioPush =
  | { resultado: 'enviado' }
  /** 404/410: la suscripción ya no existe en el servicio de push. */
  | { resultado: 'caducada'; status: number }
  | { resultado: 'fallo'; status: number | null };

/** Un envío. Nunca lanza: el error de `web-push` (que trae el endpoint) se reduce a su código HTTP. */
export async function enviarPush(s: Pick<SuscripcionDestino, 'endpoint' | 'p256dh' | 'auth'>,
  payload: PayloadPushAviso): Promise<ResultadoEnvioPush> {
  try {
    await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload),
      { TTL: TTL_PUSH_SEGUNDOS, urgency: 'normal', timeout: TIMEOUT_PUSH_MS });
    return { resultado: 'enviado' };
  } catch (e) {
    const codigo = (e as { statusCode?: unknown } | null)?.statusCode;
    const status = typeof codigo === 'number' ? codigo : null;
    if (status === 404 || status === 410) return { resultado: 'caducada', status };
    return { resultado: 'fallo', status };
  }
}
