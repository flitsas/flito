-- Épica #14911 (ADR-0061, PR b) — Informes a clientes con modelos configurables. Contract-first (B0).
-- Diseño: docs/diseno/epica-14911-clientes-360-informes.md §3.2–§3.3 y §3.8. Esquema Drizzle: `schema/flito-informes.ts`.
--
-- 1. `flito_informe_modelos` — catálogo; nombre único (sin distinguir mayúsculas) entre los no eliminados; secciones
--    (≥ 1) e indicadores dentro del catálogo cerrado de shared-types. Borrado lógico, nunca físico.
-- 2. `flito_informe_programaciones` — nace aquí, se cablea en (c): frecuencia, día 1–28 (NULL si diaria), hora 0–23.
-- 3. `flito_informes` — cada informe; manda `modelo_snapshot`; `datos` SOLO agregados (sin gestores ni PII);
--    índice único del corte programado (idempotencia del cron de (c)).
-- 4. `flito_informe_outbox` — cola de envío de (c), patrón `SKIP LOCKED` de envío de soportes.
--
-- Todas las FKs ON DELETE RESTRICT. Idempotente: CREATE … IF NOT EXISTS (los CHECK van dentro del CREATE TABLE).
-- El runner aplica el fichero en una transacción: no abre ninguna propia. Número provisional: se renumera al integrar.

-- 1. Modelos.
CREATE TABLE IF NOT EXISTS flito_informe_modelos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre varchar(120) NOT NULL,
  secciones text[] NOT NULL,
  indicadores text[] NOT NULL DEFAULT '{}'::text[],
  requiere_revision boolean NOT NULL DEFAULT false,
  permite_programacion boolean NOT NULL DEFAULT false,
  creado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  eliminado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  eliminado_en timestamptz,
  CONSTRAINT ck_flito_informe_modelos_nombre CHECK (btrim(nombre) <> ''),
  -- Catálogo = `SECCIONES_INFORME` de shared-types (cambiarlo exige migración nueva).
  CONSTRAINT ck_flito_informe_modelos_secciones CHECK (
    cardinality(secciones) >= 1
    AND secciones <@ ARRAY['portada','kpis','vision_general','ans_equipo','por_ot','tipos_tramite','causales_rechazo','identidad_flit','hallazgos','notas_metodologicas']::text[]
  ),
  -- Catálogo = `INDICADORES_INFORME` (solo lo que ya da el motor de la torre del cliente).
  CONSTRAINT ck_flito_informe_modelos_indicadores CHECK (
    indicadores <@ ARRAY['creados','aprobados','tasa_aprobacion','tiempo_aprobacion','en_curso','radicados','pct_rechazo','dias_respuesta']::text[]
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_informe_modelos_nombre
  ON flito_informe_modelos (lower(nombre)) WHERE eliminado_en IS NULL;

-- 2. Programaciones (se cablean en (c)).
CREATE TABLE IF NOT EXISTS flito_informe_programaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  modelo_id uuid NOT NULL REFERENCES flito_informe_modelos(id) ON DELETE RESTRICT,
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  frecuencia varchar(12) NOT NULL,
  dia_del_mes smallint,
  hora smallint NOT NULL,
  activa boolean NOT NULL DEFAULT true,
  ultimo_corte_en timestamptz,
  ultimo_resultado varchar(40),
  para text[] NOT NULL DEFAULT '{}'::text[],
  cc text[] NOT NULL DEFAULT '{}'::text[],
  asunto_plantilla varchar(200),
  cuerpo_plantilla text,
  creado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  eliminado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  eliminado_en timestamptz,
  CONSTRAINT ck_flito_informe_programaciones_frecuencia CHECK (frecuencia IN ('diaria','mensual','trimestral','semestral','anual')),
  CONSTRAINT ck_flito_informe_programaciones_dia CHECK (
    (frecuencia = 'diaria' AND dia_del_mes IS NULL)
    OR (frecuencia <> 'diaria' AND dia_del_mes BETWEEN 1 AND 28)
  ),
  CONSTRAINT ck_flito_informe_programaciones_hora CHECK (hora BETWEEN 0 AND 23),
  CONSTRAINT ck_flito_informe_programaciones_destinatarios CHECK (cardinality(para) <= 10 AND cardinality(cc) <= 10)
);
CREATE INDEX IF NOT EXISTS idx_flito_informe_programaciones_compania
  ON flito_informe_programaciones (compania_id) WHERE eliminado_en IS NULL;

