// Épica #14911 (ADR-0061, PR b) — El SQL de los permisos de «Informes» y «Modelos de informe», GENERADO desde el
// código (calco de `sql-clientes-360.ts`). Lo pegado entre las marcas «ÁRBOL GENERADO» de la 0357 es EXACTAMENTE la
// salida de:
//   npm run permisos:seed -w apps/api -- --arbol informes            (siembra)
//   npm run permisos:seed -w apps/api -- --arbol informes --reparto  (reparto)
// `flito-informes-permisos.test.ts` lo compara. Una acción nueva (p. ej. `enviar` y `programar` de (c)) va en una
// migración NUEVA, nunca editando la 0354 una vez aplicada. Las operaciones `informes.*` no se siembran: nacen en el árbol.
//
// Reparto: SOLO `admin` (ADR-0022 AC2). `JOIN permisos_roles`: un ambiente sin el rol recibe 0 filas, no una FK rota.
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { lit } from './sql-arbol.js';

/**
 * Las acciones del árbol de informes: las cuatro de la 0354 y, desde (c), `enviar` y `programar`. La 0357 es la salida
 * del generador con las seis (la parte de la 0354 se repite inocua por el `ON CONFLICT`); la 0354 ya no coincide con
 * el generador y no se edita (está aplicada).
 */
export const ACCIONES_SIEMBRA_INFORMES = [
  'accion.informes.ver', 'accion.informes.generar', 'accion.informes.enviar', 'accion.informes.programar',
  'accion.informes_modelos.ver', 'accion.informes_modelos.gestionar',
] as const;

/** Los ítems que estrena la 0354 (nivel 2), bajo `menu.operaciones`. */
export const PAGINAS_INFORMES = ['pagina.flito_informes', 'pagina.flito_informes_modelos'] as const;

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: los ítems (nivel 2) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraInformes(catalogo: FuncionCatalogo[] = catalogoCompleto()): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const ordenDe = (c: string): [number, number] => {
    const f = porCodigo.get(c)!;
    return [porCodigo.get(f.padre!)!.orden!, f.orden!];
  };
  const acciones = [...ACCIONES_SIEMBRA_INFORMES].sort((a, b) => {
    const [pa, oa] = ordenDe(a);
    const [pb, ob] = ordenDe(b);
    return pa - pb || oa - ob;
  });
  const paginas = [...PAGINAS_INFORMES].sort((a, b) => porCodigo.get(a)!.orden! - porCodigo.get(b)!.orden!);
  const filas = [...paginas, ...acciones].map((c) => porCodigo.get(c)!);
  return [
    `-- ${paginas.length} ítems (nivel 2) y ${acciones.length} acciones (nivel 3). Generado: no editar a mano.`,
    '-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol informes',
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
export function paresRepartoInformes(): [string, string][] {
  return [...new Set(ACCIONES_SIEMBRA_INFORMES.flatMap(cadena))]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto: solo `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoInformes(): string {
  return [
    `-- \`admin\` recibe las ${ACCIONES_SIEMBRA_INFORMES.length} acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de`,
    '-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoInformes().map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}
