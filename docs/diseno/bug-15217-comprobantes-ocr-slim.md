# Diseño slim — Bug #15217 · Comprobantes: lectura y asociación automática (PR 1 de 2, backend)

Módulos: `flito-comprobantes` y `flito-ocr` (los `flito-*`, no los legacy). La UI manual es el PR 2; aquí
solo se deja listo su contrato (§ g). ADR: no aplica (extiende ADR-0018; no cambia sus decisiones D5/D8/D11).

## Patrón reutilizado

- Cron con candado: `modules/flito-bolsas-documentos/flito-bolsas-documentos-ocr.cron.ts` (`withLock` sobre `system_locks`).
- Auditoría de sistema: `auditar` de `flito-comprobantes.liberar-descarte.ts` (`audit_logs` con `userId: null`, `userEmail: 'sistema'`).
- Script en seco por defecto: `src/scripts/flito-bolsas-backfill-comprobantes.ts` y su runbook.
- Texto de la respuesta del modelo: unión de bloques `type === 'text'`, como `flito-dr-flit/dr-flit-ia.client.ts`.

## Hallazgos del código que condicionan el diseño

| # | Hallazgo | Consecuencia |
|---|---|---|
| H1 | `extraerEnContexto` escala si **algún** campo de escalación no es `alta`; la universal incluye VIN e ID FLIT, que un derecho casi nunca trae. Hoy casi todo comprobante paga la segunda pasada, y en empate `fusionar` prefiere Sonnet | Sin corregirlo, «leer con Haiku 5.5» sería nominal. Comprobantes usa un predicado propio (A3) |
| H2 | `extraerComprobanteUniversal` y `particionar` los usa también `flito-drives-secretarias` | Modelo y prompt nuevos entran por **opciones**; sin opciones todo queda byte a byte igual |
| H3 | `placaDesdeNombre` no ancla el patrón: un nombre como `Recibos 23072024.pdf` da `BOS230` | Función nueva estricta; `placaDesdeNombre` no se toca (la usan SOAT, impuestos y derechos) |
| H4 | `prepararAplicacion` exige `motivo` si el trámite no es el `tramite_id` **de la fila** | El reintento escribe la sugerencia antes de aplicar |
| H5 | Desaplicar devuelve la fila a `pendiente`/`leido`. Con `releer` abierto, releer la volvería a aplicar sola | Marca `bloqueado` (§ e) |
| H6 | El `UPDATE` de `releer` no condiciona a `estado = 'pendiente'` | Podría pisar una fila recién aplicada: se condiciona (§ f) |
| H7 | Con Claude caído la lectura no lanza: devuelve campos vacíos del OCR local | Releer podría borrar una lectura buena (§ f) |
| H8 | Si el dueño rechaza tras el commit (SOAT/derecho), la fila vuelve a `destino_no_admite` y la bolsa se mueve y se revierte | El reintento necesita tope de fallos (§ d) |
| H9 | `releer` no tiene limitador, y es OCR de pago | Limitador nuevo (§ f) |

## Decisiones

### a) Segunda opinión y evidencia

- **La lectura** vive en un archivo puro nuevo, `flito-ocr/flito-ocr-local-comprobantes.ts`; **la decisión de correrla**, en
  `leerSubDocumento`. Razón: es el único punto por el que pasan carga, Outlook y releer.
- **La regla** vive en `flito-comprobantes.evidencia.ts` (pura) y la consulta `decidirAutoAplicar`. Razón: carga, releer,
  reintento e informe deciden con el mismo código.
- **Se persiste en una columna nueva `evidencia` jsonb, con migración 0393.** Razón: `extraccion` se expone como
  `campos[]`, se reescribe con `confirmar` y su tipo es un catálogo cerrado de campos.

```ts
interface EvidenciaLectura {
  v: 1;
  placas: { claude: string | null; local: string | null; nombre: string | null };
  /** Universal y especializada, las dos de Claude, leyeron placas distintas. */
  claudeInconsistente: boolean;
  local: {
    estado: 'corrida' | 'no_aplica' | 'innecesaria' | 'presupuesto' | 'fallo';
    formato: 'derecho_envigado' | 'derecho_medellin' | 'impuesto_antioquia' | null;
    valor: string | null;
    valorVerificado: boolean;           // al menos 2 vías coinciden
    esPago: boolean | null;
  };
}
```

