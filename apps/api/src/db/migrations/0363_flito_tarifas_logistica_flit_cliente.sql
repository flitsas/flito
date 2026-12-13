-- 0363_flito_tarifas_logistica_flit_cliente.sql
-- Épica #15021 (pieza N1) — ADR-0062 (b); diseño docs/diseno/epica-15021-logistica-recogida-del-dia.md §3.9 y §5.3.
-- Autor: equipo FLITO.
--
-- Qué hace: amplía los CHECK de concepto y de tipo de `flito_tarifas_vigencias` con `logistica_flit_cliente`
-- (tarifa del tramo FLIT → cliente con mensajero; decisión 12: deja de ser $0). Va SIN tipo de trámite, como los
-- otros conceptos de logística. La EXCLUDE de la 0182 ya separa por concepto. Sin filas nuevas: las tarifas las
-- carga Financiera antes del uso real.
--
-- Va aparte de la 0362 porque es dominio de finanzas (facilita la revisión).
--
-- Reglas:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: DROP CONSTRAINT IF EXISTS + ADD. `logistica` se conserva, transitorio, como en la 0280.
--   - NOT VALID + VALIDATE: el CHECK nuevo es más amplio que el anterior, así que VALIDATE no rechaza nada.

ALTER TABLE flito_tarifas_vigencias DROP CONSTRAINT IF EXISTS flito_tarifas_vigencias_concepto_chk;
ALTER TABLE flito_tarifas_vigencias ADD CONSTRAINT flito_tarifas_vigencias_concepto_chk
  CHECK (concepto IN ('tramite_digital', 'logistica', 'logistica_cliente', 'logistica_flit', 'logistica_flit_cliente')) NOT VALID;
ALTER TABLE flito_tarifas_vigencias VALIDATE CONSTRAINT flito_tarifas_vigencias_concepto_chk;

ALTER TABLE flito_tarifas_vigencias DROP CONSTRAINT IF EXISTS flito_tarifas_vigencias_tipo_chk;
ALTER TABLE flito_tarifas_vigencias ADD CONSTRAINT flito_tarifas_vigencias_tipo_chk CHECK (
  (concepto = 'tramite_digital' AND tipo_tramite IS NOT NULL AND tipo_tramite IN ('MATRICULA', 'TRASPASO', 'OTROS'))
  OR (concepto IN ('logistica', 'logistica_cliente', 'logistica_flit', 'logistica_flit_cliente') AND tipo_tramite IS NULL)) NOT VALID;
ALTER TABLE flito_tarifas_vigencias VALIDATE CONSTRAINT flito_tarifas_vigencias_tipo_chk;

COMMENT ON COLUMN flito_tarifas_vigencias.concepto IS
  'tramite_digital | logistica_cliente | logistica_flit | logistica_flit_cliente (logistica = legado transitorio, alias de logistica_cliente).';
