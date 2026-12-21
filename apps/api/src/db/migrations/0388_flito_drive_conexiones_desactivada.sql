-- Épica #15149 — Soft-delete de conexiones Drive: estado `desactivada` + índice único parcial de carpeta.
-- Las desactivadas salen del catálogo operativo; el historial se conserva; la misma carpeta puede volver a darse de alta.
-- Idempotente: DROP CONSTRAINT/INDEX IF EXISTS + ADD/CREATE IF NOT EXISTS.

ALTER TABLE flito_drive_conexiones DROP CONSTRAINT IF EXISTS ck_flito_drive_conexiones_estado;
ALTER TABLE flito_drive_conexiones
  ADD CONSTRAINT ck_flito_drive_conexiones_estado
  CHECK (estado IN ('activa', 'pausada', 'error_acceso', 'desactivada'));

DROP INDEX IF EXISTS uq_flito_drive_conexiones_carpeta;
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_drive_conexiones_carpeta
  ON flito_drive_conexiones (organismo_codigo, proveedor, coalesce(google_folder_id, ''), coalesce(onedrive_item_id, ''))
  WHERE estado <> 'desactivada';
