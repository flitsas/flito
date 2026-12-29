// Épica #15147 (ADR-0066) — Continuación de la foto `inventario.generado.ts`: las guardas del módulo
// `outlook_ingesta` (comprobantes desde Outlook). Se separaron porque la foto llegó al techo de 800 líneas
// (`max-lines`, AGENTS §19).
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU
// MIGRACIÓN. `GUARDAS_MEDIDAS` las incluye con un spread al final del array, en este orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_OUTLOOK_INGESTA: GuardaLeida[] = [
  // Nacen en el árbol (0379, 0381), sin rol de partida (solo `admin`). GET /historial reutiliza `conexion.ver`.
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "GET", ruta: "/conexion", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "GET", ruta: "/remitentes", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "GET", ruta: "/historial", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "POST", ruta: "/oauth/iniciar", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "POST", ruta: "/desconectar", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "PATCH", ruta: "/conexion", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "PUT", ruta: "/remitentes", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "GET", ruta: "/admin/conexiones", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "PUT", ruta: "/admin/conexiones/:id/remitentes", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "GET", ruta: "/config", roles: [], heredada: false },
  { modulo: "outlook_ingesta", fichero: "flito-outlook-ingesta/flito-outlook-ingesta.routes.ts", metodo: "PUT", ruta: "/config", roles: [], heredada: false },
];
