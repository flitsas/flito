// Épica #14713 — arranque por lotes al habilitar SOAT o impuesto (`reconciliar-por-modalidad.ts`) y los ajustes a las
// funciones compartidas del arranque (`conceptos`, `modalidadVigente` con la tx, candado compartido). Mock keyed de
// drizzle (sin IO); el comportamiento contra Postgres real está en `__tests__/db/*reconciliar*` y `*retirar*`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const modalidadVigenteMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return { ...real, modalidadVigente: modalidadVigenteMock };
});

const arrancarMock = vi.fn();
vi.mock('../../src/modules/flito-sync/arrancar-tramite-guardado.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return { ...real, arrancarTramiteGuardado: arrancarMock };
});

const { encolarArranque, procesarLote, TAMANO_LOTE, correrTickReconciliacion } = await import('../../src/modules/flito-sync/reconciliar-por-modalidad.js');
const { arrancarSoatEImpuesto } = await import('../../src/modules/flito-sync/flito-sync.service.js');

const dialect = new PgDialect();
const render = (s: unknown) => dialect.sqlToQuery(s as SQL);

/** Captura los `.values()` / `.set()` de inserts y updates (el helper keyed los descarta). */
function espiar(metodo: 'insert' | 'update', campo: 'values' | 'set') {
  const vistos: { tabla: string; v: Record<string, unknown> }[] = [];
  const mock = kdb[metodo];
  const base = mock.getMockImplementation()!;
  mock.mockImplementation((tabla: unknown) => {
    const c = base(tabla) as Record<string, unknown>;
    const orig = c[campo] as (v: unknown) => unknown;
    c[campo] = (v: unknown) => { vistos.push({ tabla: getTableName(tabla as never), v: v as Record<string, unknown> }); return orig(v); };
    return c;
  });
  return vistos;
}

const TRABAJO = {
  id: 'job-1', ambito: 'organismo', organismoCodigo: '25286', companiaId: null, concepto: 'impuesto', estado: 'en_curso',
  anio: 2026, cursorTramiteId: null, revisados: 0, creados: 0, bloqueados: 0, fallidos: 0, intentos: 2,
  proximoIntentoEn: new Date(), ultimoError: 'Error', creadoPorId: 7, creadoPorNombre: 'ops', creadoEn: new Date('2026-12-03T10:00:00Z'),
  latidoEn: new Date(), terminadoEn: null,
};
const COMPANIA = { id: 9, soatAutogestionable: false, impuestosAutogestionable: false, active: true };
const tramites = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `t-${String(i).padStart(4, '0')}`, idFlit: `FLIT-${i}`, flitEstado: 'Asignado', organismoCodigo: '25286', vehiculoId: i + 1,
  soatId: null, valorImpuestoLiquidado: null, fuente: 'flit', flit2PiiEnmascarada: false, retenido: false, companiaId: 9,
}));

beforeEach(() => {
  kdb.reset();
  arrancarMock.mockReset();
  modalidadVigenteMock.mockReset();
});

describe('encolarArranque', () => {
  it('encola con el año fijado y el ámbito; devuelve el trabajo como DTO', async () => {
    const valores = espiar('insert', 'values');
    kdb.when.insert('flito_reconciliaciones', [{ ...TRABAJO, intentos: 0 }]);
    const r = await encolarArranque(kdb.db as never, {
      concepto: 'impuesto', ambito: { tipo: 'organismo', organismoCodigo: '25286' }, anio: 2026, actor: { usuarioId: 7, nombre: 'ops' },
    });
    expect(valores[0]!.v).toMatchObject({ ambito: 'organismo', organismoCodigo: '25286', companiaId: null, concepto: 'impuesto', anio: 2026, creadoPorId: 7 });
    expect(r).toEqual({
      id: 'job-1', concepto: 'impuesto', estado: 'en_curso', revisados: 0, creados: 0, bloqueados: 0, fallidos: 0,
      reintentando: false, creadoEn: '2026-12-03T10:00:00.000Z', terminadoEn: null,
    });
  });

  it('si ya hay uno en curso del mismo ámbito (ON CONFLICT), devuelve el existente', async () => {
    kdb.when.insert('flito_reconciliaciones', []).select('flito_reconciliaciones', [{ ...TRABAJO, id: 'job-viejo' }]);
    const r = await encolarArranque(kdb.db as never, {
      concepto: 'soat', ambito: { tipo: 'compania', companiaId: 9 }, anio: 2026, actor: { usuarioId: 7, nombre: 'ops' },
    });
    expect(r.id).toBe('job-viejo');
    expect(r.reintentando).toBe(true);
  });
});

