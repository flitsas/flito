/**
 * Épica #15149 (ADR-0067) — Catálogo de Drives de secretarías (Google Drive y OneDrive). Migraciones 0382 y 0383
 * (el delta de `procesamiento_cuentas` es la 0384 y los permisos la 0385). Diseño: docs/diseno/epica-15149-catalogo-drives-secretarias.md.
 *
 * `flito_drive_conexiones`: una fila por carpeta de secretaría. Sin columna de conceptos (D10: el OCR clasifica). Modelo A
 * (D1/D12): `identidad_flito` usa la identidad global (SA Google / app Entra `ONEDRIVE_*`) y no guarda secreto; `credenciales_propias`
 * guarda el secreto que entregó la secretaría, CIFRADO (AES-256-GCM, llave `DRIVES_ENC_KEY`) en `credenciales_cifradas`
 * (un solo bytea: versión | iv | tag | cifrado; ver `flito-drives-secretarias.cifrado.ts`). Nunca sale del API.
 *
 * `flito_drive_archivos_procesados`: ledger por (conexión, archivo del proveedor): idempotencia («visto» = completado u
 * omitido) e historial. `tramites` (D11) lista los trámites asociados SIN PII cruda ni payload OCR.
 *
 * `flito_drive_carpetas` (0390, ADR-0067 D14): registro de carpetas por conexión que el SERVIDOR descubrió listando (la raíz y sus
 * subcarpetas). Ancla de seguridad (el cliente navega con el uuid del registro, nunca con ids del proveedor), exclusiones del
 * automático, línea base (RN-DRVC-8), ronda del cron y migas. El ledger guarda la carpeta del archivo (`carpeta_id`, `carpeta_ruta`).
 *
 * CHECKs declarados AQUÍ y en las migraciones (lección 0157).
 */
import {
  pgTable, uuid, varchar, text, boolean, integer, smallint, bigint, timestamp, jsonb, char, index, uniqueIndex, unique, check,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { bytea } from './_comunes.js';
import { users, procesamientoCuentas } from './nucleo.js';

export const flitoDriveConexiones = pgTable('flito_drive_conexiones', {
  id: uuid('id').primaryKey().defaultRandom(),
  etiqueta: varchar('etiqueta', { length: 120 }).notNull(),
  /** DIVIPOLA (5 dígitos); FK lógica a `organismos_transito_config.codigo`. */
  organismoCodigo: varchar('organismo_codigo', { length: 5 }).notNull(),
  /** 'google' | 'onedrive' (`DriveProveedor`). */
  proveedor: varchar('proveedor', { length: 20 }).notNull(),
  /** 'identidad_flito' | 'credenciales_propias' (`DriveModoAcceso`). */
  modoAcceso: varchar('modo_acceso', { length: 32 }).notNull().default('identidad_flito'),
  /** Blob cifrado de las credenciales propias; NULL con `identidad_flito`. Forma distinta por proveedor (dentro del cifrado). */
  credencialesCifradas: bytea('credenciales_cifradas'),
  /** 'activa' | 'pausada' | 'error_acceso' | 'desactivada' (`DriveEstadoConexion`). */
  estado: varchar('estado', { length: 20 }).notNull().default('activa'),
  googleFolderId: varchar('google_folder_id', { length: 128 }),
  onedriveSiteId: varchar('onedrive_site_id', { length: 256 }),
  onedriveDriveId: varchar('onedrive_drive_id', { length: 128 }),
  onedriveItemId: varchar('onedrive_item_id', { length: 128 }),
  /** Enlace pegado (auditoría); no se usa para listar. */
  onedriveWebUrl: text('onedrive_web_url'),
  automatico: boolean('automatico').notNull().default(false),
  /** 'hora_fija' | 'intervalo' (`DriveAutoModo`), obligatorio con `automatico`. */
  autoModo: varchar('auto_modo', { length: 20 }),
  /** Hora Bogotá 0–23 si `hora_fija`. */
  autoHora: smallint('auto_hora'),
  /** Minutos 15–1440 si `intervalo`. */
  autoIntervaloMinutos: integer('auto_intervalo_minutos'),
  /** Primer encendido ya marcó como `omitido` los PDF existentes (D9). */
  autoArrancadoEn: timestamp('auto_arrancado_en', { withTimezone: true }),
  /** Las subcarpetas (≤ 2 niveles) ya tienen línea base (RN-DRVC-8); NULL = el siguiente barrido solo marca vistos. */
  subcarpetasArrancadoEn: timestamp('subcarpetas_arrancado_en', { withTimezone: true }),
  lastPollAt: timestamp('last_poll_at', { withTimezone: true }),
  /** Código corto sin PII. */
  lastErrorCode: varchar('last_error_code', { length: 40 }),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'set null' }),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'set null' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // Misma carpeta una sola vez entre filas no desactivadas (soft-delete libera el slot).
  carpetaUq: uniqueIndex('uq_flito_drive_conexiones_carpeta')
    .on(t.organismoCodigo, t.proveedor, sql`coalesce(${t.googleFolderId}, '')`, sql`coalesce(${t.onedriveItemId}, '')`)
    .where(sql`${t.estado} <> 'desactivada'`),
  // El cron elige las activas con automático que ya tocan.
  automaticasIdx: index('idx_flito_drive_conexiones_automaticas').on(t.lastPollAt)
    .where(sql`${t.estado} = 'activa' AND ${t.automatico}`),
  organismoIdx: index('idx_flito_drive_conexiones_organismo').on(t.organismoCodigo),
  organismoChk: check('ck_flito_drive_conexiones_organismo', sql`${t.organismoCodigo} ~ '^[0-9]{5}$'`),
  proveedorChk: check('ck_flito_drive_conexiones_proveedor', sql`${t.proveedor} IN ('google', 'onedrive')`),
  modoChk: check('ck_flito_drive_conexiones_modo_acceso', sql`${t.modoAcceso} IN ('identidad_flito', 'credenciales_propias')`),
  estadoChk: check('ck_flito_drive_conexiones_estado', sql`${t.estado} IN ('activa', 'pausada', 'error_acceso', 'desactivada')`),
  carpetaChk: check('ck_flito_drive_conexiones_carpeta', sql`(${t.proveedor} <> 'google' OR ${t.googleFolderId} IS NOT NULL)
    AND (${t.proveedor} <> 'onedrive' OR (${t.onedriveDriveId} IS NOT NULL AND ${t.onedriveItemId} IS NOT NULL))`),
  credencialesChk: check('ck_flito_drive_conexiones_credenciales', sql`(${t.modoAcceso} = 'credenciales_propias') = (${t.credencialesCifradas} IS NOT NULL)`),
  autoModoChk: check('ck_flito_drive_conexiones_auto_modo', sql`${t.autoModo} IS NULL OR ${t.autoModo} IN ('hora_fija', 'intervalo')`),
  autoHoraChk: check('ck_flito_drive_conexiones_auto_hora', sql`${t.autoHora} IS NULL OR ${t.autoHora} BETWEEN 0 AND 23`),
  autoIntervaloChk: check('ck_flito_drive_conexiones_auto_intervalo', sql`${t.autoIntervaloMinutos} IS NULL OR ${t.autoIntervaloMinutos} BETWEEN 15 AND 1440`),
  autoCoherenteChk: check('ck_flito_drive_conexiones_auto_coherente', sql`NOT ${t.automatico} OR
    (${t.autoModo} = 'hora_fija' AND ${t.autoHora} IS NOT NULL) OR (${t.autoModo} = 'intervalo' AND ${t.autoIntervaloMinutos} IS NOT NULL)`),
}));

