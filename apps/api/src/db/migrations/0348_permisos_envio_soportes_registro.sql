-- Épica #14712 (bloques 3–5) — Permisos del envío de soportes añadidos TRAS la 0346 (ya aplicada: no se modifica).
--
-- Tres acciones nuevas, solo para `admin` (delta D7; ADR-0022 AC2):
--   · «Ver el registro de envíos» (`accion.envios.ver_registro`, bajo `pagina.flito_envios`): aparte de la bandeja
--     porque devuelve los correos de destino (lectura registrada en `pii_access_log`).
--   · «Reenviar soportes por correo» (`accion.envios.reenviar`, bajo `pagina.flito_envios`).
--   · «Ver la configuración de envíos» (`accion.envios_config.ver`, bajo `pagina.flito_envios_config`).
-- Las operaciones nuevas `envio_soportes.*` (bandeja, registro, reenvío, config ver/historial/editar, correos de la
-- compañía) nacen en el árbol y las conceden las acciones en memoria (`acciones-envio-soportes.ts`): no se siembran,
-- tampoco las que ganan las acciones existentes de la 0346. Los ítems y el elemento ya los repartió la 0346.
-- Idempotente: `ON CONFLICT` en las dos tablas. El runner aplica este fichero en una transacción: no abre ninguna propia.

-- ÁRBOL GENERADO (inicio)
-- 0 ítems (nivel 2) y 3 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol envio-soportes --tramo registro
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.envios.ver_registro', 'flito_soat_e_impuestos', 'Ver el registro de envíos', 'Consultar los envíos de soportes de un trámite con sus destinatarios (correos: queda registrado el acceso).', 'accion', 'pagina.flito_envios', '3', '30'),
  ('accion.envios.reenviar', 'flito_soat_e_impuestos', 'Reenviar soportes por correo', 'Volver a enviar los soportes de un trámite a los destinatarios actuales de la configuración.', 'accion', 'pagina.flito_envios', '3', '40'),
  ('accion.envios_config.ver', 'flito_soat_e_impuestos', 'Ver la configuración de envíos', 'Consultar por compañía la configuración vigente, su historial y los correos de la compañía.', 'accion', 'pagina.flito_envios_config', '3', '20')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las tres acciones nuevas (delta D7; ADR-0022 AC2); el ítem y el elemento ya los tiene (la 0346).
-- Ningún otro rol: el resto lo concede el panel de permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.envios_config.ver'),
  ('admin', 'accion.envios.reenviar'),
  ('admin', 'accion.envios.ver_registro')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
