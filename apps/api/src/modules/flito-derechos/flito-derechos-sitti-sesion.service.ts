/**
 * Renovación de sesión OneDrive SITTI desde UI (Épica #15156, ADR-0067).
 *
 * El API orquesta el sidecar `flito-sitti-session` (ClusterIP): inicia/cancela jobs,
 * emite tickets HMAC de corta vida y proxea noVNC. **No** lanza Chromium aquí.
 *
 * Mensajes públicos: genéricos (sin FedAuth, storage_state, paths ni nombres SITTI_*).
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Request, Response } from 'express';
import { corsOrigins, env } from '../../config/env.js';
import { withLock } from '../../shared/utils/lock.js';
import { loggerFor } from '../../shared/logger.js';
import { MSG_SITTI_SIN_PERMISO, sittiChildrenUrl } from '../../services/sittiDrive.js';

const log = loggerFor('sitti-sesion');

export const LOCK_SITTI_SESSION = 'sitti-session-capture';
export const LOCK_TTL_MS = 60_000;
export const TICKET_TTL_SEC = 15 * 60;
export const TICKET_COOKIE = 'sitti_novnc_ticket';
export const NOVNC_PATH = '/api/flito/derechos/drive/sesion/vnc';
/**
 * `src` de la iframe: el visor de noVNC (el paquete de Ubuntu no trae `index.html`). `path` es el
 * WebSocket bajo el mismo prefijo, para que viaje la cookie del ticket (`Path=NOVNC_PATH`).
 */
export const NOVNC_VISOR =
  `${NOVNC_PATH}/vnc.html?autoconnect=1&resize=scale&path=${NOVNC_PATH.slice(1)}/websockify`;

const MSG_SIDECAR = 'No se pudo iniciar la renovación de acceso. Avise a operaciones.';
const MSG_BUSY = 'Ya hay una renovación de acceso en curso. Espere o cancele la actual.';
const MSG_CONFIG = 'La renovación de acceso no está disponible. Avise a operaciones.';
const MSG_TICKET = 'Acceso a la ventana de renovación no válido o expirado.';
const MSG_NO_ACCESS =
  'La cuenta con la que inició sesión no tiene permiso sobre la carpeta de recibos. Cierre esta ventana y vuelva a «Renovar acceso» con una cuenta autorizada.';

export type SesionStatus =
  | 'idle'
  | 'starting'
  | 'awaiting_login'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export class SittiSesionError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = 'SittiSesionError';
  }
}

type ActiveJob = {
  jobId: string;
  userId: number;
  expiresAt: Date;
  ticket: string;
};

let active: ActiveJob | null = null;

/** WebSockets abiertos: el display es compartido, así que se cortan al cancelar o abrir otro job. */
const visores = new Set<Duplex>();

function cerrarVisores() {
  for (const s of visores) s.destroy();
  visores.clear();
}

/** Solo tests: limpia el job en memoria. */
export function _resetSittiSesionStateForTests() {
  active = null;
}

function requireSessionConfig() {
  const base = env.SITTI_SESSION_URL?.replace(/\/$/, '');
  const token = env.SITTI_SESSION_INTERNAL_TOKEN;
  const ticketSecret = env.SITTI_SESSION_TICKET_SECRET;
  const siteUrl = env.SITTI_BASE_SITE_URL?.replace(/\/$/, '');
  const storageStatePath = env.SITTI_STORAGE_STATE_PATH;
  if (!base || !token || !ticketSecret || !siteUrl || !storageStatePath) {
    throw new SittiSesionError(MSG_CONFIG, 503, 'SittiSesionConfigError');
  }
  const loginUrl = resolveLoginUrl(siteUrl);
  // Sin drive o carpeta no hay qué verificar: el sidecar se queda con host y cookies.
  const verifyUrl = env.SITTI_DRIVE_ID && env.SITTI_FLIT_FOLDER_ITEM_ID
    ? sittiChildrenUrl(siteUrl, env.SITTI_DRIVE_ID, env.SITTI_FLIT_FOLDER_ITEM_ID, 1)
    : undefined;
  return { base, token, ticketSecret, loginUrl, verifyUrl, storageStatePath };
}

