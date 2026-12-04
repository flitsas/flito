// Épica #14821 (ADR-0054) — resolución de vínculos de la jerarquía de compañías: función PURA `calcularVinculos` (los siete
// estados de `estado_vinculo`) y la etiqueta «Padre / Hijo» (RN-JER-7). Sin BD: la lectura con base en memoria vive en
// `flito-sync.flit2-lectura.test.ts` (bloque «Épica #14821»).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  loggerFor: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const { calcularVinculos } = await import('../../src/modules/flito-sync/flit2-jerarquia.js');
const { etiquetaBase, etiquetaHijo, hayHomonimo, nombreComparable } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.etiqueta.js');
type Fila = Parameters<typeof calcularVinculos>[0][number];

const T = (n: number): string => `0189a0b1-c2d3-7e4f-a5b6-${String(n).padStart(12, '0')}`;
const AHORA = new Date('2026-10-05T00:00:00Z');

function fila(n: number, over: Partial<Fila> = {}): Fila {
  return {
    tenantId: T(n), nit: `9000000${n}`, nombre: `T${n}`, tipo: null, parentTenantId: null, parentNit: null, jerarquiaInformada: true,
    clienteId: null, padreClienteId: null, estadoVinculo: 'sin_informar', observadoEn: AHORA, actualizadoEn: AHORA, ...over,
  };
}
const cli = (id: number, n: number, sucursal = 0) => ({ id, document: `9000000${n}`, sucursal });
const estados = (filas: Fila[], clientes: ReturnType<typeof cli>[]) =>
  Object.fromEntries(calcularVinculos(filas, clientes).map((c) => [c.tenantId, c]));

describe('calcularVinculos · los siete estados', () => {
  it('sin_informar: el feed nunca dijo nada de este tenant (un stub sin referencias)', () => {
    expect(calcularVinculos([fila(1, { jerarquiaInformada: false })], [])).toEqual([]); // ya estaba en sin_informar
    const r = estados([fila(1, { jerarquiaInformada: false, estadoVinculo: 'sin_padre' })], []);
    expect(r[T(1)]).toMatchObject({ estado: 'sin_informar', clienteId: null, padreClienteId: null });
  });

  it('sin_padre: informado sin padre; con cliente lo toma por NIT', () => {
    const r = estados([fila(1)], [cli(10, 1)]);
    expect(r[T(1)]).toMatchObject({ estado: 'sin_padre', clienteId: 10, padreClienteId: null });
  });

  it('vinculado: hijo con cliente y padre con cliente', () => {
    const r = estados([fila(1), fila(2, { parentTenantId: T(1), parentNit: '90000001' })], [cli(10, 1), cli(20, 2)]);
    expect(r[T(2)]).toMatchObject({ estado: 'vinculado', clienteId: 20, padreClienteId: 10 });
    expect(r[T(1)]).toMatchObject({ estado: 'sin_padre', clienteId: 10 });
  });

  it('hijo_sin_cliente: tenant con padre pero sin cliente con su NIT', () => {
    const r = estados([fila(1), fila(2, { parentTenantId: T(1) })], [cli(10, 1)]);
    expect(r[T(2)]).toMatchObject({ estado: 'hijo_sin_cliente', clienteId: null, padreClienteId: null });
  });

  it('padre_sin_cliente: el padre referenciado sin cliente (pendiente) y su hijo con cliente (esperando)', () => {
    const r = estados([fila(1, { jerarquiaInformada: false, nombre: null }), fila(2, { parentTenantId: T(1) })], [cli(20, 2)]);
    expect(r[T(1)]).toMatchObject({ estado: 'padre_sin_cliente', clienteId: null });
    expect(r[T(2)]).toMatchObject({ estado: 'padre_sin_cliente', clienteId: 20, padreClienteId: null });
  });

  it('padre sin NIT (stub con `parentNit` null) también es padre_sin_cliente', () => {
    const r = estados([fila(1, { nit: null, jerarquiaInformada: false }), fila(2, { parentTenantId: T(1) })], [cli(20, 2)]);
    expect(r[T(1)]).toMatchObject({ estado: 'padre_sin_cliente', clienteId: null });
  });

  it('profundidad_invalida (RN-JER-2): hijo → padre → abuelo deja los dos extremos sin vínculo de padre, con su cliente', () => {
    const r = estados([
      fila(1), fila(2, { parentTenantId: T(1) }), fila(3, { parentTenantId: T(2) }),
    ], [cli(10, 1), cli(20, 2), cli(30, 3)]);
    expect(r[T(3)]).toMatchObject({ estado: 'profundidad_invalida', padreClienteId: null, clienteId: 30 });
    expect(r[T(2)]).toMatchObject({ estado: 'profundidad_invalida', padreClienteId: null, clienteId: 20 });
    expect(r[T(1)]).toMatchObject({ estado: 'sin_padre', clienteId: 10 }); // el abuelo no es un extremo inválido
  });

  it('nit_duplicado: dos tenants al mismo NIT → se queda el que ya tenía el cliente; el otro, sin cliente', () => {
    const a = fila(1, { nit: '900111' }); const b = fila(2, { nit: '900111', clienteId: 10, estadoVinculo: 'sin_padre' });
    const r = calcularVinculos([a, b], [{ id: 10, document: '900111', sucursal: 0 }]);
    const por = Object.fromEntries(r.map((c) => [c.tenantId, c]));
    expect(por[T(1)]).toMatchObject({ estado: 'nit_duplicado', clienteId: null, padreClienteId: null });
    expect(por[T(2)]).toBeUndefined(); // ya estaba bien: no cambia
  });

  it('nit_duplicado sin dueño previo: gana el de menor tenantId, determinista', () => {
    const r = calcularVinculos([fila(2, { nit: '900111' }), fila(1, { nit: '900111' })], [{ id: 10, document: '900111', sucursal: 0 }]);
    const por = Object.fromEntries(r.map((c) => [c.tenantId, c]));
    expect(por[T(1)]).toMatchObject({ estado: 'sin_padre', clienteId: 10 });
    expect(por[T(2)]).toMatchObject({ estado: 'nit_duplicado', clienteId: null });
  });
});

