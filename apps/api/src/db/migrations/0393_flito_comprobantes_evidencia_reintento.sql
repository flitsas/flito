-- Bug #15217 — Comprobantes: evidencia de la lectura y estado del intento automático. Esquema Drizzle: `schema/flito-comprobantes.ts`.
--
-- `evidencia`: las fuentes con que se contrastó la placa, el valor y el pago (repite la placa: no sale en listados ni logs).
-- `auto_estado`: sin DEFAULT y sin relleno a 'habilitado'. NULL es lo que deja fuera del reintento el acumulado anterior y lo
-- que inserte un pod viejo durante el despliegue. Lo ya desaplicado por una persona nace 'bloqueado': no se aplica solo.
-- `auto_fallos`: rechazos de negocio; al tercero no se intenta más. `auto_fallos_internos`: fallos nuestros seguidos
-- (almacenamiento, base, red); desde el tercero la fila se intenta una vez cada 24 h.
-- Idempotente: ADD COLUMN / CREATE INDEX con IF NOT EXISTS, el CHECK solo si no existe y el UPDATE solo sobre NULL.

ALTER TABLE flito_comprobantes
  ADD COLUMN IF NOT EXISTS evidencia jsonb,
  ADD COLUMN IF NOT EXISTS auto_estado varchar(12),
  ADD COLUMN IF NOT EXISTS auto_evaluado_en timestamptz,
  ADD COLUMN IF NOT EXISTS auto_fallos smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_fallos_internos smallint NOT NULL DEFAULT 0;

DO $auto_estado_0393$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_comprobantes_auto_estado_chk' AND conrelid = 'flito_comprobantes'::regclass) THEN
    ALTER TABLE flito_comprobantes ADD CONSTRAINT flito_comprobantes_auto_estado_chk
      CHECK (auto_estado IS NULL OR auto_estado IN ('habilitado', 'bloqueado'));
  END IF;
END $auto_estado_0393$;

CREATE INDEX IF NOT EXISTS idx_flito_comprobantes_reintento
  ON flito_comprobantes (auto_evaluado_en NULLS FIRST, created_at)
  WHERE estado = 'pendiente' AND auto_estado = 'habilitado';

UPDATE flito_comprobantes SET auto_estado = 'bloqueado'
  WHERE estado = 'pendiente' AND auto_estado IS NULL AND detalle_pendiente LIKE 'Desaplicado:%';
