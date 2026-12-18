-- Épica #15149 (ADR-0067) — Delta de `procesamiento_cuentas`: `drive_conexion_id` traza el consolidado de derechos hasta la
-- conexión del catálogo (`flito_drive_conexiones`). ON DELETE SET NULL: borrar la conexión no borra la traza. Las filas
-- históricas quedan en NULL (no se rellenan). Esquema Drizzle: `schema/nucleo.ts`. Idempotente.

ALTER TABLE procesamiento_cuentas
  ADD COLUMN IF NOT EXISTS drive_conexion_id uuid REFERENCES flito_drive_conexiones(id) ON DELETE SET NULL;
