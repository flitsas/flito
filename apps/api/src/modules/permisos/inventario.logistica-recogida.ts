// Épica #15021 (ADR-0062) — Continuación de la foto `inventario.generado.ts`: las guardas de la recogida del día
// (`flito-logistica-recogida.routes.ts`), desde el bloque 4 las de la libreta de direcciones
// (`flito-logistica-direcciones.routes.ts`, 0366) y desde N2 las de la API de FLIT (`flito-logistica-flit.routes.ts`,
// 0368) y, desde la Épica #15055 (B1a), las del catálogo de documentos (`flito-logistica-documentos-catalogo.routes.ts`,
// 0370) y (B3) la de `GET /viajes/opciones` y (B3 PR 2) `POST /viajes/mes/buscar` (`flito-logistica-viajes.routes.ts`).
// Van aparte por el mismo motivo que `inventario.informes.ts`: la foto está en el techo de 800 líneas
// (`max-lines`, AGENTS §19) y ese techo no se sube.
//
// Mismas reglas que el original: SE EDITA A MANO SOLO para añadir funciones nuevas JUNTO CON SU MIGRACIÓN (aquí, la
// 0360, la 0366 y la 0368). `GUARDAS_MEDIDAS` las incluye con un spread al final del array, en este mismo orden.
import type { GuardaLeida } from './inventario-guardas.js';

