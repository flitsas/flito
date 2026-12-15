// HU #12619 (Feature #12617, Épica #12244) — Viajes adicionales de logística por trámite. Vive aparte
// de `schema.ts` por el techo de max-lines (3400), como `schema/flito-comprobantes.ts`; `schema.ts`
// la re-exporta.
//
// Una fila por viaje ADICIONAL (el 1 va incluido en la tarifa de logística, así que `numero >= 2`).
// `valor` es lo que se cobra; `tarifa_vigente` es la tarifa de logística de la compañía en el instante
// de registrar (snapshot: cambiar la tarifa después no toca la fila). En `inicial` valor = tarifa.
//
// Épica #15055 B3 (ADR-0065, 0373): la causal sale del catálogo «Motivos de viaje» (`motivo_id`) y la fila dice quién
// hace el viaje (`gestor`). Las filas de antes conservan `motivo` y no tienen gestor («Sin registrar»): no se migran.
//
// CHECKs declarados AQUÍ, en la 0199 y en la 0373 (lección 0157): un CHECK que solo vive en la base convence a
// quien lee el esquema de que no hace falta migración, y el primer INSERT nuevo muere con 23514.
//
// Import circular a propósito (mismo patrón que `schema/permisos.ts`): las FK de Drizzle son callbacks
// perezosos, así que el ciclo ESM resuelve sin problema.
import { pgTable, uuid, varchar, text, numeric, integer, timestamp, index, unique, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { flitoLogisticaMotivosLlegada, flitoProveedoresLogistica, flitoTramites, users } from '../schema.js';

export const flitoTramiteViajesLogistica = pgTable('flito_tramite_viajes_logistica', {
  id: uuid('id').primaryKey().defaultRandom(),
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'cascade' }),
  /** Ordinal en el trámite: MAX+1 bajo el FOR UPDATE del trámite; no se renumera al quitar. */
  numero: integer('numero').notNull(),
  /** 'inicial' (copia la tarifa vigente) | 'manual' (precio a mano). */
  modo: varchar('modo', { length: 10 }).notNull(),
  valor: numeric('valor', { precision: 14, scale: 2 }).notNull(),
  /** Tarifa de logística vigente al registrar. NULL solo en `manual` sin tarifa configurada. */
  tarifaVigente: numeric('tarifa_vigente', { precision: 14, scale: 2 }),
  /** Causal de antes de B3: 'devolucion' | 'segunda_entrega' | 'documento_faltante' | 'otro'. NULL en las que usan `motivo_id`. */
  motivo: varchar('motivo', { length: 30 }),
  /** Causal del catálogo «Motivos de viaje». NULL en las filas de antes de B3. */
  motivoId: uuid('motivo_id').references(() => flitoLogisticaMotivosLlegada.id, { onDelete: 'restrict' }),
  /** Obligatorio (no blanco) cuando `motivo = 'otro'` (CHECK) o la causal del catálogo tiene `exige_detalle` (servicio). */
  motivoDetalle: text('motivo_detalle'),
  /** Quién hace el viaje: 'proveedor' | 'tercero'. NULL = «Sin registrar» (filas de antes de B3). */
  gestor: varchar('gestor', { length: 10 }),
  /** Solo con gestor 'proveedor'. */
  proveedorLogisticaId: uuid('proveedor_logistica_id').references(() => flitoProveedoresLogistica.id, { onDelete: 'restrict' }),
  /** Solo con gestor 'tercero': el nombre de la transportadora. */
  transportadora: varchar('transportadora', { length: 120 }),
  /** Actor del registro; FK RESTRICT (ADR-0005). Acompaña a registrado_en. */
  registradoPorId: integer('registrado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  registradoEn: timestamp('registrado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  /** Un ordinal por trámite; también es el índice de lectura por trámite (va primero en la llave). */
  tramiteNumeroUq: unique('flito_tramite_viajes_log_tramite_numero_uq').on(t.tramiteId, t.numero),
  numeroChk: check('flito_tramite_viajes_log_numero_chk', sql`${t.numero} >= 2`),
  valorChk: check('flito_tramite_viajes_log_valor_chk', sql`${t.valor} >= 0`),
  modoChk: check('flito_tramite_viajes_log_modo_chk', sql`${t.modo} IN ('inicial', 'manual')`),
  motivoChk: check('flito_tramite_viajes_log_motivo_chk',
    sql`${t.motivo} IN ('devolucion', 'segunda_entrega', 'documento_faltante', 'otro')`),
  motivoDetalleChk: check('flito_tramite_viajes_log_motivo_detalle_chk',
    sql`${t.motivo} <> 'otro' OR (${t.motivoDetalle} IS NOT NULL AND btrim(${t.motivoDetalle}) <> '')`),
  causalChk: check('flito_tramite_viajes_log_causal_chk', sql`${t.motivoId} IS NOT NULL OR ${t.motivo} IS NOT NULL`),
  /** Proveedor o transportadora, nunca los dos; sin gestor, ninguno (R8). */
  gestorChk: check('flito_tramite_viajes_log_gestor_chk', sql`
    (${t.gestor} IS NULL AND ${t.proveedorLogisticaId} IS NULL AND ${t.transportadora} IS NULL)
    OR (${t.gestor} IS NOT NULL AND ${t.gestor} = 'proveedor' AND ${t.proveedorLogisticaId} IS NOT NULL AND ${t.transportadora} IS NULL)
    OR (${t.gestor} IS NOT NULL AND ${t.gestor} = 'tercero' AND ${t.proveedorLogisticaId} IS NULL AND btrim(coalesce(${t.transportadora}, '')) <> '')`),
  /** El mes del proveedor: sus viajes por fecha de registro. */
  provMesIdx: index('idx_flito_tramite_viajes_log_prov_mes').on(t.proveedorLogisticaId, t.registradoEn),
  motivoIdx: index('idx_flito_tramite_viajes_log_motivo').on(t.motivoId),
  /** `inicial` copia la tarifa: sin tarifa no hay `inicial` (422 en la ruta). */
  tarifaInicialChk: check('flito_tramite_viajes_log_tarifa_inicial_chk',
    sql`${t.modo} = 'manual' OR ${t.tarifaVigente} IS NOT NULL`),
  valorInicialChk: check('flito_tramite_viajes_log_valor_inicial_chk',
    sql`${t.modo} <> 'inicial' OR ${t.valor} = ${t.tarifaVigente}`),
}));
