/**
 * Épica #15149 (ADR-0067 D4/D12, bloque 2) — adaptador de Google Drive: envuelve `services/googleDrive.ts` con la carpeta de la
 * conexión. `identidad_flito` usa la cuenta de servicio global (`GOOGLE_DRIVE_KEY_PATH`); `credenciales_propias` usa el JSON de
 * cuenta de servicio de la secretaría (descifrado de la fila, nunca logueado) mediante un cliente propio de esta operación.
 *
 * Traducción de errores (jamás el cuerpo ni el mensaje de Google): 401/403 → `acceso_denegado`, 404 → `carpeta_no_encontrada`,
 * llave rota → `credenciales_invalidas`, 429/5xx/red/timeout → transitorio (1 reintento) y luego `proveedor_no_disponible`/`timeout`.
 *
 * D14 (subcarpetas): `listarHijos` pagina con `pageToken` hasta el tope pedido; todo `application/vnd.google-apps.*` (atajos a
 * archivo o a carpeta, Docs) queda fuera del filtro de PDF aunque su nombre termine en `.pdf`, y solo una carpeta real es navegable.
 * Guarda de `metaArchivo`/`descargar`: `parents` incluye la carpeta, no está en la papelera y no es nativo de Google. Google no
 * necesita comprobar la cadena hasta la raíz: sacar una subcarpeta del árbol compartido le quita el acceso a la identidad.
 */
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../config/env.js';
import {
  crearClienteDriveConCredenciales, downloadFile, listFiles, listarHijosPagina, metaArchivoCompleta, type DriveHijo,
} from '../../services/googleDrive.js';
import {
  ES_PDF, FallaProveedor, LIMITE_LISTADO_DEFECTO, MAX_BYTES_PDF, MIME_PDF, PREFIJO_MIME_GOOGLE, ajustesAdaptadores, conTimeoutYReintento,
  credencialesDeFila, probarListando, type ArchivoDriveMeta, type CarpetaDriveMeta, type DriveAdapter, type FilaAdaptable,
} from './flito-drives-secretarias.adapters.js';
import {
  DriveAccesoDenegadoError, DriveArchivoDemasiadoGrandeError, DriveSecretariasNoConfiguradoError,
} from './flito-drives-secretarias.errors.js';

const MIME_CARPETA = 'application/vnd.google-apps.folder';
const CODIGOS_RED = new Set(['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE']);
const RE_LLAVE_ROTA = /invalid_grant|invalid_client|DECODER|invalid jwt|no key or keyfile|private key/i;

/** Error de googleapis → falla corta. No se conserva el mensaje del proveedor. */
export function traducirErrorGoogle(e: unknown): FallaProveedor {
  if (e instanceof FallaProveedor) return e;
  const x = e as { code?: unknown; status?: unknown; message?: unknown; response?: { status?: unknown }; errors?: Array<{ reason?: unknown }> } | null;
  const estado = Number(x?.response?.status ?? x?.status ?? x?.code);
  const motivo = String(x?.errors?.[0]?.reason ?? '');
  if (estado === 429 || /ratelimit/i.test(motivo)) return new FallaProveedor('proveedor_no_disponible', true);
  if (estado === 401 || estado === 403) return new FallaProveedor('acceso_denegado', false);
  if (estado === 404) return new FallaProveedor('carpeta_no_encontrada', false);
  if (estado === 400) return new FallaProveedor('solicitud_invalida', false);
  if (estado >= 500) return new FallaProveedor('proveedor_no_disponible', true);
  if (typeof x?.code === 'string' && CODIGOS_RED.has(x.code)) return new FallaProveedor('proveedor_no_disponible', true);
  if (typeof x?.message === 'string' && RE_LLAVE_ROTA.test(x.message)) return new FallaProveedor('credenciales_invalidas', false);
  return new FallaProveedor('proveedor_no_disponible', false);
}

/** La identidad global exige su archivo de clave en el ambiente; sin él, 503 (el resto del API sigue). */
function exigirIdentidadGlobal(): void {
  const ruta = env.GOOGLE_DRIVE_KEY_PATH;
  if (!ruta || !fs.existsSync(path.resolve(ruta))) throw new DriveSecretariasNoConfiguradoError();
}

/** Página de Google (su máximo). */
const POR_PAGINA = 1000;

const esPdf = (a: Pick<DriveHijo, 'mimeType' | 'name'>): boolean =>
  !!a.mimeType && !a.mimeType.startsWith(PREFIJO_MIME_GOOGLE) && (a.mimeType === MIME_PDF || ES_PDF.test(a.name ?? ''));
