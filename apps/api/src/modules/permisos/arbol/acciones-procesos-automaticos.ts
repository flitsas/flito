// Épica #14596, bloque 6 (D7) — Qué OPERACIONES concede cada acción de «Administración › Procesos automáticos».
// Mismo contrato que `acciones-ia-consumo.ts`: la ruta exige la operación (`procesos_automaticos.corridas.*`, en
// `flito-sync/flito-sync-interruptores*.routes.ts`); la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores
// a la siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: en memoria solo `admin` las recibe por defecto.
// El calco a quien hoy tiene `tramites.sincronizacion.configurar` lo hace la 0336 en la base, SIN quitarle esa función
// (que sigue guardando FLIT 1 y FLIT 2): declararla predecesor la absorbería (`CODIGOS_ABSORBIDOS`) y FLIT 1/2 se perdería.
// `apoyo` concede la lectura junto con «configurar» sin exigirla para recibirla.
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR, FUNCION_PROCESOS_AUTOMATICOS_VER,
} from '@operaciones/shared-types';

export const ACCIONES_PROCESOS_AUTOMATICOS: Readonly<Record<string, AccionArbol>> = {
  'accion.procesos_automaticos.ver': { lectura: true, operaciones: [FUNCION_PROCESOS_AUTOMATICOS_VER], predecesores: [] },
  'accion.procesos_automaticos.configurar': {
    operaciones: [FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR], apoyo: [FUNCION_PROCESOS_AUTOMATICOS_VER], predecesores: [],
  },
  // Bug #14921 — EXCLUSIVA del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`), sembrada por la 0343 (no por la 0336): el
  // descarte masivo de SOAT e impuestos viejos. Una sola operación para `POST /previsualizar` y `POST /ejecutar` de
  // `flito-descarte`. Cuelga de este ítem ya sembrado: no hay menú nuevo. Sin apoyo ni predecesores.
  'accion.procesos_automaticos.descarte_masivo': { operaciones: ['descarte.masivo.ejecutar'], predecesores: [] },
};

/** Acciones de este ítem que NO siembra la 0336 (el generador de `sql-procesos-automaticos.ts` las omite): la 0343. */
export const ACCIONES_POSTERIORES_A_LA_0336: ReadonlySet<string> = new Set(['accion.procesos_automaticos.descarte_masivo']);

/** Las operaciones que nacen con el ítem `procesos_automaticos` (ver `OPERACIONES_NACIDAS_EN_EL_ARBOL`). */
export const OPERACIONES_PROCESOS_AUTOMATICOS: readonly string[] =
  Object.values(ACCIONES_PROCESOS_AUTOMATICOS).flatMap((x) => x.operaciones);
