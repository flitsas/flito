// Épica #14821 (ADR-0054) — `flito-jerarquia.service`: la ficha de concesión y los pendientes (solo lectura).
// Base simulada por COLA de resultados (cada `db.select()` consume el siguiente, en el orden en que el servicio consulta);
// el SQL real (joins, alias, NULLS LAST) se comprobó aparte contra la base local. Datos sintéticos.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const cola = vi.hoisted(() => ({ resultados: [] as unknown[][], consultas: 0 }));
vi.mock('../../src/db/client.js', () => {
  const select = () => {
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'limit', 'innerJoin', 'orderBy']) c[m] = () => c;
    c.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      cola.consultas += 1;
      return Promise.resolve(cola.resultados.shift() ?? []).then(ok, ko);
    };
    return c;
  };
  return { db: { select }, getPoolStats: vi.fn() };
});
vi.mock('../../src/shared/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  loggerFor: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const { obtenerFicha, ClienteNoEncontradoError } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.service.js');

const T = (n: number): string => `0189a0b1-c2d3-7e4f-a5b6-${String(n).padStart(12, '0')}`;
const cliente = (id: number, name: string, document: string | null, personType: string | null = 'Company') => ({ id, name, document, personType });
const espejo = (n: number, over: Record<string, unknown> = {}) => ({
  tenantId: T(n), nit: `90000000${n}`, nombre: `T${n}`, tipo: null, parentTenantId: null, parentNit: null,
  clienteId: null, padreClienteId: null, estadoVinculo: 'sin_padre', ...over,
});
const encolar = (...r: unknown[][]) => { cola.resultados = r; cola.consultas = 0; };

beforeEach(() => { cola.resultados = []; cola.consultas = 0; });

