// Torre de Control · Bug #14779 — un trámite muerto (anulado, abortado, revocado) no existe (Épica #14707): los
// tableros, su detalle y las métricas del catálogo cuentan lo mismo. Contra PostgreSQL real (tx con ROLLBACK,
// `torre-pg.ts`; se saltan sin TEST_DATABASE_URL).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConjuntoTorreId, FiltroTorre, MetricaTorreId } from '@operaciones/shared-types';

vi.mock('../../../src/db/client.js', async () => ({ db: (await import('./torre-pg.js')).dbProxy, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));

const { abrirTx, cerrarBase, cerrarTx, sembrador, URL_BASE } = await import('./torre-pg.js');
const { tableroComercial } = await import('../../../src/modules/flito-torre/flito-torre.comercial.service.js');
const { tableroOperativo } = await import('../../../src/modules/flito-torre/flito-torre.operativa.service.js');
const { tableroFinanciero } = await import('../../../src/modules/flito-torre/flito-torre.financiera.service.js');
const { tableroEjecutivo } = await import('../../../src/modules/flito-torre/flito-torre.ejecutivo.service.js');
const { consultarMetrica } = await import('../../../src/modules/flito-torre/flito-torre.metricas.service.js');
const { consultarDetalle } = await import('../../../src/modules/flito-torre/flito-torre.detalle.service.js');

const TODO = { enlace: 'ninguno' } as const;
const HOY = '2035-06-30';
const FUNCIONES = new Set(['torre.tablero_ejecutivo.ver', 'torre.tablero_comercial.ver', 'torre.tablero_operativo.ver', 'torre.tablero_financiero.ver', 'torre.metricas.consultar']);
const RANGO = { desde: '2035-06-01', hasta: HOY };

describe.skipIf(!URL_BASE)('Bug #14779 · tableros y métricas sin trámites muertos (tx con ROLLBACK)', () => {
  let s: ReturnType<typeof sembrador>;
  let tx: Awaited<ReturnType<typeof abrirTx>>;
  let filtro: FiltroTorre;

  /** Dos vivos aprobados en 48 h y uno en curso; un anulado y un revocado aprobados en 240 h, con liquidación. */
  beforeEach(async () => {
    tx = await abrirTx();
    s = sembrador(tx);
    await s.organismos('05001');
    const x = await s.cia('X');
    filtro = { rango: RANGO, companiaIds: [x] };
    const creadoFlit = '2035-06-02T15:00:00Z';
    for (const total of [300_000, 200_000]) {
      const id = await s.tramite({ cia: x, creadoFlit, aprobado: '2035-06-04T15:00:00Z' });
      await s.liquidacion(id, { total });
    }
    await s.tramite({ cia: x, creadoFlit, flitEstado: 'Entregado' });
    for (const flitEstado of ['Anulado', 'Revocado']) {
      const id = await s.tramite({ cia: x, creadoFlit, aprobado: '2035-06-12T15:00:00Z', flitEstado });
      await s.liquidacion(id, { total: 900_000 });
      await tx`UPDATE flito_tramites SET estado = 'anulado' WHERE id = ${id}`;
    }
  });
  afterEach(cerrarTx);
  afterAll(cerrarBase);

  const ctx = () => ({ filtro, alcance: TODO, dinero: true, hoy: HOY });
  const metrica = (m: MetricaTorreId) => consultarMetrica({ metrica: m, filtro }, TODO, { dinero: true, hoy: HOY });
  const detalle = (conjunto: ConjuntoTorreId) =>
    consultarDetalle({ origen: { tipo: 'conjunto', conjunto }, filtro, pagina: 1, tamano: 25 }, { alcance: TODO, dinero: true, funciones: FUNCIONES, hoy: HOY });

  it('comercial y 360°: trámites del periodo y cohorte iguales a la métrica `tramites_creados`', async () => {
    const creados = (await metrica('tramites_creados')).total.valor;
    expect(creados).toBe(3);

    const com = await tableroComercial(ctx());
    expect(com.cifras.tramitesPeriodo).toBe(creados);
    expect(com.embudo.pasos.map((p) => [p.paso, p.valor])).toEqual([['creados', 3], ['radicados', 3], ['aprobados', 2], ['facturados', 0]]);
    expect(com.concentracion.volumen.total).toBe(creados);

    const ejec = await tableroEjecutivo({ ...ctx(), filtro: { ...filtro, rango: { preset: 'mes' } } });
    expect(ejec.comercial.tramitesMes).toBe(creados);
    expect(ejec.proyeccion.acumulado.at(-1)?.valor).toBe(2);
    expect(ejec.operativo.pctDentroAns).toBe(100);

    const ope = await tableroOperativo(ctx());
    expect(ope.benchmarkOt.filas.map((f) => f.volumen)).toEqual([creados]);
  });

  it('detalle: creados, cohortes, aprobados y soportes sin muertos', async () => {
    const esperado: [ConjuntoTorreId, number][] = [
      ['tramites_creados', 3], ['radicados_cohorte', 3], ['aprobados_cohorte', 2], ['aprobados_periodo', 2],
      ['soportes_aprobados', 2], ['soportes_faltantes', 2],
    ];
    for (const [conjunto, total] of esperado) expect([conjunto, (await detalle(conjunto)).total]).toEqual([conjunto, total]);
  });

  it('`sin_facturar`: tablero, detalle y métrica cuentan lo mismo y el valor solo suma vivos', async () => {
    const m = (await metrica('sin_facturar')).total.valor;
    expect(m).toBe(2);
    const fin = await tableroFinanciero(ctx());
    expect(fin.cifras).toMatchObject({ sinFacturarTramites: m, sinFacturarValor: 500_000 });
    expect(await detalle('sin_facturar')).toMatchObject({ total: m, valorTotal: 500_000 });
  });

  it('`tiempo_creacion_aprobacion` promedia solo los vivos', async () => {
    const r = await metrica('tiempo_creacion_aprobacion');
    expect(r.total.n).toBe(2);
    expect(r.total.valor).toBe(48);
  });
});
