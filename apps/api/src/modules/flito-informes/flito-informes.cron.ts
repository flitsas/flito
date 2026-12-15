// Épica #14911 (ADR-0061, PR c1) — latido de Informes (diseño §4.4, D-c1, D-c11, D-c12, S-c3, S-c4).
//
// Puerta `INFORMES_CRON` (apagado por defecto) y período `INFORMES_CRON_TICK_MS` (60 s). La puerta gobierna los cortes,
// los reintentos y la retención; el drenaje inmediato tras `POST …/enviar` no depende de ella. Cada latido:
//   1. Cortes (bajo `withLock('flito-informes-cortes', 15 min)`): por cada programación activa, los disparos vencidos
//      (`cortesVencidos`, base = max(vigente_desde, ultimo_corte_en, ahora − 72 h)) → `generarInforme` de origen
//      `programado`, que nace `por_revisar` y NO se envía solo (D-c1). Como mucho 2 generaciones por latido (S-c3).
//      Desenlace en `ultimo_resultado` (tabla de §4.4); un fallo transitorio no avanza el corte y espera 5 min (S-c4).
//   2. Drenaje del outbox (sin candado: la toma es `SKIP LOCKED`).
//   3. Retención (D-c11): filas terminales del outbox con más de 12 meses → sin destinatarios, asunto ni cuerpo.
// Logs: ids, códigos y conteos; nunca direcciones ni nombres de cliente.
import os from 'os';
import type { FrecuenciaInforme, ResultadoCorteInforme } from '@operaciones/shared-types';
import { and, eq, isNull, or, lt, sql } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { flitoInformeModelos, flitoInformeProgramaciones as P, flitoInformes } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { withLock } from '../../shared/utils/lock.js';
import { relojBogota } from '../../shared/utils/reloj-bogota.js';
import { cortesVencidos, type Corte } from './flito-informes.cortes.js';
import {
  ClienteNoEncontradoError, ClienteSinDatosFiscalesError, esUnicidad, InformeSinDatosError, ModeloNoEncontradoError,
} from './flito-informes.errors.js';
import { generarInforme } from './flito-informes.generar.service.js';
import { drenarColaInformes, repoOutbox, type ResultadoDrenajeInformes } from './flito-informes.outbox.js';

const log = loggerFor('flito-informes.cron');
const HOST_ID = `${os.hostname()}-${process.pid}`;

/** Cabe en `system_locks.lock_name` (50). */
export const LOCK_CORTES_INFORMES = 'flito-informes-cortes';
export const LOCK_TTL_CORTES_INFORMES_MS = 15 * 60_000;
/** S-c3: generaciones (IA + render) por latido en todo el proceso. */
export const GENERACIONES_POR_LATIDO = 2;
/** S-c4: espera por programación tras un fallo transitorio. */
export const ESPERA_TRANSITORIO_MS = 5 * 60_000;

export interface ProgramacionActiva {
  id: string; companiaId: number; modeloId: string; modeloValido: boolean; frecuencia: FrecuenciaInforme;
  diaDelMes: number | null; hora: number; vigenteDesde: Date; ultimoCorteEn: Date | null;
}