/** Las cookies capturadas se envían al host de la base: el login tiene que ser en ese mismo. */
function resolveLoginUrl(siteUrl: string): string {
  const override = env.SITTI_LOGIN_URL;
  if (!override) return siteUrl;
  let ok = false;
  try {
    const u = new URL(override);
    ok = u.protocol === 'https:' && u.host === new URL(siteUrl).host;
  } catch { /* URL mal formada */ }
  if (!ok) {
    log.warn('SITTI_LOGIN_URL descartada: debe ser https y del mismo host que SITTI_BASE_SITE_URL');
    throw new SittiSesionError(MSG_CONFIG, 503, 'SittiSesionConfigError');
  }
  return override;
}

type TicketClaims = { jobId: string; sub: number; exp: number; nonce: string };

export function mintTicket(claims: TicketClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyTicket(token: string, secret: string): TicketClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TicketClaims;
    if (!claims.jobId || !claims.sub || !claims.exp || !claims.nonce) return null;
    if (claims.exp * 1000 < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

async function sidecarFetch(
  base: string,
  token: string,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const url = `${base}${path}`;
  let res: globalThis.Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    log.warn({ err: e instanceof Error ? e.message : 'fetch', path }, 'sidecar inalcanzable');
    throw new SittiSesionError(MSG_SIDECAR, 503, 'SittiSidecarDown');
  }
  let body: Record<string, unknown>;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { status: res.status, body };
}

function mapSidecarStatus(raw: unknown): SesionStatus {
  const s = typeof raw === 'string' ? raw : '';
  if (
    s === 'idle' || s === 'starting' || s === 'awaiting_login'
    || s === 'succeeded' || s === 'failed' || s === 'cancelled'
  ) {
    return s;
  }
  return 'failed';
}

function publicMessageForStatus(status: SesionStatus): string | undefined {
  switch (status) {
    case 'starting':
      return 'Preparando la ventana de acceso…';
    case 'awaiting_login':
      return 'Inicie sesión en la ventana. Si le pide mantener la sesión, elija Sí.';
    case 'succeeded':
      return 'Acceso renovado. Puede cerrar la ventana y volver a listar.';
    case 'failed':
      return 'No se pudo renovar el acceso. Intente de nuevo o avise a operaciones.';
    case 'cancelled':
      return 'Renovación cancelada.';
    default:
      return undefined;
  }
}

export async function iniciarSesion(userId: number): Promise<{
  jobId: string;
  status: SesionStatus;
  novncPath: string;
  expiresAt: string;
  ticket: string;
  cookieHeader: string;
}> {
  const cfg = requireSessionConfig();

  const locked = await withLock(LOCK_SITTI_SESSION, LOCK_TTL_MS, async () => {
    if (active && active.expiresAt.getTime() > Date.now()) {
      const st = await peekActiveStatus(cfg);
      if (st === 'starting' || st === 'awaiting_login') {
        throw new SittiSesionError(MSG_BUSY, 409, 'SittiSesionBusy');
      }
    }

    const { status, body } = await sidecarFetch(cfg.base, cfg.token, '/v1/jobs', {
      method: 'POST',
      body: JSON.stringify({
        loginUrl: cfg.loginUrl,
        verifyUrl: cfg.verifyUrl,
        storageStatePath: cfg.storageStatePath,
        timeoutSec: TICKET_TTL_SEC,
      }),
    });

    if (status === 409) {
      throw new SittiSesionError(MSG_BUSY, 409, 'SittiSesionBusy');
    }
    if (status < 200 || status >= 300 || typeof body.jobId !== 'string') {
      log.warn({ status, code: body.code }, 'sidecar rechazó iniciar job');
      throw new SittiSesionError(MSG_SIDECAR, 503, 'SittiSidecarDown');
    }

    const jobId = body.jobId;
    const exp = Math.floor(Date.now() / 1000) + TICKET_TTL_SEC;
    const ticket = mintTicket(
      { jobId, sub: userId, exp, nonce: randomBytes(8).toString('hex') },
      cfg.ticketSecret,
    );
    const expiresAt = new Date(exp * 1000);
    cerrarVisores();
    active = { jobId, userId, expiresAt, ticket };

    const cookieHeader = [
      `${TICKET_COOKIE}=${ticket}`,
      'HttpOnly',
      'Secure',
      'SameSite=Strict',
      `Path=${NOVNC_PATH}`,
      `Max-Age=${TICKET_TTL_SEC}`,
    ].join('; ');

    return {
      jobId,
      status: mapSidecarStatus(body.status) || 'starting',
      novncPath: NOVNC_VISOR,
      expiresAt: expiresAt.toISOString(),
      ticket,
      cookieHeader,
    };
  });

  if (locked === null) {
    throw new SittiSesionError(MSG_BUSY, 409, 'SittiSesionBusy');
  }
  return locked;
}

async function peekActiveStatus(cfg: ReturnType<typeof requireSessionConfig>): Promise<SesionStatus | 'idle'> {
  if (!active) return 'idle';
  try {
    const { status, body } = await sidecarFetch(cfg.base, cfg.token, `/v1/jobs/${active.jobId}`);
    if (status === 404) return 'idle';
    if (status >= 200 && status < 300) return mapSidecarStatus(body.status);
  } catch {
    /* sidecar caído: tratar como idle para no bloquear para siempre */
  }
  return 'idle';
}

export async function estadoSesion(): Promise<{
  status: SesionStatus;
  jobId?: string;
  message?: string;
}> {
  try {
    requireSessionConfig();
  } catch {
    return { status: 'idle', message: MSG_CONFIG };
  }
  const cfg = requireSessionConfig();
  const job = active;
  if (!job) {
    return { status: 'idle' };
  }
  if (job.expiresAt.getTime() < Date.now()) {
    active = null;
    return { status: 'idle' };
  }
  try {
    const { status, body } = await sidecarFetch(cfg.base, cfg.token, `/v1/jobs/${job.jobId}`);
    if (status === 404) {
      active = null;
      return { status: 'idle' };
    }
    if (status < 200 || status >= 300) {
      return {
        status: 'failed',
        jobId: job.jobId,
        message: publicMessageForStatus('failed'),
      };
    }
    const st = mapSidecarStatus(body.status);
    // El `jobId` se conserva tras terminar para que la UI pueda refrescar.
    return {
      status: st,
      jobId: job.jobId,
      message: st === 'failed' && body.errorCode === 'NO_ACCESS'
        ? MSG_NO_ACCESS
        : publicMessageForStatus(st),
    };
  } catch (e) {
    if (e instanceof SittiSesionError) {
      return { status: 'failed', jobId: job.jobId, message: e.message };
    }
    return { status: 'failed', jobId: job.jobId, message: publicMessageForStatus('failed') };
  }
}

export async function cancelarSesion(jobId?: string): Promise<{ status: 'cancelled' }> {
  const cfg = requireSessionConfig();
  // Sin job en memoria (API reiniciada) el sidecar puede seguir ocupado: `current` es su job en curso.
  const id = jobId || active?.jobId || 'current';
  const { status } = await sidecarFetch(cfg.base, cfg.token, `/v1/jobs/${id}/cancel`, {
    method: 'POST',
    body: '{}',
  });
  if (status === 404) {
    throw new SittiSesionError('No hay renovación en curso', 404, 'SittiSesionNotFound');
  }
  if (status < 200 || status >= 300) {
    throw new SittiSesionError(MSG_SIDECAR, 503, 'SittiSidecarDown');
  }
  if (id === 'current' || active?.jobId === id) {
    active = null;
    cerrarVisores();
  }
  return { status: 'cancelled' };
}

/** Extrae ticket de cookie HttpOnly o query `ticket` (fallback documentado). */
export function ticketFromRequest(req: Request): string | null {
  const q = typeof req.query.ticket === 'string' ? req.query.ticket : null;
  if (q) return q;
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === TICKET_COOKIE) return rest.join('=') || null;
  }
  return null;
}

