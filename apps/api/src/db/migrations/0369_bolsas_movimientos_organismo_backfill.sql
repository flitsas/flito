-- Bug #15068: los movimientos de la bolsa de COMPAÑÍA (salidas por comprobante/automáticas y sus devoluciones)
-- se asentaban sin `organismo_codigo`, y el consumo por organismo los mostraba como «Sin organismo». Hacia
-- adelante lo corrige `cobrarCompania`; esta migración completa los ya existentes con la secretaría del trámite
-- (el mismo valor que congela el registro dueño). Solo toca filas con organismo NULL y trámite conocido, y solo
-- si la secretaría existe en `organismos_transito_config` (FK). Idempotente: la segunda corrida no encuentra filas.
UPDATE flito_bolsas_unicas_movimientos m
   SET organismo_codigo = t.organismo_codigo
  FROM flito_tramites t
 WHERE m.tramite_id = t.id
   AND m.organismo_codigo IS NULL
   AND m.concepto IS NOT NULL
   AND t.organismo_codigo IS NOT NULL
   AND EXISTS (SELECT 1 FROM organismos_transito_config o WHERE o.codigo = t.organismo_codigo);
