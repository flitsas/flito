// Épica #14821 (ADR-0054) — jerarquía de compañías de concesión: espejo de solo lectura de los tenants de FLIT 2.
// Diseño: docs/diseno/epica-14821-jerarquia-concesiones.md §3.2. Migración provisional 0327 (se renumera al integrar).
//
// Solo `flito-sync` escribe estas tablas (RN-JER-1). Las FK van únicamente hacia `clients` (caché derivada,
// ON DELETE SET NULL: se re-resuelve por NIT en la corrida siguiente); no hay FK entre filas del mismo tipo.
//
// Import circular a propósito (mismo patrón que `schema/flito-sync.ts`): las FK de Drizzle son callbacks
// perezosos, así que el ciclo ESM resuelve sin problema. `schema.ts` la re-exporta.
import {
  pgTable, uuid, varchar, boolean, integer, timestamp, bigserial, uniqueIndex, index, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { clients } from '../schema.js';

/** Una fila por tenant de FLIT 2 (gestora de algún trámite, o padre solo mencionado = «stub»). */
export const flitoCompaniaFlit2 = pgTable('flito_compania_flit2', {
  tenantId: uuid('tenant_id').primaryKey(),
  /** NIT crudo (trimmed). Null solo en un padre mencionado sin `parentNit`. */
  nit: varchar('nit', { length: 30 }),
  nombre: varchar('nombre', { length: 200 }),
  /** `tenant_type` tal cual llega (RN-JER-14): sin CHECK de valores. */
  tipo: varchar('tipo', { length: 30 }),
  /** Sin FK: el padre puede no haber llegado aún. */
  parentTenantId: uuid('parent_tenant_id'),
  parentNit: varchar('parent_nit', { length: 30 }),
  /** true si el feed alguna vez trajo la clave para este tenant (distingue «sin padre» de «no sé»). */
  jerarquiaInformada: boolean('jerarquia_informada').notNull().default(false),
  clienteId: integer('cliente_id').references(() => clients.id, { onDelete: 'set null' }),
  padreClienteId: integer('padre_cliente_id').references(() => clients.id, { onDelete: 'set null' }),
  estadoVinculo: varchar('estado_vinculo', { length: 24 }).notNull().default('sin_informar'),
  observadoEn: timestamp('observado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  noEsPadreDeSiMismo: check('ck_flito_compania_flit2_padre_distinto',
    sql`${t.parentTenantId} IS NULL OR ${t.parentTenantId} <> ${t.tenantId}`),
  // Sin CHECK «padre ⇒ cliente»: contradiría `ON DELETE SET NULL` de `cliente_id` (un DELETE físico del hijo fallaría).
  // `resolverVinculos` mantiene esa invariante.
  padreClienteDistinto: check('ck_flito_compania_flit2_padre_cliente_distinto',
    sql`${t.padreClienteId} IS NULL OR ${t.padreClienteId} <> ${t.clienteId}`),
  estadoValido: check('ck_flito_compania_flit2_estado_vinculo',
    sql`${t.estadoVinculo} IN ('sin_informar', 'sin_padre', 'vinculado', 'hijo_sin_cliente', 'padre_sin_cliente', 'profundidad_invalida', 'nit_duplicado')`),
  // Un cliente ↔ un tenant: si dos tenants comparten NIT, el segundo queda `nit_duplicado`.
  clienteUnico: uniqueIndex('uq_flito_compania_flit2_cliente').on(t.clienteId).where(sql`${t.clienteId} IS NOT NULL`),
  padreClienteIdx: index('idx_flito_compania_flit2_padre_cliente').on(t.padreClienteId),
  parentTenantIdx: index('idx_flito_compania_flit2_parent_tenant').on(t.parentTenantId),
  nitIdx: index('idx_flito_compania_flit2_nit').on(t.nit),
}));

/** Bitácora append-only de cambios de padre o de tipo (RN-JER-12). Sin PII y sin FK al espejo. */
export const flitoCompaniaFlit2Cambios = pgTable('flito_compania_flit2_cambios', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  campo: varchar('campo', { length: 10 }).notNull(),
  anterior: varchar('anterior', { length: 64 }),
  nuevo: varchar('nuevo', { length: 64 }),
  observadoEn: timestamp('observado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  campoValido: check('ck_flito_compania_flit2_cambios_campo', sql`${t.campo} IN ('padre', 'tipo')`),
  tenantIdx: index('idx_flito_compania_flit2_cambios_tenant').on(t.tenantId, t.observadoEn),
}));
