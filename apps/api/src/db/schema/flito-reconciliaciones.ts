// Épica #14713 (docs/diseno/epica-14713-arranque-por-modalidad.md, «Delta de ejecución por volumen») — cola del
// ARRANQUE por lotes al habilitar SOAT o impuesto (organismo `autogestionado` → `requiere_gestion`; compañía que deja de
// autogestionar). Migración 0334. Vive aparte de `schema.ts` por el techo de max-lines; `schema.ts` la re-exporta.
//
// Patrón `flito_soat_masivo_lotes` (ADR-0032): un worker la reclama con `FOR UPDATE SKIP LOCKED`. Un solo trabajo
// `en_curso` por (concepto, ámbito), garantizado por el índice único parcial. Sin PII: ámbito, contadores y el NOMBRE
// del último error (nunca su mensaje). Import circular a propósito (FK perezosas), como `flito-soat-masivo.ts`.
import {
  pgTable, uuid, varchar, integer, smallint, timestamp, index, uniqueIndex, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { clients, organismosTransitoConfig, users } from '../schema.js';

export const flitoReconciliaciones = pgTable('flito_reconciliaciones', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** 'organismo' | 'compania'. Decide cuál de las dos columnas de ámbito va llena. */
  ambito: varchar('ambito', { length: 10 }).notNull(),
  organismoCodigo: varchar('organismo_codigo', { length: 5 }).references(() => organismosTransitoConfig.codigo),
  companiaId: integer('compania_id').references(() => clients.id),
  /** 'impuesto' | 'soat'. */
  concepto: varchar('concepto', { length: 10 }).notNull(),
  /** 'en_curso' | 'terminado' | 'cancelado'. */
  estado: varchar('estado', { length: 10 }).notNull().default('en_curso'),
  /** Año gravable fijado al encolar: el alcance no cambia si el trabajo cruza el 1-ene. */
  anio: smallint('anio').notNull(),
  /** Último `flito_tramites.id` procesado (orden por id). */
  cursorTramiteId: uuid('cursor_tramite_id'),
  revisados: integer('revisados').notNull().default(0),
  creados: integer('creados').notNull().default(0),
  bloqueados: integer('bloqueados').notNull().default(0),
  fallidos: integer('fallidos').notNull().default(0),
  /** Fallos de lote seguidos; un lote bueno lo reinicia. */
  intentos: smallint('intentos').notNull().default(0),
  proximoIntentoEn: timestamp('proximo_intento_en', { withTimezone: true }).notNull().defaultNow(),
  /** Solo el NOMBRE del error (p. ej. `Error`, `DatabaseError`), nunca su mensaje. */
  ultimoError: varchar('ultimo_error', { length: 60 }),
  creadoPorId: integer('creado_por_id').references(() => users.id),
  creadoPorNombre: varchar('creado_por_nombre', { length: 150 }).notNull(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  latidoEn: timestamp('latido_en', { withTimezone: true }).notNull().defaultNow(),
  terminadoEn: timestamp('terminado_en', { withTimezone: true }),
}, (t) => ({
  ambitoChk: check('flito_reconciliaciones_ambito_chk', sql`(ambito = 'organismo' AND organismo_codigo IS NOT NULL AND compania_id IS NULL) OR (ambito = 'compania' AND compania_id IS NOT NULL AND organismo_codigo IS NULL)`),
  conceptoChk: check('flito_reconciliaciones_concepto_chk', sql`concepto IN ('impuesto','soat')`),
  estadoChk: check('flito_reconciliaciones_estado_chk', sql`estado IN ('en_curso','terminado','cancelado')`),
  terminadoChk: check('flito_reconciliaciones_terminado_chk', sql`(estado <> 'en_curso') = (terminado_en IS NOT NULL)`),
  contadoresChk: check('flito_reconciliaciones_contadores_chk', sql`revisados >= 0 AND creados >= 0 AND bloqueados >= 0 AND fallidos >= 0 AND intentos >= 0`),
  uqEnCurso: uniqueIndex('uq_flito_reconciliaciones_en_curso')
    .on(t.concepto, sql`COALESCE(organismo_codigo, '')`, sql`COALESCE(compania_id, 0)`).where(sql`estado = 'en_curso'`),
  idxPendientes: index('idx_flito_reconciliaciones_pendientes').on(t.proximoIntentoEn).where(sql`estado = 'en_curso'`),
  idxOrganismo: index('idx_flito_reconciliaciones_organismo').on(t.organismoCodigo, t.concepto, sql`creado_en DESC`).where(sql`organismo_codigo IS NOT NULL`),
  idxCompania: index('idx_flito_reconciliaciones_compania').on(t.companiaId, t.concepto, sql`creado_en DESC`).where(sql`compania_id IS NOT NULL`),
}));
