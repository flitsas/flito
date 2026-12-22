// Bug #15217 — Migración 0393: evidencia de la lectura y estado del intento automático en `flito_comprobantes`.
// Estática (siempre) y contra PostgreSQL con TEST_DATABASE_URL (tx + ROLLBACK).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, sql as frag } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type postgres from 'postgres';
import { flitoComprobantes } from '../../src/db/schema.js';
import { EXPR_REINTENTO_AUTOMATICO } from '../../src/modules/flito-comprobantes/flito-comprobantes.expr.js';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { abrirBase, enTx, leerMigracion, sembrarAdminActivo, URL_BASE } from '../helpers/base-en-tx.js';

type Tx = postgres.TransactionSql;

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations');
const ARCHIVO = '0393_flito_comprobantes_evidencia_reintento.sql';
const SQL = leerMigracion(ARCHIVO);

describe('0393 — análisis estático', () => {
  it('número único y sin BEGIN/COMMIT', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('0393_'))).toEqual([ARCHIVO]);
    expect(scanForTxControl(ARCHIVO, SQL)).toEqual([]);
  });
  it('`auto_estado` sin DEFAULT y sin relleno a `habilitado`: es lo que deja fuera el acumulado', () => {
    const sentencias = SQL.replace(/--[^\n]*/g, '');
    expect(sentencias).toMatch(/ADD COLUMN IF NOT EXISTS auto_estado varchar\(12\),/);
    expect(sentencias).not.toMatch(/SET auto_estado = 'habilitado'/);
  });
});

describe.skipIf(!URL_BASE)('0393 — contra la base real', () => {
  let sql: ReturnType<typeof abrirBase>;
  beforeAll(() => { sql = abrirBase(); });
  afterAll(async () => { await sql?.end(); });

  /** Un pendiente con el esquema anterior a la 0393 (la columna aún no existe en la transacción). */
  const sembrar = async (tx: Tx, detalle: string | null): Promise<string> => {
    const usuario = await sembrarAdminActivo(tx);
    const [s] = await tx`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, storage_key, hash, tamano_bytes, subido_por_nombre)
      VALUES ('comprobante_pago', 'a.pdf', 'application/pdf', 'k', ${`hash-0393-${detalle ?? 'normal'}`}, 1, 'prueba') RETURNING id`;
    const [c] = await tx`INSERT INTO flito_comprobantes (lote_id, soporte_id, estado, motivo_pendiente, detalle_pendiente, extraccion, subido_por_id, subido_por_nombre)
      VALUES (gen_random_uuid(), ${s!.id as string}, 'pendiente', 'leido', ${detalle}, '{}'::jsonb, ${usuario}, 'prueba') RETURNING id`;
    return c!.id as string;
  };
  const antesDeLa0393 = async (tx: Tx) => {
    await tx.unsafe(`ALTER TABLE flito_comprobantes DROP COLUMN IF EXISTS evidencia, DROP COLUMN IF EXISTS auto_estado,
      DROP COLUMN IF EXISTS auto_evaluado_en, DROP COLUMN IF EXISTS auto_fallos, DROP COLUMN IF EXISTS auto_fallos_internos`);
  };
  const fila = async (tx: Tx, id: string) => (await tx`SELECT evidencia, auto_estado, auto_evaluado_en, auto_fallos, auto_fallos_internos FROM flito_comprobantes WHERE id = ${id}`)[0];

  it('dos veces sin error; la fila previa queda NULL y la desaplicada, bloqueada', async () => {
    await enTx(sql, async (tx) => {
      await antesDeLa0393(tx);
      const previa = await sembrar(tx, null);
      const desaplicada = await sembrar(tx, 'Desaplicado: era de otro trámite');
      for (let i = 0; i < 2; i += 1) {
        await tx.unsafe(SQL);
        expect(await fila(tx, previa)).toEqual({ evidencia: null, auto_estado: null, auto_evaluado_en: null, auto_fallos: 0, auto_fallos_internos: 0 });
        expect((await fila(tx, desaplicada))!.auto_estado).toBe('bloqueado');
      }
      const [idx] = await tx`SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'idx_flito_comprobantes_reintento'`;
      expect(idx!.n).toBe(1);
    });
  }, 60_000);

  it('`reintentoAutomatico` del listado: solo un pendiente habilitado, con motivo de espera, sin tres fallos y sin nada hecho a mano', async () => {
    await enTx(sql, async (tx) => {
      await antesDeLa0393(tx);
      const id = await sembrar(tx, null);
      await tx.unsafe(SQL);
      const consulta = drizzle.mock().select({ v: frag<boolean>`${EXPR_REINTENTO_AUTOMATICO}`.as('v') }).from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).toSQL();
      const elegible = async () => (await tx.unsafe(consulta.sql, consulta.params as string[]))[0]!.v;
      const conCambio = async (cambio: string) => {
        await tx.unsafe(`UPDATE flito_comprobantes SET auto_estado = 'habilitado', motivo_pendiente = 'llave_no_cruza', cruce = NULL, auto_fallos = 0, created_at = now(), extraccion = '{}'::jsonb, extraccion_destino = NULL WHERE id = '${id}'`);
        if (cambio) await tx.unsafe(`UPDATE flito_comprobantes SET ${cambio} WHERE id = '${id}'`);
        return elegible();
      };
      expect(await elegible()).toBe(false); // `auto_estado` NULL: el acumulado
      expect(await conCambio('')).toBe(true);
      expect(await conCambio(`motivo_pendiente = 'destino_no_admite', extraccion = '{"placa":{"valor":"ABC123","confirmadoPor":null}}'`)).toBe(true);
      for (const si of [`auto_fallos_internos = 9, auto_evaluado_en = now()`, `motivo_pendiente = 'cruce_ambiguo'`, `created_at = now() - interval '59 days'`]) expect(await conCambio(si), si).toBe(true);
      for (const no of [
        `created_at = now() - interval '61 days'`,
        `auto_estado = 'bloqueado'`, `motivo_pendiente = 'leido'`, `auto_fallos = 3`, `cruce = 'manual'`,
        `extraccion = '{"placa":{"valor":"ABC123","confirmadoPor":"9"}}'`, `extraccion_destino = '{"placa":{"valor":"ABC123","confirmadoPor":"9"}}'`,
      ]) expect(await conCambio(no), no).toBe(false);
    });
  }, 60_000);

  it('el CHECK rechaza un estado fuera del catálogo', async () => {
    await expect(enTx(sql, async (tx) => {
      await antesDeLa0393(tx);
      const id = await sembrar(tx, null);
      await tx.unsafe(SQL);
      await tx`UPDATE flito_comprobantes SET auto_estado = 'otro' WHERE id = ${id}`;
    })).rejects.toMatchObject({ constraint_name: 'flito_comprobantes_auto_estado_chk' });
  }, 60_000);
});
