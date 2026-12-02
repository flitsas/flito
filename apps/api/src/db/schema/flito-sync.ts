// HU #13061 (Feature #13057, Épica #12736) — acceso de FLITO a FLIT 2, migración 0214.
// Vive aparte de `schema.ts` por el techo de max-lines (3400), como `schema/flito-soat-incompletas.ts`.
// `schema.ts` la re-exporta.
//
// Import circular a propósito (mismo patrón que `schema/permisos.ts`): las FK de Drizzle son callbacks
// perezosos, así que el ciclo ESM resuelve sin problema.
import {
  pgTable, smallserial, varchar, uuid, smallint, boolean, timestamp, integer, uniqueIndex, check, customType, text, date,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from '../schema.js';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() { return 'bytea'; },
});

/**
 * Usuario de servicio con el que FLITO pide el pase a FLIT 2 (patrón del token SIMIT, ADR-0002).
 *
 * Una sola fila `activo = true` (índice único parcial). Reemplazar el acceso NO es un UPDATE del
 * cipher: se desactiva la vigente y se inserta otra; las inactivas son el rastro de quién y cuándo.
 * `client_id` no es secreto ni PII y se devuelve; la contraseña solo existe cifrada (AES-256-GCM,
 * `FLIT2_ENC_KEY`). Las marcas de rechazo/bloqueo las escribe el pase (HU #13063) en la fila vigente:
 * como reemplazar crea fila nueva, un acceso nuevo nace sin marcas.
 */