export function assertTicketForVnc(req: Request): TicketClaims {
  const cfg = requireSessionConfig();
  const token = ticketFromRequest(req);
  if (!token) {
    throw new SittiSesionError(MSG_TICKET, 401, 'SittiTicketMissing');
  }
  const claims = verifyTicket(token, cfg.ticketSecret);
  if (!claims) {
    throw new SittiSesionError(MSG_TICKET, 401, 'SittiTicketInvalid');
  }
  // Sin job activo el ticket no vale: tras cancelar (o reiniciar la API) la firma sola no abre nada.
  if (!active || active.jobId !== claims.jobId || active.expiresAt.getTime() < Date.now()) {
    throw new SittiSesionError(MSG_TICKET, 401, 'SittiTicketStale');
  }
  return claims;
}

/**
 * Proxy HTTP hacia el noVNC del sidecar.
 * La ruta pública es `/drive/sesion/vnc` y `/drive/sesion/vnc/*`. No pasa por `authMiddleware`
 * (una iframe no manda Bearer): quien autoriza es el ticket de `assertTicketForVnc`.
 */
export function proxyNovncHttp(req: Request, res: Response): void {
  const cfg = requireSessionConfig();
  assertTicketForVnc(req);

  const splat = typeof (req.params as Record<string, string>)[0] === 'string'
    ? (req.params as Record<string, string>)[0]
    : '';
  const fromUrl = (req.url || '').replace(/^.*\/sesion\/vnc\/?/, '').split('?')[0] || '';
  const suffix = (splat || fromUrl).replace(/^\/+/, '');
  const qs = (req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
  const targetPath = (`/novnc/${suffix}`).replace(/\/{2,}/g, '/');
  const target = new URL(targetPath + qs, cfg.base);
  // `new URL` resuelve `..` (también codificado): nada fuera de los estáticos del visor.
  if (!target.pathname.startsWith('/novnc/')) {
    res.status(404).json({ error: MSG_TICKET });
    return;
  }

  const lib = target.protocol === 'https:' ? https : http;
  const headers: Record<string, string | string[] | undefined> = { ...req.headers };
  delete headers.host;
  delete headers.authorization;
  delete headers.cookie;
  // Ticket ya validado aquí; no reenviar JWT/cookie de sesión FLITO al sidecar.

  const up = lib.request(
    target,
    { method: req.method, headers },
    (upRes) => {
      res.status(upRes.statusCode || 502);
      for (const [k, v] of Object.entries(upRes.headers)) {
        if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') {
          res.setHeader(k, v);
        }
      }
      upRes.pipe(res);
    },
  );
  up.on('error', (e) => {
    log.warn({ err: e.message }, 'proxy noVNC HTTP falló');
    if (!res.headersSent) {
      res.status(502).json({ error: MSG_SIDECAR });
    } else {
      res.end();
    }
  });
  req.pipe(up);
}

