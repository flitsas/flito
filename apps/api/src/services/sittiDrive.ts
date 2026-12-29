// Conector SharePoint/OneDrive SITTI para derechos Medellín (Épica #15156).
//
// Graph API contra el tenant SITTI está bloqueado (Admin Consent). El PoC validó cookies
// FedAuth/rtFa + SharePoint REST v2.0 (`/_api/v2.0/drives/.../children`), mismo JSON que Graph.
// Aquí NO hay Chromium: se leen cookies de `storage_state.json` (capturado fuera del pod) y se
// llama con `fetch` nativo. Renovar la sesión es un script ops aparte.

import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { env } from '../config/env.js';
import { loggerFor } from '../shared/logger.js';

const log = loggerFor('sitti-drive');

const PDF_MAGIC = Buffer.from('%PDF');
const ES_PDF = /\.pdf$/i;
/** Cookies mínimas de sesión SharePoint Online (PoC). */
const REQUIRED_SP_COOKIE_NAMES = new Set(['FedAuth', 'rtFa', 'SPOIDCRL']);

/** Mensajes al cliente: sin nombres de env, paths ni jerga ops. Detalle → log. */
export const MSG_SITTI_NO_DISPONIBLE =
  'OneDrive SITTI no está disponible. Avise a operaciones.';
export const MSG_SITTI_SESION =
  'La sesión de OneDrive SITTI caducó o no está disponible. Avise a operaciones para renovarla e intente de nuevo.';
export const MSG_SITTI_SIN_PERMISO =
  'La cuenta de OneDrive SITTI no tiene permiso sobre la carpeta de recibos. Renueve el acceso con una cuenta autorizada o avise a operaciones.';
export const MSG_SITTI_PDF_INVALIDO =
  'El archivo descargado de OneDrive SITTI no es un PDF válido.';

export class SessionExpiredError extends Error {
  constructor(message: string = MSG_SITTI_SESION) {
    super(message);
    this.name = 'SessionExpiredError';
  }
}

/** 403 de SharePoint: la sesión vale, pero la cuenta no puede ver la carpeta o el archivo. */
export class SittiNoAccessError extends Error {
  constructor(message: string = MSG_SITTI_SIN_PERMISO) {
    super(message);
    this.name = 'SittiNoAccessError';
  }
}

export class InvalidPdfDownloadError extends Error {
  constructor(message: string = MSG_SITTI_PDF_INVALIDO) {
    super(message);
    this.name = 'InvalidPdfDownloadError';
  }
}

export class SittiConfigError extends Error {
  constructor(message: string = MSG_SITTI_NO_DISPONIBLE) {
    super(message);
    this.name = 'SittiConfigError';
  }
}

export interface SittiDriveItem {
  id: string;
  name: string;
  size: number;
  lastModifiedDateTime: string | null;
  /** Quien tocó el archivo, si SharePoint lo expone. */
  modificadoPor: string | null;
  downloadUrl: string | null;
  isFolder: boolean;
  childCount: number;
}

interface StorageStateCookie {
  name?: string;
  value?: string;
  domain?: string;
  path?: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
}

interface StorageStateFile {
  cookies?: StorageStateCookie[];
}

function requireConfig(): {
  baseSiteUrl: string;
  driveId: string;
  flitFolderItemId: string;
  storageStatePath: string;
  mesesListado: number;
} {
  const baseSiteUrl = env.SITTI_BASE_SITE_URL?.replace(/\/$/, '');
  const driveId = env.SITTI_DRIVE_ID;
  const flitFolderItemId = env.SITTI_FLIT_FOLDER_ITEM_ID;
  const storageStatePath = env.SITTI_STORAGE_STATE_PATH;
  if (!baseSiteUrl || !driveId || !flitFolderItemId || !storageStatePath) {
    log.warn(
      {
        hasBaseSiteUrl: Boolean(baseSiteUrl),
        hasDriveId: Boolean(driveId),
        hasFlitFolder: Boolean(flitFolderItemId),
        hasStorageStatePath: Boolean(storageStatePath),
      },
      'SITTI sin config completa (vars de entorno)',
    );
    throw new SittiConfigError();
  }
  return {
    baseSiteUrl,
    driveId,
    flitFolderItemId,
    storageStatePath,
    mesesListado: env.SITTI_MESES_LISTADO,
  };
}

