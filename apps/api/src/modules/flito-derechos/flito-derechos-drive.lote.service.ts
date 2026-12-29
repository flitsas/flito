// «Procesar todo» (Épica #15156): los consolidados nunca procesados con éxito, uno tras otro y en
// segundo plano. Incluye los omitidos y los que fallaron.
//
// El estado vive en memoria (una réplica de API): si el pod reinicia, se vuelve a pulsar y solo toma
// lo pendiente.

import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import {
  InvalidPdfDownloadError, SessionExpiredError, SittiConfigError, SittiNoAccessError,
} from '../../services/sittiDrive.js';
import { loggerFor } from '../../shared/logger.js';
import {
  archivosDelDrive, procesarArchivoDrive, yaProcesado, ProcesadorError, type ArchivoDrive,
} from './flito-derechos-drive.service.js';
import { errorSinPii } from './flito-derechos-drive.log.js';
import type { DerechoCtx } from './flito-derechos.service.js';

const log = loggerFor('flito-derechos-drive-lote');

export interface EstadoLote {
  estado: 'sin_lote' | 'en_curso' | 'terminado' | 'detenido';
  total: number;
  procesados: number;
  fallidos: Array<{ archivo: string; detalle: string }>;
  actual: string | null;
  motivo: string | null;
  /** Nombre del error que detuvo el lote (`SessionExpiredError`…): la UI ofrece «Renovar acceso». */
  codigo: string | null;
  iniciadoEn: string | null;
  terminadoEn: string | null;
}

export class LoteEnCursoError extends Error {
  constructor() { super('Ya hay un «Procesar todo» en curso'); }
}

const SIN_LOTE: EstadoLote = {
  estado: 'sin_lote', total: 0, procesados: 0, fallidos: [], actual: null, motivo: null, codigo: null, iniciadoEn: null, terminadoEn: null,
};

export class SinLoteEnCursoError extends Error {
  constructor() { super('No hay un «Procesar todo» en curso'); }
}

let lote: EstadoLote = SIN_LOTE;
/** El usuario pidió detener: se mira antes de empezar el siguiente archivo. */
let detener = false;
/** Tomado mientras se arma la lista, antes de que el estado pase a `en_curso`. */
let armando = false;

export const estadoLote = (): EstadoLote => ({ ...lote, fallidos: [...lote.fallidos] });

/** Deja terminar el archivo en curso (su OCR ya está pagado) y no empieza el siguiente. */
export function detenerLote(): EstadoLote {
  if (lote.estado !== 'en_curso') throw new SinLoteEnCursoError();
  detener = true;
  return estadoLote();
}

export function esFechaReal(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/**
 * Fecha del consolidado (AAAA-MM-DD): la del nombre «FLIT dd-mm-aaaa.pdf»; si no la trae, la de
 * modificación en Bogotá. Null si no hay ninguna de las dos.
 */
export function fechaConsolidado(a: Pick<ArchivoDrive, 'nombre' | 'modificadoEn'>): string | null {
  const m = /(?<!\d)(\d{2})-(\d{2})-(\d{4})(?!\d)/.exec(a.nombre);
  if (m) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    if (esFechaReal(iso)) return iso;
  }
  return a.modificadoEn
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(a.modificadoEn))
    : null;
}

/** Pendientes del lote, del más antiguo al más reciente. `desde` es inclusive. */
export async function pendientesDeLote(desde?: string): Promise<ArchivoDrive[]> {
  return (await archivosDelDrive())
    .filter((a) => !a.procesadoEn)
    .map((a) => ({ a, fecha: fechaConsolidado(a) }))
    .filter(({ fecha }) => !desde || (fecha !== null && fecha >= desde))
    .sort((x, y) => (x.fecha ?? '').localeCompare(y.fecha ?? ''))
    .map(({ a }) => a);
}

/**
 * Arma la lista y lanza el proceso sin esperarlo. Lanza `LoteEnCursoError` si ya hay uno; un fallo al
 * listar se propaga y no deja lote a medias.
 */
export async function iniciarLote(
  ctx: DerechoCtx, desde?: string, alTerminar?: (fin: EstadoLote) => Promise<void> | void,
): Promise<EstadoLote> {
  if (armando || lote.estado === 'en_curso') throw new LoteEnCursoError();
  armando = true;
  try {
    const pendientes = await pendientesDeLote(desde);
    detener = false;
    lote = { ...SIN_LOTE, estado: 'en_curso', total: pendientes.length, fallidos: [], iniciadoEn: new Date().toISOString() };
    const inicial = estadoLote();
    void correr(pendientes, ctx)
      .then(() => alTerminar?.(estadoLote()))
      .catch((e) => log.error(errorSinPii(e), 'No se pudo cerrar «Procesar todo»'));
    return inicial;
  } finally {
    armando = false;
  }
}

async function correr(pendientes: ArchivoDrive[], ctx: DerechoCtx): Promise<void> {
  let corte: Error | null = null;
  for (const a of pendientes) {
    if (detener) break;
    lote.actual = a.nombre;
    try {
      // Otro (la corrida o «Procesar») pudo procesarlo mientras el lote avanzaba.
      if (!await yaProcesado(a.fileId)) await procesarArchivoDrive(a.fileId, ctx);
      lote.procesados += 1;
    } catch (e) {
      // Sin sesión fallarían todos los siguientes: se detiene y se dice por qué.
      if (e instanceof SessionExpiredError || e instanceof SittiNoAccessError || e instanceof SittiConfigError) {
        corte = e;
        break;
      }
      log.error({ fileId: a.fileId, ...errorSinPii(e) }, 'Falló un consolidado del lote');
      // Un error interno puede traer SQL o rutas: al cliente solo los mensajes pensados para él.
      const propio = e instanceof ProcesadorError || e instanceof OcrNoDisponibleError || e instanceof InvalidPdfDownloadError;
      lote.fallidos.push({ archivo: a.nombre, detalle: propio ? e.message : 'Error interno al procesar el archivo.' });
    }
  }
  // Una sesión caída pesa más que la orden de detener: es lo que hay que resolver.
  const porUsuario = !corte && detener;
  lote.estado = corte || porUsuario ? 'detenido' : 'terminado';
  lote.motivo = porUsuario ? 'Detenido por el usuario' : corte?.message ?? null;
  lote.codigo = porUsuario ? 'DetenidoPorUsuario' : corte?.name ?? null;
  lote.actual = null;
  lote.terminadoEn = new Date().toISOString();
  log.info({ total: lote.total, procesados: lote.procesados, fallidos: lote.fallidos.length, codigo: lote.codigo }, '«Procesar todo» finalizado');
}

/** Solo para pruebas. */
export function reiniciarLote(): void { lote = SIN_LOTE; armando = false; detener = false; }
