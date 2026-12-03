-- 0335_procesos_automaticos_pagina.sql
-- Épica #14596, bloque 6 (D7, decisión de David del 2026-12-03) — «Administración › Procesos automáticos»: los
--   interruptores del detector RUNT y de la verificación de vigencia SOAT salen de Trámites › Sincronización. Siembra
--   el ítem `pagina.procesos_automaticos` (Administración, orden 80) y sus dos acciones `accion.procesos_automaticos.ver`
--   y `.configurar`, que conceden las operaciones `procesos_automaticos.corridas.ver` / `.configurar` (nacen en el árbol:
--   no se siembran, como las de la 0321). Reparto: `admin`, y un CALCO a quien hoy puede configurar la sincronización
--   (la acción `accion.tramites.configurar_sincronizacion`, que absorbe `tramites.sincronizacion.configurar`), para
--   que nadie que hoy cambia el detector pierda esa capacidad. Quien solo tiene `sync.sync.ver_estado` NO recibe nada
--   (decisión humana). No quita nada: la sincronización de FLIT 1 y FLIT 2 queda exactamente como está.
-- Autor: equipo FLITO. Antecedentes: 0321 (forma generada del ítem y su reparto), 0240 (calco de rol y de usuario),
--   0217/0233 (la función de la sincronización y su acción). Diseño: docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md (D7.2, D7.4).
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo. El bloque DO lleva dollar-quoting etiquetado.
--   - Idempotente: upsert con IS DISTINCT FROM y ON CONFLICT DO NOTHING. La 2a pasada no cambia filas.
--   - Sin DELETE ni UPDATE de permisos existentes.

-- ── Paso 1 y 2 — El ítem, sus acciones y el reparto a `admin` (generados desde el código) ────────
-- ÁRBOL GENERADO (inicio)
-- 1 ítems (nivel 2) y 2 acciones (nivel 3). Generado: no editar a mano.
-- Regenerar con: npm run permisos:seed -w apps/api -- --arbol procesos-automaticos
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('pagina.procesos_automaticos', 'administracion', 'Procesos automáticos', 'Entrar a la pantalla «Procesos automáticos».', 'pagina', 'menu.administracion', '2', '80'),
  ('accion.procesos_automaticos.ver', 'administracion', 'Ver los procesos automáticos', 'Consultar el estado, la hora y la última corrida del detector RUNT y de la verificación de vigencia SOAT.', 'accion', 'pagina.procesos_automaticos', '3', '10'),
  ('accion.procesos_automaticos.configurar', 'administracion', 'Configurar los procesos automáticos', 'Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.', 'accion', 'pagina.procesos_automaticos', '3', '20')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe las dos acciones y su cadena (ADR-0022 AC2). JOIN a permisos_roles: un ambiente sin el rol recibe
-- 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.procesos_automaticos.configurar'),
  ('admin', 'accion.procesos_automaticos.ver'),
  ('admin', 'menu.administracion'),
  ('admin', 'pagina.procesos_automaticos')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
-- ÁRBOL GENERADO (fin)

-- ── Paso 3 — Calco a los ROLES que hoy configuran la sincronización (sin quitársela) ────────────
--   Origen: la acción del árbol (la marca real desde la 0233) o, por si quedara alguna, la operación absorbida.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT DISTINCT o.rol_codigo, v.fn
  FROM permisos_rol_funcion o
 CROSS JOIN (VALUES ('menu.administracion'), ('pagina.procesos_automaticos'),
                    ('accion.procesos_automaticos.ver'), ('accion.procesos_automaticos.configurar')) AS v(fn)
 WHERE o.funcion_codigo IN ('accion.tramites.configurar_sincronizacion', 'tramites.sincronizacion.configurar')
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- ── Paso 4a — Usuarios: el `conceder` de la sincronización concede lo nuevo que su rol no le da ───
--   (si el usuario ya tiene una fila propia de esa función, su decisión explícita gana).
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, v.fn, 'conceder'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 CROSS JOIN (VALUES ('menu.administracion'), ('pagina.procesos_automaticos'),
                    ('accion.procesos_automaticos.ver'), ('accion.procesos_automaticos.configurar')) AS v(fn)
 WHERE k.funcion_codigo IN ('accion.tramites.configurar_sincronizacion', 'tramites.sincronizacion.configurar')
   AND k.efecto = 'conceder'
   AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion rx WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = v.fn)
   AND NOT EXISTS (SELECT 1 FROM permisos_usuario_funcion x WHERE x.user_id = k.user_id AND x.funcion_codigo = v.fn)
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- ── Paso 4b — Usuarios: el `revocar` de la sincronización sobre un rol que la tiene → `revocar` del ítem ──
--   (el rol recibe el ítem en el paso 3; el usuario al que se le quitó la sincronización sigue sin verlo).
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, 'pagina.procesos_automaticos', 'revocar'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 WHERE k.funcion_codigo IN ('accion.tramites.configurar_sincronizacion', 'tramites.sincronizacion.configurar')
   AND k.efecto = 'revocar'
   AND EXISTS (SELECT 1 FROM permisos_rol_funcion rx
                WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = 'pagina.procesos_automaticos')
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- ── Resumen y consistencia, para el log del CD ───────────────────────────────────────────────────
DO $resumen0335$
DECLARE n_pagina int; n_acciones int; n_admin int; n_roles int;
BEGIN
  SELECT count(*) INTO n_pagina FROM permisos_funciones
   WHERE codigo = 'pagina.procesos_automaticos' AND tipo = 'pagina' AND padre_codigo = 'menu.administracion';
  SELECT count(*) INTO n_acciones FROM permisos_funciones
   WHERE codigo IN ('accion.procesos_automaticos.ver', 'accion.procesos_automaticos.configurar')
     AND tipo = 'accion' AND padre_codigo = 'pagina.procesos_automaticos';
  -- `admin` con las tres (si el rol existe en este ambiente).
  SELECT count(*) INTO n_admin FROM permisos_rol_funcion
   WHERE rol_codigo = 'admin' AND funcion_codigo IN
     ('pagina.procesos_automaticos', 'accion.procesos_automaticos.ver', 'accion.procesos_automaticos.configurar');
  IF n_pagina <> 1 OR n_acciones <> 2
     OR (EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin') AND n_admin <> 3) THEN
    RAISE EXCEPTION '0335: procesos automáticos inconsistente (pagina=%, acciones=%, admin=%)', n_pagina, n_acciones, n_admin;
  END IF;
  SELECT count(DISTINCT rol_codigo) INTO n_roles FROM permisos_rol_funcion WHERE funcion_codigo = 'pagina.procesos_automaticos';
  RAISE NOTICE '0335: pagina.procesos_automaticos sembrada con 2 acciones; % rol(es) con la página', n_roles;
END $resumen0335$;
