// Épica #15021 (ADR-0062) — Logística administrada: la recogida del día (bloques 1 y 2). Diseño:
// docs/diseno/epica-15021-logistica-recogida-del-dia.md §5.1 y §5.2 (con el delta del bloque 2,
// docs/diseno/epica-15021-bloque2-ruta-delta.md §6). Migraciones: 0359_flito_logistica_recogida.sql (bloque 1) y
// 0367_flito_logistica_ruta_mensajero.sql (bloque 2).
//
// Bloque 1, siete tablas: recogidas (una fila por ENVÍO), OT (organismo × proveedor dentro de un envío), ítems (un
// documento por fila), exclusiones (in-house / por correo), parámetros (una fila), festivos y cierres históricos.
// Bloque 2 (la ruta del mensajero), dos más: lotes (uno por compañía al cerrar la OT) y novedades de la ruta.
//
// **Una recogida es un envío.** Ninguna tabla asume una recogida por fecha: no hay columna de fecha en la recogida y
// ningún único limita cuántas hay en un día. `numero` es el número del día en hora de Bogotá («Recogida 3»): solo
// ordena, cuenta las anuladas y no se reutiliza; su único (`uq_flito_log_recogidas_dia_numero`) es red de seguridad.
//
// CHECKs declarados AQUÍ y en la migración (lección 0157: un CHECK que solo vive en la base sorprende al primer INSERT
// con 23514). FK solo SQL: `flito_logistica_recogida_ots.firmante_id` → `flito_logistica_recogida_firmantes` y
// `flito_logistica_recogida_lotes.traslado_id` → `flito_logistica_traslados`.
//
// PII (Ley 1581): ninguna columna lleva datos del titular; solo ids, estados y motivos operativos escritos por
// Operaciones o el mensajero.
//
// Import circular a propósito (mismo patrón que `schema/flito-logistica-traslados.ts`).
import {
  pgTable, uuid, varchar, text, integer, smallint, boolean, timestamp, date, index, uniqueIndex, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import {
  users, clients, organismosTransitoConfig, flitoTramites, flitoProveedoresLogistica, flitoLogisticaDocumentos,
  flitoLogisticaMotivosLlegada, flitoLogisticaDocumentosCatalogo,
} from '../schema.js';

/** Un envío de Operaciones («Mandar a recoger»). Puede haber varios al día. */
export const flitoLogisticaRecogidas = pgTable('flito_logistica_recogidas', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Hora del envío: el envío la fija con `clock_timestamp()` bajo el candado del pool, para que coincida con el día del número. */
  enviadaEn: timestamp('enviada_en', { withTimezone: true }).notNull().defaultNow(),
  enviadaPorId: integer('enviada_por_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  /** Número del día (hora de Bogotá): 1 + el mayor del día, contando las anuladas. Lo asigna el envío bajo el candado. */
  numero: smallint('numero').notNull(),
  /** 'enviada' | 'anulada' (todas sus OT quedaron `liberada` por devoluciones, §3.6). */
  estado: varchar('estado', { length: 10 }).notNull().default('enviada'),
  anuladaEn: timestamp('anulada_en', { withTimezone: true }),
  anuladaPorId: integer('anulada_por_id').references(() => users.id),
  /** Cuántos documentos mandó. Informativo: no baja con las devoluciones. Nunca se crea una recogida vacía. */
  documentos: integer('documentos').notNull(),
}, (t) => ({
  enviadaEnIdx: index('idx_flito_log_recogidas_enviada_en').on(t.enviadaEn.desc()),
  // Red de seguridad del número del día; NO limita cuántas recogidas hay en un día.
  diaNumeroUq: uniqueIndex('uq_flito_log_recogidas_dia_numero')
    .on(sql`((${t.enviadaEn} AT TIME ZONE 'America/Bogota')::date)`, t.numero),
  numeroCk: check('ck_flito_log_recogidas_numero', sql`${t.numero} > 0`),
  estadoCk: check('ck_flito_log_recogidas_estado', sql`${t.estado} IN ('enviada','anulada')`),
  anuladaCk: check('ck_flito_log_recogidas_anulada', sql`(${t.estado} = 'anulada') = (${t.anuladaEn} IS NOT NULL)`),
  anuladaPorCk: check('ck_flito_log_recogidas_anulada_por', sql`(${t.anuladaEn} IS NULL) = (${t.anuladaPorId} IS NULL)`),
  documentosCk: check('ck_flito_log_recogidas_documentos', sql`${t.documentos} > 0`),
}));

/**
 * OT = organismo × proveedor dentro de un envío (ADR-0039, D1). Toda OT tiene mensajero, y es del proveedor de la OT:
 * lo garantiza el servicio (validación del envío y `exigirMensajeroDeOt`), no la BD (§3.12). A una OT enviada no se le
 * agrega nada desde Operaciones (P-A); solo la devolución saca documentos (D2).
 */
export const flitoLogisticaRecogidaOts = pgTable('flito_logistica_recogida_ots', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** El envío que creó la OT. */
  recogidaId: uuid('recogida_id').notNull().references(() => flitoLogisticaRecogidas.id, { onDelete: 'restrict' }),
  organismoCodigo: varchar('organismo_codigo', { length: 5 }).notNull().references(() => organismosTransitoConfig.codigo),
  /** Nunca NULL: lo que no tiene proveedor está `bloqueado` y no se envía. */
  proveedorLogisticaId: uuid('proveedor_logistica_id').notNull().references(() => flitoProveedoresLogistica.id, { onDelete: 'restrict' }),
  mensajeroId: integer('mensajero_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  /** Quien eligió el mensajero: quien envió o quien lo cambió después (D2). */
  asignadoPorId: integer('asignado_por_id').notNull().references(() => users.id),
  asignadoEn: timestamp('asignado_en', { withTimezone: true }).notNull().defaultNow(),
  /** 'enviada' | 'iniciada' | 'cerrada' | 'liberada'. */
  estado: varchar('estado', { length: 10 }).notNull().default('enviada'),
  /** Primera escritura del mensajero. */
  iniciadaEn: timestamp('iniciada_en', { withTimezone: true }),
  iniciadaPorId: integer('iniciada_por_id').references(() => users.id),
  cerradaEn: timestamp('cerrada_en', { withTimezone: true }),
  cerradaPorId: integer('cerrada_por_id').references(() => users.id),
  /** Se fijan cuando una devolución deja a la OT sin documentos vigentes. El motivo vive en sus ítems devueltos. */
  liberadaEn: timestamp('liberada_en', { withTimezone: true }),
  liberadaPorId: integer('liberada_por_id').references(() => users.id),
  /** FK SOLO SQL a `flito_logistica_recogida_firmantes` (import circular). NULL si no se recogió nada. */
  firmanteId: uuid('firmante_id'),
  /** Concurrencia optimista al cambiar el mensajero (D2). */
  version: integer('version').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // Una OT por par en cada recogida; el mismo par puede tener otras OT en otras recogidas, también el mismo día.
  recogidaParUq: uniqueIndex('uq_flito_log_rec_ots_recogida_par').on(t.recogidaId, t.organismoCodigo, t.proveedorLogisticaId),
  mensajeroIdx: index('idx_flito_log_rec_ots_mensajero').on(t.mensajeroId, t.estado),
  // Preselección del último mensajero usado por proveedor, contando los cambios D2.
  proveedorRecienteIdx: index('idx_flito_log_rec_ots_proveedor_reciente').on(t.proveedorLogisticaId, t.asignadoEn.desc()),
  abiertasIdx: index('idx_flito_log_rec_ots_abiertas').on(t.createdAt).where(sql`${t.estado} IN ('enviada','iniciada')`),
  estadoCk: check('ck_flito_log_rec_ots_estado', sql`${t.estado} IN ('enviada','iniciada','cerrada','liberada')`),
  iniciadaCk: check('ck_flito_log_rec_ots_iniciada', sql`${t.estado} NOT IN ('iniciada','cerrada') OR ${t.iniciadaEn} IS NOT NULL`),
  cerradaCk: check('ck_flito_log_rec_ots_cerrada', sql`(${t.estado} = 'cerrada') = (${t.cerradaEn} IS NOT NULL)`),
  liberadaCk: check('ck_flito_log_rec_ots_liberada', sql`(${t.estado} = 'liberada') = (${t.liberadaEn} IS NOT NULL)`),
}));

