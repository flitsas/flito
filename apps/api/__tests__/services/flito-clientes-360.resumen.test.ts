// Épica #14911 (ADR-0061) — `GET /api/flito/clientes-360/clientes`: resumen de alertas por cliente SIN N+1 (§2.5, R1–R6).
//   · Sin base (siempre corre): plegado de la concesión (R4), severidad → salud (R5, la misma función que la ficha), orden
//     del selector, 13 consultas del motor sin importar cuántos clientes haya, caché (R6) solo si todo salió bien, y
//     aislamiento: si falla el motor, la lista de clientes llega igual con `resumen.estado = 'error'`.
//   · Con base (PostgreSQL real, tx con ROLLBACK, `flito-torre/torre-pg.ts`; se SALTA sin TEST_DATABASE_URL): el plegado
//     de R1 es EXACTAMENTE `companiasDeConcesion` de cada cliente, y `porClave` del resumen == los valores del bloque
//     `alertas` de la ficha para el mismo cliente en el periodo por defecto.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { ALERTAS_TORRE_CLIENTE, type ResumenAlertasCliente360 } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', async () => ({ db: (await import('./flito-torre/torre-pg.js')).dbProxy, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const motor = vi.hoisted(() => ({
  real: false, sql: [] as SQL[], respuestas: [] as { k: unknown; n: number }[][], falla: null as Error | null,
  leer: vi.fn(), guardar: vi.fn(),
}));
vi.mock('../../src/modules/flito-torre/flito-torre.metricas.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre/flito-torre.metricas.service.js')>();
  return {
    ...real,
    leerCache: motor.leer,
    guardarCache: motor.guardar,
    enTorre: async (fn: (q: unknown) => Promise<unknown>) => {
      if (motor.real) return real.enTorre(fn as never);
      return fn(async (s: SQL) => {
        motor.sql.push(s);
        if (motor.falla) throw motor.falla;
        return motor.respuestas.shift() ?? [];
      });
    },
  };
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

