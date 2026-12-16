-- Épica #14712 (ADR-0060 + delta de bloques 1–2) — Envío automático de soportes por correo. Contract-first (bloque 1).
--
-- 1. `clients.correos_envio_soportes text[]` — correos de la compañía (≤ 10). Vacío deshabilita el origen «compañía».
-- 2. `flito_envio_soportes_config` — UNA fila abierta por compañía, con historial (molde `flito_tarifas_vigencias`) y
--    estados activa | en_prueba | pausada. En prueba el único destinatario es `usuario_prueba_id`.
-- 3. `flito_envio_soportes_corridas` — latido del cron: UNIQUE (compañía, día, hora Bogotá).
-- 4. `flito_envio_soportes_outbox` — cola solo con referencias (sin PII ni blobs); una pendiente viva por
--    (trámite, compañía); máx. 5 intentos; `reconocido_*` para los avisos derivados.
-- 5. `flito_envio_soportes_registro` — acta append-only con disparadores (molde 0141/0161 de `siigo_factura_envios`):
--    la única mutación admitida es purgar los destinatarios. `firma_soportes` = idempotencia del envío.
--
-- NO toca `flito_avisos_usuario` (delta D3): los avisos del módulo se derivan en lectura del outbox.
-- Idempotente: ADD COLUMN / CREATE … IF NOT EXISTS, DROP CONSTRAINT/TRIGGER IF EXISTS + ADD/CREATE, CREATE OR REPLACE.

-- 1. Correos de la compañía.
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS correos_envio_soportes text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE clients DROP CONSTRAINT IF EXISTS ck_clients_correos_envio_soportes;
ALTER TABLE clients ADD CONSTRAINT ck_clients_correos_envio_soportes
  CHECK (cardinality(correos_envio_soportes) <= 10);
COMMENT ON COLUMN clients.correos_envio_soportes IS
  'Épica #14712: correos de la compañía para el envío de soportes (máx. 10). Vacío deshabilita el origen compañía.';

-- 2. Config con historial.
CREATE TABLE IF NOT EXISTS flito_envio_soportes_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  -- Toda config nueva arranca en prueba (decisión A2); la regla vive además en `fijarConfigEnvioSoportes`.
  estado varchar(12) NOT NULL DEFAULT 'en_prueba',
  tipos_soporte text[] NOT NULL,
  horas smallint[] NOT NULL,
  para_origenes text[] NOT NULL,
  cc_origenes text[] NOT NULL DEFAULT '{}'::text[],
  para_libres text[] NOT NULL DEFAULT '{}'::text[],
  cc_libres text[] NOT NULL DEFAULT '{}'::text[],
  usuario_prueba_id integer REFERENCES users(id),
  -- Solo el asunto es plantilla de la fila: el cuerpo es fijo de FLITO (decisión D3), no se guarda.
  asunto_plantilla varchar(200) NOT NULL,
  -- Decisión A (histórico): un trámite entra al envío AUTOMÁTICO solo si quedó listo en o después de este instante.
  -- Se fija al crear la primera config de la compañía (en prueba) y se MUEVE al pasar de prueba a activa: al cliente
  -- solo le llega lo que quede listo después de activar. Editar Para/CC/horas/asunto o pausar/reanudar no lo mueve;
  -- se reinicia si la compañía se queda sin config abierta. El manual no lo mira. Lo fija el servicio, no la BD.
  elegible_desde timestamptz NOT NULL DEFAULT now(),
  vigente_desde timestamptz NOT NULL DEFAULT now(),
  vigente_hasta timestamptz,
  fijado_por_id integer REFERENCES users(id),
  fijado_en timestamptz NOT NULL DEFAULT now(),
  cerrado_por_id integer REFERENCES users(id),
  cerrado_en timestamptz,
  CONSTRAINT ck_flito_envio_soportes_config_estado CHECK (estado IN ('activa','en_prueba','pausada')),
  CONSTRAINT ck_flito_envio_soportes_config_prueba CHECK (estado <> 'en_prueba' OR usuario_prueba_id IS NOT NULL),
  CONSTRAINT ck_flito_envio_soportes_config_tipos CHECK (
    cardinality(tipos_soporte) BETWEEN 1 AND 3
    AND tipos_soporte <@ ARRAY['soat','impuesto','derecho_transito']::text[]
  ),
  CONSTRAINT ck_flito_envio_soportes_config_horas CHECK (
    cardinality(horas) BETWEEN 1 AND 24
    AND horas <@ ARRAY[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]::smallint[]
  ),
  -- Orígenes combinables: cada origen va a Para o a CC, nunca a los dos; Para nunca vacío.
  CONSTRAINT ck_flito_envio_soportes_config_origenes CHECK (
    cardinality(para_origenes) >= 1
    AND para_origenes <@ ARRAY['comprador','compania','libre']::text[]
    AND cc_origenes <@ ARRAY['comprador','compania','libre']::text[]
    AND NOT (para_origenes && cc_origenes)
  ),
  -- Texto libre: hasta 10 por rol, sin repetir entre Para y CC, y presente si y solo si el origen «libre» está en ese rol.
  CONSTRAINT ck_flito_envio_soportes_config_libres CHECK (
    cardinality(para_libres) <= 10
    AND cardinality(cc_libres) <= 10
    AND NOT (para_libres && cc_libres)
    AND (('libre' = ANY(para_origenes)) = (cardinality(para_libres) > 0))
    AND (('libre' = ANY(cc_origenes)) = (cardinality(cc_libres) > 0))
  ),
  CONSTRAINT ck_flito_envio_soportes_config_rango CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
  CONSTRAINT ck_flito_envio_soportes_config_cierre CHECK ((vigente_hasta IS NULL) = (cerrado_en IS NULL)),
  CONSTRAINT ck_flito_envio_soportes_config_elegible CHECK (elegible_desde <= vigente_desde)
);
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_config_compania
  ON flito_envio_soportes_config (compania_id, vigente_desde);
