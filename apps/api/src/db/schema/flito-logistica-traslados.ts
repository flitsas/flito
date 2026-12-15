// HU #14109 (Feature #14091, Épica #13758, ADR-0030) — Traslados, actas por punto y firmas de Logística.
// Vive aparte de `schema.ts` por el techo de max-lines (3291, congelado); `schema.ts` lo re-exporta.
//
// Las columnas nuevas de `flito_logistica_actas`, `…_documentos` y `…_documento_eventos` están en
// `schema.ts` (son extensiones de tablas existentes). Aquí viven las 6 tablas nuevas (5 + el firmante del organismo, §17).
//
// Lo que Drizzle no declara bien (índices únicos parciales, UNIQUE sobre lower(nombre), FK compuesta
// de la línea de LT al traslado) está en la migración 0276 y se documenta junto a cada tabla.
// CHECKs declarados AQUÍ y en la 0276 (lección 0157: un CHECK que solo vive en la base sorprende al
// primer INSERT nuevo con 23514).
//
// PII (Ley 1581): la cédula del firmante NUNCA va en claro aquí: `documento_cifrado` (cifrado de campo)
// + `documento_ultimos` (4 últimos dígitos, para enmascarar sin descifrar). El acta de FLIT la firma
// Operaciones (usuario) y su firma no lleva cédula. El histórico (`receptor_documento` en claro en la
// acta vieja) lo cifra la HU #14112; esta HU solo define el modelo.
//
// Import circular a propósito (mismo patrón que `schema/flito-logistica-viajes.ts`).
import {
  pgTable, uuid, varchar, text, numeric, integer, boolean, timestamp, index, uniqueIndex, primaryKey,
  foreignKey, check, unique,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import {
  clients, users, organismosTransitoConfig, flitoLogisticaActas, flitoLogisticaDocumentos, flitoProveedoresLogistica, flitoTarifasVigencias,
} from '../schema.js';

/**
 * Catálogo «Motivos de viaje» (ADR-0065, Épica #15055 B3, 0373): por qué un documento pasa por FLIT y por qué hubo un
 * viaje adicional. Nació para lo primero y conserva el nombre de la tabla. Único por `lower(nombre)` (índice SQL).
 */
export const flitoLogisticaMotivosLlegada = pgTable('flito_logistica_motivos_llegada', {
  id: uuid('id').primaryKey().defaultRandom(),
  nombre: varchar('nombre', { length: 120 }).notNull(),
  activo: boolean('activo').notNull().default(true),
  orden: integer('orden').notNull().default(0),
  /**
   * Épica #15021 (§5.2): clave estable de los motivos que usa el sistema (`ruta_por_flit`,
   * `correo_externo`). NULL en los que crea Operaciones. Un motivo con clave no se desactiva ni
   * se renombra (409 en el servicio).
   */
  clave: varchar('clave', { length: 30 }),
  /** 0373: se ofrece al pasar por FLIT. */
  usaEnLlegada: boolean('usa_en_llegada').notNull().default(true),
  /** 0373: se ofrece como causal de un viaje adicional. */
  usaEnViajeAdicional: boolean('usa_en_viaje_adicional').notNull().default(false),
  /** 0373: como causal de un viaje adicional exige texto («Otro»). No se edita desde la pantalla (R27). */
  exigeDetalle: boolean('exige_detalle').notNull().default(false),
  creadoPorId: integer('creado_por_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  // uq_flito_log_motivos_llegada_nombre: UNIQUE sobre lower(nombre), solo en SQL (0276).
  ordenIdx: index('idx_flito_log_motivos_llegada_orden').on(t.activo, t.orden),
  claveUq: uniqueIndex('uq_flito_log_motivos_llegada_clave').on(t.clave).where(sql`${t.clave} IS NOT NULL`),
  usoChk: check('ck_flito_log_motivos_uso', sql`${t.usaEnLlegada} OR ${t.usaEnViajeAdicional}`),
  /** Los del sistema son de los tramos automáticos: solo «al pasar por FLIT» (R25). */
  sistemaUsoChk: check('ck_flito_log_motivos_sistema_uso',
    sql`${t.clave} IS NULL OR (${t.usaEnLlegada} AND NOT ${t.usaEnViajeAdicional})`),
}));

/** Un viaje (organismo→FLIT, organismo→cliente o FLIT→cliente) de LT de UNA compañía. */
export const flitoLogisticaTraslados = pgTable('flito_logistica_traslados', {
  id: uuid('id').primaryKey().defaultRandom(),
  companiaId: integer('compania_id').notNull().references(() => clients.id, { onDelete: 'restrict' }),
  destino: varchar('destino', { length: 10 }).notNull(),
  origen: varchar('origen', { length: 10 }).notNull(),
  estado: varchar('estado', { length: 12 }).notNull().default('registrado'),
  mensajeroId: integer('mensajero_id').references(() => users.id),
  registradoPorId: integer('registrado_por_id').references(() => users.id),
  registradoEn: timestamp('registrado_en', { withTimezone: true }).notNull().defaultNow(),
  /** true = backfill de actas previas a esta HU (sin precio retroactivo). */
  legado: boolean('legado').notNull().default(false),
  // Épica #15021 (ADR-0062 (b), diseño §5.3, migración 0363): el tramo con su medio y el evento que lo creó.
  /** 'mensajero' | 'correo_externo' | 'paqueteria' | 'tercero'. Las filas viejas quedan en `mensajero`. */
  medio: varchar('medio', { length: 15 }).notNull().default('mensajero'),
  transportadora: varchar('transportadora', { length: 120 }),
  guia: varchar('guia', { length: 80 }),
  /** Costo digitado de correo/paquetería (`costo_externo`). NULL en los medios con tarifa. */
  costo: numeric('costo', { precision: 14, scale: 2 }),
  /** 'manual' | 'cierre_ot' | 'recepcion_correo' | 'entrega_programada' | 'salida_externa'. */
  eventoOrigen: varchar('evento_origen', { length: 20 }).notNull().default('manual'),
  /** Id del evento (OT, recepción…): con `uq_flito_log_traslados_evento`, reintentar no duplica el tramo. */
  eventoRef: uuid('evento_ref'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  companiaIdx: index('idx_flito_log_traslados_compania').on(t.companiaId, t.estado),
  mensajeroIdx: index('idx_flito_log_traslados_mensajero').on(t.mensajeroId),
  // Soporta la FK compuesta de las líneas (traslado_id, destino).
  idDestinoUq: uniqueIndex('uq_flito_log_traslados_id_destino').on(t.id, t.destino),
  eventoUq: uniqueIndex('uq_flito_log_traslados_evento').on(t.eventoOrigen, t.eventoRef, t.companiaId, t.destino)
    .where(sql`${t.eventoRef} IS NOT NULL`),
  destinoCk: check('ck_flito_log_traslados_destino', sql`${t.destino} IN ('flit','cliente')`),
  origenCk: check('ck_flito_log_traslados_origen', sql`${t.origen} IN ('organismo','flit')`),
  estadoCk: check('ck_flito_log_traslados_estado', sql`${t.estado} IN ('registrado','en_ruta','entregado','devuelto','anulado')`),
  // destino='flit' => origen='organismo' (nada vuelve de FLIT a FLIT).
  rutaCk: check('ck_flito_log_traslados_ruta', sql`${t.destino} <> 'flit' OR ${t.origen} = 'organismo'`),
  medioCk: check('ck_flito_log_traslados_medio', sql`${t.medio} IN ('mensajero','correo_externo','paqueteria','tercero')`),
  // Medio admitido por ruta (el mismo predicado que `medioAdmitidoEnRuta` de shared-types).
  medioRutaCk: check('ck_flito_log_traslados_medio_ruta', sql`(${t.origen} = 'organismo' AND ${t.destino} = 'cliente' AND ${t.medio} = 'mensajero')
    OR (${t.origen} = 'organismo' AND ${t.destino} = 'flit' AND ${t.medio} IN ('mensajero','correo_externo'))
    OR (${t.origen} = 'flit' AND ${t.destino} = 'cliente' AND ${t.medio} IN ('mensajero','paqueteria','tercero'))`),
  transportadoraCk: check('ck_flito_log_traslados_transportadora',
    sql`${t.medio} NOT IN ('correo_externo','paqueteria') OR btrim(coalesce(${t.transportadora},'')) <> ''`),
  guiaCk: check('ck_flito_log_traslados_guia', sql`${t.medio} <> 'paqueteria' OR btrim(coalesce(${t.guia},'')) <> ''`),
  costoCk: check('ck_flito_log_traslados_costo', sql`${t.costo} IS NULL OR ${t.costo} >= 0`),
  costoExternoCk: check('ck_flito_log_traslados_costo_externo', sql`${t.medio} NOT IN ('correo_externo','paqueteria') OR ${t.costo} IS NOT NULL`),
  eventoOrigenCk: check('ck_flito_log_traslados_evento_origen',
    sql`${t.eventoOrigen} IN ('manual','cierre_ot','recepcion_correo','entrega_programada','salida_externa')`),
}));

/** Línea por LT dentro de un traslado, con el precio CONGELADO al registrar. */
export const flitoLogisticaTrasladoLts = pgTable('flito_logistica_traslado_lts', {
  id: uuid('id').primaryKey().defaultRandom(),
  trasladoId: uuid('traslado_id').notNull(),
  /** Denormalizado del traslado: lo exige la FK compuesta (traslado_id, destino). */
  destino: varchar('destino', { length: 10 }).notNull(),
  documentoId: uuid('documento_id').notNull().references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  estado: varchar('estado', { length: 12 }).notNull().default('registrado'),
  /**
   * `CONCEPTOS_LINEA_TRAMO` (shared-types): 'logistica_cliente' | 'logistica_flit' | 'logistica_flit_cliente' |
   * 'costo_externo' | 'incluido' | 'sin_cobro' | 'sin_tarifa' | 'legado'. varchar(30) desde la 0363.
   */
  conceptoPrecio: varchar('concepto_precio', { length: 30 }),
  /** NULL solo si `concepto_precio` es 'legado' o 'sin_tarifa'. Nunca se borra: es el historial de lo cobrado. */
  precio: numeric('precio', { precision: 14, scale: 2 }),
  tarifaVigenciaId: uuid('tarifa_vigencia_id').references(() => flitoTarifasVigencias.id, { onDelete: 'restrict' }),
  /**
   * Épica #15021 (§3.10, cobro una vez por trámite): en una línea `incluido`, la línea del mismo trámite y tramo que
   * cobra. La FK a la propia tabla (`cobraEnLineaFk`) y el CHECK `cobraEnCk` están abajo, en la config de la tabla,
   * igual que en la 0363: una auto-referencia no se declara en la columna.
   */
  cobraEnLineaId: uuid('cobra_en_linea_id'),
  /** Quién y cuándo resolvió una línea `sin_tarifa` («Aplicar tarifa»). */
  precioFijadoPorId: integer('precio_fijado_por_id').references(() => users.id),
  precioFijadoEn: timestamp('precio_fijado_en', { withTimezone: true }),
  /** Obligatorio si destino='flit' (CHECK). */
  motivoLlegadaId: uuid('motivo_llegada_id').references(() => flitoLogisticaMotivosLlegada.id, { onDelete: 'restrict' }),
  motivoNota: varchar('motivo_nota', { length: 300 }),
  motivoPorId: integer('motivo_por_id').references(() => users.id),
  motivoEn: timestamp('motivo_en', { withTimezone: true }),
  /**
   * Épica #15021, N2 (`[DECIDIDO-EQUIPO P4]`, 0368): «No llegó» en una recepción en FLIT. La línea sigue pendiente y
   * marcada (el documento, en el grupo de su mensajero); las tres van juntas o ninguna (`noLlegoCk`). El motivo no va
   * a logs ni a `audit()`.
   */
  noLlegoMotivo: varchar('no_llego_motivo', { length: 300 }),
  // Sin `onDelete` a propósito (NO ACTION): un `set null` rompería el CHECK todo o nada (`noLlegoCk`).
  noLlegoPorId: integer('no_llego_por_id').references(() => users.id),
  noLlegoEn: timestamp('no_llego_en', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  trasladoFk: foreignKey({
    columns: [t.trasladoId, t.destino],
    foreignColumns: [flitoLogisticaTraslados.id, flitoLogisticaTraslados.destino],
    name: 'fk_flito_log_traslado_lts_traslado_destino',
  }),
  // Una LT, un viaje VIVO por destino (red de la BD ante carreras). Excluye devuelto/anulado.
  vivoUq: uniqueIndex('uq_flito_log_traslado_lt_vivo').on(t.documentoId, t.destino)
    .where(sql`${t.estado} NOT IN ('devuelto','anulado')`),
  trasladoIdx: index('idx_flito_log_traslado_lts_traslado').on(t.trasladoId),
  motivoIdx: index('idx_flito_log_traslado_lts_motivo').on(t.motivoLlegadaId),
  destinoCk: check('ck_flito_log_traslado_lts_destino', sql`${t.destino} IN ('flit','cliente')`),
  estadoCk: check('ck_flito_log_traslado_lts_estado', sql`${t.estado} IN ('registrado','en_ruta','entregado','devuelto','anulado')`),
  precioCk: check('ck_flito_log_traslado_lts_precio', sql`${t.precio} IS NULL OR ${t.precio} >= 0`),
  // 0363: reemplaza a `precio IS NOT NULL OR concepto_precio = 'legado'` (un evento sin tarifa no falla, ADR-0062 (d)).
  precioLegadoCk: check('ck_flito_log_traslado_lts_precio_legado', sql`${t.precio} IS NOT NULL OR ${t.conceptoPrecio} IN ('legado','sin_tarifa')`),
  motivoCk: check('ck_flito_log_traslado_lts_motivo', sql`${t.destino} <> 'flit' OR ${t.motivoLlegadaId} IS NOT NULL`),
  conceptoCk: check('ck_flito_log_traslado_lts_concepto', sql`${t.conceptoPrecio} IS NULL OR ${t.conceptoPrecio} IN
    ('logistica_cliente','logistica_flit','logistica_flit_cliente','costo_externo','incluido','sin_cobro','sin_tarifa','legado')`),
  incluidoCk: check('ck_flito_log_traslado_lts_incluido',
    sql`${t.conceptoPrecio} <> 'incluido' OR (${t.cobraEnLineaId} IS NOT NULL AND ${t.precio} = 0)`),
  sinTarifaCk: check('ck_flito_log_traslado_lts_sin_tarifa', sql`${t.conceptoPrecio} <> 'sin_tarifa' OR ${t.precio} IS NULL`),
  // 0368 (P4): «No llegó», todo o nada (y el motivo no en blanco).
  noLlegoCk: check('ck_flito_log_traslado_lts_no_llego',
    sql`(${t.noLlegoMotivo} IS NULL AND ${t.noLlegoPorId} IS NULL AND ${t.noLlegoEn} IS NULL)
    OR (btrim(coalesce(${t.noLlegoMotivo}, '')) <> '' AND ${t.noLlegoPorId} IS NOT NULL AND ${t.noLlegoEn} IS NOT NULL)`),
  // 0363, el par de `incluidoCk`: el puntero de cobro solo en una `incluido` y nunca a sí misma. coalesce: un CHECK
  // que da NULL (concepto NULL) deja pasar la fila.
  cobraEnCk: check('ck_flito_log_traslado_lts_cobra_en',
    sql`${t.cobraEnLineaId} IS NULL OR (coalesce(${t.conceptoPrecio}, '') = 'incluido' AND ${t.cobraEnLineaId} <> ${t.id})`),
  cobraEnLineaFk: foreignKey({
    columns: [t.cobraEnLineaId], foreignColumns: [t.id], name: 'fk_flito_log_traslado_lts_cobra_en_linea',
  }).onDelete('restrict'),
  // Parcial: solo las `incluido` tienen puntero. Sirve al traslado del cobro (§3.10) y a la FK de la 0363.
  cobraEnLineaIdx: index('idx_flito_log_traslado_lts_cobra_en').on(t.cobraEnLineaId).where(sql`${t.cobraEnLineaId} IS NOT NULL`),
}));

/** LT incluida en un acta, por punto. Una acta es de UNA compañía (§17); `compania_id` de la línea = el de la acta. */
export const flitoLogisticaActaLineas = pgTable('flito_logistica_acta_lineas', {
  actaId: uuid('acta_id').notNull().references(() => flitoLogisticaActas.id, { onDelete: 'cascade' }),
  documentoId: uuid('documento_id').notNull().references(() => flitoLogisticaDocumentos.id, { onDelete: 'restrict' }),
  /** 'organismo' | 'flit' | 'cliente' (denormalizado de actas.punto). */
  punto: varchar('punto', { length: 10 }).notNull(),
  trasladoLtId: uuid('traslado_lt_id').references(() => flitoLogisticaTrasladoLts.id),
  companiaId: integer('compania_id').references(() => clients.id),
}, (t) => ({
  pk: primaryKey({ columns: [t.actaId, t.documentoId] }),
  // Una LT, una acta de organismo; una línea de traslado, una acta.
  organismoUq: uniqueIndex('uq_flito_log_acta_linea_organismo').on(t.documentoId).where(sql`${t.punto} = 'organismo'`),
  trasladoLtUq: uniqueIndex('uq_flito_log_acta_linea_traslado_lt').on(t.trasladoLtId).where(sql`${t.trasladoLtId} IS NOT NULL`),
  documentoIdx: index('idx_flito_log_acta_lineas_documento').on(t.documentoId),
  puntoCk: check('ck_flito_log_acta_lineas_punto', sql`${t.punto} IN ('organismo','flit','cliente')`),
}));

/** Firma de un acta: una `entrega` y una `recibe` como máximo. */
export const flitoLogisticaActaFirmas = pgTable('flito_logistica_acta_firmas', {
  id: uuid('id').primaryKey().defaultRandom(),
  actaId: uuid('acta_id').notNull().references(() => flitoLogisticaActas.id, { onDelete: 'cascade' }),
  /** 'entrega' | 'recibe'. */
  rol: varchar('rol', { length: 10 }).notNull(),
  nombre: varchar('nombre', { length: 150 }).notNull(),
  /** PII: cifrada en reposo. NULL en acta FLIT (sin cédula), en el histórico aún sin cifrar y tras la purga a 10 años. */
  documentoCifrado: text('documento_cifrado'),
  /** Últimos 4 dígitos, para enmascarar sin descifrar. */
  documentoUltimos: varchar('documento_ultimos', { length: 4 }),
  /** NULL solo con `modo = 'sesion'` (Épica #15021, 0363): la confirmación con sesión no lleva imagen. */
  firmaStorageKey: varchar('firma_storage_key', { length: 400 }),
  /** NULL = persona sin sesión (organismo, cliente). El acta de FLIT la firma Operaciones: usuario_id NOT NULL. */
  usuarioId: integer('usuario_id').references(() => users.id),
  firmadoEn: timestamp('firmado_en', { withTimezone: true }).notNull().defaultNow(),
  lat: numeric('lat', { precision: 10, scale: 7 }),
  lng: numeric('lng', { precision: 10, scale: 7 }),
  /** ADR-0062 (e): 'dibujada' (trazo) | 'sesion' (confirmada con la sesión de `usuario_id`; la IP queda en `audit()`). */
  modo: varchar('modo', { length: 10 }).notNull().default('dibujada'),
}, (t) => ({
  actaRolUq: unique('uq_flito_log_acta_firmas_acta_rol').on(t.actaId, t.rol),
  rolCk: check('ck_flito_log_acta_firmas_rol', sql`${t.rol} IN ('entrega','recibe')`),
  ultimosCk: check('ck_flito_log_acta_firmas_ultimos', sql`${t.documentoUltimos} IS NULL OR char_length(${t.documentoUltimos}) <= 4`),
  modoCk: check('ck_flito_log_acta_firmas_modo', sql`${t.modo} IN ('dibujada','sesion')`),
  dibujadaCk: check('ck_flito_log_acta_firmas_dibujada', sql`${t.modo} <> 'dibujada' OR ${t.firmaStorageKey} IS NOT NULL`),
  sesionCk: check('ck_flito_log_acta_firmas_sesion', sql`${t.modo} <> 'sesion' OR ${t.usuarioId} IS NOT NULL`),
}));

/**
 * Firmante del organismo (ADR-0030 §17.1): UNA firma por recogida, referenciada por las actas de organismo de
 * cada compañía (`actas.firmante_id`) y por las LT firmadas (`documentos.recogida_firmante_id`, también las
 * pendientes de trámite). `id` lo genera la app (sin default): es la AAD del cifrado de la cédula
 * (`protegerDocumento`, ver C1.3), así que se necesita ANTES del INSERT. Una sola copia de PII para purga/reveal.
 */
export const flitoLogisticaRecogidaFirmantes = pgTable('flito_logistica_recogida_firmantes', {
  id: uuid('id').primaryKey(),
  organismoCodigo: varchar('organismo_codigo', { length: 5 }).notNull().references(() => organismosTransitoConfig.codigo),
  nombre: varchar('nombre', { length: 150 }).notNull(),
  /** PII cifrada en reposo. NULL tras la purga a 10 años (solo la cédula; nombre y firma se conservan). */
  documentoCifrado: text('documento_cifrado'),
  documentoUltimos: varchar('documento_ultimos', { length: 4 }),
  firmaStorageKey: varchar('firma_storage_key', { length: 400 }).notNull(),
  /** Mensajero/operador que capturó la firma. */
  registradoPorId: integer('registrado_por_id').notNull().references(() => users.id),
  firmadoEn: timestamp('firmado_en', { withTimezone: true }).notNull().defaultNow(),
  lat: numeric('lat', { precision: 10, scale: 7 }),
  lng: numeric('lng', { precision: 10, scale: 7 }),
  /** ADR-0039 §6.3: el proveedor si todas sus LT son del mismo; si no, NULL (solo Operaciones). */
  proveedorLogisticaId: uuid('proveedor_logistica_id').references(() => flitoProveedoresLogistica.id, { onDelete: 'restrict' }),
}, (t) => ({
  proveedorIdx: index('idx_flito_log_recogida_firmantes_proveedor').on(t.proveedorLogisticaId),
  registradoIdx: index('idx_flito_log_recogida_firmantes_registrado').on(t.registradoPorId, t.firmadoEn),
  organismoIdx: index('idx_flito_log_recogida_firmantes_organismo').on(t.organismoCodigo),
  ultimosCk: check('ck_flito_log_recogida_firmantes_ultimos', sql`${t.documentoUltimos} IS NULL OR char_length(${t.documentoUltimos}) <= 4`),
}));
