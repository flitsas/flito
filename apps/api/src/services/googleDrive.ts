import { google } from 'googleapis';
import { env } from '../config/env.js';
import path from 'path';
import fs from 'fs';

let driveClient: any = null;

function getClient() {
  if (driveClient) return driveClient;

  const keyPath = env.GOOGLE_DRIVE_KEY_PATH;
  if (!keyPath) throw new Error('GOOGLE_DRIVE_KEY_PATH no configurado');

  const keyFile = path.resolve(keyPath);
  if (!fs.existsSync(keyFile)) throw new Error(`Archivo de clave no encontrado: ${keyFile}`);

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });

  driveClient = google.drive({ version: 'v3', auth });
  return driveClient;
}

/**
 * Cliente de Drive con credenciales DADAS (JSON de cuenta de servicio entregado por una secretaría, Épica #15149 / ADR-0067 D12),
 * en vez de la `GOOGLE_DRIVE_KEY_PATH` global. No se cachea aquí: quien lo pide (el adaptador de la conexión) lo conserva
 * mientras dura su operación. El JSON no se loguea ni sale de este módulo.
 */
export function crearClienteDriveConCredenciales(credenciales: Record<string, unknown>) {
  const auth = new google.auth.GoogleAuth({
    credentials: credenciales,
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  return google.drive({ version: 'v3', auth });
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: string;
  createdTime: string;
  modifiedTime: string;
  webViewLink: string;
  parents: string[];
  /**
   * Quién tocó el archivo por última vez. Google solo lo devuelve si se pide en `fields`, y sin él
   * la fecha de modificación no dice nada accionable: en una carpeta compartida importa saber a
   * quién preguntar. Puede venir vacío si la cuenta de servicio no ve el perfil de esa persona.
   */
  lastModifyingUser?: { displayName?: string; emailAddress?: string };
}

// Listar archivos de una carpeta
/** Cliente de Drive (el global o el de una conexión con credenciales propias). */
export type ClienteDrive = ReturnType<typeof getClient>;

// `cliente` (opcional): el de una conexión con credenciales propias; sin él se usa el global de siempre.
export async function listFiles(folderId: string, pageSize = 50, cliente?: ClienteDrive): Promise<DriveFile[]> {
  const drive = cliente ?? getClient();
  const safeFolderId = folderId.replace(/['"\\]/g, '');
  const res = await drive.files.list({
    q: `'${safeFolderId}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType, size, createdTime, modifiedTime, webViewLink, parents, lastModifyingUser(displayName, emailAddress))',
    pageSize,
    orderBy: 'modifiedTime desc',
  });
  return res.data.files || [];
}

// Listar subcarpetas
export async function listFolders(folderId: string): Promise<DriveFile[]> {
  const drive = getClient();
  const safeFolderId = folderId.replace(/['"\\]/g, '');
  const res = await drive.files.list({
    q: `'${safeFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name, mimeType, createdTime, modifiedTime, webViewLink)',
    orderBy: 'name',
  });
  return res.data.files || [];
}

/** Elemento de `listarHijosPagina` / `metaArchivoCompleta`: `DriveFile` sin `webViewLink`, con `trashed`. */
export type DriveHijo = Omit<DriveFile, 'webViewLink' | 'size' | 'parents'> & { size?: string; parents?: string[]; trashed?: boolean };

const CAMPOS_HIJO = 'id, name, mimeType, size, createdTime, modifiedTime, parents, trashed, lastModifyingUser(displayName, emailAddress)';

/**
 * UNA página de los hijos directos de una carpeta (archivos y subcarpetas, sin papelera), con su `nextPageToken`. Épica #15149
 * (ADR-0067 D14): el catálogo de Drives pagina de verdad y recorre subcarpetas. No toca `listFiles` (lo usa el módulo legacy `drive/`).
 */
export async function listarHijosPagina(
  folderId: string, opts: { pageToken?: string; pageSize?: number } = {}, cliente?: ClienteDrive,
): Promise<{ files: DriveHijo[]; nextPageToken: string | null }> {
  const drive = cliente ?? getClient();
  const safeFolderId = folderId.replace(/['"\\]/g, '');
  const res = await drive.files.list({
    q: `'${safeFolderId}' in parents and trashed = false`,
    fields: `nextPageToken, files(${CAMPOS_HIJO})`,
    pageSize: opts.pageSize ?? 1000,
    orderBy: 'modifiedTime desc',
    ...(opts.pageToken ? { pageToken: opts.pageToken } : {}),
  });
  return { files: res.data.files || [], nextPageToken: res.data.nextPageToken || null };
}

/** Metadatos de UN archivo con `parents`, `trashed` y autor: la guarda de carpeta del catálogo de Drives (D14) y su registro. */
export async function metaArchivoCompleta(fileId: string, cliente?: ClienteDrive): Promise<DriveHijo> {
  const drive = cliente ?? getClient();
  const res = await drive.files.get({ fileId, fields: CAMPOS_HIJO });
  return res.data;
}

// Metadatos mínimos de un archivo (incluye `parents`: el catálogo comprueba que el archivo cuelgue de la carpeta de la conexión).
export async function getFileMeta(fileId: string, cliente?: ClienteDrive): Promise<{ id: string; name: string; mimeType: string; size?: string; parents?: string[] }> {
  const drive = cliente ?? getClient();
  const res = await drive.files.get({ fileId, fields: 'id, name, mimeType, size, parents' });
  return res.data;
}

// Descargar archivo como Buffer
export async function downloadFile(fileId: string, cliente?: ClienteDrive): Promise<{ buffer: Buffer; name: string; mimeType: string }> {
  const drive = cliente ?? getClient();

  // Obtener metadata
  const meta = await drive.files.get({ fileId, fields: 'name, mimeType, size' });
  const name = meta.data.name;
  const mimeType = meta.data.mimeType;

  // Si es Google Doc, exportar como PDF
  if (mimeType?.startsWith('application/vnd.google-apps')) {
    const exportMime = 'application/pdf';
    const res = await drive.files.export({ fileId, mimeType: exportMime }, { responseType: 'arraybuffer' });
    return { buffer: Buffer.from(res.data as ArrayBuffer), name: name + '.pdf', mimeType: exportMime };
  }

  // Archivo normal
  const res = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' });
  return { buffer: Buffer.from(res.data as ArrayBuffer), name, mimeType };
}

// Buscar archivos por nombre
export async function searchFiles(folderId: string, query: string): Promise<DriveFile[]> {
  const drive = getClient();
  const safeFolderId = folderId.replace(/['"\\]/g, '');
  const escapedQuery = query.replace(/['"\\]/g, '').substring(0, 100);
  const res = await drive.files.list({
    q: `'${safeFolderId}' in parents and name contains '${escapedQuery}' and trashed = false`,
    fields: 'files(id, name, mimeType, size, createdTime, modifiedTime, webViewLink)',
    pageSize: 20,
    orderBy: 'modifiedTime desc',
  });
  return res.data.files || [];
}
