-- 0337_flito_detector_corrida_desglose.sql
-- Épica #14596, bloque 6b — desglose del universo de cada intento del detector nocturno de adquirido (RUNT):
--   cuántos SOAT solicitados (`total_soat`) y cuántos derechos aprobados (`total_derechos`) revisa, en
--   `flito_soat_verificacion_corridas` (0177). `total` sigue siendo la suma. Solo conteos, ninguna PII.
-- Autor: equipo FLITO. Antecedentes: 0177 (la tabla), 0333 (avance en vivo del intento), ADR-DB-001 (sin
--   control de transacción propio). La tabla de corridas de la vigencia (0335) NO se toca.
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: ADD COLUMN IF NOT EXISTS y los CHECK solo si no existen. La 2a pasada no cambia nada.
--   - Sin default: NULL = desconocido (filas anteriores a la 0337); el avance del intento escribe los dos.

ALTER TABLE flito_soat_verificacion_corridas
  ADD COLUMN IF NOT EXISTS total_soat     integer NULL,  -- vehículos del censo de SOAT solicitados del intento
  ADD COLUMN IF NOT EXISTS total_derechos integer NULL;  -- derechos aprobados por verificar del intento

DO $desglose0337$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'flito_soat_verif_corrida_total_soat_chk'
       AND conrelid = 'flito_soat_verificacion_corridas'::regclass
  ) THEN
    ALTER TABLE flito_soat_verificacion_corridas
      ADD CONSTRAINT flito_soat_verif_corrida_total_soat_chk CHECK (total_soat >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'flito_soat_verif_corrida_total_derechos_chk'
       AND conrelid = 'flito_soat_verificacion_corridas'::regclass
  ) THEN
    ALTER TABLE flito_soat_verificacion_corridas
      ADD CONSTRAINT flito_soat_verif_corrida_total_derechos_chk CHECK (total_derechos >= 0);
  END IF;
END $desglose0337$;
