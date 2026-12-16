// Épica #14596, bloque 6b — Migración 0337: desglose del universo de cada intento del detector
// (`total_soat`, `total_derechos`) en `flito_soat_verificacion_corridas`. Calco de migracion-0335.test.ts.
//
// Se afirma «la anterior es 0336_» y NUNCA «la 0337 es la última»: una migración posterior no debe poner
// este test en rojo.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { flitoSoatVerificacionCorridas, flitoSoatVigenciaCorridas } from '../../src/db/schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO = '0337_flito_detector_corrida_desglose.sql';
const DIR = path.resolve(__dirname, '../../src/db/migrations');
const SQL_0337 = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL_0337.replace(/--[^\n]*/g, '');
const SQLS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

describe('0337 — análisis estático', () => {
  it('sin BEGIN/COMMIT; DO etiquetado; sin `$$` sin etiqueta; número único', () => {
    expect(scanForTxControl(ARCHIVO, SQL_0337)).toEqual([]);
    expect(SQL_0337).toMatch(/DO \$desglose0337\$/);
    expect(SQL_0337).toMatch(/END \$desglose0337\$;/);
    expect(SIN_COMENTARIOS).not.toMatch(/\$\$/);
    expect(SQLS.filter((f) => f.startsWith('0337_'))).toEqual([ARCHIVO]);
  });

  it('la anterior es la 0336_; nunca «es la última»', () => {
    expect(SQLS[SQLS.indexOf(ARCHIVO) - 1]).toMatch(/^0336_/);
  });

  it('la cabecera cumple la convención del README: archivo, motivo (Épica) y autor', () => {
    const cabecera = SQL_0337.split('\n').slice(0, 12).join('\n');
    expect(cabecera.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(cabecera).toMatch(/^-- Autor: /m);
    expect(cabecera).toMatch(/Épica #14596/);
  });

  it('añade las dos columnas nullable, sin default, con ADD COLUMN IF NOT EXISTS', () => {
    expect(SIN_COMENTARIOS).toMatch(/ALTER TABLE flito_soat_verificacion_corridas\s+ADD COLUMN IF NOT EXISTS total_soat\s+integer NULL,/);
    expect(SIN_COMENTARIOS).toMatch(/ADD COLUMN IF NOT EXISTS total_derechos integer NULL;/);
    expect(SIN_COMENTARIOS).not.toMatch(/\bDEFAULT\b/);
  });

  it('los CHECK `>= 0` van guardados por pg_constraint (idempotentes)', () => {
    for (const [nombre, col] of [
      ['flito_soat_verif_corrida_total_soat_chk', 'total_soat'],
      ['flito_soat_verif_corrida_total_derechos_chk', 'total_derechos'],
    ]) {
      expect(SIN_COMENTARIOS).toMatch(new RegExp(`WHERE conname = '${nombre}'`));
      expect(SIN_COMENTARIOS).toMatch(new RegExp(`ADD CONSTRAINT ${nombre} CHECK \\(${col} >= 0\\);`));
    }
    expect(SIN_COMENTARIOS.match(/IF NOT EXISTS \(\s*SELECT 1 FROM pg_constraint/g)).toHaveLength(2);
  });

  it('aditiva y sin tocar la tabla de corridas de la vigencia', () => {
    expect(SIN_COMENTARIOS).not.toMatch(/\bDROP\b|\bDELETE\b|\bUPDATE\b|\bINSERT\b/);
    expect(SIN_COMENTARIOS).not.toMatch(/flito_soat_vigencia_corridas/);
  });

  it('el esquema Drizzle declara las columnas nullable y los CHECK; la vigencia no cambia', () => {
    const c = getTableConfig(flitoSoatVerificacionCorridas);
    const soat = c.columns.find((x) => x.name === 'total_soat');
    const derechos = c.columns.find((x) => x.name === 'total_derechos');
    expect(soat).toMatchObject({ notNull: false, hasDefault: false });
    expect(derechos).toMatchObject({ notNull: false, hasDefault: false });
    expect(c.checks.map((x) => x.name)).toEqual(expect.arrayContaining([
      'flito_soat_verif_corrida_total_soat_chk', 'flito_soat_verif_corrida_total_derechos_chk',
    ]));
    const v = getTableConfig(flitoSoatVigenciaCorridas);
    expect(v.columns.map((x) => x.name)).not.toEqual(expect.arrayContaining(['total_soat']));
    expect(v.columns.map((x) => x.name)).not.toEqual(expect.arrayContaining(['total_derechos']));
  });
});

const URL_BASE = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL_BASE)('0337 — aplicar ×2 sobre BD ya migrada (P6)', () => {
  let sql: postgres.Sql;
  const ROLLBACK = Symbol('rollback');

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} }); });
  afterAll(async () => { await sql?.end(); });

  it('la segunda pasada no falla ni pisa lo escrito; NULL se admite y los negativos no', async () => {
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(SQL_0337);
        await tx`INSERT INTO flito_soat_verificacion_corridas (dia, intento, total_soat, total_derechos) VALUES ('1999-01-01', 1, 94, 2332)`;
        await tx`INSERT INTO flito_soat_verificacion_corridas (dia, intento) VALUES ('1999-01-01', 2)`;
        await tx.unsafe(SQL_0337);
        const filas = await tx<{ intento: number; total_soat: number | null; total_derechos: number | null }[]>`
          SELECT intento, total_soat, total_derechos FROM flito_soat_verificacion_corridas WHERE dia = '1999-01-01' ORDER BY intento`;
        expect(filas).toEqual([
          { intento: 1, total_soat: 94, total_derechos: 2332 },
          { intento: 2, total_soat: null, total_derechos: null },
        ]);
        await expect(tx.savepoint((sp) => sp`UPDATE flito_soat_verificacion_corridas SET total_soat = -1 WHERE intento = 1 AND dia = '1999-01-01'`))
          .rejects.toMatchObject({ code: '23514' });
        await expect(tx.savepoint((sp) => sp`UPDATE flito_soat_verificacion_corridas SET total_derechos = -1 WHERE intento = 1 AND dia = '1999-01-01'`))
          .rejects.toMatchObject({ code: '23514' });
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  });
});
