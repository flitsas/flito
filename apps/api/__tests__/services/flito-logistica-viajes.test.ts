// HU #12619 — viajes adicionales de logística de un trámite: el SERVICIO (listar / registrar / quitar).
//
// El mock `chain` devuelve la fila entera e ignora `where`/`orderBy`/`for` (memorias: mock-chain-
// inventa-columnas, mock-orderby-es-passthrough), así que predicados, orden, bloqueo y lo escrito se
// afirman sobre el SQL RENDERIZADO y sobre lo GRABADO (`values()`), nunca sobre la fila devuelta.
// `db.transaction` ejecuta el callback con un `tx` cuyos `select/insert/delete` son mocks DISTINTOS
// de los de `db`: así se ve que las guardas, el MAX y la escritura van dentro de la transacción.
// `tarifaDe` va mockeado: lo que se afirma es CON QUÉ se llama (AC9) y qué se hace con lo que devuelve.
//
// Mutantes nombrados: AC7 leer la liquidación con `db` en vez de `tx` → «selectMock global no llamado»
// cae; quitar `.for('update')` → cae el aserto del bloqueo. AC8 quitar la excepción del predicado
// (`gestionaLogistica = !auto`) → «autogestionable CON excepción viva → registra» cae. AC9 devolver
// valor 0 en `inicial` sin tarifa → «no inserta y lanza 422» cae. AC4 renumerar al quitar → «cero
// update» cae; traducir el 23505 a 409 → «se relanza tal cual» cae.
//
// Épica #15055, B3 (ADR-0065, R3–R8, R11 y R12): causal del catálogo, gestor, orden de los bloqueos, clave de idempotencia,
// proveedor sugerido y envío externo. Las carreras, con dos sesiones, en db/flito-logistica.viajes-gestor.pg.test.ts.
process.env.TZ = 'UTC';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { chain, chainReject } from '../helpers/db.js';
import { renderizar } from '../helpers/sql-ligado.js';
import { ordenarComoPostgres, terminosDeOrden } from '../helpers/orden-sql.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const deleteMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();
const txSelect = vi.fn();
const txInsert = vi.fn();
const txDelete = vi.fn();
const tx = { select: txSelect, insert: txInsert, delete: txDelete };

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock, transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const tarifaDeMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({ tarifaDe: tarifaDeMock }));

const {
  listar, registrar, quitar, viajesDe, contextoLogisticaDe, aDto,
  TramiteNoEncontradoError, TramiteLiquidadoViajeError, LogisticaAutogestionadaError,
  TarifaLogisticaNoConfiguradaError, ViajeNoEncontradoError, ViajeLogisticaError, envioExternoDe,
} = await import('../../src/modules/flito-logistica/flito-logistica-viajes.service.js');

interface Join { tabla: string; condicion: string }
interface Espia { tabla?: string; where?: SQL; orderBy?: SQL[]; values?: unknown; for?: string; seleccion?: unknown; joins: Join[] }
const nombreDe = (t: unknown): string => String((t as { [k: symbol]: unknown })[Symbol.for('drizzle:Name')] ?? '?');
const espiaVacio = (): Espia => ({ joins: [] });

/** Un chain que GRABA where/orderBy/values/for y los JOIN (tabla + condición renderizada). */
function espiando(rows: unknown[], sobre: Espia = espiaVacio()) {
  const c = chain(rows) as unknown as Record<string, (...a: unknown[]) => unknown>;
  c.from = (t: unknown) => { sobre.tabla = nombreDe(t); return c; };
  c.where = (a: unknown) => { sobre.where = a as SQL; return c; };
  c.orderBy = (...a: unknown[]) => { sobre.orderBy = a as SQL[]; return c; };
  c.values = (a: unknown) => { sobre.values = a; return c; };
  c.for = (a: unknown) => { sobre.for = a as string; return c; };
  const join = (t: unknown, cond: unknown) => {
    sobre.joins.push({
      tabla: nombreDe(t),
      condicion: renderizar(cond as SQL).sql,
    });
    return c;
  };
  c.leftJoin = join; c.innerJoin = join;
  return c;
}