/** Acceso a datos del cron. Objeto para que los tests lo sustituyan con `vi.spyOn`. */
export const repoCron = {
  async programacionesActivas(): Promise<ProgramacionActiva[]> {
    const filas = await db.select({
      id: P.id, companiaId: P.companiaId, modeloId: P.modeloId,
      modeloValido: sql<boolean>`(${flitoInformeModelos.eliminadoEn} IS NULL AND ${flitoInformeModelos.permiteProgramacion})`,
      frecuencia: P.frecuencia, diaDelMes: P.diaDelMes, hora: P.hora, vigenteDesde: P.vigenteDesde, ultimoCorteEn: P.ultimoCorteEn,
    }).from(P).innerJoin(flitoInformeModelos, eq(flitoInformeModelos.id, P.modeloId))
      .where(and(eq(P.activa, true), isNull(P.eliminadoEn)));
    return filas.map((f) => ({ ...f, modeloValido: Boolean(f.modeloValido) }));
  },
  async existeCorte(programacionId: string, desde: string, hasta: string): Promise<boolean> {
    const [f] = await db.select({ id: flitoInformes.id }).from(flitoInformes).where(and(
      // `origen` lo implica el CHECK, pero Postgres no lo deduce: sin él no usa `uq_flito_informes_corte_programado` (parcial).
      eq(flitoInformes.origen, 'programado'),
      eq(flitoInformes.programacionId, programacionId), eq(flitoInformes.periodoDesde, desde), eq(flitoInformes.periodoHasta, hasta),
    )).limit(1);
    return Boolean(f);
  },
  /** Avanza el corte (nunca hacia atrás) y deja el resultado. */
  async avanzar(programacionId: string, disparo: Date, resultado: ResultadoCorteInforme): Promise<void> {
    await db.update(P).set({ ultimoCorteEn: disparo, ultimoResultado: resultado })
      .where(and(eq(P.id, programacionId), or(isNull(P.ultimoCorteEn), lt(P.ultimoCorteEn, disparo))));
  },
  /** Fallo transitorio: deja el resultado sin mover el corte. */
  async marcarTransitorio(programacionId: string): Promise<void> {
    await db.update(P).set({ ultimoResultado: 'error_transitorio' }).where(eq(P.id, programacionId));
  },
};

/** Desenlace de un corte según el error de `generarInforme` (pura, tabla de §4.4). */
export function resultadoDeCorte(err: unknown): { resultado: ResultadoCorteInforme; avanza: boolean } {
  if (err === null) return { resultado: 'generado', avanza: true };
  if (esUnicidad(err, 'uq_flito_informes_corte_programado')) return { resultado: 'ya_generado', avanza: true };
  if (err instanceof InformeSinDatosError) return { resultado: 'sin_datos', avanza: true };
  if (err instanceof ClienteSinDatosFiscalesError) return { resultado: 'cliente_sin_datos_fiscales', avanza: true };
  if (err instanceof ClienteNoEncontradoError) return { resultado: 'cliente_no_disponible', avanza: true };
  if (err instanceof ModeloNoEncontradoError) return { resultado: 'sin_modelo', avanza: true };
  // Render ocupado o fallido, motor no disponible, S3, BD: se reintenta en el latido siguiente.
  return { resultado: 'error_transitorio', avanza: false };
}

let timer: NodeJS.Timeout | null = null;
let enVuelo = false;
/** S-c4: programación → instante a partir del cual se reintenta tras un fallo transitorio. */
const esperas = new Map<string, number>();

const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

/** Solo tests. */
export function reiniciarEstadoCronInformes(): void {
  enVuelo = false;
  esperas.clear();
}

export interface ResultadoCortes { generados: number; procesados: number; omitidos: number; transitorios: number }

async function procesarCorte(p: ProgramacionActiva, c: Corte, ahora: Date): Promise<{ resultado: ResultadoCorteInforme; avanza: boolean; genero: boolean }> {
  if (!p.modeloValido) return { resultado: 'sin_modelo', avanza: true, genero: false };
  if (await repoCron.existeCorte(p.id, c.desde, c.hasta)) return { resultado: 'ya_generado', avanza: true, genero: false };
  try {
    await generarInforme({
      companiaId: p.companiaId, modeloId: p.modeloId, desde: c.desde, hasta: c.hasta, origen: 'programado',
      programacionId: p.id, usuarioId: null, hoy: relojBogota(ahora).dia,
    });
    return { ...resultadoDeCorte(null), genero: true };
  } catch (e) {
    const r = resultadoDeCorte(e);
    if (!r.avanza) {
      log.warn({ programacionId: p.id, companiaId: p.companiaId, err: nombreDeError(e) }, 'corte de informe: fallo transitorio');
    }
    return { ...r, genero: true };
  }
}

