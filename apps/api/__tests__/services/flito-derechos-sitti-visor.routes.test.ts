/**
 * Visor noVNC de «Renovar acceso» (Épica #15156) sobre la app REAL y un sidecar de mentira: la iframe no
 * manda Bearer, así que HTTP y WebSocket los autoriza solo el ticket del job activo; el resto del router
 * de derechos sigue pidiendo sesión.
 */
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const envSitti = vi.hoisted(() => {
  process.env.SITTI_SESSION_INTERNAL_TOKEN = 'test-internal-token-32chars!!';
  process.env.SITTI_SESSION_TICKET_SECRET = 'test-ticket-secret-32chars!!!!!';
  process.env.SITTI_BASE_SITE_URL = 'https://ejemplo.sharepoint.com/personal/demo';
  process.env.SITTI_STORAGE_STATE_PATH = '/data/estado-de-prueba.json';
  return { jobId: '77777777-7777-4777-8777-777777777777' };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/utils/lock.js', () => ({
  withLock: (_n: string, _t: number, fn: () => Promise<unknown>) => fn(),
}));

const vistas: { url: string; cookie?: string; authorization?: string }[] = [];
const sidecar = http.createServer((req, res) => {
  if (req.url?.startsWith('/novnc/')) {
    vistas.push({ url: req.url, cookie: req.headers.cookie, authorization: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<p>visor</p>');
    return;
  }
  res.writeHead(req.url?.endsWith('/cancel') ? 200 : 201, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jobId: envSitti.jobId, status: 'starting' }));
});
sidecar.on('upgrade', (req, socket) => {
  vistas.push({ url: req.url!, cookie: req.headers.cookie });
  socket.on('error', () => socket.destroy());
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
  socket.on('data', (d) => socket.write(d));
});

const puerto = (s: http.Server) => (s.address() as AddressInfo).port;
const escuchar = (s: http.Server) => new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
const BASE = '/api/flito/derechos/drive/sesion';

let api: http.Server;
let servicio: typeof import('../../src/modules/flito-derechos/flito-derechos-sitti-sesion.service.js');
let cookie: string;

beforeAll(async () => {
  await escuchar(sidecar);
  process.env.SITTI_SESSION_URL = `http://127.0.0.1:${puerto(sidecar)}`;
  const { createApp } = await import('../../src/app.js');
  servicio = await import('../../src/modules/flito-derechos/flito-derechos-sitti-sesion.service.js');
  api = http.createServer(createApp());
  servicio.attachSittiSesionWsProxy(api);
  await escuchar(api);
  cookie = `${servicio.TICKET_COOKIE}=${(await servicio.iniciarSesion(5)).ticket}`;
}, 60_000);

afterAll(() => {
  for (const s of [api, sidecar]) {
    s.closeAllConnections();
    s.close();
  }
});

/** El origen de la propia página (el navegador lo manda siempre en un WebSocket). */
const propio = () => `http://127.0.0.1:${puerto(api)}`;

/** Upgrade con la línea de petición tal cual (lo que `http.request` no deja escribir). */
function crudo(ruta: string): Promise<string> {
  return new Promise((ok, mal) => {
    let visto = '';
    const s = net.connect(puerto(api), '127.0.0.1', () => {
      s.write(`GET ${ruta} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`);
    });
    s.on('data', (d) => { visto += d.toString(); });
    s.on('close', () => ok(visto));
    s.on('error', mal);
  });
}

/** Abre un upgrade y devuelve el estado y, si es 101, el eco de un mensaje. */
function upgrade(ruta: string, cabeceras: Record<string, string>): Promise<{ estado: number; eco?: string }> {
  return new Promise((ok, mal) => {
    const req = http.request({
      host: '127.0.0.1', port: puerto(api), path: ruta,
      headers: { connection: 'Upgrade', upgrade: 'websocket', origin: propio(), ...cabeceras },
    });
    req.on('upgrade', (res, socket) => {
      socket.once('data', (d) => { socket.destroy(); ok({ estado: res.statusCode!, eco: d.toString() }); });
      socket.write('hola');
    });
    req.on('response', (res) => { res.resume(); ok({ estado: res.statusCode! }); });
    req.on('error', mal);
    req.end();
  });
}

