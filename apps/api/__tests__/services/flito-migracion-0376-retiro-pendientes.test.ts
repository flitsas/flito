// Bug #15126 — Test ESTÁTICO de la migración 0376 (limpieza de pendientes de trámites Entregado/Aprobado).
//
// El comportamiento real (alcance, clasificación, rastro, idempotencia) se verificó aplicando el SQL dos veces contra la
// BD local; aquí se fijan las invariantes que NO deben cambiar en silencio y que no dependen de tener Postgres:
// compatibilidad con el runner y con PDN (`flito_app`), el candado compartido con el arranque, el alcance sin filtro de
// fecha, que solo se borre lo `borrable` y que cada borrado deje rastro.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ESTADOS_FLIT_ADMITEN_CARGA, ESTADOS_FLIT_CON_SOPORTES } from '../../src/modules/flito-tramites/flito-tramites.soportes.js';

const DIR = join(import.meta.dirname, '../../src/db/migrations');
const ARCHIVO = '0376_retirar_soportes_pendientes_entregado_aprobado.sql';
const sql = readFileSync(join(DIR, ARCHIVO), 'utf8');
/** El SQL sin comentarios de línea: las aserciones de «no contiene» no deben saltar por la prosa de la cabecera. */
const codigo = sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');

describe('migración 0376 — compatibilidad con el runner y con PDN', () => {
  it('el número es único y secuencial (sin colisión ni hueco con las vecinas)', () => {
    const numeros = readdirSync(DIR).filter((f) => /^\d{4}_.+\.sql$/.test(f)).map((f) => f.slice(0, 4));
    expect(numeros.filter((n) => n === '0376')).toHaveLength(1);
    expect(numeros).toContain('0375');
  });

  it('sin BEGIN/COMMIT propios (ADR-DB-001) ni nada que exija ser dueño o membresía de postgres (corre como flito_app)', () => {
    expect(codigo).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im); // el `BEGIN` sin `;` es el del bloque DO de PL/pgSQL
    expect(codigo).not.toMatch(/\bOWNER\s+TO\b|\bSET\s+ROLE\b|\bSET\s+SESSION\s+AUTHORIZATION\b|\bGRANT\b|\bCREATE\s+(ROLE|EXTENSION)\b/i);
  });

  it('las tablas temporales son ON COMMIT DROP (no sobreviven a la tx del runner)', () => {
    const temporales = codigo.match(/CREATE TEMP TABLE/gi) ?? [];
    expect(temporales.length).toBe(2);
    expect(codigo.match(/ON COMMIT DROP/gi)).toHaveLength(2);
  });

  it('toma el candado EXCLUSIVO del arranque con la misma clave que el sync/retiro', () => {
    const fuente = readFileSync(join(import.meta.dirname, '../../src/modules/flito-sync/flito-sync.service.ts'), 'utf8');
    const clave = /CLAVE_CANDADO_ARRANQUE = '([^']+)'/.exec(fuente)?.[1];
    expect(clave).toBeTruthy();
    expect(codigo).toContain(`pg_advisory_xact_lock(hashtext('${clave}'))`);
    expect(codigo).not.toContain('pg_advisory_xact_lock_shared');
  });
});

describe('migración 0376 — alcance y borrado', () => {
  it('el alcance es Entregado/Aprobado vivo, sin filtro de fecha: lo que `ESTADOS_FLIT_ADMITEN_CARGA` agrega a Asignado', () => {
    const entregadoAprobado = ESTADOS_FLIT_ADMITEN_CARGA.filter((e) => !(ESTADOS_FLIT_CON_SOPORTES as readonly string[]).includes(e));
    expect([...entregadoAprobado].sort()).toEqual(['aprobado', 'entregado']);
    expect(codigo).toContain("IN ('entregado', 'aprobado')");
    expect(codigo).toContain("t.estado IS DISTINCT FROM 'anulado'");
    expect(codigo).not.toMatch(/fecha_creacion_flit|make_timestamptz|created_at\s*>=/i);
  });

  it('el SOAT solo se retira si ningún trámite vivo que lo enlaza está en Asignado y es de origen `tramite`', () => {
    expect(codigo).toMatch(/s\.origen = 'tramite'/);
    expect(codigo).toMatch(/NOT EXISTS \(SELECT 1 FROM flito_tramites t2[\s\S]*?= 'asignado'\)/);
  });

  it('bloquea (FOR UPDATE) antes de clasificar y solo borra lo `borrable`, con el estado `pendiente` revalidado', () => {
    expect(codigo.match(/FOR UPDATE OF [is]/g)).toHaveLength(2);
    expect(codigo).toMatch(/DELETE FROM flito_impuestos i USING _retiro_imp_15126 r\s+WHERE r\.id = i\.id AND r\.clase = 'borrable' AND i\.estado = 'pendiente'/);
    expect(codigo).toMatch(/DELETE FROM flito_soat s USING _retiro_soat_15126 r\s+WHERE r\.id = s\.id AND r\.clase = 'borrable' AND s\.estado = 'pendiente'/);
    for (const clase of ['excepcion', 'conDatos', 'borrable']) expect(codigo).toContain(`'${clase}'`);
    expect(codigo).toContain("'compartido'");
  });

  it('cada borrado deja rastro (historial de estado, historial del trámite y auditoría) ANTES de borrar, sin VIN ni placa', () => {
    const iBorrado = codigo.indexOf('DELETE FROM flito_impuestos');
    for (const rastro of ["INSERT INTO flito_estado_historial", "INSERT INTO flito_tramite_historial", "INSERT INTO audit_logs"]) {
      expect(codigo.indexOf(rastro)).toBeGreaterThan(-1);
      expect(codigo.indexOf(rastro)).toBeLessThan(iBorrado);
    }
    expect(codigo).toContain("'eliminado'");
    expect(codigo).toContain("'delete'::audit_action");
    expect(codigo).toContain('migracion-0376');
    expect(codigo).toContain('Bug #15126');
    expect(codigo).not.toMatch(/\bvin\b|plate|placa/i);
  });

  it('el SOAT desvincula el trámite (soat_id = NULL) después de dejar el historial y antes de borrarlo', () => {
    const hist = codigo.indexOf("'soat_id', t.soat_id::text");
    const desvincula = codigo.indexOf('UPDATE flito_tramites t SET soat_id = NULL');
    const borra = codigo.indexOf('DELETE FROM flito_soat');
    expect(hist).toBeGreaterThan(-1);
    expect(desvincula).toBeGreaterThan(hist);
    expect(borra).toBeGreaterThan(desvincula);
  });
});
