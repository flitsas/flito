/**
 * Épica #15149 (ADR-0067 D2/D7/D8/D10/D11, bloque 2) — pipeline de UN archivo de una conexión: descargar → sha256 → clasificar
 * (OCR, sin selector en la conexión) → enrutar a derechos o impuestos → asentar en el ledger `flito_drive_archivos_procesados`.
 *
 * RN-DRVP-1 · Idempotencia de dos capas. El ledger es único por (conexión, archivo del proveedor): `procesando` es un candado
 *   (otra petición o réplica sobre el mismo archivo → `DriveProcesandoError`, 409; un `procesando` de más de {@link PROCESANDO_VENCE_MS}
 *   se da por abandonado y se retoma). El negocio se defiende solo: el hash del recibo (derechos) y el del recibo/número (impuestos)
 *   evitan registrar dos veces lo mismo. El reproceso manual de un archivo `completado` está permitido.
 * RN-DRVP-2 · Derechos reutiliza `procesarBufferDeDrive` (mismo pipeline de la carga manual) con el organismo y la conexión de la fila.
 *   Impuestos reutiliza `cargarRecibos` (fase PAGO por defecto: el sello PAGADO se vigila y, si contradice, el recibo se rechaza sin
 *   escribir nada): suelto = 1 documento; consolidado = N sub-documentos (`particionar`), un solo `cargarRecibos` para todos.
 * RN-DRVP-3 · `tramites` (D11) guarda placa / id FLIT / concepto / resultado, NUNCA payload OCR ni cédulas. En impuestos, `enRevision`
 *   se cuenta como `aplicado` (el trámite quedó en la cola de revisión de su módulo; el conteo exacto va en `resultado_resumen`).
 * RN-DRVP-4 · Un PDF que no es derecho ni impuesto (`desconocido`) queda `omitido` (visto, sin más OCR) con su motivo.
 * RN-DRVP-5 · `error` se SANEA (`sanearError`): mensajes fijos del módulo, nunca el del proveedor ni trazas. El log lleva la clase del
 *   error, no su texto. Ni nombres de archivo ni placas entran a un log.
 * RN-DRVP-7 · FLIT 1/2 (impuestos): el pipeline NUNCA escribe `pagado` ni soportes por un camino propio. El suelto y CADA fragmento del
 *   consolidado entran por `cargarRecibos` → `conciliar` (→ `programarEnvioComprobante`, fila del outbox) y, si el pago llega a un
 *   impuesto ya pagado, `adjuntarAPagado` (→ `completarComprobanteFlit2`). Que el comprobante vaya a FLIT 1, a FLIT 2 o a ninguno lo
 *   decide la FUENTE del trámite (su origen en `flito_impuestos`), no el Drive. Derechos entra por `registrarDesdeExtraccion`.
 * RN-DRVP-6 · Tras un fallo el pipeline deja el ledger en `error` y RELANZA: quien llama decide (la ruta manual lo devuelve como
 *   resultado `error`; el cron lo cuenta y sigue; la fachada de derechos lo propaga como antes).
 * RN-DRVP-8 · (D14) El archivo se procesa DESDE una carpeta del registro (`carpeta`; omitida = raíz): la descarga exige que cuelgue de
 *   ella (guarda del adaptador, que además trae nombre/autor/fecha: ya no se lista la carpeta para buscarlos). El ledger guarda
 *   `carpeta_id` y la instantánea `carpeta_ruta` (NULL = raíz); un reproceso manual la actualiza.
 */
import crypto from 'node:crypto';
import { eq, lt, ne, or, sql } from 'drizzle-orm';
import {
  FaseRecibo, type DriveClasificacion, type DriveConcepto, type DriveProcesarResultadoDto,
  type DriveTramiteResultado,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoDriveArchivosProcesados, flitoDriveConexiones, type TramiteArchivoDrive } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { PdfDemasiadoGrandeError } from '../../shared/pdf/separar-paginas.js';
import { ProcesadorError } from '../drive/procesador.service.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { procesarBufferDeDrive, type ResultadoProcesoDrive } from '../flito-derechos/flito-derechos-drive.buffer.js';
import type { DerechoCtx, ResultadoDerechos } from '../flito-derechos/flito-derechos.service.js';
import { cargarRecibos, type ResultadoRecibos } from '../flito-impuestos/flito-recibos.service.js';
import type { ArchivoSubido, ImpuestoCtx } from '../flito-impuestos/flito-factura-venta.service.js';
import {
  MAX_BYTES_PDF, carpetaRaizProveedorId, type ArchivoDriveMeta, type DriveAdapter,
} from './flito-drives-secretarias.adapters.js';
import { clasificarPdf } from './flito-drives-secretarias.clasificador.js';
import {
  DriveArchivoDemasiadoGrandeError, DriveArchivoNoPdfError, DriveProcesandoError,
} from './flito-drives-secretarias.errors.js';

