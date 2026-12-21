-- Épica #15149 (ADR-0067) — Catálogo de Drives de secretarías: `flito_drive_conexiones`. Esquema Drizzle:
-- `schema/flito-drives-secretarias.ts`. Diseño: docs/diseno/epica-15149-catalogo-drives-secretarias.md.
--
-- Una fila por carpeta de secretaría (Google Drive u OneDrive). SIN columna de conceptos (D10: el OCR clasifica derecho/impuesto).
-- `modo_acceso` (D12): `identidad_flito` = identidad global de FLITO (SA Google / app Entra `ONEDRIVE_*`), sin secreto en la fila;
-- `credenciales_propias` = el secreto que entregó la secretaría, CIFRADO con AES-256-GCM y la llave dedicada `DRIVES_ENC_KEY`
-- en `credenciales_cifradas` (un solo bytea: versión | iv | tag | cifrado). Nunca sale del API: la UI solo ve «configurada».
-- `automatico` (D9): switch por fila; `hora_fija` (hora Bogotá 0–23) o `intervalo` (15–1440 min). `auto_arrancado_en`: el primer
-- encendido ya marcó como `omitido` los PDF existentes (sin OCR). `last_error_code`: código corto, sin PII.
--
-- La carpeta (organismo + proveedor + carpeta) es única: no se da de alta dos veces. El seed de Medellín NO va en SQL (el SQL no
-- puede leer `GOOGLE_DRIVE_FOLDER_ID`): lo hace el arranque del API, una sola vez (`sembrarConexionMedellin`).
-- Idempotente: CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE). El runner la aplica en una transacción.

CREATE TABLE IF NOT EXISTS flito_drive_conexiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  etiqueta varchar(120) NOT NULL,
  organismo_codigo varchar(5) NOT NULL,
  proveedor varchar(20) NOT NULL,
  modo_acceso varchar(32) NOT NULL DEFAULT 'identidad_flito',
  credenciales_cifradas bytea,
  estado varchar(20) NOT NULL DEFAULT 'activa',
  google_folder_id varchar(128),
  onedrive_site_id varchar(256),
  onedrive_drive_id varchar(128),
  onedrive_item_id varchar(128),
  onedrive_web_url text,
  automatico boolean NOT NULL DEFAULT false,
  auto_modo varchar(20),
  auto_hora smallint,
  auto_intervalo_minutos integer,
  auto_arrancado_en timestamptz,
  last_poll_at timestamptz,
  last_error_code varchar(40),
  creado_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  actualizado_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_drive_conexiones_organismo CHECK (organismo_codigo ~ '^[0-9]{5}$'),
  CONSTRAINT ck_flito_drive_conexiones_proveedor CHECK (proveedor IN ('google', 'onedrive')),
  CONSTRAINT ck_flito_drive_conexiones_modo_acceso CHECK (modo_acceso IN ('identidad_flito', 'credenciales_propias')),
  CONSTRAINT ck_flito_drive_conexiones_estado CHECK (estado IN ('activa', 'pausada', 'error_acceso')),
  CONSTRAINT ck_flito_drive_conexiones_carpeta CHECK (
    (proveedor <> 'google' OR google_folder_id IS NOT NULL)
    AND (proveedor <> 'onedrive' OR (onedrive_drive_id IS NOT NULL AND onedrive_item_id IS NOT NULL))),
  CONSTRAINT ck_flito_drive_conexiones_credenciales CHECK ((modo_acceso = 'credenciales_propias') = (credenciales_cifradas IS NOT NULL)),
  CONSTRAINT ck_flito_drive_conexiones_auto_modo CHECK (auto_modo IS NULL OR auto_modo IN ('hora_fija', 'intervalo')),
  CONSTRAINT ck_flito_drive_conexiones_auto_hora CHECK (auto_hora IS NULL OR auto_hora BETWEEN 0 AND 23),
  CONSTRAINT ck_flito_drive_conexiones_auto_intervalo CHECK (auto_intervalo_minutos IS NULL OR auto_intervalo_minutos BETWEEN 15 AND 1440),
  CONSTRAINT ck_flito_drive_conexiones_auto_coherente CHECK (NOT automatico
    OR (auto_modo = 'hora_fija' AND auto_hora IS NOT NULL)
    OR (auto_modo = 'intervalo' AND auto_intervalo_minutos IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_drive_conexiones_carpeta
  ON flito_drive_conexiones (organismo_codigo, proveedor, coalesce(google_folder_id, ''), coalesce(onedrive_item_id, ''));
-- El cron elige las activas con automático que ya tocan por hora o intervalo.
CREATE INDEX IF NOT EXISTS idx_flito_drive_conexiones_automaticas
  ON flito_drive_conexiones (last_poll_at) WHERE estado = 'activa' AND automatico;
CREATE INDEX IF NOT EXISTS idx_flito_drive_conexiones_organismo
  ON flito_drive_conexiones (organismo_codigo);
