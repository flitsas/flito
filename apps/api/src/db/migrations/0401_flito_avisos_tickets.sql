-- 0401_flito_avisos_tickets.sql
-- Épica #15202 (ADR-0069), PR 3 — los avisos de tickets en la campana (`flito_avisos_usuario`).
-- Diseño: docs/diseno/epica-15202-soporte-tickets.md §8.4.
--
-- Amplía los dos CHECK con los tipos y `ref_tipo` de los tickets. `ticket_vencido` e `incidente_detectado`, con `incidente`, se usan
-- desde el PR 6: van aquí para no rehacer los mismos CHECK otra vez. Solo se agregan valores: ninguna fila actual los incumple.
-- Idempotente, con la forma de la 0368. Sin BEGIN/COMMIT (los pone el runner).

-- ACCESS EXCLUSIVE sobre la tabla: si otra sesión la tiene tomada, falla a los 5 s en vez de encolar las lecturas detrás.
SET LOCAL lock_timeout = '5s';

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_tipo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_tipo_chk
  CHECK (tipo IN ('solicitud_retirada', 'ot_asignada', 'ot_cerrada', 'novedad_recogida', 'llegada_flit',
                  'entrega_programada', 'entregado', 'alerta_sin_recoger', 'alerta_ot_abierta', 'alerta_en_flit',
                  'entrega_anulada', 'ticket_asignado', 'ticket_cambio', 'ticket_respuesta', 'ticket_vencido',
                  'tickets_nuevos', 'incidente_detectado')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_tipo_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_ref_tipo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_ref_tipo_chk
  CHECK (ref_tipo IS NULL OR ref_tipo IN ('recogida', 'recogida_ot', 'traslado', 'novedad', 'ticket', 'incidente')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_ref_tipo_chk;
