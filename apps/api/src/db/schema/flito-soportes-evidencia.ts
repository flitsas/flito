// Evidencia del retiro de un soporte (Épica #14783, ADR-0052; migración 0323 provisional, se numera al integrar).
// Una fila por soporte retirado — por Reemplazar/Eliminar (`via = 'cambio'`) o al reversar el estado del registro
// (`via = 'reversa'`, solo `eliminado`). Se lista por REGISTRO PADRE (exactamente uno de soat/impuesto/derecho): un SOAT
// compartido la ve en todos sus trámites. `contexto`/`tramite_id` dicen desde dónde se actuó (NULL si fue desde el
// detalle del SOAT o del impuesto). El motivo opcional NO se guarda aquí: va al historial y al audit.
// FKs a soporte en CASCADE (no RESTRICT): la retención y las purgas de SOAT borran `flito_soat` → `flito_soportes` en
// cascada; con RESTRICT esa cascada fallaría según el orden de borrado. La evidencia no sobrevive a su registro padre.
// Sin PII del titular: nombres de archivo y el nombre del usuario que actuó (como `flito_soportes.subido_por_nombre`).
import { pgTable, varchar, timestamp, integer, uuid, boolean, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './nucleo.js';
import { flitoTramites } from './tramites.js';
import { flitoSoat, flitoSoportes } from './soat.js';
import { flitoImpuestos } from './flito-impuestos.js';
import { flitoDerechosTramite } from './flito-derechos.js';

export const flitoSoporteEvidencias = pgTable('flito_soporte_evidencias', {
  id: uuid('id').primaryKey().defaultRandom(),
  accion: varchar('accion', { length: 12 }).notNull().$type<'reemplazado' | 'eliminado'>(),
  /** Tipo del soporte anterior (`flito_soportes.tipo`). */
  tipo: varchar('tipo', { length: 40 }).notNull(),
  soporteAnteriorId: uuid('soporte_anterior_id').notNull().references(() => flitoSoportes.id, { onDelete: 'cascade' }),
  soporteVigenteId: uuid('soporte_vigente_id').references(() => flitoSoportes.id, { onDelete: 'cascade' }),
  // Registro padre: exactamente uno (CHECK `padre_chk`).
  soatId: uuid('soat_id').references(() => flitoSoat.id, { onDelete: 'cascade' }),
  impuestoId: uuid('impuesto_id').references(() => flitoImpuestos.id, { onDelete: 'cascade' }),
  derechoId: uuid('derecho_id').references(() => flitoDerechosTramite.id, { onDelete: 'cascade' }),
  // Desde dónde se actuó (Decisión 3). `tramite_id` NULL cuando se actuó desde el detalle del SOAT o del impuesto.
  contexto: varchar('contexto', { length: 10 }).notNull().$type<'tramite' | 'soat' | 'impuesto'>(),
  // Por qué camino (decisión 2): 'cambio' = Reemplazar/Eliminar; 'reversa' = retiro al reversar el estado.
  via: varchar('via', { length: 10 }).notNull().default('cambio').$type<'cambio' | 'reversa'>(),
  // D2: el pago/caja retirado ya estaba en FLIT (FLIT lo conserva; sin reversa). false en el resto.
  yaEnviadoAFlit: boolean('ya_enviado_a_flit').notNull().default(false),
  tramiteId: uuid('tramite_id').references(() => flitoTramites.id, { onDelete: 'set null' }),
  nombreAnterior: varchar('nombre_anterior', { length: 300 }).notNull(),
  nombreVigente: varchar('nombre_vigente', { length: 300 }),
  usuarioId: integer('usuario_id').references(() => users.id),
  usuarioNombre: varchar('usuario_nombre', { length: 150 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // Un soporte se retira una sola vez: el `23505` de este índice es el 409 `soporte_ya_cambiado` de la carrera.
  anteriorUq: uniqueIndex('uq_flito_soporte_evid_anterior').on(t.soporteAnteriorId),
  vigenteIdx: index('idx_flito_soporte_evid_vigente').on(t.soporteVigenteId).where(sql`${t.soporteVigenteId} IS NOT NULL`),
  soatIdx: index('idx_flito_soporte_evid_soat').on(t.soatId, t.createdAt).where(sql`${t.soatId} IS NOT NULL`),
  impuestoIdx: index('idx_flito_soporte_evid_impuesto').on(t.impuestoId, t.createdAt).where(sql`${t.impuestoId} IS NOT NULL`),
  derechoIdx: index('idx_flito_soporte_evid_derecho').on(t.derechoId, t.createdAt).where(sql`${t.derechoId} IS NOT NULL`),
  tramiteIdx: index('idx_flito_soporte_evid_tramite').on(t.tramiteId).where(sql`${t.tramiteId} IS NOT NULL`),
  accionChk: check('flito_soporte_evid_accion_chk', sql`${t.accion} IN ('reemplazado', 'eliminado')`),
  contextoChk: check('flito_soporte_evid_contexto_chk', sql`${t.contexto} IN ('tramite', 'soat', 'impuesto')`),
  viaChk: check('flito_soporte_evid_via_chk', sql`${t.via} IN ('cambio', 'reversa') AND (${t.via} = 'cambio' OR ${t.accion} = 'eliminado')`),
  padreChk: check('flito_soporte_evid_padre_chk', sql`num_nonnulls(${t.soatId}, ${t.impuestoId}, ${t.derechoId}) = 1`),
  vigenteChk: check('flito_soporte_evid_vigente_chk', sql`(${t.accion} = 'reemplazado') = (${t.soporteVigenteId} IS NOT NULL)`),
}));
