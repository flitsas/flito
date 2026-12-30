-- 0399_permisos_flito_tickets_accesos.sql
-- Épica #15202 (ADR-0069) — Permiso para administrar los sistemas que crean tickets por la API y sus claves. Diseño:
-- docs/diseno/epica-15202-soporte-tickets.md §6.1 y §7. Solo siembra de permisos: sin tablas.
--
-- La acción `accion.tickets_config.accesos` cuelga del ítem ya sembrado `pagina.flito_tickets_config` (0398): sin menú nuevo. Es
-- EXCLUSIVA del Administrador (`FUNCIONES_EXCLUSIVAS_ADMIN`, `exclusiva_admin = true`): ningún otro rol ni excepción de usuario la
-- conserva. La operación `tickets.credenciales.administrar` nace absorbida por ella y no se siembra. Molde: 0372.
--
-- Idempotente. Sin BEGIN/COMMIT (los pone el runner).

-- ÁRBOL GENERADO (inicio)
-- 1. La acción, marcada como exclusiva del Administrador. Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol tickets --tramo accesos
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden, exclusiva_admin) VALUES
  ('accion.tickets_config.accesos', 'flito_soat_e_impuestos', 'Administrar accesos de sistemas', 'Registrar los sistemas que pueden crear tickets y emitir, cambiar o revocar sus claves de acceso.', 'accion', 'pagina.flito_tickets_config', '3', '20', true)
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio, descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo, nivel = EXCLUDED.nivel, orden = EXCLUDED.orden, exclusiva_admin = EXCLUDED.exclusiva_admin
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion, permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden, permisos_funciones.exclusiva_admin)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion, EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden, EXCLUDED.exclusiva_admin);

-- 2. `admin` recibe la acción (su cadena ya la tiene por la 0398). JOIN: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.tickets_config.accesos')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 3. Ningún otro rol la conserva y ningún usuario tiene excepción sobre ella.
DELETE FROM permisos_rol_funcion WHERE funcion_codigo = 'accion.tickets_config.accesos' AND rol_codigo <> 'admin';
DELETE FROM permisos_usuario_funcion WHERE funcion_codigo = 'accion.tickets_config.accesos';
-- ÁRBOL GENERADO (fin)
