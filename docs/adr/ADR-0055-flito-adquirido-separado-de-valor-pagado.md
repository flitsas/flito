# ADR-0055 — «Adquirido» separado de «valor pagado» (SOAT, impuestos, derechos)

- **Estado:** Aceptado (aprobado por el humano de la sesión, 2026-12-03)
- **Fecha:** 2026-12-02
- **Épica:** #14596 — «Adquisición de SOAT, impuestos y derechos: "adquirido" separado de "valor pagado"»
- **Alcance de este ADR:** Bloque 1 (modelo y vista). El detector que escribe `adquirido_*` es Bloque 2.
- **Supersedes:** ninguno. **Relacionados:** RN-03 (`pagado` solo nace de la factura), RN-D7 y AC5 de `flito-soat-vigencia.service.ts`, migración 0177 (vigencia RUNT), ADR-0031 (SOAT anclado al VIN).

## Contexto

Hoy «pagado» significa una sola cosa: FLITO tiene la factura (soporte) del concepto y lo pagó. Un SOAT, impuesto o derecho puede estar **comprado** en el RUNT aunque la factura aún no llegue. En esa ventana la operación no ve nada: el concepto aparece como pendiente o solicitado, y el tablero de Torre no lo cuenta.

La Épica separa dos hechos:

- **Adquirido:** el RUNT confirma que el concepto se compró. No exige comprobante.
- **Valor pagado / `pagado`:** exige el soporte. Sigue naciendo solo de la factura (RN-03).

El comprobante **sigue siendo obligatorio**. Adquirido no es un estado nuevo: es un hecho ortogonal al estado.

Hechos verificados en el código:

- `flito_soat.estado` (enum `flito_soat_estado`) es el estado de la solicitud. Ya existe `estado_vigencia` (migración 0177) con su propio CHECK y el precedente de no reusar `estado`.
- El cron de vigencia (`flito-soat-vigencia.service.ts`) escribe `estado_vigencia`, `verificada_en`, `vence_el`, `poliza_runt`, y tiene prohibido tocar `estado`, `pagado_en`, `motivo_rechazo`, `numero_poliza` (RN-D7).
- `flito_derechos_tramite` no tiene estado: nace con el recibo (`flito_derechos.service.ts:610`), que solo se acepta con el trámite FLIT `aprobado` (`:172`). Antes de esa fila no hay dónde anclar un hecho de derechos.
- `flito_derechos_pendientes` existe pero está declarada «SIN LECTOR» (retirada por negocio). No se reutiliza.
- Torre (`flito-torre.catalogo.ts`, `flito-torre.financiera.service.ts`, `flito-torre.conjuntos-productos.ts`) y la exportación de pago (`flito-soat.export-pago.ts`) leen `valor_pagado` y `pagado_en`. Mientras no se toquen, no cambian.

## Decisión

**Opción A (recomendada): columnas en la fila del concepto + cola para derechos + marca derivada en el servicio.**

1. `flito_soat` y `flito_impuestos` ganan `adquirido_fuente varchar(20)` y `adquirido_en timestamptz`, ambas NULL, con dos CHECK: vocabulario cerrado de la fuente y «las dos juntas o ninguna».
2. Derechos no tiene fila hasta que llega el recibo, así que su hecho vive en `flito_derechos_por_verificar` (una fila por `tramite_id`, UNIQUE). Esa tabla es la **única** fuente del adquirido de derechos. No se duplica en `flito_derechos_tramite`.
3. **La marca no se persiste.** Se deriva en el servicio con un predicado SQL/TS, igual que `SOAT_ABIERTO` en `flito-soat-actual.ts`:
   - SOAT e impuestos: `adquirido_en IS NOT NULL AND estado NOT IN ('pagado','descartado')`.
   - Derechos: existe fila en `flito_derechos_por_verificar` con `adquirido_en IS NOT NULL` **y no existe** `flito_derechos_tramite` para ese trámite (la existencia de la fila de derechos ES el soporte).
4. Bloque 1 no escribe `adquirido_*` en ningún sitio. Las columnas nacen NULL. Ninguna escritura toca `estado`, `valor_pagado`, `pagado_en`.
5. **Tope de la cola de derechos.** El recorrido diario solo consulta al RUNT las filas que la regla aún puede confirmar: trámite todavía `aprobado`, sin `flito_derechos_tramite` y con `fecha_aprobacion` dentro de `DIAS_VENTANA_DERECHO = 30` días antes del corte (decisión técnica: la regla mira ±3 días de la aprobación). Lo que queda fuera no se borra, solo deja de consultarse; así los aprobados históricos que encola el sync no hacen crecer las consultas sin límite.

