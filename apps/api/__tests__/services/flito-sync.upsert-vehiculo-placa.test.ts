// Bug #15288 — upsertVehiculo: VIN → placa (vin IS NULL, id asc) → INSERT con vin NULL.
// Nunca persiste `''`. Fusión SET vin solo si la fila de esa placa tiene vin NULL.
// Datos sintéticos: VIN `9FKTEST…`, placas `ZZZ…`. Sin PII.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../helpers/db.js';

vi.mock('../../src/db/client.js', () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));

const { upsertVehiculo } = await import('../../src/modules/flito-sync/flito-sync.service.js');

const VIN_A = '9FKTEST0000000001';
const VIN_B = '9FKTEST0000000002';
const PLACA = 'ZZZ001';

function tf(over: Record<string, unknown> = {}) {
  return { vin: null as string | null, placa: null as string | null, compradores: [], ...over };
}

function txCaptura(selects: unknown[][]) {
  const cola = [...selects];
  const inserts: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  let nextId = 1;
  const tx = {
    select: vi.fn(() => chain(cola.shift() ?? [])),
    insert: vi.fn(() => {
      const c: Record<string, unknown> = {};
      c.values = (v: Record<string, unknown>) => { inserts.push(v); return c; };
      c.returning = () => chain([{ id: nextId++ }]);
      return c;
    }),
    update: vi.fn(() => {
      const c = chain([]) as unknown as Record<string, unknown>;
      c.set = (v: Record<string, unknown>) => { updates.push(v); return c; };
      c.where = () => c;
      return c;
    }),
  };
  return { tx, inserts, updates };
}

beforeEach(() => { vi.clearAllMocks(); });

describe('Bug #15288 · upsertVehiculo por VIN / placa / stub', () => {
  it('sin VIN y sin placa: cada alta es su propia fila (no colapsa en `\'\'`)', async () => {
    const { tx, inserts } = txCaptura([]);
    const a = await upsertVehiculo(tx as never, tf({ vin: null }), null);
    const b = await upsertVehiculo(tx as never, tf({ vin: '' }), null);
    expect(a).not.toBe(b);
    expect(inserts).toHaveLength(2);
    expect(inserts[0]?.vin).toBeNull();
    expect(inserts[1]?.vin).toBeNull();
    expect(tx.select).not.toHaveBeenCalled();
  });

  it('nunca persiste vin vacío: blanco → NULL y no busca por VIN', async () => {
    const { tx, inserts } = txCaptura([]);
    await upsertVehiculo(tx as never, tf({ vin: '   ' }), null);
    expect(inserts[0]?.vin).toBeNull();
    expect(tx.select).not.toHaveBeenCalled();
  });

  it('dos altas misma placa, sin VIN → un vehicles (reusa la fila con vin NULL)', async () => {
    const { tx, inserts, updates } = txCaptura([[], [], [{ id: 4, vin: null }]]);
    const primero = await upsertVehiculo(tx as never, tf({ placa: PLACA }), null);
    const segundo = await upsertVehiculo(tx as never, tf({ placa: PLACA }), null);
    expect(primero).toBe(1);
    expect(segundo).toBe(4);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({ vin: null, plate: PLACA });
    expect(updates).toHaveLength(1);
  });

  it('llega VIN sobre placa con vin IS NULL → SET vin, no INSERT', async () => {
    const { tx, inserts, updates } = txCaptura([[], [{ id: 4, vin: null }]]);
    const id = await upsertVehiculo(tx as never, tf({ vin: VIN_A, placa: PLACA }), null);
    expect(id).toBe(4);
    expect(inserts).toHaveLength(0);
    expect(updates[0]).toMatchObject({ vin: VIN_A, plate: PLACA });
  });

  it('misma placa con otro VIN ya guardado → INSERT, no pisar', async () => {
    const { tx, inserts, updates } = txCaptura([[], [], [{ id: 4, vin: VIN_A }]]);
    const id = await upsertVehiculo(tx as never, tf({ vin: VIN_B, placa: PLACA }), null);
    expect(id).toBe(1);
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.vin).toBe(VIN_B);
    expect(updates).toHaveLength(0);
  });

  it('match por VIN: UPDATE sin reescribir vin (no es fusión)', async () => {
    const { tx, inserts, updates } = txCaptura([[{ id: 9, vin: VIN_A }]]);
    const id = await upsertVehiculo(tx as never, tf({ vin: VIN_A, placa: PLACA }), null);
    expect(id).toBe(9);
    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(1);
    expect(updates[0]).not.toHaveProperty('vin');
  });

  it('soloAlta: misma resolución; si existe, id sin UPDATE', async () => {
    const { tx, inserts, updates } = txCaptura([[{ id: 9, vin: VIN_A }]]);
    const id = await upsertVehiculo(tx as never, tf({ vin: VIN_A, placa: PLACA }), null, { soloAlta: true });
    expect(id).toBe(9);
    expect(inserts).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });
});