export const flitoSyncFlit2Acceso = pgTable('flito_sync_flit2_acceso', {
  id: smallserial('id').primaryKey(),
  clientId: varchar('client_id', { length: 120 }).notNull(),
  secretCipher: bytea('secret_cipher').notNull(),
  secretIv: bytea('secret_iv').notNull(),
  secretAuthTag: bytea('secret_auth_tag').notNull(),
  aadNonce: uuid('aad_nonce').notNull(),
  keyVersion: smallint('key_version').notNull().default(1),
  activo: boolean('activo').notNull().default(true),
  rechazadoEn: timestamp('rechazado_en', { withTimezone: true }),
  rechazoMotivo: varchar('rechazo_motivo', { length: 40 }),
  bloqueadoHasta: timestamp('bloqueado_hasta', { withTimezone: true }),
  bloqueoMotivo: varchar('bloqueo_motivo', { length: 40 }),
  descifradoFallidoEn: timestamp('descifrado_fallido_en', { withTimezone: true }),
  descifradoFallidoMotivo: varchar('descifrado_fallido_motivo', { length: 200 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: integer('created_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: integer('updated_by').references(() => users.id),
}, (t) => ({
  unActivo: uniqueIndex('uq_flito_sync_flit2_acceso_activo').on(t.activo).where(sql`${t.activo}`),
  rechazoMotivoValido: check('ck_flito_sync_flit2_acceso_rechazo_motivo',
    sql`${t.rechazoMotivo} IS NULL OR ${t.rechazoMotivo} IN ('invalid_client', 'secret_rotation_required')`),
  bloqueoMotivoValido: check('ck_flito_sync_flit2_acceso_bloqueo_motivo',
    sql`${t.bloqueoMotivo} IS NULL OR ${t.bloqueoMotivo} IN ('client_locked', 'rate_limited')`),
}));

/**
 * HU #13091 (0215) — posición de lectura del feed de FLIT 2. Una sola fila (`id = 1`, CHECK), sembrada
 * por la migración: el código solo hace `UPDATE … WHERE id = 1`. `since_arranque` se fija una vez
 * (`WHERE since_arranque IS NULL`) y el cursor avanza con guarda optimista (`IS NOT DISTINCT FROM`).
 * `atrasada` y `ultimo_error_codigo` los consume la HU #13092.
 */
export const flitoSyncFlit2Lectura = pgTable('flito_sync_flit2_lectura', {
  id: smallint('id').primaryKey().default(1),
  cursor: text('cursor'),
  sinceArranque: timestamp('since_arranque', { withTimezone: true }),
  ultimaExitosaEn: timestamp('ultima_exitosa_en', { withTimezone: true }),
  ultimoIntentoEn: timestamp('ultimo_intento_en', { withTimezone: true }),
  ultimoErrorCodigo: varchar('ultimo_error_codigo', { length: 40 }),
  atrasada: boolean('atrasada').notNull().default(false),
  // HU #13094 (0216): desde cuándo llega enmascarada (null = nada que recuperar) y cursor de la relectura.
  piiEnmascaradaDesde: timestamp('pii_enmascarada_desde', { withTimezone: true }),
  cursorRelectura: text('cursor_relectura'),
  // HU #13632 (0244): último aviso válido de FLIT 2 y rechazos de firma seguidos (0 tras una firma válida).
  // Los vuelca la agenda de avisos como mucho cada 5 s por proceso (flit2-avisos.service.ts, decisión C2).
  ultimoAvisoEn: timestamp('ultimo_aviso_en', { withTimezone: true }),
  rechazosFirmaSeguidos: integer('rechazos_firma_seguidos').notNull().default(0),
  // Épica #14821 (0327 provisional, ADR-0054): primera vez que se vio `parentTenantId` (apaga el sondeo), desde cuándo
  // hay jerarquía por releer (null = nada pendiente) y cursor propio de esa relectura.
  jerarquiaObservadaEn: timestamp('jerarquia_observada_en', { withTimezone: true }),
  jerarquiaPendienteDesde: timestamp('jerarquia_pendiente_desde', { withTimezone: true }),
  cursorRelecturaJerarquia: text('cursor_relectura_jerarquia'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  unaFila: check('ck_flito_sync_flit2_lectura_una_fila', sql`${t.id} = 1`),
  rechazosNoNegativo: check('ck_flito_sync_flit2_lectura_rechazos_firma', sql`${t.rechazosFirmaSeguidos} >= 0`),
  cursorLen: check('ck_flito_sync_flit2_lectura_cursor_len',
    sql`${t.cursor} IS NULL OR length(${t.cursor}) BETWEEN 1 AND 2000`),
  cursorRelecturaLen: check('ck_flito_sync_flit2_lectura_cursor_relectura_len',
    sql`${t.cursorRelectura} IS NULL OR length(${t.cursorRelectura}) BETWEEN 1 AND 2000`),
  cursorRelecturaJerarquiaLen: check('ck_flito_sync_flit2_lectura_cursor_relectura_jerarquia_len',
    sql`${t.cursorRelecturaJerarquia} IS NULL OR length(${t.cursorRelecturaJerarquia}) BETWEEN 1 AND 2000`),
}));

/**
 * HU #13237 (migración 0217): interruptor por fuente de la sincronización FLIT, propio de cada ambiente.
 * Dos filas (`flit1`, `flit2`) sembradas encendidas. Fila ausente = encendida (con `warn`).
 * `updated_at`/`updated_by` solo los mueve el PUT del interruptor (null = nadie lo ha cambiado).
 * Tabla aparte de `flito_sync_flit2_lectura` para no competir por el lock de la fila del cursor.
 */
export const flitoSyncInterruptor = pgTable('flito_sync_interruptor', {
  fuente: varchar('fuente', { length: 10 }).primaryKey(),
  encendido: boolean('encendido').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
  updatedBy: integer('updated_by').references(() => users.id),
}, (t) => ({
  fuente: check('ck_flito_sync_interruptor_fuente', sql`${t.fuente} IN ('flit1', 'flit2')`),
}));

/**
 * HU #13628 (migración 0241): parámetros de la lectura automática de FLIT 1 y estado de la lectura (este
 * último lo escribe la HU #13629). Una fila (`id = 1`) sembrada con los defaults; el código solo hace
 * upsert por PK. `arranque` null = hoy − 1 mes en America/Bogota, calculado al leer.
 * Sin `updated_at` genérico: quién y cuándo (`parametros_actualizados_*`) solo los mueve el PUT.
 */
export const flitoSyncFlit1Lectura = pgTable('flito_sync_flit1_lectura', {
  id: smallint('id').primaryKey().default(1),
  frecuenciaMinutos: smallint('frecuencia_minutos').notNull().default(2),
  ventanaDias: smallint('ventana_dias').notNull().default(7),
  ventanaNocturnaDias: smallint('ventana_nocturna_dias').notNull().default(60),
  arranque: date('arranque', { mode: 'string' }),
  parametrosActualizadosEn: timestamp('parametros_actualizados_en', { withTimezone: true }),
  parametrosActualizadosPor: integer('parametros_actualizados_por').references(() => users.id),
  ultimaBuenaEn: timestamp('ultima_buena_en', { withTimezone: true }),
  proximaPrevistaEn: timestamp('proxima_prevista_en', { withTimezone: true }),
  ultimoFalloEn: timestamp('ultimo_fallo_en', { withTimezone: true }),
  ultimoFalloCodigo: varchar('ultimo_fallo_codigo', { length: 40 }),
  // HU #13629 (0242): marcas de la lectura automática. Inicio de la última corrida (buena o fallida) y
  // día Bogotá de la última nocturna buena.
  ultimaCorridaEn: timestamp('ultima_corrida_en', { withTimezone: true }),
  nocturnaBuenaDia: date('nocturna_buena_dia', { mode: 'string' }),
}, (t) => ({
  unaFila: check('ck_flito_sync_flit1_lectura_una_fila', sql`${t.id} = 1`),
  frecuencia: check('ck_flito_sync_flit1_lectura_frecuencia', sql`${t.frecuenciaMinutos} BETWEEN 2 AND 60`),
  ventana: check('ck_flito_sync_flit1_lectura_ventana', sql`${t.ventanaDias} BETWEEN 1 AND 90`),
  nocturna: check('ck_flito_sync_flit1_lectura_nocturna', sql`${t.ventanaNocturnaDias} BETWEEN 7 AND 90`),
  nocturnaGeVentana: check('ck_flito_sync_flit1_lectura_nocturna_ge_ventana',
    sql`${t.ventanaNocturnaDias} >= ${t.ventanaDias}`),
  falloPar: check('ck_flito_sync_flit1_lectura_fallo_par',
    sql`(${t.ultimoFalloEn} IS NULL) = (${t.ultimoFalloCodigo} IS NULL)`),
  falloCodigo: check('ck_flito_sync_flit1_lectura_fallo_codigo',
    sql`${t.ultimoFalloCodigo} IS NULL OR ${t.ultimoFalloCodigo} ~ '^[a-z0-9_]{1,40}$'`),
}));
