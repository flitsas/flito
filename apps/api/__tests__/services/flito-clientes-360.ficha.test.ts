// Épica #14911 (ADR-0061) — servicio de la ficha «Cliente 360» (`consultarFicha360`, `detalleFicha360`).
// Composición real del tablero (`consultarTableroCliente`, envuelto en un espía que llama al real) con el CÁLCULO de cada
// bloque sustituido (`calculosBloque`), como `flito-torre-cliente-publica.test.ts`. Se sustituyen: R1 (`repoClientes360`),
// la concesión (`companiasDeConcesion`), la existencia de datos (`repoTorreCliente`), los umbrales, `enTorre` y el detalle.
// Cubre: cabeza con hijas / hija sola / borrado → 404 / inactivo servido / `sin_datos` / delega en el motor con el
// alcance de la concesión / salud por severidad y `desconocida` con `alertas` en error / bloques ok|error independientes
// / «Quién radica» (`porGestor`) con nombres y «Sin gestor» / detalle con el motivo PII «Operaciones · Cliente 360».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertaTorreCliente } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const motor = vi.hoisted(() => ({ filas: [] as unknown[] }));
vi.mock('../../src/modules/flito-torre/flito-torre.metricas.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.metricas.service.js')>();
  return { ...real, enTorre: async (fn: (q: unknown) => Promise<unknown>) => fn(async () => motor.filas) };
});
vi.mock('../../src/modules/flito-torre/flito-torre.umbrales.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.umbrales.service.js')>();
  return {
    ...real,
    valoresUmbrales: vi.fn().mockResolvedValue({
      dias_borrador_abandonado: 5, dias_respuesta_ot: 2, dias_soat_por_vencer: 30, horas_soat_impuesto_sin_soporte: 24,
    }),
  };
});
const jer = vi.hoisted(() => ({ companiasDeConcesion: vi.fn() }));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>();
  return { ...real, companiasDeConcesion: jer.companiasDeConcesion };
});
const tablero = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js')>();
  tablero.consultar.mockImplementation(real.consultarTableroCliente);
  return { ...real, consultarTableroCliente: tablero.consultar };
});
const detalle = vi.hoisted(() => ({ consultar: vi.fn() }));
vi.mock('../../src/modules/flito-torre-cliente/flito-torre-cliente.detalle.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre-cliente/flito-torre-cliente.detalle.service.js')>();
  return { ...real, consultarDetalleCliente: detalle.consultar };
});

