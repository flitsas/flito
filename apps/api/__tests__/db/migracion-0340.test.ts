// Épica #14782 (ADR-0057) — Migraciones 0339 (tablas del lote «entregado» para FLIT 2), 0340 (permisos: siembra
// «Generar lotes para FLIT 2» y «Ver lotes para FLIT 2» y las calca a quien podía «Entregar trámites» —roles y
// excepciones de usuario, forma de la 0336—) y 0341 (retira `accion.tramites.entregar` y lo que quedara de la
// compuerta; forma de la 0243, para que el pliegue del mundo plano la vea como retiro).
//
// Se afirma «0339 → 0340 → 0341 consecutivas» y NUNCA «la 0341 es la última».

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import { ACCIONES_ARBOL } from '../../src/modules/permisos/arbol/expansion.js';
import { PAGE_GROUPS, PAGES, ROLE_DEFAULT_PAGES } from '@operaciones/shared-types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, '../../src/db/migrations');
const A_0339 = '0339_flito_lotes_cambio_estado.sql';
const A_0340 = '0340_permisos_lotes_entrega.sql';
const A_0341 = '0341_permisos_retiro_entregar_compuerta.sql';
const SQL_0339 = readFileSync(path.join(DIR, A_0339), 'utf8');
const SQL_0340 = readFileSync(path.join(DIR, A_0340), 'utf8');
const SQL_0341 = readFileSync(path.join(DIR, A_0341), 'utf8');
const sinComentarios = (sql: string) => sql.replace(/--[^\n]*/g, '');
const SIN_COMENTARIOS = sinComentarios(SQL_0340);
const SQLS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const GENERAR = 'accion.tramites.generar_lote_entrega';
const VER = 'accion.tramites.ver_lotes_entrega';

