// Épica #15149 (ADR-0067) — permisos de «Drives y secretarías»: la página en el grupo FLITO, el ítem del árbol bajo Operaciones con
// sus dos acciones y operaciones, el reparto (admin + reconducción de quien procesaba Drive de derechos), las guardas de las
// rutas y que la 0385 es exactamente la salida del generador (parte entre marcas).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARBOL_PERMISOS, FUNCION_DRIVES_SECRETARIAS_GESTIONAR, FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS,
  FUNCION_DRIVES_SECRETARIAS_PROCESAR, FUNCION_DRIVES_SECRETARIAS_VER, FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL,
  PAGE_GROUPS, PAGES, ROLE_DEFAULT_PAGES,
} from '@operaciones/shared-types';
import {
  ACCIONES_DRIVES_SECRETARIAS, OPERACIONES_DRIVES_SECRETARIAS,
} from '../../../src/modules/permisos/arbol/acciones-drives-secretarias.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../../src/modules/permisos/arbol/expansion.js';
import {
  paresRepartoDrivesSecretarias, sqlRepartoDrivesSecretarias, sqlSiembraDrivesSecretarias,
} from '../../../src/modules/permisos/arbol/sql-drives-secretarias.js';
import { catalogoCompleto } from '../../../src/modules/permisos/catalogo.js';

const SQL = readFileSync(join(__dirname, '../../../src/db/migrations/0385_permisos_drives_secretarias.sql'), 'utf8');
const RUTAS = readFileSync(join(__dirname, '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.routes.ts'), 'utf8');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES = ['accion.drives_secretarias.operar', 'accion.drives_secretarias.administrar'];

describe('página «FLITO — Drives y secretarías»', () => {
  it('existe con su label, en el grupo FLITO (SOAT e Impuestos) junto a Derechos', () => {
    expect(PAGES.flito_drives_secretarias).toBe('FLITO — Drives y secretarías');
    const grupo = PAGE_GROUPS.find((g) => g.pages.includes('flito_drives_secretarias'));
    expect(grupo?.label).toBe('FLITO (SOAT e Impuestos)');
    expect(grupo?.pages).toContain('flito_derechos');
  });
  it('no está en los defaults de ningún rol (admin la obtiene por `Object.keys(PAGES)`)', () => {
    for (const [rol, paginas] of Object.entries(ROLE_DEFAULT_PAGES)) {
      expect(paginas as readonly string[], rol).not.toContain('flito_drives_secretarias');
    }
  });
  it('no reutiliza la página legada `drive` (explorador de administración)', () => {
    expect(PAGES.drive).not.toBe(PAGES.flito_drives_secretarias);
  });
});

describe('ítem «Drives y secretarías» en el árbol', () => {
  it('cuelga de Operaciones con sus dos acciones, y solo esas', () => {
    const pagina = catalogoCompleto().find((f) => f.codigo === 'pagina.flito_drives_secretarias');
    expect(pagina?.padre).toBe('menu.operaciones');
    expect(pagina?.orden).toBe(160);
    const hijos = ARBOL_PERMISOS.filter((n) => n.padre === 'pagina.flito_drives_secretarias').map((n) => n.codigo).sort();
    expect(hijos).toEqual([...ACCIONES].sort());
    expect(Object.keys(ACCIONES_DRIVES_SECRETARIAS).sort()).toEqual([...ACCIONES].sort());
  });
  it('solo `admin` tiene por defecto la página y las acciones', () => {
    const cat = catalogoCompleto();
    for (const codigo of ['pagina.flito_drives_secretarias', ...ACCIONES]) {
      expect(cat.find((f) => f.codigo === codigo)?.roles, codigo).toEqual(['admin']);
    }
  });
  it('`operar` concede ver + archivos + historial + procesar; `administrar` concede gestionar y trae lo de operar de apoyo', () => {
    const operar = ACCIONES_DRIVES_SECRETARIAS['accion.drives_secretarias.operar']!;
    expect([...operar.operaciones].sort()).toEqual([
      FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS, FUNCION_DRIVES_SECRETARIAS_PROCESAR, FUNCION_DRIVES_SECRETARIAS_VER, FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL,
    ].sort());
    expect(operar.operaciones).not.toContain(FUNCION_DRIVES_SECRETARIAS_GESTIONAR);
    const admin = ACCIONES_DRIVES_SECRETARIAS['accion.drives_secretarias.administrar']!;
    expect(admin.operaciones).toEqual([FUNCION_DRIVES_SECRETARIAS_GESTIONAR]);
    expect([...(admin.apoyo ?? [])].sort()).toEqual([...operar.operaciones].sort());
  });
  it('las operaciones nacen en el árbol y las acciones después de la siembra', () => {
    expect([...OPERACIONES_DRIVES_SECRETARIAS].sort()).toEqual([
      'drives_secretarias.conexion.gestionar', 'drives_secretarias.conexion.listar_archivos', 'drives_secretarias.conexion.procesar', 'drives_secretarias.conexion.ver', 'drives_secretarias.conexion.ver_historial',
    ]);
    for (const op of OPERACIONES_DRIVES_SECRETARIAS) expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(op), op).toBe(true);
    for (const a of ACCIONES) {
      expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
      expect(ACCIONES_ARBOL[a], a).toBeDefined();
    }
  });
});

