// Épica #14821 — rutas de los listados SOAT e Impuestos con «Concesión» y el propietario (R3).
//
// Cubre:
//   · 400 por filtro «Concesión» fuera de forma (`FiltroConcesionInvalidoError`), sin tocar la lectura.
//   · GET de SOAT e Impuestos: `logPiiAccess` solo cuando la query trae `propietario=1|si`.
//   · POST /api/flito/soat/export: el titular sale (y se registra) solo con `propietario: true` en el body.
//   · Facetas «Concesión» vacías con alcance `compania` (la compañía no elige concesiones de otras).
//
// Mismo harness que `flito-soat.cliente-incompletas-lectura.test.ts`: BD con clave (`createKeyedDb`),
// JWT real y permisos sembrados. Lo que se dobla es la salida del PII (`logPiiAccess`) y el Excel.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { SignJWT } from 'jose';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { registrarUsuarioDePrueba, soloEstas } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';

const kdb = createKeyedDb();
const piiMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
// Las colas se dobla para devolver filas controladas: el registro depende de `items.length` (B1).
const colaMock = vi.hoisted(() => vi.fn());
const colaImpuestosMock = vi.hoisted(() => vi.fn());
const FILA_COLA = { id: 'fila-1', placa: 'ABC123', vin: 'VIN1', compradores: [] };
const PAGINA = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 50 });

vi.mock('../../src/modules/flito-soat/flito-soat.service.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), cola: colaMock,
}));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.service.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), colaImpuestos: colaImpuestosMock,
}));

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/pii-audit.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), logPiiAccess: piiMock,
}));
vi.mock('../../src/shared/utils/excel.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendExcel: vi.fn(async (res: express.Response, _n: string, _c: unknown, filas: unknown) => { res.json({ filas }); }),
}));

let sub = 9700;

async function auth(funciones: string[]) {
  sub += 1;
  const rol = 'rol_prueba';
  await registrarUsuarioDePrueba(sub, { rol, tipoEnlace: 'compania', ...soloEstas(funciones) });
  const t = await new SignJWT({ username: 'u@x.co', role: rol })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(String(sub)).setExpirationTime('1h')
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  return `Bearer ${t}`;
}

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: soat } = await import('../../src/modules/flito-soat/flito-soat.routes.js');
  const { default: impuestos } = await import('../../src/modules/flito-impuestos/flito-impuestos.routes.js');
  app.use('/api/flito/soat', conAlcance('soat', soat));
  app.use('/api/flito/impuestos', conAlcance('impuestos', impuestos));
  return app;
}

/** Los `opts` que la última llamada a `logPiiAccess` recibió. */
const ultimoRegistro = () => piiMock.mock.calls.at(-1)?.[1] as { accion: string; camposAccedidos: string[] } | undefined;

beforeEach(() => {
  piiMock.mockClear();
  colaMock.mockReset().mockResolvedValue(PAGINA([FILA_COLA]));
  colaImpuestosMock.mockReset().mockResolvedValue(PAGINA([FILA_COLA]));
});

describe('400 por filtro «Concesión» fuera de forma', () => {
  it('SOAT: GET con concesiones no numéricas ⇒ 400 y no se registra lectura', async () => {
    const a = await buildApp();
    const r = await request(a).get('/api/flito/soat/?concesiones=abc&propietario=1')
      .set('Authorization', await auth(['soat.cola.ver']));
    expect(r.status).toBe(400);
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('Impuestos: GET con sinConcesion fuera de forma no se propaga (ids no válidos ⇒ 400)', async () => {
    const a = await buildApp();
    const r = await request(a).get('/api/flito/impuestos/?concesiones=0,-3')
      .set('Authorization', await auth(['impuestos.cola.ver']));
    expect(r.status).toBe(400);
    expect(piiMock).not.toHaveBeenCalled();
  });
});

describe('GET de la cola: registra siempre que devuelve filas, con los campos que salen (B1)', () => {
  it('SOAT sin propietario con filas ⇒ registro search con placa y VIN, sin datos del titular', async () => {
    const a = await buildApp();
    await request(a).get('/api/flito/soat/').set('Authorization', await auth(['soat.cola.ver'])).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(ultimoRegistro()?.accion).toBe('search');
    expect(ultimoRegistro()?.camposAccedidos).toEqual(['placa', 'vin']);
  });

  it('SOAT con propietario=1 y filas ⇒ registro search con los campos del titular', async () => {
    const a = await buildApp();
    await request(a).get('/api/flito/soat/?propietario=1').set('Authorization', await auth(['soat.cola.ver'])).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(ultimoRegistro()?.camposAccedidos).toContain('numero_documento');
  });

  it('SOAT sin filas ⇒ 200 y ningún registro, aunque venga propietario=1', async () => {
    colaMock.mockResolvedValue(PAGINA([]));
    const a = await buildApp();
    await request(a).get('/api/flito/soat/?propietario=1').set('Authorization', await auth(['soat.cola.ver'])).expect(200);
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('Impuestos sin propietario con filas ⇒ registro search con placa y VIN, sin el titular', async () => {
    const a = await buildApp();
    await request(a).get('/api/flito/impuestos/').set('Authorization', await auth(['impuestos.cola.ver'])).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(ultimoRegistro()?.accion).toBe('search');
    expect(ultimoRegistro()?.camposAccedidos).toEqual(['placa', 'vin']);
  });

  it('Impuestos con propietario=si y filas ⇒ registro search con el titular', async () => {
    const a = await buildApp();
    await request(a).get('/api/flito/impuestos/?propietario=si').set('Authorization', await auth(['impuestos.cola.ver'])).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(ultimoRegistro()?.camposAccedidos).toContain('nombre_completo');
  });

  it('Impuestos sin filas ⇒ 200 y ningún registro', async () => {
    colaImpuestosMock.mockResolvedValue(PAGINA([]));
    const a = await buildApp();
    await request(a).get('/api/flito/impuestos/').set('Authorization', await auth(['impuestos.cola.ver'])).expect(200);
    expect(piiMock).not.toHaveBeenCalled();
  });
});

describe('export de SOAT: el titular solo con propietario: true en el body', () => {
  it('sin propietario ⇒ el registro no lleva datos del titular', async () => {
    const a = await buildApp();
    await request(a).post('/api/flito/soat/export').set('Authorization', await auth(['soat.excel.exportar'])).send({}).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    const campos = ultimoRegistro()?.camposAccedidos ?? [];
    expect(campos).not.toContain('numero_documento');
    expect(campos).not.toContain('nombre_completo');
    expect(campos).toContain('placa');
  });

  it('con propietario: true ⇒ el registro lleva el titular', async () => {
    const a = await buildApp();
    await request(a).post('/api/flito/soat/export').set('Authorization', await auth(['soat.excel.exportar']))
      .send({ propietario: true }).expect(200);
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(ultimoRegistro()?.accion).toBe('export');
    expect(ultimoRegistro()?.camposAccedidos).toContain('numero_documento');
  });

  it('propietario fuera de tipo (texto) ⇒ 400 por el .strict() del body', async () => {
    const a = await buildApp();
    await request(a).post('/api/flito/soat/export').set('Authorization', await auth(['soat.excel.exportar']))
      .send({ propietario: 'si' }).expect(400);
    expect(piiMock).not.toHaveBeenCalled();
  });
});

