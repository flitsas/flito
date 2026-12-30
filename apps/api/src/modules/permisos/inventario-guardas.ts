// HU #12081 / #12083 — El LECTOR de montajes: qué código del catálogo exige cada ruta de los módulos
// FLITO y de trámites, leído del propio fuente.
//
// Hasta la #12083 este fichero leía `requireRole` y devolvía ROLES: era la mitad automática del
// catálogo. Desde la #12083 ninguna ruta de los ficheros en alcance lleva `requireRole`; llevan
// `exigirFuncion('<codigo>')` (o `tieneFuncion(req, '<codigo>')` dentro de un handler) y lo que se
// lee es el CÓDIGO montado. Los roles de partida ya no están en el fuente: están en la foto histórica
// `inventario.generado.ts` (qué exigía cada `requireRole` el día que dejó de decidir) y en la base.
//
// Por qué un lector de TEXTO y no importar los routers: `exigirFuncion` devuelve un middleware opaco,
// y Express no expone con qué argumentos se construyó. Importar los módulos además arrastra la
// conexión a base de datos y los crons. Leer el fuente es lo único que responde «qué código exige
// esta ruta» sin arrancar el API.
//
// Lo que este lector NO ve, y hay que saberlo:
//   · Rutas sin guarda de función (las públicas, y las que solo llevan `authMiddleware`). No son
//     operaciones del catálogo: `permisos.reconduccion-cierre.test.ts` las enumera como lista blanca.
//   · Un `exigirFuncion(` sin literal (una variable, un template). El lector FALLA en vez de adivinar:
//     un código que el catálogo no conoce es una guarda que responde `no_reconocida` a todo el mundo.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const RAIZ_MODULOS = join(AQUI, '..');

/** Una operación tal como la protegía `requireRole` el día de la foto (`inventario.generado.ts`). */
export interface GuardaLeida {
  /** Código de módulo del catálogo (`soat`, `impuestos`, `transito`…). */
  modulo: string;
  /** Ruta del fichero relativa a `src/modules`, para poder señalarla en un error. */
  fichero: string;
  metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Ruta declarada en el router, sin el prefijo de montaje. */
  ruta: string;
  /**
   * Solo en las guardas EN LÍNEA (dentro del handler, con `tieneFuncion`): la condición que las
   * distingue de la ruta que las contiene (`_forzarContinuar`, `ajena`). Entra en la llave.
   */
  condicion?: string;
  /** Roles que exigía la guarda, ordenados. */
  roles: string[];
  /** `true` si la guarda venía de un `router.use(...)` y no de la propia línea de la ruta. */
  heredada: boolean;
}

/** Un código del catálogo tal como está MONTADO hoy en el fuente. */
export interface MontajeLeido {
  fichero: string;
  /** Nulos cuando el código se pide en línea con `tieneFuncion(req, …)`. */
  metodo: GuardaLeida['metodo'] | null;
  ruta: string | null;
  codigo: string;
}

/** Un fichero de rutas en alcance y el módulo del catálogo al que aporta sus operaciones. */
export interface FicheroEnAlcance {
  modulo: string;
  fichero: string;
}

/**
 * Los ficheros en alcance del Feature #12072: FLITO, trámites de tránsito y usuarios.
 *
 * `clients` queda FUERA a propósito (el Feature lo excluye) y también todo lo legacy que no es ni
 * FLITO ni trámites: PESV, mantenimiento, LAFT, flota, conductores, rutas, SOAT legacy, RNDC,
 * privacidad, Siigo y vehículos. Esos los trajeron después las HU #13421, #13422 y #13423 (ADR-0023)
 * a `FICHEROS_LEGADO_EN_ALCANCE`; que no estén aquí no es un olvido, es el alcance (AC4/AC5 de la #12083).
 */
