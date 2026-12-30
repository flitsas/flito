// Épica #15147 (ADR-0066) — permisos de «Comprobantes desde Outlook»: el ítem del árbol bajo Finanzas, sus cinco acciones y
// operaciones, el reparto (solo `admin`), la página sin fila en `ROLE_DEFAULT_PAGES`, las guardas de las rutas (y la única
// excepción pública, el callback) y que la 0379 es exactamente la salida del generador.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARBOL_PERMISOS, FUNCION_OUTLOOK_CONECTAR, FUNCION_OUTLOOK_CONFIGURAR, FUNCION_OUTLOOK_DESCONECTAR, FUNCION_OUTLOOK_EDITAR_AJENA,
  FUNCION_OUTLOOK_EDITAR_PROPIA, FUNCION_OUTLOOK_VER, PAGE_GROUPS, PAGES, ROLE_DEFAULT_PAGES,
} from '@operaciones/shared-types';
import {
  ACCIONES_COMPROBANTES_OUTLOOK, OPERACIONES_COMPROBANTES_OUTLOOK,
} from '../../../src/modules/permisos/arbol/acciones-comprobantes-outlook.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../../src/modules/permisos/arbol/expansion.js';
import {
  paresRepartoComprobantesOutlook, sqlRepartoComprobantesOutlook, sqlSiembraComprobantesOutlook,
} from '../../../src/modules/permisos/arbol/sql-comprobantes-outlook.js';
import { catalogoCompleto } from '../../../src/modules/permisos/catalogo.js';

const SQL = readFileSync(join(__dirname, '../../../src/db/migrations/0379_permisos_comprobantes_outlook.sql'), 'utf8');
const RUTAS = readFileSync(join(__dirname, '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.routes.ts'), 'utf8');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES = [
  'accion.comprobantes_outlook.ver', 'accion.comprobantes_outlook.conectar', 'accion.comprobantes_outlook.desconectar',
  'accion.comprobantes_outlook.editar_propia', 'accion.comprobantes_outlook.editar_ajena',
  'accion.comprobantes_outlook.configurar', // 0381
];
/** Las cinco que siembra la 0379 (congelada); la sexta, `configurar`, la siembra la 0381. */
const ACCIONES_0379 = ACCIONES.slice(0, 5);
const SQL_0381 = readFileSync(join(__dirname, '../../../src/db/migrations/0381_flito_outlook_config.sql'), 'utf8');

describe('página «Finanzas — Comprobantes desde Outlook»', () => {
  it('existe con su label, en el grupo de Finanzas junto a Comprobantes', () => {
    expect(PAGES.flito_comprobantes_outlook).toBe('Finanzas — Comprobantes desde Outlook');
    const grupo = PAGE_GROUPS.find((g) => g.pages.includes('flito_comprobantes_outlook'));
    expect(grupo?.label).toBe('Finanzas');
    expect(grupo?.pages).toContain('flito_comprobantes');
  });
  it('no está en los defaults de ningún rol (admin la obtiene por `Object.keys(PAGES)`)', () => {
    for (const [rol, paginas] of Object.entries(ROLE_DEFAULT_PAGES)) {
      expect(paginas as readonly string[], rol).not.toContain('flito_comprobantes_outlook');
    }
  });
});

