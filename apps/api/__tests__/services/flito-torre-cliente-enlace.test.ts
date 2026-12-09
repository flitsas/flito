// Épica #14682 (ADR-0058) — administración del enlace sin login de la torre por cliente (`/api/flito/torre-cliente`).
// Rutas reales sobre `createApp()` + servicio real (cifrado y hash reales); solo se sustituyen el acceso a datos
// (`repoEnlaces`, por un almacén en memoria), la ficha de concesión (`obtenerFicha`) y `audit()`.
// Cubre: RN-1 (mismo url al reactivar), RN-12 (inactivar conserva el token), PUT false sin enlace no crea fila,
// regenerar (el token viejo no resuelve y el nuevo sí), 409 ENLACE_INEXISTENTE, 404, 400, 403, `audit` sin secretos,
// token cifrado en BD y `Cache-Control: no-store`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const jerarquia = vi.hoisted(() => ({ obtenerFicha: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.service.js')>();
  return { ...real, obtenerFicha: jerarquia.obtenerFicha };
});

const { ClienteNoEncontradoError } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.service.js');
const servicio = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js');
const { repoEnlaces, resolverEnlacePorToken } = servicio;
type FilaEnlace = import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js').FilaEnlace;
const { createApp } = await import('../../src/app.js');
const app = createApp();

const CLIENTE = 42;
const CABEZA = 50;
const INEXISTENTE = 999;
const BASE = '/api/flito/torre-cliente/companias';
const ruta = (id: number | string) => `${BASE}/${id}/enlace`;

// Almacén en memoria con la misma unicidad que la tabla (RN-1: una fila por cliente).
let filas: Map<number, FilaEnlace>;
let secuencia = 0;

function instalarRepo(): void {
  vi.spyOn(repoEnlaces, 'buscarPorCliente').mockImplementation(async (clienteId) => filas.get(clienteId) ?? null);
  vi.spyOn(repoEnlaces, 'insertarOActivar').mockImplementation(async (v) => {
    const previa = filas.get(v.clienteId);
    if (previa) {
      const act = { ...previa, activa: true, actualizadoEn: new Date() };
      filas.set(v.clienteId, act);
      return act;
    }
    const ahora = new Date();
    const fila = {
      id: `00000000-0000-4000-8000-${String(++secuencia).padStart(12, '0')}`,
      clienteId: v.clienteId, activa: v.activa ?? false, tokenHash: v.tokenHash, tokenCipher: v.tokenCipher as Buffer,
      tokenIv: v.tokenIv as Buffer, tokenAuthTag: v.tokenAuthTag as Buffer, aadNonce: v.aadNonce, keyVersion: v.keyVersion ?? 1,
      creadoPor: v.creadoPor ?? null, creadoEn: ahora, actualizadoPor: v.actualizadoPor ?? null, actualizadoEn: ahora, regeneradoEn: null,
    } as FilaEnlace;
    filas.set(v.clienteId, fila);
    return fila;
  });
  vi.spyOn(repoEnlaces, 'actualizar').mockImplementation(async (id, cambios) => {
    const previa = [...filas.values()].find((f) => f.id === id)!;
    const act = { ...previa, ...cambios } as FilaEnlace;
    filas.set(previa.clienteId, act);
    return act;
  });
  vi.spyOn(repoEnlaces, 'buscarPorHash').mockImplementation(async (hash) => {
    const f = [...filas.values()].find((x) => x.tokenHash === hash);
    return f ? { enlaceId: f.id, clienteId: f.clienteId, activa: f.activa, clienteActivo: true } : null;
  });
}

const fichaDe = (clienteId: number) => {
  if (clienteId === INEXISTENTE) throw new ClienteNoEncontradoError();
  const base = { compania: { clienteId, nombre: 'X', nit: null, tipoFlit2: null, etiqueta: 'X' }, etiqueta: 'X', padre: null, padrePendiente: null };
  if (clienteId === CABEZA) {
    const hijo = (id: number) => ({ clienteId: id, nombre: `H${id}`, nit: null, tipoFlit2: null, etiqueta: `H${id}` });
    return { ...base, posicion: 'cabeza', hijos: [hijo(51), hijo(52)] };
  }
  return { ...base, posicion: 'independiente', hijos: [] };
};

