# Diseño slim — Interruptor del detector nocturno de adquirido (Épica #14596, bloque 3)

- **Modo:** slim (extiende el patrón del interruptor de sincronización, HU #13237).
- **Habla con:** módulos FLITO `flito-adquirido-detector` (cron) y `flito-sync` (rutas y panel). Nada legacy.
- **Marco:** ADR-0055 (Aceptado). Este bloque no cambia sus invariantes I1–I5; solo cambia **cómo se enciende** la corrida. Adenda corta en el ADR.
- **ADR nuevo:** no aplica.

## Patrón reutilizado

| Pieza | Precedente (copiar, no reinventar) |
|---|---|
| Tabla del interruptor | `flito_sync_interruptor` — `apps/api/src/db/schema/flito-sync.ts:92-104`, `apps/api/src/db/migrations/0217_sync_interruptor_fuente.sql` |
| Fila única con `CHECK (id = 1)` | `flito_sync_flit2_lectura` (`ck_flito_sync_flit2_lectura_una_fila`, mismo archivo de esquema) |
| Servicio (leer, guardar con `FOR UPDATE`, detalle de auditoría) | `apps/api/src/modules/flito-sync/flito-sync-interruptor.service.ts` (`fuenteHabilitada`, `guardarInterruptor`, `detalleAuditoriaInterruptor`) |
| PUT con guarda + `audit()` | `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` (`PUT /interruptores/:fuente`) |
| GET de solo lectura en archivo aparte | `apps/api/src/modules/flito-sync/flito-sync-interruptores-lectura.routes.ts` (`GET /interruptores`) |
| PUT nuevo que reutiliza la función de la 0217 sin sembrar nada | HU #13628, `PUT /flit1/parametros-lectura` (mig. 0241): misma guarda, entrada en el catálogo con el texto de la 0217 tal cual |
| UI | `apps/web/src/components/flito/tramites/InterruptorSincronizacion.tsx` + `SincronizacionTramites.tsx` |

## Decisiones

### 1. Modelo: tabla propia de una fila, no un valor más en `flito_sync_interruptor`

Se crea `flito_adquirido_detector_interruptor`. Extender la de sync parece más barato, pero no lo es:

- `fuente` es `varchar(10)` y `'detector_runt'` mide 13: habría que hacer `ALTER COLUMN` además de `DROP/ADD` del CHECK.
- La regla RN-02 de sync dice que **sin fila, la fuente está encendida**. Aquí tiene que ser al revés (**sin fila = apagado**). Meter las dos reglas en una tabla obliga a `fuenteHabilitada` / `aInterruptor` a ramificar por fuente, y un olvido abre el detector.
- `FuenteSincronizacion` (`'flit1' | 'flit2'`) recorre el contrato de sync: `InterruptoresSincronizacion`, el maestro de FLIT 2, `FuenteApagadaError`. El detector no es una fuente de sincronización.

```ts
// apps/api/src/db/schema/soat.ts — junto a flitoSoatVerificacionCorridas (el estado del mismo cron)
export const flitoAdquiridoDetectorInterruptor = pgTable('flito_adquirido_detector_interruptor', {
  id: smallint('id').primaryKey().default(1),
  encendido: boolean('encendido').notNull().default(false),
  horaCorrida: time('hora_corrida').notNull().default('00:10'),        // hora de arranque, Bogotá
  updatedAt: timestamp('updated_at', { withTimezone: true }),          // null = nadie lo ha cambiado
  updatedBy: integer('updated_by').references(() => users.id),
}, (t) => ({
  unaFila: check('ck_flito_adquirido_detector_interruptor_una_fila', sql`${t.id} = 1`),
  horaRango: check('ck_flito_adquirido_detector_interruptor_hora',
    sql`${t.horaCorrida} BETWEEN '00:00' AND '19:00'`),
}));
```

Reglas, que van en la cabecera del servicio (`flito-adquirido-detector.interruptor.service.ts`):

- **RN-I1:** sin fila = apagado, con un `warn` sin PII. Va al revés que sync, y a propósito. Un error de base se propaga: quien falla cerrado es el cron.
- **RN-I2:** sin caché. El valor se lee por PK en cada latido, como sync RN-03.
- **RN-I3:** cada PUT lee el valor anterior con `FOR UPDATE` y hace upsert en la misma transacción. Guardar el mismo valor también escribe y también se audita (calco de sync RN-05).
- **RN-I4:** la **hora de arranque es parametrizable** (requisito del humano). Vive en la misma fila (`hora_corrida`), sembrada a las 00:10, igual que antes, y acotada a **00:00–19:00**. El tope sale de sumar la ventana de arranque de 60 min, los 3 reintentos horarios y el latido de 5 min: el último reintento tiene que caer antes de la medianoche de Bogotá, con margen, para que el día de la corrida y `corteDelDia` no la crucen. Se lee junto con `encendido` (`leerConfiguracionDetector()`), con la misma regla: fila ausente = apagado y hora sembrada.

### 2. Contrato HTTP

Las rutas viven en `flito-sync`, bajo `/api/flito/sync`, porque el panel que las consume es «Sincronización». El código de dominio vive en `flito-adquirido-detector`.

| Método y ruta | Guarda | Body (Zod) | Respuestas |
|---|---|---|---|
| `GET /api/flito/sync/detector-adquirido` | `authMiddleware` + `configurarOVerEstado`: pasa con `tramites.sincronizacion.configurar` **o** con `sync.sync.ver_estado`. Es el «cualquiera de» que ya usaba `GET /flit1/estado-lectura`; quien solo tiene `ver_estado` lo ve en solo lectura | — | 200 `EstadoDetectorAdquirido` · 401 · 403 |
| `PUT /api/flito/sync/detector-adquirido/interruptor` | `authMiddleware` + `exigirFuncion('tramites.sincronizacion.configurar')` | `z.object({ encendido: z.boolean(...) }).strict()` (mensajes con `mensajesDeTipo`, igual que `interruptorSchema`) | 200 `EstadoDetectorAdquirido` · 400 `datos_invalidos` (con `faltantes`, sin repetir lo recibido) · 401 · 403 |
| `PUT /api/flito/sync/detector-adquirido/hora` | igual que el anterior | `z.object({ hora }).strict()`: `HH:MM` de 24 h (`^([01]\d|2[0-3]):[0-5]\d$`) en el rango `HORA_DETECTOR_ADQUIRIDO` (00:00–19:00) | 200 `EstadoDetectorAdquirido` · 400 `datos_invalidos` · 401 · 403 |

Los dos PUT están en el catálogo de permisos (`catalogo-operaciones.ts`), en `inventario.generado.ts` y en el fixture de rutas reconducidas, con los textos de la 0217 tal cual (precedente 0241). El GET va en `flito-sync-interruptores-lectura.routes.ts`, fuera de la lista del inventario de guardas, como `GET /interruptores`.

**Roles.** En este repo «solo admin» no se escribe con `requireRole`: ningún módulo `flito-*` lo usa, todos guardan con `exigirFuncion`. La función `tramites.sincronizacion.configurar` se siembra **solo para `admin`** (0217, Paso 4; `inventario.generado.ts` registra `roles: ["admin"]`). La reutilizamos sin sembrar nada, igual que hizo la 0241. `operaciones` no aparece en ningún lado.

**Auditoría.** Cada PUT llama `audit(req, { action: 'update', resource: 'flito_adquirido_detector_interruptor', resourceId: 'detector', detail })`, también cuando el valor no cambia. Los detalles son:

- interruptor: `Detector nocturno de adquirido: apagado → encendido`;
- hora: `Hora del detector nocturno de adquirido: 00:10 → 06:00`.

Si el valor no cambió, llevan `(sin cambio)`. No llevan PII. El GET no se audita: es una lectura sin datos del titular, así que tampoco va a `pii_access_log`.

**DTOs** (`packages/shared-types/src/flito-adquirido.ts`). Son planos: los tres endpoints devuelven el mismo `EstadoDetectorAdquirido`.

```ts
export interface InterruptorDetectorAdquirido {
  encendido: boolean;
  hora: string;                    // 'HH:MM', Bogotá (00:00–19:00; sembrada 00:10)
  actualizadoEn: string | null;    // ISO del último cambio (interruptor u hora)
  actualizadoPor: string | null;   // nombre visible, no el correo
}
export interface UltimaCorridaDetectorAdquirido {
  dia: string;                     // YYYY-MM-DD, Bogotá
  estado: 'en_curso' | 'completa' | 'parcial';  // el del último intento
  verificados: number;             // sum(verificados) del día
  sinVerificar: number;            // fallidos del último intento
  proximoIntentoEn: string | null; // ISO si hay reintento programado
}
export interface EstadoDetectorAdquirido extends InterruptorDetectorAdquirido {
  ultimaCorrida: UltimaCorridaDetectorAdquirido | null; // null = nunca corrió en este ambiente
}
export const HORA_DETECTOR_ADQUIRIDO = { min: '00:00', max: '19:00' } as const;
```

`ultimaCorrida` sale de `flito_soat_verificacion_corridas` (0177): `max(dia)::text` y, para ese día, **la misma** `leerEstadoDelDia(dia)` del cron (`flito-adquirido-detector.estado.ts`). Así la UI y el cron no pueden dar cifras distintas. Son solo conteos: la tabla no guarda ningún identificador de vehículo.

### 3. Cron: siempre programado, y lee el interruptor y la hora en cada latido

En `flito-adquirido-detector.cron.ts` (cabecera: RN-D6 y RN-D7):

- `startAdquiridoDetectorCron()` deja de mirar `env`. Siempre programa el latido y escribe en el log `detector de adquirido programado; el interruptor del sistema decide en cada disparo`.
- En cada `latidoVigenciaSoat`, **antes** del estado del día, se llama `leerConfiguracionDetector()` → `{ encendido, hora }`. La hora hace falta para decidir la ventana, por eso se lee en cada latido y no solo en los disparos; es una lectura por PK.
  - **Error de BD al leer** → falla cerrado: `log.error({ host, dia, err: nombreDeError(e) }, ...)` y `{ accion: 'esperar', motivo: 'interruptor_ilegible' }`. El siguiente latido vuelve a intentarlo solo.
  - `decidirCorrida(estado, reloj, hora)` sigue siendo **pura** y recibe la hora como parámetro (por defecto, la sembrada).
  - **Apagado** → solo cuando tocaba correr: `{ accion: 'esperar', motivo: 'interruptor_apagado' }`. No pide el candado, no escribe en `corridas` y no consulta el RUNT. Lo registra con `log.info` **una vez por (día, intento) y por proceso**; la variable en memoria solo silencia el log, la idempotencia sigue en la base.
  - `MotivoEspera` suma `'interruptor_apagado' | 'interruptor_ilegible'`.
- **Ventana de arranque:** `[H:M, H:M + 60 min)` desde la hora configurada (con la siembra, 00:10–01:09). Es estricta, como en el AC2. Una ventana de duración fija, y no «hasta el final de la hora en punto», evita que una hora con minuto ≥ 55 quede con una ventana más corta que el latido.
- **Reintentos:** cuentan desde el arranque del intento (CF-06). Con la hora en 06:00 caen a las 07:00, 08:00 y 09:00.
- Consecuencias que van en la cabecera:
  - **Apagar a mitad de una corrida no la interrumpe**, por la misma razón del AC3 de `stopAdquiridoDetectorCron`. El reintento siguiente ya ve el interruptor apagado.
  - **Encender no lanza una corrida en ese momento.** La próxima es la de la hora configurada, o el reintento del día si está vencido.
  - **Cambiar la hora** aplica desde el siguiente latido. Si hoy ya hubo corrida, cerrada o con reintento, no se repite.
  - **Decisión 2 (aceptada por el hilo):** si hoy no hubo corrida y la nueva hora ya pasó, corre **solo si el reloj sigue dentro de la ventana de una hora** de la nueva hora (arranque tardío acotado); si ya salió de la ventana, la primera corrida es mañana a la nueva hora. Un arranque tardío sin tope convertiría un cambio de hora, un encendido o un reinicio a media mañana en una verificación masiva fuera de lo programado.

### 4. Migración

`apps/api/src/db/migrations/0332_flito_adquirido_detector_interruptor.sql`. El número **0332** se fijó al integrar develop (0329, 0330 y 0331 son de la Épica #14713): se usa el siguiente `NNNN` libre al integrar. Es calco de la 0217, Pasos 1, 2 y resumen:

- Sin `BEGIN`/`COMMIT`; el `DO` lleva dollar-quoting etiquetado (`$resumen0332$`).
- `CREATE TABLE IF NOT EXISTS ...` con `encendido boolean NOT NULL DEFAULT false`, `hora_corrida time NOT NULL DEFAULT '00:10'`, `CONSTRAINT ck_flito_adquirido_detector_interruptor_una_fila CHECK (id = 1)` y `CONSTRAINT ck_flito_adquirido_detector_interruptor_hora CHECK (hora_corrida BETWEEN '00:00' AND '19:00')`, más `COMMENT ON TABLE`.
- `INSERT INTO flito_adquirido_detector_interruptor (id, encendido, hora_corrida) VALUES (1, false, '00:10') ON CONFLICT (id) DO NOTHING`. La segunda pasada no pisa lo que un admin cambió entre una pasada y otra.
- **No siembra funciones ni reparto**, porque reutiliza los de la 0217.
- El resumen hace `RAISE EXCEPTION` si `count(*) <> 1` y un `NOTICE` con el valor y la hora actuales.
- El test ata el rango del CHECK a `HORA_DETECTOR_ADQUIRIDO` de shared-types: la base y la ruta no pueden divergir.
- P6: se aplica dos veces sobre la BD local ya migrada.

### 5. Retiro de `ADQUIRIDO_DETECTOR_CRON_ENABLED`

| Archivo | Cambio |
|---|---|
| `apps/api/src/config/env.ts:~318-323` | Borrar la clave y su comentario |
| `apps/api/.env.example:~360-367` | Borrar la variable y su bloque de comentario. Si vale la pena, dejar una línea: «el detector de adquirido se enciende en Trámites › Sincronización» |
| `apps/api/src/server.ts:138-141` | Solo el comentario: «se programa siempre; corre si el interruptor del sistema está encendido» |
| `flito-adquirido-detector.cron.ts` | Cabecera: RN-D6 pasa a describir el interruptor. Quitar el `import { env }` si ya no se usa |
| `apps/api/__tests__/services/flito-adquirido-detector.cron.test.ts:~695-745` | Cambiar los 3 casos de env por los del interruptor (ver el bloque de backend) |
| `contracts/openapi/flito-api.v1.yaml` | Lo regenera el impl con `npm run contrato:generar` (rutas nuevas). Hoy el yaml no menciona la variable |
| ADR-0055 | El ADR no nombraba la variable. Se añade una adenda corta con el cambio de mecanismo |
| **Fuera del repo** | `flit-gitops` (`services/flito-{dev,qa}/configmaps.yaml`) y el `.env` del VPS de PDN: si tienen la variable, se quita en un commit aparte en `flit-gitops`. Dejarla no rompe nada, porque nadie la lee, pero deja dos fuentes aparentes |

## Archivos por bloque (en serie; backend y frontend no comparten archivos)

### Bloque A — contract-first (un solo agente: `backend-agent`)

| Acción | Archivo |
|---|---|
| crear | `apps/api/src/db/migrations/0332_flito_adquirido_detector_interruptor.sql` |
| modificar | `apps/api/src/db/schema/soat.ts` (tabla nueva junto a `flitoSoatVerificacionCorridas`; el barril `schema.ts` ya re-exporta `soat.ts`, comprobarlo) |
| modificar | `packages/shared-types/src/flito-adquirido.ts` (los 3 tipos; `index.ts` ya lo exporta) |
| modificar | `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` (PUT con guarda + Zod → 501 provisional) |
| modificar | `apps/api/src/modules/flito-sync/flito-sync-interruptores-lectura.routes.ts` (GET con guarda → 501 provisional) |
| modificar | `apps/api/src/modules/permisos/catalogo-operaciones.ts` (`op(\`${SYI} PUT /detector-adquirido/interruptor\`, 'tramites.sincronizacion.configurar', <textos de la 0217 tal cual>)`) |
| modificar | `apps/api/src/modules/permisos/inventario.generado.ts` y `apps/api/__tests__/fixtures/permisos-rutas-reconducidas.ts`: una fila en cada uno, **replicando cada aparición de `PUT /flit1/parametros-lectura`** (precedente 0241) |
| crear | `apps/api/__tests__/db/migracion-0332.test.ts` (calco reducido de `migracion-0217.test.ts`: tabla, siembra apagada, idempotencia, sin reparto nuevo) |
| regenerar | `contracts/openapi/flito-api.v1.yaml` |

### Bloque B — backend (`backend-agent`)

| Acción | Archivo |
|---|---|
| crear | `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.interruptor.service.ts`: `detectorEncendido()`, `leerEstadoDetector()`, `guardarInterruptorDetector(encendido, userId)` → `{ anterior, actual }`, `detalleAuditoriaDetector()`. Cabecera con RN-I1 a RN-I3 |
| modificar | `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` (el PUT pasa de stub a real, con `audit()`) |
| modificar | `apps/api/src/modules/flito-sync/flito-sync-interruptores-lectura.routes.ts` (el GET pasa a real) |
| modificar | `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.ts` (§3; hoy tiene 597 líneas, holgura suficiente bajo las 800) |
| modificar | `apps/api/src/config/env.ts`, `apps/api/.env.example`, `apps/api/src/server.ts` (§5) |
| modificar | `apps/api/__tests__/services/flito-adquirido-detector.cron.test.ts`: `start` siempre programa; `apagado` → `interruptor_apagado` sin `withLock` ni recorrido, y una sola línea de log en dos latidos seguidos; `error` → `interruptor_ilegible` sin correr; `encendido` → corre como hoy (mock de `detectorEncendido` en `true` por defecto en el resto de la suite) |
| crear | `apps/api/__tests__/services/flito-adquirido-detector.interruptor.test.ts`: sin fila = apagado + warn; el upsert devuelve el anterior; el detalle de auditoría (incluido «sin cambio»); agregado de la última corrida (varios intentos, día parcial, sin corridas → null) |
| crear | `apps/api/__tests__/routes/` o donde viva el test de `flito-sync-interruptores.routes` (seguir al vecino): 401, 403 sin la función, 400 con `strict` y tipo, 200 + `audit` llamado también con el mismo valor, GET 200 con la forma del DTO |
| regenerar | `contracts/openapi/flito-api.v1.yaml` si cambian los esquemas de respuesta |

Comandos P1: `npm test -w apps/api -- <los 3–4 archivos de arriba> __tests__/db/migracion-0332.test.ts`, más `build:api` con `NODE_OPTIONS=--max-old-space-size=8192` y `npm run build -w packages/shared-types`.

### Bloque C — frontend (`frontend-agent`)

| Acción | Archivo |
|---|---|
| crear | `apps/web/src/components/flito/tramites/DetectorAdquirido.tsx`: hook `useDetectorAdquirido` (GET y PUT vía `api` de `src/lib/api.ts`), `FlitSwitch`, quién y cuándo, y la línea de última corrida (fecha · verificados · pendientes · «Parcial»). Cuatro estados: cargando, error con **Reintentar**, vacío («Aún no ha corrido en este ambiente») y lleno |
| modificar | `apps/web/src/components/flito/tramites/SincronizacionTramites.tsx`: monta el grupo **solo con `FUNCION_CONFIGURAR`** (el GET exige esa función), debajo de los dos grupos gemelos o como tercer grupo con breakpoints. Agrega «Detector RUNT: Encendido/Apagado» al resumen de la cabecera del acordeón |
| modificar | `apps/web/src/content/ayuda/flito_tramites.md` (`flit-ayuda-flito`). Si el pipeline regenera `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts`, ese regenerado es de este bloque y el backend no lo toca |
| crear | `apps/web/e2e/tests/flito-tramites-detector-adquirido.spec.ts` |

## Notas operativas

- **Backend:**
  - `detectorEncendido()` propaga el error, no lo traga. Quien falla cerrado es el cron, no el servicio, igual que el RN-02 de sync.
  - La lectura de la última corrida no pasa por `leerEstadoDelDia(dia)`, porque esa función necesita el día. Es una consulta propia que replica la semántica de agregación.
  - Los logs no llevan placas ni ids de vehículo.
- **Frontend:**
  - El PUT devuelve solo el interruptor. La última corrida no cambia al pulsarlo.
  - La dirección de la confirmación es decisión de UX (`ux-agent` slim, extensión de pantalla). Sync pide confirmar al **apagar**; aquí lo riesgoso es **encender**, porque desata las consultas al RUNT.
  - Los toasts nunca muestran el texto crudo del API.
  - `aria-label` en el switch.
- **Despliegue:**
  - Al desplegar, el detector queda **apagado en todos los ambientes**, también donde hoy corría con la variable en `1`.
  - Un admin tiene que encenderlo desde la UI en cada ambiente en el que deba correr.

## Pendiente humano

1. **Permiso compartido.** Reutilizar `tramites.sincronizacion.configurar` cumple «solo admin» con el reparto actual. Pero si un día se concede `accion.tramites.configurar_sincronizacion` a otro rol, ese rol también podrá encender el detector. La alternativa es una operación propia: toca el árbol de permisos (`acciones-gestion.ts`), el catálogo, el reparto en la migración y los tests de paridad, y ya no sería slim. **Recomendado:** reutilizar.
2. **Texto de la función.** Su descripción en la base («... la entrada de trámites desde FLIT 1 y desde FLIT 2.») no menciona el detector. Cambiarla exige un `UPDATE` en la migración y cambiar el catálogo en el mismo PR, y puede romper el test de paridad de la 0217. **Recomendado:** dejarla como está y que lo explique la ficha de ayuda.
3. **Variable en otros ambientes.** Confirmar si DEV, QA o PDN tienen hoy la variable en `1`, para encender el interruptor después del despliegue y retirarla de `flit-gitops` o del `.env` de PDN.
