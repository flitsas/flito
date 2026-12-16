// Bug #15126 — Migración 0375 (número provisional): siembra la acción «Registrar SOAT o impuesto manualmente»
// (`accion.tramites.registrar_soportes_manual`) bajo `pagina.flito_tramites`, solo para `admin`. Molde: 0324.
// Estática + paridad con el catálogo del código (siempre) y contra PostgreSQL con TEST_DATABASE_URL (tx + ROLLBACK).

process.env.TZ = 'UTC';

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { MIGRACIONES_ANTES_DEL_ARBOL, MIGRACIONES_CON_REPARTO } from '../helpers/permisos-seed-sql.js';
import { catalogoCompleto, repartoDePartida } from '../../src/modules/permisos/catalogo.js';

type Tx = postgres.TransactionSql;

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations');
const ARCHIVO = '0375_permiso_registrar_soportes_manual.sql';
const SQL = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL.replace(/--[^\n]*/g, '');
const ACCION = 'accion.tramites.registrar_soportes_manual';
const PADRE = 'pagina.flito_tramites';

describe('0375 — análisis estático', () => {
  it('cabecera, número único y sin BEGIN/COMMIT', () => {
    expect(SQL.split('\n')[0]).toMatch(/^-- 0375_permiso_registrar_soportes_manual\.sql/);
    expect(SQL).toMatch(/Bug #15126/);
    expect(readdirSync(DIR).filter((f) => f.startsWith('0375_'))).toEqual([ARCHIVO]);
    expect(scanForTxControl(ARCHIVO, SQL)).toEqual([]);
  });

  it('siembra la acción bajo Gestión de trámites (nivel 3, orden 120: al final) y solo se la concede a `admin`', () => {
    expect(SIN_COMENTARIOS).toMatch(new RegExp(`'${ACCION}', 'tramites', 'Registrar SOAT o impuesto manualmente'`));
    expect(SIN_COMENTARIOS).toMatch(new RegExp(`'accion', '${PADRE}', '3', '120'`));
    expect(SIN_COMENTARIOS).toMatch(new RegExp(`\\('admin', '${ACCION}'\\)`));
    expect(SIN_COMENTARIOS).not.toMatch(/auditor/); // no es una acción de lectura
    expect(SIN_COMENTARIOS).toMatch(/JOIN permisos_roles r ON r\.codigo = v\.rol/);
    expect(SIN_COMENTARIOS).toMatch(/ON CONFLICT \(rol_codigo, funcion_codigo\) DO NOTHING/);
  });

  it('entra al pliegue del mundo de hoy, no al plano', () => {
    expect(MIGRACIONES_CON_REPARTO).toContain(ARCHIVO);
    expect(MIGRACIONES_ANTES_DEL_ARBOL).not.toContain(ARCHIVO);
  });

  it('paridad con el catálogo del código: mismos nombre, descripción, padre, nivel y orden; solo `admin` en el reparto', () => {
    const f = catalogoCompleto().find((x) => x.codigo === ACCION);
    expect(f).toBeDefined();
    expect(f).toMatchObject({ tipo: 'accion', padre: PADRE, nivel: 3, orden: 120, nombreNegocio: 'Registrar SOAT o impuesto manualmente' });
    // La descripción del SQL es la del catálogo (el SQL la escribe literal entre comillas simples).
    expect(SQL).toContain(`'${f!.descripcion}'`);
    const reparto = repartoDePartida(catalogoCompleto()).filter(([, codigo]) => codigo === ACCION);
    expect(reparto).toEqual([['admin', ACCION]]);
  });
});

describe.skipIf(!URL_BASE)('0375 — contra la base real', () => {
  let sql: ReturnType<typeof abrirBase>;
  beforeAll(() => { sql = abrirBase(); });
  afterAll(async () => { await sql?.end(); });

  const estado = async (tx: Tx) => {
    const [f] = await tx`SELECT count(*)::int AS n FROM permisos_funciones WHERE codigo = ${ACCION} AND tipo = 'accion' AND padre_codigo = ${PADRE}`;
    const roles = await tx`SELECT rol_codigo FROM permisos_rol_funcion WHERE funcion_codigo = ${ACCION} ORDER BY rol_codigo`;
    return { funcion: f!.n as number, roles: roles.map((r) => r.rol_codigo as string) };
  };

  it('siembra la acción y se la da solo a admin; aplicarla dos veces no cambia nada (idempotente)', async () => {
    await enTx(sql, async (tx) => {
      await tx.unsafe(SQL);
      const una = await estado(tx);
      expect(una).toEqual({ funcion: 1, roles: ['admin'] });
      await tx.unsafe(SQL);
      expect(await estado(tx)).toEqual(una);
    });
  }, 60_000);
});
