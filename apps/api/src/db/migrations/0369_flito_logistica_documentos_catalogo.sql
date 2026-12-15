-- 0369_flito_logistica_documentos_catalogo.sql
-- Épica #15055, B1a — ADR-0063 (rev. 2): catálogo de documentos que se recogen.
-- Autor: equipo FLITO.
--
-- Qué hace:
--   1. Tabla `flito_logistica_documentos_catalogo` (clave inmutable, nombre, activo, por_defecto, es_sistema, orden).
--   2. Semillas del sistema: `licencia_transito` (activa, por defecto, orden 10) y `placa` (activa, no por defecto,
--      orden 20); `otro` («Otro documento (histórico)», inactiva) SOLO si hay filas con ese tipo.
--   3. `flito_logistica_documentos.tipo` y `flito_logistica_recogida_items.tipo_documento` pasan del enum
--      `flito_logistica_tipo_doc` a varchar(40) (solo si aún son del enum). Antes se retira el CHECK
--      `ck_flito_log_rec_items_tipo` (0359), que compara con literales del enum: lo sustituye la FK. Los únicos
--      `uq_flito_log_doc_tramite_tipo` y `uq_flito_log_doc_vehiculo_pendiente` los reconstruye el propio ALTER.
--   4. FKs por clave al catálogo (RESTRICT en UPDATE y DELETE) y sus índices.
--   5. DROP TYPE del enum, que ya no tipa ninguna columna.
--   6. La función `logistica.motivos.gestionar` pasa a llamarse «Gestionar catálogos de Logística» (la 0285 ya está
--      aplicada y no se edita). La clave y el reparto de roles no cambian.
--
-- Reglas:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: IF NOT EXISTS en tabla e índices, ON CONFLICT en semillas, conversión y FKs guardadas por catálogo
--     del sistema, DROP ... IF EXISTS. La segunda corrida no cambia nada.
--   - Las dos tablas se reescriben (ALTER ... TYPE). Son pequeñas; en PDN hay pg_dump previo.

-- ---------------------------------------------------------------------------
-- 1. Catálogo
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS flito_logistica_documentos_catalogo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clave varchar(40) NOT NULL,
  nombre varchar(120) NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  por_defecto boolean NOT NULL DEFAULT false,
  es_sistema boolean NOT NULL DEFAULT false,
  orden integer NOT NULL DEFAULT 0,
  creado_por_id integer REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_log_doc_cat_clave UNIQUE (clave),
  CONSTRAINT ck_flito_log_doc_cat_clave CHECK (clave ~ '^[a-z0-9_]{1,40}$'),
  -- Una entrada inactiva no es por defecto (ADR-0063 rev. 2, decisión 3).
  CONSTRAINT ck_flito_log_doc_cat_defecto_activo CHECK (NOT por_defecto OR activo)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_doc_cat_nombre ON flito_logistica_documentos_catalogo (lower(nombre));
CREATE INDEX IF NOT EXISTS idx_flito_log_doc_cat_activo_orden ON flito_logistica_documentos_catalogo (activo, orden);

-- ---------------------------------------------------------------------------
-- 2. Semillas
-- ---------------------------------------------------------------------------
INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, es_sistema, orden) VALUES
  ('licencia_transito', 'Licencia de tránsito', true, true, true, 10),
  ('placa', 'Placa', true, false, true, 20)
ON CONFLICT (clave) DO NOTHING;

-- `tipo::text`: vale con la columna aún en el enum y ya en varchar.
INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, por_defecto, es_sistema, orden)
SELECT 'otro', 'Otro documento (histórico)', false, false, true, 90
WHERE EXISTS (SELECT 1 FROM flito_logistica_documentos WHERE tipo::text = 'otro')
   OR EXISTS (SELECT 1 FROM flito_logistica_recogida_items WHERE tipo_documento::text = 'otro')
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Del enum a varchar(40)
-- ---------------------------------------------------------------------------
ALTER TABLE flito_logistica_recogida_items DROP CONSTRAINT IF EXISTS ck_flito_log_rec_items_tipo;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'flito_logistica_documentos'
                AND column_name = 'tipo' AND udt_name = 'flito_logistica_tipo_doc') THEN
    ALTER TABLE flito_logistica_documentos ALTER COLUMN tipo TYPE varchar(40) USING tipo::text;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = current_schema() AND table_name = 'flito_logistica_recogida_items'
                AND column_name = 'tipo_documento' AND udt_name = 'flito_logistica_tipo_doc') THEN
    ALTER TABLE flito_logistica_recogida_items ALTER COLUMN tipo_documento TYPE varchar(40) USING tipo_documento::text;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. FKs por clave
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flito_log_doc_catalogo') THEN
    ALTER TABLE flito_logistica_documentos ADD CONSTRAINT fk_flito_log_doc_catalogo
      FOREIGN KEY (tipo) REFERENCES flito_logistica_documentos_catalogo (clave) ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flito_log_rec_items_catalogo') THEN
    ALTER TABLE flito_logistica_recogida_items ADD CONSTRAINT fk_flito_log_rec_items_catalogo
      FOREIGN KEY (tipo_documento) REFERENCES flito_logistica_documentos_catalogo (clave) ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_flito_log_doc_tipo ON flito_logistica_documentos (tipo);
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_items_tipo ON flito_logistica_recogida_items (tipo_documento);

-- ---------------------------------------------------------------------------
-- 5. El enum ya no tipa ninguna columna
-- ---------------------------------------------------------------------------
DROP TYPE IF EXISTS flito_logistica_tipo_doc;

-- ---------------------------------------------------------------------------
-- 6. Nombre visible de la función (ADR-0063 Q3)
-- ---------------------------------------------------------------------------
-- Forma canónica que lee `__tests__/helpers/permisos-seed-sql.ts` (`bloquesUpdateNombre`, molde HU #13421).
UPDATE permisos_funciones SET nombre_negocio = 'Gestionar catálogos de Logística', descripcion = 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de llegada a FLIT y documentos que se recogen. No se borra: el histórico los conserva.'
  WHERE codigo = 'logistica.motivos.gestionar' AND (nombre_negocio, descripcion) IS DISTINCT FROM ('Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de llegada a FLIT y documentos que se recogen. No se borra: el histórico los conserva.');
