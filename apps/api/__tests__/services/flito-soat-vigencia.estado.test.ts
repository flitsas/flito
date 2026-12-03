// Épica #14596, bloque 6 (D6, D4-bis) — estado de la verificación de vigencia SOAT para la tarjeta
// Sincronización (`flito-soat-vigencia.estado.ts`): el interruptor más la última corrida de
// `flito_soat_vigencia_corridas`. Datos SINTÉTICOS, solo conteos.
//
// El mock enruta por tabla, no por proyección: las tres consultas de la corrida (max(dia), el agregado del día y
// la fila del último intento) reciben la misma fila, que trae las columnas de las tres.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({
  db: kdb.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/logger.js', () => {
  const l = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {}, child: () => l };
  return { logger: l, loggerFor: () => l };
});

const { leerEstadoVigenciaSoat, leerUltimaCorridaVigencia } = await import(
  '../../src/modules/flito-soat/flito-soat-vigencia.estado.js');

const TABLA = 'flito_soat_vigencia_interruptor';
const CORRIDAS = 'flito_soat_vigencia_corridas';
const DETECTOR_CORRIDAS = 'flito_soat_verificacion_corridas';
const EN = new Date('2026-12-03T14:00:00.000Z');
/** 2026-12-03 10:00 en Bogotá. */
const HOY = new Date('2026-12-03T15:00:00.000Z');

const corrida = (o: Record<string, unknown>) => kdb.when.select(CORRIDAS, [o]);
/** Hoy, intento 1 abierto a las 00:10 de Bogotá con 120 sin respuesta: el reintento vencía a las 01:10. */
const DE_HOY_VENCIDA = {
  dia: '2026-12-03', ultimoIntento: 1, verificados: 2180, corridas: 1, intentosAutomaticos: 1,
  estado: 'en_curso', fallidos: 120, iniciadaEn: new Date('2026-12-03T05:10:00Z'), cerradaEn: new Date('2026-12-03T05:40:00Z'),
};

beforeEach(() => { kdb.reset(); });

describe('D4-bis · proximoIntentoEn', () => {
  it('encendida y corrida de hoy con la hora ya vencida → se devuelve tal cual (en el pasado)', async () => {
    corrida(DE_HOY_VENCIDA);
    const r = await leerUltimaCorridaVigencia(true, HOY);
    expect(r).toEqual({
      dia: '2026-12-03', estado: 'en_curso', verificados: 2180, sinRespuesta: 120,
      proximoIntentoEn: '2026-12-03T06:10:00.000Z',
    });
    expect(Date.parse(r!.proximoIntentoEn!)).toBeLessThan(HOY.getTime());
  });

  it('apagada → null, aunque la corrida sea de hoy y siga en curso', async () => {
    corrida(DE_HOY_VENCIDA);
    expect((await leerUltimaCorridaVigencia(false, HOY))!.proximoIntentoEn).toBeNull();
  });

  it('corrida de un día anterior en curso → null (el cron nunca lanza su reintento)', async () => {
    corrida({ ...DE_HOY_VENCIDA, dia: '2026-12-02', iniciadaEn: new Date('2026-12-02T05:10:00Z') });
    const r = await leerUltimaCorridaVigencia(true, HOY);
    expect(r!.dia).toBe('2026-12-02');
    expect(r!.proximoIntentoEn).toBeNull();
  });
});

describe('conteos y forma del contrato', () => {
  it('nunca corrió (max(dia) nulo) → null', async () => {
    corrida({ dia: null });
    expect(await leerUltimaCorridaVigencia(true, HOY)).toBeNull();
  });

  it('verificados SUMADOS del día y sin respuesta del ÚLTIMO intento', async () => {
    corrida({
      dia: '2026-12-03', ultimoIntento: 4, verificados: 2290, corridas: 4, intentosAutomaticos: 4,
      estado: 'parcial', fallidos: 10, iniciadaEn: new Date('2026-12-03T08:10:00Z'), cerradaEn: new Date('2026-12-03T08:20:00Z'),
    });
    expect(await leerUltimaCorridaVigencia(true, HOY)).toEqual({
      dia: '2026-12-03', estado: 'parcial', verificados: 2290, sinRespuesta: 10, proximoIntentoEn: null,
    });
  });

  it('lee SU tabla de corridas, no la del detector', async () => {
    kdb.when.select(DETECTOR_CORRIDAS, [{ ...DE_HOY_VENCIDA, verificados: 94 }]);
    corrida({ dia: null });
    expect(await leerUltimaCorridaVigencia(true, HOY)).toBeNull();
  });

  it('el estado compone el interruptor de la vigencia con su última corrida; claves exactas', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo' }]);
    corrida(DE_HOY_VENCIDA);
    const r = await leerEstadoVigenciaSoat(HOY);
    expect(Object.keys(r).sort()).toEqual(['actualizadoEn', 'actualizadoPor', 'encendido', 'hora', 'ultimaCorrida']);
    expect(Object.keys(r.ultimaCorrida!).sort()).toEqual(['dia', 'estado', 'proximoIntentoEn', 'sinRespuesta', 'verificados']);
    expect(r).toMatchObject({ encendido: true, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo' });
  });
});
