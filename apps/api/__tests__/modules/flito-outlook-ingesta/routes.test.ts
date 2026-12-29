// Épica #15147 (ADR-0066) — rutas de `/api/flito/outlook` sobre `createApp()`: montaje, guardas (401/403 por operación),
// validación (400), traducción de errores (404/503), el callback público (302 a la SPA, sin JSON ni detalle) y que ninguna
// respuesta cargue secretos. Los servicios se sustituyen; su lógica la prueban `service.test.ts` y `oauth.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { testToken } from '../../helpers/auth.js';

vi.mock('../../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const svc = vi.hoisted(() => ({
  obtener: vi.fn(), iniciar: vi.fn(), arrancar: vi.fn(), callback: vi.fn(), desconectar: vi.fn(), editar: vi.fn(),
  listarRem: vi.fn(), guardarRem: vi.fn(), admin: vi.fn(), guardarAjenos: vi.fn(), historial: vi.fn(),
}));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js', async (orig) => {
  const real = await orig<typeof import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js')>();
  return {
    ...real, obtenerConexionPropia: svc.obtener, iniciarConexion: svc.iniciar, arrancarNavegador: svc.arrancar, procesarCallback: svc.callback,
    desconectarPropia: svc.desconectar, editarConexionPropia: svc.editar, listarRemitentesPropios: svc.listarRem,
    guardarRemitentesPropios: svc.guardarRem, listarConexionesAdmin: svc.admin, guardarRemitentesAjenos: svc.guardarAjenos,
    listarHistorialPropio: svc.historial,
  };
});

// `GET /conexion` suma `entorno` (booleanos de la configuración global): se sustituye `estadoEntorno`, que leería la BD.
const ENTORNO = { configurado: true, entornoCompleto: true, ingestaActiva: true, conectable: true };
const cfg = vi.hoisted(() => ({ estadoEntorno: vi.fn() }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js', async (orig) => {
  const real = await orig<typeof import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js')>();
  return { ...real, estadoEntorno: cfg.estadoEntorno };
});

