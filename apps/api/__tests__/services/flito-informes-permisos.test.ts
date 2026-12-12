// Épica #14911 (ADR-0061, PR b) — permisos de «Informes» y «Modelos de informe»: los dos ítems del árbol bajo
// Operaciones, sus acciones y operaciones (formato de 3 segmentos que lee `inventario-guardas`), el reparto (solo
// `admin`), las páginas sin fila en `ROLE_DEFAULT_PAGES`, las guardas de las dieciocho rutas y que la 0357 es exactamente
// la salida del generador. PR (c1): acciones `enviar` y `programar` (0357; la 0354 no se edita, está aplicada).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARBOL_PERMISOS, FUNCION_INFORMES_ENVIAR, FUNCION_INFORMES_GENERAR, FUNCION_INFORMES_MODELOS_GESTIONAR,
  FUNCION_INFORMES_MODELOS_VER, FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR, FUNCION_INFORMES_VER, PAGE_GROUPS, PAGES,
  ROLE_DEFAULT_PAGES,
} from '@operaciones/shared-types';
import { ACCIONES_INFORMES, OPERACIONES_INFORMES } from '../../src/modules/permisos/arbol/acciones-informes.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../src/modules/permisos/arbol/expansion.js';
import { paresRepartoInformes, sqlRepartoInformes, sqlSiembraInformes } from '../../src/modules/permisos/arbol/sql-informes.js';
import { catalogoCompleto } from '../../src/modules/permisos/catalogo.js';

const SQL = readFileSync(join(__dirname, '../../src/db/migrations/0357_permisos_informes_envio.sql'), 'utf8');
const RUTAS = readFileSync(join(__dirname, '../../src/modules/flito-informes/flito-informes.routes.ts'), 'utf8');
const APP = readFileSync(join(__dirname, '../../src/app.ts'), 'utf8');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES_INF = ['accion.informes.ver', 'accion.informes.generar', 'accion.informes.enviar', 'accion.informes.programar'];
const ACCIONES_MOD = ['accion.informes_modelos.ver', 'accion.informes_modelos.gestionar'];
/** El regex con que `inventario-guardas` lee el código de `exigirFuncion` (módulo sin dígitos, 3 o 4 segmentos). */
const CODIGO_LEIBLE = /^[a-z_]+\.[a-z0-9_]+(?:\.[a-z_]+)?\.[a-z_]+$/;

describe('páginas «FLITO — Informes» y «FLITO — Modelos de informe»', () => {
  it('existen con su label, en el grupo de FLITO junto a Cliente 360', () => {
    expect(PAGES.flito_informes).toBe('FLITO — Informes');
    expect(PAGES.flito_informes_modelos).toBe('FLITO — Modelos de informe');
    const grupo = PAGE_GROUPS.find((g) => g.pages.includes('flito_informes'));
    expect(grupo?.label).toBe('FLITO (SOAT e Impuestos)');
    expect(grupo?.pages).toContain('flito_informes_modelos');
    expect(grupo?.pages).toContain('flito_clientes_360');
  });
  it('no están en los defaults de ningún rol (admin las obtiene por `Object.keys(PAGES)`)', () => {
    for (const [rol, paginas] of Object.entries(ROLE_DEFAULT_PAGES)) {
      expect(paginas as readonly string[], rol).not.toContain('flito_informes');
      expect(paginas as readonly string[], rol).not.toContain('flito_informes_modelos');
    }
  });
});

