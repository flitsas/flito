// FLITO Derechos de tránsito — el Drive de la secretaría, desde el módulo (HU #11010). FACHADA del catálogo de Drives (Épica #15149).
//
// Antes: una sola carpeta de Google, atribuida a Medellín por una constante (`ORGANISMO_DRIVE`) y por `GOOGLE_DRIVE_FOLDER_ID`.
// Ahora esa carpeta es una fila del catálogo (`flito_drive_conexiones`, organismo 05001; la siembra el arranque desde el entorno y
// Operaciones puede cambiarla a OneDrive en «Drives y secretarias»). Este archivo conserva los contratos de
// `/api/flito/derechos/drive/*` (permisos `derechos.drive.*`, mismas formas de respuesta) y DELEGA: listar → adaptador de la conexión;
// procesar → pipeline del catálogo forzado a «derechos». Sin conexión de Medellín → `DriveConexionNoEncontradaError` (la ruta responde 404).
//
// Es BAJO DEMANDA, a propósito: quien opera elige el día y lo procesa. El barrido automático ya NO vive aquí: lo hace el cron del
// catálogo (`flito-drives-secretarias.cron.ts`), con candado, switch por conexión y «marcar visto» al primer encendido.

import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  ESTADO_PROCESAMIENTO, flitoDriveArchivosProcesados, flitoDriveConexiones, procesamientoCuentas,
} from '../../db/schema.js';
import { ProcesadorError } from '../drive/procesador.service.js';
import { crearAdaptador } from '../flito-drives-secretarias/flito-drives-secretarias.adapters.js';
import { DriveConexionNoEncontradaError } from '../flito-drives-secretarias/flito-drives-secretarias.errors.js';
import { buscarMeta, procesarArchivoDeConexion } from '../flito-drives-secretarias/flito-drives-secretarias.procesar.js';
import { ORGANISMO_MEDELLIN } from '../flito-drives-secretarias/flito-drives-secretarias.service.js';
import type { DerechoCtx } from './flito-derechos.service.js';
import type { ResultadoProcesoDrive } from './flito-derechos-drive.buffer.js';

export type { ResultadoProcesoDrive };
export { ProcesadorError };

/** Tope del listado que ofrece la pestaña (el de siempre). */
const LIMITE_ARCHIVOS = 100;

export interface ArchivoDrive {
  fileId: string;
  nombre: string;
  tamanoBytes: number | null;
  modificadoEn: string | null;
  /**
   * Quién tocó el archivo por última vez en el Drive. La fecha sola no era accionable: en una
   * carpeta compartida lo que hace falta es saber a quién preguntar. Null si el proveedor no lo expone.
   */
  modificadoPor: string | null;
  /** Si ya se procesó antes, cuándo. Null = nunca. */
  procesadoEn: string | null;
  /** Si se dio por visto sin procesar (arranque del automático). Excluye del barrido automático. */
  omitidoEn: string | null;
}

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;

/** La conexión de Medellín (05001): la activa primero; sin ninguna → `DriveConexionNoEncontradaError`. */
async function conexionDeMedellin(): Promise<FilaConexion> {
  const [fila] = await db.select().from(flitoDriveConexiones)
    .where(eq(flitoDriveConexiones.organismoCodigo, ORGANISMO_MEDELLIN))
    .orderBy(sql`(${flitoDriveConexiones.estado} = 'activa') desc`, asc(flitoDriveConexiones.creadoEn)).limit(1);
  if (!fila) throw new DriveConexionNoEncontradaError();
  return fila;
}

/**
 * PDF de la carpeta de Medellín, del más reciente al más antiguo, marcando los ya procesados.
 *
 * El «ya procesado» es informativo, no una prohibición: si el organismo reemplaza el archivo del día
 * conservando el nombre, hay que poder reprocesarlo. Lo que impide duplicar de verdad es el hash del
 * recibo, que ya vive en la carga de derechos. La marca sale del ledger del catálogo Y de la traza heredada
 * (`procesamiento_cuentas`), para no perder lo procesado antes del catálogo; manda la más reciente de cada archivo.
 */
