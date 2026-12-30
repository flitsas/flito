import 'express-async-errors';
import express from 'express';
import crypto from 'crypto';
import cors from 'cors';
import helmet from 'helmet';
import { sql } from 'drizzle-orm';
import { CABECERA_CERTIFICADOS_OMITIDOS, CABECERAS_ZIP_SOPORTES } from '@operaciones/shared-types';
import { env, corsOrigins } from './config/env.js';
import { db, getPoolStats } from './db/client.js';
import { errorHandler } from './shared/middleware/errorHandler.js';
import { metricsAuth } from './shared/middleware/metricsAuth.js';
import { esUuid } from './shared/utils/uuid.js';
import { registry } from './shared/metrics.js';
import { apiLimiter, authLimiter, desafioLimiter, metricsLimiter } from './shared/middleware/rateLimiter.js';
import authRoutes from './modules/auth/auth.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import vehiclesRoutes from './modules/vehicles/vehicles.routes.js';
import soatRoutes from './modules/soat/soat.routes.js';
import runtRoutes from './modules/runt/runt.routes.js';
import integracionesRoutes from './modules/integraciones/integraciones.routes.js';
import ocrRoutes from './modules/vehicles/ocr.routes.js';
import clientsRoutes from './modules/clients/clients.routes.js';
import flitoParametrizacionRoutes from './modules/flito-parametrizacion/flito-parametrizacion.routes.js';
import flitoSyncRoutes from './modules/flito-sync/flito-sync.routes.js';
import flit2Routes from './modules/flito-sync/flit2.routes.js';
import flit2AvisosRoutes, { RUTA_AVISOS_FLIT2 } from './modules/flito-sync/flit2-avisos.routes.js';
import permisosRoutes from './modules/permisos/permisos.routes.js';
import flitoSoatRoutes from './modules/flito-soat/flito-soat.routes.js';
import { flitoSoportesCambioRouter } from './modules/flito-soportes-cambio/flito-soportes-cambio.routes.js'; // Épica #14783
import { conAlcance } from './shared/middleware/frontera-enlace.js';
import flitoSoatClienteRoutes from './modules/flito-soat/flito-soat-cliente.routes.js';
import flitoSoatIncompletasRoutes from './modules/flito-soat/flito-soat-incompletas.routes.js';
import flitoSoatDocumentosRoutes from './modules/flito-soat/flito-soat-documentos.routes.js';
import flitoImpuestosRoutes from './modules/flito-impuestos/flito-impuestos.routes.js';
import flitoDerechosRoutes from './modules/flito-derechos/flito-derechos.routes.js';
import flitoDerechosSittiVisorRoutes from './modules/flito-derechos/flito-derechos-sitti-visor.routes.js';
import flitoLiquidacionRoutes from './modules/flito-liquidacion/flito-liquidacion.routes.js';
import flitoRevisionesRoutes from './modules/flito-revisiones/flito-revisiones.routes.js';
import flitoLotesRoutes from './modules/flito-lotes/flito-lotes.routes.js'; // Épica #14782 (ADR-0057)
import flitoTramitesRoutes from './modules/flito-tramites/flito-tramites.routes.js';
import flitoVistasColumnasRoutes from './modules/flito-vistas-columnas/flito-vistas-columnas.routes.js';
import { vistasColumnasConFrontera } from './modules/flito-vistas-columnas/flito-vistas-columnas.montaje.js';
import flitoTableroRoutes from './modules/flito-tablero/flito-tablero.routes.js';
import flitoDescarteRoutes from './modules/flito-descarte/flito-descarte.routes.js';
import flitoAvisosRoutes from './modules/flito-avisos/flito-avisos.routes.js';
import flitoAvisosPushRoutes from './modules/flito-avisos/flito-avisos-push.routes.js';
import flitoEnvioSoportesRoutes from './modules/flito-envio-soportes/flito-envio-soportes.routes.js';
import flitoJerarquiaRoutes from './modules/flito-jerarquia/flito-jerarquia.routes.js';
import flitoTorreClienteRoutes from './modules/flito-torre-cliente/flito-torre-cliente.routes.js';
import flitoClientes360Routes from './modules/flito-clientes-360/flito-clientes-360.routes.js';
import flitoOutlookIngestaRoutes from './modules/flito-outlook-ingesta/flito-outlook-ingesta.routes.js';
import flitoDrivesSecretariasRoutes from './modules/flito-drives-secretarias/flito-drives-secretarias.routes.js';
import flitoTicketsRoutes from './modules/flito-tickets/flito-tickets.routes.js';
import flitoTicketsSistemasRoutes, { RUTA_TICKETS_SISTEMAS } from './modules/flito-tickets/flito-tickets.sistemas.routes.js';
import flitoInformesRoutes from './modules/flito-informes/flito-informes.routes.js';
import torreClientePublicRoutes from './modules/flito-torre-cliente/flito-torre-cliente.public.routes.js';
import ticketsPublicRoutes from './modules/flito-tickets/flito-tickets.public.routes.js';
import flitoDrFlitRoutes from './modules/flito-dr-flit/dr-flit.routes.js';
import flitoBitacoraRoutes from './modules/flito-bitacora/flito-bitacora.routes.js';
import flitoProveedoresRoutes from './modules/flito-parametrizacion/flito-proveedores.routes.js';
import flitoTarifasProveedorRoutes from './modules/flito-parametrizacion/flito-tarifas-proveedor.routes.js';
import flitoTorreRoutes from './modules/flito-torre/flito-torre.routes.js';
import flitoTorreTablerosRoutes from './modules/flito-torre/flito-torre.tableros.routes.js';
import flitoTorreDetalleRoutes from './modules/flito-torre/flito-torre.detalle.routes.js';
import flitoLogisticaRoutes from './modules/flito-logistica/flito-logistica.routes.js';
import flitoLogisticaViajesRoutes from './modules/flito-logistica/flito-logistica-viajes.routes.js';
import flitoLogisticaMotivosRoutes from './modules/flito-logistica/flito-logistica-motivos.routes.js';
import flitoLogisticaDocumentosCatalogoRoutes from './modules/flito-logistica/flito-logistica-documentos-catalogo.routes.js';
import flitoLogisticaRecogidaRoutes from './modules/flito-logistica/flito-logistica-recogida.routes.js';
import flitoLogisticaDireccionesRoutes from './modules/flito-logistica/flito-logistica-direcciones.routes.js';
// Épica #15021, bloque 5
import flitoLogisticaHistorialRoutes from './modules/flito-logistica/flito-logistica-historial.routes.js';
import flitoLogisticaFlitRoutes from './modules/flito-logistica/flito-logistica-flit.routes.js';
import flitoBolsasRoutes from './modules/flito-bolsas/flito-bolsas.routes.js';
import flitoBolsasDocumentosRoutes from './modules/flito-bolsas-documentos/flito-bolsas-documentos.routes.js';
import flitoComparendosRoutes from './modules/flito-comparendos/flito-comparendos.routes.js';
import flitoConciliacionRoutes from './modules/flito-conciliacion/flito-conciliacion.routes.js';
import finanzasRoutes from './modules/finanzas/finanzas.routes.js';
import finanzasServiciosAdicionalesRoutes from './modules/finanzas-servicios-adicionales/finanzas-servicios-adicionales.routes.js';
import flitoComprobantesRoutes from './modules/flito-comprobantes/flito-comprobantes.routes.js';
import siigoCredencialesRoutes from './modules/siigo/credenciales.routes.js';
import siigoCompuertaRoutes from './modules/siigo/compuerta.routes.js';
import siigoMapeoConceptosRoutes from './modules/siigo/mapeo-conceptos.routes.js';
import siigoParametrizacionRoutes from './modules/siigo/parametrizacion.routes.js';
import siigoCiudadesRoutes from './modules/siigo/ciudades.routes.js';
import siigoValidadorClienteRoutes from './modules/siigo/validador-cliente.routes.js';
import siigoCiudadesMapeoRoutes from './modules/siigo/ciudades-mapeo.routes.js';
import siigoLineaTiempoRoutes from './modules/siigo/linea-tiempo.routes.js';
import siigoFrenoRoutes from './modules/siigo/freno.routes.js';
import siigoCorreccionesRoutes from './modules/siigo/correcciones.routes.js';
import siigoEnviosRoutes from './modules/siigo/envio-correo.routes.js';
import siigoFacturacionTramitesRoutes from './modules/siigo/facturacion-tramites.routes.js';
import siigoFacturacionRoutes from './modules/siigo/facturacion.routes.js';
import siigoTercerosRoutes from './modules/siigo/terceros.routes.js';
import siigoProductosRoutes from './modules/siigo/productos.routes.js';
import siigoElegibilidadRoutes from './modules/siigo/elegibilidad.routes.js';
import siigoReconciliacionRoutes from './modules/siigo/reconciliacion.routes.js';
import siigoBandejaRoutes from './modules/siigo/bandeja.routes.js';
import batchRoutes from './modules/soat/batch.routes.js';
import tramitesRoutes from './modules/tramites/tramites.routes.js';
import identidadRoutes from './modules/tramites/identidad.routes.js';
import ocrDocsRoutes from './modules/tramites/ocr-docs.routes.js';
import transitoRoutes from './modules/tramites/transito.routes.js';
import transitoConfigRoutes from './modules/tramites/transito-config.routes.js';
import tramiteVerifyPublicRoutes from './modules/tramites/verify.public.routes.js';
import tramitePortalPublicRoutes from './modules/tramites/portal.public.routes.js';
import firmaRoutes from './modules/firma/firma.routes.js';
import firmaWebhookRoutes from './modules/firma/webhook.routes.js';
import driveRoutes from './modules/drive/drive.routes.js';
import procesadorRoutes, { publicRouter as procesadorPublicRoutes } from './modules/drive/procesador.routes.js';
import rumRoutes from './modules/rum/rum.routes.js';
import filesRoutes from './modules/files/files.routes.js';
import laftCounterpartiesRoutes from './modules/laft/counterparties.routes.js';
import laftAuditRoutes from './modules/laft/audit.routes.js';
import laftListsRoutes from './modules/laft/lists.routes.js';
import laftUnusualRoutes from './modules/laft/unusual.routes.js';
import laftRosRoutes from './modules/laft/ros.routes.js';
import laftRosExportRoutes from './modules/laft/sirel/ros-export.routes.js';
import laftTrainingsRoutes from './modules/laft/trainings.routes.js';
import laftEmployeesRoutes from './modules/laft/employees/employees.routes.js';
import laftSyncRoutes from './modules/laft/sync/sync.routes.js';
import laftManualRoutes from './modules/laft/manual/manual.routes.js';
import laftOfficerRoutes from './modules/laft/officer/officer.routes.js';
import laftAuditPlanRoutes from './modules/laft/audit-plan/audit-plan.routes.js';
import laftDashboardRoutes from './modules/laft/dashboard/dashboard.routes.js';
import laftRetencionRoutes from './modules/laft/retencion/retencion.routes.js';
import laftCashRoutes from './modules/laft/cash/cash.routes.js';
import laftRteRoutes from './modules/laft/cash/rte.routes.js';
import laftArosRoutes from './modules/laft/cash/aros.routes.js';
import privacyRoutes from './modules/privacy/privacy.routes.js';
import fleetVehiclesRoutes from './modules/fleet/vehicles.routes.js';
import fleetLinksRoutes from './modules/fleet/links.routes.js';
import fleetMeasurementsRoutes from './modules/fleet/measurements.routes.js';
import fleetDocumentsRoutes from './modules/fleet/documents.routes.js';
import maintCatalogRoutes from './modules/maintenance/catalog.routes.js';
import maintPartsRoutes from './modules/maintenance/parts.routes.js';
import maintRoutinesRoutes from './modules/maintenance/routines.routes.js';
import maintScheduleRoutes from './modules/maintenance/schedule.routes.js';
import maintPreOrdersRoutes from './modules/maintenance/preorders.routes.js';
import maintWorkOrdersRoutes from './modules/maintenance/workorders.routes.js';
import maintIndicatorsRoutes from './modules/maintenance/indicators.routes.js';
import liquidacionRoutes from './modules/liquidacion/liquidacion.routes.js';
import { montarConteoUsoLegacy } from './modules/uso-legacy/uso-legacy.middleware.js';
import usoLegacyRoutes from './modules/uso-legacy/uso-legacy.routes.js';
import iaConsumoRoutes from './modules/ia-consumo/ia-consumo.routes.js';
import driversRoutes from './modules/drivers/drivers.routes.js';
import driverDocumentsRoutes from './modules/drivers/documents.routes.js';
import driverTrainingsRoutes from './modules/drivers/trainings.routes.js';
import driverIncidentsRoutes from './modules/drivers/incidents.routes.js';
import pesvIndicatorsRoutes from './modules/drivers/indicators.routes.js';
import driverChecklistsRoutes from './modules/drivers/checklists.routes.js';
import driverAlcoholRoutes from './modules/drivers/alcohol.routes.js';
import driverEmergencyRoutes from './modules/drivers/emergency.routes.js';
import driverOpIndicatorsRoutes from './modules/drivers/operational-indicators.routes.js';
import rndcCatalogosRoutes from './modules/rndc/catalogos.routes.js';
import rndcMaestrosRoutes from './modules/rndc/maestros.routes.js';
import rndcRemesasRoutes from './modules/rndc/remesas.routes.js';
import rndcManifiestosRoutes from './modules/rndc/manifiestos.routes.js';
import rndcIndicadoresRoutes from './modules/rndc/indicadores.routes.js';
import rndcQrPublicRoutes from './modules/rndc/qr.routes.js';
import rndcCredencialesRoutes from './modules/rndc/credenciales.routes.js';
import rndcPdfRoutes from './modules/rndc/pdf.routes.js';
import pesvPolicyRoutes from './modules/pesv/policy.routes.js';
import pesvComiteRoutes from './modules/pesv/comite.routes.js';
import pesvPlanRoutes from './modules/pesv/plan.routes.js';
import pesvDiagnosticoRoutes, { estandaresRouter as pesvEstandaresRoutes } from './modules/pesv/diagnostico.routes.js';
import pesvTableroRoutes from './modules/pesv/tablero.routes.js';
import pesvExportRoutes from './modules/pesv/export.routes.js';
import pesvHuerfanosRoutes from './modules/pesv/huerfanos.routes.js';
import pesvRaciRoutes from './modules/pesv/raci.routes.js';
import pesvNormativaRoutes from './modules/pesv/normativa.routes.js';
import pesvRetencionRoutes from './modules/pesv/retencion.routes.js';
import piiAccessRoutes from './modules/privacy/pii-access.routes.js';
import jornadasRoutes from './modules/jornadas/jornadas.routes.js';
import rutasRoutes from './modules/rutas/routes.routes.js';
import rutasRiskRoutes from './modules/rutas/risk.routes.js';
import rutasPernoctaRoutes from './modules/rutas/pernocta.routes.js';

