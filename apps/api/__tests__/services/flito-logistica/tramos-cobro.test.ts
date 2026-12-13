// Épica #15021 (N1, ADR-0062 C1, diseño §3.10 y §13.6) — el cobro va una vez por trámite y, si sale la línea que cobra
// con otra viva del mismo trámite en el tramo, el cobro pasa a esa (mismo precio, concepto y vigencia; sin recálculo).
// Cada traslado deja un `cobro_trasladado` en la bitácora de los dos documentos, sin cambio de estado y con payload solo
// de ids (`{ trasladoId, de, a }`).
// N2 (C3 = A, delta §0.1): el costo de un envío por correo o paquetería se reparte entre sus trámites, en pesos enteros,
// con el residuo (y los centavos) en el primero: la suma da exacta.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../../helpers/db.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();
vi.mock('../../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn().mockResolvedValue('storage/firma.png'), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.acta-pdf.js', () => ({ generarActaPdf: vi.fn().mockResolvedValue('pdf') }));

const { planDeCobro, repartirCostoEnvio, trasladarCobro, TIPOS_DOCUMENTO_TRAMO } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');
const ciclo = await import('../../../src/modules/flito-logistica/flito-logistica-traslados-ciclo.service.js');
const { flitoLogisticaTrasladoLts, flitoLogisticaEventos } = await import('../../../src/db/schema.js');

const ctx = { userId: 1, username: 'op', role: 'admin', operaAjenas: true };
const TR = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ACTA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const PRECIO = { concepto: 'logistica_flit' as const, valor: 9000, vigenciaId: 'vig-flit' };
let n = 0;
const nuevoId = () => `linea-${n++}`;

type SetOp = { tabla: unknown; valores: Record<string, unknown> };
let sets: SetOp[];
let inserts: SetOp[];
const cobrosEscritos = () => sets.filter((s) => s.tabla === flitoLogisticaTrasladoLts && 'conceptoPrecio' in s.valores).map((s) => s.valores);
const eventosCobro = () => inserts
  .filter((i) => i.tabla === flitoLogisticaEventos && i.valores.tipo === 'cobro_trasladado').map((i) => i.valores);
/** Payload del traslado LT → placa: solo ids. */
const PAYLOAD = { trasladoId: TR, de: { lineaId: 'l-lt', documentoId: 'd-lt' }, a: { lineaId: 'l-placa', documentoId: 'd-placa' } };
/** Exactamente un `cobro_trasladado` por documento, en este orden (el que deja de cobrar, el que pasa a cobrar). */
const eventoCobro = (documentoId: string, estado: string) => expect.objectContaining({
  documentoId, estadoAnterior: estado, estadoNuevo: estado, tipo: 'cobro_trasladado', trasladoId: TR, actorId: 1, payload: PAYLOAD,
});

beforeEach(() => {
  n = 0; sets = []; inserts = [];
  selectMock.mockReset().mockReturnValue(chain([]));
  insertMock.mockReset().mockImplementation((tabla: unknown) => ({
    values: (valores: Record<string, unknown>) => { inserts.push({ tabla, valores }); return chain([]); },
  }));
  updateMock.mockReset().mockImplementation((tabla: unknown) => ({
    set: (valores: Record<string, unknown>) => { sets.push({ tabla, valores }); return chain([]); },
  }));
  transactionMock.mockReset().mockImplementation(async (fn: (t: unknown) => unknown) => fn({ select: selectMock, insert: insertMock, update: updateMock }));
});

const doc = (id: string, tipo: string | null, tramiteId: string | null) => ({ id, tipo, tramiteId });

