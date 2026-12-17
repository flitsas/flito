-- Bug #15126 — Limpieza de los SOAT e impuestos PENDIENTES «sin gestión» de trámites Entregado / Aprobado.
--
-- Desde el Bug #15126 el arranque y la solicitud de SOAT e impuestos ocurren SOLO con el trámite en «Asignado»
-- (`ESTADOS_FLIT_CON_SOPORTES`, flito-tramites.soportes.ts). Lo que quedó `pendiente` de antes en trámites Entregado o
-- Aprobado ya no lo pide nadie ni se enviará (el gate de solicitud y de envío lo omite): se retira. Lo que alguien
-- necesite pagar allí se registra con la carga manual de contingencia (`POST /api/flito/tramites/:id/soat-manual` e
-- `/impuesto-manual`), que crea el registro ya `pagado`.
--
-- ALCANCE (sin filtro de fecha, decisión del humano):
--   · trámite vivo (`estado IS DISTINCT FROM 'anulado'`) con `flit_estado` Entregado o Aprobado;
--   · IMPUESTO `pendiente` de ese trámite;
--   · SOAT `pendiente` con `origen = 'tramite'` enlazado por algún trámite en alcance y SIN ningún trámite vivo
--     enlazado en Asignado (el SOAT es por VIN y puede estar compartido: si alguno lo pide, se conserva).
--
-- QUÉ SE BORRA: solo lo `borrable` por la MISMA clasificación que `retirarPendientes`
-- (flito-sync/retirar-pendientes-autogestion.ts → `sqlClasificacion`). `excepcion`, `conDatos` y `compartido` se
-- CONSERVAN. Una diferencia deliberada en el SOAT: el primer criterio de `compartido` del servicio («algún trámite
-- enlazado cuya compañía SÍ gestiona SOAT») se omite aquí, porque en el retiro por autogestión significa «otra compañía
-- lo sigue pidiendo» y en esta limpieza describiría a TODOS los pendientes (la compañía gestiona SOAT); el equivalente
-- que importa —que algún trámite vivo en Asignado lo pida— ya está en el alcance. Se conservan los demás `compartido`
-- (incompletas, filas de masivo, solicitud anterior, conciliación).
--
-- SECUENCIA (espejo de `retirarPendientes`): candado exclusivo del arranque (`CLAVE_CANDADO_ARRANQUE` =
-- 'flito-arranque'; el sync lo toma compartido, así que espera) → bloqueo `FOR UPDATE` → clasificación en consulta
-- aparte (tabla temporal ON COMMIT DROP) → rastro → borrado.
--
-- RASTRO (como `dejarRastro`, con usuario NULL y email 'migracion-0376', origen 'sistema'): `flito_estado_historial`
-- (pendiente → eliminado), `flito_tramite_historial` (`impuesto_id` / `soat_id` → NULL) y `audit_logs` ('delete'), sin
-- VIN ni placa. SOAT: además `flito_tramites.soat_id = NULL` antes de borrar.
--
-- Sin BEGIN/COMMIT propio (ADR-DB-001): el runner abre la transacción. SQL plano sin OWNER ni SET ROLE (corre como
-- `flito_app` en PDN). Idempotente: en la 2.ª corrida no queda pendiente en alcance (todo borrable se borró; lo conservado
-- se reclasifica igual y no se toca).
--
-- Conteo en seco (solo lectura) para DEV/QA:
--   WITH alcance AS (SELECT t.id, t.soat_id FROM flito_tramites t WHERE t.estado IS DISTINCT FROM 'anulado'
--                      AND lower(btrim(t.flit_estado)) IN ('entregado','aprobado')),
--   imp AS (SELECT i.id FROM flito_impuestos i JOIN alcance a ON a.id = i.tramite_id WHERE i.estado = 'pendiente'),
--   soat AS (SELECT s.id FROM flito_soat s WHERE s.estado = 'pendiente' AND s.origen = 'tramite'
--              AND EXISTS (SELECT 1 FROM alcance a WHERE a.soat_id = s.id)
--              AND NOT EXISTS (SELECT 1 FROM flito_tramites t2 WHERE t2.soat_id = s.id AND t2.estado IS DISTINCT FROM 'anulado'
--                                AND lower(btrim(t2.flit_estado)) = 'asignado'))
--   SELECT 'impuesto' AS concepto, count(*) FROM imp UNION ALL SELECT 'soat', count(*) FROM soat;

DO $$
DECLARE
  -- String.prototype.trim de JS (`normalizar` de flito-tramites.soportes.ts): `btrim` a secas solo quita espacios.
  c_blancos CONSTANT text := E' \t\n\r\f\x0B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF';
  c_motivo  CONSTANT text := 'Retirado: pendiente sin gestión en trámite Entregado/Aprobado (Bug #15126).';
  c_email   CONSTANT text := 'migracion-0376';
  n_imp_rev integer := 0;
  n_imp_borrados integer := 0;
  n_imp_conservados integer := 0;
  n_soat_rev integer := 0;
  n_soat_borrados integer := 0;
  n_soat_conservados integer := 0;
