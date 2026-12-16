// Épica #14682 (ADR-0058) — DETALLE PÚBLICO de una cifra (`POST /api/public/torre-cliente/detalle`).
// Ruta real sobre `createApp()` + servicio real (fragmentos reales de la Torre, `pii-audit` real). Se sustituyen: el
// enlace (`repoEnlaces`), la concesión, los umbrales y la transacción de la Torre (`enTorre` con un ejecutor que anota
// el SQL y devuelve filas fijas). `db.insert` anota la fila de `pii_access_log`.
// Cubre: lista blanca de origen, corte (y `compania` solo para la cabeza), `hoy`, página y placa; columnas públicas
// (ni dinero, ni correo, ni código interno; `compania` solo si es cabeza); orden fijo; `pii_access_log` con las filas y
// sin el token; falla cerrado (503 sin filas) si el registro no se escribe.
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { SQL } from 'drizzle-orm';
import { COLUMNAS_PUBLICAS_TORRE_CLIENTE, MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE } from '@operaciones/shared-types';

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
const anotado = vi.hoisted(() => ({ sql: [] as { texto: string; params: unknown[] }[] }));
vi.mock('../../src/modules/flito-torre/flito-torre.metricas.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.metricas.service.js')>();
  const { PgDialect: D } = await import('drizzle-orm/pg-core');
  const d = new D();
  const q = async (s: SQL) => {
    const { sql: texto, params } = d.sqlToQuery(s);
    anotado.sql.push({ texto, params });
    if (/count\(\*\)::int AS n/.test(texto) && !/LIMIT/.test(texto)) return [{ n: 7 }];
    if (/FROM "clients"/.test(texto)) return [{ id: 51, name: 'Hija Uno' }];
    return [
      {
        __id: '1', __tramite: '1', placa: 'ABC123', tipo_tramite: 'Traspaso', organismo: '05001', compania: 51, estado: 'Asignado',
        dias_en_estado: 4, creado_en: new Date('2026-11-02T15:00:00Z'), aprobado_en: null, gestor: 'Gestor Uno', correo_gestor: 'x@y.co',
      },
      { __id: '2', __tramite: '2', placa: 'XYZ987', tipo_tramite: null, organismo: null, compania: null, estado: null, dias_en_estado: 0, gestor: null },
    ];
  };
  return { ...real, enTorre: async (fn: (x: unknown) => Promise<unknown>) => fn(q) };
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

const { db } = await import('../../src/db/client.js');
const { repoEnlaces } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.enlace.service.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const T_SOLO = 'A'.repeat(43);
const T_CABEZA = 'B'.repeat(43);
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const ENLACES: Record<string, number> = { [sha(T_SOLO)]: 42, [sha(T_CABEZA)]: 50 };
const CONCESIONES: Record<number, { esCabeza: boolean; companias: { id: number; nombre: string }[] }> = {
  42: { esCabeza: false, companias: [{ id: 42, nombre: 'Cliente Solo' }] },
  50: { esCabeza: true, companias: [{ id: 50, nombre: 'Cabeza' }, { id: 51, nombre: 'Hija Uno' }] },
};

let filasPii: Record<string, unknown>[];
let fallaPii: boolean;

beforeEach(() => {
  vi.restoreAllMocks();
  anotado.sql = [];
  filasPii = [];
  fallaPii = false;
  vi.spyOn(repoEnlaces, 'buscarPorHash').mockImplementation(async (hash) => {
    const clienteId = ENLACES[hash];
    return clienteId ? { enlaceId: '00000000-0000-4000-8000-000000000001', clienteId, activa: true, clienteActivo: true } : null;
  });
  jer.companiasDeConcesion.mockReset();
  jer.companiasDeConcesion.mockImplementation(async (id: number) => CONCESIONES[id]);
  vi.mocked(db.insert).mockImplementation((() => ({
    values: async (v: Record<string, unknown>) => {
      if (fallaPii) throw new Error('pii_access_log no disponible');
      filasPii.push(v);
    },
  })) as never);
});

