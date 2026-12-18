-- Épica #15149 (ADR-0067) — Permisos de «Drives y secretarías».
--
-- Siembra el ítem «FLITO — Drives y secretarías» (`pagina.flito_drives_secretarias`, orden 160, bajo `menu.operaciones`, grupo FLITO
-- (SOAT e Impuestos)) y sus dos acciones: «Operar los Drives de las secretarías» (`accion.drives_secretarias.operar`: ver el
-- catálogo, listar PDF, historial/detalle y procesar a mano) y «Administrar los Drives de las secretarías»
-- (`accion.drives_secretarias.administrar`: alta, edición, pausa, probar, resolver enlace y automático). Las operaciones
-- `drives_secretarias.*` nacen en el árbol (no se siembran). INSERT idempotentes. El runner aplica este fichero en una
-- transacción (`migrations/README.md`): no abre ninguna propia. Solo permisos: sin tablas.
--
-- Reparto: (1) GENERADO, solo `admin` (ADR-0022 AC2). (2) A MANO, fuera de las marcas: RECONDUCCIÓN de quien ya operaba el Drive
-- de derechos. Quien tiene `accion.derechos.procesar_drive` (por rol o por excepción de usuario `conceder`) recibe
-- `accion.drives_secretarias.operar` con su cadena, para no quedar sin acceso cuando la pestaña Drive de Derechos pase a la
-- pantalla única; quien la tiene REVOCADA (`revocar`) recibe la revocación equivalente. NO se les quita nada: los permisos
-- `derechos.drive.*` siguen válidos en la fachada. `administrar` NO se reconduce: es solo de `admin` hasta que el panel de
-- permisos lo conceda. Sin rol `operaciones` (fusionado en `admin`, CF-12).

-- ÁRBOL GENERADO (inicio)
-- 1 ítem (nivel 2) y 2 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol drives-secretarias
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.flito_drives_secretarias', 'flito_soat_e_impuestos', 'FLITO — Drives y secretarías', 'Entrar a la pantalla «FLITO — Drives y secretarías».', 'pagina', 'menu.operaciones', '2', '160'),
  ('accion.drives_secretarias.operar', 'flito_soat_e_impuestos', 'Operar los Drives de las secretarías', 'Ver el catálogo de Drives, listar sus PDF, ver el historial y detalle de cada archivo y procesar un PDF a mano.', 'accion', 'pagina.flito_drives_secretarias', '3', '10'),
  ('accion.drives_secretarias.administrar', 'flito_soat_e_impuestos', 'Administrar los Drives de las secretarías', 'Dar de alta, editar y pausar las carpetas de las secretarías, probar el acceso, resolver enlaces y programar el procesamiento automático.', 'accion', 'pagina.flito_drives_secretarias', '3', '20')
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
  ('admin', 'accion.drives_secretarias.administrar'),
  ('admin', 'accion.drives_secretarias.operar'),
  ('admin', 'menu.operaciones'),
  ('admin', 'pagina.flito_drives_secretarias')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)

-- RECONDUCCIÓN (a mano): quien ya operaba el Drive de derechos recibe `operar` (nunca `administrar`) con su cadena.
-- a) Por ROL: cada rol con `accion.derechos.procesar_drive`.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT DISTINCT rf.rol_codigo, n.fn
FROM permisos_rol_funcion rf
CROSS JOIN (VALUES
  ('menu.operaciones'),
  ('pagina.flito_drives_secretarias'),
  ('accion.drives_secretarias.operar')
) AS n(fn)
WHERE rf.funcion_codigo = 'accion.derechos.procesar_drive'
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- b) Por EXCEPCIÓN de usuario: `conceder` de la vieja → `conceder` de la nueva (con su cadena); `revocar` → `revocar` de `operar`.
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT uf.user_id, n.fn, 'conceder'
FROM permisos_usuario_funcion uf
CROSS JOIN (VALUES
  ('menu.operaciones'),
  ('pagina.flito_drives_secretarias'),
  ('accion.drives_secretarias.operar')
) AS n(fn)
WHERE uf.funcion_codigo = 'accion.derechos.procesar_drive' AND uf.efecto = 'conceder'
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT uf.user_id, 'accion.drives_secretarias.operar', 'revocar'
FROM permisos_usuario_funcion uf
WHERE uf.funcion_codigo = 'accion.derechos.procesar_drive' AND uf.efecto = 'revocar'
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;
