// Épica #14911 (ADR-0061, PR b) — modelos de informe: normalización D-b8 (portada siempre, orden del catálogo,
// indicadores solo con KPIs), validación Zod (KPIs con ≥ 1 indicador, `.strict()`), D-b13 (no apagar «Permite
// programación» con programaciones activas → 409), nombre duplicado → 409, borrado lógico con el conteo de
// programaciones que quedan sin modelo, y `audit()` en cada mutación.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const m = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), insert: vi.fn(), execute: vi.fn(), audit: vi.fn() }));
vi.mock('../../src/db/client.js', () => {
  const db = { select: m.select, update: m.update, insert: m.insert, execute: m.execute, transaction: async (fn: (tx: unknown) => unknown) => fn(db) };
  return { db, getPoolStats: vi.fn() };
});
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
// errors.ts re-exporta errores de Torre/Jerarquía, cuyo grafo llega a shared/redis.js: sin este mock, ioredis
// intenta conectar en CI y deja «Unhandled Rejection MaxRetriesPerRequestError» que tumba el shard.
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const svc = await import('../../src/modules/flito-informes/flito-informes.modelos.service.js');
const { cuerpoModeloInformeSchema } = await import('../../src/modules/flito-informes/flito-informes.esquemas.js');
const { ModeloConProgramacionesError, ModeloNoEncontradoError, NombreModeloDuplicadoError } = await import('../../src/modules/flito-informes/flito-informes.errors.js');
const { cadenaFalsa } = await import('../helpers/flito-informes-fixtures.js');

const ID = '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001';
const req = { user: { sub: 7, username: 'ana' }, headers: {}, ip: '127.0.0.1' } as unknown as Request;
const CUERPO = {
  nombre: '  Mensual  ', secciones: ['hallazgos', 'kpis', 'tipos_tramite'], indicadores: ['en_curso', 'creados'],
  requiereRevision: true, permiteProgramacion: false,
} as const;
const fila = (c: Record<string, unknown> = {}) => ({
  id: ID, nombre: 'Mensual', secciones: ['portada', 'kpis'], indicadores: ['creados'], requiereRevision: true, permiteProgramacion: true,
  creadoEn: new Date('2026-12-01T00:00:00Z'), actualizadoEn: new Date('2026-12-02T00:00:00Z'), ...c,
});

beforeEach(() => { for (const f of Object.values(m)) f.mockReset(); });

describe('normalizarModelo (D-b8)', () => {
  it('portada siempre, secciones e indicadores en el orden del catálogo, nombre recortado', () => {
    expect(svc.normalizarModelo({ ...CUERPO, secciones: [...CUERPO.secciones], indicadores: [...CUERPO.indicadores] })).toEqual({
      nombre: 'Mensual', secciones: ['portada', 'kpis', 'tipos_tramite', 'hallazgos'], indicadores: ['creados', 'en_curso'],
      requiereRevision: true, permiteProgramacion: false,
    });
  });
  it('sin la sección de KPIs, los indicadores se guardan vacíos', () => {
    expect(svc.normalizarModelo({ ...CUERPO, secciones: ['tipos_tramite'], indicadores: ['creados'] }).indicadores).toEqual([]);
  });
});

describe('validación (Zod)', () => {
  const valido = { nombre: 'X', secciones: ['kpis'], indicadores: ['creados'], requiereRevision: false, permiteProgramacion: false };
  it('KPIs sin indicadores → inválido; sin KPIs, indicadores vacíos → válido', () => {
    expect(cuerpoModeloInformeSchema.safeParse({ ...valido, indicadores: [] }).success).toBe(false);
    expect(cuerpoModeloInformeSchema.safeParse({ ...valido, secciones: ['portada'], indicadores: [] }).success).toBe(true);
  });
  it('`.strict()`, secciones repetidas y fuera del catálogo → inválido', () => {
    expect(cuerpoModeloInformeSchema.safeParse({ ...valido, extra: 1 }).success).toBe(false);
    expect(cuerpoModeloInformeSchema.safeParse({ ...valido, secciones: ['kpis', 'kpis'] }).success).toBe(false);
    expect(cuerpoModeloInformeSchema.safeParse({ ...valido, secciones: ['flota'] }).success).toBe(false);
  });
});

describe('listarModelos (N3)', () => {
  it('cada modelo trae sus programaciones activas', async () => {
    m.select.mockReturnValue(cadenaFalsa([{ m: fila(), programaciones: '2' }]).cadena);
    const r = await svc.listarModelos();
    expect(r.modelos).toEqual([expect.objectContaining({ id: ID, nombre: 'Mensual', programaciones: 2, creadoEn: '2026-12-01T00:00:00.000Z' })]);
  });

  // Regresión: la subconsulta del conteo comparaba `p.modelo_id = "id"` (Drizzle omite la tabla de una columna suelta en
  // un select de una sola tabla) y `"id"` se resolvía a `p.id`, así que el conteo daba siempre 0 y el aviso de «Eliminar
  // modelo» decía «Ninguna programación lo usa» con una programación activa. El mock de la cadena no ve el SQL: se
  // renderiza el fragmento que recibe `select`.
  it('el conteo compara contra el id del modelo CALIFICADO con su tabla, no contra un `"id"` suelto', async () => {
    m.select.mockReturnValue(cadenaFalsa([]).cadena);
    await svc.listarModelos();
    const campos = m.select.mock.calls[0][0] as { programaciones: SQL };
    const { sql: texto } = new PgDialect().sqlToQuery(campos.programaciones);
    expect(texto).toContain('p.modelo_id = "flito_informe_modelos".id');
    expect(texto).not.toMatch(/modelo_id\s*=\s*"id"/);
  });
});

