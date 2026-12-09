-- 0340_permisos_lotes_entrega.sql
-- Épica #14782 (ADR-0057) — Lote «entregado» para FLIT 2: FLITO arma el lote, FLIT 2 lo aplica. Diseño
-- docs/diseno/epica-14782-lote-entregado-flit2.md §3 «Migración de permisos y retiro».
-- Autor: equipo FLITO (backend-agent).
--
-- Molde: 0324/0336 (siembra + calco de roles y usuarios) y 0240 (borrado del catálogo). En este orden:
--   1. Siembra «Generar lotes para FLIT 2» (orden 80, el que deja «Entregar trámites») y «Ver lotes para FLIT 2»
--      (orden 110, al final del ítem: no mueve el orden de las acciones ya sembradas) bajo `pagina.flito_tramites`.
--      Las operaciones `tramites.lotes.generar` / `tramites.lotes.ver` nacen absorbidas
--      (`OPERACIONES_NACIDAS_EN_EL_ARBOL`): no se siembran.
--   2. Reparto: `admin` las dos; `auditor` solo «Ver» (es de lectura, R7). JOIN a permisos_roles: un ambiente sin el
--      rol recibe 0 filas.
--   3. Calco a roles: todo rol con `accion.tramites.entregar` recibe las dos.
--   4. Calco a usuarios: 4a `conceder` de entregar → `conceder` de las dos (si su rol no se las da); 4b `revocar` de
--      entregar sobre un rol que ya recibe las nuevas → `revocar` de las nuevas (sigue sin poder).
--   5. Resumen: excepción si falta una acción o si `admin` no las tiene.
-- El RETIRO de «Entregar trámites» va aparte, en la 0341 (forma de la 0243: solo DELETE), para que el pliegue del mundo
-- plano de los tests de paridad lo vea como retiro sin ver esta siembra. Corre después de esta: el calco ya se hizo.
-- Idempotente: los INSERT llevan ON CONFLICT y el calco a usuarios no duplica (NOT EXISTS). Tras la 0341 el calco sale
-- de filas ya borradas (0 filas). Sin BEGIN/COMMIT (lo pone el runner). Sin PII.

-- 1. Siembra.
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.tramites.generar_lote_entrega', 'tramites', 'Generar lotes para FLIT 2', 'Armar el lote de trámites listos que FLIT 2 pasa a Entregado, y anularlo.', 'accion', 'pagina.flito_tramites', '3', '80'),
  ('accion.tramites.ver_lotes_entrega', 'tramites', 'Ver lotes para FLIT 2', 'Consultar los lotes enviados a FLIT 2, su texto y el avance de cada trámite.', 'accion', 'pagina.flito_tramites', '3', '110')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- 2. Reparto de partida.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.tramites.generar_lote_entrega'),
  ('admin', 'accion.tramites.ver_lotes_entrega'),
  ('auditor', 'accion.tramites.ver_lotes_entrega')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 3. Calco a roles: quien podía Entregar, ahora genera y ve lotes (R7).
-- Forma canónica de la copia viva (0227): la reconoce el pliegue de los tests de paridad.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT o.rol_codigo, v.fn FROM permisos_rol_funcion o CROSS JOIN (VALUES ('accion.tramites.generar_lote_entrega'), ('accion.tramites.ver_lotes_entrega')) AS v(fn)
WHERE o.funcion_codigo = 'accion.tramites.entregar'
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 4a. Calco a usuarios: el `conceder` de Entregar concede las dos que su rol no le da.
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, v.fn, 'conceder'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 CROSS JOIN (VALUES ('accion.tramites.generar_lote_entrega'), ('accion.tramites.ver_lotes_entrega')) AS v(fn)
 WHERE k.funcion_codigo = 'accion.tramites.entregar'
   AND k.efecto = 'conceder'
   AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion rx WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = v.fn)
   AND NOT EXISTS (SELECT 1 FROM permisos_usuario_funcion x WHERE x.user_id = k.user_id AND x.funcion_codigo = v.fn)
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- 4b. El `revocar` de Entregar sobre un rol que ya recibe las nuevas pasa a `revocar` de las nuevas.
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, v.fn, 'revocar'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 CROSS JOIN (VALUES ('accion.tramites.generar_lote_entrega'), ('accion.tramites.ver_lotes_entrega')) AS v(fn)
 WHERE k.funcion_codigo = 'accion.tramites.entregar'
   AND k.efecto = 'revocar'
   AND EXISTS (SELECT 1 FROM permisos_rol_funcion rx WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = v.fn)
   AND NOT EXISTS (SELECT 1 FROM permisos_usuario_funcion x WHERE x.user_id = k.user_id AND x.funcion_codigo = v.fn)
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- 5. Resumen.
DO $resumen_0340$
DECLARE n_acciones int; n_admin int;
BEGIN
  SELECT count(*) INTO n_acciones FROM permisos_funciones
   WHERE codigo IN ('accion.tramites.generar_lote_entrega', 'accion.tramites.ver_lotes_entrega')
     AND tipo = 'accion' AND padre_codigo = 'pagina.flito_tramites';
  IF n_acciones <> 2 THEN
    RAISE EXCEPTION '0340: faltan acciones de lotes para FLIT 2 bajo pagina.flito_tramites (hay %)', n_acciones;
  END IF;
  SELECT count(*) INTO n_admin FROM permisos_rol_funcion
   WHERE rol_codigo = 'admin' AND funcion_codigo IN ('accion.tramites.generar_lote_entrega', 'accion.tramites.ver_lotes_entrega');
  IF EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin') AND n_admin <> 2 THEN
    RAISE EXCEPTION '0340: admin no recibió las dos acciones de lotes para FLIT 2 (tiene %)', n_admin;
  END IF;
END $resumen_0340$;