export const FICHEROS_EN_ALCANCE: FicheroEnAlcance[] = [
  { modulo: 'soat', fichero: 'flito-soat/flito-soat.routes.ts' },
  { modulo: 'soat', fichero: 'flito-soat/flito-soat-cliente.routes.ts' },
  { modulo: 'soat', fichero: 'flito-soat/flito-soat-masivo.routes.ts' }, // HU #14131
  { modulo: 'soat', fichero: 'flito-soat/flito-soat-incompletas-completar.routes.ts' }, // HU #14136
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.routes.ts' },
  { modulo: 'derechos', fichero: 'flito-derechos/flito-derechos.routes.ts' },
  { modulo: 'revisiones', fichero: 'flito-revisiones/flito-revisiones.routes.ts' },
  { modulo: 'tramites', fichero: 'flito-tramites/flito-tramites.routes.ts' },
  { modulo: 'tablero', fichero: 'flito-tablero/flito-tablero.routes.ts' },
  { modulo: 'bitacora', fichero: 'flito-bitacora/flito-bitacora.routes.ts' },
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica.routes.ts' },
  { modulo: 'bolsas', fichero: 'flito-bolsas/flito-bolsas.routes.ts' },
  { modulo: 'conciliacion', fichero: 'flito-conciliacion/flito-conciliacion.routes.ts' },
  { modulo: 'comparendos', fichero: 'flito-comparendos/flito-comparendos.routes.ts' },
  { modulo: 'liquidacion', fichero: 'flito-liquidacion/flito-liquidacion.routes.ts' },
  { modulo: 'parametrizacion', fichero: 'flito-parametrizacion/flito-parametrizacion.routes.ts' },
  { modulo: 'parametrizacion', fichero: 'flito-parametrizacion/flito-tarifas-proveedor.routes.ts' }, // Épica #13763 (ADR-0041)
  { modulo: 'parametrizacion', fichero: 'flito-parametrizacion/flito-proveedores.routes.ts' }, // HU #14332
  { modulo: 'sync', fichero: 'flito-sync/flito-sync.routes.ts' },
  { modulo: 'tramite', fichero: 'tramites/tramites.routes.ts' },
  { modulo: 'tramite', fichero: 'tramites/ocr-docs.routes.ts' },
  { modulo: 'tramite', fichero: 'tramites/identidad.routes.ts' },
  { modulo: 'transito', fichero: 'tramites/transito.routes.ts' },
  { modulo: 'transito', fichero: 'tramites/transito-config.routes.ts' },
  { modulo: 'usuarios', fichero: 'users/users.routes.ts' },
  // HU #12084: el mantenimiento de roles entra al alcance con sus siete guardas.
  { modulo: 'permisos', fichero: 'permisos/permisos.routes.ts' },
  // HU #12545: servicios adicionales por trámite; módulo propio bajo /api/finanzas (finanzas/ sigue legacy).
  { modulo: 'finanzas', fichero: 'finanzas-servicios-adicionales/finanzas-servicios-adicionales.routes.ts' },
  // HU #12611: la puerta universal de comprobantes; módulo propio bajo /api/flito/comprobantes.
  { modulo: 'comprobantes', fichero: 'flito-comprobantes/flito-comprobantes.routes.ts' },
  // HU #12619: viajes adicionales de logística; fichero hermano bajo /api/flito/logistica.
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-viajes.routes.ts' },
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-motivos.routes.ts' }, // HU #14119
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-documentos-catalogo.routes.ts' }, // Épica #15055, B1a (ADR-0063)
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-recogida.routes.ts' }, // Épica #15021 (ADR-0062): la recogida del día
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-direcciones.routes.ts' }, // Épica #15021 (B4): la libreta de direcciones de entrega
  // Épica #15021, bloque 5
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-historial.routes.ts' }, // el historial por placa
  { modulo: 'logistica', fichero: 'flito-logistica/flito-logistica-flit.routes.ts' }, // Épica #15021 (N2): la API de FLIT
  // HU #13061: el acceso de FLITO a FLIT 2; fichero hermano bajo /api/flito/sync, funciones del módulo tramites.
  { modulo: 'tramites', fichero: 'flito-sync/flit2.routes.ts' },
  // HU #13237: interruptor por fuente (PUT); el GET, que reutiliza el código, vive en
  // `flito-sync-interruptores-lectura.routes.ts`, fuera de la lista (como `flit2-probar.routes.ts`).
  { modulo: 'tramites', fichero: 'flito-sync/flito-sync-interruptores.routes.ts' },
  // Épica #14596, bloque 6 (D7): los cinco PUT/POST del detector y de la vigencia SOAT, mismos paths bajo
  // /api/flito/sync, en un fichero hermano con su módulo (el código tiene que empezar por el del fichero).
  { modulo: 'procesos_automaticos', fichero: 'flito-sync/flito-sync-procesos-automaticos.routes.ts' },
  // HU #12833: corrección de la dirección del comprador; sub-router propio de impuestos (así el
  // inventario no arrastra `POST /:id/reanalizar`, cuyo código ya es de `POST /:id/certificar`).
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.direccion.routes.ts' },
  // HU #14664: corregir o reintentar número/fecha/avalúo de la factura; sub-router propio.
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.documento-factura.routes.ts' },
  // HU #13269: reemplazo del comprobante de pago; sub-router propio de impuestos (solo esta ruta).
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.recibo-reemplazo.routes.ts' },
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.certificacion-directa.routes.ts' },
  // Épica #14713 (ADR-0056): lista blanca de clases de bajo cilindraje; sub-router propio (lectura con la función de la
  // cola, escritura con `impuestos.clases_bajo_cilindraje.editar`).
  { modulo: 'impuestos', fichero: 'flito-impuestos/flito-impuestos.clases-bajo-cilindraje.routes.ts' },
  // HU #12997: lectura de las solicitudes SOAT incompletas (RUNT caído); fichero hermano de soat.
  { modulo: 'soat', fichero: 'flito-soat/flito-soat-incompletas.routes.ts' },
  { modulo: 'soat', fichero: 'flito-soat/flito-soat-documentos.routes.ts' }, // HU #13362
  // HU #13889 (ADR-0028): expediente documental de la compañía; submódulo propio de bolsas.
  { modulo: 'bolsas', fichero: 'flito-bolsas-documentos/flito-bolsas-documentos.routes.ts' },
  // HU #13900 (ADR-0029): catálogo del modelo único de bolsa; sub-router de flito-bolsas.routes.ts.
  { modulo: 'bolsas', fichero: 'flito-bolsas/flito-bolsas.catalogo.routes.ts' },
  // HU #13907: rama tránsito del catálogo (mismas rutas, fichero propio para que su llave sea distinta).
  { modulo: 'bolsas', fichero: 'flito-bolsas/flito-bolsas.catalogo-transito.routes.ts' },
  // HU #13941: las funciones de Dr. Flit, en línea (`tieneFuncion`) en su fichero de guardas; las usan
  // `dr-flit.routes.ts`, `dr-flit-chat.routes.ts` y los POST /buscar de trámites, SOAT, impuestos y derechos.
  { modulo: 'drflit', fichero: 'flito-dr-flit/dr-flit.funciones.ts' },
  // Épica #14590: la Torre de Control (`exigirFuncion` por ruta).
  { modulo: 'torre', fichero: 'flito-torre/flito-torre.routes.ts' },
  { modulo: 'torre', fichero: 'flito-torre/flito-torre.tableros.routes.ts' },
  // ADR-0047 (B1): el detalle universal; en línea, el dinero y las funciones de origen de cada cifra.
  { modulo: 'torre', fichero: 'flito-torre/flito-torre.detalle.routes.ts' },
  // Épica #14548 (ADR-0051): el visor de solo lectura de consumo de IA (`exigirFuncion` por ruta). Módulo con guion
  // bajo: `catalogoDeOperaciones` exige que el prefijo del código de la operación coincida con este `modulo`.
  { modulo: 'ia_consumo', fichero: 'ia-consumo/ia-consumo.routes.ts' },
  // Épica #14560 (ADR-0045): vistas de columnas; solo su función de administración es literal (la de acceso a la
  // tabla la resuelve `guardaTabla` desde el catálogo de tablas).
  { modulo: 'tramites', fichero: 'flito-vistas-columnas/flito-vistas-columnas.routes.ts' },
  // Épica #14783 (ADR-0052): reemplazar/eliminar soportes (router factory montado en trámites, SOAT e impuestos). Solo
  // la escritura es literal (`tramites.soportes.cambiar`); la lectura es la «Ver soportes» del contexto del montaje.
  { modulo: 'tramites', fichero: 'flito-soportes-cambio/flito-soportes-cambio.routes.ts' },
  // Épica #14782 (ADR-0057): lotes «entregado» para FLIT 2 (reemplaza `flito-compuerta`, retirado).
  { modulo: 'tramites', fichero: 'flito-lotes/flito-lotes.routes.ts' },
  // Épica #14682 (ADR-0058): administración del enlace sin login de la torre por cliente (exclusiva del Administrador).
  { modulo: 'clients', fichero: 'flito-torre-cliente/flito-torre-cliente.routes.ts' },
  // Bug #14921: descarte masivo de SOAT e impuestos viejos (exclusiva del Administrador).
  { modulo: 'descarte', fichero: 'flito-descarte/flito-descarte.routes.ts' },
  // Épica #14712 (ADR-0060): envío de soportes por correo (`exigirFuncion` por ruta, prefijo `envio_soportes.`).
  { modulo: 'envio_soportes', fichero: 'flito-envio-soportes/flito-envio-soportes.routes.ts' },
  // Épica #14911 (ADR-0061): ficha «Cliente 360» (`exigirFuncion` por ruta, prefijo `clients.clientes_360.`).
  { modulo: 'clients', fichero: 'flito-clientes-360/flito-clientes-360.routes.ts' },
  // Épica #14911 (ADR-0061, PR b): informes a clientes (`exigirFuncion` por ruta, prefijo `informes.`).
  { modulo: 'informes', fichero: 'flito-informes/flito-informes.routes.ts' },
  // Épica #15147 (ADR-0066): ingesta de comprobantes desde Outlook (`exigirFuncion` por ruta, prefijo `outlook_ingesta.`).
  { modulo: 'outlook_ingesta', fichero: 'flito-outlook-ingesta/flito-outlook-ingesta.routes.ts' },
  // Épica #15149 (ADR-0067): catálogo de Drives de secretarías (`exigirFuncion` por ruta, prefijo `drives_secretarias.`).
  { modulo: 'drives_secretarias', fichero: 'flito-drives-secretarias/flito-drives-secretarias.routes.ts' },
  // Épica #15202 (ADR-0069): tickets de soporte (`exigirFuncion` por ruta, prefijo `tickets.`).
  { modulo: 'tickets', fichero: 'flito-tickets/flito-tickets.routes.ts' },
  { modulo: 'tickets', fichero: 'flito-tickets/flito-tickets.config.routes.ts' },
  { modulo: 'tickets', fichero: 'flito-tickets/flito-tickets.credenciales.routes.ts' },
];

