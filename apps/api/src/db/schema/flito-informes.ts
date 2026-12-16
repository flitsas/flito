// Épica #14911 (ADR-0061, PR b) — Informes a clientes con modelos configurables. Migración 0352 (a mano, idempotente).
// Diseño: docs/diseno/epica-14911-clientes-360-informes.md §3.2–§3.3 y §3.8.
//
// · `flito_informe_modelos`: catálogo de modelos; nombre único sin distinguir mayúsculas entre los no eliminados;
//   secciones e indicadores dentro del catálogo cerrado de `@operaciones/shared-types` (CHECK `<@ ARRAY[…]`, molde
//   `ck_flito_envio_soportes_config_horas`). Borrado lógico, nunca físico.
// · `flito_informe_programaciones`: nace aquí, se cablea en (c). Frecuencia + día (1–28, NULL si diaria) + hora Bogotá.
// · `flito_informes`: cada informe generado. Manda `modelo_snapshot` (no el modelo vivo). `datos` = SOLO agregados (sin
//   gestores ni PII). Índice único del corte programado = idempotencia del cron de (c).
// · `flito_informe_outbox`: cola de envío de (c) con el patrón `SKIP LOCKED` de envío de soportes; `error_codigo` sin
//   el mensaje crudo de SMTP.
// · (c1) Migración 0356 (§4.5): `vigente_desde` en programaciones (D-c12), único parcial del envío pendiente por informe,
//   único parcial cliente + modelo + frecuencia de las programaciones vivas (D-c6) y CHECK de destinatarios del outbox
//   relajado para la retención de 12 meses (D-c11).
// Todas las FKs `ON DELETE RESTRICT`: nada en cascada. Dominio propio: nada va a las tablas de envío de soportes.
//
// Las listas de los CHECK duplican `SECCIONES_INFORME`, `INDICADORES_INFORME`, `ESTADOS_INFORME`… a propósito: la BD
// no importa TypeScript. Cambiar el catálogo exige migración nueva (y el test de forma lo compara).
import {
  pgTable, uuid, varchar, timestamp, integer, smallint, text, date, char, boolean, jsonb, index, uniqueIndex, check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type {
  CuerpoModeloInforme, DatosInforme, EstadoInforme, FrecuenciaInforme, IndicadorInforme, OrigenHallazgosInforme,
  OrigenInforme, SeccionInforme,
} from '@operaciones/shared-types';
import { clients, users } from './nucleo.js';

export const flitoInformeModelos = pgTable('flito_informe_modelos', {
  id: uuid('id').primaryKey().defaultRandom(),
  nombre: varchar('nombre', { length: 120 }).notNull(),
  secciones: text('secciones').array().notNull().$type<SeccionInforme[]>(),
  indicadores: text('indicadores').array().notNull().default(sql`'{}'::text[]`).$type<IndicadorInforme[]>(),
  requiereRevision: boolean('requiere_revision').notNull().default(false),
  permiteProgramacion: boolean('permite_programacion').notNull().default(false),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  eliminadoPorId: integer('eliminado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  eliminadoEn: timestamp('eliminado_en', { withTimezone: true }),
}, (t) => ({
  nombreUq: uniqueIndex('uq_flito_informe_modelos_nombre').on(sql`lower(${t.nombre})`).where(sql`${t.eliminadoEn} IS NULL`),
  nombreCk: check('ck_flito_informe_modelos_nombre', sql`btrim(${t.nombre}) <> ''`),
  seccionesCk: check('ck_flito_informe_modelos_secciones', sql`cardinality(${t.secciones}) >= 1
    AND ${t.secciones} <@ ARRAY['portada','kpis','vision_general','ans_equipo','por_ot','tipos_tramite','causales_rechazo','identidad_flit','hallazgos','notas_metodologicas']::text[]`),
  indicadoresCk: check('ck_flito_informe_modelos_indicadores', sql`${t.indicadores} <@ ARRAY['creados','aprobados','tasa_aprobacion','tiempo_aprobacion','en_curso','radicados','pct_rechazo','dias_respuesta']::text[]`),
}));

export const flitoInformeProgramaciones = pgTable('flito_informe_programaciones', {
  id: uuid('id').primaryKey().defaultRandom(),
  modeloId: uuid('modelo_id').notNull().references(() => flitoInformeModelos.id, { onDelete: 'restrict' }),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  frecuencia: varchar('frecuencia', { length: 12 }).notNull().$type<FrecuenciaInforme>(),
  diaDelMes: smallint('dia_del_mes'),
  hora: smallint('hora').notNull(),
  activa: boolean('activa').notNull().default(true),
  ultimoCorteEn: timestamp('ultimo_corte_en', { withTimezone: true }),
  ultimoResultado: varchar('ultimo_resultado', { length: 40 }),
  para: text('para').array().notNull().default(sql`'{}'::text[]`),
  cc: text('cc').array().notNull().default(sql`'{}'::text[]`),
  asuntoPlantilla: varchar('asunto_plantilla', { length: 200 }),
  cuerpoPlantilla: text('cuerpo_plantilla'),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
  eliminadoPorId: integer('eliminado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  eliminadoEn: timestamp('eliminado_en', { withTimezone: true }),
  /** (0356, D-c12) Desde cuándo cuentan los disparos: no retroactiva; se reinicia al cambiar el horario o reactivarla. */
  vigenteDesde: timestamp('vigente_desde', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  companiaIdx: index('idx_flito_informe_programaciones_compania').on(t.companiaId).where(sql`${t.eliminadoEn} IS NULL`),
  frecuenciaCk: check('ck_flito_informe_programaciones_frecuencia',
    sql`${t.frecuencia} IN ('diaria','mensual','trimestral','semestral','anual')`),
  diaCk: check('ck_flito_informe_programaciones_dia', sql`(${t.frecuencia} = 'diaria' AND ${t.diaDelMes} IS NULL)
    OR (${t.frecuencia} <> 'diaria' AND ${t.diaDelMes} IS NOT NULL AND ${t.diaDelMes} BETWEEN 1 AND 28)`),
  horaCk: check('ck_flito_informe_programaciones_hora', sql`${t.hora} BETWEEN 0 AND 23`),
  destinatariosCk: check('ck_flito_informe_programaciones_destinatarios',
    sql`cardinality(${t.para}) <= 10 AND cardinality(${t.cc}) <= 10`),
  /** (0356, D-c6) 409 `PROGRAMACION_DUPLICADA`. */
  unicaUq: uniqueIndex('uq_flito_informe_programaciones_unica')
    .on(t.companiaId, t.modeloId, t.frecuencia).where(sql`${t.eliminadoEn} IS NULL`),
}));

export const flitoInformes = pgTable('flito_informes', {
  id: uuid('id').primaryKey().defaultRandom(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  /** NULL solo si alguna vez se desvincula; el borrado del modelo es lógico, así que normalmente sigue apuntando. */
  modeloId: uuid('modelo_id').references(() => flitoInformeModelos.id, { onDelete: 'restrict' }),
  /** Manda la instantánea: editar o eliminar el modelo no cambia un informe ya generado. */
  modeloSnapshot: jsonb('modelo_snapshot').notNull().$type<CuerpoModeloInforme>(),
  periodoDesde: date('periodo_desde').notNull(),
  periodoHasta: date('periodo_hasta').notNull(),
  origen: varchar('origen', { length: 12 }).notNull().default('manual').$type<OrigenInforme>(),
  programacionId: uuid('programacion_id').references(() => flitoInformeProgramaciones.id, { onDelete: 'restrict' }),
  estado: varchar('estado', { length: 12 }).notNull().$type<EstadoInforme>(),
  /** SOLO agregados (sin gestores ni PII): `DatosInforme`. */
  datos: jsonb('datos').notNull().$type<DatosInforme>(),
  hallazgos: text('hallazgos').notNull().default(''),
  hallazgosOrigen: varchar('hallazgos_origen', { length: 8 }).notNull().default('sin_ia').$type<OrigenHallazgosInforme>(),
  version: integer('version').notNull().default(1),
  pdfStorageKey: varchar('pdf_storage_key', { length: 512 }),
  pdfSha256: char('pdf_sha256', { length: 64 }),
  /** Destinatarios del último envío (PII, se leen con registro en (c)). */
  ultimoPara: text('ultimo_para').array().notNull().default(sql`'{}'::text[]`),
  ultimoCc: text('ultimo_cc').array().notNull().default(sql`'{}'::text[]`),
  /** NULL = programado. */
  generadoPorId: integer('generado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  generadoEn: timestamp('generado_en', { withTimezone: true }).notNull().defaultNow(),
  confirmadoPorId: integer('confirmado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  confirmadoEn: timestamp('confirmado_en', { withTimezone: true }),
  enviadoEn: timestamp('enviado_en', { withTimezone: true }),
  /** Quién lo tocó por última vez (generar, editar hallazgos, confirmar); NULL = el cron. Lo devuelve el 409 (N5). */
  actualizadoPorId: integer('actualizado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  corteUq: uniqueIndex('uq_flito_informes_corte_programado')
    .on(t.programacionId, t.periodoDesde, t.periodoHasta).where(sql`${t.origen} = 'programado'`),
  companiaIdx: index('idx_flito_informes_compania_generado').on(t.companiaId, t.generadoEn.desc()),
  estadoIdx: index('idx_flito_informes_estado_generado').on(t.estado, t.generadoEn.desc()),
  modeloIdx: index('idx_flito_informes_modelo_generado').on(t.modeloId, t.generadoEn.desc()),
  estadoCk: check('ck_flito_informes_estado', sql`${t.estado} IN ('generado','por_revisar','enviado','error_envio')`),
  origenCk: check('ck_flito_informes_origen', sql`${t.origen} IN ('manual','programado')`),
  hallazgosOrigenCk: check('ck_flito_informes_hallazgos_origen', sql`${t.hallazgosOrigen} IN ('ia','editado','sin_ia')`),
  hallazgosLargoCk: check('ck_flito_informes_hallazgos_largo', sql`char_length(${t.hallazgos}) <= 4000`),
  versionCk: check('ck_flito_informes_version', sql`${t.version} >= 1`),
  periodoCk: check('ck_flito_informes_periodo', sql`${t.periodoHasta} >= ${t.periodoDesde}`),
  programadoCk: check('ck_flito_informes_programado', sql`(${t.origen} = 'programado') = (${t.programacionId} IS NOT NULL)`),
  generadorCk: check('ck_flito_informes_generador', sql`${t.generadoPorId} IS NOT NULL OR ${t.origen} = 'programado'`),
  pdfCk: check('ck_flito_informes_pdf', sql`(${t.pdfStorageKey} IS NULL) = (${t.pdfSha256} IS NULL)
    AND (${t.pdfSha256} IS NULL OR ${t.pdfSha256} ~ '^[0-9a-f]{64}$')`),
  confirmadoCk: check('ck_flito_informes_confirmado', sql`(${t.confirmadoEn} IS NULL) = (${t.confirmadoPorId} IS NULL)`),
}));

export const flitoInformeOutbox = pgTable('flito_informe_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  informeId: uuid('informe_id').notNull().references(() => flitoInformes.id, { onDelete: 'restrict' }),
  informeVersion: integer('informe_version').notNull(),
  para: text('para').array().notNull(),
  cc: text('cc').array().notNull().default(sql`'{}'::text[]`),
  asunto: varchar('asunto', { length: 200 }).notNull(),
  cuerpo: text('cuerpo').notNull(),
  estado: varchar('estado', { length: 12 }).notNull().default('pendiente').$type<'pendiente' | 'enviado' | 'error'>(),
  intentos: smallint('intentos').notNull().default(0),
  proximoIntentoEn: timestamp('proximo_intento_en', { withTimezone: true }).notNull().defaultNow(),
  /** Código propio (p. ej. `SMTP_RECHAZO`), nunca el mensaje crudo del servidor SMTP. */
  errorCodigo: varchar('error_codigo', { length: 60 }),
  /** NULL = lo encoló el cron. */
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  enviadoEn: timestamp('enviado_en', { withTimezone: true }),
}, (t) => ({
  colaIdx: index('idx_flito_informe_outbox_cola').on(t.estado, t.proximoIntentoEn),
  informeIdx: index('idx_flito_informe_outbox_informe').on(t.informeId),
  /** (0356) A lo sumo un envío pendiente por informe (cinturón del `FOR UPDATE` de `enviarInforme`). */
  pendienteUq: uniqueIndex('uq_flito_informe_outbox_pendiente').on(t.informeId).where(sql`${t.estado} = 'pendiente'`),
  estadoCk: check('ck_flito_informe_outbox_estado', sql`${t.estado} IN ('pendiente','enviado','error')`),
  intentosCk: check('ck_flito_informe_outbox_intentos', sql`${t.intentos} BETWEEN 0 AND 5`),
  versionCk: check('ck_flito_informe_outbox_version', sql`${t.informeVersion} >= 1`),
  // (0356, D-c11) Una fila pendiente lleva 1..10 en `para`; una terminal puede quedar vacía tras la retención de 12 meses.
  destinatariosCk: check('ck_flito_informe_outbox_destinatarios',
    sql`((${t.estado} = 'pendiente' AND cardinality(${t.para}) BETWEEN 1 AND 10)
      OR (${t.estado} <> 'pendiente' AND cardinality(${t.para}) <= 10)) AND cardinality(${t.cc}) <= 10`),
  enviadoCk: check('ck_flito_informe_outbox_enviado', sql`(${t.estado} = 'enviado') = (${t.enviadoEn} IS NOT NULL)`),
}));
