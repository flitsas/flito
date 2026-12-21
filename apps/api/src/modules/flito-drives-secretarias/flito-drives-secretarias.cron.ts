/**
 * Épica #15149 (ADR-0067 D7/D9, bloque 2) — cron multi-conexión del catálogo de Drives de secretarías.
 *
 * RN-DRVC-1 · Puerta POSITIVA: apagado salvo `DRIVES_SECRETARIAS_CRON=true|1` (esto gasta OCR de pago; un `NODE_ENV=production`
 *   mal puesto no debe encenderlo). No sustituye el switch `automatico` por fila.
 * RN-DRVC-2 · Un tick cada `DRIVES_SECRETARIAS_TICK_MS` bajo `withLock('flito-drives-secretarias')`: una sola réplica barre
 *   (corrige la falta de lock del cron de derechos de antes). Dentro del proceso un tick no se solapa con el anterior.
 * RN-DRVC-3 · Se barren las conexiones `activa` con `automatico` que están DEBIDAS ({@link esDebida}): `hora_fija` = la hora de
 *   Bogotá es `auto_hora` y hoy no se corrió; `intervalo` = pasaron `auto_intervalo_minutos` desde `last_poll_at`; y SIEMPRE las que
 *   aún no «arrancaron» (`auto_arrancado_en` o `subcarpetas_arrancado_en` NULL): el arranque no espera a su hora, para que lo subido
 *   entre el switch y la hora fija no se dé por visto por error.
 * RN-DRVC-4 · PRIMER ENCENDIDO = «marcar visto» (D9): los PDF de la raíz se insertan `omitido` SIN OCR (con D14, también los de las
 *   subcarpetas: RN-DRVC-8). Apagar y volver a encender NO re-omite. Encender el switch (PATCH `/automatico`) no procesa nada en la
 *   petición: lo hace este tick.
 * RN-DRVC-5 · Después, solo se procesan los PDF SIN fila en el ledger. Los `error` NO se reintentan solos (cada reintento gastaría
 *   OCR cada tick): se reprocesan a mano. Cada archivo con su propio try/catch: uno que falla no detiene a los demás.
 * RN-DRVC-6 · Aislamiento: el acceso fallido de UNA conexión la deja en `error_acceso` + `last_error_code` y no tumba las demás. Si el
 *   defecto es del ambiente (identidad global o llave sin configurar) NO se cambia el estado: se anota `no_configurado`.
 * RN-DRVC-7 · Usuario sistema `cron:drives-secretarias`. Ley 1581: el log lleva ids de conexión y conteos; jamás nombres de archivo
 *   ni de carpeta, ids del proveedor, placas ni credenciales.
 * RN-DRVC-8 · (D14) SUBCARPETAS. El barrido recorre la raíz y 2 niveles (`recorrido.ts`, sin las excluidas). Línea base por carpeta:
 *   1) los PDF de la raíz siguen con `auto_arrancado_en` (RN-DRVC-4); 2) una subcarpeta nace pendiente (`linea_base_en` NULL) si la
 *   conexión no está sellada o su padre está pendiente; si no, nace con línea base (es nueva: se procesa); 3) una carpeta pendiente
 *   que el cron lee marca `omitido` sus PDF sin fila, sin OCR, y recibe `linea_base_en` SOLO si su listado no se truncó (si se
 *   trunca, falla cerrada: queda pendiente y se anota `carpetas_exceden_tope`); 4) una conexión NO sellada (`auto_arrancado_en` o
 *   `subcarpetas_arrancado_en` NULL) solo marca vistos: no procesa nada, ni lo nuevo de la raíz; 5) sello: un barrido que listó la
 *   raíz y todo el nivel 1 sin corte y no deja carpetas ≤ 2 sin leer fija `subcarpetas_arrancado_en` (y `auto_arrancado_en` si
 *   faltaba); 6) reincluir una carpeta la vuelve pendiente con su subárbol; 7) RN-DRV-4: cambiar carpeta o credenciales borra el
 *   registro y ambos sellos; 8) un PDF movido dentro del árbol conserva su fila: no se reprocesa. Candidatos a OCR: PDF sin fila en
 *   la raíz y en carpetas con línea base, más viejos primero, {@link MAX_ARCHIVOS_POR_BARRIDO} por barrido. Una falla transitoria
 *   en una subcarpeta corta el recorrido (`corte`), se procesa lo reunido si la conexión está sellada y NO se sella.
 */
