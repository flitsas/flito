// Épica #15156 (ADR-0067) — Continuación de la foto `inventario.generado.ts`: renovar sesión
// OneDrive SITTI (`/drive/sesion/*`). Se separaron porque la foto llegó al techo de 800 líneas
// (`max-lines`, AGENTS §19).
//
// Reutiliza `derechos.drive.procesar` (admin-only; AC6 auditor observa, no ejecuta).
// Sin función nueva ni siembra. `GUARDAS_MEDIDAS` las incluye con un spread al final del array.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_SITTI_SESION: GuardaLeida[] = [
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/iniciar", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/estado", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/vnc", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/vnc/*", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/cancelar", roles: ["admin"], heredada: false },
];