-- 3. Informes.
CREATE TABLE IF NOT EXISTS flito_informes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  modelo_id uuid REFERENCES flito_informe_modelos(id) ON DELETE RESTRICT,
  modelo_snapshot jsonb NOT NULL,
  periodo_desde date NOT NULL,
  periodo_hasta date NOT NULL,
  origen varchar(12) NOT NULL DEFAULT 'manual',
  programacion_id uuid REFERENCES flito_informe_programaciones(id) ON DELETE RESTRICT,
  estado varchar(12) NOT NULL,
  -- SOLO agregados (`DatosInforme`): sin gestores, documentos, correos ni placas.
  datos jsonb NOT NULL,
  hallazgos text NOT NULL DEFAULT '',
  hallazgos_origen varchar(8) NOT NULL DEFAULT 'sin_ia',
  version integer NOT NULL DEFAULT 1,
  pdf_storage_key varchar(512),
  pdf_sha256 char(64),
  ultimo_para text[] NOT NULL DEFAULT '{}'::text[],
  ultimo_cc text[] NOT NULL DEFAULT '{}'::text[],
  generado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  generado_en timestamptz NOT NULL DEFAULT now(),
  confirmado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  confirmado_en timestamptz,
  enviado_en timestamptz,
  -- Quién tocó el informe por última vez (generar, editar hallazgos, confirmar); NULL = el cron. Lo devuelve el 409.
  actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_informes_estado CHECK (estado IN ('generado','por_revisar','enviado','error_envio')),
  CONSTRAINT ck_flito_informes_origen CHECK (origen IN ('manual','programado')),
  CONSTRAINT ck_flito_informes_hallazgos_origen CHECK (hallazgos_origen IN ('ia','editado','sin_ia')),
  CONSTRAINT ck_flito_informes_hallazgos_largo CHECK (char_length(hallazgos) <= 4000),
  CONSTRAINT ck_flito_informes_version CHECK (version >= 1),
  CONSTRAINT ck_flito_informes_periodo CHECK (periodo_hasta >= periodo_desde),
  CONSTRAINT ck_flito_informes_programado CHECK ((origen = 'programado') = (programacion_id IS NOT NULL)),
  -- Sin generador = lo generó el cron.
  CONSTRAINT ck_flito_informes_generador CHECK (generado_por_id IS NOT NULL OR origen = 'programado'),
  CONSTRAINT ck_flito_informes_pdf CHECK (
    (pdf_storage_key IS NULL) = (pdf_sha256 IS NULL)
    AND (pdf_sha256 IS NULL OR pdf_sha256 ~ '^[0-9a-f]{64}$')
  ),
  CONSTRAINT ck_flito_informes_confirmado CHECK ((confirmado_en IS NULL) = (confirmado_por_id IS NULL))
);
-- Idempotencia del corte programado: dos latidos, dos pods o un reinicio dan la misma clave.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_informes_corte_programado
  ON flito_informes (programacion_id, periodo_desde, periodo_hasta) WHERE origen = 'programado';
CREATE INDEX IF NOT EXISTS idx_flito_informes_compania_generado ON flito_informes (compania_id, generado_en DESC);
CREATE INDEX IF NOT EXISTS idx_flito_informes_estado_generado ON flito_informes (estado, generado_en DESC);
-- Re-declaraciones para una BD local que ya tenía la tabla del contract-first (la 0352 no se ha aplicado en ningún
-- ambiente remoto): la columna `actualizado_por_id` y el tope de hallazgos.
ALTER TABLE flito_informes ADD COLUMN IF NOT EXISTS actualizado_por_id integer REFERENCES users(id) ON DELETE RESTRICT;
-- Tope de hallazgos = `HALLAZGOS_INFORME_MAX` (4 000, decisión D-b12). Se re-declara para que una BD local que ya
-- tenía la tabla con el tope provisional (8 000) quede alineada: la 0352 no se ha aplicado en ningún ambiente remoto.
ALTER TABLE flito_informes DROP CONSTRAINT IF EXISTS ck_flito_informes_hallazgos_largo;
ALTER TABLE flito_informes ADD CONSTRAINT ck_flito_informes_hallazgos_largo CHECK (char_length(hallazgos) <= 4000);

-- 4. Outbox de envío (se cablea en (c)).
CREATE TABLE IF NOT EXISTS flito_informe_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  informe_id uuid NOT NULL REFERENCES flito_informes(id) ON DELETE RESTRICT,
  informe_version integer NOT NULL,
  para text[] NOT NULL,
  cc text[] NOT NULL DEFAULT '{}'::text[],
  asunto varchar(200) NOT NULL,
  cuerpo text NOT NULL,
  estado varchar(12) NOT NULL DEFAULT 'pendiente',
  intentos smallint NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz NOT NULL DEFAULT now(),
  -- Código propio, nunca el mensaje crudo de SMTP.
  error_codigo varchar(60),
  creado_por_id integer REFERENCES users(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  enviado_en timestamptz,
  CONSTRAINT ck_flito_informe_outbox_estado CHECK (estado IN ('pendiente','enviado','error')),
  CONSTRAINT ck_flito_informe_outbox_intentos CHECK (intentos BETWEEN 0 AND 5),
  CONSTRAINT ck_flito_informe_outbox_version CHECK (informe_version >= 1),
  CONSTRAINT ck_flito_informe_outbox_destinatarios CHECK (cardinality(para) BETWEEN 1 AND 10 AND cardinality(cc) <= 10),
  CONSTRAINT ck_flito_informe_outbox_enviado CHECK ((estado = 'enviado') = (enviado_en IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_flito_informe_outbox_cola ON flito_informe_outbox (estado, proximo_intento_en);
CREATE INDEX IF NOT EXISTS idx_flito_informe_outbox_informe ON flito_informe_outbox (informe_id);
