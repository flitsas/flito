// Bug #14921 — servicio del descarte masivo. drizzle mockeado; se verifica que previsualizar no muta y que
// ejecutar toca SOLO los ids dados, uno por transacción, con sus omisiones y su historial.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../helpers/db.js';
import { EstadoImpuesto, EstadoSoat } from '@operaciones/shared-types';

const selectMock = vi.fn();
const updateMock = vi.fn();
const insertMock = vi.fn();
const transactionMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const registrarCambioMock = vi.fn();
vi.mock('../../src/shared/historial/estado-historial.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/historial/estado-historial.js')>()), registrarCambio: registrarCambioMock,
}));
const soportesMock = vi.fn().mockResolvedValue(0);
vi.mock('../../src/modules/flito-sync/descarte-soportes.js', () => ({ descartarSoportesDelRegistroEnTx: soportesMock }));
const hermanoMock = vi.fn().mockResolvedValue(false);
vi.mock('../../src/modules/flito-impuestos/impuesto-hermanos.js', () => ({ impuestoConHermanoNoMuerto: hermanoMock }));

const { previsualizar, ejecutar, DescarteError, MAX_IDS_DESCARTE } = await import('../../src/modules/flito-descarte/flito-descarte.service.js');
const { PgDialect } = await import('drizzle-orm/pg-core');
const dialect = new PgDialect();

/** Cadena que registra el argumento de `where` para inspeccionar el SQL generado. */
function chainConWhere(rows: unknown[], donde: unknown[]) {
  const c = chain(rows) as unknown as Record<string, unknown>;
  const w = c.where as () => unknown;
  c.where = (arg: unknown) => { donde.push(arg); return w(); };
  return c;
}
const sqlDe = (x: unknown) => dialect.sqlToQuery(x as never).sql;
const paramsDe = (x: unknown) => dialect.sqlToQuery(x as never).params;

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  vi.clearAllMocks();
  hermanoMock.mockResolvedValue(false);
  soportesMock.mockResolvedValue(0);
});

