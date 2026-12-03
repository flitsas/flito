// Épica #14821, RN-JER-15 — contra Postgres REAL: una fila del espejo `hijo_sin_cliente` pasa a `vinculado` en cuanto
// existe el cliente con su NIT, SIN esperar la lectura de FLIT 2, al correr `resolverVinculoTrasCambioDeCliente`.
// Todo corre en una transacción que se revierte al final (no deja filas). Solo corre con TEST_DATABASE_URL.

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

describe.skipIf(!URL_BASE)('resolverVinculoTrasCambioDeCliente · vínculo al crear el cliente (RN-JER-15)', () => {
  afterAll(async () => { await (cliente.sql as postgres.Sql | null)?.end(); });

  const PADRE = '0189a0b1-c2d3-7e4f-a5b6-000000014821';
  const HIJO = '0189a0b1-c2d3-7e4f-a5b6-000000014822';
  const NIT_PADRE = '899914821-1';
  const NIT_HIJO = '899914822-2';

  async function enTransaccion(cuerpo: (tx: Db) => Promise<void>): Promise<void> {
    const { db } = await import('../../src/db/client.js');
    await expect(db.transaction(async (tx) => { await cuerpo(tx as unknown as Db); throw new Revertir(); })).rejects.toBeInstanceOf(Revertir);
  }

  it('hijo_sin_cliente → vinculado al aparecer el cliente del hijo; el padre ya tenía el suyo', async () => {
    const { resolverVinculoTrasCambioDeCliente } = await import('../../src/modules/flito-sync/flit2-jerarquia.js');
    const { clients, flitoCompaniaFlit2 } = await import('../../src/db/schema.js');
    await enTransaccion(async (tx) => {
      const [cPadre] = await tx.insert(clients).values({ name: 'TEST padre 14821', document: NIT_PADRE, branchOffice: 0 }).returning({ id: clients.id });
      await tx.insert(flitoCompaniaFlit2).values([
        { tenantId: PADRE, nit: NIT_PADRE, nombre: 'P', jerarquiaInformada: true },
        { tenantId: HIJO, nit: NIT_HIJO, nombre: 'H', parentTenantId: PADRE, parentNit: NIT_PADRE, jerarquiaInformada: true },
      ]);
      await resolverVinculoTrasCambioDeCliente(tx);
      const [antes] = await tx.select().from(flitoCompaniaFlit2).where(eq(flitoCompaniaFlit2.tenantId, HIJO));
      expect(antes).toMatchObject({ estadoVinculo: 'hijo_sin_cliente', clienteId: null, padreClienteId: null });

      const [cHijo] = await tx.insert(clients).values({ name: 'TEST hijo 14821', document: NIT_HIJO, branchOffice: 0 }).returning({ id: clients.id });
      await resolverVinculoTrasCambioDeCliente(tx);
      const [despues] = await tx.select().from(flitoCompaniaFlit2).where(eq(flitoCompaniaFlit2.tenantId, HIJO));
      expect(despues).toMatchObject({ estadoVinculo: 'vinculado', clienteId: cHijo!.id, padreClienteId: cPadre!.id });
    });
  });
});