const log = loggerFor('flito-drives-secretarias-procesar');
const ledger = flitoDriveArchivosProcesados;

/** Un `procesando` más viejo que esto se considera abandonado (proceso caído a mitad) y se puede retomar. */
export const PROCESANDO_VENCE_MS = 30 * 60_000;
/** Tope de trámites que se guardan por archivo (jsonb): un consolidado enorme no infla el ledger; el resumen lleva el total. */
export const MAX_TRAMITES_POR_ARCHIVO = 300;
/** Lote del INSERT de «marcar visto» (D9). */
const LOTE_OMITIDOS = 200;

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;

/** Quién actúa: los contextos de derechos e impuestos (en el cron, el usuario sistema). */
export interface ContextoProcesamiento { derechos: DerechoCtx; impuestos: ImpuestoCtx }

/** Usuario sistema del cron (`cron:drives-secretarias`): sin alcance acotado, rol `admin`, como el cron de derechos de antes. */
export function contextoSistema(): ContextoProcesamiento {
  const base = { userId: null as unknown as number, username: 'cron:drives-secretarias', role: 'admin' };
  return { derechos: base, impuestos: { ...base, organismos: [], alcance: { enlace: 'ninguno' } } };
}

export interface ResultadoArchivo extends DriveProcesarResultadoDto {
  /** Resultado completo de derechos (solo la fachada de derechos lo necesita; no sale por la API del catálogo). */
  derechos?: ResultadoProcesoDrive;
}

export interface OpcionesProcesar {
  ctx: ContextoProcesamiento;
  /** Fuerza el enrutamiento (el operador lo declaró); omitido = lo decide el clasificador. */
  concepto?: DriveConcepto;
  /** Metadatos del listado, si el llamador ya los tiene (el cron). */
  meta?: ArchivoDriveMeta;
  /** Carpeta del registro donde está el archivo (D14); omitida = raíz de la conexión. */
  carpeta?: CarpetaProceso;
}

/** La carpeta desde la que se procesa: id del proveedor (guarda), uuid del registro y ruta visible (`null` = raíz). */
export interface CarpetaProceso {
  proveedorId: string;
  id: string | null;
  ruta: string | null;
}

/** Lo que se asienta en el ledger de la carpeta (`carpeta_id`, `carpeta_ruta`). */
export type CarpetaLedger = Pick<CarpetaProceso, 'id' | 'ruta'>;

// ── Errores saneados ────────────────────────────────────────────────────────────────────────────────────────────────
/** Mensaje apto para el ledger y la UI: de los errores propios del módulo o fijo. Jamás el del proveedor ni una traza. */
export function sanearError(e: unknown): string {
  if (e instanceof ProcesadorError || e instanceof PdfDemasiadoGrandeError) return e.message;
  if (e instanceof OcrNoDisponibleError) return 'El servicio de lectura (OCR) no está disponible. Intenta de nuevo más tarde.';
  if (e instanceof Error && e.name.startsWith('Drive')) return e.message;
  return 'No se pudo procesar el archivo.';
}

// ── Mapeo de resultados a trámites (D11) ────────────────────────────────────────────────────────────────────────────
interface ItemConPlaca { placa: string | null; idFlit: string | null }
const tramite = (i: ItemConPlaca, concepto: DriveConcepto, resultado: DriveTramiteResultado): TramiteArchivoDrive =>
  ({ placa: i.placa, flitId: i.idFlit, concepto, resultado });

export function tramitesDeDerechos(r: ResultadoDerechos): TramiteArchivoDrive[] {
  const t = (items: ItemConPlaca[], res: DriveTramiteResultado) => items.map((i) => tramite(i, 'derechos', res));
  // `omitidas` son páginas que no eran una cuenta (portadas, resúmenes): no son trámites.
  return [
    ...t(r.registrados, 'aplicado'), ...t(r.enRevision, 'aplicado'), ...t(r.duplicados, 'duplicado'),
    ...t(r.pendientes, 'sin_coincidencia'), ...t(r.fallidos, 'error'),
  ];
}

export function tramitesDeRecibos(r: ResultadoRecibos): TramiteArchivoDrive[] {
  const t = (items: ItemConPlaca[], res: DriveTramiteResultado) => items.map((i) => tramite(i, 'impuestos', res));
  return [
    ...t(r.conciliados, 'aplicado'), ...t(r.liquidados, 'aplicado'), ...t(r.complementos, 'aplicado'), ...t(r.enRevision, 'aplicado'),
    ...t(r.duplicados, 'duplicado'), ...t(r.noAsociados, 'sin_coincidencia'), ...t(r.faseNoCoincide, 'omitido'),
  ];
}

