-- 0373_flito_logistica_motivos_viaje.sql
-- Épica #15055, B3 — ADR-0065: catálogo único «Motivos de viaje» y viajes adicionales con causal y gestor.
-- Autor: equipo FLITO.
--
-- Qué hace:
--   1. `flito_logistica_motivos_llegada` marca dónde se usa cada motivo (`usa_en_llegada`, `usa_en_viaje_adicional`) y si
--      pide texto (`exige_detalle`). Todo lo que ya existe queda «solo al pasar por FLIT». La tabla conserva su nombre.
--   2. Las cuatro causales de viaje adicional entran al catálogo. Un motivo que ya se llame igual se ADOPTA (mismo id):
--      si estaba activo sirve para los dos usos; si estaba inactivo se reactiva solo para viajes adicionales.
--   3. `flito_tramite_viajes_logistica` guarda la causal del catálogo y quién hace el viaje (proveedor o tercero).
--   4. La función `logistica.motivos.gestionar` cambia de descripción (la 0370 ya está aplicada y no se edita). La clave,
--      el nombre y el reparto de roles no cambian.
--   5. Se detiene si alguna causal tiene el nombre de un motivo del sistema: no se puede adoptar.
--
-- Reglas:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Lo ya registrado no se toca: `motivo` conserva su clave; `motivo_id` y `gestor` quedan en NULL (ADR-0065, P10).
--   - Idempotente. Las causales se siembran UNA vez (cuando ningún motivo sirve aún para viajes adicionales): una segunda
--     corrida no deshace lo que Operaciones haya renombrado, desactivado o cambiado de uso desde la pantalla.
--   - `CHECK (valor >= 0)` no cambia: puede haber viajes viejos en cero. La regla nueva vive en el servicio.

SET LOCAL lock_timeout = '30s';

-- ---------------------------------------------------------------------------
-- 1. Dónde se usa cada motivo
-- ---------------------------------------------------------------------------
ALTER TABLE flito_logistica_motivos_llegada
  ADD COLUMN IF NOT EXISTS usa_en_llegada boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS usa_en_viaje_adicional boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS exige_detalle boolean NOT NULL DEFAULT false;

DO $usos_0373$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'flito_logistica_motivos_llegada'::regclass AND conname = 'ck_flito_log_motivos_uso') THEN
    ALTER TABLE flito_logistica_motivos_llegada ADD CONSTRAINT ck_flito_log_motivos_uso
      CHECK (usa_en_llegada OR usa_en_viaje_adicional);
  END IF;
  -- Los del sistema son de los tramos automáticos: siempre «al pasar por FLIT» y nunca en un viaje adicional.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'flito_logistica_motivos_llegada'::regclass AND conname = 'ck_flito_log_motivos_sistema_uso') THEN
    ALTER TABLE flito_logistica_motivos_llegada ADD CONSTRAINT ck_flito_log_motivos_sistema_uso
      CHECK (clave IS NULL OR (usa_en_llegada AND NOT usa_en_viaje_adicional));
  END IF;
END $usos_0373$;

-- ---------------------------------------------------------------------------
-- 2. Las cuatro causales de viaje adicional
-- ---------------------------------------------------------------------------
INSERT INTO flito_logistica_motivos_llegada AS m (nombre, orden, usa_en_llegada, usa_en_viaje_adicional, exige_detalle)
SELECT v.nombre, v.orden, false, true, v.exige_detalle
  FROM (VALUES
    ('Devolución', 60, false),
    ('Segunda entrega', 70, false),
    ('Documento faltante', 80, false),
    ('Otro', 90, true)
  ) AS v(nombre, orden, exige_detalle)
 WHERE NOT EXISTS (SELECT 1 FROM flito_logistica_motivos_llegada x WHERE x.usa_en_viaje_adicional)
ON CONFLICT (lower(nombre)) DO UPDATE SET
  usa_en_llegada = m.usa_en_llegada AND m.activo,
  usa_en_viaje_adicional = true,
  activo = true,
  exige_detalle = EXCLUDED.exige_detalle,
  updated_at = now()
  WHERE m.clave IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Causal y gestor del viaje adicional
