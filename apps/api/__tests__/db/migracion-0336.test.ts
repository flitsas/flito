// Épica #14596, bloque 6 (D7) — Migración 0336: «Administración › Procesos automáticos». Siembra el ítem
// `pagina.procesos_automaticos` y sus dos acciones (generadas desde el código, como la 0321), las reparte a `admin` y
// las CALCA a quien hoy configura la sincronización (roles y excepciones de usuario, forma de la 0240), sin quitarle
// nada. Quien solo tiene `sync.sync.ver_estado` NO recibe nada (decisión humana).
//
// Se afirma «la anterior es 0335_» y NUNCA «la 0336 es la última».

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { scanForTxControl } from '../../src/scripts/db-apply.js';
import {
  sqlRepartoProcesosAutomaticos, sqlSiembraProcesosAutomaticos,
} from '../../src/modules/permisos/arbol/sql-procesos-automaticos.js';
import { ACCIONES_PROCESOS_AUTOMATICOS } from '../../src/modules/permisos/arbol/acciones-procesos-automaticos.js';
import { ACCIONES_ARBOL, CODIGOS_ABSORBIDOS } from '../../src/modules/permisos/arbol/expansion.js';
import {
  FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR, FUNCION_PROCESOS_AUTOMATICOS_VER, PAGE_GROUPS, PAGES, ROLE_DEFAULT_PAGES,
} from '@operaciones/shared-types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVO = '0336_procesos_automaticos_pagina.sql';
const DIR = path.resolve(__dirname, '../../src/db/migrations');
const SQL_0336 = readFileSync(path.join(DIR, ARCHIVO), 'utf8');
const SIN_COMENTARIOS = SQL_0336.replace(/--[^\n]*/g, '');
const SQLS = readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const ORIGENES = /WHERE (o|k)\.funcion_codigo IN \('accion\.tramites\.configurar_sincronizacion', 'tramites\.sincronizacion\.configurar'\)/g;

describe('0336 — análisis estático', () => {
  it('sin BEGIN/COMMIT; DO etiquetado; sin `$$` sin etiqueta; número único; la anterior es la 0335_', () => {
    expect(scanForTxControl(ARCHIVO, SQL_0336)).toEqual([]);
    expect(SQL_0336).toMatch(/DO \$resumen0336\$/);
    expect(SQL_0336).toMatch(/END \$resumen0336\$;/);
    expect(SIN_COMENTARIOS).not.toMatch(/\$\$/);
    expect(SQLS.filter((f) => f.startsWith('0336_'))).toEqual([ARCHIVO]);
    expect(SQLS[SQLS.indexOf(ARCHIVO) - 1]).toMatch(/^0335_/);
  });

  it('la cabecera cumple la convención: archivo, Épica y autor', () => {
    const cabecera = SQL_0336.split('\n').slice(0, 12).join('\n');
    expect(cabecera.split('\n')[0]).toBe(`-- ${ARCHIVO}`);
    expect(cabecera).toMatch(/^-- Autor: /m);
    expect(cabecera).toMatch(/Épica #14596/);
  });

  it('lo pegado entre las marcas «ÁRBOL GENERADO» es EXACTAMENTE la salida del generador', () => {
    const m = /-- ÁRBOL GENERADO \(inicio\)\n([\s\S]*?)\n-- ÁRBOL GENERADO \(fin\)/.exec(SQL_0336);
    expect(m).not.toBeNull();
    expect(m![1]).toBe(`${sqlSiembraProcesosAutomaticos()}\n\n${sqlRepartoProcesosAutomaticos()}`);
  });

  it('siembra el ítem bajo Administración (orden 80) y las dos acciones bajo el ítem; `admin` con la cadena', () => {
    expect(SQL_0336).toContain("('pagina.procesos_automaticos', 'administracion', 'Procesos automáticos'");
    expect(SQL_0336).toMatch(/'pagina', 'menu\.administracion', '2', '80'\)/);
    expect(SQL_0336).toMatch(/\('accion\.procesos_automaticos\.ver', 'administracion', 'Ver los procesos automáticos'[^\n]*'accion', 'pagina\.procesos_automaticos', '3', '10'\)/);
    expect(SQL_0336).toMatch(/\('accion\.procesos_automaticos\.configurar', 'administracion', 'Configurar los procesos automáticos'[^\n]*'accion', 'pagina\.procesos_automaticos', '3', '20'\)/);
    for (const fn of ['accion.procesos_automaticos.configurar', 'accion.procesos_automaticos.ver', 'menu.administracion', 'pagina.procesos_automaticos']) {
      expect(SQL_0336).toContain(`('admin', '${fn}')`);
    }
  });

  it('calca desde la sincronización (acción del árbol y operación absorbida), roles y usuarios; NUNCA desde ver_estado', () => {
    expect([...SIN_COMENTARIOS.matchAll(ORIGENES)]).toHaveLength(3); // rol, conceder y revocar
    expect(SIN_COMENTARIOS).not.toContain('sync.sync.ver_estado');
    expect(SIN_COMENTARIOS).toMatch(/AND k\.efecto = 'conceder'/);
    expect(SIN_COMENTARIOS).toMatch(/SELECT DISTINCT k\.user_id, 'pagina\.procesos_automaticos', 'revocar'/);
  });

  it('aditiva: sin DELETE, sin UPDATE de permisos y sin DROP/ALTER', () => {
    expect(SIN_COMENTARIOS).not.toMatch(/\bDELETE\b|\bDROP\b|\bALTER\b|\bUPDATE permisos/);
    expect(SIN_COMENTARIOS).toMatch(/IF n_pagina <> 1 OR n_acciones <> 2/);
  });
});

