/**
 * Épica #15149 (ADR-0067 D7/D9, bloque 2) — cron multi-conexión del catálogo de Drives de secretarías.
 *
 * RN-DRVC-1 · Puerta POSITIVA: apagado salvo `DRIVES_SECRETARIAS_CRON=true|1` (esto gasta OCR de pago; un `NODE_ENV=production`
 *   mal puesto no debe encenderlo). No sustituye el switch `automatico` por fila.
 * RN-DRVC-2 · Un tick cada `DRIVES_SECRETARIAS_TICK_MS` bajo `withLock('flito-drives-secretarias')`: una sola réplica barre
 *   (corrige la falta de lock del cron de derechos de antes). Dentro del proceso un tick no se solapa con el anterior.
 * RN-DRVC-3 · Se barren las conexiones `activa` con `automatico` que están DEBIDAS ({@link esDebida}): `hora_fija` = la hora de
 *   Bogotá es `auto_hora` y hoy no se corrió; `intervalo` = pasaron `auto_intervalo_minutos` desde `last_poll_at`; y SIEMPRE las que
 *   aún no «arrancaron» (`auto_arrancado_en` NULL): el primer encendido no espera a su hora, para que lo subido entre el switch y la
 *   hora fija no se dé por visto por error.
 * RN-DRVC-4 · PRIMER ENCENDIDO = «marcar visto» (D9): lista los PDF y los inserta `omitido` SIN OCR; fija `auto_arrancado_en`. Apagar y
 *   volver a encender NO re-omite. Encender el switch (PATCH `/automatico`) no procesa nada en la petición: lo hace este tick.
 * RN-DRVC-5 · Después, solo se procesan los PDF SIN fila en el ledger. Los `error` NO se reintentan solos (cada reintento gastaría
 *   OCR cada tick): se reprocesan a mano. Cada archivo con su propio try/catch: uno que falla no detiene a los demás.
 * RN-DRVC-6 · Aislamiento: el acceso fallido de UNA conexión la deja en `error_acceso` + `last_error_code` y no tumba las demás. Si el
 *   defecto es del ambiente (identidad global o llave sin configurar) NO se cambia el estado: se anota `no_configurado`.
 * RN-DRVC-7 · Usuario sistema `cron:drives-secretarias`. Ley 1581: el log lleva ids de conexión y conteos; jamás nombres de archivo,
 *   placas ni credenciales.
 */
import os from 'node:os';
import { and, eq, inArray } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoDriveArchivosProcesados, flitoDriveConexiones } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { crearAdaptador, type ArchivoDriveMeta, type DriveAdapter } from './flito-drives-secretarias.adapters.js';
import { DrivesEncKeyError } from './flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveProcesandoError, DriveSecretariasNoConfiguradoError,
} from './flito-drives-secretarias.errors.js';
import { contextoSistema, marcarOmitidos, procesarArchivoDeConexion, type ContextoProcesamiento } from './flito-drives-secretarias.procesar.js';

const log = loggerFor('flito-drives-secretarias-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;
const ZONA = 'America/Bogota';
const LOCK = 'flito-drives-secretarias';
/** Un barrido con OCR puede durar; pasado el TTL otra réplica podría entrar (el candado por archivo del ledger igual evita el doble OCR). */
export const LOCK_TTL_MS = 45 * 60_000;
/** PDF que se miran por conexión y barrido. */
export const LIMITE_BARRIDO = 500;
/** Archivos nuevos que se procesan por conexión y barrido (el resto, en el siguiente debido). */
export const MAX_ARCHIVOS_POR_BARRIDO = 100;
const CONEXIONES_POR_TICK = 500;

type FilaConexion = typeof flitoDriveConexiones.$inferSelect;
let timer: NodeJS.Timeout | null = null;
let corriendo = false;

/** Día (YYYY-MM-DD) y hora en Bogotá, sin depender de la zona del proceso (en Docker es UTC). */
export function ahoraEnBogota(d: Date): { dia: string; hora: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(d);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  // Algunos motores devuelven «24» a medianoche con hour12:false.
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, hora: Number(v('hour')) % 24 };
}