**Regla de placa** (`veredictoPlaca(evidencia, placaDelCandidato)`), solo para `derecho` e `impuesto`:

1. Fuentes = placas no nulas, normalizadas `[A-Z0-9]`. Universal y especializada de Claude cuentan como **una** fuente.
2. Dos fuentes distintas, o `claudeInconsistente` → `contradicen` → pendiente (también si otras dos coinciden).
3. Menos de dos fuentes → `insuficiente` → pendiente. El nombre solo nunca llega a dos.
4. La placa acordada debe ser la del candidato (el cruce pudo venir por ID FLIT o VIN) → si no, `contradicen`.

Si un campo lo leyó el respaldo local (Claude caído), su placa va a `placas.local`, **nunca** a `placas.claude`: si no, la
misma fuente contaría dos veces. Por eso el motor debe informar quién leyó (A2). `local + nombre` sí son dos fuentes.

**Regla de pago del impuesto** (decisión 7): exige afirmación positiva, `selloPagado = 'true'` confiable en la
especializada **o** `local.esPago = true`, y que ninguna de las dos diga `false`. `esComprobantePago` de la universal no basta.

**Contradicción de la segunda opinión en valor:** si `local.valorVerificado` y el valor difiere del de Claude → pendiente
(ver P4). Un valor local con una sola vía nunca contradice: en la muestra, 5 de las 6 lecturas con una sola vía tenían mal el valor.

### b) Cuándo correr el OCR local

Medido en la muestra: los impuestos traen texto nativo (127 de 127 páginas); los derechos son escaneados (31 de 33).
Tesseract tarda ~2 s por página y ~1,2 s amortizado con 6 a la vez (un solo worker); el pod será más lento. `pdftotext` es despreciable.

| Situación (tras leer con Claude) | Local | Razón |
|---|---|---|
| Concepto distinto de derecho/impuesto, no es pago, o placa/valor no confiables | `no_aplica` | No puede auto-aplicarse; no se gasta CPU |
| PDF con capa de texto | corre siempre | Casi gratis, y da sello y valor verificados |
| Escaneado y el nombre ya da placa | `innecesaria` | Si coincide ya hay dos fuentes; si no, ya hay contradicción |
| Escaneado sin placa en el nombre (consolidados) | Tesseract | Es la única segunda fuente posible |
| Se agotaron 60 s de Tesseract acumulados en el envío | `presupuesto` → pendiente | El cliente corta a 600 s; «Releer» lo completa |
| El local falla | `fallo` → pendiente | La segunda opinión nunca rompe la carga |

- El presupuesto es un objeto `{ restanteMs }` creado por `cargarLote` y pasado a `leerSubDocumento`; `releer` y el script usan uno por documento.
- El texto local se memoriza por documento: con Claude caído, universal, especializada y segunda opinión no repiten Tesseract.
- Se registra consumo `tesseract` con `metadatos.motivo = 'segunda_opinion'`, igual que hoy el respaldo.

### c) Placa en el nombre del archivo

- `placaEstrictaDeNombre(nombre)`: token delimitado (no precedido ni seguido de alfanumérico), `ABC123`, `ABC-123`, `ABC12D`.
  Cero o más de una placa distinta → `null`. Admite sufijo de copia (`ABC123-2`). Razón: una placa falsa no aplicaría, pero bloquearía por contradicción.
- Prefijos que no aportan: `IMG`, `DOC`, `PDF`, `REC`, `FAC`, `PAG`, `CTA`, `WHA`. Razón: `REC 001` tiene forma de placa.
- **En consolidados el nombre no es fuente.** Criterio: en carga, `documentos.length > 1`; en releer y script,
  `soporte.tipo === CONSOLIDADO_COMPROBANTES`. No sirve `paginas !== null`: un PDF de dos hojas con un solo documento sí se identifica por su nombre.