/** Un ítem por documento dentro de una OT. El ítem devuelto queda como traza: nunca se borra. */
export const flitoLogisticaRecogidaItems = pgTable('flito_logistica_recogida_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  recogidaOtId: uuid('recogida_ot_id').notNull().references(() => flitoLogisticaRecogidaOts.id, { onDelete: 'restrict' }),
  documentoId: uuid('documento_id').notNull().references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  /** Denormalizado: lecturas de la ruta sin un JOIN extra. */
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'restrict' }),
  /** Clave del catálogo (0370, ADR-0063; antes el enum y el CHECK `ck_flito_log_rec_items_tipo`). */
  tipoDocumento: varchar('tipo_documento', { length: 40 }).notNull()
    .references(() => flitoLogisticaDocumentosCatalogo.clave, { onDelete: 'restrict', onUpdate: 'restrict' }),
  /** 'envio' | 'extra' (el envío, o un extra del mensajero en el bloque 2). */
  origen: varchar('origen', { length: 10 }).notNull(),
  /**
   * 'esperado' | 'recogido' | 'no_estaba' | 'devuelto' | 'reubicado'. `devuelto` = Operaciones lo devolvió a pendientes,
   * suelto o con «Liberar OT» (§3.6). `reubicado` = lo recogió otro mensajero como extra (bloque 2, §7.2).
   */
  estado: varchar('estado', { length: 10 }).notNull().default('esperado'),
  marcadoPorId: integer('marcado_por_id').references(() => users.id),
  marcadoEn: timestamp('marcado_en', { withTimezone: true }),
  devueltoEn: timestamp('devuelto_en', { withTimezone: true }),
  devueltoPorId: integer('devuelto_por_id').references(() => users.id),
  /** Opcional en la devolución suelta; obligatorio en «Liberar OT» (lo exige el servicio). */
  motivoDevolucion: varchar('motivo_devolucion', { length: 300 }),
  /** «La recogí» con escaneo. */
  escaneado: boolean('escaneado').notNull().default(false),
  /** Quien lo mandó a la OT: Operaciones en el envío, o el mensajero en un extra. */
  agregadoPorId: integer('agregado_por_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // Un ítem vivo por documento y OT; el devuelto queda como traza y un extra posterior entra como ítem nuevo.
  otDocUq: uniqueIndex('uq_flito_log_rec_items_ot_doc').on(t.recogidaOtId, t.documentoId).where(sql`${t.estado} <> 'devuelto'`),
  // Un documento se espera en una sola OT a la vez.
  docEsperadoUq: uniqueIndex('uq_flito_log_rec_items_doc_esperado').on(t.documentoId).where(sql`${t.estado} = 'esperado'`),
  otIdx: index('idx_flito_log_rec_items_ot').on(t.recogidaOtId, t.estado),
  tipoIdx: index('idx_flito_log_rec_items_tipo').on(t.tipoDocumento),
  origenCk: check('ck_flito_log_rec_items_origen', sql`${t.origen} IN ('envio','extra')`),
  estadoCk: check('ck_flito_log_rec_items_estado', sql`${t.estado} IN ('esperado','recogido','no_estaba','devuelto','reubicado')`),
  marcadoCk: check('ck_flito_log_rec_items_marcado', sql`${t.estado} NOT IN ('recogido','no_estaba') OR ${t.marcadoEn} IS NOT NULL`),
  devueltoCk: check('ck_flito_log_rec_items_devuelto', sql`(${t.estado} = 'devuelto') = (${t.devueltoEn} IS NOT NULL)`),
  devueltoPorCk: check('ck_flito_log_rec_items_devuelto_por', sql`(${t.devueltoEn} IS NULL) = (${t.devueltoPorId} IS NULL)`),
}));

