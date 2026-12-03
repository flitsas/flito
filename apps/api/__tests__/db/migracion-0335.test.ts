// Épica #14596, bloque 6 — Migración 0335: la verificación de vigencia SOAT vuelve a ser un proceso aparte, con
// su tabla de corridas (`flito_soat_vigencia_corridas`, la forma de la 0177) y su interruptor
// (`flito_soat_vigencia_interruptor`, una fila sembrada APAGADA a las 00:10, como la 0332). Reutiliza la función
// `tramites.sincronizacion.configurar` de la 0217: no siembra funciones ni reparto. Calco de migracion-0332.test.ts.
//
// Se afirma «la anterior es 0334_» (la de reconciliaciones de la Épica #14713, que llegó antes a develop) y NUNCA «la 0335 es la última»: una migración posterior no debe poner
// este test en rojo.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { funcionesDeSql, repartoDeSql } from '../helpers/permisos-seed-sql.js';
import { OPERACIONES_DECLARADAS } from '../../src/modules/permisos/catalogo-operaciones.js';
import { GUARDAS_MEDIDAS } from '../../src/modules/permisos/inventario.generado.js';
import { llaveDe } from '../../src/modules/permisos/inventario-guardas.js';
import { flitoSoatVigenciaCorridas, flitoSoatVigenciaInterruptor } from '../../src/db/schema.js';
import { HORA_DETECTOR_ADQUIRIDO } from '@operaciones/shared-types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO = '0335_flito_soat_vigencia_corridas.sql';
const DIR = path.resolve(__dirname, '../../src/db/migrations');
const SQL_0335 = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL_0335.replace(/--[^\n]*/g, '');
const SQLS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

// Épica #14596, bloque 6 (D7): la guarda pasó a la función propia de «Procesos automáticos» (sembrada en la 0336)
// y la ruta, a su fichero hermano con los mismos paths. Esta migración no cambia: solo la expectativa del catálogo.
const CONFIGURAR = 'procesos_automaticos.corridas.configurar';
const LLAVE = 'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /vigencia-soat/interruptor';
const LLAVE_HORA = 'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /vigencia-soat/hora';

