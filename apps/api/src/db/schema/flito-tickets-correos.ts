// Correos, enlaces y ajustes de los tickets de soporte (Épica #15202, ADR-0069; migración 0400).
// Diseño: docs/diseno/epica-15202-soporte-tickets.md §4.2, §8.5 y §9.2.
//
// `flitoTicketCorreos` es la cola y guarda SOLO referencias: la dirección y el texto se resuelven al enviar.
// `flitoTicketEnlaces` nace con la asignación y sin token; `tokenHash` y `correoHash` (SHA-256) se ponen al enviar cada correo;
// ni el token ni la dirección se guardan.
import { char, check, index, pgTable, smallint, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { flitoTicketAsignables, flitoTicketEventos, flitoTickets } from './flito-tickets.js';

const instante = (nombre: string) => timestamp(nombre, { withTimezone: true });

export type MotivoRevocacion = 'reasignado' | 'reemplazado' | 'resuelto' | 'desactivado' | 'con_acceso' | 'manual';

export const flitoTicketEnlaces = pgTable('flito_ticket_enlaces', {
  id: uuid('id').primaryKey().defaultRandom(),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  asignableId: uuid('asignable_id').notNull().references(() => flitoTicketAsignables.id, { onDelete: 'restrict' }),
  /** SHA-256 en hex. NULL hasta que sale el primer correo. */
  tokenHash: char('token_hash', { length: 64 }).unique('uq_flito_ticket_enlaces_hash'),
  /** SHA-256 de la dirección a la que salió, en minúsculas. */
  correoHash: char('correo_hash', { length: 64 }),
  emitidoEn: instante('emitido_en'),
  venceEn: instante('vence_en'),
  revocadoEn: instante('revocado_en'),
  motivoRevocacion: varchar('motivo_revocacion', { length: 20 }).$type<MotivoRevocacion>(),
  ultimoUsoEn: instante('ultimo_uso_en'),
  creadoEn: instante('creado_en').notNull().defaultNow(),
}, (t) => ({
  vivo: uniqueIndex('uq_flito_ticket_enlaces_vivo').on(t.ticketId).where(sql`${t.revocadoEn} IS NULL`),
  porAsignable: index('idx_flito_ticket_enlaces_asignable').on(t.asignableId).where(sql`${t.revocadoEn} IS NULL`),
  hashChk: check('ck_flito_ticket_enlaces_hash', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
  correoChk: check('ck_flito_ticket_enlaces_correo', sql`${t.correoHash} ~ '^[0-9a-f]{64}$'`),
  emitidoChk: check('ck_flito_ticket_enlaces_emitido',
    sql`num_nulls(${t.tokenHash}, ${t.correoHash}, ${t.emitidoEn}, ${t.venceEn}) IN (0, 4)`),
  revocadoChk: check('ck_flito_ticket_enlaces_revocado', sql`(${t.revocadoEn} IS NULL) = (${t.motivoRevocacion} IS NULL)`),
  motivoChk: check('ck_flito_ticket_enlaces_motivo', sql`${t.motivoRevocacion} IN
    ('reasignado','reemplazado','resuelto','desactivado','con_acceso','manual')`),
}));

export type PlantillaCorreo = 'creado' | 'avance' | 'resuelto' | 'asignado' | 'cambio' | 'renovacion';

export const flitoTicketCorreos = pgTable('flito_ticket_correos', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** `<suceso>:<id>`: repetir la acción no repite el correo. */
  clave: varchar('clave', { length: 80 }).notNull().unique('uq_flito_ticket_correos_clave'),
  plantilla: varchar('plantilla', { length: 20 }).notNull().$type<PlantillaCorreo>(),
  destinatario: varchar('destinatario', { length: 10 }).notNull().$type<'cliente' | 'asignado' | 'equipo'>(),
  ticketId: uuid('ticket_id').notNull().references(() => flitoTickets.id, { onDelete: 'restrict' }),
  /** De dónde sale el texto. */
  eventoId: uuid('evento_id').references(() => flitoTicketEventos.id, { onDelete: 'restrict' }),
  asignableId: uuid('asignable_id').references(() => flitoTicketAsignables.id, { onDelete: 'restrict' }),
  enlaceId: uuid('enlace_id').references(() => flitoTicketEnlaces.id, { onDelete: 'restrict' }),
  estado: varchar('estado', { length: 10 }).notNull().default('pendiente').$type<'pendiente' | 'enviado' | 'error' | 'omitido'>(),
  /** Se cuentan al tomar la fila. */
  intentos: smallint('intentos').notNull().default(0),
  /** Mientras un proceso envía, es hasta cuándo la tiene tomada. */
  proximoIntentoEn: instante('proximo_intento_en').notNull().defaultNow(),
  tomadoPor: varchar('tomado_por', { length: 120 }),
  tomadoEn: instante('tomado_en'),
  /** Un código propio, nunca el mensaje del servidor de correo: puede llevar la dirección. */
  ultimoCodigo: varchar('ultimo_codigo', { length: 40 }),
  messageId: varchar('message_id', { length: 255 }),
  creadoEn: instante('creado_en').notNull().defaultNow(),
  enviadoEn: instante('enviado_en'),
}, (t) => ({
  pendientes: index('idx_flito_ticket_correos_pendientes').on(t.proximoIntentoEn).where(sql`${t.estado} = 'pendiente'`),
  tomados: index('idx_flito_ticket_correos_tomados').on(t.tomadoEn),
  porTicket: index('idx_flito_ticket_correos_ticket').on(t.ticketId, t.creadoEn),
  plantillaChk: check('ck_flito_ticket_correos_plantilla',
    sql`${t.plantilla} IN ('creado','avance','resuelto','asignado','cambio','renovacion')`),
  destinatarioChk: check('ck_flito_ticket_correos_destinatario', sql`${t.destinatario} IN ('cliente','asignado','equipo')
    AND (${t.destinatario} = 'asignado') = (${t.asignableId} IS NOT NULL)`),
  estadoChk: check('ck_flito_ticket_correos_estado', sql`${t.estado} IN ('pendiente','enviado','error','omitido')`),
  enviadoChk: check('ck_flito_ticket_correos_enviado', sql`(${t.estado} = 'enviado') = (${t.enviadoEn} IS NOT NULL)`),
  intentosChk: check('ck_flito_ticket_correos_intentos', sql`${t.intentos} >= 0`),
}));

/** Una sola fila. */
export const flitoTicketAjustes = pgTable('flito_ticket_ajustes', {
  id: smallint('id').primaryKey().default(1),
  /** Sin remitente no sale ningún correo: nunca se cae a `SMTP_USER`. */
  remitente: varchar('remitente', { length: 254 }),
  actualizadoEn: instante('actualizado_en').notNull().defaultNow(),
}, (t) => ({
  unicoChk: check('ck_flito_ticket_ajustes_unico', sql`${t.id} = 1`),
}));
