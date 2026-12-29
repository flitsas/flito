/**
 * Épica #15147 (ADR-0066) — Ingesta de comprobantes desde Outlook (PR 1: conexión OAuth y remitentes). Migración 0377.
 *
 * `flito_outlook_conexiones`: UNA por usuario (OAuth delegado, `Mail.Read`). Solo el refresh token se guarda, cifrado
 * con AES-256-GCM y la llave dedicada `OUTLOOK_ENC_KEY`; el access token nunca se persiste. Desconectar borra el
 * paquete cifrado (`estado = 'desconectada'`). `mailbox_upn` es cuasi-PII: no se loguea y su lectura ajena deja
 * registro en `pii_access_log`.
 *
 * `flito_outlook_remitentes`: patrón permitido por conexión (correo exacto o `@dominio`), siempre en minúsculas.
 * `flito_outlook_mensajes_procesados`: idempotencia de la ingesta; la escribe el PR 2. Desde la 0392 guarda también los PDF
 * RECHAZADOS por el documento (`resultado = 'rechazado'` + `motivo`, copy fijo sin PII): el rechazo es definitivo (RN-OUT-9).
 *
 * `flito_outlook_config` (0381): UNA fila por instalación/ambiente (singleton, `id = 1`): el id de aplicación y el tenant de Entra
 * y el interruptor de la ingesta. Los captura un administrador en pantalla; el secreto, el redirect y la llave NO viven aquí
 * (solo en el ambiente). El latido del cron lee `ingesta_activa` en cada tick.
 *
 * CHECKs declarados AQUÍ y en la 0377 / 0381 / 0392 (lección 0157).
 */
import {
  pgTable, uuid, varchar, integer, smallint, boolean, timestamp, jsonb, char, index, uniqueIndex, unique, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { bytea } from './_comunes.js';
import { users } from './nucleo.js';

export const flitoOutlookConexiones = pgTable('flito_outlook_conexiones', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** 'activa' | 'pausada_auth' | 'desconectada' (`EstadoConexionOutlook`). */
  estado: varchar('estado', { length: 20 }).notNull().default('desconectada'),
  mailboxUpn: varchar('mailbox_upn', { length: 320 }),
  refreshCipher: bytea('refresh_cipher'),
  refreshIv: bytea('refresh_iv'),
  refreshTag: bytea('refresh_tag'),
  refreshKeyVersion: smallint('refresh_key_version'),
  aadNonce: uuid('aad_nonce'),
  intervaloMinutos: integer('intervalo_minutos').notNull().default(15),
  historicoDesde: timestamp('historico_desde', { withTimezone: true }),
  lastPollAt: timestamp('last_poll_at', { withTimezone: true }),
  /** Código corto sin PII (`invalid_grant`, …). */
  lastErrorCode: varchar('last_error_code', { length: 40 }),
  conectadoEn: timestamp('conectado_en', { withTimezone: true }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  usuarioUq: unique('uq_flito_outlook_conexiones_usuario').on(t.usuarioId),
  activasIdx: index('idx_flito_outlook_conexiones_activas').on(t.lastPollAt).where(sql`${t.estado} = 'activa'`),
  estadoChk: check('ck_flito_outlook_conexiones_estado', sql`${t.estado} IN ('activa', 'pausada_auth', 'desconectada')`),
  intervaloChk: check('ck_flito_outlook_conexiones_intervalo', sql`${t.intervaloMinutos} BETWEEN 5 AND 1440`),
  paqueteChk: check('ck_flito_outlook_conexiones_paquete',
    sql`num_nulls(${t.refreshCipher}, ${t.refreshIv}, ${t.refreshTag}, ${t.refreshKeyVersion}, ${t.aadNonce}) IN (0, 5)`),
  sinTokenChk: check('ck_flito_outlook_conexiones_sin_token', sql`${t.estado} <> 'desconectada' OR ${t.refreshCipher} IS NULL`),
  activaConTokenChk: check('ck_flito_outlook_conexiones_activa_con_token', sql`${t.estado} <> 'activa' OR ${t.refreshCipher} IS NOT NULL`),
}));

