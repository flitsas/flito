-- 0359_flito_logistica_recogida.sql
-- Épica #15021 (ADR-0062, bloque 1) — Logística administrada: la recogida del día. Contract-first (F0).
-- Diseño: docs/diseno/epica-15021-logistica-recogida-del-dia.md §5.1 y §6. Esquema Drizzle: `schema/flito-logistica-recogida.ts`.
--
-- 1. `flito_logistica_recogidas` — una fila por ENVÍO (puede haber varias al día). `numero` = número del día en hora de
--    Bogotá; su único es red de seguridad y NO limita cuántas recogidas hay en un día. Sin columna de fecha.
-- 2. `flito_logistica_recogida_ots` — OT = organismo × proveedor dentro de un envío; mensajero obligatorio.
-- 3. `flito_logistica_recogida_items` — un ítem por documento; el devuelto queda como traza (nunca se borra).
-- 4. `flito_logistica_recogida_exclusiones` — in-house / por correo; como máximo una viva por documento.
-- 5. `flito_logistica_recogida_parametros` — una fila (patrón de `flito_logistica_corte_proveedor`), sembrada aquí.
-- 6. `flito_logistica_festivos` — D4. Sin semilla.
-- 7. `flito_logistica_cierres_historicos` — cierres de la depuración (0361) y su reversión.
-- + `organismos_transito_config.logistica_en_ruta` (DEFAULT true) y `clients.logistica_habilitada_en` [P-C] (NULL en
--   las compañías existentes: sin backfill).
--
-- No usa el valor `gestion_cliente` del enum: nace en la 0358, en otra transacción (55P04).
-- Idempotente: CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE, precedente 0352), ADD COLUMN IF NOT
-- EXISTS y la semilla con ON CONFLICT DO NOTHING. El runner aplica el fichero en una transacción: no abre ninguna propia.

-- 1. Recogidas (una por envío).
CREATE TABLE IF NOT EXISTS flito_logistica_recogidas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enviada_en timestamptz NOT NULL DEFAULT now(),
  enviada_por_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  numero smallint NOT NULL,
  estado varchar(10) NOT NULL DEFAULT 'enviada',
  anulada_en timestamptz,
  anulada_por_id integer REFERENCES users(id),
  documentos integer NOT NULL,
  CONSTRAINT ck_flito_log_recogidas_numero CHECK (numero > 0),
  CONSTRAINT ck_flito_log_recogidas_estado CHECK (estado IN ('enviada','anulada')),
  CONSTRAINT ck_flito_log_recogidas_anulada CHECK ((estado = 'anulada') = (anulada_en IS NOT NULL)),
  CONSTRAINT ck_flito_log_recogidas_anulada_por CHECK ((anulada_en IS NULL) = (anulada_por_id IS NULL)),
  CONSTRAINT ck_flito_log_recogidas_documentos CHECK (documentos > 0)
);
-- «Las recogidas de hoy».
CREATE INDEX IF NOT EXISTS idx_flito_log_recogidas_enviada_en ON flito_logistica_recogidas (enviada_en DESC);
-- Red de seguridad del número del día (hora de Bogotá). No limita cuántas recogidas hay en un día.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_recogidas_dia_numero
  ON flito_logistica_recogidas (((enviada_en AT TIME ZONE 'America/Bogota')::date), numero);