describe('ítems del árbol', () => {
  it('cuelgan de Operaciones (orden 140 y 150), cada uno con sus acciones y solo esas', () => {
    const cat = catalogoCompleto();
    const inf = cat.find((f) => f.codigo === 'pagina.flito_informes');
    const mod = cat.find((f) => f.codigo === 'pagina.flito_informes_modelos');
    expect([inf?.padre, inf?.orden]).toEqual(['menu.operaciones', 140]);
    expect([mod?.padre, mod?.orden]).toEqual(['menu.operaciones', 150]);
    const hijos = (p: string) => ARBOL_PERMISOS.filter((n) => n.padre === p).map((n) => n.codigo).sort();
    expect(hijos('pagina.flito_informes')).toEqual([...ACCIONES_INF].sort());
    expect(hijos('pagina.flito_informes_modelos')).toEqual([...ACCIONES_MOD].sort());
    expect(Object.keys(ACCIONES_INFORMES).sort()).toEqual([...ACCIONES_INF, ...ACCIONES_MOD].sort());
  });
  it('solo `admin` tiene por defecto las páginas y las acciones', () => {
    const cat = catalogoCompleto();
    for (const codigo of ['pagina.flito_informes', 'pagina.flito_informes_modelos', ...ACCIONES_INF, ...ACCIONES_MOD]) {
      expect(cat.find((f) => f.codigo === codigo)?.roles, codigo).toEqual(['admin']);
    }
  });
  it('las lecturas son de lectura; `ver`, `generar` y `gestionar` traen sus lecturas de apoyo', () => {
    // `ver` necesita listar los modelos para el filtro «Modelo» de la lista: trae `modelos.ver` de apoyo.
    expect(ACCIONES_INFORMES['accion.informes.ver']).toMatchObject({
      lectura: true, operaciones: [FUNCION_INFORMES_VER], apoyo: [FUNCION_INFORMES_MODELOS_VER],
    });
    expect(ACCIONES_INFORMES['accion.informes_modelos.ver']).toMatchObject({ lectura: true, operaciones: [FUNCION_INFORMES_MODELOS_VER] });
    // `generar` necesita listar los modelos (paso «Modelo» de «Nuevo informe»): trae `modelos.ver` de apoyo.
    expect(ACCIONES_INFORMES['accion.informes.generar']).toMatchObject({
      operaciones: [FUNCION_INFORMES_GENERAR], apoyo: [FUNCION_INFORMES_VER, FUNCION_INFORMES_MODELOS_VER],
    });
    expect(ACCIONES_INFORMES['accion.informes_modelos.gestionar']).toMatchObject({
      operaciones: [FUNCION_INFORMES_MODELOS_GESTIONAR], apoyo: [FUNCION_INFORMES_MODELOS_VER],
    });
    // (c) `enviar` abre el detalle y el PDF que sale adjunto; `programar` elige cliente (`GET /clientes`) y modelo.
    expect(ACCIONES_INFORMES['accion.informes.enviar']).toMatchObject({
      operaciones: [FUNCION_INFORMES_ENVIAR], apoyo: [FUNCION_INFORMES_VER],
    });
    expect(ACCIONES_INFORMES['accion.informes.programar']).toMatchObject({
      operaciones: [FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR], apoyo: [FUNCION_INFORMES_VER, FUNCION_INFORMES_MODELOS_VER],
    });
  });
  it('enviar y programar no se conceden entre sí ni traen generar', () => {
    const env = ACCIONES_INFORMES['accion.informes.enviar']!;
    const prog = ACCIONES_INFORMES['accion.informes.programar']!;
    expect([...env.operaciones, ...(env.apoyo ?? [])]).not.toContain(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR);
    expect([...prog.operaciones, ...(prog.apoyo ?? [])]).not.toContain(FUNCION_INFORMES_ENVIAR);
    for (const x of [env, prog]) expect([...x.operaciones, ...(x.apoyo ?? [])]).not.toContain(FUNCION_INFORMES_GENERAR);
  });
  it('las lecturas no conceden escritura', () => {
    for (const a of ['accion.informes.ver', 'accion.informes_modelos.ver']) {
      const x = ACCIONES_INFORMES[a]!;
      const todas = [...x.operaciones, ...(x.apoyo ?? [])];
      expect(todas, a).not.toContain(FUNCION_INFORMES_GENERAR);
      expect(todas, a).not.toContain(FUNCION_INFORMES_MODELOS_GESTIONAR);
      expect(todas, a).not.toContain(FUNCION_INFORMES_ENVIAR);
      expect(todas, a).not.toContain(FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR);
    }
  });
  it('las operaciones nacen en el árbol, con un código que el inventario de guardas sabe leer', () => {
    expect([...OPERACIONES_INFORMES].sort()).toEqual([
      'informes.informe.enviar', 'informes.informe.generar', 'informes.informe.ver', 'informes.modelos.gestionar',
      'informes.modelos.ver', 'informes.programaciones.gestionar',
    ]);
    for (const op of OPERACIONES_INFORMES) {
      expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(op), op).toBe(true);
      expect(op, op).toMatch(CODIGO_LEIBLE);
    }
    for (const a of [...ACCIONES_INF, ...ACCIONES_MOD]) {
      expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
      expect(ACCIONES_ARBOL[a], a).toBeDefined();
    }
  });
});

