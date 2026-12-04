// Épica #14821 — Reporte de costos: el filtro «Concesión» fuera de forma responde 400 antes de leer nada.
//
// Mismo harness que `flito-concesion-pii-rutas.test.ts`: BD con clave, JWT real y permisos sembrados. Se
// dobla `reporteCostos` para comprobar que, con un filtro malo, el servicio no llega a ejecutarse.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { SignJWT } from 'jose';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { registrarUsuarioDePrueba, soloEstas } from '../helpers/auth.js';

const kdb = createKeyedDb();
const reporteMock = vi.hoisted(() => vi.fn());
const consolidadoMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/pii-audit.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), logPiiAccess: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/modules/finanzas/finanzas.service.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  reporteCostos: reporteMock,
}));
vi.mock('../../src/modules/finanzas/finanzas.consolidado.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  consolidadoReporte: consolidadoMock,
}));

let sub = 9800;

async function auth() {
  sub += 1;
  const rol = 'rol_prueba';
  await registrarUsuarioDePrueba(sub, { rol, tipoEnlace: 'ninguno', ...soloEstas(['finanzas.reporte_costos.ver']) });
  const t = await new SignJWT({ username: 'u@x.co', role: rol })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(String(sub)).setExpirationTime('1h')
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  return `Bearer ${t}`;
}

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: finanzas } = await import('../../src/modules/finanzas/finanzas.routes.js');
  app.use('/api/finanzas', finanzas);
  return app;
}

beforeEach(() => {
  reporteMock.mockReset().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50, totales: {}, resumen: {} });
  consolidadoMock.mockReset().mockResolvedValue({ filas: [] });
});

// Épica #14821 (D5, spec §10.3): sin parámetros, costos y consolidado NO aplican un estado ni un rango de fechas.
describe('Reporte de costos y consolidado: sin defaults cuando la query no los trae', () => {
  it('GET /reporte-costos sin query: no se filtra por estado «Aprobado» ni por mes en curso', async () => {
    const a = await buildApp();
    await request(a).get('/api/finanzas/reporte-costos').set('Authorization', await auth()).expect(200);
    const f = reporteMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(f.estados).toBeUndefined();
    expect(f.desde).toBeUndefined();
    expect(f.hasta).toBeUndefined();
    expect(f.aprobadoDesde).toBeUndefined();
    expect(f.aprobadoHasta).toBeUndefined();
  });

  it('GET /reporte-costos/consolidado sin query: sin rango de periodo; la granularidad técnica es «mes»', async () => {
    const a = await buildApp();
    await request(a).get('/api/finanzas/reporte-costos/consolidado').set('Authorization', await auth()).expect(200);
    expect(consolidadoMock).toHaveBeenCalledTimes(1);
    const [f, periodo] = consolidadoMock.mock.calls[0] as [Record<string, unknown>, string];
    expect(f.desde).toBeUndefined();
    expect(f.hasta).toBeUndefined();
    expect(periodo).toBe('mes');
  });
});

describe('Reporte de costos: filtro «Concesión» fuera de forma', () => {
  it('concesiones con texto ⇒ 400 y el servicio no se ejecuta', async () => {
    const a = await buildApp();
    const r = await request(a).get('/api/finanzas/reporte-costos?concesiones=abc').set('Authorization', await auth());
    expect(r.status).toBe(400);
    expect(reporteMock).not.toHaveBeenCalled();
  });

  it('concesiones con más de 50 ids ⇒ 400', async () => {
    const a = await buildApp();
    const ids = Array.from({ length: 51 }, (_, i) => i + 1).join(',');
    const r = await request(a).get(`/api/finanzas/reporte-costos?concesiones=${ids}`).set('Authorization', await auth());
    expect(r.status).toBe(400);
    expect(reporteMock).not.toHaveBeenCalled();
  });

  it('concesiones válidas ⇒ 200 y el servicio recibe los ids como números', async () => {
    const a = await buildApp();
    await request(a).get('/api/finanzas/reporte-costos?concesiones=3,9').set('Authorization', await auth()).expect(200);
    expect(reporteMock).toHaveBeenCalledTimes(1);
    expect(reporteMock.mock.calls[0]?.[0]).toMatchObject({ concesiones: [3, 9] });
  });
});
