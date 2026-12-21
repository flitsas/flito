// Épica #14911 (ADR-0061, PR b) — «Su día en Operaciones» (D-b11): automáticas de la cabeza + hijas con su nombre (en su
// sobre `ok | error`), manuales solo de la compañía abierta y siempre de «Operaciones», tope de 30 (422 `RUTINA_LLENA`),
// borrado lógico, `audit()`, y las rutas: 403 sin `rutina_editar`, 400 si piden responsable «flito», 404 de otra compañía.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { testToken } from '../helpers/auth.js';

const m = vi.hoisted(() => ({ select: vi.fn(), update: vi.fn(), insert: vi.fn(), audit: vi.fn(), concesion: vi.fn() }));
vi.mock('../../src/db/client.js', () => {
  const db = {
    select: m.select, update: m.update, insert: m.insert, delete: vi.fn(), execute: vi.fn(),
    transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return { db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>()), companiasDeConcesion: m.concesion,
}));

const svc = await import('../../src/modules/flito-clientes-360/flito-clientes-360.rutina.service.js');
const { cadenaFalsa } = await import('../helpers/flito-informes-fixtures.js');
const { createApp } = await import('../../src/app.js');
const app = createApp();

const BASE = '/api/flito/clientes-360/clientes/42/rutina';
const FILA_ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const VER = 'clients.clientes_360.ver';
const EDITAR = 'clients.clientes_360.rutina_editar';
const BODY = { hora: '08:30', tarea: '  Revisar radicados  ', responsable: 'operaciones', orden: 0 };
const filaBd = (c: Record<string, unknown> = {}) => ({
  id: FILA_ID, companiaId: 42, hora: '08:30:00', tarea: 'Revisar radicados', responsable: 'operaciones', orden: 0,
  actualizadoEn: new Date('2026-12-01T00:00:00Z'), ...c,
});

let editor: string;
let lector: string;
beforeEach(async () => {
  for (const f of Object.values(m)) f.mockReset();
  m.concesion.mockResolvedValue({ esCabeza: false, companias: [{ id: 42, nombre: 'Cabeza' }] });
  editor = await testToken({ role: 'admin', sub: 8201, funciones: [VER, EDITAR] });
  lector = await testToken({ role: 'compliance', sub: 8202, funciones: [VER] });
  vi.spyOn(svc.repoRutina, 'informesDiarios').mockResolvedValue([]);
});

describe('filasAutomaticas (pura)', () => {
  it('una compañía: una fila por hora con su compañía, ordenadas y sin repetir', () => {
    const cabeza = { id: 42, nombre: 'Cabeza' };
    expect(svc.filasAutomaticas([cabeza], [{ companiaId: 42, horas: [14, 8, 8] }])).toEqual([
      { hora: '08:00', tarea: svc.TAREA_ENVIO_SOPORTES, origen: 'envio_soportes', compania: cabeza },
      { hora: '14:00', tarea: svc.TAREA_ENVIO_SOPORTES, origen: 'envio_soportes', compania: cabeza },
    ]);
  });
  it('Bug #15200: dos programaciones de la compañía a la misma hora son una sola fila', () => {
    const filas = svc.filasAutomaticas(
      [{ id: 42, nombre: 'Cabeza' }], [{ companiaId: 42, horas: [8, 14] }, { companiaId: 42, horas: [8] }],
    );
    expect(filas.map((f) => f.hora)).toEqual(['08:00', '14:00']);
  });
  it('concesión: cabeza + hijas, cada fila con SU compañía (el nombre no va dentro de `tarea`)', () => {
    const filas = svc.filasAutomaticas(
      [{ id: 42, nombre: 'Cabeza' }, { id: 43, nombre: 'Hija Sur' }],
      [{ companiaId: 43, horas: [9] }, { companiaId: 42, horas: [9] }],
    );
    expect(filas.map((f) => f.compania)).toEqual([{ id: 42, nombre: 'Cabeza' }, { id: 43, nombre: 'Hija Sur' }]);
    expect(filas.every((f) => f.tarea === svc.TAREA_ENVIO_SOPORTES)).toBe(true);
  });
});

