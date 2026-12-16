/**
 * Épica #14706 (ADR-0059) — doble factor TOTP opt-in por usuario. Migración 0344.
 *
 * `user_mfa` (1:1 con `users`) guarda el secreto TOTP vigente y el pendiente de una vinculación o rotación sin
 * confirmar, ambos cifrados con AES-256-GCM y la llave dedicada `MFA_ENC_KEY`. `exigido` = el admin obliga a vincular
 * en el próximo login (D7). `ultimo_paso` es el anti-replay (último time-step aceptado). Sin fila = inactivo y no
 * exigido. Estado derivado (servicio): `activo` si `activado_en`; si no, `pendiente` si hay pendiente vigente; si no,
 * `inactivo`.
 *
 * `user_mfa_codigos_respaldo` guarda los códigos de respaldo de un solo uso como HMAC (32 bytes), nunca en claro.
 *
 * Nada de estas tablas se loguea ni se devuelve por el API: solo el estado derivado.
 */
import {
  pgTable, integer, boolean, uuid, smallint, timestamp, bigint, bigserial, index, uniqueIndex, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { bytea } from './_comunes.js';
import { users } from './nucleo.js';

export const userMfa = pgTable('user_mfa', {
  userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  exigido: boolean('exigido').notNull().default(false),
  secretoCipher: bytea('secreto_cipher'),
  secretoIv: bytea('secreto_iv'),
  secretoAuthTag: bytea('secreto_auth_tag'),
  secretoAadNonce: uuid('secreto_aad_nonce'),
  secretoKeyVersion: smallint('secreto_key_version'),
  pendienteCipher: bytea('pendiente_cipher'),
  pendienteIv: bytea('pendiente_iv'),
  pendienteAuthTag: bytea('pendiente_auth_tag'),
  pendienteAadNonce: uuid('pendiente_aad_nonce'),
  pendienteKeyVersion: smallint('pendiente_key_version'),
  pendienteCreadoEn: timestamp('pendiente_creado_en', { withTimezone: true }),
  ultimoPaso: bigint('ultimo_paso', { mode: 'number' }),
  activadoEn: timestamp('activado_en', { withTimezone: true }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  activoConSecreto: check('ck_user_mfa_activo_con_secreto',
    sql`(${t.activadoEn} IS NULL) = (${t.secretoCipher} IS NULL)`),
  secretoPaquete: check('ck_user_mfa_secreto_paquete',
    sql`num_nulls(${t.secretoCipher}, ${t.secretoIv}, ${t.secretoAuthTag}, ${t.secretoAadNonce}, ${t.secretoKeyVersion}) IN (0, 5)`),
  pendientePaquete: check('ck_user_mfa_pendiente_paquete',
    sql`num_nulls(${t.pendienteCipher}, ${t.pendienteIv}, ${t.pendienteAuthTag}, ${t.pendienteAadNonce}, ${t.pendienteKeyVersion}, ${t.pendienteCreadoEn}) IN (0, 6)`),
}));

export const userMfaCodigosRespaldo = pgTable('user_mfa_codigos_respaldo', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  codigoHash: bytea('codigo_hash').notNull(),
  usadoEn: timestamp('usado_en', { withTimezone: true }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  usuarioHash: uniqueIndex('uq_user_mfa_codigos_respaldo_usuario_hash').on(t.userId, t.codigoHash),
  vigentes: index('ix_user_mfa_codigos_respaldo_vigentes').on(t.userId).where(sql`${t.usadoEn} IS NULL`),
  hash32: check('ck_user_mfa_codigos_respaldo_hash', sql`octet_length(${t.codigoHash}) = 32`),
}));
