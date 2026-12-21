// Épica #15147 (ADR-0066) — El SQL de los permisos de «Comprobantes desde Outlook», GENERADO desde el código (molde de
// `sql-clientes-360.ts`). Lo pegado entre las marcas «ÁRBOL GENERADO» de la 0379 es EXACTAMENTE la salida de:
//   npm run permisos:seed -w apps/api -- --arbol comprobantes-outlook            (siembra)
//   npm run permisos:seed -w apps/api -- --arbol comprobantes-outlook --reparto  (reparto)
// `flito-comprobantes-outlook-permisos.test.ts` lo compara. Una acción nueva va en una migración NUEVA, nunca editando la
// 0379 una vez aplicada. Las operaciones `outlook_ingesta.*` no se siembran: nacen en el árbol.
//
// Reparto: SOLO `admin` (ADR-0022 AC2). `JOIN permisos_roles`: un ambiente sin el rol recibe 0 filas, no una FK rota.
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { lit } from './sql-arbol.js';

/** Las acciones que estrena la 0379. */
export const ACCIONES_SIEMBRA_COMPROBANTES_OUTLOOK = [
  'accion.comprobantes_outlook.ver', 'accion.comprobantes_outlook.conectar', 'accion.comprobantes_outlook.desconectar',
  'accion.comprobantes_outlook.editar_propia', 'accion.comprobantes_outlook.editar_ajena',
] as const;

/** El ítem que estrena la 0379 (nivel 2), bajo `menu.financiera`. */
export const PAGINAS_COMPROBANTES_OUTLOOK = ['pagina.flito_comprobantes_outlook'] as const;

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: el ítem (nivel 2) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraComprobantesOutlook(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const acciones = [...ACCIONES_SIEMBRA_COMPROBANTES_OUTLOOK].sort((a, b) => porCodigo.get(a)!.orden! - porCodigo.get(b)!.orden!);
  const filas = [...PAGINAS_COMPROBANTES_OUTLOOK, ...acciones].map((c) => porCodigo.get(c)!);
  return [
    `-- ${PAGINAS_COMPROBANTES_OUTLOOK.length} ítem (nivel 2) y ${acciones.length} acciones (nivel 3). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol comprobantes-outlook',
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
export function paresRepartoComprobantesOutlook(): [string, string][] {
  return [...new Set(ACCIONES_SIEMBRA_COMPROBANTES_OUTLOOK.flatMap(cadena))]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto: solo `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoComprobantesOutlook(): string {
  return [
    '-- `admin` recibe las cinco acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de',
    '-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoComprobantesOutlook().map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}
