// Épica #14596, bloque 5 (diseño slim D6) — el estado visible de la corrida del detector.
//
// `consolidarCorrida` y `motivoReintentoNoDisponible` son puras: se ejercen sin base. La lectura
// `leerUltimaCorridaDetector` va contra el mock keyed por tabla, en el orden real de sus cuatro consultas
// (día máximo, agregado del día, fila del último intento, filas del día). Datos SINTÉTICOS: solo conteos.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { UltimaCorridaDetectorAdquirido } from '@operaciones/shared-types';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({
  db: kdb.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
// El cron (de donde sale `leerEstadoDelDia`) importa el recorrido; aquí no se recorre nada.
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: vi.fn(),
}));

const { consolidarCorrida, motivoReintentoNoDisponible, leerUltimaCorridaDetector } = await import(
  '../../src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.js'
);
const { LATIDO_CADUCO_MS } = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.avance.js');

type Fila = Parameters<typeof consolidarCorrida>[0][number];

const AHORA = new Date('2026-09-04T15:00:00.000Z'); // 10:00 de Bogotá
const HOY = '2026-09-04';
const CORRIDAS = 'flito_soat_verificacion_corridas';

/** Una fila de intento cerrada sin falla; se pisa lo que el caso necesite. */
function fila(p: Partial<Fila>): Fila {
  return {
    intento: 1, manual: false, estado: 'en_curso', total: 10, verificados: 4, adquiridos: 1, fallidos: 6,
    iniciadaEn: new Date('2026-09-04T05:10:00Z'), cerradaEn: new Date('2026-09-04T05:30:00Z'),
    latidoEn: new Date('2026-09-04T05:30:00Z'), falloInterno: false, totalSoat: null, totalDerechos: null,
    ...p,
  };
}

/** Una corrida del DTO, disponible por defecto (hoy, en curso, con pendientes). */
function corrida(p: Partial<UltimaCorridaDetectorAdquirido> = {}): UltimaCorridaDetectorAdquirido {
  return {
    dia: HOY, estado: 'en_curso', verificados: 4, sinVerificar: 6, proximoIntentoEn: null,
    ejecutando: false, intentoEnEjecucion: null,
    conteos: { procesados: 10, adquiridos: 1, sinRegistro: 3, sinRespuesta: 6 },
    universo: null, falloInterno: false, reintentoManualDisponible: true, desglose: null,
    ...p,
  };
}

describe('consolidarCorrida — ejecutando y falla interna (RN-AV3)', () => {
  it('sin filas → valores neutros', () => {
    expect(consolidarCorrida([], AHORA)).toEqual({
      ejecutando: false, intentoEnEjecucion: null, conteos: null, universo: null, falloInterno: false, desglose: null,
    });
  });

  it('abierta con latido reciente → ejecutando, con tipo y arranque; universo solo en la corrida inicial', () => {
    const viva = fila({
      cerradaEn: null, total: 25, verificados: 5, fallidos: 1, adquiridos: 2,
      iniciadaEn: new Date('2026-09-04T14:40:00Z'), latidoEn: new Date(AHORA.getTime() - 60_000),
    });
    const c = consolidarCorrida([viva], AHORA);
    expect(c).toMatchObject({
      ejecutando: true, falloInterno: false, universo: 25,
      intentoEnEjecucion: { tipo: 'corrida', inicio: '2026-09-04T14:40:00.000Z' },
    });
    // Intento 1 en vuelo: «el RUNT no respondió» es lo que lleva este intento.
    expect(c.conteos).toEqual({ procesados: 6, adquiridos: 2, sinRegistro: 3, sinRespuesta: 1 });
  });

  it('abierta con el latido CADUCADO (> 10 min) → no ejecuta y es falla interna (el proceso murió)', () => {
    const muerta = fila({ cerradaEn: null, latidoEn: new Date(AHORA.getTime() - LATIDO_CADUCO_MS - 1) });
    // MUTANTE — no derivar la falla del latido caducado: el panel diría «en ejecución» para siempre.
    expect(consolidarCorrida([muerta], AHORA)).toMatchObject({ ejecutando: false, falloInterno: true, intentoEnEjecucion: null });
  });

  it('abierta SIN latido (código anterior) usa `iniciada_en` como último signo de vida', () => {
    const reciente = fila({ cerradaEn: null, latidoEn: null, iniciadaEn: new Date(AHORA.getTime() - 5 * 60_000) });
    expect(consolidarCorrida([reciente], AHORA).ejecutando).toBe(true);
    const vieja = fila({ cerradaEn: null, latidoEn: null, iniciadaEn: new Date(AHORA.getTime() - 11 * 60_000) });
    expect(consolidarCorrida([vieja], AHORA)).toMatchObject({ ejecutando: false, falloInterno: true });
  });

  it('cerrada con `fallo_interno` → falla interna aunque haya cerrado', () => {
    expect(consolidarCorrida([fila({ falloInterno: true })], AHORA).falloInterno).toBe(true);
  });

  it('el tipo se DERIVA: manual → reintento_manual; intento > 1 → reintento_automatico', () => {
    const vivo = { cerradaEn: null, latidoEn: new Date(AHORA.getTime() - 1000) };
    expect(consolidarCorrida([fila({}), fila({ intento: 2, manual: true, ...vivo })], AHORA).intentoEnEjecucion?.tipo)
      .toBe('reintento_manual');
    expect(consolidarCorrida([fila({}), fila({ intento: 2, ...vivo })], AHORA)).toMatchObject({
      intentoEnEjecucion: { tipo: 'reintento_automatico' }, universo: null,
    });
  });
});

