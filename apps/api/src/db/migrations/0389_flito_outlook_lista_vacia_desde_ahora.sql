-- Épica #15147 — RN-OUT-8 cambia: lista de remitentes VACÍA = se aceptan los PDF de TODOS los remitentes
-- (decisión de la persona del 2026-12-21; aceptó por escrito el riesgo de que, sin DMARC, un From falsificado
-- auto-aplique un comprobante).
--
-- Por qué esta migración: con la regla anterior, una conexión sin remitentes ni llamaba a Graph ni avanzaba
-- last_poll_at, así que esas conexiones tienen last_poll_at NULL (o detenido el día en que se vació la lista).
-- Con la regla nueva, su primera lectura arrancaría desde ese punto (o desde historico_desde) y traería, de
-- TODOS los remitentes, el correo acumulado. Para que el cambio rija «desde ahora», a las conexiones sin
-- ninguna fila en flito_outlook_remitentes se les pone last_poll_at = now().
--
-- Alcance: solo 'activa' y 'pausada_auth' (reconectar tras pausada_auth conserva last_poll_at, RN-OUT-2).
-- 'desconectada' no se toca: al conectar de nuevo empieza de cero (last_poll_at NULL + histórico de 7 días).
--
-- Solo se tocan las conexiones «vencidas» según RN-OUT-7 (last_poll_at NULL o last_poll_at + intervalo <= now()):
-- una conexión que se leyó dentro de su intervalo no tiene correo acumulado que saltar. Eso hace inocua una
-- segunda ejecución inmediata (0 filas). Lo que NO es inocuo: re-ejecutarla más tarde, cuando una conexión sin
-- lista lleva más de su intervalo sin leerse (cron detenido, errores transitorios), adelanta su last_poll_at y
-- salta el correo llegado en ese hueco. El runner (db:apply) la aplica una sola vez por ambiente (por nombre),
-- así que eso solo ocurre con una ejecución manual.
--
-- No borra ni crea filas; no toca esquema.

UPDATE flito_outlook_conexiones c
SET
  last_poll_at = now(),
  actualizado_en = now()
WHERE c.estado IN ('activa', 'pausada_auth')
  AND NOT EXISTS (SELECT 1 FROM flito_outlook_remitentes r WHERE r.conexion_id = c.id)
  AND (c.last_poll_at IS NULL OR c.last_poll_at + c.intervalo_minutos * interval '1 minute' <= now());
