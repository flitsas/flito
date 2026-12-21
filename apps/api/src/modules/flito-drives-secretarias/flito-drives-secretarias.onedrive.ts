/**
 * Épica #15149 (ADR-0067 D4/D5/D12, bloque 2) — adaptador de OneDrive/SharePoint sobre Microsoft Graph: `fetch` nativo, SIN SDK ni
 * MSAL, contra dos hosts FIJOS (`login.microsoftonline.com` y `graph.microsoft.com`). Ningún dato del archivo o de la respuesta
 * decide a dónde se llama: un `@odata.nextLink` solo se sigue si apunta por https al host de Graph (el token no viaja a otro host).
 *
 * Identidad: client credentials (app-only). `identidad_flito` → `ONEDRIVE_TENANT_ID/CLIENT_ID/CLIENT_SECRET` globales (la app Entra
 * «Files»; faltan → 503 `DriveSecretariasNoConfiguradoError`); `credenciales_propias` → `{tenant_id, client_id, client_secret}`
 * descifrados de la fila. El access token se cachea EN MEMORIA hasta su expiración (menos un margen); nunca se loguea ni se persiste.
 *
 * Errores: 401/403 → `acceso_denegado`; 404 → `carpeta_no_encontrada`; Entra rechaza el cliente → `credenciales_invalidas`;
 * 429/5xx/red/timeout → transitorio (1 reintento) y luego `proveedor_no_disponible`/`timeout`. Nunca el cuerpo ni el mensaje del proveedor.
 *
 * Solo PDF (D8): el filtro mira el mime de Graph o la extensión; las carpetas se descartan. Descarga: `/content` (Graph responde 302 a
 * una URL prefirmada; `fetch` retira el `Authorization` al cambiar de origen).
 *
 * D14 (subcarpetas): `listarHijos` separa PDF y carpetas y descarta todo `remoteItem` (accesos directos y carpetas compartidas de
 * otro drive): no se siguen nunca. Como la app de Entra puede ver más que la carpeta compartida, una subcarpeta solo vale si su
 * `parentReference.path` está DENTRO de la ruta de la raíz (`rutaDentroDeRaiz`; comparación sobre la ruta decodificada). Si no casa,
 * se refresca la ruta de la raíz UNA vez (renombre) y se recompara. La guarda de `metaArchivo`/`descargar` exige además el mismo
 * `driveId` y el padre directo indicado.
 */
import crypto from 'node:crypto';
import type { DriveResolverEnlaceResultadoDto } from '@operaciones/shared-types';
import { env } from '../../config/env.js';
import {
  ES_PDF, FallaProveedor, LIMITE_LISTADO_DEFECTO, MAX_BYTES_PDF, MIME_PDF, ajustesAdaptadores, conTimeoutYReintento,
  credencialesDeFila, probarListando, rutaDentroDeRaiz, type ArchivoDriveMeta, type CarpetaDriveMeta, type DriveAdapter,
  type FilaAdaptable, type SemillaAdaptador,
} from './flito-drives-secretarias.adapters.js';
import {
  DriveAccesoDenegadoError, DriveArchivoDemasiadoGrandeError, DriveDatosInvalidosError, DriveSecretariasNoConfiguradoError,
} from './flito-drives-secretarias.errors.js';

const HOST_LOGIN = 'https://login.microsoftonline.com';
const HOST_GRAPH = 'graph.microsoft.com';
const BASE_GRAPH = `https://${HOST_GRAPH}/v1.0`;
const SCOPE_GRAPH = 'https://graph.microsoft.com/.default';
const POR_PAGINA = 200;
/** Páginas de `children` que se recorren como máximo (4000 elementos): una carpeta mayor se lista parcial, no sin fin. */
const MAX_PAGINAS = 20;
const MARGEN_TOKEN_MS = 60_000;
const SELECT_ITEM = 'id,name,size,lastModifiedDateTime,lastModifiedBy,file,folder,parentReference,remoteItem';
const SELECT_CARPETA = 'id,name,parentReference,root';