/** Exclusión de un documento de la recogida: in-house («Lo gestiona el cliente») o por correo. Reversible. */
export const flitoLogisticaRecogidaExclusiones = pgTable('flito_logistica_recogida_exclusiones', {
  id: uuid('id').primaryKey().defaultRandom(),
  documentoId: uuid('documento_id').notNull().references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  /** 'in_house' | 'por_correo' (excluyentes). */
  tipo: varchar('tipo', { length: 12 }).notNull(),
  motivo: varchar('motivo', { length: 300 }).notNull(),
  /** Siempre hay una persona, también en la recepción por correo. */
  creadoPorId: integer('creado_por_id').notNull().references(() => users.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  revertidaEn: timestamp('revertida_en', { withTimezone: true }),
  revertidaPorId: integer('revertida_por_id').references(() => users.id),
  /** Opcional. Con «lo físico manda», revierte el mensajero o quien recibe por correo. */
  motivoReversion: varchar('motivo_reversion', { length: 300 }),
}, (t) => ({
  // Como máximo una exclusión viva por documento (los dos tipos son excluyentes).
  vivaUq: uniqueIndex('uq_flito_log_rec_excl_viva').on(t.documentoId).where(sql`${t.revertidaEn} IS NULL`),
  tipoCk: check('ck_flito_log_rec_excl_tipo', sql`${t.tipo} IN ('in_house','por_correo')`),
  motivoCk: check('ck_flito_log_rec_excl_motivo', sql`btrim(${t.motivo}) <> ''`),
  revertidaCk: check('ck_flito_log_rec_excl_revertida', sql`(${t.revertidaEn} IS NULL) = (${t.revertidaPorId} IS NULL)`),
}));

/** Parámetros de la recogida. Una sola fila (patrón de `flito_logistica_corte_proveedor`); la siembra la 0359. */
export const flitoLogisticaRecogidaParametros = pgTable('flito_logistica_recogida_parametros', {
  unica: boolean('unica').primaryKey().default(true),
  /** D4: días hábiles sin recoger para la alerta. */
  diasAlertaSinRecoger: smallint('dias_alerta_sin_recoger').notNull().default(3),
  /** §14: días hábiles en FLIT para la alerta. */
  diasAlertaEnFlit: smallint('dias_alerta_en_flit').notNull().default(3),
  /**
   * OBSOLETA (Épica #15055 B1b, ADR-0063 §Reglas 5): antes, tipos de trámite que también llevaban placa. El código ya no
   * la lee ni la escribe (la placa es una entrada más del catálogo). Se retira en una migración posterior, cuando B1b
   * esté en PDN. No usar.
   */
  tiposTramiteConPlaca: text('tipos_tramite_con_placa').array().notNull().default(sql`'{}'::text[]`),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  unicaCk: check('ck_flito_log_rec_param_unica', sql`${t.unica}`),
  diasSinRecogerCk: check('ck_flito_log_rec_param_dias_sin_recoger', sql`${t.diasAlertaSinRecoger} >= 1`),
  diasEnFlitCk: check('ck_flito_log_rec_param_dias_en_flit', sql`${t.diasAlertaEnFlit} >= 1`),
}));

