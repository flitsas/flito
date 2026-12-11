-- 0326 — Épica #14783 (ADR-0052): índices de soporte para Reemplazar / Eliminar soportes.
--
-- Por qué (db-review de la Épica, dos bloqueantes):
--   · `flito_soportes (derecho_id, tipo)`: `vigentesDeRegistros` y `contarAnteriores` filtran por
--     `soat_id = ANY(...) OR impuesto_id = ANY(...) OR derecho_id = ANY(...)`. SOAT e impuesto ya tienen índice;
--     sin uno por `derecho_id` el OR entero degenera en Seq Scan sobre `flito_soportes`. Parcial: solo filas con
--     derecho y no descartadas (las únicas que leen esas consultas).
--   · `flito_comprobantes (soporte_aplicado_id)`, `flito_organismo_pagos (soporte_id)` y
--     `flito_bolsas_unicas_movimientos (soporte_id)`: el predicado de conciliación (`NO_ES_DE_CONCILIACION`,
--     `leerFilasCambio`, saneo 0325) hace un `NOT EXISTS` por soporte contra cada una; sin índice es un Seq Scan
--     por fila. Parciales: la columna es nullable y casi siempre NULL.
--
-- Idempotente (`IF NOT EXISTS`). Sin CONCURRENTLY: el runner aplica cada archivo en una transacción y las tablas
-- son de tamaño operativo moderado. Solo crea índices: no cambia datos ni columnas.

CREATE INDEX IF NOT EXISTS idx_flito_soportes_derecho_tipo
  ON flito_soportes (derecho_id, tipo)
  WHERE derecho_id IS NOT NULL AND descartado = false;

CREATE INDEX IF NOT EXISTS idx_flito_comprobantes_soporte_aplicado
  ON flito_comprobantes (soporte_aplicado_id)
  WHERE soporte_aplicado_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_flito_organismo_pagos_soporte
  ON flito_organismo_pagos (soporte_id)
  WHERE soporte_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_flito_bolsas_unicas_mov_soporte
  ON flito_bolsas_unicas_movimientos (soporte_id)
  WHERE soporte_id IS NOT NULL;
