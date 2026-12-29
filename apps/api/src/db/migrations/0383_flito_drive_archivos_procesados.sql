-- Épica #15149 (ADR-0067) — Catálogo de Drives de secretarías: `flito_drive_archivos_procesados` (ledger por archivo). Esquema
-- Drizzle: `schema/flito-drives-secretarias.ts`.
--
-- Idempotencia e historial por (conexión, archivo del proveedor): «visto» = `completado` u `omitido`. Reproceso manual permitido
-- (UPDATE de la misma fila). Para la modal de detalle de archivo (D11): `clasificacion` (derechos | impuestos_suelto |
-- impuestos_consolidado | desconocido), `tamano_bytes` y `tramites` (jsonb array de {placa|null, flitId|null, concepto, resultado};
-- SIN PII cruda ni payload OCR). `resultado_resumen`: conteos. `modificado_por`: nombre visible del Drive (cuasi-PII).
-- `procesamiento_cuentas_id`: solo derechos con consolidado (SET NULL: el ledger sobrevive).
-- Idempotente: CREATE … IF NOT EXISTS. El runner la aplica en una transacción.

CREATE TABLE IF NOT EXISTS flito_drive_archivos_procesados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conexion_id uuid NOT NULL REFERENCES flito_drive_conexiones(id) ON DELETE CASCADE,
  proveedor_file_id varchar(128) NOT NULL,
  nombre_archivo varchar(255),
  concepto varchar(20),
  clasificacion varchar(20),
  estado varchar(20) NOT NULL,
  tamano_bytes bigint,
  content_hash char(64),
  procesamiento_cuentas_id integer REFERENCES procesamiento_cuentas(id) ON DELETE SET NULL,
  resultado_resumen jsonb,
  tramites jsonb,
  error text,
  modificado_por varchar(255),
  drive_modified_time timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_drive_archivos_conexion_archivo UNIQUE (conexion_id, proveedor_file_id),
  CONSTRAINT ck_flito_drive_archivos_estado CHECK (estado IN ('procesando', 'completado', 'error', 'omitido')),
  CONSTRAINT ck_flito_drive_archivos_concepto CHECK (concepto IS NULL OR concepto IN ('derechos', 'impuestos')),
  CONSTRAINT ck_flito_drive_archivos_clasificacion CHECK (clasificacion IS NULL
    OR clasificacion IN ('derechos', 'impuestos_suelto', 'impuestos_consolidado', 'desconocido')),
  CONSTRAINT ck_flito_drive_archivos_hash CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_drive_archivos_tramites CHECK (tramites IS NULL OR jsonb_typeof(tramites) = 'array'),
  CONSTRAINT ck_flito_drive_archivos_tamano CHECK (tamano_bytes IS NULL OR tamano_bytes >= 0)
);

CREATE INDEX IF NOT EXISTS idx_flito_drive_archivos_conexion_creado
  ON flito_drive_archivos_procesados (conexion_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_flito_drive_archivos_estado
  ON flito_drive_archivos_procesados (estado);
