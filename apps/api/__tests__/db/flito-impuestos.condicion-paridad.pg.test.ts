// Épica #14713 (ADR-0056, decisión 3) — paridad del espejo SQL de la condición del impuesto contra Postgres REAL.
//
// La cola de Impuestos excluye en el servidor los `pendiente` no habilitados con `exprCondicionImpuesto` (CASE SQL),
// y el resto de lecturas usa la función pura `condicionImpuesto()` de shared-types. Son dos implementaciones de la
// MISMA regla (precedente: `EXPR_ESTANCADO_IMP` / `estaEstancado`): esta tabla de casos se evalúa con las dos y deben
// coincidir caso a caso. También mide la normalización de la clase (la única, en SQL) y el EXISTS de la lista blanca.
//
// Todo dentro de una transacción que se revierte (no deja filas). Solo corre con TEST_DATABASE_URL.

import { describe, it, expect, vi, afterAll } from 'vitest';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { sql, type SQL } from 'drizzle-orm';
import { condicionImpuesto, parsearCilindraje } from '@operaciones/shared-types';

const URL_BASE = process.env.TEST_DATABASE_URL;
const cliente = vi.hoisted(() => ({ sql: null as unknown }));
vi.mock('../../src/db/client.js', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return { db: {}, getPoolStats: () => ({}) };
  const schema = await import('../../src/db/schema.js');
  const conexion = postgres(url, { max: 2, onnotice: () => {} });
  cliente.sql = conexion;
  return { db: drizzle(conexion, { schema }), getPoolStats: () => ({}) };
});
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

class Revertir extends Error {}
type Db = typeof import('../../src/db/client.js')['db'];

async function enTransaccion(cuerpo: (tx: Db) => Promise<void>): Promise<void> {
  const { db } = await import('../../src/db/client.js');
  await expect(db.transaction(async (tx) => { await cuerpo(tx as unknown as Db); throw new Revertir(); })).rejects.toBeInstanceOf(Revertir);
}

const SERVICIOS = [null, '', 'PUBLICO', 'Público', 'publico', 'Servicio Público', 'SERVICIO   PUBLICO', '  público  ', 'PÚBLICO',
  'Particular', 'PARTICULAR', 'Oficial', 'Publico Especial', 'Servicio'];
const CILINDRAJES = [null, '', '   ', '0', '00', '1', '110', '125', '0125', '125.0', '125.4', '125,4', '124.59', '124,59', '126',
  '1.598', '12.000', '125.000', '1,598', '99 cc', '110CC', '110 c.c.', '150CM3', ' 100 cc ', 'N/A', 'abc', '1.2.3',
  '12.345.678', '1.5', '0.5', '125.', '.5', '١٢٥'];

interface Caso { tipoServicio: string | null; claseEnListaBlanca: boolean; cilindraje: string | null; factura: string | null }

function casos(): Caso[] {
  const out: Caso[] = [];
  for (const tipoServicio of SERVICIOS) {
    for (const claseEnListaBlanca of [true, false]) {
      for (const factura of ['FV-1', null, '']) out.push({ tipoServicio, claseEnListaBlanca, cilindraje: '110', factura });
    }
  }
  for (const cilindraje of CILINDRAJES) {
    for (const claseEnListaBlanca of [true, false]) {
      for (const factura of ['FV-1', null]) out.push({ tipoServicio: 'Particular', claseEnListaBlanca, cilindraje, factura });
    }
  }
  return out;
}