### d) Reintento

- **Cron propio**, `flito-comprobantes-reintento.cron.ts`, no enganche a `flito-sync`. Razón: el destino se abre también
  por registro manual, solicitud de SOAT/impuesto y dos fuentes FLIT distintas; un enganche cubriría solo una parte.
- **Cada 10 min**, lote 100, presupuesto de 5 min por tick, candado `flito-comprobantes-reintento` con TTL de 9 min. Razón: solo hace SQL; no llama a OCR.
- **Elegibles:** `estado = 'pendiente'`, `auto_estado = 'habilitado'`, motivo `llave_no_cruza`, `destino_no_admite` o `cruce_ambiguo` (P2), `created_at` de hace 60 días o menos (P1),
  `auto_fallos < 3`, `cruce` distinto de `manual`, sin campos con `confirmadoPor`. Todos los conceptos.
- **Orden:** `auto_evaluado_en NULLS FIRST, created_at`. Razón: rota la cola; por antigüedad pura, 100 filas que nunca cruzan taparían al resto.
- **Por fila:** reconstruir la lectura desde la BD → `cruzarLectura` → `decidirAutoAplicar` con el umbral vigente →
  - no procede: actualizar sugerencia (`tramite_id`, `cruce`, `motivo_pendiente`) y `auto_evaluado_en`;
  - procede: escribir solo `tramite_id` y `cruce` (H4), y `aplicar(…, { automatico: true })`;
  - `aplicar` lanza un **rechazo de negocio** (4xx del comprobante o de su dueño): conservar el motivo elegible y sumar `auto_fallos`; al tercero deja de intentarse (H8). `ya_resuelto` no cuenta como fallo.
  - `aplicar` lanza un **fallo nuestro** (almacenamiento, base, red, 5xx o sin clasificar): no suma (P5). Queda `auto_evaluado_en` y vuelve a la cola.
    Tras el commit `aplicar` envuelve cualquier error en un 409, así que decide su `cause`, no la clase ni el status.
    Tres fallos nuestros sin un intento que llegue al dueño entre medias cortan la corrida y quedan en el log.
  - **Espaciado por fila:** `auto_fallos_internos` cuenta los fallos nuestros seguidos, también los de una fila que ni se pudo evaluar. Desde el tercero, la fila se
    intenta una vez cada 24 h. Vuelve a 0 si el intento acaba aplicado, en espera o con rechazo de negocio. Razón: sin él, una fila con un error interno permanente se
    intentaría 144 veces al día, y cada intento puede dejar un archivo huérfano o mover y revertir la bolsa.
    Va solo en la consulta del cron: la fila sigue en el reintento y `reintentoAutomatico` no cambia.
    Se escribe al cerrar la corrida; si se cortó, no se suma, para no castigar 24 h a las primeras filas por una caída general.
- **Otro recibo igual (P6):** antes de aplicar, si existe otro comprobante `pendiente` con el mismo concepto y el mismo trámite, o la misma placa,
  ID FLIT o VIN, no se aplica ninguno. Se compara lo guardado en columnas y las llaves del trámite, normalizado a letras y dígitos.
  - Cuenta cualquier pendiente, también `auto_estado` `NULL` o `bloqueado`. No cuenta lo leído como «no es un pago» (`es_pago = false`) ni lo que no tiene concepto.
  - Conserva el motivo elegible: al descartar uno, el otro se aplica solo en la siguiente corrida.
  - Regla en `flito-comprobantes.otro-recibo.ts`. Solo la usan el reintento, el script y el listado: la carga y `releer` no cambian (P7).
- Todo `UPDATE` del reintento condiciona a `estado = 'pendiente' AND auto_estado = 'habilitado'`. No toca `updated_at` si nada cambió.
- **Idempotencia:** el candado evita trabajo doble; la garantía es el `FOR UPDATE` + `estado = 'pendiente'` que ya hace `aplicar`.
- **Apagado:** `COMPROBANTES_REINTENTO_CRON_ENABLED=1` enciende (ausente = apagado); `COMPROBANTES_AUTO_APLICAR=0` también lo detiene. Razón: mueve dinero sin nadie delante.
- **ctx:** quien cargó (`subido_por_id`, `subido_por_nombre`, rol actual de `users`), igual que la carga. La fila queda
  `aplicado_automaticamente = true`, `aplicado_por_id = NULL`. **Auditoría:** fila de sistema por comprobante aplicado; ids y concepto, sin placa.

