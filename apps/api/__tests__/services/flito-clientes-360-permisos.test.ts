// Épica #14911 (ADR-0061) — permisos de la ficha «Cliente 360»: el ítem del árbol bajo Operaciones, sus dos acciones y
// operaciones, el reparto (solo `admin`), la página sin fila en `ROLE_DEFAULT_PAGES`, las guardas de las rutas y que la
// ÚLTIMA migración del árbol (0355, PR b: suma `editar_rutina`; la 0351 ya aplicada no se edita) es exactamente la
// salida del generador.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARBOL_PERMISOS, FUNCION_CLIENTES_360_DETALLE, FUNCION_CLIENTES_360_RUTINA_EDITAR, FUNCION_CLIENTES_360_VER, PAGE_GROUPS,
  PAGES, ROLE_DEFAULT_PAGES,
} from '@operaciones/shared-types';
import { ACCIONES_CLIENTES_360, OPERACIONES_CLIENTES_360 } from '../../src/modules/permisos/arbol/acciones-clientes-360.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../src/modules/permisos/arbol/expansion.js';
import {
  paresRepartoClientes360, sqlRepartoClientes360, sqlSiembraClientes360,
} from '../../src/modules/permisos/arbol/sql-clientes-360.js';
import { catalogoCompleto } from '../../src/modules/permisos/catalogo.js';

const SQL = readFileSync(join(__dirname, '../../src/db/migrations/0355_permisos_clientes_360_rutina.sql'), 'utf8');
const RUTAS = readFileSync(join(__dirname, '../../src/modules/flito-clientes-360/flito-clientes-360.routes.ts'), 'utf8');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES = ['accion.clientes_360.ver', 'accion.clientes_360.ver_detalle', 'accion.clientes_360.editar_rutina'];

describe('página «FLITO — Cliente 360»', () => {
  it('existe con su label, en el grupo de FLITO junto a los envíos', () => {
    expect(PAGES.flito_clientes_360).toBe('FLITO — Cliente 360');
    const grupo = PAGE_GROUPS.find((g) => g.pages.includes('flito_clientes_360'));
    expect(grupo?.label).toBe('FLITO (SOAT e Impuestos)');
    expect(grupo?.pages).toContain('flito_envios');
  });
  it('no está en los defaults de ningún rol (admin la obtiene por `Object.keys(PAGES)`)', () => {
    for (const [rol, paginas] of Object.entries(ROLE_DEFAULT_PAGES)) {
      expect(paginas as readonly string[], rol).not.toContain('flito_clientes_360');
    }
  });
});

describe('ítem «Cliente 360» en el árbol', () => {
  it('cuelga de Operaciones con orden 130 y sus tres acciones, y solo esas', () => {
    const pagina = catalogoCompleto().find((f) => f.codigo === 'pagina.flito_clientes_360');
    expect(pagina?.padre).toBe('menu.operaciones');
    expect(pagina?.orden).toBe(130);
    const hijos = ARBOL_PERMISOS.filter((n) => n.padre === 'pagina.flito_clientes_360').map((n) => n.codigo).sort();
    expect(hijos).toEqual([...ACCIONES].sort());
    expect(Object.keys(ACCIONES_CLIENTES_360).sort()).toEqual([...ACCIONES].sort());
  });
  it('solo `admin` tiene por defecto la página y las acciones', () => {
    const cat = catalogoCompleto();
    for (const codigo of ['pagina.flito_clientes_360', ...ACCIONES]) {
      expect(cat.find((f) => f.codigo === codigo)?.roles, codigo).toEqual(['admin']);
    }
  });
  it('`ver` es la lectura; `ver_detalle` concede el detalle y trae la lectura de apoyo', () => {
    expect(ACCIONES_CLIENTES_360['accion.clientes_360.ver']).toMatchObject({
      lectura: true, operaciones: [FUNCION_CLIENTES_360_VER],
    });
    expect(ACCIONES_CLIENTES_360['accion.clientes_360.ver_detalle']).toMatchObject({
      operaciones: [FUNCION_CLIENTES_360_DETALLE], apoyo: [FUNCION_CLIENTES_360_VER],
    });
  });
  it('`editar_rutina` (PR b) concede la edición de «Su día en Operaciones» y trae la lectura de apoyo', () => {
    expect(ACCIONES_CLIENTES_360['accion.clientes_360.editar_rutina']).toMatchObject({
      operaciones: [FUNCION_CLIENTES_360_RUTINA_EDITAR], apoyo: [FUNCION_CLIENTES_360_VER],
    });
    const nodo = ARBOL_PERMISOS.find((n) => n.codigo === 'accion.clientes_360.editar_rutina');
    expect(nodo?.orden).toBe(30);
  });
  it('`ver` no concede el detalle (proyecta placas: registro PII)', () => {
    const ver = ACCIONES_CLIENTES_360['accion.clientes_360.ver'];
    expect([...ver.operaciones, ...(ver.apoyo ?? [])]).not.toContain(FUNCION_CLIENTES_360_DETALLE);
  });
  it('las operaciones nacen en el árbol y las acciones después de la siembra', () => {
    expect([...OPERACIONES_CLIENTES_360].sort()).toEqual([
      'clients.clientes_360.detalle', 'clients.clientes_360.rutina_editar', 'clients.clientes_360.ver',
    ]);
    for (const op of OPERACIONES_CLIENTES_360) expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(op), op).toBe(true);
    for (const a of ACCIONES) {
      expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
      expect(ACCIONES_ARBOL[a], a).toBeDefined();
    }
  });
});

