/**
 * Épica #15149 (ADR-0067, bloque 1: contract-first) — Catálogo de Drives de secretarías: CRUD de conexiones, automático e
 * historial (lectura del ledger). Los adapters Google/OneDrive, probar, listar PDF, procesar y el cron son del bloque 2.
 *
 * RN-DRV-1 · Una fila por carpeta (organismo + proveedor + carpeta, único). Sin selector de conceptos (D10: el OCR clasifica).
 * RN-DRV-2 · `identidad_flito` no guarda secreto. `credenciales_propias` guarda el secreto de la secretaría CIFRADO
 *   (`DRIVES_ENC_KEY`, AAD atada al id de la conexión): onedrive `{tenant_id, client_id, client_secret}`; google, el JSON de la
 *   cuenta de servicio. NINGÚN DTO ni log lo lleva: el GET solo expone `tieneCredenciales`.
 * RN-DRV-3 · El proveedor y el modo de acceso NO cambian al editar (se da de alta otra fila). Rotar credenciales = enviar
 *   `credencialesJson` / `credenciales`; omitirlas las conserva.
 * RN-DRV-4 · Cambiar la carpeta o las credenciales reinicia el arranque automático (`auto_arrancado_en = NULL`: el siguiente primer
 *   encendido vuelve a marcar como vistos los PDF existentes) y saca a la conexión de `error_acceso`. (D14) Además, en la MISMA
 *   transacción, borra el registro de carpetas de la conexión (incluidas las exclusiones: sus ids ya no significan nada) y pone
 *   `subcarpetas_arrancado_en = NULL` (RN-DRVC-8 regla 7).
 * RN-DRV-5 · Automático (D9): `hora_fija` (0–23 Bogotá) o `intervalo` (15–1440 min). Encender NO dispara OCR aquí; el
 *   «marcar visto» del primer encendido lo hace el cron/pipeline (bloque 2).
 * RN-DRV-6 · Ley 1581: el nombre de quien tocó el archivo y las placas de los trámites son cuasi-PII; leer el historial deja
 *   registro en `pii_access_log`. Nada de eso, ni los nombres de archivo, entra en un log.
 * RN-DRV-7 · (D13, 2026-12-18) El catálogo NO siembra Medellín: Derechos Medellín sigue leyendo OneDrive SITTI por sesión
 *   (Épica #15156, `sittiDrive.ts`) y el catálogo atiende a las DEMÁS secretarías.
 */
import crypto from 'node:crypto';
import type { Request } from 'express';
import { DRIVE_PROBAR_MAX_ARCHIVOS } from '@operaciones/shared-types';
import { and, count, desc, eq, asc, inArray, ne } from 'drizzle-orm';
import type {
  AutomaticoDriveBody, DriveArchivoDto, DriveProbarResultadoDto, DriveResolverEnlaceResultadoDto, RespuestaArchivosDrive, CrearConexionDriveBody, DriveArchivoDetalleDto, DriveAutoModo, DriveConcepto, DriveConexionDto,
  DriveClasificacion, DriveEstadoConexion, DriveHistorialItemDto, DriveModoAcceso, DriveProveedor, EditarConexionDriveBody,
  RespuestaConexionesDrive, RespuestaHistorialDrive, DriveArchivoEstado,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoDriveArchivosProcesados, flitoDriveCarpetas, flitoDriveConexiones } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { crearAdaptador } from './flito-drives-secretarias.adapters.js';
import { cifrarCredenciales } from './flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveArchivoNoEncontradoError, DriveConexionDuplicadaError, DriveConexionDesactivadaError, DriveConexionNoEncontradaError,
  DriveDatosInvalidosError,
} from './flito-drives-secretarias.errors.js';
import {
  credencialesDeConexionOnedrive, credencialesGlobalesOnedrive, resolverEnlaceOnedrive,
} from './flito-drives-secretarias.onedrive.js';

const log = loggerFor('flito-drives-secretarias');