describe('consolidarCorrida — los cuatro conteos del día', () => {
  it('suma adquiridos y «sin registro» sobre el día; «sin respuesta» del último intento cerrado', () => {
    const filas = [
      fila({ intento: 2, verificados: 3, adquiridos: 1, fallidos: 3, total: 6 }),
      fila({ intento: 1, verificados: 4, adquiridos: 2, fallidos: 6, total: 10 }),
    ];
    // Ordena por `intento` en JS: el último es el 2 aunque llegue primero.
    expect(consolidarCorrida(filas, AHORA).conteos).toEqual({ procesados: 10, adquiridos: 3, sinRegistro: 4, sinRespuesta: 3 });
  });

  it('reintento en vuelo sin total fijado: «sin respuesta» parte de los fallidos del intento anterior y baja', () => {
    const filas = [
      fila({ intento: 1, verificados: 4, adquiridos: 1, fallidos: 6 }),
      fila({ intento: 2, manual: true, total: 0, verificados: 2, adquiridos: 1, fallidos: 0, cerradaEn: null, latidoEn: AHORA }),
    ];
    expect(consolidarCorrida(filas, AHORA).conteos).toEqual({ procesados: 10, adquiridos: 2, sinRegistro: 4, sinRespuesta: 4 });
  });

  it('una falla interna en un reintento no infla «sin respuesta»: lo no resuelto de su base', () => {
    const filas = [
      fila({ intento: 1, verificados: 4, adquiridos: 0, fallidos: 6 }),
      fila({ intento: 2, total: 6, verificados: 1, adquiridos: 0, fallidos: 0, falloInterno: true }),
    ];
    expect(consolidarCorrida(filas, AHORA)).toMatchObject({ falloInterno: true, conteos: { sinRespuesta: 5 } });
  });

  it('una fila anterior a la 0333 (`adquiridos` NULL) deja el día sin desglose', () => {
    expect(consolidarCorrida([fila({ adquiridos: null })], AHORA).conteos).toBeNull();
  });
});

describe('motivoReintentoNoDisponible — una sola regla, en orden', () => {
  it.each([
    ['apagado', false, corrida()],
    ['ya_en_ejecucion', true, corrida({ ejecutando: true })],
    ['sin_corrida_hoy', true, null],
    ['sin_corrida_hoy', true, corrida({ dia: '2026-09-03' })],
    ['fallo_interno', true, corrida({ falloInterno: true })],
    ['sin_pendientes', true, corrida({ estado: 'completa' })],
    ['sin_pendientes', true, corrida({ conteos: { procesados: 10, adquiridos: 1, sinRegistro: 9, sinRespuesta: 0 } })],
    ['sin_pendientes', true, corrida({ conteos: null, sinVerificar: 0 })],
  ] as const)('%s', (codigo, encendido, c) => {
    expect(motivoReintentoNoDisponible(encendido, c, HOY)).toBe(codigo);
  });

  it('apagado manda sobre todo lo demás (también con una corrida en ejecución)', () => {
    // MUTANTE — mirar `ejecutando` antes que el interruptor: devolvería ya_en_ejecucion con el detector apagado.
    expect(motivoReintentoNoDisponible(false, corrida({ ejecutando: true, falloInterno: true }), HOY)).toBe('apagado');
  });

  it('hoy, en curso, con pendientes y encendido → disponible (null); sin conteos usa `sinVerificar`', () => {
    expect(motivoReintentoNoDisponible(true, corrida(), HOY)).toBeNull();
    expect(motivoReintentoNoDisponible(true, corrida({ conteos: null, sinVerificar: 3 }), HOY)).toBeNull();
  });
});

