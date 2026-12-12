// Épica #14911 (ADR-0061) — Qué OPERACIONES concede cada acción de la ficha «Cliente 360». Mismo contrato que
// `acciones-envio-soportes.ts`: cada ruta de `flito-clientes-360/flito-clientes-360.routes.ts` exige su operación con
// `exigirFuncion`; la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores
// a la siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: nadie las tenía. Solo `admin` las recibe por
// defecto (ADR-0022 AC2); el resto lo concede el panel de permisos. `ver_detalle` va aparte porque proyecta placas
// (registro PII) y trae la lectura de apoyo sin exigirla para recibirla.
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_CLIENTES_360_DETALLE, FUNCION_CLIENTES_360_RUTINA_EDITAR, FUNCION_CLIENTES_360_VER,
} from '@operaciones/shared-types';

export const ACCIONES_CLIENTES_360: Readonly<Record<string, AccionArbol>> = {
  'accion.clientes_360.ver': { lectura: true, operaciones: [FUNCION_CLIENTES_360_VER], predecesores: [] },
  'accion.clientes_360.ver_detalle': {
    operaciones: [FUNCION_CLIENTES_360_DETALLE], apoyo: [FUNCION_CLIENTES_360_VER], predecesores: [],
  },
  // PR (b), 0355: «Su día en Operaciones» (§2.8). Edita las filas manuales y trae la lectura de la ficha de apoyo.
  'accion.clientes_360.editar_rutina': {
    operaciones: [FUNCION_CLIENTES_360_RUTINA_EDITAR], apoyo: [FUNCION_CLIENTES_360_VER], predecesores: [],
  },
};

/** Las operaciones que nacen con el ítem `flito_clientes_360`. */
export const OPERACIONES_CLIENTES_360: readonly string[] =
  Object.values(ACCIONES_CLIENTES_360).flatMap((x) => x.operaciones);
