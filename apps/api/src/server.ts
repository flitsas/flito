import { createApp } from './app.js';
import { env } from './config/env.js';
import { startReconciler, stopReconciler } from './modules/soat/reconciler.js';
import { startPurger, stopPurger } from './modules/soat/purge.js';
import { startDerechosDriveCron, stopDerechosDriveCron } from './modules/flito-derechos/flito-derechos-drive.cron.js';
import { startReviewCron, stopReviewCron } from './modules/laft/review.cron.js';
import { startLaftSyncCron, stopLaftSyncCron } from './modules/laft/sync/sync.cron.js';
import { startEmployeesRekycCron, stopEmployeesRekycCron } from './modules/laft/employees/employees-rekyc.cron.js';
import { startRosSlaCron, stopRosSlaCron } from './modules/laft/sirel/ros-sla.cron.js';
import { startDocumentAlertsCron, stopDocumentAlertsCron } from './modules/fleet/documents.cron.js';
import { startScheduleCron, stopScheduleCron } from './modules/maintenance/schedule.cron.js';
import { startDriverAlertsCron, stopDriverAlertsCron } from './modules/drivers/documents.cron.js';
import { startRndcRetryCron, stopRndcRetryCron } from './modules/rndc/retry.cron.js';
import { startSiigoDianCron, stopSiigoDianCron } from './modules/siigo/siigo.dian.cron.js';
import { startRetentionCron, stopRetentionCron } from './modules/privacy/retention.cron.js';
import { startJornadaAutocloseCron, stopJornadaAutocloseCron } from './modules/jornadas/autoclose.cron.js';
import { startPesvRecordatoriosCron, stopPesvRecordatoriosCron } from './modules/pesv/recordatorios.cron.js';
import { startRetencionCron as startPesvRetencionCron, stopRetencionCron as stopPesvRetencionCron } from './modules/pesv/retencion.cron.js';
import { startArosCron, stopArosCron } from './modules/laft/cash/aros.cron.js';
import { startRumPurgeCron, stopRumPurgeCron } from './modules/rum/purge.cron.js';
import { startAnthropicHealthCron, stopAnthropicHealthCron } from './modules/ai/anthropic-health.cron.js';
import { startPortalReminderCron, stopPortalReminderCron } from './modules/tramites/portal-reminder.cron.js';
import { startValidacionStaleCron, stopValidacionStaleCron } from './modules/tramites/validacion-stale.cron.js';
import { startImpuestosAnalisisCron, stopImpuestosAnalisisCron } from './modules/flito-impuestos/flito-impuestos-analisis.cron.js';
import { startComprobantesReintentoCron, stopComprobantesReintentoCron } from './modules/flito-comprobantes/flito-comprobantes-reintento.cron.js';
import { startBolsasDocumentosOcrCron, stopBolsasDocumentosOcrCron } from './modules/flito-bolsas-documentos/flito-bolsas-documentos-ocr.cron.js';
import { startBolsasDocumentosPurgaCron, stopBolsasDocumentosPurgaCron } from './modules/flito-bolsas-documentos/flito-bolsas-documentos-purga.cron.js';
import { startImpuestosEnvioFlit2Cron, stopImpuestosEnvioFlit2Cron } from './modules/flito-impuestos/flito-impuestos-envio-flit2.cron.js';
import { startImpuestosEnvioFlit1Cron, stopImpuestosEnvioFlit1Cron } from './modules/flito-impuestos/flito-impuestos-envio-flit1.cron.js';
import { registrarPasosAnalisisImpuestos } from './modules/flito-impuestos/flito-impuestos.analisis.pasos.js';
import { startFlitSync, stopFlitSync } from './modules/flito-sync/flito-sync.cron.js';
import { startSiigoArchivoCron, stopSiigoArchivoCron } from './modules/siigo/siigo.archivo.cron.js';
import { startSiigoColaCron, stopSiigoColaCron } from './modules/siigo/siigo.cola.cron.js';
import {
  startComparendosPurgaCron, stopComparendosPurgaCron,
} from './modules/flito-comparendos/flito-comparendos-purga.cron.js';
import {
  startAdquiridoDetectorCron, stopAdquiridoDetectorCron,
} from './modules/flito-adquirido-detector/flito-adquirido-detector.cron.js';
import { startSoatVigenciaCron, stopSoatVigenciaCron } from './modules/flito-soat/flito-soat-vigencia.cron.js';
import {
  startSoatRetencionCron, stopSoatRetencionCron,
} from './modules/flito-soat/flito-soat-retencion.cron.js';
import {
  startLogisticaRetencionCron, stopLogisticaRetencionCron,
} from './modules/flito-logistica/flito-logistica-retencion.cron.js';
import { startAvisosPurgaCron, stopAvisosPurgaCron } from './modules/flito-avisos/flito-avisos.cron.js';
import {
  startLogisticaAlertasCron, stopLogisticaAlertasCron,
} from './modules/flito-logistica/flito-logistica-alertas.cron.js';
import { startDespachoPush, stopDespachoPush } from './modules/flito-avisos/flito-avisos-push.despacho.js';
import {
  startEnvioSoportesCron, stopEnvioSoportesCron,
} from './modules/flito-envio-soportes/flito-envio-soportes.cron.js';
import { startTicketsCron, stopTicketsCron } from './modules/flito-tickets/flito-tickets.cron.js';
import { startInformesCron, stopInformesCron } from './modules/flito-informes/flito-informes.cron.js';
import { startOutlookIngestaCron, stopOutlookIngestaCron } from './modules/flito-outlook-ingesta/flito-outlook-ingesta.cron.js';
import { startDrivesSecretariasCron, stopDrivesSecretariasCron } from './modules/flito-drives-secretarias/flito-drives-secretarias.cron.js';
import { startSoatMasivoCron, stopSoatMasivoCron } from './modules/flito-soat/flito-soat-masivo.cron.js';
import { startReconciliacionCron, stopReconciliacionCron } from './modules/flito-sync/reconciliar-por-modalidad.cron.js';
import { startDrflitPurgaCron, stopDrflitPurgaCron } from './modules/flito-dr-flit/dr-flit.cron.js';
import {
  startSoatBorradosPendientesCron, stopSoatBorradosPendientesCron,
} from './modules/flito-soat/flito-soat-borrados-pendientes.cron.js';
import { verificarCatalogoAlArrancar } from './modules/permisos/permisos.service.js';
import { comprobarLlavesPiiAlArrancar } from './modules/privacy/rotacion/comprobar-llaves.js';
import { closeRedis } from './shared/redis.js';
import { cerrarNavegadorInformes } from './modules/flito-informes/flito-informes.render.js';
import { cerrarUsoLegacy, flushUsoLegacy } from './modules/uso-legacy/uso-legacy.service.js';
import { cerrarConsumoIa, vaciarConsumoIa } from './shared/ia-consumo/escritor.js';
import { loggerFor } from './shared/logger.js';