const resumenDeDerechos = (r: ResultadoProcesoDrive): Record<string, number> => ({
  paginas: r.totalPaginas, cuentas: r.cuentasDetectadas, placas: r.placasUnicas, registrados: r.registrados.length,
  enRevision: r.enRevision.length, duplicados: r.duplicados.length, pendientes: r.pendientes.length, fallidos: r.fallidos.length,
});

const resumenDeRecibos = (r: ResultadoRecibos, documentos: number): Record<string, number> => ({
  documentos, conciliados: r.conciliados.length, liquidados: r.liquidados.length, complementos: r.complementos.length,
  enRevision: r.enRevision.length, duplicados: r.duplicados.length, noAsociados: r.noAsociados.length, faseNoCoincide: r.faseNoCoincide.length,
});

// ── Ledger ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Toma el candado del archivo: inserta (o reabre) su fila en `procesando`. Devuelve el id; `null` si otro ya lo tiene vigente.
 * El reproceso borra lo del intento anterior (clasificación, trámites, error) y conserva el nombre/autor si ahora no se conocen.
 */
async function tomarArchivo(conexionId: string, fileId: string, carpeta: CarpetaLedger, meta?: ArchivoDriveMeta): Promise<string | null> {
  const ahora = new Date();
  const nombre = meta?.nombre ?? null;
  const modificadoPor = meta?.modificadoPor ?? null;
  const modificadoEn = meta?.modificadoEn ? new Date(meta.modificadoEn) : null;
  const [fila] = await db.insert(ledger).values({
    conexionId, proveedorFileId: fileId, nombreArchivo: nombre, estado: 'procesando', modificadoPor, driveModifiedTime: modificadoEn,
    carpetaId: carpeta.id, carpetaRuta: carpeta.ruta,
  }).onConflictDoUpdate({
    target: [ledger.conexionId, ledger.proveedorFileId],
    set: {
      estado: 'procesando', concepto: null, clasificacion: null, tamanoBytes: null, contentHash: null, procesamientoCuentasId: null,
      resultadoResumen: null, tramites: null, error: null, creadoEn: ahora,
      // El reproceso conoce la carpeta desde la que se lanzó: la instantánea se actualiza (un PDF movido muestra dónde está ahora).
      carpetaId: carpeta.id, carpetaRuta: carpeta.ruta,
      nombreArchivo: sql`coalesce(excluded.nombre_archivo, ${ledger.nombreArchivo})`,
      modificadoPor: sql`coalesce(excluded.modificado_por, ${ledger.modificadoPor})`,
      driveModifiedTime: sql`coalesce(excluded.drive_modified_time, ${ledger.driveModifiedTime})`,
    },
    setWhere: or(ne(ledger.estado, 'procesando'), lt(ledger.creadoEn, new Date(ahora.getTime() - PROCESANDO_VENCE_MS))),
  }).returning({ id: ledger.id });
  return fila?.id ?? null;
}

/**
 * «Marcar visto» (D9): inserta como `omitido` los PDF que aún no tienen fila. Sin OCR. Idempotente (el único de
 * (conexión, archivo) cubre la carrera). Devuelve cuántos insertó.
 */
export async function marcarOmitidos(
  conexionId: string, archivos: ArchivoDriveMeta[], carpeta: CarpetaLedger = { id: null, ruta: null },
): Promise<number> {
  let insertados = 0;
  for (let i = 0; i < archivos.length; i += LOTE_OMITIDOS) {
    const filas = await db.insert(ledger).values(archivos.slice(i, i + LOTE_OMITIDOS).map((a) => ({
      conexionId, proveedorFileId: a.fileId, nombreArchivo: a.nombre.slice(0, 255), estado: 'omitido', tamanoBytes: a.tamanoBytes,
      modificadoPor: a.modificadoPor?.slice(0, 255) ?? null, driveModifiedTime: a.modificadoEn ? new Date(a.modificadoEn) : null,
      carpetaId: carpeta.id, carpetaRuta: carpeta.ruta,
      error: 'Ya estaba en la carpeta al encender el procesamiento automático: se da por visto sin procesar.',
    }))).onConflictDoNothing().returning({ id: ledger.id });
    insertados += filas.length;
  }
  return insertados;
}

const esPdfPorBytes = (b: Buffer): boolean => b.subarray(0, 1024).includes('%PDF-');

/**
 * Procesa UN archivo de la conexión. Ver RN-DRVP-1…6. `adaptador` ya es el de la conexión (el llamador lo crea una vez por barrido).
 */
