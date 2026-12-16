// Bug #14491 — `upsertVehiculo` con clase / año / capacidad de FLIT 2, contra Postgres REAL. Desde la Épica
// #14713 (decisión 8: FLIT manda) ya no es un relleno solo-si-vacío: con valor sobrescribe, vacío explícito
// limpia y ausente conserva. Todo corre en una transacción que se revierte al final (no deja filas). Solo
// corre con TEST_DATABASE_URL.

import { describe, it, expect, vi, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';

const URL_BASE = process.env.TEST_DATABASE_URL;
const cliente = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock('../../src/db/client.js', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return { db: {}, getPoolStats: () => ({}) };
  const schema = await import('../../src/db/schema.js');
  const sql = postgres(url, { max: 2, onnotice: () => {} });
  cliente.sql = sql;
  return { db: drizzle(sql, { schema }), getPoolStats: () => ({}) };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

class Revertir extends Error {}
type Db = typeof import('../../src/db/client.js')['db'];

describe.skipIf(!URL_BASE)('upsertVehiculo · FLIT manda en clase / año / capacidad (Bug #14491, Épica #14713)', () => {
  afterAll(async () => { await (cliente.sql as postgres.Sql | null)?.end(); });

  const VIN = 'ZZZBUG14491000001';
  const tf = (over: Record<string, unknown> = {}) => ({
    vin: VIN, placa: null, marca: 'MAZDA', linea: 'CX-30', cilindraje: '2000', carroceria: null, tipoServicio: null,
    numMotor: null, numSerie: null, compradores: [], ...over,
  });

  /** Corre `cuerpo` en una transacción y la revierte siempre. */
  async function enTransaccion(cuerpo: (tx: Db) => Promise<void>): Promise<void> {
    const { db } = await import('../../src/db/client.js');
    await expect(db.transaction(async (tx) => { await cuerpo(tx as unknown as Db); throw new Revertir(); })).rejects.toBeInstanceOf(Revertir);
  }

  it('con las tres columnas en NULL, FLIT 2 las llena', async () => {
    const { upsertVehiculo } = await import('../../src/modules/flito-sync/flito-sync.service.js');
    const { vehicles } = await import('../../src/db/schema.js');
    await enTransaccion(async (tx) => {
      const id = await upsertVehiculo(tx as never, tf(), null);
      await upsertVehiculo(tx as never, tf({ clase: 'CAMIONETA', modeloAno: 2024, capacidad: '5' }), null);
      const [v] = await tx
        .select({ c: vehicles.vehicleClass, y: vehicles.year, p: vehicles.pasajerosSentados }).from(vehicles).where(eq(vehicles.id, id));
      expect(v).toEqual({ c: 'CAMIONETA', y: 2024, p: '5' });
    });
  });

  // Épica #14713 (decisión 8): FLIT manda — año y capacidad dejan el relleno coalesce y se SOBRESCRIBEN, como la clase.
  it('con valor previo, FLIT 2 sobrescribe año, capacidad, clase y cilindraje (FLIT manda)', async () => {
    const { upsertVehiculo } = await import('../../src/modules/flito-sync/flito-sync.service.js');
    const { vehicles } = await import('../../src/db/schema.js');
    await enTransaccion(async (tx) => {
      const id = await upsertVehiculo(tx as never, tf({ clase: 'AUTOMOVIL', modeloAno: 2020, capacidad: '4' }), null);
      await upsertVehiculo(tx as never, tf({ cilindraje: '1600', clase: 'CAMIONETA', modeloAno: 2024, capacidad: '5' }), null);
      const [v] = await tx
        .select({ c: vehicles.vehicleClass, y: vehicles.year, p: vehicles.pasajerosSentados, cil: vehicles.cilindraje })
        .from(vehicles).where(eq(vehicles.id, id));
      expect(v).toEqual({ c: 'CAMIONETA', y: 2024, p: '5', cil: '1600' });
    });
  });

  it('vacío explícito (null) limpia la columna en FLIT 2 y en FLIT 1 (`soloSiCambia`); la placa no se borra', async () => {
    const { upsertVehiculo } = await import('../../src/modules/flito-sync/flito-sync.service.js');
    const { vehicles } = await import('../../src/db/schema.js');
    await enTransaccion(async (tx) => {
      const id = await upsertVehiculo(tx as never, tf({ placa: 'ZZZ491', tipoServicio: 'Particular', clase: 'AUTOMOVIL', modeloAno: 2020, capacidad: '4' }), null);
      // FLIT 2: año, capacidad y clase vacíos.
      await upsertVehiculo(tx as never, tf({ placa: null, clase: null, modeloAno: null, capacidad: null }), null);
      // FLIT 1: cilindraje y tipo de servicio vacíos.
      await upsertVehiculo(tx as never, tf({ placa: null, cilindraje: null, tipoServicio: null }), null, { soloSiCambia: true });
      const [v] = await tx
        .select({
          pl: vehicles.plate, c: vehicles.vehicleClass, y: vehicles.year, p: vehicles.pasajerosSentados,
          cil: vehicles.cilindraje, ts: vehicles.tipoServicio,
        })
        .from(vehicles).where(eq(vehicles.id, id));
      expect(v).toEqual({ pl: 'ZZZ491', c: null, y: null, p: null, cil: null, ts: null });
    });
  });

  it('FLIT 1 (sin los campos) no toca lo guardado', async () => {
    const { upsertVehiculo } = await import('../../src/modules/flito-sync/flito-sync.service.js');
    const { vehicles } = await import('../../src/db/schema.js');
    await enTransaccion(async (tx) => {
      const id = await upsertVehiculo(tx as never, tf({ clase: 'AUTOMOVIL', modeloAno: 2020, capacidad: '4' }), null);
      await upsertVehiculo(tx as never, tf(), null, { soloSiCambia: true });
      await upsertVehiculo(tx as never, tf(), null);
      const [v] = await tx
        .select({ c: vehicles.vehicleClass, y: vehicles.year, p: vehicles.pasajerosSentados }).from(vehicles).where(eq(vehicles.id, id));
      expect(v).toEqual({ c: 'AUTOMOVIL', y: 2020, p: '4' });
    });
  });
});