describe('obtenerFicha', () => {
  it('404: el cliente no existe o está eliminado (la consulta ya filtra los vigentes)', async () => {
    encolar([]);
    await expect(obtenerFicha(9)).rejects.toBeInstanceOf(ClienteNoEncontradoError);
  });

  it('independiente: sin fila en el espejo, listas vacías y el nombre como etiqueta', async () => {
    encolar([cliente(5, 'ACME SAS', '900123456')], []);
    expect(await obtenerFicha(5)).toEqual({
      posicion: 'independiente',
      compania: { clienteId: 5, nombre: 'ACME SAS', nit: '900123456', tipoFlit2: null, etiqueta: 'ACME SAS' },
      etiqueta: 'ACME SAS', padre: null, padrePendiente: null, hijos: [],
    });
  });

  it('persona natural: el NIT NO se proyecta (podría ser una cédula); tampoco si no hay dato de persona y FLIT 2 no lo conoce', async () => {
    encolar([cliente(5, 'PEDRO PEREZ', '1000000001', 'Person')], []);
    expect((await obtenerFicha(5)).compania.nit).toBeNull();
    encolar([cliente(5, 'SIN TIPO', '1000000002', null)], []);
    expect((await obtenerFicha(5)).compania.nit).toBeNull();
    encolar([cliente(5, 'SIN TIPO PERO TENANT', '900000005', null)], [espejo(5, { clienteId: 5 })]);
    expect((await obtenerFicha(5)).compania.nit).toBe('900000005');
  });

  it('hijo vinculado: etiqueta «Padre / Hijo», padre con su NIT y tipo crudo (el del padre solo si se conoce)', async () => {
    encolar(
      [cliente(20, 'RENTING SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'RENTING' })],
      [cliente(10, 'CONCESION SA', '900000001')],
      [espejo(1, { clienteId: 10, tipo: 'CONCESION' })],
      [{ clienteId: 20, padre: 'CONCESION SA', hijo: 'RENTING SAS' }],
    );
    const f = await obtenerFicha(20);
    expect(f).toMatchObject({
      posicion: 'hijo', etiqueta: 'CONCESION SA / RENTING SAS', padrePendiente: null, hijos: [],
      compania: { clienteId: 20, nombre: 'RENTING SAS', nit: '900000002', tipoFlit2: 'RENTING', etiqueta: 'CONCESION SA / RENTING SAS' },
      padre: { clienteId: 10, nombre: 'CONCESION SA', nit: '900000001', tipoFlit2: 'CONCESION', etiqueta: 'CONCESION SA' },
    });
  });

  it('hijo: tipo del padre desconocido → null (la ficha muestra «—»)', async () => {
    encolar(
      [cliente(20, 'H', '900000002')], [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado' })],
      [cliente(10, 'P', '900000001')], [espejo(1, { clienteId: 10, tipo: null })], [],
    );
    expect((await obtenerFicha(20)).padre!.tipoFlit2).toBeNull();
  });

  it('homónimos: si otro cliente vinculado comparte la etiqueta, se añade el NIT del hijo; sin NIT mostrable, el id', async () => {
    const pares = [
      { clienteId: 20, padre: 'CONCESION SA', hijo: 'RENTING SAS' },
      { clienteId: 21, padre: 'Concesion SA', hijo: 'renting sas' },
    ];
    const hijo = [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado' })];
    encolar([cliente(20, 'RENTING SAS', '900000002')], hijo, [cliente(10, 'CONCESION SA', '900000001')], [espejo(1, { clienteId: 10 })], pares);
    expect((await obtenerFicha(20)).etiqueta).toBe('CONCESION SA / RENTING SAS (NIT 900000002)');
    encolar([cliente(20, 'RENTING SAS', '1000000002', 'Person')], hijo, [cliente(10, 'CONCESION SA', '900000001')], [espejo(1, { clienteId: 10 })], pares);
    expect((await obtenerFicha(20)).etiqueta).toBe('CONCESION SA / RENTING SAS (cliente 20)');
  });

  it('hijo cuyo padre aún no existe como cliente: `padrePendiente` con lo que FLIT 2 informó (nulos si no lo dijo)', async () => {
    encolar(
      [cliente(20, 'H', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), parentNit: '900000001', estadoVinculo: 'padre_sin_cliente' })],
      [espejo(1, { nombre: null, nit: null, estadoVinculo: 'padre_sin_cliente' })],
    );
    const f = await obtenerFicha(20);
    expect(f).toMatchObject({ posicion: 'hijo', padre: null, etiqueta: 'H', padrePendiente: { nombre: null, nit: '900000001' } });
  });

  it('cabeza: sus hijos vinculados ordenados por nombre, tipo crudo; el hijo sin cliente no se lista; no mezcla hijos de otra concesión', async () => {
    encolar(
      [cliente(10, 'CONCESION SA', '900000001')],
      [espejo(1, { clienteId: 10, tipo: 'CONCESION' })],
      [
        espejo(3, { clienteId: 30, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'FLIT' }),
        espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'RENTING' }),
        espejo(4, { clienteId: null, parentTenantId: T(1), estadoVinculo: 'hijo_sin_cliente' }),
        espejo(5, { clienteId: 50, parentTenantId: T(1), padreClienteId: 99, estadoVinculo: 'vinculado' }), // de otra concesión: no entra
      ],
      [cliente(30, 'ZETA SAS', '900000003'), cliente(20, 'ALFA SAS', '900000002')],
      [],
    );
    const f = await obtenerFicha(10);
    expect(f.posicion).toBe('cabeza');
    expect(f.compania).toMatchObject({ tipoFlit2: 'CONCESION', etiqueta: 'CONCESION SA' });
    expect(f.hijos.map((h) => [h.clienteId, h.nombre, h.tipoFlit2, h.etiqueta])).toEqual([
      [20, 'ALFA SAS', 'RENTING', 'CONCESION SA / ALFA SAS'],
      [30, 'ZETA SAS', 'FLIT', 'CONCESION SA / ZETA SAS'],
    ]);
    expect(f).not.toHaveProperty('hijosPendientes');
    expect(f.padre).toBeNull();
  });

  it('hijos homónimos dentro de la misma cabeza se distinguen por NIT', async () => {
    encolar(
      [cliente(10, 'CONCESION SA', '900000001')], [espejo(1, { clienteId: 10 })],
      [
        espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado' }),
        espejo(3, { clienteId: 30, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado' }),
      ],
      [cliente(20, 'RENTING SAS', '900000002'), cliente(30, 'RENTING SAS', '900000003')],
      [{ clienteId: 20, padre: 'CONCESION SA', hijo: 'RENTING SAS' }, { clienteId: 30, padre: 'CONCESION SA', hijo: 'RENTING SAS' }],
    );
    expect((await obtenerFicha(10)).hijos.map((h) => h.etiqueta)).toEqual([
      'CONCESION SA / RENTING SAS (NIT 900000002)', 'CONCESION SA / RENTING SAS (NIT 900000003)',
    ]);
  });

  it('un padre sin hijos informados y de tipo no cabeza (o sin tipo) es «independiente»', async () => {
    encolar([cliente(10, 'P', '900000001')], [espejo(1, { clienteId: 10 })], []);
    expect((await obtenerFicha(10)).posicion).toBe('independiente');
  });

  it('cabeza de red «CONCESION» SIN hijos: rol `cabeza`, hijos []', async () => {
    encolar([cliente(10, 'RED SA', '900000001')], [espejo(1, { clienteId: 10, tipo: 'CONCESION' })], []);
    expect(await obtenerFicha(10)).toEqual({
      posicion: 'cabeza',
      compania: { clienteId: 10, nombre: 'RED SA', nit: '900000001', tipoFlit2: 'CONCESION', etiqueta: 'RED SA' },
      etiqueta: 'RED SA', padre: null, padrePendiente: null, hijos: [],
    });
  });

  it.each(['MARCA_BLANCA', ' marca_blanca '])('Marca Blanca «%s» SIN hijos NO es concesión: `independiente` (el tipo se proyecta crudo)', async (tipo) => {
    encolar([cliente(10, 'RED SA', '900000001')], [espejo(1, { clienteId: 10, tipo })], []);
    expect(await obtenerFicha(10)).toEqual({
      posicion: 'independiente',
      compania: { clienteId: 10, nombre: 'RED SA', nit: '900000001', tipoFlit2: tipo, etiqueta: 'RED SA' },
      etiqueta: 'RED SA', padre: null, padrePendiente: null, hijos: [],
    });
  });

  it('Marca Blanca CON hijos vinculados sigue `independiente` y no lista hijos', async () => {
    encolar(
      [cliente(10, 'MB SA', '900000001')], [espejo(1, { clienteId: 10, tipo: 'MARCA_BLANCA' })],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'CONCESIONARIO' })],
    );
    expect(await obtenerFicha(10)).toMatchObject({ posicion: 'independiente', hijos: [], padre: null, padrePendiente: null });
  });

  it('hija de Marca Blanca (padre vinculado) es `independiente`, no `hijo`', async () => {
    encolar(
      [cliente(20, 'HIJA SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'CONCESIONARIO' })],
      [cliente(10, 'MB SA', '900000001')], [espejo(1, { clienteId: 10, tipo: ' marca_blanca ' })],
    );
    expect(await obtenerFicha(20)).toMatchObject({ posicion: 'independiente', padre: null, padrePendiente: null, hijos: [], etiqueta: 'HIJA SAS' });
  });

  it('hija de Marca Blanca con padre aún sin cliente (padre_sin_cliente) es `independiente`, sin `padrePendiente`', async () => {
    encolar(
      [cliente(20, 'HIJA SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), parentNit: '900000001', estadoVinculo: 'padre_sin_cliente', tipo: 'CONCESIONARIO' })],
      [espejo(1, { nombre: 'MB SA', nit: '900000001', tipo: 'MARCA_BLANCA', estadoVinculo: 'padre_sin_cliente' })],
    );
    expect(await obtenerFicha(20)).toMatchObject({ posicion: 'independiente', padre: null, padrePendiente: null, hijos: [] });
  });

  it('hija de CONCESION con padre aún sin cliente sigue siendo `hijo` con `padrePendiente`', async () => {
    encolar(
      [cliente(20, 'HIJA SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), parentNit: '900000001', estadoVinculo: 'padre_sin_cliente', tipo: 'CONCESIONARIO' })],
      [espejo(1, { nombre: 'CONC SA', nit: '900000001', tipo: 'CONCESION', estadoVinculo: 'padre_sin_cliente' })],
    );
    expect(await obtenerFicha(20)).toMatchObject({ posicion: 'hijo', padrePendiente: { nombre: 'CONC SA', nit: '900000001' } });
  });

  it.each(['CONCESIONARIO', 'RENTING', 'FLIT', 'TIPO_NUEVO_DE_FLIT_2'])('«%s» sin padre ni hijos es `independiente` (un tipo desconocido no rompe nada)', async (tipo) => {
    encolar([cliente(10, 'X SAS', '900000001')], [espejo(1, { clienteId: 10, tipo })], []);
    const f = await obtenerFicha(10);
    expect(f).toMatchObject({ posicion: 'independiente', hijos: [], padre: null });
    expect(f.compania.tipoFlit2).toBe(tipo); // el tipo se sigue proyectando crudo
  });

  it('RENTING con padre es `hijo` (el rol sale del padre, no del tipo)', async () => {
    encolar(
      [cliente(20, 'R SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), padreClienteId: 10, estadoVinculo: 'vinculado', tipo: 'RENTING' })],
      [cliente(10, 'P SA', '900000001')], [espejo(1, { clienteId: 10, tipo: 'CONCESION' })], [],
    );
    expect(await obtenerFicha(20)).toMatchObject({ posicion: 'hijo', padre: { clienteId: 10 } });
  });

  it('un hijo cuyo tipo llega como cabeza (CONCESION con padre) sigue siendo `hijo`', async () => {
    encolar(
      [cliente(20, 'R SAS', '900000002')],
      [espejo(2, { clienteId: 20, parentTenantId: T(1), parentNit: '900000001', estadoVinculo: 'padre_sin_cliente', tipo: 'CONCESION' })],
      [espejo(1, { nombre: null, nit: null })],
    );
    expect((await obtenerFicha(20)).posicion).toBe('hijo');
  });

  it('una cabeza con hijos sigue siendo cabeza aunque su tipo llegue raro, nulo o de hijo', async () => {
    for (const tipo of [null, 'RENTING', 'TIPO_RARO']) {
      encolar(
        [cliente(10, 'P SA', '900000001')], [espejo(1, { clienteId: 10, tipo })],
        [espejo(4, { clienteId: null, parentTenantId: T(1), estadoVinculo: 'hijo_sin_cliente' })],
      );
      expect(await obtenerFicha(10)).toMatchObject({ posicion: 'cabeza', hijos: [] });
    }
  });

  it('profundidad_invalida / nit_duplicado: sin vínculo → independiente', async () => {
    for (const estado of ['profundidad_invalida', 'nit_duplicado']) {
      encolar([cliente(10, 'X', '900000001')], [espejo(1, { clienteId: 10, parentTenantId: T(9), estadoVinculo: estado })]);
      expect((await obtenerFicha(10)).posicion).toBe('independiente');
    }
  });

  it('el DTO solo proyecta id, nombre, NIT, tipo y etiqueta (nada de contacto del cliente)', async () => {
    encolar([{ ...cliente(5, 'ACME SAS', '900123456'), phone: '3100000000', email: 'x@ejemplo.test', address: 'CALLE 1' }], []);
    expect(JSON.stringify(await obtenerFicha(5))).not.toMatch(/3100000000|ejemplo\.test|CALLE 1/);
  });
});
