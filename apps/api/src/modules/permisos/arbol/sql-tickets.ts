// Épica #15202 (ADR-0069) — El SQL de los permisos de los tickets de soporte, GENERADO desde el código (molde de
// `sql-drives-secretarias.ts`). Lo pegado entre las marcas «ÁRBOL GENERADO» de la 0398 es EXACTAMENTE la salida de:
//   npm run permisos:seed -w apps/api -- --arbol tickets            (siembra)
//   npm run permisos:seed -w apps/api -- --arbol tickets --reparto  (reparto)
// y lo de la 0399 (accesos de sistemas, exclusiva del Administrador), la de:
//   npm run permisos:seed -w apps/api -- --arbol tickets --tramo accesos
// `__tests__/modules/flito-tickets/permisos.test.ts` lo compara. Una acción nueva va en una migración NUEVA, nunca editando la
// 0398 una vez aplicada. Las operaciones `tickets.*` no se siembran: nacen en el árbol. Reparto: SOLO `admin` (ADR-0022 AC2).
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { lit } from './sql-arbol.js';

/** Las acciones que estrena la 0398. */
export const ACCIONES_SIEMBRA_TICKETS = [
  'accion.tickets.ver', 'accion.tickets.crear', 'accion.tickets.gestionar', 'accion.tickets_config.configurar',
] as const;

/** Los ítems que estrena la 0398 (nivel 2), bajo `menu.operaciones`. */
export const PAGINAS_TICKETS = ['pagina.flito_tickets', 'pagina.flito_tickets_config'] as const;

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: los ítems (nivel 2) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraTickets(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const filas = [...PAGINAS_TICKETS, ...ACCIONES_SIEMBRA_TICKETS].map((c) => porCodigo.get(c)!);
  return [
    `-- ${PAGINAS_TICKETS.length} ítems (nivel 2) y ${ACCIONES_SIEMBRA_TICKETS.length} acciones (nivel 3). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol tickets',
    'INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES',
    filas.map((f) => `  (${[f.codigo, f.modulo, f.nombreNegocio, f.descripcion, f.tipo, f.padre!, String(f.nivel), String(f.orden)].map(lit).join(', ')})`).join(',\n'),
    'ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,',
    '  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,',
    '  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden',
    '  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,',
    '         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)',
    '    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,',
    '         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);',
  ].join('\n');
}

/** Los pares (rol, función): `admin` con la cadena de cada acción (ADR-0022 AC2). */
export function paresRepartoTickets(): [string, string][] {
  return [...new Set(ACCIONES_SIEMBRA_TICKETS.flatMap(cadena))]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto: solo `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoTickets(): string {
  return [
    '-- `admin` recibe las cuatro acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de',
    '-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoTickets().map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}

/** La acción que estrena la 0399, exclusiva del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`). */
export const ACCION_ACCESOS_TICKETS = 'accion.tickets_config.accesos';

/** Siembra y reparto de la 0399, en un solo bloque (molde de la 0372). */
export function sqlAccesosTickets(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const f = catalogo.find((x) => x.codigo === ACCION_ACCESOS_TICKETS)!;
  const columnas = ['modulo', 'nombre_negocio', 'descripcion', 'tipo', 'padre_codigo', 'nivel', 'orden', 'exclusiva_admin'];
  const lista = (prefijo: string) => columnas.map((c) => `${prefijo}.${c}`).join(', ');
  return [
    '-- 1. La acción, marcada como exclusiva del Administrador. Generado: no editar a mano.',
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol tickets --tramo accesos',
    `INSERT INTO permisos_funciones (codigo, ${columnas.join(', ')}) VALUES`,
    `  (${[f.codigo, f.modulo, f.nombreNegocio, f.descripcion, f.tipo, f.padre!, String(f.nivel), String(f.orden)].map(lit).join(', ')}, true)`,
    `ON CONFLICT (codigo) DO UPDATE SET ${columnas.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}`,
    `  WHERE (${lista('permisos_funciones')})`,
    `    IS DISTINCT FROM (${lista('EXCLUDED')});`,
    '',
    '-- 2. `admin` recibe la acción (su cadena ya la tiene por la 0398). JOIN: un ambiente sin el rol recibe 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    `SELECT v.rol, v.fn FROM (VALUES (${lit(ROL_CON_TODAS_LAS_ACCIONES)}, ${lit(f.codigo)})) AS v(rol, fn)`,
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
    '',
    '-- 3. Ningún otro rol la conserva y ningún usuario tiene excepción sobre ella.',
    `DELETE FROM permisos_rol_funcion WHERE funcion_codigo = ${lit(f.codigo)} AND rol_codigo <> ${lit(ROL_CON_TODAS_LAS_ACCIONES)};`,
    `DELETE FROM permisos_usuario_funcion WHERE funcion_codigo = ${lit(f.codigo)};`,
  ].join('\n');
}
