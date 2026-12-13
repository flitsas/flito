-- 0361_flito_logistica_depuracion_historico.sql
-- Épica #15021 (ADR-0062, bloque 1; diseño §6) — DATOS: depuración del histórico (P-B, cerrada: «Si, la misma fecha
-- para todos»). Cierra sin recogida los trámites que HOY cuentan como «Pendiente de recogida» en la consola de
-- logística y cuya fecha COALESCE(fecha_aprobacion, created_at) es anterior a las 00:00 (Bogotá) de la fecha fija del
-- corte. Corre en el initContainer `db-apply` ANTES de que arranquen los pods del mismo rollout: «Hoy» nunca muestra el
-- histórico.
--
-- Fecha: UNA sola fecha fija, la misma en DEV, QA y PDN, escrita en un único literal (la constante `desde`). La fija
-- quien integra el PR 1a, igual que el NNNN, justo antes del merge a `develop`. Mientras no se haya aplicado en ningún
-- ambiente se puede editar (regla 6); una vez aplicada en DEV, no se toca. `depuracion-historico.test.ts` (PR 1a) falla
-- si el literal no es una fecha válida o si es futura.
--
-- Predicado: copia LITERAL de lo que la consola cuenta hoy como «Pendiente de recogida» (`construirCondiciones` de
-- `flito-logistica.consulta.ts` con el filtro PENDIENTE, sobre su proyección):
--   · `aprobadoSql` (flito-logistica.aprobado.ts): lower(flit_estado) = 'aprobado' AND NOT retenido;
--   · compañía con la logística encendida: clients.logistica_autogestionable = false (LEFT JOIN por compania_id);
--   · derivado de consulta.ts:94-96 sobre la LT (LEFT JOIN de documentos con tipo 'licencia_transito'):
--     d.id IS NULL OR d.estado = 'generado';
--   · `TRAMITE_VIVO()` (shared/tramite-vigente.ts) o con LT: estado IS DISTINCT FROM 'anulado' OR d.id IS NOT NULL.
-- El INNER JOIN de la consola con `vehicles` no filtra (`vehiculo_id` es NOT NULL con FK) y no se copia.
--
-- Idempotente: NOT EXISTS sobre los cierres vivos (re-aplicarla no duplica). El conteo de ESTA corrida y la fecha quedan
-- en el log de `db-apply` de cada ambiente (RAISE NOTICE). Un solo DO para que la fecha viva en un único literal.
-- Reversión: uno a uno (`POST /recogida/cierres-historicos/:tramiteId/reabrir`) o por lote con una migración nueva
-- (UPDATE … SET revertido_en = now(), motivo_reversion = … WHERE lote = 'depuracion-epica-15021'); en PDN, además, el
-- pg_dump previo a la promoción.

DO $$
DECLARE
  -- P-B (decisión de David): fecha fija = despliegue en DEV del PR 1a (2026-12-12) − 15 días; fijada al integrar
  desde CONSTANT timestamptz := TIMESTAMPTZ '2026-11-27 00:00:00-05'; -- [P-B]
  n integer;
BEGIN
  INSERT INTO flito_logistica_cierres_historicos (tramite_id, lote, motivo, criterio)
  SELECT t.id,
         'depuracion-epica-15021',
         'Cerrado sin recogida: depuración del histórico al arrancar la recogida del día (Épica #15021).',
         format(
           'Pendiente de recogida en la consola de logística: lower(flit_estado) = ''aprobado'' AND NOT retenido; '
           'compañía con logistica_autogestionable = false; LT sin documento o en ''generado''; trámite vivo '
           '(estado IS DISTINCT FROM ''anulado'') o con LT. Y COALESCE(fecha_aprobacion, created_at) anterior a '
           '%s 00:00 (America/Bogota), corte fijo P-B.',
           to_char(desde AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD'))
    FROM flito_tramites t
    LEFT JOIN clients c ON c.id = t.compania_id
    LEFT JOIN flito_logistica_documentos d ON d.tramite_id = t.id AND d.tipo = 'licencia_transito'
   WHERE lower(t.flit_estado) = 'aprobado' AND NOT t.retenido
     AND c.logistica_autogestionable = false
     AND (d.id IS NULL OR d.estado = 'generado')
     AND (t.estado IS DISTINCT FROM 'anulado' OR d.id IS NOT NULL)
     AND COALESCE(t.fecha_aprobacion, t.created_at) < desde
     AND NOT EXISTS (
       SELECT 1 FROM flito_logistica_cierres_historicos ch
        WHERE ch.tramite_id = t.id AND ch.revertido_en IS NULL
     );
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'cierres: %, corte: %', n, desde;
END $$;
