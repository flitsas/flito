-- Épica #15142 — prenda de FLIT 2 en flito_tramites (ADR-0068).
-- NULL = desconocido (FLIT 1 o feed pre-v3.6). false/true = FLIT 2 confirmó.

ALTER TABLE flito_tramites
  ADD COLUMN IF NOT EXISTS tiene_prenda boolean,
  ADD COLUMN IF NOT EXISTS prenda_referencia varchar(200),
  ADD COLUMN IF NOT EXISTS prenda_acreedor varchar(200);

CREATE INDEX IF NOT EXISTS idx_flito_tramites_prenda
  ON flito_tramites(compania_id, tiene_prenda)
  WHERE tiene_prenda IS NOT NULL;
