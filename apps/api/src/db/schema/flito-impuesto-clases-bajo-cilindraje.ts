// Lista blanca de clases de bajo cilindraje (Épica #14713, bloque 1; ADR-0055 §4; migración 0328).
// Clases de vehículo a las que aplica la regla de cilindraje del impuesto (≤125 cc → «No aplica»; sin cilindraje
// válido → «Verificar»). La condición NO se persiste: se calcula en cada lectura con un `EXISTS` sobre esta tabla
// contra la clase normalizada de `vehicles.vehicle_class` (el índice único de `clase` lo sirve).
// `clase` se guarda NORMALIZADA al escribir (mayúsculas, sin tildes, espacios colapsados) con la misma expresión SQL
// que usa el EXISTS; el CHECK garantiza no vacía y en mayúsculas. Semilla: `MOTOCICLETA`. Sin PII.
import { pgTable, varchar, timestamp, integer, uuid, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './nucleo.js';

export const flitoImpuestoClasesBajoCilindraje = pgTable('flito_impuesto_clases_bajo_cilindraje', {
  id: uuid('id').primaryKey().defaultRandom(),
  clase: varchar('clase', { length: 50 }).notNull().unique('flito_impuesto_clases_bc_clase_uq'),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  claseChk: check('flito_impuesto_clases_bc_clase_chk', sql`${t.clase} <> '' AND ${t.clase} = upper(${t.clase})`),
}));
