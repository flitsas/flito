-- 0358_flito_logistica_doc_estado_gestion_cliente.sql
-- Epica #15021 (logistica administrada, recogida del dia) — ADR-0062, diseno §5.1 / §6 (bloque 1).
-- Valor `gestion_cliente` del enum de estado del documento («Lo gestiona el cliente», in-house): documento con
-- exclusion viva `in_house` y `acta_organismo_pendiente = false`. Transicion reversible `generado <-> gestion_cliente`
-- (diseno §3.2). Es el UNICO valor nuevo del enum en la Epica.
--
-- Va en un archivo APARTE de la 0359 (tablas/columnas): `ALTER TYPE ... ADD VALUE` no se puede USAR en la
-- misma transaccion en que se anade (55P04), y el runner envuelve cada archivo en una transaccion
-- (precedente: 0275 con `en_flit`). Esta migracion solo anade el valor; nada la usa aqui.
--
-- Sin BEGIN/COMMIT propio (ADR-DB-001). Idempotente: IF NOT EXISTS.

ALTER TYPE flito_logistica_doc_estado ADD VALUE IF NOT EXISTS 'gestion_cliente';