/**
 * La cookie `SameSite=Strict` también viaja desde un subdominio hermano: el WebSocket exige además un
 * `Origin` de `CORS_ORIGIN` o del mismo nombre de host pedido. Se compara sin puerto porque el nginx
 * web reenvía `Host $host`, que lo quita.
 */
function origenPermitido(req: IncomingMessage): boolean {
  const { origin, host } = req.headers;
  if (!origin) return false;
  if (corsOrigins.includes(origin)) return true;
  try {
    return new URL(origin).hostname === new URL(`http://${host}`).hostname;
  } catch {
    return false;
  }
}

function rechazar(socket: Duplex, estado: string) {
  if (socket.writable) socket.end(`HTTP/1.1 ${estado}\r\nConnection: close\r\n\r\n`);
}

/** 401/503 si la cookie (o query) `ticket` no es del job activo: misma regla que el GET HTTP. */
function estadoDeRechazo(req: IncomingMessage, u: URL): string | null {
  try {
    assertTicketForVnc({
      query: Object.fromEntries(u.searchParams),
      headers: { cookie: req.headers.cookie || '' },
    } as unknown as Request);
    return null;
  } catch (e) {
    return e instanceof SittiSesionError && e.status === 401 ? '401 Unauthorized' : '503 Service Unavailable';
  }
}