describe('visor noVNC: solo el ticket', () => {
  it('con la cookie y sin Bearer sirve el visor, y no reenvía la cookie al sidecar', async () => {
    const r = await request(api).get(`${BASE}/vnc/vnc.html?autoconnect=1`).set('Cookie', cookie);
    expect(r.status).toBe(200);
    expect(r.text).toContain('visor');
    expect(vistas.at(-1)).toEqual({ url: '/novnc/vnc.html?autoconnect=1', cookie: undefined, authorization: undefined });
  });

  it('sin ticket o con uno manipulado → 401 del ticket', async () => {
    const sin = await request(api).get(`${BASE}/vnc/vnc.html`);
    expect(sin.status).toBe(401);
    expect(sin.body.code).toBe('SittiTicketMissing');
    const malo = await request(api).get(`${BASE}/vnc/vnc.html`).set('Cookie', `${cookie}x`);
    expect(malo.body.code).toBe('SittiTicketInvalid');
  });

  it('el proxy no sale de los estáticos del visor', async () => {
    const antes = vistas.length;
    const r = await request(api).get(`${BASE}/vnc/%252e%252e/v1/health`).set('Cookie', cookie);
    expect(r.status).toBe(404);
    expect(vistas).toHaveLength(antes);
  });

  it('las demás rutas de la sesión siguen pidiendo Bearer aunque llegue la cookie', async () => {
    for (const r of [
      await request(api).get(`${BASE}/estado`).set('Cookie', cookie),
      await request(api).post(`${BASE}/iniciar`).set('Cookie', cookie).send({}),
      await request(api).post(`${BASE}/cancelar`).set('Cookie', cookie).send({}),
    ]) {
      expect(r.status).toBe(401);
    }
  });

  it('WebSocket: 101 y eco con la cookie; 401 sin ella', async () => {
    expect(await upgrade(`${BASE}/vnc/websockify`, { cookie })).toEqual({ estado: 101, eco: 'hola' });
    expect(vistas.at(-1)).toEqual({ url: '/novnc/websockify', cookie: undefined });
    expect((await upgrade(`${BASE}/vnc/websockify`, {})).estado).toBe(401);
  });

  it('WebSocket: 403 sin Origin o desde un subdominio hermano; pasa el de CORS_ORIGIN', async () => {
    const { corsOrigins } = await import('../../src/config/env.js');
    const ruta = `${BASE}/vnc/websockify`;
    for (const origin of ['', 'https://otro.operaciones.flitsas.online', 'null']) {
      expect((await upgrade(ruta, { cookie, origin })).estado).toBe(403);
    }
    expect((await upgrade(ruta, { cookie, origin: corsOrigins[0]! })).estado).toBe(101);
    // Detrás del nginx web llega `Host` sin puerto y `Origin` con él.
    expect((await upgrade(ruta, { cookie, host: 'localhost', origin: 'http://localhost:8080' })).estado).toBe(101);
  });

  it('un upgrade con una ruta imposible se descarta sin tumbar la API', async () => {
    for (const ruta of ['//', '//[']) expect(await crudo(ruta)).toBe('');
    expect((await upgrade(`${BASE}/vnc/websockify`, { cookie })).estado).toBe(101);
  });

  it('cancelar corta el visor abierto: el display es compartido con el siguiente job', async () => {
    const cerrado = new Promise<void>((ok, mal) => {
      const req = http.request({
        host: '127.0.0.1', port: puerto(api), path: `${BASE}/vnc/websockify`,
        headers: { connection: 'Upgrade', upgrade: 'websocket', origin: propio(), cookie },
      });
      req.on('upgrade', (_res, socket) => {
        socket.on('close', () => ok());
        socket.resume();
        servicio.cancelarSesion().catch(mal);
      });
      req.on('error', mal);
      req.end();
    });
    await cerrado;
  });

  it('sin job activo, el ticket firmado no abre ni HTTP ni WebSocket', async () => {
    servicio._resetSittiSesionStateForTests();
    expect((await request(api).get(`${BASE}/vnc/vnc.html`).set('Cookie', cookie)).status).toBe(401);
    expect((await upgrade(`${BASE}/vnc/websockify`, { cookie })).estado).toBe(401);
  });
});

describe('cupos', () => {
  it('agotado el de iniciar, cancelar conserva el suyo', async () => {
    const { sittiSesionLimiter, sittiCancelarLimiter } = await import('../../src/shared/middleware/rateLimiter.js');
    const { default: express } = await import('express');
    const a = express();
    a.post('/iniciar', sittiSesionLimiter, (_q, s) => { s.json({}); });
    a.post('/cancelar', sittiCancelarLimiter, (_q, s) => { s.json({}); });
    for (let i = 0; i < 5; i += 1) expect((await request(a).post('/iniciar')).status).toBe(200);
    expect((await request(a).post('/iniciar')).status).toBe(429);
    expect((await request(a).post('/cancelar')).status).toBe(200);
  });
});
