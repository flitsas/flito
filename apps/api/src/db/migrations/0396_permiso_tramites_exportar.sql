-- 0396_permiso_tramites_exportar.sql
-- Bug #15272 «Exportar trámites a Excel».
--
-- Permiso «Exportar trámites a Excel» (`accion.tramites.exportar`, ítem Gestión de trámites, orden 130: al final, sin
-- mover el orden de las ya sembradas). Mismo molde que la 0375: la ACCIÓN nace después de la siembra del árbol y la
-- operación que pide la guarda (`tramites.excel.exportar`, en `POST /api/flito/tramites/exportar`) nace absorbida por
-- ella (`OPERACIONES_NACIDAS_EN_EL_ARBOL`): no se siembra como fila `operacion`. Reparto: solo `admin`; el resto de
-- roles la recibe desde el panel de permisos. El auditor NO: no es una acción de lectura.
-- INSERT idempotentes (ON CONFLICT). Sin BEGIN/COMMIT (lo pone el runner).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.tramites.exportar', 'tramites', 'Exportar trámites a Excel', 'Descargar en Excel la información base de los trámites, con los datos personales de compradores y gestor.', 'accion', 'pagina.flito_tramites', '3', '130')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe la acción. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.tramites.exportar')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

DO $resumen_0396$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM permisos_funciones WHERE codigo = 'accion.tramites.exportar' AND tipo = 'accion'
                    AND padre_codigo = 'pagina.flito_tramites') THEN
    RAISE EXCEPTION '0396: la acción accion.tramites.exportar no quedó sembrada bajo pagina.flito_tramites';
  END IF;
  IF EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin' AND funcion_codigo = 'accion.tramites.exportar') THEN
    RAISE EXCEPTION '0396: admin no recibió accion.tramites.exportar';
  END IF;
END $resumen_0396$;
