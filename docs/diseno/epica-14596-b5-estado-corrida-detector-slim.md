# Diseño slim — Estado visible de la corrida del detector RUNT (Épica #14596, bloque 5)

- **Modo:** slim. Extiende `flito-adquirido-detector` (cron, estado, interruptor) y las rutas del detector en `flito-sync`. Nada legacy.
- **Habla con:** los módulos FLITO `flito-adquirido-detector`, `flito-soat` (solo el recorrido de vigencia) y `flito-sync` (rutas). No toca ningún módulo legacy (`soat`, `tramites`).
- **Spec UX aprobada:** `docs/ux/flito-detector-runt-estado-corrida.md` y su maqueta `docs/ux/mockups/detector-runt-estado-corrida.html`. Este documento cierra las preguntas abiertas 1 a 3 de esa spec y su bloque «Datos».
- **Marco:** ADR-0055 (Aceptado) y la adenda del bloque 3. Hay una adenda corta del bloque 5 en el ADR (Propuesta): reintento manual y apagado a mitad de corrida.
- **Hallazgos que cierra:** H2 (no se ve si está en ejecución), H3 (una falla interna se ve como pendientes del RUNT), H4 (copy «1 pendientes») y H5 (anuncia un nuevo intento con el detector apagado).
- **Supera a:** la consecuencia «apagar a mitad de una corrida NO la interrumpe» (RN-D6 del cron y `docs/diseno/epica-14596-b3-interruptor-detector-slim.md`). Ahora termina el lote en curso y se detiene (decisión 4 del humano).

## Patrón reutilizado

| Pieza | Precedente (copiar, no reinventar) |
|---|---|
| Estado del día, una fila por intento | `flito_soat_verificacion_corridas`: `apps/api/src/db/schema/soat.ts:426`, `leerEstadoDelDia` / `guardarEstadoDelDia` en `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.ts` |
| Candado entre pods | `apps/api/src/shared/utils/lock.ts` (`system_locks`, `acquireLock` / `releaseLock`), `NOMBRE_LOCK = 'flito-soat-vigencia'` y `LOCK_TTL_MS` (50 min) del cron |
| DTO del panel | `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.ts` + `packages/shared-types/src/flito-adquirido.ts` |
| Ruta con guarda, `audit()` y respuesta del estado completo | `PUT /detector-adquirido/interruptor` en `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` |
| Limitador por usuario con store Redis | `drflitCasosLimiter` en `apps/api/src/shared/middleware/rateLimiter.ts` (cuenta solo lo que llama a un tercero) |
| Entrada del catálogo de operaciones | `op(\`${SYI} PUT /detector-adquirido/hora\`, …)` en `apps/api/src/modules/permisos/catalogo-operaciones.ts:469` |
| UI | `apps/web/src/components/flito/tramites/DetectorAdquirido.tsx` (hook `useDetectorAdquirido`, `DialogoEncender`, `CampoHora`) |

## Decisiones

### D1. El avance y el latido viven en PostgreSQL, no en Redis (con migración aditiva)

Se añaden cuatro columnas a `flito_soat_verificacion_corridas`. No se crea ninguna tabla. Redis no basta por cuatro razones:

1. **Los conteos finales tienen que persistir.** Los estados (e), (f), (g) y (h) y «Última corrida: 2 dic.» muestran los conteos de días pasados. Redis en k3s no tiene persistencia garantizada y una clave con TTL los pierde. La tabla ya guarda una fila por intento. Lo que falta son dos números: cuántos se marcaron y si hubo un fallo interno.
2. **Varios pods.** `getRedis()` cae a memoria local si Redis no está (`shared/redis.ts`). Entonces el `GET` atendido por el pod B no vería el avance del pod A y el spinner mentiría. La tabla la ven todos los pods.
3. **Una sola verdad del día.** `estado.ts` existe para que la UI y el cron no puedan dar cifras distintas: los dos leen la misma tabla. Partir el estado entre Redis (avance) y PG (cierre) rompe ese invariante. Un reinicio de Redis con la fila aún abierta, por ejemplo, se leería como fallo interno.
4. **El costo es despreciable.** Un `UPDATE` por llave `(dia, intento)` por cada tanda de 20 vehículos, más uno por minuto para el latido.