describe('calcularVinculos · reglas del cruce', () => {
  it('varias sucursales del mismo NIT: gana `branch_office, id` (determinista, no el orden de llegada)', () => {
    const doc = '9000000' + '1';
    const r = calcularVinculos([fila(1)], [{ id: 12, document: doc, sucursal: 2 }, { id: 11, document: doc, sucursal: 1 }, { id: 13, document: doc, sucursal: 1 }]);
    expect(r[0]).toMatchObject({ clienteId: 11 });
  });

  it('cliente eliminado: no está entre los vigentes, así que el hijo vuelve a hijo_sin_cliente y el vínculo se suelta', () => {
    const vinculado = [fila(1, { clienteId: 10 }), fila(2, { parentTenantId: T(1), clienteId: 20, padreClienteId: 10, estadoVinculo: 'vinculado' })];
    const r = estados(vinculado, [cli(20, 2)]); // el padre (10) ya no es vigente
    expect(r[T(2)]).toMatchObject({ estado: 'padre_sin_cliente', clienteId: 20, padreClienteId: null });
    expect(r[T(1)]).toMatchObject({ clienteId: null, estado: 'padre_sin_cliente', mueveCliente: true });
  });

  it('cambio de NIT del padre: el stub trae el NIT nuevo y deja de cruzar con el cliente viejo', () => {
    const antes = [fila(1, { nit: '9000000X', jerarquiaInformada: false, clienteId: 10 }), fila(2, { parentTenantId: T(1), clienteId: 20, padreClienteId: 10, estadoVinculo: 'vinculado' })];
    const r = estados(antes, [cli(20, 2)]); // ningún cliente vigente con el NIT nuevo del padre
    expect(r[T(2)]).toMatchObject({ estado: 'padre_sin_cliente', padreClienteId: null });
  });

  it('cambio de padre: el vínculo sigue al padre nuevo', () => {
    const f = [fila(1), fila(3), fila(2, { parentTenantId: T(3), clienteId: 20, padreClienteId: 10, estadoVinculo: 'vinculado' })];
    const r = estados(f, [cli(10, 1), cli(30, 3), cli(20, 2)]);
    expect(r[T(2)]).toMatchObject({ padreClienteId: 30, estado: 'vinculado', mueveCliente: false });
  });

  it('desvincular: sin `parent_tenant_id` el hijo queda sin_padre y pierde el padre_cliente_id', () => {
    const r = estados([fila(2, { clienteId: 20, padreClienteId: 10, estadoVinculo: 'vinculado' })], [cli(20, 2)]);
    expect(r[T(2)]).toMatchObject({ estado: 'sin_padre', padreClienteId: null, clienteId: 20 });
  });

  it('padre por respaldo de NIT cuando su fila no está (parent_nit)', () => {
    const r = calcularVinculos([fila(2, { parentTenantId: T(9), parentNit: '90000001', nit: '90000002' }), fila(1)], [cli(10, 1), cli(20, 2)]);
    expect(r.find((c) => c.tenantId === T(2))).toMatchObject({ estado: 'vinculado', padreClienteId: 10 });
  });

  it('idempotente: aplicar los cambios y recalcular no devuelve nada', () => {
    const filas = [fila(1), fila(2, { parentTenantId: T(1) }), fila(3, { parentTenantId: T(1) })];
    const clientes = [cli(10, 1), cli(20, 2)];
    const cambios = calcularVinculos(filas, clientes);
    const aplicadas = filas.map((f) => {
      const c = cambios.find((x) => x.tenantId === f.tenantId);
      return c ? { ...f, clienteId: c.clienteId, padreClienteId: c.padreClienteId, estadoVinculo: c.estado } : f;
    });
    expect(cambios.length).toBeGreaterThan(0);
    expect(calcularVinculos(aplicadas, clientes)).toEqual([]);
  });

  it('dos concesiones nunca se mezclan: cada hijo apunta al cliente de SU padre', () => {
    const filas = [fila(1), fila(2), fila(3, { parentTenantId: T(1) }), fila(4, { parentTenantId: T(2) })];
    const r = estados(filas, [cli(10, 1), cli(20, 2), cli(30, 3), cli(40, 4)]);
    expect(r[T(3)]).toMatchObject({ padreClienteId: 10 });
    expect(r[T(4)]).toMatchObject({ padreClienteId: 20 });
  });

  it('un tenant sin NIT no cruza con nadie', () => {
    const r = calcularVinculos([fila(1, { nit: null })], [cli(10, 1)]);
    expect(r[0]).toMatchObject({ estado: 'sin_padre', clienteId: null });
  });
});