const detalle = (body: object) => request(app).post('/api/public/torre-cliente/detalle').send({ pagina: 1, tamano: 25, ...body });
/** Alias proyectados en la consulta de filas (la que lleva LIMIT). */
const aliasDeLista = () => {
  const lista = anotado.sql.find((s) => /LIMIT/.test(s.texto))!;
  return [...lista.texto.matchAll(/AS "([a-z_]+)"/g)].map((m) => m[1]);
};

describe('lista blanca de origen, corte, hoy, página y placa', () => {
  it.each([
    ['origen interno que no es público', { origen: 'inventario_estado' }],
    ['origen inexistente', { origen: 'cualquier_cosa' }],
    ['corte no admitido por el origen', { origen: 'alerta_retenido', corte: { dimension: 'gestor', valor: 'X' } }],
    ['dimensión fuera de la lista pública', { origen: 'creados', corte: { dimension: 'funcionario', valor: '1' } }],
    ['`compania` sin ser cabeza', { origen: 'creados', corte: { dimension: 'compania', valor: '42' } }],
    ['`hoy` en un origen de foto', { origen: 'en_curso', hoy: true }],
    ['`hoy` en un origen de rango que no lo admite', { origen: 'aprobados_de_creados', hoy: true }],
    ['valor de corte de más de 100 caracteres', { origen: 'creados', corte: { dimension: 'gestor', valor: 'x'.repeat(101) } }],
    ['vigencia desconocida', { origen: 'soat_vigencia', corte: { dimension: 'vigencia', valor: 'vencido' } }],
    ['estado con «Sin valor»', { origen: 'impuestos_por_estado', corte: { dimension: 'estado', valor: null } }],
    ['tamaño fuera de 25/50/100', { origen: 'creados', tamano: 30 }],
    ['página más allá del tope paginable', { origen: 'creados', pagina: 100_000 }],
    ['placa con comodines', { origen: 'creados', placa: 'AB%' }],
    ['`orden` en el body (es fijo por origen)', { origen: 'creados', orden: { columna: 'placa', dir: 'asc' } }],
  ])('%s → 400 sin filas ni registro PII', async (_n, extra) => {
    const r = await detalle({ token: T_SOLO, ...extra });
    expect(r.status).toBe(400);
    expect(r.body.filas).toBeUndefined();
    expect(filasPii).toHaveLength(0);
  });

  it('la cabeza sí puede cortar por compañía', async () => {
    const r = await detalle({ token: T_CABEZA, origen: 'creados', corte: { dimension: 'compania', valor: '51' } });
    expect(r.status).toBe(200);
    expect(r.body.corte).toEqual({ dimension: 'compania', valor: '51' });
  });

  it('`hoy` en `creados` fija el rango a hoy', async () => {
    const r = await detalle({ token: T_SOLO, origen: 'creados', hoy: true });
    expect(r.status).toBe(200);
    expect(r.body.hoy).toBe(true);
    expect(r.body.rango.desde).toBe(r.body.rango.hasta);
  });
});

