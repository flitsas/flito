-- 0325_flito_soportes_descarte_registro_descartado.sql  (número PROVISIONAL: se renumera al integrar; va DESPUÉS de la
--   de retiro —usa `retirado_en`— y de la de permiso)
-- Épica #14783 (ADR-0052, decisión 5; corrige la Épica #14707 / ADR-0049; R4 del 1-dic-2026) — diseño
-- docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Corrección 14707». Autor: equipo FLITO.
--
-- Saneo HISTÓRICO: los soportes vigentes de un SOAT o impuesto `descartado` (0319 A/B1/B2 y el descarte en caliente
--   previo a este código) pasan a descartado = true: libera el hash del dedup (`facturaDuplicada`, `hashReciboYaCargado`,
--   `duplicadoPorHash`) y los saca de los listados; el archivo se conserva (no va a borrados pendientes) y NO va a la
--   evidencia (no es un retiro). El caliente para las transiciones nuevas es `flito-sync/descarte-soportes.ts` (B6).
-- Alcance (R4): solo registros descartados por trámite ANULADO o ABORTADO (o muerto sin `flit_estado` reconocible =
--   anulado, espejo de `vigenciaTramite`: `trim().toLowerCase()` ⇔ `lower(btrim(…))`). Un REVOCADO conserva sus soportes
--   (D11 de ADR-0049). SOAT: basta UN trámite muerto revocado ligado (`flito_tramites.soat_id`) para conservar
--   (conservador). Impuesto: su trámite (`flito_impuestos.tramite_id`); sin trámite no se sanea (el JOIN lo deja fuera).
-- Excluidos (mismo predicado que `SOPORTE_DE_CONCILIACION` de B6):
--   - documentos de conciliación: `conciliacion_boleta_id` no nulo (el `origen: 'conciliacion'` de `SoporteVista`) y los
--     referenciados por `flito_comprobantes` (`soporte_id` o `soporte_aplicado_id`, en CUALQUIER estado; el
--     `origen: 'comprobante'`). `origen` NO es columna de flito_soportes: lo calcula `soportes-consulta.ts` al leer;
--   - referenciados por `flito_organismo_pagos` o `flito_bolsas_unicas_movimientos` (las únicas FKs RESTRICT hacia
--     flito_soportes fuera del esquema `archivo_bolsas`, enumeradas de pg_constraint el 2026-12-01; `archivo_bolsas.*`
--     es copia de solo lectura de la 0266 que puede desaparecer con un DROP SCHEMA: no se referencia);
--   - los retirados (`retirado_en IS NOT NULL`): son evidencia.
-- Sin audit por fila (saneo masivo); el conteo va al log del initContainer `db-apply` (RAISE NOTICE), como la 0319.
-- Sin BEGIN/COMMIT (lo envuelve el runner). Idempotente: la 2.ª corrida actualiza 0 filas.

DO $saneo_0325$
DECLARE n integer := 0;
BEGIN
  WITH d AS (
    UPDATE flito_soportes sp
       SET descartado = true
     WHERE sp.descartado = false
       AND sp.retirado_en IS NULL
       AND (   sp.soat_id IN (
                 SELECT s.id FROM flito_soat s
                  WHERE s.estado = 'descartado'
                    AND EXISTS     (SELECT 1 FROM flito_tramites t WHERE t.soat_id = s.id AND t.estado = 'anulado')
                    AND NOT EXISTS (SELECT 1 FROM flito_tramites t WHERE t.soat_id = s.id AND t.estado = 'anulado'
                                       AND lower(btrim(t.flit_estado)) = 'revocado'))
            OR sp.impuesto_id IN (
                 SELECT i.id FROM flito_impuestos i
                   JOIN flito_tramites t ON t.id = i.tramite_id
                  WHERE i.estado = 'descartado'
                    AND t.estado = 'anulado'
                    AND lower(btrim(COALESCE(t.flit_estado, ''))) <> 'revocado'))
       AND sp.conciliacion_boleta_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM flito_comprobantes c WHERE c.soporte_id = sp.id OR c.soporte_aplicado_id = sp.id)
       AND NOT EXISTS (SELECT 1 FROM flito_organismo_pagos op WHERE op.soporte_id = sp.id)
       AND NOT EXISTS (SELECT 1 FROM flito_bolsas_unicas_movimientos bm WHERE bm.soporte_id = sp.id)
    RETURNING 1
  )
  SELECT count(*) INTO n FROM d;
  RAISE NOTICE 'saneo 14783 (0325): soportes de registros descartados → descartado=%', n;
END $saneo_0325$;
