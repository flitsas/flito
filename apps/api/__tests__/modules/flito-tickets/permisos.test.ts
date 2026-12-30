// Épica #15202 (ADR-0069, diseño §7) — permisos de los tickets: quién recibe qué, que cada ruta declara su función y que la 0398 y la
// 0399 son exactamente la salida del generador.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARBOL_PERMISOS, PAGE_GROUPS, ROLE_DEFAULT_PAGES } from '@operaciones/shared-types';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_TICKETS, OPERACIONES_TICKETS } from '../../../src/modules/permisos/arbol/acciones-tickets.js';
import { paresRepartoTickets, sqlAccesosTickets, sqlRepartoTickets, sqlSiembraTickets } from '../../../src/modules/permisos/arbol/sql-tickets.js';
import { catalogoCompleto } from '../../../src/modules/permisos/catalogo.js';
import { FUNCIONES_EXCLUSIVAS_ADMIN } from '../../../src/modules/permisos/catalogo-operaciones.js';

const src = (r: string) => readFileSync(join(__dirname, '../../../src', r), 'utf8');
const PAGINAS = ['pagina.flito_tickets', 'pagina.flito_tickets_config'];

describe('árbol', () => {
  it('dos ítems bajo Operaciones con sus acciones', () => {
    const hijos = (p: string) => ARBOL_PERMISOS.filter((n) => n.padre === p).map((n) => n.codigo);
    expect(hijos('pagina.flito_tickets')).toEqual(['accion.tickets.ver', 'accion.tickets.crear', 'accion.tickets.gestionar']);
    expect(hijos('pagina.flito_tickets_config')).toEqual(['accion.tickets_config.configurar', 'accion.tickets_config.accesos']);
    const cat = catalogoCompleto();
    for (const p of PAGINAS) expect(cat.find((f) => f.codigo === p)?.padre).toBe('menu.operaciones');
    expect(PAGE_GROUPS.find((g) => g.pages.includes('flito_tickets'))?.pages).toContain('flito_tickets_config');
  });
  it('solo `admin` los recibe; ningún rol los trae por defecto', () => {
    const cat = catalogoCompleto();
    for (const c of [...PAGINAS, ...Object.keys(ACCIONES_TICKETS)]) expect(cat.find((f) => f.codigo === c)?.roles, c).toEqual(['admin']);
    expect(new Set(paresRepartoTickets().map(([rol]) => rol))).toEqual(new Set(['admin']));
    for (const paginas of Object.values(ROLE_DEFAULT_PAGES)) expect((paginas as readonly string[]).some((p) => p.startsWith('flito_tickets'))).toBe(false);
  });
  it('ninguna acción es «de lectura»: el auditor no recibe datos personales ni texto libre', () => {
    for (const [c, a] of Object.entries(ACCIONES_TICKETS)) expect(a.lectura, c).toBeUndefined();
  });
  it('operaciones nacidas en el árbol y acciones tras la siembra', () => {
    expect([...OPERACIONES_TICKETS].sort()).toEqual([
      'tickets.configuracion.administrar', 'tickets.consola.crear', 'tickets.consola.ver', 'tickets.credenciales.administrar',
      'tickets.gestion.operar', 'tickets.gestion.resolver',
    ]);
    for (const o of OPERACIONES_TICKETS) expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(o), o).toBe(true);
    for (const a of Object.keys(ACCIONES_TICKETS)) expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
  });
});

it('administrar accesos es exclusiva del Administrador: configurar los tickets no la da', () => {
  expect(FUNCIONES_EXCLUSIVAS_ADMIN).toContain('accion.tickets_config.accesos');
  const otras = Object.entries(ACCIONES_TICKETS).filter(([c]) => c !== 'accion.tickets_config.accesos');
  for (const [c, a] of otras) expect([...a.operaciones, ...(a.apoyo ?? [])], c).not.toContain('tickets.credenciales.administrar');
});

describe('migraciones', () => {
  it.each([
    ['0398_permisos_flito_tickets.sql', () => `${sqlSiembraTickets()}\n\n${sqlRepartoTickets()}\n`],
    ['0399_permisos_flito_tickets_accesos.sql', () => `${sqlAccesosTickets()}\n`],
  ])('%s: lo pegado entre las marcas es la salida del generador, y no hay nada más', (archivo, salida) => {
    const sql = src(`db/migrations/${archivo}`);
    const [inicio, fin] = ['-- ÁRBOL GENERADO (inicio)\n', '-- ÁRBOL GENERADO (fin)'];
    expect(sql.slice(sql.indexOf(inicio) + inicio.length, sql.indexOf(fin))).toBe(salida());
    expect(sql.slice(sql.indexOf(fin) + fin.length).trim()).toBe('');
  });
});

describe('montaje', () => {
  it('sin `conAlcance`, con sesión, y cada ruta declara su función en su propia línea', () => {
    expect(src('app.ts')).toContain("app.use('/api/flito/tickets', flitoTicketsRoutes);");
    const principal = src('modules/flito-tickets/flito-tickets.routes.ts');
    expect(principal.indexOf('router.use(authMiddleware);')).toBeGreaterThan(0);
    for (const m of ["router.use('/solicitudes', solicitudesRoutes);", 'router.use(credencialesRoutes);', 'router.use(configRoutes);']) {
      expect(principal.indexOf(m), m).toBeGreaterThan(principal.indexOf('router.use(authMiddleware);'));
    }
    for (const f of ['flito-tickets.routes.ts', 'flito-tickets.config.routes.ts', 'flito-tickets.credenciales.routes.ts']) {
      const t = src(`modules/flito-tickets/${f}`);
      expect(t.match(/router\.(get|post|put|patch|delete)\(/g)).toHaveLength(t.match(/^router\.\w+\('[^']+', exigirFuncion\('tickets\./gm)!.length);
    }
  });
});