### e) Exclusión del acumulado e informe

**`auto_estado`** (columna nueva) decide, no la fecha:

| Valor | Quién lo pone | Efecto |
|---|---|---|
| `NULL` | Todo lo anterior al despliegue, y lo que inserte un pod viejo durante el rollout | El reintento no lo ve |
| `habilitado` | `persistir`, en el INSERT; el script con el grupo `espera` | Se reintenta |
| `bloqueado` | Desaplicar a `pendiente`; la migración para los ya desaplicados | Nunca se aplica solo, tampoco al releer |

Segunda barrera: sin `evidencia`, derecho e impuesto no pasan la regla. `releer` **no** cambia `auto_estado`: releer
una fila antigua puede aplicarla en ese momento (acto humano sobre esa fila, como hoy), pero no la mete en el reintento.

**Script** `src/scripts/flito-comprobantes-pendientes.ts` (no endpoint: gasta OCR y dura minutos). Universo: `pendiente` con `auto_estado IS NULL`.

1. `--salida=<archivo>` (por defecto, en seco): descarga, relee, cruza y decide **sin escribir en `flito_comprobantes`**.
   Lo único que escribe en BD es el registro de consumo de IA. Avisa el número de documentos antes de empezar; admite `--limite`.
2. Imprime: total, conteo por motivo actual → resultado (`se_aplicaria`, `en_espera`, `no_procede` con su razón),
   por concepto con suma de valores, por antigüedad (≤30, 31-90, >90 días) y cuántos tienen otro recibo igual.
   Los que tienen otro recibo igual (P6, contra lo guardado y entre los recién releídos) van a `no_procede` con `otro_recibo_igual`.
3. El archivo lleva por fila `{ id, grupo, tramiteId, concepto, valor }` y una huella sha256. Sin placa, nombre de archivo ni emisor.
4. Tras el visto bueno: `--aplicar --lista=<archivo> --huella=<sha256> --grupos=aplicar[,espera] --usuario=<id>`.
   Relee cada fila y actúa **solo si el resultado es idéntico** (trámite, concepto y valor); si cambió, la deja intacta y la cuenta.
   - `aplicar`: guarda la lectura y aplica como automático.
   - `espera`: guarda la lectura y pone `habilitado`; desde ahí lo toma el reintento.

   La auditoría nombra al `--usuario` que autorizó.

Se relee dos veces a propósito: guardar la lectura del informe sería escribir en seco o dejar datos personales en un archivo.
Una fila aplicada, descartada o ya `habilitado` se omite, así que repetir el comando no duplica.

### f) `releer` en cualquier pendiente

- Se quita la guarda `SIN_RELECTURA`; el código se conserva en el enum (la web lo conoce). Permiso `comprobantes.comprobante.releer`: sin cambio.
- Limitador nuevo `comprobantesReleerLimiter`: 60 por usuario cada 15 min, delante del handler (H9).
- **Correcciones humanas:** los campos con `confirmadoPor` se conservan sobre la lectura nueva, en `extraccion` y `extraccion_destino`;
  con `cruce = 'manual'` se conservan también `tramite_id` y `cruce`. El motivo se recalcula con el resultado.
- **No auto-aplica** si hay campos confirmados, cruce manual o `auto_estado = 'bloqueado'`: responde 200 con la lectura nueva y la fila pendiente.
- **No degrada:** si Claude no respondió y el local no reconoce el formato, y la fila ya tenía lectura → 503 `ocr_no_disponible`, sin tocarla (H7).
- `UPDATE … WHERE id AND estado = 'pendiente' RETURNING`; cero filas → 409 `ya_resuelto` (H6).

### g) DTO para el PR 2

