-- 0375_permiso_registrar_soportes_manual.sql  (número provisional: tomar el siguiente NNNN libre al integrar)
-- Bug #15126 «SOAT e impuestos solo se solicitan en Asignado; carga manual de contingencia».
--
-- Permiso de la CARGA MANUAL de contingencia: «Registrar SOAT o impuesto manualmente»
-- (`accion.tramites.registrar_soportes_manual`, ítem Gestión de trámites, orden 120: al final, sin mover el orden de las
-- ya sembradas). Va aparte de cualquier migración de datos (como la 0324) para que db-review y permisos no se mezclen.
-- Mismo molde que la 0324 (`cambiar_soportes`): la ACCIÓN nace después de la siembra del árbol y la operación que piden
-- las guardas (`tramites.soportes.registrar_manual`, en `POST /api/flito/tramites/:id/{soat|impuesto}-manual`) nace
-- absorbida por ella (`OPERACIONES_NACIDAS_EN_EL_ARBOL`): no se siembra como fila `operacion`. Reparto: solo `admin`; el
-- resto de roles la recibe desde el panel de permisos. El auditor NO: no es una acción de lectura.
-- INSERT idempotentes (ON CONFLICT DO NOTHING, y un DO UPDATE acotado a su código). Sin BEGIN/COMMIT (lo pone el runner).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.tramites.registrar_soportes_manual', 'tramites', 'Registrar SOAT o impuesto manualmente', 'Cargar el comprobante de un SOAT o impuesto ya pagado de un trámite Asignado, Entregado o Aprobado, sin pasar por la solicitud. Queda pagado.', 'accion', 'pagina.flito_tramites', '3', '120')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- `admin` recibe la acción (su cadena, `menu.*` → `pagina.flito_tramites`, ya la tiene desde la siembra del árbol). JOIN a
-- permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.tramites.registrar_soportes_manual')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

DO $resumen_0375$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM permisos_funciones WHERE codigo = 'accion.tramites.registrar_soportes_manual' AND tipo = 'accion'
                    AND padre_codigo = 'pagina.flito_tramites') THEN
    RAISE EXCEPTION '0375: la acción accion.tramites.registrar_soportes_manual no quedó sembrada bajo pagina.flito_tramites';
  END IF;
  IF EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin' AND funcion_codigo = 'accion.tramites.registrar_soportes_manual') THEN
    RAISE EXCEPTION '0375: admin no recibió accion.tramites.registrar_soportes_manual';
  END IF;
END $resumen_0375$;
