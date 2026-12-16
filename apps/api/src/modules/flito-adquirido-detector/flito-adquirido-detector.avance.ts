// FLITO adquirido — avance EN VIVO y latido de un intento del detector (Épica #14596, bloque 5, diseño
// slim D2).
//
// Es el TERCER escritor de la fila de `flito_soat_verificacion_corridas` (los otros dos son la escritura
// de entrada y la de cierre de `guardarEstadoDelDia`, en el cron). Escribe por la llave exacta
// `(dia, intento)` y solo columnas de avance: `total`, `verificados`, `adquiridos`, `fallidos`,
// `latido_en` y, si se fijó, el desglose del universo `total_soat` / `total_derechos` (bloque 6b, 0337). Nunca `estado`, `iniciada_en`, `cerrada_en` ni `motivos`: eso es del cierre.
//
// RN-AV1  El avance es INFORMATIVO. Si un volcado falla, falla ABIERTO: un `log.warn` con el NOMBRE del
//         error (nunca el mensaje, AC7) y el recorrido sigue. Lo que manda es el cierre.
// RN-AV2  El latido es un TEMPORIZADOR aparte (60 s), no la tanda: una tanda de 20 con el RUNT lento
//         puede pasar de 10 min, y una corrida viva y lenta se leería como falla interna. El
//         temporizador prueba que el proceso vive, no que avanza.
// RN-AV3  Una fila abierta (`cerrada_en IS NULL`) cuyo último signo de vida
//         (`coalesce(latido_en, iniciada_en)`) tiene más de `LATIDO_CADUCO_MS` es un proceso muerto:
//         se DERIVA como falla interna al leer (`consolidarCorrida`), no se escribe.
//
// Solo conteos: de aquí no sale ningún identificador de vehículo ni de persona.

import { and, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoSoatVerificacionCorridas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';

const log = loggerFor('flito-adquirido-detector-avance');

/** Cada cuánto el intento en vuelo deja su signo de vida (RN-AV2). */
export const LATIDO_INTERVALO_MS = 60_000;

/** Sin signo de vida en este tiempo, el intento abierto se lee como falla interna (RN-AV3). */
export const LATIDO_CADUCO_MS = 10 * 60_000;

/** Lo que el avance acumula. Solo conteos. */
export interface InstantaneaAvance {
  total: number;
  verificados: number;
  adquiridos: number;
  fallidos: number;
}

/** Desglose del universo del intento: cuántos SOAT solicitados y cuántos derechos aprobados (bloque 6b). */
export interface DesgloseTotal {
  soat: number;
  derechos: number;
}

/** Incremento de una tanda. Lo que falte cuenta como cero. */
export interface IncrementoAvance {
  verificados?: number;
  adquiridos?: number;
  fallidos?: number;
}

function nombreDeError(e: unknown): string {
  return e instanceof Error && e.name ? e.name : 'error';
}

/** El avance de UN intento, en memoria, volcado a su fila por llave `(dia, intento)`. */
export class AvanceIntento {
  private total = 0;
  private verificados = 0;
  private adquiridos = 0;
  private fallidos = 0;
  private desglose: DesgloseTotal | null = null;
  private latido: NodeJS.Timeout | null = null;

  constructor(readonly dia: string, readonly intento: number) {}

  /**
   * El universo del intento: censo de SOAT más el de derechos, leídos ANTES de consultar nada. Con
   * `desglose`, cada volcado escribe también `total_soat` y `total_derechos` (bloque 6b); sin él, no los toca.
   */
  fijarTotal(n: number, desglose?: DesgloseTotal): void {
    this.total = Math.max(0, n);
    if (desglose) {
      this.desglose = { soat: Math.max(0, desglose.soat), derechos: Math.max(0, desglose.derechos) };
    }
  }

  sumar(inc: IncrementoAvance): void {
    this.verificados += inc.verificados ?? 0;
    this.adquiridos += inc.adquiridos ?? 0;
    this.fallidos += inc.fallidos ?? 0;
  }

  instantanea(): InstantaneaAvance {
    return { total: this.total, verificados: this.verificados, adquiridos: this.adquiridos, fallidos: this.fallidos };
  }

  private donde() {
    return and(
      eq(flitoSoatVerificacionCorridas.dia, this.dia),
      eq(flitoSoatVerificacionCorridas.intento, this.intento),
    );
  }

  /** Escribe los conteos y el latido. Falla abierto (RN-AV1). */
  async volcar(): Promise<void> {
    try {
      await db.update(flitoSoatVerificacionCorridas)
        .set({
          ...this.instantanea(),
          ...(this.desglose ? { totalSoat: this.desglose.soat, totalDerechos: this.desglose.derechos } : {}),
          latidoEn: new Date(),
        })
        .where(this.donde());
    } catch (e) {
      log.warn(
        { dia: this.dia, intento: this.intento, err: nombreDeError(e) },
        'detector de adquirido: no se pudo volcar el avance del intento; el recorrido sigue',
      );
    }
  }

  /** Un signo de vida, sin tocar los conteos. Falla abierto (RN-AV1). */
  async latir(): Promise<void> {
    try {
      await db.update(flitoSoatVerificacionCorridas)
        .set({ latidoEn: new Date() })
        .where(this.donde());
    } catch (e) {
      log.warn(
        { dia: this.dia, intento: this.intento, err: nombreDeError(e) },
        'detector de adquirido: no se pudo escribir el latido del intento',
      );
    }
  }

  /** Arranca el temporizador del latido (RN-AV2). `unref()`: no retiene el proceso. Idempotente. */
  iniciarLatido(): void {
    if (this.latido) return;
    this.latido = setInterval(() => { void this.latir(); }, LATIDO_INTERVALO_MS);
    this.latido.unref();
  }

  /** Se llama en el `finally` del intento: un latido que sigue después del cierre mentiría. */
  detenerLatido(): void {
    if (this.latido) {
      clearInterval(this.latido);
      this.latido = null;
    }
  }
}
