-- Épica #14712 — Permiso de los AJUSTES GLOBALES del motor de envío de soportes (interruptor y remitente): la función
-- que guarda `GET` y `PUT /api/flito/envio-soportes/ajustes` (antes una comparación por nombre de rol, prohibida por la
-- valla de la Épica #13411 / ADR-0023). Solo siembra de permisos: sin tablas. Idempotente.
--
-- La acción `accion.envios_config.ajustes` cuelga del ítem ya sembrado `pagina.flito_envios_config` (0346): sin menú
-- nuevo. Es EXCLUSIVA del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`, `exclusiva_admin = true`): ningún otro rol ni
-- excepción de usuario la conserva, y no la heredan `config.ver` ni `config.editar`. La operación
-- `envio_soportes.ajustes.gestionar` nace absorbida por la acción y no se siembra. Mismo patrón que la 0343. Valores =
-- los de `catalogoCompleto()` para el nodo.

-- 1. La acción, marcada como exclusiva del Administrador.
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden, exclusiva_admin) VALUES
  ('accion.envios_config.ajustes', 'flito_soat_e_impuestos', 'Gestionar los ajustes del motor de envío',
   'Encender o apagar el envío automático y fijar el remitente.',
   'accion', 'pagina.flito_envios_config', '3', '30', true)
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden, exclusiva_admin = EXCLUDED.exclusiva_admin
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden,
         permisos_funciones.exclusiva_admin)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden, EXCLUDED.exclusiva_admin);

-- 2. `admin` recibe la acción (toda siembra se le marca a `admin`, con el literal). Ningún otro rol.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.envios_config.ajustes')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 3. (= 0253 paso 2) Ningún rol distinto de `admin` conserva una exclusiva, y ningún usuario tiene excepción sobre ella.
DELETE FROM permisos_rol_funcion rf
 USING permisos_funciones f
 WHERE rf.funcion_codigo = f.codigo
   AND f.exclusiva_admin
   AND rf.rol_codigo <> 'admin';

DELETE FROM permisos_usuario_funcion uf
 USING permisos_funciones f
 WHERE uf.funcion_codigo = f.codigo
   AND f.exclusiva_admin;

-- 4. (= 0253 paso 3) `admin` tiene todas las exclusivas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT 'admin', f.codigo
  FROM permisos_funciones f
 WHERE f.exclusiva_admin
   AND EXISTS (SELECT 1 FROM permisos_roles r WHERE r.codigo = 'admin')
ON CONFLICT DO NOTHING;
