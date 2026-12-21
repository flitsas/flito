-- Épica #15147 (ADR-0066) — el ledger de la ingesta de Outlook registra también los PDF RECHAZADOS por el documento.
--
-- Defecto (DEV, 2026-12-21): un PDF que `cargarLote` rechaza por el documento (no admitido, más de 150 páginas,
-- dañado o cifrado, sobrepeso) o cuyos bytes no son un PDF no dejaba fila en flito_outlook_mensajes_procesados:
-- el correo no aparecía en el historial («nunca llegó») y cada latido lo volvía a descargar mientras siguiera en la
-- ventana de 30 min. Desde ahora ese rechazo es DEFINITIVO: se marca con resultado = 'rechazado' y su motivo
-- (copy fijo, sin PII ni nombre de archivo), y no se reintenta nunca (RN-OUT-9).
--
-- resultado: 'cargado' (lo de siempre; las filas existentes quedan así por el DEFAULT) | 'rechazado'.
-- motivo:    obligatorio si 'rechazado', nulo si 'cargado'. comprobante_ids ya es nullable: un rechazado lo deja NULL.
--
-- Los CHECK se declaran aquí Y en apps/api/src/db/schema/flito-outlook-ingesta.ts (lección 0157).
-- Idempotente: ADD COLUMN IF NOT EXISTS + CHECK solo si no existe.

ALTER TABLE flito_outlook_mensajes_procesados
  ADD COLUMN IF NOT EXISTS resultado varchar(12) NOT NULL DEFAULT 'cargado',
  ADD COLUMN IF NOT EXISTS motivo varchar(120);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ck_flito_outlook_mensajes_procesados_resultado'
      AND conrelid = 'flito_outlook_mensajes_procesados'::regclass
  ) THEN
    ALTER TABLE flito_outlook_mensajes_procesados
      ADD CONSTRAINT ck_flito_outlook_mensajes_procesados_resultado
      CHECK (resultado IN ('cargado', 'rechazado'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ck_flito_outlook_mensajes_procesados_motivo'
      AND conrelid = 'flito_outlook_mensajes_procesados'::regclass
  ) THEN
    ALTER TABLE flito_outlook_mensajes_procesados
      ADD CONSTRAINT ck_flito_outlook_mensajes_procesados_motivo
      CHECK ((resultado = 'rechazado') = (motivo IS NOT NULL));
  END IF;
END
$$;
