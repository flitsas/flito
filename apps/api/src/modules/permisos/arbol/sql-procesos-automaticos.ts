// Épica #14596, bloque 6 (D7) — El SQL GENERADO de la siembra de «Procesos automáticos» (0336): el ítem, sus dos
// acciones y el reparto a `admin`. `npm run permisos:seed -w apps/api -- --arbol procesos-automaticos` (siembra) y
// `… --reparto` (reparto). Lo pegado entre las marcas «ÁRBOL GENERADO» de la 0336 es EXACTAMENTE esta salida;
// `migracion-0336.test.ts` lo compara. Calco de `sql-ia-consumo.ts`.
//
// El calco a quien hoy tiene `tramites.sincronizacion.configurar` (roles y excepciones de usuario) NO es generado:
// va escrito a mano después de las marcas, con la forma de la 0240.
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { ACCIONES_POSTERIORES_A_LA_0336, ACCIONES_PROCESOS_AUTOMATICOS } from './acciones-procesos-automaticos.js';
import { lit } from './sql-arbol.js';

/** El ítem que estrena la 0336 (nivel 2), bajo `menu.administracion`. */
export const ITEM_PROCESOS_AUTOMATICOS = 'pagina.procesos_automaticos';

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: el ítem (nivel 2) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraProcesosAutomaticos(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const porOrden = (a: string, b: string): number => porCodigo.get(a)!.orden! - porCodigo.get(b)!.orden!;
  const acciones = Object.keys(ACCIONES_PROCESOS_AUTOMATICOS).filter((a) => !ACCIONES_POSTERIORES_A_LA_0336.has(a)).sort(porOrden);
  const filas = [ITEM_PROCESOS_AUTOMATICOS, ...acciones].map((c) => porCodigo.get(c)!);
  return [
    `-- 1 ítems (nivel 2) y ${acciones.length} acciones (nivel 3). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol procesos-automaticos',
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

/** Los pares (rol, función) que siembra la 0336 para `admin`: la cadena de cada acción (ADR-0022 AC2). */
export function paresRepartoProcesosAutomaticos(): [string, string][] {
  return [...new Set(Object.keys(ACCIONES_PROCESOS_AUTOMATICOS).filter((a) => !ACCIONES_POSTERIORES_A_LA_0336.has(a)).flatMap(cadena))]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto a `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoProcesosAutomaticos(): string {
  return [
    '-- `admin` recibe las dos acciones y su cadena (ADR-0022 AC2). JOIN a permisos_roles: un ambiente sin el rol recibe',
    '-- 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoProcesosAutomaticos().map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}
