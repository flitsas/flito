-- 0366_permisos_logistica_direcciones.sql
-- Épica #15021 (bloque 4; diseño §8, decisión 19) — las funciones de la libreta de direcciones de entrega
-- (`flito-logistica-direcciones.routes.ts`). Calco de la 0360: solo siembra de datos, idempotente, sin BEGIN/COMMIT.
--
--   · `logistica.direcciones.ver`       — consultar la libreta de una compañía (y el listado de compañías de la
--                                         consola) para elegir la dirección de una entrega. Lectura.
--   · `logistica.direcciones.gestionar` — agregar, editar, marcar la predeterminada y desactivar. Nunca se borra.
--
-- Árbol: las dos son OPCIONALES de `accion.logistica.ver_consola`, como las de la recogida (0360) y
-- `logistica.motivos.gestionar` (0285): nacen con su `padre_codigo` y se conceden aparte.
-- Reparto: las dos a `admin` (0226: admin = todo marcado) y al rol `proveedor`, que ya trae el perfil «Coordinador de
-- proveedor» de logística (0299 / ADR-0040): decisión 19. Se calca la forma de la 0299 (JOIN: si el rol no existe, no
-- inserta nada). El proveedor solo alcanza las direcciones de SUS compañías (alcance, en el servicio).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo) VALUES
  ('logistica.direcciones.ver', 'logistica', 'Ver las direcciones de entrega', 'Consultar la libreta de direcciones de entrega de una compañía para elegir a dónde se lleva una entrega.', 'operacion', 'accion.logistica.ver_consola'),
  ('logistica.direcciones.gestionar', 'logistica', 'Gestionar las direcciones de entrega', 'Agregar, editar y desactivar las direcciones de entrega de una compañía y marcar la predeterminada. Nunca se borran: desactivar conserva lo que ya salió en las actas.', 'operacion', 'accion.logistica.ver_consola')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo) VALUES
  ('admin', 'logistica.direcciones.ver'),
  ('admin', 'logistica.direcciones.gestionar')
ON CONFLICT DO NOTHING;

INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT r.codigo, f.codigo
  FROM permisos_roles r
  JOIN permisos_funciones f ON f.codigo IN (
    'logistica.direcciones.ver',
    'logistica.direcciones.gestionar'
  )
 WHERE r.codigo = 'proveedor'
ON CONFLICT DO NOTHING;