- `ComprobanteDetalleDto.fuentesPlaca: { claude, local, nombre, resultado } | null`, con `resultado: 'coinciden' | 'contradicen' | 'insuficiente'`;
  `null` si no hay evidencia o el concepto no es derecho/impuesto. Explica por qué quedó pendiente.
- `ComprobanteListaDto.reintentoAutomatico: boolean`: pendiente que el sistema seguirá intentando (mismas condiciones de § d). `false` si el cron o la
  aplicación automática están apagados en el ambiente, o si hay otro recibo igual.
- `ComprobanteListaDto.otroReciboIgual: boolean`: calculado al leer, sin columna ni motivo nuevos. Copy del PR 2: «Hay otro recibo de la misma placa y concepto».
  Siempre `false` para un usuario con enlace: el otro recibo puede no ser de su compañía.
- Sin motivos nuevos: un comprobante frenado por placa queda en `leido`, como hoy. El copy es del PR 2.

## Motor OCR (bloque A)

- **A1. Respuesta:** `pasada` y `particionConsolidado` unen los bloques `text`. Vale para todos los modelos y no cambia los actuales.
  **Thinking: se deja por defecto en Comprobantes, con `max_tokens` 4000 (partición 8000).** Razón: es la configuración medida
  (37 de 40 en total); apagarlo, como Dr. Flit, responde a su tope de 600 y obligaría a medir otra vez. Los demás conservan 1500 y 2000.
- **A2. `OpcionesLectura`**, último parámetro opcional de `extraer` y de los extractores que usa Comprobantes:
  `{ modelo?, maxTokens?, prompt?, debeEscalar?, lecturaLocal?, textoLocal?, alLeer?: (motor: 'claude' | 'local') => void }`.
- **A3. Escalación en Comprobantes:** escala si tipo, es-pago, concepto o valor no son `alta`, si alguna llave **con valor** no lo es,
  o si ninguna llave se leyó. VIN o ID FLIT ausentes ya no escalan (H1). El segundo modelo sigue siendo `ANTHROPIC_MODEL_SONNET`.
- **A4. Prompt:** `PROMPT_COMPROBANTE_UNIVERSAL_V2`, solo para Comprobantes; el actual sigue para `flito-drives-secretarias`.
  Ambos salen de una misma función con los fragmentos variables. Texto exacto: el de `L325_*.cmd.sh` con la sustitución de la placa de `L343_*.cmd.sh`.
- **A5. Reglas locales** (de `L343_*.cmd.sh`), entran por `lecturaLocal` y no por `camposDesdeTexto`, que comparten otros módulos y cuyo `tipoDocumento` significa otra cosa en facturas:
  - Reconocer por conceptos, no por emisor. Placa entre paréntesis (derechos) o tras `PLACA` (impuesto).
  - Valor: total, suma de conceptos y valor en letras (derechos); total y código de barras (impuesto). Dos vías → `alta`; una → `media`.
  - Pago: `RECIBO DE CAJA` o `FACTURA CANCELADA` → `true`, si no `null` (derechos); `PRESENTADAS Y PAGADAS` → `true`, si no `false` (impuesto).
  - Formato no reconocido → todo `null`, como hoy.

## Contrato y entorno

| Variable | Defecto | Uso |
|---|---|---|
| `ANTHROPIC_MODEL_COMPROBANTES` | `claude-haiku-5-5` | Universal, especializadas y partición, solo desde Comprobantes. Tarifa ya cargada (0306) |
| `COMPROBANTES_REINTENTO_CRON_ENABLED` | apagado | `1` enciende el reintento |

- `POST /:id/releer`: acepta cualquier pendiente; añade 429; deja de emitir 409 `sin_relectura`.
- `GET /` y `GET /:id`: los dos campos de § g. Regenerar con `npm run contrato:generar`. Sin rutas nuevas.

## Migración `0393_flito_comprobantes_evidencia_reintento.sql`

