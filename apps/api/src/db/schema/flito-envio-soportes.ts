// Épica #14712 (ADR-0060 + delta de bloques 1–2) — envío de soportes por correo. Migración 0345; `schema.ts` re-exporta.
// Bug #15200 / ADR-0066 (0386): N programaciones abiertas por `linea_id`; origen `organismo`; outbox/corridas por config.
//
// · `flito_envio_soportes_config`: N filas abiertas por compañía (una abierta por `linea_id`); historial por línea
//   (molde vigencias: editar cierra solo esa línea). Estados activa | en_prueba | pausada.
// · `flito_envio_soportes_corridas`: latido del cron, UNIQUE (config_id, día, hora Bogotá) — un slot por programación.
// · `flito_envio_soportes_outbox`: cola con SOLO referencias (+ `config_id` en automático); sin correos ni blobs. Los
//   avisos del módulo se DERIVAN de sus filas en error/omitido sin `reconocido_en` (no se usa `flito_avisos_usuario`).
// · `flito_envio_soportes_registro`: acta append-only (disparadores, molde `siigo_factura_envios`); destinatarios = PII
//   con puerta de purga. Idempotencia automático: (trámite, config_id, firma, modo real, enviado).
import {
  pgTable, uuid, varchar, timestamp, integer, smallint, bigint, text, date, char, index, uniqueIndex, check, jsonb, boolean,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { clients, users } from './nucleo.js';
import { flitoTramites } from './tramites.js';

/** Origen: comprador, correos de compañía, libre, o correo(s) de organismo(s) de tránsito de la programación. */
export type OrigenDestinatarioEnvioSoportes = 'comprador' | 'compania' | 'libre' | 'organismo';

/** Destinatario resuelto que salió (o falló) en un envío — PII; vive solo en el registro. */
export type DestinatarioEnvioSoportes = {
  correo: string;
  origen: OrigenDestinatarioEnvioSoportes | 'usuario_prueba';
  rol: 'para' | 'cc';
};

/** Soporte adjuntado: referencias y huella, sin nombre de archivo ni `storageKey`. */
export type SoporteEnviadoEnvioSoportes = { soporteId: string; tipo: string; hash: string; tamanoBytes: number };

export const flitoEnvioSoportesConfig = pgTable('flito_envio_soportes_config', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Identidad estable de la programación; editar cierra la abierta de esta línea y abre sucesora. */
  lineaId: uuid('linea_id').notNull(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** Etiqueta UI opcional («Derechos a OT», …). */
  nombre: varchar('nombre', { length: 120 }),
  /** Toda config nueva arranca `en_prueba` (decisión A2): el default de la columna y la regla de `fijarConfig…`. */
  estado: varchar('estado', { length: 12 }).notNull().default('en_prueba').$type<'activa' | 'en_prueba' | 'pausada'>(),
  tiposSoporte: text('tipos_soporte').array().notNull(),
  horas: smallint('horas').array().notNull(),
  paraOrigenes: text('para_origenes').array().notNull().$type<OrigenDestinatarioEnvioSoportes[]>(),
  ccOrigenes: text('cc_origenes').array().notNull().default(sql`'{}'::text[]`).$type<OrigenDestinatarioEnvioSoportes[]>(),
  paraLibres: text('para_libres').array().notNull().default(sql`'{}'::text[]`),
  ccLibres: text('cc_libres').array().notNull().default(sql`'{}'::text[]`),
  /** Códigos OT fijados al guardar; coherentes con origen `organismo` (CHECK). FK lógica a organismos_transito_config.codigo. */
  organismosCodigos: text('organismos_codigos').array().notNull().default(sql`'{}'::text[]`),
  /** Único destinatario en `en_prueba` y de la acción «Probar envío» (anti-relé: nunca del body ni de la sesión). */
  usuarioPruebaId: integer('usuario_prueba_id').references(() => users.id),
  /** El cuerpo NO es configurable (decisión D3): plantilla fija de FLITO en `flito-envio-soportes.correo.ts`. */
  asuntoPlantilla: varchar('asunto_plantilla', { length: 200 }).notNull(),
  empaquetadoManualDefecto: varchar('empaquetado_manual_defecto', { length: 32 }).notNull().default('un_correo_por_tramite')
    .$type<'un_correo_por_tramite' | 'un_correo_varios_tramites'>(),
  /**
   * Decisión A (histórico): instante desde el que un trámite que QUEDA listo entra al envío automático. Se fija al
   * crear la primera config de la compañía (que arranca `en_prueba`) y cada versión nueva lo HEREDA de la abierta:
   * editar Para/CC/horas/estado no lo mueve. Solo se reinicia si la compañía se queda sin config abierta.
   */
  elegibleDesde: timestamp('elegible_desde', { withTimezone: true }).notNull().defaultNow(),
  vigenteDesde: timestamp('vigente_desde', { withTimezone: true }).notNull().defaultNow(),
  vigenteHasta: timestamp('vigente_hasta', { withTimezone: true }),
  fijadoPorId: integer('fijado_por_id').references(() => users.id),
  fijadoEn: timestamp('fijado_en', { withTimezone: true }).notNull().defaultNow(),
  cerradoPorId: integer('cerrado_por_id').references(() => users.id),
  cerradoEn: timestamp('cerrado_en', { withTimezone: true }),
  /** Bug #15200 (0391): `eliminada` = cerrada por «Eliminar programación» (sin sucesora); NULL = abierta o editada. */
  motivoCierre: varchar('motivo_cierre', { length: 12 }).$type<'eliminada'>(),
}, (t) => ({
  companiaIdx: index('idx_flito_envio_soportes_config_compania').on(t.companiaId, t.vigenteDesde),
  /** Bug #15200: una abierta por línea (N abiertas por compañía). */
  lineaAbiertaUq: uniqueIndex('uq_flito_envio_soportes_config_linea_abierta').on(t.lineaId)
    .where(sql`${t.vigenteHasta} IS NULL`),
  abiertasIdx: index('idx_flito_envio_soportes_config_abiertas').on(t.companiaId)
    .where(sql`${t.vigenteHasta} IS NULL`),
  estadoCk: check('ck_flito_envio_soportes_config_estado', sql`${t.estado} IN ('activa','en_prueba','pausada')`),
  pruebaCk: check('ck_flito_envio_soportes_config_prueba', sql`${t.estado} <> 'en_prueba' OR ${t.usuarioPruebaId} IS NOT NULL`),
  tiposCk: check('ck_flito_envio_soportes_config_tipos', sql`cardinality(${t.tiposSoporte}) BETWEEN 1 AND 3
    AND ${t.tiposSoporte} <@ ARRAY['soat','impuesto','derecho_transito']::text[]`),
  horasCk: check('ck_flito_envio_soportes_config_horas', sql`cardinality(${t.horas}) BETWEEN 1 AND 24
    AND ${t.horas} <@ ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]::smallint[]`),
  origenesCk: check('ck_flito_envio_soportes_config_origenes', sql`cardinality(${t.paraOrigenes}) >= 1
    AND ${t.paraOrigenes} <@ ARRAY['comprador','compania','libre','organismo']::text[]
    AND ${t.ccOrigenes} <@ ARRAY['comprador','compania','libre','organismo']::text[]
    AND NOT (array_remove(${t.paraOrigenes}, 'libre') && ${t.ccOrigenes})`),
  libresCk: check('ck_flito_envio_soportes_config_libres', sql`cardinality(${t.paraLibres}) <= 10
    AND cardinality(${t.ccLibres}) <= 10
    AND NOT (${t.paraLibres} && ${t.ccLibres})
    AND (('libre' = ANY(${t.paraOrigenes})) = (cardinality(${t.paraLibres}) > 0))
    AND (('libre' = ANY(${t.ccOrigenes})) = (cardinality(${t.ccLibres}) > 0))`),
  organismosCk: check('ck_flito_envio_soportes_config_organismos', sql`cardinality(${t.organismosCodigos}) <= 50
    AND (('organismo' = ANY(${t.paraOrigenes}) OR 'organismo' = ANY(${t.ccOrigenes}))
      = (cardinality(${t.organismosCodigos}) > 0))`),
  rangoCk: check('ck_flito_envio_soportes_config_rango', sql`${t.vigenteHasta} IS NULL OR ${t.vigenteHasta} >= ${t.vigenteDesde}`),
  cierreCk: check('ck_flito_envio_soportes_config_cierre', sql`(${t.vigenteHasta} IS NULL) = (${t.cerradoEn} IS NULL)`),
  motivoCierreCk: check('ck_flito_envio_soportes_config_motivo_cierre',
    sql`${t.motivoCierre} IS NULL OR (${t.motivoCierre} = 'eliminada' AND ${t.vigenteHasta} IS NOT NULL)`),
  elegibleCk: check('ck_flito_envio_soportes_config_elegible', sql`${t.elegibleDesde} <= ${t.vigenteDesde}`),
  empaquetadoCk: check('ck_flito_envio_soportes_config_empaquetado',
    sql`${t.empaquetadoManualDefecto} IN ('un_correo_por_tramite','un_correo_varios_tramites')`),
}));

/** Latido: una fila por (config, día, hora Bogotá) ya corrida. `INSERT … ON CONFLICT DO NOTHING RETURNING`. */
export const flitoEnvioSoportesCorridas = pgTable('flito_envio_soportes_corridas', {
  id: uuid('id').primaryKey().defaultRandom(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  configId: uuid('config_id').notNull().references(() => flitoEnvioSoportesConfig.id, { onDelete: 'restrict' }),
  dia: date('dia').notNull(),
  hora: smallint('hora').notNull(),
  encolados: integer('encolados').notNull().default(0),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  slotUq: uniqueIndex('uq_flito_envio_soportes_corridas_slot').on(t.configId, t.dia, t.hora),
  horaCk: check('ck_flito_envio_soportes_corridas_hora', sql`${t.hora} BETWEEN 0 AND 23`),
}));

/**
 * Cola: solo referencias. Automático: pendiente por (trámite, config_id). Manual libre (#15151): pendiente por
 * (trámite, compañía) con config_id NULL. Máx. 5 intentos SMTP.
 */
export const flitoEnvioSoportesOutbox = pgTable('flito_envio_soportes_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'cascade' }),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** Programación del encolado automático; NULL = manual libre sin anclar a config. */
  configId: uuid('config_id').references(() => flitoEnvioSoportesConfig.id, { onDelete: 'restrict' }),
  estado: varchar('estado', { length: 10 }).notNull().$type<'pendiente' | 'enviado' | 'error' | 'omitido'>(),
  origenCola: varchar('origen_cola', { length: 12 }).notNull().$type<'automatico' | 'manual' | 'reenvio'>(),
  /** Huella de los soportes al encolar (pista); al enviar se recalcula y la que vale es la del registro. */
  firmaSoportes: char('firma_soportes', { length: 64 }).notNull(),
  /** Subconjunto pedido en envío manual; si NULL, el motor usa los tipos de la config al enviar. */
  tiposSoporte: text('tipos_soporte').array().$type<Array<'soat' | 'impuesto' | 'derecho_transito'>>(),
  /** Para/CC fijados en encolado manual o reenvío; ignorado en `en_prueba`. */
  destinatariosOverride: jsonb('destinatarios_override').$type<{ para: string[]; cc: string[] }>(),
  /** Trámites adicionales en un envío agrupado (incluye el `tramite_id` de la fila). */
  tramitesAgrupados: uuid('tramites_agrupados').array(),
  intentos: smallint('intentos').notNull().default(0),
  proximoIntentoEn: timestamp('proximo_intento_en', { withTimezone: true }).notNull().defaultNow(),
  ultimoIntentoEn: timestamp('ultimo_intento_en', { withTimezone: true }),
  ultimoResultado: varchar('ultimo_resultado', { length: 40 }),
  version: integer('version').notNull().default(1),
  tomadoPor: varchar('tomado_por', { length: 100 }),
  tomadoEn: timestamp('tomado_en', { withTimezone: true }),
  solicitadoPorId: integer('solicitado_por_id').references(() => users.id, { onDelete: 'set null' }),
  reconocidoEn: timestamp('reconocido_en', { withTimezone: true }),
  reconocidoPorId: integer('reconocido_por_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  pendienteConfigUq: uniqueIndex('uq_flito_envio_soportes_outbox_pendiente_config')
    .on(t.tramiteId, t.configId).where(sql`${t.estado} = 'pendiente' AND ${t.configId} IS NOT NULL`),
  pendienteManualUq: uniqueIndex('uq_flito_envio_soportes_outbox_pendiente_manual')
    .on(t.tramiteId, t.companiaId).where(sql`${t.estado} = 'pendiente' AND ${t.configId} IS NULL`),
  colaIdx: index('idx_flito_envio_soportes_outbox_cola')
    .on(t.proximoIntentoEn).where(sql`${t.estado} = 'pendiente'`),
  avisosIdx: index('idx_flito_envio_soportes_outbox_avisos')
    .on(t.companiaId, t.updatedAt).where(sql`${t.estado} IN ('error','omitido') AND ${t.reconocidoEn} IS NULL`),
  estadoCk: check('ck_flito_envio_soportes_outbox_estado', sql`${t.estado} IN ('pendiente','enviado','error','omitido')`),
  origenCk: check('ck_flito_envio_soportes_outbox_origen', sql`${t.origenCola} IN ('automatico','manual','reenvio')`),
  intentosCk: check('ck_flito_envio_soportes_outbox_intentos', sql`${t.intentos} BETWEEN 0 AND 5`),
  reconocidoCk: check('ck_flito_envio_soportes_outbox_reconocido',
    sql`${t.reconocidoEn} IS NULL OR ${t.estado} IN ('error','omitido')`),
  // Espejo de 0380: tipos opcionales del envío manual (NULL = automático usa la config).
  tiposManualCk: check('ck_flito_envio_soportes_outbox_tipos_manual', sql`${t.tiposSoporte} IS NULL
    OR (cardinality(${t.tiposSoporte}) BETWEEN 1 AND 3
      AND ${t.tiposSoporte} <@ ARRAY['soat','impuesto','derecho_transito']::text[])`),
}));

