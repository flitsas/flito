// Épica #14713 (ADR-0055 §4–§5) — lista blanca de clases de bajo cilindraje: GET/POST/DELETE
// `/api/flito/impuestos/clases-bajo-cilindraje`. La normalización es SQL (la misma del EXISTS), así que aquí se mide
// que el INSERT la use; el resultado real de la expresión lo mide el test de paridad en `__tests__/db`.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { chain, chainReject } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const deleteMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, delete: deleteMock, update: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const URL = '/api/flito/impuestos/clases-bajo-cilindraje';
const ID = '3f1c2b7e-9a4d-4c1e-8b2a-5d6e7f8a9b0c'; // v4 real: el `z.uuid()` de la ruta es estricto
const CREADA = new Date('2026-12-02T10:00:00Z');

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-impuestos/flito-impuestos.routes.js');
  const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
  app.use('/api/flito/impuestos', conAlcance('impuestos', router));
  return app;
}
const auth = async (role: string) => `Bearer ${await testToken({ sub: 5, username: 'u@x.io', role: role as never })}`;

/** Captura los `values` del INSERT. */
function insertCon(filas: unknown[] | Error) {
  const valores: Record<string, unknown>[] = [];
  insertMock.mockImplementation(() => {
    const c = (filas instanceof Error ? chainReject(filas) : chain(filas)) as unknown as Record<string, unknown>;
    c.values = (v: Record<string, unknown>) => { valores.push(v); return c; };
    return c;
  });
  return valores;
}

beforeEach(() => { selectMock.mockReset(); insertMock.mockReset(); deleteMock.mockReset(); auditMock.mockClear(); });

describe('GET — la lista, ordenada por clase', () => {
  it('200 { items } con el DTO (`creadoEn` ISO)', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: ID, clase: 'MOTOCICLETA', creadoPorId: 1, createdAt: CREADA }]));
    const r = await request(await buildApp()).get(URL).set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [{ id: ID, clase: 'MOTOCICLETA', creadoEn: CREADA.toISOString() }] });
  });

  it('sin autenticación → 401', async () => {
    expect((await request(await buildApp()).get(URL)).status).toBe(401);
  });
});

describe('POST — alta normalizada en SQL', () => {
  it('201 con la clase creada; el INSERT usa la normalización SQL y se audita', async () => {
    const valores = insertCon([{ id: ID, clase: 'MOTOCICLETA', creadoPorId: 5, createdAt: CREADA }]);
    const r = await request(await buildApp()).post(URL).set('Authorization', await auth('admin')).send({ clase: ' motocicleta ' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ id: ID, clase: 'MOTOCICLETA', creadoEn: CREADA.toISOString() });
    expect(valores[0].creadoPorId).toBe(5);
    const q = new PgDialect().sqlToQuery(valores[0].clase as SQL);
    expect(q.sql).toMatch(/^upper\(btrim\(regexp_replace\(translate\(/);
    expect(q.params[0]).toBe('motocicleta'); // Zod recorta; el resto lo hace el SQL
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'create', resourceId: ID }));
  });

  it('duplicada (ON CONFLICT no devuelve fila) → 409 con el mensaje del contrato, sin auditar', async () => {
    insertCon([]);
    const r = await request(await buildApp()).post(URL).set('Authorization', await auth('admin')).send({ clase: 'Motocicleta' });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: 'La clase ya está en la lista' });
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('vacía tras normalizar (CHECK 23514) → 400', async () => {
    insertCon(Object.assign(new Error('check'), { code: '23514' }));
    const r = await request(await buildApp()).post(URL).set('Authorization', await auth('admin')).send({ clase: 'x' });
    expect(r.status).toBe(400);
  });

  it('body inválido (vacío o >50) → 400 sin tocar la BD', async () => {
    const app = await buildApp();
    const a = await auth('admin');
    expect((await request(app).post(URL).set('Authorization', a).send({ clase: '   ' })).status).toBe(400);
    expect((await request(app).post(URL).set('Authorization', a).send({ clase: 'X'.repeat(51) })).status).toBe(400);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('sin la función de editar → 403', async () => {
    const r = await request(await buildApp()).post(URL).set('Authorization', await auth('auditor')).send({ clase: 'MOTOCARRO' });
    expect(r.status).toBe(403);
    expect(insertMock).not.toHaveBeenCalled();
  });
});

describe('DELETE /:id', () => {
  it('204 y se audita', async () => {
    deleteMock.mockReturnValueOnce(chain([{ id: ID, clase: 'MOTOCICLETA', creadoPorId: 1, createdAt: CREADA }]));
    const r = await request(await buildApp()).delete(`${URL}/${ID}`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(204);
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'delete', resourceId: ID }));
  });

  it('inexistente → 404', async () => {
    deleteMock.mockReturnValueOnce(chain([]));
    const r = await request(await buildApp()).delete(`${URL}/${ID}`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(404);
  });

  it('id que no es uuid → 400', async () => {
    const r = await request(await buildApp()).delete(`${URL}/no-uuid`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(400);
    expect(deleteMock).not.toHaveBeenCalled();
  });
});
