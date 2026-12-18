// Épica #15147 (ADR-0066) — Qué OPERACIONES concede cada acción de «Comprobantes desde Outlook». Mismo contrato que
// `acciones-clientes-360.ts`: cada ruta de `flito-outlook-ingesta/flito-outlook-ingesta.routes.ts` exige su operación
// con `exigirFuncion`; la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores
// a la siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: nadie las tenía. Solo `admin` las recibe por
// defecto (ADR-0022 AC2); el resto lo concede el panel de permisos. `ver` es la lectura: conectar, desconectar y editar
// la traen de apoyo sin exigirla. `editar_ajena` abre el listado de conexiones ajenas (cuasi-PII: `logPiiAccess`).
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_OUTLOOK_CONECTAR, FUNCION_OUTLOOK_CONFIGURAR, FUNCION_OUTLOOK_DESCONECTAR, FUNCION_OUTLOOK_EDITAR_AJENA, FUNCION_OUTLOOK_EDITAR_PROPIA,
  FUNCION_OUTLOOK_VER,
} from '@operaciones/shared-types';

export const ACCIONES_COMPROBANTES_OUTLOOK: Readonly<Record<string, AccionArbol>> = {
  'accion.comprobantes_outlook.ver': { lectura: true, operaciones: [FUNCION_OUTLOOK_VER], predecesores: [] },
  'accion.comprobantes_outlook.conectar': { operaciones: [FUNCION_OUTLOOK_CONECTAR], apoyo: [FUNCION_OUTLOOK_VER], predecesores: [] },
  'accion.comprobantes_outlook.desconectar': { operaciones: [FUNCION_OUTLOOK_DESCONECTAR], apoyo: [FUNCION_OUTLOOK_VER], predecesores: [] },
  'accion.comprobantes_outlook.editar_propia': { operaciones: [FUNCION_OUTLOOK_EDITAR_PROPIA], apoyo: [FUNCION_OUTLOOK_VER], predecesores: [] },
  'accion.comprobantes_outlook.editar_ajena': { operaciones: [FUNCION_OUTLOOK_EDITAR_AJENA], apoyo: [FUNCION_OUTLOOK_VER], predecesores: [] },
  // 0381: la configuración GLOBAL (id de aplicación, tenant e interruptor de la ingesta). Solo `admin` por defecto.
  'accion.comprobantes_outlook.configurar': { operaciones: [FUNCION_OUTLOOK_CONFIGURAR], apoyo: [FUNCION_OUTLOOK_VER], predecesores: [] },
};

/** Las operaciones que nacen con el ítem `flito_comprobantes_outlook`. */
export const OPERACIONES_COMPROBANTES_OUTLOOK: readonly string[] =
  Object.values(ACCIONES_COMPROBANTES_OUTLOOK).flatMap((x) => x.operaciones);
