// Épica #14821 (ADR-0054 enmienda) — columna, filtro y faceta «Concesión» contra Postgres REAL.
// Cada caso (hija, cabeza, Marca Blanca, independiente, padre sin cliente, hijo sin cliente, sin vínculo, cliente
// eliminado) se monta con filas sintéticas dentro de una transacción que se revierte al final: no deja filas.
// Solo corre con TEST_DATABASE_URL (mismo patrón que `flito-sync.flit2-jerarquia.resolver-tras-cliente.pg.test.ts`).

import { describe, it, expect, vi, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, inArray } from 'drizzle-orm';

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

describe.skipIf(!URL_BASE)('listados · columna, filtro y faceta «Concesión» (ADR-0054, Épica #14821)', () => {
  afterAll(async () => { await (cliente.sql as postgres.Sql | null)?.end(); });

  const T = (n: number): string => `0189a0b1-c2d3-7e4f-a5b6-${String(n).padStart(12, '0')}`;
  const NIT = (n: number): string => `8999148${String(n).padStart(2, '0')}-1`;

  async function enTransaccion(cuerpo: (tx: Db) => Promise<void>): Promise<void> {
    const { db } = await import('../../src/db/client.js');
    await expect(db.transaction(async (tx) => { await cuerpo(tx as unknown as Db); throw new Revertir(); })).rejects.toBeInstanceOf(Revertir);
  }

  it('cada caso tiene su columna, el filtro la respeta, la faceta lista solo cabezas con hijas vinculadas, y no se duplican filas', async () => {
    const { clients, flitoCompaniaFlit2 } = await import('../../src/db/schema.js');
    const { conJoinsConcesion, expresionesConcesion, condicionConcesion, facetaConcesiones } =
      await import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js');

    await enTransaccion(async (tx) => {
      const alta = async (name: string, n: number, extra: Record<string, unknown> = {}) => {
        const [c] = await tx.insert(clients).values({ name, document: NIT(n), branchOffice: 0, ...extra }).returning({ id: clients.id });
        return c!.id;
      };
      const espejo = async (n: number, over: Record<string, unknown>) => {
        await tx.insert(flitoCompaniaFlit2).values({ tenantId: T(n), nit: NIT(n), nombre: `T${n}`, jerarquiaInformada: true, ...over });
      };

      // Concesión CAB con dos hijas vinculadas (HIJA1, HIJA2).
      const cab = await alta('TEST CAB concesion 14821', 1);
      await espejo(1, { clienteId: cab, tipo: 'CONCESION', estadoVinculo: 'sin_padre' });
      const hija1 = await alta('TEST hija1 14821', 2);
      await espejo(2, { clienteId: hija1, tipo: 'RENTING', parentTenantId: T(1), parentNit: NIT(1), padreClienteId: cab, estadoVinculo: 'vinculado' });
      const hija2 = await alta('TEST hija2 14821', 3);
      await espejo(3, { clienteId: hija2, tipo: 'CONCESIONARIO', parentTenantId: T(1), parentNit: NIT(1), padreClienteId: cab, estadoVinculo: 'vinculado' });

      // Cabeza CONCESION sin hijas vinculadas: no es cabeza para la columna ni para la faceta.
      const cab2 = await alta('TEST CAB sin hijas 14821', 4);
      await espejo(4, { clienteId: cab2, tipo: 'CONCESION', estadoVinculo: 'sin_padre' });

      // Marca Blanca: su cabeza y su hija no tienen concesión.
      const mb = await alta('TEST marca blanca 14821', 5);
      await espejo(5, { clienteId: mb, tipo: 'MARCA_BLANCA', estadoVinculo: 'sin_padre' });
      const hijaMb = await alta('TEST hija de MB 14821', 6);
      await espejo(6, { clienteId: hijaMb, tipo: 'RENTING', parentTenantId: T(5), parentNit: NIT(5), padreClienteId: mb, estadoVinculo: 'vinculado' });

      // Padre sin cliente: la hija ve el nombre del padre desde el espejo, sin id de cliente.
      await espejo(7, { tipo: 'CONCESION', nombre: 'PADRE SIN CLIENTE 14821', estadoVinculo: 'sin_padre' });
      const hijaPsc = await alta('TEST hija padre sin cliente 14821', 8);
      await espejo(8, { clienteId: hijaPsc, tipo: 'RENTING', parentTenantId: T(7), parentNit: NIT(7), estadoVinculo: 'padre_sin_cliente' });

      // Hijo sin cliente de padre: el espejo lo marca hijo_sin_cliente y no tiene concesión.
      const hijoSc = await alta('TEST hijo sin padre cliente 14821', 9);
      await espejo(9, { clienteId: hijoSc, tipo: 'RENTING', parentTenantId: T(1), parentNit: NIT(1), estadoVinculo: 'hijo_sin_cliente' });

      // Independiente (espejo FLIT, sin padre) y sin vínculo alguno (sin fila en el espejo).
      const indep = await alta('TEST independiente 14821', 10);
      await espejo(10, { clienteId: indep, tipo: 'FLIT', estadoVinculo: 'sin_padre' });
      const sinVinculo = await alta('TEST sin vinculo 14821', 11);

      // Cabeza CONCESION con hijas pero dada de baja lógica: ni columna ni faceta.
      const cabBaja = await alta('TEST CAB eliminada 14821', 12, { deletedAt: new Date() });
      await espejo(12, { clienteId: cabBaja, tipo: 'CONCESION', estadoVinculo: 'sin_padre' });
      const hijaDeBaja = await alta('TEST hija de baja 14821', 13);
      await espejo(13, { clienteId: hijaDeBaja, tipo: 'RENTING', parentTenantId: T(12), parentNit: NIT(12), padreClienteId: cabBaja, estadoVinculo: 'vinculado' });

      const ids = [cab, hija1, hija2, cab2, mb, hijaMb, hijaPsc, hijoSc, indep, sinVinculo, cabBaja, hijaDeBaja];
      const expr = expresionesConcesion();
      const base = () => conJoinsConcesion(
        tx.select({ id: clients.id, concesionId: expr.concesionId, concesionNombre: expr.concesionNombre }).from(clients),
        clients.id,
      ).where(inArray(clients.id, ids));

      const filas = await base();
      const porId = new Map(filas.map((f) => [f.id, f]));

      // No se duplican filas: una por cliente pedido.
      expect(filas).toHaveLength(ids.length);
      expect(porId.size).toBe(ids.length);

      // Columna «Concesión».
      expect(porId.get(hija1)).toMatchObject({ concesionId: cab, concesionNombre: 'TEST CAB concesion 14821' });
      expect(porId.get(hija2)).toMatchObject({ concesionId: cab, concesionNombre: 'TEST CAB concesion 14821' });
      // La cabeza no es su propia concesión: columna vacía («—»), aunque entra al filtro de su concesión (abajo).
      expect(porId.get(cab)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(cab2)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(mb)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(hijaMb)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(hijaPsc)).toMatchObject({ concesionId: null, concesionNombre: 'PADRE SIN CLIENTE 14821' });
      expect(porId.get(hijoSc)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(indep)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(sinVinculo)).toMatchObject({ concesionId: null, concesionNombre: null });
      expect(porId.get(hijaDeBaja)).toMatchObject({ concesionId: null, concesionNombre: null });

      // Filtro por ids de cabeza: la cabeza y sus hijas vinculadas, nada más.
      const porConcesion = await base().where(and(inArray(clients.id, ids), condicionConcesion({ concesiones: [cab] }, clients.id)));
      expect(porConcesion.map((f) => f.id).sort((a, b) => a - b)).toEqual([cab, hija1, hija2].sort((a, b) => a - b));

      // Filtro «sin concesión»: compañías presentes sin concesión (independientes, sin vínculo, MB, hijo sin cliente,
      // y las de baja lógica, que no cuentan como cabeza). La hija de padre sin cliente SÍ tiene concesión (su padre).
      const sinConc = await base().where(and(inArray(clients.id, ids), condicionConcesion({ sinConcesion: true }, clients.id)));
      const idsSinConc = sinConc.map((f) => f.id).sort((a, b) => a - b);
      expect(idsSinConc).toEqual([cab2, mb, hijaMb, hijoSc, indep, sinVinculo, cabBaja, hijaDeBaja].sort((a, b) => a - b));

      // Faceta: solo cabezas vigentes con al menos una hija vinculada (CAB sí; CAB sin hijas, MB y la eliminada no).
      const faceta = await facetaConcesiones(tx as unknown as Db);
      const deFaceta = faceta.filter((f) => ids.includes(f.id));
      expect(deFaceta).toEqual([{ id: cab, nombre: 'TEST CAB concesion 14821' }]);
      for (const f of faceta) expect(Object.keys(f).sort()).toEqual(['id', 'nombre']);
    });
  });
});
