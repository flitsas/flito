// Épica #15021 (bloque 4, diseño §5.4) — la libreta de direcciones de entrega por compañía. Migración:
// 0365_flito_cliente_direcciones.sql. HTTP: `flito-logistica-direcciones.routes.ts`.
//
// Baja lógica (`activa`): una dirección nunca se borra. Al programar una entrega se COPIA al acta
// (`flito_logistica_actas.direccion_*`), así que editarla o desactivarla no cambia lo que ya salió.
// `contacto_nombre` y `contacto_telefono` son datos personales (regla 16): su lectura se registra en `pii_access_log`.
//
// CHECKs declarados AQUÍ y en la migración (lección 0157). Solo en SQL: los dos índices únicos PARCIALES
// (`uq_flito_cli_dir_predeterminada`, `uq_flito_cli_dir_alias` sobre `lower(alias)`), que el servicio traduce a 409.
import { pgTable, uuid, integer, varchar, boolean, timestamp, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { clients, users } from './nucleo.js';

export const flitoClienteDirecciones = pgTable('flito_cliente_direcciones', {
  id: uuid('id').primaryKey().defaultRandom(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  alias: varchar('alias', { length: 80 }).notNull(),
  direccion: varchar('direccion', { length: 300 }).notNull(),
  /** Texto libre: en este alcance no hay catálogo DIVIPOLA. */
  municipio: varchar('municipio', { length: 120 }).notNull(),
  indicaciones: varchar('indicaciones', { length: 300 }),
  contactoNombre: varchar('contacto_nombre', { length: 150 }),
  contactoTelefono: varchar('contacto_telefono', { length: 30 }),
  predeterminada: boolean('predeterminada').notNull().default(false),
  activa: boolean('activa').notNull().default(true),
  creadoPorId: integer('creado_por_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  companiaIdx: index('idx_flito_cli_dir_compania').on(t.companiaId, t.activa),
  aliasCk: check('ck_flito_cli_dir_alias', sql`btrim(${t.alias}) <> ''`),
  direccionCk: check('ck_flito_cli_dir_direccion', sql`btrim(${t.direccion}) <> ''`),
  municipioCk: check('ck_flito_cli_dir_municipio', sql`btrim(${t.municipio}) <> ''`),
  predeterminadaActivaCk: check('ck_flito_cli_dir_predeterminada_activa', sql`NOT ${t.predeterminada} OR ${t.activa}`),
}));
