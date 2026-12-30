// Épica #15202 (ADR-0069) — Continuación de la foto `inventario.generado.ts`: las guardas del módulo `tickets`. Aparte por el
// techo de 800 líneas (`max-lines`, AGENTS §19).
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU MIGRACIÓN. Nacen en el árbol
// (0398), sin rol de partida (solo `admin`).
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_TICKETS: GuardaLeida[] = [
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/opciones", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/opciones/modulos", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/asignables", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/", condicion: "asignar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/buscar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/numero/:numero", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "GET", ruta: "/:id/eventos", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/estado", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/clasificacion", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/asignar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/notas", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/respuestas", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/resolver", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.routes.ts", metodo: "POST", ruta: "/:id/reabrir", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "GET", ruta: "/catalogos", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/catalogos/tipos", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PATCH", ruta: "/catalogos/tipos/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/catalogos/areas", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PATCH", ruta: "/catalogos/areas/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PATCH", ruta: "/catalogos/prioridades/:codigo", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "GET", ruta: "/catalogos/modulos", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PATCH", ruta: "/catalogos/modulos/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/catalogos/modulos/:id/fusionar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "GET", ruta: "/reglas/areas", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PUT", ruta: "/reglas/areas", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "DELETE", ruta: "/reglas/areas/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/directorio/buscar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/directorio/cuentas/buscar", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/directorio", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "PATCH", ruta: "/directorio/:id", roles: [], heredada: false },
  { modulo: "tickets", fichero: "flito-tickets/flito-tickets.config.routes.ts", metodo: "POST", ruta: "/directorio/:id/vincular", roles: [], heredada: false },
];