const log = loggerFor('server');

// Feature #13978 (ADR-0034 D2, AC3 de #14100): con una llave PII equivocada este proceso no llega a
// aceptar peticiones ni a arrancar crons. Va aquí y no en `crypto.ts` ni en `app.ts` para que tests y
// scripts que los importan no la ejecuten.
await comprobarLlavesPiiAlArrancar();

const app = createApp();

// HU #12081 (AC6) — El catálogo lo declara el PRODUCTO, no el administrador. Aquí se comprueba que
// lo que el código exige y lo que la base declara son lo mismo, en los dos sentidos, y que `admin`
// no se ha quedado sin funciones. Es ruidoso porque el fallo silencioso de esto no se ve como un
// error: se ve como una pantalla que un día desapareció para alguien.
//
// No tumba el proceso: registra el error y sigue. Un catálogo desincronizado es grave, pero dejar el
// API sin arrancar por él convertiría una pantalla mal repartida en una caída del producto entero —y
// además la #12082 todavía no hace depender ninguna guarda de estas filas.
verificarCatalogoAlArrancar()
  .then(() => log.info('catálogo de permisos verificado'))
  .catch((e: Error) => log.error({ err: e.message }, 'CATÁLOGO DE PERMISOS INCOHERENTE (HU #12081 AC6)'));

