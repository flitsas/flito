-- Épica #14596 (ADR-0055) — «adquirido» separado de «valor pagado» (SOAT, impuestos, derechos).
-- NUMERACIÓN PROVISIONAL (0328): el hilo asigna el NNNN libre al integrar (último existente en develop: 0327).
--
-- Bloque 1 (modelo): solo esquema. Las columnas nacen NULL y ninguna escritura de este bloque las toca
-- (el detector que las escribe es el Bloque 2). NO toca `estado`, `valor_pagado` ni `pagado_en` (RN-03, RN-D7).
-- La marca «adquirido sin soporte» NO se persiste: se deriva en el servicio con el predicado de ADR-0055.
--
-- Idempotente: ADD COLUMN IF NOT EXISTS; CHECK con DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT (PostgreSQL no
-- admite ADD CONSTRAINT IF NOT EXISTS, ver 0167 y 0177); CREATE TABLE / CREATE INDEX IF NOT EXISTS.
-- Sin backfill: el DEFAULT es NULL y no se inventa ningún adquirido para filas existentes.

-- ── 1. SOAT ──────────────────────────────────────────────────────────────────
ALTER TABLE flito_soat
  ADD COLUMN IF NOT EXISTS adquirido_fuente varchar(20),
  ADD COLUMN IF NOT EXISTS adquirido_en     timestamptz;

ALTER TABLE flito_soat DROP CONSTRAINT IF EXISTS flito_soat_adquirido_fuente_chk;
ALTER TABLE flito_soat ADD CONSTRAINT flito_soat_adquirido_fuente_chk
  CHECK (adquirido_fuente IS NULL OR adquirido_fuente IN ('runt_vigencia'));

ALTER TABLE flito_soat DROP CONSTRAINT IF EXISTS flito_soat_adquirido_par_chk;
ALTER TABLE flito_soat ADD CONSTRAINT flito_soat_adquirido_par_chk
  CHECK ((adquirido_fuente IS NULL) = (adquirido_en IS NULL));

-- ── 2. Impuestos ─────────────────────────────────────────────────────────────
ALTER TABLE flito_impuestos
  ADD COLUMN IF NOT EXISTS adquirido_fuente varchar(20),
  ADD COLUMN IF NOT EXISTS adquirido_en     timestamptz;

ALTER TABLE flito_impuestos DROP CONSTRAINT IF EXISTS flito_impuestos_adquirido_fuente_chk;
ALTER TABLE flito_impuestos ADD CONSTRAINT flito_impuestos_adquirido_fuente_chk
  CHECK (adquirido_fuente IS NULL OR adquirido_fuente IN ('runt_impuesto'));

ALTER TABLE flito_impuestos DROP CONSTRAINT IF EXISTS flito_impuestos_adquirido_par_chk;
ALTER TABLE flito_impuestos ADD CONSTRAINT flito_impuestos_adquirido_par_chk
  CHECK ((adquirido_fuente IS NULL) = (adquirido_en IS NULL));

-- ── 3. Derechos: cola de verificación ────────────────────────────────────────
-- Derechos no tiene fila hasta que llega el recibo (flito_derechos_tramite), así que su hecho de compra vive
-- aquí, una fila por trámite. Es la ÚNICA fuente del adquirido de derechos (ADR-0055, opción A).
-- La FK apunta a `flito_tramites` (nombre físico de la tabla de trámites FLIT, PK uuid).
-- ON DELETE CASCADE: la retención sigue a la de `flito_tramites`; la tabla no lleva PII.
CREATE TABLE IF NOT EXISTS flito_derechos_por_verificar (
  id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  tramite_id        uuid         NOT NULL UNIQUE REFERENCES flito_tramites(id) ON DELETE CASCADE,
  encolado_en       timestamptz  NOT NULL DEFAULT now(),
  verificado_en     timestamptz  NULL,      -- última vez que el RUNT RESPONDIÓ (I2: un silencio no la mueve)
  adquirido_fuente  varchar(20)  NULL,
  adquirido_en      timestamptz  NULL,      -- fijado una vez (I3); NULL = el RUNT aún no confirma la compra
  intentos          integer      NOT NULL DEFAULT 0,
  ultimo_error      varchar(40)  NULL,      -- token cerrado, nunca el mensaje crudo de la pasarela (I4)
  CONSTRAINT flito_derechos_por_verificar_fuente_chk
    CHECK (adquirido_fuente IS NULL OR adquirido_fuente IN ('runt_derecho')),
  CONSTRAINT flito_derechos_por_verificar_adquirido_par_chk
    CHECK ((adquirido_fuente IS NULL) = (adquirido_en IS NULL)),
  CONSTRAINT flito_derechos_por_verificar_intentos_chk
    CHECK (intentos >= 0)
);

-- Índice parcial para el barrido del detector: solo las filas que el RUNT aún no confirma.
CREATE INDEX IF NOT EXISTS idx_flito_derechos_por_verificar_pendientes
  ON flito_derechos_por_verificar (verificado_en, encolado_en)
  WHERE adquirido_en IS NULL;
