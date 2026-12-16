// Épica #14682 (ADR-0047, ADR-0058) — PARIDAD de la torre del cliente: el `total` del detalle público es la cifra del
// tablero, para cada origen y cada fila de tabla.
//   · Sin base (siempre corre): para CADA origen público y CADA corte que admite, el SQL con que el tablero agrupa
//     (`contarPorDimension`) y el SQL con que el detalle cuenta (`fragmentoConjunto` + `totalFragmento`) tienen el mismo
//     FROM y el mismo WHERE, y el detalle solo añade `<la misma expresión> IN (valor)`. Sin corte, el detalle cuenta
//     `base AND propia` y el tablero `count(*) FILTER (WHERE propia) … WHERE base`.
//   · Con base (PostgreSQL real, tx con ROLLBACK, `flito-torre/torre-pg.ts`; se SALTA sin TEST_DATABASE_URL): una
//     concesión (cabeza + hija) y una compañía ajena; se calculan TODOS los bloques y cada cifra con detalle se abre con
//     `consultarDetalleCliente`: `total === valor`. Además RN-3 (la ajena no cuenta) y con + sin soporte = pagados.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import {
  CATALOGO_ORIGENES_TORRE_CLIENTE, ORIGENES_TORRE_CLIENTE,
  type CifraTorreCliente, type DimensionCorteTorreCliente, type OrigenTorreCliente, type PedidoDetalleTorreCliente,
} from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', async () => ({ db: (await import('./flito-torre/torre-pg.js')).dbProxy, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { abrirTx, cerrarBase, cerrarTx, sembrador, URL_BASE } = await import('./flito-torre/torre-pg.js');
const { contarConjuntos, contarPorDimension, dondeFragmento, fragmentoConjunto, totalFragmento } = await import('../../src/modules/flito-torre/flito-torre.conjuntos.js');
const { donde } = await import('../../src/modules/flito-torre/flito-torre.filtro.js');
const { enTorre } = await import('../../src/modules/flito-torre/flito-torre.metricas.service.js');
const { valoresUmbrales } = await import('../../src/modules/flito-torre/flito-torre.umbrales.service.js');
const { OPCIONES_TABLERO, ORIGENES_INTERNOS, opcionesDe, segmentosDe } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.origenes.js');
const { calculosBloque, agrupacionDe } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js');
const { contextoPublico } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js');
const { consultarDetalleCliente } = await import('../../src/modules/flito-torre-cliente/flito-torre-cliente.detalle.service.js');
const { companiasDeConcesion } = await import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js');
type AlcancePublico = import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js').AlcancePublico;
type EntornoTablero = import('../../src/modules/flito-torre-cliente/flito-torre-cliente.bloques.js').EntornoTablero;

const HOY = '2035-03-31';
const RANGO = { desde: '2035-03-01', hasta: HOY };
const U = { dias_borrador_abandonado: 5, dias_respuesta_ot: 2, dias_soat_por_vencer: 30, horas_soat_impuesto_sin_soporte: 24 } as never;

// ── Sin base: mismo SQL ─────────────────────────────────────────────────────────────────────────────────

const dialecto = new PgDialect();
/** SQL con los parámetros en línea (para comparar textos aunque cambie la numeración de `$n`). */
const enLinea = (s: SQL): string => {
  const { sql: texto, params } = dialecto.sqlToQuery(s);
  return texto.replace(/\$(\d+)/g, (_, i: string) => JSON.stringify(params[Number(i) - 1]));
};
const grabar = () => {
  const vistas: string[] = [];
  const q = async (s: SQL) => { vistas.push(enLinea(s)); return []; };
  return { vistas, q: q as never };
};

const VALOR_DE: Partial<Record<DimensionCorteTorreCliente, string>> = {
  organismo: '05001', gestor: 'Gestor Uno', flit_estado: 'Asignado', tipo_tramite: 'Traspaso', compania: '42', dia: '2035-03-05',
  semana: '2035-03-05', mes: '2035-03', tramo_antiguedad: '3_7', estado: 'pagado', vigencia: 'vigente',
};

