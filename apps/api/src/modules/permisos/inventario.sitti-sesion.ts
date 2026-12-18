// Épica #15156 (ADR-0067) — Continuación de la foto `inventario.generado.ts`: renovar sesión
// OneDrive SITTI (`/drive/sesion/*`). Se separaron porque la foto llegó al techo de 800 líneas
// (`max-lines`, AGENTS §19).
//
// Mismos roles que GET /drive/archivos (`derechos.drive.listar`); sin función nueva ni siembra.
// `GUARDAS_MEDIDAS` las incluye con un spread al final del array, en este orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_SITTI_SESION: GuardaLeida[] = [
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/iniciar", roles: ["admin","auditor"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/estado", roles: ["admin","auditor"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/vnc", roles: ["admin","auditor"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/vnc/*", roles: ["admin","auditor"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/cancelar", roles: ["admin","auditor"], heredada: false },
];