export const GUARDAS_MEDIDAS_LOGISTICA_RECOGIDA: GuardaLeida[] = [
  // La 0360 siembra `logistica.recogida.ver` y `logistica.recogida.asignar` a `admin` y `proveedor` (perfil de
  // coordinador de logística, 0299 / ADR-0040) y `logistica.recogida.operar` SOLO a `admin`.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/hoy", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/hoy/buscar", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/documentos/acciones", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/proveedores/:proveedorId/mensajeros", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/envios", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "PUT", ruta: "/ots/:otId/mensajero", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/devoluciones", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/ots/:otId/liberar", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/parametros", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "PUT", ruta: "/parametros", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/festivos", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/festivos", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "DELETE", ruta: "/festivos/:fecha", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/organismos", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "PUT", ruta: "/organismos/:codigo/en-ruta", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/cierres-historicos/:tramiteId/reabrir", roles: ["admin"], heredada: false },
  // Épica #15021 (bloque 4): la libreta de direcciones (`flito-logistica-direcciones.routes.ts`). La 0366 siembra
  // `logistica.direcciones.ver` y `logistica.direcciones.gestionar` a `admin` y `proveedor` (decisión 19).
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "GET", ruta: "/companias", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "GET", ruta: "/companias/:companiaId", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "POST", ruta: "/companias/:companiaId", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "PATCH", ruta: "/:id", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "POST", ruta: "/:id/predeterminada", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-direcciones.routes.ts", metodo: "POST", ruta: "/:id/desactivar", roles: ["admin","proveedor"], heredada: false },
  // Bloque 2 (la ruta del mensajero): reutiliza funciones ya sembradas, sin migración de permisos. `logistica.recogida.confirmar`
  // y `logistica.documento.escanear` las tienen `admin` y `mensajero` (como `/recogidas/confirmar` y `/escanear`); `ver`,
  // `admin` y `proveedor`; `operar`, solo `admin` (0360).
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/items/:itemId/marcar", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/ots/:otId/extras", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/ots/:otId/cerrar", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/novedades", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/novedades/:id/resolver", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "GET", ruta: "/ots/:otId/items", roles: ["admin","proveedor"], heredada: false },
  // Épica #15021, bloque 5
  // El historial por placa (`flito-logistica-historial.routes.ts`). Sin función nueva ni migración: la guarda es
  // `logistica.consola.ver` (no `logistica.documento.ver`, que el mensajero tiene por el `apoyo` de `accion.mi_ruta.ver`).
  // Un código, un reparto (`catalogo.ts`): la foto lleva el de sus otras tres guardas (`GET /`, `POST /buscar` y
  // `POST /traslados/buscar`), el del mundo plano de la 0179. Lo que el proveedor tenga hoy lo decide la base, no esta foto.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-historial.routes.ts", metodo: "POST", ruta: "/buscar", roles: ["admin","auditor"], heredada: false },
  // Épica #15021 (N2): la API de FLIT (`flito-logistica-flit.routes.ts`). La 0368 siembra `logistica.flit.recibir`
  // SOLO a `admin`; las demás rutas reusan `logistica.consola.ver`, `logistica.traslado.registrar` y
  // `logistica.actas.entregar`, con los roles de sus guardas en `flito-logistica.routes.ts`.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "GET", ruta: "/en-camino", roles: ["admin","auditor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "GET", ruta: "/en-flit", roles: ["admin","auditor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "GET", ruta: "/companias/:companiaId/mensajeros", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/recepciones", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/recepciones/correo", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/entregas-programadas", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/salidas-externas", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/lineas/aplicar-tarifa", roles: ["admin","mensajero"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/traslados/:id/entregado-transportadora", roles: ["admin","mensajero"], heredada: false },
  // N2 (servicios): `guardar: true` en la dirección decide EN LÍNEA (`tieneFuncion`) con `logistica.direcciones.gestionar`
  // de la 0366 (admin y proveedor), en `POST /entregas-programadas` y en la paquetería de `POST /salidas-externas`.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/entregas-programadas", condicion: "guardarDireccion", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-flit.routes.ts", metodo: "POST", ruta: "/salidas-externas", condicion: "guardarDireccion", roles: ["admin","proveedor"], heredada: false },
  // Épica #15055, B1a (ADR-0063, 0370): el catálogo de documentos que se recogen reutiliza `logistica.motivos.gestionar`
  // (renombrada «Gestionar catálogos de Logística»), con el reparto de la 0285: solo `admin`. Sin siembra nueva.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-documentos-catalogo.routes.ts", metodo: "GET", ruta: "/", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-documentos-catalogo.routes.ts", metodo: "POST", ruta: "/", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-documentos-catalogo.routes.ts", metodo: "PATCH", ruta: "/:id", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-documentos-catalogo.routes.ts", metodo: "PATCH", ruta: "/:id/estado", roles: ["admin"], heredada: false },
  // Épica #15055, B2 (ADR-0064): el muro de la cuenta. Reutiliza `logistica.recogida.ver` y `.operar` (0360), sin siembra
  // nueva. Un código, un reparto: `/muro/buscar` lleva el de `ver` (`admin` y `proveedor`), pero al proveedor lo deja
  // fuera la frontera (`soloSinEnlace()`), porque el muro cruza compañías.
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/muro/buscar", roles: ["admin","proveedor"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/muro/agregar", roles: ["admin"], heredada: false },
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-recogida.routes.ts", metodo: "POST", ruta: "/muro/quitar", roles: ["admin"], heredada: false },
  // Épica #15055, B3 (ADR-0065): reutiliza `logistica.viajes.registrar`, sin siembra. Cerrada a todo enlace (`soloSinEnlace()`).
  { modulo: "logistica", fichero: "flito-logistica/flito-logistica-viajes.routes.ts", metodo: "GET", ruta: "/viajes/opciones", roles: ["admin"], heredada: false },
  // Épica #15055, B3 PR 2 (ADR-0065): el mes del proveedor. Reutiliza `finanzas.reporte_costos.ver` (sin función nueva).
  // `modulo: "finanzas"` (no `logistica`): el prefijo del código debe coincidir con el módulo de la foto
  // (`catalogoDeOperaciones`); el fichero sigue en logística. Mismo reparto que el reporte de costos.
  { modulo: "finanzas", fichero: "flito-logistica/flito-logistica-viajes.routes.ts", metodo: "POST", ruta: "/viajes/mes/buscar", roles: ["admin","auditor","financiera"], heredada: false },
];
