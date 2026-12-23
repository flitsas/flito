// Épica #14712 (ADR-0060) — Continuación de la foto `inventario.generado.ts`: las guardas del módulo
// `envio_soportes`. Se separaron porque la foto llegó al techo de 800 líneas (`max-lines`, AGENTS §19).
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU
// MIGRACIÓN. `GUARDAS_MEDIDAS` las incluye con un spread, en este orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_ENVIO_SOPORTES: GuardaLeida[] = [
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/probar", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/ajustes", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "PUT", ruta: "/ajustes", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/enviar", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/avisos", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/avisos/:id/reconocer", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/config/companias", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/config/usuarios-prueba", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/config/:companiaId", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "PUT", ruta: "/config/:companiaId", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/config/:companiaId/estado", roles: [], heredada: false },
  // Bug #15200: multi-programación — alta/edición de línea (reutiliza `envio_soportes.config.editar`).
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/config/:companiaId/programaciones", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "PUT", ruta: "/config/:companiaId/programaciones/:configId", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/config/:companiaId/programaciones/:configId/eliminar", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/config/:companiaId/historial", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/companias/:companiaId/correos", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "PUT", ruta: "/companias/:companiaId/correos", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/bandeja/buscar", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "GET", ruta: "/tramites/:tramiteId/envios", roles: [], heredada: false },
  { modulo: "envio_soportes", fichero: "flito-envio-soportes/flito-envio-soportes.routes.ts", metodo: "POST", ruta: "/reenviar", roles: [], heredada: false },
];
