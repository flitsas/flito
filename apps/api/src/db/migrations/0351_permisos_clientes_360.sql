-- Épica #14911 (ADR-0061) — Permisos de la ficha «CLIENTE 360» (solo lectura).
--
-- Siembra un ítem bajo Operaciones: «FLITO — Cliente 360» (`pagina.flito_clientes_360`, orden 130) con «Ver la ficha
-- de los clientes» (`accion.clientes_360.ver`, de lectura: lista de clientes y ficha) y «Ver el detalle de las cifras»
-- (`accion.clientes_360.ver_detalle`: proyecta placas, deja registro PII). Reparto: solo `admin` (ADR-0022 AC2); el
-- resto lo concede el panel de permisos. Las operaciones `clientes_360.*` nacen en el árbol (no se siembran). INSERT
-- idempotentes. El runner aplica este fichero en una transacción (`migrations/README.md`): no abre ninguna propia.
-- Solo permisos: sin tablas. Número: el libre en `develop` (d6b0dbd0); se renumera al integrar si otra rama lo toma.

-- ÁRBOL GENERADO (inicio)
-- 1 ítem (nivel 2) y 2 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol clientes-360
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_clientes_360', 'flito_soat_e_impuestos', 'FLITO — Cliente 360', 'Entrar a la pantalla «FLITO — Cliente 360».', 'pagina', 'menu.operaciones', '2', '130'),
  ('accion.clientes_360.ver', 'flito_soat_e_impuestos', 'Ver la ficha de los clientes', 'Consultar la lista de clientes con sus alertas y la ficha de cada uno: salud, alertas, operación y servicios.', 'accion', 'pagina.flito_clientes_360', '3', '10'),
  ('accion.clientes_360.ver_detalle', 'flito_soat_e_impuestos', 'Ver el detalle de las cifras', 'Abrir el detalle de una cifra de la ficha, con las placas de los trámites (queda registrado el acceso).', 'accion', 'pagina.flito_clientes_360', '3', '20')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las dos acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de
-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.clientes_360.ver'),
  ('admin', 'accion.clientes_360.ver_detalle'),
  ('admin', 'menu.operaciones'),
  ('admin', 'pagina.flito_clientes_360')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