/**
 * HU #13421 (ADR-0023): los ficheros LEGACY reconducidos que montan `exigirFuncion` (transitorios
 * «Administrar <ítem>» y operaciones permanentes). Lista aparte de `FICHEROS_EN_ALCANCE` porque su
 * forma es otra: cada ruta lleva su página por ítem (`requirePage('pesv_<item>')`) y solo las que
 * hoy exigían rol llevan además `exigirFuncion`; las de solo lectura no son operaciones del catálogo.
 * Su red de cierre está en `permisos.reconduccion-cierre.test.ts` (FICHEROS_LEGADO_DE_RUTAS).
 */
export const FICHEROS_LEGADO_EN_ALCANCE: FicheroEnAlcance[] = [
  { modulo: 'pesv', fichero: 'pesv/export.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/export-diagnostico.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/diagnostico.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/diagnostico-evidencias.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/comite.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/plan.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/policy.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/huerfanos.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/raci.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/normativa.routes.ts' },
  { modulo: 'pesv', fichero: 'pesv/retencion.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/drivers.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/documents.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/trainings.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/incidents.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/checklists.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/alcohol.routes.ts' },
  { modulo: 'drivers', fichero: 'drivers/emergency.routes.ts' },
  { modulo: 'jornadas', fichero: 'jornadas/jornadas.routes.ts' },
  { modulo: 'rum', fichero: 'rum/rum.routes.ts' },  // HU #13422 (ADR-0023): los ocho directorios de operación.
  { modulo: 'maintenance', fichero: 'maintenance/catalog.routes.ts' },
  { modulo: 'maintenance', fichero: 'maintenance/routines.routes.ts' },
  { modulo: 'maintenance', fichero: 'maintenance/schedule.routes.ts' },
  { modulo: 'maintenance', fichero: 'maintenance/parts.routes.ts' },
  { modulo: 'maintenance', fichero: 'maintenance/preorders.routes.ts' },
  { modulo: 'maintenance', fichero: 'maintenance/workorders.routes.ts' },
  { modulo: 'vehicles', fichero: 'vehicles/vehicles.routes.ts' },
  { modulo: 'vehicles', fichero: 'vehicles/ocr.routes.ts' },
  { modulo: 'fleet', fichero: 'fleet/vehicles.routes.ts' },
  { modulo: 'fleet', fichero: 'fleet/links.routes.ts' },
  { modulo: 'fleet', fichero: 'fleet/documents.routes.ts' },
  { modulo: 'rndc', fichero: 'rndc/credenciales.routes.ts' },
  { modulo: 'rndc', fichero: 'rndc/manifiestos.routes.ts' },
  { modulo: 'rutas', fichero: 'rutas/routes.routes.ts' },
  { modulo: 'rutas', fichero: 'rutas/risk.routes.ts' },
  { modulo: 'rutas', fichero: 'rutas/pernocta.routes.ts' },
  { modulo: 'liquidacion', fichero: 'liquidacion/liquidacion.routes.ts' },
  { modulo: 'finanzas', fichero: 'finanzas/finanzas.routes.ts' },
  { modulo: 'clients', fichero: 'clients/clients.routes.ts' },
  // HU #13423 (ADR-0023): los seis directorios sensibles (siigo/ con sus acciones, en línea en
  // `siigo.permisos.ts`) y las cuatro operaciones que solo pedían sesión (runt/, integraciones/).
  { modulo: 'laft', fichero: 'laft/lists.routes.ts' },
  { modulo: 'laft', fichero: 'laft/counterparties.routes.ts' },
  { modulo: 'laft', fichero: 'laft/audit.routes.ts' },
  { modulo: 'laft', fichero: 'laft/trainings.routes.ts' },
  { modulo: 'laft', fichero: 'laft/unusual.routes.ts' },
  { modulo: 'laft', fichero: 'laft/audit-plan/audit-plan.routes.ts' },
  { modulo: 'laft', fichero: 'laft/ros.routes.ts' },
  { modulo: 'laft', fichero: 'laft/sirel/ros-export.routes.ts' },
  { modulo: 'laft', fichero: 'laft/cash/aros.routes.ts' },
  { modulo: 'laft', fichero: 'laft/cash/rte.routes.ts' },
  { modulo: 'laft', fichero: 'laft/cash/cash.routes.ts' },
  { modulo: 'laft', fichero: 'laft/employees/employees.routes.ts' },
  { modulo: 'laft', fichero: 'laft/manual/manual.routes.ts' },
  { modulo: 'laft', fichero: 'laft/retencion/retencion.routes.ts' },
  { modulo: 'laft', fichero: 'laft/dashboard/dashboard.routes.ts' },
  { modulo: 'laft', fichero: 'laft/sync/sync.routes.ts' },
  { modulo: 'laft', fichero: 'laft/officer/officer.routes.ts' },
  { modulo: 'privacy', fichero: 'privacy/privacy.routes.ts' },
  { modulo: 'privacy', fichero: 'privacy/pii-access.routes.ts' },
  { modulo: 'firma', fichero: 'firma/firma.routes.ts' },
  { modulo: 'drive', fichero: 'drive/drive.routes.ts' },
  { modulo: 'drive', fichero: 'drive/procesador.routes.ts' },
  { modulo: 'soat', fichero: 'soat/batch.routes.ts' },
  { modulo: 'soat', fichero: 'soat/soat.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/credenciales.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/compuerta.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/ciudades-mapeo.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/ciudades.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/mapeo-conceptos.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/linea-tiempo.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/freno.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/parametrizacion.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/validador-cliente.routes.ts' },
  { modulo: 'siigo', fichero: 'siigo/siigo.permisos.ts' },
  { modulo: 'runt', fichero: 'runt/runt.routes.ts' },
  { modulo: 'integraciones', fichero: 'integraciones/integraciones.routes.ts' },
  // HU #13428 (AC3): `GET /api/auth/perfil` («Ver mis datos»). El resto de `auth/` (login, `/me`, logout) no
  // lleva guarda de función: es la entrada a la sesión y el shell de todos.
  { modulo: 'perfil', fichero: 'auth/auth.routes.ts' },
  // Épica #14706 (addendum 2026-12-11 de ADR-0059, revoca D7): `/api/auth/mfa*`, la autogestión del MFA propio. Leer
  // reutiliza `perfil.datos.ver`; las cuatro mutaciones piden `perfil.mfa.gestionar` (función propia, revocable).
  { modulo: 'perfil', fichero: 'auth/auth-mfa.routes.ts' },
];

