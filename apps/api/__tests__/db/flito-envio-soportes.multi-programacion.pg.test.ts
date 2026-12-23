// Bug #15200 — con N programaciones abiertas por compañía, la bandeja sigue siendo «un trámite por fila» y los avisos,
// uno por compañía. Contra PostgreSQL de verdad, en una transacción con ROLLBACK (`base-en-tx.ts`); se SALTA sin
// TEST_DATABASE_URL (necesita la migración 0386).
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, companiaDesechable, enTx, URL_BASE } from '../helpers/base-en-tx.js';

const actual: { db: ReturnType<typeof drizzle<typeof schema>> | null } = { db: null };
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, {
    get(_t, prop) {
      const d = actual.db as unknown as Record<string | symbol, unknown>;
      const v = d[prop];
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v;
    },
  }),
  getPoolStats: vi.fn(),
}));

const { buscarBandejaEnvioSoportes } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.bandeja.js');
const { listarAvisosEnvioSoportes } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.avisos.js');

type Tx = postgres.TransactionSql;
type Estado = 'activa' | 'en_prueba' | 'pausada';
interface Programacion { estado: Estado; para?: string; cc?: string; cerrada?: boolean }

async function conBase(fn: (tx: Tx) => Promise<void>) {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      actual.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      await fn(tx);
    });
  } finally {
    actual.db = null;
    await sql.end();
  }
}

/** Compañía desechable sin correos, con sus programaciones y `tramites` trámites sin comprador ni soportes. */
async function mundo(tx: Tx, programaciones: Programacion[], tramites = 1) {
  const sello = randomUUID().slice(0, 8);
  const compania = await companiaDesechable(tx, sello.slice(0, 5));
  const [u] = await tx`INSERT INTO users (username, name, password_hash, role, active)
    VALUES (${`b15200-${sello}`}, 'Prueba 15200', 'x', 'admin', true) RETURNING id`;
  for (const p of programaciones) {
    await tx`INSERT INTO flito_envio_soportes_config (linea_id, compania_id, estado, tipos_soporte, horas,
        para_origenes, cc_origenes, usuario_prueba_id, asunto_plantilla, vigente_hasta, cerrado_en)
      VALUES (${randomUUID()}, ${compania}, ${p.estado}, ARRAY['soat'], ARRAY[8]::smallint[],
        ARRAY[${p.para ?? 'compania'}]::text[], ${p.cc ? [p.cc] : []}::text[], ${u!.id}, 'Asunto',
        ${p.cerrada ? new Date().toISOString() : null}::timestamptz + interval '1 second',
        ${p.cerrada ? new Date().toISOString() : null}::timestamptz)`;
  }
  for (let i = 0; i < tramites; i++) {
    const [v] = await tx`INSERT INTO vehicles (plate) VALUES (${`Z${sello.slice(0, 5)}${i}`}) RETURNING id`;
    await tx`INSERT INTO flito_tramites (id_flit, sincronizado_en, vehiculo_id, compania_id, compania_nit)
      VALUES (${`B15200-${sello}-${i}`}, now(), ${v!.id}, ${compania}, '900')`;
  }
  return compania;
}

const buscar = (companiaId: number, extra: { pagina?: number; tamano?: number } = {}) =>
  buscarBandejaEnvioSoportes({ companiaId, pagina: 1, tamano: 25, ...extra });

describe.skipIf(!URL_BASE)('Bug #15200 — varias programaciones abiertas (PostgreSQL, ROLLBACK)', () => {
  it('un trámite = una fila y contadores sin inflar; activa gana y basta una para pedir al comprador', async () => {
    await conBase(async (tx) => {
      const cia = await mundo(tx, [{ estado: 'en_prueba' }, { estado: 'activa', para: 'comprador' }]);
      const r = await buscar(cia);
      expect(r.filas).toHaveLength(1);
      expect(r.total).toBe(1);
      expect(r.conteos).toMatchObject({ todos: 1, faltan: 1 });
      expect(r.filas[0]).toMatchObject({ estadoConfig: 'activa', sinCorreoComprador: true });
    });
  });

  it('la paginación cuenta trámites, no cruces; en_prueba gana a pausada y el comprador en CC también avisa', async () => {
    await conBase(async (tx) => {
      const cia = await mundo(tx, [{ estado: 'pausada', cc: 'comprador' }, { estado: 'en_prueba' }, { estado: 'pausada' }], 2);
      const [a, b] = [await buscar(cia, { tamano: 1 }), await buscar(cia, { tamano: 1, pagina: 2 })];
      expect(a.total).toBe(2);
      expect(new Set([...a.filas, ...b.filas].map((f) => f.tramiteId)).size).toBe(2);
      expect(a.filas[0]).toMatchObject({ estadoConfig: 'en_prueba', sinCorreoComprador: true });
    });
  });

  it('solo pausadas → pausada; las versiones cerradas no cuentan; sin abiertas el trámite no sale', async () => {
    await conBase(async (tx) => {
      const cia = await mundo(tx, [{ estado: 'pausada' }, { estado: 'pausada' }, { estado: 'activa', para: 'comprador', cerrada: true }]);
      const r = await buscar(cia);
      expect(r.filas).toHaveLength(1);
      expect(r.filas[0]).toMatchObject({ estadoConfig: 'pausada', sinCorreoComprador: false });

      const sinAbiertas = await mundo(tx, [{ estado: 'activa', cerrada: true }]);
      expect((await buscar(sinAbiertas)).conteos.todos).toBe(0);
    });
  });

  it('el aviso «compañía sin correos» sale una sola vez aunque dos programaciones envíen a la compañía', async () => {
    await conBase(async (tx) => {
      const cia = await mundo(tx, [{ estado: 'activa' }, { estado: 'en_prueba' }]);
      const { globales } = await listarAvisosEnvioSoportes({ companiaId: cia });
      expect(globales.filter((g) => g.codigo === 'compania_sin_correos')).toEqual([{ codigo: 'compania_sin_correos', companiaId: cia }]);
    });
  });
});