describe('(c1) informes programados diarios (§4.4, N-c3)', () => {
  it('una fila por programación diaria, a su hora, con «Preparar el informe diario «{modelo}» para revisar»', () => {
    const filas = svc.filasAutomaticas(
      [{ id: 42, nombre: 'Cabeza' }, { id: 43, nombre: 'Hija' }],
      [{ companiaId: 42, horas: [9] }],
      [{ companiaId: 43, hora: 6, modelo: 'Diario operativo' }],
    );
    expect(filas).toEqual([
      { hora: '06:00', tarea: 'Preparar el informe diario «Diario operativo» para revisar', origen: 'informe_programado', compania: { id: 43, nombre: 'Hija' } },
      { hora: '09:00', tarea: svc.TAREA_ENVIO_SOPORTES, origen: 'envio_soportes', compania: { id: 42, nombre: 'Cabeza' } },
    ]);
  });
  it('solo diarias, activas, vivas y con modelo válido (pausadas y sin modelo no se pintan)', async () => {
    vi.mocked(svc.repoRutina.informesDiarios).mockRestore();
    const sel = cadenaFalsa([{ companiaId: 42, hora: 6, modelo: 'Diario' }]);
    m.select.mockReturnValue(sel.cadena);
    expect(await svc.repoRutina.informesDiarios([42, 43])).toEqual([{ companiaId: 42, hora: 6, modelo: 'Diario' }]);
    const q = new PgDialect().sqlToQuery(sel.llamadas.find(([k]) => k === 'where')![1][0] as never);
    expect(q.sql).toContain('"flito_informe_programaciones"."frecuencia" = $3');
    expect(q.sql).toContain('"flito_informe_programaciones"."activa" = $4');
    expect(q.sql).toContain('"flito_informe_programaciones"."eliminado_en" is null');
    expect(q.sql).toContain('"flito_informe_modelos"."eliminado_en" is null');
    expect(q.sql).toContain('"flito_informe_modelos"."permite_programacion" = $5');
    expect(q.params).toEqual([42, 43, 'diaria', true, true]);
  });
  it('listarRutina suma las filas de informes de toda la concesión', async () => {
    m.concesion.mockResolvedValue({ esCabeza: true, companias: [{ id: 42, nombre: 'Cabeza' }, { id: 43, nombre: 'Hija' }] });
    m.select.mockReturnValue(cadenaFalsa([]).cadena);
    vi.spyOn(svc.repoRutina, 'enviosEnMarcha').mockResolvedValue([]);
    const inf = vi.spyOn(svc.repoRutina, 'informesDiarios').mockResolvedValue([{ companiaId: 42, hora: 7, modelo: 'Diario' }]);
    const r = await svc.listarRutina(42);
    expect(inf).toHaveBeenCalledWith([42, 43]);
    expect(r.automaticas).toEqual({ estado: 'ok', datos: [expect.objectContaining({ origen: 'informe_programado', hora: '07:00' })] });
  });
});

describe('listarRutina', () => {
  it('manuales de la compañía abierta (HH:MM) + automáticas de toda la concesión', async () => {
    m.concesion.mockResolvedValue({ esCabeza: true, companias: [{ id: 42, nombre: 'Cabeza' }, { id: 43, nombre: 'Hija' }] });
    const sel = cadenaFalsa([filaBd()]);
    m.select.mockReturnValue(sel.cadena);
    const envios = vi.spyOn(svc.repoRutina, 'enviosEnMarcha').mockResolvedValue([{ companiaId: 43, horas: [7] }]);
    const r = await svc.listarRutina(42);
    expect(r.manuales).toEqual([expect.objectContaining({ id: FILA_ID, hora: '08:30', responsable: 'operaciones' })]);
    expect(envios).toHaveBeenCalledWith([42, 43]);
    expect(r.automaticas).toEqual({
      estado: 'ok', datos: [{ hora: '07:00', tarea: svc.TAREA_ENVIO_SOPORTES, origen: 'envio_soportes', compania: { id: 43, nombre: 'Hija' } }],
    });
  });
  it('si las automáticas fallan, van en su sobre de error y las manuales llegan igual', async () => {
    m.select.mockReturnValue(cadenaFalsa([filaBd()]).cadena);
    vi.spyOn(svc.repoRutina, 'enviosEnMarcha').mockRejectedValue(new Error('timeout'));
    const r = await svc.listarRutina(42);
    expect(r.automaticas).toEqual({ estado: 'error', motivo: 'no_disponible' });
    expect(r.manuales).toHaveLength(1);
  });
});