describe('paridad sin base: el detalle cuenta con el MISMO SQL que la cifra del tablero', () => {
  const alc: AlcancePublico = { clienteId: 42, esCabeza: true, companias: [{ id: 42, nombre: 'A' }, { id: 43, nombre: 'B' }] };
  const ctx = contextoPublico(alc, RANGO, HOY);

  /** Normaliza espacios (las plantillas `sql` del motor llevan saltos de línea). */
  const plano = (t: string) => t.replace(/\s+/g, ' ').trim();

  it.each(ORIGENES_TORRE_CLIENTE.map((o) => [o]))('%s sin corte: el tablero cuenta `propia` sobre `desde` + `base` del detalle', async (origen: OrigenTorreCliente) => {
    const { conjunto } = ORIGENES_INTERNOS[origen];
    const modo = CATALOGO_ORIGENES_TORRE_CLIENTE[origen].modo;
    const f = fragmentoConjunto(conjunto, ctx, U, [], undefined, opcionesDe(origen));
    const tablero = grabar();
    await contarConjuntos(tablero.q, ctx, U, [{ clave: 'x', conjunto }], OPCIONES_TABLERO[modo]);
    const esperado = `SELECT count(*) FILTER (WHERE ${enLinea(donde(f.propia))})::int AS "k0" FROM ${enLinea(f.desde)} WHERE ${enLinea(donde(f.base))}`;
    expect(plano(tablero.vistas[0]!)).toBe(plano(esperado));
    // El alcance del enlace va SIEMPRE en la base (RN-3): las dos compañías de la concesión, y ninguna otra.
    expect(enLinea(donde(f.base))).toMatch(/"compania_id" in \(42, 43\)/);
    // Y el detalle cuenta ese mismo fragmento entero.
    const detalle = grabar();
    await totalFragmento(detalle.q, f);
    expect(plano(detalle.vistas[0]!)).toContain(plano(`FROM ${enLinea(f.desde)} WHERE ${enLinea(dondeFragmento(f))}`));
  });

  const pares = ORIGENES_TORRE_CLIENTE.flatMap((o) => CATALOGO_ORIGENES_TORRE_CLIENTE[o].cortes
    .filter((d) => d !== 'severidad').map((d) => [o, d] as const));

  /** La expresión con que el tablero agrupa `conjunto` por `dimension`, y la condición del detalle con ese corte. */
  async function exprYCondicion(origen: OrigenTorreCliente, dimension: DimensionCorteTorreCliente, valor: string | null) {
    const { conjunto } = ORIGENES_INTERNOS[origen];
    const modo = CATALOGO_ORIGENES_TORRE_CLIENTE[origen].modo;
    const f = fragmentoConjunto(conjunto, ctx, U, segmentosDe({ dimension, valor }), undefined, opcionesDe(origen));
    const sinCorte = donde([...f.base, ...f.propia.slice(0, -1)]);
    const tablero = grabar();
    await contarPorDimension(tablero.q, ctx, U, conjunto, dimension, OPCIONES_TABLERO[modo]);
    const texto = plano(tablero.vistas[0]!);
    const cola = plano(` AS k, count(*)::int AS n FROM ${enLinea(f.desde)} WHERE ${enLinea(sinCorte)} GROUP BY 1`);
    expect(texto.startsWith('SELECT ')).toBe(true);
    expect(texto.endsWith(cola), texto).toBe(true);
    return { expr: texto.slice('SELECT '.length, texto.length - cola.length).trim(), condicion: plano(enLinea(f.propia.at(-1)!)) };
  }

  it.each(pares)('%s · corte %s: misma base, y el detalle filtra la MISMA expresión que agrupa el tablero', async (origen, dimension) => {
    const valor = VALOR_DE[dimension]!;
    const { expr, condicion } = await exprYCondicion(origen, dimension, valor);
    expect(condicion).toBe(`(${expr} IN (${JSON.stringify(valor)}))`);
  });

  it('un corte con «Sin …» (null) filtra `IS NULL` sobre la misma expresión', async () => {
    const { expr, condicion } = await exprYCondicion('creados', 'gestor', null);
    expect(expr).toContain('nombre_gestor');
    expect(condicion).toBe(`(${expr} IS NULL)`);
  });
});

// ── Con base ────────────────────────────────────────────────────────────────────────────────────────────

/** Todas las cifras de un DTO (cualquier objeto con `valor` numérico y la clave `detalle`). */
function cifrasDe(x: unknown, salida: CifraTorreCliente[] = []): CifraTorreCliente[] {
  if (Array.isArray(x)) { x.forEach((y) => cifrasDe(y, salida)); return salida; }
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>;
    if (typeof o.valor === 'number' && 'detalle' in o) salida.push(o as unknown as CifraTorreCliente);
    Object.values(o).forEach((y) => cifrasDe(y, salida));
  }
  return salida;
}

