// Épica #14911 (ADR-0061, PR b) — Qué OPERACIONES concede cada acción de «Informes» y «Modelos de informe». Mismo
// contrato que `acciones-clientes-360.ts`: cada ruta de `flito-informes/flito-informes.routes.ts` exige su operación con
// `exigirFuncion`; la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores
// a la siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: nadie las tenía. Solo `admin` las recibe por
// defecto (ADR-0022 AC2); el resto lo concede el panel de permisos.
//
// Apoyo: `ver` trae la lectura de modelos (el filtro «Modelo» de la lista de informes lista los modelos con
// `GET /modelos`); `generar` trae la lectura de informes y la de modelos (el «Modelo» de «Nuevo informe»); `gestionar`
// trae la lectura de modelos. Sin el apoyo, quien ve o genera sin `modelos.ver` no podría elegir modelo.
//
// PR (c), 0357 (§4.2): `enviar` concede `informes.informe.enviar` y trae la lectura de informes (abre el detalle y el PDF
// que sale adjunto); `programar` concede `informes.programaciones.gestionar` y trae la lectura de informes (el selector
// de cliente usa `GET /clientes`; «Ver informe» del último corte) y la de modelos (el «Modelo» de la programación).
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_INFORMES_ENVIAR, FUNCION_INFORMES_GENERAR, FUNCION_INFORMES_MODELOS_GESTIONAR, FUNCION_INFORMES_MODELOS_VER,
  FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR, FUNCION_INFORMES_VER,
} from '@operaciones/shared-types';

export const ACCIONES_INFORMES: Readonly<Record<string, AccionArbol>> = {
  'accion.informes.ver': {
    lectura: true, operaciones: [FUNCION_INFORMES_VER], apoyo: [FUNCION_INFORMES_MODELOS_VER], predecesores: [],
  },
  'accion.informes.generar': {
    operaciones: [FUNCION_INFORMES_GENERAR], apoyo: [FUNCION_INFORMES_VER, FUNCION_INFORMES_MODELOS_VER], predecesores: [],
  },
  'accion.informes.enviar': { operaciones: [FUNCION_INFORMES_ENVIAR], apoyo: [FUNCION_INFORMES_VER], predecesores: [] },
  'accion.informes.programar': {
    operaciones: [FUNCION_INFORMES_PROGRAMACIONES_GESTIONAR], apoyo: [FUNCION_INFORMES_VER, FUNCION_INFORMES_MODELOS_VER],
    predecesores: [],
  },
  'accion.informes_modelos.ver': { lectura: true, operaciones: [FUNCION_INFORMES_MODELOS_VER], predecesores: [] },
  'accion.informes_modelos.gestionar': {
    operaciones: [FUNCION_INFORMES_MODELOS_GESTIONAR], apoyo: [FUNCION_INFORMES_MODELOS_VER], predecesores: [],
  },
};

/** Las operaciones que nacen con los ítems `flito_informes` y `flito_informes_modelos` (0354) y las de (c) (0357). */
export const OPERACIONES_INFORMES: readonly string[] =
  Object.values(ACCIONES_INFORMES).flatMap((x) => x.operaciones);
