// Épica #14596, bloque 3 — Migración 0332: tabla `flito_adquirido_detector_interruptor` (una fila, sembrada
// APAGADA a las 00:10; `hora_corrida` acotada a 00:00–19:00). Reutiliza la función
// `tramites.sincronizacion.configurar` de la 0217: no siembra funciones ni
// reparto. Calco reducido de migracion-0217.test.ts.
//
// Se afirma «la anterior es 0331_» y NUNCA «la 0332 es la última»: una migración posterior no debe poner
// este test en rojo. El número es PROVISIONAL (se asigna el libre al integrar): si cambia, se renombra el
// archivo, `ARCHIVO`, la etiqueta del DO y este test.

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
import { flitoAdquiridoDetectorInterruptor } from '../../src/db/schema.js';
import { HORA_DETECTOR_ADQUIRIDO } from '@operaciones/shared-types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO = '0332_flito_adquirido_detector_interruptor.sql';
const DIR = path.resolve(__dirname, '../../src/db/migrations');
const SQL_0332 = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL_0332.replace(/--[^\n]*/g, '');
const SQLS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

// Épica #14596, bloque 6 (D7): la guarda pasó a la función propia de «Procesos automáticos» (sembrada en la 0335)
// y la ruta, a su fichero hermano con los mismos paths. Esta migración no cambia: solo la expectativa del catálogo.
const CONFIGURAR = 'procesos_automaticos.corridas.configurar';
const LLAVE = 'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /detector-adquirido/interruptor';
const LLAVE_HORA = 'flito-sync/flito-sync-procesos-automaticos.routes.ts PUT /detector-adquirido/hora';