/** Tope de filas del catálogo en una respuesta (son pocas decenas; el tope evita devolver «la tabla entera»). */
export const CONEXIONES_LIMITE = 500;

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;
type FilaArchivo = typeof flitoDriveArchivosProcesados.$inferSelect;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** Fila → DTO. SIN `credencialesCifradas`: solo el booleano. */
export function aDto(f: FilaConexion): DriveConexionDto {
  return {
    id: f.id, etiqueta: f.etiqueta, organismoCodigo: f.organismoCodigo,
    proveedor: f.proveedor as DriveProveedor, modoAcceso: f.modoAcceso as DriveModoAcceso,
    tieneCredenciales: f.credencialesCifradas != null,
    estado: f.estado as DriveEstadoConexion,
    googleFolderId: f.googleFolderId, onedriveSiteId: f.onedriveSiteId, onedriveDriveId: f.onedriveDriveId,
    onedriveItemId: f.onedriveItemId, onedriveWebUrl: f.onedriveWebUrl,
    automatico: f.automatico, autoModo: f.autoModo as DriveAutoModo | null, autoHora: f.autoHora,
    autoIntervaloMinutos: f.autoIntervaloMinutos, autoArrancado: f.autoArrancadoEn != null,
    subcarpetasArrancado: f.subcarpetasArrancadoEn != null,
    lastPollAt: iso(f.lastPollAt), lastErrorCode: f.lastErrorCode,
    creadoEn: f.creadoEn.toISOString(), actualizadoEn: f.actualizadoEn.toISOString(),
  };
}

export async function cargarFila(id: string): Promise<FilaConexion> {
  const [fila] = await db.select().from(flitoDriveConexiones).where(eq(flitoDriveConexiones.id, id)).limit(1);
  if (!fila) throw new DriveConexionNoEncontradaError();
  return fila;
}

/** Como `cargarFila`, pero rechaza (409) una conexión `desactivada`: solo puede reactivarse o consultarse su historial. */
export async function cargarFilaActiva(id: string): Promise<FilaConexion> {
  const fila = await cargarFila(id);
  if (fila.estado === 'desactivada') throw new DriveConexionDesactivadaError();
  return fila;
}

/**
 * `GET /conexiones`: el catálogo, sin secretos.
 * Por defecto oculta `desactivada`; `incluirDesactivadas` las incluye para reactivar.
 */
export async function listarConexiones(incluirDesactivadas = false): Promise<RespuestaConexionesDrive> {
  const base = db.select().from(flitoDriveConexiones);
  const filtrado = incluirDesactivadas
    ? base
    : base.where(ne(flitoDriveConexiones.estado, 'desactivada'));
  const filas = await filtrado
    .orderBy(asc(flitoDriveConexiones.organismoCodigo), asc(flitoDriveConexiones.etiqueta)).limit(CONEXIONES_LIMITE);
  return { conexiones: filas.map(aDto) };
}

/** Soft-delete: `estado = desactivada` + apaga automático. Historial y credenciales se conservan. `audit()`. */
export async function desactivarConexion(id: string, userId: number, req: Request): Promise<DriveConexionDto> {
  await cargarFila(id);
  const [nueva] = await db.update(flitoDriveConexiones).set({
    estado: 'desactivada', automatico: false, actualizadoPorId: userId, actualizadoEn: new Date(),
  }).where(eq(flitoDriveConexiones.id, id)).returning();
  if (!nueva) throw new DriveConexionNoEncontradaError();
  await audit(req, { action: 'update', resource: 'flito_drive_conexiones', resourceId: id, detail: 'Desactivación de conexión Drive' });
  return aDto(nueva);
}

/** Vuelve a `activa` una conexión desactivada. `audit()`. */
export async function reactivarConexion(id: string, userId: number, req: Request): Promise<DriveConexionDto> {
  const fila = await cargarFila(id);
  if (fila.estado !== 'desactivada') {
    throw new DriveDatosInvalidosError([{ campo: 'estado', mensaje: 'Solo se puede reactivar una conexión desactivada.' }]);
  }
  try {
    const [nueva] = await db.update(flitoDriveConexiones).set({
      estado: 'activa', actualizadoPorId: userId, actualizadoEn: new Date(),
    }).where(eq(flitoDriveConexiones.id, id)).returning();
    if (!nueva) throw new DriveConexionNoEncontradaError();
    await audit(req, { action: 'update', resource: 'flito_drive_conexiones', resourceId: id, detail: 'Reactivación de conexión Drive' });
    return aDto(nueva);
  } catch (err) {
    if (esViolacionUnica(err)) throw new DriveConexionDuplicadaError();
    throw err;
  }
}

