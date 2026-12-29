/**
 * Épica #15147 (ADR-0066 D4/D5, PR 2) — cliente de Microsoft Graph para la ingesta: `fetch` nativo, SIN SDK ni MSAL, contra dos
 * hosts FIJOS (`login.microsoftonline.com` y `graph.microsoft.com`). Ningún dato del correo decide a dónde se llama: los
 * `@odata.nextLink` solo se siguen si apuntan por https al host de Graph.
 *
 * Qué hace: refrescar el access token (con rotación del refresh token), listar la Inbox desde una fecha (paginada y con tope),
 * listar los adjuntos de un mensaje y descargar los que pueden ser un PDF. Valida lo que llega (`%PDF-`, 15 MiB) ANTES de que
 * nada llegue a `cargarLote`.
 *
 * Errores: toda falla sale como {@link GraphIngestaError} con DOS clases y un código corto, y nada más.
 *   · `AUTH_REVOCADA`: Entra/Graph dicen que la autorización ya no vale (401, `invalid_grant`, consentimiento retirado, 403).
 *     El motor pausa la conexión: no hay nada que reintentar hasta que la persona reconecte.
 *   · `TRANSITORIO`: red, timeout, 429, 5xx o cualquier respuesta que no es un veredicto sobre la autorización. Se reintenta en
 *     el próximo latido; con `Retry-After` se espera (acotado, una sola vez) y NO se pausa nada.
 * Ley 1581: ni los tokens, ni los cuerpos de Entra/Graph, ni asuntos o remitentes viajan en un error o en un log de este archivo.
 */
import { CARGA_MASIVA_MAX_BYTES_ARCHIVO, SCOPES_OUTLOOK } from '@operaciones/shared-types';
import { configOutlook } from './flito-outlook-ingesta.oauth.js';

const HOST_LOGIN = 'https://login.microsoftonline.com';
const HOST_GRAPH = 'graph.microsoft.com';
const BASE_GRAPH = `https://${HOST_GRAPH}/v1.0`;

export const TIMEOUT_LISTA_MS = 15_000;
export const TIMEOUT_DESCARGA_MS = 45_000;
/** Espera máxima atendiendo `Retry-After` (una vez); más allá, el latido siguiente reintenta. */
export const RETRY_AFTER_MAX_MS = 5_000;
export const PAGINA_MENSAJES = 50;
/** Topes por conexión y latido: una bandeja enorme se lee en varios latidos, no en uno interminable. */
export const MAX_PAGINAS_POR_TICK = 6;
export const MAX_MENSAJES_POR_TICK = 200;
/** Mismo tope que la carga manual por archivo. */
export const MAX_BYTES_ADJUNTO = CARGA_MASIVA_MAX_BYTES_ARCHIVO;

const RE_CODIGO_CORTO = /^[a-z_]{1,40}$/;
const CODIGOS_ENTRA_REVOCADA = new Set(['invalid_grant', 'interaction_required', 'consent_required', 'unauthorized_client', 'access_denied']);

export type ClaseErrorGraph = 'AUTH_REVOCADA' | 'TRANSITORIO';

export class GraphIngestaError extends Error {
  readonly clase: ClaseErrorGraph;
  /** Código corto sin PII: `invalid_grant`, `auth_revocada`, `acceso_denegado`, `http_503`, `red`, `timeout`… */
  readonly codigo: string;
  readonly retryAfterMs: number | null;
  constructor(clase: ClaseErrorGraph, codigo: string, retryAfterMs: number | null = null) {
    super(`Graph/Entra: ${clase} (${codigo})`);
    this.name = 'GraphIngestaError';
    this.clase = clase;
    this.codigo = codigo;
    this.retryAfterMs = retryAfterMs;
  }
}

const esperar = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** `Retry-After` en segundos (la forma que usan Entra y Graph), acotado; fecha HTTP o basura → `null`. */
function leerRetryAfter(r: Response): number | null {
  const v = r.headers.get('retry-after');
  if (!v || !/^\d{1,5}$/.test(v.trim())) return null;
  return Math.min(Number(v) * 1000, 60_000);
}

function claseDeFallaDeRed(e: unknown): GraphIngestaError {
  const n = e instanceof Error ? e.name : '';
  return new GraphIngestaError('TRANSITORIO', n === 'TimeoutError' || n === 'AbortError' ? 'timeout' : 'red');
}

/** `fetch` con timeout; reintenta UNA vez si 429/503 trae un `Retry-After` pequeño. Devuelve la respuesta (ok o no). */
async function pedir(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  for (let intento = 0; ; intento++) {
    let r: Response;
    try {
      r = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw claseDeFallaDeRed(e);
    }
    if ((r.status === 429 || r.status === 503) && intento === 0) {
      const ra = leerRetryAfter(r);
      if (ra !== null && ra <= RETRY_AFTER_MAX_MS) {
        await esperar(ra);
        continue;
      }
    }
    return r;
  }
}