### Alternativas

**Opción 1 — Columnas en la fila del concepto + cola de derechos + marca derivada (recomendada).**
- Pros: la fila ya es el ancla correcta (SOAT anclado al VIN, impuesto 1:1 con trámite). Cero JOIN para SOAT e impuestos. Patrón idéntico a `estado_vigencia` (0177) y `origen` (0167). Cero impacto en Torre y exportaciones, que no leen columnas nuevas. Un único lugar de verdad por concepto.
- Contras: derechos necesita tabla propia porque su fila no existe antes del recibo. La regla de marca de derechos depende de la existencia de la fila (ver riesgo R3).
- Esfuerzo: **M**.
- Riesgos: una nueva columna en una fila que `buscarConAcceso()` selecciona entera (el comentario de `soat.ts` lo dice). Hay que confirmar que el DTO lista campos explícitos (R5).

**Opción 2 — Tabla de hechos polimórfica `flito_adquisiciones (concepto, concepto_id, fuente, adquirido_en)`.**
- Pros: una sola tabla para los tres conceptos, un solo índice, una sola definición de la marca.
- Contras: `concepto_id` no tiene FK real (no puede apuntar a tres tablas). La integridad queda en código. Cada lista necesita un `LEFT JOIN` por concepto con un discriminador. Es un patrón que el repo no usa para SOAT ni impuestos. Y la marca tiene que cruzarse con `estado`, que vive en otra tabla.
- Esfuerzo: **M/L**.
- Riesgos: deriva entre la tabla de hechos y `estado` si alguien olvida el JOIN en una lista nueva. Sin FK no hay borrado en cascada: la retención tendría que limpiarla aparte.

**Opción 3 — Columna `adquirido_*` en `flito_tramites` (y `derechos` cuelga del trámite, que siempre existe).**
- Pros: el trámite existe antes que el recibo, así que derechos no necesita cola. Una sola tabla de anclaje.
- Contras: SOAT vive por VIN y puede tener varios SOAT a lo largo del tiempo, así que un trámite no identifica uno. Impuestos y derechos y SOAT necesitarían seis columnas (dos por concepto) en una tabla compartida con los módulos legacy (`tramites`, `liquidacion`), que AGENTS prohíbe mezclar. La verificación RUNT del SOAT es por VIN, no por trámite.
- Esfuerzo: **S/M**, pero el coste aparece en el Bloque 2.
- Riesgos: acopla el ciclo de vida del trámite al de la compra del concepto. Viola la separación del dominio del SOAT.

**Descartada explícitamente: persistir la marca** (`adquirido_sin_soporte boolean`). Duplica una regla derivada de `estado`, y obliga a un trigger o a un UPDATE en cada transición (`pagado`, `descartado`). Un olvido deja la marca mentida.

**Descartada: vista SQL** (`v_flito_adquirido`). Drizzle no modela vistas en `schema.ts`, y cambiar la regla exige migración. El repo expresa estos predicados como helpers SQL en el módulo (`SOAT_ABIERTO`). Si el humano prefiere una vista, es una alternativa viable con el mismo contrato, pero con más coste de migración.

## Invariantes (vinculantes para Bloque 2)

- **I1.** Ningún escritor de `adquirido_*` toca `estado`, `valor_pagado`, `pagado_en`, `motivo_rechazo` ni `numero_poliza` (RN-03, RN-D7).
- **I2.** Un silencio del RUNT no es un «no». Si la consulta no respondió, `adquirido_*` y `verificado_en` no cambian (AC5 de 0177).
- **I3.** `adquirido_en` se fija una vez con `COALESCE(adquirido_en, <instante de respuesta RUNT>)`. No se mueve cada noche.
- **I4.** `ultimo_error` de la cola es un token de vocabulario cerrado, nunca el mensaje crudo de la pasarela (puede traer identificadores del titular).
- **I5.** La marca nunca aparece en exportaciones de pago. No es un comprobante.

## Consecuencias