describe('cobro una vez por trámite (planDeCobro)', () => {
  it('LT y placa del mismo trámite: cobra la LT (aunque la placa tenga el id menor); la placa `incluido`, 0 y apunta a la LT', () => {
    const plan = planDeCobro([doc('a-placa', 'placa', 't1'), doc('b-lt', 'licencia_transito', 't1')], PRECIO, nuevoId);
    const lt = plan.get('b-lt')!;
    expect(lt).toMatchObject({ concepto: 'logistica_flit', precio: 9000, tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null });
    expect(plan.get('a-placa')).toMatchObject({ concepto: 'incluido', precio: 0, tarifaVigenciaId: null, cobraEnLineaId: lt.id });
    expect(TIPOS_DOCUMENTO_TRAMO).toEqual(['licencia_transito', 'placa']);
  });

  it('AC4: con la LT in-house (no viaja), la placa es lo único del trámite en el tramo y cobra ella', () => {
    const plan = planDeCobro([doc('a-placa', 'placa', 't1')], PRECIO, nuevoId);
    expect(plan.get('a-placa')).toMatchObject({ concepto: 'logistica_flit', precio: 9000, cobraEnLineaId: null });
  });

  it('dos trámites: cobra uno por trámite; un tipo desconocido va después de LT y placa; sin trámite, cada uno cobra', () => {
    const plan = planDeCobro([
      doc('1', 'otro', 't1'), doc('2', 'placa', 't1'), doc('3', 'licencia_transito', 't2'), doc('4', 'placa', 't2'),
      doc('5', 'licencia_transito', null), doc('6', 'placa', null),
    ], PRECIO, nuevoId);
    const cobran = [...plan.values()].filter((l) => l.concepto !== 'incluido').map((l) => l.documentoId).sort();
    expect(cobran).toEqual(['2', '3', '5', '6']);
    expect(plan.get('1')).toMatchObject({ concepto: 'incluido', cobraEnLineaId: plan.get('2')!.id });
    expect(plan.get('4')).toMatchObject({ concepto: 'incluido', cobraEnLineaId: plan.get('3')!.id });
  });

  it('sin precio (evento sin tarifa): la que cobra queda `sin_tarifa` con precio null; las demás siguen `incluido`', () => {
    const plan = planDeCobro([doc('a', 'licencia_transito', 't1'), doc('b', 'placa', 't1')], null, nuevoId);
    expect(plan.get('a')).toMatchObject({ concepto: 'sin_tarifa', precio: null, tarifaVigenciaId: null });
    expect(plan.get('b')).toMatchObject({ concepto: 'incluido', precio: 0, cobraEnLineaId: plan.get('a')!.id });
  });
});

