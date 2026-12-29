-- Épica #15147 (ADR-0066, PR 1 de 3) — Permisos de «Comprobantes desde Outlook».
--
-- Siembra el ítem «Finanzas — Comprobantes desde Outlook» (`pagina.flito_comprobantes_outlook`, orden 65, bajo `menu.financiera`,
-- junto a Comprobantes) y sus cinco acciones: «Ver el estado de la conexión» (`accion.comprobantes_outlook.ver`, de lectura),
-- «Conectar Outlook», «Desconectar Outlook», «Editar la frecuencia y los remitentes propios» y «Editar los remitentes de otro
-- usuario» (`editar_ajena`, abre el listado de conexiones ajenas). Reparto: solo `admin` (ADR-0022 AC2); a ningún otro rol por
-- defecto: Operaciones lo pide y el panel de permisos lo concede. Las operaciones `outlook_ingesta.conexion.*` nacen en el
-- árbol (no se siembran). INSERT idempotentes. El runner aplica este fichero en una transacción (`migrations/README.md`): no
-- abre ninguna propia. Solo permisos: sin tablas.

-- ÁRBOL GENERADO (inicio)
-- 1 ítem (nivel 2) y 5 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol comprobantes-outlook
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_comprobantes_outlook', 'finanzas', 'Finanzas — Comprobantes desde Outlook', 'Entrar a la pantalla «Finanzas — Comprobantes desde Outlook».', 'pagina', 'menu.financiera', '2', '65'),
  ('accion.comprobantes_outlook.ver', 'finanzas', 'Ver el estado de la conexión', 'Consultar el estado de la conexión del propio buzón de Outlook, su frecuencia y sus remitentes permitidos.', 'accion', 'pagina.flito_comprobantes_outlook', '3', '10'),
  ('accion.comprobantes_outlook.conectar', 'finanzas', 'Conectar Outlook', 'Conectar el propio buzón de Outlook para leer los comprobantes que llegan por correo.', 'accion', 'pagina.flito_comprobantes_outlook', '3', '20'),
  ('accion.comprobantes_outlook.desconectar', 'finanzas', 'Desconectar Outlook', 'Desconectar el propio buzón: se borra la autorización guardada y se deja de leer el correo.', 'accion', 'pagina.flito_comprobantes_outlook', '3', '30'),
  ('accion.comprobantes_outlook.editar_propia', 'finanzas', 'Editar la frecuencia y los remitentes propios', 'Cambiar cada cuántos minutos se lee el buzón propio y de qué remitentes se toman comprobantes.', 'accion', 'pagina.flito_comprobantes_outlook', '3', '40'),
  ('accion.comprobantes_outlook.editar_ajena', 'finanzas', 'Editar los remitentes de otro usuario', 'Ver las conexiones de los demás usuarios (sin su autorización) y editar sus remitentes permitidos.', 'accion', 'pagina.flito_comprobantes_outlook', '3', '50')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las cinco acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de
-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.comprobantes_outlook.conectar'),
  ('admin', 'accion.comprobantes_outlook.desconectar'),
  ('admin', 'accion.comprobantes_outlook.editar_ajena'),
  ('admin', 'accion.comprobantes_outlook.editar_propia'),
  ('admin', 'accion.comprobantes_outlook.ver'),
  ('admin', 'menu.financiera'),
  ('admin', 'pagina.flito_comprobantes_outlook')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
