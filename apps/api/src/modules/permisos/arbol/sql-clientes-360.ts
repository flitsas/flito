// Épica #14911 (ADR-0061) — El SQL de los permisos de la ficha «Cliente 360», GENERADO desde el código (molde de
// `sql-envio-soportes.ts`, tramo `base`). Lo pegado entre las marcas «ÁRBOL GENERADO» de la ÚLTIMA migración del árbol
// (hoy la 0355, que suma `editar_rutina` del PR b; la 0351 ya aplicada no se edita) es EXACTAMENTE la salida de:
//   npm run permisos:seed -w apps/api -- --arbol clientes-360            (siembra)
//   npm run permisos:seed -w apps/api -- --arbol clientes-360 --reparto  (reparto)
// `flito-clientes-360-permisos.test.ts` lo compara. Una acción nueva va en una migración NUEVA que repite el bloque
// entero (es idempotente: `IS DISTINCT FROM` + `DO NOTHING`), nunca editando la 0351 una vez aplicada.
// Las operaciones `clientes_360.*` no se siembran: nacen en el árbol.
//
// Reparto: SOLO `admin` (ADR-0022 AC2). `JOIN permisos_roles`: un ambiente sin el rol recibe 0 filas, no una FK rota.
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { lit } from './sql-arbol.js';

/** Las acciones del ítem: `ver` y `ver_detalle` (0351) y `editar_rutina` (0355, PR b). */
export const ACCIONES_SIEMBRA_CLIENTES_360 = [
  'accion.clientes_360.ver', 'accion.clientes_360.ver_detalle', 'accion.clientes_360.editar_rutina',
] as const;

/** El ítem que estrena la 0351 (nivel 2), bajo `menu.operaciones`. */
export const PAGINAS_CLIENTES_360 = ['pagina.flito_clientes_360'] as const;

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: el ítem (nivel 2) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraClientes360(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const acciones = [...ACCIONES_SIEMBRA_CLIENTES_360].sort((a, b) => porCodigo.get(a)!.orden! - porCodigo.get(b)!.orden!);
  const filas = [...PAGINAS_CLIENTES_360, ...acciones].map((c) => porCodigo.get(c)!);
  return [
    `-- ${PAGINAS_CLIENTES_360.length} ítem (nivel 2) y ${acciones.length} acciones (nivel 3). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol clientes-360',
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
export function paresRepartoClientes360(): [string, string][] {
  return [...new Set(ACCIONES_SIEMBRA_CLIENTES_360.flatMap(cadena))]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto: solo `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoClientes360(): string {
  return [
    '-- `admin` recibe las acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de',
    '-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoClientes360().map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}