/** El cuerpo de error de Entra, reducido a su código corto (`invalid_grant`); jamás su descripción. */
async function codigoEntraDe(r: Response): Promise<string | null> {
  try {
    const { error } = (await r.json()) as { error?: unknown };
    return typeof error === 'string' && RE_CODIGO_CORTO.test(error) ? error : null;
  } catch {
    return null;
  }
}

// ── Access token ────────────────────────────────────────────────────────────────────────────────────────────────────
export interface TokensRefrescados {
  accessToken: string;
  /** Solo si Entra ROTÓ el refresh token: el llamador debe re-cifrarlo y guardarlo. */
  refreshTokenNuevo: string | null;
}

/** `grant_type=refresh_token` con el mismo cliente y tenant de la conexión. */
export async function refrescarTokens(refreshToken: string): Promise<TokensRefrescados> {
  const cfg = await configOutlook();
  const r = await pedir(`${HOST_LOGIN}/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: SCOPES_OUTLOOK.join(' '),
    }).toString(),
  }, TIMEOUT_LISTA_MS);

  if (!r.ok) {
    const retryAfter = leerRetryAfter(r);
    const codigo = await codigoEntraDe(r);
    if (r.status >= 500 || r.status === 429) throw new GraphIngestaError('TRANSITORIO', `http_${r.status}`, retryAfter);
    // `invalid_client` (secreto vencido) es del AMBIENTE, no de la persona: no se pausa a nadie por eso.
    if (codigo && CODIGOS_ENTRA_REVOCADA.has(codigo)) throw new GraphIngestaError('AUTH_REVOCADA', codigo);
    throw new GraphIngestaError('TRANSITORIO', codigo ?? `http_${r.status}`);
  }
  let cuerpo: { access_token?: unknown; refresh_token?: unknown } = {};
  try {
    cuerpo = (await r.json()) as typeof cuerpo;
  } catch {
    throw new GraphIngestaError('TRANSITORIO', 'cuerpo_ilegible');
  }
  if (typeof cuerpo.access_token !== 'string' || !cuerpo.access_token) throw new GraphIngestaError('TRANSITORIO', 'sin_access_token');
  const nuevo = typeof cuerpo.refresh_token === 'string' && cuerpo.refresh_token && cuerpo.refresh_token !== refreshToken
    ? cuerpo.refresh_token : null;
  return { accessToken: cuerpo.access_token, refreshTokenNuevo: nuevo };
}

// ── Graph ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Una URL de Graph que ya viene lista (`@odata.nextLink`) solo se sigue si es https y del host fijo. */
export function esUrlDeGraph(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === HOST_GRAPH && u.port === '' && u.username === '' && u.password === '';
  } catch {
    return false;
  }
}

async function graphGet<T>(url: string, accessToken: string, timeoutMs: number): Promise<T> {
  if (!esUrlDeGraph(url)) throw new GraphIngestaError('TRANSITORIO', 'url_no_graph');
  const r = await pedir(url, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } }, timeoutMs);
  if (r.status === 401) throw new GraphIngestaError('AUTH_REVOCADA', 'auth_revocada');
  // 403 con un token que acaba de emitirse: el consentimiento de `Mail.Read` ya no cubre el buzón. Reconectar lo arregla.
  if (r.status === 403) throw new GraphIngestaError('AUTH_REVOCADA', 'acceso_denegado');
  if (!r.ok) throw new GraphIngestaError('TRANSITORIO', `http_${r.status}`, leerRetryAfter(r));
  try {
    return (await r.json()) as T;
  } catch {
    throw new GraphIngestaError('TRANSITORIO', 'cuerpo_ilegible');
  }
}

export interface MensajeGraph {
  id: string;
  /** Minúsculas; `null` si Graph no trae remitente. */
  remitente: string | null;
  asunto: string;
  recibidoEn: string;
  tieneAdjuntos: boolean;
}

interface MensajeCrudo {
  id?: unknown; subject?: unknown; receivedDateTime?: unknown; hasAttachments?: unknown;
  from?: { emailAddress?: { address?: unknown } } | null;
}
interface PaginaMensajes { value?: MensajeCrudo[]; '@odata.nextLink'?: unknown }

function aMensaje(m: MensajeCrudo): MensajeGraph | null {
  if (typeof m.id !== 'string' || !m.id || m.id.length > 255) return null;
  if (typeof m.receivedDateTime !== 'string' || Number.isNaN(Date.parse(m.receivedDateTime))) return null;
  const dir = m.from?.emailAddress?.address;
  return {
    id: m.id,
    remitente: typeof dir === 'string' && dir.trim() ? dir.trim().toLowerCase() : null,
    asunto: typeof m.subject === 'string' ? m.subject : '',
    recibidoEn: m.receivedDateTime,
    tieneAdjuntos: m.hasAttachments === true,
  };
}

export interface ListaMensajes {
  /** Por `receivedDateTime` ascendente. */
  mensajes: MensajeGraph[];
  /** Quedaron páginas o mensajes sin leer por los topes: el avance de la conexión debe frenarse en el último leído. */
  truncado: boolean;
}

/** Mensajes de la Inbox recibidos desde `desde`, del más viejo al más nuevo. `$select` mínimo: ni cuerpo ni destinatarios. */
export async function listarMensajes(accessToken: string, desde: Date): Promise<ListaMensajes> {
  const q = new URLSearchParams({
    $select: 'id,subject,from,receivedDateTime,hasAttachments',
    $filter: `receivedDateTime ge ${desde.toISOString()}`,
    $orderby: 'receivedDateTime asc',
    $top: String(PAGINA_MENSAJES),
  });
  let url: string | null = `${BASE_GRAPH}/me/mailFolders/inbox/messages?${q.toString()}`;
  const mensajes: MensajeGraph[] = [];
  let paginas = 0;
  let truncado = false;
  while (url) {
    if (paginas >= MAX_PAGINAS_POR_TICK) { truncado = true; break; }
    const pagina: PaginaMensajes = await graphGet<PaginaMensajes>(url, accessToken, TIMEOUT_LISTA_MS);
    paginas++;
    for (const crudo of pagina.value ?? []) {
      const m = aMensaje(crudo);
      if (m) mensajes.push(m);
    }
    const siguiente: unknown = pagina['@odata.nextLink'];
    url = typeof siguiente === 'string' && siguiente ? siguiente : null;
    if (mensajes.length >= MAX_MENSAJES_POR_TICK) {
      if (url) truncado = true;
      mensajes.length = Math.min(mensajes.length, MAX_MENSAJES_POR_TICK);
      break;
    }
  }
  return { mensajes, truncado };
}

export interface AdjuntoGraph {
  id: string;
  nombre: string;
  contentType: string;
  size: number;
  /** `@odata.type` de Graph: solo `#microsoft.graph.fileAttachment` lleva bytes descargables. */
  tipo: string;
}

interface AdjuntoCrudo { id?: unknown; name?: unknown; contentType?: unknown; size?: unknown; '@odata.type'?: unknown }

/** Metadatos de los adjuntos de un mensaje (sin bytes: `$select` los excluye). */
export async function listarAdjuntos(accessToken: string, mensajeId: string): Promise<AdjuntoGraph[]> {
  const q = new URLSearchParams({ $select: 'id,name,contentType,size' });
  const { value } = await graphGet<{ value?: AdjuntoCrudo[] }>(
    `${BASE_GRAPH}/me/messages/${encodeURIComponent(mensajeId)}/attachments?${q.toString()}`, accessToken, TIMEOUT_LISTA_MS,
  );
  const salida: AdjuntoGraph[] = [];
  for (const a of value ?? []) {
    if (typeof a.id !== 'string' || !a.id || a.id.length > 255) continue;
    salida.push({
      id: a.id,
      nombre: typeof a.name === 'string' ? a.name : '',
      contentType: typeof a.contentType === 'string' ? a.contentType.toLowerCase() : '',
      size: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      tipo: typeof a['@odata.type'] === 'string' ? a['@odata.type'] : '',
    });
  }
  return salida;
}

/**
 * ¿Puede ser un PDF? `fileAttachment` (no itemAttachment/referenceAttachment), `application/pdf` u `octet-stream`, nombre `.pdf`
 * y peso dentro del tope. La cabecera real se comprueba después, con los bytes ({@link esPdfValido}).
 */
export function esAdjuntoPdfCandidato(a: AdjuntoGraph): boolean {
  return a.tipo === '#microsoft.graph.fileAttachment'
    && (a.contentType === 'application/pdf' || a.contentType === 'application/octet-stream')
    && /\.pdf$/i.test(a.nombre)
    && a.size > 0 && a.size <= MAX_BYTES_ADJUNTO;
}

/** Cabecera real `%PDF-` y tope de peso. */
export function esPdfValido(buf: Buffer): boolean {
  return buf.length >= 5 && buf.length <= MAX_BYTES_ADJUNTO && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

/** Bytes de UN adjunto (`contentBytes`, base64). `null` si Graph no lo trae como archivo. */
export async function descargarAdjunto(accessToken: string, mensajeId: string, adjuntoId: string): Promise<Buffer | null> {
  const a = await graphGet<{ contentBytes?: unknown }>(
    `${BASE_GRAPH}/me/messages/${encodeURIComponent(mensajeId)}/attachments/${encodeURIComponent(adjuntoId)}`, accessToken, TIMEOUT_DESCARGA_MS,
  );
  if (typeof a.contentBytes !== 'string' || !a.contentBytes) return null;
  // El base64 pesa ~4/3 del binario: se descarta antes de decodificar lo que ya sobrepasa el tope.
  if (a.contentBytes.length > Math.ceil((MAX_BYTES_ADJUNTO * 4) / 3) + 8) return null;
  return Buffer.from(a.contentBytes, 'base64');
}
