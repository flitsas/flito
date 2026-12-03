-- 0331_flito_backfill_vehiculo_desde_flit_raw.sql
-- Épica #14713, bloque 5 (decisiones 9 y 11) — backfill ÚNICO de `vehicles.vehicle_class`,
--   `cilindraje` y `tipo_servicio` desde el crudo que FLITO guarda por trámite (`flito_tramites.flit_raw`).
-- Autor: David Chica. Diseño `docs/diseno/epica-14713-bloque5-backfill.md`.
--
-- Por qué: la lectura de FLIT 2 es incremental por posición (HU #13091); un trámite que no cambió
--   después de que el adaptador empezó a mapear `vehiculo.clase` (Bug #14491) no se vuelve a leer y su
--   clase queda NULL. En FLIT 1 la ventana del cron no alcanza los impuestos `pendiente` más viejos.
--
-- Qué filas:
--   · FLIT 2 (`fuente = 'flit2'`): todos los trámites no anulados, sin corte de fecha. Rutas anidadas
--     de `vehiculo`, igual que `aVehiculo` de `flit2-sync-http.adapter.ts`: `clase`, `cilindraje`
--     (número) y si no `cilindrajeTexto` (texto), `tipoServicio.nombre`.
--   · FLIT 1 (`fuente = 'flit'`): solo la clase (clave plana `clase`) y solo trámites no anulados con
--     impuesto `pendiente` (`EstadoImpuesto.PENDIENTE`).
-- Política: SOLO llena vacíos. Cada SET es `coalesce(v.<col>, p.<col>)` y el WHERE exige la columna en
--   NULL: no pisa lo que pusieron el RUNT, el OCR o un sync posterior.
-- Normalización = la de los adaptadores: solo strings (y el cilindraje numérico de FLIT 2, con el
--   formato de `String(n)`: `trim_scale`), recortados; vacío → nada. Anchos de `MAX_DATOS_VEHICULO`
--   (`flit-http.adapter.ts`): clase ≤ 50, cilindraje ≤ 10, tipo de servicio ≤ 30. Lo que no cabe se
--   descarta (truncar cambia el dato), no se escribe.
-- Varios trámites por vehículo: por columna gana el valor no nulo del trámite con `sincronizado_en`
--   más reciente (desempate por id). Los anulados no cuentan.
-- Auditoría: UNA fila resumen en `audit_logs` (solo conteos, sin PII), solo si hubo filas.
-- Residuo: un NOTICE con los vehículos de trámites FLIT 2 que siguen vacíos (el crudo también lo está):
--   alimenta la decisión humana de releer FLIT 2 (diseño, riesgo 2).
--
-- Reglas de este archivo:
--   - Sin control de transacción propio: el runner envuelve el archivo.
--   - Idempotente por construcción: la 2a pasada no encuentra columnas NULL con valor en el crudo, así
--     que no actualiza nada y el HAVING no inserta auditoría.
SET LOCAL lock_timeout = '30s';

WITH crudo AS (
  SELECT t.vehiculo_id, t.sincronizado_en, t.id,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'clase') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->>'clase', E' \t\n\r\f'), '') END AS clase,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'cilindraje') = 'number'
         THEN trim_scale((t.flit_raw->'vehiculo'->>'cilindraje')::numeric)::text
         WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'cilindrajeTexto') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->>'cilindrajeTexto', E' \t\n\r\f'), '') END AS cilindraje,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'tipoServicio'->'nombre') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->'tipoServicio'->>'nombre', E' \t\n\r\f'), '') END AS tipo_servicio
    FROM flito_tramites t
   WHERE t.fuente = 'flit2'
     AND t.estado IS DISTINCT FROM 'anulado'
     AND jsonb_typeof(t.flit_raw->'vehiculo') = 'object'
  UNION ALL
  SELECT t.vehiculo_id, t.sincronizado_en, t.id,
    CASE WHEN jsonb_typeof(t.flit_raw->'clase') = 'string'
         THEN nullif(btrim(t.flit_raw->>'clase', E' \t\n\r\f'), '') END,
    NULL, NULL
    FROM flito_tramites t
   WHERE t.fuente = 'flit'
     AND t.estado IS DISTINCT FROM 'anulado'
     AND EXISTS (SELECT 1 FROM flito_impuestos i WHERE i.tramite_id = t.id AND i.estado = 'pendiente')
), acotado AS (                       -- mismos anchos que MAX_DATOS_VEHICULO: largo → se descarta
  SELECT vehiculo_id, sincronizado_en, id,
    CASE WHEN length(clase) <= 50 THEN clase END AS clase,
    CASE WHEN length(cilindraje) <= 10 THEN cilindraje END AS cilindraje,
    CASE WHEN length(tipo_servicio) <= 30 THEN tipo_servicio END AS tipo_servicio
    FROM crudo
), por_vehiculo AS (                  -- por columna, el valor no nulo del trámite más reciente
  SELECT vehiculo_id,
    (array_agg(clase ORDER BY sincronizado_en DESC, id DESC) FILTER (WHERE clase IS NOT NULL))[1] AS clase,
    (array_agg(cilindraje ORDER BY sincronizado_en DESC, id DESC) FILTER (WHERE cilindraje IS NOT NULL))[1] AS cilindraje,
    (array_agg(tipo_servicio ORDER BY sincronizado_en DESC, id DESC) FILTER (WHERE tipo_servicio IS NOT NULL))[1] AS tipo_servicio
    FROM acotado GROUP BY vehiculo_id
), antes AS (                         -- qué columna se llena en cada vehículo (para los conteos)
  SELECT p.vehiculo_id,
         (a.vehicle_class IS NULL AND p.clase IS NOT NULL) AS llena_clase,
         (a.cilindraje IS NULL AND p.cilindraje IS NOT NULL) AS llena_cilindraje,
         (a.tipo_servicio IS NULL AND p.tipo_servicio IS NOT NULL) AS llena_tipo_servicio
    FROM por_vehiculo p
    JOIN vehicles a ON a.id = p.vehiculo_id
), rellenados AS (
  UPDATE vehicles v
     SET vehicle_class = coalesce(v.vehicle_class, p.clase),
         cilindraje = coalesce(v.cilindraje, p.cilindraje),
         tipo_servicio = coalesce(v.tipo_servicio, p.tipo_servicio),
         updated_at = now()
    FROM por_vehiculo p
    JOIN antes b ON b.vehiculo_id = p.vehiculo_id
   WHERE p.vehiculo_id = v.id
     AND (   (v.vehicle_class IS NULL AND p.clase IS NOT NULL)
          OR (v.cilindraje IS NULL AND p.cilindraje IS NOT NULL)
          OR (v.tipo_servicio IS NULL AND p.tipo_servicio IS NOT NULL))
  RETURNING v.id, b.llena_clase, b.llena_cilindraje, b.llena_tipo_servicio
)
INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
SELECT NULL, 'sistema', 'update', 'vehicles', 'backfill-0331',
       'Épica #14713 bloque 5: ' || count(*) || ' vehículos rellenados desde flit_raw (solo vacíos): clase '
         || count(*) FILTER (WHERE r.llena_clase) || ', cilindraje '
         || count(*) FILTER (WHERE r.llena_cilindraje) || ', tipo de servicio '
         || count(*) FILTER (WHERE r.llena_tipo_servicio) || '.'
  FROM rellenados r
HAVING count(*) > 0;

DO $residuo_0331$
DECLARE
  sin_clase integer;
  sin_cilindraje integer;
  sin_tipo_servicio integer;
BEGIN
  SELECT count(*) FILTER (WHERE v.vehicle_class IS NULL),
         count(*) FILTER (WHERE v.cilindraje IS NULL),
         count(*) FILTER (WHERE v.tipo_servicio IS NULL)
    INTO sin_clase, sin_cilindraje, sin_tipo_servicio
    FROM vehicles v
   WHERE EXISTS (SELECT 1 FROM flito_tramites t
                  WHERE t.vehiculo_id = v.id AND t.fuente = 'flit2' AND t.estado IS DISTINCT FROM 'anulado');
  RAISE NOTICE '[0331] residuo FLIT 2 (vacío también en el crudo): sin clase %, sin cilindraje %, sin tipo de servicio %',
    sin_clase, sin_cilindraje, sin_tipo_servicio;
END
$residuo_0331$;