describe('0339/0340/0341 — análisis estático', () => {
  it('sin BEGIN/COMMIT; números únicos; 0339 → 0340 → 0341 consecutivas (el retiro corre después del calco)', () => {
    for (const [a, sql] of [[A_0339, SQL_0339], [A_0340, SQL_0340], [A_0341, SQL_0341]] as const) {
      expect(scanForTxControl(a, sql)).toEqual([]);
      expect(SQLS.filter((f) => f.startsWith(a.slice(0, 5)))).toEqual([a]);
    }
    expect(SQLS[SQLS.indexOf(A_0340) - 1]).toBe(A_0339);
    expect(SQLS[SQLS.indexOf(A_0341) - 1]).toBe(A_0340);
  });

  it('0339 es idempotente y trae el estado `anulado` con su autor (R2)', () => {
    expect(SQL_0339).not.toMatch(/CREATE TABLE (?!IF NOT EXISTS)/);
    expect(SQL_0339).not.toMatch(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/);
    expect(SQL_0339).toMatch(/'anulado'/);
    expect(SQL_0339).toMatch(/anulado_por_id\s+integer REFERENCES users\(id\)/);
  });

  it.each([[A_0340, SQL_0340, '0340'], [A_0341, SQL_0341, '0341']])('%s: cabecera (archivo, Épica, autor), DO etiquetado, sin `$$` sin etiqueta', (a, sql, n) => {
    expect(sql.split('\n')[0]).toBe(`-- ${a}`);
    expect(sql).toMatch(/^-- Autor: /m);
    expect(sql).toMatch(/Épica #14782/);
    expect(sql).toMatch(new RegExp(`DO \\$resumen_${n}\\$`));
    expect(sql).toMatch(new RegExp(`END \\$resumen_${n}\\$;`));
    expect(sinComentarios(sql)).not.toMatch(/\$\$/);
  });

  it('0340: siembra bajo pagina.flito_tramites (80 y 110) y calca desde entregar (rol, conceder, revocar), sin borrar nada', () => {
    expect(SQL_0340).toMatch(new RegExp(`\\('${GENERAR}', 'tramites', 'Generar lotes para FLIT 2'[^\\n]*'accion', 'pagina\\.flito_tramites', '3', '80'\\)`));
    expect(SQL_0340).toMatch(new RegExp(`\\('${VER}', 'tramites', 'Ver lotes para FLIT 2'[^\\n]*'accion', 'pagina\\.flito_tramites', '3', '110'\\)`));
    expect(SQL_0340).toContain(`('auditor', '${VER}')`);
    expect(SQL_0340).not.toContain(`('auditor', '${GENERAR}')`);
    expect([...SIN_COMENTARIOS.matchAll(/funcion_codigo = 'accion\.tramites\.entregar'/g)]).toHaveLength(3);
    expect(SIN_COMENTARIOS).not.toMatch(/\bDELETE\b|\bDROP\b|\bALTER\b/);
  });

  it('0341: solo DELETE (forma de la 0243), de las tres tablas, de «Entregar» y la compuerta', () => {
    const s = sinComentarios(SQL_0341);
    expect(s).not.toMatch(/\bINSERT\b|\bUPDATE\b|\bDROP\b|\bALTER\b/);
    for (const t of ['permisos_usuario_funcion WHERE funcion_codigo', 'permisos_rol_funcion WHERE funcion_codigo', 'permisos_funciones WHERE codigo']) {
      expect(s).toMatch(new RegExp(`DELETE FROM ${t} IN \\('accion\\.tramites\\.entregar', 'tramites\\.tramite\\.entregar',`));
    }
    expect([...s.matchAll(/'pagina\.flito_compuerta'/g)].length).toBeGreaterThanOrEqual(3);
  });
});

describe('0340 — el código que la acompaña', () => {
  it('el árbol trae las dos acciones nuevas y ya no la de Entregar; «Ver» es de lectura', () => {
    expect(ACCIONES_ARBOL[GENERAR]).toBeDefined();
    expect(ACCIONES_ARBOL[VER]).toMatchObject({ lectura: true });
    expect(ACCIONES_ARBOL['accion.tramites.entregar']).toBeUndefined();
  });

  // Épica #14782, PR2: la clave `PAGES.flito_compuerta` se borró con la pantalla web (en el PR1 se conservaba).
  it('la compuerta sale del menú, de las páginas del auditor y de `PAGES`', () => {
    expect(Object.keys(PAGES)).not.toContain('flito_compuerta');
    expect(PAGE_GROUPS.some((g) => (g.pages as readonly string[]).includes('flito_compuerta'))).toBe(false);
    expect(Object.values(ROLE_DEFAULT_PAGES).some((ps) => (ps as readonly string[]).includes('flito_compuerta'))).toBe(false);
  });
});

const URL_BASE = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL_BASE)('0339 + 0340 + 0341 — aplicar ×2 sobre BD ya migrada (P6)', () => {
  let sql: postgres.Sql;
  const ROLLBACK = Symbol('rollback');

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} }); });
  afterAll(async () => { await sql?.end(); });

  it('admin las dos, auditor solo ver; calco a rol y a usuarios (conceder/revocar); entregar retirado; 2.ª pasada sin cambios', async () => {
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(SQL_0339);
        await tx.unsafe(SQL_0339);
        // Estado de partida de develop: la acción de Entregar, un rol que la tiene y dos excepciones de usuario.
        await tx`INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden)
          VALUES ('accion.tramites.entregar', 'tramites', 'Entregar trámites', 'x', 'accion', 'pagina.flito_tramites', '3', '80')
          ON CONFLICT (codigo) DO NOTHING`;
        await tx`INSERT INTO permisos_roles (codigo, nombre) VALUES ('rol_0340_ent', 'Rol 0340 entrega'), ('rol_0340_no', 'Rol 0340 sin') ON CONFLICT DO NOTHING`;
        await tx`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES ('rol_0340_ent', 'accion.tramites.entregar') ON CONFLICT DO NOTHING`;
        const [uc] = await tx`INSERT INTO users (username, name, password_hash, role, active) VALUES ('u_0340_conceder', 'U', 'h', 'rol_0340_no', true) RETURNING id`;
        const [ur] = await tx`INSERT INTO users (username, name, password_hash, role, active) VALUES ('u_0340_revocar', 'U', 'h', 'rol_0340_ent', true) RETURNING id`;
        await tx`INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
          VALUES (${uc!.id}, 'accion.tramites.entregar', 'conceder'), (${ur!.id}, 'accion.tramites.entregar', 'revocar')`;

        await tx.unsafe(SQL_0340);
        await tx.unsafe(SQL_0341);
        const foto = async () => (await tx<{ f: string }[]>`
          SELECT 'r:' || rol_codigo || ':' || funcion_codigo AS f FROM permisos_rol_funcion WHERE funcion_codigo LIKE 'accion.tramites.%lote%'
          UNION ALL SELECT 'u:' || user_id || ':' || funcion_codigo || ':' || efecto FROM permisos_usuario_funcion WHERE funcion_codigo LIKE 'accion.tramites.%lote%'
          ORDER BY 1`).map((r) => r.f);
        const primera = await foto();
        await tx.unsafe(SQL_0340);
        await tx.unsafe(SQL_0341);
        expect(await foto()).toEqual(primera);

        const de = async (rol: string) => (await tx<{ f: string }[]>`SELECT funcion_codigo AS f FROM permisos_rol_funcion
          WHERE rol_codigo = ${rol} AND funcion_codigo IN (${GENERAR}, ${VER}) ORDER BY 1`).map((r) => r.f);
        expect(await de('admin')).toEqual([GENERAR, VER]);
        const hayAuditor = (await tx`SELECT 1 FROM permisos_roles WHERE codigo = 'auditor'`).length > 0;
        expect(await de('auditor')).toEqual(hayAuditor ? [VER] : []);
        expect(await de('rol_0340_ent')).toEqual([GENERAR, VER]);
        expect(await de('rol_0340_no')).toEqual([]);
        const usu = async (id: number) => (await tx<{ f: string }[]>`SELECT funcion_codigo || ':' || efecto AS f FROM permisos_usuario_funcion
          WHERE user_id = ${id} ORDER BY 1`).map((r) => r.f);
        expect(await usu(uc!.id as number)).toEqual([`${GENERAR}:conceder`, `${VER}:conceder`]);
        expect(await usu(ur!.id as number)).toEqual([`${GENERAR}:revocar`, `${VER}:revocar`]);
        expect(await tx`SELECT 1 FROM permisos_funciones WHERE codigo IN ('accion.tramites.entregar', 'pagina.flito_compuerta')`).toHaveLength(0);
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  });
});
