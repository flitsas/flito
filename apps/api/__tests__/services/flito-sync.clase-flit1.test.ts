/**
 * Épica #14713 (ADR-0056 §6, decisión 4 del humano) — la clase del vehículo desde FLIT.
 *
 * FLIT 1 manda la clase en el campo `clase` del reporte y el adaptador no la leía: sin ella la regla de motos ≤125 cc
 * del impuesto no reconoce ninguna moto de FLIT 1. Ahora `aTramite` la lee (con el tope de `vehicle_class`, 50),
 * `setVehiculoDesdeFlit` la escribe (FLIT manda, en FLIT 1 y en FLIT 2; desde la decisión 8, vacía explícita la
 * limpia y ausente la conserva) y `soloSiCambia` (FLIT 1) la compara.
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
const { setVehiculoDesdeFlit, upsertVehiculo, COLUMNAS_VEHICULO_FLIT } =
  await import('../../src/modules/flito-sync/flito-sync.service.js');
type VehiculoFlit = Parameters<typeof setVehiculoDesdeFlit>[0];

const base: VehiculoFlit = {
  vin: '9FKTEST0000000002', placa: 'ABC12D', marca: null, linea: null, cilindraje: '110', carroceria: null,
  tipoServicio: 'Particular', numMotor: null, numSerie: null, compradores: [],
};

describe('FLIT 1 · el adaptador lee `clase`', () => {
  it('la trae recortada; vacía → null (limpia); ausente → undefined (conserva) — Épica #14713, decisión 8', () => {
    expect(aTramite({ Id: 'F-1', clase: '  MOTOCICLETA ' }).clase).toBe('MOTOCICLETA');
    expect(aTramite({ Id: 'F-1', clase: '   ' }).clase).toBeNull();
    expect(aTramite({ Id: 'F-1' }).clase).toBeUndefined();
  });

  it('más larga que `vehicle_class` (50) → se descarta (undefined: no borra) con warn, sin el valor en el log', () => {
    logMock.warn.mockClear();
    expect(aTramite({ Id: 'F-2', clase: 'X'.repeat(51) }).clase).toBeUndefined();
    expect(logMock.warn).toHaveBeenCalledWith({ idFlit: 'F-2', campo: 'clase', longitud: 51, max: 50 }, expect.any(String));
    expect(aTramite({ Id: 'F-3', clase: 'X'.repeat(50) }).clase).toBe('X'.repeat(50));
  });
});

describe('`setVehiculoDesdeFlit` · la clase: valor sobrescribe, vacío limpia, ausente conserva', () => {
  it('FLIT 1 con clase → `vehicleClass` en el SET', () => {
    expect(setVehiculoDesdeFlit({ ...base, clase: 'MOTOCICLETA' })).toMatchObject({ vehicleClass: 'MOTOCICLETA' });
  });

  it('clase vacía explícita (null) → `vehicleClass: null` en el SET (Épica #14713, decisión 8)', () => {
    expect(setVehiculoDesdeFlit({ ...base, clase: null })).toHaveProperty('vehicleClass', null);
  });

  it('clase ausente (undefined) → la clave no va al SET (conserva la guardada)', () => {
    expect(setVehiculoDesdeFlit(base)).not.toHaveProperty('vehicleClass');
    expect(setVehiculoDesdeFlit({ ...base, clase: undefined })).not.toHaveProperty('vehicleClass');
  });

  it('FLIT 2 igual: la clase va por el SET, junto al año y la capacidad (ya sin relleno coalesce)', () => {
    const tf = { ...base, clase: 'MOTOCICLETA', modeloAno: 2024, capacidad: '2' };
    expect(setVehiculoDesdeFlit(tf)).toMatchObject({ vehicleClass: 'MOTOCICLETA', year: 2024, pasajerosSentados: '2' });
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