/** 23505 de Postgres (la carpeta ya existe). Drizzle puede envolver el error: se mira también `cause`. */
function esViolacionUnica(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

/** Plano que se cifra para una conexión con credenciales propias (nunca sale de aquí). */
function planoCredenciales(proveedor: DriveProveedor, body: { credencialesJson?: string; credenciales?: { tenantId: string; clientId: string; clientSecret: string } }): string | null {
  if (proveedor === 'google') return body.credencialesJson ?? null;
  if (!body.credenciales) return null;
  const c = body.credenciales;
  return JSON.stringify({ tenant_id: c.tenantId, client_id: c.clientId, client_secret: c.clientSecret });
}

/** `POST /conexiones` → `DriveConexionDto`. `audit()`. 409 si la carpeta ya está dada de alta. */
export async function crearConexion(body: CrearConexionDriveBody, userId: number, req: Request): Promise<DriveConexionDto> {
  const id = crypto.randomUUID();
  const propias = body.modoAcceso === 'credenciales_propias';
  const blob = propias ? cifrarCredenciales(planoCredenciales(body.proveedor, body)!, id, body.proveedor) : null;
  const esGoogle = body.proveedor === 'google';
  try {
    const [fila] = await db.insert(flitoDriveConexiones).values({
      id, etiqueta: body.etiqueta, organismoCodigo: body.organismoCodigo, proveedor: body.proveedor, modoAcceso: body.modoAcceso,
      credencialesCifradas: blob,
      googleFolderId: esGoogle ? body.googleFolderId : null,
      onedriveSiteId: esGoogle ? null : (body.onedriveSiteId ?? null),
      onedriveDriveId: esGoogle ? null : body.onedriveDriveId,
      onedriveItemId: esGoogle ? null : body.onedriveItemId,
      onedriveWebUrl: esGoogle ? null : (body.onedriveWebUrl ?? null),
      creadoPorId: userId, actualizadoPorId: userId,
    }).returning();
    await audit(req, { action: 'create', resource: 'flito_drive_conexiones', resourceId: id, detail: `Alta de conexión Drive (${body.proveedor}, ${body.modoAcceso}, organismo ${body.organismoCodigo})` });
    return aDto(fila!);
  } catch (err) {
    if (esViolacionUnica(err)) throw new DriveConexionDuplicadaError();
    throw err;
  }
}

const CAMPOS_GOOGLE = ['googleFolderId', 'credencialesJson'] as const;
const CAMPOS_ONEDRIVE = ['onedriveSiteId', 'onedriveDriveId', 'onedriveItemId', 'onedriveWebUrl', 'credenciales'] as const;

/** Campos del proveedor equivocado, o credenciales sobre una conexión de identidad FLITO → 400 con `campos`. */
function validarCoherencia(fila: FilaConexion, body: EditarConexionDriveBody): void {
  const ajenos = (fila.proveedor === 'google' ? CAMPOS_ONEDRIVE : CAMPOS_GOOGLE).filter((c) => body[c] !== undefined);
  const errores = ajenos.map((campo) => ({ campo, mensaje: `Este campo no aplica a una conexión de ${fila.proveedor === 'google' ? 'Google Drive' : 'OneDrive'}.` }));
  if (fila.modoAcceso === 'identidad_flito' && (body.credencialesJson !== undefined || body.credenciales !== undefined)) {
    const campo = body.credencialesJson !== undefined ? 'credencialesJson' : 'credenciales';
    if (!errores.some((e) => e.campo === campo)) errores.push({ campo, mensaje: 'Esta conexión usa la identidad de FLITO: no admite credenciales propias.' });
  }
  if (errores.length > 0) throw new DriveDatosInvalidosError(errores);
}

/** `PATCH /conexiones/:id` → `DriveConexionDto`. `audit()`. Ver RN-DRV-3 y RN-DRV-4. */
export async function editarConexion(id: string, body: EditarConexionDriveBody, userId: number, req: Request): Promise<DriveConexionDto> {
  const fila = await cargarFilaActiva(id);
  validarCoherencia(fila, body);
  const cambios: Partial<typeof flitoDriveConexiones.$inferInsert> = { actualizadoPorId: userId, actualizadoEn: new Date() };
  if (body.etiqueta !== undefined) cambios.etiqueta = body.etiqueta;
  if (body.organismoCodigo !== undefined) cambios.organismoCodigo = body.organismoCodigo;
  if (body.estado !== undefined) cambios.estado = body.estado;
  let cambioDeAcceso = false;
  if (body.googleFolderId !== undefined && body.googleFolderId !== fila.googleFolderId) { cambios.googleFolderId = body.googleFolderId; cambioDeAcceso = true; }
  if (body.onedriveSiteId !== undefined) cambios.onedriveSiteId = body.onedriveSiteId;
  if (body.onedriveDriveId !== undefined && body.onedriveDriveId !== fila.onedriveDriveId) { cambios.onedriveDriveId = body.onedriveDriveId; cambioDeAcceso = true; }
  if (body.onedriveItemId !== undefined && body.onedriveItemId !== fila.onedriveItemId) { cambios.onedriveItemId = body.onedriveItemId; cambioDeAcceso = true; }
  if (body.onedriveWebUrl !== undefined) cambios.onedriveWebUrl = body.onedriveWebUrl;
  const plano = planoCredenciales(fila.proveedor as DriveProveedor, body);
  if (plano !== null) { cambios.credencialesCifradas = cifrarCredenciales(plano, fila.id, fila.proveedor); cambioDeAcceso = true; }
  if (cambioDeAcceso) {
    cambios.autoArrancadoEn = null;
    cambios.subcarpetasArrancadoEn = null;
    cambios.lastErrorCode = null;
    if (fila.estado === 'error_acceso' && body.estado === undefined) cambios.estado = 'activa';
  }
  try {
    const nueva = await db.transaction(async (tx) => {
      if (cambioDeAcceso) await tx.delete(flitoDriveCarpetas).where(eq(flitoDriveCarpetas.conexionId, id));
      const [n] = await tx.update(flitoDriveConexiones).set(cambios).where(eq(flitoDriveConexiones.id, id)).returning();
      if (!n) throw new DriveConexionNoEncontradaError();
      return n;
    });
    // El detalle lista QUÉ campos cambiaron, nunca sus valores (pueden ser secretos).
    const campos = Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined).sort().join(', ');
    await audit(req, { action: 'update', resource: 'flito_drive_conexiones', resourceId: id, detail: `Edición de conexión Drive (${campos})` });
    return aDto(nueva);
  } catch (err) {
    if (esViolacionUnica(err)) throw new DriveConexionDuplicadaError();
    throw err;
  }
}

