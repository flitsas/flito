-- 0374_permiso_financiera_pagina_logistica.sql
-- Épica #15055, B3 PR 2 (ADR-0065): el rol `financiera` recibe `pagina.flito_logistica` para ver el mes del
-- proveedor dentro de Logística, sin abrir el resto de etapas (cada ruta sigue pidiendo su función).
-- Solo actúa si se cumplen las cuatro condiciones del ADR; si no, NOTICE y paso manual en Roles y permisos.

DO $financiera$
BEGIN
  IF EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera' AND funcion_codigo = 'accion.reporte_costos.ver_listado')
     AND EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera' AND funcion_codigo = 'menu.operaciones')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'financiera'
                       AND (funcion_codigo LIKE 'logistica.%' OR funcion_codigo LIKE 'accion.logistica.%'))
     AND NOT EXISTS (SELECT 1 FROM permisos_auditoria WHERE entidad = 'rol_funcion' AND rol_afectado_codigo = 'financiera'
                       AND valor_antes -> 'conjunto' ? 'pagina.flito_logistica'
                       AND NOT (valor_despues -> 'conjunto' ? 'pagina.flito_logistica'))
  THEN
    INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
    SELECT v.rol, v.fn FROM (VALUES ('financiera', 'pagina.flito_logistica')) AS v(rol, fn)
    JOIN permisos_roles r ON r.codigo = v.rol
    ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
  ELSE
    RAISE NOTICE '0374: financiera no recibe la página de Logística; asignarla en Roles y permisos';
  END IF;
END $financiera$;
