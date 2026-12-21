-- 0391_flito_envio_soportes_config_motivo_cierre.sql
-- Bug #15200 — «Eliminar programación»: cerrar la versión abierta de una línea SIN sucesora y que el historial
-- diga «Eliminada» en vez de confundirse con un cierre por edición.
--
-- Por qué hace falta una marca y no basta «cerrada sin sucesora»: 0386 rellenó `linea_id = id` en las versiones
-- previas, así que cada versión histórica (cerradas por edición antes de #15200) es hoy una línea de una sola fila
-- cerrada sin sucesora. Sin la marca, todo el historial viejo se leería como «eliminado».
--
-- `motivo_cierre`: NULL = abierta, o cerrada por una versión nueva (editar / pausar / activar) o legado.
--                  'eliminada' = cerrada por «Eliminar programación» (no tiene sucesora).
-- 0388 y 0390 reservadas por otras sesiones y 0389 tomada por el Bug #15147 → siguiente libre 0391.
-- Idempotente. Sin BEGIN/COMMIT: el runner envuelve el archivo.

ALTER TABLE flito_envio_soportes_config
  ADD COLUMN IF NOT EXISTS motivo_cierre varchar(12);

ALTER TABLE flito_envio_soportes_config
  DROP CONSTRAINT IF EXISTS ck_flito_envio_soportes_config_motivo_cierre;

ALTER TABLE flito_envio_soportes_config
  ADD CONSTRAINT ck_flito_envio_soportes_config_motivo_cierre CHECK (
    motivo_cierre IS NULL OR (motivo_cierre = 'eliminada' AND vigente_hasta IS NOT NULL)
  );

COMMENT ON COLUMN flito_envio_soportes_config.motivo_cierre IS
  'Bug #15200: NULL = abierta o cerrada por versión nueva; eliminada = cerrada por «Eliminar programación».';