// HU #12826: pasos del análisis post-envío de Impuestos, en TODOS los ambientes (un envío en DEV o
// local también encola) y antes de `listen`, para que ningún job corra con la lista vacía.
registrarPasosAnalisisImpuestos();

const server = app.listen(env.PORT, () => {
  log.info({ port: env.PORT, env: env.NODE_ENV }, 'Operaciones API running');
  // Épica #15156 / ADR-0067: proxy WS del noVNC del sidecar SITTI (mismo path que el GET HTTP).
  void import('./modules/flito-derechos/flito-derechos-sitti-sesion.service.js')
    .then(({ attachSittiSesionWsProxy }) => {
      attachSittiSesionWsProxy(server);
      log.info('proxy WS sitti-sesion registrado');
    })
    .catch((e: Error) => log.warn({ err: e.message }, 'no se pudo registrar proxy WS sitti-sesion'));
  if (env.NODE_ENV === 'production') {
    startReconciler();
    startPurger();
    startReviewCron();
    startLaftSyncCron();
    startEmployeesRekycCron();
    startRosSlaCron();
    startDocumentAlertsCron();
    startScheduleCron();
    startDriverAlertsCron();
    startRndcRetryCron();
    // Cron de retención PII: noop si PRIVACY_RETENTION_CRON_ENABLED!=1.
    // Encender solo después de Ola D (privacy/forget completo + cifrado PII estables).
    startRetentionCron();
    startJornadaAutocloseCron();
    startDerechosDriveCron();
    // Épica #15149 (ADR-0067): barrido multi-conexión del catálogo de Drives (noop si DRIVES_SECRETARIAS_CRON no es true/1).
    startDrivesSecretariasCron();
    startPesvRecordatoriosCron();
    startPesvRetencionCron();
    // LAFT v2 F3: cron AROS trimestral (10-Ene/Abr/Jul/Oct, configurable vía laft_parametros).
    startArosCron();
    startRumPurgeCron();
    startAnthropicHealthCron();
    // TRAM-COMMS-02: recordatorios portal (noop si TRAM_PORTAL_REMINDER_CRON_ENABLED!=1).
    startPortalReminderCron();
    startValidacionStaleCron();
    startImpuestosAnalisisCron();
    startBolsasDocumentosOcrCron();
    // Bug #15217: comprobantes a la espera de su trámite (noop si COMPROBANTES_REINTENTO_CRON_ENABLED!=1).
    startComprobantesReintentoCron();
    startBolsasDocumentosPurgaCron();
    // HU #13268: envío del comprobante de pago a FLIT 2 (no toma nada con FLIT2_ADJUNTOS_ENVIO_HABILITADO apagada).
    startImpuestosEnvioFlit2Cron();
    startImpuestosEnvioFlit1Cron();
    // FLITO: sincronización desde FLIT (noop si SYNC_HABILITADO=false).
    startFlitSync();
    // FLITO/Siigo (Bug #11649): estado efectivo de los tres crons, en UNA línea y SIEMPRE, encendidos
    // o apagados. Cada cron ya registra el suyo, pero el operador tendría que deducir el conjunto
    // leyendo tres líneas o —peor— notando que faltan: «no aparece nada» es indistinguible de «el
    // log se perdió», y estos tres emiten documentos irreversibles ante la DIAN. Va antes de
    // arrancarlos para que la línea exista incluso si uno falla al levantar.
    log.info(
      { siigoCrons: env.SIIGO_CRONS, ambiente: env.SIIGO_AMBIENTE, modo: env.SIIGO_MODE },
      env.SIIGO_CRONS === 'on'
        ? 'crons de Siigo ENCENDIDOS (archivo, sondeo DIAN y cola de emisión)'
        : 'crons de Siigo APAGADOS: no se archivará, ni se sondeará la DIAN, ni se vaciará la cola de emisión. Poner SIIGO_CRONS=on para habilitarlos',
    );
    // FLITO: archiva el PDF y el XML de las facturas que la DIAN ya aceptó (HU #11335).
    startSiigoArchivoCron();
    // FLITO: sondeo del estado ante la DIAN.
    startSiigoDianCron();
    // FLITO: vacía la cola de emisión y rescata las facturas huérfanas (HU #11327).
    startSiigoColaCron();
    // FLITO: purga por retención de comparendos (HU #11511, Ley 1581). Consume
    // COMPARENDOS_RETENTION_MONTHS. Noop si COMPARENDOS_PURGA_CRON_ENABLED!=1.
    startComparendosPurgaCron();
    // FLITO adquirido (ADR-0055): detector diario SOAT y derechos a las 00:10 de Colombia. Se programa
    // siempre; corre si el interruptor del sistema está encendido. Un solo servidor la ejecuta (candado `flito-soat-vigencia`) y
    // un intento que deja vehículos sin verificar se reprograma cada hora, hasta tres veces.
    startAdquiridoDetectorCron();
    // FLITO SOAT (Épica #14596, bloque 6): verificación diaria de vigencia RUNT de los SOAT con comprobante,
    // proceso aparte del detector. Se programa siempre; corre si SU interruptor está encendido (sembrado
    // apagado, 00:10). Comparte el candado `flito-soat-vigencia` con el detector: nunca corren a la vez.
    startSoatVigenciaCron();
    // FLITO SOAT: retención (HU #13409, Ley 1581) — borra la factura y los adicionales de las
    // solicitudes por validar descartadas hace 30 días o más (03:00 de Colombia). Noop si
    // SOAT_RETENCION_CRON_ENABLED!=1. Candado `flito-soat-retencion`.
    startSoatRetencionCron();
    // FLITO Logística: retención de la cédula a 10 años (HU #14113, Ley 1581) — anula
    // `documento_cifrado` y `documento_ultimos` en las firmas vencidas (03:00 de Colombia). Noop si
    // LOGISTICA_RETENCION_CRON_ENABLED!=1. Candado `flito-logistica-retencion`.
    startLogisticaRetencionCron();
    // Épica #14707 (ADR-0049 §7): purga diaria de avisos por usuario (vistos > 90 días, no vistos > 180). Candado
    // `flito-avisos-purga`; 04:00 hora de Colombia.
    startAvisosPurgaCron();
    // Épica #15021 (ADR-0062 (f) W1): despacho del web push de avisos (patada tras el commit + barrido de 60 s, SKIP
    // LOCKED, sin candado). Sin claves VAPID no arranca y el log lo dice; la campana sigue igual.
    startDespachoPush();
    // Épica #15021, bloque 5 (delta §3.3): alertas diarias de logística (sin recoger y OT abierta a Operaciones y al
    // líder del proveedor; «En FLIT» solo a Operaciones), una por usuario y tipo por día hábil. 07:00 hora de Colombia.
    startLogisticaAlertasCron();
    // Épica #14712 (ADR-0060): envío de soportes por correo — latido multi-hora Bogotá. Arranca siempre; el
    // interruptor es un ajuste del sistema (ENVIO_SOPORTES_CRON es solo el valor por defecto; apagado si falta).
    // Apagado no encola (ni drena automáticos) pero sí drena lo manual/reenvíos en cola. Candado
    // `flito-envio-soportes-encolado` solo en la fase de encolado.
    startEnvioSoportesCron();
    startTicketsCron(); // Épica #15202: correos y aviso agrupado de los tickets de soporte.
    // Épica #14911 (ADR-0061, PR c1): cron de Informes — cortes programados (nacen por revisar, nada sale solo),
    // reintentos del outbox y retención. Apagado salvo INFORMES_CRON=true. Candado `flito-informes-cortes`.
    startInformesCron();
    // Épica #15147 (ADR-0066, PR 2): ingesta de comprobantes desde Outlook (lee la Inbox de los buzones conectados y entrega los PDF a
    // `cargarLote` con origen `correo`). El latido se programa siempre y lee el interruptor de BD (`flito_outlook_config`, apagado por defecto) en cada tick. Candado `flito-outlook-ingesta`.
    startOutlookIngestaCron();
    // FLITO SOAT: worker de la carga masiva de renovaciones (HU #14132, ADR-0032). Noop si
    // SOAT_MASIVO_WORKER_ENABLED=0 (defecto: encendido). Cola en Postgres (SKIP LOCKED); sin candado en el tick.
    startSoatMasivoCron();
    // Épica #14713: arranque por lotes de SOAT/impuesto al cambiar la modalidad de un organismo o la autogestión de
    // una compañía (cola `flito_reconciliaciones`, SKIP LOCKED; sondeo cada 5 s, sin candado en el tick).
    startReconciliacionCron();
    // Dr. Flit (HU #13804, D6): purga a 12 meses de los intentos de radicación en FLIT - SOPORTE
    // (03:00 de Colombia). Noop si DRFLIT_PURGA_CRON_ENABLED!=1. Candado `flito-drflit-purga`.
    startDrflitPurgaCron();
    // FLITO SOAT: borrados pendientes del almacenamiento (HU #13410) — reintenta cada hora el borrado
    // de los objetos de adicionales eliminados. Noop si SOAT_BORRADOS_PENDIENTES_CRON_ENABLED!=1.
    // Candado `flito-storage-borrados-pendientes`.
    startSoatBorradosPendientesCron();
  }
});