/** Evita enviar cookies a un host distinto al de la sesión al seguir `@odata.nextLink`. */
export function validateSameOriginUrl(nextUrl: string, expectedSiteUrl: string): string {
  let parsedNext: URL;
  let parsedExpected: URL;
  try {
    parsedNext = new URL(nextUrl);
    parsedExpected = new URL(expectedSiteUrl);
  } catch {
    throw new Error(`URL de paginación inválida: ${nextUrl}`);
  }
  if (
    parsedNext.protocol !== 'https:'
    || (parsedNext.hostname || '').toLowerCase() !== (parsedExpected.hostname || '').toLowerCase()
  ) {
    throw new Error(`URL de paginación rechazada por origen no confiable: ${nextUrl}`);
  }
  return nextUrl;
}

export function validatePdfBytes(data: Buffer, filename = ''): void {
  if (!data.length || !data.subarray(0, 4).equals(PDF_MAGIC)) {
    const preview = data.subarray(0, 32).toString('latin1');
    log.warn(
      { filename: filename || null, preview: JSON.stringify(preview) },
      'descarga SITTI sin magic %PDF',
    );
    throw new InvalidPdfDownloadError();
  }
}

function cookieMatchesHost(cookieDomain: string | undefined, hostname: string): boolean {
  if (!cookieDomain) return false;
  const domain = cookieDomain.replace(/^\./, '').toLowerCase();
  const host = hostname.toLowerCase();
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Arma el header Cookie desde un storage_state de Playwright.
 * Nunca loguea valores de cookies.
 */
export function buildCookieHeader(
  state: StorageStateFile,
  siteUrl: string,
  nowMs = Date.now(),
): string {
  const hostname = new URL(siteUrl).hostname;
  const cookies = state.cookies ?? [];
  const parts: string[] = [];
  const names = new Set<string>();

  for (const c of cookies) {
    if (!c.name || c.value == null) continue;
    if (!cookieMatchesHost(c.domain, hostname)) continue;
    // expires: -1 = sesión; en Playwright epoch seconds.
    if (typeof c.expires === 'number' && c.expires > 0 && c.expires * 1000 <= nowMs) continue;
    parts.push(`${c.name}=${c.value}`);
    names.add(c.name);
  }

  if (![...REQUIRED_SP_COOKIE_NAMES].some((n) => names.has(n))) {
    log.warn(
      { cookieNames: [...names] },
      'sesión SITTI sin cookies SharePoint requeridas',
    );
    throw new SessionExpiredError();
  }
  return parts.join('; ');
}

async function loadCookieHeader(storageStatePath: string, baseSiteUrl: string): Promise<string> {
  let raw: string;
  try {
    raw = await readFile(storageStatePath, 'utf8');
  } catch (err) {
    log.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'no se pudo leer el archivo de sesión SITTI',
    );
    throw new SessionExpiredError();
  }
  let state: StorageStateFile;
  try {
    state = JSON.parse(raw) as StorageStateFile;
  } catch {
    log.warn('archivo de sesión SITTI no es JSON válido');
    throw new SessionExpiredError();
  }
  return buildCookieHeader(state, baseSiteUrl);
}