/** Quita comentarios de bloque y de línea sin tocar el contenido de las cadenas simples. */
export function sinComentarios(fuente: string): string {
  return fuente
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
}

/**
 * La regex de rutas con la que la #12081 leyó las 217 guardas: el trozo entre la ruta y el handler
 * es donde vive la guarda propia; se corta en el handler (`async (`, `(req`, `(_req`) para no
 * arrastrar el cuerpo entero de la función, o en el `);` que cierra la declaración cuando el handler
 * es una referencia (`router.post('/x', exigirFuncion('…'), traspaso(...));`, impuestos).
 */
const RUTAS = /router\.(get|post|put|patch|delete)\(\s*'([^']*)'\s*,([\s\S]{0,500}?)(?:async\s*\(|\(\s*_?req\b|\(\s*\)\s*=>|\);)/g;

// El objeto admite dígitos desde la HU #13061 (`tramites.flit2.*`); módulo y acción siguen sin ellos.
// HU #13907: admite UN sub-objeto opcional (`bolsas.transito.cierres.ver`, `bolsas.transito.cierre.crear`, ADR-0029 Q3).
const CODIGO = /^'([a-z_]+\.[a-z0-9_]+(?:\.[a-z_]+)?\.[a-z_]+)'$/;

function codigoDe(argumentos: string, fichero: string, forma: string): string {
  const literal = CODIGO.exec(argumentos.trim());
  if (literal) return literal[1];
  throw new Error(
    `inventario-guardas: no sé qué código exige \`${forma}(${argumentos})\` en ${fichero}. ` +
    'La guarda va con el código literal: adivinarlo montaría una guarda que el catálogo no conoce.',
  );
}