/** `PATCH /conexiones/:id/automatico` → `DriveConexionDto`. `audit()`. Ver RN-DRV-5. */
export async function configurarAutomatico(id: string, body: AutomaticoDriveBody, userId: number, req: Request): Promise<DriveConexionDto> {
  await cargarFilaActiva(id);
  const cambios: Partial<typeof flitoDriveConexiones.$inferInsert> = { automatico: body.automatico, actualizadoPorId: userId, actualizadoEn: new Date() };
  if (body.automatico) {
    cambios.autoModo = body.modo!;
    cambios.autoHora = body.modo === 'hora_fija' ? body.hora! : null;
    cambios.autoIntervaloMinutos = body.modo === 'intervalo' ? body.intervaloMinutos! : null;
  }
  const [nueva] = await db.update(flitoDriveConexiones).set(cambios).where(eq(flitoDriveConexiones.id, id)).returning();
  if (!nueva) throw new DriveConexionNoEncontradaError();
  await audit(req, {
    action: 'update', resource: 'flito_drive_conexiones', resourceId: id,
    detail: body.automatico ? `Automático encendido (${body.modo})` : 'Automático apagado',
  });
  return aDto(nueva);
}

function aItemHistorial(f: FilaArchivo): DriveHistorialItemDto {
  return {
    id: f.id, fileId: f.proveedorFileId, nombreArchivo: f.nombreArchivo, estado: f.estado as DriveArchivoEstado,
    concepto: f.concepto as DriveConcepto | null, clasificacion: f.clasificacion as DriveClasificacion | null,
    tamanoBytes: f.tamanoBytes, numTramites: f.tramites?.length ?? 0, modificadoPor: f.modificadoPor,
    driveModificadoEn: iso(f.driveModifiedTime), carpetaRuta: f.carpetaRuta ?? null, creadoEn: f.creadoEn.toISOString(),
  };
}