describe('previsualizar', () => {
  it('no muta: no llama update, insert ni transaction', async () => {
    selectMock.mockReturnValueOnce(chain([{ n: 3 }])).mockReturnValueOnce(chain([]));
    const r = await previsualizar({ tipo: 'soat', enviadoHasta: '2026-01-01' });
    expect(r).toEqual({ total: 3, candidatos: [] });
    expect(updateMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });
  it('aplica rango (desde y hasta) y companiaId, y excluye autogestionables', async () => {
    const donde: unknown[] = [];
    selectMock.mockReturnValueOnce(chainConWhere([{ n: 0 }], donde)).mockReturnValueOnce(chainConWhere([], donde));
    await previsualizar({ tipo: 'soat', enviadoDesde: '2025-01-01', enviadoHasta: '2025-06-30', companiaId: 7 });
    const s = sqlDe(donde[0]);
    expect(s).toContain('"enviado_en" >=');
    expect(s).toContain('"compania_id" =');
    expect(s).toContain('"soat_autogestionable" = $');
    expect(s).toContain('America/Bogota');
    // La cota superior es el día SIGUIENTE (exclusivo): el param 'hasta' y el `+ 1` solo los emite finExclusivoBogota.
    expect(paramsDe(donde[0])).toEqual(expect.arrayContaining(['2025-06-30', '2025-01-01', 7]));
    expect(s).toContain(') + 1)::timestamp AT TIME ZONE');
    expect(s).toMatch(/"flito_soat"\."enviado_en" < \(\(\(\$\d+::date\) \+ 1\)/);
    expect(s).toMatch(/"flito_soat"\."enviado_en" >= \(\(\$\d+::date\)::timestamp/);
  });
  it('impuestos: aplica rango (desde y hasta) y companiaId con cota superior exclusiva', async () => {
    const donde: unknown[] = [];
    selectMock.mockReturnValueOnce(chainConWhere([{ n: 0 }], donde)).mockReturnValueOnce(chainConWhere([], donde));
    await previsualizar({ tipo: 'impuestos', enviadoDesde: '2025-01-01', enviadoHasta: '2025-06-30', companiaId: 7 });
    const s = sqlDe(donde[0]);
    expect(paramsDe(donde[0])).toEqual(expect.arrayContaining(['2025-06-30', '2025-01-01', 7]));
    expect(s).toMatch(/"flito_impuestos"\."enviado_en" < \(\(\(\$\d+::date\) \+ 1\)/);
    expect(s).toMatch(/"flito_impuestos"\."enviado_en" >= \(\(\$\d+::date\)::timestamp/);
    expect(s).toContain('"compania_id" =');
  });
  it('sin companiaId ni desde no filtra por compañía ni por límite inferior', async () => {
    const donde: unknown[] = [];
    selectMock.mockReturnValueOnce(chainConWhere([{ n: 0 }], donde)).mockReturnValueOnce(chainConWhere([], donde));
    await previsualizar({ tipo: 'impuestos', enviadoHasta: '2025-06-30' });
    const s = sqlDe(donde[0]);
    expect(s).not.toContain('"compania_id" =');
    expect(s).not.toContain('"enviado_en" >=');
    expect(s).toContain('"impuestos_autogestionable" = $');
  });
  it('devuelve el total real y los días de cada candidato', async () => {
    const enviadoEn = new Date(Date.now() - 10 * 86_400_000 - 1000);
    selectMock.mockReturnValueOnce(chain([{ n: 1500 }])).mockReturnValueOnce(chain([{ id: A, placa: 'ABC123', vin: 'V', companiaId: 1, companiaNombre: 'X', enviadoEn }]));
    const r = await previsualizar({ tipo: 'soat', enviadoHasta: '2026-01-01' });
    expect(r.total).toBe(1500);
    expect(r.candidatos[0].dias).toBe(10);
  });
});

/** Arma `transaction` que ejecuta el callback con un tx cuyo select devuelve `fila` para cada id en orden. */
function armarTx(filas: Array<{ estado: string } | undefined | Error>) {
  const txUpdates: Array<{ set: unknown; where: unknown }> = [];
  let i = 0;
  transactionMock.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => {
    const fila = filas[i++];
    if (fila instanceof Error) throw fila;
    const tx = {
      select: () => chain(fila ? [fila] : []),
      update: () => { const reg: { set: unknown; where: unknown } = { set: undefined, where: undefined }; txUpdates.push(reg);
        const t: Record<string, unknown> = { set: (v: unknown) => { reg.set = v; return t; }, where: (w: unknown) => { reg.where = w; return Promise.resolve(); } };
        return t; },
      insert: vi.fn(),
    };
    return cb(tx);
  });
  return txUpdates;
}

describe('ejecutar', () => {
  it('descarta SOAT solicitado con motivo anulado, descartadoEn y WHERE por id y estado solicitado', async () => {
    const ups = armarTx([{ estado: EstadoSoat.SOLICITADO }]);
    const r = await ejecutar('soat', [A], 9);
    expect(r).toEqual({ descartados: 1, omitidos: [] });
    expect(ups).toHaveLength(1);
    expect(ups[0].set).toMatchObject({ estado: EstadoSoat.DESCARTADO, motivoDescarte: 'anulado' });
    expect((ups[0].set as { descartadoEn: unknown }).descartadoEn).toBeInstanceOf(Date);
    const s = sqlDe(ups[0].where);
    expect(s).toContain('"id" =');
    expect(s).toContain('"estado" =');
    expect(soportesMock).toHaveBeenCalledWith(expect.anything(), { soatId: A }, 'anulado');
  });
  it('registra el historial con origen usuario, usuario y estados solicitado→descartado', async () => {
    armarTx([{ estado: EstadoSoat.SOLICITADO }]);
    await ejecutar('soat', [A], 9);
    expect(registrarCambioMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      concepto: 'soat', registroId: A, estadoAnterior: 'solicitado', estadoNuevo: 'descartado', usuarioId: 9, origen: 'usuario',
    }));
  });
  it('un registro que ya no está solicitado se omite como no_solicitado sin update', async () => {
    const ups = armarTx([{ estado: EstadoSoat.PAGADO }]);
    const r = await ejecutar('soat', [A], 9);
    expect(r).toEqual({ descartados: 0, omitidos: [{ id: A, razon: 'no_solicitado' }] });
    expect(ups).toHaveLength(0);
    expect(registrarCambioMock).not.toHaveBeenCalled();
  });
  it('un id inexistente se omite como no_existe', async () => {
    armarTx([undefined]);
    expect((await ejecutar('soat', [A], 9)).omitidos).toEqual([{ id: A, razon: 'no_existe' }]);
  });
  it('un impuesto con hermano vivo (D5) se omite como hermano_vivo sin update', async () => {
    const ups = armarTx([{ estado: EstadoImpuesto.SOLICITADO }]);
    hermanoMock.mockResolvedValue(true);
    const r = await ejecutar('impuestos', [A], 9);
    expect(r.omitidos).toEqual([{ id: A, razon: 'hermano_vivo' }]);
    expect(ups).toHaveLength(0);
  });
  it('un impuesto sin hermano vivo se descarta con motivo anulado y soportes del impuesto', async () => {
    const ups = armarTx([{ estado: EstadoImpuesto.SOLICITADO }]);
    const r = await ejecutar('impuestos', [A], 9);
    expect(r.descartados).toBe(1);
    expect(ups[0].set).toMatchObject({ estado: EstadoImpuesto.DESCARTADO, motivoDescarte: 'anulado' });
    expect(soportesMock).toHaveBeenCalledWith(expect.anything(), { impuestoId: A }, 'anulado');
    const w = sqlDe(ups[0].where);
    expect(w).toContain('"id" =');
    expect(w).toContain('"estado" =');
    expect(paramsDe(ups[0].where)).toEqual(expect.arrayContaining([A, EstadoImpuesto.SOLICITADO]));
    expect(registrarCambioMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      concepto: 'impuesto', registroId: A, estadoAnterior: 'solicitado', estadoNuevo: 'descartado', usuarioId: 9, origen: 'usuario',
    }));
  });
  it('un impuesto que ya no está solicitado se omite como no_solicitado sin update ni historial', async () => {
    const ups = armarTx([{ estado: EstadoImpuesto.PAGADO }]);
    const r = await ejecutar('impuestos', [A], 9);
    expect(r).toEqual({ descartados: 0, omitidos: [{ id: A, razon: 'no_solicitado' }] });
    expect(ups).toHaveLength(0);
    expect(registrarCambioMock).not.toHaveBeenCalled();
    expect(hermanoMock).not.toHaveBeenCalled();
  });
  it('un error por id (p. ej. trigger FL409) se omite como error y el lote continúa', async () => {
    const ups = armarTx([new Error('FL409 terminal'), { estado: EstadoSoat.SOLICITADO }]);
    const r = await ejecutar('soat', [A, B], 9);
    expect(r).toEqual({ descartados: 1, omitidos: [{ id: A, razon: 'error' }] });
    expect(ups).toHaveLength(1);
  });
  it('deduplica ids: una transacción por id único y solo toca los ids dados', async () => {
    armarTx([{ estado: EstadoSoat.SOLICITADO }, { estado: EstadoSoat.SOLICITADO }]);
    await ejecutar('soat', [A, B, A], 9);
    expect(transactionMock).toHaveBeenCalledTimes(2);
  });
  it('rechaza una lista vacía o de más de MAX_IDS_DESCARTE con DescarteError', async () => {
    await expect(ejecutar('soat', [], 9)).rejects.toBeInstanceOf(DescarteError);
    const muchos = Array.from({ length: MAX_IDS_DESCARTE + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    await expect(ejecutar('soat', muchos, 9)).rejects.toBeInstanceOf(DescarteError);
    expect(transactionMock).not.toHaveBeenCalled();
  });
});