describe('procesarLote', () => {
  it('sin trabajo en curso → null y no arranca nada', async () => {
    expect(await procesarLote()).toBeNull();
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it(`lote lleno (${TAMANO_LOTE}): arranca solo el concepto del trabajo, avanza el cursor en el mismo UPDATE y sigue en curso`, async () => {
    const sets = espiar('update', 'set');
    const lote = tramites(TAMANO_LOTE);
    kdb.when.selectOnce('flito_reconciliaciones', [TRABAJO]).select('flito_tramites', lote).select('clients', [COMPANIA])
      .update('flito_reconciliaciones', [{ ...TRABAJO, estado: 'en_curso' }]);
    arrancarMock.mockImplementation(async (_tx, _t, _c, r) => { r.impuestosCreados += 1; });

    const r = await procesarLote();

    expect(r).toEqual({ trabajoId: 'job-1', procesados: TAMANO_LOTE, terminado: false });
    expect(arrancarMock).toHaveBeenCalledTimes(TAMANO_LOTE);
    expect(arrancarMock.mock.calls[0]![4]).toEqual({ soat: false, impuesto: true });
    const set = sets.find((s) => s.tabla === 'flito_reconciliaciones')!.v;
    expect(set.cursorTramiteId).toBe(lote[TAMANO_LOTE - 1]!.id);
    expect(render(set.revisados).params).toContain(TAMANO_LOTE);
    expect(render(set.creados).params).toContain(TAMANO_LOTE);
    expect(set).toMatchObject({ intentos: 0, ultimoError: null }); // un lote bueno reinicia los reintentos
    expect(set.estado).toBeUndefined();
  });

  it('lote corto: termina el trabajo y deja la auditoría de resumen', async () => {
    const sets = espiar('update', 'set');
    const valores = espiar('insert', 'values');
    kdb.when.selectOnce('flito_reconciliaciones', [TRABAJO]).select('flito_tramites', tramites(3)).select('clients', [COMPANIA])
      .update('flito_reconciliaciones', [{ ...TRABAJO, estado: 'terminado', revisados: 3, creados: 3 }]);
    arrancarMock.mockResolvedValue(undefined);

    expect(await procesarLote()).toEqual({ trabajoId: 'job-1', procesados: 3, terminado: true });
    expect(sets.find((s) => s.tabla === 'flito_reconciliaciones')!.v.estado).toBe('terminado');
    const audit = valores.find((v) => v.tabla === 'audit_logs')!.v;
    expect(audit).toMatchObject({ resource: 'flito_reconciliacion', resourceId: 'job-1' });
    expect(String(audit.detail)).toContain('3 revisados');
  });

  it('un trámite que falla suma `fallidos` y el lote sigue con los demás', async () => {
    const sets = espiar('update', 'set');
    kdb.when.selectOnce('flito_reconciliaciones', [TRABAJO]).select('flito_tramites', tramites(3)).select('clients', [COMPANIA])
      .update('flito_reconciliaciones', [{ ...TRABAJO, estado: 'terminado' }]);
    arrancarMock
      .mockImplementationOnce(async (_tx, _t, _c, r) => { r.impuestosBloqueadosPorVehiculo += 1; })
      .mockImplementationOnce(async (_tx, _t, _c, r) => { r.impuestosCreados += 1; throw new Error('falla'); })
      .mockImplementationOnce(async (_tx, _t, _c, r) => { r.impuestosCreados += 1; });

    await procesarLote();

    expect(arrancarMock).toHaveBeenCalledTimes(3);
    const set = sets.find((s) => s.tabla === 'flito_reconciliaciones')!.v;
    expect(render(set.fallidos).params).toContain(1);
    expect(render(set.creados).params).toContain(1); // el creado del trámite que falló se revirtió con su savepoint
    expect(render(set.bloqueados).params).toContain(1);
  });

  it('un lote que falla entero suma `intentos`, guarda el nombre del error y programa el reintento con backoff', async () => {
    const sets = espiar('update', 'set');
    kdb.when.selectOnce('flito_reconciliaciones', [TRABAJO]).selectThrow('flito_tramites', new TypeError('caída'));

    await expect(procesarLote()).rejects.toThrow('caída');

    const set = sets.find((s) => s.tabla === 'flito_reconciliaciones')!.v;
    expect(set.ultimoError).toBe('TypeError');
    expect(render(set.intentos).sql).toContain('+ 1');
    expect(render(set.proximoIntentoEn).sql).toContain('LEAST(power(2,');
    expect(render(set.proximoIntentoEn).sql).toContain('power(2, LEAST(');
    expect(render(set.proximoIntentoEn).params).toEqual(expect.arrayContaining([6, 30, 900])); // exponente topado: sin desborde float8
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it('el tick procesa lotes hasta que no queda trabajo', async () => {
    kdb.when.selectOnce('flito_reconciliaciones', [TRABAJO]).select('flito_tramites', tramites(1)).select('clients', [COMPANIA])
      .update('flito_reconciliaciones', [{ ...TRABAJO, estado: 'terminado' }]);
    expect(await correrTickReconciliacion()).toBe(1);
  });
});

describe('arranque compartido (Épica #14713)', () => {
  const tf = { vin: '9FKRG2222T2042405', idFlit: 'FLIT-1', valorImpuestoLiquidado: null };
  const destino = { tramiteId: 't-1', soatId: null, vehiculoId: 42, compania: COMPANIA as never, organismoCodigo: '25286' };
  const contadores = () => ({ soatCreados: 0, soatBloqueadosPorVin: 0, impuestosCreados: 0, impuestosBloqueadosPorVehiculo: 0 });

  it('`modalidadVigente` recibe la tx del arranque, que toma el candado compartido; `conceptos` deja fuera el SOAT', async () => {
    const valores = espiar('insert', 'values');
    modalidadVigenteMock.mockResolvedValue('requiere_gestion');
    kdb.when.insert('flito_impuestos', [{ id: 'imp-1' }]);
    const r = contadores();

    await arrancarSoatEImpuesto(kdb.db as never, tf, destino, r, { soat: false, impuesto: true });

    expect(modalidadVigenteMock).toHaveBeenCalledWith('25286', kdb.db);
    expect(r).toEqual({ ...contadores(), impuestosCreados: 1 });
    expect(valores.some((v) => v.tabla === 'flito_soat')).toBe(false);
    const sqls = kdb.execute.mock.calls.map((c) => render(c[0]).sql);
    expect(sqls.some((s) => s.includes('pg_advisory_xact_lock_shared'))).toBe(true);
  });

  it('sin `conceptos` arranca los dos (comportamiento de siempre)', async () => {
    modalidadVigenteMock.mockResolvedValue('autogestionado');
    kdb.when.insert('flito_soat', [{ id: 'soat-1' }]);
    const r = contadores();
    await arrancarSoatEImpuesto(kdb.db as never, tf, destino, r);
    expect(r.soatCreados).toBe(1);
    expect(modalidadVigenteMock).toHaveBeenCalledTimes(1);
  });
});
