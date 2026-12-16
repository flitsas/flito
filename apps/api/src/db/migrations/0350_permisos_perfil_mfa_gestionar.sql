-- 0350_permisos_perfil_mfa_gestionar.sql
-- Épica #14706 — Addendum 2026-12-11 de ADR-0059 (revoca D7): la autogestión del MFA (vincular, confirmar, rotar y
-- desactivar el propio, `/api/auth/mfa/*`) deja de colgar de «Cambiar mi contraseña» y gana permiso propio, revocable.
-- Autor: equipo FLITO (backend-agent).
--
-- Molde: 0340 (siembra + calco de roles y usuarios). En este orden:
--   1. Siembra «Gestionar mi MFA» (`accion.perfil.gestionar_mfa`, orden 30, tras «Cambiar mi contraseña») bajo
--      `pagina.perfil`. La operación `perfil.mfa.gestionar` nace absorbida (partida `pagina.perfil`): no se siembra.
--      NO es de reparto universal: el cuadro de permisos puede quitarla a un rol o a un usuario.
--   2. Calco a roles (default = comportamiento de hoy): todo rol con `pagina.perfil` la recibe. JOIN implícito: un
--      ambiente sin roles recibe 0 filas.
--   3. Calco a usuarios: 3a `conceder` de `pagina.perfil` → `conceder` de la acción (si su rol no se la da);
--      3b `revocar` de `pagina.perfil` o de «Cambiar mi contraseña» sobre un rol que ya la recibe → `revocar` de la
--      acción: hasta hoy ese usuario no podía tocar su MFA (la guarda era `perfil.contrasena.cambiar`) y sigue sin poder.
--   4. Resumen: excepción si falta la acción o si `admin` no la tiene.
-- El desafío de login (`/api/auth/desafio/*`) no depende de esta acción. Idempotente: ON CONFLICT en todos los INSERT y
-- NOT EXISTS en el calco a usuarios. Sin BEGIN/COMMIT (lo pone el runner). Sin PII.

-- 1. Siembra.
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.perfil.gestionar_mfa', 'general', 'Gestionar mi MFA', 'Activar, rotar o desactivar el MFA propio.', 'accion', 'pagina.perfil', '3', '30')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- 2. Calco a roles: quien abre Perfil gestiona su MFA (como hoy).
-- Forma canónica de la copia viva (0227): la reconoce el pliegue de los tests de paridad.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT o.rol_codigo, v.fn FROM permisos_rol_funcion o CROSS JOIN (VALUES ('accion.perfil.gestionar_mfa')) AS v(fn)
WHERE o.funcion_codigo = 'pagina.perfil'
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 3a. Calco a usuarios: el `conceder` de Perfil concede la acción si su rol no se la da.
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, 'accion.perfil.gestionar_mfa', 'conceder'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 WHERE k.funcion_codigo = 'pagina.perfil'
   AND k.efecto = 'conceder'
   AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion rx WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = 'accion.perfil.gestionar_mfa')
   AND NOT EXISTS (SELECT 1 FROM permisos_usuario_funcion x WHERE x.user_id = k.user_id AND x.funcion_codigo = 'accion.perfil.gestionar_mfa')
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- 3b. El `revocar` de Perfil o de «Cambiar mi contraseña» sobre un rol que ya recibe la acción pasa a `revocar` de la
-- acción (sigue sin poder gestionar su MFA, como hoy).
INSERT INTO permisos_usuario_funcion (user_id, funcion_codigo, efecto)
SELECT DISTINCT k.user_id, 'accion.perfil.gestionar_mfa', 'revocar'
  FROM permisos_usuario_funcion k
  JOIN users u ON u.id = k.user_id
 WHERE k.funcion_codigo IN ('pagina.perfil', 'accion.perfil.cambiar_contrasena')
   AND k.efecto = 'revocar'
   AND EXISTS (SELECT 1 FROM permisos_rol_funcion rx WHERE rx.rol_codigo = u.role AND rx.funcion_codigo = 'accion.perfil.gestionar_mfa')
   AND NOT EXISTS (SELECT 1 FROM permisos_usuario_funcion x WHERE x.user_id = k.user_id AND x.funcion_codigo = 'accion.perfil.gestionar_mfa')
ON CONFLICT (user_id, funcion_codigo) DO NOTHING;

-- 4. Resumen.
DO $resumen_0350$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM permisos_funciones
                  WHERE codigo = 'accion.perfil.gestionar_mfa' AND tipo = 'accion' AND padre_codigo = 'pagina.perfil') THEN
    RAISE EXCEPTION '0350: falta la acción accion.perfil.gestionar_mfa bajo pagina.perfil';
  END IF;
  IF EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin' AND funcion_codigo = 'pagina.perfil')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin' AND funcion_codigo = 'accion.perfil.gestionar_mfa') THEN
    RAISE EXCEPTION '0350: admin tiene Perfil y no recibió accion.perfil.gestionar_mfa';
  END IF;
END $resumen_0350$;