import os from 'node:os';
import { and, eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoDriveCarpetas, flitoDriveConexiones } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { crearAdaptador, type ArchivoDriveMeta, type DriveAdapter } from './flito-drives-secretarias.adapters.js';
import {
  asegurarRaiz, conexionSellada, estadosDelLedger, guardarRutaRaiz, type FilaCarpeta,
} from './flito-drives-secretarias.carpetas.js';
import { DrivesEncKeyError } from './flito-drives-secretarias.cifrado.js';
import {
  DriveAccesoDenegadoError, DriveProcesandoError, DriveSecretariasNoConfiguradoError,
} from './flito-drives-secretarias.errors.js';
import {
  contextoSistema, marcarOmitidos, procesarArchivoDeConexion, type CarpetaProceso, type ContextoProcesamiento,
} from './flito-drives-secretarias.procesar.js';
import { recorrerArbol, type ResultadoRecorrido } from './flito-drives-secretarias.recorrido.js';

export { LIMITE_BARRIDO } from './flito-drives-secretarias.recorrido.js';

const log = loggerFor('flito-drives-secretarias-cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;
const ZONA = 'America/Bogota';
const LOCK = 'flito-drives-secretarias';
/** Un barrido con OCR puede durar; pasado el TTL otra réplica podría entrar (el candado por archivo del ledger igual evita el doble OCR). */
export const LOCK_TTL_MS = 45 * 60_000;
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
export function esDebida(
  fila: Pick<FilaConexion, 'autoModo' | 'autoHora' | 'autoIntervaloMinutos' | 'autoArrancadoEn' | 'subcarpetasArrancadoEn' | 'lastPollAt'>, ahora: Date,
): boolean {
  if (!fila.autoArrancadoEn || !fila.subcarpetasArrancadoEn) return true;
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
  /** Marcados `omitido` por línea base (primer encendido, transición, carpeta pendiente). */
  omitidos: number;
  procesados: number;
  fallidos: number;
  /** `error_acceso` si el acceso falló; `no_configurado` si es del ambiente; `null` si fue bien. */
  falloAcceso: string | null;
  /** Corte del recorrido (`proveedor_no_disponible` | `tope`); `null` si recorrió lo que tocaba. */
  corte: string | null;
  /** Carpetas pendientes que superan el tope de elementos (quedan pendientes, sin OCR automático). */
  carpetasExcedenTope: number;
  /** Este barrido fijó el sello de subcarpetas. */
  sellado: boolean;
}

interface Candidato { meta: ArchivoDriveMeta; carpeta: CarpetaProceso }

/** Líneas base del barrido (reglas 1–3) y candidatos a OCR (solo si la conexión está sellada). */
async function lineasBaseYCandidatos(
  fila: FilaConexion, rec: ResultadoRecorrido, raiz: FilaCarpeta, resumen: ResumenBarrido, ahora: Date,
): Promise<Candidato[]> {
  const sellada = conexionSellada(fila);
  const candidatos: Candidato[] = [];
  if (!fila.autoArrancadoEn) resumen.omitidos += await marcarOmitidos(fila.id, rec.raiz.pdfs, { id: raiz.id, ruta: null });
  else if (sellada) for (const meta of rec.raiz.pdfs) candidatos.push({ meta, carpeta: { proveedorId: raiz.proveedorCarpetaId, id: raiz.id, ruta: null } });
  for (const s of rec.subcarpetas) {
    if (s.fila.lineaBaseEn == null) {
      resumen.omitidos += await marcarOmitidos(fila.id, s.pdfs, { id: s.fila.id, ruta: s.ruta });
      if (s.truncado) resumen.carpetasExcedenTope++;
      else if (!s.recortado) await db.update(flitoDriveCarpetas).set({ lineaBaseEn: ahora }).where(eq(flitoDriveCarpetas.id, s.fila.id));
    } else if (sellada) {
      for (const meta of s.pdfs) candidatos.push({ meta, carpeta: { proveedorId: s.fila.proveedorCarpetaId, id: s.fila.id, ruta: s.ruta } });
    }
  }
  return candidatos;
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
  const resumen: ResumenBarrido = {
    omitidos: 0, procesados: 0, fallidos: 0, falloAcceso: null, corte: null, carpetasExcedenTope: 0, sellado: false,
  };
  let raiz: FilaCarpeta;
  let adaptador: DriveAdapter;
  let rec: ResultadoRecorrido;
  try {
    raiz = await asegurarRaiz(fila);
    adaptador = await crearAdaptador(fila, { rutaRaiz: raiz.rutaProveedor });
    rec = await recorrerArbol(fila, adaptador, raiz, ahora);
  } catch (e) {
    const { codigo, delAmbiente } = codigoDeFallo(e);
    // Un fallo que no es del acceso (BD, bug) no es de la secretaría: no toca el estado; el tick lo cuenta.
    if (codigo === 'error_desconocido') throw e;
    resumen.falloAcceso = codigo;
    await db.update(flitoDriveConexiones)
      .set(delAmbiente ? { lastErrorCode: codigo, lastPollAt: ahora } : { estado: 'error_acceso', lastErrorCode: codigo, lastPollAt: ahora })
      .where(eq(flitoDriveConexiones.id, fila.id));
    log.warn({ host: HOST_ID, conexionId: fila.id, codigo }, 'barrido de Drive: sin acceso a la carpeta');
    return resumen;
  }

  await guardarRutaRaiz(raiz, adaptador);
  resumen.corte = rec.corte;
  const candidatos = await lineasBaseYCandidatos(fila, rec, raiz, resumen, ahora);
  const vistos = await estadosDelLedger(fila.id, candidatos.map((c) => c.meta.fileId));
  // Los más viejos primero, en todo el árbol.
  const nuevos = candidatos.filter((c) => !vistos.has(c.meta.fileId))
    .sort((a, b) => (a.meta.modificadoEn ?? '').localeCompare(b.meta.modificadoEn ?? '')).slice(0, MAX_ARCHIVOS_POR_BARRIDO);
  for (const { meta, carpeta } of nuevos) {
    try {
      await procesarArchivoDeConexion(fila, adaptador, meta.fileId, { ctx, meta, carpeta });
      resumen.procesados++;
    } catch (e) {
      // Otro proceso lo tiene en curso: no es un fallo. Cualquier otro ya quedó asentado en el ledger como `error`.
      if (!(e instanceof DriveProcesandoError)) resumen.fallidos++;
    }
  }
  const sellar = !conexionSellada(fila) && rec.completo;
  await db.update(flitoDriveConexiones).set({
    lastPollAt: ahora, lastErrorCode: null,
    ...(sellar ? { subcarpetasArrancadoEn: ahora, autoArrancadoEn: fila.autoArrancadoEn ?? ahora } : {}),
  }).where(eq(flitoDriveConexiones.id, fila.id));
  resumen.sellado = sellar;
  log.info({
    host: HOST_ID, conexionId: fila.id, carpetas: rec.listados, paginas: rec.paginas, saltadas: rec.saltadas, corte: rec.corte,
    carpetasExcedenTope: resumen.carpetasExcedenTope, omitidos: resumen.omitidos, nuevos: nuevos.length,
    procesados: resumen.procesados, fallidos: resumen.fallidos, sellado: sellar,
  }, 'barrido de Drive completado');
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