const E = await import('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.errors.js');
const { env } = await import('../../../src/config/env.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();

const BASE = '/api/flito/outlook';
const F = {
  ver: 'outlook_ingesta.conexion.ver', conectar: 'outlook_ingesta.conexion.conectar', desconectar: 'outlook_ingesta.conexion.desconectar',
  editar: 'outlook_ingesta.conexion.editar_propia', ajena: 'outlook_ingesta.conexion.editar_ajena',
};
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const DTO = { id: ID, estado: 'activa', mailbox: 'ana@empresa.com', intervaloMinutos: 15, historicoDesde: null, ultimaLecturaEn: null, ultimoErrorCodigo: null, conectadoEn: null, actualizadoEn: '2035-03-01T10:00:00.000Z' };

let todo: string;
let sinNada: string;
let soloVer: string;

beforeEach(async () => {
  for (const f of Object.values(svc)) f.mockReset();
  cfg.estadoEntorno.mockReset();
  cfg.estadoEntorno.mockResolvedValue(ENTORNO);
  svc.obtener.mockResolvedValue(DTO);
  svc.iniciar.mockResolvedValue({ url: 'https://api.ejemplo.test/api/flito/outlook/oauth/arrancar', boleto: 'B'.repeat(43) });
  svc.arrancar.mockResolvedValue({ ok: true, urlEntra: 'https://login.microsoftonline.com/t/oauth2/v2.0/authorize?x=1', nonce: 'nonce-prueba' });
  svc.callback.mockResolvedValue({ ok: true });
  svc.desconectar.mockResolvedValue(undefined);
  svc.editar.mockResolvedValue(DTO);
  svc.listarRem.mockResolvedValue([]);
  svc.guardarRem.mockResolvedValue([{ id: 'r1', patron: '@aliado.com', creadoEn: '2035-03-01T10:00:00.000Z' }]);
  svc.admin.mockResolvedValue({ conexiones: [], total: 0, limite: 50, desde: 0 });
  svc.guardarAjenos.mockResolvedValue([]);
  svc.historial.mockResolvedValue({ items: [], total: 0, limite: 25, desde: 0 });
  todo = await testToken({ role: 'admin', sub: 9101, funciones: Object.values(F) });
  soloVer = await testToken({ role: 'compliance', sub: 9102, funciones: [F.ver] });
  sinNada = await testToken({ role: 'transito', sub: 9103 });
});

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const RUTAS: Array<[string, string, object | undefined]> = [
  ['get', '/conexion', undefined], ['post', '/oauth/iniciar', {}], ['post', '/desconectar', {}],
  ['patch', '/conexion', { intervaloMinutos: 30 }], ['get', '/remitentes', undefined], ['put', '/remitentes', { patrones: [] }],
  ['get', '/historial', undefined],
  ['get', '/admin/conexiones', undefined], ['put', `/admin/conexiones/${ID}/remitentes`, { patrones: [] }],
];
const llamar = (t: string | null, m: string, ruta: string, body?: object) => {
  const r = (request(app) as unknown as Record<string, (u: string) => request.Test>)[m](`${BASE}${ruta}`);
  if (t) r.set(auth(t));
  return body === undefined ? r : r.send(body);
};

describe('guardas', () => {
  it('sin sesión → 401 en las rutas autenticadas', async () => {
    for (const [m, ruta, body] of RUTAS) expect((await llamar(null, m, ruta, body)).status, `${m} ${ruta}`).toBe(401);
    expect(Object.values(svc).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it('sin ninguna operación → 403 en las rutas, sin llamar al servicio', async () => {
    for (const [m, ruta, body] of RUTAS) expect((await llamar(sinNada, m, ruta, body)).status, `${m} ${ruta}`).toBe(403);
    expect(Object.values(svc).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it('con solo `ver`: lee (200) pero no conecta, desconecta, edita ni administra (403)', async () => {
    expect((await llamar(soloVer, 'get', '/conexion')).status).toBe(200);
    expect((await llamar(soloVer, 'get', '/remitentes')).status).toBe(200);
    expect((await llamar(soloVer, 'get', '/historial')).status).toBe(200);
    for (const [m, ruta, body] of RUTAS) {
      if (m === 'get' && (ruta === '/conexion' || ruta === '/remitentes' || ruta === '/historial')) continue;
      expect((await llamar(soloVer, m, ruta, body)).status, `${m} ${ruta}`).toBe(403);
    }
    expect(svc.editar).not.toHaveBeenCalled();
    expect(svc.guardarAjenos).not.toHaveBeenCalled();
  });

  it('todas las respuestas llevan Cache-Control: no-store', async () => {
    expect((await llamar(todo, 'get', '/conexion')).headers['cache-control']).toBe('no-store');
    expect((await llamar(null, 'get', '/conexion')).headers['cache-control']).toBe('no-store');
  });
});

describe('conexión y OAuth', () => {
  it('GET /conexion devuelve `{conexion, entorno}` y `{conexion:null, entorno}` si nunca conectó; usa el usuario del JWT', async () => {
    const r = await llamar(todo, 'get', '/conexion');
    expect(r.body).toEqual({ conexion: DTO, entorno: ENTORNO });
    expect(svc.obtener).toHaveBeenCalledWith(9101);
    svc.obtener.mockResolvedValue(null);
    expect((await llamar(todo, 'get', '/conexion')).body).toEqual({ conexion: null, entorno: ENTORNO });
  });

  it('POST /oauth/iniciar devuelve `{url, boleto}` del salto', async () => {
    const r = await llamar(todo, 'post', '/oauth/iniciar', {});
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ url: 'https://api.ejemplo.test/api/flito/outlook/oauth/arrancar', boleto: 'B'.repeat(43) });
    expect(svc.iniciar).toHaveBeenCalledWith(9101);
  });

  it('POST /oauth/iniciar sin configuración o sin Redis → 503 sin detalle interno', async () => {
    svc.iniciar.mockRejectedValue(new E.OutlookNoConfiguradoError());
    const a = await llamar(todo, 'post', '/oauth/iniciar', {});
    expect(a.status).toBe(503);
    expect(a.body.motivo).toBe('no_disponible');
    svc.iniciar.mockRejectedValue(new E.OutlookNoDisponibleError());
    expect((await llamar(todo, 'post', '/oauth/iniciar', {})).status).toBe(503);
  });

  it('POST /desconectar → 204 sin cuerpo, y de nuevo 204 (idempotente)', async () => {
    const a = await llamar(todo, 'post', '/desconectar', {});
    expect(a.status).toBe(204);
    expect(a.text).toBe('');
    expect((await llamar(todo, 'post', '/desconectar', {})).status).toBe(204);
    expect(svc.desconectar).toHaveBeenCalledTimes(2);
  });

  it('un error inesperado es 500 sin trazas ni el mensaje interno', async () => {
    svc.obtener.mockRejectedValue(new Error('relation "flito_outlook_conexiones" refresh_cipher secreto'));
    const r = await llamar(todo, 'get', '/conexion');
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toMatch(/relation|refresh_cipher|secreto|stack/i);
  });
});

describe('PATCH /conexion', () => {
  it('intervalo válido → 200 con el DTO', async () => {
    const r = await llamar(todo, 'patch', '/conexion', { intervaloMinutos: 30 });
    expect(r.status).toBe(200);
    expect(svc.editar).toHaveBeenCalledWith(9101, { intervaloMinutos: 30 }, expect.anything());
  });

  it.each([[4], [0], [-1], [1441], [15.5], ['15'], [null]])('intervalo %j → 400, sin llamar al servicio', async (v) => {
    expect((await llamar(todo, 'patch', '/conexion', { intervaloMinutos: v } as object)).status).toBe(400);
    expect(svc.editar).not.toHaveBeenCalled();
  });

  it('los límites 5 y 1440 se aceptan; un campo desconocido (p. ej. estado) se rechaza', async () => {
    expect((await llamar(todo, 'patch', '/conexion', { intervaloMinutos: 5 })).status).toBe(200);
    expect((await llamar(todo, 'patch', '/conexion', { intervaloMinutos: 1440 })).status).toBe(200);
    expect((await llamar(todo, 'patch', '/conexion', { intervaloMinutos: 15, estado: 'activa' })).status).toBe(400);
  });

  it('sin conexión → 404 CONEXION_NO_ENCONTRADA', async () => {
    svc.editar.mockRejectedValue(new E.OutlookConexionNoEncontradaError());
    const r = await llamar(todo, 'patch', '/conexion', { intervaloMinutos: 30 });
    expect(r.status).toBe(404);
    expect(r.body.error).toBe('CONEXION_NO_ENCONTRADA');
  });
});

describe('remitentes', () => {
  it('GET devuelve `{remitentes}`', async () => {
    svc.listarRem.mockResolvedValue([{ id: 'r1', patron: 'a@empresa.com', creadoEn: 'x' }]);
    const r = await llamar(todo, 'get', '/remitentes');
    expect(r.body).toEqual({ remitentes: [{ id: 'r1', patron: 'a@empresa.com', creadoEn: 'x' }] });
  });

  it('PUT válido → 200; repetirlo da el mismo resultado', async () => {
    const a = await llamar(todo, 'put', '/remitentes', { patrones: ['@aliado.com'] });
    const b = await llamar(todo, 'put', '/remitentes', { patrones: ['@aliado.com'] });
    expect(a.status).toBe(200);
    expect(b.body).toEqual(a.body);
    expect(svc.guardarRem).toHaveBeenCalledWith(9101, ['@aliado.com'], expect.anything());
  });

  it('PUT con cuerpo mal formado → 400 sin llamar al servicio', async () => {
    for (const body of [{}, { patrones: 'a@b.co' }, { patrones: [1] }, { patrones: [], otro: 1 }, { patrones: Array.from({ length: 101 }, () => 'a@b.co') }]) {
      expect((await llamar(todo, 'put', '/remitentes', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(svc.guardarRem).not.toHaveBeenCalled();
  });

  it('patrones inválidos → 400 con los índices y SIN repetir el valor enviado', async () => {
    svc.guardarRem.mockRejectedValue(new E.OutlookRemitenteInvalidoError([1, 3]));
    const r = await llamar(todo, 'put', '/remitentes', { patrones: ['a@b.co', 'secreto-raro', 'c@d.co', '@@'] });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ motivo: 'REMITENTE_INVALIDO', indices: [1, 3] });
    expect(JSON.stringify(r.body)).not.toContain('secreto-raro');
  });

  it('sin conexión → 404', async () => {
    svc.guardarRem.mockRejectedValue(new E.OutlookConexionNoEncontradaError());
    expect((await llamar(todo, 'put', '/remitentes', { patrones: [] })).status).toBe(404);
  });
});

describe('GET /historial', () => {
  it('paginación por defecto y respeta limite/desde', async () => {
    const vacio = { items: [], total: 0, limite: 25, desde: 0 };
    svc.historial.mockResolvedValue(vacio);
    const r = await llamar(todo, 'get', '/historial');
    expect(r.status).toBe(200);
    expect(r.body).toEqual(vacio);
    expect(svc.historial).toHaveBeenLastCalledWith(9101, 25, 0, expect.anything());
    await llamar(todo, 'get', '/historial?limite=10&desde=20');
    expect(svc.historial).toHaveBeenLastCalledWith(9101, 10, 20, expect.anything());
  });

  it.each([['limite=0'], ['limite=101'], ['limite=abc'], ['desde=-1']])('?%s → 400', async (q) => {
    expect((await llamar(todo, 'get', `/historial?${q}`)).status).toBe(400);
    expect(svc.historial).not.toHaveBeenCalled();
  });

  it('devuelve filas con fecha, remitente, asunto, pdfs y resultado', async () => {
    const item = {
      mensajeId: 'msg-1', fecha: '2026-12-18T15:00:00.000Z', remitente: 'ops@aliado.com',
      asunto: 'Factura diciembre', pdfs: 2, resultado: 'cargado' as const,
    };
    svc.historial.mockResolvedValue({ items: [item], total: 1, limite: 25, desde: 0 });
    const r = await llamar(todo, 'get', '/historial');
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([item]);
  });
});

describe('administración', () => {
  it('lista con paginación por defecto y respeta limite/desde', async () => {
    expect((await llamar(todo, 'get', '/admin/conexiones')).status).toBe(200);
    expect(svc.admin).toHaveBeenLastCalledWith(50, 0, expect.anything());
    await llamar(todo, 'get', '/admin/conexiones?limite=10&desde=20');
    expect(svc.admin).toHaveBeenLastCalledWith(10, 20, expect.anything());
  });

  it.each([['limite=0'], ['limite=101'], ['limite=abc'], ['desde=-1']])('?%s → 400 (nunca se devuelve la tabla entera)', async (q) => {
    expect((await llamar(todo, 'get', `/admin/conexiones?${q}`)).status).toBe(400);
    expect(svc.admin).not.toHaveBeenCalled();
  });

  it('PUT remitentes ajenos: id no uuid → 400; inexistente → 404; válido → 200', async () => {
    expect((await llamar(todo, 'put', '/admin/conexiones/no-uuid/remitentes', { patrones: [] })).status).toBe(400);
    svc.guardarAjenos.mockRejectedValueOnce(new E.OutlookConexionNoEncontradaError());
    expect((await llamar(todo, 'put', `/admin/conexiones/${ID}/remitentes`, { patrones: ['a@b.co'] })).status).toBe(404);
    expect((await llamar(todo, 'put', `/admin/conexiones/${ID}/remitentes`, { patrones: ['a@b.co'] })).status).toBe(200);
    expect(svc.guardarAjenos).toHaveBeenLastCalledWith(ID, ['a@b.co'], 9101, expect.anything());
  });
});

describe('GET /oauth/callback (excepción pública: autentica el state)', () => {
  const spa = () => env.PUBLIC_URL.replace(/\/+$/, '');

  it('sin JWT: éxito → 302 a la SPA con ?conectado=1', async () => {
    const r = await request(app).get(`${BASE}/oauth/callback?code=abc&state=${'A'.repeat(43)}`).redirects(0);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe(`${spa()}/flito/comprobantes/outlook?conectado=1`);
    expect(svc.callback).toHaveBeenCalledWith({ code: 'abc', state: 'A'.repeat(43) }, undefined);
  });

  it('fallo → 302 con ?error=<código corto>; jamás JSON ni detalle', async () => {
    svc.callback.mockResolvedValue({ ok: false, codigo: 'intercambio_fallido' });
    const r = await request(app).get(`${BASE}/oauth/callback?code=abc&state=${'A'.repeat(43)}`).redirects(0);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe(`${spa()}/flito/comprobantes/outlook?error=intercambio_fallido`);
    expect(r.text).not.toContain('abc');
  });

  it('el consentimiento negado llega como ?error= de Entra y se reenvía al servicio', async () => {
    svc.callback.mockResolvedValue({ ok: false, codigo: 'acceso_denegado' });
    const r = await request(app).get(`${BASE}/oauth/callback?error=access_denied&state=${'A'.repeat(43)}`).redirects(0);
    expect(r.headers.location).toMatch(/error=acceso_denegado$/);
  });

  it('query con parámetros desconocidos o excesivos → 302 state_invalido sin llegar al servicio', async () => {
    const r = await request(app).get(`${BASE}/oauth/callback?code=${'x'.repeat(5000)}&state=s`).redirects(0);
    expect(r.status).toBe(302);
    expect(r.headers.location).toMatch(/error=state_invalido$/);
    expect(svc.callback).not.toHaveBeenCalled();
  });
});

describe('POST /oauth/arrancar (excepción pública: Origin de la SPA + boleto → cookie y 303 a Entra)', () => {
  const spa = () => env.PUBLIC_URL.replace(/\/+$/, '');
  const arrancar = (origin: string | null, cuerpo: Record<string, string> = { boleto: 'B'.repeat(43) }) => {
    const p = request(app).post(`${BASE}/oauth/arrancar`).type('form');
    if (origin !== null) p.set('Origin', origin);
    return p.send(cuerpo).redirects(0);
  };

  it('con el Origin de la SPA pone la cookie HttpOnly/Secure/SameSite=Lax y redirige a Entra, sin JWT', async () => {
    const r = await arrancar(new URL(env.PUBLIC_URL).origin);
    expect(r.status).toBe(303);
    expect(r.headers.location).toMatch(/^https:\/\/login\.microsoftonline\.com\//);
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toContain('=nonce-prueba;');
    expect(cookie).toContain('Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax');
    expect(cookie).not.toContain('Domain=');
    expect(svc.arrancar).toHaveBeenCalledWith('B'.repeat(43));
  });

  it.each([['ajeno', 'https://atacante.example'], ['hermano', 'https://api.ejemplo.test'], ['null', 'null'], ['ausente', null]])(
    'Origin %s → 303 state_invalido, sin cookie y sin llegar al servicio', async (_n, origin) => {
      const r = await arrancar(origin);
      expect(r.headers.location).toBe(`${spa()}/flito/comprobantes/outlook?error=state_invalido`);
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(svc.arrancar).not.toHaveBeenCalled();
    });

  it('sin boleto o con claves de más → 303 state_invalido; no hay GET (no sirve como enlace)', async () => {
    const origin = new URL(env.PUBLIC_URL).origin;
    for (const cuerpo of [{}, { boleto: 'x', otra: 'y' }] as Record<string, string>[]) {
      expect((await arrancar(origin, cuerpo)).headers.location).toMatch(/error=state_invalido$/);
    }
    expect(svc.arrancar).not.toHaveBeenCalled();
    expect((await request(app).get(`${BASE}/oauth/arrancar?boleto=${'B'.repeat(43)}`).redirects(0)).status).toBe(401);
  });
});