- Positivas: el hecho de compra queda separado del hecho de pago sin tocar RN-03 ni el tablero de Torre. Bloque 2 puede escribir sin cambiar la semántica de `pagado`.
- Negativas: derechos tiene dos tablas que hablan del mismo concepto (la cola y la de derechos). Se acepta porque la cola es el único lugar donde existe el hecho antes del recibo.
- Coste de migración bajo: columnas NULL, CHECK con DROP/ADD idempotente (patrón 0177), tabla nueva sin datos.

## Preguntas abiertas (decisión humana)

1. **Derechos — qué consulta RUNT confirma la compra.** No está verificado en el repo. Bloquea Bloque 2 de derechos, no el esquema de Bloque 1.
2. **SOAT — ¿`vigente` en RUNT equivale a «adquirido»?** Se propone que sí; es decisión de producto.
3. **Marca sobre `descartado`:** recomendado, oculta.
4. **Marca sobre `pagado`:** recomendado, oculta (ya se ve «Valor pagado»).
5. **Impuestos en UI en Bloque 1:** recomendado, no. La Épica pide UI solo para SOAT y derechos.
6. **Retención de `flito_derechos_por_verificar`:** recomendado, seguir a la retención de `flito_tramites` (sin PII; la cascada del trámite basta).
7. **Número de migración:** `0328` provisional; se asigna al integrar.

## Notas

- PII: los campos nuevos no son datos del titular. La marca no proyecta columnas personales nuevas, así que no añade lecturas a `pii_access_log`. Las rutas que ya devuelven el DTO del titular siguen registrando como hoy.
- Este ADR no aprueba nada en producción. Los pasos de código van en el handback del architecture-agent.

## Adenda — Bloque 3: encendido y hora del detector (Propuesta, pendiente de aprobación del Líder Técnico)

No cambia la decisión ni los invariantes I1-I5. Solo cambia **cómo se enciende** el detector nocturno (SOAT y derechos) y **a qué hora arranca**:

- **Encendido.** Se retira la variable de entorno `ADQUIRIDO_DETECTOR_CRON_ENABLED`. Queda una sola fuente de control: el interruptor de sistema `flito_adquirido_detector_interruptor`, una tabla de una fila sembrada **apagada**, en la que una fila ausente cuenta como apagado.
- **Hora parametrizable.** La hora de arranque vive en la misma fila (`hora_corrida`, Bogotá), sembrada a las **00:10**, como hasta ahora, y acotada a **00:00–19:00** por un CHECK. Con la ventana de arranque de una hora, tres reintentos horarios y el latido de 5 min, el último reintento cae antes de la medianoche: el día de la corrida y su corte no la cruzan.
- **Quién y dónde.** Solo cambia el interruptor o la hora quien tiene `tramites.sincronizacion.configurar` (sembrada solo a `admin`, 0217), con `PUT /api/flito/sync/detector-adquirido/interruptor` y `PUT .../hora`. Cada cambio se audita con `audit()`. El estado se ve con `GET /api/flito/sync/detector-adquirido`, que también admite `sync.sync.ver_estado` (solo lectura), en Trámites › Sincronización. Ahí aparece junto a la última corrida, que sale de `flito_soat_verificacion_corridas`.
- **Cron.** Queda siempre programado y en cada latido lee el encendido y la hora. Si no puede leerlos, falla cerrado y no corre. Apagado, no corre y lo deja en el log.
  - La ventana de arranque es estricta: dura una hora desde la hora configurada.
  - Los reintentos cuentan desde el arranque del intento.
  - Un cambio de hora aplica desde el siguiente latido y no repite la corrida de un día que ya corrió.
  - Si ese día no hubo corrida y la nueva hora ya pasó, solo arranca si el reloj sigue dentro de su ventana de una hora; si no, la primera corrida es al día siguiente.

Diseño: `docs/diseno/epica-14596-b3-interruptor-detector-slim.md`.

## Adenda — Bloque 5: estado visible de la corrida y reintento manual (Propuesta, pendiente de aprobación del Líder Técnico)

No cambia la decisión ni los invariantes I1-I5. Lo que cambia es:

