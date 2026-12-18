-- 0386_flito_envio_soportes_multi_programacion_ot.sql
-- Bug #15200 / ADR-0066 — multi-programación (linea_id), origen organismo, correo OT,
-- outbox/corridas por config_id. El diseño nombró 0381; ese número ya lo ocupa
-- 0381_flito_outlook_config.sql en develop → siguiente libre 0386.
-- Idempotente. Sin BEGIN/COMMIT: el runner envuelve el archivo.

-- ─── 1. Correo de envío de soportes en organismos de tránsito ────────────────
ALTER TABLE organismos_transito_config
  ADD COLUMN IF NOT EXISTS correo_envio_soportes varchar(254);

-- ─── 2. Config: línea de programación + nombre + organismos ──────────────────
ALTER TABLE flito_envio_soportes_config
  ADD COLUMN IF NOT EXISTS linea_id uuid;

ALTER TABLE flito_envio_soportes_config
  ADD COLUMN IF NOT EXISTS nombre varchar(120);

ALTER TABLE flito_envio_soportes_config
  ADD COLUMN IF NOT EXISTS organismos_codigos text[] NOT NULL DEFAULT '{}'::text[];

-- Backfill: cada versión histórica/abierta es su propia línea (comportamiento 1:1 hasta que creen otra).
UPDATE flito_envio_soportes_config
SET linea_id = id
WHERE linea_id IS NULL;

ALTER TABLE flito_envio_soportes_config
  ALTER COLUMN linea_id SET NOT NULL;

-- Una abierta por línea (reemplaza una abierta por compañía).
DROP INDEX IF EXISTS uq_flito_envio_soportes_config_abierta;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_config_linea_abierta
  ON flito_envio_soportes_config (linea_id)
  WHERE vigente_hasta IS NULL;

CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_config_abiertas
  ON flito_envio_soportes_config (compania_id)
  WHERE vigente_hasta IS NULL;

-- Orígenes: + organismo. libre puede ir en Para y CC; organismo/comprador/compania disjuntos entre roles.
ALTER TABLE flito_envio_soportes_config
  DROP CONSTRAINT IF EXISTS ck_flito_envio_soportes_config_origenes;

ALTER TABLE flito_envio_soportes_config
  ADD CONSTRAINT ck_flito_envio_soportes_config_origenes CHECK (
    cardinality(para_origenes) >= 1
    AND para_origenes <@ ARRAY['comprador','compania','libre','organismo']::text[]
    AND cc_origenes <@ ARRAY['comprador','compania','libre','organismo']::text[]
    AND NOT (array_remove(para_origenes, 'libre') && cc_origenes)
  );

-- Sin duplicados: Zod/servicio (PG no admite subconsultas en CHECK). Tope + coherencia origen.
ALTER TABLE flito_envio_soportes_config
  DROP CONSTRAINT IF EXISTS ck_flito_envio_soportes_config_organismos;

ALTER TABLE flito_envio_soportes_config
  ADD CONSTRAINT ck_flito_envio_soportes_config_organismos CHECK (
    cardinality(organismos_codigos) <= 50
    AND (
      ('organismo' = ANY(para_origenes) OR 'organismo' = ANY(cc_origenes))
      = (cardinality(organismos_codigos) > 0)
    )
  );

-- ─── 3. Outbox: config_id + uniques pendiente (con/sin config) ────────────────
ALTER TABLE flito_envio_soportes_outbox
  ADD COLUMN IF NOT EXISTS config_id uuid;

DO $$ BEGIN
  ALTER TABLE flito_envio_soportes_outbox
    ADD CONSTRAINT fk_flito_envio_soportes_outbox_config
    FOREIGN KEY (config_id) REFERENCES flito_envio_soportes_config(id) ON DELETE RESTRICT;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Pendientes actuales: si hay exactamente una config abierta de la compañía, anclarla.
UPDATE flito_envio_soportes_outbox o
SET config_id = c.id
FROM flito_envio_soportes_config c
WHERE o.config_id IS NULL
  AND o.estado = 'pendiente'
  AND c.compania_id = o.compania_id
  AND c.vigente_hasta IS NULL
  AND (
    SELECT count(*)::int
    FROM flito_envio_soportes_config c2
    WHERE c2.compania_id = o.compania_id
      AND c2.vigente_hasta IS NULL
  ) = 1;

DROP INDEX IF EXISTS uq_flito_envio_soportes_outbox_pendiente;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_outbox_pendiente_config
  ON flito_envio_soportes_outbox (tramite_id, config_id)
  WHERE estado = 'pendiente' AND config_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_outbox_pendiente_manual
  ON flito_envio_soportes_outbox (tramite_id, compania_id)
  WHERE estado = 'pendiente' AND config_id IS NULL;

-- ─── 4. Corridas: slot por (config_id, dia, hora) ─────────────────────────────
DROP INDEX IF EXISTS uq_flito_envio_soportes_corridas_slot;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_corridas_slot
  ON flito_envio_soportes_corridas (config_id, dia, hora);

-- ─── 5. Idempotencia registro automático por config ───────────────────────────
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_reg_idempotencia_config
  ON flito_envio_soportes_registro (tramite_id, config_id, firma_soportes)
  WHERE resultado = 'enviado' AND modo = 'real' AND config_id IS NOT NULL;