/** Fase 1. `null` si otra instancia tiene el candado. */
export async function generarCortesVencidos(ahora: Date): Promise<ResultadoCortes | null> {
  return withLock(LOCK_CORTES_INFORMES, LOCK_TTL_CORTES_INFORMES_MS, async () => {
    const r: ResultadoCortes = { generados: 0, procesados: 0, omitidos: 0, transitorios: 0 };
    for (const p of await repoCron.programacionesActivas()) {
      const espera = esperas.get(p.id);
      if (espera !== undefined && espera > ahora.getTime()) continue;
      try {
        const { vencidos, ultimoOmitido } = cortesVencidos(p, p, ahora);
        if (ultimoOmitido) {
          await repoCron.avanzar(p.id, ultimoOmitido.disparo, 'cortes_omitidos');
          r.omitidos++;
        }
        for (const c of vencidos) {
          // S-c3: el tope cuenta generaciones intentadas (IA + render), no los pre-chequeos baratos.
          if (p.modeloValido && r.generados >= GENERACIONES_POR_LATIDO) break;
          const d = await procesarCorte(p, c, ahora);
          if (d.genero) r.generados++;
          r.procesados++;
          if (!d.avanza) {
            await repoCron.marcarTransitorio(p.id);
            esperas.set(p.id, ahora.getTime() + ESPERA_TRANSITORIO_MS);
            r.transitorios++;
            break;
          }
          esperas.delete(p.id);
          await repoCron.avanzar(p.id, c.disparo, d.resultado);
        }
      } catch (e) {
        // Una programación con un dato raro no frena a las demás.
        log.error({ host: HOST_ID, programacionId: p.id, err: nombreDeError(e) }, 'cortes de informes: falló una programación');
      }
      if (r.generados >= GENERACIONES_POR_LATIDO) break;
    }
    return r;
  });
}

export async function latidoInformes(ahora: Date = new Date()): Promise<{
  resultado: 'en_vuelo' | 'corrida' | 'fallo';
  cortes?: ResultadoCortes | null;
  drenado?: ResultadoDrenajeInformes;
  retenidas?: number;
}> {
  if (enVuelo) return { resultado: 'en_vuelo' };
  enVuelo = true;
  try {
    const cortes = await generarCortesVencidos(ahora);
    const drenado = await drenarColaInformes();
    const retenidas = await repoOutbox.retener(ahora);
    if ((cortes?.procesados ?? 0) > 0 || (cortes?.omitidos ?? 0) > 0 || drenado.tomadas > 0 || drenado.agotadas > 0
      || retenidas > 0 || drenado.bloqueado === 'sin_smtp' || drenado.bloqueado === 'sin_remitente') {
      log.info({ host: HOST_ID, cortes, ...drenado, retenidas }, 'cron de informes');
    }
    return { resultado: 'corrida', cortes, drenado, retenidas };
  } catch (e) {
    log.error({ host: HOST_ID, err: nombreDeError(e) }, 'cron de informes falló');
    return { resultado: 'fallo' };
  } finally {
    enVuelo = false;
  }
}

export function startInformesCron(): void {
  if (timer) return;
  if (!env.INFORMES_CRON) {
    log.info({ host: HOST_ID }, 'cron de informes APAGADO (INFORMES_CRON)');
    return;
  }
  log.info({ host: HOST_ID, intervalS: env.INFORMES_CRON_TICK_MS / 1000, zona: 'America/Bogota' }, 'cron de informes ACTIVO');
  timer = setInterval(() => {
    void latidoInformes().catch((e) => log.error({ host: HOST_ID, err: nombreDeError(e) }, 'latido de informes'));
  }, env.INFORMES_CRON_TICK_MS);
  timer.unref();
}

export function stopInformesCron(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
    log.info('cron de informes detenido');
  }
}