Migración **`0333_flito_detector_corrida_avance.sql`**. El número es provisional: al integrar se toma el siguiente `NNNN` libre de `develop`. Es aditiva e idempotente:

```sql
-- Épica #14596, bloque 5: avance en vivo, latido, origen del fallo y reintento manual de cada intento del detector.
ALTER TABLE flito_soat_verificacion_corridas
  ADD COLUMN IF NOT EXISTS manual        boolean NOT NULL DEFAULT false,  -- intento pedido por un admin (POST …/reintento)
  ADD COLUMN IF NOT EXISTS adquiridos    integer,                         -- marcas NUEVAS de adquirido en este intento; NULL = fila anterior a la 0333
  ADD COLUMN IF NOT EXISTS latido_en     timestamptz,                     -- último signo de vida del proceso que corre el intento
  ADD COLUMN IF NOT EXISTS fallo_interno boolean NOT NULL DEFAULT false;  -- el intento cerró por una excepción de FLITO, no del RUNT
-- Después del ADD (y no dentro): las filas viejas se quedan en NULL («sin desglose») y las nuevas nacen en 0.
ALTER TABLE flito_soat_verificacion_corridas ALTER COLUMN adquiridos SET DEFAULT 0;
```

Drizzle, en `apps/api/src/db/schema/soat.ts`, dentro de `flitoSoatVerificacionCorridas`:

```ts
manual: boolean('manual').notNull().default(false),
adquiridos: integer('adquiridos').default(0),            // nullable a propósito (filas pre-0333)
latidoEn: timestamp('latido_en', { withTimezone: true }),
falloInterno: boolean('fallo_interno').notNull().default(false),
```

No hace falta ningún índice nuevo: toda lectura va por `(dia, intento)` o por `dia` (prefijo del único índice). `total`, `verificados` y `fallidos` ya existen. Lo que cambia es **cuándo** se escriben: también durante el intento, no solo al cierre.

### D2. Cómo se escribe el avance (y por qué el latido es un temporizador y no la tanda)

Va en un archivo nuevo, `flito-adquirido-detector.avance.ts`. Es un objeto `AvanceIntento` por intento, en memoria, que se vuelca a la fila:

- `fijarTotal(n)`: se llama una vez, con el censo de SOAT más el de derechos. Para eso `recorrerDetectorAdquirido` lee **los dos censos antes de consultar nada**. Así el universo se conoce desde el primer lote y no salta a mitad de la corrida, cuando entran los derechos.
- `sumar({ verificados, adquiridos, fallidos })` y `volcar()`: después de **cada tanda** de SOAT (`VEHICULOS_POR_TANDA = 20`) y cada 20 filas de derechos. Escribe `total, verificados, adquiridos, fallidos, latido_en = now()`. Si el volcado falla, **falla abierto**: deja un `log.warn` con el nombre del error, nunca el mensaje (AC7), y el recorrido sigue. El avance es informativo; el cierre es el que manda.
- `iniciarLatido()`: un `setInterval` de **60 s** (`unref()`) que solo escribe `latido_en = now()`. Se limpia en el `finally` del intento. **No se usa la tanda como latido**: una tanda de 20 con el RUNT lento (timeouts y un reintento por vehículo, concurrencia 2) puede pasar de 10 min. Con eso, una corrida viva y lenta se declararía fallo interno. El temporizador prueba que el proceso vive, no que avanza.
- Constantes exportadas: `LATIDO_INTERVALO_MS = 60_000` y `LATIDO_CADUCO_MS = 10 * 60_000`.

Firmas que cambian. Se mantiene la compatibilidad con los llamadores y los tests actuales:

- `ResultadoRecorridoVigencia` y `ResultadoRecorridoDerechos` ganan `adquiridos: number`.
  - SOAT: cuenta solo las **marcas nuevas**. Para eso la proyección de `vehiculosAVerificar` añade `adquiridoEn` y se cuenta `adquirido && v.adquiridoEn == null`, porque el `COALESCE` deja que gane la primera confirmación.
  - Derechos: es su rama `desenlace.estado === 'adquirido'` (la cola ya filtra `adquirido_en IS NULL`).
