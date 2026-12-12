// Épica #14911 (ADR-0061, PR b) — «Su día en Operaciones» de la ficha Cliente 360 (§2.8, Opción 2). Migración 0353
// (a mano, idempotente). Las filas que escribe Operaciones (hora · tarea · responsable). Las filas «FLITO lo hace» NO
// viven aquí: se derivan en lectura de la configuración real (envío de soportes; programaciones de informes en (c)).
// Borrado lógico; FKs `ON DELETE RESTRICT`. El tope de filas por compañía lo aplica el servicio.
import { pgTable, uuid, varchar, timestamp, integer, smallint, time, index, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { ResponsableRutina } from '@operaciones/shared-types';
import { clients, users } from './nucleo.js';

export const flitoClienteRutina = pgTable('flito_cliente_rutina', {
  id: uuid('id').primaryKey().defaultRandom(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** Hora local de Bogotá. */
  hora: time('hora').notNull(),
  tarea: varchar('tarea', { length: 160 }).notNull(),
  responsable: varchar('responsable', { length: 12 }).notNull().$type<ResponsableRutina>(),
  orden: smallint('orden').notNull().default(0),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  eliminadoPorId: integer('eliminado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  eliminadoEn: timestamp('eliminado_en', { withTimezone: true }),
}, (t) => ({
  companiaIdx: index('idx_flito_cliente_rutina_compania').on(t.companiaId, t.hora, t.orden).where(sql`${t.eliminadoEn} IS NULL`),
  tareaCk: check('ck_flito_cliente_rutina_tarea', sql`btrim(${t.tarea}) <> ''`),
  responsableCk: check('ck_flito_cliente_rutina_responsable', sql`${t.responsable} IN ('flito','operaciones')`),
  ordenCk: check('ck_flito_cliente_rutina_orden', sql`${t.orden} >= 0`),
}));