const TRAMITE = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f6';
const VIAJE = 'c0ffee00-1111-4222-8333-444455556666';
const T0 = new Date('2026-09-16T15:00:00.000Z');
const FILA_TRAMITE = { id: TRAMITE, idFlit: 'FLIT-0001' };
/** Lo que devuelve el SELECT del contexto: compañía que NO autogestiona, sin excepción. */
const CTX_GESTIONA = { id: TRAMITE, idFlit: 'FLIT-0001', companiaId: 12, logisticaAutogestionable: false, excepcionViva: false };
const CTX_AUTOGESTIONA = { ...CTX_GESTIONA, logisticaAutogestionable: true };
const CTX_CON_EXCEPCION = { ...CTX_GESTIONA, logisticaAutogestionable: true, excepcionViva: true };
const TARIFA_45 = { valor: 45000, origen: 'generica' as const };
const SIN_TARIFA = { valor: null, origen: 'no_configurada' as const };
const CAUSAL = 'ca05a100-1111-4222-8333-444455556666';
const PROVEEDOR = 'b0b0b0b0-1111-4222-8333-444455556666';
const PROVEEDOR_2 = 'b0b0b0b0-2222-4222-8333-444455556666';
/** Una fila de antes de B3: causal por clave y sin gestor. */
const viaje = (over: Record<string, unknown> = {}) => ({
  id: VIAJE, numero: 2, modo: 'inicial', valor: '45000.00', tarifaVigente: '45000.00', motivo: 'devolucion',
  motivoId: null, motivoNombreCatalogo: null, motivoDetalle: null,
  gestor: null, proveedorId: null, proveedorNombre: null, transportadora: null,
  registradoPorId: 5, registradoPorNombre: 'Ana Pérez', registradoEn: T0, ...over,
});
/** Una fila de B3: causal del catálogo y proveedor. */
const viajeB3 = (over: Record<string, unknown> = {}) => viaje({
  motivo: null, motivoId: CAUSAL, motivoNombreCatalogo: 'Devolución', gestor: 'proveedor', proveedorId: PROVEEDOR, proveedorNombre: 'Mensajería Demo', ...over,
});
const V = '"flito_tramite_viajes_logistica"';
const CLAVES_DTO = ['gestor', 'id', 'modo', 'motivoDetalle', 'motivoId', 'motivoNombre', 'numero', 'proveedorId', 'proveedorNombre', 'registradoEn', 'registradoPorId', 'registradoPorNombre', 'tarifaVigente', 'transportadora', 'valor'];

beforeEach(() => {
  for (const m of [selectMock, insertMock, deleteMock, updateMock, transactionMock, txSelect, txInsert, txDelete, tarifaDeMock]) m.mockReset();
  transactionMock.mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  tarifaDeMock.mockResolvedValue(TARIFA_45);
});

/**
 * tx.select del registrar, en orden: compañía (FOR SHARE), trámite (FOR UPDATE), [clave], liquidación, contexto, causal,
 * [proveedor y su perfil], MAX(numero) y la relectura tras el INSERT. `lecturas` lleva un espía por consulta, en ese orden.
 */
function armarRegistrar(o: {
  compania?: unknown[]; previa?: unknown[]; liquidacion?: unknown[]; ctx?: unknown; causal?: unknown[]; padre?: unknown[]; perfil?: unknown[];
  max?: number; fila?: unknown; clave?: boolean; gestor?: 'proveedor' | 'tercero';
} = {}): Espia[] {
  const lecturas: Espia[] = [];
  const leer = (filas: unknown[]) => {
    const espia = espiaVacio();
    lecturas.push(espia);
    txSelect.mockReturnValueOnce(espiando(filas, espia));
  };
  leer(o.compania ?? [{ id: 12, proveedorId: PROVEEDOR }]);
  leer([FILA_TRAMITE]);
  if (o.clave) leer(o.previa ?? []);
  leer(o.liquidacion ?? []);
  leer([o.ctx ?? CTX_GESTIONA]);
  leer(o.causal ?? [{ exigeDetalle: false }]);
  if (o.gestor !== 'tercero') { leer(o.padre ?? [{ nombre: 'Mensajería Demo', activo: true }]); leer(o.perfil ?? [{ id: PROVEEDOR }]); }
  leer([{ siguiente: o.max ?? 2 }]);
  leer([o.fila ?? viajeB3()]);
  return lecturas;
}
/** El INSERT de la transacción, con lo que se escribe; con clave, también el de la respuesta guardada. */
function armarInsert(id = VIAJE): { viaje: Espia; clave: Espia } {
  const e = { viaje: espiaVacio(), clave: espiaVacio() };
  txInsert.mockReturnValueOnce(espiando([{ id }], e.viaje)).mockReturnValueOnce(espiando([], e.clave));
  return e;
}

describe('aDto — numeric a número, fecha a ISO, nulos explícitos', () => {
  it('un viaje de antes de B3: su causal con la etiqueta de siempre y sin gestor (ADR-0065, R28), con las 15 claves', () => {
    const dto = aDto(viaje({ modo: 'manual', valor: '62000.00', tarifaVigente: null, motivo: 'otro', motivoDetalle: 'Portería cerrada', registradoPorId: null, registradoPorNombre: null }));
    expect(dto).toEqual({
      id: VIAJE, numero: 2, modo: 'manual', valor: 62000, tarifaVigente: null, motivoId: null, motivoNombre: 'Otro', motivoDetalle: 'Portería cerrada',
      gestor: null, proveedorId: null, proveedorNombre: null, transportadora: null,
      registradoPorId: null, registradoPorNombre: null, registradoEn: '2026-09-16T15:00:00.000Z',
    });
    expect(Object.keys(dto).sort()).toEqual(CLAVES_DTO);
  });

  it('un viaje de B3: la causal con su nombre del catálogo y quién lo hizo, proveedor o tercero', () => {
    expect(aDto(viajeB3({ motivoNombreCatalogo: 'Nombre corregido' }))).toMatchObject({
      motivoId: CAUSAL, motivoNombre: 'Nombre corregido', gestor: 'proveedor', proveedorId: PROVEEDOR, proveedorNombre: 'Mensajería Demo', transportadora: null,
    });
    expect(aDto(viajeB3({ gestor: 'tercero', proveedorId: null, proveedorNombre: null, transportadora: 'Envíos del Sur' }))).toMatchObject({
      gestor: 'tercero', proveedorId: null, proveedorNombre: null, transportadora: 'Envíos del Sur',
    });
  });
});

