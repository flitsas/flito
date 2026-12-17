// Épica #15147 (ADR-0066, RN-OUT-2) — el upsert de la conexión contra PostgreSQL de verdad, dentro de una transacción que
// SIEMPRE se deshace (se SALTA sin TEST_DATABASE_URL; requiere la 0377 aplicada). Fija la regla de reconexión:
//   (a) tras `pausada_auth` con el MISMO buzón se conservan `last_poll_at` e `historico_desde` (no se re-lee ni se pierde correo);
//   (b) con OTRO buzón se reinician: `last_poll_at` NULL e `historico_desde` = ahora − 7 días;
//   (c) desde `desconectada` se reinician igual aunque el buzón coincida.
// Datos sintéticos; el OAuth, la auditoría y Redis están simulados (lo que se prueba es el SQL del upsert).
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import * as schema from '../../src/db/schema.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';

const h = vi.hoisted(() => ({ db: null as unknown, consumir: vi.fn(), cambiar: vi.fn(), buzon: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: new Proxy({}, { get: (_t, p) => { const d = h.db as Record<string | symbol, unknown>; const v = d[p]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(d) : v; } }),
  getPoolStats: () => ({}),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: vi.fn() }));
vi.mock('../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.js', () => ({
  configOutlook: () => ({}), consumirState: h.consumir, intercambiarCodigo: h.cambiar, leerBuzonUpn: h.buzon, crearUrlAutorizacion: vi.fn(),
}));

const { env } = await import('../../src/config/env.js');
const { desconectarPropia, procesarCallback } = await import('../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js');

const SIETE_DIAS_MS = 7 * 24 * 3600 * 1000;
const POLL_VIEJO = '2035-01-10T08:00:00.000Z';
const HISTORICO_VIEJO = '2035-01-03T08:00:00.000Z';

interface FilaConexion { estado: string; mailbox_upn: string | null; last_poll_ms: number | null; historico_ms: number | null }

async function conMundo(fn: (tx: postgres.TransactionSql, userId: number) => Promise<void>): Promise<void> {
  const sql = abrirBase();
  try {
    await enTx(sql, async (tx) => {
      h.db = drizzle(Object.assign(tx, { options: sql.options }) as unknown as postgres.Sql, { schema });
      const [u] = await tx`INSERT INTO users (username, name, password_hash, role, active)
        VALUES (${`e15147-${Date.now()}`}, 'Usuario Outlook', 'x', 'admin', true) RETURNING id`;
      (env as unknown as Record<string, string>).OUTLOOK_ENC_KEY = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';
      h.consumir.mockResolvedValue({ userId: u!.id as number, verificador: 'v'.repeat(43) });
      h.cambiar.mockResolvedValue({ accessToken: 'AT', refreshToken: 'RT' });
      await fn(tx, u!.id as number);
    });
  } finally {
    await sql.end({ timeout: 1 });
  }
}

const conectar = async (upn: string): Promise<void> => {
  h.buzon.mockResolvedValue(upn);
  expect(await procesarCallback({ code: 'c', state: 's' })).toEqual({ ok: true });
};
const leer = async (tx: postgres.TransactionSql, userId: number): Promise<FilaConexion> =>
  (await tx`SELECT estado, mailbox_upn, floor(extract(epoch FROM last_poll_at) * 1000)::float8 AS last_poll_ms,
    floor(extract(epoch FROM historico_desde) * 1000)::float8 AS historico_ms FROM flito_outlook_conexiones WHERE usuario_id = ${userId}`)[0] as unknown as FilaConexion;
const esHaceSieteDias = (ms: number | null): boolean => ms !== null && Math.abs(Date.now() - SIETE_DIAS_MS - ms) < 5 * 60 * 1000;

describe.skipIf(!URL_BASE)('upsert de la conexión Outlook contra PostgreSQL (RN-OUT-2)', () => {
  it('primera conexión: activa, sin lectura previa y con histórico de 7 días', async () => {
    await conMundo(async (tx, uid) => {
      await conectar('ana@empresa.com');
      const f = await leer(tx, uid);
      expect(f).toMatchObject({ estado: 'activa', mailbox_upn: 'ana@empresa.com', last_poll_ms: null });
      expect(esHaceSieteDias(f.historico_ms)).toBe(true);
    });
  });

  it('(a) tras pausada_auth con el MISMO buzón conserva last_poll_at e historico_desde', async () => {
    await conMundo(async (tx, uid) => {
      await conectar('ana@empresa.com');
      await tx`UPDATE flito_outlook_conexiones SET estado = 'pausada_auth', last_error_code = 'invalid_grant',
        last_poll_at = ${POLL_VIEJO}, historico_desde = ${HISTORICO_VIEJO} WHERE usuario_id = ${uid}`;
      await conectar('ana@empresa.com');
      const f = await leer(tx, uid);
      expect(f.estado).toBe('activa');
      expect(f.last_poll_ms).toBe(Date.parse(POLL_VIEJO));
      expect(f.historico_ms).toBe(Date.parse(HISTORICO_VIEJO));
    });
  });

  it('(b) con OTRO buzón reinicia: last_poll_at NULL e historico_desde = 7 días atrás', async () => {
    await conMundo(async (tx, uid) => {
      await conectar('ana@empresa.com');
      await tx`UPDATE flito_outlook_conexiones SET estado = 'pausada_auth', last_poll_at = ${POLL_VIEJO},
        historico_desde = ${HISTORICO_VIEJO} WHERE usuario_id = ${uid}`;
      await conectar('otra@empresa.com');
      const f = await leer(tx, uid);
      expect(f).toMatchObject({ estado: 'activa', mailbox_upn: 'otra@empresa.com', last_poll_ms: null });
      expect(esHaceSieteDias(f.historico_ms)).toBe(true);
    });
  });

  it('(c) desde desconectada reinicia aunque el buzón sea el mismo', async () => {
    await conMundo(async (tx, uid) => {
      await conectar('ana@empresa.com');
      await desconectarPropia(uid, {} as Request);
      expect((await leer(tx, uid)).estado).toBe('desconectada');
      // Aísla la rama «estado = desconectada»: el buzón coincide con el de la reconexión y quedan marcas viejas.
      await tx`UPDATE flito_outlook_conexiones SET mailbox_upn = 'ana@empresa.com', last_poll_at = ${POLL_VIEJO},
        historico_desde = ${HISTORICO_VIEJO} WHERE usuario_id = ${uid}`;
      await conectar('ana@empresa.com');
      const f = await leer(tx, uid);
      expect(f).toMatchObject({ estado: 'activa', mailbox_upn: 'ana@empresa.com', last_poll_ms: null });
      expect(esHaceSieteDias(f.historico_ms)).toBe(true);
    });
  });
});