```sql
ALTER TABLE flito_comprobantes
  ADD COLUMN IF NOT EXISTS evidencia jsonb,
  ADD COLUMN IF NOT EXISTS auto_estado varchar(12),
  ADD COLUMN IF NOT EXISTS auto_evaluado_en timestamptz,
  ADD COLUMN IF NOT EXISTS auto_fallos smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS auto_fallos_internos smallint NOT NULL DEFAULT 0;
-- CHECK flito_comprobantes_auto_estado_chk: auto_estado IS NULL OR auto_estado IN ('habilitado','bloqueado')
--   (dentro de DO $$ con pg_constraint, como la 0378).
CREATE INDEX IF NOT EXISTS idx_flito_comprobantes_reintento
  ON flito_comprobantes (auto_evaluado_en NULLS FIRST, created_at)
  WHERE estado = 'pendiente' AND auto_estado = 'habilitado';
UPDATE flito_comprobantes SET auto_estado = 'bloqueado'
  WHERE estado = 'pendiente' AND auto_estado IS NULL AND detalle_pendiente LIKE 'Desaplicado:%';
```

`auto_estado` sin DEFAULT y sin backfill a `habilitado`: es lo que excluye el acumulado. Confirmar que 0393 sigue libre al integrar.

## Archivos por bloque (todo `danny`, en serie A → B → C → D, un solo PR)

Rutas bajo `apps/api/src/` salvo indicación.

| Bloque | Crear | Modificar |
|---|---|---|
| **A · Motor** | `modules/flito-ocr/flito-ocr-local-comprobantes.ts` | `modules/flito-ocr/flito-ocr.service.ts`, `modules/flito-ocr/flito-ocr.prompts.ts`, `config/env.ts`, `modules/ai/anthropic-health.ts` (clave `comprobantes`, ya deduplica), `apps/api/.env.example` |
| **B · Regla, carga, releer** | `db/migrations/0393_…sql`, `modules/flito-comprobantes/flito-comprobantes.evidencia.ts`, `modules/flito-comprobantes/flito-comprobantes.relectura.ts` (recibe `releer` y expone `leerDeNuevo` / `guardarRelectura`) | `db/schema/flito-comprobantes.ts`, `flito-comprobantes.{ocr,auto,carga,service,desaplicar,routes}.ts`, `shared/middleware/rateLimiter.ts`, `packages/shared-types/src/flito-comprobantes.ts`, `contracts/openapi/flito-api.v1.yaml` (generado) |
| **C · Reintento** | `modules/flito-comprobantes/flito-comprobantes.reintento.ts`, `…/flito-comprobantes-reintento.cron.ts` | `server.ts` (start y stop) |
| **D · Acumulado** | `scripts/flito-comprobantes-pendientes.ts`, `docs/arquitectura/runbook-bug-15217-pendientes.md` | — |

`flito-comprobantes.aplicar.ts` no cambia. Al añadir los dos campos al DTO, revisar por `grep` los objetos literales de `apps/web` (mocks de `e2e/`).
`package-lock.json` aparece modificado en el worktree: no es de este cambio, no commitearlo.

## Pruebas P1 (`apps/api/__tests__/`)

