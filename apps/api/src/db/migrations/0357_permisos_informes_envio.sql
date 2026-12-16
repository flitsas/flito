-- Épica #14911 (ADR-0061, PR c1) — Permisos de «Enviar informes al cliente» y «Programar informes».
--
-- Suma dos acciones al ítem «FLITO — Informes» (`pagina.flito_informes`): «Enviar informes al cliente»
-- (`accion.informes.enviar` → operación `informes.informe.enviar`) y «Programar informes» (`accion.informes.programar` →
-- `informes.programaciones.gestionar`). Reparto: solo `admin` (ADR-0022 AC2); el resto lo concede el panel de permisos.
-- Las operaciones `informes.*` nacen en el árbol (no se siembran).
--
-- Es la salida COMPLETA del generador del área `informes` (seis acciones): la 0354 no se edita porque ya está aplicada
-- en DEV, y repetir aquí sus filas es inocuo (`ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM` en la siembra,
-- `DO NOTHING` en el reparto). El runner aplica este fichero en una transacción (`migrations/README.md`): no abre
-- ninguna propia. Solo permisos: sin tablas. Número provisional: se renumera al integrar si otra rama lo toma.

-- ÁRBOL GENERADO (inicio)
-- 2 ítems (nivel 2) y 6 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol informes
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_informes', 'flito_soat_e_impuestos', 'FLITO — Informes', 'Entrar a la pantalla «FLITO — Informes».', 'pagina', 'menu.operaciones', '2', '140'),
  ('pagina.flito_informes_modelos', 'flito_soat_e_impuestos', 'FLITO — Modelos de informe', 'Entrar a la pantalla «FLITO — Modelos de informe».', 'pagina', 'menu.operaciones', '2', '150'),
  ('accion.informes.ver', 'flito_soat_e_impuestos', 'Ver los informes', 'Consultar la lista de informes generados para los clientes, su detalle y su PDF.', 'accion', 'pagina.flito_informes', '3', '10'),
  ('accion.informes.generar', 'flito_soat_e_impuestos', 'Generar informes', 'Generar el informe de un cliente con un modelo, editar sus hallazgos y confirmarlo cuando requiere revisión.', 'accion', 'pagina.flito_informes', '3', '20'),
  ('accion.informes.enviar', 'flito_soat_e_impuestos', 'Enviar informes al cliente', 'Enviar por correo el PDF de un informe a los destinatarios del cliente, reenviarlo y reintentar un envío fallido.', 'accion', 'pagina.flito_informes', '3', '30'),
  ('accion.informes.programar', 'flito_soat_e_impuestos', 'Programar informes', 'Crear, cambiar, pausar y eliminar las programaciones que generan los informes periódicos de un cliente.', 'accion', 'pagina.flito_informes', '3', '40'),
  ('accion.informes_modelos.ver', 'flito_soat_e_impuestos', 'Ver los modelos de informe', 'Consultar los modelos de informe: sus secciones, indicadores y si requieren revisión.', 'accion', 'pagina.flito_informes_modelos', '3', '10'),
  ('accion.informes_modelos.gestionar', 'flito_soat_e_impuestos', 'Gestionar los modelos de informe', 'Crear, cambiar y eliminar modelos de informe.', 'accion', 'pagina.flito_informes_modelos', '3', '20')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las 6 acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de
-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.informes_modelos.gestionar'),
  ('admin', 'accion.informes_modelos.ver'),
  ('admin', 'accion.informes.enviar'),
  ('admin', 'accion.informes.generar'),
  ('admin', 'accion.informes.programar'),
  ('admin', 'accion.informes.ver'),
  ('admin', 'menu.operaciones'),
  ('admin', 'pagina.flito_informes'),
  ('admin', 'pagina.flito_informes_modelos')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