describe('rutas', () => {
  it('GET: 200 con `ver`; 404 si el cliente no existe', async () => {
    m.select.mockReturnValue(cadenaFalsa([]).cadena);
    vi.spyOn(svc.repoRutina, 'enviosEnMarcha').mockResolvedValue([]);
    expect((await request(app).get(BASE).set('Authorization', `Bearer ${lector}`)).status).toBe(200);
    m.concesion.mockResolvedValue({ esCabeza: false, companias: [] });
    const r = await request(app).get(BASE).set('Authorization', `Bearer ${lector}`);
    expect([r.status, r.body]).toEqual([404, { error: 'CLIENTE_NO_ENCONTRADO' }]);
  });
  it('PUT/DELETE sin `rutina_editar` → 403', async () => {
    expect((await request(app).put(BASE).set('Authorization', `Bearer ${lector}`).send(BODY)).status).toBe(403);
    expect((await request(app).delete(`${BASE}/${FILA_ID}`).set('Authorization', `Bearer ${lector}`)).status).toBe(403);
  });
  it('PUT con responsable «flito» → 400 (D-b11), sin escribir', async () => {
    const r = await request(app).put(BASE).set('Authorization', `Bearer ${editor}`).send({ ...BODY, responsable: 'flito' });
    expect(r.status).toBe(400);
    expect(m.insert).not.toHaveBeenCalled();
  });
  it('PUT crea la fila con responsable «operaciones», la tarea recortada y el autor, y audita', async () => {
    m.select
      .mockReturnValueOnce(cadenaFalsa([{ id: 42 }]).cadena) // cliente (FOR UPDATE)
      .mockReturnValueOnce(cadenaFalsa([{ n: 3 }]).cadena); // filas vivas
    const ins = cadenaFalsa([filaBd()]);
    m.insert.mockReturnValue(ins.cadena);
    const r = await request(app).put(BASE).set('Authorization', `Bearer ${editor}`).send(BODY);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: FILA_ID, hora: '08:30' });
    expect(ins.llamadas.find(([k]) => k === 'values')![1][0]).toMatchObject({
      companiaId: 42, hora: '08:30', tarea: 'Revisar radicados', responsable: 'operaciones', creadoPorId: 8201,
    });
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'create', resource: 'flito_cliente_rutina' }));
  });
  it('PUT con 30 filas vivas → 422 `RUTINA_LLENA`', async () => {
    m.select.mockReturnValueOnce(cadenaFalsa([{ id: 42 }]).cadena).mockReturnValueOnce(cadenaFalsa([{ n: 30 }]).cadena);
    const r = await request(app).put(BASE).set('Authorization', `Bearer ${editor}`).send(BODY);
    expect([r.status, r.body]).toEqual([422, { error: 'RUTINA_LLENA' }]);
    expect(m.insert).not.toHaveBeenCalled();
  });
  it('PUT editando una fila de otra compañía (o borrada) → 404', async () => {
    m.select.mockReturnValueOnce(cadenaFalsa([{ id: 42 }]).cadena);
    m.update.mockReturnValue(cadenaFalsa([]).cadena);
    const r = await request(app).put(BASE).set('Authorization', `Bearer ${editor}`).send({ ...BODY, id: FILA_ID });
    expect([r.status, r.body]).toEqual([404, { error: 'FILA_RUTINA_NO_ENCONTRADA' }]);
  });
  it('DELETE: borrado lógico → 204 y audita', async () => {
    const upd = cadenaFalsa([{ id: FILA_ID }]);
    m.update.mockReturnValue(upd.cadena);
    const r = await request(app).delete(`${BASE}/${FILA_ID}`).set('Authorization', `Bearer ${editor}`);
    expect(r.status).toBe(204);
    expect((upd.llamadas.find(([k]) => k === 'set')![1][0] as { eliminadoEn: unknown }).eliminadoEn).toBeInstanceOf(Date);
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'delete', resourceId: FILA_ID }));
  });
});