const enDias = (d: number) => new Date(Date.now() - 5 * 3_600_000 + d * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!URL_BASE)('paridad con PostgreSQL: cada cifra del tablero = el total de su detalle', () => {
  let tx: Awaited<ReturnType<typeof abrirTx>>;
  let s: ReturnType<typeof sembrador>;
  beforeEach(async () => { tx = await abrirTx(); s = sembrador(tx); await s.organismos('05001', '11001'); });
  afterEach(cerrarTx);
  afterAll(cerrarBase);

  async function espejo(clienteId: number, o: { tipo: string; padre?: number; vinculo: string }) {
    await tx`INSERT INTO flito_compania_flit2 (tenant_id, nombre, tipo, cliente_id, padre_cliente_id, estado_vinculo, jerarquia_informada)
      VALUES (gen_random_uuid(), ${`Espejo ${clienteId}`}, ${o.tipo}, ${clienteId}, ${o.padre ?? null}, ${o.vinculo}, true)`;
  }
  async function soat(cia: number, o: { pagadoEn: string; venceEl: string; vigencia: string }) {
    const tramite = await s.tramite({ cia });
    const [v] = await tx`SELECT vehiculo_id FROM flito_tramites WHERE id = ${tramite}`;
    const [r] = await tx`INSERT INTO flito_soat (vin, vehiculo_id, compania_id, organismo_codigo, estado, created_at, pagado_en, vence_el, estado_vigencia)
      VALUES (${`VIN${Math.random().toString(36).slice(2, 12).toUpperCase()}`}, ${v!.vehiculo_id}, ${cia}, '05001', 'pagado',
        '2035-03-02T15:00:00Z', ${o.pagadoEn}, ${o.venceEl}, ${o.vigencia}) RETURNING id`;
    await tx`UPDATE flito_tramites SET soat_id = ${r!.id} WHERE id = ${tramite}`;
  }
  async function impuesto(cia: number, estado: string, o: { diferencia?: boolean; direccion?: boolean } = {}) {
    const tramite = await s.tramite({ cia });
    await tx`INSERT INTO flito_impuestos (tramite_id, organismo_codigo, compania_id, modalidad_aplicada, estado, created_at,
        marcado_por_diferencia, direccion_pendiente_revision)
      VALUES (${tramite}, '05001', ${cia}, 'requiere_gestion', ${estado}, '2035-03-10T15:00:00Z', ${o.diferencia ?? false}, ${o.direccion ?? false})`;
  }

  async function escenario() {
    const cabeza = await s.cia('Cabeza'); const hija = await s.cia('Hija'); const ajena = await s.cia('Ajena');
    await espejo(cabeza, { tipo: 'CONCESION', vinculo: 'sin_padre' });
    await espejo(hija, { tipo: 'EMPRESA', padre: cabeza, vinculo: 'vinculado' });
    const t1 = await s.tramite({ cia: cabeza, creadoFlit: '2035-03-05T15:00:00Z' });
    await s.tramite({ cia: cabeza, organismo: '11001', creadoFlit: '2035-03-10T15:00:00Z', aprobado: '2035-03-20T15:00:00Z' });
    await s.tramite({ cia: hija, flitEstado: 'Entregado', creadoFlit: `${HOY}T15:00:00Z` });
    await s.tramite({ cia: hija, flitEstado: 'Rechazado', creadoFlit: '2035-03-12T15:00:00Z' });
    const retenido = await s.tramite({ cia: hija, creadoFlit: '2035-03-15T15:00:00Z' });
    const ajeno = await s.tramite({ cia: ajena, creadoFlit: '2035-03-05T15:00:00Z', aprobado: '2035-03-06T15:00:00Z' });
    await tx`UPDATE flito_tramites SET nombre_gestor = 'Gestor Uno', correo_gestor = 'uno@ejemplo.co' WHERE id = ${t1}`;
    await tx`UPDATE flito_tramites SET retenido = true WHERE id = ${retenido}`;
    await tx`UPDATE flito_tramites SET nombre_gestor = 'Gestor Ajeno' WHERE id = ${ajeno}`;
    await soat(cabeza, { pagadoEn: '2035-03-15T15:00:00Z', venceEl: enDias(10), vigencia: 'vigente' });
    await soat(hija, { pagadoEn: '2035-03-16T15:00:00Z', venceEl: enDias(200), vigencia: 'no_verificado' });
    await soat(ajena, { pagadoEn: '2035-03-16T15:00:00Z', venceEl: enDias(5), vigencia: 'vigente' });
    await impuesto(cabeza, 'solicitado', { diferencia: true });
    await impuesto(hija, 'pagado', { direccion: true });
    const td = await s.tramite({ cia: cabeza });
    await s.derecho({ tramiteId: td, cia: cabeza, organismo: '05001', valor: 100, fechaPago: '2035-03-15' });
    await s.derecho({ tramiteId: td, cia: hija, organismo: '05001', valor: 100, fechaPago: '2035-03-16' });
    const [d] = await tx`SELECT id FROM flito_derechos_tramite WHERE compania_id = ${cabeza} LIMIT 1`;
    await tx`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre, derecho_id)
      VALUES ('derecho', 'r.pdf', 'application/pdf', ${`k/${Math.random()}`}, ${'0'.repeat(64)}, 10, 'Prueba', ${d!.id})`;
    return { cabeza, hija, ajena };
  }

  it('RN-3 de la concesión: la cabeza alcanza a su hija; la hija se ve sola; la ajena no entra', async () => {
    const { cabeza, hija, ajena } = await escenario();
    const c = await companiasDeConcesion(cabeza);
    expect(c.esCabeza).toBe(true);
    expect(c.companias.map((x) => x.id).sort()).toEqual([cabeza, hija].sort());
    expect(c.companias[0]!.id).toBe(cabeza);
    expect(await companiasDeConcesion(hija)).toMatchObject({ esCabeza: false, companias: [{ id: hija }] });
    expect((await companiasDeConcesion(ajena)).companias.map((x) => x.id)).toEqual([ajena]);
  });

  it('cada cifra de cada bloque (alertas, KPI, tendencia, avance, antigüedad, tablas, servicios) = total de su detalle', async () => {
    const { cabeza } = await escenario();
    const c = await companiasDeConcesion(cabeza);
    const alc: AlcancePublico = { clienteId: cabeza, esCabeza: c.esCabeza, companias: c.companias };
    const e: EntornoTablero = {
      alc, u: await valoresUmbrales(), rango: RANGO, hoy: HOY, agrupacion: agrupacionDe(RANGO),
      ctx: contextoPublico(alc, RANGO, HOY), ctxAnterior: contextoPublico(alc, { desde: '2035-01-29', hasta: '2035-02-28' }, HOY),
      ctxHoy: contextoPublico(alc, { desde: HOY, hasta: HOY }, HOY),
    };
    const bloques: Record<string, unknown> = {};
    for (const n of Object.keys(calculosBloque) as (keyof typeof calculosBloque)[]) {
      bloques[n] = await enTorre((q) => (calculosBloque[n] as (q: never, e: EntornoTablero) => Promise<unknown>)(q as never, e));
    }
    const cifras = cifrasDe(bloques);
    expect(cifras.length).toBeGreaterThan(40);
    const vistos = new Set<string>();
    for (const cifra of cifras) {
      if (cifra.valor === 0) { expect(cifra.detalle).toBeNull(); continue; }
      if (!cifra.detalle) continue; // «Los demás» (sin detalle propio)
      const p: PedidoDetalleTorreCliente = cifra.detalle;
      const { resultado } = await consultarDetalleCliente(alc, { ...p, pagina: 1, tamano: 100, rango: RANGO, hoyDia: HOY });
      expect(resultado.total, JSON.stringify(p)).toBe(cifra.valor);
      vistos.add(p.origen);
    }
    for (const o of ['creados', 'aprobados', 'aprobados_de_creados', 'radicados_de_creados', 'rechazados_de_creados', 'en_curso',
      'alerta_retenido', 'soat_pagados', 'soat_vigencia', 'soat_por_vencer', 'impuestos_por_estado', 'impuestos_con_diferencia',
      'impuestos_direccion_pendiente', 'derechos_pagados', 'derechos_con_soporte', 'derechos_sin_soporte'] as const) {
      expect(vistos, o).toContain(o);
    }
    // RN-3: la compañía ajena no cuenta (5 creados de la concesión en marzo, más los de los servicios).
    const ind = bloques.indicadores as { creados: CifraTorreCliente; aprobados: CifraTorreCliente };
    expect(ind.aprobados.valor).toBe(1);
    const der = bloques.derechos as { pagados: CifraTorreCliente; conSoporte: CifraTorreCliente; sinSoporte: CifraTorreCliente };
    expect(der.conSoporte.valor + der.sinSoporte.valor).toBe(der.pagados.valor);
    expect(der.conSoporte.valor).toBe(1);
    const gestores = bloques.porGestor as { filas: { etiqueta: string }[] };
    expect(gestores.filas.map((f) => f.etiqueta)).toContain('Gestor Uno');
    expect(JSON.stringify(gestores)).not.toMatch(/Gestor Ajeno|uno@ejemplo\.co/);
  });
});