/** Registro de carpetas por conexión (D14). Una fila solo nace de un listado del servidor bajo una carpeta ya conocida. */
export const flitoDriveCarpetas = pgTable('flito_drive_carpetas', {
  id: uuid('id').primaryKey().defaultRandom(),
  conexionId: uuid('conexion_id').notNull().references(() => flitoDriveConexiones.id, { onDelete: 'cascade' }),
  /** Google folderId / Graph itemId. Nunca sale al cliente. */
  proveedorCarpetaId: varchar('proveedor_carpeta_id', { length: 128 }).notNull(),
  padreId: uuid('padre_id').references((): AnyPgColumn => flitoDriveCarpetas.id, { onDelete: 'cascade' }),
  profundidad: smallint('profundidad').notNull(),
  /** Nombre visible (cuasi-PII como el de archivo): no se loguea. */
  nombre: varchar('nombre', { length: 255 }).notNull(),
  /** OneDrive: ruta de la carpeta en Graph (solo se usa en la raíz). Google: NULL. */
  rutaProveedor: text('ruta_proveedor'),
  excluida: boolean('excluida').notNull().default(false),
  excluidaPorId: integer('excluida_por_id').references(() => users.id, { onDelete: 'set null' }),
  excluidaEn: timestamp('excluida_en', { withTimezone: true }),
  /** NULL = pendiente: el automático marca vistos sus PDF sin OCR (RN-DRVC-8). */
  lineaBaseEn: timestamp('linea_base_en', { withTimezone: true }),
  /** Última vez que el cron la listó (ronda). */
  listadaEn: timestamp('listada_en', { withTimezone: true }),
  vistaEn: timestamp('vista_en', { withTimezone: true }).notNull().defaultNow(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  carpetaUq: unique('uq_flito_drive_carpetas_conexion_carpeta').on(t.conexionId, t.proveedorCarpetaId),
  raizUq: uniqueIndex('uq_flito_drive_carpetas_raiz').on(t.conexionId).where(sql`${t.padreId} IS NULL`),
  padreIdx: index('idx_flito_drive_carpetas_padre').on(t.padreId),
  excluidasIdx: index('idx_flito_drive_carpetas_excluidas').on(t.conexionId).where(sql`${t.excluida}`),
  raizChk: check('ck_flito_drive_carpetas_raiz', sql`(${t.padreId} IS NULL) = (${t.profundidad} = 0)`),
  profChk: check('ck_flito_drive_carpetas_profundidad', sql`${t.profundidad} BETWEEN 0 AND 64`),
  exclRaizChk: check('ck_flito_drive_carpetas_excluida_no_raiz', sql`NOT ${t.excluida} OR ${t.profundidad} > 0`),
  exclCohChk: check('ck_flito_drive_carpetas_excluida_coherente', sql`${t.excluida} = (${t.excluidaEn} IS NOT NULL)`),
}));