-- Una sola abierta por compañía (cliente ≡ compañía en FLITO).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_config_abierta
  ON flito_envio_soportes_config (compania_id) WHERE vigente_hasta IS NULL;
COMMENT ON TABLE flito_envio_soportes_config IS
  'Épica #14712: config del envío de soportes por compañía, con historial (una abierta: vigente_hasta IS NULL).';

-- 3. Latido del cron.
CREATE TABLE IF NOT EXISTS flito_envio_soportes_corridas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  config_id uuid NOT NULL REFERENCES flito_envio_soportes_config(id) ON DELETE RESTRICT,
  dia date NOT NULL,
  hora smallint NOT NULL,
  encolados integer NOT NULL DEFAULT 0,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_envio_soportes_corridas_hora CHECK (hora BETWEEN 0 AND 23)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_corridas_slot
  ON flito_envio_soportes_corridas (compania_id, dia, hora);
COMMENT ON TABLE flito_envio_soportes_corridas IS
  'Épica #14712: una fila por (compañía, día, hora Bogotá) ya corrida por el cron (INSERT … ON CONFLICT DO NOTHING).';

-- 4. Outbox (solo referencias).
CREATE TABLE IF NOT EXISTS flito_envio_soportes_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tramite_id uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE CASCADE,
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  estado varchar(10) NOT NULL,
  origen_cola varchar(12) NOT NULL,
  firma_soportes char(64) NOT NULL,
  intentos smallint NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz NOT NULL DEFAULT now(),
  ultimo_intento_en timestamptz,
  ultimo_resultado varchar(40),
  version integer NOT NULL DEFAULT 1,
  tomado_por varchar(100),
  tomado_en timestamptz,
  solicitado_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  reconocido_en timestamptz,
  reconocido_por_id integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_envio_soportes_outbox_estado CHECK (estado IN ('pendiente','enviado','error','omitido')),
  CONSTRAINT ck_flito_envio_soportes_outbox_origen CHECK (origen_cola IN ('automatico','manual','reenvio')),
  CONSTRAINT ck_flito_envio_soportes_outbox_intentos CHECK (intentos BETWEEN 0 AND 5),
  CONSTRAINT ck_flito_envio_soportes_outbox_reconocido CHECK (reconocido_en IS NULL OR estado IN ('error','omitido'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_envio_soportes_outbox_pendiente
  ON flito_envio_soportes_outbox (tramite_id, compania_id) WHERE estado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_outbox_cola
  ON flito_envio_soportes_outbox (proximo_intento_en) WHERE estado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_outbox_avisos
  ON flito_envio_soportes_outbox (compania_id, updated_at)
  WHERE estado IN ('error','omitido') AND reconocido_en IS NULL;
COMMENT ON TABLE flito_envio_soportes_outbox IS
  'Épica #14712: cola SMTP de soportes — solo referencias (sin PII ni blobs). Máx. 5 intentos. Fuente de los avisos.';

-- 5. Registro append-only.
CREATE TABLE IF NOT EXISTS flito_envio_soportes_registro (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- RESTRICT y no CASCADE: el BEFORE DELETE de esta acta levanta excepción y el borrado del trámite fallaría a medias.
  tramite_id uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT,
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  config_id uuid REFERENCES flito_envio_soportes_config(id) ON DELETE RESTRICT,
  -- Sin FK a propósito: la cola es operativa y el acta, permanente. Un RESTRICT ataría la cola al acta (no se
  -- podría purgar) y un SET NULL exigiría un UPDATE que el disparador append-only rechaza. Es solo trazabilidad.
  outbox_id uuid,
  origen varchar(12) NOT NULL,
  modo varchar(8) NOT NULL,
  resultado varchar(10) NOT NULL,
  destinatarios jsonb NOT NULL DEFAULT '[]'::jsonb,
  destinatarios_purgados_en timestamptz,
  soportes jsonb NOT NULL DEFAULT '[]'::jsonb,
  firma_soportes char(64),
  tamano_total_bytes bigint NOT NULL DEFAULT 0,
  message_id varchar(200),
  codigo varchar(40),
  motivo text,
  solicitado_por integer REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_envio_soportes_reg_origen CHECK (origen IN ('automatico','manual','probar','reenvio')),
  CONSTRAINT ck_flito_envio_soportes_reg_modo CHECK (modo IN ('real','prueba')),
  CONSTRAINT ck_flito_envio_soportes_reg_resultado CHECK (resultado IN ('enviado','error','omitido')),
  CONSTRAINT ck_flito_envio_soportes_reg_enviado CHECK (resultado <> 'enviado' OR firma_soportes IS NOT NULL),
  CONSTRAINT ck_flito_envio_soportes_reg_purga CHECK (destinatarios_purgados_en IS NULL OR destinatarios = '[]'::jsonb)
);
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_reg_tramite
  ON flito_envio_soportes_registro (tramite_id, created_at);
CREATE INDEX IF NOT EXISTS idx_flito_envio_soportes_reg_idempotencia
  ON flito_envio_soportes_registro (tramite_id, compania_id, firma_soportes) WHERE resultado = 'enviado';

-- Q2 (disparo al asociar): cuándo cambió por última vez el VÍNCULO de un soporte — alta, asociación/desasociación a su
-- padre (SOAT / impuesto / derecho de tránsito), descarte o retiro. Lo mantiene un disparador para no tocar los sitios que escriben
-- en flito_soportes; el latido del motor lee los recientes por el índice parcial y re-evalúa solo esos trámites, y el
-- barrido del slot hace lo mismo desde `elegible_desde` de la config (decisión A). NULL en las filas históricas
-- (anteriores a esta migración): son anteriores a cualquier `elegible_desde`, así que no entran al envío automático
-- (el motor usa `subido_en` como su «listo desde»). El envío manual sí puede mandarlas.
ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS vinculo_cambiado_en timestamptz;

CREATE OR REPLACE FUNCTION fn_flito_soportes_vinculo_cambiado()
RETURNS trigger
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.vinculo_cambiado_en := clock_timestamp();
  ELSIF NEW.soat_id IS DISTINCT FROM OLD.soat_id
     OR NEW.impuesto_id IS DISTINCT FROM OLD.impuesto_id
     OR NEW.derecho_id IS DISTINCT FROM OLD.derecho_id
     OR NEW.descartado IS DISTINCT FROM OLD.descartado
     OR NEW.retirado_en IS DISTINCT FROM OLD.retirado_en THEN
    NEW.vinculo_cambiado_en := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_flito_soportes_vinculo_cambiado ON flito_soportes;
CREATE TRIGGER trg_flito_soportes_vinculo_cambiado
  BEFORE INSERT OR UPDATE OF soat_id, impuesto_id, derecho_id, descartado, retirado_en ON flito_soportes
  FOR EACH ROW EXECUTE FUNCTION fn_flito_soportes_vinculo_cambiado();

CREATE INDEX IF NOT EXISTS idx_flito_soportes_vinculo_cambiado
  ON flito_soportes (vinculo_cambiado_en) WHERE vinculo_cambiado_en IS NOT NULL;
COMMENT ON TABLE flito_envio_soportes_registro IS
  'Épica #14712: acta append-only de envíos de soportes (destinatarios = PII; única mutación: purgarlos).';

-- Append-only con puerta de purga (mismo mecanismo que 0141/0161). Función propia: el mensaje nombra a ESTA tabla.
CREATE OR REPLACE FUNCTION fn_flito_envio_soportes_reg_worm()
RETURNS trigger
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Única mutación: vaciar los destinatarios y sellar cuándo. Columna por columna: una columna nueva debe entrar
    -- aquí a mano (un olvido rompe, no se cuela por la puerta).
    IF NEW.id = OLD.id
       AND NEW.tramite_id         = OLD.tramite_id
       AND NEW.compania_id        = OLD.compania_id
       AND NEW.origen             = OLD.origen
       AND NEW.modo               = OLD.modo
       AND NEW.resultado          = OLD.resultado
       AND NEW.soportes           = OLD.soportes
       AND NEW.tamano_total_bytes = OLD.tamano_total_bytes
       AND NEW.created_at         = OLD.created_at
       AND NEW.config_id          IS NOT DISTINCT FROM OLD.config_id
       AND NEW.outbox_id          IS NOT DISTINCT FROM OLD.outbox_id
       AND NEW.firma_soportes     IS NOT DISTINCT FROM OLD.firma_soportes
       AND NEW.message_id         IS NOT DISTINCT FROM OLD.message_id
       AND NEW.codigo             IS NOT DISTINCT FROM OLD.codigo
       AND NEW.motivo             IS NOT DISTINCT FROM OLD.motivo
       AND NEW.solicitado_por     IS NOT DISTINCT FROM OLD.solicitado_por
       AND NEW.destinatarios = '[]'::jsonb
       AND OLD.destinatarios_purgados_en IS NULL
       AND NEW.destinatarios_purgados_en IS NOT NULL
       AND NEW.destinatarios_purgados_en <= now()
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'flito_envio_soportes_registro es append-only (solo se admite purgar destinatarios): % no permitido',
    TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_flito_envio_soportes_reg_no_update ON flito_envio_soportes_registro;
CREATE TRIGGER trg_flito_envio_soportes_reg_no_update BEFORE UPDATE ON flito_envio_soportes_registro
  FOR EACH ROW EXECUTE FUNCTION fn_flito_envio_soportes_reg_worm();

DROP TRIGGER IF EXISTS trg_flito_envio_soportes_reg_no_delete ON flito_envio_soportes_registro;
CREATE TRIGGER trg_flito_envio_soportes_reg_no_delete BEFORE DELETE ON flito_envio_soportes_registro
  FOR EACH ROW EXECUTE FUNCTION fn_flito_envio_soportes_reg_worm();

-- TRUNCATE no dispara triggers de FILA: sin este, el append-only tendría una puerta trasera.
DROP TRIGGER IF EXISTS trg_flito_envio_soportes_reg_no_truncate ON flito_envio_soportes_registro;
CREATE TRIGGER trg_flito_envio_soportes_reg_no_truncate BEFORE TRUNCATE ON flito_envio_soportes_registro
  FOR EACH STATEMENT EXECUTE FUNCTION fn_flito_envio_soportes_reg_worm();

-- Endurecimiento por ownership, igual que 0141. El guard de EXISTS cubre docker-compose
-- (POSTGRES_USER=`operaciones_app`, a veces sin rol `postgres`). El guard de pg_has_role cubre PDN:
-- db-apply corre como `flito_app` y sin membresía aborta con "must be able to SET ROLE postgres" (post PR #989).
-- Los disparadores se crean siempre.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres')
     AND pg_has_role(CURRENT_USER, 'postgres', 'member') THEN
    ALTER TABLE flito_envio_soportes_registro OWNER TO postgres;
    ALTER FUNCTION fn_flito_envio_soportes_reg_worm() OWNER TO postgres;
  END IF;
END $$;

-- SELECT + INSERT + UPDATE (el UPDATE solo para la purga; lo que admite lo decide el disparador). NO DELETE, NO TRUNCATE.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'operaciones_app') THEN
    GRANT SELECT, INSERT, UPDATE ON flito_envio_soportes_registro TO operaciones_app;
  END IF;
END $$;
