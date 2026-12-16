# Diseño slim — Épica #14713, bloque 5: backfill de clase, cilindraje y tipo de servicio

Módulos FLITO (`flito-sync`, `flito-impuestos`), no los legacy. Trabajo sobre la Épica, sin HUs.
Estado: **Propuesto** (lo aprueba el Líder Técnico).

## Diagnóstico (con evidencia)

**1. Por qué están vacíos en FLIT 2.**
- **Clase:** FLITO no la mapeaba, aunque el feed sí la traía. `vehiculo.clase` entró al adaptador en `050836bf` (2026-11-09, Bug #14491), en `flit2-sync-http.adapter.ts:81` (schema) y `:152` (`aVehiculo`). Antes de ese commit el `vehiculo` ya era `.passthrough()`, así que la clave viajaba entera a `flit_raw`. En la BD local, los 4 trámites `flit2` tienen `flit_raw->'vehiculo'->>'clase'` con valor y `vehicle_class` NULL.
- **Cilindraje y tipo de servicio:** se mapean desde `3d950d62` (2026-09-29, HU #13091), que fue el primer sync de FLIT 2 (`flit2-sync-http.adapter.ts:74-78`, `:139-149`). FLITO siempre los leyó. Si hoy están vacíos, hay dos causas posibles: (a) el feed los mandó vacíos en la última lectura, o (b) el trámite no pasó por la rama UPDATE (`soloAlta` de un anulado, `flito-sync.service.ts:395-397`). El caso (b) se puede rellenar desde el crudo. El caso (a) no tiene solución en FLITO.
- **Por qué no se arregla solo:** la lectura de FLIT 2 es incremental por posición (`sync_version`, HU #13091). Un trámite que no cambió en FLIT 2 después del 2026-11-09 no se vuelve a leer, así que su clase sigue NULL indefinidamente.

**2. FLITO sí guarda el crudo por trámite:** `flito_tramites.flit_raw jsonb` (`db/schema/tramites.ts:348`). Se reescribe en cada sync con `flitRaw: tf.raw` (`flito-sync.service.ts:557`), así que guarda la **última** versión leída.
- FLIT 2 usa `rawSinPii` (`flit2-mapeo.ts:80-92`), que solo filtra `compradores` y quita el gestor. `vehiculo` queda completo, con `clase`, `cilindraje`, `cilindrajeTexto` y `tipoServicio.nombre`.
- FLIT 1 usa `rawSinGestor(it)` (`flit-http.adapter.ts:127`, `:173`), que conserva la clave plana `clase`. En local, 8620 de 8620 trámites `flit` tienen `clase` con valor y 8619 tienen `vehicle_class` NULL.
- **Conclusión: el backfill puede ser una migración SQL pura.**

**3. No hace falta releer FLIT 2.** Re-armar el cursor se descarta. Volvería a pasar `sincronizarUno` por todo el histórico: estado, arranque de SOAT e impuesto, reemplazo de compradores, diferencias y avisos. Eso significa volumen y efectos duplicados. Una relectura con cursor propio (estilo RN-JER-10 en `flit2-jerarquia.ts`) solo serviría para el residuo «vacío también en el crudo» (caso a), y en ese caso solo si FLIT 2 tiene hoy el dato. Queda como decisión humana, condicionada a lo que mida la migración (ver «Riesgos»).

**4. FLIT 1 se rellena solo, pero solo dentro de su ventana.** El cron lee una ventana móvil de 1–90 días y una nocturna de 7–90 días (`flito-sync.cron.ts:3`, `flito-sync-flit1-parametros.service.ts:11`). `soloSiCambia` no usa hash: compara `COLUMNAS_VEHICULO_FLIT`, que incluye `vehicleClass` (`flito-sync.service.ts:349-353`), contra `setVehiculoDesdeFlit`, que ya escribe la clase (`:323`). No hay hash que invalidar. Un trámite dentro de la ventana nocturna recibe su clase en la siguiente corrida. Un impuesto `pendiente` más viejo que la ventana no se vuelve a leer, y para esos sirve la misma migración, leyendo `flit_raw->>'clase'`.

## Patrón reutilizado

Migración de datos única, idempotente por construcción y sin BEGIN/COMMIT, como `apps/api/src/db/migrations/0306_flito_envios_flit2_reencolar_not_allowed.sql`. Lleva su test guardián estático, como `apps/api/__tests__/services/flito-impuestos-migracion-0306-reencolar.test.ts`.

## Contrato delta

- Sin endpoints, sin `shared-types` y sin cambios de esquema. Solo datos en `vehicles`.
- **Política: solo llena vacíos.** `coalesce(v.col, crudo)` sobre filas con la columna en NULL y valor en el crudo. No pisa lo que pusieron el RUNT, el OCR o un sync posterior. El sync vivo sigue con la política de tres estados del bloque 4.
- **Universo:**
  - FLIT 2: todos los trámites no anulados, sin filtro de fecha. Con «solo vacíos» el corte del 2026-11-09 no agrega seguridad. Un `clase: null` explícito del bloque 4 no se rellena porque el crudo también tiene null.
  - FLIT 1: solo la clase, y solo en trámites no anulados con `flito_impuestos.estado = 'pendiente'` (decisión 11).
- **Un vehículo con varios trámites:** el VIN es compartido entre trámites y fuentes. Por columna se toma el valor no nulo del trámite con `sincronizado_en` más reciente. Los anulados no cuentan, igual que `soloAlta`.
- **Mismos anchos y tipos que los adaptadores:** solo valores `string` recortados con trim, más `cilindraje` numérico de FLIT 2. Lo que supera el ancho se descarta: clase ≤ 50, cilindraje ≤ 10, tipo de servicio ≤ 30 (`MAX_DATOS_VEHICULO`, `flit-http.adapter.ts:75`).
- **Auditoría:** una fila resumen en `audit_logs`, solo con conteos y solo si hubo filas. Así una segunda pasada no inserta nada.

### Esqueleto del SQL (`NNNN` = siguiente libre al integrar; hoy `0331`)

Se probó en la BD local dentro de `BEGIN/ROLLBACK`: rellena 129 vehículos (125 de FLIT 1 con impuesto pendiente y 4 de FLIT 2). No quedó nada aplicado.

```sql
-- NNNN_flito_backfill_vehiculo_desde_flit_raw.sql
-- Épica #14713 bloque 5 (decisiones 9 y 11). Rellena SOLO vacíos de vehicles.vehicle_class /
--   cilindraje / tipo_servicio desde flito_tramites.flit_raw. FLIT 2: todos los no anulados.
--   FLIT 1: solo clase, solo impuesto 'pendiente'. Sin BEGIN/COMMIT: el runner envuelve el archivo.
-- Idempotente: la 2a pasada no encuentra columnas NULL con valor en el crudo → 0 filas, 0 auditoría.
SET LOCAL lock_timeout = '30s';

WITH crudo AS (
  SELECT t.vehiculo_id, t.sincronizado_en, t.id,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'clase') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->>'clase'), '') END AS clase,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'cilindraje') = 'number'
         THEN t.flit_raw->'vehiculo'->>'cilindraje'
         WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'cilindrajeTexto') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->>'cilindrajeTexto'), '') END AS cilindraje,
    CASE WHEN jsonb_typeof(t.flit_raw->'vehiculo'->'tipoServicio'->'nombre') = 'string'
         THEN nullif(btrim(t.flit_raw->'vehiculo'->'tipoServicio'->>'nombre'), '') END AS tipo_servicio
    FROM flito_tramites t
   WHERE t.fuente = 'flit2' AND t.estado IS DISTINCT FROM 'anulado' AND t.flit_raw ? 'vehiculo'
  UNION ALL
  SELECT t.vehiculo_id, t.sincronizado_en, t.id,
    CASE WHEN jsonb_typeof(t.flit_raw->'clase') = 'string'
         THEN nullif(btrim(t.flit_raw->>'clase'), '') END,
    NULL, NULL
    FROM flito_tramites t
    JOIN flito_impuestos i ON i.tramite_id = t.id AND i.estado = 'pendiente'
   WHERE t.fuente = 'flit' AND t.estado IS DISTINCT FROM 'anulado'
), acotado AS (                       -- mismos anchos que MAX_DATOS_VEHICULO: largo → se descarta
  SELECT vehiculo_id, sincronizado_en, id,
    CASE WHEN length(clase) <= 50 THEN clase END AS clase,
    CASE WHEN length(cilindraje) <= 10 THEN cilindraje END AS cilindraje,
    CASE WHEN length(tipo_servicio) <= 30 THEN tipo_servicio END AS tipo_servicio
    FROM crudo
), por_vehiculo AS (                  -- por columna, el valor no nulo del trámite más reciente
  SELECT vehiculo_id,
    (array_agg(clase ORDER BY sincronizado_en DESC, id) FILTER (WHERE clase IS NOT NULL))[1] AS clase,
    (array_agg(cilindraje ORDER BY sincronizado_en DESC, id) FILTER (WHERE cilindraje IS NOT NULL))[1] AS cilindraje,
    (array_agg(tipo_servicio ORDER BY sincronizado_en DESC, id) FILTER (WHERE tipo_servicio IS NOT NULL))[1] AS tipo_servicio
    FROM acotado GROUP BY vehiculo_id
), rellenados AS (
  UPDATE vehicles v
     SET vehicle_class = coalesce(v.vehicle_class, p.clase),
         cilindraje    = coalesce(v.cilindraje, p.cilindraje),
         tipo_servicio = coalesce(v.tipo_servicio, p.tipo_servicio),
         updated_at    = now()
    FROM por_vehiculo p
   WHERE p.vehiculo_id = v.id
     AND (   (v.vehicle_class IS NULL AND p.clase IS NOT NULL)
          OR (v.cilindraje    IS NULL AND p.cilindraje IS NOT NULL)
          OR (v.tipo_servicio IS NULL AND p.tipo_servicio IS NOT NULL))
  RETURNING v.id
)
INSERT INTO audit_logs (user_id, user_email, action, resource, resource_id, detail)
SELECT NULL, 'sistema', 'update', 'vehicles', 'backfill-NNNN',
       'Épica #14713 bloque 5: ' || count(*) || ' vehículos rellenados desde flit_raw (solo vacíos).'
  FROM rellenados
HAVING count(*) > 0;
```

Opcional: al final, un bloque `DO $$ … RAISE NOTICE … $$` con el residuo, es decir, los vehículos de trámites FLIT 2 que siguen con clase, cilindraje o tipo de servicio NULL y el crudo también vacío. El número sale en el log del initContainer `db-apply` de cada ambiente y alimenta la decisión de releer o no. El backend-agent comprueba que el runner acepta `DO` (ver `apps/api/src/db/migrations/README.md`).

## Archivos a crear/modificar

| Archivo | Acción |
|---|---|
| `apps/api/src/db/migrations/NNNN_flito_backfill_vehiculo_desde_flit_raw.sql` | Crear (esqueleto de arriba) |
| `apps/api/__tests__/services/flito-sync-migracion-NNNN-backfill-vehiculo.test.ts` | Crear (guardián estático, patrón 0306) |

No se toca `flito-sync.service.ts`, ni los adaptadores, ni `schema/`, ni `shared-types`, ni `apps/web`.

### Archivos por bloque

| Bloque | Agente | Archivos | Paralelo con |
|---|---|---|---|
| B5-único | `backend-agent` | los dos de arriba | ninguno (no hay UI). Va **después** del bloque 4 en la numeración: toma el siguiente `NNNN` libre al integrar |

## Tests P1 (guardián estático, sin BD)

`npm test -w apps/api -- __tests__/services/flito-sync-migracion-NNNN-backfill-vehiculo.test.ts`

1. Sin `BEGIN`, `COMMIT` ni `ROLLBACK`.
2. **Solo llena vacíos:** cada `SET` es `coalesce(v.<col>, p.<col>)` con la columna de `v` en primer lugar, y el `WHERE` exige `v.<col> IS NULL`. Este test mata al mutante «pisa lo del RUNT».
3. Excluye anulados en las dos ramas (`IS DISTINCT FROM 'anulado'`).
4. FLIT 1 queda limitado a impuesto `'pendiente'`. El valor sale de `EstadoImpuesto.PENDIENTE` de `@operaciones/shared-types`, no está escrito a mano. Mata al mutante «backfill de todo FLIT 1».
5. Los anchos `<= 50`, `<= 10` y `<= 30` coinciden con `MAX_DATOS_VEHICULO` importado de `flit-http.adapter.ts`.
6. FLIT 2 lee las rutas anidadas (`'vehiculo'->'clase'`, `'tipoServicio'->'nombre'`, `cilindraje` antes que `cilindrajeTexto`). FLIT 1 lee la clave plana `'clase'`.
7. La auditoría lleva `HAVING count(*) > 0`, que es el no-op en la segunda pasada.

Además, P6 en local: aplicar el SQL nuevo **dos veces** sobre la BD ya migrada. La primera pasada da N > 0 y la segunda da 0 filas y 0 auditoría.

## ADR: no aplica

Es una migración de datos única con patrón existente (0306). No crea mecanismo nuevo ni contrato.

## Gates

- `db-review-agent`: **sí aplica** (toca `migrations/`).
- `security-agent`: **no aplica**. No hay rutas, auth ni multer. Lee solo `flit_raw->'vehiculo'` y `flit_raw->'clase'`, que no son PII. No proyecta columnas del titular, así que no va a `pii_access_log`.
- `ux-agent`: no aplica. `flit-ayuda-flito`: N/A (BACKEND-only).

## Notas operativas (backend)

- Numerar al integrar. El bloque 4 puede traer migraciones propias, así que `ls apps/api/src/db/migrations | tail` se revisa justo antes del commit.
- `updated_at = now()` se mueve solo en los vehículos rellenados, igual que `upsertVehiculo`.
- No hay que tocar `solo-si-cambia.ts`: con la clase ya escrita, la comparación de FLIT 1 queda sin diferencias y no genera UPDATE.

## Riesgos

1. **Contención en el rollout.** El initContainer corre mientras el pod viejo sigue sincronizando, y los dos escriben en `vehicles`. `lock_timeout = 30s` hace que la migración falle en vez de colgarse. En ese caso el rollout queda sin Ready y el initContainer reintenta. La migración es una sola sentencia, sin estado parcial.
2. **Residuo que la migración no arregla:** trámites FLIT 2 con el campo vacío también en el crudo, el caso (a). Si después del backfill las motos siguen en «Verificar», la vía es una relectura con cursor propio que solo aplique campos del vehículo. Eso es otro bloque y una decisión humana.
3. **Impuestos FLIT 2 que ya no están `pendiente`.** La decisión 9 cubre todo FLIT 2. Un impuesto `solicitado` o `pagado` cuya moto ahora se reconoce cambia su condición al leerse, por ejemplo a «No aplica» en Gestión de trámites. La migración no toca `flito_impuestos`.
4. **Formato del cilindraje numérico de FLIT 2.** Un `125.0` en el jsonb da `'125.0'` en SQL, pero `'125'` en JS (`String(125.0)`). El efecto es cosmético, porque la condición parsea el número. Si molesta, se normaliza con `trim_scale(...)::text`.
5. **Volumen.** Si PDN se parece al local, son del orden de miles de filas. Es un UPDATE por vehículo con un `GROUP BY` sobre `flito_tramites`, sin riesgo de tiempo relevante.

## Pendiente humano

- Confirmar que FLIT 2 va **sin corte de fecha** y sin filtro de estado del impuesto (riesgo 3). Si se prefiere limitarlo también a `pendiente`, basta con añadir el mismo `JOIN` en la primera rama.
- Si el NOTICE del residuo da un número mayor que cero en PDN, decidir si se abre un bloque de relectura.