describe('crearModelo', () => {
  it('guarda lo normalizado, con el autor, y audita', async () => {
    const ins = cadenaFalsa([fila({ permiteProgramacion: false })]);
    m.insert.mockReturnValue(ins.cadena);
    await svc.crearModelo({ ...CUERPO, secciones: [...CUERPO.secciones], indicadores: [...CUERPO.indicadores] }, req);
    const valores = ins.llamadas.find(([k]) => k === 'values')![1][0] as Record<string, unknown>;
    expect(valores).toMatchObject({ nombre: 'Mensual', secciones: ['portada', 'kpis', 'tipos_tramite', 'hallazgos'], creadoPorId: 7, actualizadoPorId: 7 });
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'create', resource: 'flito_informe_modelo', resourceId: ID }));
  });
  it('nombre duplicado (23505 del índice único) → `NombreModeloDuplicadoError`', async () => {
    m.insert.mockReturnValue(cadenaFalsa(() => { throw Object.assign(new Error('dup'), { cause: { code: '23505', constraint_name: 'uq_flito_informe_modelos_nombre' } }); }).cadena);
    await expect(svc.crearModelo({ ...CUERPO, secciones: ['kpis'], indicadores: ['creados'] }, req)).rejects.toBeInstanceOf(NombreModeloDuplicadoError);
    expect(m.audit).not.toHaveBeenCalled();
  });
});

describe('actualizarModelo (D-b13)', () => {
  const apagar = { ...CUERPO, secciones: ['kpis'] as ('kpis')[], indicadores: ['creados'] as ('creados')[], permiteProgramacion: false };
  it('apagar «Permite programación» con programaciones activas → 409 con el conteo, sin escribir', async () => {
    m.select.mockReturnValue(cadenaFalsa([{ permite: true }]).cadena);
    m.execute.mockResolvedValue([{ n: 3 }]);
    const e = await svc.actualizarModelo(ID, apagar, req).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ModeloConProgramacionesError);
    expect((e as InstanceType<typeof ModeloConProgramacionesError>).programaciones).toBe(3);
    expect(m.update).not.toHaveBeenCalled();
  });
  it('apagarla sin programaciones activas sí se puede', async () => {
    m.select.mockReturnValue(cadenaFalsa([{ permite: true }]).cadena);
    m.execute.mockResolvedValue([{ n: 0 }]);
    m.update.mockReturnValue(cadenaFalsa([fila({ permiteProgramacion: false })]).cadena);
    await expect(svc.actualizarModelo(ID, apagar, req)).resolves.toMatchObject({ permiteProgramacion: false });
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'update', resourceId: ID }));
  });
  it('si ya estaba apagada no se cuentan programaciones', async () => {
    m.select.mockReturnValue(cadenaFalsa([{ permite: false }]).cadena);
    m.update.mockReturnValue(cadenaFalsa([fila({ permiteProgramacion: false })]).cadena);
    await svc.actualizarModelo(ID, apagar, req);
    expect(m.execute).not.toHaveBeenCalled();
  });
  it('modelo eliminado o inexistente → `ModeloNoEncontradoError`', async () => {
    m.select.mockReturnValue(cadenaFalsa([]).cadena);
    await expect(svc.actualizarModelo(ID, apagar, req)).rejects.toBeInstanceOf(ModeloNoEncontradoError);
  });
});

describe('borrarModelo (lógico)', () => {
  it('marca `eliminado_en` (nunca DELETE), responde las programaciones sin modelo y audita', async () => {
    const upd = cadenaFalsa([{ id: ID }]);
    m.update.mockReturnValue(upd.cadena);
    m.execute.mockResolvedValue([{ n: 2 }]);
    await expect(svc.borrarModelo(ID, req)).resolves.toEqual({ programacionesSinModelo: 2 });
    const set = upd.llamadas.find(([k]) => k === 'set')![1][0] as Record<string, unknown>;
    expect(set.eliminadoEn).toBeInstanceOf(Date);
    expect(set.eliminadoPorId).toBe(7);
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ action: 'delete', detail: 'programaciones_sin_modelo=2' }));
  });
  it('ya eliminado → `ModeloNoEncontradoError`', async () => {
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    await expect(svc.borrarModelo(ID, req)).rejects.toBeInstanceOf(ModeloNoEncontradoError);
  });
});