const esCarpeta = (a: Pick<DriveHijo, 'mimeType'>): boolean => a.mimeType === MIME_CARPETA;
const nombreDe = (u: DriveHijo['lastModifyingUser']): string | null => u?.displayName?.trim() || u?.emailAddress?.trim() || null;
const aMeta = (a: DriveHijo): ArchivoDriveMeta => ({
  fileId: a.id, nombre: a.name ?? '', tamanoBytes: a.size ? Number(a.size) : null,
  modificadoEn: a.modifiedTime ?? null, modificadoPor: nombreDe(a.lastModifyingUser),
});

export function crearAdaptadorGoogle(fila: FilaAdaptable): DriveAdapter {
  const carpeta = fila.googleFolderId;
  if (!carpeta) throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
  let cliente: unknown;
  if (fila.modoAcceso === 'credenciales_propias') {
    const credenciales = credencialesDeFila(fila);
    try {
      cliente = crearClienteDriveConCredenciales(credenciales);
    } catch {
      throw new DriveAccesoDenegadoError('credenciales_invalidas');
    }
  } else {
    exigirIdentidadGlobal();
  }

  /** Guarda: solo un PDF real que cuelga de ESA carpeta (un fileId ajeno, un atajo o algo en la papelera no se entrega). */
  async function metaGuardada(fileId: string, carpetaProveedorId: string): Promise<ArchivoDriveMeta> {
    const meta = await conTimeoutYReintento(
      () => (cliente ? metaArchivoCompleta(fileId, cliente) : metaArchivoCompleta(fileId)), traducirErrorGoogle, ajustesAdaptadores.timeoutListaMs,
    );
    if (!meta.parents?.includes(carpetaProveedorId) || meta.trashed || meta.mimeType?.startsWith(PREFIJO_MIME_GOOGLE)) {
      throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
    }
    if (meta.size && Number(meta.size) > MAX_BYTES_PDF) throw new DriveArchivoDemasiadoGrandeError();
    return aMeta(meta);
  }

  const adaptador: DriveAdapter = {
    async listarPdfs(limite = LIMITE_LISTADO_DEFECTO) {
      // Se pide de más: Drive pagina por todo lo que hay en la carpeta (hojas, imágenes) y aquí solo interesan los PDF.
      const archivos = await conTimeoutYReintento(
        () => (cliente ? listFiles(carpeta, Math.min(limite * 2, 1000), cliente) : listFiles(carpeta, Math.min(limite * 2, 1000))),
        traducirErrorGoogle, ajustesAdaptadores.timeoutListaMs,
      );
      return archivos.filter(esPdf).slice(0, limite).map((a) => aMeta(a));
    },

    async listarHijos(carpetaProveedorId, { maxElementos }) {
      const pdfs: ArchivoDriveMeta[] = [];
      const carpetas: CarpetaDriveMeta[] = [];
      let vistos = 0;
      let paginas = 0;
      let token: string | null = null;
      do {
        const pageSize = Math.max(1, Math.min(POR_PAGINA, maxElementos - vistos));
        const pageToken: string | undefined = token ?? undefined;
        const r: { files: DriveHijo[]; nextPageToken: string | null } = await conTimeoutYReintento(
          () => (cliente ? listarHijosPagina(carpetaProveedorId, { pageToken, pageSize }, cliente) : listarHijosPagina(carpetaProveedorId, { pageToken, pageSize })),
          traducirErrorGoogle, ajustesAdaptadores.timeoutListaMs,
        );
        paginas++;
        for (const a of r.files) {
          vistos++;
          if (a.trashed || !a.id) continue;
          if (esCarpeta(a)) carpetas.push({ carpetaId: a.id, nombre: a.name ?? '', modificadoEn: a.modifiedTime ?? null });
          else if (esPdf(a)) pdfs.push(aMeta(a));
        }
        token = r.nextPageToken;
      } while (token && vistos < maxElementos);
      pdfs.sort((x, y) => (y.modificadoEn ?? '').localeCompare(x.modificadoEn ?? ''));
      return { pdfs, carpetas, truncado: !!token, paginas, fueraDeRaiz: false };
    },

    metaArchivo: (fileId, carpetaProveedorId) => metaGuardada(fileId, carpetaProveedorId),

    async descargar(fileId, carpetaProveedorId) {
      const meta = await metaGuardada(fileId, carpetaProveedorId);
      const d = await conTimeoutYReintento(
        () => (cliente ? downloadFile(fileId, cliente) : downloadFile(fileId)), traducirErrorGoogle, ajustesAdaptadores.timeoutDescargaMs,
      );
      return { buffer: d.buffer, nombre: d.name, meta };
    },

    rutaRaizConocida: () => null,

    probar: (max) => probarListando(adaptador, max),
  };
  return adaptador;
}