/** `GET /conexiones/:id/historial`: el ledger, paginado y filtrable por estado. Deja registro PII (RN-DRV-6). */
export async function listarHistorial(
  id: string, q: { limite: number; desde: number; estado?: DriveArchivoEstado }, req: Request,
): Promise<RespuestaHistorialDrive> {
  await cargarFila(id);
  const donde = q.estado
    ? and(eq(flitoDriveArchivosProcesados.conexionId, id), eq(flitoDriveArchivosProcesados.estado, q.estado))
    : eq(flitoDriveArchivosProcesados.conexionId, id);
  const [filas, [tot]] = await Promise.all([
    db.select().from(flitoDriveArchivosProcesados).where(donde)
      .orderBy(desc(flitoDriveArchivosProcesados.creadoEn)).limit(q.limite).offset(q.desde),
    db.select({ total: count() }).from(flitoDriveArchivosProcesados).where(donde),
  ]);
  await logPiiAccess(req, {
    resourceTipo: 'flito_drive_archivos_procesados', accion: 'read', camposAccedidos: ['nombre_archivo', 'modificado_por', 'carpeta_ruta'],
    motivo: `historial de Drive de secretaría (${filas.length})`,
  });
  return { items: filas.map(aItemHistorial), total: Number(tot?.total ?? 0) };
}

/** `GET /conexiones/:id/historial/:archivoId`: detalle de un archivo con sus trámites (D11). Deja registro PII. */
export async function obtenerDetalleArchivo(id: string, archivoId: string, req: Request): Promise<DriveArchivoDetalleDto> {
  const [f] = await db.select().from(flitoDriveArchivosProcesados)
    .where(and(eq(flitoDriveArchivosProcesados.id, archivoId), eq(flitoDriveArchivosProcesados.conexionId, id))).limit(1);
  if (!f) throw new DriveArchivoNoEncontradoError();
  await logPiiAccess(req, {
    resourceTipo: 'flito_drive_archivos_procesados', accion: 'read',
    camposAccedidos: ['nombre_archivo', 'modificado_por', 'carpeta_ruta', 'tramites'], motivo: 'detalle de archivo de Drive de secretaría',
  });
  return { ...aItemHistorial(f), resumen: f.resultadoResumen ?? null, error: f.error, tramites: f.tramites ?? [] };
}

// ── Probar, listar archivos, resolver enlace y procesar a mano (bloque 2) ───────────────────────────────────────────────

/** Texto para la persona según el código corto del fallo (nunca el del proveedor). */
const DETALLE_POR_CODIGO: Record<string, string> = {
  acceso_denegado: 'El proveedor rechazó el acceso. Verifica que la carpeta esté compartida con FLITO.',
  carpeta_no_encontrada: 'No se encontró la carpeta. Verifica el enlace o los identificadores.',
  credenciales_invalidas: 'Las credenciales no son válidas o ya no están vigentes.',
  solicitud_invalida: 'Los identificadores de la carpeta no son válidos.',
  proveedor_no_disponible: 'El proveedor no respondió. Intenta de nuevo en unos minutos.',
  timeout: 'El proveedor tardó demasiado en responder. Intenta de nuevo en unos minutos.',
  respuesta_invalida: 'El proveedor respondió algo inesperado.',
};
const detalleDe = (codigo: string): string => DETALLE_POR_CODIGO[codigo] ?? 'No se pudo acceder a la carpeta.';

/**
 * `POST /conexiones/:id/probar` → `DriveProbarResultadoDto`. Lista hasta {@link DRIVE_PROBAR_MAX_ARCHIVOS} PDF con la identidad de la
 * conexión. Si falla, `error_acceso` + `last_error_code` (sin PII; una conexión `pausada` conserva su pausa y solo anota el código);
 * si funciona, una conexión en `error_acceso` vuelve a `activa`. Identidad global o llave sin configurar → 503 y NO cambia el estado
 * (el defecto es del ambiente, no de la carpeta).
 */