describe('leerUltimaCorridaDetector — lo que ven el GET, los PUT y el POST', () => {
  beforeEach(() => { kdb.reset(); });

  /** Las cuatro consultas, en su orden real: día máximo, agregado, fila del último intento, filas del día. */
  function diaConPendientes(dia: string = HOY): void {
    kdb.when
      .selectOnce(CORRIDAS, [{ dia }])
      .selectOnce(CORRIDAS, [{
        ultimoIntento: 1, verificados: 4, corridas: 1, intentosAutomaticos: 1, anclaAutomatica: '2026-09-04T05:10:00.000Z',
      }])
      .selectOnce(CORRIDAS, [{ estado: 'en_curso', fallidos: 6, iniciadaEn: new Date('2026-09-04T05:10:00Z'), cerradaEn: new Date('2026-09-04T05:30:00Z') }])
      .selectOnce(CORRIDAS, [fila({})]);
  }

  it('encendido: próximo intento anunciado, conteos y reintento disponible', async () => {
    diaConPendientes();
    const c = await leerUltimaCorridaDetector(true, AHORA);
    expect(c).toEqual({
      dia: HOY, estado: 'en_curso', verificados: 4, sinVerificar: 6, proximoIntentoEn: '2026-09-04T06:10:00.000Z',
      ejecutando: false, intentoEnEjecucion: null,
      conteos: { procesados: 10, adquiridos: 1, sinRegistro: 3, sinRespuesta: 6 },
      universo: null, falloInterno: false, reintentoManualDisponible: true, desglose: null,
    });
  });

  it('H5 — apagado: `proximoIntentoEn` null y sin reintento manual', async () => {
    diaConPendientes();
    const c = await leerUltimaCorridaDetector(false, AHORA);
    // MUTANTE — no forzar el null con el detector apagado: la UI anunciaría un intento que no ocurrirá.
    expect(c).toMatchObject({ proximoIntentoEn: null, reintentoManualDisponible: false });
  });

  it('bloque 6 (D4) — corrida de hoy con la hora ya vencida → `proximoIntentoEn` se devuelve tal cual (en el pasado)', async () => {
    diaConPendientes();
    const c = await leerUltimaCorridaDetector(true, AHORA);
    // 06:10Z son las 01:10 de Bogotá y AHORA son las 10:00: vencido, lo lanza el próximo latido del cron.
    expect(c!.proximoIntentoEn).toBe('2026-09-04T06:10:00.000Z');
    expect(Date.parse(c!.proximoIntentoEn!)).toBeLessThan(AHORA.getTime());
  });

  it('bloque 6 (D4) — corrida en curso de un día ANTERIOR → `proximoIntentoEn` null (el cron nunca la retoma)', async () => {
    diaConPendientes(HOY);
    const delDiaSiguiente = new Date('2026-09-05T15:00:00.000Z'); // 10:00 de Bogotá del 5
    const c = await leerUltimaCorridaDetector(true, delDiaSiguiente);
    expect(c).toMatchObject({ dia: HOY, estado: 'en_curso', proximoIntentoEn: null, reintentoManualDisponible: false });
  });

  it('nunca corrió → null', async () => {
    kdb.when.selectOnce(CORRIDAS, [{ dia: null }]);
    expect(await leerUltimaCorridaDetector(true, AHORA)).toBeNull();
  });
});

describe('bloque 6b — desglose del ÚLTIMO intento (0337)', () => {
  beforeEach(() => { kdb.reset(); });

  it('sale de la fila de mayor `intento`, no de la primera ni de una suma', () => {
    const filas = [
      fila({ intento: 2, totalSoat: 90, totalDerechos: 2300 }),
      fila({ intento: 1, totalSoat: 94, totalDerechos: 2332 }),
    ];
    // MUTANTE — tomar la primera fila o sumar los intentos: el desglose no sería el del último intento.
    expect(consolidarCorrida(filas, AHORA).desglose).toEqual({ soat: 90, derechos: 2300 });
  });

  it('con las dos columnas NULL (fila anterior a la 0337) → `null`', () => {
    expect(consolidarCorrida([fila({ intento: 1, totalSoat: 94, totalDerechos: 2332 }), fila({ intento: 2 })], AHORA).desglose)
      .toBeNull();
  });

  it('una sola columna NULL → la otra se conserva y la ausente cuenta como cero', () => {
    expect(consolidarCorrida([fila({ totalSoat: 4, totalDerechos: null })], AHORA).desglose).toEqual({ soat: 4, derechos: 0 });
  });

  it('`leerUltimaCorridaDetector` entrega el desglose del último intento en el DTO', async () => {
    kdb.when
      .selectOnce(CORRIDAS, [{ dia: HOY }])
      .selectOnce(CORRIDAS, [{
        ultimoIntento: 2, verificados: 4, corridas: 2, intentosAutomaticos: 2, anclaAutomatica: '2026-09-04T05:10:00.000Z',
      }])
      .selectOnce(CORRIDAS, [{ estado: 'en_curso', fallidos: 6, iniciadaEn: new Date('2026-09-04T06:10:00Z'), cerradaEn: new Date('2026-09-04T06:30:00Z') }])
      .selectOnce(CORRIDAS, [
        fila({ intento: 1, totalSoat: 94, totalDerechos: 2332 }),
        fila({ intento: 2, totalSoat: 94, totalDerechos: 2331 }),
      ]);
    const c = await leerUltimaCorridaDetector(true, AHORA);
    expect(c!.desglose).toEqual({ soat: 94, derechos: 2331 });
  });
});