describe('guardas de las rutas', () => {
  it('montado en /api/flito/informes sin `conAlcance`; sesión + `no-store` para todo el router', () => {
    expect(APP).toContain("app.use('/api/flito/informes', flitoInformesRoutes);");
    expect(RUTAS).toContain('router.use(authMiddleware);');
    expect(RUTAS).toContain("res.set('Cache-Control', 'no-store');");
  });
  it.each([
    ['get', '/clientes', 'informes.informe.ver'],
    ['get', '/modelos', 'informes.modelos.ver'],
    ['post', '/modelos', 'informes.modelos.gestionar'],
    ['put', '/modelos/:id', 'informes.modelos.gestionar'],
    ['delete', '/modelos/:id', 'informes.modelos.gestionar'],
    ['post', '/informes/buscar', 'informes.informe.ver'],
    ['post', '/informes', 'informes.informe.generar'],
    ['get', '/informes/:id', 'informes.informe.ver'],
    ['get', '/informes/:id/pdf', 'informes.informe.ver'],
    ['put', '/informes/:id/hallazgos', 'informes.informe.generar'],
    ['post', '/informes/:id/confirmar', 'informes.informe.generar'],
    ['get', '/informes/:id/envio', 'informes.informe.enviar'],
    ['post', '/informes/:id/enviar', 'informes.informe.enviar'],
    ['post', '/programaciones/buscar', 'informes.programaciones.gestionar'],
    ['get', '/programaciones/:id', 'informes.programaciones.gestionar'],
    ['post', '/programaciones', 'informes.programaciones.gestionar'],
    ['put', '/programaciones/:id', 'informes.programaciones.gestionar'],
    ['delete', '/programaciones/:id', 'informes.programaciones.gestionar'],
  ])('%s %s exige %s', (metodo, ruta, codigo) => {
    expect(RUTAS).toContain(`router.${metodo}('${ruta}', exigirFuncion('${codigo}')`);
  });
  it('son exactamente dieciocho rutas', () => {
    expect(RUTAS.match(/^router\.(get|post|put|delete)\(/gm)).toHaveLength(18);
  });
});

describe('0357 = salida del generador', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraInformes()}\n\n${sqlRepartoInformes()}\n`);
  });
  it('siembra los dos ítems y sus seis acciones, y los reparte solo a `admin` (con su cadena)', () => {
    const codigos = [...SQL.matchAll(/^\s+\('(accion\.[a-z0-9_.]+|pagina\.[a-z0-9_]+)'/gm)].map((m) => m[1]);
    expect(codigos.sort()).toEqual([
      'accion.informes.enviar', 'accion.informes.generar', 'accion.informes.programar', 'accion.informes.ver',
      'accion.informes_modelos.gestionar', 'accion.informes_modelos.ver', 'pagina.flito_informes',
      'pagina.flito_informes_modelos',
    ]);
    expect(paresRepartoInformes()).toEqual([
      ['admin', 'accion.informes_modelos.gestionar'], ['admin', 'accion.informes_modelos.ver'],
      ['admin', 'accion.informes.enviar'], ['admin', 'accion.informes.generar'], ['admin', 'accion.informes.programar'],
      ['admin', 'accion.informes.ver'],
      ['admin', 'menu.operaciones'], ['admin', 'pagina.flito_informes'], ['admin', 'pagina.flito_informes_modelos'],
    ]);
  });
  it('la 0354 (aplicada) no se edita: sigue sembrando solo sus cuatro acciones', () => {
    const sql0354 = readFileSync(join(__dirname, '../../src/db/migrations/0354_permisos_informes.sql'), 'utf8');
    expect(sql0354).not.toContain('accion.informes.enviar');
    expect(sql0354).not.toContain('accion.informes.programar');
  });
  it('es idempotente: `ON CONFLICT … IS DISTINCT FROM` en la siembra y `DO NOTHING` en el reparto, con JOIN al rol', () => {
    expect(SQL).toContain('IS DISTINCT FROM');
    expect(SQL).toContain('ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;');
    expect(SQL).toContain('JOIN permisos_roles r ON r.codigo = v.rol');
    expect(SQL).not.toMatch(/\b(BEGIN|COMMIT)\b/);
  });
});