| Archivo | Casos |
|---|---|
| `services/flito-ocr-local-comprobantes.test.ts` (nuevo) | Tres formatos con texto sintético; dos vías → `alta`, una → `media`; sin sello → pago `false`; acta → todo `null`; valor en letras |
| `services/flito-ocr.universal.test.ts` | Respuesta `[thinking, text]` se lee; sin opciones, modelo, prompt, tope y escalación no cambian; con opciones, VIN/ID FLIT ausentes no escalan y una llave dudosa sí |
| `services/flito-comprobantes.evidencia.test.ts` (nuevo) | Tabla de § a: cada par coincide; solo nombre; dos coinciden y la tercera contradice; Claude inconsistente; placa distinta del candidato. Nombre: `Recibos 23072024`, `REC 001`, `ABC123-2`, dos placas |
| `services/flito-comprobantes.ocr.test.ts` | Tabla de § b: cuándo corre el local; consolidado ignora el nombre; presupuesto agotado; local que falla no rompe; Claude caído no ocupa la fuente `claude` |
| `services/flito-comprobantes.auto.test.ts` (nuevo) | Derecho e impuesto exigen dos fuentes; SOAT y logística se aplican sin evidencia; liquidación con `esComprobantePago = true` y sin sello no aplica; valor local verificado distinto no aplica |
| `services/flito-comprobantes.carga.test.ts` | El INSERT lleva `evidencia` y `habilitado`; el recibo de derecho con dos fuentes termina aplicado |
| `services/flito-comprobantes.releer.test.ts` | Cualquier motivo relee (reemplaza AC9-M3); conserva confirmados y cruce manual; `bloqueado` no aplica; Claude caído no borra la lectura; carrera → 409; 429; no cambia `auto_estado` |
| `services/flito-comprobantes.reintento.test.ts` (nuevo) | Aplica al aprobarse el trámite, sin llamar a OCR; no aplica sin aprobar; `NULL` y `bloqueado` no entran en el `WHERE`; sugerencia antes de `aplicar`; tres fallos y para; `ya_resuelto` no cuenta; ambos interruptores; candado tomado |
| `services/flito-comprobantes-desaplicar.test.ts` | Desaplicar a pendiente deja `bloqueado` |
| `scripts/flito-comprobantes-pendientes.test.ts` (nuevo) | En seco, cero escrituras en `flito_comprobantes`; salida sin placa ni nombre de archivo; huella distinta aborta; resultado cambiado no aplica; competidores a `no_procede`; repetir no duplica |
| `db/migracion-0393.test.ts` (nuevo) | Dos veces sin error; fila previa queda `NULL`; desaplicada queda `bloqueado`; CHECK |

Mutantes para `max` (tope 3): quitar la exigencia de la segunda fuente; aceptar `auto_estado NULL` en el reintento; omitir el sello en impuesto.

## Riesgos

1. **Las especializadas y la partición no se han medido con Haiku 5.5**, solo la universal en una pasada. Antes del PR, correr la muestra
   completa por `leerSubDocumento` (impuestos: sello; derechos: placa y valor). Si una especializada empeora, avisar: no cambiar el modelo en silencio.
2. **Sin encender la variable en cada ambiente, el reintento no funciona.** Es un cambio de configuración aparte del PR.
3. **Tesseract en el pod** puede ser más lento que lo medido; el tope de 60 s acota la carga a costa de más pendientes. Vigilar `estado = 'presupuesto'`.
4. Un consolidado escaneado depende de que Tesseract lea bien la placa; si la lee mal, queda pendiente (falla hacia el lado seguro).
5. La evidencia repite la placa, que ya está en `placa_leida` y `extraccion`; no sale en listados ni logs.

## Decisiones de producto (David, 2026-12-22)

| # | Decisión | Efecto |
|---|---|---|
| P1 | El reintento dura **60 días desde la carga** (`created_at`); después, solo manual | Bloque C: condición en el `WHERE`. `reintentoAutomatico` del DTO usa la misma ventana |
| P2 | `cruce_ambiguo` **también se reintenta** y se aplica solo si **exactamente un** trámite admite el concepto; si admiten varios, sigue pendiente | Bloque C: tercer motivo elegible, junto a `llave_no_cruza` y `destino_no_admite` |
| P3 | Una persona **sí** puede aplicar a mano como pago una liquidación sin sello, **escribiendo el motivo**, que queda en la auditoría | PR 2 (UI y guarda del API). Lo automático nunca la aplica |
| P4 | Valor local verificado por dos vías y distinto al de Claude → **pendiente** | Bloque B, como está en § a |
| P5 | Un **fallo nuestro no gasta intento** del reintento; solo el rechazo de negocio | Bloque C, § d |
| P6 | Con **dos recibos de la misma placa y concepto** pendientes, el reintento no aplica ninguno: decide una persona | Bloques C y D, § d y § e. DTO `otroReciboIgual` |
| P7 | La regla de P6 **solo cubre el reintento y el script**: la carga y «Releer» se quedan como están | Sin cambio de código. No hay doble pago: tras el primero, el dueño ya no admite el segundo. Extenderla haría que un pendiente viejo mal leído frenara a un recibo nuevo correcto |