describe('guardas de las rutas', () => {
  it('sesión + `no-store` y NINGUNA excepción pública', () => {
    expect(RUTAS).toContain('router.use(authMiddleware);');
    expect(RUTAS).toContain("res.set('Cache-Control', 'no-store');");
    expect(RUTAS.indexOf('router.use(authMiddleware);')).toBeLessThan(RUTAS.indexOf("router.get('/conexiones'"));
  });
  it.each([
    ['get', '/conexiones', 'drives_secretarias.conexion.ver'],
    ['post', '/conexiones', 'drives_secretarias.conexion.gestionar'],
    ['post', '/conexiones/resolver-enlace', 'drives_secretarias.conexion.gestionar'],
    ['patch', '/conexiones/:id', 'drives_secretarias.conexion.gestionar'],
    ['post', '/conexiones/:id/probar', 'drives_secretarias.conexion.gestionar'],
    ['post', '/conexiones/:id/resolver-enlace', 'drives_secretarias.conexion.gestionar'],
    ['get', '/conexiones/:id/historial', 'drives_secretarias.conexion.ver_historial'],
    ['get', '/conexiones/:id/historial/:archivoId', 'drives_secretarias.conexion.ver_historial'],
    ['post', '/conexiones/:id/procesar', 'drives_secretarias.conexion.procesar'],
    ['patch', '/conexiones/:id/automatico', 'drives_secretarias.conexion.gestionar'],
    // Épica #15149 D14: subcarpetas, sobre funciones que ya existían.
    ['post', '/conexiones/:id/archivos/buscar', 'drives_secretarias.conexion.listar_archivos'],
    ['get', '/conexiones/:id/carpetas/excluidas', 'drives_secretarias.conexion.listar_archivos'],
    ['put', '/conexiones/:id/carpetas/:carpetaId/exclusion', 'drives_secretarias.conexion.gestionar'],
  ])('%s %s exige %s', (metodo, ruta, codigo) => {
    expect(RUTAS).toContain(`router.${metodo}('${ruta}', exigirFuncion('${codigo}')`);
  });
  it('el listado viejo `GET /conexiones/:id/archivos` se retiró en el PR-b (lo sustituye `POST …/archivos/buscar`)', () => {
    expect(RUTAS).not.toContain("router.get('/conexiones/:id/archivos'");
  });
  it('probar, resolver enlace, procesar y archivos/buscar llevan freno por usuario', () => {
    expect(RUTAS).toContain("exigirFuncion('drives_secretarias.conexion.gestionar'), drivesProbarLimiter,");
    expect(RUTAS).toContain("exigirFuncion('drives_secretarias.conexion.procesar'), drivesProcesarLimiter,");
    expect(RUTAS).toContain("router.post('/conexiones/:id/archivos/buscar', exigirFuncion('drives_secretarias.conexion.listar_archivos'), drivesBuscarLimiter,");
  });
});

describe('0385 = salida del generador + reconducción', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraDrivesSecretarias()}\n\n${sqlRepartoDrivesSecretarias()}\n`);
  });
  it('siembra el ítem y sus dos acciones, y las reparte solo a `admin` (con su cadena)', () => {
    const entre = SQL.slice(SQL.indexOf(INICIO), SQL.indexOf(FIN));
    const codigos = [...entre.matchAll(/^\s+\('(accion\.[a-z0-9_.]+|pagina\.[a-z0-9_]+)'/gm)].map((m) => m[1]);
    expect(codigos.sort()).toEqual([...ACCIONES, 'pagina.flito_drives_secretarias'].sort());
    const pares = paresRepartoDrivesSecretarias();
    expect(new Set(pares.map(([rol]) => rol))).toEqual(new Set(['admin']));
    expect(pares.map(([, fn]) => fn)).toEqual(expect.arrayContaining(['menu.operaciones', 'pagina.flito_drives_secretarias', ...ACCIONES]));
  });
  it('la reconducción (fuera de las marcas) da SOLO `operar` a quien tenía `accion.derechos.procesar_drive`, por rol y por usuario, sin `administrar`', () => {
    const extra = SQL.slice(SQL.indexOf(FIN)).split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
    expect(extra).toContain("WHERE rf.funcion_codigo = 'accion.derechos.procesar_drive'");
    expect(extra).toContain("uf.funcion_codigo = 'accion.derechos.procesar_drive' AND uf.efecto = 'conceder'");
    expect(extra).toContain("uf.funcion_codigo = 'accion.derechos.procesar_drive' AND uf.efecto = 'revocar'");
    expect(extra).toContain('accion.drives_secretarias.operar');
    expect(extra).not.toContain('administrar');
    expect(extra).not.toMatch(/DELETE|UPDATE/i);
  });
  it('es idempotente (todo INSERT con ON CONFLICT) y no usa el rol retirado `operaciones` como literal de rol', () => {
    const inserts = SQL.match(/^INSERT INTO/gm)?.length ?? 0;
    expect(inserts).toBe(5);
    expect(SQL.match(/ON CONFLICT/g)?.length).toBe(inserts);
    expect(SQL).not.toMatch(/\('operaciones',/);
  });
});
