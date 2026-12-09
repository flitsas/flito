// Torre de control por cliente con enlace sin login (Épica #14682, ADR-0058): un enlace público por cliente
// (RN-1: uno por `cliente_id`). El token viaja solo en el fragmento de la url; aquí se guarda cifrado
// (`encryptSecret`, AES-256-GCM: cipher + iv + authTag + aadNonce + keyVersion) para que el admin lo pueda volver
// a ver, y su SHA-256 en hex para el lookup de la vista pública. Ni el token, ni su hash, ni la url se loguean.
// La tabla no guarda datos del titular (Ley 1581): la fila vive mientras exista el cliente y, si este se borra
// lógicamente, el lookup devuelve 404 y la fila queda inerte. Sin backfill: el enlace nace al primer «Activar».
// Lo crea la migración 0342.
import { pgTable, integer, uuid, boolean, char, smallint, timestamp, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { bytea } from './_comunes.js';
import { clients, users } from './nucleo.js';

export const flitoTorreClienteEnlaces = pgTable('flito_torre_cliente_enlaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  clienteId: integer('cliente_id').notNull().references(() => clients.id),
  activa: boolean('activa').notNull().default(false),
  /** SHA-256 en hex del token (lookup de la vista pública). */
  tokenHash: char('token_hash', { length: 64 }).notNull(),
  /** Token cifrado con `encryptSecret` (AES-256-GCM). */
  tokenCipher: bytea('token_cipher').notNull(),
  tokenIv: bytea('token_iv').notNull(),
  tokenAuthTag: bytea('token_auth_tag').notNull(),
  aadNonce: uuid('aad_nonce').notNull(),
  keyVersion: smallint('key_version').notNull().default(1),
  creadoPor: integer('creado_por').references(() => users.id, { onDelete: 'set null' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPor: integer('actualizado_por').references(() => users.id, { onDelete: 'set null' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  regeneradoEn: timestamp('regenerado_en', { withTimezone: true }),
}, (t) => ({
  clienteUq: uniqueIndex('uq_flito_torre_cliente_enlaces_cliente').on(t.clienteId), // RN-1
  hashUq: uniqueIndex('uq_flito_torre_cliente_enlaces_hash').on(t.tokenHash),
  hashCk: check('ck_flito_torre_cliente_enlaces_hash', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
}));