- `recorrerVigenciaSoat(params, opciones?)` y `recorrerDerechosPorVerificar({ …, opciones? })` aceptan opciones opcionales: `{ filas/vehiculos ya leídos, avance?, debeSeguir? }`. Sin opciones se comportan como hoy.
- Se exporta el censo de derechos como función propia, `derechosPorVerificar(dia)`. Es el mismo `select` de hoy, fuera del recorrido.

### D3. Apagar a mitad de corrida: termina el lote y se detiene (decisión 4)

`debeSeguir()` lee el interruptor por PK (`leerConfiguracionDetector().encendido`) **antes de cada tanda**: junto al breaker y al presupuesto en SOAT, y cada 20 filas en derechos. Si el interruptor está apagado, o no se puede leer (falla cerrado, como RN-D6), el recorrido para:

- Lo que falta va a `pendientes` (y a `fallidos` en la fila).
- Se suma al motivo nuevo `apagado`. `ResumenMotivosCorrida` gana `apagado?: number`, que es vocabulario cerrado, solo conteos.

El cierre queda como cualquier día con pendientes: `en_curso` con el reintento fechado, o `parcial` si se agotó. El latido del cron que venza ya ve el interruptor apagado y no corre (RN-D6 sin cambios). La UI pinta (b).

Mientras se termina el lote, `ejecutando` sigue en `true` con `encendido = false`. Es la variante de (d) con la línea «al terminar esta corrida no habrá más intentos hoy».

### D4. Falla interna frente a «el RUNT no respondió»

En el recorrido de hoy, **ningún fallo del RUNT lanza**: timeouts, red, circuito y presupuesto se cuentan como `pendientes`. Lo único que llega al `catch` de `ejecutarIntento` son fallos de FLITO: `RecorridoVigenciaError` (la base) o cualquier excepción inesperada. Por eso la regla es estructural:

| Origen | Cómo se detecta | Qué queda en la fila |
|---|---|---|
| RUNT sin respuesta | `pendientes > 0` sin excepción | `fallidos = pendientes` reales, `fallo_interno = false` |
| Excepción del recorrido (`catch`) | el `catch` actual | `fallo_interno = true`. `fallidos` = los **reales** del avance (`avance.instantanea()`), **no** el `Math.max(1, …)`. Los conteos parciales salen del avance, no de un resumen en cero |
| El proceso murió (pod reciclado, OOM, la escritura de cierre falló) | `cerrada_en IS NULL` y `coalesce(latido_en, iniciada_en) < now() − LATIDO_CADUCO_MS` | nada nuevo: se **deriva** al leer |

`Math.max(1, …)` **se conserva**, pero solo para decidir el cierre (`en_curso` o `parcial`), porque es lo que mantiene el reintento horario ante un fallo interno. Ya no se persiste como si fueran vehículos sin respuesta. Esto cierra H3.

### D5. El reintento manual frente al candado y al conteo de tres reintentos automáticos

**Es un intento más del día, con su fila y `manual = true`.** Comparte la llave `(dia, intento)` (`intento = max(intento) + 1`), el candado, el recorrido y el censo. El censo ya es «lo no verificado con éxito desde el corte del día», es decir, exactamente **los pendientes del día**. No hace falta ningún filtro nuevo.

Para que el manual **no consuma** los tres reintentos automáticos **ni mueva su cadencia**:

