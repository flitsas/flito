-- Épica #14911 (ADR-0061, PR c1) — Envío de informes por correo y programación de cortes: deltas de esquema.
-- Diseño: docs/diseno/epica-14911-clientes-360-informes.md §4.3–§4.5 (decisiones D-c6, D-c11 y D-c12).
--
-- (1) `vigente_desde` (D-c12): la programación no es retroactiva; el cron cuenta los disparos desde aquí y se reinicia
--     al cambiar frecuencia, día u hora o al reactivarla. La tabla está vacía en todos los ambientes ((b) no crea
--     programaciones), así que el DEFAULT now() no inventa historia.
-- (2) A lo sumo un envío `pendiente` por informe: el cinturón del `SELECT … FOR UPDATE` de `enviarInforme`.
-- (3) D-c6: sin dos programaciones vivas del mismo cliente + modelo + frecuencia (409 `PROGRAMACION_DUPLICADA`).
-- (4) D-c11: el cron vacía `para`/`cc`/asunto/cuerpo de las filas terminales del outbox con más de 12 meses; el CHECK
--     de la 0352 exigía 1..10 en `para` siempre. Se relaja SOLO para filas no pendientes (una pendiente sigue con 1..10).
--
-- Idempotente (IF NOT EXISTS / DROP IF EXISTS + ADD). El runner aplica este fichero en una transacción
-- (`migrations/README.md`): no abre ninguna propia. Número provisional: se renumera al integrar si otra rama lo toma.

ALTER TABLE flito_informe_programaciones
  ADD COLUMN IF NOT EXISTS vigente_desde timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_informe_outbox_pendiente
  ON flito_informe_outbox (informe_id) WHERE estado = 'pendiente';

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_informe_programaciones_unica
  ON flito_informe_programaciones (compania_id, modelo_id, frecuencia) WHERE eliminado_en IS NULL;

ALTER TABLE flito_informe_outbox DROP CONSTRAINT IF EXISTS ck_flito_informe_outbox_destinatarios;
ALTER TABLE flito_informe_outbox ADD CONSTRAINT ck_flito_informe_outbox_destinatarios CHECK (
  ((estado = 'pendiente' AND cardinality(para) BETWEEN 1 AND 10) OR (estado <> 'pendiente' AND cardinality(para) <= 10))
  AND cardinality(cc) <= 10
);
