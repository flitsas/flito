-- 0324_permiso_tramites_soportes_cambiar.sql  (número PROVISIONAL: se renumera al integrar; va tras la de retiro)
-- Épica #14783 «Reemplazar o eliminar un soporte y conservar el anterior» — ADR-0052, diseño
-- docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«SQL — NNNN+1». Autor: equipo FLITO.
--
-- Permiso de la ESCRITURA: «Reemplazar o eliminar soportes» (`accion.tramites.cambiar_soportes`, ítem Gestión de
-- trámites, orden 100). Va aparte de la migración de esquema (como la 0220 y la 0321) para que db-review y permisos no se
-- mezclen. Mismo molde que la 0305 (`administrar_vistas_columnas`) y la 0274: la ACCIÓN nace después de la siembra del
-- árbol y la operación que piden las guardas (`tramites.soportes.cambiar`, en `POST …/soportes/:soporteId/{reemplazar|
-- eliminar}` de los tres montajes) nace absorbida por ella (`OPERACIONES_NACIDAS_EN_EL_ARBOL`): no se siembra como fila
-- `operacion`. Reparto: solo `admin` (ADR-0052); el resto de roles la recibe desde el panel de permisos. El auditor NO:
-- no es una acción de lectura. La lectura (estado, evidencia, «Ver anterior») reutiliza la función «Ver soportes» de
-- cada contexto (sin siembra).
-- INSERT idempotentes (ON CONFLICT DO NOTHING, y un DO UPDATE acotado a su código). Sin BEGIN/COMMIT (lo pone el runner).

INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.tramites.cambiar_soportes', 'tramites', 'Reemplazar o eliminar soportes', 'Reemplazar o eliminar un soporte vigente de SOAT, derecho o impuesto de un trámite en curso; el anterior queda como evidencia.', 'accion', 'pagina.flito_tramites', '3', '100')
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
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.tramites.cambiar_soportes')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

DO $resumen_0324$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM permisos_funciones WHERE codigo = 'accion.tramites.cambiar_soportes' AND tipo = 'accion'
                    AND padre_codigo = 'pagina.flito_tramites') THEN
    RAISE EXCEPTION '0324: la acción accion.tramites.cambiar_soportes no quedó sembrada bajo pagina.flito_tramites';
  END IF;
  IF EXISTS (SELECT 1 FROM permisos_roles WHERE codigo = 'admin')
     AND NOT EXISTS (SELECT 1 FROM permisos_rol_funcion WHERE rol_codigo = 'admin' AND funcion_codigo = 'accion.tramites.cambiar_soportes') THEN
    RAISE EXCEPTION '0324: admin no recibió accion.tramites.cambiar_soportes';
  END IF;
END $resumen_0324$;