- **Reintento manual de los pendientes del día.** `POST /api/flito/sync/detector-adquirido/reintento` está disponible solo con `tramites.sincronizacion.configurar` (admin), con confirmación en la UI, `audit()` y limitador por usuario. Es un intento más del día, marcado `manual`: usa el mismo candado, el mismo censo (lo no verificado desde el corte, es decir, los pendientes) y el mismo presupuesto. **No consume** los tres reintentos automáticos ni mueve su cadencia. Responde 409 con el detector apagado, con una corrida en ejecución, sin corrida hoy, tras un fallo interno o sin pendientes. Es la primera consulta al RUNT bajo demanda del detector; «Correr ahora» (la corrida completa) sigue descartado.
- **Apagar a mitad de una corrida** termina el lote en curso y se detiene; lo que falta queda pendiente. Esto reemplaza el «no la interrumpe» del diseño del bloque 3.
- **Estado visible.** Avance por lote, latido y origen del fallo (interno frente a RUNT sin respuesta), en columnas nuevas de `flito_soat_verificacion_corridas` (migración aditiva). Solo conteos, sin identificadores de vehículo. Un intento abierto sin latido durante 10 min se lee como fallo interno.

Diseño: `docs/diseno/epica-14596-b5-estado-corrida-detector-slim.md`.

## Adenda — Bloque 6: el detector revisa solo lo solicitado y la vigencia vuelve a correr aparte (Propuesta, pendiente de aprobación del Líder Técnico)

No cambia la decisión ni los invariantes I1-I5. Cambia **qué consulta el detector** y separa de nuevo la verificación de vigencia (decisión del humano en la sesión de evidencias en DEV del 2026-12-03: «Como antes, aparte»):

- **Censo del detector.** SOAT `solicitado` sin `adquirido_en` y **sin** comprobante vivo, más los derechos (sin cambio). Ya no entra lo que tiene comprobante: la frase del bloque 2 «lo que ya se verificaba sigue entrando igual» queda sin efecto. El panel del detector solo cuenta ese censo.
- **Verificación de vigencia de los SOAT con comprobante.** Vuelve a ser el proceso de ADR-0013, como antes de la Épica:
  - cron propio con **interruptor y hora propios**, que replican el patrón del detector (bloque 3): una fila persistida en `flito_soat_vigencia_interruptor`, sembrada **apagada** a las 00:10 en cada ambiente, con hora acotada a 00:00–19:00;
  - se cambia desde Trámites › Sincronización (`GET /api/flito/sync/vigencia-soat`, `PUT …/interruptor` y `PUT …/hora`, con `tramites.sincronizacion.configurar` y `audit()`); el cron se programa siempre y lee el interruptor en cada latido;
  - no se reintroduce `SOAT_VIGENCIA_CRON_ENABLED`, y no depende del interruptor ni de la hora del detector;
  - no tiene reintento manual;
  - mismo censo y mismas columnas de `flito_soat`;
  - **no** escribe `adquirido_*`.
  Sus corridas van a una tabla propia, `flito_soat_vigencia_corridas`. Esa tabla y la del interruptor van en la misma migración aditiva, aprobada por el humano el 2026-12-03. Así las corridas de los dos procesos no se mezclan. Las pantallas, el filtro, el Excel y la Torre no cambian.
- **Un solo candado** (`flito-soat-vigencia`) para los dos procesos. Nunca consultan el RUNT a la vez, porque el breaker `runt-vehicle` es compartido con los usuarios. Si el reintento manual del detector encuentra el candado tomado por la vigencia, responde 409 `runt_ocupado`.
- **Próximo intento** (en los dos procesos). El cron sigue lanzando el reintento automático vencido del mismo día en el siguiente latido. El panel no anuncia el reintento de una corrida de otro día, y una hora ya pasada la muestra como «en los próximos minutos».

- **Dónde se configuran (D7, decisión del humano del 2026-12-03, tercera ronda).**
  - El interruptor, la hora y el reintento del detector (adendas de los bloques 3 y 5) y los de la vigencia salen de Trámites › Sincronización. Pasan a la página de Administración «Procesos automáticos» (`procesos_automaticos`, `/admin/procesos-automaticos`).
  - Tienen funciones propias, `procesos_automaticos.corridas.ver` y `procesos_automaticos.corridas.configurar`, sembradas en la 0335 a `admin` y por calco a quien tenía `tramites.sincronizacion.configurar`. Esa función vuelve a guardar solo FLIT 1 y FLIT 2.
  - Los paths `/api/flito/sync/…` no cambian. Lo anterior de esta adenda que nombre Trámites o `tramites.sincronizacion.configurar` para estos procesos queda sustituido.

Diseño: `docs/diseno/epica-14596-b6-detector-solo-solicitados-slim.md`.