let admin: string;
const tokenDeUrl = (url: string): string => url.split('#')[1];

async function put(id: number | string, body: unknown) {
  return request(app).put(ruta(id)).set('Authorization', `Bearer ${admin}`).send(body as object);
}
async function regenerar(id: number | string, body: unknown = {}) {
  return request(app).post(`${ruta(id)}/regenerar`).set('Authorization', `Bearer ${admin}`).send(body as object);
}

describe('flito-torre-cliente: administración del enlace', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    filas = new Map();
    auditMock.mockClear();
    jerarquia.obtenerFicha.mockReset();
    jerarquia.obtenerFicha.mockImplementation(async (id: number) => fichaDe(id));
    instalarRepo();
    admin = await testToken({ role: 'admin', sub: 7002 });
  });

  it('GET sin enlace: existe:false, url:null, alcance de la ficha y no-store; no audita', async () => {
    const r = await request(app).get(ruta(CLIENTE)).set('Authorization', `Bearer ${admin}`);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toMatchObject({ clienteId: CLIENTE, existe: false, activa: false, url: null, alcance: { esCabeza: false, companias: 1 } });
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('RN-1: el primer PUT true crea el enlace y un segundo PUT true devuelve el mismo url', async () => {
    const r1 = await put(CLIENTE, { activa: true });
    expect(r1.status).toBe(200);
    expect(r1.headers['cache-control']).toBe('no-store');
    expect(r1.body).toMatchObject({ existe: true, activa: true });
    expect(r1.body.url).toMatch(/\/torre-cliente#[A-Za-z0-9_-]{43}$/);
    const r2 = await put(CLIENTE, { activa: true });
    expect(r2.body.url).toBe(r1.body.url);
    expect(filas.size).toBe(1);
    const g = await request(app).get(ruta(CLIENTE)).set('Authorization', `Bearer ${admin}`);
    expect(g.body.url).toBe(r1.body.url);
  });

  it('RN-12: PUT false conserva el token y reactivar devuelve el mismo url', async () => {
    const creado = await put(CLIENTE, { activa: true });
    const hashAntes = filas.get(CLIENTE)!.tokenHash;
    const off = await put(CLIENTE, { activa: false });
    expect(off.body).toMatchObject({ existe: true, activa: false, url: creado.body.url });
    expect(filas.get(CLIENTE)!.tokenHash).toBe(hashAntes);
    const on = await put(CLIENTE, { activa: true });
    expect(on.body).toMatchObject({ activa: true, url: creado.body.url });
  });

  it('PUT false sin enlace no crea fila ni audita: existe:false', async () => {
    const r = await put(CLIENTE, { activa: false });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ existe: false, activa: false, url: null });
    expect(filas.size).toBe(0);
    expect(repoEnlaces.insertarOActivar).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('regenerar cambia el url: el token viejo deja de resolver y el nuevo sí', async () => {
    const creado = await put(CLIENTE, { activa: true });
    const viejo = tokenDeUrl(creado.body.url);
    expect(await resolverEnlacePorToken(viejo)).toMatchObject({ clienteId: CLIENTE, activa: true, clienteActivo: true });

    const r = await regenerar(CLIENTE);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.url).not.toBe(creado.body.url);
    expect(r.body.regeneradoEn).toEqual(expect.any(String));
    const nuevo = tokenDeUrl(r.body.url);
    expect(await resolverEnlacePorToken(viejo)).toBeNull();
    expect(await resolverEnlacePorToken(nuevo)).toMatchObject({ clienteId: CLIENTE, enlaceId: filas.get(CLIENTE)!.id });
  });

  it('resolverEnlacePorToken: un token con forma inválida devuelve null sin consultar', async () => {
    for (const t of ['', 'corto', 'a'.repeat(44), `${'a'.repeat(42)}+`, 123, null]) {
      expect(await resolverEnlacePorToken(t)).toBeNull();
    }
    expect(repoEnlaces.buscarPorHash).not.toHaveBeenCalled();
  });

  it('regenerar sin enlace da 409 ENLACE_INEXISTENTE', async () => {
    const r = await regenerar(CLIENTE);
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: 'ENLACE_INEXISTENTE' });
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('un cliente inexistente o borrado da 404 en las tres rutas', async () => {
    const g = await request(app).get(ruta(INEXISTENTE)).set('Authorization', `Bearer ${admin}`);
    expect(g.status).toBe(404);
    expect(g.body).toEqual({ error: 'CLIENTE_NO_ENCONTRADO' });
    expect((await put(INEXISTENTE, { activa: true })).status).toBe(404);
    expect((await regenerar(INEXISTENTE)).status).toBe(404);
    expect(filas.size).toBe(0);
  });

  it.each([
    ['sin activa', {}],
    ['activa no booleana', { activa: 'si' }],
    ['campo extra (.strict)', { activa: true, token: 'x' }],
  ])('PUT con body inválido (%s) da 400', async (_n, body) => {
    expect((await put(CLIENTE, body)).status).toBe(400);
    expect(filas.size).toBe(0);
  });

  it('regenerar con body no vacío y :clienteId inválido dan 400', async () => {
    expect((await regenerar(CLIENTE, { activa: true })).status).toBe(400);
    expect((await request(app).get(ruta('abc')).set('Authorization', `Bearer ${admin}`)).status).toBe(400);
  });

  it('sin la función `clients.torre_cliente.gestionar`: 403 en las tres rutas; sin sesión: 401', async () => {
    const otro = await testToken({ role: 'transito', sub: 7001 });
    expect((await request(app).get(ruta(CLIENTE)).set('Authorization', `Bearer ${otro}`)).status).toBe(403);
    expect((await request(app).put(ruta(CLIENTE)).set('Authorization', `Bearer ${otro}`).send({ activa: true })).status).toBe(403);
    expect((await request(app).post(`${ruta(CLIENTE)}/regenerar`).set('Authorization', `Bearer ${otro}`).send({})).status).toBe(403);
    expect((await request(app).get(ruta(CLIENTE))).status).toBe(401);
    expect(jerarquia.obtenerFicha).not.toHaveBeenCalled();
  });

  it('audit: un evento por mutación, solo ids; nunca el token, su hash ni la url', async () => {
    const r1 = await put(CLIENTE, { activa: true });
    await put(CLIENTE, { activa: false });
    await put(CLIENTE, { activa: true });
    const r4 = await regenerar(CLIENTE);
    const enlaceId = filas.get(CLIENTE)!.id;

    const eventos = auditMock.mock.calls.map((c) => JSON.parse(c[1].detail).evento);
    expect(eventos).toEqual([
      'torre_cliente.enlace.crear', 'torre_cliente.enlace.inactivar', 'torre_cliente.enlace.activar', 'torre_cliente.enlace.regenerar',
    ]);
    expect(auditMock.mock.calls[0][1]).toMatchObject({ action: 'create', resource: 'torre_cliente.enlace', resourceId: enlaceId });
    expect(JSON.parse(auditMock.mock.calls[3][1].detail)).toEqual({ evento: 'torre_cliente.enlace.regenerar', clienteId: CLIENTE, enlaceId });

    const volcado = JSON.stringify(auditMock.mock.calls.map((c) => c[1]));
    for (const url of [r1.body.url, r4.body.url]) {
      expect(volcado).not.toContain(tokenDeUrl(url));
      expect(volcado).not.toContain(url);
    }
    expect(volcado).not.toContain(filas.get(CLIENTE)!.tokenHash);
    expect(volcado).not.toContain('torre-cliente#');
  });

  it('el token guardado no es el token en claro: va cifrado y su hash es SHA-256 hex', async () => {
    const r = await put(CLIENTE, { activa: true });
    const token = tokenDeUrl(r.body.url);
    const f = filas.get(CLIENTE)!;
    expect(f.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(f.tokenHash).not.toBe(token);
    expect(Buffer.isBuffer(f.tokenCipher)).toBe(true);
    expect(f.tokenCipher.toString('utf8')).not.toContain(token);
    expect(f.tokenCipher.toString('base64url')).not.toBe(token);
    expect(JSON.stringify(f)).not.toContain(token);
  });

  it('alcance: una cabeza de concesión cuenta a sus hijas', async () => {
    const r = await put(CABEZA, { activa: true });
    expect(r.body.alcance).toEqual({ esCabeza: true, companias: 3 });
  });
});
