-- Épica #15149 (ADR-0067 D14) — Subcarpetas del catálogo de Drives: registro de carpetas por conexión (anclaje de
-- seguridad, exclusiones del automático, línea base), sello de arranque de subcarpetas y carpeta del archivo en el ledger.
-- Idempotente. Sin backfill: subcarpetas_arrancado_en nace NULL y el cron re-baselina solo cada conexión (RN-DRVC-8).
CREATE TABLE IF NOT EXISTS flito_drive_carpetas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conexion_id uuid NOT NULL REFERENCES flito_drive_conexiones(id) ON DELETE CASCADE,
  proveedor_carpeta_id varchar(128) NOT NULL,
  padre_id uuid REFERENCES flito_drive_carpetas(id) ON DELETE CASCADE,
  profundidad smallint NOT NULL,
  nombre varchar(255) NOT NULL,
  ruta_proveedor text,
  excluida boolean NOT NULL DEFAULT false,
  excluida_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  excluida_en timestamptz,
  linea_base_en timestamptz,
  listada_en timestamptz,
  vista_en timestamptz NOT NULL DEFAULT now(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_drive_carpetas_conexion_carpeta UNIQUE (conexion_id, proveedor_carpeta_id),
  CONSTRAINT ck_flito_drive_carpetas_raiz CHECK ((padre_id IS NULL) = (profundidad = 0)),
  CONSTRAINT ck_flito_drive_carpetas_profundidad CHECK (profundidad BETWEEN 0 AND 64),
  CONSTRAINT ck_flito_drive_carpetas_excluida_no_raiz CHECK (NOT excluida OR profundidad > 0),
  CONSTRAINT ck_flito_drive_carpetas_excluida_coherente CHECK (excluida = (excluida_en IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_drive_carpetas_raiz ON flito_drive_carpetas (conexion_id) WHERE padre_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_drive_carpetas_padre ON flito_drive_carpetas (padre_id);
CREATE INDEX IF NOT EXISTS idx_flito_drive_carpetas_excluidas ON flito_drive_carpetas (conexion_id) WHERE excluida;

ALTER TABLE flito_drive_conexiones ADD COLUMN IF NOT EXISTS subcarpetas_arrancado_en timestamptz;

ALTER TABLE flito_drive_archivos_procesados
  ADD COLUMN IF NOT EXISTS carpeta_id uuid REFERENCES flito_drive_carpetas(id) ON DELETE SET NULL;
ALTER TABLE flito_drive_archivos_procesados ADD COLUMN IF NOT EXISTS carpeta_ruta varchar(500);
CREATE INDEX IF NOT EXISTS idx_flito_drive_archivos_carpeta
  ON flito_drive_archivos_procesados (carpeta_id) WHERE carpeta_id IS NOT NULL;
