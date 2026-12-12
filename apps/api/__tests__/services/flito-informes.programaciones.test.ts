// Épica #14911 (ADR-0061, PR c1) — programaciones (§4.2, D-c6, D-c7, D-c12, N-c2): validaciones de cliente y modelo
// (404/422), duplicado → 409 por el índice único, `vigente_desde` al crear y al cambiar horario o reactivar (no al
// cambiar destinatarios), resumen sin direcciones con `proximoCorte` (null en pausa o sin modelo válido),
// `requierenAtencion` sin filtros, borrado lógico y `audit()` sin direcciones.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';

const m = vi.hoisted(() => ({ audit: vi.fn(), cliente: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({ db: { select: vi.fn(), insert: vi.fn(), update: vi.fn() }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
// Mismo motivo que en `flito-informes.cron.test.ts`: el grafo de `flito-informes.errors.js` llega a `shared/redis.js` y,
// sin Redis (CI), el cliente ioredis real deja «Unhandled Rejection MaxRetriesPerRequestError».
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-informes/flito-informes.generar.service.js', () => ({ repoGenerar: { cliente: m.cliente } }));

const svc = await import('../../src/modules/flito-informes/flito-informes.programaciones.service.js');
const E = await import('../../src/modules/flito-informes/flito-informes.errors.js');

const ID = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const MOD = '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001';
const req = { user: { sub: 7 }, headers: {}, ip: '127.0.0.1' } as unknown as Request;
const CUERPO = {
  companiaId: 42, modeloId: MOD, frecuencia: 'mensual' as const, diaDelMes: 5, hora: 7, activa: true,
  para: ['a@cliente.co'], cc: ['b@cliente.co'], asunto: 'Informe {cliente}', cuerpo: 'Hola',
};
const fila = (c: Partial<import('../../src/modules/flito-informes/flito-informes.programaciones.service.js').FilaProgramacion> = {}) => ({
  id: ID, companiaId: 42, companiaNombre: 'Vehículos Demo', modeloId: MOD, modeloNombre: 'Mensual', modeloValido: true,
  frecuencia: 'mensual' as const, diaDelMes: 5, hora: 7, activa: true, para: ['a@cliente.co'], cc: ['b@cliente.co'],
  asunto: 'Informe {cliente}', cuerpo: 'Hola', ultimoCorteEn: null, ultimoResultado: null,
  vigenteDesde: new Date('2026-12-01T12:00:00Z'), creadoEn: new Date('2026-12-01T12:00:00Z'),
  actualizadoEn: new Date('2026-12-01T12:00:00Z'), ultimoInformeId: null, ...c,
});

beforeEach(() => {
  vi.restoreAllMocks();
  m.audit.mockReset();
  m.cliente.mockReset().mockResolvedValue({ id: 42, nombre: 'Vehículos Demo', conDocumento: true });
  vi.spyOn(svc.repoProgramaciones, 'modelo').mockResolvedValue({ eliminado: false, permiteProgramacion: true });
  vi.spyOn(svc.repoProgramaciones, 'obtener').mockResolvedValue(fila());
});

describe('crearProgramacion', () => {
  it('crea con `vigente_desde = ahora` (D-c12) y audita sin direcciones', async () => {
    const ins = vi.spyOn(svc.repoProgramaciones, 'insertar').mockResolvedValue(ID);
    const antes = Date.now();
    const r = await svc.crearProgramacion(CUERPO, req);
    const v = ins.mock.calls[0]![0];
    expect(v).toMatchObject({ companiaId: 42, modeloId: MOD, asuntoPlantilla: 'Informe {cliente}', cuerpoPlantilla: 'Hola', creadoPorId: 7 });
    expect((v.vigenteDesde as Date).getTime()).toBeGreaterThanOrEqual(antes);
    expect(r).toMatchObject({ id: ID, para: ['a@cliente.co'], asunto: 'Informe {cliente}' });
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain('cliente.co');
  });
  it('cliente inexistente → 404; sin documento o nombre → 422 `CLIENTE_SIN_DATOS_FISCALES` (D-c7)', async () => {
    m.cliente.mockResolvedValueOnce(null);
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ClienteNoEncontradoError);
    m.cliente.mockResolvedValueOnce({ id: 42, nombre: 'X', conDocumento: false });
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ClienteSinDatosFiscalesError);
  });
  it('modelo inexistente → 404; eliminado o sin `permiteProgramacion` → 422 `MODELO_NO_PROGRAMABLE`', async () => {
    const ins = vi.spyOn(svc.repoProgramaciones, 'insertar');
    vi.spyOn(svc.repoProgramaciones, 'modelo').mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ eliminado: true, permiteProgramacion: true })
      .mockResolvedValueOnce({ eliminado: false, permiteProgramacion: false });
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ModeloNoEncontradoError);
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ModeloNoProgramableError);
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ModeloNoProgramableError);
    expect(ins).not.toHaveBeenCalled();
  });
  it('D-c6: 23505 del índice único → 409 `PROGRAMACION_DUPLICADA`', async () => {
    vi.spyOn(svc.repoProgramaciones, 'insertar').mockRejectedValue(Object.assign(new Error('dup'), {
      cause: { code: '23505', constraint: 'uq_flito_informe_programaciones_unica' },
    }));
    await expect(svc.crearProgramacion(CUERPO, req)).rejects.toBeInstanceOf(E.ProgramacionDuplicadaError);
  });
});

