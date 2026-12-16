// Épica #14712 (ADR-0060) — Qué OPERACIONES concede cada acción del envío de soportes por correo. Mismo contrato que
// `acciones-ia-consumo.ts`: cada ruta de `flito-envio-soportes/flito-envio-soportes.routes.ts` exige su operación con
// `exigirFuncion`; la tiene quien tenga la acción efectiva que la contiene.
//
// Las operaciones NACEN en el árbol (no se siembran: `OPERACIONES_NACIDAS_EN_EL_ARBOL`) y las acciones son posteriores
// a la siembra (`ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`). `predecesores: []`: nadie las tenía. Solo `admin` las recibe por
// defecto (delta D7; ADR-0022 AC2); el resto lo concede el panel de permisos. `apoyo` concede la lectura junto con la
// acción sin exigirla para recibirla.
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_ENVIO_SOPORTES_AJUSTES_GESTIONAR, FUNCION_ENVIO_SOPORTES_AVISOS_RECONOCER, FUNCION_ENVIO_SOPORTES_AVISOS_VER, FUNCION_ENVIO_SOPORTES_BANDEJA_VER,
  FUNCION_ENVIO_SOPORTES_CONFIG_EDITAR, FUNCION_ENVIO_SOPORTES_CONFIG_HISTORIAL, FUNCION_ENVIO_SOPORTES_CONFIG_PROBAR,
  FUNCION_ENVIO_SOPORTES_CONFIG_VER, FUNCION_ENVIO_SOPORTES_CORREOS_COMPANIA_EDITAR, FUNCION_ENVIO_SOPORTES_ENVIAR,
  FUNCION_ENVIO_SOPORTES_REENVIAR, FUNCION_ENVIO_SOPORTES_REGISTRO_VER,
} from '@operaciones/shared-types';

// Bloques 3–5: `ver_registro` va aparte de la bandeja porque devuelve correos (`logPiiAccess`, delta D7); la config se
// separa en ver (lectura + historial, también con correos) y configurar (versión nueva, estado, correos de la compañía).
export const ACCIONES_ENVIO_SOPORTES: Readonly<Record<string, AccionArbol>> = {
  'accion.envios.ver_bandeja': {
    lectura: true, operaciones: [FUNCION_ENVIO_SOPORTES_AVISOS_VER, FUNCION_ENVIO_SOPORTES_BANDEJA_VER], predecesores: [],
  },
  'accion.envios.enviar': {
    operaciones: [FUNCION_ENVIO_SOPORTES_ENVIAR, FUNCION_ENVIO_SOPORTES_AVISOS_RECONOCER],
    apoyo: [FUNCION_ENVIO_SOPORTES_AVISOS_VER, FUNCION_ENVIO_SOPORTES_BANDEJA_VER], predecesores: [],
  },
  'accion.envios.ver_registro': { operaciones: [FUNCION_ENVIO_SOPORTES_REGISTRO_VER], predecesores: [] },
  'accion.envios.reenviar': {
    operaciones: [FUNCION_ENVIO_SOPORTES_REENVIAR], apoyo: [FUNCION_ENVIO_SOPORTES_REGISTRO_VER], predecesores: [],
  },
  'accion.envios_config.ver': {
    operaciones: [FUNCION_ENVIO_SOPORTES_CONFIG_VER, FUNCION_ENVIO_SOPORTES_CONFIG_HISTORIAL], predecesores: [],
  },
  'accion.envios_config.configurar': {
    operaciones: [
      FUNCION_ENVIO_SOPORTES_CONFIG_PROBAR, FUNCION_ENVIO_SOPORTES_CONFIG_EDITAR,
      FUNCION_ENVIO_SOPORTES_CORREOS_COMPANIA_EDITAR,
    ],
    apoyo: [FUNCION_ENVIO_SOPORTES_CONFIG_VER, FUNCION_ENVIO_SOPORTES_CONFIG_HISTORIAL], predecesores: [],
  },
  // Ajustes globales del motor (interruptor y remitente): EXCLUSIVA del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`),
  // sembrada a mano por la 0372 con `exclusiva_admin = true`. Sin apoyo ni predecesores: nadie la absorbe ni la hereda
  // de `config.ver` / `config.editar`.
  'accion.envios_config.ajustes': { operaciones: [FUNCION_ENVIO_SOPORTES_AJUSTES_GESTIONAR], predecesores: [] },
};

/** Acciones que NO emite el generador de `sql-envio-soportes.ts` (sin tramo): las siembra a mano la 0372. */
export const ACCIONES_ENVIO_SOPORTES_A_MANO: ReadonlySet<string> = new Set(['accion.envios_config.ajustes']);

/** Las operaciones que nacen con los ítems `flito_envios` y `flito_envios_config`. */
export const OPERACIONES_ENVIO_SOPORTES: readonly string[] =
  Object.values(ACCIONES_ENVIO_SOPORTES).flatMap((x) => x.operaciones);
