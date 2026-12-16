// Épica #15021 (N1, ADR-0062 (d), diseño §3.11) — contrato de `crearTramo` con los caminos automáticos (B2: cierre de
// OT; N2: eventos). Doble de `tx` que registra INSERT/UPDATE. La idempotencia contra el índice real va en
// `__tests__/db/flito-logistica.tramos.pg.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../../helpers/db.js';

const { tarifaDeMock, r14Mock } = vi.hoisted(() => ({ tarifaDeMock: vi.fn(), r14Mock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({ tarifaDe: tarifaDeMock }));
vi.mock('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js', async (orig) => ({
  ...await orig<typeof import('../../../src/modules/flito-logistica/flito-logistica.mensajeros.js')>(),
  exigirMensajeroAsignable: r14Mock,
}));

const { crearTramo } = await import('../../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');
const S = await import('../../../src/db/schema.js');

const TR = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ACTA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const OT = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const MOTIVO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ctx = { userId: 1, username: 'op', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } as const };

type Op = { tabla: unknown; valores: unknown };
let inserts: Op[];
let sets: Op[];
let selects: unknown[][];
let conflicto: boolean;

const tx = {
  select: vi.fn(() => chain(selects.shift() ?? [])),
  insert: vi.fn((tabla: unknown) => ({
    values: (valores: unknown) => {
      inserts.push({ tabla, valores });
      if (tabla === S.flitoLogisticaTraslados) return chain(conflicto ? [] : [{ id: TR }]);
      if (tabla === S.flitoLogisticaTrasladoLts) {
        return chain((valores as Array<{ id: string; documentoId: string }>).map((v) => ({ id: v.id, documentoId: v.documentoId })));
      }
      if (tabla === S.flitoLogisticaActas) return chain([{ id: ACTA }]);
      return chain([]);
    },
  })),
  update: vi.fn((tabla: unknown) => ({ set: (valores: unknown) => { sets.push({ tabla, valores }); return chain([]); } })),
};

const de = (ops: Op[], tabla: unknown) => ops.filter((o) => o.tabla === tabla).map((o) => o.valores as Record<string, unknown>);
const lineas = () => (de(inserts, S.flitoLogisticaTrasladoLts)[0] ?? []) as unknown as Array<Record<string, unknown>>;
const eventos = () => de(inserts, S.flitoLogisticaEventos);

/** LT y placa del mismo trámite (en ese orden de id: la placa primero, para probar que el cobro no sigue al id). */
const PLACA = { id: '00000001-1111-4111-8111-111111111111', estado: 'recogido', tipo: 'placa', tramiteId: 'tram-1', proveedorId: 'prov-ot' };
const LT = { id: '00000002-1111-4111-8111-111111111111', estado: 'recogido', tipo: 'licencia_transito', tramiteId: 'tram-1', proveedorId: 'prov-ot' };

/** Lo que manda el bloque 2 al cerrar la OT (contrato del coordinador). */
const cierreOt = (over: Record<string, unknown> = {}) => ({
  companiaId: 5, compania: { nombre: 'ACME', documento: '900', proveedorId: 'prov-vigente' },
  proveedorLogisticaId: 'prov-ot',
  origen: 'organismo' as const, destino: 'flit' as const, medio: 'mensajero' as const,
  documentos: [PLACA, LT], mensajeroId: 77,
  evento: { origen: 'cierre_ot' as const, ref: OT },
  motivos: new Map([[PLACA.id, { id: MOTIVO, nota: 'lote' }], [LT.id, { id: MOTIVO, nota: 'lote' }]]),
  direccion: null, estadoInicial: 'en_ruta' as const,
  ...over,
});

beforeEach(() => {
  inserts = []; sets = []; selects = []; conflicto = false;
  tx.select.mockClear(); tx.insert.mockClear(); tx.update.mockClear();
  r14Mock.mockReset();
  tarifaDeMock.mockReset().mockResolvedValue({ valor: null, origen: 'generica', vigenciaId: null });
});

describe('cierre de OT (bloque 2)', () => {
  it('sin tarifa NO lanza: la línea que cobra queda `sin_tarifa` (precio null) y la otra `incluido`', async () => {
    const r = await crearTramo(tx as never, cierreOt(), ctx);
    expect(r.creado).toBe(true);
    const [lp, ll] = [lineas().find((l) => l.documentoId === PLACA.id)!, lineas().find((l) => l.documentoId === LT.id)!];
    expect(ll).toMatchObject({ conceptoPrecio: 'sin_tarifa', precio: null, tarifaVigenciaId: null, cobraEnLineaId: null });
    expect(lp).toMatchObject({ conceptoPrecio: 'incluido', precio: '0.00', cobraEnLineaId: ll.id });
    expect(tarifaDeMock).toHaveBeenCalledWith(5, 'logistica_flit', null, expect.any(Date));
  });

  it('el proveedor de la OT distinto del vigente: no lanza y estampa el de la OT en el acta', async () => {
    // Documentos de un tercer proveedor: con `proveedorLogisticaId` no se valida el dueño (lo tiene el papel).
    const docs = [{ ...PLACA, proveedorId: 'prov-x' }, { ...LT, proveedorId: null }];
    await expect(crearTramo(tx as never, cierreOt({ documentos: docs }), ctx)).resolves.toMatchObject({ trasladoId: TR });
    expect(de(inserts, S.flitoLogisticaActas)[0]).toMatchObject({ proveedorLogisticaId: 'prov-ot' });
  });

  it('sin `proveedorLogisticaId` se mantiene la regla de hoy: documentos de otro proveedor → 409 y nada escrito', async () => {
    await expect(crearTramo(tx as never, cierreOt({ proveedorLogisticaId: undefined }), ctx))
      .rejects.toMatchObject({ status: 409, codigo: 'LT_DE_OTRO_PROVEEDOR' });
    expect(inserts).toEqual([]);
  });

  it('`en_ruta`: acta `despachada`, punto = destino y mensajero; traslado y líneas en ruta; documentos despachados', async () => {
    const r = await crearTramo(tx as never, cierreOt(), ctx);
    expect(de(inserts, S.flitoLogisticaActas)[0]).toMatchObject({ estado: 'despachada', punto: 'flit', mensajeroId: 77, trasladoId: TR });
    expect(de(inserts, S.flitoLogisticaTraslados)[0]).toMatchObject({
      estado: 'en_ruta', mensajeroId: 77, medio: 'mensajero', eventoOrigen: 'cierre_ot', eventoRef: OT, origen: 'organismo', destino: 'flit',
    });
    expect(lineas().map((l) => l.estado)).toEqual(['en_ruta', 'en_ruta']);
    expect(lineas().map((l) => l.motivoLlegadaId)).toEqual([MOTIVO, MOTIVO]);
    expect(de(sets, S.flitoLogisticaDocumentos).map((v) => v.estado)).toEqual(['en_acta', 'despachado', 'en_acta', 'despachado']);
    expect(eventos().map((e) => e.tipo)).toEqual(['destino_registrado', 'acta_flit', 'salida', 'destino_registrado', 'acta_flit', 'salida']);
    expect(r.mensajeroId).toBe(77);
  });

  it('devuelve el id del tramo (el bloque 2 lo guarda en `lotes.traslado_id`)', async () => {
    const r = await crearTramo(tx as never, cierreOt(), ctx);
    expect(r).toMatchObject({ trasladoId: TR, actaId: ACTA, creado: true });
  });

  it('R14 no corre en el núcleo: el cierre de OT no puede fallar por el mensajero', async () => {
    r14Mock.mockRejectedValue(new Error('no debería llamarse'));
    await expect(crearTramo(tx as never, cierreOt(), ctx)).resolves.toMatchObject({ trasladoId: TR });
    expect(r14Mock).not.toHaveBeenCalled();
  });

  it('idempotencia: el evento ya creó su tramo → devuelve ese id, `creado: false`, y no escribe nada', async () => {
    selects = [[{ id: TR, mensajeroId: 77 }], [{ id: ACTA }], [{ id: 'l-1', documentoId: LT.id, concepto: 'sin_tarifa', precio: null, tarifaVigenciaId: null, cobraEnLineaId: null }]];
    const r = await crearTramo(tx as never, cierreOt(), ctx);
    expect(r).toMatchObject({ trasladoId: TR, actaId: ACTA, creado: false });
    expect(inserts).toEqual([]);
    expect(sets).toEqual([]);
  });

  it('idempotencia en carrera: el INSERT choca con el índice del evento → se devuelve el tramo del otro, sin líneas', async () => {
    conflicto = true;
    selects = [[], [{ id: TR, mensajeroId: 77 }], [{ id: ACTA }], []];
    const r = await crearTramo(tx as never, cierreOt(), ctx);
    expect(r).toMatchObject({ trasladoId: TR, creado: false });
    expect(de(inserts, S.flitoLogisticaTraslados)).toHaveLength(1);
    expect(lineas()).toEqual([]);
  });

  it('los documentos se mueven en orden de id aunque lleguen desordenados (bloqueos implícitos en orden)', async () => {
    await crearTramo(tx as never, cierreOt({ documentos: [LT, PLACA] }), ctx);
    expect(lineas().map((l) => l.documentoId)).toEqual([PLACA.id, LT.id]);
    expect(eventos().filter((e) => e.tipo === 'salida').map((e) => e.documentoId)).toEqual([PLACA.id, LT.id]);
  });
});

describe('camino manual y validaciones comunes', () => {
  const manual = (over: Record<string, unknown> = {}) => cierreOt({
    proveedorLogisticaId: undefined, compania: { nombre: 'ACME', documento: '900', proveedorId: 'prov-ot' },
    evento: { origen: 'manual', ref: null }, estadoInicial: 'registrado', mensajeroId: null, aNombreDeId: 1, ...over,
  });

  it('sin tarifa, el manual conserva su 422 y no escribe', async () => {
    await expect(crearTramo(tx as never, manual(), ctx)).rejects.toMatchObject({ status: 422, codigo: 'PRECIO_TRASLADO_NO_CONFIGURADO' });
    expect(inserts).toEqual([]);
  });

  it('con tarifa congela concepto, precio y vigencia en la línea que cobra; sin mensajero queda a nombre de quien registra', async () => {
    tarifaDeMock.mockResolvedValue({ valor: 9000, origen: 'generica', vigenciaId: 'vig-flit' });
    const r = await crearTramo(tx as never, manual(), ctx);
    expect(lineas().find((l) => l.documentoId === LT.id)).toMatchObject({ conceptoPrecio: 'logistica_flit', precio: '9000.00', tarifaVigenciaId: 'vig-flit' });
    expect(de(inserts, S.flitoLogisticaActas)[0]).toMatchObject({ estado: 'generada', mensajeroId: 1 });
    expect(r.mensajeroId).toBe(1);
  });

  it('a FLIT sin motivo en algún documento → 422 MOTIVO_LLEGADA_REQUERIDO (no un 23514 del CHECK)', async () => {
    await expect(crearTramo(tx as never, cierreOt({ motivos: new Map([[LT.id, { id: MOTIVO, nota: null }]]) }), ctx))
      .rejects.toMatchObject({ status: 422, codigo: 'MOTIVO_LLEGADA_REQUERIDO' });
    expect(inserts).toEqual([]);
  });

  it('medio que la ruta no admite → 422 MEDIO_TRAMO_NO_ADMITIDO; paquetería sin guía → 422 con el campo', async () => {
    await expect(crearTramo(tx as never, cierreOt({ medio: 'tercero' }), ctx))
      .rejects.toMatchObject({ status: 422, codigo: 'MEDIO_TRAMO_NO_ADMITIDO' });
    await expect(crearTramo(tx as never, manual({
      origen: 'flit', destino: 'cliente', medio: 'paqueteria', transportadora: 'Envia', costo: 18000, motivos: undefined,
    }), ctx)).rejects.toMatchObject({ status: 422, codigo: 'DATOS_MEDIO_TRAMO_INCOMPLETOS', extra: { campos: ['guia'] } });
    expect(inserts).toEqual([]);
  });

  it('paquetería completa: `costo_externo` con el costo digitado, transportadora y guía en el traslado', async () => {
    await crearTramo(tx as never, manual({
      origen: 'flit', destino: 'cliente', medio: 'paqueteria', transportadora: ' Envia ', guia: 'G-1', costo: 18000, motivos: undefined,
    }), ctx);
    expect(de(inserts, S.flitoLogisticaTraslados)[0]).toMatchObject({ medio: 'paqueteria', transportadora: 'Envia', guia: 'G-1', costo: '18000.00' });
    expect(lineas().find((l) => l.documentoId === LT.id)).toMatchObject({ conceptoPrecio: 'costo_externo', precio: '18000.00', tarifaVigenciaId: null });
    expect(tarifaDeMock).not.toHaveBeenCalled();
  });

  it('`entregado`: el acta nace cerrada y los documentos quedan en FLIT, con el motivo en la llegada', async () => {
    tarifaDeMock.mockResolvedValue({ valor: 9000, origen: 'generica', vigenciaId: 'vig-flit' });
    await crearTramo(tx as never, cierreOt({ estadoInicial: 'entregado', documentos: [LT] }), ctx);
    expect(de(inserts, S.flitoLogisticaActas)[0]).toMatchObject({ estado: 'entregada', entregadoEn: expect.any(Date) });
    expect(de(sets, S.flitoLogisticaDocumentos).map((v) => v.estado)).toEqual(['en_acta', 'en_flit']);
    expect(eventos().find((e) => e.tipo === 'llegada')?.payload).toEqual({ trasladoId: TR, actaId: ACTA, motivoLlegadaId: MOTIVO });
  });
});