export interface CredencialesOnedrive { tenantId: string; clientId: string; clientSecret: string }

interface ItemGraph {
  id?: string; name?: string; size?: number; lastModifiedDateTime?: string; webUrl?: string;
  lastModifiedBy?: { user?: { displayName?: string; email?: string } };
  file?: { mimeType?: string }; folder?: unknown; remoteItem?: unknown; root?: unknown;
  parentReference?: { id?: string; driveId?: string; siteId?: string; path?: string };
}

// ── Credenciales ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Identidad global del ambiente. Incompleta → 503. */
export function credencialesGlobalesOnedrive(): CredencialesOnedrive {
  const { ONEDRIVE_TENANT_ID: t, ONEDRIVE_CLIENT_ID: c, ONEDRIVE_CLIENT_SECRET: s } = env;
  if (!t || !c || !s) throw new DriveSecretariasNoConfiguradoError();
  return { tenantId: t, clientId: c, clientSecret: s };
}

const RE_TENANT = /^[A-Za-z0-9.-]{1,128}$/;

/** Las de la fila: globales (`identidad_flito`) o las propias descifradas. */
export function credencialesDeConexionOnedrive(fila: FilaAdaptable): CredencialesOnedrive {
  if (fila.modoAcceso !== 'credenciales_propias') return credencialesGlobalesOnedrive();
  const o = credencialesDeFila(fila);
  const { tenant_id: t, client_id: c, client_secret: s } = o;
  if (typeof t !== 'string' || typeof c !== 'string' || typeof s !== 'string' || !t || !c || !s || !RE_TENANT.test(t)) {
    throw new DriveAccesoDenegadoError('credenciales_invalidas');
  }
  return { tenantId: t, clientId: c, clientSecret: s };
}

// ── Token (en memoria) ──────────────────────────────────────────────────────────────────────────────────────────────
const tokens = new Map<string, { token: string; expiraEn: number }>();
const tokensEnVuelo = new Map<string, Promise<string>>();

/** Solo para tests. */
export function vaciarCacheTokensOnedrive(): void { tokens.clear(); tokensEnVuelo.clear(); }

const claveToken = (c: CredencialesOnedrive): string =>
  `${c.tenantId}|${c.clientId}|${crypto.createHash('sha256').update(c.clientSecret).digest('hex').slice(0, 16)}`;

async function fetchConTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
  } catch (e) {
    const n = e instanceof Error ? e.name : '';
    throw new FallaProveedor(n === 'TimeoutError' || n === 'AbortError' ? 'timeout' : 'proveedor_no_disponible', true);
  }
}

