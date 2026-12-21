// Épica #15149 (ADR-0067) — Continuación de la foto `inventario.generado.ts`: las guardas del módulo
// `drives_secretarias` (Drives y secretarías). Se separaron porque la foto llegó al techo de 800 líneas
// (`max-lines`, AGENTS §19).
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU
// MIGRACIÓN. `GUARDAS_MEDIDAS` las incluye con un spread al final del array, en este orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_DRIVES_SECRETARIAS: GuardaLeida[] = [
  // Nacen en el árbol (0385), sin rol de partida (solo `admin`).
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "GET", ruta: "/conexiones", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "PATCH", ruta: "/conexiones/:id", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/resolver-enlace", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/probar", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/resolver-enlace", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "GET", ruta: "/conexiones/:id/archivos", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "GET", ruta: "/conexiones/:id/historial", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "GET", ruta: "/conexiones/:id/historial/:archivoId", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/procesar", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "PATCH", ruta: "/conexiones/:id/automatico", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/desactivar", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/reactivar", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "POST", ruta: "/conexiones/:id/archivos/buscar", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "GET", ruta: "/conexiones/:id/carpetas/excluidas", roles: [], heredada: false },
  { modulo: "drives_secretarias", fichero: "flito-drives-secretarias/flito-drives-secretarias.routes.ts", metodo: "PUT", ruta: "/conexiones/:id/carpetas/:carpetaId/exclusion", roles: [], heredada: false },
];
