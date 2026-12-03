-- 0333_flito_detector_corrida_avance.sql
-- Épica #14596, bloque 5 — estado visible de la corrida del detector nocturno de adquirido (RUNT): avance en
--   vivo, latido, origen del fallo y reintento manual de cada intento, en `flito_soat_verificacion_corridas`
--   (0177). Solo añade columnas; no crea tablas ni índices (toda lectura va por `(dia, intento)` o por `dia`,
--   prefijo del único índice).
-- Autor: equipo FLITO. Antecedentes: 0177 (la tabla), 0332 (interruptor del detector), ADR-0055 (adenda del
--   bloque 5), ADR-DB-001 (sin control de transacción propio). Diseño:
--   docs/diseno/epica-14596-b5-estado-corrida-detector-slim.md (D1).
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: ADD COLUMN IF NOT EXISTS; el SET DEFAULT es repetible. La 2a pasada no cambia nada.
--   - `adquiridos` se añade SIN default y el default 0 se fija DESPUÉS: así las filas viejas quedan en NULL
--     («sin desglose», la UI muestra «—») y solo las filas nuevas nacen en 0.

ALTER TABLE flito_soat_verificacion_corridas
  ADD COLUMN IF NOT EXISTS manual        boolean NOT NULL DEFAULT false,  -- intento pedido por un admin (POST …/reintento)
  ADD COLUMN IF NOT EXISTS adquiridos    integer,                         -- marcas NUEVAS de adquirido en este intento; NULL = fila anterior a la 0333
  ADD COLUMN IF NOT EXISTS latido_en     timestamptz,                     -- último signo de vida del proceso que corre el intento
  ADD COLUMN IF NOT EXISTS fallo_interno boolean NOT NULL DEFAULT false;  -- el intento cerró por una excepción de FLITO, no del RUNT

-- Después del ADD (y no dentro): las filas viejas se quedan en NULL y las nuevas nacen en 0.
ALTER TABLE flito_soat_verificacion_corridas ALTER COLUMN adquiridos SET DEFAULT 0;