export const flitoOutlookConfig = pgTable('flito_outlook_config', {
  /** Singleton: siempre 1 (CHECK). */
  id: smallint('id').primaryKey().default(1),
  /** Id de aplicación (GUID) de Entra; `null` hasta que un administrador lo captura. */
  clientId: varchar('client_id', { length: 64 }),
  /** GUID o dominio del tenant (`common` / `organizations` / `consumers` también valen); `null` hasta capturarlo. */
  tenantId: varchar('tenant_id', { length: 253 }),
  ingestaActiva: boolean('ingesta_activa').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
}, (t) => ({
  singletonChk: check('ck_flito_outlook_config_singleton', sql`${t.id} = 1`),
  parChk: check('ck_flito_outlook_config_par',
    sql`(${t.clientId} IS NULL) = (${t.tenantId} IS NULL)`),
  activaChk: check('ck_flito_outlook_config_activa_completa',
    sql`NOT ${t.ingestaActiva} OR (${t.clientId} IS NOT NULL AND ${t.tenantId} IS NOT NULL)`),
}));

export const flitoOutlookRemitentes = pgTable('flito_outlook_remitentes', {
  id: uuid('id').primaryKey().defaultRandom(),
  conexionId: uuid('conexion_id').notNull().references(() => flitoOutlookConexiones.id, { onDelete: 'cascade' }),
  /** Correo exacto o `@dominio`, en minúsculas y sin espacios. */
  patron: varchar('patron', { length: 320 }).notNull(),
  creadoPorId: integer('creado_por_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  patronUq: uniqueIndex('uq_flito_outlook_remitentes_conexion_patron').on(t.conexionId, sql`lower(${t.patron})`),
  patronChk: check('ck_flito_outlook_remitentes_patron',
    sql`${t.patron} = lower(btrim(${t.patron})) AND ${t.patron} ~ '^(@[^@[:space:]]+|[^@[:space:]]+@[^@[:space:]]+)$'`),
}));

export const flitoOutlookMensajesProcesados = pgTable('flito_outlook_mensajes_procesados', {
  id: uuid('id').primaryKey().defaultRandom(),
  conexionId: uuid('conexion_id').notNull().references(() => flitoOutlookConexiones.id, { onDelete: 'cascade' }),
  graphMessageId: varchar('graph_message_id', { length: 255 }).notNull(),
  attachmentId: varchar('attachment_id', { length: 255 }).notNull(),
  /** sha256 hex del adjunto. */
  contentHash: char('content_hash', { length: 64 }).notNull(),
  loteId: uuid('lote_id'),
  comprobanteIds: jsonb('comprobante_ids').$type<string[]>(),
  procesadoEn: timestamp('procesado_en', { withTimezone: true }).notNull().defaultNow(),
  /** Cuasi-PII: copia al marcar (historial «Desde Outlook»; 0387). */
  correoRemitente: varchar('correo_remitente', { length: 320 }),
  correoAsunto: varchar('correo_asunto', { length: 500 }),
  /** 'cargado' | 'rechazado' (0392; `ResultadoAdjuntoOutlook`). Las filas anteriores a la 0392 son 'cargado'. */
  resultado: varchar('resultado', { length: 12 }).$type<'cargado' | 'rechazado'>().notNull().default('cargado'),
  /** Motivo del rechazo (copy fijo de `DETALLE_FALLIDO` o de la ingesta, sin PII ni nombre de archivo); nulo si 'cargado'. */
  motivo: varchar('motivo', { length: 120 }),
}, (t) => ({
  adjuntoUq: unique('uq_flito_outlook_mensajes_procesados_adjunto').on(t.conexionId, t.graphMessageId, t.attachmentId),
  conexionIdx: index('idx_flito_outlook_mensajes_procesados_conexion').on(t.conexionId, t.procesadoEn),
  hashChk: check('ck_flito_outlook_mensajes_procesados_hash', sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`),
  idsChk: check('ck_flito_outlook_mensajes_procesados_ids', sql`${t.comprobanteIds} IS NULL OR jsonb_typeof(${t.comprobanteIds}) = 'array'`),
  resultadoChk: check('ck_flito_outlook_mensajes_procesados_resultado', sql`${t.resultado} IN ('cargado', 'rechazado')`),
  motivoChk: check('ck_flito_outlook_mensajes_procesados_motivo', sql`(${t.resultado} = 'rechazado') = (${t.motivo} IS NOT NULL)`),
}));
