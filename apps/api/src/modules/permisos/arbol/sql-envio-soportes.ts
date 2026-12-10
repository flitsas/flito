// Épica #14712 (ADR-0060) — El SQL de los permisos del envío de soportes por correo, GENERADO desde el código, por
// TRAMO (una salida por migración, como `sql-torre.ts`):
//   · `base` (0346, ya aplicada: congelada): los dos ítems y sus tres acciones originales.
//     `npm run permisos:seed -w apps/api -- --arbol envio-soportes [--reparto]`
//   · `registro` (0348, bloques 3–5): `ver_registro`, `reenviar` y `envios_config.ver`, añadidas tras la siembra.
//     `npm run permisos:seed -w apps/api -- --arbol envio-soportes --tramo registro [--reparto]`
// Lo pegado entre las marcas «ÁRBOL GENERADO» de cada migración es EXACTAMENTE la salida de su tramo;
// `flito-envio-soportes-permisos.test.ts` lo compara. La salida de un tramo nunca incluye los códigos del otro, así que
// añadir uno no cambia la 0346. Las operaciones nuevas que ganan las acciones EXISTENTES no se siembran: nacen en el
// árbol (`OPERACIONES_NACIDAS_EN_EL_ARBOL`) y la acción las concede en memoria.
//
// Reparto: SOLO `admin` (delta D7). `JOIN permisos_roles`: un ambiente sin el rol recibe 0 filas, no una FK rota.
import { catalogoCompleto, type FuncionCatalogo } from '../catalogo.js';
import { ancestrosDe, ROL_CON_TODAS_LAS_ACCIONES } from './expansion.js';
import { lit } from './sql-arbol.js';

export type TramoEnvioSoportes = 'base' | 'registro';

/** Las acciones de cada tramo. Una acción nueva va en un tramo NUEVO (migración nueva), nunca en uno aplicado. */
export const ACCIONES_POR_TRAMO_ENVIO_SOPORTES: Readonly<Record<TramoEnvioSoportes, readonly string[]>> = {
  base: ['accion.envios.ver_bandeja', 'accion.envios.enviar', 'accion.envios_config.configurar'],
  registro: ['accion.envios.ver_registro', 'accion.envios.reenviar', 'accion.envios_config.ver'],
};

/** Los ítems que estrena la 0346 (nivel 2), bajo `menu.operaciones`. */
export const PAGINAS_ENVIO_SOPORTES = ['pagina.flito_envios', 'pagina.flito_envios_config'] as const;

/** La acción y su cadena (acción → ítem → elemento), en ese orden. */
const cadena = (accion: string): string[] => [accion, ...ancestrosDe(accion)];

/** Siembra: los ítems (nivel 2, solo el tramo `base`) y sus acciones (nivel 3), padres antes que hijas. */
export function sqlSiembraEnvioSoportes(catalogo: FuncionCatalogo[] = catalogoCompleto(), tramo: TramoEnvioSoportes = 'base'): string {
  const porCodigo = new Map(catalogo.map((f) => [f.codigo, f]));
  const porPadreYOrden = (a: string, b: string): number =>
    porCodigo.get(a)!.padre!.localeCompare(porCodigo.get(b)!.padre!) || porCodigo.get(a)!.orden! - porCodigo.get(b)!.orden!;
  const acciones = [...ACCIONES_POR_TRAMO_ENVIO_SOPORTES[tramo]].sort(porPadreYOrden);
  const items = tramo === 'base' ? [...PAGINAS_ENVIO_SOPORTES] : [];
  const filas = [...items, ...acciones].map((c) => porCodigo.get(c)!);
  const regenerar = tramo === 'base' ? '' : ` --tramo ${tramo}`;
  return [
    `-- ${items.length} ítems (nivel 2) y ${acciones.length} acciones (nivel 3). Generado: no editar a mano.`,
    `-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol envio-soportes${regenerar}`,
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

/**
 * Los pares (rol, función) del tramo: `admin` con la cadena de cada acción (ADR-0022 AC2) en `base`; en `registro`
 * solo las acciones (el ítem y el elemento ya los repartió la 0346).
 */
export function paresRepartoEnvioSoportes(tramo: TramoEnvioSoportes = 'base'): [string, string][] {
  const acciones = ACCIONES_POR_TRAMO_ENVIO_SOPORTES[tramo];
  const codigos = tramo === 'base' ? acciones.flatMap(cadena) : [...acciones];
  return [...new Set(codigos)]
    .map((fn): [string, string] => [ROL_CON_TODAS_LAS_ACCIONES, fn])
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
}

/** Reparto: solo `admin`, por `JOIN permisos_roles`. */
export function sqlRepartoEnvioSoportes(tramo: TramoEnvioSoportes = 'base'): string {
  const comentario = tramo === 'base' ? [
    '-- `admin` recibe las tres acciones y su cadena (delta D7; ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel',
    '-- de permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
  ] : [
    '-- `admin` recibe las tres acciones nuevas (delta D7; ADR-0022 AC2); el ítem y el elemento ya los tiene (la 0346).',
    '-- Ningún otro rol: el resto lo concede el panel de permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.',
  ];
  return [
    ...comentario,
    'INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)',
    'SELECT v.rol, v.fn FROM (VALUES',
    paresRepartoEnvioSoportes(tramo).map(([rol, fn]) => `  (${lit(rol)}, ${lit(fn)})`).join(',\n'),
    ') AS v(rol, fn)',
    'JOIN permisos_roles r ON r.codigo = v.rol',
    'ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;',
  ].join('\n');
}