/** ¿Le toca barrido a esta conexión AHORA? (RN-DRVC-3). Solo mira la fila; no consulta nada. */
export function esDebida(fila: Pick<FilaConexion, 'autoModo' | 'autoHora' | 'autoIntervaloMinutos' | 'autoArrancadoEn' | 'lastPollAt'>, ahora: Date): boolean {
  if (!fila.autoArrancadoEn) return true;
  if (fila.autoModo === 'hora_fija') {
    if (fila.autoHora === null) return false;
    const { dia, hora } = ahoraEnBogota(ahora);
    if (hora !== fila.autoHora) return false;
    return !fila.lastPollAt || ahoraEnBogota(fila.lastPollAt).dia !== dia;
  }
  if (fila.autoModo === 'intervalo') {
    if (fila.autoIntervaloMinutos === null) return false;
    return !fila.lastPollAt || ahora.getTime() - fila.lastPollAt.getTime() >= fila.autoIntervaloMinutos * 60_000;
  }
  return false;
}

export interface ResumenBarrido {
  /** Marcados `omitido` por el primer encendido. */
  omitidos: number;
  procesados: number;
  fallidos: number;
  /** `error_acceso` si el acceso falló; `no_configurado` si es del ambiente; `null` si fue bien. */
  falloAcceso: string | null;
}

/** Código corto del fallo de acceso (sin texto del proveedor). */
function codigoDeFallo(e: unknown): { codigo: string; delAmbiente: boolean } {
  if (e instanceof DriveAccesoDenegadoError) return { codigo: e.codigo, delAmbiente: false };
  if (e instanceof DriveSecretariasNoConfiguradoError || e instanceof DrivesEncKeyError) return { codigo: 'no_configurado', delAmbiente: true };
  return { codigo: 'error_desconocido', delAmbiente: false };
}

/** Barrido de UNA conexión (RN-DRVC-4/5/6). Nunca lanza por fallos de acceso ni de archivo. */
export async function barrerConexion(
  fila: FilaConexion, ctx: ContextoProcesamiento = contextoSistema(), ahora: Date = new Date(),
): Promise<ResumenBarrido> {
  const resumen: ResumenBarrido = { omitidos: 0, procesados: 0, fallidos: 0, falloAcceso: null };
  let adaptador: DriveAdapter;
  let pdfs: ArchivoDriveMeta[];
  try {
    adaptador = await crearAdaptador(fila);
    pdfs = await adaptador.listarPdfs(LIMITE_BARRIDO);
  } catch (e) {
    const { codigo, delAmbiente } = codigoDeFallo(e);
    resumen.falloAcceso = codigo;
    await db.update(flitoDriveConexiones)
      .set(delAmbiente ? { lastErrorCode: codigo, lastPollAt: ahora } : { estado: 'error_acceso', lastErrorCode: codigo, lastPollAt: ahora })
      .where(eq(flitoDriveConexiones.id, fila.id));
    log.warn({ host: HOST_ID, conexionId: fila.id, codigo }, 'barrido de Drive: sin acceso a la carpeta');
    return resumen;
  }

  if (!fila.autoArrancadoEn) {
    resumen.omitidos = await marcarOmitidos(fila.id, pdfs);
    await db.update(flitoDriveConexiones).set({ autoArrancadoEn: ahora, lastPollAt: ahora, lastErrorCode: null })
      .where(eq(flitoDriveConexiones.id, fila.id));
    log.info({ host: HOST_ID, conexionId: fila.id, omitidos: resumen.omitidos }, 'primer encendido de Drive: histórico dado por visto, sin OCR');
    return resumen;
  }

  const ids = pdfs.map((a) => a.fileId);
  const vistos = new Set(ids.length === 0 ? [] : (await db.select({ f: flitoDriveArchivosProcesados.proveedorFileId }).from(flitoDriveArchivosProcesados)
    .where(and(eq(flitoDriveArchivosProcesados.conexionId, fila.id), inArray(flitoDriveArchivosProcesados.proveedorFileId, ids)))).map((r) => r.f));
  // Los más viejos primero (el listado viene del más reciente al más antiguo).
  const nuevos = pdfs.filter((a) => !vistos.has(a.fileId)).reverse().slice(0, MAX_ARCHIVOS_POR_BARRIDO);
  for (const meta of nuevos) {
    try {
      await procesarArchivoDeConexion(fila, adaptador, meta.fileId, { ctx, meta });
      resumen.procesados++;
    } catch (e) {
      // Otro proceso lo tiene en curso: no es un fallo. Cualquier otro ya quedó asentado en el ledger como `error`.
      if (!(e instanceof DriveProcesandoError)) resumen.fallidos++;
    }
  }
  await db.update(flitoDriveConexiones).set({ lastPollAt: ahora, lastErrorCode: null }).where(eq(flitoDriveConexiones.id, fila.id));
  log.info({ host: HOST_ID, conexionId: fila.id, nuevos: nuevos.length, procesados: resumen.procesados, fallidos: resumen.fallidos }, 'barrido de Drive completado');
  return resumen;
}

