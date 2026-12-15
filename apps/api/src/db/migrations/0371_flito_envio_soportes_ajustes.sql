-- 0371_flito_envio_soportes_ajustes.sql
-- Épica #14712: ajustes globales del motor de envío de soportes (interruptor y remitente), editables desde el sistema.
-- Singleton (id = 1). Sin fila, valen las variables ENVIO_SOPORTES_CRON y SMTP_FROM (valor por defecto); con fila,
-- manda la fila. Auditoría: actualizado_por / actualizado_en (más audit_logs desde la ruta).
-- Sin BEGIN/COMMIT: el runner envuelve el archivo. Idempotente.
CREATE TABLE IF NOT EXISTS flito_envio_soportes_ajustes (
  id smallint PRIMARY KEY,
  habilitado boolean NOT NULL,
  remitente varchar(254),
  actualizado_por integer REFERENCES users(id),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_envio_soportes_ajustes_singleton CHECK (id = 1)
);