describe.skipIf(!URL_BASE)('condición del impuesto — paridad SQL ↔ JS (Postgres real)', () => {
  afterAll(async () => { await (cliente.sql as postgres.Sql | null)?.end(); });

  it('`exprCondicionImpuesto` da la misma condición que `condicionImpuesto()` en toda la tabla de casos', async () => {
    const { exprCondicionImpuesto } = await import('../../src/modules/flito-impuestos/flito-impuestos.condicion.js');
    const lista = casos();
    const filas = lista.map((c, i) => sql`(${i}::int, ${c.tipoServicio}::text, ${c.claseEnListaBlanca}::boolean, ${c.cilindraje}::text, ${c.factura}::text)`);
    const expr = exprCondicionImpuesto({
      tipoServicio: sql.raw('x.ts'), claseEnListaBlanca: sql.raw('x.lb'), cilindraje: sql.raw('x.cc'), facturaVentaFlitId: sql.raw('x.fv'),
    });
    await enTransaccion(async (tx) => {
      const res = await tx.execute(sql`SELECT x.i AS i, ${expr} AS c FROM (VALUES ${sql.join(filas, sql`, `)}) AS x(i, ts, lb, cc, fv) ORDER BY x.i`);
      const porSql = (res as unknown as { i: number; c: string }[]).map((r) => r.c);
      const porJs = lista.map((c) => condicionImpuesto({
        tipoServicio: c.tipoServicio, claseEnListaBlanca: c.claseEnListaBlanca, cilindraje: c.cilindraje,
        tieneFacturaVenta: c.factura != null && c.factura !== '',
      }).condicion);
      const divergencias = lista.map((c, i) => ({ ...c, sql: porSql[i], js: porJs[i] })).filter((d) => d.sql !== d.js);
      expect(divergencias).toEqual([]);
      expect(porSql).toHaveLength(lista.length);
      // Guardarraíl contra la paridad por vacuidad: las cuatro condiciones aparecen en la tabla.
      expect(new Set(porSql)).toEqual(new Set(['habilitado', 'no_aplica', 'verificar', 'sin_factura']));
    });
  });

  it('el cilindraje que lee el SQL es el de `parsearCilindraje` (frontera de 125 y de 1)', async () => {
    const { exprCondicionImpuesto } = await import('../../src/modules/flito-impuestos/flito-impuestos.condicion.js');
    // Con clase en la lista y factura: no_aplica ⇔ 1 ≤ cc ≤ 125; verificar ⇔ cc nulo o < 1; habilitado ⇔ cc > 125.
    await enTransaccion(async (tx) => {
      for (const cc of CILINDRAJES) {
        const expr = exprCondicionImpuesto({
          tipoServicio: sql`'Particular'::text`, claseEnListaBlanca: sql`true`, cilindraje: sql`${cc}::text`, facturaVentaFlitId: sql`'FV'::text`,
        });
        const [r] = (await tx.execute(sql`SELECT ${expr} AS c`)) as unknown as { c: string }[];
        const n = parsearCilindraje(cc);
        const esperado = n == null || n < 1 ? 'verificar' : n <= 125 ? 'no_aplica' : 'habilitado';
        expect(r.c, `cilindraje ${JSON.stringify(cc)} (JS lee ${n})`).toBe(esperado);
      }
    });
  });

  it('normalización de la clase y EXISTS de la lista blanca: variantes de escritura casan con la fila guardada', async () => {
    const { normalizarClaseSql, claseEnListaBlancaSql } = await import('../../src/modules/flito-impuestos/flito-impuestos.condicion.js');
    const norm = async (tx: Db, v: string | null) =>
      ((await tx.execute(sql`SELECT ${normalizarClaseSql(sql`${v}::text`)} AS n`)) as unknown as { n: string | null }[])[0].n;
    const enLista = async (tx: Db, v: string | null) =>
      ((await tx.execute(sql`SELECT ${claseEnListaBlancaSql(sql`${v}::text` as SQL)} AS b`)) as unknown as { b: boolean }[])[0].b;
    await enTransaccion(async (tx) => {
      expect(await norm(tx, '  motocicleta ')).toBe('MOTOCICLETA');
      expect(await norm(tx, 'Motocícleta')).toBe('MOTOCICLETA');
      expect(await norm(tx, 'MOTO   CARRO')).toBe('MOTO CARRO');
      expect(await norm(tx, 'cuatrimotó\tligera')).toBe('CUATRIMOTO LIGERA');
      expect(await norm(tx, null)).toBeNull();

      // La lista puede venir con o sin MOTOCICLETA según el ambiente: se fija dentro de la transacción revertida.
      await tx.execute(sql`DELETE FROM flito_impuesto_clases_bajo_cilindraje`);
      await tx.execute(sql`INSERT INTO flito_impuesto_clases_bajo_cilindraje (clase) VALUES (${normalizarClaseSql(sql`${' Motocicléta '}::text`)})`);
      expect(await enLista(tx, 'MOTOCICLETA')).toBe(true);
      expect(await enLista(tx, 'motocicleta  ')).toBe(true);
      expect(await enLista(tx, 'Motocícleta')).toBe(true);
      expect(await enLista(tx, 'AUTOMOVIL')).toBe(false);
      expect(await enLista(tx, null)).toBe(false);
      // Lista vacía: apaga la regla de motos (decisión 7).
      await tx.execute(sql`DELETE FROM flito_impuesto_clases_bajo_cilindraje`);
      expect(await enLista(tx, 'MOTOCICLETA')).toBe(false);
    });
  });
});
