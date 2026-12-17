-- Épica #15147 (ADR-0066, PR 1 de 3: contract-first + OAuth + conexión + remitentes) — Ingesta de comprobantes desde
-- Outlook. Esquema Drizzle: `schema/flito-outlook-ingesta.ts`. Diseño: docs/diseno/epica-15147-ingesta-outlook-comprobantes.md.
--
-- `flito_outlook_conexiones`: UNA por usuario (OAuth delegado, `Mail.Read`). Guarda SOLO el refresh token, cifrado con
-- AES-256-GCM y la llave dedicada `OUTLOOK_ENC_KEY` (AAD `flito_outlook_conexiones|refresh_token|<usuario>|<aad_nonce>|<v>`):
-- el access token no se persiste. Desconectar borra el paquete cifrado y deja `estado = 'desconectada'`.
-- `flito_outlook_remitentes`: patrón permitido por conexión (correo exacto o `@dominio`), en minúsculas, único por conexión.
-- `flito_outlook_mensajes_procesados`: idempotencia de la ingesta (la escribe el PR 2): un adjunto de un mensaje, una vez.
--
-- Los ids de Graph (mensaje y adjunto) miden ~150 caracteres: `varchar(255)` y no 128 (medido contra los ids de Exchange Online).
-- Idempotente: CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE). El runner la aplica en una transacción.

CREATE TABLE IF NOT EXISTS flito_outlook_conexiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  estado varchar(20) NOT NULL DEFAULT 'desconectada',
  mailbox_upn varchar(320),
  refresh_cipher bytea,
  refresh_iv bytea,
  refresh_tag bytea,
  refresh_key_version smallint,
  aad_nonce uuid,
  intervalo_minutos integer NOT NULL DEFAULT 15,
  historico_desde timestamptz,
  last_poll_at timestamptz,
  last_error_code varchar(40),
  conectado_en timestamptz,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_outlook_conexiones_usuario UNIQUE (usuario_id),
  CONSTRAINT ck_flito_outlook_conexiones_estado CHECK (estado IN ('activa', 'pausada_auth', 'desconectada')),
  CONSTRAINT ck_flito_outlook_conexiones_intervalo CHECK (intervalo_minutos BETWEEN 5 AND 1440),
  CONSTRAINT ck_flito_outlook_conexiones_paquete CHECK (num_nulls(refresh_cipher, refresh_iv, refresh_tag, refresh_key_version, aad_nonce) IN (0, 5)),
  CONSTRAINT ck_flito_outlook_conexiones_sin_token CHECK (estado <> 'desconectada' OR refresh_cipher IS NULL),
  CONSTRAINT ck_flito_outlook_conexiones_activa_con_token CHECK (estado <> 'activa' OR refresh_cipher IS NOT NULL)
);
-- El cron (PR 2) elige las conexiones activas que ya tocan por intervalo.
CREATE INDEX IF NOT EXISTS idx_flito_outlook_conexiones_activas
  ON flito_outlook_conexiones (last_poll_at) WHERE estado = 'activa';

CREATE TABLE IF NOT EXISTS flito_outlook_remitentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conexion_id uuid NOT NULL REFERENCES flito_outlook_conexiones(id) ON DELETE CASCADE,
  patron varchar(320) NOT NULL,
  creado_por_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  -- Siempre en minúsculas y sin espacios: correo exacto (`a@b.co`) o dominio (`@b.co`). La validación fina es de Zod.
  CONSTRAINT ck_flito_outlook_remitentes_patron CHECK (patron = lower(btrim(patron))
    AND patron ~ '^(@[^@[:space:]]+|[^@[:space:]]+@[^@[:space:]]+)$')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_outlook_remitentes_conexion_patron
  ON flito_outlook_remitentes (conexion_id, lower(patron));

CREATE TABLE IF NOT EXISTS flito_outlook_mensajes_procesados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conexion_id uuid NOT NULL REFERENCES flito_outlook_conexiones(id) ON DELETE CASCADE,
  graph_message_id varchar(255) NOT NULL,
  attachment_id varchar(255) NOT NULL,
  content_hash char(64) NOT NULL,
  lote_id uuid,
  comprobante_ids jsonb,
  procesado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_outlook_mensajes_procesados_adjunto UNIQUE (conexion_id, graph_message_id, attachment_id),
  CONSTRAINT ck_flito_outlook_mensajes_procesados_hash CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_outlook_mensajes_procesados_ids CHECK (comprobante_ids IS NULL OR jsonb_typeof(comprobante_ids) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_flito_outlook_mensajes_procesados_conexion
  ON flito_outlook_mensajes_procesados (conexion_id, procesado_en);
