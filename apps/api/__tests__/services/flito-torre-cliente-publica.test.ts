// Épica #14682 (ADR-0058) — vista PÚBLICA de la torre del cliente: `POST /api/public/torre-cliente/{consultar,detalle}`.
// Rutas reales sobre `createApp()` + composición real del tablero. Se sustituyen: el acceso al enlace (`repoEnlaces`),
// la concesión (`companiasDeConcesion`), la existencia de datos (`repoTorreCliente`), los umbrales, la transacción de
// la Torre (`enTorre` con un ejecutor falso) y el CÁLCULO de cada bloque (`calculosBloque`, para observar el alcance
// que recibe y forzar errores). La paridad cifra ↔ detalle y el SQL de cada bloque los prueban
// `flito-torre-cliente-paridad.test.ts` y `flito-torre-cliente-detalle.test.ts`.
// Cubre: 404 genérico idéntico (mal formado, desconocido, cliente borrado), inactiva sin cifras (enlace inactivo y
// cliente desactivado), RN-3 (solo ese cliente; cabeza con hijas; hija sola), `.strict()` rechaza `companiaIds`,
// rango > 24 meses → 400, un bloque con error no tumba a los demás (y todos → 503), cabeceras `no-store`, y RN-7
// (la tabla de gestores agrupa por `nombre_gestor`, nunca por el correo).
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE, MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/middleware/rateLimiter.js')>();
  const pasa = (_req: unknown, _res: unknown, next: () => void) => next();
  return { ...real, apiLimiter: pasa, torreClienteConsultaLimiter: pasa, torreClienteDetalleLimiter: pasa };
});
const consultas = vi.hoisted(() => ({ sql: [] as SQL[] }));
vi.mock('../../src/modules/flito-torre/flito-torre.metricas.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.metricas.service.js')>();
  return {
    ...real,
    enTorre: async (fn: (q: unknown) => Promise<unknown>) => fn(async (s: SQL) => { consultas.sql.push(s); return []; }),
  };
});
vi.mock('../../src/modules/flito-torre/flito-torre.umbrales.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.umbrales.service.js')>();
  return {
    ...real,
    valoresUmbrales: vi.fn().mockResolvedValue({
      dias_borrador_abandonado: 5, dias_respuesta_ot: 2, dias_soat_por_vencer: 30, horas_soat_impuesto_sin_soporte: 24,
    }),
  };
});
const jer = vi.hoisted(() => ({ companiasDeConcesion: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>();
  return { ...real, companiasDeConcesion: jer.companiasDeConcesion };
});

const { repoEnlaces } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js');
const { repoTorreCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js');
const { calculosBloque } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js');
type EntornoTablero = import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js').EntornoTablero;
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/public/torre-cliente';
const token = (c: string) => c.repeat(43);
const T_SOLO = token('A');
const T_CABEZA = token('B');
const T_HIJA = token('C');
const T_INACTIVO = token('D');
const T_DESACTIVADO = token('E');
const T_BORRADO = token('F');
const T_DESCONOCIDO = token('G');
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

const ENLACES: Record<string, { clienteId: number; activa: boolean; clienteActivo: boolean }> = {
  [sha(T_SOLO)]: { clienteId: 42, activa: true, clienteActivo: true },
  [sha(T_CABEZA)]: { clienteId: 50, activa: true, clienteActivo: true },
  [sha(T_HIJA)]: { clienteId: 51, activa: true, clienteActivo: true },
  [sha(T_INACTIVO)]: { clienteId: 42, activa: false, clienteActivo: true },
  [sha(T_DESACTIVADO)]: { clienteId: 42, activa: true, clienteActivo: false },
  [sha(T_BORRADO)]: { clienteId: 66, activa: true, clienteActivo: true },
};
const CONCESIONES: Record<number, { esCabeza: boolean; companias: { id: number; nombre: string }[] }> = {
  42: { esCabeza: false, companias: [{ id: 42, nombre: 'Cliente Solo' }] },
  50: { esCabeza: true, companias: [{ id: 50, nombre: 'Cabeza' }, { id: 51, nombre: 'Hija Uno' }, { id: 52, nombre: 'Hija Dos' }] },
  51: { esCabeza: false, companias: [{ id: 51, nombre: 'Hija Uno' }] },
  // 66: cliente borrado después de resolver el enlace → la concesión no lo encuentra.
  66: { esCabeza: false, companias: [] },
};

const NOMBRES_BLOQUE = Object.keys(calculosBloque) as (keyof typeof calculosBloque)[];
let entornos: EntornoTablero[];

beforeEach(() => {
  vi.restoreAllMocks();
  consultas.sql = [];
  entornos = [];
  vi.spyOn(repoEnlaces, 'buscarPorHash').mockImplementation(async (hash) => {
    const e = ENLACES[hash];
    return e ? { enlaceId: `00000000-0000-4000-8000-${String(e.clienteId).padStart(12, '0')}`, ...e } : null;
  });
  jer.companiasDeConcesion.mockReset();
  jer.companiasDeConcesion.mockImplementation(async (id: number) => CONCESIONES[id] ?? { esCabeza: false, companias: [] });
  vi.spyOn(repoTorreCliente, 'tieneDatos').mockResolvedValue(true);
  for (const n of NOMBRES_BLOQUE) {
    vi.spyOn(calculosBloque, n).mockImplementation((async (_q: unknown, e: EntornoTablero) => { entornos.push(e); return { bloque: n }; }) as never);
  }
});

const consultar = (body: object) => request(app).post(`${BASE}/consultar`).send(body);
const detalle = (body: object) => request(app).post(`${BASE}/detalle`).send(body);

function cabecerasPublicas(r: request.Response) {
  expect(r.headers['cache-control']).toBe('no-store');
  expect(r.headers['referrer-policy']).toBe('no-referrer');
  expect(r.headers['x-robots-tag']).toBe('noindex, nofollow');
}

describe('torre del cliente pública — 404 genérico, sin oráculo', () => {
  it('token mal formado, desconocido y cliente borrado dan el MISMO 404 (status, cuerpo y cabeceras)', async () => {
    const respuestas = [
      await consultar({ token: 'corto' }),
      await consultar({ token: `${'A'.repeat(42)}*` }),
      await consultar({}),
      await consultar({ token: T_DESCONOCIDO }),
      await consultar({ token: T_BORRADO }),
      await detalle({ token: T_DESCONOCIDO, origen: 'creados', pagina: 1, tamano: 25 }),
    ];
    for (const r of respuestas) {
      expect(r.status).toBe(404);
      expect(r.body).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
      cabecerasPublicas(r);
    }
    expect(entornos).toHaveLength(0);
  });

  it('en /detalle, la torre inactiva y el cliente desactivado también son el 404 genérico', async () => {
    for (const t of [T_INACTIVO, T_DESACTIVADO]) {
      const r = await detalle({ token: t, origen: 'creados', pagina: 1, tamano: 25 });
      expect(r.status).toBe(404);
      expect(r.body).toEqual({ error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
    }
  });

  it('si falla el lookup del enlace → 503 no_disponible (sin el mensaje interno)', async () => {
    vi.spyOn(repoEnlaces, 'buscarPorHash').mockRejectedValue(new Error('conexión caída a 10.0.0.1'));
    const r = await consultar({ token: T_SOLO });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
  });
});

describe('RN-2 — torre inactiva: solo el nombre, ninguna cifra', () => {
  it.each([['enlace inactivo', T_INACTIVO], ['cliente desactivado', T_DESACTIVADO]])('%s → 200 inactiva sin bloques', async (_n, t) => {
    const r = await consultar({ token: t });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ estado: 'inactiva', cliente: { nombre: 'Cliente Solo' } });
    cabecerasPublicas(r);
    expect(entornos).toHaveLength(0);
    expect(repoTorreCliente.tieneDatos).not.toHaveBeenCalled();
  });
});

describe('RN-3 — alcance: solo ese cliente (la cabeza con sus hijas)', () => {
  const alcances = () => [...new Set(entornos.map((e) => JSON.stringify([e.ctx.alcance, e.ctxHoy.alcance, e.ctxAnterior.alcance])))];

  it('cliente independiente: publico_companias [42], sin dinero y sin «Por compañía»', async () => {
    const r = await consultar({ token: T_SOLO, desde: '2026-11-01', hasta: '2026-11-30' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ estado: 'activa', cliente: { nombre: 'Cliente Solo', esCabeza: false, companias: [] } });
    expect(r.body.bloques.porCompania).toBeNull();
    const a = { enlace: 'publico_companias', companiaIds: [42] };
    expect(alcances()).toEqual([JSON.stringify([a, a, a])]);
    expect(entornos.every((e) => e.ctx.dinero === false && e.ctx.funciones?.size === 0)).toBe(true);
    expect(entornos.every((e) => Object.keys(e.ctx.filtro).join() === 'rango')).toBe(true);
  });

  it('cabeza de concesión: sus hijas entran al alcance y aparece «Por compañía»', async () => {
    const r = await consultar({ token: T_CABEZA });
    expect(r.status).toBe(200);
    expect(r.body.cliente).toEqual({ nombre: 'Cabeza', esCabeza: true, companias: ['Cabeza', 'Hija Uno', 'Hija Dos'] });
    expect(r.body.bloques.porCompania).toEqual({ estado: 'ok', datos: { bloque: 'porCompania' } });
    const a = { enlace: 'publico_companias', companiaIds: [50, 51, 52] };
    expect(alcances()).toEqual([JSON.stringify([a, a, a])]);
  });

  it('una hija se ve sola: ni la cabeza ni sus hermanas', async () => {
    const r = await consultar({ token: T_HIJA });
    expect(r.status).toBe(200);
    expect(r.body.cliente).toEqual({ nombre: 'Hija Uno', esCabeza: false, companias: [] });
    const a = { enlace: 'publico_companias', companiaIds: [51] };
    expect(alcances()).toEqual([JSON.stringify([a, a, a])]);
  });

  it('RN-10: sin ningún dato del cliente → sin_datos, sin bloques', async () => {
    vi.spyOn(repoTorreCliente, 'tieneDatos').mockResolvedValue(false);
    const r = await consultar({ token: T_SOLO });
    expect(r.status).toBe(200);
    expect(r.body.estado).toBe('sin_datos');
    expect(r.body.bloques).toBeUndefined();
    expect(entornos).toHaveLength(0);
  });
});

describe('validación del body (Zod .strict()) y rango', () => {
  it('rechaza `companiaIds` (y cualquier campo extra) con 400, sin resolver el enlace', async () => {
    for (const extra of [{ companiaIds: [1, 2] }, { organismos: ['05001'] }, { filtro: {} }]) {
      const r = await consultar({ token: T_SOLO, ...extra });
      expect(r.status).toBe(400);
      cabecerasPublicas(r);
    }
    const d = await detalle({ token: T_SOLO, origen: 'creados', pagina: 1, tamano: 25, companiaIds: [99] });
    expect(d.status).toBe(400);
    expect(repoEnlaces.buscarPorHash).not.toHaveBeenCalled();
  });

  it('rango de más de 24 meses → 400 RANGO_EXCEDIDO; desde > hasta → 400', async () => {
    const r = await consultar({ token: T_SOLO, desde: '2023-01-01', hasta: '2025-06-30' });
    expect(r.status).toBe(400);
    expect(r.body.motivo).toBe('RANGO_EXCEDIDO');
    const r2 = await consultar({ token: T_SOLO, desde: '2025-06-30', hasta: '2025-06-01' });
    expect(r2.status).toBe(400);
    expect(entornos).toHaveLength(0);
  });

  it('`hasta` en el futuro se recorta a hoy', async () => {
    const r = await consultar({ token: T_SOLO, desde: '2026-11-01', hasta: '2099-12-31' });
    expect(r.status).toBe(200);
    expect(r.body.rango.hasta).toBe(r.body.hoy);
  });

  it('sin `desde` ni `hasta` el rango es el mes en curso de Bogotá (del día 1 a hoy)', async () => {
    const r = await consultar({ token: T_SOLO });
    expect(r.status).toBe(200);
    const desde = `${r.body.hoy.slice(0, 7)}-01`;
    expect(r.body.rango).toEqual({ desde, hasta: r.body.hoy });
    expect(entornos.length).toBeGreaterThan(0);
    expect(entornos.every((e) => e.ctx.filtro.rango?.desde === desde)).toBe(true);
  });
});

describe('RN-11 — cada bloque en su sobre', () => {
  it('un bloque con error no tumba a los demás (motivo, sin total inventado)', async () => {
    vi.spyOn(calculosBloque, 'porGestor').mockRejectedValue(new Error('se cayó'));
    const r = await consultar({ token: T_SOLO });
    expect(r.status).toBe(200);
    expect(r.body.bloques.porGestor).toEqual({ estado: 'error', motivo: 'no_disponible' });
    expect(r.body.bloques.alertas).toEqual({ estado: 'ok', datos: { bloque: 'alertas' } });
    expect(r.body.bloques.soat).toEqual({ estado: 'ok', datos: { bloque: 'soat' } });
  });

  it('un tiempo agotado de la base se reporta como `tiempo_agotado`', async () => {
    vi.spyOn(calculosBloque, 'tendencia').mockRejectedValue(Object.assign(new Error('x'), { code: 'TORRE_TIEMPO_AGOTADO' }));
    const r = await consultar({ token: T_SOLO });
    expect(r.body.bloques.tendencia).toEqual({ estado: 'error', motivo: 'tiempo_agotado' });
  });

  it('si fallan TODOS los bloques → 503 no_disponible', async () => {
    for (const n of NOMBRES_BLOQUE) vi.spyOn(calculosBloque, n).mockRejectedValue(new Error('x'));
    const r = await consultar({ token: T_SOLO });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
  });
});

describe('RN-7 — la tabla de gestores es solo el nombre, nunca el correo', () => {
  it('el SQL de «Por gestor» agrupa por `nombre_gestor` y no lee `correo_gestor` (ni ningún correo)', async () => {
    vi.restoreAllMocks();
    const e = {
      alc: { clienteId: 42, esCabeza: false, companias: [{ id: 42, nombre: 'Cliente Solo' }] },
      ctx: { filtro: { rango: { desde: '2026-11-01', hasta: '2026-11-30' } }, alcance: { enlace: 'publico_companias', companiaIds: [42] }, dinero: false, hoy: '2026-11-30' },
      ctxHoy: { filtro: { rango: { desde: '2026-11-30', hasta: '2026-11-30' } }, alcance: { enlace: 'publico_companias', companiaIds: [42] }, dinero: false, hoy: '2026-11-30' },
      u: { dias_borrador_abandonado: 5, dias_respuesta_ot: 2, dias_soat_por_vencer: 30, horas_soat_impuesto_sin_soporte: 24 },
      rango: { desde: '2026-11-01', hasta: '2026-11-30' }, hoy: '2026-11-30', agrupacion: 'dia',
    } as unknown as EntornoTablero;
    const vistas: string[] = [];
    const q = async (s: SQL) => {
      vistas.push(new PgDialect().sqlToQuery(s).sql);
      return [{ k: 'Gestor Uno', n: 3 }, { k: null, n: 1 }];
    };
    const t = await calculosBloque.porGestor(q as never, e);
    expect(vistas).toHaveLength(3);
    for (const s of vistas) {
      expect(s).toContain('nombre_gestor');
      expect(s).not.toMatch(/correo|email/i);
      expect(s).toContain('"flito_tramites"."compania_id" in ($');
    }
    expect(t.filas.map((f) => f.etiqueta)).toEqual(['Gestor Uno', 'Sin gestor']);
    expect(t.filas[0]!.creados.detalle).toEqual({ origen: 'creados', corte: { dimension: 'gestor', valor: 'Gestor Uno' } });
    expect(t.filas[1]!.hoy.detalle).toEqual({ origen: 'creados', corte: { dimension: 'gestor', valor: null }, hoy: true });
    expect(JSON.stringify(t)).not.toMatch(/correo|email|@/i);
  });
});
