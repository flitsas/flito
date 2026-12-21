-- Épica #15147 (ADR-0066 D2, PR 1 de 3) — Origen de la carga de un comprobante: solo el ESQUEMA. Las columnas las
-- escribe `cargarLote(…, meta?)` en el PR 2; aquí nacen vacías. Esquema Drizzle: `schema/flito-comprobantes.ts`.
--
-- `origen_carga` ('manual' | 'correo'): NULL en las filas históricas (la UI las trata como «Carga manual»).
-- `correo_remitente` y `correo_asunto` (cuasi-PII, se proyectan con `logPiiAccess`): solo con origen `correo`.
-- Idempotente: ADD COLUMN IF NOT EXISTS y los CHECK solo si no existen (ADD CONSTRAINT no admite IF NOT EXISTS).

ALTER TABLE flito_comprobantes
  ADD COLUMN IF NOT EXISTS origen_carga varchar(20),
  ADD COLUMN IF NOT EXISTS correo_remitente varchar(320),
  ADD COLUMN IF NOT EXISTS correo_asunto varchar(500);

DO $origen_correo_0378$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_comprobantes_origen_chk' AND conrelid = 'flito_comprobantes'::regclass) THEN
    ALTER TABLE flito_comprobantes ADD CONSTRAINT flito_comprobantes_origen_chk
      CHECK (origen_carga IS NULL OR origen_carga IN ('manual', 'correo'));
  END IF;
  -- `IS NOT DISTINCT FROM`: con origen NULL la comparación `= 'correo'` daría NULL y el CHECK dejaría pasar un remitente suelto.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_comprobantes_correo_chk' AND conrelid = 'flito_comprobantes'::regclass) THEN
    ALTER TABLE flito_comprobantes ADD CONSTRAINT flito_comprobantes_correo_chk
      CHECK (origen_carga IS NOT DISTINCT FROM 'correo' OR (correo_remitente IS NULL AND correo_asunto IS NULL));
  END IF;
END $origen_correo_0378$;