/** Festivos (D4): no cuentan como día hábil para las alertas. Sin semilla: los carga Operaciones. */
export const flitoLogisticaFestivos = pgTable('flito_logistica_festivos', {
  fecha: date('fecha', { mode: 'string' }).primaryKey(),
  nombre: varchar('nombre', { length: 80 }).notNull(),
  creadoPorId: integer('creado_por_id').notNull().references(() => users.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  nombreCk: check('ck_flito_log_festivos_nombre', sql`btrim(${t.nombre}) <> ''`),
}));

/**
 * Cierre histórico de un trámite que contaba como «Pendiente de recogida» antes del arranque (depuración P-B, lote
 * `depuracion-epica-15021`). Reversible uno a uno (`POST /recogida/cierres-historicos/:tramiteId/reabrir`) o por lote
 * con una migración nueva; esta última no tiene persona, por eso `revertido_por_id` no entra en el CHECK.
 */
export const flitoLogisticaCierresHistoricos = pgTable('flito_logistica_cierres_historicos', {
  id: uuid('id').primaryKey().defaultRandom(),
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'restrict' }),
  lote: varchar('lote', { length: 40 }).notNull(),
  motivo: varchar('motivo', { length: 300 }).notNull(),
  /** Descripción literal del criterio, con la fecha fija del corte (P-B). */
  criterio: text('criterio').notNull(),
  cerradoEn: timestamp('cerrado_en', { withTimezone: true }).notNull().defaultNow(),
  revertidoEn: timestamp('revertido_en', { withTimezone: true }),
  revertidoPorId: integer('revertido_por_id').references(() => users.id),
  motivoReversion: varchar('motivo_reversion', { length: 300 }),
}, (t) => ({
  vivoUq: uniqueIndex('uq_flito_log_cierres_hist_vivo').on(t.tramiteId).where(sql`${t.revertidoEn} IS NULL`),
  loteIdx: index('idx_flito_log_cierres_hist_lote').on(t.lote),
  revertidoCk: check('ck_flito_log_cierres_hist_revertido', sql`(${t.revertidoEn} IS NULL) = (${t.motivoReversion} IS NULL)`),
}));

