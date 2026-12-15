// Épica #15055, B3 PR 2 (ADR-0065) — Migración 0374: `financiera` recibe `pagina.flito_logistica` solo si se
// cumplen las cuatro condiciones del ADR. Estática (siempre) + contra PostgreSQL con TEST_DATABASE_URL (tx + ROLLBACK).

process.env.TZ = 'UTC';

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { MIGRACIONES_ANTES_DEL_ARBOL, MIGRACIONES_CON_REPARTO, bloquesInsertSiRolExiste } from '../helpers/permisos-seed-sql.js';
import { catalogoCompleto, repartoDePartida } from '../../src/modules/permisos/catalogo.js';

type Tx = postgres.TransactionSql;

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/db/migrations');
const ARCHIVO = '0374_permiso_financiera_pagina_logistica.sql';
const SQL = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL.replace(/--[^\n]*/g, '');
const PAGINA = 'pagina.flito_logistica';
const ROL = 'financiera';

describe('0374 — análisis estático', () => {
  it('cabecera, número único, sin BEGIN/COMMIT y DO etiquetado', () => {
    expect(SQL.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(SQL).toMatch(/Épica #15055/);
    expect(readdirSync(DIR).filter((f) => f.startsWith('0374_'))).toEqual([ARCHIVO]);
    expect(scanForTxControl(ARCHIVO, SQL)).toEqual([]);
    expect(SIN_COMENTARIOS).toMatch(/DO \$financiera\$/);
    expect(SIN_COMENTARIOS).toMatch(/END \$financiera\$;/);
  });

  it('INSERT con JOIN a permisos_roles (forma que reconoce permisos-seed-sql) y las cuatro condiciones', () => {
    expect(bloquesInsertSiRolExiste(SQL)).toHaveLength(1);
    expect(bloquesInsertSiRolExiste(SQL)[0]).toMatch(/'financiera',\s*'pagina\.flito_logistica'/);
    expect(SIN_COMENTARIOS).toMatch(/accion\.reporte_costos\.ver_listado/);
    expect(SIN_COMENTARIOS).toMatch(/menu\.operaciones/);
    expect(SIN_COMENTARIOS).toMatch(/LIKE 'logistica\.%'/);
    expect(SIN_COMENTARIOS).toMatch(/LIKE 'accion\.logistica\.%'/);
    expect(SIN_COMENTARIOS).toMatch(/permisos_auditoria/);
    expect(SIN_COMENTARIOS).toMatch(/RAISE NOTICE '0374: financiera no recibe la página de Logística/);
  });

  it('entra al pliegue del mundo de hoy, no al plano', () => {
    expect(MIGRACIONES_CON_REPARTO).toContain(ARCHIVO);
    expect(MIGRACIONES_ANTES_DEL_ARBOL).not.toContain(ARCHIVO);
  });

  it('REPARTO_POSTERIOR_AL_ARBOL concede la página a financiera (paridad con la 0374)', () => {
    const reparto = repartoDePartida(catalogoCompleto());
    expect(reparto).toContainEqual([ROL, PAGINA]);
  });
});

describe.skipIf(!URL_BASE)('0374 — contra la base real', () => {
  let sql: ReturnType<typeof abrirBase>;
  beforeAll(() => { sql = abrirBase(); });
  afterAll(async () => { await sql?.end(); });

  const tienePagina = async (tx: Tx) => {
    const [r] = await tx`
      SELECT count(*)::int AS n FROM permisos_rol_funcion
      WHERE rol_codigo = ${ROL} AND funcion_codigo = ${PAGINA}`;
    return r!.n as number;
  };

  /** Condiciones del ADR: reporte + menú, sin logística, sin revocación auditada de la página. */
  const prepararCondiciones = async (tx: Tx) => {
    await tx`DELETE FROM permisos_rol_funcion WHERE rol_codigo = ${ROL} AND funcion_codigo = ${PAGINA}`;
    await tx`DELETE FROM permisos_rol_funcion WHERE rol_codigo = ${ROL}
      AND (funcion_codigo LIKE 'logistica.%' OR funcion_codigo LIKE 'accion.logistica.%')`;
    await tx`
      INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
      SELECT v.rol, v.fn FROM (VALUES
        (${ROL}, 'accion.reporte_costos.ver_listado'),
        (${ROL}, 'menu.operaciones')
      ) AS v(rol, fn)
      JOIN permisos_roles r ON r.codigo = v.rol
      ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING`;
  };

  it('con las cuatro condiciones, agrega la página una vez (idempotente al aplicar ×2)', async () => {
    await enTx(sql, async (tx) => {
      await prepararCondiciones(tx);
      expect(await tienePagina(tx)).toBe(0);
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(1);
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(1);
    });
  }, 60_000);

  it('no actúa sin accion.reporte_costos.ver_listado', async () => {
    await enTx(sql, async (tx) => {
      await prepararCondiciones(tx);
      await tx`DELETE FROM permisos_rol_funcion WHERE rol_codigo = ${ROL} AND funcion_codigo = 'accion.reporte_costos.ver_listado'`;
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(0);
    });
  }, 60_000);

  it('no actúa sin menu.operaciones', async () => {
    await enTx(sql, async (tx) => {
      await prepararCondiciones(tx);
      await tx`DELETE FROM permisos_rol_funcion WHERE rol_codigo = ${ROL} AND funcion_codigo = 'menu.operaciones'`;
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(0);
    });
  }, 60_000);

  it('no actúa si financiera ya tiene alguna logistica.*', async () => {
    await enTx(sql, async (tx) => {
      await prepararCondiciones(tx);
      await tx`
        INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
        SELECT v.rol, v.fn FROM (VALUES (${ROL}, 'logistica.viajes.ver')) AS v(rol, fn)
        JOIN permisos_roles r ON r.codigo = v.rol
        JOIN permisos_funciones f ON f.codigo = v.fn
        ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING`;
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(0);
    });
  }, 60_000);

  it('no actúa si la auditoría registra que le quitaron la página', async () => {
    await enTx(sql, async (tx) => {
      await prepararCondiciones(tx);
      // Misma forma que `guardarCuadro`: `{ conjunto: string[] }` (postgres.js serializa el objeto a jsonb).
      await tx`
        INSERT INTO permisos_auditoria (
          lote_id, entidad, accion, campo, valor_antes, valor_despues, rol_afectado_codigo, origen
        ) VALUES (
          gen_random_uuid(), 'rol_funcion', 'editar', 'conjunto',
          ${tx.json({ conjunto: [PAGINA] })},
          ${tx.json({ conjunto: [] })},
          ${ROL}, 'sistema'
        )`;
      const [match] = await tx`
        SELECT count(*)::int AS n FROM permisos_auditoria
        WHERE entidad = 'rol_funcion' AND rol_afectado_codigo = ${ROL}
          AND valor_antes -> 'conjunto' ? ${PAGINA}
          AND NOT (valor_despues -> 'conjunto' ? ${PAGINA})`;
      expect(match!.n).toBe(1);
      await tx.unsafe(SQL);
      expect(await tienePagina(tx)).toBe(0);
    });
  }, 60_000);
});
