-- 0332_flito_adquirido_detector_interruptor.sql
-- Épica #14596, bloque 3 — interruptor de sistema del detector nocturno de adquirido (RUNT): la tabla
--   `flito_adquirido_detector_interruptor`, UNA fila (`id = 1`) sembrada APAGADA. Reemplaza la variable
--   `ADQUIRIDO_DETECTOR_CRON_ENABLED`: el interruptor es propio de cada ambiente y vive en la base.
--   Fila ausente = apagado (al revés que `flito_sync_interruptor`, y a propósito). En la misma fila, la
--   hora de arranque del detector (`hora_corrida`, sembrada 00:10, acotada a 00:00–19:00: la ventana de una
--   hora, los tres reintentos horarios y el latido de 5 min caen el mismo día de Bogotá, con margen).
-- Autor: equipo FLITO. Antecedentes: 0217 (calco: tabla del interruptor + siembra + resumen), 0241
--   (reutiliza `tramites.sincronizacion.configurar` sin sembrar nada), ADR-0055 (adenda del bloque 3),
--   ADR-DB-001 (sin control de transacción propio). Diseño:
--   docs/diseno/epica-14596-b3-interruptor-detector-slim.md.
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo. El bloque DO lleva dollar-quoting etiquetado.
--   - Idempotente: IF NOT EXISTS / ON CONFLICT DO NOTHING. La 2a pasada NO apaga lo que un admin
--     encendió entre pasadas.
--   - No siembra funciones ni reparto: la guarda reutiliza `tramites.sincronizacion.configurar` (0217).

-- ── Paso 1 — La tabla ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_adquirido_detector_interruptor (
  id            smallint PRIMARY KEY DEFAULT 1,
  encendido     boolean NOT NULL DEFAULT false,
  hora_corrida  time NOT NULL DEFAULT '00:10',
  updated_at    timestamptz NULL,
  updated_by    integer NULL REFERENCES users(id),
  CONSTRAINT ck_flito_adquirido_detector_interruptor_una_fila CHECK (id = 1),
  CONSTRAINT ck_flito_adquirido_detector_interruptor_hora CHECK (hora_corrida BETWEEN '00:00' AND '19:00')
);

COMMENT ON TABLE flito_adquirido_detector_interruptor IS
  'Épica #14596 (bloque 3): interruptor del detector nocturno de adquirido (RUNT), propio de cada ambiente. Una fila, sembrada apagada a las 00:10; fila ausente = apagado. updated_at/updated_by null = nadie lo ha cambiado.';

-- ── Paso 2 — Siembra apagada a las 00:10. DO NOTHING: nunca pisa lo que alguien cambió ──────────
INSERT INTO flito_adquirido_detector_interruptor (id, encendido, hora_corrida) VALUES (1, false, '00:10')
ON CONFLICT (id) DO NOTHING;

-- ── Resumen, para el log del CD ──────────────────────────────────────────────────────────────────
DO $resumen0332$
DECLARE n_filas int; v_encendido boolean; v_hora time;
BEGIN
  SELECT count(*) INTO n_filas FROM flito_adquirido_detector_interruptor;
  IF n_filas <> 1 THEN
    RAISE EXCEPTION '0332: interruptor del detector de adquirido inconsistente (filas=%)', n_filas;
  END IF;
  SELECT encendido, hora_corrida INTO v_encendido, v_hora FROM flito_adquirido_detector_interruptor WHERE id = 1;
  RAISE NOTICE '0332: flito_adquirido_detector_interruptor lista (encendido=%, hora=%)', v_encendido, v_hora;
END $resumen0332$;