// ── Bloque 2: la ruta del mensajero (0367) ──────────────────────────────────────────────────────────────────────────

/**
 * Lote del cierre de una OT (G4): uno por compañía con al menos un ítem `recogido`. El servidor lo arma con el defecto
 * VIGENTE de la compañía (`clients.logistica_destino`, leído `FOR SHARE` al cerrar) y los `cambiosAFlit` del mensajero:
 * el cierre en cola no puede fallar por el destino.
 */
export const flitoLogisticaRecogidaLotes = pgTable('flito_logistica_recogida_lotes', {
  id: uuid('id').primaryKey().defaultRandom(),
  recogidaOtId: uuid('recogida_ot_id').notNull().references(() => flitoLogisticaRecogidaOts.id, { onDelete: 'restrict' }),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** 'cliente' | 'flit'. Solo se cambia A FLIT (decisión 15). */
  destino: varchar('destino', { length: 10 }).notNull(),
  /** Copia de `clients.logistica_destino` vigente al cerrar. */
  destinoDefecto: varchar('destino_defecto', { length: 10 }).notNull(),
  /** Obligatorio si va a FLIT: el que eligió el mensajero o el del sistema `ruta_por_flit` (G6). */
  motivoLlegadaId: uuid('motivo_llegada_id').references(() => flitoLogisticaMotivosLlegada.id, { onDelete: 'restrict' }),
  motivoNota: varchar('motivo_nota', { length: 300 }),
  /** FK SOLO SQL a `flito_logistica_traslados` (import circular): el tramo del cierre (N1, evento `cierre_ot`). */
  trasladoId: uuid('traslado_id'),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  otCompaniaUq: uniqueIndex('uq_flito_log_rec_lotes_ot_compania').on(t.recogidaOtId, t.companiaId),
  // Un tramo materializa a lo sumo un lote.
  trasladoUq: uniqueIndex('uq_flito_log_rec_lotes_traslado').on(t.trasladoId).where(sql`${t.trasladoId} IS NOT NULL`),
  destinoCk: check('ck_flito_log_rec_lotes_destino', sql`${t.destino} IN ('cliente','flit')`),
  destinoDefectoCk: check('ck_flito_log_rec_lotes_destino_defecto', sql`${t.destinoDefecto} IN ('cliente','flit')`),
  soloAFlitCk: check('ck_flito_log_rec_lotes_solo_a_flit', sql`${t.destino} = ${t.destinoDefecto} OR ${t.destino} = 'flit'`),
  motivoFlitCk: check('ck_flito_log_rec_lotes_motivo_flit', sql`${t.destino} <> 'flit' OR ${t.motivoLlegadaId} IS NOT NULL`),
  // G4: el lote que va al cliente no lleva motivo ni nota.
  clienteSinMotivoCk: check('ck_flito_log_rec_lotes_cliente_sin_motivo',
    sql`${t.destino} = 'flit' OR (${t.motivoLlegadaId} IS NULL AND ${t.motivoNota} IS NULL)`),
}));

/**
 * Novedad de la ruta (G2, G5): alerta persistente para Operaciones de un duplicado, un extra sin trámite, un extra que
 * se llevó el documento de otra OT o «lo físico manda» sobre un excluido. Las resoluciones solo registran: no mueven
 * documentos ni crean tramos. Las abiertas (`resuelta_en IS NULL`) se listan todas, la más vieja primero (P10).
 */