describe('0335 — análisis estático', () => {
  it('sin BEGIN/COMMIT; DO etiquetado; sin `$$` sin etiqueta; número único', () => {
    expect(scanForTxControl(ARCHIVO, SQL_0335)).toEqual([]);
    expect(SQL_0335).toMatch(/DO \$resumen0335\$/);
    expect(SQL_0335).toMatch(/END \$resumen0335\$;/);
    expect(SIN_COMENTARIOS).not.toMatch(/\$\$/);
    expect(SQLS.filter((f) => f.startsWith('0335_'))).toEqual([ARCHIVO]);
  });

  it('la anterior es la 0334_ (reconciliaciones, Épica #14713); nunca «es la última»', () => {
    expect(SQLS[SQLS.indexOf(ARCHIVO) - 1]).toMatch(/^0334_/);
  });

  it('la cabecera cumple la convención del README: archivo, motivo (Épica) y autor', () => {
    const cabecera = SQL_0335.split('\n').slice(0, 12).join('\n');
    expect(cabecera.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(cabecera).toMatch(/^-- Autor: /m);
    expect(cabecera).toMatch(/Épica #14596/);
  });

  it('crea la tabla de corridas con la forma de la 0177: llave única (dia, intento) y CHECK de estado', () => {
    expect(SIN_COMENTARIOS).toMatch(/CREATE TABLE IF NOT EXISTS flito_soat_vigencia_corridas \(/);
    for (const col of [
      /\n\s+id\s+uuid PRIMARY KEY DEFAULT gen_random_uuid\(\),/,
      /\n\s+dia\s+date NOT NULL,/,
      /\n\s+intento\s+smallint NOT NULL,/,
      /\n\s+iniciada_en timestamptz NOT NULL DEFAULT now\(\),/,
      /\n\s+cerrada_en\s+timestamptz,/,
      /\n\s+estado\s+varchar\(10\) NOT NULL DEFAULT 'en_curso',/,
      /\n\s+fallidos\s+integer NOT NULL DEFAULT 0,/,
      /\n\s+motivos\s+jsonb NOT NULL DEFAULT '\{\}'::jsonb,/,
    ]) expect(SIN_COMENTARIOS).toMatch(col);
    expect(SIN_COMENTARIOS).toMatch(
      /CONSTRAINT flito_soat_vigencia_corrida_estado_chk CHECK \(estado IN \('en_curso', 'completa', 'parcial'\)\)/,
    );
    expect(SIN_COMENTARIOS).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_soat_vigencia_corrida_dia_intento\s+ON flito_soat_vigencia_corridas \(dia, intento\);/,
    );
    // Sin las columnas del bloque 5: son del detector.
    expect(SIN_COMENTARIOS).not.toMatch(/\bmanual\b|\badquiridos\b|\blatido_en\b|\bfallo_interno\b/);
  });

  it('crea el interruptor como la 0332: una fila, apagado, 00:10, hora acotada, quién con FK a users', () => {
    expect(SIN_COMENTARIOS).toMatch(/CREATE TABLE IF NOT EXISTS flito_soat_vigencia_interruptor \(/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+id\s+smallint PRIMARY KEY DEFAULT 1,/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+encendido\s+boolean NOT NULL DEFAULT false,/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+hora_corrida\s+time NOT NULL DEFAULT '00:10',/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+updated_by\s+integer NULL REFERENCES users\(id\),/);
    expect(SIN_COMENTARIOS).toMatch(/CONSTRAINT ck_flito_soat_vigencia_interruptor_una_fila CHECK \(id = 1\)/);
    expect(SIN_COMENTARIOS).toMatch(/CONSTRAINT ck_flito_soat_vigencia_interruptor_hora CHECK \(hora_corrida BETWEEN '00:00' AND '19:00'\)/);
  });

  it('el esquema Drizzle declara las dos tablas con sus columnas, el índice y los CHECK', () => {
    const c = getTableConfig(flitoSoatVigenciaCorridas);
    expect(c.name).toBe('flito_soat_vigencia_corridas');
    expect(c.columns.map((x) => x.name).sort()).toEqual([
      'cambiaron', 'cerrada_en', 'dia', 'estado', 'fallidos', 'id', 'iniciada_en', 'intento', 'motivos', 'total', 'verificados',
    ]);
    expect(c.indexes.map((i) => i.config.name)).toEqual(['uq_flito_soat_vigencia_corrida_dia_intento']);
    expect(c.indexes[0]!.config.unique).toBe(true);
    expect(c.checks.map((x) => x.name)).toEqual(['flito_soat_vigencia_corrida_estado_chk']);

    const i = getTableConfig(flitoSoatVigenciaInterruptor);
    expect(i.name).toBe('flito_soat_vigencia_interruptor');
    expect(i.columns.map((x) => x.name).sort()).toEqual(['encendido', 'hora_corrida', 'id', 'updated_at', 'updated_by']);
    expect(i.columns.find((x) => x.name === 'encendido')!.default).toBe(false);
    expect(i.columns.find((x) => x.name === 'hora_corrida')!.default).toBe('00:10');
    expect(i.checks.map((x) => x.name).sort()).toEqual([
      'ck_flito_soat_vigencia_interruptor_hora', 'ck_flito_soat_vigencia_interruptor_una_fila',
    ]);
    expect(i.foreignKeys).toHaveLength(1);
  });

  it('siembra la fila APAGADA a las 00:10 con ON CONFLICT DO NOTHING; aditiva (sin DROP, ALTER, DELETE ni UPDATE)', () => {
    expect(SIN_COMENTARIOS).toMatch(
      /INSERT INTO flito_soat_vigencia_interruptor \(id, encendido, hora_corrida\) VALUES \(1, false, '00:10'\)\s*ON CONFLICT \(id\) DO NOTHING;/,
    );
    expect(SIN_COMENTARIOS).not.toMatch(/DO UPDATE/);
    expect(SIN_COMENTARIOS).not.toMatch(/\bDELETE\b|\bDROP\b|\bALTER\b|\bUPDATE\b/);
  });

  it('no siembra funciones ni reparto: reutiliza la de la 0217', () => {
    expect(funcionesDeSql([SQL_0335]).size).toBe(0);
    expect(repartoDeSql([SQL_0335]).size).toBe(0);
    expect(SIN_COMENTARIOS).not.toMatch(/permisos_funciones|permisos_rol_funcion/);
  });

  it.each([LLAVE, LLAVE_HORA])('%s está en el catálogo con la función y los textos de «Procesos automáticos» (D7), y en la foto con solo admin', (llave) => {
    const op = OPERACIONES_DECLARADAS.find((o) => o.llave === llave);
    expect(op).toBeDefined();
    expect(op!.codigo).toBe(CONFIGURAR);
    expect({ nombre: op!.nombre, descripcion: op!.descripcion }).toEqual({
      nombre: 'Configurar los procesos automáticos',
      descripcion: 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.',
    });
    const g = GUARDAS_MEDIDAS.find((x) => llaveDe(x) === llave);
    expect(g).toBeDefined();
    expect(g!.heredada).toBe(false);
    expect([...g!.roles]).toEqual(['admin']);
  });

  it('el rango del CHECK es el mismo que el del detector (HORA_DETECTOR_ADQUIRIDO de shared-types)', () => {
    expect(SIN_COMENTARIOS).toContain(`BETWEEN '${HORA_DETECTOR_ADQUIRIDO.min}' AND '${HORA_DETECTOR_ADQUIRIDO.max}'`);
  });

  it('resumen que revienta si no hay exactamente una fila', () => {
    expect(SIN_COMENTARIOS).toMatch(/IF n_filas <> 1 THEN\s*RAISE EXCEPTION/);
  });
});

const URL_BASE = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL_BASE)('0335 — aplicar ×2 sobre BD ya migrada (P6)', () => {
  let sql: postgres.Sql;
  const ROLLBACK = Symbol('rollback');

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} }); });
  afterAll(async () => { await sql?.end(); });

  it('la segunda pasada no duplica ni pisa lo cambiado; los CHECK y la llave única se cumplen', async () => {
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(SQL_0335);
        await tx`UPDATE flito_soat_vigencia_interruptor SET encendido = true, hora_corrida = '02:00' WHERE id = 1`;
        await tx`INSERT INTO flito_soat_vigencia_corridas (dia, intento) VALUES ('2026-12-03', 1)`;
        await tx.unsafe(SQL_0335);
        const filas = await tx<{ id: number; encendido: boolean; hora: string }[]>`SELECT id, encendido, hora_corrida::text AS hora FROM flito_soat_vigencia_interruptor`;
        expect(filas).toEqual([{ id: 1, encendido: true, hora: '02:00:00' }]);
        await expect(tx.savepoint((sp) => sp`UPDATE flito_soat_vigencia_interruptor SET hora_corrida = '19:01' WHERE id = 1`))
          .rejects.toMatchObject({ code: '23514' });
        await expect(tx.savepoint((sp) => sp`INSERT INTO flito_soat_vigencia_interruptor (id) VALUES (2)`))
          .rejects.toMatchObject({ code: '23514' });
        await expect(tx.savepoint((sp) => sp`INSERT INTO flito_soat_vigencia_corridas (dia, intento) VALUES ('2026-12-03', 1)`))
          .rejects.toMatchObject({ code: '23505' });
        await expect(tx.savepoint((sp) => sp`INSERT INTO flito_soat_vigencia_corridas (dia, intento, estado) VALUES ('2026-12-03', 2, 'otro')`))
          .rejects.toMatchObject({ code: '23514' });
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  });
});
