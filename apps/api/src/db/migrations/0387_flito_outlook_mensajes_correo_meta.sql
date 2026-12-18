-- Épica #15147 — Historial de correos procesados en «Desde Outlook».
-- Añade remitente y asunto al ledger de idempotencia (cuasi-PII) para pintar el historial sin depender
-- de que el comprobante siga vivo. Backfill desde flito_comprobantes cuando haya ids.
-- Idempotente.

ALTER TABLE flito_outlook_mensajes_procesados
  ADD COLUMN IF NOT EXISTS correo_remitente varchar(320),
  ADD COLUMN IF NOT EXISTS correo_asunto varchar(500);

COMMENT ON COLUMN flito_outlook_mensajes_procesados.correo_remitente IS
  'Épica #15147: dirección del remitente al procesar (cuasi-PII; historial Desde Outlook).';
COMMENT ON COLUMN flito_outlook_mensajes_procesados.correo_asunto IS
  'Épica #15147: asunto del correo al procesar (cuasi-PII; historial Desde Outlook).';

-- Backfill: primer comprobante ligado al adjunto (si aún existe).
UPDATE flito_outlook_mensajes_procesados m
SET
  correo_remitente = c.correo_remitente,
  correo_asunto = c.correo_asunto
FROM flito_comprobantes c
WHERE m.correo_remitente IS NULL
  AND m.comprobante_ids IS NOT NULL
  AND jsonb_typeof(m.comprobante_ids) = 'array'
  AND jsonb_array_length(m.comprobante_ids) > 0
  AND c.id::text = m.comprobante_ids->>0;