describe('0336 — el código que la acompaña', () => {
  it('página en Administración, sin fila de rol por defecto', () => {
    expect(PAGES.procesos_automaticos).toBe('Procesos automáticos');
    expect(PAGE_GROUPS.find((g) => g.label === 'Administración')!.pages).toContain('procesos_automaticos');
    expect(Object.values(ROLE_DEFAULT_PAGES).some((ps) => (ps as readonly string[]).includes('procesos_automaticos'))).toBe(false);
  });

  it('las acciones conceden las operaciones de shared-types; configurar da también la lectura', () => {
    expect(ACCIONES_PROCESOS_AUTOMATICOS['accion.procesos_automaticos.ver']!.operaciones).toEqual([FUNCION_PROCESOS_AUTOMATICOS_VER]);
    expect(ACCIONES_PROCESOS_AUTOMATICOS['accion.procesos_automaticos.configurar']).toMatchObject({
      operaciones: [FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR], apoyo: [FUNCION_PROCESOS_AUTOMATICOS_VER],
    });
    expect(ACCIONES_ARBOL['accion.procesos_automaticos.configurar']).toBeDefined();
  });

  it('`tramites.sincronizacion.configurar` sigue siendo de la sincronización (no la absorbe ninguna acción nueva)', () => {
    const nuevas = Object.values(ACCIONES_PROCESOS_AUTOMATICOS);
    expect(nuevas.flatMap((a) => [...a.operaciones, ...(a.predecesores ?? [])])).not.toContain('tramites.sincronizacion.configurar');
    expect(ACCIONES_ARBOL['accion.tramites.configurar_sincronizacion']!.operaciones).toContain('tramites.sincronizacion.configurar');
    expect(CODIGOS_ABSORBIDOS.has(FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR)).toBe(true);
  });
});

const URL_BASE = process.env.TEST_DATABASE_URL;

describe.skipIf(!URL_BASE)('0336 — aplicar ×2 sobre BD ya migrada (P6)', () => {
  let sql: postgres.Sql;
  const ROLLBACK = Symbol('rollback');

  beforeAll(() => { sql = postgres(URL_BASE!, { max: 1, onnotice: () => {} }); });
  afterAll(async () => { await sql?.end(); });

  it('admin recibe todo; un rol con la sincronización recibe página y acciones; uno con solo ver_estado, nada; la 2a pasada no cambia filas', async () => {
    try {
      await sql.begin(async (tx) => {
        await tx`INSERT INTO permisos_roles (codigo, nombre) VALUES ('rol_0336_sync', 'Rol 0336 sync'), ('rol_0336_ver', 'Rol 0336 ver') ON CONFLICT DO NOTHING`;
        await tx`INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES ('rol_0336_sync', 'accion.tramites.configurar_sincronizacion'), ('rol_0336_ver', 'sync.sync.ver_estado') ON CONFLICT DO NOTHING`;
        await tx.unsafe(SQL_0336);
        const contar = async () => (await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM permisos_rol_funcion WHERE funcion_codigo LIKE '%procesos_automaticos%'`)[0]!.n;
        const primera = await contar();
        await tx.unsafe(SQL_0336);
        expect(await contar()).toBe(primera);
        const de = async (rol: string) => (await tx<{ f: string }[]>`SELECT funcion_codigo AS f FROM permisos_rol_funcion WHERE rol_codigo = ${rol} AND funcion_codigo LIKE '%procesos_automaticos%' ORDER BY 1`).map((r) => r.f);
        const tres = ['accion.procesos_automaticos.configurar', 'accion.procesos_automaticos.ver', 'pagina.procesos_automaticos'];
        expect(await de('admin')).toEqual(tres);
        expect(await de('rol_0336_sync')).toEqual(tres);
        expect(await de('rol_0336_ver')).toEqual([]);
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
  });
});