function parseChildren(items: unknown[]): SittiDriveItem[] {
  const out: SittiDriveItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id : '';
    const name = typeof item.name === 'string' ? item.name : '';
    if (!id || !name) continue;

    const folder = item.folder as { childCount?: number } | undefined;
    const lastModBy = item.lastModifiedBy as { user?: { displayName?: string; email?: string } } | undefined;
    const modificadoPor = lastModBy?.user?.displayName?.trim()
      || lastModBy?.user?.email?.trim()
      || null;
    const dl = (item['@content.downloadUrl'] ?? item['@microsoft.graph.downloadUrl']) as string | undefined;

    out.push({
      id,
      name,
      size: Number(item.size ?? 0) || 0,
      lastModifiedDateTime: typeof item.lastModifiedDateTime === 'string' ? item.lastModifiedDateTime : null,
      modificadoPor,
      downloadUrl: dl || null,
      isFolder: Boolean(folder),
      childCount: Number(folder?.childCount ?? 0) || 0,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

type FetchLike = typeof fetch;

/** 403 es falta de permiso; 401 y las redirecciones, sesión caducada. */
function errorDeRechazo(status: number): Error {
  return status === 403 ? new SittiNoAccessError() : new SessionExpiredError();
}

/** Listado de hijos de una carpeta: lo usa el conector y la verificación del sidecar al renovar. */
export function sittiChildrenUrl(baseSiteUrl: string, driveId: string, itemId: string, top: number): string {
  return `${baseSiteUrl.replace(/\/$/, '')}/_api/v2.0/drives/${driveId}/items/${encodeURIComponent(itemId)}/children?$top=${top}`;
}

// Con las cookies de la sesión web, SharePoint responde 403 a quien no se identifica como navegador
// (comprobado en DEV: misma sesión, 403 sin la cabecera y 200 con ella). Épica #15156.
const UA_NAVEGADOR = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function cabeceras(cookieHeader: string, accept?: string): Record<string, string> {
  return { 'User-Agent': UA_NAVEGADOR, Cookie: cookieHeader, ...(accept ? { Accept: accept } : {}) };
}

async function fetchPaginatedV2(
  initialUrl: string,
  cookieHeader: string,
  baseSiteUrl: string,
  fetchImpl: FetchLike,
): Promise<unknown[]> {
  const collected: unknown[] = [];
  let nextUrl: string | null = initialUrl;

  while (nextUrl) {
    const resp = await fetchImpl(nextUrl, {
      method: 'GET',
      headers: cabeceras(cookieHeader, 'application/json'),
      redirect: 'manual',
    });

    if (resp.status === 401 || resp.status === 403) {
      log.warn({ status: resp.status, path: new URL(nextUrl).pathname }, 'SharePoint rechazó listado SITTI');
      throw errorDeRechazo(resp.status);
    }
    if (resp.status >= 300 && resp.status < 400) {
      // Redirect a login de Entra suele indicar sesión muerta.
      log.warn({ status: resp.status, path: new URL(nextUrl).pathname }, 'SharePoint redirigió listado SITTI');
      throw new SessionExpiredError();
    }
    if (!resp.ok) {
      log.warn({ status: resp.status, path: new URL(nextUrl).pathname }, 'listado SITTI falló');
      throw new Error(MSG_SITTI_NO_DISPONIBLE);
    }

    const payload = await resp.json() as { value?: unknown[]; '@odata.nextLink'?: string };
    if (Array.isArray(payload.value)) collected.push(...payload.value);
    const rawNext = payload['@odata.nextLink'];
    nextUrl = rawNext ? validateSameOriginUrl(rawNext, baseSiteUrl) : null;
  }
  return collected;
}

async function listChildren(
  itemId: string,
  cookieHeader: string,
  cfg: ReturnType<typeof requireConfig>,
  fetchImpl: FetchLike,
): Promise<SittiDriveItem[]> {
  const url = sittiChildrenUrl(cfg.baseSiteUrl, cfg.driveId, itemId, 200);
  const raw = await fetchPaginatedV2(url, cookieHeader, cfg.baseSiteUrl, fetchImpl);
  return parseChildren(raw);
}

/**
 * PDFs de las carpetas mensuales bajo FLIT, aplanados (más recientes primero).
 * Compatible con la UI actual de derechos-drive: un listado plano de consolidados.
 */
export async function listSittiPdfs(opts?: { fetchImpl?: FetchLike }): Promise<SittiDriveItem[]> {
  const cfg = requireConfig();
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const cookieHeader = await loadCookieHeader(cfg.storageStatePath, cfg.baseSiteUrl);

  const rootChildren = await listChildren(cfg.flitFolderItemId, cookieHeader, cfg, fetchImpl);
  const monthFolders = rootChildren
    .filter((c) => c.isFolder)
    .sort((a, b) => b.name.localeCompare(a.name, 'es')); // "2026-12 …" antes que "2026-11 …"

  const months = monthFolders.slice(0, Math.max(1, cfg.mesesListado));
  // PDFs sueltos en la raíz FLIT (por si algún día no hay subcarpeta).
  const rootPdfs = rootChildren.filter((c) => !c.isFolder && ES_PDF.test(c.name));

  const fromMonths: SittiDriveItem[] = [];
  for (const folder of months) {
    const children = await listChildren(folder.id, cookieHeader, cfg, fetchImpl);
    fromMonths.push(...children.filter((c) => !c.isFolder && ES_PDF.test(c.name)));
  }

  const byId = new Map<string, SittiDriveItem>();
  for (const f of [...fromMonths, ...rootPdfs]) byId.set(f.id, f);

  return [...byId.values()].sort((a, b) => {
    const ta = a.lastModifiedDateTime ?? '';
    const tb = b.lastModifiedDateTime ?? '';
    return tb.localeCompare(ta);
  });
}

/** Descarga un PDF por id inmutable de SharePoint y valida magic `%PDF`. */
export async function downloadSittiPdf(
  fileId: string,
  opts?: { fetchImpl?: FetchLike; downloadUrl?: string | null; name?: string },
): Promise<{ buffer: Buffer; name: string }> {
  const cfg = requireConfig();
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const cookieHeader = await loadCookieHeader(cfg.storageStatePath, cfg.baseSiteUrl);

  const contentUrl = opts?.downloadUrl
    || `${cfg.baseSiteUrl}/_api/v2.0/drives/${cfg.driveId}/items/${encodeURIComponent(fileId)}/content`;

  // Si no nos pasaron nombre, pedimos metadatos del ítem (mismo origen).
  let name = opts?.name;
  if (!name) {
    const metaUrl = `${cfg.baseSiteUrl}/_api/v2.0/drives/${cfg.driveId}/items/${encodeURIComponent(fileId)}`;
    const metaResp = await fetchImpl(metaUrl, {
      headers: cabeceras(cookieHeader, 'application/json'),
      redirect: 'manual',
    });
    if (metaResp.status === 401 || metaResp.status === 403 || (metaResp.status >= 300 && metaResp.status < 400)) {
      log.warn({ status: metaResp.status, fileId }, 'SharePoint rechazó metadatos SITTI');
      throw errorDeRechazo(metaResp.status);
    }
    if (!metaResp.ok) {
      log.warn({ status: metaResp.status, fileId }, 'metadatos SITTI no disponibles');
      throw new Error(MSG_SITTI_NO_DISPONIBLE);
    }
    const meta = await metaResp.json() as { name?: string };
    name = meta.name || `${fileId}.pdf`;
  }

  const resp = await fetchImpl(contentUrl, {
    headers: cabeceras(cookieHeader),
    redirect: 'follow',
  });
  if (resp.status === 401 || resp.status === 403) {
    log.warn({ status: resp.status, fileId, name }, 'SharePoint rechazó descarga SITTI');
    throw errorDeRechazo(resp.status);
  }
  if (!resp.ok) {
    log.warn({ status: resp.status, fileId, name }, 'descarga SITTI falló');
    throw new Error(MSG_SITTI_NO_DISPONIBLE);
  }

  const buffer = Buffer.from(await resp.arrayBuffer());
  validatePdfBytes(buffer, name);
  return { buffer, name };
}

/** True si las vars mínimas SITTI están presentes (cron / health de arranque). */
export function sittiDriveConfigured(): boolean {
  return Boolean(
    env.SITTI_BASE_SITE_URL
    && env.SITTI_DRIVE_ID
    && env.SITTI_FLIT_FOLDER_ITEM_ID
    && env.SITTI_STORAGE_STATE_PATH,
  );
}