-- 2. OT (organismo × proveedor dentro de un envío, ADR-0039 D1).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_ots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recogida_id uuid NOT NULL REFERENCES flito_logistica_recogidas(id) ON DELETE RESTRICT,
  organismo_codigo varchar(5) NOT NULL REFERENCES organismos_transito_config(codigo),
  proveedor_logistica_id uuid NOT NULL REFERENCES flito_proveedores_logistica(id) ON DELETE RESTRICT,
  mensajero_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  asignado_por_id integer NOT NULL REFERENCES users(id),
  asignado_en timestamptz NOT NULL DEFAULT now(),
  estado varchar(10) NOT NULL DEFAULT 'enviada',
  iniciada_en timestamptz,
  iniciada_por_id integer REFERENCES users(id),
  cerrada_en timestamptz,
  cerrada_por_id integer REFERENCES users(id),
  liberada_en timestamptz,
  liberada_por_id integer REFERENCES users(id),
  -- FK solo SQL (en Drizzle no se declara por el import circular).
  firmante_id uuid REFERENCES flito_logistica_recogida_firmantes(id),
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_log_rec_ots_estado CHECK (estado IN ('enviada','iniciada','cerrada','liberada')),
  CONSTRAINT ck_flito_log_rec_ots_iniciada CHECK (estado NOT IN ('iniciada','cerrada') OR iniciada_en IS NOT NULL),
  CONSTRAINT ck_flito_log_rec_ots_cerrada CHECK ((estado = 'cerrada') = (cerrada_en IS NOT NULL)),
  CONSTRAINT ck_flito_log_rec_ots_liberada CHECK ((estado = 'liberada') = (liberada_en IS NOT NULL))
);
-- Una OT por par en cada recogida; el mismo par puede tener otras OT en otras recogidas, también el mismo día.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_ots_recogida_par
  ON flito_logistica_recogida_ots (recogida_id, organismo_codigo, proveedor_logistica_id);
-- «Mi ruta».
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_ots_mensajero ON flito_logistica_recogida_ots (mensajero_id, estado);
-- Preselección del último mensajero usado por proveedor (cuenta los cambios D2).
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_ots_proveedor_reciente
  ON flito_logistica_recogida_ots (proveedor_logistica_id, asignado_en DESC);
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_ots_abiertas
  ON flito_logistica_recogida_ots (created_at) WHERE estado IN ('enviada','iniciada');

-- 3. Ítems (un documento por fila).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recogida_ot_id uuid NOT NULL REFERENCES flito_logistica_recogida_ots(id) ON DELETE RESTRICT,
  documento_id uuid NOT NULL REFERENCES flito_logistica_documentos(id) ON DELETE RESTRICT,
  tramite_id uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT,
  tipo_documento flito_logistica_tipo_doc NOT NULL,
  origen varchar(10) NOT NULL,
  estado varchar(10) NOT NULL DEFAULT 'esperado',
  marcado_por_id integer REFERENCES users(id),
  marcado_en timestamptz,
  devuelto_en timestamptz,
  devuelto_por_id integer REFERENCES users(id),
  motivo_devolucion varchar(300),
  escaneado boolean NOT NULL DEFAULT false,
  agregado_por_id integer NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_log_rec_items_tipo CHECK (tipo_documento IN ('licencia_transito','placa')),
  CONSTRAINT ck_flito_log_rec_items_origen CHECK (origen IN ('envio','extra')),
  CONSTRAINT ck_flito_log_rec_items_estado CHECK (estado IN ('esperado','recogido','no_estaba','devuelto','reubicado')),
  CONSTRAINT ck_flito_log_rec_items_marcado CHECK (estado NOT IN ('recogido','no_estaba') OR marcado_en IS NOT NULL),
  CONSTRAINT ck_flito_log_rec_items_devuelto CHECK ((estado = 'devuelto') = (devuelto_en IS NOT NULL)),
  CONSTRAINT ck_flito_log_rec_items_devuelto_por CHECK ((devuelto_en IS NULL) = (devuelto_por_id IS NULL))
);
-- Un ítem vivo por documento y OT: el devuelto queda como traza y un extra posterior (bloque 2) entra como ítem nuevo.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_items_ot_doc
  ON flito_logistica_recogida_items (recogida_ot_id, documento_id) WHERE estado <> 'devuelto';
-- Un documento se espera en una sola OT a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_items_doc_esperado
  ON flito_logistica_recogida_items (documento_id) WHERE estado = 'esperado';
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_items_ot ON flito_logistica_recogida_items (recogida_ot_id, estado);

