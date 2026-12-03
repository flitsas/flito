-- 0330_permiso_impuestos_clases_bajo_cilindraje.sql
-- Épica #14713 «Impuestos: motos ≤125 cc y servicio público», bloque 1 — ADR-0055 §5 «Permiso». Autor: equipo FLITO.
--
-- Permiso de la ESCRITURA de la lista blanca de clases: «Editar clases de bajo cilindraje»
-- (`accion.impuestos.editar_clases_bajo_cilindraje`, ítem Impuestos, orden 130). Va aparte de la migración de esquema
-- (0329), como la 0324, para que db-review y permisos no se mezclen. Mismo molde que la 0324 y la 0274: la ACCIÓN nace
-- después de la siembra del árbol y la operación que piden las guardas (`impuestos.clases_bajo_cilindraje.editar`, en
-- `POST /clases-bajo-cilindraje` y `DELETE /clases-bajo-cilindraje/:id`) nace absorbida por ella
-- (`OPERACIONES_NACIDAS_EN_EL_ARBOL`): no se siembra como fila `operacion`. Reparto: solo `admin` (ADR-0055); el resto
-- de roles la recibe desde el panel de permisos. El auditor NO: no es una acción de lectura. La lectura de la lista
-- (`GET /clases-bajo-cilindraje`) reutiliza `impuestos.cola.ver` (sin siembra).
-- INSERT idempotentes (ON CONFLICT DO NOTHING, y un DO UPDATE acotado a su código). Sin BEGIN/COMMIT (lo pone el runner).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.impuestos.editar_clases_bajo_cilindraje', 'impuestos', 'Editar clases de bajo cilindraje', 'Agregar o quitar las clases de vehículo a las que aplica la regla de cilindraje (≤125 cc no aplica impuesto).', 'accion', 'pagina.flito_impuestos', '3', '130')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe la acción (su cadena, `menu.*` → `pagina.flito_impuestos`, ya la tiene desde la siembra del árbol). JOIN
-- a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.impuestos.editar_clases_bajo_cilindraje')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

DO $resumen_0330$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM permisos_funciones WHERE codigo = 'accion.impuestos.editar_clases_bajo_cilindraje'
                    AND tipo = 'accion' AND padre_codigo = 'pagina.flito_impuestos') THEN
    RAISE EXCEPTION '0330: la acción accion.impuestos.editar_clases_bajo_cilindraje no quedó sembrada bajo pagina.flito_impuestos';
  END IF;
  IF EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin'
                        AND funcion_codigo = 'accion.impuestos.editar_clases_bajo_cilindraje') THEN
    RAISE EXCEPTION '0330: admin no recibió accion.impuestos.editar_clases_bajo_cilindraje';
  END IF;
END $resumen_0330$;