-- ---------------------------------------------------------------------------
ALTER TABLE flito_tramite_viajes_logistica
  ADD COLUMN IF NOT EXISTS motivo_id uuid REFERENCES flito_logistica_motivos_llegada(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS gestor varchar(10),
  ADD COLUMN IF NOT EXISTS proveedor_logistica_id uuid REFERENCES flito_proveedores_logistica(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS transportadora varchar(120);

-- El código nuevo no escribe `motivo`; un pod viejo, durante el despliegue, escribe solo `motivo`.
ALTER TABLE flito_tramite_viajes_logistica ALTER COLUMN motivo DROP NOT NULL;

DO $gestor_0373$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'flito_tramite_viajes_logistica'::regclass AND conname = 'flito_tramite_viajes_log_causal_chk') THEN
    ALTER TABLE flito_tramite_viajes_logistica ADD CONSTRAINT flito_tramite_viajes_log_causal_chk
      CHECK (motivo_id IS NOT NULL OR motivo IS NOT NULL);
  END IF;
  -- `gestor IS NOT NULL AND …`: sin eso, un gestor NULL con proveedor daría NULL y el CHECK lo dejaría pasar.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'flito_tramite_viajes_logistica'::regclass AND conname = 'flito_tramite_viajes_log_gestor_chk') THEN
    ALTER TABLE flito_tramite_viajes_logistica ADD CONSTRAINT flito_tramite_viajes_log_gestor_chk CHECK (
      (gestor IS NULL AND proveedor_logistica_id IS NULL AND transportadora IS NULL)
      OR (gestor IS NOT NULL AND gestor = 'proveedor' AND proveedor_logistica_id IS NOT NULL AND transportadora IS NULL)
      OR (gestor IS NOT NULL AND gestor = 'tercero' AND proveedor_logistica_id IS NULL AND btrim(coalesce(transportadora, '')) <> ''));
  END IF;
END $gestor_0373$;

CREATE INDEX IF NOT EXISTS idx_flito_tramite_viajes_log_prov_mes ON flito_tramite_viajes_logistica (proveedor_logistica_id, registrado_en);
CREATE INDEX IF NOT EXISTS idx_flito_tramite_viajes_log_motivo ON flito_tramite_viajes_logistica (motivo_id);

-- ---------------------------------------------------------------------------
-- 4. Descripción de la función
-- ---------------------------------------------------------------------------
-- Forma canónica que lee `__tests__/helpers/permisos-seed-sql.ts` (`bloquesUpdateNombre`, como la 0370).
UPDATE permisos_funciones SET nombre_negocio = 'Gestionar catálogos de Logística', descripcion = 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.'
  WHERE codigo = 'logistica.motivos.gestionar' AND (nombre_negocio, descripcion) IS DISTINCT FROM ('Gestionar catálogos de Logística', 'Crear, editar y activar o desactivar los catálogos de Logística: motivos de viaje y documentos que se recogen. No se borra: el histórico los conserva.');

-- ---------------------------------------------------------------------------
-- 5. Ninguna causal puede ser un motivo del sistema
-- ---------------------------------------------------------------------------
DO $verificar_0373$
DECLARE
  tomadas text;
BEGIN
  SELECT string_agg(m.nombre, ', ' ORDER BY m.nombre) INTO tomadas
    FROM flito_logistica_motivos_llegada m
   WHERE m.clave IS NOT NULL
     AND lower(m.nombre) IN (SELECT lower(v.nombre) FROM (VALUES ('Devolución'), ('Segunda entrega'), ('Documento faltante'), ('Otro')) AS v(nombre));
  IF tomadas IS NOT NULL THEN
    RAISE EXCEPTION '0373: estas causales de viaje tienen el nombre de un motivo del sistema y no se pueden adoptar: %', tomadas;
  END IF;
END $verificar_0373$;