const { abrirTx, cerrarBase, cerrarTx, sembrador, URL_BASE } = await import('./flito-torre/torre-pg.js');
const servicio = await import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js');
const { listarClientes360, ordenarClientes360, plegarPorConcesion, repoClientes360, resumirCliente } = servicio;
type FilaCliente360 = import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js').FilaCliente360;
type CuentasPorCompania = import('../../src/modules/flito-clientes-360/flito-clientes-360.resumen.service.js').CuentasPorCompania;
const { Clientes360NoDisponibleError } = await import('../../src/modules/flito-clientes-360/flito-clientes-360.errors.js');
const { CON_CRITICO, calculosBloque, saludDe, severidadAlerta } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js');
const { contextoPublico, resolverRangoCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js');
const { valoresUmbrales } = await import('../../src/modules/flito-torre/flito-torre.umbrales.service.js');
const { companiasDeConcesion } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js');

const HOY = '2035-03-31';
const fila = (id: number, nombre: string, o: Partial<FilaCliente360> = {}): FilaCliente360 =>
  ({ id, nombre, activo: true, cabezaId: null, cabezaNombre: null, ...o });

// 50 = cabeza con 51 (activa) y 52 (INACTIVA, no borrada); 42 = independiente; 60 = cliente sin ningún dato.
const FILAS: FilaCliente360[] = [
  fila(50, 'Cabeza'), fila(51, 'Hija Uno', { cabezaId: 50, cabezaNombre: 'Cabeza' }),
  fila(52, 'Hija Dos', { activo: false, cabezaId: 50, cabezaNombre: 'Cabeza' }), fila(42, 'Bravo'), fila(60, 'Alfa'),
];

/** Las 13 respuestas del motor, en el orden en que R3 consulta: valor (+ crítico) de cada alerta y `en_curso`. */
function respuestasDe(por: Partial<Record<string, Record<number, number>>>): { k: unknown; n: number }[][] {
  const filas = (m: Record<number, number> = {}) => Object.entries(m).map(([k, n]) => ({ k: Number(k), n }));
  const salida: { k: unknown; n: number }[][] = [];
  for (const clave of ALERTAS_TORRE_CLIENTE) {
    salida.push(filas(por[clave]));
    if (CON_CRITICO.has(clave)) salida.push(filas(por[`${clave}:critico`]));
  }
  salida.push(filas(por.en_curso));
  return salida;
}

const dialecto = new PgDialect();
const texto = (s: SQL) => dialecto.sqlToQuery(s).sql;

describe('R5 — severidad y salud: UNA función pura del motor, la misma de la ficha', () => {
  it('severidadAlerta: 0 → ok; con críticos → critico; si no → atencion', () => {
    expect(severidadAlerta(0, 0)).toBe('ok');
    expect(severidadAlerta(3, 1)).toBe('critico');
    expect(severidadAlerta(3, 0)).toBe('atencion');
  });

  it('saludDe: alguna roja → rojo; si no, alguna naranja → naranja; si no → verde', () => {
    expect(saludDe([{ severidad: 'ok' }, { severidad: 'atencion' }, { severidad: 'critico' }])).toBe('rojo');
    expect(saludDe([{ severidad: 'ok' }, { severidad: 'atencion' }])).toBe('naranja');
    expect(saludDe([{ severidad: 'ok' }, { severidad: 'ok' }])).toBe('verde');
  });

  it('`aprobado_sin_soporte` y `retenido` no tienen «crítico» (tope naranja); las otras 5 sí', () => {
    expect([...CON_CRITICO].sort()).toEqual(
      ['borrador_abandonado', 'impuesto_sin_gestion', 'sin_respuesta_organismo', 'soat_por_vencer', 'soat_sin_gestion'],
    );
  });
});

describe('R4 — plegado por concesión en memoria', () => {
  it('la cabeza suma sus hijas `vinculado` (también la inactiva); la hija y el independiente se ven solos', () => {
    const p = plegarPorConcesion(FILAS);
    expect(p.get(50)).toEqual([50, 51, 52]);
    expect(p.get(51)).toEqual([51]);
    expect(p.get(52)).toEqual([52]);
    expect(p.get(42)).toEqual([42]);
  });

  const cuentas = (o: Partial<CuentasPorCompania>): CuentasPorCompania => ({
    conDatos: [], valor: Object.fromEntries(ALERTAS_TORRE_CLIENTE.map((c) => [c, {}])) as CuentasPorCompania['valor'],
    criticos: {}, enCurso: {}, ...o,
  });

  it('suma por concesión, críticas y salud por la peor severidad (rojo / naranja / verde / sin_datos)', () => {
    const c = cuentas({
      conDatos: [50, 51, 42, 70],
      valor: {
        ...cuentas({}).valor, retenido: { 50: 1, 51: 2 }, soat_por_vencer: { 52: 4 }, aprobado_sin_soporte: { 42: 3 },
      },
      criticos: { soat_por_vencer: { 52: 1 } },
      enCurso: { 50: 5, 51: 1, 42: 2 },
    });
    const cabeza = resumirCliente([50, 51, 52], c);
    expect(cabeza).toMatchObject({ salud: 'rojo', total: 7, criticas: 1, enCursoHoy: 6 });
    expect(cabeza.porClave).toMatchObject({ retenido: 3, soat_por_vencer: 4, aprobado_sin_soporte: 0 });
    // Hija sola: solo lo suyo; `retenido` no tiene crítico → naranja.
    expect(resumirCliente([51], c)).toMatchObject({ salud: 'naranja', total: 2, criticas: 0, enCursoHoy: 1 });
    // `aprobado_sin_soporte` con 3 → naranja (tope).
    expect(resumirCliente([42], c).salud).toBe('naranja');
    // Con datos y todo en 0 → verde. Sin ningún dato → sin_datos (gris).
    expect(resumirCliente([70], c)).toMatchObject({ salud: 'verde', total: 0 });
    expect(resumirCliente([60], c)).toMatchObject({ salud: 'sin_datos', total: 0 });
  });
});

describe('orden del selector: criticas ↓ → total ↓ → nombre', () => {
  const cli = (id: number, nombre: string) => ({ id, nombre, activo: true, esCabeza: true, padre: null });
  const r = (criticas: number, total: number) => ({ criticas, total } as ResumenAlertasCliente360);

  it('ordena por críticas, luego total, luego nombre', () => {
    const lista = [cli(1, 'Delta'), cli(2, 'Charlie'), cli(3, 'Bravo'), cli(4, 'Alfa')];
    const orden = ordenarClientes360(lista, { 1: r(0, 9), 2: r(2, 2), 3: r(0, 9), 4: r(0, 1) });
    expect(orden.map((x) => x.nombre)).toEqual(['Charlie', 'Bravo', 'Delta', 'Alfa']);
  });

  it('sin resumen, alfabético', () => {
    expect(ordenarClientes360([cli(1, 'Beta'), cli(2, 'Alfa')]).map((x) => x.nombre)).toEqual(['Alfa', 'Beta']);
  });
});

describe('listarClientes360 — sin N+1, caché y aislamiento', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    motor.real = false; motor.sql = []; motor.respuestas = []; motor.falla = null;
    motor.leer.mockReset().mockResolvedValue(null);
    motor.guardar.mockReset().mockResolvedValue(undefined);
  });

  it('lista solo activos, con `padre` en las hijas y `esCabeza` en la cabeza; el resumen pliega la concesión', async () => {
    vi.spyOn(repoClientes360, 'filas').mockResolvedValue(FILAS);
    const conDatos = vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue([50, 51, 52, 42]);
    motor.respuestas = respuestasDe({ retenido: { 51: 2, 52: 1 }, 'soat_por_vencer': { 50: 1 }, 'soat_por_vencer:critico': { 50: 1 }, en_curso: { 50: 3 } });

    const r = await listarClientes360(HOY);

    expect(r.clientes.map((c) => c.id)).toEqual([50, 51, 60, 42]);   // 52 inactiva fuera; orden por alertas y luego nombre
    expect(r.clientes.find((c) => c.id === 50)).toMatchObject({ esCabeza: true, padre: null });
    expect(r.clientes.find((c) => c.id === 51)).toMatchObject({ esCabeza: false, padre: { id: 50, nombre: 'Cabeza' } });
    expect(r.rango).toEqual({ desde: '2035-03-01', hasta: HOY });
    expect(conDatos).toHaveBeenCalledTimes(1);
    expect(conDatos.mock.calls[0]![1]).toEqual([50, 51, 52, 42, 60]);   // todas las no borradas (también la inactiva)
    if (r.resumen.estado !== 'ok') throw new Error('resumen en error');
    expect(r.resumen.datos[50]).toMatchObject({ salud: 'rojo', total: 4, criticas: 1, enCursoHoy: 3 });
    expect(r.resumen.datos[50]!.porClave.retenido).toBe(3);   // 51 + 52 (inactiva) suman en la cabeza
    expect(r.resumen.datos[51]).toMatchObject({ salud: 'naranja', total: 2 });
    expect(r.resumen.datos[60]!.salud).toBe('sin_datos');
    expect(Object.keys(r.resumen.datos).map(Number).sort()).toEqual([42, 50, 51, 60]);
  });

  it('13 consultas del motor, agrupadas por compañía, sin importar cuántos clientes haya', async () => {
    const contar = async (n: number) => {
      const filas = Array.from({ length: n }, (_, i) => fila(100 + i, `C${i}`));
      vi.spyOn(repoClientes360, 'filas').mockResolvedValue(filas);
      vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue(filas.map((f) => f.id));
      motor.sql = [];
      await listarClientes360(HOY);
      return motor.sql.length;
    };
    expect(await contar(3)).toBe(13);
    expect(await contar(40)).toBe(13);
    expect(motor.sql.every((s) => /GROUP BY 1/i.test(texto(s)))).toBe(true);
    // Las 5 con «crítico» llevan el segmento de severidad (la MISMA expresión del motor).
    expect(motor.sql.filter((s) => /\bcount\(\*\)/i.test(texto(s))).length).toBe(13);
  });

  it('sin compañías con datos, el motor no consulta y todos quedan `sin_datos`', async () => {
    vi.spyOn(repoClientes360, 'filas').mockResolvedValue([fila(60, 'Alfa')]);
    vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue([]);
    const r = await listarClientes360(HOY);
    expect(motor.sql).toHaveLength(0);
    expect(r.resumen).toMatchObject({ estado: 'ok', datos: { 60: { salud: 'sin_datos' } } });
  });

  it('R6: guarda las cuentas por compañía en caché (60 s) y en caliente no consulta el motor', async () => {
    vi.spyOn(repoClientes360, 'filas').mockResolvedValue(FILAS);
    vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue([42]);
    motor.respuestas = respuestasDe({ retenido: { 42: 1 } });
    await listarClientes360(HOY);
    expect(motor.guardar).toHaveBeenCalledTimes(1);
    const [clave, guardado] = motor.guardar.mock.calls[0]!;
    expect(clave).toMatch(/^torre:clientes-360-resumen:/);

    motor.sql = [];
    motor.leer.mockResolvedValue(guardado);
    const r = await listarClientes360(HOY);
    expect(motor.sql).toHaveLength(0);
    expect(r.resumen).toMatchObject({ estado: 'ok', datos: { 42: { porClave: { retenido: 1 } } } });
  });

  it('si falla el motor: `resumen` en error (sin caché) y la lista llega igual, alfabética', async () => {
    vi.spyOn(repoClientes360, 'filas').mockResolvedValue(FILAS);
    vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue([42]);
    motor.falla = new Error('boom');
    const r = await listarClientes360(HOY);
    expect(r.resumen).toEqual({ estado: 'error', motivo: 'no_disponible' });
    expect(r.clientes.map((c) => c.nombre)).toEqual(['Alfa', 'Bravo', 'Cabeza', 'Hija Uno']);
    expect(motor.guardar).not.toHaveBeenCalled();
  });

  it('un tiempo agotado de la base se reporta como `tiempo_agotado`', async () => {
    vi.spyOn(repoClientes360, 'filas').mockResolvedValue(FILAS);
    vi.spyOn(repoClientes360, 'conDatos').mockResolvedValue([42]);
    motor.falla = Object.assign(new Error('t'), { code: 'TORRE_TIEMPO_AGOTADO' });
    expect((await listarClientes360(HOY)).resumen).toEqual({ estado: 'error', motivo: 'tiempo_agotado' });
  });

  it('si no se puede leer `clients` → Clientes360NoDisponibleError (503)', async () => {
    vi.spyOn(repoClientes360, 'filas').mockRejectedValue(new Error('caida'));
    await expect(listarClientes360(HOY)).rejects.toBeInstanceOf(Clientes360NoDisponibleError);
  });
});