describe('ítem «Comprobantes desde Outlook» en el árbol', () => {
  it('cuelga de Finanzas con orden 65 y sus seis acciones (cinco de la 0379 y `configurar` de la 0381), y solo esas', () => {
    const pagina = catalogoCompleto().find((f) => f.codigo === 'pagina.flito_comprobantes_outlook');
    expect(pagina?.padre).toBe('menu.financiera');
    expect(pagina?.orden).toBe(65);
    const hijos = ARBOL_PERMISOS.filter((n) => n.padre === 'pagina.flito_comprobantes_outlook').map((n) => n.codigo).sort();
    expect(hijos).toEqual([...ACCIONES].sort());
    expect(Object.keys(ACCIONES_COMPROBANTES_OUTLOOK).sort()).toEqual([...ACCIONES].sort());
  });
  it('solo `admin` tiene por defecto la página y las acciones (ningún otro rol, `financiera` incluido)', () => {
    const cat = catalogoCompleto();
    for (const codigo of ['pagina.flito_comprobantes_outlook', ...ACCIONES]) {
      expect(cat.find((f) => f.codigo === codigo)?.roles, codigo).toEqual(['admin']);
    }
  });
  it('`ver` es la lectura; las demás la traen de apoyo sin exigirla', () => {
    expect(ACCIONES_COMPROBANTES_OUTLOOK['accion.comprobantes_outlook.ver']).toMatchObject({ lectura: true, operaciones: [FUNCION_OUTLOOK_VER] });
    const esperadas: [string, string][] = [
      ['conectar', FUNCION_OUTLOOK_CONECTAR], ['desconectar', FUNCION_OUTLOOK_DESCONECTAR],
      ['editar_propia', FUNCION_OUTLOOK_EDITAR_PROPIA], ['editar_ajena', FUNCION_OUTLOOK_EDITAR_AJENA],
    ];
    for (const [accion, operacion] of esperadas) {
      expect(ACCIONES_COMPROBANTES_OUTLOOK[`accion.comprobantes_outlook.${accion}`], accion)
        .toMatchObject({ operaciones: [operacion], apoyo: [FUNCION_OUTLOOK_VER] });
    }
  });
  it('conectar, desconectar y editar lo propio NO conceden lo ajeno', () => {
    for (const a of ['ver', 'conectar', 'desconectar', 'editar_propia']) {
      const x = ACCIONES_COMPROBANTES_OUTLOOK[`accion.comprobantes_outlook.${a}`];
      expect([...x.operaciones, ...(x.apoyo ?? [])], a).not.toContain(FUNCION_OUTLOOK_EDITAR_AJENA);
      expect([...x.operaciones, ...(x.apoyo ?? [])], a).not.toContain(FUNCION_OUTLOOK_CONFIGURAR);
    }
  });
  it('`configurar` concede SOLO la operación de la configuración global (con `ver` de apoyo) y nada de lo ajeno', () => {
    expect(ACCIONES_COMPROBANTES_OUTLOOK['accion.comprobantes_outlook.configurar'])
      .toMatchObject({ operaciones: [FUNCION_OUTLOOK_CONFIGURAR], apoyo: [FUNCION_OUTLOOK_VER] });
    expect(FUNCION_OUTLOOK_CONFIGURAR).toBe('outlook_ingesta.config.configurar');
  });
  it('las operaciones nacen en el árbol y las acciones después de la siembra', () => {
    expect([...OPERACIONES_COMPROBANTES_OUTLOOK].sort()).toEqual([
      'outlook_ingesta.conexion.conectar', 'outlook_ingesta.conexion.desconectar', 'outlook_ingesta.conexion.editar_ajena',
      'outlook_ingesta.conexion.editar_propia', 'outlook_ingesta.conexion.ver', 'outlook_ingesta.config.configurar',
    ]);
    for (const op of OPERACIONES_COMPROBANTES_OUTLOOK) expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(op), op).toBe(true);
    for (const a of ACCIONES) {
      expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
      expect(ACCIONES_ARBOL[a], a).toBeDefined();
    }
  });
});

