-- 0398_permisos_flito_tickets.sql
-- Épica #15202 (ADR-0069) — Permisos de los tickets de soporte. Diseño: docs/diseno/epica-15202-soporte-tickets.md §7.
--
-- Siembra los ítems «FLITO — Soporte» (`pagina.flito_tickets`, orden 170) y «FLITO — Configuración de soporte»
-- (`pagina.flito_tickets_config`, orden 180) bajo `menu.operaciones`, con sus acciones: ver, crear a nombre de otra persona,
-- gestionar y configurar. Las operaciones `tickets.*` nacen en el árbol: no se siembran. Las acciones de incidentes, del tablero
-- y de accesos de sistemas llegan con sus rutas (PR 2 y 6), en su propia migración.
--
-- Reparto: solo `admin`. El equipo de soporte recibe lo suyo desde el panel de permisos. El auditor NO recibe «Ver»: no es una
-- acción de lectura (datos personales y texto libre). INSERT idempotentes. Sin BEGIN/COMMIT (los pone el runner).

-- ÁRBOL GENERADO (inicio)
-- 2 ítems (nivel 2) y 4 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol tickets
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_tickets', 'flito_soat_e_impuestos', 'FLITO — Soporte', 'Entrar a la pantalla «FLITO — Soporte».', 'pagina', 'menu.operaciones', '2', '170'),
  ('pagina.flito_tickets_config', 'flito_soat_e_impuestos', 'FLITO — Configuración de soporte', 'Entrar a la pantalla «FLITO — Configuración de soporte».', 'pagina', 'menu.operaciones', '2', '180'),
  ('accion.tickets.ver', 'flito_soat_e_impuestos', 'Ver los tickets de soporte', 'Consultar los tickets de todos los sistemas, con los datos de quien reportó y su historial.', 'accion', 'pagina.flito_tickets', '3', '10'),
  ('accion.tickets.crear', 'flito_soat_e_impuestos', 'Crear tickets a nombre de otra persona', 'Registrar un ticket que alguien reportó por teléfono, correo o chat. También permite ver los tickets de todos los sistemas, con los datos de quien reportó.', 'accion', 'pagina.flito_tickets', '3', '20'),
  ('accion.tickets.gestionar', 'flito_soat_e_impuestos', 'Gestionar los tickets de soporte', 'Tomar, asignar, clasificar, anotar, responder, resolver y reabrir tickets. También permite ver los tickets de todos los sistemas, con los datos de quien reportó.', 'accion', 'pagina.flito_tickets', '3', '30'),
  ('accion.tickets_config.configurar', 'flito_soat_e_impuestos', 'Configurar los tickets de soporte', 'Administrar tipos, áreas, prioridades, módulos, reglas de área y las personas a las que se asignan tickets.', 'accion', 'pagina.flito_tickets_config', '3', '10')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las cuatro acciones y su cadena (ADR-0022 AC2). Ningún otro rol: el resto lo concede el panel de
-- permisos. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.tickets_config.configurar'),
  ('admin', 'accion.tickets.crear'),
  ('admin', 'accion.tickets.gestionar'),
  ('admin', 'accion.tickets.ver'),
  ('admin', 'menu.operaciones'),
  ('admin', 'pagina.flito_tickets'),
  ('admin', 'pagina.flito_tickets_config')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)
