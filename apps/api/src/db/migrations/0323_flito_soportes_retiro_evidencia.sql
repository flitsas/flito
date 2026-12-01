-- 0323_flito_soportes_retiro_evidencia.sql
-- Épica #14783 «Reemplazar o eliminar un soporte y conservar el anterior» — ADR-0052, diseño
-- docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Modelo de datos». Autor: equipo FLITO.
--
-- Retiro de soportes con evidencia:
--   - Columnas de retiro en flito_soportes (retirado_en, retirado_por_id, retiro_accion), SEPARADAS de `descartado`:
--     vigente = `descartado = false AND retirado_en IS NULL` (helper `soporteVigente()` del API). CHECK de coherencia.
--   - Tabla flito_soporte_evidencias, listada por registro padre (exactamente uno de soat/impuesto/derecho). `via`
--     distingue el retiro por Reemplazar/Eliminar ('cambio') del retiro al reversar el estado ('reversa', solo
--     'eliminado'). `ya_enviado_a_flit` (D2): el pago/caja retirado ya estaba en FLIT. El motivo opcional NO se guarda
--     aquí: va al historial/audit. Sin PII del titular.
-- Reglas: sin BEGIN/COMMIT (lo envuelve el runner); idempotente (IF NOT EXISTS / pg_constraint); sin backfill.

ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retirado_en timestamptz;
ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retirado_por_id integer REFERENCES users(id);
ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retiro_accion varchar(12);

DO $retiro_0323$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_soportes_retiro_chk') THEN
    -- NOT VALID + VALIDATE: el runner aplica el archivo en UNA transacción, así que el lock del ADD CONSTRAINT se
    -- mantiene hasta el COMMIT (el par no lo acorta). Es seguro igual: las columnas son nuevas y valen NULL en todas
    -- las filas, así que el VALIDATE no encuentra nada que rechazar.
    -- `retiro_accion IS NOT NULL` explícito: sin él, `NULL IN (…)` deja la rama en NULL y un CHECK NULL PASA.
    ALTER TABLE flito_soportes ADD CONSTRAINT flito_soportes_retiro_chk CHECK (
      (retirado_en IS NULL AND retiro_accion IS NULL AND retirado_por_id IS NULL)
      OR (retirado_en IS NOT NULL AND retiro_accion IS NOT NULL AND retiro_accion IN ('reemplazado', 'eliminado'))) NOT VALID;
    ALTER TABLE flito_soportes VALIDATE CONSTRAINT flito_soportes_retiro_chk;
  END IF;
END $retiro_0323$;

CREATE TABLE IF NOT EXISTS flito_soporte_evidencias (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accion              varchar(12)  NOT NULL CONSTRAINT flito_soporte_evid_accion_chk CHECK (accion IN ('reemplazado', 'eliminado')),
  tipo                varchar(40)  NOT NULL,
  soporte_anterior_id uuid         NOT NULL REFERENCES flito_soportes(id) ON DELETE CASCADE,
  soporte_vigente_id  uuid                  REFERENCES flito_soportes(id) ON DELETE CASCADE,
  soat_id             uuid                  REFERENCES flito_soat(id) ON DELETE CASCADE,
  impuesto_id         uuid                  REFERENCES flito_impuestos(id) ON DELETE CASCADE,
  derecho_id          uuid                  REFERENCES flito_derechos_tramite(id) ON DELETE CASCADE,
  contexto            varchar(10)  NOT NULL CONSTRAINT flito_soporte_evid_contexto_chk CHECK (contexto IN ('tramite', 'soat', 'impuesto')),
  via                 varchar(10)  NOT NULL DEFAULT 'cambio',
  ya_enviado_a_flit   boolean      NOT NULL DEFAULT false,
  tramite_id          uuid                  REFERENCES flito_tramites(id) ON DELETE SET NULL,
  nombre_anterior     varchar(300) NOT NULL,
  nombre_vigente      varchar(300),
  usuario_id          integer               REFERENCES users(id),
  usuario_nombre      varchar(150) NOT NULL,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT flito_soporte_evid_via_chk     CHECK (via IN ('cambio', 'reversa') AND (via = 'cambio' OR accion = 'eliminado')),
  CONSTRAINT flito_soporte_evid_padre_chk   CHECK (num_nonnulls(soat_id, impuesto_id, derecho_id) = 1),
  CONSTRAINT flito_soporte_evid_vigente_chk CHECK ((accion = 'reemplazado') = (soporte_vigente_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_soporte_evid_anterior ON flito_soporte_evidencias (soporte_anterior_id);
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_vigente  ON flito_soporte_evidencias (soporte_vigente_id) WHERE soporte_vigente_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_soat     ON flito_soporte_evidencias (soat_id, created_at)     WHERE soat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_impuesto ON flito_soporte_evidencias (impuesto_id, created_at) WHERE impuesto_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_derecho  ON flito_soporte_evidencias (derecho_id, created_at)  WHERE derecho_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_tramite  ON flito_soporte_evidencias (tramite_id)              WHERE tramite_id IS NOT NULL;