export interface ResumenTick { conexiones: number; debidas: number; omitidos: number; procesados: number; fallidos: number; sinAcceso: number }

/** Un tick: bajo candado distribuido, las conexiones debidas, una por una. `null` = otra réplica tenía el candado. */
export async function tickDrivesSecretarias(ahora: Date = new Date()): Promise<ResumenTick | null> {
  return withLock(LOCK, LOCK_TTL_MS, async () => {
    const filas = await db.select().from(flitoDriveConexiones)
      .where(and(eq(flitoDriveConexiones.estado, 'activa'), eq(flitoDriveConexiones.automatico, true))).limit(CONEXIONES_POR_TICK);
    const debidas = filas.filter((f) => esDebida(f, ahora));
    const r: ResumenTick = { conexiones: filas.length, debidas: debidas.length, omitidos: 0, procesados: 0, fallidos: 0, sinAcceso: 0 };
    const ctx = contextoSistema();
    for (const fila of debidas) {
      try {
        const b = await barrerConexion(fila, ctx, ahora);
        r.omitidos += b.omitidos; r.procesados += b.procesados; r.fallidos += b.fallidos;
        if (b.falloAcceso) r.sinAcceso++;
      } catch (e) {
        // Aislamiento: una conexión que revienta (BD, bug) no impide barrer las demás.
        r.fallidos++;
        log.error({ host: HOST_ID, conexionId: fila.id, err: e instanceof Error ? e.name : 'desconocido' }, 'barrido de Drive falló');
      }
    }
    return r;
  });
}

async function latido(): Promise<void> {
  if (corriendo) return;
  corriendo = true;
  try {
    const r = await tickDrivesSecretarias();
    if (r && r.debidas > 0) log.info({ host: HOST_ID, ...r }, 'tick de Drives de secretarías');
  } catch (e) {
    log.error({ host: HOST_ID, err: e instanceof Error ? e.name : 'desconocido' }, 'tick de Drives de secretarías falló');
  } finally {
    corriendo = false;
  }
}

export function startDrivesSecretariasCron(): void {
  if (timer) return;
  if (!env.DRIVES_SECRETARIAS_CRON) {
    log.info({ host: HOST_ID }, 'cron de Drives de secretarías DESHABILITADO (DRIVES_SECRETARIAS_CRON no es true/1)');
    return;
  }
  log.info({ host: HOST_ID, tickMs: env.DRIVES_SECRETARIAS_TICK_MS, zona: ZONA }, 'cron de Drives de secretarías ACTIVO');
  timer = setInterval(() => { latido().catch(() => { /* ya se registra dentro */ }); }, env.DRIVES_SECRETARIAS_TICK_MS);
}

export function stopDrivesSecretariasCron(): void {
  if (timer) { clearInterval(timer); timer = null; }
}
