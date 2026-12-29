// Épica #15147 (RN-OUT-S) — el `state` atado al navegador, de punta a punta sobre `createApp()` con rutas, servicio y
// OAuth reales (Redis, BD, Entra y Graph simulados): sin la cookie, o con la de otro navegador, no se conecta nada.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { testToken } from '../../helpers/auth.js';

const h = vi.hoisted(() => {
  const datos = new Map<string, string>();
  const redis = {
    set: async (k: string, v: string, ...o: unknown[]) => {
      if (o.includes('XX') && !datos.has(k)) return null;
      datos.set(k, v);
      return 'OK';
    },
    get: async (k: string) => datos.get(k) ?? null,
    multi: () => {
      let clave = '';
      const cadena = {
        get(k: string) { clave = k; return cadena; },
        del() { return cadena; },
        async exec() { const v = datos.get(clave) ?? null; datos.delete(clave); return [[null, v], [null, v ? 1 : 0]]; },
      };
      return cadena;
    },
  };
  const insert = vi.fn(() => ({ values: () => ({ onConflictDoUpdate: async () => undefined }) }));
  return { datos, redis, insert };
});
vi.mock('../../../src/db/client.js', () => ({
  db: {
    select: vi.fn(() => ({ from: () => ({ where: () => ({ limit: async () => [{ active: true }] }) }) })),
    insert: h.insert, update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn(),
  },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
// Los limitadores usan su propio almacén en memoria: `getRedis` falso solo para el OAuth, ya cargada la app.
const conRedis = vi.hoisted(() => ({ activo: false }));
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => (conRedis.activo ? h.redis : null),
  closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js', async (orig) => ({
  ...(await orig<object>()),
  leerConfigGlobal: async () => ({ clientId: 'cliente', tenantId: 'tenant', ingestaActiva: false, actualizadoEn: null, actualizadoPorId: null }),
}));

import { createApp } from '../../../src/app.js';
import { env } from '../../../src/config/env.js';

const BASE = '/api/flito/outlook';
const e = env as unknown as Record<string, string | undefined>;
const antes: Record<string, string | undefined> = {};
const CLAVES = ['OUTLOOK_CLIENT_SECRET', 'OUTLOOK_REDIRECT_URI', 'OUTLOOK_ENC_KEY'] as const;
let app: ReturnType<typeof createApp>;
let token: string;
const entra = vi.fn(async (url: string) => new Response(JSON.stringify(
  String(url).includes('graph') ? { userPrincipalName: 'ana@empresa.com' } : { access_token: 'AT', refresh_token: 'RT' },
)));

beforeAll(async () => {
  app = createApp();
  token = await testToken({ role: 'admin', sub: 9101, funciones: ['outlook_ingesta.conexion.conectar'] });
  conRedis.activo = true;
});
beforeEach(() => {
  for (const k of CLAVES) antes[k] ??= e[k];
  e.OUTLOOK_CLIENT_SECRET = 'secreto-prueba-no-real';
  e.OUTLOOK_REDIRECT_URI = 'https://api.ejemplo.test/api/flito/outlook/oauth/callback';
  e.OUTLOOK_ENC_KEY = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';
  h.insert.mockClear();
  entra.mockClear();
  vi.stubGlobal('fetch', entra);
});
afterAll(() => {
  for (const k of CLAVES) e[k] = antes[k];
  vi.unstubAllGlobals();
});

/** Lo que hace el navegador que inicia: `iniciar` (con sesión) y el salto (formulario). */
async function iniciarEnNavegador(): Promise<{ state: string; cookie: string }> {
  const ini = await request(app).post(`${BASE}/oauth/iniciar`).set('Authorization', `Bearer ${token}`).send({});
  expect(ini.status).toBe(200);
  expect(ini.body.url).toBe('https://api.ejemplo.test/api/flito/outlook/oauth/arrancar');
  const salto = await request(app).post(`${BASE}/oauth/arrancar`).type('form').set('Origin', new URL(env.PUBLIC_URL).origin)
    .send({ boleto: ini.body.boleto }).redirects(0);
  expect(salto.status).toBe(303);
  const state = new URL(salto.headers.location).searchParams.get('state')!;
  return { state, cookie: String(salto.headers['set-cookie']).split(';')[0] };
}

const volver = (state: string, cookie?: string) => {
  const p = request(app).get(`${BASE}/oauth/callback?code=abc&state=${state}`);
  if (cookie) p.set('Cookie', cookie);
  return p.redirects(0);
};

describe('OAuth de Outlook atado al navegador', () => {
  it('con la cookie del navegador que inició, conecta y la borra', async () => {
    const { state, cookie } = await iniciarEnNavegador();
    expect(cookie).toMatch(/^__Host-flito_outlook_oauth=[A-Za-z0-9_-]{43}$/);
    const r = await volver(state, `otra=1; ${cookie}`);
    expect(r.headers.location).toMatch(/\?conectado=1$/);
    expect(h.insert).toHaveBeenCalledTimes(1);
    expect(String(r.headers['set-cookie'])).toContain('__Host-flito_outlook_oauth=; Path=/; Max-Age=0');
  });

  it('el enlace de Microsoft enviado a otra persona (callback sin cookie) se rechaza y no canjea el código', async () => {
    const { state } = await iniciarEnNavegador();
    const r = await volver(state);
    expect(r.headers.location).toMatch(/\?error=state_invalido$/);
    expect(entra).not.toHaveBeenCalled();
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('con la cookie de otro flujo se rechaza', async () => {
    const atacante = await iniciarEnNavegador();
    const victima = await iniciarEnNavegador();
    const r = await volver(atacante.state, victima.cookie);
    expect(r.headers.location).toMatch(/\?error=state_invalido$/);
    expect(entra).not.toHaveBeenCalled();
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('en local (redirect http) la cookie va sin el prefijo __Host- y el flujo completa', async () => {
    e.OUTLOOK_REDIRECT_URI = 'http://localhost:3005/api/flito/outlook/oauth/callback';
    const ini = await request(app).post(`${BASE}/oauth/iniciar`).set('Authorization', `Bearer ${token}`).send({});
    expect(ini.body.url).toBe('http://localhost:3005/api/flito/outlook/oauth/arrancar');
    const salto = await request(app).post(`${BASE}/oauth/arrancar`).type('form').set('Origin', new URL(env.PUBLIC_URL).origin)
      .send({ boleto: ini.body.boleto }).redirects(0);
    const cookie = String(salto.headers['set-cookie']).split(';')[0];
    expect(cookie).toMatch(/^flito_outlook_oauth=/);
    expect((await volver(ini.body.boleto, cookie)).headers.location).toMatch(/\?conectado=1$/);
  });
});
