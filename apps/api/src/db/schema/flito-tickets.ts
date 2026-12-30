// Tickets de soporte (Épica #15202, ADR-0069; migración 0397). Diseño: docs/diseno/epica-15202-soporte-tickets.md §4.
// «Soporte» ya significa «documento» en este repo (`flito-soportes-cambio`, `flito_soportes`): por eso `ticket`.
//
// `varchar` + CHECK y no `pgEnum`, como `flito-avisos.ts`. Lo que protege la base con triggers está en la 0397:
//   · `flitoTicketEventos` es de solo inserción y sus valores son códigos o ids, nunca nombres ni texto libre.
//   · `flitoTicketTextos` solo admite vaciar `cuerpo` al anonimizar.
//   · `flitoTickets` no se borra; número, origen, canal, credencial y fecha no cambian, y lo que escribió quien reporta
//     solo puede pasar a NULL al anonimizar.
// En `flitoTicketEventos` y `flitoTicketTextos` SOLO escribe `modules/flito-tickets/flito-tickets.bitacora.ts`.
//
// Enlaces, correos y ajustes están en `flito-tickets-correos.ts` (0400). Preguntas, incidentes y ANS por compañía llegan en el PR 6.
import {
  bigserial, boolean, char, check, foreignKey, index, integer, pgTable, primaryKey, smallint, text, timestamp, unique,
  uniqueIndex, uuid, varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type {
  TicketActorTipo, TicketCanal, TicketEstado, TicketEventoTipo, TicketModuloEstado, TicketMotivoEspera,
  TicketReferenciaTipo, TicketVisibilidad,
} from '@operaciones/shared-types';
import { clients, users } from './nucleo.js';

const instante = (nombre: string) => timestamp(nombre, { withTimezone: true });

// ── Catálogos y acceso ───────────────────────────────────────────────────────────────────────────────────────────────
export const flitoTicketSistemas = pgTable('flito_ticket_sistemas', {
  id: uuid('id').primaryKey().defaultRandom(),
  codigo: varchar('codigo', { length: 40 }).notNull().unique('uq_flito_ticket_sistemas_codigo'),
  nombre: varchar('nombre', { length: 80 }).notNull(),
  /** Mía y Mateo (PR 8): reportan fallas de otros sistemas, los de `flitoTicketSistemaDestinos`. */
  esCanal: boolean('es_canal').notNull().default(false),
  activo: boolean('activo').notNull().default(true),
  limitePorMinuto: smallint('limite_por_minuto').notNull().default(120),
}, (t) => ({
  codigoChk: check('ck_flito_ticket_sistemas_codigo', sql`${t.codigo} ~ '^[a-z0-9][a-z0-9-]*$'`),
  limiteChk: check('ck_flito_ticket_sistemas_limite', sql`${t.limitePorMinuto} > 0`),
}));

/** Sobre qué sistemas puede reportar un canal. */
export const flitoTicketSistemaDestinos = pgTable('flito_ticket_sistema_destinos', {
  canalId: uuid('canal_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
}, (t) => ({
  pk: primaryKey({ columns: [t.canalId, t.sistemaId] }),
  porSistema: index('idx_flito_ticket_destinos_sistema').on(t.sistemaId),
  distintosChk: check('ck_flito_ticket_destinos_distintos', sql`${t.canalId} <> ${t.sistemaId}`),
}));

/** Solo el hash del secreto. La emisión, la rotación y el middleware llegan en el PR 2. */
export const flitoTicketCredenciales = pgTable('flito_ticket_credenciales', {
  id: uuid('id').primaryKey().defaultRandom(),
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  etiqueta: varchar('etiqueta', { length: 80 }).notNull(),
  /** Últimos 4 caracteres, para reconocerla. */
  pista: varchar('pista', { length: 12 }).notNull(),
  /** SHA-256 en hex. */
  secretoHash: char('secreto_hash', { length: 64 }).notNull().unique('uq_flito_ticket_credenciales_hash'),
  alcances: text('alcances').array().notNull(),
  venceEn: instante('vence_en').notNull(),
  revocadaEn: instante('revocada_en'),
  revocadaPorId: integer('revocada_por_id').references(() => users.id, { onDelete: 'restrict' }),
  ultimoUsoEn: instante('ultimo_uso_en'),
  creadaPorId: integer('creada_por_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  creadaEn: instante('creada_en').notNull().defaultNow(),
}, (t) => ({
  porSistema: unique('uq_flito_ticket_credenciales_sistema').on(t.id, t.sistemaId),
  vigentes: index('idx_flito_ticket_credenciales_vigentes').on(t.sistemaId).where(sql`${t.revocadaEn} IS NULL`),
  hashChk: check('ck_flito_ticket_credenciales_hash', sql`${t.secretoHash} ~ '^[0-9a-f]{64}$'`),
  alcancesChk: check('ck_flito_ticket_credenciales_alcances', sql`cardinality(${t.alcances}) > 0
    AND ${t.alcances} <@ ARRAY['tickets:crear','tickets:consultar','adjuntos:subir']::text[]`),
  revocadaChk: check('ck_flito_ticket_credenciales_revocada', sql`(${t.revocadaEn} IS NULL) = (${t.revocadaPorId} IS NULL)`),
}));

/** Módulos (`padreId` NULL) y submódulos. Se registran solos como `por_revisar` (§8.2). */
export const flitoTicketModulos = pgTable('flito_ticket_modulos', {
  id: uuid('id').primaryKey().defaultRandom(),
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  padreId: uuid('padre_id'),
  /** Como llegó la primera vez; se puede corregir. */
  nombre: varchar('nombre', { length: 80 }).notNull(),
  /** `nombre` plegado (`flito-tickets.modulos.ts`): no cambia al corregir el nombre. */
  clave: varchar('clave', { length: 80 }).notNull(),
  estado: varchar('estado', { length: 12 }).notNull().default('por_revisar').$type<TicketModuloEstado>(),
  /** Alias: el próximo ticket con esta clave cae en el destino. Nunca apunta a otro alias. */
  fusionadoEnId: uuid('fusionado_en_id'),
}, (t) => ({
  porSistema: unique('uq_flito_ticket_modulos_sistema').on(t.id, t.sistemaId),
  padreFk: foreignKey({ name: 'fk_flito_ticket_modulos_padre', columns: [t.padreId, t.sistemaId], foreignColumns: [t.id, t.sistemaId] })
    .onDelete('restrict'),
  fusionFk: foreignKey({ name: 'fk_flito_ticket_modulos_fusion', columns: [t.fusionadoEnId, t.sistemaId], foreignColumns: [t.id, t.sistemaId] })
    .onDelete('restrict'),
  raizUnica: uniqueIndex('uq_flito_ticket_modulos_raiz').on(t.sistemaId, t.clave).where(sql`${t.padreId} IS NULL`),
  hijoUnico: uniqueIndex('uq_flito_ticket_modulos_hijo').on(t.padreId, t.clave).where(sql`${t.padreId} IS NOT NULL`),
  porFusion: index('idx_flito_ticket_modulos_fusion').on(t.fusionadoEnId).where(sql`${t.fusionadoEnId} IS NOT NULL`),
  estadoChk: check('ck_flito_ticket_modulos_estado', sql`${t.estado} IN ('por_revisar','aprobado','oculto')`),
  claveChk: check('ck_flito_ticket_modulos_clave', sql`${t.clave} <> ''`),
  noPropioChk: check('ck_flito_ticket_modulos_no_propio',
    sql`${t.padreId} IS DISTINCT FROM ${t.id} AND ${t.fusionadoEnId} IS DISTINCT FROM ${t.id}`),
}));

export const flitoTicketTipos = pgTable('flito_ticket_tipos', {
  id: uuid('id').primaryKey().defaultRandom(),
  codigo: varchar('codigo', { length: 40 }).notNull().unique('uq_flito_ticket_tipos_codigo'),
  nombre: varchar('nombre', { length: 80 }).notNull(),
  orden: smallint('orden').notNull().default(0),
  activo: boolean('activo').notNull().default(true),
}, (t) => ({ codigoChk: check('ck_flito_ticket_tipos_codigo', sql`${t.codigo} ~ '^[a-z0-9][a-z0-9_]*$'`) }));

export const flitoTicketAreas = pgTable('flito_ticket_areas', {
  id: uuid('id').primaryKey().defaultRandom(),
  codigo: varchar('codigo', { length: 40 }).notNull().unique('uq_flito_ticket_areas_codigo'),
  nombre: varchar('nombre', { length: 80 }).notNull(),
  orden: smallint('orden').notNull().default(0),
  activo: boolean('activo').notNull().default(true),
}, (t) => ({ codigoChk: check('ck_flito_ticket_areas_codigo', sql`${t.codigo} ~ '^[a-z0-9][a-z0-9_]*$'`) }));

export const flitoTicketPrioridades = pgTable('flito_ticket_prioridades', {
  codigo: varchar('codigo', { length: 20 }).primaryKey(),
  nombre: varchar('nombre', { length: 80 }).notNull(),
  orden: smallint('orden').notNull().default(0),
  /** Horas hábiles. El reloj del ANS llega en el PR 6. */
  horasAns: smallint('horas_ans').notNull(),
  porDefecto: boolean('por_defecto').notNull().default(false),
  activa: boolean('activa').notNull().default(true),
}, (t) => ({
  unaPorDefecto: uniqueIndex('uq_flito_ticket_prioridades_defecto').on(t.porDefecto).where(sql`${t.porDefecto}`),
  codigoChk: check('ck_flito_ticket_prioridades_codigo', sql`${t.codigo} ~ '^[a-z0-9][a-z0-9_]*$'`),
  horasChk: check('ck_flito_ticket_prioridades_horas', sql`${t.horasAns} > 0`),
  defectoChk: check('ck_flito_ticket_prioridades_defecto', sql`${t.activa} OR NOT ${t.porDefecto}`),
}));

/** Gana la regla de sistema y módulo; luego la del sistema (`moduloId` NULL). Solo se aplica al crear. */
export const flitoTicketReglasArea = pgTable('flito_ticket_reglas_area', {
  id: uuid('id').primaryKey().defaultRandom(),
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  moduloId: uuid('modulo_id'),
  areaId: uuid('area_id').notNull().references(() => flitoTicketAreas.id, { onDelete: 'restrict' }),
}, (t) => ({
  moduloFk: foreignKey({ name: 'fk_flito_ticket_reglas_modulo', columns: [t.moduloId, t.sistemaId],
    foreignColumns: [flitoTicketModulos.id, flitoTicketModulos.sistemaId] }).onDelete('restrict'),
  porModulo: uniqueIndex('uq_flito_ticket_reglas_area_modulo').on(t.sistemaId, t.moduloId).where(sql`${t.moduloId} IS NOT NULL`),
  porSistema: uniqueIndex('uq_flito_ticket_reglas_area_sistema').on(t.sistemaId).where(sql`${t.moduloId} IS NULL`),
  porArea: index('idx_flito_ticket_reglas_area_area').on(t.areaId),
}));

// ── Directorio ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Una fila por persona, con cuenta o sin ella. Con cuenta, nombre y correo se leen de `users`. */
export const flitoTicketAsignables = pgTable('flito_ticket_asignables', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** NULL solo si se anonimizó. */
  nombre: varchar('nombre', { length: 120 }),
  /** Obligatorio sin cuenta. */
  correo: varchar('correo', { length: 254 }),
  sector: varchar('sector', { length: 80 }),
  usuarioId: integer('usuario_id').references(() => users.id, { onDelete: 'restrict' }),
  vinculadoEn: instante('vinculado_en'),
  vinculadoPorId: integer('vinculado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  activo: boolean('activo').notNull().default(true),
  anonimizadoEn: instante('anonimizado_en'),
}, (t) => ({
  correoUnico: uniqueIndex('uq_flito_ticket_asignables_correo').on(sql`lower(${t.correo})`).where(sql`${t.correo} IS NOT NULL`),
  usuarioUnico: uniqueIndex('uq_flito_ticket_asignables_usuario').on(t.usuarioId).where(sql`${t.usuarioId} IS NOT NULL`),
  datosChk: check('ck_flito_ticket_asignables_datos', sql`${t.anonimizadoEn} IS NOT NULL
    OR (${t.nombre} IS NOT NULL AND (${t.usuarioId} IS NOT NULL OR ${t.correo} IS NOT NULL))`),
  vinculoChk: check('ck_flito_ticket_asignables_vinculo', sql`(${t.usuarioId} IS NULL) = (${t.vinculadoEn} IS NULL)
    AND (${t.usuarioId} IS NULL) = (${t.vinculadoPorId} IS NULL)`),
}));

// ── Ticket ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export const flitoTickets = pgTable('flito_tickets', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Consecutivo desde 100001 (secuencia de la 0397): no se confunde con ids de Azure ni de PR. */
  numero: integer('numero').notNull().default(sql`nextval('flito_ticket_numero_seq')`).unique('uq_flito_tickets_numero'),
  /** Por dónde entró: el sistema de la credencial, o FLITO en `flito` y `consola`. */
  origenId: uuid('origen_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  /** El sistema con la falla. */
  sistemaId: uuid('sistema_id').notNull().references(() => flitoTicketSistemas.id, { onDelete: 'restrict' }),
  canal: varchar('canal', { length: 10 }).notNull().$type<TicketCanal>(),
  credencialId: uuid('credencial_id'),
  creadoPorId: integer('creado_por_id').references(() => users.id, { onDelete: 'restrict' }),
  claveIdempotencia: varchar('clave_idempotencia', { length: 120 }).notNull(),
  /** SHA-256 de la solicitud canónica: misma clave con otro cuerpo es 409. NULL al anonimizar. */
  huellaSolicitud: char('huella_solicitud', { length: 64 }),
  titulo: varchar('titulo', { length: 160 }),
  detalle: text('detalle'),
  reportanteNombre: varchar('reportante_nombre', { length: 120 }),
  reportanteCorreo: varchar('reportante_correo', { length: 254 }),
  reportanteTelefono: varchar('reportante_telefono', { length: 20 }),
  companiaId: integer('compania_id').references(() => clients.id, { onDelete: 'restrict' }),
  moduloId: uuid('modulo_id'),
  submoduloId: uuid('submodulo_id'),
  /** Tal cual llegó, aunque no se haya podido registrar (tope de módulos). */
  moduloRecibido: varchar('modulo_recibido', { length: 80 }),
  submoduloRecibido: varchar('submodulo_recibido', { length: 80 }),
  tipoId: uuid('tipo_id').references(() => flitoTicketTipos.id, { onDelete: 'restrict' }),
  areaId: uuid('area_id').references(() => flitoTicketAreas.id, { onDelete: 'restrict' }),
  prioridad: varchar('prioridad', { length: 20 }).notNull().references(() => flitoTicketPrioridades.codigo, { onDelete: 'restrict' }),
  estado: varchar('estado', { length: 12 }).notNull().default('nuevo').$type<TicketEstado>(),
  motivoEspera: varchar('motivo_espera', { length: 12 }).$type<TicketMotivoEspera>(),
  asignableId: uuid('asignable_id').references(() => flitoTicketAsignables.id, { onDelete: 'restrict' }),
  /** Concurrencia optimista: toda mutación (menos la nota interna) la envía y la sube. */
  version: integer('version').notNull().default(1),
  /** Sube al reabrir. */
  ciclo: smallint('ciclo').notNull().default(1),
  agrupacionAuto: boolean('agrupacion_auto').notNull().default(true),
  resueltoEn: instante('resuelto_en'),
  anonimizadoEn: instante('anonimizado_en'),
  creadoEn: instante('creado_en').notNull().defaultNow(),
  actualizadoEn: instante('actualizado_en').notNull().defaultNow(),
}, (t) => ({
  idempotencia: unique('uq_flito_tickets_idempotencia').on(t.origenId, t.claveIdempotencia),
  credencialFk: foreignKey({ name: 'fk_flito_tickets_credencial', columns: [t.credencialId, t.origenId],
    foreignColumns: [flitoTicketCredenciales.id, flitoTicketCredenciales.sistemaId] }).onDelete('restrict'),
  moduloFk: foreignKey({ name: 'fk_flito_tickets_modulo', columns: [t.moduloId, t.sistemaId],
    foreignColumns: [flitoTicketModulos.id, flitoTicketModulos.sistemaId] }).onDelete('restrict'),
  submoduloFk: foreignKey({ name: 'fk_flito_tickets_submodulo', columns: [t.submoduloId, t.sistemaId],
    foreignColumns: [flitoTicketModulos.id, flitoTicketModulos.sistemaId] }).onDelete('restrict'),
  porEstado: index('idx_flito_tickets_estado').on(t.estado, t.creadoEn),
  porAsignable: index('idx_flito_tickets_asignable').on(t.asignableId, t.estado),
  agrupacion: index('idx_flito_tickets_agrupacion').on(t.sistemaId, t.moduloId, t.tipoId, t.creadoEn)
    .where(sql`${t.estado} <> 'resuelto'`),
  porReportante: index('idx_flito_tickets_reportante').on(sql`lower(${t.reportanteCorreo})`),
  porModulo: index('idx_flito_tickets_modulo').on(t.moduloId).where(sql`${t.moduloId} IS NOT NULL`),
  porSubmodulo: index('idx_flito_tickets_submodulo').on(t.submoduloId).where(sql`${t.submoduloId} IS NOT NULL`),
  porCompania: index('idx_flito_tickets_compania').on(t.companiaId).where(sql`${t.companiaId} IS NOT NULL`),
  canalChk: check('ck_flito_tickets_canal', sql`${t.canal} IN ('api','flito','consola')`),
  credencialChk: check('ck_flito_tickets_credencial', sql`(${t.canal} = 'api') = (${t.credencialId} IS NOT NULL)`),
  creadorChk: check('ck_flito_tickets_creador', sql`${t.canal} = 'api' OR ${t.creadoPorId} IS NOT NULL`),
  estadoChk: check('ck_flito_tickets_estado', sql`${t.estado} IN ('nuevo','en_gestion','en_espera','resuelto')`),
  resueltoChk: check('ck_flito_tickets_resuelto', sql`(${t.estado} = 'resuelto') = (${t.resueltoEn} IS NOT NULL)`),
  esperaChk: check('ck_flito_tickets_espera', sql`(${t.estado} = 'en_espera') = (${t.motivoEspera} IS NOT NULL)`),
  motivoChk: check('ck_flito_tickets_motivo',
    sql`${t.motivoEspera} IS NULL OR ${t.motivoEspera} IN ('cliente','tercero','tecnologia','otro')`),
  submoduloChk: check('ck_flito_tickets_submodulo', sql`${t.submoduloId} IS NULL OR ${t.moduloId} IS NOT NULL`),
  datosChk: check('ck_flito_tickets_datos', sql`${t.anonimizadoEn} IS NOT NULL OR (${t.titulo} IS NOT NULL
    AND ${t.detalle} IS NOT NULL AND ${t.reportanteNombre} IS NOT NULL AND ${t.reportanteCorreo} IS NOT NULL)`),
  versionChk: check('ck_flito_tickets_version', sql`${t.version} > 0 AND ${t.ciclo} > 0`),
}));

/** El texto libre de la bitácora, aparte del evento. SOLO escribe `flito-tickets.bitacora.ts`. */
export const flitoTicketTextos = pgTable('flito_ticket_textos', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  /** Texto plano; NULL = anonimizado. */
  cuerpo: text('cuerpo'),
  creadoEn: instante('creado_en').notNull().defaultNow(),
  anonimizadoEn: instante('anonimizado_en'),
}, (t) => ({
  porTicketUnico: unique('uq_flito_ticket_textos_ticket').on(t.id, t.ticketId),
  porTicket: index('idx_flito_ticket_textos_ticket').on(t.ticketId),
  cuerpoChk: check('ck_flito_ticket_textos_cuerpo', sql`(${t.cuerpo} IS NULL) = (${t.anonimizadoEn} IS NOT NULL)`),
}));

/** La bitácora. Solo inserción (trigger). SOLO escribe `flito-tickets.bitacora.ts`. */
export const flitoTicketEventos = pgTable('flito_ticket_eventos', {
  id: uuid('id').primaryKey().defaultRandom(),
  orden: bigserial('orden', { mode: 'number' }).notNull().unique('uq_flito_ticket_eventos_orden'),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  /** Agrupa los eventos de una misma acción. */
  operacionId: uuid('operacion_id').notNull(),
  tipo: varchar('tipo', { length: 30 }).notNull().$type<TicketEventoTipo>(),
  visibilidad: varchar('visibilidad', { length: 8 }).notNull().default('interna').$type<TicketVisibilidad>(),
  actorTipo: varchar('actor_tipo', { length: 10 }).notNull().$type<TicketActorTipo>(),
  actorUsuarioId: integer('actor_usuario_id').references(() => users.id, { onDelete: 'restrict' }),
  actorAsignableId: uuid('actor_asignable_id').references(() => flitoTicketAsignables.id, { onDelete: 'restrict' }),
  actorCredencialId: uuid('actor_credencial_id').references(() => flitoTicketCredenciales.id, { onDelete: 'restrict' }),
  campo: varchar('campo', { length: 30 }),
  /** SOLO códigos o ids (CHECK), nunca nombres ni texto libre. */
  valorAnterior: varchar('valor_anterior', { length: 60 }),
  valorNuevo: varchar('valor_nuevo', { length: 60 }),
  textoId: uuid('texto_id').unique('uq_flito_ticket_eventos_texto'),
  creadoEn: instante('creado_en').notNull().defaultNow(),
}, (t) => ({
  textoFk: foreignKey({ name: 'fk_flito_ticket_eventos_texto', columns: [t.textoId, t.ticketId],
    foreignColumns: [flitoTicketTextos.id, flitoTicketTextos.ticketId] }).onDelete('restrict'),
  porTicket: index('idx_flito_ticket_eventos_ticket').on(t.ticketId, t.orden),
  tipoChk: check('ck_flito_ticket_eventos_tipo', sql`${t.tipo} IN ('creado','estado','clasificacion','asignacion','nota_interna',
    'respuesta_publica','pregunta_cliente','resuelto','reabierto','adjunto')`),
  visibilidadChk: check('ck_flito_ticket_eventos_visibilidad', sql`${t.visibilidad} = 'interna' OR (${t.visibilidad} = 'publica'
    AND ${t.tipo} IN ('creado','respuesta_publica','pregunta_cliente','resuelto'))`),
  actorChk: check('ck_flito_ticket_eventos_actor', sql`${t.actorTipo} IN ('usuario','asignable','sistema','cliente','flito')
    AND (${t.actorTipo} = 'usuario') = (${t.actorUsuarioId} IS NOT NULL)
    AND (${t.actorTipo} = 'asignable') = (${t.actorAsignableId} IS NOT NULL)
    AND (${t.actorTipo} = 'sistema') = (${t.actorCredencialId} IS NOT NULL)`),
  valoresChk: check('ck_flito_ticket_eventos_valores', sql`(${t.campo} IS NULL OR ${t.campo} ~ '^[a-z_]+$')
    AND (${t.valorAnterior} IS NULL OR ${t.valorAnterior} ~ '^[a-z0-9_-]+$')
    AND (${t.valorNuevo} IS NULL OR ${t.valorNuevo} ~ '^[a-z0-9_-]+$')`),
  conTextoChk: check('ck_flito_ticket_eventos_con_texto',
    sql`${t.tipo} NOT IN ('nota_interna','respuesta_publica') OR ${t.textoId} IS NOT NULL`),
}));

/** La carga y la descarga llegan en el PR 2. */
export const flitoTicketAdjuntos = pgTable('flito_ticket_adjuntos', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  eventoId: uuid('evento_id').references(() => flitoTicketEventos.id, { onDelete: 'restrict' }),
  origen: varchar('origen', { length: 10 }).notNull().$type<TicketCanal | 'asignado' | 'cliente'>(),
  nombre: varchar('nombre', { length: 200 }),
  storageKey: varchar('storage_key', { length: 300 }),
  mime: varchar('mime', { length: 60 }).notNull(),
  bytes: integer('bytes').notNull(),
  sha256: char('sha256', { length: 64 }).notNull(),
  /** `asignado`: lo puede ver `asignableId` con su enlace, y solo esa persona. */
  visibilidad: varchar('visibilidad', { length: 8 }).notNull().default('interna').$type<'interna' | 'asignado'>(),
  asignableId: uuid('asignable_id').references(() => flitoTicketAsignables.id, { onDelete: 'restrict' }),
  creadoEn: instante('creado_en').notNull().defaultNow(),
  retiradoEn: instante('retirado_en'),
}, (t) => ({
  vivoUnico: uniqueIndex('uq_flito_ticket_adjuntos_vivo').on(t.ticketId, t.sha256).where(sql`${t.retiradoEn} IS NULL`),
  porTicket: index('idx_flito_ticket_adjuntos_ticket').on(t.ticketId),
  origenChk: check('ck_flito_ticket_adjuntos_origen', sql`${t.origen} IN ('api','flito','consola','asignado','cliente')`),
  mimeChk: check('ck_flito_ticket_adjuntos_mime', sql`${t.mime} IN ('image/png','image/jpeg','application/pdf')`),
  bytesChk: check('ck_flito_ticket_adjuntos_bytes', sql`${t.bytes} > 0`),
  shaChk: check('ck_flito_ticket_adjuntos_sha', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  visibilidadChk: check('ck_flito_ticket_adjuntos_visibilidad', sql`${t.visibilidad} IN ('interna','asignado')`),
  vivoChk: check('ck_flito_ticket_adjuntos_vivo',
    sql`${t.retiradoEn} IS NOT NULL OR (${t.nombre} IS NOT NULL AND ${t.storageKey} IS NOT NULL)`),
}));

/** Trámites u otros datos que cita el ticket. Sin FK: se resuelven al leer. */
export const flitoTicketReferencias = pgTable('flito_ticket_referencias', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  tipo: varchar('tipo', { length: 10 }).notNull().$type<TicketReferenciaTipo>(),
  valor: varchar('valor', { length: 60 }).notNull(),
}, (t) => ({
  unica: unique('uq_flito_ticket_referencias').on(t.ticketId, t.tipo, t.valor),
  tipoChk: check('ck_flito_ticket_referencias_tipo', sql`${t.tipo} IN ('tramite','otro')`),
  valorChk: check('ck_flito_ticket_referencias_valor', sql`${t.valor} <> ''`),
}));
