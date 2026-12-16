/**
 * Bug #14491 — año-modelo y capacidad de FLIT 2 llegan a `vehicles` (`year`, `pasajeros_sentados`). FLIT 1 no los
 * trae y no cambia.
 *
 * Épica #14713 (decisión 8 del humano: «FLIT manda»): dejan de ser un relleno `coalesce(columna, valor)` que solo
 * llenaba la columna vacía. Siguen la convención de tres estados de `flit.port.ts`, como el resto del vehículo:
 * valor → sobrescribe; vacío explícito (`null`) → limpia; ausente (`undefined`) → conserva.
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

const service = await import('../../src/modules/flito-sync/flito-sync.service.js');
const { setVehiculoDesdeFlit, upsertVehiculo, COLUMNAS_VEHICULO_FLIT } = service;
type VehiculoFlit = Parameters<typeof setVehiculoDesdeFlit>[0];

const base: VehiculoFlit = {
  vin: '9FKTEST0000000001', placa: 'ZZZ001', marca: 'MAZDA', linea: 'CX-30', cilindraje: '2000', carroceria: 'SUV',
  tipoServicio: 'Particular', compradores: [],
};

describe('Bug #14491 + Épica #14713 · modeloAno / capacidad: FLIT manda (ya no solo llenan el vacío)', () => {
  it('con valor → `year` y `pasajerosSentados` van al SET como valores, sin coalesce', () => {
    const set = setVehiculoDesdeFlit({ ...base, clase: 'CAMIONETA', modeloAno: 2024, capacidad: '5' });
    expect(set).toEqual({
      plate: 'ZZZ001', brand: 'MAZDA', model: 'CX-30', cilindraje: '2000', carroceria: 'SUV', tipoServicio: 'Particular',
      vehicleClass: 'CAMIONETA', year: 2024, pasajerosSentados: '5',
    });
  });

  it('vacío explícito (null) → limpian la columna', () => {
    expect(setVehiculoDesdeFlit({ ...base, modeloAno: null, capacidad: null })).toMatchObject({ year: null, pasajerosSentados: null });
  });

  it('FLIT 1 (sin los campos: undefined) → no van al SET (conservan)', () => {
    const set = setVehiculoDesdeFlit(base);
    expect(set).not.toHaveProperty('year');
    expect(set).not.toHaveProperty('pasajerosSentados');
  });

  it('el relleno `coalesce` ya no existe; `soloSiCambia` compara también año y capacidad', () => {
    expect(service).not.toHaveProperty('rellenoVehiculoDesdeFlit');
    expect(COLUMNAS_VEHICULO_FLIT.year.name).toBe('year');
    expect(COLUMNAS_VEHICULO_FLIT.pasajerosSentados.name).toBe('pasajeros_sentados');
  });

  it('FLIT 2 · cilindraje, tipo de servicio y clase en tres estados (lo que sale de `aItemFlit2`)', () => {
    const conValor = setVehiculoDesdeFlit({ ...base, cilindraje: '125', tipoServicio: 'Público', clase: 'MOTOCICLETA' });
    expect(conValor).toMatchObject({ cilindraje: '125', tipoServicio: 'Público', vehicleClass: 'MOTOCICLETA' });
    const vacios = setVehiculoDesdeFlit({ ...base, cilindraje: null, tipoServicio: null, clase: null });
    expect(vacios).toMatchObject({ cilindraje: null, tipoServicio: null, vehicleClass: null });
    const ausentes = setVehiculoDesdeFlit({ ...base, cilindraje: undefined, tipoServicio: undefined, clase: undefined });
    for (const k of ['cilindraje', 'tipoServicio', 'vehicleClass']) expect(ausentes).not.toHaveProperty(k);
  });

  it('FLIT 2 (`upsertVehiculo` sin `soloSiCambia`) con año corregido → el UPDATE lo pisa', async () => {
    const sets: Record<string, unknown>[] = [];
    const tx = {
      select: vi.fn().mockReturnValueOnce(chain([{ id: 9 }])),
      update: vi.fn(() => {
        const c = chain([]) as unknown as Record<string, unknown>;
        c.set = (v: Record<string, unknown>) => { sets.push(v); return c; };
        return c;
      }),
    };
    await upsertVehiculo(tx as never, { ...base, modeloAno: 2025, capacidad: null }, null);
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ year: 2025, pasajerosSentados: null });
  });
});