export function createApp() {
  const app = express();

  // Trust proxy (behind Nginx)
  app.set('trust proxy', 1);

  // ISO 27001 A.8.9 — Security headers
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
      },
    },
    hsts: { maxAge: 31536000, includeSubDomains: true },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  // S6: CORS restringido. En producción superRefine(env) bloquea '*'. Aquí: whitelist explícita.
  // Pattern estándar de librería `cors`: cb(null, false) si no autorizado — la respuesta sale
  // sin headers Access-Control-* y el navegador bloquea silenciosamente. Evita 500s ruidosos.
  app.use(cors({
    origin: (origin, cb) => {
      // Permite requests same-origin (sin header Origin) y herramientas tipo curl/Postman.
      if (!origin) return cb(null, true);
      if (corsOrigins.includes(origin)) return cb(null, true);
      // En dev permitimos '*' explícito para localhost.
      if (env.NODE_ENV !== 'production' && corsOrigins.includes('*')) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
    // HU #11910 — sin esto, un navegador CROSS-ORIGIN no puede leer estas cabeceras aunque el
    // servidor las mande: `fetch` solo expone las seis de la lista segura de CORS y descarta las
    // demás EN SILENCIO, sin error en consola ni en red. El aviso «marqué 5 y solo 2 tenían soporte»
    // se quedaría en el genérico y nadie sabría por qué.
    //
    // Hoy no es load-bearing —el front va same-origin por el proxy de Vite en desarrollo y por nginx
    // en producción—, y por eso se deja escrito: es una defensa contra el día que un cliente entre
    // por `corsOrigins`, que existe precisamente para eso.
    // `X-Total-Count` (HU #12172): el listado de usuarios sigue devolviendo un array plano y el
    // total de coincidencias del filtro viaja en la cabecera. Sin exponerla, la paginación del
    // front cross-origin no tendría de dónde leer el total.
    exposedHeaders: [
      CABECERAS_ZIP_SOPORTES.incluidos, CABECERAS_ZIP_SOPORTES.registros, CABECERAS_ZIP_SOPORTES.omitidos,
      'X-Total-Count', CABECERA_CERTIFICADOS_OMITIDOS,
    ],
  }));

  // F6: Limite mayor para validacion biometrica (3 fotos base64) — debe ir ANTES del global
  app.use('/api/validacion-identidad/completar', express.json({ limit: '15mb' }));
  // TRAM-INNOV-B3: el webhook de firma necesita el body RAW para validar HMAC.
  app.use('/api/webhooks/firma', express.raw({ type: '*/*', limit: '2mb' }));
  // HU #13632: avisos firmados de FLIT 2. RUTA PÚBLICA (sin authMiddleware, aprobada en la HU): la
  // confianza es el HMAC del cuerpo crudo. Va antes del json global y del apiLimiter: trae su propio
  // `express.raw`, su limitador por IP y su 404; nunca llama next() hacia `flit2Routes`.
  app.use(RUTA_AVISOS_FLIT2, flit2AvisosRoutes);
  // Épica #15202: los productos de FLIT crean tickets con su credencial de sistema. Va antes del json global y del apiLimiter: autentica
  // antes de leer el cuerpo y trae sus propios límites por sistema. Nunca llama next() hacia fuera.
  app.use(RUTA_TICKETS_SISTEMAS, flitoTicketsSistemasRoutes);
  app.use(express.json({ limit: '5mb' }));

  // Request ID for traceability (ISO 27001 A.8.15)
  //
  // Bug #11622 — la cabecera se VALIDA, no solo se rellena. Con `|| randomUUID()` bastaba con que
  // el cliente mandara `X-Request-Id: x` (truthy) para que ese valor llegara intacto al INSERT de
  // `pii_access_log`, cuya columna `request_id` es `uuid`: PostgreSQL respondía 22P02, el `catch`
  // best-effort de `logPiiAccess` se lo tragaba y el acceso a datos personales quedaba entregado
  // SIN la fila que exige el art. 17 de la Ley 1581. Es decir: un usuario autenticado podía
  // suprimir su propio rastro desde una cabecera, en los 15 puntos de llamada del helper.
  //
  // Esta validación es la mitad del arreglo y no vale sola: `logPiiAccess` sanea otra vez antes de
  // insertar, y ahí se cierra además la MISMA cadena por `X-Forwarded-For` (22001 sobre un
  // `varchar(45)`), que este middleware no toca. Quien venga a evaluar si el helper debe seguir
  // fallando abierto tiene el inventario completo —lo cerrado y lo no auditado— en el `catch` de
  // `shared/pii-audit.ts`, no aquí.
  //
  // Se DESCARTA el valor no-UUID en vez de conservarlo aparte (p. ej. en `req.clientRequestId`):
  // hoy nadie hace eco de esta cabecera al cliente —`errorHandler` solo la escribe en el log del
  // servidor y ninguna respuesta la devuelve como header—, así que sobrescribir no rompe ninguna
  // correlación existente. Guardar el valor crudo del cliente para loguearlo sería meter texto
  // arbitrario y no acotado en la traza, que es justo lo contrario de lo que este id sirve.
  app.use((req, _res, next) => {
    const entrante = req.headers['x-request-id'];
    req.headers['x-request-id'] = esUuid(entrante) ? entrante : crypto.randomUUID();
    next();
  });

  // ISO 27001 A.8.6 — Rate limiting (capacity management)
  app.use('/api/auth/login', authLimiter);
  // Épica #14706 (ADR-0059 D4): pasos del desafío de login (rutas sin `authMiddleware`).
  app.use('/api/auth/desafio', desafioLimiter);
  app.use('/api', apiLimiter);

  // ── Dónde está la frontera por enlace (HU #12875, ADR-0024) ─────────────────────────────────
  //
  // No hay un `app.use` de negación aquí, y no es un olvido: la autenticación NO vive en `app.ts`
  // —cada router monta `authMiddleware`— y la frontera corre al final de `authMiddleware`
  // (`shared/middleware/frontera-enlace.ts`). Lo que SÍ vive aquí es la DECLARACIÓN: un montaje
  // envuelto en `conAlcance('<modulo>', router)` queda abierto a los enlaces que `FRONTERA_POR_ENLACE`
  // (shared-types) le asigna a ese módulo. Un montaje sin `conAlcance` nace CERRADO para todo usuario
  // con enlace (compañía, proveedor, organismos); el enlace `ninguno` lo decide el permiso.

  // HU #13989 (ADR-0033): conteo de uso de los prefijos legacy, una capa por prefijo.
  montarConteoUsoLegacy(app);

  // Routes
  app.use('/api/rum', rumRoutes); // RUM Web Vitals — público (se reporta pre-login)
  app.use('/api/files', filesRoutes); // descargas por token HMAC firmado — pública (el token es la auth)
  app.use('/api/auth', authRoutes);
  app.use('/api/users', usersRoutes);
  // HU #12081 — lectura del catálogo de funciones (AC5). Solo administración.
  app.use('/api/permisos', permisosRoutes);
  app.use('/api/vehicles', vehiclesRoutes);
  app.use('/api/soat', soatRoutes);
  app.use('/api/runt', runtRoutes);
  app.use('/api', integracionesRoutes); // TRAM-F3: /simit/consulta, /fasecolda/buscar, /mercadolibre/precio
  app.use('/api/vehicles', ocrRoutes);
  app.use('/api/clients', clientsRoutes);
  // HU #14332: gestión unificada (ADR-0039 §7.1). SIN `conAlcance`: cerrada a todo enlace. Antes del router general.
  app.use('/api/flito/parametrizacion/proveedores', flitoProveedoresRoutes);
  // Épica #13763 (ADR-0041): costo de cada proveedor. SIN `conAlcance`: cerrada a todo enlace. Antes del router general.
  app.use('/api/flito/parametrizacion/tarifas-proveedores', flitoTarifasProveedorRoutes);
  app.use('/api/flito/parametrizacion', flitoParametrizacionRoutes);
  // HU #13061: acceso a FLIT 2. Antes de `/api/flito/sync` para no pasar dos veces por su authMiddleware.
  app.use('/api/flito/sync/flit2', flit2Routes);
  app.use('/api/flito/sync', flitoSyncRoutes);
  // Las dos rutas de ESCRITURA del canal Cliente (Feature #11912, HU #11914) van en su propio router
  // y montadas ANTES: el recurso es el mismo (`flito_soat`) y por eso comparten base, pero el router
  // del módulo tiene el techo de líneas congelado y estas rutas traen consigo su rate limit, su
  // validación de MIME real y su `requireRole('cliente')`. Primero el específico: hoy ningún patrón
  // del router de abajo casa con `/cliente`, y si mañana alguien añadiera uno, gana este.
  app.use('/api/flito/soat', conAlcance('soat', flitoSoatClienteRoutes));
  // Lectura de las incompletas por RUNT caído (HU #12997): `/cliente/incompletas/…`, antes del módulo.
  app.use('/api/flito/soat', conAlcance('soat', flitoSoatIncompletasRoutes));
  app.use('/api/flito/soat', conAlcance('soat', flitoSoatDocumentosRoutes)); // HU #13362: GET /:id/documentos-adicionales
  // Épica #14783 (ADR-0052): reemplazar/eliminar soportes. Router factory por contexto, ANTES del router del módulo; sus
  // rutas se cierran a todo enlace con `soloSinEnlace()` (por ruta, no por router: el prefijo es compartido).
  app.use('/api/flito/soat', conAlcance('soat', flitoSoportesCambioRouter('soat')));
  app.use('/api/flito/soat', conAlcance('soat', flitoSoatRoutes));
  app.use('/api/flito/impuestos', conAlcance('impuestos', flitoSoportesCambioRouter('impuesto'))); // Épica #14783
  app.use('/api/flito/impuestos', conAlcance('impuestos', flitoImpuestosRoutes));
  // Épica #15156: visor noVNC, sin sesión (lo autoriza su ticket). ANTES del router del módulo, que exige Bearer.
  app.use('/api/flito/derechos', flitoDerechosSittiVisorRoutes);
  app.use('/api/flito/derechos', conAlcance('derechos', flitoDerechosRoutes));
  app.use('/api/flito/liquidacion', flitoLiquidacionRoutes);
  app.use('/api/flito/revisiones', flitoRevisionesRoutes);
  // Épica #14782 (ADR-0057): lotes «entregado» para FLIT 2. Sin `conAlcance`: cerrado a todo enlace (ADR-0024),
  // un lote mezcla compañías. Reemplaza el retirado `/api/flito/compuerta`.
  app.use('/api/flito/lotes', flitoLotesRoutes);
  app.use('/api/flito/tramites', conAlcance('tramites', flitoSoportesCambioRouter('tramite'))); // Épica #14783
  app.use('/api/flito/tramites', conAlcance('tramites', flitoTramitesRoutes));
  // ADR-0045: vistas de columnas persistidas. Frontera POR TABLA (bug del 2026-12-14): cada tabla hereda la del módulo
  // que la pinta (`moduloFrontera` del catálogo: trámites, SOAT, impuestos), así que quien entra al módulo con enlace
  // tiene sus vistas personales; las de lotes no declaran módulo y siguen cerradas a todo enlace, como `/api/flito/lotes`.
  app.use('/api/flito/vistas-columnas', vistasColumnasConFrontera(flitoVistasColumnasRoutes));
  app.use('/api/flito/tablero', conAlcance('tablero', flitoTableroRoutes));
  // Bug #14921: descarte masivo de SOAT/impuestos viejos. SIN conAlcance (admin global): las rutas exigen la función exclusiva de admin `descarte.masivo.ejecutar`.
  app.use('/api/flito/descarte', flitoDescarteRoutes);
  // Épica #14707 (ADR-0049 §7): avisos PERSONALES (cada usuario lee y marca solo los suyos). SIN `conAlcance`: sus dos
  // rutas son de sesión y están en `RUTAS_TRANSVERSALES`, así que las alcanza también un usuario con enlace.
  // Épica #15021 (ADR-0062 (f) W1): el web push va ANTES del router general, que si no correría su `authMiddleware`
  // también para `/push/*`. Mismas reglas: personal, sin `conAlcance`, rutas en `RUTAS_TRANSVERSALES`.
  app.use('/api/flito/avisos/push', flitoAvisosPushRoutes);
  app.use('/api/flito/avisos', flitoAvisosRoutes);
  // Épica #14712 (ADR-0060): envío de soportes por correo. SIN `conAlcance`: es administración global de compañías;
  // cada ruta exige su función `envio_soportes.*` (árbol `pagina.flito_envios`, 0346).
  app.use('/api/flito/envio-soportes', flitoEnvioSoportesRoutes);
  // Épica #14821 (ADR-0054): jerarquía de compañías de concesión, SOLO LECTURA. SIN `conAlcance`: cerrada a todo enlace
  // (`guardiaFrontera`); cada ruta exige `clients.clientes.ver`.
  app.use('/api/flito/jerarquia', flitoJerarquiaRoutes);
  // Épica #14682 (ADR-0058): administración del enlace sin login de la torre por cliente. SIN `conAlcance`: cerrada a
  // todo enlace; cada ruta exige `clients.torre_cliente.gestionar` (exclusiva del Administrador).
  app.use('/api/flito/torre-cliente', flitoTorreClienteRoutes);
  // Épica #14911 (ADR-0061): ficha «Cliente 360», solo lectura. SIN `conAlcance`: cerrada a todo enlace; cada ruta
  // exige `clients.clientes_360.ver` o `clients.clientes_360.detalle` (ítem `pagina.flito_clientes_360`, 0351, solo `admin`).
  app.use('/api/flito/clientes-360', flitoClientes360Routes);
  // Épica #15147 (ADR-0066): conexión de Outlook y remitentes de la ingesta de comprobantes. SIN `conAlcance`: cerrada a
  // todo enlace. Cada ruta exige su `outlook_ingesta.conexion.*` (ítem `pagina.flito_comprobantes_outlook`, 0379, solo
  // `admin`), salvo `GET /oauth/callback`: es público a propósito (llega Entra, sin JWT) y autentica por `state`.
  app.use('/api/flito/outlook', flitoOutlookIngestaRoutes);
  // Épica #15149 (ADR-0067): catálogo de Drives de secretarías (Google Drive y OneDrive). SIN `conAlcance`: cerrada a todo enlace.
  // Cada ruta exige su `drives_secretarias.*` (ítem `pagina.flito_drives_secretarias`, 0385, `admin` + quien procesaba Drive de derechos).
  app.use('/api/flito/drives-secretarias', flitoDrivesSecretariasRoutes);
  // Tickets de soporte (Épica #15202, ADR-0069). SIN `conAlcance` a propósito: el router niega solo a cualquier usuario con enlace.
  // Cada ruta exige su `tickets.*` (ítems `pagina.flito_tickets` y `pagina.flito_tickets_config`, 0398, solo `admin` por defecto).
  app.use('/api/flito/tickets', flitoTicketsRoutes);
  // Épica #14911 (ADR-0061, PR b): informes a clientes con modelos configurables. SIN `conAlcance`: cerrada a todo
  // enlace; cada ruta exige `informes.informe.*` o `informes.modelos.*` (ítems de la 0354, solo `admin`).
  app.use('/api/flito/informes', flitoInformesRoutes);
  // HU #13803 (Feature #13695) — Dr. Flit. SIN `conAlcance` a propósito (diseño F5 §D3): sus rutas son
  // de sesión (datos del propio usuario) y se declaran en `RUTAS_TRANSVERSALES`. HU #13941: sin exclusión por
  // enlace; cada ruta exige su función de Dr. Flit (`dr-flit.funciones.ts`).
  app.use('/api/flito/dr-flit', flitoDrFlitRoutes);
  app.use('/api/flito/bitacora', flitoBitacoraRoutes);
  // Épica #14590 — Torre de Control. SIN `conAlcance`: cerrada a todo enlace (`guardiaFrontera`); cada ruta exige
  // su función `torre.*`. Los tableros antes que el router general.
  app.use('/api/flito/torre/tableros', flitoTorreTablerosRoutes);
  app.use('/api/flito/torre/detalle', flitoTorreDetalleRoutes);
  app.use('/api/flito/torre', flitoTorreRoutes);
  // HU #14119: catálogo de motivos de llegada a FLIT. ANTES del router con `GET /:id`.
  app.use('/api/flito/logistica/motivos-llegada', conAlcance('logistica', flitoLogisticaMotivosRoutes));
  // Épica #15055, B1a (ADR-0063): catálogo de documentos que se recogen. ANTES del router con `GET /:id`.
  app.use('/api/flito/logistica/documentos-recogida', conAlcance('logistica', flitoLogisticaDocumentosCatalogoRoutes));
  // Épica #15021 (ADR-0062): la recogida del día, en SINGULAR. ANTES del router con `GET /:id`; casa por segmento
  // completo, así que no intercepta las rutas `/recogidas/…` del router principal.
  app.use('/api/flito/logistica/recogida', conAlcance('logistica', flitoLogisticaRecogidaRoutes));
  // Épica #15021 (bloque 4): la libreta de direcciones de entrega por compañía. ANTES del router con `GET /:id`.
  app.use('/api/flito/logistica/direcciones', conAlcance('logistica', flitoLogisticaDireccionesRoutes));
  // Épica #15021, bloque 5: el historial por placa (`POST /buscar`, la placa en el body). ANTES del router con `GET /:id`.
  app.use('/api/flito/logistica/historial', conAlcance('logistica', flitoLogisticaHistorialRoutes));
  // Épica #15021, N2: la API de FLIT («En camino», «En FLIT», programar, salida externa, aplicar tarifa y «La
  // transportadora entregó»). ANTES del router con `GET /:id`.
  app.use('/api/flito/logistica/flit', conAlcance('logistica', flitoLogisticaFlitRoutes));
  app.use('/api/flito/logistica', conAlcance('logistica', flitoLogisticaRoutes));
  // Viajes adicionales de logística por trámite (HU #12619): misma URL base, fichero hermano
  // (`/tramites/:tramiteId/viajes` no choca con el `GET /:id` del router legado).
  app.use('/api/flito/logistica', conAlcance('logistica', flitoLogisticaViajesRoutes));
  app.use('/api/flito/bolsas', conAlcance('bolsas', flitoBolsasRoutes));
  // Expediente documental de la compañía (HU #13889, ADR-0028). Prefijo propio: `GET /:companiaId` de
  // flito-bolsas capturaría `/api/flito/bolsas/*`. Cada ruta además lleva `soloSinEnlace()`.
  app.use('/api/flito/bolsas-documentos', conAlcance('bolsas', flitoBolsasDocumentosRoutes));
  app.use('/api/flito/conciliacion', flitoConciliacionRoutes);
  // Monitoreo de comparendos (Feature #11492). Módulo propio: no es el gate SIMIT del traspaso ni
  // el incidente PESV `comparendo` — ver ADR-0001.
  app.use('/api/flito/comparendos', flitoComparendosRoutes);
  // Puerta universal de comprobantes (Épica #12245, HU #12611): carga en lotes, cola, detalle,
  // archivo y relectura. Módulo propio reconducido al motor de permisos (ADR-0018).
  app.use('/api/flito/comprobantes', conAlcance('comprobantes', flitoComprobantesRoutes));
  app.use('/api/finanzas', finanzasRoutes);
  // Servicios adicionales de un trámite (HU #12545): misma URL base, módulo propio reconducido al
  // motor de permisos (finanzas/ es legacy y no admite exigirFuncion; ADR-0017).
  app.use('/api/finanzas', finanzasServiciosAdicionalesRoutes);
  app.use('/api/siigo/credenciales', siigoCredencialesRoutes);
  app.use('/api/siigo/compuerta', siigoCompuertaRoutes);
  app.use('/api/siigo/mapeo-conceptos', siigoMapeoConceptosRoutes);
  app.use('/api/siigo/parametrizacion', siigoParametrizacionRoutes);
  app.use('/api/siigo/ciudades', siigoCiudadesRoutes);
  app.use('/api/siigo/clientes', siigoValidadorClienteRoutes);
  app.use('/api/siigo/clientes-ciudades', siigoCiudadesMapeoRoutes);
  app.use('/api/siigo/linea-tiempo', siigoLineaTiempoRoutes);
  app.use('/api/siigo/freno', siigoFrenoRoutes);
  app.use('/api/siigo/correcciones', siigoCorreccionesRoutes);
  app.use('/api/siigo/envios', siigoEnviosRoutes);
  // Dos routers sobre el MISMO prefijo, y es deliberado: `facturacion-tramites` sirve
  // `GET /tramites` (qué le pasó a la factura de cada trámite, HU #11337) y `facturacion` sirve
  // `POST /` y `GET /` (encolar y estado de la cola, HU #11328). Son dos caras de la misma
  // sustantiva y separarlas en dos prefijos obligaría a la pantalla a conocer dos URL para hablar de
  // lo mismo. Express prueba el primero y, al no casar ninguna de sus rutas, pasa al segundo; el
  // orden importa solo en que ninguno debe declarar un patrón que trague las rutas del otro.
  app.use('/api/siigo/facturacion', siigoFacturacionTramitesRoutes);
  app.use('/api/siigo/facturacion', siigoFacturacionRoutes);
  app.use('/api/siigo/productos', siigoProductosRoutes);
  app.use('/api/siigo/terceros', siigoTercerosRoutes);
  app.use('/api/siigo/elegibilidad', siigoElegibilidadRoutes);
  app.use('/api/siigo/reconciliacion', siigoReconciliacionRoutes);
  // La bandeja de fallidos (HU #11340). Ruta propia y no bajo `/facturacion`: reúne emisiones,
  // rechazos de la DIAN y correos, que son tres Features distintas, y colgarla de una sola sugeriría
  // que solo mira esa.
  app.use('/api/siigo/bandeja', siigoBandejaRoutes);
  app.use('/api/soat', batchRoutes);
  app.use('/api/tramites', tramitesRoutes);
  app.use('/api/tramites', firmaRoutes); // TRAM-INNOV-B3: /:id/firma/solicitar + /:id/firma
  app.use('/api/webhooks/firma', firmaWebhookRoutes); // TRAM-INNOV-B3: webhook HMAC (body raw)
  app.use('/api/validacion-identidad', identidadRoutes);
  app.use('/api/tramites', ocrDocsRoutes);
  // HU #13426 (AC6): la página Tránsito antigua se abre a `organismos_transito` (filtra por TODAS sus
  // secretarías). La configuración (`transitoConfigRoutes`) queda SIN envolver: cerrada a todo enlace.
  app.use('/api/transito', conAlcance('transito', transitoRoutes));
  app.use('/api/transito', transitoConfigRoutes);
  app.use('/api/public/tramite-verificar', tramiteVerifyPublicRoutes); // Público — verificación QR sin auth
  app.use('/api/tramite-portal', tramitePortalPublicRoutes); // Público — portal participantes (magic link)
  app.use('/api/public/drive', procesadorPublicRoutes); // Público — descarga archivos (hyperlinks Excel)
  app.use('/api/public/torre-cliente', torreClientePublicRoutes); // Público — torre del cliente sin login (Épica #14682, token en el body)
  app.use('/api/public/tickets', ticketsPublicRoutes); // Público — enlace del asignado de un ticket (Épica #15202, token en el body)
  app.use('/api/drive', driveRoutes);
  app.use('/api/drive', procesadorRoutes);
  app.use('/api/laft/counterparties', laftCounterpartiesRoutes);
  app.use('/api/laft/audit', laftAuditRoutes);
  app.use('/api/laft/lists', laftListsRoutes);
  app.use('/api/laft/unusual', laftUnusualRoutes);
  app.use('/api/laft/ros', laftRosRoutes);
  // Export ROS para SIREL (PDF + CSV) — montado bajo el mismo prefijo /api/laft/ros.
  app.use('/api/laft/ros', laftRosExportRoutes);
  app.use('/api/laft/trainings', laftTrainingsRoutes);
  app.use('/api/laft/employees', laftEmployeesRoutes);
  app.use('/api/laft/sync', laftSyncRoutes);
  // LAFT/SARLAFT v2 — F5: Manual SARLAFT, oficial cumplimiento, auditorías, dashboard
  app.use('/api/laft/manual', laftManualRoutes);
  app.use('/api/laft/officer', laftOfficerRoutes);
  app.use('/api/laft/audit-plan', laftAuditPlanRoutes);
  app.use('/api/laft/dashboard', laftDashboardRoutes);
  app.use('/api/laft/retencion', laftRetencionRoutes);
  // LAFT/SARLAFT v2 — F3: Transacciones en efectivo + RTE/AROS (Dec. 1497/2002, Res. UIAF 122/2021)
  app.use('/api/laft/cash', laftCashRoutes);
  app.use('/api/laft/rte', laftRteRoutes);
  app.use('/api/laft/aros', laftArosRoutes);
  app.use('/api/privacy', privacyRoutes);
  app.use('/api/fleet/vehicles', fleetVehiclesRoutes);
  app.use('/api/fleet/links', fleetLinksRoutes);
  app.use('/api/fleet/measurements', fleetMeasurementsRoutes);
  app.use('/api/fleet/documents', fleetDocumentsRoutes);
  app.use('/api/maintenance', maintCatalogRoutes);
  app.use('/api/maintenance/routines', maintRoutinesRoutes);
  app.use('/api/maintenance/schedule', maintScheduleRoutes);
  app.use('/api/parts', maintPartsRoutes);
  app.use('/api/maintenance/pre-orders', maintPreOrdersRoutes);
  app.use('/api/maintenance/work-orders', maintWorkOrdersRoutes);
  app.use('/api/maintenance/indicators', maintIndicatorsRoutes);
  app.use('/api/liquidaciones', liquidacionRoutes); // TRAM-INNOV-B5-MVP: liquidación/pago manual
  app.use('/api/uso-legacy', usoLegacyRoutes); // HU #13989 (ADR-0033): sin `conAlcance`, nace cerrado para todo enlace
  // Épica #14548 (ADR-0051): visor de solo lectura de consumo de IA. SIN `conAlcance`: cerrado a todo enlace (D1: admin).
  app.use('/api/ia-consumo', iaConsumoRoutes);
  app.use('/api/drivers/documents', driverDocumentsRoutes);
  app.use('/api/drivers/trainings', driverTrainingsRoutes);
  app.use('/api/drivers/incidents', driverIncidentsRoutes);
  app.use('/api/drivers/pesv-indicators', pesvIndicatorsRoutes);
  app.use('/api/drivers/checklists', driverChecklistsRoutes);
  app.use('/api/drivers/alcohol-tests', driverAlcoholRoutes);
  app.use('/api/drivers/emergency', driverEmergencyRoutes);
  app.use('/api/drivers/operational-indicators', driverOpIndicatorsRoutes);
  app.use('/api/drivers', driversRoutes);
  app.use('/api/rndc/public/manifiestos', rndcQrPublicRoutes); // Público — QR sin auth
  app.use('/api/rndc/credenciales', rndcCredencialesRoutes);   // Admin — credenciales cifradas
  app.use('/api/rndc/catalogos', rndcCatalogosRoutes);
  app.use('/api/rndc', rndcMaestrosRoutes);
  app.use('/api/rndc/remesas', rndcRemesasRoutes);
  app.use('/api/rndc/manifiestos', rndcManifiestosRoutes);
  app.use('/api/rndc', rndcPdfRoutes); // PDF manifiestos (path: /manifiestos/:id/pdf)
  app.use('/api/rndc/indicadores', rndcIndicadoresRoutes);
  // PESV Compliance Fase 1 — Paso 1 (Res. 40595/2022 + Res. 45295)
  app.use('/api/pesv/policy', pesvPolicyRoutes);
  app.use('/api/pesv/comite', pesvComiteRoutes);
  app.use('/api/pesv/plan', pesvPlanRoutes);
  app.use('/api/pesv/diagnostico', pesvDiagnosticoRoutes);
  app.use('/api/pesv/estandares', pesvEstandaresRoutes);
  app.use('/api/pesv', pesvTableroRoutes);          // /tablero
  app.use('/api/pesv/export', pesvExportRoutes);    // /sisi (ZIP)
  app.use('/api/pesv', pesvHuerfanosRoutes);        // /auditorias /comunicaciones /contratistas /incidents/:id/causa-raiz
  app.use('/api/pesv/raci', pesvRaciRoutes);        // S9 Paso 1.5
  app.use('/api/pesv/normativa', pesvNormativaRoutes); // S9 Paso 1.7
  app.use('/api/pesv/retencion', pesvRetencionRoutes); // S9 Paso 19
  app.use('/api/privacy/pii-access-log', piiAccessRoutes);
  // PESV Compliance Fase 3 — Control de jornada (Decreto 1079/2015)
  app.use('/api/jornadas', jornadasRoutes);
  // PESV Compliance Fase 2 — Paso 4 (Res. 40595/2022)
  app.use('/api/rutas/risk', rutasRiskRoutes);
  app.use('/api/rutas', rutasPernoctaRoutes); // expone /pernocta y /assignments
  app.use('/api/rutas', rutasRoutes); // último — rutas básicas en /api/rutas

  // Health check — valida BD también (load balancer debe saber si algo real falla)
  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.json({ status: 'ok', db: 'up', timestamp: new Date().toISOString() });
    } catch (e: any) {
      res.status(503).json({ status: 'degraded', db: 'down', error: e?.message, timestamp: new Date().toISOString() });
    }
  });

  // Pool stats — público (no expone secretos, solo métricas operativas). Usar para
  // monitoreo externo (UptimeRobot, Grafana). Si utilization > 0.8 sostenido → escalar pool.
  app.get('/api/health/pool', async (_req, res) => {
    try {
      const stats = await getPoolStats();
      const status = stats.utilization > 0.9 ? 'critical' : stats.utilization > 0.75 ? 'warning' : 'ok';
      res.json({ status, ...stats, timestamp: new Date().toISOString() });
    } catch (e: any) {
      res.status(503).json({ status: 'error', error: e?.message });
    }
  });

  // Anthropic model probe — detecta deprecación de modelos OCR (INC-OCR-2026-05-12).
  app.get('/api/health/anthropic', async (_req, res) => {
    try {
      const { runAnthropicHealthCheckOnce } = await import('./modules/ai/anthropic-health.js');
      const report = await runAnthropicHealthCheckOnce();
      const code = report.status === 'degraded' ? 503 : 200;
      res.status(code).json(report);
    } catch (e: any) {
      res.status(503).json({ status: 'error', error: e?.message });
    }
  });

  // FLOTA-01: salud del reconciler SOAT — público (no expone secretos, solo estado
  // operativo). `stale` (>4h sin corrida con backlog pendiente) → 503 para que el
  // monitoreo externo alerte sin SSH. Ver docs/runbook/SOAT-RECONCILER-HEALTH.md.
  app.get('/api/health/soat-reconciler', async (_req, res) => {
    try {
      const { getReconcilerHealth } = await import('./modules/soat/reconciler-health.js');
      const report = await getReconcilerHealth();
      res.status(report.status === 'stale' ? 503 : 200).json(report);
    } catch (e: any) {
      res.status(503).json({ status: 'error', error: e?.message });
    }
  });

  // PESV-07: métricas Prometheus. FUERA de /api a propósito, pero eso NO la protege:
  // el vhost del subdominio de API sí enruta la raíz al servicio, así que la ruta es
  // alcanzable desde internet en los tres ambientes (Bug #11599). Lo que la cierra es
  // `metricsAuth`, en el código y no en nginx. No expone secretos ni PII, pero sí
  // contadores de negocio (pesv_*, tram_*), versión de Node y datos del proceso.
  // El limiter va ANTES del guard: frena el barrido de tokens en la puerta, y los 401 que
  // sí pasen quedan registrados por `metricsAuth` (hasta el Bug #11599 esta ruta no tenía
  // ni freno ni traza porque `apiLimiter` solo cubre `/api`).
  app.get('/metrics', metricsLimiter, metricsAuth, async (_req, res) => {
    try {
      res.setHeader('Content-Type', registry.contentType);
      res.send(await registry.metrics());
    } catch (e: any) {
      res.status(500).json({ error: e?.message });
    }
  });

  app.use(errorHandler);

  return app;
}
