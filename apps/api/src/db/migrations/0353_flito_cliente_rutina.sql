-- Épica #14911 (ADR-0061, PR b) — «Su día en Operaciones» de la ficha Cliente 360 (§2.8, Opción 2). Contract-first (B0).
-- Esquema Drizzle: `schema/flito-clientes-360.ts`.
--
-- `flito_cliente_rutina`: las filas que escribe Operaciones (hora Bogotá · tarea · responsable flito|operaciones ·
-- orden), con auditoría y borrado lógico. Las filas «FLITO lo hace» NO se guardan: se derivan en lectura de la
-- configuración real. El tope de filas por compañía lo aplica el servicio. FK ON DELETE RESTRICT.
-- Idempotente: CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE). Número provisional.

CREATE TABLE IF NOT EXISTS flito_cliente_rutina (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  hora time NOT NULL,
  tarea varchar(160) NOT NULL,
  responsable varchar(12) NOT NULL,
  orden smallint NOT NULL DEFAULT 0,
  creado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  eliminado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  eliminado_en timestamptz,
  CONSTRAINT ck_flito_cliente_rutina_tarea CHECK (btrim(tarea) <> ''),
  CONSTRAINT ck_flito_cliente_rutina_responsable CHECK (responsable IN ('flito','operaciones')),
  CONSTRAINT ck_flito_cliente_rutina_orden CHECK (orden >= 0)
);
CREATE INDEX IF NOT EXISTS idx_flito_cliente_rutina_compania
  ON flito_cliente_rutina (compania_id, hora, orden) WHERE eliminado_en IS NULL;
