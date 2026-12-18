-- 0380_flito_envio_soportes_manual_pills.sql
-- Bug #15151 — envío manual: tipos/destinatarios del body, empaquetado y defaults en config.
-- Sin BEGIN/COMMIT: el runner envuelve el archivo. Idempotente.

ALTER TABLE flito_envio_soportes_config
  ADD COLUMN IF NOT EXISTS empaquetado_manual_defecto varchar(32) NOT NULL DEFAULT 'un_correo_por_tramite';

DO $$ BEGIN
  ALTER TABLE flito_envio_soportes_config
    ADD CONSTRAINT ck_flito_envio_soportes_config_empaquetado
    CHECK (empaquetado_manual_defecto IN ('un_correo_por_tramite', 'un_correo_varios_tramites'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE flito_envio_soportes_outbox
  ADD COLUMN IF NOT EXISTS tipos_soporte text[];

ALTER TABLE flito_envio_soportes_outbox
  ADD COLUMN IF NOT EXISTS destinatarios_override jsonb;

ALTER TABLE flito_envio_soportes_outbox
  ADD COLUMN IF NOT EXISTS tramites_agrupados uuid[];

DO $$ BEGIN
  ALTER TABLE flito_envio_soportes_outbox
    ADD CONSTRAINT ck_flito_envio_soportes_outbox_tipos_manual
    CHECK (
      tipos_soporte IS NULL
      OR (
        cardinality(tipos_soporte) BETWEEN 1 AND 3
        AND tipos_soporte <@ ARRAY['soat', 'impuesto', 'derecho_transito']::text[]
      )
    );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;