/** Acta append-only (disparadores `trg_flito_envio_soportes_reg_*`): la única mutación es purgar destinatarios. */
export const flitoEnvioSoportesRegistro = pgTable('flito_envio_soportes_registro', {
  id: uuid('id').primaryKey().defaultRandom(),
  // RESTRICT: un CASCADE chocaría con el disparador BEFORE DELETE y el borrado del trámite fallaría a medias.
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'restrict' }),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  configId: uuid('config_id').references(() => flitoEnvioSoportesConfig.id, { onDelete: 'restrict' }),
  outboxId: uuid('outbox_id'),
  origen: varchar('origen', { length: 12 }).notNull().$type<'automatico' | 'manual' | 'probar' | 'reenvio'>(),
  modo: varchar('modo', { length: 8 }).notNull().$type<'real' | 'prueba'>(),
  resultado: varchar('resultado', { length: 10 }).notNull().$type<'enviado' | 'error' | 'omitido'>(),
  destinatarios: jsonb('destinatarios').$type<DestinatarioEnvioSoportes[]>().notNull().default([]),
  destinatariosPurgadosEn: timestamp('destinatarios_purgados_en', { withTimezone: true }),
  soportes: jsonb('soportes').$type<SoporteEnviadoEnvioSoportes[]>().notNull().default([]),
  firmaSoportes: char('firma_soportes', { length: 64 }),
  tamanoTotalBytes: bigint('tamano_total_bytes', { mode: 'number' }).notNull().default(0),
  messageId: varchar('message_id', { length: 200 }),
  codigo: varchar('codigo', { length: 40 }),
  motivo: text('motivo'),
  solicitadoPor: integer('solicitado_por').references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  tramiteIdx: index('idx_flito_envio_soportes_reg_tramite').on(t.tramiteId, t.createdAt),
  /** Manual / legado: por compañía. Automático multi-programación usa `idempotenciaConfigIdx`. */
  idempotenciaIdx: index('idx_flito_envio_soportes_reg_idempotencia')
    .on(t.tramiteId, t.companiaId, t.firmaSoportes).where(sql`${t.resultado} = 'enviado'`),
  idempotenciaConfigIdx: index('idx_flito_envio_soportes_reg_idempotencia_config')
    .on(t.tramiteId, t.configId, t.firmaSoportes)
    .where(sql`${t.resultado} = 'enviado' AND ${t.modo} = 'real' AND ${t.configId} IS NOT NULL`),
  origenCk: check('ck_flito_envio_soportes_reg_origen', sql`${t.origen} IN ('automatico','manual','probar','reenvio')`),
  modoCk: check('ck_flito_envio_soportes_reg_modo', sql`${t.modo} IN ('real','prueba')`),
  resultadoCk: check('ck_flito_envio_soportes_reg_resultado', sql`${t.resultado} IN ('enviado','error','omitido')`),
  enviadoCk: check('ck_flito_envio_soportes_reg_enviado', sql`${t.resultado} <> 'enviado' OR ${t.firmaSoportes} IS NOT NULL`),
  purgaCk: check('ck_flito_envio_soportes_reg_purga',
    sql`${t.destinatariosPurgadosEn} IS NULL OR ${t.destinatarios} = '[]'::jsonb`),
}));

/** Ajustes globales del motor (migración 0371): singleton `id = 1`. Sin fila vale ENVIO_SOPORTES_CRON y no hay remitente. */
export const flitoEnvioSoportesAjustes = pgTable('flito_envio_soportes_ajustes', {
  id: smallint('id').primaryKey(),
  habilitado: boolean('habilitado').notNull(),
  remitente: varchar('remitente', { length: 254 }),
  actualizadoPor: integer('actualizado_por').references(() => users.id),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [check('ck_flito_envio_soportes_ajustes_singleton', sql`${t.id} = 1`)]);
