-- 0365_flito_cliente_direcciones.sql
-- Épica #15021 (bloque 4, diseño §5.4; UX `docs/ux/logistica-direcciones-15021.md` §3 y §13) — la libreta de
-- direcciones de entrega por compañía y la copia de la dirección elegida al acta del tramo. Esquema Drizzle:
-- `schema/flito-logistica-direcciones.ts` y `schema/flito-logistica.ts` (columnas del acta).
--
-- 1. `flito_cliente_direcciones`: una libreta por compañía. Baja lógica (`activa`): nunca se borra. A lo sumo una
--    predeterminada activa, y el alias es único entre las activas sin distinguir mayúsculas. Los dos son índices únicos
--    PARCIALES y viven solo aquí (el de alias, además, es de expresión). El tope de 50 activas lo aplica el servicio.
-- 2. `flito_logistica_actas` gana la copia de la dirección elegida: municipio, indicaciones, teléfono del contacto y
--    `direccion_id`, informativa: FK solo SQL con ON DELETE SET NULL (el acta no depende de la libreta, que además
--    nunca se borra). `direccion_entrega` y `contacto_nombre` ya existían. El índice parcial de `direccion_id` cubre
--    la FK sin pesar sobre las actas sin dirección de la libreta.
-- PII (regla 16): `contacto_nombre` y `contacto_telefono` de la libreta, y `contacto_telefono` del acta, son datos
-- personales opcionales.
-- Idempotente (P6): CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE, precedente 0352 / 0359), ADD COLUMN
-- IF NOT EXISTS y la FK del acta con DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT. El runner aplica el fichero en una
-- transacción: no abre ninguna propia.

-- 1. La libreta.
CREATE TABLE IF NOT EXISTS flito_cliente_direcciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  alias varchar(80) NOT NULL,
  direccion varchar(300) NOT NULL,
  municipio varchar(120) NOT NULL,
  indicaciones varchar(300),
  contacto_nombre varchar(150),
  contacto_telefono varchar(30),
  predeterminada boolean NOT NULL DEFAULT false,
  activa boolean NOT NULL DEFAULT true,
  creado_por_id integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_cli_dir_alias CHECK (btrim(alias) <> ''),
  CONSTRAINT ck_flito_cli_dir_direccion CHECK (btrim(direccion) <> ''),
  CONSTRAINT ck_flito_cli_dir_municipio CHECK (btrim(municipio) <> ''),
  -- Desactivar la predeterminada le quita la marca en la misma transacción (UX §13 P3): la base lo exige.
  CONSTRAINT ck_flito_cli_dir_predeterminada_activa CHECK (NOT predeterminada OR activa)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_cli_dir_predeterminada
  ON flito_cliente_direcciones (compania_id) WHERE predeterminada AND activa;
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_cli_dir_alias
  ON flito_cliente_direcciones (compania_id, lower(alias)) WHERE activa;
CREATE INDEX IF NOT EXISTS idx_flito_cli_dir_compania
  ON flito_cliente_direcciones (compania_id, activa);

-- 2. La copia en el acta.
ALTER TABLE flito_logistica_actas ADD COLUMN IF NOT EXISTS direccion_id uuid;
ALTER TABLE flito_logistica_actas ADD COLUMN IF NOT EXISTS direccion_municipio varchar(120);
ALTER TABLE flito_logistica_actas ADD COLUMN IF NOT EXISTS direccion_indicaciones varchar(300);
ALTER TABLE flito_logistica_actas ADD COLUMN IF NOT EXISTS contacto_telefono varchar(30);

ALTER TABLE flito_logistica_actas DROP CONSTRAINT IF EXISTS fk_flito_log_actas_direccion;
ALTER TABLE flito_logistica_actas ADD CONSTRAINT fk_flito_log_actas_direccion
  FOREIGN KEY (direccion_id) REFERENCES flito_cliente_direcciones(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_flito_log_actas_direccion
  ON flito_logistica_actas (direccion_id) WHERE direccion_id IS NOT NULL;