describe('etiqueta «Padre / Hijo» (RN-JER-7)', () => {
  const par = (clienteId: number, padreNombre: string, hijoNombre: string) => ({ clienteId, padreNombre, hijoNombre });

  it('base: «<padre> / <hijo>» sin espacios sobrantes', () => {
    expect(etiquetaBase('  CONCESION SA ', ' RENTING  SAS ')).toBe('CONCESION SA / RENTING  SAS');
    expect(nombreComparable('  Renting   S.A. ')).toBe('renting s.a.');
  });

  it('sin homónimo: solo la base', () => {
    expect(etiquetaHijo(par(1, 'A', 'B'), '900', false)).toBe('A / B');
  });

  it('homónimos (mismo nombre de padre y de hijo, sin distinguir mayúsculas ni espacios): se añade el NIT', () => {
    const a = par(1, 'CONCESION SA', 'RENTING SAS'); const b = par(2, 'concesion  sa', 'Renting SAS');
    expect(hayHomonimo(a, [a, b])).toBe(true);
    expect(etiquetaHijo(a, '901000001', true)).toBe('CONCESION SA / RENTING SAS (NIT 901000001)');
  });

  it('un hijo con el mismo nombre pero de OTRO padre no es homónimo', () => {
    const a = par(1, 'CONCESION A', 'RENTING SAS'); const b = par(2, 'CONCESION B', 'RENTING SAS');
    expect(hayHomonimo(a, [a, b])).toBe(false);
  });

  it('el propio cliente no cuenta como su homónimo', () => {
    const a = par(1, 'A', 'B');
    expect(hayHomonimo(a, [a])).toBe(false);
  });

  it('homónimo con NIT no mostrable (persona natural): desempata por el id opaco del cliente', () => {
    expect(etiquetaHijo(par(7, 'A', 'B'), null, true)).toBe('A / B (cliente 7)');
  });
});
