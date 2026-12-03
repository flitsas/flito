-- 0335_flito_soat_vigencia_corridas.sql
-- Épica #14596, bloque 6 — la verificación diaria de vigencia RUNT de los SOAT con comprobante vuelve a ser
--   un proceso aparte del detector de adquirido (como antes de la Épica), con sus propias corridas y su
--   propio interruptor y hora:
--     · `flito_soat_vigencia_corridas`: la forma de `flito_soat_verificacion_corridas` de la 0177 (sin las
--       columnas del bloque 5, que son del detector). Esa tabla queda para el detector; sus filas anteriores
--       a la Épica no se mueven.
--     · `flito_soat_vigencia_interruptor`: UNA fila (`id = 1`) sembrada APAGADA a las 00:10, el mismo patrón
--       que la 0332. Fila ausente = apagado. Reemplaza a `SOAT_VIGENCIA_CRON_ENABLED`, que no vuelve.
-- Autor: equipo FLITO. Antecedentes: 0177 (forma de la tabla de corridas), 0332 (calco del interruptor),
--   ADR-0013 (nota de remisión), ADR-0055 (adenda del bloque 6), ADR-DB-001 (sin control de transacción
--   propio). Diseño: docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md (D2, D6).
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo. El bloque DO lleva dollar-quoting etiquetado.
--   - Aditiva e idempotente: IF NOT EXISTS / ON CONFLICT DO NOTHING. La 2a pasada NO apaga lo que un admin
--     encendió entre pasadas.
--   - Sin PII: solo conteos por día e intento. No siembra funciones ni reparto: las guardas usan
--     `procesos_automaticos.corridas.ver|configurar`, que siembra la 0336.

-- ── Paso 1 — Corridas de la vigencia ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_soat_vigencia_corridas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dia         date NOT NULL,                          -- día en Bogotá
  intento     smallint NOT NULL,                      -- 1 = inicial; 2..4 = reintentos horarios
  iniciada_en timestamptz NOT NULL DEFAULT now(),
  cerrada_en  timestamptz,
  estado      varchar(10) NOT NULL DEFAULT 'en_curso',
  total       integer NOT NULL DEFAULT 0,
  verificados integer NOT NULL DEFAULT 0,
  cambiaron   integer NOT NULL DEFAULT 0,
  fallidos    integer NOT NULL DEFAULT 0,
  motivos     jsonb NOT NULL DEFAULT '{}'::jsonb,     -- conteos por motivo, vocabulario cerrado; sin identificadores
  CONSTRAINT flito_soat_vigencia_corrida_estado_chk CHECK (estado IN ('en_curso', 'completa', 'parcial'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_soat_vigencia_corrida_dia_intento
  ON flito_soat_vigencia_corridas (dia, intento);

COMMENT ON TABLE flito_soat_vigencia_corridas IS
  'Épica #14596 (bloque 6): corridas de la verificación diaria de vigencia RUNT de los SOAT con comprobante, una fila por (día en Bogotá, intento). Solo conteos, sin identificadores de vehículo.';

-- ── Paso 2 — Interruptor y hora de la vigencia ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_soat_vigencia_interruptor (
  id            smallint PRIMARY KEY DEFAULT 1,
  encendido     boolean NOT NULL DEFAULT false,
  hora_corrida  time NOT NULL DEFAULT '00:10',
  updated_at    timestamptz NULL,
  updated_by    integer NULL REFERENCES users(id),
  CONSTRAINT ck_flito_soat_vigencia_interruptor_una_fila CHECK (id = 1),
  CONSTRAINT ck_flito_soat_vigencia_interruptor_hora CHECK (hora_corrida BETWEEN '00:00' AND '19:00')
);

COMMENT ON TABLE flito_soat_vigencia_interruptor IS
  'Épica #14596 (bloque 6): interruptor y hora de la verificación diaria de vigencia RUNT de los SOAT con comprobante, propio de cada ambiente. Una fila, sembrada apagada a las 00:10; fila ausente = apagado.';

-- ── Paso 3 — Siembra apagada a las 00:10. DO NOTHING: nunca pisa lo que alguien cambió ──────────
INSERT INTO flito_soat_vigencia_interruptor (id, encendido, hora_corrida) VALUES (1, false, '00:10')
ON CONFLICT (id) DO NOTHING;

-- ── Resumen, para el log del CD ──────────────────────────────────────────────────────────────────
DO $resumen0335$
DECLARE n_filas int; v_encendido boolean; v_hora time;
BEGIN
  SELECT count(*) INTO n_filas FROM flito_soat_vigencia_interruptor;
  IF n_filas <> 1 THEN
    RAISE EXCEPTION '0335: interruptor de la vigencia SOAT inconsistente (filas=%)', n_filas;
  END IF;
  SELECT encendido, hora_corrida INTO v_encendido, v_hora FROM flito_soat_vigencia_interruptor WHERE id = 1;
  RAISE NOTICE '0335: flito_soat_vigencia_corridas y flito_soat_vigencia_interruptor listas (encendido=%, hora=%)', v_encendido, v_hora;
END $resumen0335$;
