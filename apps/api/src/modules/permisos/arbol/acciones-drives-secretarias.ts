// Épica #15149 (ADR-0067) — Qué OPERACIONES concede cada acción de «Drives y secretarías». Mismo contrato que
// `acciones-comprobantes-outlook.ts`: cada ruta de `flito-drives-secretarias/flito-drives-secretarias.routes.ts` exige su
// operación con `exigirFuncion`; la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores a la
// siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: nadie las tenía. Solo `admin` las recibe por defecto
// (ADR-0022 AC2); la 0385 AÑADE `operar` a quien ya tenía `accion.derechos.procesar_drive` (no le quita nada).
//
// `operar` = ver el catálogo + listar PDF + historial/detalle + procesar a mano. `administrar` = alta, edición, pausa,
// probar, resolver enlace y automático; trae de apoyo todo lo de `operar` (sin exigirlo) para que la pantalla entera
// funcione con una sola marca.
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_DRIVES_SECRETARIAS_GESTIONAR, FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS, FUNCION_DRIVES_SECRETARIAS_PROCESAR,
  FUNCION_DRIVES_SECRETARIAS_VER, FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL,
} from '@operaciones/shared-types';

const OPERAR = [
  FUNCION_DRIVES_SECRETARIAS_VER, FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS,
  FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL, FUNCION_DRIVES_SECRETARIAS_PROCESAR,
] as const;

export const ACCIONES_DRIVES_SECRETARIAS: Readonly<Record<string, AccionArbol>> = {
  'accion.drives_secretarias.operar': { operaciones: OPERAR, predecesores: [] },
  'accion.drives_secretarias.administrar': {
    operaciones: [FUNCION_DRIVES_SECRETARIAS_GESTIONAR], apoyo: OPERAR, predecesores: [],
  },
};

/** Las operaciones que nacen con el ítem `flito_drives_secretarias`. */
export const OPERACIONES_DRIVES_SECRETARIAS: readonly string[] =
  Object.values(ACCIONES_DRIVES_SECRETARIAS).flatMap((x) => x.operaciones);
