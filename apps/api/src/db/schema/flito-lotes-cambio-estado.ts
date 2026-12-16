// Épica #14782 (ADR-0057) — Lote de cambio de estado para FLIT 2: FLITO arma, FLIT 2 aplica. Migración 0339.
// Import circular a propósito (patrón de schema/permisos.ts): las FK de Drizzle son callbacks perezosos.
import { pgTable, uuid, integer, smallint, varchar, timestamp, index, uniqueIndex, check, primaryKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { EstadoLote, ModoSeleccionLote, ResultadoItemLote } from '@operaciones/shared-types';
import { clients, flitoTramites, users } from '../schema.js';

export const flitoLotesCambioEstado = pgTable('flito_lotes_cambio_estado', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** LT-NNNN = codigoLote(numero). Global, único, clave de idempotencia en FLIT 2. Huecos por rollback: inocuos. */
  numero: integer('numero').notNull().generatedAlwaysAsIdentity(),
  /** Cerrado a 'entregado' (CHECK). Columna y no constante: FLIT 2 la lee del texto y un destino futuro no cambia el esquema. */
  estadoDestino: varchar('estado_destino', { length: 20 }).notNull().default('entregado'),
  estado: varchar('estado', { length: 12 }).$type<EstadoLote>().notNull().default('generado'),
  modoSeleccion: varchar('modo_seleccion', { length: 10 }).$type<ModoSeleccionLote>().notNull(),
  /** n: trámites del universo (selección o filtro). k = nItems. */
  nSeleccionados: integer('n_seleccionados').notNull(),
  nItems: integer('n_items').notNull(),
  nCompanias: smallint('n_companias').notNull(),
  /** Desnormalizado para el listado. Lo mantiene conciliarLotes(). */
  nAplicados: integer('n_aplicados').notNull().default(0),
  creadoPorId: integer('creado_por_id').references(() => users.id),
  creadoPorNombre: varchar('creado_por_nombre', { length: 150 }).notNull(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  venceEn: timestamp('vence_en', { withTimezone: true }).notNull(),
  cerradoEn: timestamp('cerrado_en', { withTimezone: true }),
  /** R2: quién anuló el lote (acción «Anular lote»). Solo con estado 'anulado'. */
  anuladoPorId: integer('anulado_por_id').references(() => users.id),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  numeroUq: uniqueIndex('uq_flito_lotes_ce_numero').on(t.numero),
  creadoIdx: index('idx_flito_lotes_ce_creado').on(t.creadoEn, t.id),
  abiertosIdx: index('idx_flito_lotes_ce_abiertos_vence').on(t.venceEn).where(sql`${t.cerradoEn} IS NULL`),
  destinoCk: check('ck_flito_lotes_ce_destino', sql`${t.estadoDestino} = 'entregado'`),
  estadoCk: check('ck_flito_lotes_ce_estado', sql`${t.estado} IN ('generado', 'parcial', 'aplicado', 'expirado', 'anulado')`),
  modoCk: check('ck_flito_lotes_ce_modo', sql`${t.modoSeleccion} IN ('ids', 'filtro')`),
  abiertoCk: check('ck_flito_lotes_ce_abierto', sql`(${t.cerradoEn} IS NULL) = (${t.estado} IN ('generado', 'parcial'))`),
  anuladoCk: check('ck_flito_lotes_ce_anulado_por', sql`${t.anuladoPorId} IS NULL OR ${t.estado} = 'anulado'`),
  conteosCk: check('ck_flito_lotes_ce_conteos', sql`${t.nItems} > 0 AND ${t.nItems} <= ${t.nSeleccionados}
    AND ${t.nAplicados} BETWEEN 0 AND ${t.nItems} AND ${t.nCompanias} >= 1`),
  venceCk: check('ck_flito_lotes_ce_vence', sql`${t.venceEn} > ${t.creadoEn}`),
}));

export const flitoLotesCambioEstadoItems = pgTable('flito_lotes_cambio_estado_items', {
  loteId: uuid('lote_id').notNull().references(() => flitoLotesCambioEstado.id, { onDelete: 'restrict' }),
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'restrict' }),
  /** Orden de la línea en el texto copiable (1..n). */
  orden: integer('orden').notNull(),
  /** Foto de lo enviado: no cambia aunque el trámite cambie. */
  idFlit2: uuid('id_flit2').notNull(),
  radicado: varchar('radicado', { length: 60 }).notNull(),
  companiaId: integer('compania_id').notNull().references(() => clients.id),
  resultado: varchar('resultado', { length: 10 }).$type<ResultadoItemLote>().notNull().default('pendiente'),
  /** flit_estado del trámite al cerrar el ítem (Entregado, Aprobado, Anulado…). Null mientras está pendiente o expiró. */
  flitEstadoFinal: varchar('flit_estado_final', { length: 60 }),
  conciliadoEn: timestamp('conciliado_en', { withTimezone: true }),
}, (t) => ({
  pk: primaryKey({ columns: [t.loteId, t.tramiteId], name: 'pk_flito_lotes_ce_items' }),
  ordenUq: uniqueIndex('uq_flito_lotes_ce_items_orden').on(t.loteId, t.orden),
  // «No está en otro lote abierto»: a lo sumo UN ítem pendiente por trámite. Garantía de la base, no del código.
  pendienteUq: uniqueIndex('uq_flito_lotes_ce_items_tramite_pendiente').on(t.tramiteId).where(sql`${t.resultado} = 'pendiente'`),
  loteResultadoIdx: index('idx_flito_lotes_ce_items_lote_resultado').on(t.loteId, t.resultado, t.orden),
  tramiteIdx: index('idx_flito_lotes_ce_items_tramite').on(t.tramiteId), // FK + filtro «LT concreto»
  resultadoCk: check('ck_flito_lotes_ce_items_resultado', sql`${t.resultado} IN ('pendiente', 'aplicado', 'expirado', 'retirado')`),
  conciliadoCk: check('ck_flito_lotes_ce_items_conciliado', sql`(${t.resultado} = 'pendiente') = (${t.conciliadoEn} IS NULL)`),
}));