describe('guardas de las rutas', () => {
  it('sesión + `no-store`; el callback va ANTES del `authMiddleware` (excepción pública explícita) y las demás, después', () => {
    expect(RUTAS).toContain('router.use(authMiddleware);');
    expect(RUTAS).toContain("res.set('Cache-Control', 'no-store');");
    expect(RUTAS.indexOf("router.get('/oauth/callback'")).toBeGreaterThan(-1);
    expect(RUTAS.indexOf("router.get('/oauth/callback'")).toBeLessThan(RUTAS.indexOf('router.use(authMiddleware);'));
    expect(RUTAS.indexOf("router.get('/conexion'")).toBeGreaterThan(RUTAS.indexOf('router.use(authMiddleware);'));
  });
  it('las dos excepciones públicas (salto y callback) van antes de la sesión y con freno por IP', () => {
    expect(RUTAS).toContain("router.get('/oauth/callback', outlookCallbackLimiter,");
    expect(RUTAS).toContain("router.post('/oauth/arrancar', outlookCallbackLimiter,");
    expect(RUTAS.indexOf("router.post('/oauth/arrancar'")).toBeLessThan(RUTAS.indexOf('router.use(authMiddleware);'));
  });
  it.each([
    ['get', '/conexion', 'outlook_ingesta.conexion.ver'],
    ['post', '/oauth/iniciar', 'outlook_ingesta.conexion.conectar'],
    ['post', '/desconectar', 'outlook_ingesta.conexion.desconectar'],
    ['patch', '/conexion', 'outlook_ingesta.conexion.editar_propia'],
    ['get', '/remitentes', 'outlook_ingesta.conexion.ver'],
    ['get', '/historial', 'outlook_ingesta.conexion.ver'],
    ['put', '/remitentes', 'outlook_ingesta.conexion.editar_propia'],
    ['get', '/config', 'outlook_ingesta.config.configurar'],
    ['put', '/config', 'outlook_ingesta.config.configurar'],
    ['get', '/admin/conexiones', 'outlook_ingesta.conexion.editar_ajena'],
    ['put', '/admin/conexiones/:id/remitentes', 'outlook_ingesta.conexion.editar_ajena'],
  ])('%s %s exige %s', (metodo, ruta, codigo) => {
    expect(RUTAS).toContain(`router.${metodo}('${ruta}', exigirFuncion('${codigo}')`);
  });
  it('`POST /oauth/iniciar` lleva freno por usuario', () => {
    expect(RUTAS).toContain("exigirFuncion('outlook_ingesta.conexion.conectar'), outlookIniciarLimiter,");
  });
});

describe('0379 = salida del generador', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraComprobantesOutlook()}\n\n${sqlRepartoComprobantesOutlook()}\n`);
  });
  it('siembra el ítem y sus cinco acciones, y las reparte solo a `admin` (con su cadena)', () => {
    const codigos = [...SQL.matchAll(/^\s+\('(accion\.[a-z0-9_.]+|pagina\.[a-z0-9_]+)'/gm)].map((m) => m[1]);
    expect(codigos.sort()).toEqual([...ACCIONES_0379, 'pagina.flito_comprobantes_outlook'].sort());
    const pares = paresRepartoComprobantesOutlook();
    expect(new Set(pares.map(([rol]) => rol))).toEqual(new Set(['admin']));
    expect(pares.map(([, fn]) => fn)).toEqual(expect.arrayContaining(['menu.financiera', 'pagina.flito_comprobantes_outlook', ...ACCIONES_0379]));
  });
  it('es idempotente (ON CONFLICT en ambos INSERT) y no toca a ningún otro rol por literal', () => {
    expect(SQL.match(/ON CONFLICT/g)?.length).toBe(2);
    expect(SQL).not.toMatch(/'financiera'|'gerencia_general'|'operaciones'/);
  });
});

describe('0381 = el nodo `configurar` del catálogo, solo a `admin`, idempotente', () => {
  it('siembra exactamente la acción con los valores de `catalogoCompleto()`', () => {
    const f = catalogoCompleto().find((x) => x.codigo === 'accion.comprobantes_outlook.configurar')!;
    expect(f).toBeDefined();
    expect(f.padre).toBe('pagina.flito_comprobantes_outlook');
    expect(f.orden).toBe(60);
    expect(f.roles).toEqual(['admin']);
    const fila = SQL_0381.match(/\('accion\.comprobantes_outlook\.configurar',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'(\d+)',\s*'(\d+)'\)/s)!;
    expect(fila, 'fila de siembra').not.toBeNull();
    expect(fila.slice(1)).toEqual([f.modulo, f.nombreNegocio, f.descripcion, f.tipo, f.padre, String(f.nivel), String(f.orden)]);
  });
  it('reparte solo a `admin` y todos los INSERT son idempotentes', () => {
    const roles = [...SQL_0381.matchAll(/\('([a-z_]+)', '(?:accion|pagina|menu)\./g)].map((m) => m[1]);
    expect(new Set(roles)).toEqual(new Set(['admin']));
    expect(SQL_0381.match(/ON CONFLICT/g)?.length).toBe(3);
    expect(SQL_0381).toMatch(/CREATE TABLE IF NOT EXISTS flito_outlook_config/);
    expect(SQL_0381).toMatch(/CHECK \(id = 1\)/);
    expect(SQL_0381).not.toMatch(/'financiera'|'gerencia_general'|'operaciones'/);
  });
});
