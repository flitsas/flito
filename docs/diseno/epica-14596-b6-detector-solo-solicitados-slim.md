# Diseño slim — El detector revisa solo lo solicitado y la vigencia vuelve a ser un proceso aparte (Épica #14596, bloque 6)

- **Modo:** slim con una alternativa, porque aparece un riesgo real: una migración aditiva (corridas e interruptor propios de la vigencia), aprobada por el humano.
- **Habla con:** los módulos FLITO `flito-soat` (censo, recorrido, cron de vigencia restaurado, su interruptor y su estado), `flito-adquirido-detector` (censo, estado del panel, reintento manual) y `flito-sync` (rutas del interruptor de la vigencia y la tarjeta Sincronización en web). No toca ningún módulo legacy (`soat`, `tramites`).
- **Marco:** ADR-0055 (Aceptado) con sus adendas de los bloques 3 y 5, más ADR-0013 (Propuesto, Feature #12075). Este bloque añade la **adenda del bloque 6** a ADR-0055 (Propuesta) y una nota en ADR-0013 que dice que su proceso vuelve a correr aparte.

## Decisiones del humano (sesión de evidencias en DEV, 2026-12-03)

1. «Esas columnas son importantes, por lo que lo mejor es respetar eso. Lo mejor es dejar las demás consultas como están y dejar el comportamiento para el cron nuevo».
2. Elegida la opción «Como antes, aparte»:
   - La verificación de vigencia RUNT de los SOAT con factura vuelve a su propio proceso diario, como antes de la Épica, sin depender del interruptor del detector.
   - **No se tocan** las pantallas, el filtro «Vigencia», las 4 columnas RUNT del Excel ni la Torre.
3. El detector (interruptor «Detector RUNT») solo revisa los SOAT solicitados sin marca y los derechos aprobados, y su panel solo cuenta eso.
4. Nunca mostrar una hora pasada como futura en el aviso del próximo intento.
5. **Segunda ronda, mismo día:**
   - La vigencia se activa con un **interruptor en la UI** y una **hora de corrida**, igual que el detector, en un grupo propio de la tarjeta Sincronización de Trámites. **No** con la variable `SOAT_VIGENCIA_CRON_ENABLED`.
   - Solo lo cambia un admin (`tramites.sincronizacion.configurar`); el permiso de solo lectura ve el estado.
   - Arranca **apagado** en cada ambiente. Encenderlo pide confirmar las consultas reales al RUNT; apagarlo no.
   - Hora por defecto: 00:10.
   - El grupo muestra la última corrida: verificados y sin respuesta.
   - No lleva reintento manual.
6. **Migración 0334 aprobada:** la tabla de corridas de la vigencia y lo que necesite su interruptor, en un solo archivo.
7. La hora del detector en DEV se queda en **08:40**.
8. **Tercera ronda, mismo día:** los dos interruptores salen de Trámites y pasan a una página nueva de Administración, «Procesos automáticos». En Trámites no queda nada del detector. Todo va en un solo PR (D7).

**UX: `slim`, en paralelo.** Lo lleva el `ux-agent` para el grupo nuevo de la vigencia. Este diseño define el contrato, las rutas y el almacenamiento; la UI la fija la spec de UX y el humano aprueba la maqueta antes del bloque F. Los textos del detector (D5) sí quedan fijados aquí.

## Cómo era antes de la Épica (verificado en git)

`git show 6c6c079c^`, que es el commit anterior a «detector RUNT de adquirido para SOAT y derechos»:

- **Cron:** `apps/api/src/modules/flito-soat/flito-soat-vigencia.cron.ts` (597 líneas, HU #12095 y #12096). En la Épica se renombró a `flito-adquirido-detector.cron.ts`.
  - Arrancaba a las **00:10 de Bogotá**, con una ventana de arranque de una hora, 3 reintentos horarios y un latido de 5 min.
  - Usaba el candado `flito-soat-vigencia`.
  - Se encendía por variable de entorno: `SOAT_VIGENCIA_CRON_ENABLED=1` explícito; si no, el log decía que estaba deshabilitado (RN-D6). La variable estaba en `env.ts` y `.env.example` con `0`. **No vuelve** (decisión 5): se reemplaza por un interruptor persistido (D6).
  - Se arrancaba en `server.ts` con `startSoatVigenciaCron()` / `stopSoatVigenciaCron()`.
- **Censo:** `EXISTS_COMPROBANTE_SOAT` + `verificada_en` anterior al corte + una fila por vehículo (la subconsulta `DISTINCT ON`, Épica #14707).
- **Escritura:** `estado_vigencia`, `verificada_en`, `vence_el` y `poliza_runt`; motor y serie en `vehicles` (HU #12401); `audit_logs` por cambio y uno por corrida. **No escribía `adquirido_*`.**
- **Estado del día:** en `flito_soat_verificacion_corridas` (migración 0177), que desde la Épica es la tabla del detector. El bloque 5 le añadió `manual`, `adquiridos`, `latido_en` y `fallo_interno` (migración 0333), y el panel la lee con `max(dia)`.

## D1. Dos censos disjuntos, un solo recorrido

En `apps/api/src/modules/flito-soat/flito-soat-vigencia.service.ts`:

```ts
// Detector (bloque 6). Mantiene el nombre `condicionCenso` para no mover a sus lectores.
condicionCenso(corte)         = and(eq(estado,'solicitado'), isNull(adquiridoEn), not(EXISTS_COMPROBANTE_SOAT),
                                    verificadaAntesDelCorte(corte), UNA_FILA_POR_VEHICULO)
// Vigencia (como antes de la Épica)
condicionCensoVigencia(corte) = and(EXISTS_COMPROBANTE_SOAT, verificadaAntesDelCorte(corte), UNA_FILA_POR_VEHICULO)
```

- **Son disjuntos por construcción** (`NOT EXISTS` frente a `EXISTS`). Ningún SOAT se consulta dos veces el mismo día.
  - Si a un SOAT le cargan la factura después de que el detector lo verificara, su `verificada_en` ya es de hoy y la vigencia no lo repite hasta mañana.
  - El `NOT EXISTS` hace falta: un SOAT puede seguir `solicitado` con la factura cargada mientras espera la revisión OCR. Ese SOAT es de la vigencia, no del detector.
- **Comparten predicados.** La exclusión `verificada_en IS NULL OR verificada_en < corte` y la subconsulta `DISTINCT ON` se extraen a dos constantes o helpers del mismo archivo. No se copian.
- **Censo según el proceso.** `vehiculosAVerificar` y `leerCensoVigencia` reciben qué censo usar: un parámetro `censo: 'detector' | 'vigencia'`, con `'detector'` por defecto para no tocar al llamador actual.
- **Marca de adquirido.** `recorrerVigenciaSoat` gana la opción `marcarAdquirido` (`true` por defecto, el comportamiento del detector de hoy). La vigencia pasa `false` y **no escribe `adquirido_*`**, como antes de la Épica.
  - Si la escribiera, un `solicitado` con la factura en revisión OCR quedaría marcado como «Adquirido · falta comprobante» teniendo el comprobante cargado.
  - Con `false`, la escritura de `escribirDesenlace` queda en `payloadDeDesenlace` solo, y `adquiridos` es 0.
- `EXISTS_COMPROBANTE_SOAT` y la proyección de la cola (`tieneVigencia`) **no cambian**: la cola sigue mostrando la vigencia de las filas con comprobante, que es justo el universo de la vigencia restaurada.
- **Cifra esperada en DEV:** unos 94 SOAT solicitados más los derechos en el panel del detector. Los alrededor de 2.300 SOAT con comprobante pasan al proceso de vigencia y salen del panel.

## D2. El proceso de vigencia, restaurado aparte

### Alternativas para el estado del día (con migración en los dos casos)

| | A. Tabla propia `flito_soat_vigencia_corridas` (**recomendada**) | B. Columna `proceso` en `flito_soat_verificacion_corridas` |
|---|---|---|
| Qué es | La forma de la tabla de 0177, sin las columnas del bloque 5 | `proceso varchar NOT NULL DEFAULT 'detector'` + CHECK; la única `(dia, intento)` pasa a ser `(proceso, dia, intento)` |
| Pros | El detector, su panel y el reintento manual no cambian ni una consulta. El cron restaurado solo cambia la tabla que importa | Una sola tabla de corridas |
| Contras | Dos tablas parecidas | Hay que filtrar por `proceso` en todos los lectores y escritores del bloque 5: `leerEstadoDelDia`, `leerFilasDelDia`, el `max(dia)` del panel, el avance, el latido y el reintento manual. Un filtro olvidado mezcla los conteos en el panel, que es justo lo que el humano pidió evitar. Además cambia un índice único sobre filas vivas y las filas anteriores a la Épica quedan mal etiquetadas |
| Esfuerzo / riesgo | S / bajo | M / medio |

**Decisión: A.** Mantener `flito_soat_verificacion_corridas` como tabla del detector (ya lo es) y devolverle a la vigencia una tabla propia con la forma que tenía.

Las filas anteriores a la Épica que quedaron en la tabla del detector **no se mueven**: solo influyen si `max(dia)` es de esa época, y eso solo pasa si el detector nunca corrió.

### Migración `0334_flito_soat_vigencia_corridas.sql` (corridas + interruptor, D6)

El número es provisional: al integrar se toma el siguiente `NNNN` libre. Es aditiva e idempotente; se aplica dos veces en local (P6).

```sql
-- Épica #14596, bloque 6: la verificación diaria de vigencia de los SOAT con comprobante vuelve a ser un proceso aparte del detector, con sus propias corridas.
CREATE TABLE IF NOT EXISTS flito_soat_vigencia_corridas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dia         date NOT NULL,                          -- día en Bogotá
  intento     smallint NOT NULL,                      -- 1 = inicial; 2..4 = reintentos horarios
  iniciada_en timestamptz NOT NULL DEFAULT now(),
  cerrada_en  timestamptz,
  estado      varchar(10) NOT NULL DEFAULT 'en_curso',
  total       integer NOT NULL DEFAULT 0,
  verificados integer NOT NULL DEFAULT 0,
  cambiaron   integer NOT NULL DEFAULT 0,
  fallidos    integer NOT NULL DEFAULT 0,
  motivos     jsonb NOT NULL DEFAULT '{}'::jsonb,     -- conteos por motivo, vocabulario cerrado; sin identificadores
  CONSTRAINT flito_soat_vigencia_corrida_estado_chk CHECK (estado IN ('en_curso', 'completa', 'parcial'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_soat_vigencia_corrida_dia_intento
  ON flito_soat_vigencia_corridas (dia, intento);

-- Interruptor y hora de la vigencia: el mismo patrón que la 0332 (una fila, sembrada apagada a las 00:10; fila ausente = apagado).
CREATE TABLE IF NOT EXISTS flito_soat_vigencia_interruptor (
  id            smallint PRIMARY KEY DEFAULT 1,
  encendido     boolean NOT NULL DEFAULT false,
  hora_corrida  time NOT NULL DEFAULT '00:10',
  updated_at    timestamptz NULL,
  updated_by    integer NULL REFERENCES users(id),
  CONSTRAINT ck_flito_soat_vigencia_interruptor_una_fila CHECK (id = 1),
  CONSTRAINT ck_flito_soat_vigencia_interruptor_hora CHECK (hora_corrida BETWEEN '00:00' AND '19:00')
);
COMMENT ON TABLE flito_soat_vigencia_interruptor IS
  'Épica #14596 (bloque 6): interruptor y hora de la verificación diaria de vigencia RUNT de los SOAT con comprobante, propio de cada ambiente. Una fila, sembrada apagada a las 00:10; fila ausente = apagado.';
INSERT INTO flito_soat_vigencia_interruptor (id, encendido, hora_corrida) VALUES (1, false, '00:10')
ON CONFLICT (id) DO NOTHING;
-- + bloque DO $resumen0334$ … como el de la 0332 (exactamente una fila; RAISE NOTICE con encendido y hora).
```

- **Sin siembra de permisos:** las rutas nuevas reutilizan funciones que ya existen (D6).

- **Drizzle:** `flitoSoatVigenciaCorridas` y `flitoSoatVigenciaInterruptor` en `apps/api/src/db/schema/soat.ts`. La primera va junto a `flitoSoatVerificacionCorridas`; la segunda replica la declaración de `flito_adquirido_detector_interruptor` (búscala donde está declarada y cópiale la forma). Los CHECK y el índice se declaran también en Drizzle (la lección de 0157). El barril `schema.ts` ya hace `export * from './schema/soat.js'`.
- **Sin PII:** solo conteos, igual que la tabla de 0177. No va a `pii_access_log`.
- **Retención:** la misma que la tabla del detector, es decir, ninguna declarada. Son conteos diarios, sin datos del titular.

### Cron restaurado: `apps/api/src/modules/flito-soat/flito-soat-vigencia.cron.ts`

Se parte de `git show 6c6c079c^:apps/api/src/modules/flito-soat/flito-soat-vigencia.cron.ts` con el **menor cambio** posible:

1. **Tabla:** `flitoSoatVigenciaCorridas` en vez de `flitoSoatVerificacionCorridas`. Las columnas son las mismas.
2. **Recorrido:** `recorrerVigenciaSoat({ dia, intento }, { vehiculos: await leerCensoVigencia(dia, 'vigencia'), marcarAdquirido: false, debeSeguir })`. `debeSeguir` relee el interruptor de la **vigencia**: si lo apagan a mitad, termina el lote en curso y se detiene, igual que el detector desde el bloque 5. Sin avance en vivo, sin latido y sin reintento manual: eso es del detector.
3. **Encendido:** el cron **se programa siempre** y en cada latido lee su interruptor y su hora, con `leerConfiguracionVigencia()` (D6). Es el mismo patrón que `latidoVigenciaSoat` del detector desde la 0332:
   - si no puede leerlos, falla cerrado y no corre;
   - si está apagado, no pide el candado y lo deja en el log una vez por `(día, intento)`.
   `SOAT_VIGENCIA_CRON_ENABLED` **no** se reintroduce y el RN-D6 del archivo restaurado se reescribe. No lee el interruptor ni la hora del **detector**.
4. **Candado:** el **mismo** que el detector (D3). Se importa `NOMBRE_LOCK` del cron del detector, o se mueve a una constante compartida en `flito-soat-vigencia.service.ts`. No se copia el literal.
5. **Funciones puras:** donde el detector ya exporta una con el mismo comportamiento (`ahoraEnBogota`, `decidirCorrida(estado, reloj, config.hora)`, que ya recibe la hora desde el bloque 3), el cron restaurado **la importa** en vez de duplicarla. Lo que está atado a la tabla (`leerEstadoDelDia`, `guardarEstadoDelDia`, el intento) se queda en el archivo restaurado.
6. **Logger:** `loggerFor('flito-soat-vigencia-cron')`. El detector hoy usa ese mismo nombre: hay que cambiar el del detector a `'flito-adquirido-detector-cron'` para que los logs de los dos procesos se distingan.
7. **`server.ts`:** volver a poner `startSoatVigenciaCron()` y `stopSoatVigenciaCron()` junto a los del detector.

## D3. Candado y breaker compartidos: los dos procesos no consultan el RUNT a la vez

- **El breaker `runt-vehicle` es de proceso y lo comparten** el alta del canal, impuestos, la preconsulta y el pre-vuelo (AC6). Dos recorridos en paralelo doblan la concurrencia contra la pasarela y abren el breaker también para los usuarios. Por eso **los dos procesos usan el mismo candado** (`flito-soat-vigencia`, el nombre de siempre) y se ejecutan en serie.
- **Cuando el otro proceso tiene el candado**, `withLock` devuelve `null` y el latido no escribe nada. El siguiente latido (5 min) vuelve a decidir.
  - Los reintentos no tienen ventana, así que solo se retrasan.
  - La corrida inicial sí tiene ventana de una hora. En DEV no hay choque: el detector está a las 08:40 y la vigencia sale sembrada a las 00:10. Si alguien pone los dos a la misma hora, el segundo arranca cuando el primero suelta el candado; con 40 min de presupuesto por corrida (`PRESUPUESTO_CORRIDA_MS`), lo hace a más tardar 45 min después, dentro de su ventana.
  - **Riesgo residual:** con las dos horas iguales, un reintento manual del detector encadenado a otra corrida podría agotar la ventana de la vigencia. En ese caso la vigencia del día se pierde y vuelve al día siguiente. Se acepta y no se bloquea que las horas coincidan.
- **Cada recorrido sigue consultando el breaker antes de cada tanda** y se detiene si está abierto (AC6). Eso no cambia.
- **Reintento manual del detector con el candado ocupado por la vigencia.** Hoy responde 409 `ya_en_ejecucion` y la web dice «Ya hay una corrida en ejecución; el panel muestra su avance.», lo que sería falso porque el panel no muestra la vigencia.
  - Se añade el código **`runt_ocupado`** al final de `CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE` (`packages/shared-types/src/flito-adquirido.ts`). Solo lo produce el POST: `motivoReintentoNoDisponible` no lo emite.
  - `flito-adquirido-detector.reintento.service.ts` lo devuelve cuando `acquireLock` falla y el día del detector **no** tiene un intento en ejecución (según `consolidarCorrida`). Si lo tiene, sigue siendo `ya_en_ejecucion`.
  - El copy de la web va en D5.
  - `motivoReintentoNoDisponible` no ve el candado, así que el botón puede estar habilitado y responder este 409. Se acepta: la ventana de choque es corta.

## D4. Próximo intento vencido: el cron lo lanza; el panel nunca muestra una hora pasada

**El cron del detector no cambia.**

- Apagado, el latido no escribe nada, así que `proximoIntentoEn` (que se deriva de `iniciada_en + 1 h`) se queda en la hora vencida.
- Al encender, el siguiente latido (5 min o menos) ve `en_curso` con `reloj.ms >= vence` y lanza el reintento del mismo día, con el mismo corte y el mismo tope. Los pendientes se reintentan hoy y no mañana.
- Si ya cambió el día, el estado de hoy es `null` y solo cuenta la ventana de arranque.

**API, `flito-adquirido-detector.estado.ts`:**

```ts
proximoIntentoEn: encendido && estado.dia === ahoraEnBogota(ahora).dia ? estado.proximoIntentoEn : null,
```

- La última corrida es la de `max(dia)`. Si es de un día anterior, el cron nunca va a lanzar su reintento (otro caso de H5).
- Si el día es hoy, la hora puede estar en el **pasado**: eso significa «vencido, lo lanza el próximo latido». Se documenta en el JSDoc de `UltimaCorridaDetectorAdquirido.proximoIntentoEn`. El tipo no cambia.

**Web, `DetectorCorrida.tsx`:** un solo helper puro, usado en los tres sitios que hoy hacen `hhmmDeIso(c.proximoIntentoEn)` (las dos ramas de `avisoDe` y la variable `proximo` del render):

| `proximoIntentoEn` | Texto |
|---|---|
| `null` | sin línea (como hoy) |
| `> Date.now()` | «Nuevo intento automático a las 10:31 a. m.» (como hoy) |
| `<= Date.now()` | **«Nuevo intento automático en los próximos minutos»** |

La comparación se hace en el render, así que con el panel abierto el texto cambia solo cuando pasa la hora.

### D4-bis. La última corrida de la vigencia anuncia el próximo intento con la misma regla

**Sí** se anuncia, con la regla de D4. El cron de la vigencia tiene la misma mecánica (reintento horario derivado de `iniciada_en + 1 h`, que se lanza vencido al encender) y por eso tiene el mismo defecto posible.

- Sin la línea, «sin respuesta: 120» no diría si FLITO lo vuelve a intentar hoy.
- API: `proximoIntentoEn` vale `null` si está apagada o si la corrida no es de hoy en Bogotá.
- Web: usa el **mismo helper** de `DetectorCorrida.tsx`, exportado; no se copia.

## D5. Copy

- **Descripción del panel** (`DetectorAdquirido.tsx:415`):
  > Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.
- **409 `runt_ocupado`**, en el mapa de `DetectorAdquirido.tsx:79`:
  > Ahora mismo hay otra consulta al RUNT en curso (la verificación diaria de vigencia de los SOAT). Inténtalo en unos minutos.
- **Ficha `apps/web/src/content/ayuda/flito_tramites.md`**, paso 1, grupo Detector RUNT:
  - Reemplazar «El detector consulta el RUNT una vez al día para verificar los SOAT y derechos que ya aparecen en el RUNT y cuyo comprobante no ha sido cargado; a esos les pone la marca **Adquirido · falta comprobante**.» por:
    > El detector revisa en el RUNT, una vez al día, los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y a los que el RUNT ya muestra como adquiridos les pone la marca **Adquirido · falta comprobante**. La verificación de vigencia de los SOAT que ya tienen su comprobante es un proceso aparte, que no depende de este interruptor ni aparece en estos conteos.
  - En la frase del aviso ámbar, después de «cuándo es el próximo intento automático», añadir:
    > (si esa hora ya pasó —por ejemplo, porque el detector estuvo apagado—, le dice que será en los próximos minutos)
  - Después de la frase de **Reintentar ahora**, añadir:
    > Si en ese momento está corriendo la verificación de vigencia de los SOAT, se lo dice y puede intentarlo en unos minutos.
- **Dr. Flit:** regenerar `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts` con `npm run ayuda:drflit -w apps/api`.
- **Ficha `flito_tramites.md`, grupo nuevo de la vigencia:** un párrafo nuevo después del Detector RUNT con lo que la spec de UX fije: qué revisa, que viene apagado, la confirmación al encender, la hora, la última corrida y la vista de solo lectura. Lo escribe F con la spec de UX aprobada.
- **Ficha `soat.md`, sí cambia.** La L59 («FLITO la comprueba sola cada madrugada») y la L87 («la verificación de vigencia la hace FLITO una vez al día») dejan de ser ciertas sin condición, porque ahora depende de un interruptor que viene apagado y de una hora configurable.
  - L59: «FLITO la comprueba sola una vez al día, si la verificación de vigencia está encendida en **Trámites › Sincronización**;» y sigue el texto.
  - L87: «la verificación de vigencia la hace FLITO una vez al día, cuando está encendida,» y sigue el texto.
- **Fichas que no cambian (verificado):**
  - `torre_explorador.md`: la L74 («los que no tienen la vigencia verificada en el RUNT») sigue siendo cierta.
  - El filtro, la celda, el detalle, el Excel y la Torre no se tocan.

## Contrato delta

> **D7 lo modifica:** las guardas pasan a `procesos_automaticos.corridas.ver|configurar`, hay una página nueva y una siembra (0335). Los paths no cambian.

```
Migración 0334 (provisional): tablas nuevas flito_soat_vigencia_corridas y flito_soat_vigencia_interruptor (aditivas; aprobadas)
GET  /api/flito/sync/vigencia-soat              (configurar o sync.sync.ver_estado)  → EstadoVigenciaSoatSync
PUT  /api/flito/sync/vigencia-soat/interruptor  (tramites.sincronizacion.configurar)  body { encendido: boolean } → EstadoVigenciaSoatSync + audit()
PUT  /api/flito/sync/vigencia-soat/hora         (tramites.sincronizacion.configurar)  body { hora: 'HH:MM' 00:00–19:00 } → EstadoVigenciaSoatSync + audit()
GET  /api/flito/sync/detector-adquirido
     ultimaCorrida.proximoIntentoEn = null si la corrida no es de hoy (Bogotá);
     si es de hoy, puede estar en el pasado (= vencido, lo lanza el siguiente latido, ≤5 min)
     ultimaCorrida.*                = solo el censo del detector (solicitados + derechos)
POST /api/flito/sync/detector-adquirido/reintento
     409 con código nuevo `runt_ocupado` (candado tomado por la verificación de vigencia)
Env: ninguna (SOAT_VIGENCIA_CRON_ENABLED NO vuelve)
```

`shared-types` (`flito-adquirido.ts`, junto a los tipos del panel del detector):

```ts
export interface UltimaCorridaVigenciaSoat {
  dia: string;                                  // yyyy-mm-dd, Bogotá
  estado: 'en_curso' | 'completa' | 'parcial';  // el mismo vocabulario de la tabla
  verificados: number;                          // suma del día
  sinRespuesta: number;                         // `fallidos` del último intento (pendientes)
  proximoIntentoEn: string | null;              // regla D4 / D4-bis
}
export interface EstadoVigenciaSoatSync extends InterruptorDetectorAdquirido {   // encendido, hora, actualizadoEn, actualizadoPor
  ultimaCorrida: UltimaCorridaVigenciaSoat | null;
}
```

- El nombre **no** es `EstadoVigenciaSoat`, porque ya existe con otro sentido (`vigente|sin_registro|no_verificado`).
- La forma del interruptor se reutiliza: se extiende `InterruptorDetectorAdquirido` sin duplicarlo. Opcionalmente se le da el alias neutro `InterruptorCorridaRunt`.
- El rango de hora es el mismo, `HORA_DETECTOR_ADQUIRIDO` (`00:00`–`19:00`), por la misma razón: ventana de una hora, tres reintentos horarios y latido de 5 min, de modo que el último reintento cae antes de la medianoche y el corte del día no se cruza. Se reutiliza la constante; no se copia.

Sin dependencia nueva y sin cambio de roles ni de permisos sembrados.

## D6. Interruptor y hora de la vigencia: réplica del patrón del detector

| Pieza | Precedente del detector (copiar la forma) | Vigencia |
|---|---|---|
| Persistencia | `flito_adquirido_detector_interruptor` (0332): una fila, `id = 1`, sembrada apagada, fila ausente = apagado | `flito_soat_vigencia_interruptor` (0334) |
| Servicio | `flito-adquirido-detector/flito-adquirido-detector.interruptor.service.ts`: `leerConfiguracionDetector`, `leerInterruptorDetector`, `guardarInterruptorDetector`, `guardarHoraDetector`, `detalleAuditoria*`, `HORA_DETECTOR_POR_DEFECTO` | **nuevo** `flito-soat/flito-soat-vigencia.interruptor.service.ts` con las mismas funciones (`…Vigencia`) |
| Estado para la UI | `flito-adquirido-detector.estado.ts` → `leerEstadoDetector` | **nuevo** `flito-soat/flito-soat-vigencia.estado.ts` → `leerEstadoVigenciaSoat(ahora)`: interruptor más la última corrida (`max(dia)` de su tabla, con el `leerEstadoDelDia` del cron restaurado) |
| GET | `flito-sync/flito-sync-interruptores-lectura.routes.ts:75`, `GET /detector-adquirido` con `configurarOVerEstado` | `GET /vigencia-soat` en el mismo archivo, con la misma guarda |
| PUT | `flito-sync/flito-sync-interruptores.routes.ts:154/188`, con `exigirFuncion('tramites.sincronizacion.configurar')`, Zod, `audit()` y respuesta del estado completo | `PUT /vigencia-soat/interruptor` y `PUT /vigencia-soat/hora` en el mismo archivo |
| Catálogo de guardas | `permisos/catalogo-operaciones.ts:468-469`, dos `op()` que reutilizan la función de la 0217 con sus textos byte a byte (sin siembra); el GET fuera de la lista | dos `op()` más, con el mismo patrón |
| Inventario | `permisos/inventario.generado.ts:332-333`, más la cuenta de la cabecera | dos filas más; en la cabecera, «+2 por la Épica #14596, bloque 6 (interruptor y hora de la vigencia, reutilizan `tramites.sincronizacion.configurar`, sin siembra)» |

**Decisión sobre el servicio:** se **replica** en un archivo propio, sin generalizar el del detector para recibir la tabla. Generalizarlo tocaría código ya probado del detector por unas 130 líneas, y cada proceso conserva su `audit()` y sus textos. La validación de la hora (el Zod de `HH:MM`) y el rango **se reutilizan**: se exportan de donde estén.

**Auditoría:** `audit()` con `resource: 'flito_soat_vigencia_interruptor'` y los detalles «Verificación de vigencia SOAT: apagada → encendida» y «hora 00:10 → 02:00», como los del detector. Sin PII. El resto de rutas SOAT, el Excel y la Torre quedan sin cambio. Si `npm run contrato:generar` produce diff (por el enum del 409), se commitea.

## D7. Los interruptores se mudan a Administración › «Procesos automáticos» (decisión de David, 2026-12-03, tercera ronda)

**Decisión del humano:** los interruptores del **Detector RUNT** y de la **Vigencia SOAT** salen de Trámites › Sincronización y pasan a una página nueva de Administración, «Procesos automáticos». En Trámites **no queda nada** del detector: ni el grupo ni el resumen «Detector RUNT: …» de la cabecera del acordeón. Sincronización vuelve a tener solo FLIT 1 y FLIT 2. Va **en el mismo PR** que D1–D6.

El panel del detector se muda **tal cual** se aprobó en el bloque 5: interruptor, hora, corrida, conteos y «Reintentar ahora» con su diálogo. Solo cambia la descripción, la de D5. El grupo de la vigencia se muda con la spec de UX ya hecha (`docs/ux/flito-vigencia-soat-interruptor.md`).

**Qué deja sin efecto D7:**
- En D5, D6, el contrato delta y «Archivos por bloque», toda mención a «Trámites › Sincronización» como lugar de los interruptores.
- El uso de `tramites.sincronizacion.configurar` y `sync.sync.ver_estado` como guardas del detector y de la vigencia.
- La frase «sin cambio de roles ni de permisos sembrados».

El resto de D1–D6 sigue igual.

### D7.1 Página

| Pieza | Valor | Precedente (copiar la forma) |
|---|---|---|
| `PageSlug` | `procesos_automaticos`, etiqueta `'Procesos automáticos'` en `PAGES` (`packages/shared-types/src/permissions.ts`), con comentario de cabecera como los de `admin_rendimiento` y `roles_permisos` | `admin_rendimiento` (L274-278), `ia_consumo` |
| Grupo | `PAGE_GROUPS` → `'Administración'`, a continuación de `'ia_consumo'` | L348 |
| `ROLE_DEFAULT_PAGES` | **sin fila**, como `admin_rendimiento`, `roles_permisos` y `siigo_credenciales`: `admin` la obtiene por la siembra y por el catálogo | comentarios de L259-277 |
| Ruta del SPA | `/admin/procesos-automaticos` | `/admin/rendimiento`, `/admin/consumo-ia` |
| `App.tsx` | `const ProcesosAutomaticosPage = lazy(() => import('./pages/procesos-automaticos/ProcesosAutomaticosPage'));` y `<Route path="/admin/procesos-automaticos" element={<ProtectedRoute page="procesos_automaticos"><Lazy><ProcesosAutomaticosPage /></Lazy></ProtectedRoute>} />` junto a las L384-385 | `IaConsumoPage` (L99, L385) |
| Menú | `navEntradas.ts`: `{ page: 'procesos_automaticos', to: '/admin/procesos-automaticos', section: 'administracion', keywords: 'procesos automaticos detector runt vigencia soat interruptor hora corrida reintento cron' }` después de `ia_consumo` (L191) | L190-191 |

**Contenido de la página:**
- Cabecera de página del kit, con título «Procesos automáticos» y una línea de descripción. El texto lo fija la spec de UX.
- Dos secciones apiladas: «Detector RUNT» (`DetectorAdquirido`, sin cambios de UI) y «Vigencia SOAT» (`VigenciaSoatSync`).
- Cada sección se pinta según su función de lectura (D7.2), con sus 4 estados ya diseñados.
- Si el usuario entra a la página sin ninguna de las dos funciones, ve un aviso de página «No tiene permiso para ver estos procesos», nunca una pantalla vacía.
- La página no tiene acción primaria propia. Cada sección conserva las suyas.

### D7.2 Permisos

**Opción A — reutilizar `tramites.sincronizacion.configurar` y `sync.sync.ver_estado`.**
- Solo se siembra la página. Esfuerzo S.
- Contras:
  - una función de **Trámites**, cuya descripción dice «FLIT 1 y FLIT 2», gobernaría una página de **Administración**;
  - quien configure FLIT 1/2 desde Trámites podría encender el detector por API sin tener la página;
  - en el panel «Roles y permisos» el cuadro sería engañoso.
- **Descartada.**

**Opción B (recomendada) — dos funciones propias que cuelgan de la página.**
- Esfuerzo S/M, con una migración de siembra.
- Separa los dos permisos:
  - `tramites.sincronizacion.configurar` vuelve a significar solo lo que dice su texto (FLIT 1 y FLIT 2);
  - el detector y la vigencia pasan a tener un permiso propio.

| Código de operación (guarda del API) | Rutas | Acción del árbol (bajo `pagina.procesos_automaticos`) |
|---|---|---|
| `procesos_automaticos.corridas.ver` | `GET /api/flito/sync/detector-adquirido`, `GET /api/flito/sync/vigencia-soat` | `accion.procesos_automaticos.ver`, «Ver los procesos automáticos»: «Consultar el estado, la hora y la última corrida del detector RUNT y de la verificación de vigencia SOAT.» |
| `procesos_automaticos.corridas.configurar` | `PUT /detector-adquirido/interruptor`, `PUT /detector-adquirido/hora`, `POST /detector-adquirido/reintento`, `PUT /vigencia-soat/interruptor`, `PUT /vigencia-soat/hora` | `accion.procesos_automaticos.configurar`, «Configurar los procesos automáticos»: «Encender o apagar, en este ambiente, el detector RUNT y la verificación de vigencia SOAT, cambiar su hora y relanzar el detector.» |

**Guarda de lectura.** El `configurarOVerEstado` de las dos GET se reemplaza por `verOConfigurarProcesos`, con la misma forma: pasa con `ver` o con `configurar`, y si no tiene ninguna, el 403 canónico de `exigirFuncion(configurar)`. Las guardas de FLIT 1/2 (`/interruptores`, `/flit1/*`) **no cambian**.

**Reparto por defecto (la siembra de D7.4):**
1. `admin` recibe `menu.administracion`, `pagina.procesos_automaticos` y las dos acciones u operaciones.
2. **Calco desde `tramites.sincronizacion.configurar`, sin quitarla.** Cada rol que hoy la tiene, y cada usuario con `conceder` de ella, recibe además la página, `menu.administracion`, `ver` y `configurar`. Los `revocar` de usuario se calcan como `revocar` de la página. Es la forma de la 0240 con `rum.resumen.ver`.
   - Así nadie que hoy pueda cambiar el detector pierde esa capacidad.
   - Nadie pierde FLIT 1 ni FLIT 2, porque `tramites.sincronizacion.configurar` sigue sembrada igual y sigue guardando sus rutas.
3. **`sync.sync.ver_estado` no se calca (default recomendado).** Hoy esa función deja a la operación de Trámites ver el panel del detector en solo lectura. Con D7 la operación deja de verlo, lo que encaja con «en Trámites no queda nada».
   - **Pendiente humano** (P9, cambia comportamiento): si David quiere que esos usuarios sigan viendo el estado en Administración, la 0335 calca también desde `sync.sync.ver_estado`, pero **solo** página + menú + `ver`.

**A verificar por `backend-agent`, sin rediseño.** En el reconocimiento no se encontró en `migrations/` la siembra de la operación `ia_consumo.registros.ver`, aunque sí la de `accion.ia_consumo.ver` (0321). Antes de escribir la 0335, localizar cómo cuelga la operación de la acción en el precedente `ia_consumo` (catálogo, `inventario.generado.ts` o una siembra posterior) y **replicar exactamente esa forma**. Si el modelo vigente solo admite una de las dos (operación plana como la 0217, o acción bajo página como la 0321), se usa esa con los mismos códigos y se declara en el HANDOFF.

### D7.3 API

- **Los paths no cambian** (`/api/flito/sync/detector-adquirido…` y `/api/flito/sync/vigencia-soat…`), y siguen en `flito-sync-interruptores-lectura.routes.ts` y `flito-sync-interruptores.routes.ts`. Solo cambia la función de la guarda.
- Motivos:
  - la web es el único consumidor;
  - el detector ya está desplegado en DEV con esos paths;
  - moverlos a un router nuevo (`/api/flito/procesos-automaticos/…`) añade un módulo, un montaje en `app.ts` y cinco filas reconducidas en el inventario y en sus fixtures, a cambio solo de un nombre más bonito.
  - Queda como deuda de nombre en el comentario de cabecera de los dos archivos de rutas. No es una HU.
- **`catalogo-operaciones.ts`:**
  - las cinco `op()` del detector (L468-471) y las dos de la vigencia (L474-475) se reapuntan a `procesos_automaticos.corridas.configurar`, con sus textos nuevos;
  - las dos GET, que hoy van fuera de la lista, entran con `procesos_automaticos.corridas.ver`, si el precedente `ia_consumo` lista sus GET (sí lo hace: L627, L629);
  - las `op()` de FLIT 1/2 (L461, L464) **no se tocan**.
- **`inventario.generado.ts`:**
  - filas reapuntadas, más las dos GET si entran;
  - la cabecera: «Épica #14596, bloque 6 (D7): el detector y la vigencia pasan a `procesos_automaticos.corridas.*`, sembradas en la 0335».
- **OpenAPI** (`contracts/openapi/flito-api.v1.yaml`): se regenera con `npm run contrato:generar`. Los paths son los mismos. Si el generador emite la función de la guarda, cambian las descripciones de esas rutas (siete, o nueve si entran las dos GET). El diff se commitea como esté.
- **`shared-types`:**
  - `PAGES` y `PAGE_GROUPS` (D7.1);
  - en `flito-adquirido.ts`, dos constantes exportadas `FUNCION_PROCESOS_AUTOMATICOS_VER` y `FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR`. Las usan las rutas, por medio del `CONFIGURAR` local del archivo, y la web, en lugar del `FUNCION_CONFIGURAR` de `InterruptorSincronizacion.tsx`.
  - Los tipos `EstadoVigenciaSoatSync` y demás no cambian.
  - Grep obligatorio en `apps/web` de `PageSlug` y `PAGE_GROUPS` (regla 7). Los `Record<PageSlug, …>` totales, si existen, fallan en `typecheck` hasta añadir la clave.

### D7.4 Siembra — migración aparte `0335_procesos_automaticos_pagina.sql`

- **No va dentro de la 0334.** Aunque la 0334 aún se puede editar, una tabla nueva y una siembra de permisos son dos cosas que `db-review-agent` revisa con criterios distintos, y la 0334 se llama `flito_soat_vigencia_corridas`.
- La 0335 usa la forma de la 0321 (`INSERT … ON CONFLICT (codigo) DO UPDATE … WHERE … IS DISTINCT FROM`) y la de la 0240 (calco de rol y de usuario, `ON CONFLICT DO NOTHING`). Es **idempotente**.
- Contenido:
  1. `pagina.procesos_automaticos`: `modulo = 'administracion'`, `padre_codigo = 'menu.administracion'`, `nivel = '2'`, `orden = '80'` (después de la 0321, que es `'70'`).
  2. Las dos acciones, u operaciones según la verificación de D7.2.
  3. El reparto a `admin` con `VALUES` explícitos y `JOIN permisos_roles`.
  4. El calco desde `tramites.sincronizacion.configurar`: roles, `conceder` y `revocar` de usuario.
  5. Un bloque `DO $$ … RAISE EXCEPTION` de consistencia, como el de la 0217: página = 1, funciones = 2, `admin` con las 3.
- No borra nada. `tramites.sincronizacion.configurar` y `sync.sync.ver_estado` quedan intactas.
- Numera con el siguiente libre **al integrar**.
- Test: `apps/api/__tests__/db/migracion-0335.test.ts`, que replica el de la 0240 o el de la 0321:
  - `admin` recibe todo;
  - un rol con `configurar` recibe la página y las dos funciones;
  - un rol con solo `ver_estado` no recibe nada (salvo que el humano decida lo contrario);
  - una segunda pasada no cambia filas.

### D7.5 Ayuda in-app — ficha nueva `procesos_automaticos` (recomendado)

- **Por qué no N/A:**
  - el texto del detector ya existe y se escribió en el bloque 5, con los deltas de D5;
  - si `flito_tramites.md` lo pierde y nadie lo recoge, Dr. Flit deja de saber explicar el aviso ámbar, el reintento y la vigencia;
  - hay precedente de 6 fichas en el grupo `administracion` del catálogo de ayuda.
- **`apps/web/src/content/ayuda/procesos_automaticos.md`**, nueva, v1.0. Su contenido:
  - el párrafo del Detector RUNT de `flito_tramites.md`, **movido**, con los deltas de D5 aplicados;
  - el párrafo de la vigencia que iba a escribir F (spec de UX);
  - quién la ve (Administración, `admin` por defecto);
  - y que Trámites › Sincronización ya no lo muestra.
- **`catalogo.ts`:** `{ clave: 'procesos_automaticos', grupo: 'administracion', etiqueta: 'Procesos automáticos', to: '/admin/procesos-automaticos', permiso: 'procesos_automaticos' }`, más la clave en la unión de tipos (L25).
- **`flito_tramites.md`:**
  - sube a **v3.0**, porque se quita una sección;
  - pierde el grupo Detector RUNT, su entrada en el resumen y la frase de «Reintentar ahora»;
  - en su lugar, una línea: «El detector RUNT y la verificación de vigencia SOAT se configuran en **Administración › Procesos automáticos**».
- **`soat.md` L59:** «… si la verificación de vigencia está encendida en **Administración › Procesos automáticos**;». La L87 queda como la fijó D5.
- **Capturas:** `npm run capturas:ayuda` para la ficha nueva (página con las dos secciones) y para regenerar `flito_tramites/01-sincronizacion.png`, que ya no tiene la fila del detector.
- **Dr. Flit:** `npm run ayuda:drflit -w apps/api`.
- Gate `flit-ayuda-flito`: **aplica**.

### D7.6 Archivos por bloque (ninguno compartido)

**Bloque B2 — `backend-agent`, 2.ª pasada.** Es contract-first para F, porque F necesita el `PageSlug` y las constantes. Se integra antes que F.

| Archivo | Cambio |
|---|---|
| `packages/shared-types/src/permissions.ts` | `PAGES.procesos_automaticos` + `PAGE_GROUPS` (D7.1) |
| `packages/shared-types/src/flito-adquirido.ts` | `FUNCION_PROCESOS_AUTOMATICOS_VER` / `_CONFIGURAR` |
| **nuevo** `apps/api/src/db/migrations/0335_procesos_automaticos_pagina.sql` | D7.4 |
| `apps/api/src/modules/flito-sync/flito-sync-interruptores-lectura.routes.ts` | `verOConfigurarProcesos` en las dos GET; cabecera |
| `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` | los cinco PUT/POST con `exigirFuncion(FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR)`; FLIT 1/2 sin tocar |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` | D7.3 |
| `apps/api/src/modules/permisos/inventario.generado.ts` | D7.3 |
| `apps/api/__tests__/fixtures/permisos-rutas-reconducidas.ts` | solo si lista estas rutas (ya está modificado en el árbol) |
| `contracts/openapi/flito-api.v1.yaml` | regenerado |

**Tests de B2 (P1):**
- **`flito-sync.interruptores.test.ts`:**
  - PUT y POST del detector y de la vigencia con **solo** `tramites.sincronizacion.configurar` → **403** (regresión clave);
  - los mismos con `procesos_automaticos.corridas.configurar` → 200;
  - las GET con solo `sync.sync.ver_estado` → 403;
  - las GET con `…corridas.ver` → 200;
  - `PUT /interruptores/:fuente` con `tramites.sincronizacion.configurar` → 200 (FLIT 1/2 intacto).
- **`migracion-0335.test.ts`**, nuevo (D7.4).
- **`permisos-catalogo.test.ts`** y el test de consistencia catálogo ↔ inventario ↔ rutas: los existentes.
- `npm run build -w packages/shared-types`.

**Bloque F — `frontend-agent`.** Reemplaza el bloque F de arriba en lo que diga «Sincronización». Arranca después del «ok» humano a la maqueta de la página (Pendiente humano 4).

| Archivo | Cambio |
|---|---|
| **nuevo** `apps/web/src/pages/procesos-automaticos/ProcesosAutomaticosPage.tsx` | D7.1: cabecera y dos secciones; los permisos con `hasFuncion(FUNCION_PROCESOS_AUTOMATICOS_*)` |
| `apps/web/src/App.tsx` | `lazy()` y la ruta guardada (D7.1) |
| `apps/web/src/components/shell/navEntradas.ts` | la entrada de Administración |
| `apps/web/src/components/flito/tramites/SincronizacionTramites.tsx` | **sale**: el import de `DetectorAdquirido`/`useDetectorAdquirido`, `detector`, `editableDetector`, `fd`, `alertaDetector`, `rd`, la entrada `resumen-detector` y el bloque «Detector RUNT» (L206-207). No se monta la vigencia. La cabecera del archivo cambia: «Épica #14596 (bloque 6, D7): el detector y la vigencia se mudaron a Administración › Procesos automáticos». Queda en unas 180 líneas |
| `DetectorAdquirido.tsx`, `DetectorCorrida.tsx`, nuevo `InterruptorHoraCorrida.tsx`, nuevo `VigenciaSoatSync.tsx` | lo que dice el bloque F de arriba. Además: `useDetectorAdquirido(puede)` y `useVigenciaSoat(puede)` reciben `puede` de la página, calculado con las funciones nuevas. **Mover** los cuatro a `apps/web/src/components/flito/procesos-automaticos/` (con `git mv`) **solo si** `grep -rn "DetectorAdquirido\|DetectorCorrida" apps/web/src` muestra a `SincronizacionTramites.tsx` como único importador fuera de ellos. Si no, se quedan en `tramites/` y se declara |
| `apps/web/src/components/flito/tramites/InterruptorSincronizacion.tsx` | sin cambio (`FUNCION_CONFIGURAR` sigue siendo de FLIT 1/2) |
| **nuevo** `apps/web/src/content/ayuda/procesos_automaticos.md`; `catalogo.ts`, `flito_tramites.md`, `soat.md` | D7.5 |
| `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts` | regenerado (solo lo escribe F) |
| capturas de ayuda | D7.5 |

**E2E:**
- `apps/web/e2e/tests/flito-tramites-detector-adquirido.spec.ts` se renombra con `git mv` a **`procesos-automaticos-detector.spec.ts`**. Navega a `/admin/procesos-automaticos`, con usuario de prueba con las funciones nuevas en lugar de las de Trámites. Los asertos de UI del panel **no cambian**: son la regresión del «tal cual». Suma estos casos:
  - en `/flito/tramites`, Sincronización **no** muestra `resumen-detector` ni el grupo;
  - un usuario con solo `tramites.sincronizacion.configurar` no ve la entrada del menú y ve FLIT 1/2 igual;
  - un usuario con `…corridas.ver` y sin `configurar` ve la página en solo lectura.
- **Nuevo `procesos-automaticos-vigencia-soat.spec.ts`:** los casos del spec de vigencia del bloque F de arriba, sobre la página nueva.
- `flito-soat-vigencia-a11y.spec.ts`: sin cambio, porque cubre la columna y el filtro de SOAT, no el interruptor.
- **P1 web:** `typecheck -w apps/web` (después de integrar B2) más esos dos specs.

### D7.7 Mutantes para `qa-agent` B

**Sin cambio:** siguen los tres de arriba. La regresión de permisos de D7 (que una guarda vuelva a `tramites.sincronizacion.configurar`) la cubre como **TC nombrado** el 403 de `flito-sync.interruptores.test.ts`. No se gasta un mutante en ella para no pasar de 3. Si QA prefiere mutarla, reemplaza al mutante 2 (el cron ignora su interruptor), cuyo comportamiento también cubre un TC nombrado («apagado no corre»).

## Archivos por bloque (ninguno compartido → `backend-agent` ∥ `frontend-agent`)

> **D7 lo modifica:** el bloque F ya no monta nada en `SincronizacionTramites.tsx`, sino que le quita el detector, y la vigencia va a la página nueva. Se añade el bloque B2. Ver D7.6.

**Integración:** el hilo integra **B antes que F**. F usa el código `runt_ocupado`, que B añade en `shared-types`, así que el `typecheck -w apps/web` se corre después de integrar los dos.

### Bloque B — `backend-agent` (incluye el esquema; contract-first dentro del bloque)

| Archivo | Cambio |
|---|---|
| `apps/api/src/db/migrations/0334_flito_soat_vigencia_corridas.sql` | **nuevo** (D2) |
| `apps/api/src/db/schema/soat.ts` | `flitoSoatVigenciaCorridas` y `flitoSoatVigenciaInterruptor` |
| `apps/api/src/modules/flito-soat/flito-soat-vigencia.service.ts` | D1: dos censos, parámetro de censo, `marcarAdquirido`; constante del candado si se mueve aquí; cabecera |
| `apps/api/src/modules/flito-soat/flito-soat-censo.ts` | solo la cabecera (lectores: censo del detector negado, censo de vigencia, cola, carga) |
| `apps/api/src/modules/flito-soat/flito-soat-vigencia.cron.ts` | **restaurado** desde `6c6c079c^` con los cambios de D2 (interruptor y hora en cada latido, `debeSeguir`) |
| `apps/api/src/modules/flito-soat/flito-soat-vigencia.interruptor.service.ts` | **nuevo** (D6) |
| `apps/api/src/modules/flito-soat/flito-soat-vigencia.estado.ts` | **nuevo** (D6, D4-bis) |
| `apps/api/src/modules/flito-sync/flito-sync-interruptores-lectura.routes.ts` | `GET /vigencia-soat` |
| `apps/api/src/modules/flito-sync/flito-sync-interruptores.routes.ts` | `PUT /vigencia-soat/interruptor` y `PUT /vigencia-soat/hora` (unas 245 líneas + 60; por debajo de 800) |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` | dos `op()` |
| `apps/api/src/modules/permisos/inventario.generado.ts` | dos filas y la cabecera |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.cron.ts` | nombre del logger; exportar o importar `NOMBRE_LOCK` compartido; comentarios de cabecera (vuelve a ser solo el detector) |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.service.ts` | `leerCensoVigencia(dia, 'detector')` explícito; comentario de cabecera |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.ts` | D4 |
| `apps/api/src/modules/flito-adquirido-detector/flito-adquirido-detector.reintento.service.ts` | D3: `runt_ocupado` |
| `apps/api/src/server.ts` | arrancar y parar el cron de vigencia, sin condición de entorno |
| `packages/shared-types/src/flito-adquirido.ts` | `runt_ocupado` en la tupla; JSDoc de `proximoIntentoEn`; `UltimaCorridaVigenciaSoat` y `EstadoVigenciaSoatSync` |
| `contracts/openapi/flito-api.v1.yaml` | regenerado (hay 3 rutas nuevas, así que habrá diff) |

**Tests de B (P1)**, en `apps/api/__tests__/services/`:

- `flito-soat-vigencia.recorrido.test.ts`, asertos sobre el SQL ligado:
  - censo del detector: `solicitado` + `adquirido_en IS NULL` + `NOT EXISTS factura_soat`, sin rama `OR EXISTS`;
  - censo de vigencia: `EXISTS factura_soat`;
  - con `marcarAdquirido: false` el `set()` no lleva `adquirido_*`.
- `flito-soat.actual-del-vin.test.ts`: cita `condicionCenso`; ajustar si afirma la forma completa.
- **Nuevo** `flito-soat-vigencia.cron.test.ts`: parte del test anterior a la Épica (`git show 6c6c079c^:apps/api/__tests__/services/flito-soat-vigencia.cron.test.ts`, que hoy es `flito-adquirido-detector.cron.test.ts`) y se recorta a esto:
  - apagado no corre ni pide el candado;
  - interruptor ilegible → falla cerrado;
  - la hora configurada abre la ventana (no la del detector);
  - reintento horario;
  - apagar a mitad → termina el lote y para (`debeSeguir`);
  - escribe en `flito_soat_vigencia_corridas` y **no** en `flito_soat_verificacion_corridas`;
  - usa el mismo candado que el detector;
  - no lee el interruptor del detector.
- **Nuevo** `flito-soat-vigencia.interruptor.test.ts`, que replica `flito-adquirido-detector.interruptor.test.ts`: fila ausente = apagado; guardar el interruptor y la hora; detalle de auditoría; hora fuera de rango.
- **Nuevo** `flito-soat-vigencia.estado.test.ts`: `proximoIntentoEn` es `null` si está apagada o si la corrida es de otro día; con la hora vencida se devuelve tal cual; da los verificados del día y los sin respuesta del último intento.
- `flito-sync.interruptores.test.ts`, casos de rutas `/vigencia-soat`:
  - GET con `sync.sync.ver_estado` → 200;
  - PUT sin `configurar` → 403;
  - PUT con hora inválida → 400;
  - PUT válido → `audit()` y estado completo.
- **Nuevo** `apps/api/__tests__/db/migracion-0334.test.ts`, que replica `migracion-0332.test.ts`.
- El test de consistencia catálogo ↔ inventario ↔ rutas del módulo `permisos`, el que falle si falta la fila: correr el existente.
- `flito-adquirido-detector.estado.test.ts`: corrida de un día anterior en curso → `proximoIntentoEn: null`; hoy con la hora vencida → se devuelve tal cual.
- `flito-adquirido-detector.reintento.test.ts`: candado ocupado sin intento del detector → `runt_ocupado`; con intento del detector → `ya_en_ejecucion`.
- Deben seguir verdes sin cambios de fondo: `flito-adquirido-detector.cron.test.ts`, `flito-soat-vigencia.corridas.test.ts` (la cola sigue con `tieneVigencia`) y `flito-adquirido-detector.interruptor.test.ts`.

Más:

- `npm run build -w packages/shared-types`
- `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api`
- la migración 0334 aplicada **dos veces** en la BD local (P6), avisando al humano de que se tocó su BD.

### Bloque F — `frontend-agent` (después del «ok» humano a la maqueta del `ux-agent`)

| Archivo | Cambio |
|---|---|
| **nuevo** `apps/web/src/components/flito/tramites/InterruptorHoraCorrida.tsx` | Se **extrae** de `DetectorAdquirido.tsx` el patrón interruptor + diálogo de confirmación al encender + `CampoHora` con «Guardar hora» + vista de solo lectura, parametrizado por textos y ruta. Lo usan el detector y la vigencia, así que no se duplica |
| **nuevo** `apps/web/src/components/flito/tramites/VigenciaSoatSync.tsx` | hook `useVigenciaSoat(puede)` (GET/PUT `/flito/sync/vigencia-soat…` vía `lib/api.ts`) y el grupo, con sus 4 estados (cargando, error con Reintentar, «Aún no ha corrido», última corrida) según la spec de UX |
| `apps/web/src/components/flito/tramites/SincronizacionTramites.tsx` | monta el grupo junto al Detector RUNT con la misma regla de visibilidad (`configurar` o `ver_estado`) y su entrada en el resumen de la cabecera |
| `apps/web/src/components/flito/tramites/DetectorCorrida.tsx` | D4: helper del próximo intento, en los 3 sitios, **exportado** para la vigencia |
| `apps/web/src/components/flito/tramites/DetectorAdquirido.tsx` | D5: descripción del panel y texto de `runt_ocupado`; consume `InterruptorHoraCorrida` |
| `apps/web/src/content/ayuda/flito_tramites.md`, `apps/web/src/content/ayuda/soat.md` | D5 |
| `apps/api/src/modules/flito-dr-flit/ayuda/fichas-ayuda.generated.ts` | regenerado |
| `apps/web/e2e/tests/flito-tramites-detector-adquirido.spec.ts` | casos: hora pasada → «en los próximos minutos» y sin hora; copy nuevo de la descripción; 409 `runt_ocupado` → su texto. Es también la regresión de la extracción de `InterruptorHoraCorrida` |
| **nuevo** `apps/web/e2e/tests/flito-tramites-vigencia-soat.spec.ts` | apagado por defecto; encender pide confirmar; apagar no; guardar la hora; solo lectura sin controles; error con Reintentar; última corrida (verificados / sin respuesta); hora vencida → «en los próximos minutos» |

P1 web: `typecheck -w apps/web` (después de integrar B) más esos dos specs. La captura `flito_tramites/01-sincronizacion.png` solo se regenera si en ella se lee la descripción del panel.

## Mutantes sugeridos para `qa-agent` B (≤3)

1. Quitar `not(EXISTS_COMPROBANTE_SOAT)` del censo del detector. Debe fallar el aserto del recorrido.
2. Que el cron de la vigencia ignore su interruptor (o lea el del detector). Debe fallar «apagado no corre».
3. Pasar a la vigencia `marcarAdquirido: true`, o no pasarle nada. Debe fallar el aserto del `set()` sin `adquirido_*`.

La regla «día ≠ hoy → `null`» queda cubierta por los tests de los dos `estado`. No entra como mutante para no pasar de 3.

## ADR

- Adenda del **bloque 6** en `docs/adr/ADR-0055-flito-adquirido-separado-de-valor-pagado.md` (Propuesta). No cambia la Decisión ni los invariantes I1-I5. Sí deja sin efecto la frase del bloque 2 «lo que ya se verificaba sigue entrando igual» en el detector.
- Nota de remisión en `docs/adr/ADR-0013-flito-soat-corridas-de-vigencia.md`: su proceso vuelve a correr aparte, con tabla propia y con interruptor y hora propios en la UI (no la variable de entorno), y la tabla de 0177 queda para el detector.

## Gates

| Gate | Aplica | Motivo |
|---|---|---|
| `db-review-agent` | sí | migración y `src/db/schema/` |
| `security-agent` | sí, diff-scoped | 3 rutas nuevas (guardas, Zod, `audit()`, catálogo e inventario), cron que consulta un tercero con datos de vehículos y código 409 en una ruta con limitador |
| `flit-ayuda-flito` | sí | `flito_tramites.md` y `soat.md` |
| `ux-agent` | slim (adenda) | grupo nuevo de la vigencia y, con D7, la página «Procesos automáticos» que lo aloja junto al detector. Hay `PageSlug` nuevo, pero los dos paneles ya están aprobados, así que basta una adenda slim con la maqueta de la página y el «ok» humano antes de F |
| `security-agent` (D7) | sí, ya incluido | guardas reapuntadas y siembra de permisos |
| `db-review-agent` (D7) | sí, ya incluido | 0335 |

## Notas operativas

- **backend-agent:**
  - Restaura desde git; no reescribas el cron de memoria.
  - No toques `decidirCorrida` ni el latido del detector, ni la proyección de la cola (`PROYECCION_VIGENCIA`).
  - `not()` de `drizzle-orm` sobre la constante, sin copiarla.
  - La migración numera con el siguiente libre al integrar.
- **frontend-agent:** la extracción de `InterruptorHoraCorrida` no cambia lo que se ve en el detector; el E2E del detector debe pasar sin tocar sus asertos de UI. Sin HEX sueltos; el kit `flit/` y lo que ya usa `DetectorAdquirido.tsx`. Un solo dev server, cerrado antes del HANDOFF (P10).
- **Tras el despliegue:** la vigencia sale **apagada** en cada ambiente. Hasta que un admin la encienda en Trámites › Sincronización no se actualiza la vigencia de la cola, del Excel ni de la Torre. No hay que tocar `flit-gitops` ni ningún `.env`.
- **Observación de DEV, fuera de alcance:** que el reintento manual dejara 2.428 «sin respuesta» en unos 40 s encaja con el breaker `runt-vehicle` abierto (sin logs para confirmarlo). Con D1, el panel del detector baja a alrededor de 100 vehículos. Los alrededor de 2.300 SOAT con comprobante pasan al proceso de vigencia, que sigue la misma regla del breaker.

## Pendiente humano

1. **«Ok» a la maqueta del grupo de la vigencia** (spec del `ux-agent` slim) antes de lanzar el bloque F. B puede arrancar ya.
2. **Encender la vigencia** en cada ambiente desde la UI, después del despliegue: un admin, con confirmación. Mientras siga apagada, las fichas de SOAT (L59, L87) ya lo advierten.
4. **D7: «ok» a la maqueta de la página «Procesos automáticos»** (adenda slim del `ux-agent`) antes de lanzar F. B2 puede arrancar ya.
5. **D7.2: ¿los usuarios que hoy solo ven el estado (`sync.sync.ver_estado`) reciben la página en solo lectura?** El default recomendado es **no**: solo `admin` y quien hoy tiene `tramites.sincronizacion.configurar`. Si la respuesta es sí, la 0335 calca también desde `ver_estado` (página + menú + `ver`).
3. Ya cerrado: la migración 0334 (corridas + interruptor) está aprobada, y la hora del detector en DEV se queda en 08:40. No queda nada más por decidir en este bloque.
