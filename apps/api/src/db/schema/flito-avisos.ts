// Avisos por usuario (Épica #14707, ADR-0049 §7): bandeja mínima con SOLO referencias. Nació con un único tipo,
// `solicitud_retirada`: se descartó una solicitud de SOAT o impuesto que el usuario había enviado, porque su
// trámite murió en FLIT. La placa y el radicado se resuelven con JOIN al leer: el aviso no guarda ningún dato
// del titular (Ley 1581). `varchar` + CHECK y no `pgEnum`, como `flito_soat.origen` (sin la trampa 55P04).
// Lo crea la migración 0318; la API de lectura y la purga (90/180 días) llegan en el Bloque 2.
//
// Épica #15021 (ADR-0062 (i) AV1, diseño §5.5; migración 0362): se generaliza a los avisos de logística.
//   · `concepto`, `registro_id` y `motivo` admiten NULL; `flito_avisos_usuario_solicitud_chk` los sigue exigiendo
//     en `solicitud_retirada`, así que lo existente no cambia.
//   · Referencias tipadas (`ref_tipo` + `ref_id`, `organismo_codigo`, `compania_id`, `cantidad`): ningún dato del
//     titular; los nombres del organismo y de la compañía se resuelven con JOIN al leer (ADR-0049 §7).
//   · `clave`: idempotencia del evento por usuario (único parcial `(usuario_id, clave)`).
//   · Índice del historial `(usuario_id, creado_en DESC, id DESC)`: paginación por cursor (RN-AV6).
//   · La fila del aviso es la cola del web push (ADR-0062 (f) W1): `push_estado`, `push_intentos` y
//     `push_proximo_en` (que también hace de arrendamiento mientras un despachador envía).
//
// `flito_push_suscripciones`: una fila por navegador suscrito. El `endpoint` es una CAPACIDAD (quien lo tiene puede
// notificar a ese dispositivo): nunca se loguea ni se devuelve. Único: si otro usuario se suscribe desde el mismo
// navegador, la fila cambia de dueño.
import { pgTable, varchar, timestamp, integer, smallint, text, uuid, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users, clients } from './nucleo.js';
import { flitoTramites, organismosTransitoConfig } from './tramites.js';

