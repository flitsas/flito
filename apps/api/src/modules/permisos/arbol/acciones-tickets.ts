// Épica #15202 (ADR-0069, diseño §7) — Qué OPERACIONES concede cada acción de los tickets de soporte. Mismo contrato que
// `acciones-drives-secretarias.ts`: nacen en el árbol (no se siembran) y las acciones son posteriores a la siembra (0398).
// `predecesores: []`: nadie las tenía.
//
// `ver` NO lleva `lectura: true`: esa marca la recibe el rol auditor, y el ticket tiene datos personales y texto libre.
// `tickets.gestion.resolver` va aparte aunque hoy viaje en `gestionar`: permite restringir quién cierra sin tocar rutas.
import type { AccionArbol } from './acciones-gestion.js';
import {
  FUNCION_TICKETS_CONFIGURAR, FUNCION_TICKETS_CREAR, FUNCION_TICKETS_CREDENCIALES, FUNCION_TICKETS_OPERAR, FUNCION_TICKETS_RESOLVER,
  FUNCION_TICKETS_VER,
} from '@operaciones/shared-types';

export const ACCIONES_TICKETS: Readonly<Record<string, AccionArbol>> = {
  'accion.tickets.ver': { operaciones: [FUNCION_TICKETS_VER], predecesores: [] },
  'accion.tickets.crear': { operaciones: [FUNCION_TICKETS_CREAR], apoyo: [FUNCION_TICKETS_VER], predecesores: [] },
  'accion.tickets.gestionar': {
    operaciones: [FUNCION_TICKETS_OPERAR, FUNCION_TICKETS_RESOLVER], apoyo: [FUNCION_TICKETS_VER], predecesores: [],
  },
  'accion.tickets_config.configurar': { operaciones: [FUNCION_TICKETS_CONFIGURAR], predecesores: [] },
  // Exclusiva del Administrador (0399): quien emite una clave decide qué sistemas pueden escribir en FLITO.
  'accion.tickets_config.accesos': { operaciones: [FUNCION_TICKETS_CREDENCIALES], predecesores: [] },
};

export const OPERACIONES_TICKETS: readonly string[] = Object.values(ACCIONES_TICKETS).flatMap((x) => x.operaciones);
