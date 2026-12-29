-- 0395_flito_derechos_drive_automatico.sql
-- Épica #15156 — interruptor y hora de la corrida automática del Drive de derechos. Reemplaza a
-- `DRIVE_DERECHOS_CRON_ENABLED` y `DRIVE_DERECHOS_CRON_HORA`. UNA fila (`id = 1`) sembrada APAGADA a
-- las 09:00 de Bogotá; fila ausente = apagado. Mismo patrón que la 0335.
--   · `activado_desde`: corte del último encendido; la corrida solo toma lo modificado después.
--   · `ultima_corrida_dia`: día (Bogotá) ya corrido, para no repetir tras un reinicio.
-- Aditiva e idempotente: la 2a pasada no apaga lo que alguien encendió. Sin BEGIN/COMMIT.

CREATE TABLE IF NOT EXISTS flito_derechos_drive_automatico (
  id                 smallint PRIMARY KEY DEFAULT 1,
  activo             boolean NOT NULL DEFAULT false,
  hora               smallint NOT NULL DEFAULT 9,
  activado_desde     timestamptz NULL,
  ultima_corrida_dia date NULL,
  actualizado_en     timestamptz NULL,
  actualizado_por    integer NULL REFERENCES users(id),
  CONSTRAINT ck_flito_derechos_drive_automatico_una_fila CHECK (id = 1),
  CONSTRAINT ck_flito_derechos_drive_automatico_hora CHECK (hora BETWEEN 0 AND 23)
);

COMMENT ON TABLE flito_derechos_drive_automatico IS
  'Épica #15156: interruptor y hora de la corrida automática del Drive de derechos, propio de cada ambiente. Una fila, sembrada apagada; fila ausente = apagado.';

INSERT INTO flito_derechos_drive_automatico (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;
