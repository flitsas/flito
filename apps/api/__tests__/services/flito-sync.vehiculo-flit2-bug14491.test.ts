/**
 * Bug #14491 — año-modelo y capacidad de FLIT 2 llegan a `vehicles` (`year`, `pasajeros_sentados`) SOLO
 * cuando la columna está vacía (`coalesce(columna, valor)`, decisión del humano): nunca pisan lo que ya
 * puso el RUNT, el OCR u otra versión. FLIT 1 no los trae y no cambia.
 *
 * Épica #14713 (decisión 4 del humano): la CLASE sale del relleno. FLIT manda (FLIT 1 y FLIT 2): con
 * valor, `setVehiculoDesdeFlit` la sobrescribe.
 */
import { describe, it, expect, vi } from 'vitest';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { renderizar } from '../helpers/sql-ligado.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));

const { setVehiculoDesdeFlit, rellenoVehiculoDesdeFlit } = await import('../../src/modules/flito-sync/flito-sync.service.js');
type VehiculoFlit = Parameters<typeof setVehiculoDesdeFlit>[0];

const base: VehiculoFlit = {
  vin: '9FKTEST0000000001', placa: 'ZZZ001', marca: 'MAZDA', linea: 'CX-30', cilindraje: '2000', carroceria: 'SUV',
  tipoServicio: 'Particular', numMotor: null, numSerie: null, compradores: [],
};

describe('Bug #14491 · modeloAno / capacidad: solo llenan el vacío', () => {
  it('FLIT 2 con los dos: cada uno es `coalesce(<su columna>, <valor>)`; la clase ya no va en el relleno', () => {
    const r = rellenoVehiculoDesdeFlit({ ...base, clase: 'CAMIONETA', modeloAno: 2024, capacidad: '5' });
    expect(Object.keys(r).sort()).toEqual(['pasajerosSentados', 'year']);
    expect(renderizar(r.year!).sql).toBe('coalesce("vehicles"."year", $1::integer)');
    expect(renderizar(r.year!).params).toEqual([2024]);
    expect(renderizar(r.pasajerosSentados!).sql).toBe('coalesce("vehicles"."pasajeros_sentados", $1)');
    expect(renderizar(r.pasajerosSentados!).params).toEqual(['5']);
  });

  it('año y capacidad NO entran por `setVehiculoDesdeFlit` (que sí pisa); la clase SÍ (Épica #14713: FLIT manda)', () => {
    const set = setVehiculoDesdeFlit({ ...base, clase: 'CAMIONETA', modeloAno: 2024, capacidad: '5' });
    expect(set).toEqual({
      plate: 'ZZZ001', brand: 'MAZDA', model: 'CX-30', cilindraje: '2000', carroceria: 'SUV', tipoServicio: 'Particular',
      vehicleClass: 'CAMIONETA',
    });
  });

  it('FLIT 1 (sin los campos) y FLIT 2 con null: sin relleno', () => {
    expect(rellenoVehiculoDesdeFlit(base)).toEqual({});
    expect(rellenoVehiculoDesdeFlit({ ...base, clase: null, modeloAno: null, capacidad: null })).toEqual({});
  });
});
