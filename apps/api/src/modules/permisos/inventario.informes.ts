// Épica #14911 (ADR-0061) — Continuación de la foto `inventario.generado.ts`: las guardas de la rutina
// de la ficha «Cliente 360» y del módulo `informes` (PR b y PR c1). Se separaron porque la foto llegó
// al techo de 800 líneas (`max-lines`, AGENTS §19) y ese techo no se sube.
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU
// MIGRACIÓN. `GUARDAS_MEDIDAS` las incluye con un spread al final del array, en este mismo orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_INFORMES: GuardaLeida[] = [
  // Épica #14911 (ADR-0061, PR b): rutina de la ficha (0355) e informes a clientes (0354). Nacen en el árbol, sin rol de partida (solo `admin`).
  { modulo: "clients", fichero: "flito-clientes-360/flito-clientes-360.routes.ts", metodo: "GET", ruta: "/clientes/:clienteId/rutina", roles: [], heredada: false },
  { modulo: "clients", fichero: "flito-clientes-360/flito-clientes-360.routes.ts", metodo: "PUT", ruta: "/clientes/:clienteId/rutina", roles: [], heredada: false },
  { modulo: "clients", fichero: "flito-clientes-360/flito-clientes-360.routes.ts", metodo: "DELETE", ruta: "/clientes/:clienteId/rutina/:filaId", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/clientes", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/modelos", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/modelos", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "PUT", ruta: "/modelos/:id", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "DELETE", ruta: "/modelos/:id", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/informes/buscar", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/informes", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/informes/:id", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/informes/:id/pdf", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "PUT", ruta: "/informes/:id/hallazgos", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/informes/:id/confirmar", roles: [], heredada: false },
  // Épica #14911 (ADR-0061, PR c1): envío y programaciones (0357), nacen en el árbol.
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/informes/:id/envio", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/informes/:id/enviar", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/programaciones/buscar", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "GET", ruta: "/programaciones/:id", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "POST", ruta: "/programaciones", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "PUT", ruta: "/programaciones/:id", roles: [], heredada: false },
  { modulo: "informes", fichero: "flito-informes/flito-informes.routes.ts", metodo: "DELETE", ruta: "/programaciones/:id", roles: [], heredada: false },
];
