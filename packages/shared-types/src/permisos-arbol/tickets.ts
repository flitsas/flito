// Épica #15202 (ADR-0069): los tickets de soporte y su configuración, bajo «Operaciones». Nacen tras la siembra (0398): solo
// `admin` los recibe; el equipo de soporte, desde el panel de permisos. Operaciones en
// `apps/api/src/modules/permisos/arbol/acciones-tickets.ts`.
//
// `accesos` nace en la 0399 y es exclusiva del Administrador. Las de incidentes y tablero nacen con sus rutas (PR 6).
import type { NodoArbolDef } from './index.js';
import { itemsANodos, type ItemDef } from './nodos.js';

export const ITEMS_TICKETS: readonly ItemDef[] = [
  { slug: 'flito_tickets', clave: 'tickets', nombre: 'Soporte', elemento: 'operaciones', orden: 170, acciones: [
    { clave: 'ver', nombre: 'Ver los tickets de soporte', descripcion: 'Consultar los tickets de todos los sistemas, con los datos de quien reportó y su historial.' },
    { clave: 'crear', nombre: 'Crear tickets a nombre de otra persona', descripcion: 'Registrar un ticket que alguien reportó por teléfono, correo o chat. También permite ver los tickets de todos los sistemas, con los datos de quien reportó.' },
    { clave: 'gestionar', nombre: 'Gestionar los tickets de soporte', descripcion: 'Tomar, asignar, clasificar, anotar, responder, resolver y reabrir tickets. También permite ver los tickets de todos los sistemas, con los datos de quien reportó.' },
  ] },
  { slug: 'flito_tickets_config', clave: 'tickets_config', nombre: 'Configuración de soporte', elemento: 'operaciones', orden: 180, acciones: [
    { clave: 'configurar', nombre: 'Configurar los tickets de soporte', descripcion: 'Administrar tipos, áreas, prioridades, módulos, reglas de área y las personas a las que se asignan tickets.' },
    { clave: 'accesos', nombre: 'Administrar accesos de sistemas', descripcion: 'Registrar los sistemas que pueden crear tickets y emitir, cambiar o revocar sus claves de acceso.' },
  ] },
];

/** Ítems y acciones del área, padres antes que hijos. */
export const ARBOL_TICKETS: readonly NodoArbolDef[] = itemsANodos(ITEMS_TICKETS);