// Graceful shutdown: frenar reconciliador, cerrar conexiones HTTP y BD antes de salir.
// Biométrica (Anthropic ~60–90s) requiere grace ≥120s para no cortar validaciones en curso.
const GRACE_MS = 120_000;
let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal, graceMs: GRACE_MS }, 'shutdown signal recibido');

  // HU #13989 (ADR-0033 §2): flush inmediato, porque un SSE abierto puede impedir que `server.close`
  // termine a tiempo y entonces se sale por `forceExitTimer`. El temporizador sigue vivo en el drenado.
  void flushUsoLegacy();
  // Contrato ia-consumo v1: el registro de consumo de IA se vacía ya y otra vez al cerrar HTTP (tope 3 s).
  void vaciarConsumoIa();

  stopReconciler();
  stopPurger();
  stopReviewCron();
  stopLaftSyncCron();
  stopEmployeesRekycCron();
  stopRosSlaCron();
  stopDocumentAlertsCron();
  stopScheduleCron();
  stopDriverAlertsCron();
  stopRndcRetryCron();
  stopRetentionCron();
  stopJornadaAutocloseCron();
  stopPesvRecordatoriosCron();
  stopPesvRetencionCron();
  stopArosCron();
  stopRumPurgeCron();
  stopAnthropicHealthCron();
  stopPortalReminderCron();
  stopValidacionStaleCron();
  stopImpuestosAnalisisCron();
  stopBolsasDocumentosOcrCron();
  stopComprobantesReintentoCron();
  stopBolsasDocumentosPurgaCron();
  stopImpuestosEnvioFlit2Cron();
  stopImpuestosEnvioFlit1Cron();
  stopDerechosDriveCron();
  stopDrivesSecretariasCron();
  stopFlitSync();
  stopSiigoArchivoCron();
  stopSiigoDianCron();
  stopSiigoColaCron();
  stopComparendosPurgaCron();
  stopAdquiridoDetectorCron();
  stopSoatVigenciaCron();
  stopSoatRetencionCron();
  stopLogisticaRetencionCron();
  stopAvisosPurgaCron();
  stopDespachoPush();
  stopLogisticaAlertasCron();
  stopEnvioSoportesCron();
  stopTicketsCron();
  stopInformesCron();
  stopOutlookIngestaCron();
  stopSoatMasivoCron();
  stopReconciliacionCron();
  stopDrflitPurgaCron();
  stopSoatBorradosPendientesCron();

  const forceExitTimer = setTimeout(() => {
    log.error('grace expirado — forzando salida');
    process.exit(1);
  }, GRACE_MS);
  forceExitTimer.unref();

  // Primero cerrar HTTP (esperar requests en curso), luego Redis.
  server.close(async (err) => {
    if (err) {
      log.error({ err: err.message }, 'server.close error');
      process.exit(1);
    }
    log.info('HTTP cerrado');
    await cerrarUsoLegacy();
    await cerrarConsumoIa();
    // Épica #14911: el Chromium de los informes (si quedó abierto) no debe sobrevivir al proceso.
    await cerrarNavegadorInformes();
    try { await closeRedis(); } catch (e) { log.warn({ err: (e as Error).message }, 'redis close error'); }
    log.info('saliendo');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
