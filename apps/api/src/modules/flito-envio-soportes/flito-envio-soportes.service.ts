// Épica #14712 (ADR-0060) — fachada del módulo de envío de soportes por correo (lo que consumen rutas y tests).
export { FlitoEnvioSoportesError } from './flito-envio-soportes.errors.js';
export {
  drenarColaEnvioSoportes, encolarManual, encolarSlot, gateEnvio, probarEnvioSoportes, procesarFilaEnvioSoportes,
} from './flito-envio-soportes.motor.js';
export { listarAvisosEnvioSoportes, reconocerAvisoEnvioSoportes } from './flito-envio-soportes.avisos.js';
export {
  configAbierta, configAbiertaPorId, configsAbiertas, eliminarProgramacionEnvioSoportes, fijarConfigEnvioSoportes,
  historialConfig,
  resolverVersionConfig,
} from './flito-envio-soportes.config.js';
export {
  correosCompaniaEnvioSoportesSchema, fijarCorreosEnvioSoportesCompania, type ActorCambioCorreos,
} from './flito-envio-soportes.compania.js';
export { resolverDestinatarios, destinatarioUsuarioPrueba } from './flito-envio-soportes.destinatarios.js';
export {
  desenlaceTrasIntento, evaluarSoportes, firmaSoportes, MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES, MAX_INTENTOS_ENVIO_SOPORTES,
} from './flito-envio-soportes.tipos.js';
export {
  cambiarEstadoConfig, crearProgramacionCompania, eliminarProgramacionCompania, guardarConfigCompania,
  guardarProgramacionCompania, historialConfigCompania, leerConfigCompania, leerCorreosCompania, listarCompaniasConfig, listarUsuariosPrueba,
} from './flito-envio-soportes.config-api.js';
export { buscarBandejaEnvioSoportes } from './flito-envio-soportes.bandeja.js';
export { enviosDelTramite, reenviarSoportes } from './flito-envio-soportes.detalle.js';