describe('contextoLogisticaDe — el predicado de la liquidación: compañía + excepción viva (AC8)', () => {
  it('lee trámite ⟕ clients ⟕ excepción (concepto logistica, revocado_en IS NULL) por id del trámite', async () => {
    const espia = espiaVacio();
    const ctx = await contextoLogisticaDe({ select: () => espiando([CTX_GESTIONA], espia) } as never, TRAMITE);
    expect(ctx).toEqual({ id: TRAMITE, idFlit: 'FLIT-0001', companiaId: 12, gestiona: true });
    expect(renderizar(espia.where!)).toEqual({ sql: '"flito_tramites"."id" = $1', params: [TRAMITE] });
    expect(espia.joins.map((j) => j.tabla)).toEqual(['clients', 'flito_excepciones_autogestion']);
    const exc = espia.joins[1]!.condicion;
    expect(exc).toContain('"flito_excepciones_autogestion"."tramite_id" = "flito_tramites"."id"');
    expect(exc).toContain('"flito_excepciones_autogestion"."concepto" = $1');
    expect(exc).toContain('"flito_excepciones_autogestion"."revocado_en" is null');
  });

  it.each([
    ['no autogestiona, sin excepción', CTX_GESTIONA, true],
    ['autogestiona, sin excepción', CTX_AUTOGESTIONA, false],
    ['autogestiona, CON excepción viva → la excepción gana', CTX_CON_EXCEPCION, true],
    ['sin compañía (clients NULL) → gestiona', { ...CTX_GESTIONA, companiaId: null, logisticaAutogestionable: null }, true],
  ])('%s', async (_n, fila, esperado) => {
    const ctx = await contextoLogisticaDe({ select: () => chain([fila]) } as never, TRAMITE);
    expect(ctx.gestiona).toBe(esperado);
  });

  it('sin fila → TramiteNoEncontradoError', async () => {
    await expect(contextoLogisticaDe({ select: () => chain([]) } as never, TRAMITE)).rejects.toBeInstanceOf(TramiteNoEncontradoError);
  });
});

