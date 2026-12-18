/**
 * Épica #15149 (ADR-0067 D4/D12, bloque 2) — adaptador de Google Drive: envuelve `services/googleDrive.ts` con la carpeta de la
 * conexión. `identidad_flito` usa la cuenta de servicio global (`GOOGLE_DRIVE_KEY_PATH`); `credenciales_propias` usa el JSON de
 * cuenta de servicio de la secretaría (descifrado de la fila, nunca logueado) mediante un cliente propio de esta operación.
 *
 * Traducción de errores (jamás el cuerpo ni el mensaje de Google): 401/403 → `acceso_denegado`, 404 → `carpeta_no_encontrada`,
 * llave rota → `credenciales_invalidas`, 429/5xx/red/timeout → transitorio (1 reintento) y luego `proveedor_no_disponible`/`timeout`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../../config/env.js';
import {
  crearClienteDriveConCredenciales, downloadFile, getFileMeta, listFiles, type DriveFile,
} from '../../services/googleDrive.js';
import {
  ES_PDF, FallaProveedor, LIMITE_LISTADO_DEFECTO, MAX_BYTES_PDF, MIME_PDF, ajustesAdaptadores, conTimeoutYReintento,
  credencialesDeFila, probarListando, type ArchivoDriveMeta, type DriveAdapter, type FilaAdaptable,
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

const esPdf = (a: DriveFile): boolean => a.mimeType !== MIME_CARPETA && (a.mimeType === MIME_PDF || ES_PDF.test(a.name ?? ''));
const nombreDe = (u: DriveFile['lastModifyingUser']): string | null => u?.displayName?.trim() || u?.emailAddress?.trim() || null;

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

  const adaptador: DriveAdapter = {
    async listarPdfs(limite = LIMITE_LISTADO_DEFECTO) {
      // Se pide de más: Drive pagina por todo lo que hay en la carpeta (hojas, imágenes) y aquí solo interesan los PDF.
      const archivos = await conTimeoutYReintento(
        () => (cliente ? listFiles(carpeta, Math.min(limite * 2, 1000), cliente) : listFiles(carpeta, Math.min(limite * 2, 1000))),
        traducirErrorGoogle, ajustesAdaptadores.timeoutListaMs,
      );
      return archivos.filter(esPdf).slice(0, limite).map((a): ArchivoDriveMeta => ({
        fileId: a.id, nombre: a.name, tamanoBytes: a.size ? Number(a.size) : null,
        modificadoEn: a.modifiedTime ?? null, modificadoPor: nombreDe(a.lastModifyingUser),
      }));
    },

    async descargar(fileId) {
      const meta = await conTimeoutYReintento(
        () => (cliente ? getFileMeta(fileId, cliente) : getFileMeta(fileId)), traducirErrorGoogle, ajustesAdaptadores.timeoutListaMs,
      );
      // Solo lo que cuelga de la carpeta de ESTA conexión: un fileId ajeno (otra carpeta, otra secretaría) no se baja.
      if (!meta.parents?.includes(carpeta)) throw new DriveAccesoDenegadoError('carpeta_no_encontrada');
      if (meta.size && Number(meta.size) > MAX_BYTES_PDF) throw new DriveArchivoDemasiadoGrandeError();
      const d = await conTimeoutYReintento(
        () => (cliente ? downloadFile(fileId, cliente) : downloadFile(fileId)), traducirErrorGoogle, ajustesAdaptadores.timeoutDescargaMs,
      );
      return { buffer: d.buffer, nombre: d.name };
    },

    probar: (max) => probarListando(adaptador, max),
  };
  return adaptador;
}