describe('C3 — el costo del envío se reparte entre sus trámites (repartirCostoEnvio, planDeCobro)', () => {
  const suma = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

  it('pesos enteros por trámite; el residuo va a la primera parte y la suma es exacta', () => {
    expect(repartirCostoEnvio(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(repartirCostoEnvio(9000, 3)).toEqual([3000, 3000, 3000]);
    expect(repartirCostoEnvio(1, 3)).toEqual([1, 0, 0]);
    expect(repartirCostoEnvio(15000, 1)).toEqual([15000]);
    expect(repartirCostoEnvio(0, 2)).toEqual([0, 0]);
    for (const [total, partes] of [[10000, 3], [12345.67, 7], [99999.99, 4], [1, 3], [0.3, 2]] as const) {
      const r = repartirCostoEnvio(total, partes);
      expect(r, `${total}/${partes}`).toHaveLength(partes);
      expect(suma(r), `${total}/${partes}`).toBe(total);
      expect(r.slice(1).every((x) => Number.isInteger(x) && x === r[1]), `${total}/${partes}`).toBe(true);
    }
  });

  it('los centavos del costo van con el residuo a la primera parte (sin error de coma flotante)', () => {
    expect(repartirCostoEnvio(12000.5, 2)).toEqual([6000.5, 6000]);
    expect(repartirCostoEnvio(0.3, 2)).toEqual([0.3, 0]);
    expect(repartirCostoEnvio(100.1, 3)).toEqual([34.1, 33, 33]);
  });

  it('sin partes no reparte', () => {
    expect(repartirCostoEnvio(1000, 0)).toEqual([]);
  });

  it('planDeCobro con `costo_externo`: una parte por trámite (en el orden de llegada), las demás líneas `incluido`; una tarifa no se reparte', () => {
    const costo = { concepto: 'costo_externo' as const, valor: 10000, vigenciaId: null };
    const plan = planDeCobro([
      doc('1', 'placa', 't1'), doc('2', 'licencia_transito', 't1'), doc('3', 'licencia_transito', 't2'), doc('4', 'placa', null),
    ], costo, nuevoId);
    expect(plan.get('2')).toMatchObject({ concepto: 'costo_externo', precio: 3334, tarifaVigenciaId: null, cobraEnLineaId: null });
    expect(plan.get('1')).toMatchObject({ concepto: 'incluido', precio: 0, cobraEnLineaId: plan.get('2')!.id });
    expect(plan.get('3')).toMatchObject({ concepto: 'costo_externo', precio: 3333 });
    expect(plan.get('4')).toMatchObject({ concepto: 'costo_externo', precio: 3333 });
    expect(suma([...plan.values()].map((l) => l.precio ?? 0))).toBe(10000);
    const tarifa = planDeCobro([doc('a', 'licencia_transito', 't1'), doc('b', 'licencia_transito', 't2')], PRECIO, nuevoId);
    expect([...tarifa.values()].map((l) => l.precio)).toEqual([9000, 9000]);
  });
});

describe('traslado del cobro (trasladarCobro)', () => {
  const cobra = { id: 'l-lt', documentoId: 'd-lt', conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null };
  const placa = { id: 'l-placa', documentoId: 'd-placa', conceptoPrecio: 'incluido', precio: '0.00', tarifaVigenciaId: null, cobraEnLineaId: 'l-lt' };
  const otro = { id: 'l-otro', documentoId: 'd-a-otro', conceptoPrecio: 'incluido', precio: '0.00', tarifaVigenciaId: null, cobraEnLineaId: 'l-lt' };
  const documentos = new Map([
    ['d-lt', { tipo: 'licencia_transito', estado: 'clasificado' }], ['d-placa', { tipo: 'placa', estado: 'en_flit' }],
    ['d-a-otro', { tipo: 'otro', estado: 'en_flit' }],
  ]);
  const exec = { update: updateMock, insert: insertMock } as never;

  it('sale la que cobra: la placa (antes que «otro», aunque su id sea mayor) recibe precio, concepto y vigencia; «otro» pasa a colgar de ella', async () => {
    const hechos = await trasladarCobro(exec, { trasladoId: TR, salen: [cobra], vivas: [otro, placa], documentos, ctx });
    expect(cobrosEscritos()).toEqual([{ conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null }]);
    expect(sets.filter((s) => s.tabla === flitoLogisticaTrasladoLts).map((s) => s.valores)).toContainEqual({ cobraEnLineaId: 'l-placa' });
    expect(hechos).toEqual([{ de: { lineaId: 'l-lt', documentoId: 'd-lt' }, a: { lineaId: 'l-placa', documentoId: 'd-placa' }, concepto: 'logistica_flit', precio: 9000 }]);
    // «otro» solo cambia de puntero: no cobra, no lleva evento.
    expect(eventosCobro()).toEqual([eventoCobro('d-lt', 'clasificado'), eventoCobro('d-placa', 'en_flit')]);
  });

  it('sin precio (`sin_tarifa`) se traslada igual: concepto `sin_tarifa`, precio null', async () => {
    await trasladarCobro(exec, { trasladoId: TR, salen: [{ ...cobra, conceptoPrecio: 'sin_tarifa', precio: null, tarifaVigenciaId: null }], vivas: [placa], documentos, ctx });
    expect(cobrosEscritos()).toEqual([{ conceptoPrecio: 'sin_tarifa', precio: null, tarifaVigenciaId: null, cobraEnLineaId: null }]);
  });

  it('sale una `incluido`, o no queda ninguna `incluido` viva de la que sale: no escribe nada', async () => {
    expect(await trasladarCobro(exec, { trasladoId: TR, salen: [placa], vivas: [cobra], documentos, ctx })).toEqual([]);
    expect(await trasladarCobro(exec, { trasladoId: TR, salen: [cobra], vivas: [], documentos, ctx })).toEqual([]);
    expect(sets).toEqual([]);
    expect(inserts).toEqual([]);
  });

  it('sin el estado de uno de los dos documentos: error de invariante antes de escribir (no inventa un estado)', async () => {
    const sinPlaca = new Map([...documentos].filter(([id]) => id !== 'd-placa'));
    await expect(trasladarCobro(exec, { trasladoId: TR, salen: [cobra], vivas: [placa], documentos: sinPlaca, ctx }))
      .rejects.toThrow(/Invariante rota.*d-placa/);
    expect(sets).toEqual([]);
    expect(inserts).toEqual([]);
  });
});

/** Selects de un cierre sobre el traslado: traslado, compañía (FOR SHARE), acta, líneas, documentos. */
function colaCierre(lineas: unknown[], docs: unknown[], traslado: Record<string, unknown> = {}) {
  for (const f of [
    [{ id: TR, companiaId: 5, destino: 'flit', origen: 'organismo', estado: 'en_ruta', mensajeroId: 1, ...traslado }],
    [{ proveedorId: null }], [{ id: ACTA, estado: 'despachada', mensajeroId: 1 }], lineas, docs,
  ]) selectMock.mockReturnValueOnce(chain(f));
}
const LIN_LT = { id: 'l-lt', documentoId: 'd-lt', estado: 'en_ruta', precio: '9000.00', motivoLlegadaId: 'm', conceptoPrecio: 'logistica_flit', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null };
const LIN_PLACA = { id: 'l-placa', documentoId: 'd-placa', estado: 'en_ruta', precio: '0.00', motivoLlegadaId: 'm', conceptoPrecio: 'incluido', tarifaVigenciaId: null, cobraEnLineaId: 'l-lt' };
const DOCS = [{ id: 'd-lt', estado: 'despachado', tipo: 'licencia_transito' }, { id: 'd-placa', estado: 'despachado', tipo: 'placa' }];
/** Como Drizzle: `select({...})` devuelve solo las columnas que pide; la que deja de pedir llega `undefined`. */
const soloLoPedido = (fila: Record<string, unknown>) => (campos: Record<string, unknown>) =>
  chain([Object.fromEntries(Object.keys(campos).map((k) => [k, fila[k]]))]);

describe('el ciclo llama al traslado del cobro', () => {
  it('entrega parcial (llegada a FLIT): la LT vuelve y la placa llega → la placa queda cobrando lo de la LT', async () => {
    colaCierre([LIN_LT, LIN_PLACA], DOCS);
    const r = await ciclo.firmarLlegadaFlit(TR, { firma: 'iVBORw0KGgo=', ltsDevueltas: ['d-lt'] }, ctx);
    expect(r).toMatchObject({ entregados: 1, devueltos: 1 });
    expect(cobrosEscritos()).toEqual([{ conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null }]);
    // La LT vuelve a `clasificado` (origen organismo) y la placa queda `en_flit`: cada una con su estado tras el cierre.
    expect(eventosCobro()).toEqual([eventoCobro('d-lt', 'clasificado'), eventoCobro('d-placa', 'en_flit')]);
  });

  it('entrega completa: nada sale, nada se traslada (la placa sigue `incluido`)', async () => {
    colaCierre([LIN_LT, LIN_PLACA], DOCS);
    await ciclo.firmarLlegadaFlit(TR, { firma: 'iVBORw0KGgo=' }, ctx);
    expect(cobrosEscritos()).toEqual([]);
    expect(eventosCobro()).toEqual([]);
  });

  it('devolver todo el viaje: salen las dos, ninguna queda viva para recibir el cobro (precio intacto)', async () => {
    colaCierre([LIN_LT, LIN_PLACA], DOCS);
    await ciclo.devolverTraslado(TR, 'no estaba', ctx);
    expect(cobrosEscritos()).toEqual([]);
    expect(eventosCobro()).toEqual([]);
  });

  it('devolver con otra línea viva del trámite en el tramo (fuera de ruta): la placa recibe el cobro y queda `cobro_trasladado` en los dos documentos', async () => {
    // Solo sale la LT (`en_ruta`); la devolución no carga el documento de la placa y el traslado lo lee con su estado.
    colaCierre([LIN_LT, { ...LIN_PLACA, estado: 'registrado' }], [DOCS[0]]);
    selectMock.mockReturnValueOnce(chain([{ id: 'd-placa', estado: 'en_acta', tipo: 'placa' }]));
    await ciclo.devolverTraslado(TR, 'no estaba', ctx);
    expect(cobrosEscritos()).toEqual([{ conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null }]);
    expect(eventosCobro()).toEqual([eventoCobro('d-lt', 'clasificado'), eventoCobro('d-placa', 'en_acta')]);
  });

  it('anular el viaje registrado: todas sus líneas se anulan, no hay a quién trasladar', async () => {
    colaCierre([{ ...LIN_LT, estado: 'registrado' }, { ...LIN_PLACA, estado: 'registrado' }], DOCS, { estado: 'registrado' });
    await ciclo.anularTraslado(TR, 'error', ctx);
    expect(cobrosEscritos()).toEqual([]);
    expect(eventosCobro()).toEqual([]);
  });

  it('reversa de la LT entregada (anularLineaEntregadaSiHay) con la placa entregada viva: la placa recibe el cobro y queda `cobro_trasladado` en los dos documentos', async () => {
    // La línea sale por `soloLoPedido`: si el SELECT deja de pedir `tarifaVigenciaId`, la placa no hereda la vigencia y cae.
    selectMock
      .mockImplementationOnce(soloLoPedido({ id: 'l-lt', trasladoId: TR, estado: 'entregado', precio: '9000.00', conceptoPrecio: 'logistica_flit', tarifaVigenciaId: 'vig-flit', tieneIncluidas: true }))
      .mockReturnValueOnce(chain([{ id: 'd-lt', estado: 'en_flit' }]))
      .mockReturnValueOnce(chain([{ id: 'l-placa', documentoId: 'd-placa', conceptoPrecio: 'incluido', cobraEnLineaId: 'l-lt', tipo: 'placa', estadoDocumento: 'en_flit' }]));
    const exec = { select: selectMock, insert: insertMock, update: updateMock } as never;
    expect(await ciclo.anularLineaEntregadaSiHay(exec, 'd-lt', ctx, 'reversa', 'clasificado' as never)).toBe(true);
    expect(cobrosEscritos()).toEqual([{ conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit', cobraEnLineaId: null }]);
    // §3.10: se anula la línea que cobra y queda viva otra del trámite en el tramo. La LT con el estado al que la lleva la
    // reversa (`clasificado`); la placa, con el suyo (`en_flit`).
    expect(eventosCobro()).toEqual([eventoCobro('d-lt', 'clasificado'), eventoCobro('d-placa', 'en_flit')]);
  });

  it('reversa de una línea sin `incluido` vivas: ni busca dependientes ni escribe cobro, ni `cobro_trasladado`', async () => {
    selectMock
      .mockReturnValueOnce(chain([{ id: 'l-lt', trasladoId: TR, estado: 'entregado', precio: '9000.00', conceptoPrecio: 'logistica_flit', tarifaVigenciaId: 'vig-flit', tieneIncluidas: false }]))
      .mockReturnValueOnce(chain([{ id: 'd-lt', estado: 'en_flit' }]));
    const exec = { select: selectMock, insert: insertMock, update: updateMock } as never;
    await ciclo.anularLineaEntregadaSiHay(exec, 'd-lt', ctx, 'reversa', 'clasificado' as never);
    expect(selectMock).toHaveBeenCalledTimes(2);
    expect(cobrosEscritos()).toEqual([]);
    expect(eventosCobro()).toEqual([]);
  });
});