BEGIN
  -- Candado exclusivo del arranque: espera a que terminen los arranques en curso y frena los nuevos hasta el commit.
  PERFORM pg_advisory_xact_lock(hashtext('flito-arranque'));

  -- A. IMPUESTOS ───────────────────────────────────────────────────────────────────────────────────────────────
  PERFORM i.id
    FROM flito_impuestos i JOIN flito_tramites t ON t.id = i.tramite_id
   WHERE i.estado = 'pendiente'
     AND t.estado IS DISTINCT FROM 'anulado'
     AND lower(btrim(coalesce(t.flit_estado, ''), c_blancos)) IN ('entregado', 'aprobado')
   ORDER BY i.id
     FOR UPDATE OF i;

  DROP TABLE IF EXISTS _retiro_imp_15126;
  CREATE TEMP TABLE _retiro_imp_15126 ON COMMIT DROP AS
  SELECT i.id, CASE
      WHEN i.excepcion_autogestion OR i.gestion_operaciones THEN 'excepcion'
      WHEN i.liquidado_en IS NOT NULL OR i.valor_pagado IS NOT NULL OR i.pagado_en IS NOT NULL
        OR i.enviado_en IS NOT NULL OR i.enviado_por_id IS NOT NULL OR i.factura_venta_soporte_id IS NOT NULL
        OR i.extraccion IS NOT NULL OR i.extraccion_factura_venta IS NOT NULL OR i.analisis_estado IS NOT NULL
        OR i.direccion_fuente IS NOT NULL OR i.adquirido_fuente IS NOT NULL OR i.motivo_rechazo IS NOT NULL
        OR EXISTS (SELECT 1 FROM flito_soportes x WHERE x.impuesto_id = i.id)
        OR EXISTS (SELECT 1 FROM flito_soporte_evidencias x WHERE x.impuesto_id = i.id)
        OR EXISTS (SELECT 1 FROM flito_impuesto_certificaciones x WHERE x.impuesto_id = i.id)
        OR EXISTS (SELECT 1 FROM flito_impuesto_envios_flit2 x WHERE x.impuesto_id = i.id)
        OR EXISTS (SELECT 1 FROM flito_estado_historial h
                    WHERE h.concepto = 'impuesto' AND h.registro_id = i.id AND h.estado_anterior IS NOT NULL) THEN 'conDatos'
      ELSE 'borrable' END AS clase
    FROM flito_impuestos i JOIN flito_tramites t ON t.id = i.tramite_id
   WHERE i.estado = 'pendiente'
     AND t.estado IS DISTINCT FROM 'anulado'
     AND lower(btrim(coalesce(t.flit_estado, ''), c_blancos)) IN ('entregado', 'aprobado');

  SELECT count(*), count(*) FILTER (WHERE clase <> 'borrable') INTO n_imp_rev, n_imp_conservados FROM _retiro_imp_15126;

  INSERT INTO flito_estado_historial (concepto, registro_id, estado_anterior, estado_nuevo, motivo, usuario_id, usuario_email, origen)
  SELECT 'impuesto', r.id, 'pendiente', 'eliminado', c_motivo, NULL, c_email, 'sistema'
    FROM _retiro_imp_15126 r WHERE r.clase = 'borrable';

  INSERT INTO flito_tramite_historial (tramite_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
  SELECT i.tramite_id, 'impuesto_id', i.id::text, NULL, 'sistema', NULL
    FROM flito_impuestos i JOIN _retiro_imp_15126 r ON r.id = i.id WHERE r.clase = 'borrable';

  INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
  SELECT NULL, c_email, 'delete'::audit_action, 'flito_impuesto', i.id::text,
         'Impuesto pendiente retirado (trámite ' || t.id_flit || ', organismo ' || COALESCE(i.organismo_codigo, 'sin organismo') || '). ' || c_motivo
    FROM flito_impuestos i
    JOIN _retiro_imp_15126 r ON r.id = i.id AND r.clase = 'borrable'
    JOIN flito_tramites t ON t.id = i.tramite_id;

  WITH borrados AS (
    DELETE FROM flito_impuestos i USING _retiro_imp_15126 r
     WHERE r.id = i.id AND r.clase = 'borrable' AND i.estado = 'pendiente'
    RETURNING i.id
  )
  SELECT count(*) INTO n_imp_borrados FROM borrados;

  -- B. SOAT ────────────────────────────────────────────────────────────────────────────────────────────────────
  PERFORM s.id
    FROM flito_soat s
   WHERE s.estado = 'pendiente' AND s.origen = 'tramite'
     AND EXISTS (SELECT 1 FROM flito_tramites t
                  WHERE t.soat_id = s.id AND t.estado IS DISTINCT FROM 'anulado'
                    AND lower(btrim(coalesce(t.flit_estado, ''), c_blancos)) IN ('entregado', 'aprobado'))
     AND NOT EXISTS (SELECT 1 FROM flito_tramites t2
                      WHERE t2.soat_id = s.id AND t2.estado IS DISTINCT FROM 'anulado'
                        AND lower(btrim(coalesce(t2.flit_estado, ''), c_blancos)) = 'asignado')
   ORDER BY s.id
     FOR UPDATE OF s;

  DROP TABLE IF EXISTS _retiro_soat_15126;
  CREATE TEMP TABLE _retiro_soat_15126 ON COMMIT DROP AS
  SELECT s.id, CASE
      WHEN s.excepcion_autogestion OR s.gestion_operaciones THEN 'excepcion'
      WHEN EXISTS (SELECT 1 FROM flito_soat_incompletas x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_masivo_filas x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_solicitud x WHERE x.soat_anterior_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_conciliacion_lineas x WHERE x.soat_id = s.id) THEN 'compartido'
      WHEN s.proveedor_soat_id IS NOT NULL OR s.proveedor_sobrescrito OR s.enviado_en IS NOT NULL
        OR s.valor_pagado IS NOT NULL OR s.extraccion IS NOT NULL OR s.numero_poliza IS NOT NULL
        OR s.verificada_en IS NOT NULL OR s.adquirido_fuente IS NOT NULL OR s.vence_el IS NOT NULL
        OR s.poliza_runt IS NOT NULL
        OR EXISTS (SELECT 1 FROM flito_soportes x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soporte_evidencias x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_compradores x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_soat_solicitud x WHERE x.soat_id = s.id)
        OR EXISTS (SELECT 1 FROM flito_estado_historial h
                    WHERE h.concepto = 'soat' AND h.registro_id = s.id AND h.estado_anterior IS NOT NULL) THEN 'conDatos'
      ELSE 'borrable' END AS clase
    FROM flito_soat s
   WHERE s.estado = 'pendiente' AND s.origen = 'tramite'
     AND EXISTS (SELECT 1 FROM flito_tramites t
                  WHERE t.soat_id = s.id AND t.estado IS DISTINCT FROM 'anulado'
                    AND lower(btrim(coalesce(t.flit_estado, ''), c_blancos)) IN ('entregado', 'aprobado'))
     AND NOT EXISTS (SELECT 1 FROM flito_tramites t2
                      WHERE t2.soat_id = s.id AND t2.estado IS DISTINCT FROM 'anulado'
                        AND lower(btrim(coalesce(t2.flit_estado, ''), c_blancos)) = 'asignado');

  SELECT count(*), count(*) FILTER (WHERE clase <> 'borrable') INTO n_soat_rev, n_soat_conservados FROM _retiro_soat_15126;

  INSERT INTO flito_estado_historial (concepto, registro_id, estado_anterior, estado_nuevo, motivo, usuario_id, usuario_email, origen)
  SELECT 'soat', r.id, 'pendiente', 'eliminado', c_motivo, NULL, c_email, 'sistema'
    FROM _retiro_soat_15126 r WHERE r.clase = 'borrable';

  INSERT INTO flito_tramite_historial (tramite_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
  SELECT t.id, 'soat_id', t.soat_id::text, NULL, 'sistema', NULL
    FROM flito_tramites t JOIN _retiro_soat_15126 r ON r.id = t.soat_id WHERE r.clase = 'borrable';

  INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
  SELECT NULL, c_email, 'delete'::audit_action, 'flito_soat', s.id::text,
         'SOAT pendiente retirado (trámites ' || COALESCE((SELECT string_agg(t.id_flit, ', ' ORDER BY t.id_flit)
            FROM flito_tramites t WHERE t.soat_id = s.id), 'sin trámite') || '). ' || c_motivo
    FROM flito_soat s JOIN _retiro_soat_15126 r ON r.id = s.id AND r.clase = 'borrable';

  UPDATE flito_tramites t SET soat_id = NULL, updated_at = now()
    FROM _retiro_soat_15126 r WHERE r.id = t.soat_id AND r.clase = 'borrable';

  WITH borrados AS (
    DELETE FROM flito_soat s USING _retiro_soat_15126 r
     WHERE r.id = s.id AND r.clase = 'borrable' AND s.estado = 'pendiente'
    RETURNING s.id
  )
  SELECT count(*) INTO n_soat_borrados FROM borrados;

  RAISE NOTICE 'Bug #15126 limpieza: impuestos revisados=% borrados=% conservados=%; SOAT revisados=% borrados=% conservados=%',
    n_imp_rev, n_imp_borrados, n_imp_conservados, n_soat_rev, n_soat_borrados, n_soat_conservados;
END
$$;