describe('listar — el GET: forma exacta, ORDER BY numero, LEFT JOIN users, totales (AC5, AC8)', () => {
  it('404 si el trámite no existe, sin leer nada más', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    await expect(listar(TRAMITE)).rejects.toBeInstanceOf(TramiteNoEncontradoError);
    expect(selectMock).toHaveBeenCalledTimes(1);
    expect(tarifaDeMock).not.toHaveBeenCalled();
  });

  it('forma exacta: 11 claves; items con 15; totalViajes = 1 + adicionales; totalAdicionales = Σ valor; tarifaVigente de hoy', async () => {
    const espia = espiaVacio();
    selectMock
      .mockReturnValueOnce(chain([CTX_GESTIONA]))
      .mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(espiando([viaje(), viaje({ id: 'b', numero: 3, modo: 'manual', valor: '62000.50', motivo: 'otro', motivoDetalle: 'x' })], espia));
    tarifaDeMock.mockResolvedValue({ valor: 50000, origen: 'generica' });
    const r = await listar(TRAMITE);
    expect(Object.keys(r).sort()).toEqual(['bloqueo', 'envioExterno', 'gestionaLogistica', 'idFlit', 'items', 'liquidado', 'proveedorSugerido', 'tarifaVigente', 'totalAdicionales', 'totalViajes', 'tramiteId']);
    expect(r).toMatchObject({ tramiteId: TRAMITE, idFlit: 'FLIT-0001', gestionaLogistica: true, liquidado: false, bloqueo: null, tarifaVigente: 50000, totalViajes: 3, totalAdicionales: 107000.5 });
    expect(r.items).toHaveLength(2);
    expect(Object.keys(r.items[0]!).sort()).toEqual(CLAVES_DTO);
    // El snapshot manda (AC2): la tarifa de hoy es 50000 pero el viaje conserva 45000.
    expect(r.items[0]).toMatchObject({ numero: 2, valor: 45000, tarifaVigente: 45000, registradoPorNombre: 'Ana Pérez', registradoEn: T0.toISOString() });
    expect(tarifaDeMock).toHaveBeenCalledWith(12, 'logistica', null, null);
    // Predicado por trámite, orden por numero y el LEFT JOIN a users, sobre el SQL renderizado.
    expect(renderizar(espia.where!)).toEqual({ sql: `${V}."tramite_id" = $1`, params: [TRAMITE] });
    expect(espia.orderBy!.map((o) => renderizar(o).sql)).toEqual([`${V}."numero" asc`]);
    expect(espia.joins).toEqual([
      { tabla: 'users', condicion: `"users"."id" = ${V}."registrado_por_id"` },
      { tabla: 'flito_logistica_motivos_llegada', condicion: `"flito_logistica_motivos_llegada"."id" = ${V}."motivo_id"` },
      { tabla: 'flito_proveedores', condicion: `"flito_proveedores"."id" = ${V}."proveedor_logistica_id"` },
    ]);
  });

  it('cero viajes → items [], totalViajes 1, totalAdicionales 0; sin tarifa → tarifaVigente null (nunca 0); liquidado según flito_liquidaciones', async () => {
    const espiaLiq = espiaVacio();
    selectMock
      .mockReturnValueOnce(chain([CTX_GESTIONA]))
      .mockReturnValueOnce(espiando([{ estado: 'liquidado' }], espiaLiq))
      .mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    tarifaDeMock.mockResolvedValue(SIN_TARIFA);
    const r = await listar(TRAMITE);
    expect(r).toEqual({ tramiteId: TRAMITE, idFlit: 'FLIT-0001', gestionaLogistica: true, liquidado: true, bloqueo: 'liquidado', tarifaVigente: null, items: [], totalViajes: 1, totalAdicionales: 0, proveedorSugerido: null, envioExterno: null });
    expect(renderizar(espiaLiq.where!)).toEqual({ sql: '"flito_liquidaciones"."tramite_id" = $1', params: [TRAMITE] });
  });

  it('trámite facturado → bloqueo «facturado» y liquidado sigue en true, también si el cliente autogestiona (P5)', async () => {
    selectMock.mockReturnValueOnce(chain([CTX_AUTOGESTIONA])).mockReturnValueOnce(chain([{ estado: 'facturado' }]))
      .mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    expect(await listar(TRAMITE)).toMatchObject({ liquidado: true, bloqueo: 'facturado', gestionaLogistica: false });
  });

  it('R7 y R12: sugiere el proveedor ACTIVO de la compañía y avisa del envío externo, con FLITO gestionando o no', async () => {
    const prov = espiaVacio();
    selectMock.mockReturnValueOnce(chain([CTX_AUTOGESTIONA])).mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(espiando([{ id: PROVEEDOR, nombre: 'Mensajería Demo' }], prov))
      .mockReturnValueOnce(chain([{ medio: 'paqueteria', transportadora: 'Envíos del Sur', valor: '18500.00' }]));
    expect(await listar(TRAMITE)).toMatchObject({
      gestionaLogistica: false, proveedorSugerido: { id: PROVEEDOR, nombre: 'Mensajería Demo' },
      envioExterno: { medio: 'paqueteria', transportadora: 'Envíos del Sur', valor: 18500 },
    });
    expect(prov.tabla).toBe('clients');
    expect(prov.joins.map((j) => j.tabla)).toEqual(['flito_proveedores', 'flito_proveedores_logistica']);
    const { sql, params } = renderizar(prov.where!);
    expect(sql).toContain('"clients"."id" = $1');
    expect(sql).toContain('"flito_proveedores"."activo" = $2');
    expect(sql).toContain('"flito_proveedores"."deleted_at" is null');
    expect(sql).toContain('"flito_proveedores_logistica"."deleted_at" is null');
    expect(params).toEqual([12, true]);
  });

  it('un trámite sin compañía no tiene proveedor que sugerir: ni se consulta', async () => {
    selectMock.mockReturnValueOnce(chain([{ ...CTX_GESTIONA, companiaId: null }])).mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    expect(await listar(TRAMITE)).toMatchObject({ proveedorSugerido: null });
    expect(selectMock).toHaveBeenCalledTimes(4);
  });

  it('compañía que autogestiona sin excepción → gestionaLogistica false, items [], totalViajes 0, y NO lee la tabla de viajes', async () => {
    selectMock.mockReturnValueOnce(chain([CTX_AUTOGESTIONA])).mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    const r = await listar(TRAMITE);
    expect(r).toMatchObject({ gestionaLogistica: false, items: [], totalViajes: 0, totalAdicionales: 0, tarifaVigente: 45000 });
    expect(selectMock).toHaveBeenCalledTimes(4);
  });

  it('autogestiona CON excepción viva → gestionaLogistica true y lee los viajes', async () => {
    selectMock.mockReturnValueOnce(chain([CTX_CON_EXCEPCION])).mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([viaje()]));
    const r = await listar(TRAMITE);
    expect(r).toMatchObject({ gestionaLogistica: true, totalViajes: 2, totalAdicionales: 45000 });
    expect(selectMock).toHaveBeenCalledTimes(5);
  });

  it('el orden es numero ASC: tres filas desordenadas salen como las ordenaría Postgres (huecos incluidos: 2, 4, 7)', async () => {
    const espia = espiaVacio();
    const filas = [viaje({ id: 'c', numero: 7 }), viaje({ id: 'a', numero: 2 }), viaje({ id: 'b', numero: 4 })];
    await viajesDe({ select: () => espiando(filas, espia) } as never, TRAMITE);
    const ordenadas = ordenarComoPostgres(filas, terminosDeOrden(espia.orderBy!), (f, col) => (col === 'numero' ? f.numero : undefined));
    expect(ordenadas.map((f) => f.numero)).toEqual([2, 4, 7]);
  });
});

