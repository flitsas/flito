-- Épica #14712 (ADR-0060, delta D7) — Permisos del ENVÍO AUTOMÁTICO DE SOPORTES POR CORREO.
--
-- Siembra dos ítems bajo Operaciones: «Envío de soportes» (`pagina.flito_envios`, orden 110) con «Ver la bandeja de
-- envíos» (`accion.envios.ver_bandeja`, de lectura) y «Enviar soportes por correo» (`accion.envios.enviar`), y
-- «Configuración de envíos» (`pagina.flito_envios_config`, orden 120) con «Configurar el envío de soportes»
-- (`accion.envios_config.configurar`). Reparto: solo `admin` (ADR-0022 AC2); el resto lo concede el panel de permisos.
-- Las operaciones `envio_soportes.*` nacen en el árbol (no se siembran). INSERT idempotentes. El runner aplica este
-- fichero en una transacción (`migrations/README.md`): no abre ninguna propia. Solo permisos: sin tablas.

-- ÁRBOL GENERADO (inicio)
-- 2 ítems (nivel 2) y 3 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol envio-soportes
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_envios', 'flito_soat_e_impuestos', 'FLITO — Envío de soportes', 'Entrar a la pantalla «FLITO — Envío de soportes».', 'pagina', 'menu.operaciones', '2', '110'),
  ('pagina.flito_envios_config', 'flito_soat_e_impuestos', 'FLITO — Configuración de envíos', 'Entrar a la pantalla «FLITO — Configuración de envíos».', 'pagina', 'menu.operaciones', '2', '120'),
  ('accion.envios.ver_bandeja', 'flito_soat_e_impuestos', 'Ver la bandeja de envíos', 'Consultar los envíos de soportes por correo y sus avisos de fallo, sin los correos de destino.', 'accion', 'pagina.flito_envios', '3', '10'),
  ('accion.envios.enviar', 'flito_soat_e_impuestos', 'Enviar soportes por correo', 'Enviar a mano los soportes de los trámites listos y dar por vistos los avisos de fallo.', 'accion', 'pagina.flito_envios', '3', '20'),
  ('accion.envios_config.configurar', 'flito_soat_e_impuestos', 'Configurar el envío de soportes', 'Definir por compañía qué soportes se envían, a quién y a qué horas, y probar el envío con el usuario de prueba.', 'accion', 'pagina.flito_envios_config', '3', '10')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las tres acciones y su cadena (delta D7; ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel
-- de permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.envios_config.configurar'),
  ('admin', 'accion.envios.enviar'),
  ('admin', 'accion.envios.ver_bandeja'),
  ('admin', 'menu.operaciones'),
  ('admin', 'pagina.flito_envios'),
  ('admin', 'pagina.flito_envios_config')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