describe('0332 — análisis estático', () => {
  it('sin BEGIN/COMMIT; DO etiquetado; sin `$$` sin etiqueta; número único', () => {
    expect(scanForTxControl(ARCHIVO, SQL_0332)).toEqual([]);
    expect(SQL_0332).toMatch(/DO \$resumen0332\$/);
    expect(SQL_0332).toMatch(/END \$resumen0332\$;/);
    expect(SIN_COMENTARIOS).not.toMatch(/\$\$/);
    expect(SQLS.filter((f) => f.startsWith('0332_'))).toEqual([ARCHIVO]);
  });

  it('la anterior es la 0331_ (backfill de vehículo desde FLIT, Épica #14713); nunca «es la última»', () => {
    expect(SQLS[SQLS.indexOf(ARCHIVO) - 1]).toMatch(/^0331_/);
  });

  it('la cabecera cumple la convención del README: archivo, motivo (Épica) y autor', () => {
    const cabecera = SQL_0332.split('\n').slice(0, 12).join('\n');
    expect(cabecera.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(cabecera).toMatch(/^-- Autor: /m);
    expect(cabecera).toMatch(/Épica #14596/);
  });

  it('crea la tabla del diseño: id smallint PK con CHECK id = 1, encendido NOT NULL DEFAULT false, quién con FK a users', () => {
    expect(SIN_COMENTARIOS).toMatch(/CREATE TABLE IF NOT EXISTS flito_adquirido_detector_interruptor \(/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+id\s+smallint PRIMARY KEY DEFAULT 1,/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+encendido\s+boolean NOT NULL DEFAULT false,/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+hora_corrida\s+time NOT NULL DEFAULT '00:10',/);
    expect(SIN_COMENTARIOS).toMatch(/CONSTRAINT ck_flito_adquirido_detector_interruptor_hora CHECK \(hora_corrida BETWEEN '00:00' AND '19:00'\)/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+updated_at\s+timestamptz NULL,/);
    expect(SIN_COMENTARIOS).toMatch(/\n\s+updated_by\s+integer NULL REFERENCES users\(id\),/);
    expect(SIN_COMENTARIOS).toMatch(/CONSTRAINT ck_flito_adquirido_detector_interruptor_una_fila CHECK \(id = 1\)/);
  });

  it('el esquema Drizzle declara las mismas columnas, el default apagado y el CHECK', () => {
    const cfg = getTableConfig(flitoAdquiridoDetectorInterruptor);
    expect(cfg.name).toBe('flito_adquirido_detector_interruptor');
    expect(cfg.columns.map((c) => c.name).sort()).toEqual(['encendido', 'hora_corrida', 'id', 'updated_at', 'updated_by']);
    expect(cfg.columns.find((c) => c.name === 'id')!.primary).toBe(true);
    const encendido = cfg.columns.find((c) => c.name === 'encendido')!;
    expect(encendido.notNull).toBe(true);
    expect(encendido.default).toBe(false);
    const hora = cfg.columns.find((c) => c.name === 'hora_corrida')!;
    expect(hora.notNull).toBe(true);
    expect(hora.default).toBe('00:10');
    expect(cfg.checks.map((c) => c.name).sort()).toEqual([
      'ck_flito_adquirido_detector_interruptor_hora', 'ck_flito_adquirido_detector_interruptor_una_fila',
    ]);
    expect(cfg.foreignKeys).toHaveLength(1);
  });

  it('siembra la fila APAGADA a las 00:10 con ON CONFLICT DO NOTHING (la 2a pasada no pisa lo cambiado)', () => {
    expect(SIN_COMENTARIOS).toMatch(
      /INSERT INTO flito_adquirido_detector_interruptor \(id, encendido, hora_corrida\) VALUES \(1, false, '00:10'\)\s*ON CONFLICT \(id\) DO NOTHING;/,
    );
    expect(SIN_COMENTARIOS).not.toMatch(/DO UPDATE/);
    expect(SIN_COMENTARIOS).not.toMatch(/\bDELETE\b|\bDROP\b|\bALTER\b|\bUPDATE\b/);
  });

  it('no siembra funciones ni reparto: reutiliza la de la 0217', () => {
    expect(funcionesDeSql([SQL_0332]).size).toBe(0);
    expect(repartoDeSql([SQL_0332]).size).toBe(0);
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

  it('el rango del CHECK es el mismo que valida la ruta (HORA_DETECTOR_ADQUIRIDO de shared-types)', () => {
    expect(HORA_DETECTOR_ADQUIRIDO).toEqual({ min: '00:00', max: '19:00' });
    expect(SIN_COMENTARIOS).toContain(`BETWEEN '${HORA_DETECTOR_ADQUIRIDO.min}' AND '${HORA_DETECTOR_ADQUIRIDO.max}'`);
  });

  it('resumen que revienta si no hay exactamente una fila', () => {
    expect(SIN_COMENTARIOS).toMatch(/IF n_filas <> 1 THEN\s*RAISE EXCEPTION/);
  });
});

const URL_BASE = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL_BASE)('0332 — aplicar ×2 sobre BD ya migrada (P6)', () => {
  let sql: postgres.Sql;
  const ROLLBACK = Symbol('rollback');

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} }); });
  afterAll(async () => { await sql?.end(); });

  it('la segunda pasada no duplica ni pisa lo cambiado; los CHECK impiden otra fila y una hora fuera de rango', async () => {
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(SQL_0332);
        await tx`UPDATE flito_adquirido_detector_interruptor SET encendido = true, hora_corrida = '06:00' WHERE id = 1`;
        await tx.unsafe(SQL_0332);
        const filas = await tx<{ id: number; encendido: boolean; hora: string }[]>`SELECT id, encendido, hora_corrida::text AS hora FROM flito_adquirido_detector_interruptor`;
        expect(filas).toEqual([{ id: 1, encendido: true, hora: '06:00:00' }]);
        await expect(tx.savepoint((sp) => sp`UPDATE flito_adquirido_detector_interruptor SET hora_corrida = '19:01' WHERE id = 1`))
          .rejects.toMatchObject({ code: '23514' });
        await expect(tx.savepoint((sp) => sp`UPDATE flito_adquirido_detector_interruptor SET hora_corrida = '19:00' WHERE id = 1`))
          .resolves.toBeDefined();
        await expect(tx.savepoint((sp) => sp`INSERT INTO flito_adquirido_detector_interruptor (id) VALUES (2)`))
          .rejects.toMatchObject({ code: '23514' });
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  });
});