export const flitoAvisosUsuario = pgTable('flito_avisos_usuario', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tipo: varchar('tipo', { length: 30 }).notNull(),
  /** Solo en `solicitud_retirada` (lo exige `flito_avisos_usuario_solicitud_chk`); NULL en los de logística. */
  concepto: varchar('concepto', { length: 10 }).$type<'soat' | 'impuesto'>(),
  /** Id del SOAT o del impuesto descartado (sin FK: el concepto decide la tabla). Solo en `solicitud_retirada`. */
  registroId: uuid('registro_id'),
  tramiteId: uuid('tramite_id').references(() => flitoTramites.id),
  /** Solo en `solicitud_retirada`. */
  motivo: varchar('motivo', { length: 10 }).$type<'anulado' | 'abortado' | 'revocado'>(),
  /** Épica #15021: qué objeto referencia `ref_id` (sin FK: el tipo decide la tabla). */
  refTipo: varchar('ref_tipo', { length: 20 }).$type<'recogida' | 'recogida_ot' | 'traslado' | 'novedad' | 'ticket' | 'incidente'>(),
  refId: uuid('ref_id'),
  organismoCodigo: varchar('organismo_codigo', { length: 5 })
    .references(() => organismosTransitoConfig.codigo, { onDelete: 'set null' }),
  companiaId: integer('compania_id').references(() => clients.id, { onDelete: 'set null' }),
  cantidad: integer('cantidad'),
  /** Idempotencia del evento por usuario: `<tipo>:<seg>(:<seg>)*` (RN-AL4; único parcial con `usuario_id`). */
  clave: varchar('clave', { length: 160 }),
  pushEstado: varchar('push_estado', { length: 16 }).notNull().default('no_aplica')
    .$type<'no_aplica' | 'pendiente' | 'enviado' | 'sin_suscripcion' | 'fallido'>(),
  /** Intentos de envío hechos (se cuentan al tomar la fila). */
  pushIntentos: smallint('push_intentos').notNull().default(0),
  /** Cuándo puede tomarse la fila; mientras un despachador envía, es el fin de su arrendamiento. */
  pushProximoEn: timestamp('push_proximo_en', { withTimezone: true }),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  vistoEn: timestamp('visto_en', { withTimezone: true }),
}, (t) => ({
  unico: uniqueIndex('uq_flito_avisos_usuario_registro').on(t.usuarioId, t.tipo, t.concepto, t.registroId),
  claveUnica: uniqueIndex('uq_flito_avisos_usuario_clave').on(t.usuarioId, t.clave).where(sql`${t.clave} IS NOT NULL`),
  noVistos: index('idx_flito_avisos_usuario_no_vistos').on(t.usuarioId, t.creadoEn).where(sql`${t.vistoEn} IS NULL`),
  pushPendiente: index('idx_flito_avisos_usuario_push_pendiente').on(t.pushProximoEn)
    .where(sql`${t.pushEstado} = 'pendiente'`),
  historial: index('idx_flito_avisos_usuario_historial').on(t.usuarioId, t.creadoEn.desc(), t.id.desc()),
  // Épica #15021, N2 (0368, P13): + `entrega_anulada`. Épica #15202 (0401): + los de tickets; `ticket_vencido` e
  // `incidente_detectado` se usan desde su PR 6.
  tipoChk: check('flito_avisos_usuario_tipo_chk', sql`${t.tipo} IN ('solicitud_retirada','ot_asignada','ot_cerrada',
    'novedad_recogida','llegada_flit','entrega_programada','entregado','alerta_sin_recoger','alerta_ot_abierta','alerta_en_flit',
    'entrega_anulada','ticket_asignado','ticket_cambio','ticket_respuesta','ticket_vencido','tickets_nuevos','incidente_detectado')`),
  conceptoChk: check('flito_avisos_usuario_concepto_chk', sql`${t.concepto} IS NULL OR ${t.concepto} IN ('soat','impuesto')`),
  motivoChk: check('flito_avisos_usuario_motivo_chk',
    sql`${t.motivo} IS NULL OR ${t.motivo} IN ('anulado','abortado','revocado')`),
  solicitudChk: check('flito_avisos_usuario_solicitud_chk', sql`${t.tipo} <> 'solicitud_retirada'
    OR (${t.concepto} IS NOT NULL AND ${t.registroId} IS NOT NULL AND ${t.motivo} IS NOT NULL)`),
  refTipoChk: check('flito_avisos_usuario_ref_tipo_chk',
    sql`${t.refTipo} IS NULL OR ${t.refTipo} IN ('recogida','recogida_ot','traslado','novedad','ticket','incidente')`),
  cantidadChk: check('flito_avisos_usuario_cantidad_chk', sql`${t.cantidad} IS NULL OR ${t.cantidad} >= 0`),
  pushEstadoChk: check('flito_avisos_usuario_push_estado_chk',
    sql`${t.pushEstado} IN ('no_aplica','pendiente','enviado','sin_suscripcion','fallido')`),
}));

export const flitoPushSuscripciones = pgTable('flito_push_suscripciones', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  /** CAPACIDAD: nunca se loguea ni se devuelve. https y host de un servicio de push (anti-SSRF, al suscribir). */
  endpoint: text('endpoint').notNull(),
  p256dh: varchar('p256dh', { length: 200 }).notNull(),
  auth: varchar('auth', { length: 100 }).notNull(),
  /** Gruesa a propósito: no se guarda el user agent completo. */
  plataforma: varchar('plataforma', { length: 20 }).$type<'ios_pwa' | 'android' | 'escritorio' | 'otro'>(),
  creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  ultimoExitoEn: timestamp('ultimo_exito_en', { withTimezone: true }),
  fallosConsecutivos: smallint('fallos_consecutivos').notNull().default(0),
}, (t) => ({
  endpointUnico: uniqueIndex('uq_flito_push_suscripciones_endpoint').on(t.endpoint),
  porUsuario: index('idx_flito_push_suscripciones_usuario').on(t.usuarioId),
  plataformaChk: check('flito_push_suscripciones_plataforma_chk',
    sql`${t.plataforma} IS NULL OR ${t.plataforma} IN ('ios_pwa','android','escritorio','otro')`),
}));