export const flitoLogisticaRecogidaNovedades = pgTable('flito_logistica_recogida_novedades', {
  id: uuid('id').primaryKey().defaultRandom(),
  recogidaOtId: uuid('recogida_ot_id').notNull().references(() => flitoLogisticaRecogidaOts.id, { onDelete: 'restrict' }),
  /** 'duplicado' | 'extra_sin_tramite' | 'extra_reubicado' | 'recogido_excluido'. */
  tipo: varchar('tipo', { length: 20 }).notNull(),
  documentoId: uuid('documento_id').references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  /** En un duplicado, el documento que ya estaba (obligatorio en ese tipo). */
  documentoExistenteId: uuid('documento_existente_id').references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  /** `recogido_excluido`: la exclusión que «lo físico manda» revirtió (de ahí salen `previo` y el contexto). */
  exclusionId: uuid('exclusion_id').references(() => flitoLogisticaRecogidaExclusiones.id, { onDelete: 'restrict' }),
  /** `extra_reubicado`: el ítem que quedó `reubicado` en la otra OT. `duplicado`: el ítem `recogido` anterior, si hay. */
  itemRelacionadoId: uuid('item_relacionado_id').references(() => flitoLogisticaRecogidaItems.id, { onDelete: 'restrict' }),
  /** El mensajero que la generó. */
  creadoPorId: integer('creado_por_id').notNull().references(() => users.id),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  resueltaEn: timestamp('resuelta_en', { withTimezone: true }),
  /** Siempre hay persona: la resolución manual o la automática de «Asignar trámite» / «Devolver». */
  resueltaPorId: integer('resuelta_por_id').references(() => users.id),
  /** 'asignado_tramite' | 'devuelto' | 'descartado' | 'sin_accion'. */
  resolucion: varchar('resolucion', { length: 20 }),
  notaResolucion: varchar('nota_resolucion', { length: 300 }),
}, (t) => ({
  // P10: la más vieja primero, `creado_en, id` (desempata las de una misma transacción).
  abiertasIdx: index('idx_flito_log_rec_novedades_abiertas').on(t.creadoEn, t.id).where(sql`${t.resueltaEn} IS NULL`),
  // Una sola abierta por documento y tipo: el servicio inserta con ON CONFLICT DO NOTHING sobre este objetivo.
  documentoAbiertaUq: uniqueIndex('uq_flito_log_rec_novedades_documento_abierta').on(t.documentoId, t.tipo)
    .where(sql`${t.resueltaEn} IS NULL AND ${t.documentoId} IS NOT NULL`),
  otIdx: index('idx_flito_log_rec_novedades_ot').on(t.recogidaOtId),
  tipoCk: check('ck_flito_log_rec_novedades_tipo', sql`${t.tipo} IN ('duplicado','extra_sin_tramite','extra_reubicado','recogido_excluido')`),
  resolucionCk: check('ck_flito_log_rec_novedades_resolucion', sql`${t.resolucion} IS NULL OR ${t.resolucion} IN ('asignado_tramite','devuelto','descartado','sin_accion')`),
  resueltaCk: check('ck_flito_log_rec_novedades_resuelta', sql`(${t.resueltaEn} IS NULL) = (${t.resolucion} IS NULL)`),
  resueltaPorCk: check('ck_flito_log_rec_novedades_resuelta_por', sql`(${t.resueltaEn} IS NULL) = (${t.resueltaPorId} IS NULL)`),
  notaCk: check('ck_flito_log_rec_novedades_nota', sql`${t.notaResolucion} IS NULL OR ${t.resueltaEn} IS NOT NULL`),
  exclusionCk: check('ck_flito_log_rec_novedades_exclusion', sql`${t.tipo} <> 'recogido_excluido' OR ${t.exclusionId} IS NOT NULL`),
  itemRelacionadoCk: check('ck_flito_log_rec_novedades_item_relacionado', sql`${t.tipo} <> 'extra_reubicado' OR ${t.itemRelacionadoId} IS NOT NULL`),
  duplicadoCk: check('ck_flito_log_rec_novedades_duplicado', sql`${t.tipo} <> 'duplicado' OR ${t.documentoExistenteId} IS NOT NULL`),
}));