export async function archivosDelDrive(): Promise<ArchivoDrive[]> {
  const fila = await conexionDeMedellin();
  const pdfs = await (await crearAdaptador(fila)).listarPdfs(LIMITE_ARCHIVOS);
  if (pdfs.length === 0) return [];
  const ids = pdfs.map((a) => a.fileId);

  const [delLedger, heredados] = await Promise.all([
    db.select({ fileId: flitoDriveArchivosProcesados.proveedorFileId, estado: flitoDriveArchivosProcesados.estado, creadoEn: flitoDriveArchivosProcesados.creadoEn })
      .from(flitoDriveArchivosProcesados)
      .where(and(eq(flitoDriveArchivosProcesados.conexionId, fila.id), inArray(flitoDriveArchivosProcesados.proveedorFileId, ids))),
    db.select({
      fileId: procesamientoCuentas.driveFileId, estado: procesamientoCuentas.estado, createdAt: procesamientoCuentas.createdAt,
    }).from(procesamientoCuentas)
      .where(and(
        inArray(procesamientoCuentas.estado, [ESTADO_PROCESAMIENTO.COMPLETADO, ESTADO_PROCESAMIENTO.OMITIDO]),
        inArray(procesamientoCuentas.driveFileId, ids),
      ))
      .orderBy(desc(procesamientoCuentas.createdAt)),
  ]);

  // Solo la marca más reciente de cada archivo: reprocesar deja varias filas y la que manda es la última. La traza heredada viene
  // en orden descendente, así que la primera que se ve de cada id ya es esa; el ledger (una fila por archivo) manda sobre ella.
  const completado = new Map<string, Date>();
  const omitido = new Map<string, Date>();
  for (const r of delLedger) {
    if (r.estado === 'completado') completado.set(r.fileId, r.creadoEn);
    else if (r.estado === 'omitido') omitido.set(r.fileId, r.creadoEn);
  }
  for (const r of heredados) {
    if (!r.fileId || completado.has(r.fileId) || omitido.has(r.fileId)) continue;
    (r.estado === ESTADO_PROCESAMIENTO.OMITIDO ? omitido : completado).set(r.fileId, r.createdAt);
  }

  return pdfs.map((a) => ({
    fileId: a.fileId,
    nombre: a.nombre,
    tamanoBytes: a.tamanoBytes,
    modificadoEn: a.modificadoEn,
    modificadoPor: a.modificadoPor,
    procesadoEn: completado.get(a.fileId)?.toISOString() ?? null,
    omitidoEn: omitido.get(a.fileId)?.toISOString() ?? null,
  }));
}

/**
 * Procesa un consolidado de derechos de la carpeta de Medellín: lo baja con el adaptador de la conexión, lo lee, lo separa por placa y
 * asocia cada recibo a su trámite. Es el pipeline del catálogo FORZADO a «derechos» (sin sondeo de OCR: la pestaña de derechos ya
 * dice qué es): reusa `registrarDesdeExtraccion`, así que el cruce por placa, la desambiguación, la bandeja de pendientes y la cola
 * de revisión se comportan EXACTAMENTE igual que si se hubiera subido a mano; solo `origen` dice de dónde salió. Los errores se
 * propagan como siempre (`ProcesadorError`, OCR caído…); el ledger ya los anotó.
 */
export async function procesarArchivoDrive(fileId: string, ctx: DerechoCtx): Promise<ResultadoProcesoDrive> {
  const fila = await conexionDeMedellin();
  const adaptador = await crearAdaptador(fila);
  // El «modificado por» se toma ANTES de procesar: si el archivo desaparece del Drive después, el registro sigue diciendo
  // quién lo había subido, que es de lo que sirve un registro.
  const meta = await buscarMeta(adaptador, fileId);
  const r = await procesarArchivoDeConexion(fila, adaptador, fileId, {
    // Impuestos no se usa con el concepto forzado a derechos, pero el contexto del pipeline lo exige.
    ctx: { derechos: ctx, impuestos: { userId: ctx.userId, username: ctx.username, role: ctx.role, organismos: [], alcance: { enlace: 'ninguno' } } },
    concepto: 'derechos', meta,
  });
  if (!r.derechos) throw new Error('El pipeline de derechos no devolvió resultado.');
  return r.derechos;
}

// ─────────────────────── Registro ──────────────────────

export interface RegistroProceso {
  id: number;
  fileId: string | null;
  nombreArchivo: string | null;
  estado: string;
  modificadoPor: string | null;
  modificadoEn: string | null;
  totalPaginas: number | null;
  cuentasDetectadas: number | null;
  placasUnicas: number | null;
  valorTotal: string | null;
  error: string | null;
  procesadoEn: string;
  /** false = el archivo ya no está en la carpeta del Drive. El registro es lo único que queda. */
  sigueEnDrive: boolean;
}

/**
 * Historial de lo procesado, INCLUIDOS los archivos que ya no están en el Drive.
 *
 * Es el motivo de que el registro exista: la carpeta la manejan personas del organismo y un
 * consolidado puede desaparecer. Si eso pasa, aquí queda que existió, qué se extrajo de él y quién
 * lo había subido. Consultar el Drive en vivo no serviría precisamente cuando hace falta. Sigue leyendo la traza
 * `procesamiento_cuentas` (que el pipeline de derechos del catálogo sigue escribiendo, ahora con su conexión).
 */
export async function registroProcesados(limite = 200): Promise<RegistroProceso[]> {
  const filas = await db.select().from(procesamientoCuentas)
    .where(isNotNull(procesamientoCuentas.driveFileId))
    .orderBy(desc(procesamientoCuentas.createdAt))
    .limit(limite);

  // Un fallo del Drive (o no haber conexión) no puede tumbar el registro: sin listado, se informa como «no consta».
  const enCarpeta = new Set((await archivosDelDrive().catch(() => [])).map((a) => a.fileId));

  return filas.map((f) => ({
    id: f.id,
    fileId: f.driveFileId,
    nombreArchivo: f.nombreArchivo,
    estado: f.estado,
    modificadoPor: f.modificadoPor,
    modificadoEn: f.driveModifiedTime?.toISOString() ?? null,
    totalPaginas: f.totalPaginas,
    cuentasDetectadas: f.cuentasDetectadas,
    placasUnicas: f.placasUnicas,
    valorTotal: f.valorTotal,
    error: f.error,
    procesadoEn: f.createdAt.toISOString(),
    sigueEnDrive: f.driveFileId ? enCarpeta.has(f.driveFileId) : false,
  }));
}