describe.skipIf(!URL_BASE)('con PostgreSQL: paridad con `companiasDeConcesion` y con el bloque `alertas` de la ficha', () => {
  let tx: Awaited<ReturnType<typeof abrirTx>>;
  let s: ReturnType<typeof sembrador>;
  beforeEach(async () => {
    vi.restoreAllMocks();
    motor.real = true;
    motor.leer.mockReset().mockResolvedValue(null);
    motor.guardar.mockReset().mockResolvedValue(undefined);
    tx = await abrirTx(); s = sembrador(tx); await s.organismos('05001');
  });
  afterEach(async () => { motor.real = false; await cerrarTx(); });
  afterAll(cerrarBase);

  async function espejo(clienteId: number, o: { tipo: string; padre?: number; vinculo: string }) {
    await tx`INSERT INTO flito_compania_flit2 (tenant_id, nombre, tipo, cliente_id, padre_cliente_id, estado_vinculo, jerarquia_informada)
      VALUES (gen_random_uuid(), ${`Espejo ${clienteId}`}, ${o.tipo}, ${clienteId}, ${o.padre ?? null}, ${o.vinculo}, true)`;
  }

  async function escenario() {
    const cabeza = await s.cia('Cabeza'); const hija = await s.cia('Hija'); const inactiva = await s.cia('Hija inactiva');
    const borrada = await s.cia('Hija borrada'); const ajena = await s.cia('Ajena');
    const marca = await s.cia('Marca'); const deMarca = await s.cia('Hija de marca');
    await espejo(cabeza, { tipo: 'CONCESION', vinculo: 'sin_padre' });
    await espejo(hija, { tipo: 'EMPRESA', padre: cabeza, vinculo: 'vinculado' });
    await espejo(inactiva, { tipo: 'EMPRESA', padre: cabeza, vinculo: 'vinculado' });
    await espejo(borrada, { tipo: 'EMPRESA', padre: cabeza, vinculo: 'vinculado' });
    await espejo(marca, { tipo: 'MARCA_BLANCA', vinculo: 'sin_padre' });   // RN-JER-14: no es cabeza
    await espejo(deMarca, { tipo: 'EMPRESA', padre: marca, vinculo: 'vinculado' });
    await tx`UPDATE clients SET active = false WHERE id = ${inactiva}`;
    await tx`UPDATE clients SET deleted_at = now() WHERE id = ${borrada}`;
    for (const [cia, n] of [[cabeza, 1], [hija, 2], [inactiva, 1], [borrada, 4], [ajena, 3]] as const) {
      for (let i = 0; i < n; i++) {
        const t = await s.tramite({ cia, creadoFlit: '2035-03-05T15:00:00Z' });
        await tx`UPDATE flito_tramites SET retenido = true WHERE id = ${t}`;
      }
    }
    return { cabeza, hija, inactiva, borrada, ajena, marca, deMarca };
  }

  it('R1/R4: el plegado de cada cliente es EXACTAMENTE `companiasDeConcesion` (cabeza, hijas activa e inactiva, borrada fuera, marca blanca)', async () => {
    const e = await escenario();
    const plegado = plegarPorConcesion(await repoClientes360.filas());
    for (const id of [e.cabeza, e.hija, e.inactiva, e.ajena, e.marca, e.deMarca]) {
      const esperado = (await companiasDeConcesion(id)).companias.map((c) => c.id);
      expect(plegado.get(id), `cliente ${id}`).toEqual(esperado);
    }
    expect(plegado.has(e.borrada)).toBe(false);
    expect(plegado.get(e.cabeza)).toEqual([e.cabeza, e.hija, e.inactiva]);
  });

  it('`porClave` del resumen == los valores del bloque `alertas` de la ficha (periodo por defecto), por cliente', async () => {
    const e = await escenario();
    const lista = await listarClientes360(HOY);
    if (lista.resumen.estado !== 'ok') throw new Error(`resumen en error: ${lista.resumen.motivo}`);
    expect(lista.clientes.some((c) => c.id === e.inactiva)).toBe(false);
    const u = await valoresUmbrales();
    const { enTorre } = await import('../../src/modules/flito-torre/flito-torre.metricas.service.js');
    for (const id of [e.cabeza, e.hija, e.ajena]) {
      const concesion = await companiasDeConcesion(id);
      const alc = { clienteId: id, esCabeza: concesion.esCabeza, companias: concesion.companias };
      const ctx = contextoPublico(alc, resolverRangoCliente({}, HOY), HOY);
      const alertas = await enTorre((q) => calculosBloque.alertas(q, { ctx, u } as never));
      const resumen = lista.resumen.datos[id]!;
      expect(resumen.porClave, `cliente ${id}`).toEqual(Object.fromEntries(alertas.map((a) => [a.clave, a.valor])));
      expect(resumen.salud).toBe(saludDe(alertas));
    }
    expect(lista.resumen.datos[e.cabeza]!.porClave.retenido).toBe(4);   // 1 + 2 (hija) + 1 (inactiva); la borrada no
  });
});