describe('actualizarProgramacion (D-c12)', () => {
  const { companiaId: _c, ...BODY } = CUERPO;
  it.each([
    ['cambia la hora', { hora: 8 }, true],
    ['cambia el día', { diaDelMes: 10 }, true],
    ['cambia la frecuencia', { frecuencia: 'trimestral' as const }, true],
    ['solo destinatarios y textos', { para: ['z@cliente.co'], asunto: 'Otro' }, false],
  ])('%s → reinicia vigencia: %s', async (_t, cambio, reinicia) => {
    const upd = vi.spyOn(svc.repoProgramaciones, 'actualizar').mockResolvedValue(true);
    await svc.actualizarProgramacion(ID, { ...BODY, ...cambio }, req);
    expect('vigenteDesde' in upd.mock.calls[0]![1]).toBe(reinicia);
  });
  it('reactivar una pausada reinicia la vigencia; pausar no', () => {
    const base = { frecuencia: 'mensual' as const, diaDelMes: 5, hora: 7 };
    expect(svc.reiniciaVigencia({ ...base, activa: false }, { ...base, activa: true })).toBe(true);
    expect(svc.reiniciaVigencia({ ...base, activa: true }, { ...base, activa: false })).toBe(false);
  });
  it('pausar una programación sin modelo válido se permite (no valida el modelo)', async () => {
    const modelo = vi.spyOn(svc.repoProgramaciones, 'modelo');
    vi.spyOn(svc.repoProgramaciones, 'actualizar').mockResolvedValue(true);
    await svc.actualizarProgramacion(ID, { ...BODY, activa: false }, req);
    expect(modelo).not.toHaveBeenCalled();
  });
  it('reasignar a un modelo no programable → 422', async () => {
    vi.spyOn(svc.repoProgramaciones, 'modelo').mockResolvedValue({ eliminado: false, permiteProgramacion: false });
    await expect(svc.actualizarProgramacion(ID, { ...BODY, modeloId: '1d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d002' }, req))
      .rejects.toBeInstanceOf(E.ModeloNoProgramableError);
  });
  it('inexistente o eliminada → 404', async () => {
    vi.spyOn(svc.repoProgramaciones, 'obtener').mockResolvedValue(null);
    await expect(svc.actualizarProgramacion(ID, BODY, req)).rejects.toBeInstanceOf(E.ProgramacionNoEncontradaError);
  });
});

