/**
 * Épica #14713 (ADR-0055 §6, decisión 4 del humano) — la clase del vehículo desde FLIT.
 *
 * FLIT 1 manda la clase en el campo `clase` del reporte y el adaptador no la leía: sin ella la regla de motos ≤125 cc
 * del impuesto no reconoce ninguna moto de FLIT 1. Ahora `aTramite` la lee (con el tope de `vehicle_class`, 50),
 * `setVehiculoDesdeFlit` la escribe cuando trae valor (sobrescribe: FLIT manda, en FLIT 1 y en FLIT 2) y
 * `soloSiCambia` (FLIT 1) la compara.
 */
import { describe, it, expect, vi } from 'vitest';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { chain } from '../helpers/db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));

const { aTramite } = await import('../../src/modules/flito-sync/flit-http.adapter.js');
const { setVehiculoDesdeFlit, rellenoVehiculoDesdeFlit, upsertVehiculo, COLUMNAS_VEHICULO_FLIT } =
  await import('../../src/modules/flito-sync/flito-sync.service.js');
type VehiculoFlit = Parameters<typeof setVehiculoDesdeFlit>[0];

const base: VehiculoFlit = {
  vin: '9FKTEST0000000002', placa: 'ABC12D', marca: null, linea: null, cilindraje: '110', carroceria: null,
  tipoServicio: 'Particular', numMotor: null, numSerie: null, compradores: [],
};

describe('FLIT 1 · el adaptador lee `clase`', () => {
  it('la trae recortada; vacía o ausente → null', () => {
    expect(aTramite({ Id: 'F-1', clase: '  MOTOCICLETA ' }).clase).toBe('MOTOCICLETA');
    expect(aTramite({ Id: 'F-1', clase: '   ' }).clase).toBeNull();
    expect(aTramite({ Id: 'F-1' }).clase).toBeNull();
  });

  it('más larga que `vehicle_class` (50) → se descarta a null con warn, sin el valor en el log', () => {
    logMock.warn.mockClear();
    expect(aTramite({ Id: 'F-2', clase: 'X'.repeat(51) }).clase).toBeNull();
    expect(logMock.warn).toHaveBeenCalledWith({ idFlit: 'F-2', campo: 'clase', longitud: 51, max: 50 }, expect.any(String));
    expect(aTramite({ Id: 'F-3', clase: 'X'.repeat(50) }).clase).toBe('X'.repeat(50));
  });
});

describe('`setVehiculoDesdeFlit` · la clase sobrescribe con valor, sin valor no borra', () => {
  it('FLIT 1 con clase → `vehicleClass` en el SET', () => {
    expect(setVehiculoDesdeFlit({ ...base, clase: 'MOTOCICLETA' })).toMatchObject({ vehicleClass: 'MOTOCICLETA' });
  });

  it('sin clase (null o ausente) → la clave no va al SET (no borra la guardada)', () => {
    expect(setVehiculoDesdeFlit({ ...base, clase: null })).not.toHaveProperty('vehicleClass');
    expect(setVehiculoDesdeFlit(base)).not.toHaveProperty('vehicleClass');
  });

  it('FLIT 2 también sobrescribe: la clase sale del relleno coalesce (Bug #14491) y va por el SET', () => {
    const tf = { ...base, clase: 'MOTOCICLETA', modeloAno: 2024, capacidad: '2' };
    expect(rellenoVehiculoDesdeFlit(tf)).not.toHaveProperty('vehicleClass');
    expect(setVehiculoDesdeFlit(tf)).toMatchObject({ vehicleClass: 'MOTOCICLETA' });
  });

  it('`COLUMNAS_VEHICULO_FLIT` incluye la clase (lo que compara `soloSiCambia`)', () => {
    expect(COLUMNAS_VEHICULO_FLIT).toHaveProperty('vehicleClass');
    expect(COLUMNAS_VEHICULO_FLIT.vehicleClass.name).toBe('vehicle_class');
  });
});

describe('`upsertVehiculo` con `soloSiCambia` (FLIT 1)', () => {
  function txMock(guardado: Record<string, unknown>) {
    const sets: Record<string, unknown>[] = [];
    const select = vi.fn()
      .mockReturnValueOnce(chain([{ id: 7 }]))   // existente por VIN
      .mockReturnValueOnce(chain([guardado]));   // columnas que escribe FLIT
    const update = vi.fn(() => {
      const c = chain([]) as unknown as Record<string, unknown>;
      c.set = (v: Record<string, unknown>) => { sets.push(v); return c; };
      return c;
    });
    return { tx: { select, update }, sets, update };
  }
  const guardadoIgual = {
    plate: 'ABC12D', brand: null, model: null, ownerName: null, ownerDocument: null,
    cilindraje: '110', carroceria: null, tipoServicio: 'Particular', numMotor: null, numSerie: null,
  };

  it('la clase cambió en FLIT → el parche la lleva (y solo a ella)', async () => {
    const { tx, sets } = txMock({ ...guardadoIgual, vehicleClass: 'AUTOMOVIL' });
    await upsertVehiculo(tx as never, { ...base, clase: 'MOTOCICLETA' }, null, { soloSiCambia: true });
    expect(sets).toHaveLength(1);
    const { updatedAt, ...parche } = sets[0];
    expect(updatedAt).toBeInstanceOf(Date);
    expect(parche).toEqual({ vehicleClass: 'MOTOCICLETA' });
  });

  it('misma clase → sin UPDATE', async () => {
    const { tx, update } = txMock({ ...guardadoIgual, vehicleClass: 'MOTOCICLETA' });
    await upsertVehiculo(tx as never, { ...base, clase: 'MOTOCICLETA' }, null, { soloSiCambia: true });
    expect(update).not.toHaveBeenCalled();
  });
});