export async function probarConexion(id: string): Promise<DriveProbarResultadoDto> {
  const fila = await cargarFilaActiva(id);
  let r: { ok: boolean; archivosPdf: number; muestra: string[]; errorCodigo: string | null };
  try {
    r = await (await crearAdaptador(fila)).probar(DRIVE_PROBAR_MAX_ARCHIVOS);
  } catch (e) {
    if (!(e instanceof DriveAccesoDenegadoError)) throw e;
    r = { ok: false, archivosPdf: 0, muestra: [], errorCodigo: e.codigo };
  }
  const cambios: Partial<typeof flitoDriveConexiones.$inferInsert> = { lastErrorCode: r.ok ? null : r.errorCodigo };
  if (!r.ok && fila.estado !== 'pausada') cambios.estado = 'error_acceso';
  if (r.ok && fila.estado === 'error_acceso') cambios.estado = 'activa';
  await db.update(flitoDriveConexiones).set(cambios).where(eq(flitoDriveConexiones.id, id));
  log.info({ conexionId: id, proveedor: fila.proveedor, ok: r.ok, codigo: r.errorCodigo, pdf: r.archivosPdf }, 'prueba de acceso a Drive');
  return { ...r, detalle: r.ok ? null : detalleDe(r.errorCodigo ?? '') };
}

/**
 * `GET /conexiones/:id/archivos` (solo la RAÍZ; se retira con la UI de subcarpetas, que usa `POST …/archivos/buscar` de
 * `flito-drives-secretarias.carpetas.ts`): los PDF de la carpeta (más recientes primero) cruzados con el ledger → `procesado` (completado),
 * `omitido` y `estado`. Un fallo del proveedor se propaga (`DriveAccesoDenegadoError` → 502, identidad sin configurar → 503).
 * `total` es lo visto en la carpeta (con tope del adaptador). Deja registro PII (nombre de archivo y autor).
 */
export async function listarArchivosConexion(id: string, q: { limite: number; desde: number }, req: Request): Promise<RespuestaArchivosDrive> {
  const fila = await cargarFilaActiva(id);
  const todos = await (await crearAdaptador(fila)).listarPdfs(Math.min(q.desde + q.limite, 1000));
  const pagina = todos.slice(q.desde, q.desde + q.limite);
  const marcas = pagina.length === 0 ? [] : await db.select({ fileId: flitoDriveArchivosProcesados.proveedorFileId, estado: flitoDriveArchivosProcesados.estado, id: flitoDriveArchivosProcesados.id })
    .from(flitoDriveArchivosProcesados)
    .where(and(eq(flitoDriveArchivosProcesados.conexionId, id), inArray(flitoDriveArchivosProcesados.proveedorFileId, pagina.map((a) => a.fileId))));
  const marcaDe = new Map(marcas.map((m) => [m.fileId, m]));
  await logPiiAccess(req, {
    resourceTipo: 'drive_secretaria_archivos', accion: 'read', camposAccedidos: ['nombre_archivo', 'modificado_por'],
    motivo: `listado de Drive de secretaría (${pagina.length})`,
  });
  const archivos: DriveArchivoDto[] = pagina.map((a) => {
    const marca = marcaDe.get(a.fileId);
    const estado = (marca?.estado as DriveArchivoEstado | undefined) ?? null;
    return {
      fileId: a.fileId, archivoId: marca?.id ?? null, nombre: a.nombre, tamanoBytes: a.tamanoBytes, modificadoEn: a.modificadoEn, modificadoPor: a.modificadoPor,
      procesado: estado === 'completado', omitido: estado === 'omitido', estado,
    };
  });
  return { archivos, total: todos.length };
}

/**
 * `POST /conexiones/resolver-enlace` (sin conexión aún).
 * Con `credenciales` → app de la secretaría (alta con propias, ANTES de guardar).
 * Sin ellas → identidad global de FLITO. Sin app Entra configurada → 503.
 */
export async function resolverEnlaceLibre(
  url: string,
  credenciales?: { tenantId: string; clientId: string; clientSecret: string },
): Promise<DriveResolverEnlaceResultadoDto> {
  const cred = credenciales
    ? { tenantId: credenciales.tenantId, clientId: credenciales.clientId, clientSecret: credenciales.clientSecret }
    : credencialesGlobalesOnedrive();
  return resolverEnlaceOnedrive(url, cred);
}

/** `POST /conexiones/:id/resolver-enlace`: con la identidad de ESA conexión (propias o global). Solo OneDrive. */
export async function resolverEnlaceDeConexion(id: string, url: string): Promise<DriveResolverEnlaceResultadoDto> {
  const fila = await cargarFilaActiva(id);
  if (fila.proveedor !== 'onedrive') throw new DriveDatosInvalidosError([{ campo: 'url', mensaje: 'Esta conexión no es de OneDrive.' }]);
  return resolverEnlaceOnedrive(url, credencialesDeConexionOnedrive(fila));
}