function proxyUpgrade(server: Server, req: IncomingMessage, socket: Duplex, head: Buffer) {
  const u = new URL(req.url || '/', 'http://localhost');
  if (!u.pathname.startsWith(`${NOVNC_PATH}/`)) {
    // Sin otro handler de upgrade, el socket quedaría colgado.
    if (server.listenerCount('upgrade') === 1) socket.destroy();
    return;
  }
  if (!origenPermitido(req)) {
    log.warn({ origin: req.headers.origin ?? null }, 'WebSocket noVNC desde un origen no permitido');
    rechazar(socket, '403 Forbidden');
    return;
  }
  const rechazo = estadoDeRechazo(req, u);
  if (rechazo) {
    rechazar(socket, rechazo);
    return;
  }

  const cfg = requireSessionConfig();
  const target = new URL(`/novnc/${u.pathname.slice(NOVNC_PATH.length + 1)}`, cfg.base);
  const lib = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: target.host };
  delete headers.authorization;
  delete headers.cookie;

  const up = lib.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: target.pathname,
    method: 'GET',
    headers,
  });

  up.on('upgrade', (upRes, upSocket, upHead) => {
    // Pudo cancelarse o empezar otro job mientras el sidecar respondía.
    const tarde = estadoDeRechazo(req, u);
    if (tarde) {
      upSocket.destroy();
      rechazar(socket, tarde);
      return;
    }
    visores.add(socket);
    upSocket.on('error', () => socket.destroy());
    upSocket.on('close', () => socket.destroy());
    socket.on('close', () => {
      visores.delete(socket);
      upSocket.destroy();
    });
    const lines = [`HTTP/1.1 101 Switching Protocols`];
    for (const [k, v] of Object.entries(upRes.headers)) {
      if (Array.isArray(v)) v.forEach((x) => lines.push(`${k}: ${x}`));
      else if (v) lines.push(`${k}: ${v}`);
    }
    socket.write(lines.join('\r\n') + '\r\n\r\n');
    if (upHead.length) socket.write(upHead);
    if (head.length) upSocket.write(head);
    upSocket.pipe(socket);
    socket.pipe(upSocket);
  });
  up.on('response', (r) => {
    log.warn({ status: r.statusCode }, 'sidecar no aceptó el WebSocket');
    r.resume();
    rechazar(socket, '502 Bad Gateway');
  });
  up.on('error', (e) => {
    log.warn({ err: e.message }, 'proxy noVNC WS falló');
    rechazar(socket, '502 Bad Gateway');
  });
  up.end();
}

/**
 * Proxy WebSocket (upgrade) hacia websockify/noVNC del sidecar.
 * Llamar una vez con el `http.Server` de Express tras `listen`.
 */
export function attachSittiSesionWsProxy(server: Server): void {
  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    // Primero: sin listener, un reset del cliente tumbaría el proceso.
    socket.on('error', () => socket.destroy());
    // Llega sin autenticar: una excepción aquí (`new URL('//[')`) no puede tumbar la API.
    try {
      proxyUpgrade(server, req, socket, head);
    } catch (e) {
      log.warn({ err: e instanceof Error ? e.message : 'upgrade' }, 'upgrade noVNC descartado');
      socket.destroy();
    }
  });
}

/** Mensajes públicos no deben filtrar secretos/ops. Export para tests. */
export const PUBLIC_MSG = {
  MSG_SIDECAR,
  MSG_BUSY,
  MSG_CONFIG,
  MSG_TICKET,
  MSG_NO_ACCESS,
  MSG_SITTI_SIN_PERMISO,
};