describe('borrarProgramacion', () => {
  it('borrado lógico con quién; 404 si ya no existe', async () => {
    const upd = vi.spyOn(svc.repoProgramaciones, 'actualizar').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await svc.borrarProgramacion(ID, req);
    expect(upd.mock.calls[0]![1]).toMatchObject({ eliminadoPorId: 7 });
    expect(upd.mock.calls[0]![1].eliminadoEn).toBeInstanceOf(Date);
    await expect(svc.borrarProgramacion(ID, req)).rejects.toBeInstanceOf(E.ProgramacionNoEncontradaError);
  });
});

describe('buscar y resumen (sin direcciones, N-c2)', () => {
  const AHORA = new Date('2026-12-11T15:00:00Z');
  it('resumen: cuántos destinatarios (no cuáles) y el próximo corte en hora de Bogotá', () => {
    const r = svc.aResumenProgramacion(fila(), AHORA);
    expect(r).not.toHaveProperty('para');
    expect(r).not.toHaveProperty('cc');
    expect(r.destinatarios).toBe(2);
    expect(r.proximoCorte).toEqual({ disparo: '2027-01-05T07:00:00-05:00', desde: '2026-12-01', hasta: '2026-12-31' });
  });
  it('pausada o sin modelo válido → sin próximo corte', () => {
    expect(svc.aResumenProgramacion(fila({ activa: false }), AHORA).proximoCorte).toBeNull();
    const r = svc.aResumenProgramacion(fila({ modeloValido: false }), AHORA);
    expect(r.proximoCorte).toBeNull();
    expect(r.modelo).toEqual({ id: MOD, nombre: 'Mensual', valido: false });
  });
  it('página con `total` filtrado y `requierenAtencion` sin filtros', async () => {
    vi.spyOn(svc.repoProgramaciones, 'buscar').mockResolvedValue({ filas: [fila()], total: 9, requierenAtencion: 2 });
    const r = await svc.buscarProgramaciones({ companiaId: 42, pagina: 1, tamano: 25 }, AHORA);
    expect(r).toMatchObject({ total: 9, requierenAtencion: 2, pagina: 1, tamano: 25 });
    expect(JSON.stringify(r.items)).not.toContain('cliente.co');
  });
  it('`requierenAtencion`: activas y vivas con modelo no válido o resultado que pide acción', () => {
    const q = new PgDialect().sqlToQuery(svc.condicionAtencion()!);
    expect(q.sql).toContain('"flito_informe_programaciones"."eliminado_en" is null');
    expect(q.sql).toContain('"flito_informe_programaciones"."activa" = $1');
    expect(q.sql).toContain('NOT ("flito_informe_modelos"."eliminado_en" IS NULL AND "flito_informe_modelos"."permite_programacion")');
    expect(q.params).toEqual([true, 'sin_modelo', 'cliente_sin_datos_fiscales', 'cliente_no_disponible', 'cortes_omitidos']);
    expect(q.params).not.toContain('error_transitorio');
  });
  it('los resultados que piden acción son los del aviso de la UX (§18.3)', () => {
    expect(svc.RESULTADOS_QUE_PIDEN_ACCION).toEqual(['sin_modelo', 'cliente_sin_datos_fiscales', 'cliente_no_disponible', 'cortes_omitidos']);
  });
  it('obtener: 404 si no existe; con direcciones y la compañía para el registro PII', async () => {
    expect(await svc.obtenerProgramacion(ID)).toMatchObject({ companiaId: 42, programacion: { para: ['a@cliente.co'], cc: ['b@cliente.co'] } });
    vi.spyOn(svc.repoProgramaciones, 'obtener').mockResolvedValue(null);
    await expect(svc.obtenerProgramacion(ID)).rejects.toBeInstanceOf(E.ProgramacionNoEncontradaError);
  });
});
