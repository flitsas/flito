// Épica #15156 (ADR-0067) — Continuación de la foto `inventario.generado.ts`: renovar sesión
// OneDrive SITTI (`/drive/sesion/*`); y después la corrida automática y el lote del Drive. Se separaron porque la foto llegó al techo de 800 líneas
// (`max-lines`, AGENTS §19).
//
// Reutiliza `derechos.drive.procesar` (admin-only; AC6 auditor observa, no ejecuta).
// El visor (`GET /drive/sesion/vnc*`) no está: no lleva guarda de función, lo autoriza el ticket.
// Sin función nueva ni siembra. `GUARDAS_MEDIDAS` las incluye con un spread al final del array.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_SITTI_SESION: GuardaLeida[] = [
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/iniciar", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/sesion/estado", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/sesion/cancelar", roles: ["admin"], heredada: false },
  // Corrida automática y «Procesar todo»: ver el estado reutiliza `derechos.drive.listar`.
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/automatico", roles: ["admin", "auditor"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "PUT", ruta: "/drive/automatico", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/lote/previa", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "GET", ruta: "/drive/lote", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/lote", roles: ["admin"], heredada: false },
  { modulo: "derechos", fichero: "flito-derechos/flito-derechos.routes.ts", metodo: "POST", ruta: "/drive/lote/detener", roles: ["admin"], heredada: false },
];