export async function procesarArchivoDeConexion(
  fila: FilaConexion, adaptador: DriveAdapter, fileId: string, opciones: OpcionesProcesar,
): Promise<ResultadoArchivo> {
  const carpeta: CarpetaProceso = opciones.carpeta ?? { proveedorId: carpetaRaizProveedorId(fila), id: null, ruta: null };
  const archivoId = await tomarArchivo(fila.id, fileId, carpeta, opciones.meta);
  if (!archivoId) throw new DriveProcesandoError();

  let nombre = opciones.meta?.nombre ?? '';
  let meta = opciones.meta;
  let hash: string | null = null;
  let tamano: number | null = null;
  let clasificacion: DriveClasificacion | null = null;
  try {
    const d = await adaptador.descargar(fileId, carpeta.proveedorId);
    meta = meta ?? d.meta;
    nombre = d.nombre || nombre;
    tamano = d.buffer.length;
    if (tamano > MAX_BYTES_PDF) throw new DriveArchivoDemasiadoGrandeError();
    if (!esPdfPorBytes(d.buffer)) throw new DriveArchivoNoPdfError();
    hash = crypto.createHash('sha256').update(d.buffer).digest('hex');

    const c = await clasificarPdf(d.buffer, nombre, opciones.concepto);
    clasificacion = c.clasificacion;
    // Autor y fecha vienen de la guarda (el mismo `files.get` / `GET item`): sin listar la carpeta para buscarlos.
    const comunes = {
      nombreArchivo: nombre.slice(0, 255), clasificacion, tamanoBytes: tamano, contentHash: hash,
      ...(meta?.modificadoPor ? { modificadoPor: meta.modificadoPor.slice(0, 255) } : {}),
      ...(meta?.modificadoEn ? { driveModifiedTime: new Date(meta.modificadoEn) } : {}),
    };

    if (c.clasificacion === 'desconocido') {
      await db.update(ledger).set({
        ...comunes, estado: 'omitido', concepto: null, tramites: [], resultadoResumen: { paginas: c.paginas },
        error: 'No se reconoció como derecho de tránsito ni como impuesto vehicular: se da por visto sin procesar.',
      }).where(eq(ledger.id, archivoId));
      return { archivoId, estado: 'omitido', clasificacion, numTramites: 0 };
    }

    let concepto: DriveConcepto;
    let tramites: TramiteArchivoDrive[];
    let resumen: Record<string, number>;
    let procesamientoCuentasId: number | null = null;
    let derechos: ResultadoProcesoDrive | undefined;

    if (c.clasificacion === 'derechos') {
      concepto = 'derechos';
      const r = await procesarBufferDeDrive({
        buffer: d.buffer, nombre, fileId, organismoCodigo: fila.organismoCodigo, conexionId: fila.id,
        modificadoPor: meta?.modificadoPor ?? null, modificadoEn: meta?.modificadoEn ?? null,
      }, opciones.ctx.derechos);
      derechos = r.resultado;
      procesamientoCuentasId = r.procesamientoId;
      tramites = tramitesDeDerechos(r.resultado);
      resumen = resumenDeDerechos(r.resultado);
    } else {
      concepto = 'impuestos';
      const archivos: ArchivoSubido[] = (c.documentos ?? []).map((s) => ({
        originalname: s.nombre, mimetype: 'application/pdf', buffer: s.buffer, size: s.buffer.length,
      }));
      const r = await cargarRecibos(archivos, FaseRecibo.PAGO, opciones.ctx.impuestos);
      tramites = tramitesDeRecibos(r);
      resumen = resumenDeRecibos(r, archivos.length);
    }

    await db.update(ledger).set({
      ...comunes, estado: 'completado', concepto, procesamientoCuentasId, resultadoResumen: resumen,
      tramites: tramites.slice(0, MAX_TRAMITES_POR_ARCHIVO), error: null,
    }).where(eq(ledger.id, archivoId));
    log.info({ conexionId: fila.id, clasificacion, tramites: tramites.length }, 'archivo de Drive procesado');
    return { archivoId, estado: 'completado', clasificacion, numTramites: tramites.length, ...(derechos ? { derechos } : {}) };
  } catch (e) {
    log.warn({ conexionId: fila.id, clasificacion, err: e instanceof Error ? e.name : 'desconocido' }, 'archivo de Drive con error');
    try {
      await db.update(ledger).set({
        estado: 'error', error: sanearError(e), clasificacion, tamanoBytes: tamano, contentHash: hash,
        ...(nombre ? { nombreArchivo: nombre.slice(0, 255) } : {}),
      }).where(eq(ledger.id, archivoId));
    } catch { /* el asiento del error no puede tapar el error real */ }
    throw e;
  }
}

/** Para las pruebas y la fachada: ¿el error es de los que NO son del archivo sino del acceso/identidad? */
export const esErrorDeAcceso = (e: unknown): boolean =>
  e instanceof Error && (e.name === 'DriveAccesoDenegadoError' || e.name === 'DriveSecretariasNoConfiguradoError' || e.name === 'DrivesEncKeyError');