-- 4. Exclusiones (in-house / por correo).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_exclusiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_id uuid NOT NULL REFERENCES flito_logistica_documentos(id) ON DELETE RESTRICT,
  tipo varchar(12) NOT NULL,
  motivo varchar(300) NOT NULL,
  creado_por_id integer NOT NULL REFERENCES users(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  revertida_en timestamptz,
  revertida_por_id integer REFERENCES users(id),
  motivo_reversion varchar(300),
  CONSTRAINT ck_flito_log_rec_excl_tipo CHECK (tipo IN ('in_house','por_correo')),
  CONSTRAINT ck_flito_log_rec_excl_motivo CHECK (btrim(motivo) <> ''),
  CONSTRAINT ck_flito_log_rec_excl_revertida CHECK ((revertida_en IS NULL) = (revertida_por_id IS NULL))
);
-- Como máximo una exclusión viva por documento (los dos tipos son excluyentes).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_excl_viva
  ON flito_logistica_recogida_exclusiones (documento_id) WHERE revertida_en IS NULL;

-- 5. Parámetros (una fila).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_parametros (
  unica boolean PRIMARY KEY DEFAULT true,
  dias_alerta_sin_recoger smallint NOT NULL DEFAULT 3,
  dias_alerta_en_flit smallint NOT NULL DEFAULT 3,
  tipos_tramite_con_placa text[] NOT NULL DEFAULT '{}'::text[],
  actualizado_por_id integer REFERENCES users(id),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_log_rec_param_unica CHECK (unica),
  CONSTRAINT ck_flito_log_rec_param_dias_sin_recoger CHECK (dias_alerta_sin_recoger >= 1),
  CONSTRAINT ck_flito_log_rec_param_dias_en_flit CHECK (dias_alerta_en_flit >= 1)
);
-- Q1: arranca sin tipos con placa (solo LT). D4 / §14: 3 días hábiles.
INSERT INTO flito_logistica_recogida_parametros (unica) VALUES (true) ON CONFLICT (unica) DO NOTHING;

-- 6. Festivos (D4). Sin semilla: los carga Operaciones.
CREATE TABLE IF NOT EXISTS flito_logistica_festivos (
  fecha date PRIMARY KEY,
  nombre varchar(80) NOT NULL,
  creado_por_id integer NOT NULL REFERENCES users(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_log_festivos_nombre CHECK (btrim(nombre) <> '')
);

-- 7. Cierres históricos (depuración P-B, 0361). La reversión por lote (migración) no tiene persona: por eso
--    `revertido_por_id` no entra en el CHECK.
CREATE TABLE IF NOT EXISTS flito_logistica_cierres_historicos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tramite_id uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT,
  lote varchar(40) NOT NULL,
  motivo varchar(300) NOT NULL,
  criterio text NOT NULL,
  cerrado_en timestamptz NOT NULL DEFAULT now(),
  revertido_en timestamptz,
  revertido_por_id integer REFERENCES users(id),
  motivo_reversion varchar(300),
  CONSTRAINT ck_flito_log_cierres_hist_revertido CHECK ((revertido_en IS NULL) = (motivo_reversion IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_cierres_hist_vivo
  ON flito_logistica_cierres_historicos (tramite_id) WHERE revertido_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_log_cierres_hist_lote ON flito_logistica_cierres_historicos (lote);

-- 8. Extensiones de tablas existentes.
-- `false` = los documentos del organismo «llegan por correo» (derivado al leer, sin fila de exclusión).
ALTER TABLE organismos_transito_config ADD COLUMN IF NOT EXISTS logistica_en_ruta boolean NOT NULL DEFAULT true;
-- [P-C] Cuándo se encendió la logística de la compañía. NULL en las existentes (sin backfill).
ALTER TABLE clients ADD COLUMN IF NOT EXISTS logistica_habilitada_en timestamptz;

-- 9. Índice del pool (§5.1): PENDIENTE de la decisión de `albert` con EXPLAIN sobre el volumen de DEV. No se crea en
--    F0. Si lo aprueba, se descomenta aquí antes de aplicar esta migración en cualquier ambiente:
-- CREATE INDEX IF NOT EXISTS idx_flito_tramites_aprobados_logistica
--   ON flito_tramites (compania_id)
--   WHERE lower(flit_estado) = 'aprobado' AND NOT retenido;