describe('columnas públicas y mismo fragmento', () => {
  it('trámites de un cliente sin concesión: columnas T sin `compania`, ni dinero, ni correo, ni código interno', async () => {
    const r = await detalle({ token: T_SOLO, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' } });
    expect(r.status).toBe(200);
    const esperadas = COLUMNAS_PUBLICAS_TORRE_CLIENTE.tramite.filter((c) => c !== 'compania');
    expect(r.body.columnas.map((c: { id: string }) => c.id)).toEqual(esperadas);
    // El SELECT proyecta solo las columnas públicas (más `__id`/`__tramite` sin comillas, que no salen en la fila).
    expect(aliasDeLista().sort()).toEqual([...esperadas].sort());
    expect(Object.keys(r.body.filas[0]).sort()).toEqual([...esperadas].sort());
    expect(r.body.filas[0]).toMatchObject({ placa: 'ABC123', organismo: 'STRIA TTEyTTO MEDELLIN', gestor: 'Gestor Uno', dias_en_estado: 4 });
    expect(r.body.filas[1]).toMatchObject({ organismo: 'Sin organismo', gestor: null });
    expect(JSON.stringify(r.body)).not.toMatch(/correo|x@y\.co|__id|__tramite/);
    expect(r.body).toMatchObject({ origen: 'creados', total: 7, pagina: 1, tamano: 25, truncado: false, etiqueta: 'Trámites creados' });
    // Mismo fragmento con el alcance del enlace: la compañía 42 como parámetro del `IN`, en el total y en la lista.
    for (const s of anotado.sql.filter((x) => /"flito_tramites"/.test(x.texto))) {
      expect(s.texto).toContain('"flito_tramites"."compania_id" in ($');
      expect(s.params).toContain(42);
    }
    // Orden fijo de `creados`: la creación, descendente.
    expect(anotado.sql.find((s) => /LIMIT/.test(s.texto))!.texto).toMatch(/ORDER BY COALESCE\("flito_tramites"\."fecha_creacion_flit", "flito_tramites"\."created_at"\) DESC/);
  });

  it('la cabeza ve la columna compañía con el nombre', async () => {
    const r = await detalle({ token: T_CABEZA, origen: 'creados' });
    expect(r.body.columnas.map((c: { id: string }) => c.id)).toContain('compania');
    expect(r.body.filas[0].compania).toBe('Hija Uno');
  });

  it('SOAT pagados: solo columnas S, y el total no suma dinero', async () => {
    const r = await detalle({ token: T_SOLO, origen: 'soat_pagados' });
    expect(r.status).toBe(200);
    expect(r.body.columnas.map((c: { id: string }) => c.id)).toEqual(['placa', 'estado', 'vence_el', 'estado_vigencia']);
    for (const s of anotado.sql) {
      expect(s.texto).not.toMatch(/\bsum\(|valor_pagado|numero_poliza/);
    }
    expect(r.body.rango).not.toBeNull();
  });

  it('un origen de foto responde `rango: null` y resuelve el umbral en la definición', async () => {
    const r = await detalle({ token: T_SOLO, origen: 'alerta_borrador_abandonado' });
    expect(r.status).toBe(200);
    expect(r.body.rango).toBeNull();
    expect(r.body.definicion).toContain('más de 5 días');
    expect(r.body.definicion).not.toContain('{umbral}');
  });
});

describe('pii_access_log (§7): con las filas, sin el token, y falla cerrado', () => {
  it('registra la lectura con el actor «enlace público», las columnas, el origen y filas/total; nunca el token', async () => {
    const r = await detalle({ token: T_SOLO, origen: 'creados', corte: { dimension: 'organismo', valor: '05001' }, placa: 'abc' });
    expect(r.status).toBe(200);
    expect(filasPii).toHaveLength(1);
    const fila = filasPii[0]!;
    expect(fila).toMatchObject({
      userId: null, userRole: null, resourceTipo: 'flito_tramite', resourceId: 42, accion: 'read',
      motivo: 'Enlace público torre cliente · creados · organismo · filas=2/7',
    });
    expect(fila.camposAccedidos).toContain('placa');
    expect(fila.camposAccedidos).toContain('gestor');
    const texto = JSON.stringify(fila);
    expect(texto).not.toContain(T_SOLO);
    expect(texto).not.toContain(sha(T_SOLO));
    expect(texto).not.toMatch(/ABC/);
  });

  it('si el registro no se puede escribir → 503 y NINGUNA fila sale', async () => {
    fallaPii = true;
    const r = await detalle({ token: T_SOLO, origen: 'creados' });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
    expect(JSON.stringify(r.body)).not.toMatch(/ABC123|XYZ987/);
  });
});