describe('envioExternoDe — el envío por paquetería o correo que ya se cobra (R12)', () => {
  it('lee por el documento del trámite, solo líneas `costo_externo` con precio > 0, vivas y que no sean de antes de los traslados', async () => {
    const espia = espiaVacio();
    const ejecutor = { select: () => espiando([{ medio: 'correo_externo', transportadora: null, valor: '9000.00' }], espia) } as never;
    expect(await envioExternoDe(ejecutor, TRAMITE)).toEqual({ medio: 'correo_externo', transportadora: null, valor: 9000 });
    const { sql, params } = renderizar(espia.where!);
    expect(sql).toContain('"flito_logistica_documentos"."tramite_id" = $1');
    expect(sql).toContain('"flito_logistica_traslado_lts"."concepto_precio" = $2');
    expect(sql).toContain('"flito_logistica_traslado_lts"."precio" > $3');
    expect(sql).toContain('"flito_logistica_traslado_lts"."estado" not in ($4, $5)');
    expect(sql).toContain('"flito_logistica_traslados"."legado" = $6');
    expect(params).toEqual([TRAMITE, 'costo_externo', '0', 'devuelto', 'anulado', false]);
  });

  it('sin ninguno → null', async () => {
    expect(await envioExternoDe({ select: () => chain([]) } as never, TRAMITE)).toBeNull();
  });
});