describe('guardas de las rutas', () => {
  it('sesión + `no-store` para todo el router', () => {
    expect(RUTAS).toContain('router.use(authMiddleware);');
    expect(RUTAS).toContain("res.set('Cache-Control', 'no-store');");
  });
  it.each([
    ['get', '/clientes', 'clients.clientes_360.ver'],
    ['post', '/clientes/:clienteId/ficha', 'clients.clientes_360.ver'],
    ['post', '/clientes/:clienteId/detalle', 'clients.clientes_360.detalle'],
    ['get', '/clientes/:clienteId/rutina', 'clients.clientes_360.ver'],
    ['put', '/clientes/:clienteId/rutina', 'clients.clientes_360.rutina_editar'],
    ['delete', '/clientes/:clienteId/rutina/:filaId', 'clients.clientes_360.rutina_editar'],
  ])('%s %s exige %s', (metodo, ruta, codigo) => {
    expect(RUTAS).toContain(`router.${metodo}('${ruta}', exigirFuncion('${codigo}')`);
  });
});

describe('0355 (última del árbol) = salida del generador', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraClientes360()}\n\n${sqlRepartoClientes360()}\n`);
  });
  it('siembra el ítem y sus tres acciones, y las reparte solo a `admin` (con su cadena)', () => {
    const codigos = [...SQL.matchAll(/^\s+\('(accion\.[a-z0-9_.]+|pagina\.[a-z0-9_]+)'/gm)].map((m) => m[1]);
    expect(codigos.sort()).toEqual([
      'accion.clientes_360.editar_rutina', 'accion.clientes_360.ver', 'accion.clientes_360.ver_detalle', 'pagina.flito_clientes_360',
    ]);
    expect(paresRepartoClientes360()).toEqual([
      ['admin', 'accion.clientes_360.editar_rutina'], ['admin', 'accion.clientes_360.ver'], ['admin', 'accion.clientes_360.ver_detalle'],
      ['admin', 'menu.operaciones'], ['admin', 'pagina.flito_clientes_360'],
    ]);
  });
  it('es idempotente: `ON CONFLICT … IS DISTINCT FROM` en la siembra y `DO NOTHING` en el reparto, con JOIN al rol', () => {
    expect(SQL).toContain('IS DISTINCT FROM');
    expect(SQL).toContain('ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;');
    expect(SQL).toContain('JOIN permisos_roles r ON r.codigo = v.rol');
    expect(SQL).not.toMatch(/\b(BEGIN|COMMIT)\b/);
  });
});

describe('la 0351 (ya aplicada) queda intacta', () => {
  it('sigue sembrando solo `ver` y `ver_detalle`: la acción nueva va en la 0355', () => {
    const sql0351 = readFileSync(join(__dirname, '../../src/db/migrations/0351_permisos_clientes_360.sql'), 'utf8');
    expect(sql0351).not.toContain('editar_rutina');
    expect(sql0351).toContain("('admin', 'accion.clientes_360.ver_detalle')");
  });
});
