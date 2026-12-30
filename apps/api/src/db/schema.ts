// Barril del esquema Drizzle: solo re-exporta. Toda tabla nueva va en `./schema/<dominio>.ts` (HU #13984).
// Lo que un archivo de `schema/` evalúa al cargar y usan dos o más (enums, `bytea`) va en `./schema/_comunes.ts`.
export { flitoModalidadEnum, vehicleTypeEnum, fuelTypeEnum, docEstadoEnum } from './schema/_comunes.js'; // `bytea` es interno.
export * from './schema/nucleo.js';
export * from './schema/flota.js';
export * from './schema/mantenimiento.js';
export * from './schema/pesv.js';
export * from './schema/rndc.js';
export * from './schema/laft.js';
export * from './schema/tramites.js';
export * from './schema/soat.js';
export * from './schema/comparendos.js';
export * from './schema/siigo.js';
export * from './schema/finanzas.js';
export * from './schema/flito-impuestos.js';
export * from './schema/flito-derechos.js';
export * from './schema/flito-seguimiento.js';
export * from './schema/flito-logistica.js';
export { permisosRoles, permisosFunciones, permisosRolFuncion, permisosUsuarioFuncion, permisosIntentosDenegados, permisosAuditoria } from './schema/permisos.js';
export * from './schema/flito-bolsas-documentos.js';
export * from './schema/flito-soat-masivo.js';
export * from './schema/uso-legacy.js';
export { flitoComprobantes } from './schema/flito-comprobantes.js';
export * from './schema/flito-bolsas-unicas.js';
export { flitoSoatIncompletas } from './schema/flito-soat-incompletas.js';
export { flitoStorageBorradosPendientes } from './schema/flito-storage-borrados-pendientes.js';
export { flitoImpuestoEnviosFlit2 } from './schema/flito-impuesto-envios-flit2.js';
export { flitoImpuestoCertificacionDirecta } from './schema/flito-impuesto-certificacion-directa.js';
export { flitoTramiteViajesLogistica } from './schema/flito-logistica-viajes.js';
export * from './schema/flito-logistica-traslados.js';
export * from './schema/pii-key-registry.js'; // Feature #13978: registro de llaves PII
export * from './schema/flito-proveedores.js'; // Feature #14323 (ADR-0039): identidad única de proveedor
export { flitoSyncFlit2Acceso, flitoSyncFlit2Lectura, flitoSyncInterruptor, flitoSyncFlit1Lectura } from './schema/flito-sync.js';
export * from './schema/flito-vistas-columnas.js'; // ADR-0045: vistas de columnas persistidas (Gestión Trámites)
// `./schema/flito-drflit.ts` (HU #13803, Dr. Flit, Ley 1581) NO se re-exporta: se importa de ahí directo.
export * from './schema/flito-torre.js'; // Épica #14590: umbrales de la Torre de Control
export * from './schema/ia-consumo.js'; // Contrato ia-consumo v1 (ADR-0047): registro de consumo de IA
export * from './schema/flito-avisos.js'; // Épica #14707 (ADR-0049 §7): avisos por usuario
export * from './schema/flito-companias-jerarquia.js'; // Épica #14821 (ADR-0054): espejo de tenants de FLIT 2 y su vínculo con clients
export * from './schema/flito-soportes-evidencia.js'; // Épica #14783 (ADR-0052): evidencia del retiro de soportes
export * from './schema/flito-impuesto-clases-bajo-cilindraje.js'; // Épica #14713 (ADR-0056): lista blanca de clases de bajo cilindraje
export * from './schema/flito-reconciliaciones.js'; // Épica #14713: cola del arranque por lotes al cambiar modalidad o autogestión
export * from './schema/flito-lotes-cambio-estado.js'; // Épica #14782 (ADR-0057): lote «entregado» que FLITO arma y FLIT 2 aplica

// Épica #14682 (ADR-0058): enlace público de la torre por cliente.
export * from './schema/flito-torre-cliente.js';

// Épica #14706 (ADR-0059): doble factor TOTP por usuario y sus códigos de respaldo.
export * from './schema/auth-mfa.js';
// Épica #14712 (ADR-0060): envío de soportes por correo (config + outbox refs + registro).
export * from './schema/flito-envio-soportes.js';
// Épica #14911 (ADR-0061, PR b): informes a clientes (modelos, programaciones, informes, outbox).
export * from './schema/flito-informes.js';
// Épica #14911 (ADR-0061, PR b): «Su día en Operaciones» de la ficha Cliente 360 (filas manuales).
export * from './schema/flito-clientes-360.js';
// Épica #15147 (ADR-0066): ingesta de comprobantes desde Outlook (conexiones OAuth, remitentes, idempotencia).
export * from './schema/flito-outlook-ingesta.js';
// Épica #15149 (ADR-0067): catálogo de Drives de secretarías (conexiones y ledger de archivos procesados).
export * from './schema/flito-drives-secretarias.js';
// Épica #15202 (ADR-0069): tickets de soporte (catálogos, directorio de asignables, ticket, bitácora y adjuntos; 0397).
export * from './schema/flito-tickets.js';
export * from './schema/flito-tickets-correos.js';
// Épica #15021 (ADR-0062, bloque 1): la recogida del día (envíos, OT, ítems, exclusiones, parámetros, festivos, cierres).
export * from './schema/flito-logistica-recogida.js';
// Épica #15021 (bloque 4): la libreta de direcciones de entrega por compañía (0365).
export * from './schema/flito-logistica-direcciones.js';