describe('registrar — todo bajo el FOR UPDATE del trámite (AC2, AC3, AC4, AC7, AC8, AC9; ADR-0065)', () => {
  const INICIAL = { modo: 'inicial', motivoId: CAUSAL, gestor: 'proveedor', proveedorId: PROVEEDOR } as const;
  const DE_TERCERO = { modo: 'inicial', motivoId: CAUSAL, gestor: 'tercero', transportadora: 'Envíos del Sur' } as const;
  const codigoDe = (e: unknown) => { const { status, codigo } = e as { status: number; codigo: string }; return [status, codigo]; };

  it('inicial con el proveedor: compañía → trámite → liquidado → contexto → causal → proveedor → MAX+1 → INSERT → relectura; todo con tx', async () => {
    const [compania, lock, liq, ctx, causal, padre, perfil, max, releida] = armarRegistrar() as [Espia, Espia, Espia, Espia, Espia, Espia, Espia, Espia, Espia];
    const insert = armarInsert();

    const r = await registrar(TRAMITE, INICIAL, 5);
    expect(r).toMatchObject({ idFlit: 'FLIT-0001', replica: false });
    expect(r.viaje).toMatchObject({
      numero: 2, modo: 'inicial', valor: 45000, tarifaVigente: 45000, registradoPorNombre: 'Ana Pérez',
      motivoId: CAUSAL, motivoNombre: 'Devolución', gestor: 'proveedor', proveedorId: PROVEEDOR, proveedorNombre: 'Mensajería Demo', transportadora: null,
    });
    expect(Object.keys(r.viaje).sort()).toEqual(CLAVES_DTO);

    // El orden de los bloqueos (ADR-0065 «Concurrencia»): la compañía del trámite, compartida, y después el trámite.
    expect([compania.tabla, compania.for]).toEqual(['clients', 'share']);
    expect(renderizar(compania.where!)).toEqual({
      sql: '"clients"."id" = (SELECT "flito_tramites"."compania_id" FROM "flito_tramites" WHERE "flito_tramites"."id" = $1)', params: [TRAMITE],
    });
    expect([lock.tabla, lock.for]).toEqual(['flito_tramites', 'update']);
    expect(renderizar(lock.where!)).toEqual({ sql: '"flito_tramites"."id" = $1', params: [TRAMITE] });
    expect(renderizar(liq.where!).sql).toBe('"flito_liquidaciones"."tramite_id" = $1');
    expect(ctx.joins.map((j) => j.tabla)).toEqual(['clients', 'flito_excepciones_autogestion']);
    // R5: la causal, activa, de viaje adicional y sin `clave`; compartida hasta el commit.
    expect([causal.tabla, causal.for]).toEqual(['flito_logistica_motivos_llegada', 'share']);
    const M = '"flito_logistica_motivos_llegada"';
    expect(renderizar(causal.where!)).toEqual({
      sql: `(${M}."id" = $1 and (${M}."activo" = $2 and ${M}."usa_en_viaje_adicional" = $3 and ${M}."clave" is null))`, params: [CAUSAL, true, true],
    });
    // R7: el proveedor y su perfil de logística.
    expect([padre.tabla, padre.for, perfil.tabla, perfil.for]).toEqual(['flito_proveedores', 'share', 'flito_proveedores_logistica', 'share']);
    expect(renderizar(padre.where!).params).toEqual([PROVEEDOR]);
    // MAX(numero) del trámite, +1, con 1 de piso (el incluido).
    expect(renderizar(max.where!)).toEqual({ sql: `${V}."tramite_id" = $1`, params: [TRAMITE] });
    expect(renderizar((txSelect.mock.calls[7]![0] as { siguiente: SQL }).siguiente).sql).toBe(`COALESCE(MAX(${V}."numero"), 1) + 1`);
    expect(tarifaDeMock).toHaveBeenCalledWith(12, 'logistica', null, null);
    expect(insert.viaje.values).toEqual({
      tramiteId: TRAMITE, numero: 2, modo: 'inicial', valor: '45000.00', tarifaVigente: '45000.00',
      motivoId: CAUSAL, motivoDetalle: null, gestor: 'proveedor', proveedorLogisticaId: PROVEEDOR, transportadora: null, registradoPorId: 5,
    });
    expect(renderizar(releida.where!)).toEqual({ sql: `${V}."id" = $1`, params: [VIAJE] });
    // AC7: ninguna lectura por fuera de la transacción. Sin clave, no se guarda ninguna respuesta.
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(selectMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(txSelect).toHaveBeenCalledTimes(9);
    expect(txInsert).toHaveBeenCalledTimes(1);
  });

  it('R8: de un tercero → guarda la transportadora y ningún proveedor; tampoco lo busca', async () => {
    const lecturas = armarRegistrar({ gestor: 'tercero' });
    const insert = armarInsert();
    await registrar(TRAMITE, DE_TERCERO, 5);
    expect(insert.viaje.values).toMatchObject({ gestor: 'tercero', proveedorLogisticaId: null, transportadora: 'Envíos del Sur' });
    expect(lecturas.map((l) => l.tabla)).not.toContain('flito_proveedores');
  });

  it('la numeración es MAX+1 persistido: con hueco (2 y 4) el siguiente es 5, nunca rellena', async () => {
    armarRegistrar({ max: 5, fila: viajeB3({ numero: 5 }) });
    const insert = armarInsert();
    expect((await registrar(TRAMITE, INICIAL, 5)).viaje.numero).toBe(5);
    expect((insert.viaje.values as { numero: number }).numero).toBe(5);
  });

  it.each([
    ['62000.5 con detalle', 62000.5, '62000.50'],
    ['el centavo', 0.01, '0.01'],
    ['valor 1e9', 1e9, '1000000000.00'],
  ])('manual %s → INSERT con ese valor y tarifaVigente 45000 como referencia (AC3)', async (_n, valor, numeric) => {
    armarRegistrar({ fila: viajeB3({ modo: 'manual', valor: numeric, motivoDetalle: 'Portería cerrada' }) });
    const insert = armarInsert();
    const r = await registrar(TRAMITE, { ...INICIAL, modo: 'manual', valor, motivoDetalle: 'Portería cerrada' }, 5);
    expect(insert.viaje.values).toMatchObject({ modo: 'manual', valor: numeric, tarifaVigente: '45000.00', motivoDetalle: 'Portería cerrada' });
    expect(r.viaje).toMatchObject({ modo: 'manual', valor, tarifaVigente: 45000 });
  });

  it.each([['sin tarifa configurada', SIN_TARIFA, null], ['con la tarifa en cero', { valor: 0, origen: 'generica' as const }, '0.00']])(
    'manual %s → registra igual: el valor es el digitado (AC9)', async (_n, tarifa, vigente) => {
      tarifaDeMock.mockResolvedValue(tarifa);
      armarRegistrar({ fila: viajeB3({ modo: 'manual', valor: '30000.00', tarifaVigente: vigente }) });
      const insert = armarInsert();
      await registrar(TRAMITE, { ...INICIAL, modo: 'manual', valor: 30000 }, 5);
      expect(insert.viaje.values).toMatchObject({ modo: 'manual', valor: '30000.00', tarifaVigente: vigente });
    });

  it.each([
    ['R3 sin tarifa', SIN_TARIFA, 'TARIFA_LOGISTICA_NO_CONFIGURADA'],
    ['R4 con la tarifa en cero', { valor: 0, origen: 'generica' as const }, 'TARIFA_EN_CERO'],
  ])('inicial %s → 422 %s y NO inserta', async (_n, tarifa, codigo) => {
    tarifaDeMock.mockResolvedValue(tarifa);
    armarRegistrar();
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(codigoDe(e)).toEqual([422, codigo]);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('trámite liquidado → TramiteLiquidadoViajeError (409) leída con tx, sin causal, tarifa ni INSERT (AC7)', async () => {
    armarRegistrar({ liquidacion: [{ id: 'liq-1' }] });
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TramiteLiquidadoViajeError);
    expect(e).toMatchObject({ status: 409, codigo: 'TRAMITE_LIQUIDADO', message: 'Reversa la liquidación para cambiar los viajes' });
    expect(txSelect).toHaveBeenCalledTimes(3);
    expect(selectMock).not.toHaveBeenCalled();
    expect(tarifaDeMock).not.toHaveBeenCalled();
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('compañía que autogestiona sin excepción → LogisticaAutogestionadaError (409), sin INSERT (AC8)', async () => {
    armarRegistrar({ ctx: CTX_AUTOGESTIONA });
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LogisticaAutogestionadaError);
    expect(e).toMatchObject({ status: 409, codigo: 'LOGISTICA_AUTOGESTIONADA' });
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('autogestiona CON excepción viva → registra (mutante: quitar la excepción del predicado)', async () => {
    armarRegistrar({ ctx: CTX_CON_EXCEPCION });
    armarInsert();
    expect((await registrar(TRAMITE, INICIAL, 5)).viaje.numero).toBe(2);
  });

  it('R5: la causal no se puede usar → 422 CAUSAL_NO_DISPONIBLE, sin mirar el proveedor ni insertar', async () => {
    armarRegistrar({ causal: [] });
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toMatchObject({ status: 422, codigo: 'CAUSAL_NO_DISPONIBLE', message: 'La causal no está disponible. Elija otra' });
    expect(txSelect).toHaveBeenCalledTimes(5);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it('R6: una causal que pide texto, sin él → 400 CAUSAL_REQUERIDA; con él se registra', async () => {
    armarRegistrar({ causal: [{ exigeDetalle: true }] });
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toMatchObject({ status: 400, codigo: 'CAUSAL_REQUERIDA', message: 'Escriba la causal' });
    expect(txInsert).not.toHaveBeenCalled();
    txSelect.mockReset();
    armarRegistrar({ causal: [{ exigeDetalle: true }] });
    const insert = armarInsert();
    await registrar(TRAMITE, { ...INICIAL, motivoDetalle: 'Segunda vuelta por sellos' }, 5);
    expect(insert.viaje.values).toMatchObject({ motivoDetalle: 'Segunda vuelta por sellos' });
  });

  it.each([
    ['no existe', { padre: [] }],
    ['no presta logística', { perfil: [] }],
    ['está inactivo', { padre: [{ nombre: 'Mensajería Demo', activo: false }] }],
  ])('R7: el proveedor elegido %s → 422 PROVEEDOR_NO_DISPONIBLE, sin INSERT', async (_n, o) => {
    armarRegistrar(o);
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toMatchObject({ status: 422, codigo: 'PROVEEDOR_NO_DISPONIBLE', message: 'El proveedor de logística no está disponible. Elija otro' });
    expect(txInsert).not.toHaveBeenCalled();
  });

  describe('R17: el proveedor de la compañía', () => {
    const DE_LA_COMPANIA = { modo: 'manual', valor: 10, motivoId: CAUSAL, gestor: 'proveedor_de_la_compania' } as const;

    it('toma el de la compañía bloqueada y lo guarda como proveedor', async () => {
      armarRegistrar({ compania: [{ id: 12, proveedorId: PROVEEDOR_2 }] });
      const insert = armarInsert();
      await registrar(TRAMITE, DE_LA_COMPANIA, 5);
      expect(insert.viaje.values).toMatchObject({ gestor: 'proveedor', proveedorLogisticaId: PROVEEDOR_2, transportadora: null });
    });

    it.each([
      ['no tiene', { compania: [{ id: 12, proveedorId: null }] }],
      ['tiene uno inactivo', { padre: [{ nombre: 'X', activo: false }] }],
    ])('la compañía %s → SIN_PROVEEDOR, sin INSERT', async (_n, o) => {
      armarRegistrar(o);
      const e = await registrar(TRAMITE, DE_LA_COMPANIA, 5).catch((x: unknown) => x);
      expect(codigoDe(e)).toEqual([422, 'SIN_PROVEEDOR']);
      expect(txInsert).not.toHaveBeenCalled();
    });

    it('FLIT cambió la compañía entre los dos bloqueos → bloquea la de ahora, vuelve a mirar quién gestiona y usa SU proveedor', async () => {
      const deAhora = espiaVacio();
      const fila = (filas: unknown[], e: Espia = espiaVacio()) => txSelect.mockReturnValueOnce(espiando(filas, e));
      fila([{ id: 11, proveedorId: PROVEEDOR }]); fila([FILA_TRAMITE]); fila([]); fila([CTX_GESTIONA]);
      fila([{ id: 12, proveedorId: PROVEEDOR_2 }], deAhora); fila([]); fila([CTX_GESTIONA]);
      fila([{ exigeDetalle: false }]); fila([{ nombre: 'Otra', activo: true }]); fila([{ id: PROVEEDOR_2 }]); fila([{ siguiente: 2 }]); fila([viajeB3()]);
      const insert = armarInsert();
      await registrar(TRAMITE, DE_LA_COMPANIA, 5);
      expect([deAhora.tabla, deAhora.for, renderizar(deAhora.where!).params]).toEqual(['clients', 'share', [12]]);
      expect(insert.viaje.values).toMatchObject({ proveedorLogisticaId: PROVEEDOR_2 });
    });
  });

  describe('R11: la clave de idempotencia', () => {
    const CLAVE = `viaje:5:${TRAMITE}:k1`;

    it('la primera vez se mira con el trámite ya bloqueado y guarda el viaje en la misma transacción', async () => {
      const lecturas = armarRegistrar({ clave: true });
      const insert = armarInsert();
      const r = await registrar(TRAMITE, INICIAL, 5, CLAVE);
      expect(r.replica).toBe(false);
      expect(lecturas.slice(0, 3).map((l) => l.tabla)).toEqual(['clients', 'flito_tramites', 'flito_logistica_idempotencia']);
      expect(renderizar(lecturas[2]!.where!).params).toEqual([CLAVE]);
      expect(insert.clave.values).toEqual({ idempotencyKey: CLAVE, status: 201, response: r.viaje });
      expect(insertMock).not.toHaveBeenCalled();
    });

    it('repetida → el mismo viaje, sin crear otro, aunque el trámite ya esté liquidado', async () => {
      const guardado = aDto(viajeB3());
      armarRegistrar({ clave: true, previa: [{ status: 201, response: guardado }], liquidacion: [{ id: 'liq-1' }] });
      expect(await registrar(TRAMITE, INICIAL, 5, CLAVE)).toEqual({ viaje: guardado, idFlit: 'FLIT-0001', replica: true });
      expect(txSelect).toHaveBeenCalledTimes(3);
      expect(txInsert).not.toHaveBeenCalled();
    });
  });

  it('trámite inexistente → TramiteNoEncontradoError desde el bloqueo, sin más lecturas', async () => {
    txSelect.mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    await expect(registrar(TRAMITE, INICIAL, 5)).rejects.toBeInstanceOf(TramiteNoEncontradoError);
    expect(txSelect).toHaveBeenCalledTimes(2);
  });

  it('un 23505 del UNIQUE (tramite_id, numero) se RELANZA tal cual: no es un ViajeLogisticaError (AC4)', async () => {
    armarRegistrar();
    const choque = Object.assign(new Error('duplicate key'), { code: '23505' });
    txInsert.mockReturnValueOnce(chainReject(choque));
    const e = await registrar(TRAMITE, INICIAL, 5).catch((x: unknown) => x);
    expect(e).toBe(choque);
    expect(e).not.toBeInstanceOf(ViajeLogisticaError);
  });

  it('sin actor (usuarioId null) graba registradoPorId null', async () => {
    armarRegistrar({ fila: viajeB3({ registradoPorId: null, registradoPorNombre: null }) });
    const insert = armarInsert();
    const r = await registrar(TRAMITE, INICIAL, null);
    expect(insert.viaje.values).toMatchObject({ registradoPorId: null });
    expect(r.viaje.registradoPorNombre).toBeNull();
  });
});

describe('quitar — DELETE físico por (id, tramite_id) bajo el bloqueo, sin renumerar (AC4, AC6, AC7)', () => {
  it('devuelve numero/modo/valor/idFlit para la auditoría; WHERE lleva id Y tramite_id; cero UPDATE', async () => {
    const lock = espiaVacio();
    txSelect.mockReturnValueOnce(espiando([FILA_TRAMITE], lock)).mockReturnValueOnce(chain([]));
    const espia = espiaVacio();
    txDelete.mockReturnValueOnce(espiando([{ numero: 3, modo: 'manual', valor: '62000.00' }], espia));
    const r = await quitar(TRAMITE, VIAJE);
    expect(r).toEqual({ numero: 3, modo: 'manual', valor: 62000, idFlit: 'FLIT-0001' });
    expect(lock.for).toBe('update');
    expect(renderizar(espia.where!)).toEqual({ sql: `(${V}."id" = $1 and ${V}."tramite_id" = $2)`, params: [VIAJE, TRAMITE] });
    expect(updateMock).not.toHaveBeenCalled();
    expect(txInsert).not.toHaveBeenCalled();
    expect(selectMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('cero filas (inexistente o de otro trámite) → ViajeNoEncontradoError (404 VIAJE_NO_ENCONTRADO)', async () => {
    txSelect.mockReturnValueOnce(chain([FILA_TRAMITE])).mockReturnValueOnce(chain([]));
    txDelete.mockReturnValueOnce(chain([]));
    const e = await quitar(TRAMITE, VIAJE).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ViajeNoEncontradoError);
    expect(e).toMatchObject({ status: 404, codigo: 'VIAJE_NO_ENCONTRADO' });
  });

  it('trámite liquidado → 409 sin DELETE (AC7)', async () => {
    txSelect.mockReturnValueOnce(chain([FILA_TRAMITE])).mockReturnValueOnce(chain([{ id: 'liq-1' }]));
    await expect(quitar(TRAMITE, VIAJE)).rejects.toBeInstanceOf(TramiteLiquidadoViajeError);
    expect(txDelete).not.toHaveBeenCalled();
  });

  it('trámite inexistente → TramiteNoEncontradoError', async () => {
    txSelect.mockReturnValueOnce(chain([]));
    await expect(quitar(TRAMITE, VIAJE)).rejects.toBeInstanceOf(TramiteNoEncontradoError);
  });
});