/** Un trámite asociado a un archivo (D11): lo que guarda `tramites` (`DriveTramiteArchivoDto`). */
export interface TramiteArchivoDrive {
  placa: string | null;
  flitId: string | null;
  concepto: 'derechos' | 'impuestos';
  resultado: 'aplicado' | 'duplicado' | 'sin_coincidencia' | 'omitido' | 'error';
}

export const flitoDriveArchivosProcesados = pgTable('flito_drive_archivos_procesados', {
  id: uuid('id').primaryKey().defaultRandom(),
  conexionId: uuid('conexion_id').notNull().references(() => flitoDriveConexiones.id, { onDelete: 'cascade' }),
  /** Google fileId / Graph itemId. */
  proveedorFileId: varchar('proveedor_file_id', { length: 128 }).notNull(),
  nombreArchivo: varchar('nombre_archivo', { length: 255 }),
  /** 'derechos' | 'impuestos' (`DriveConcepto`); NULL si omitido genérico. */
  concepto: varchar('concepto', { length: 20 }),
  /** 'derechos' | 'impuestos_suelto' | 'impuestos_consolidado' | 'desconocido' (`DriveClasificacion`), D11. */
  clasificacion: varchar('clasificacion', { length: 20 }),
  /** 'procesando' | 'completado' | 'error' | 'omitido' (`DriveArchivoEstado`). */
  estado: varchar('estado', { length: 20 }).notNull(),
  tamanoBytes: bigint('tamano_bytes', { mode: 'number' }),
  /** sha256 hex del PDF (red de seguridad). */
  contentHash: char('content_hash', { length: 64 }),
  procesamientoCuentasId: integer('procesamiento_cuentas_id').references(() => procesamientoCuentas.id, { onDelete: 'set null' }),
  /** Conteos sin PII cruda. */
  resultadoResumen: jsonb('resultado_resumen').$type<Record<string, number>>(),
  /** Trámites asociados (D11); sin PII cruda ni payload OCR. */
  tramites: jsonb('tramites').$type<TramiteArchivoDrive[]>(),
  error: text('error'),
  /** Nombre visible de quien tocó el archivo en el Drive (cuasi-PII). */
  modificadoPor: varchar('modificado_por', { length: 255 }),
  driveModifiedTime: timestamp('drive_modified_time', { withTimezone: true }),
  /** Carpeta del registro donde se vio o procesó (D14); NULL si el registro se borró (cambio de carpeta) o es histórico. */
  carpetaId: uuid('carpeta_id').references(() => flitoDriveCarpetas.id, { onDelete: 'set null' }),
  /** Instantánea «Raíz › 2026 › Diciembre» (truncada por la izquierda); NULL = raíz. */
  carpetaRuta: varchar('carpeta_ruta', { length: 500 }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  carpetaIdx: index('idx_flito_drive_archivos_carpeta').on(t.carpetaId).where(sql`${t.carpetaId} IS NOT NULL`),
  archivoUq: unique('uq_flito_drive_archivos_conexion_archivo').on(t.conexionId, t.proveedorFileId),
  conexionIdx: index('idx_flito_drive_archivos_conexion_creado').on(t.conexionId, sql`${t.creadoEn} DESC`),
  estadoIdx: index('idx_flito_drive_archivos_estado').on(t.estado),
  estadoChk: check('ck_flito_drive_archivos_estado', sql`${t.estado} IN ('procesando', 'completado', 'error', 'omitido')`),
  conceptoChk: check('ck_flito_drive_archivos_concepto', sql`${t.concepto} IS NULL OR ${t.concepto} IN ('derechos', 'impuestos')`),
  clasificacionChk: check('ck_flito_drive_archivos_clasificacion',
    sql`${t.clasificacion} IS NULL OR ${t.clasificacion} IN ('derechos', 'impuestos_suelto', 'impuestos_consolidado', 'desconocido')`),
  hashChk: check('ck_flito_drive_archivos_hash', sql`${t.contentHash} IS NULL OR ${t.contentHash} ~ '^[0-9a-f]{64}$'`),
  tramitesChk: check('ck_flito_drive_archivos_tramites', sql`${t.tramites} IS NULL OR jsonb_typeof(${t.tramites}) = 'array'`),
  tamanoChk: check('ck_flito_drive_archivos_tamano', sql`${t.tamanoBytes} IS NULL OR ${t.tamanoBytes} >= 0`),
}));