const { consultarFicha360, detalleFicha360, MOTIVO_PII_CLIENTE_360 } = await import('../../src/modules/flito-clientes-360/flito-clientes-360.ficha.service.js');
const { repoClientes360 } = await import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js');
const { ClienteNoEncontradoError, RangoClienteInvalidoError } = await import('../../src/modules/flito-clientes-360/flito-clientes-360.errors.js');
const { repoTorreCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js');
const { calculosBloque } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js');

const HOY = '2035-03-31';
type FilaCliente360 = import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js').FilaCliente360;
const FILAS: Record<number, FilaCliente360> = {
  50: { id: 50, nombre: 'Cabeza', activo: true, cabezaId: null, cabezaNombre: null },
  51: { id: 51, nombre: 'Hija Uno', activo: true, cabezaId: 50, cabezaNombre: 'Cabeza' },
  42: { id: 42, nombre: 'Inactivo', activo: false, cabezaId: null, cabezaNombre: null },
};
const CONCESIONES: Record<number, { esCabeza: boolean; companias: { id: number; nombre: string }[] }> = {
  50: { esCabeza: true, companias: [{ id: 50, nombre: 'Cabeza' }, { id: 51, nombre: 'Hija Uno' }, { id: 52, nombre: 'Hija Dos' }] },
  51: { esCabeza: false, companias: [{ id: 51, nombre: 'Hija Uno' }] },
  42: { esCabeza: false, companias: [{ id: 42, nombre: 'Inactivo' }] },
};

const NOMBRES_BLOQUE = (Object.keys(calculosBloque) as (keyof typeof calculosBloque)[]);
const alerta = (clave: AlertaTorreCliente['clave'], severidad: AlertaTorreCliente['severidad']) => ({ clave, severidad } as AlertaTorreCliente);

beforeEach(() => {
  vi.restoreAllMocks();
  motor.filas = [];
  vi.spyOn(repoClientes360, 'filas').mockImplementation(async (id?: number) => (id != null && FILAS[id] ? [FILAS[id]] : []));
  jer.companiasDeConcesion.mockReset();
  jer.companiasDeConcesion.mockImplementation(async (id: number) => CONCESIONES[id] ?? { esCabeza: false, companias: [] });
  tablero.consultar.mockClear();
  detalle.consultar.mockReset();
  vi.spyOn(repoTorreCliente, 'tieneDatos').mockResolvedValue(true);
  for (const n of NOMBRES_BLOQUE) vi.spyOn(calculosBloque, n).mockResolvedValue({ bloque: n } as never);
  vi.spyOn(calculosBloque, 'alertas').mockResolvedValue([alerta('retenido', 'ok')]);
});

describe('consultarFicha360 — cliente y alcance por concesión', () => {
  it('cabeza con hijas: delega en `consultarTableroCliente` con la concesión entera y la devuelve en `cliente`', async () => {
    const r = await consultarFicha360(50, {}, HOY);
    expect(tablero.consultar).toHaveBeenCalledTimes(1);
    const arg = tablero.consultar.mock.calls[0]![0];
    expect(arg).toMatchObject({ nombre: 'Cabeza', hoy: HOY, rango: { desde: '2035-03-01', hasta: HOY } });
    expect(arg.alc).toEqual({ clienteId: 50, esCabeza: true, companias: CONCESIONES[50]!.companias });
    expect(r.estado).toBe('activa');
    expect(r.cliente).toEqual({
      id: 50, nombre: 'Cabeza', activo: true, esCabeza: true, padre: null, companias: CONCESIONES[50]!.companias,
    });
  });

  it('hija: se ve sola y lleva a su cabeza en `padre`', async () => {
    const r = await consultarFicha360(51, { desde: '2035-03-10', hasta: '2035-03-20' }, HOY);
    expect(tablero.consultar.mock.calls[0]![0].alc.companias).toEqual([{ id: 51, nombre: 'Hija Uno' }]);
    expect(r.cliente).toMatchObject({ esCabeza: false, padre: { id: 50, nombre: 'Cabeza' }, companias: [{ id: 51, nombre: 'Hija Uno' }] });
    expect(r.rango).toEqual({ desde: '2035-03-10', hasta: '2035-03-20' });
  });

  it('no existe o está borrado → ClienteNoEncontradoError, sin tocar el motor', async () => {
    await expect(consultarFicha360(999, {}, HOY)).rejects.toBeInstanceOf(ClienteNoEncontradoError);
    expect(tablero.consultar).not.toHaveBeenCalled();
  });

  it('cliente inactivo: se sirve con `activo: false` (la página pinta el aviso)', async () => {
    const r = await consultarFicha360(42, {}, HOY);
    expect(r.estado).toBe('activa');
    expect(r.cliente.activo).toBe(false);
  });

  it('RN-10: sin ningún dato → `sin_datos`, sin bloques ni salud', async () => {
    vi.spyOn(repoTorreCliente, 'tieneDatos').mockResolvedValue(false);
    const r = await consultarFicha360(50, {}, HOY);
    expect(r).toEqual({ estado: 'sin_datos', cliente: expect.objectContaining({ id: 50 }), rango: { desde: '2035-03-01', hasta: HOY }, hoy: HOY });
  });

  it('desde > hasta → RangoClienteInvalidoError ANTES de leer la base', async () => {
    await expect(consultarFicha360(50, { desde: '2035-03-20', hasta: '2035-03-10' }, HOY)).rejects.toBeInstanceOf(RangoClienteInvalidoError);
    expect(repoClientes360.filas).not.toHaveBeenCalled();
  });
});

describe('consultarFicha360 — salud y sobres de los bloques', () => {
  it.each([
    ['rojo', [alerta('retenido', 'atencion'), alerta('soat_por_vencer', 'critico')]],
    ['naranja', [alerta('retenido', 'atencion'), alerta('soat_por_vencer', 'ok')]],
    ['verde', [alerta('retenido', 'ok'), alerta('soat_por_vencer', 'ok')]],
  ] as const)('salud %s por la peor severidad de las alertas', async (salud, alertas) => {
    vi.spyOn(calculosBloque, 'alertas').mockResolvedValue([...alertas]);
    const r = await consultarFicha360(50, {}, HOY);
    if (r.estado !== 'activa') throw new Error('esperaba activa');
    expect(r.salud).toBe(salud);
  });

  it('bloque `alertas` en error → salud `desconocida`; los demás bloques siguen `ok`', async () => {
    vi.spyOn(calculosBloque, 'alertas').mockRejectedValue(new Error('boom'));
    const r = await consultarFicha360(50, {}, HOY);
    if (r.estado !== 'activa') throw new Error('esperaba activa');
    expect(r.salud).toBe('desconocida');
    expect(r.bloques.alertas).toEqual({ estado: 'error', motivo: 'no_disponible' });
    expect(r.bloques.indicadores).toEqual({ estado: 'ok', datos: { bloque: 'indicadores' } });
  });

  it('un bloque cualquiera en error no tumba a los demás ni cambia la salud', async () => {
    vi.spyOn(calculosBloque, 'indicadores').mockRejectedValue(new Error('boom'));
    const r = await consultarFicha360(50, {}, HOY);
    if (r.estado !== 'activa') throw new Error('esperaba activa');
    expect(r.bloques.indicadores.estado).toBe('error');
    expect(r.bloques.tendencia.estado).toBe('ok');
    expect(r.bloques.porCompania?.estado).toBe('ok');   // cabeza: «Por compañía» presente
    expect(r.salud).toBe('verde');
  });

  it('«Quién radica» es `porGestor` del motor: el nombre del gestor y la fila «Sin gestor»', async () => {
    vi.mocked(calculosBloque.porGestor).mockRestore();
    motor.filas = [{ k: 'Gestor Uno', n: 2 }, { k: null, n: 1 }];
    const r = await consultarFicha360(51, {}, HOY);
    if (r.estado !== 'activa' || r.bloques.porGestor.estado !== 'ok') throw new Error('esperaba porGestor ok');
    expect(r.bloques.porGestor.datos.filas.map((f) => f.etiqueta)).toEqual(['Gestor Uno', 'Sin gestor']);
    expect(r.bloques.porGestor.datos.total.creados.valor).toBe(3);
  });

  it('la hija no lleva «Por compañía» (como el enlace público)', async () => {
    const r = await consultarFicha360(51, {}, HOY);
    if (r.estado !== 'activa') throw new Error('esperaba activa');
    expect(r.bloques.porCompania).toBeNull();
  });
});

describe('detalleFicha360', () => {
  const body = { origen: 'alerta_retenido' as const, pagina: 1, tamano: 25 as const };
  const resultado = { total: 1, filas: [{ placa: 'ABC123' }] };

  it('reutiliza `consultarDetalleCliente` con el alcance de la concesión y cambia el motivo PII a «Operaciones · Cliente 360»', async () => {
    detalle.consultar.mockResolvedValue({
      resultado, registroPii: { resourceTipo: 'flito_tramites', accion: 'read', camposAccedidos: ['placa'], motivo: 'Enlace público torre cliente · alerta_retenido · filas=1/1' },
    });
    const r = await detalleFicha360(50, { ...body, placa: 'ABC' }, HOY);
    const [alc, pedido] = detalle.consultar.mock.calls[0]!;
    expect(alc).toEqual({ clienteId: 50, esCabeza: true, companias: CONCESIONES[50]!.companias });
    expect(pedido).toMatchObject({ origen: 'alerta_retenido', pagina: 1, tamano: 25, placa: 'ABC', hoyDia: HOY, rango: { desde: '2035-03-01', hasta: HOY } });
    expect(r.resultado).toBe(resultado);
    expect(r.registroPii.motivo).toBe(`${MOTIVO_PII_CLIENTE_360} · alerta_retenido · filas=1/1`);
    expect(r.registroPii.motivo).not.toContain('Enlace público');
  });

  it('cliente inexistente o borrado → ClienteNoEncontradoError, sin consultar filas', async () => {
    await expect(detalleFicha360(999, body, HOY)).rejects.toBeInstanceOf(ClienteNoEncontradoError);
    expect(detalle.consultar).not.toHaveBeenCalled();
  });
});