async function pedirToken(c: CredencialesOnedrive): Promise<{ token: string; expiraEn: number }> {
  const r = await fetchConTimeout(`${HOST_LOGIN}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'client_credentials', scope: SCOPE_GRAPH,
    }).toString(),
  }, ajustesAdaptadores.timeoutListaMs);
  if (!r.ok) {
    // Entra responde 400/401 cuando el cliente, el secreto o el tenant no valen: es de la secretaría, no del proveedor.
    if (r.status === 429 || r.status >= 500) throw new FallaProveedor('proveedor_no_disponible', true);
    if (r.status === 400 || r.status === 401 || r.status === 403) throw new FallaProveedor('credenciales_invalidas', false);
    throw new FallaProveedor('proveedor_no_disponible', false);
  }
  let cuerpo: { access_token?: unknown; expires_in?: unknown };
  try {
    cuerpo = (await r.json()) as typeof cuerpo;
  } catch {
    throw new FallaProveedor('respuesta_invalida', false);
  }
  if (typeof cuerpo.access_token !== 'string' || !cuerpo.access_token) throw new FallaProveedor('respuesta_invalida', false);
  const segundos = Number(cuerpo.expires_in);
  const vida = Number.isFinite(segundos) && segundos > 0 ? segundos * 1000 : 50 * 60_000;
  return { token: cuerpo.access_token, expiraEn: Date.now() + Math.max(vida - MARGEN_TOKEN_MS, 30_000) };
}

/** Access token vigente (cacheado); `forzar` lo renueva (p. ej. tras un 401). Las peticiones simultáneas comparten UNA llamada. */
async function tokenDe(c: CredencialesOnedrive, forzar = false): Promise<string> {
  const clave = claveToken(c);
  const guardado = tokens.get(clave);
  if (!forzar && guardado && guardado.expiraEn > Date.now()) return guardado.token;
  const enVuelo = tokensEnVuelo.get(clave);
  if (enVuelo) return enVuelo;
  const p = pedirToken(c).then((t) => { tokens.set(clave, t); return t.token; }).finally(() => { tokensEnVuelo.delete(clave); });
  tokensEnVuelo.set(clave, p);
  return p;
}

// ── Graph ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function fallaDeEstado(status: number): FallaProveedor {
  if (status === 401 || status === 403) return new FallaProveedor('acceso_denegado', false);
  if (status === 404) return new FallaProveedor('carpeta_no_encontrada', false);
  if (status === 400) return new FallaProveedor('solicitud_invalida', false);
  if (status === 429 || status >= 500) return new FallaProveedor('proveedor_no_disponible', true);
  return new FallaProveedor('proveedor_no_disponible', false);
}

const traducirGenerico = (e: unknown): FallaProveedor => (e instanceof FallaProveedor ? e : new FallaProveedor('proveedor_no_disponible', false));

/** GET autenticado a Graph; con 401 renueva el token UNA vez. Devuelve la respuesta ya `ok`. */
async function getGraph(c: CredencialesOnedrive, url: string, accept: string, ms: number): Promise<Response> {
  let r = await fetchConTimeout(url, { headers: { Authorization: `Bearer ${await tokenDe(c)}`, Accept: accept } }, ms);
  if (r.status === 401) {
    r = await fetchConTimeout(url, { headers: { Authorization: `Bearer ${await tokenDe(c, true)}`, Accept: accept } }, ms);
  }
  if (!r.ok) throw fallaDeEstado(r.status);
  return r;
}

async function graphJson<T>(c: CredencialesOnedrive, url: string): Promise<T> {
  const ms = ajustesAdaptadores.timeoutListaMs;
  return conTimeoutYReintento(async () => {
    const r = await getGraph(c, url, 'application/json', ms);
    try {
      return (await r.json()) as T;
    } catch {
      throw new FallaProveedor('respuesta_invalida', false);
    }
  }, traducirGenerico, ms * 3);
}

/** Un `@odata.nextLink` solo se sigue si es https y del host de Graph. */
function siguientePagina(link: unknown): string | null {
  if (link === undefined || link === null) return null;
  try {
    const u = new URL(String(link));
    if (u.protocol === 'https:' && u.hostname === HOST_GRAPH) return u.toString();
  } catch { /* cae abajo */ }
  throw new DriveAccesoDenegadoError('respuesta_invalida');
}

const esPdfGraph = (i: ItemGraph): boolean =>
  !i.folder && !i.remoteItem && !!i.file && !!i.id && (i.file.mimeType === MIME_PDF || ES_PDF.test(i.name ?? ''));
/** Carpeta navegable: `folder` sin `remoteItem` (un acceso directo a otra carpeta NO abre su contenido). */
const esCarpetaGraph = (i: ItemGraph): boolean => !!i.folder && !i.remoteItem && !!i.id;

/** Graph devuelve `path` codificado y no siempre igual que `encodeURIComponent`: se compara la ruta decodificada. */
function normalizarRuta(r: string | null | undefined): string | null {
  if (!r) return null;
  try {
    return decodeURIComponent(r);
  } catch {
    return r;
  }
}

const aMeta = (i: ItemGraph): ArchivoDriveMeta => ({
  fileId: i.id!, nombre: i.name ?? '', tamanoBytes: typeof i.size === 'number' ? i.size : null,
  modificadoEn: i.lastModifiedDateTime ?? null,
  modificadoPor: i.lastModifiedBy?.user?.displayName?.trim() || i.lastModifiedBy?.user?.email?.trim() || null,
});

const enc = encodeURIComponent;

export function crearAdaptadorOnedrive(fila: FilaAdaptable, semilla: SemillaAdaptador = {}): DriveAdapter {
  const { onedriveDriveId: driveId, onedriveItemId: carpetaId } = fila;
  if (!driveId || !carpetaId) throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
  const cred = credencialesDeConexionOnedrive(fila);
  /** Ruta (decodificada) de la raíz: la del registro, la que trae el listado de la raíz o la de un `GET item` (≤ 1 llamada). */
  let rutaRaiz: string | null = normalizarRuta(semilla.rutaRaiz);
  let rutaRaizCruda: string | null = semilla.rutaRaiz ?? null;

  /** Ruta de UNA carpeta (la que tendrían sus hijos en `parentReference.path`): 1 llamada. */
  async function rutaDeCarpeta(itemId: string): Promise<string | null> {
    const i = await graphJson<ItemGraph>(cred, `${BASE_GRAPH}/drives/${enc(driveId!)}/items/${enc(itemId)}?$select=${SELECT_CARPETA}`);
    if (i.root !== undefined && i.root !== null) return `/drives/${driveId}/root:`;
    if (!i.parentReference?.path || !i.name) return null;
    return `${i.parentReference.path}/${i.name}`;
  }

  async function refrescarRutaRaiz(): Promise<string | null> {
    rutaRaizCruda = await rutaDeCarpeta(carpetaId!);
    rutaRaiz = normalizarRuta(rutaRaizCruda);
    return rutaRaiz;
  }

  /** ¿`ruta` (de Graph) está dentro de la raíz? Si no casa, refresca la ruta de la raíz UNA vez y recompara. */
  async function dentroDeRaiz(ruta: string | null | undefined): Promise<boolean> {
    const r = normalizarRuta(ruta);
    if (!r) return false;
    const conocida = rutaRaiz;
    if (conocida && rutaDentroDeRaiz(r, conocida)) return true;
    return rutaDentroDeRaiz(r, await refrescarRutaRaiz());
  }

  /** Guarda de un archivo: PDF del mismo drive, padre directo = la carpeta indicada y, si no es la raíz, ruta dentro de la raíz. */
  async function metaGuardada(fileId: string, carpetaProveedorId: string): Promise<ItemGraph> {
    const meta = await graphJson<ItemGraph>(cred, `${BASE_GRAPH}/drives/${enc(driveId!)}/items/${enc(fileId)}?$select=${SELECT_ITEM}`);
    const p = meta.parentReference;
    const ok = !!meta.file && !meta.folder && !meta.remoteItem && p?.driveId === driveId && p?.id === carpetaProveedorId
      && (carpetaProveedorId === carpetaId || await dentroDeRaiz(p?.path));
    if (!ok) throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
    if (typeof meta.size === 'number' && meta.size > MAX_BYTES_PDF) throw new DriveArchivoDemasiadoGrandeError();
    return meta;
  }

  const adaptador: DriveAdapter = {
    async listarPdfs(limite = LIMITE_LISTADO_DEFECTO) {
      let url: string | null = `${BASE_GRAPH}/drives/${enc(driveId)}/items/${enc(carpetaId)}/children?$select=${SELECT_ITEM}&$top=${POR_PAGINA}`;
      const pdfs: ArchivoDriveMeta[] = [];
      for (let pagina = 0; url && pagina < MAX_PAGINAS; pagina++) {
        const j: { value?: ItemGraph[]; '@odata.nextLink'?: unknown } = await graphJson(cred, url);
        for (const item of j.value ?? []) if (esPdfGraph(item)) pdfs.push(aMeta(item));
        url = siguientePagina(j['@odata.nextLink']);
      }
      // Graph no garantiza el orden de `children`: los más recientes primero, como Google.
      pdfs.sort((a, b) => (b.modificadoEn ?? '').localeCompare(a.modificadoEn ?? ''));
      return pdfs.slice(0, limite);
    },

    async listarHijos(carpetaProveedorId, { maxElementos }) {
      const maxPaginas = Math.max(1, Math.ceil(maxElementos / POR_PAGINA));
      let url: string | null = `${BASE_GRAPH}/drives/${enc(driveId)}/items/${enc(carpetaProveedorId)}/children?$select=${SELECT_ITEM}&$top=${POR_PAGINA}`;
      const pdfs: ArchivoDriveMeta[] = [];
      const carpetas: CarpetaDriveMeta[] = [];
      let rutaPadre: string | null = null;
      let paginas = 0;
      for (; url && paginas < maxPaginas; paginas++) {
        const j: { value?: ItemGraph[]; '@odata.nextLink'?: unknown } = await graphJson(cred, url);
        for (const item of j.value ?? []) {
          rutaPadre ??= item.parentReference?.path ?? null;
          if (esCarpetaGraph(item)) carpetas.push({ carpetaId: item.id!, nombre: item.name ?? '', modificadoEn: item.lastModifiedDateTime ?? null });
          else if (esPdfGraph(item)) pdfs.push(aMeta(item));
        }
        url = siguientePagina(j['@odata.nextLink']);
      }
      let fueraDeRaiz = false;
      if (carpetaProveedorId === carpetaId) {
        // El listado de la raíz trae su ruta exacta (gratis): se guarda para las comprobaciones siguientes.
        if (rutaPadre) { rutaRaizCruda = rutaPadre; rutaRaiz = normalizarRuta(rutaPadre); }
      } else {
        // Carpeta vacía: sin hijos que traigan la ruta → 1 `GET item`.
        fueraDeRaiz = !(await dentroDeRaiz(rutaPadre ?? await rutaDeCarpeta(carpetaProveedorId)));
      }
      pdfs.sort((a, b) => (b.modificadoEn ?? '').localeCompare(a.modificadoEn ?? ''));
      return { pdfs, carpetas, truncado: !!url, paginas, fueraDeRaiz };
    },

    async metaArchivo(fileId, carpetaProveedorId) {
      return { ...aMeta(await metaGuardada(fileId, carpetaProveedorId)), fileId };
    },

    rutaRaizConocida: () => rutaRaizCruda,

    async descargar(fileId, carpetaProveedorId) {
      const meta = await metaGuardada(fileId, carpetaProveedorId);
      const ms = ajustesAdaptadores.timeoutDescargaMs;
      const buffer = await conTimeoutYReintento(async () => {
        const r = await getGraph(cred, `${BASE_GRAPH}/drives/${enc(driveId)}/items/${enc(fileId)}/content`, '*/*', ms);
        try {
          return Buffer.from(await r.arrayBuffer());
        } catch {
          throw new FallaProveedor('timeout', true);
        }
      }, traducirGenerico, ms * 2);
      return { buffer, nombre: meta.name ?? '', meta: { ...aMeta(meta), fileId } };
    },

    probar: (max) => probarListando(adaptador, max),
  };
  return adaptador;
}

// ── Resolver enlace ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Token de enlace de Graph: `u!` + base64url (sin relleno) de la URL. */
export function tokenDeEnlace(url: string): string {
  return `u!${Buffer.from(url, 'utf8').toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-')}`;
}

const SELECT_RESOLVER = 'id,name,webUrl,folder,file,parentReference';
/** Bibliotecas de documentos por defecto (EN/ES) bajo `/sites/X` o `/teams/X`. */
const RE_BIBLIOTECA = /^(Shared Documents|Documentos compartidos)(?:\/|$)/i;
const RE_ALL_ITEMS = /(?:^|\/)(?:Forms\/)?AllItems\.aspx$/i;
const RE_SITIO = /^\/((?:sites|teams)\/[^/]+)\/(.+)$/i;

/** Destino Graph tras normalizar la URL del operador (compartir vs navegación AllItems). */
export type DestinoResolverOnedrive =
  | { tipo: 'shares'; url: string }
  | { tipo: 'ruta'; hostname: string; sitePath: string; pathRelativo: string };

/** Codifica segmentos de una ruta Graph sin romper los `/`. */
function encodeRutaGraph(path: string): string {
  return path.split('/').filter((s) => s.length > 0).map(enc).join('/');
}

/**
 * Clasifica la URL: enlace de compartir (`/:f:/`, 1drv, sharing) → `/shares/{token}`;
 * navegación SharePoint `AllItems.aspx?id=…` → path server-relative → `/sites/{host}:/{site}:/drive/root:/…`.
 * Puro y testeable; no llama a red.
 */
export function normalizarUrlOnedriveParaResolver(url: string): DestinoResolverOnedrive {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace no es válido.' }]);
  }
  if (RE_ALL_ITEMS.test(u.pathname)) {
    const idRaw = u.searchParams.get('id');
    if (!idRaw || !idRaw.trim()) {
      throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace de SharePoint no trae la carpeta (parámetro id).' }]);
    }
    let serverRel: string;
    try {
      serverRel = decodeURIComponent(idRaw.replace(/\+/g, ' ')).trim();
    } catch {
      throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace de SharePoint no trae una ruta válida.' }]);
    }
    if (!serverRel.startsWith('/')) serverRel = `/${serverRel}`;
    const m = RE_SITIO.exec(serverRel);
    if (!m) {
      throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace de SharePoint no apunta a un sitio o equipo reconocible.' }]);
    }
    const sitePath = m[1]!;
    const resto = m[2]!;
    if (!RE_BIBLIOTECA.test(resto)) {
      throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace de SharePoint no apunta a la biblioteca de documentos.' }]);
    }
    const pathRelativo = resto.replace(RE_BIBLIOTECA, '').replace(/^\/+|\/+$/g, '');
    return { tipo: 'ruta', hostname: u.hostname, sitePath, pathRelativo };
  }
  return { tipo: 'shares', url };
}

function urlGraphResolver(destino: DestinoResolverOnedrive): string {
  if (destino.tipo === 'shares') {
    return `${BASE_GRAPH}/shares/${tokenDeEnlace(destino.url)}/driveItem?$select=${SELECT_RESOLVER}`;
  }
  const baseSitio = `${BASE_GRAPH}/sites/${enc(destino.hostname)}:/${encodeRutaGraph(destino.sitePath)}:`;
  if (!destino.pathRelativo) {
    return `${baseSitio}/drive/root?$select=${SELECT_RESOLVER}`;
  }
  return `${baseSitio}/drive/root:/${encodeRutaGraph(destino.pathRelativo)}?$select=${SELECT_RESOLVER}`;
}

function resultadoDeItem(item: ItemGraph, urlOriginal: string): DriveResolverEnlaceResultadoDto {
  if (item.file && !item.folder) {
    throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'El enlace apunta a un archivo, no a una carpeta.' }]);
  }
  const driveId = item.parentReference?.driveId;
  if (!item.id || !driveId) throw new DriveAccesoDenegadoError('respuesta_invalida');
  return {
    siteId: item.parentReference?.siteId ?? null,
    driveId,
    itemId: item.id,
    nombre: item.name ?? null,
    webUrl: item.webUrl ?? urlOriginal,
  };
}

/**
 * URL de OneDrive/SharePoint → ids de Graph. Acepta enlaces de compartir (`/shares/{token}/driveItem`) y URLs de
 * navegación `AllItems.aspx?id=…` (path bajo el site). Debe apuntar a una CARPETA. No se guarda nada aquí.
 */
export async function resolverEnlaceOnedrive(url: string, cred: CredencialesOnedrive): Promise<DriveResolverEnlaceResultadoDto> {
  const destino = normalizarUrlOnedriveParaResolver(url);
  const item = await graphJson<ItemGraph>(cred, urlGraphResolver(destino));
  return resultadoDeItem(item, url);
}