/**
 * Lee un fichero de rutas y devuelve un montaje por `exigirFuncion('<codigo>')` a nivel de ruta y
 * otro por cada `tieneFuncion(req, '<codigo>')` en línea (estos con método y ruta nulos).
 */
export function leerMontajes({ fichero }: FicheroEnAlcance, raiz = RAIZ_MODULOS): MontajeLeido[] {
  const fuente = sinComentarios(readFileSync(join(raiz, fichero), 'utf8'));
  const salida: MontajeLeido[] = [];

  for (const m of fuente.matchAll(RUTAS)) {
    const entre = m[3];
    const guarda = /exigirFuncion\(([^)]*)\)/.exec(entre);
    if (!guarda) continue; // ruta sin guarda de función: pública o solo authMiddleware
    salida.push({
      fichero,
      metodo: m[1].toUpperCase() as GuardaLeida['metodo'],
      ruta: m[2],
      codigo: codigoDe(guarda[1], fichero, 'exigirFuncion'),
    });
  }

  for (const m of fuente.matchAll(/tieneFuncion\(([^)]*)\)/g)) {
    const [, argumentos] = /^\s*req\s*,(.*)$/s.exec(m[1]) ?? [];
    if (argumentos === undefined) {
      throw new Error(`inventario-guardas: \`tieneFuncion(${m[1]})\` en ${fichero} no recibe \`req\` como primer argumento.`);
    }
    salida.push({ fichero, metodo: null, ruta: null, codigo: codigoDe(argumentos, fichero, 'tieneFuncion') });
  }
  return salida;
}

/** Todos los montajes del alcance, en orden estable (fichero, posición en el fuente). */
export function montajesDeFunciones(raiz = RAIZ_MODULOS): MontajeLeido[] {
  return [...FICHEROS_EN_ALCANCE, ...FICHEROS_LEGADO_EN_ALCANCE].flatMap((f) => leerMontajes(f, raiz));
}

/**
 * La llave con la que el catálogo de negocio nombra una guarda: `<fichero> <MÉTODO> <ruta>`, y entre
 * corchetes la condición cuando la guarda es en línea (`… PATCH /:id [_forzarContinuar]`).
 */
export function llaveDe(g: Pick<GuardaLeida, 'fichero' | 'metodo' | 'ruta' | 'condicion'>): string {
  return `${g.fichero} ${g.metodo} ${g.ruta}${g.condicion ? ` [${g.condicion}]` : ''}`;
}