- `leerEstadoDelDia` amplía el agregado sin `GROUP BY` (sigue la lección del Bug #12058) con:
  - `count(*) FILTER (WHERE NOT manual)` → `intentosAutomaticos`;
  - `max(iniciada_en) FILTER (WHERE NOT manual)` → el ancla de la cadencia.
- `EstadoDelDia` gana `intentosAutomaticos`.
- `proximoIntentoEn = <iniciada del último automático> + 1 h`, mientras la última fila siga `en_curso` y `intentosAutomaticos <= MAX_REINTENTOS`. El diálogo de (f), «El intento automático de las 10:31 a. m. sigue programado», es verdad.
- `decidirCorrida` **no cambia** de firma: sigue devolviendo `intento = estado.intentos + 1`, que es la llave.
- `ejecutarIntento` calcula el **ordinal automático** (`intentosAutomaticos + 1`) para `siguiente` y `agotados`, en vez de usar la llave.

**Cierre del manual.** `completa` si no quedan pendientes y no hubo fallo. Si no, conserva el estado previo del día (`en_curso` o `parcial`). Un manual nunca reabre los reintentos automáticos de un día `parcial`.

**Candado.** El POST pide el **mismo** candado (`acquireLock(NOMBRE_LOCK, LOCK_TTL_MS)`):

- Si no lo obtiene → `409 ya_en_ejecucion`.
- Con el candado tomado:
  1. Vuelve a leer el estado del día y la regla de disponibilidad (D6), por si hubo una carrera.
  2. Hace la escritura de **entrada** del intento: `manual = true`, `latido_en = now()`.
  3. **Responde 200** con el estado ya en `ejecutando = true`.
  4. Lanza el recorrido en segundo plano dentro del mismo proceso, con `void correrIntento(...).catch(log nombre).finally(() => releaseLock(NOMBRE_LOCK))`.

El presupuesto de 40 min (`PRESUPUESTO_CORRIDA_MS`) es menor que el TTL de 50 min, así que vale lo mismo que hoy.

**Re-lectura dentro del candado, también en el cron.** `ejecutarIntento` vuelve a leer `leerEstadoDelDia` ya con el candado. Si `decidirCorrida(releido)` ya no dice «correr» con la misma llave, sale sin escribir nada. Sin esto, un latido que leyó el estado antes de un manual completo podría ganar después el candado y pisar la fila del manual (`onConflictDoUpdate` sobre la misma llave). Es **una lectura más**; no sustituye a la escritura de entrada de CF-08, que se queda igual.

Para que el POST pueda responder antes del recorrido, `ejecutarIntento` se parte en dos: `abrirIntento` (la escritura de entrada) y `correrIntento` (latido, recorrido y cierre). El cron llama a las dos en serie dentro de `withLock`, como hoy.

**Efecto declarado.** Un reintento automático que venza mientras corre un manual no obtiene el candado, como cualquier latido. Entra en el siguiente latido libre (cada 5 min), y su cadencia se ancla en su propio arranque (CF-06).

### D6. DTO extendido (va a `packages/shared-types`, `flito-adquirido.ts`)

Sí va a `shared-types`: lo consumen el `GET`, los dos `PUT`, el POST nuevo y la web. No se retira ningún campo: `verificados` y `sinVerificar` siguen, con la misma semántica (ya sin el `1` artificial del fallo interno). La web deja de usarlos.

```ts
export const TIPOS_INTENTO_DETECTOR = ['corrida', 'reintento_automatico', 'reintento_manual'] as const;
export type TipoIntentoDetector = (typeof TIPOS_INTENTO_DETECTOR)[number];

/** Consolidado del día: cada vehículo una vez, con su último resultado. Solo conteos. */
export interface ConteosCorridaDetector {
  procesados: number;    // = adquiridos + sinRegistro + sinRespuesta
  adquiridos: number;    // «Marcados como adquiridos»: marcas NUEVAS del día (SOAT + derechos)
  sinRegistro: number;   // «Sin registro en el RUNT»: el RUNT respondió y no hubo marca nueva
  sinRespuesta: number;  // «El RUNT no respondió»
}

export interface UltimaCorridaDetectorAdquirido {
  dia: string; estado: 'en_curso' | 'completa' | 'parcial';
  verificados: number; sinVerificar: number;              // sin cambio
  proximoIntentoEn: string | null;                        // CAMBIA: null también si el detector está apagado (H5)
  ejecutando: boolean;                                    // NUEVO
  intentoEnEjecucion: { tipo: TipoIntentoDetector; inicio: string } | null;  // NUEVO; inicio = iniciada_en ISO
  conteos: ConteosCorridaDetector | null;                 // NUEVO; null si el día tiene filas pre-0333 sin desglose
  universo: number | null;                                // NUEVO; solo con ejecutando y tipo 'corrida'
  falloInterno: boolean;                                  // NUEVO
  reintentoManualDisponible: boolean;                     // NUEVO; regla del servidor (abajo)
}

export const CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE =
  ['apagado', 'ya_en_ejecucion', 'sin_corrida_hoy', 'fallo_interno', 'sin_pendientes'] as const;
export type CodigoReintentoDetectorNoDisponible = (typeof CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE)[number];
```

`flito-estados.ts`: `ResumenMotivosCorrida` gana `apagado?: number` (D3).

**Derivación** en `estado.ts`, como función pura `consolidarCorrida(filas, ahora)`. Recibe las filas del último día (unas 2 a 8) y **ordena por `intento` en JS**, para no depender del `orderBy` del mock. Sea `L` la fila de `max(intento)`:

- `ejecutando = L.cerrada_en IS NULL && coalesce(L.latido_en, L.iniciada_en) >= ahora − LATIDO_CADUCO_MS`.
- `falloInterno = L.fallo_interno || (L.cerrada_en IS NULL && !ejecutando)`.
- `tipo`: `manual` → `reintento_manual`; si no, `intento === 1` → `corrida`; si no, `reintento_automatico`. No se persiste un tipo: se deriva.
- `adquiridos = Σ adquiridos` y `sinRegistro = Σ (verificados − adquiridos)` sobre las filas del día.
- `sinRespuesta`:
  - `L.fallidos` si `L` es el intento 1 o si `L` cerró sin fallo interno.
  - En los demás casos (reintento en vuelo, muerto o con fallo), `max(0, base − L.verificados)`, con `base = L.total` si ya se fijó y, si no, `fallidos` de la fila anterior. Así, durante un reintento «El RUNT no respondió» baja y los otros suben, como pide la spec.
- `universo = ejecutando && tipo === 'corrida' && L.total > 0 ? L.total : null`.
- `conteos = null` si alguna fila del día tiene `adquiridos IS NULL`.
- `estado`, `proximoIntentoEn`, `verificados` y `sinVerificar` siguen saliendo de `leerEstadoDelDia` (el invariante de que la UI y el cron dan la misma cifra). `proximoIntentoEn` se fuerza a `null` si `!encendido`.

`leerUltimaCorridaDetector(encendido: boolean)` recibe el interruptor. Los dos `PUT` le pasan `actual.encendido`.

**Regla única de disponibilidad.** `motivoReintentoNoDisponible(encendido, corrida, hoyBogota): Codigo | null`. Se evalúa en este orden y lo usan **el DTO y el POST**, así que la UI no replica la regla:

1. `!encendido` → `apagado`
2. `corrida?.ejecutando` → `ya_en_ejecucion`
3. `!corrida || corrida.dia !== hoy` → `sin_corrida_hoy`
4. `corrida.falloInterno` → `fallo_interno`
5. `estado === 'completa' || sinRespuesta === 0` (con `conteos` null, `sinVerificar`) → `sin_pendientes`

`reintentoManualDisponible = motivo === null`.

### D7. Contrato de `POST /api/flito/sync/detector-adquirido/reintento`

```
POST /api/flito/sync/detector-adquirido/reintento
  guardas: authMiddleware (router) → exigirFuncion('tramites.sincronizacion.configurar') → detectorReintentoLimiter
  body:   {}  — z.object({}).strict(); cualquier clave → 400 datos_invalidos («Campo no admitido: …»). El día es hoy (Bogotá), no se recibe.
  200 → EstadoDetectorAdquirido   (ultimaCorrida.ejecutando = true, intentoEnEjecucion.tipo = 'reintento_manual';
                                   conteos.sinRespuesta = vehículos a reintentar → toast «Reintento en marcha para {n} vehículos»)
  409 → { error: 'Reintento no disponible', codigo: CodigoReintentoDetectorNoDisponible, estado: EstadoDetectorAdquirido }
  400 datos_invalidos · 401 sin sesión · 403 sin la función · 429 limitador · 500 (el candado se libera antes de propagar)
```

- **Servicio:** `flito-adquirido-detector.reintento.service.ts` exporta `reintentarPendientesDetector(userId)`, que devuelve `{ estado, dia, intento, pendientes }`, y `ReintentoDetectorNoDisponibleError` (`codigo`, `estado`). La ruta traduce el error a 409; el resto va a `next(e)`.
- **Auditoría:** solo en 200, después de la escritura de entrada. `audit(req, { action: 'create', resource: 'flito_soat_verificacion_corridas', resourceId: \`${dia}#${intento}\`, detail: \`Reintento manual del detector de adquirido (día ${dia}, intento ${intento}): ${n} vehículos sin respuesta del RUNT.\` })`. Sin placas ni nombres. Si `AuditAction` no admite `create`, se usa `update`. El recorrido además deja su fila de totales (`auditarCorrida`, usuario `sistema`), como cualquier intento.
- **Limitador:** `detectorReintentoLimiter` va en `rateLimiter.ts`, calcado de `drflitCasosLimiter`:
  - **4 por hora y usuario** (`userOrIpKey('detector-reintento:')`, `makeStore('rl:detector-reintento:')`, `frenoConRastro('detector-reintento')`);
  - cuenta **solo los 2xx** (`skipFailedRequests` + `requestWasSuccessful: res.statusCode < 400`). Un 409 no gasta cupo;
  - mensaje `{ error: …, codigo: 'demasiados-reintentos' }`.
- **Sin PII:** ningún identificador de vehículo en respuesta, log, auditoría ni toast. No proyecta columnas del titular, así que **no** entra a `pii_access_log` (AGENTS.md §16).
- **OpenAPI:** se regenera con `npm run contrato:generar` (`contracts/openapi/flito-api.v1.yaml`, que no se edita a mano).
- **Catálogo:** `op(\`${SYI} POST /detector-adquirido/reintento\`, 'tramites.sincronizacion.configurar', …)`, con los mismos textos de la función 0217 que las otras dos entradas. No se siembra ninguna función nueva.

```mermaid
sequenceDiagram
  participant UI as Panel (admin)
  participant R as POST …/reintento
  participant S as reintento.service
  participant L as system_locks
  participant DB as verificacion_corridas
  participant C as cron (otro pod)
  UI->>R: {} (confirmado)
  R->>S: reintentarPendientesDetector(userId)
  S->>S: motivoReintentoNoDisponible → null
  S->>L: acquireLock(flito-soat-vigencia)
  L-->>S: ok (si no → 409 ya_en_ejecucion)
  S->>DB: re-lee día · abrirIntento(manual=true, latido_en)
  S-->>R: estado (ejecutando=true)
  R->>R: audit()
  R-->>UI: 200 → polling 10 s
  S--)DB: correrIntento: tandas → volcar(avance) · latido 60 s · cierre
  C->>L: latido vencido → acquireLock → null (espera al siguiente)
  S--)L: releaseLock (finally)
```

## Archivos a crear o modificar — por bloque

### Bloque 0 · contract-first (serial, un solo agente: `backend-agent`)

| Archivo | Cambio |
|---|---|
| `packages/shared-types/src/flito-adquirido.ts` | D6: `TIPOS_INTENTO_DETECTOR`, `ConteosCorridaDetector`, campos nuevos de `UltimaCorridaDetectorAdquirido` y `CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE` |
| `packages/shared-types/src/flito-estados.ts` | `ResumenMotivosCorrida` + `apagado?: number` |
| `apps/api/src/db/schema/soat.ts` | 4 columnas de D1 en `flitoSoatVerificacionCorridas` (con su JSDoc) |
| `apps/api/src/db/migrations/0333_flito_detector_corrida_avance.sql` (nuevo; número al integrar) | SQL de D1 |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.ts` | **Stub mínimo** para que el build compile con el tipo nuevo: `ejecutando: false`, `intentoEnEjecucion: null`, `conteos: null`, `universo: null`, `falloInterno: false`, `reintentoManualDisponible: false`. El bloque 1 lo reemplaza |

Verificación: `npm run build -w packages/shared-types`; `grep -rn "UltimaCorridaDetectorAdquirido\|ResumenMotivosCorrida" apps/web/src` (regla 7); la 0333 aplicada **dos veces** sobre la BD local (P6); `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`.

### Bloque 1 · backend (`backend-agent`, en paralelo con el bloque 2, después del 0)

| Archivo | Cambio |
|---|---|
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.avance.ts` (nuevo) | D2: `AvanceIntento`, `volcar`, latido, `LATIDO_*` |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.ts` | D4/D5: `abrirIntento` + `correrIntento`; ordinal automático; re-lectura dentro del candado; `catch` con `fallo_interno` y conteos reales; `leerEstadoDelDia` con `FILTER (WHERE NOT manual)`; `guardarEstadoDelDia` escribe `adquiridos`, `fallo_interno`, `manual`, `latido_en`; exportar `leerFilasDelDia(dia)`, `NOMBRE_LOCK` y `LOCK_TTL_MS`; **reescribir RN-D6** («apagar a mitad termina el lote en curso y se detiene») y añadir RN del reintento manual a la cabecera |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.service.ts` | Leer los dos censos primero, `fijarTotal`, pasar `avance` y `debeSeguir`, sumar `adquiridos` |
| `apps/api/src/modules/flito-soat/flito-soat-vigencia.service.ts` | `opciones?` (`vehiculos`, `avance`, `debeSeguir`); `adquiridos` (marcas nuevas, proyectando `adquiridoEn`); motivo `apagado` |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-derechos.recorrido.ts` | `derechosPorVerificar(dia)` exportado; `opciones?`; `adquiridos`; `debeSeguir` y `volcar` cada 20 filas |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.ts` | D6: `consolidarCorrida` (pura), `motivoReintentoNoDisponible`, `leerUltimaCorridaDetector(encendido)` |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.reintento.service.ts` (nuevo) | D5/D7: `reintentarPendientesDetector`, `ReintentoDetectorNoDisponibleError` |
| `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` | `POST /detector-adquirido/reintento`; los PUT pasan `actual.encendido`; cabecera de la lista de rutas |
| `apps/api/src/shared/middleware/rateLimiter.ts` | `detectorReintentoLimiter` |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` | Entrada `POST /detector-adquirido/reintento` |
| `contracts/openapi/flito-api.v1.yaml` | Regenerado (`npm run contrato:generar`) |
| Tests (P1) | modificar `apps/api/__tests__/services/flito-adquirido-detector.cron.test.ts`, `flito-soat-vigencia.corridas.test.ts`, `flito-soat-vigencia.recorrido.test.ts`, `flito-adquirido-derechos-recorrido.test.ts`, `flito-sync.detector-adquirido.test.ts`; crear `flito-adquirido-detector.estado.test.ts` y `flito-adquirido-detector.reintento.test.ts` (todos en `apps/api/__tests__/services/`). Si el test del inventario de guardas cuenta las guardas por fichero, ajustarlo (de 4 a 5 en `flito-sync-interruptores.routes.ts`) |

### Bloque 2 · frontend (`frontend-agent`, en paralelo con el bloque 1, después del 0)

| Archivo | Cambio |
|---|---|
| `apps/web/src/components/flito/tramites/DetectorCorrida.tsx` (nuevo) | Bloque «Corrida»: titular, pastilla `AvisoProcesando`, `<dl>` de 4 conteos, aviso rojo, ámbar o azul (con precedencia), «Reintentar ahora» + `DialogoReintentar` (`FlitModal`), región `sr-only` de fin de corrida. Funciones puras de titular y aviso exportadas |
| `apps/web/src/components/flito/tramites/DetectorAdquirido.tsx` | Hook: polling de 10 s solo con `ejecutando`, pausa con `visibilitychange`, corte tras 3 fallos, refrescos puntuales (`proximoIntentoEn + 60 s`, hora de hoy `+ 60 s`), acción `reintentar()` (POST; 409 → aplica `estado` del cuerpo y muestra el toast según `codigo`; 429/403/5xx según la spec). Bloque «Corrida» encima de la hora. Se retiran `lineaCorrida` y el aviso «parcial» |
| `apps/web/src/components/flito/tramites/SincronizacionTramites.tsx` | Resumen de cabecera: `· corrida en ejecución` y «Requiere atención» con `falloInterno` |
| `apps/web/e2e/tests/flito-tramites-detector-adquirido.spec.ts` | Estados (a)–(j) con rutas simuladas, el diálogo y los toasts 200/409/429 |

`apps/web/src/lib/api.ts` no cambia: el componente ya usa `api` genérico (regla 8).

**Sin archivos compartidos entre el bloque 1 y el 2.** `shared-types` es solo del bloque 0. Se integra en orden 0 → 1 → 2.

## ADR

No hace falta un ADR nuevo. Se añadió a ADR-0055 la **adenda del bloque 5 (Propuesta)**: el reintento manual dispara consultas al RUNT bajo demanda (precedente: el bloque 3 había descartado «Correr ahora») y el apagado a mitad de corrida corta en el siguiente lote. No contradice nada aceptado: la regla «no la interrumpe» estaba en el diseño del bloque 3 y en el código, no en la parte aceptada del ADR.

## Notas operativas

**backend-agent**
- No tocar `decidirCorrida` (firma ni lógica). Todo el cambio de conteo va en `leerEstadoDelDia` y en el ordinal de `ejecutarIntento`.
- El tercer escritor de la fila es `avance.ts` (`UPDATE … WHERE dia AND intento`). Debe decirlo en la cabecera de la costura del cron: allí dice que solo hay dos.
- El recorrido en segundo plano del POST nunca deja escapar una promesa rechazada: `catch` con `nombreDeError` y `finally(releaseLock)`.
- Logs: host, día, intento y conteos; nunca `err.message` (AC7).
- Mutantes que valen para QA (P2, máx. 3):
  - (a) que el manual no cuente en `intentosAutomaticos`;
  - (b) `falloInterno` derivado por latido caducado;
  - (c) `motivoReintentoNoDisponible` con `apagado`.

**frontend-agent**
- Copy exacto de la spec UX, con el rótulo **«Sin registro en el RUNT»** (ya corregido en el `.md`).
- `n` del toast de éxito = `respuesta.ultimaCorrida.conteos.sinRespuesta`.
- Con `conteos === null` se muestran los 4 valores como `—`.
- No replicar la regla de disponibilidad: mostrar el botón solo con `editable && reintentoManualDisponible`.

**Gates que dispara el diff:** `db-review-agent` (schema y migración), `security-agent` (ruta nueva que dispara consultas externas, limitador, `audit`), `qa-agent` B, `flit-code-review` y `flit-ayuda-flito` (si la ficha de Trámites › Sincronización describe el detector).

## Riesgos abiertos (Notas, no bloquean)

1. **Qué cuenta «Sin registro en el RUNT».** Es «el RUNT respondió y no hubo marca nueva». Incluye SOAT vigentes con 30 días o menos, derechos `no_adquirido` o `no_concluyente` y vehículos ya marcados antes que se vuelven a verificar. El rótulo lo cerró el humano; aquí solo se fija la definición.
2. **Pod reciclado durante un reintento manual en un día `parcial`.** Queda `falloInterno` y sin botón (spec (h)) hasta la corrida de mañana. Es coherente con la decisión «rojo sin botón».
3. **Despliegue con un intento en vuelo del código viejo** (sin latido). A los 10 min de `iniciada_en` se leerá «no terminó», y es verdad: el rolling update mata ese pod.
4. **Reintento manual cerca de la medianoche.** Conserva su `dia` y su corte. La corrida del día siguiente espera al candado como máximo el presupuesto (40 min), dentro de su ventana de 1 h.
5. **La maqueta HTML** (`docs/ux/mockups/detector-runt-estado-corrida.html`) sigue diciendo «Sin SOAT en el RUNT» en 6 lugares. No se tocó (fuera de alcance); manda el `.md`.
