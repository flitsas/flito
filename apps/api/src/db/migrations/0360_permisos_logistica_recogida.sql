-- 0360_permisos_logistica_recogida.sql
-- Épica #15021 (ADR-0062, bloque 1; diseño §8) — las funciones de la recogida del día. Calco de la 0281 / 0285:
-- solo siembra de datos, idempotente, sin BEGIN/COMMIT.
--
--   · `logistica.recogida.ver`     — «Hoy», mensajeros por proveedor, parámetros y festivos (lectura).
--   · `logistica.recogida.operar`  — envíos (con su mensajero), acciones en lote, devolver y «Liberar OT», parámetros,
--                                    festivos, organismos en ruta y reabrir un cierre histórico. Define a «Operaciones».
--   · `logistica.recogida.asignar` — cambiar el mensajero de una OT enviada (D2). Define al «líder»: no hay rol líder
--                                    (regla 14), es un usuario al que el administrador da esta función desde el panel.
-- No existe `logistica.recogida.confirmar` nueva: es la del mensajero (0281) y no cambia. No hay confirmación del líder.
--
-- Árbol: las tres son OPCIONALES de `accion.logistica.ver_consola` («Hoy» vive en la consola de logística), como
-- `logistica.motivos.gestionar` (0285): nacen con su `padre_codigo` y se conceden aparte.
-- Reparto: las tres a `admin` (0226: admin = todo marcado). Al rol `proveedor`, `ver` y `asignar`: la 0299 (ADR-0040) ya
-- le da el perfil «Coordinador de proveedor» de logística, así que se calca su forma (JOIN: si el rol no existe, no
-- inserta nada). `operar` NO: el proveedor no envía. Con `asignar` cambia el mensajero solo de las OT de su proveedor
-- (alcance, en el servicio).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo) VALUES
  ('logistica.recogida.ver', 'logistica', 'Ver la recogida', 'Consultar la recogida del día: los documentos por recoger, las recogidas enviadas, los mensajeros de cada proveedor, los parámetros y los festivos.', 'operacion', 'accion.logistica.ver_consola'),
  ('logistica.recogida.operar', 'logistica', 'Enviar y operar la recogida', 'Mandar a recoger con su mensajero, marcar documentos en lote, devolverlos a pendientes, liberar una OT y ajustar parámetros, festivos, organismos en ruta y cierres históricos.', 'operacion', 'accion.logistica.ver_consola'),
  ('logistica.recogida.asignar', 'logistica', 'Cambiar el mensajero de una OT', 'Cambiar el mensajero de una OT ya enviada mientras el mensajero no la haya empezado.', 'operacion', 'accion.logistica.ver_consola')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES
  ('admin', 'logistica.recogida.ver'),
  ('admin', 'logistica.recogida.operar'),
  ('admin', 'logistica.recogida.asignar')
ON CONFLICT DO NOTHING;

INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT r.codigo, f.codigo
  FROM permisos_roles r
  JOIN permisos_funciones f ON f.codigo IN (
    'logistica.recogida.ver',
    'logistica.recogida.asignar'
  )
 WHERE r.codigo = 'proveedor'
ON CONFLICT DO NOTHING;
