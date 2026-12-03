# UX slim — Condición de envío del impuesto: «No aplica», «Verificar», «Sin factura» (Épica #14713, bloque 1)

> Modo **slim**: extiende dos pantallas que ya existen, sin rutas ni `PageSlug` nuevos. Público: **operador
> interno** (Operaciones / gestión de impuestos). Módulos: **FLITO** (`flito-impuestos`, `flito-tramites`).
> Diseño técnico de origen: `docs/diseno/epica-14713-impuestos-motos-servicio-publico.md` §2.
> Mockup: `docs/ux/mockups/epica-14713-no-aplica-verificar.html` (lo genera el hilo con el brief del final).

Reglas cerradas por el humano (no se reabren aquí): la condición se **calcula en cada lectura** (no es un estado
del impuesto); `no_aplica` y `verificar` y `sin_factura` **bloquean el envío**; la casilla sigue marcable; la barra
no cuenta las no habilitadas; el lote mixto envía solo las habilitadas y dice por qué quedaron fuera; en Gestión
de trámites el «Solicitar» desaparece y se ve el motivo.

> **Ajuste del humano tras ver la maqueta (2026-12-03) — manda sobre el resto de este documento.**
> La regla va **antes** de solicitar: si el vehículo es moto ≤125 cc o de servicio público, el impuesto **no se
> solicita**, y el trámite «no llega a impuesto». Por eso:
> - La **cola de Impuestos nunca muestra** los `pendiente` con condición distinta de `habilitado` (exclusión siempre
>   en el servidor; ADR-0056 decisión 3). Quedan **retiradas** las superficies 1–5 de la tabla de abajo: no hay chip
>   de condición en la cola, ni desglose en la barra, ni cambio de «Listos para enviar», ni aviso en el detalle del
>   impuesto. `puedeEnviarFila` no cambia.
> - «No aplica», «Verificar» y «Sin factura» se ven **solo en Gestión de trámites** (superficies 6, 7 y 8), sin
>   «Solicitar».
> - Única huella en la cola: si `POST /impuestos/enviar` excluye alguno por una carrera (el dato cambió en FLIT entre
>   la lectura y el envío), toast `toastOk` cerrable: «{n} impuesto(s) no se enviaron: sus datos cambiaron en FLIT.
>   Míralos en Gestión de trámites.» y la cola se refresca.
> - Servicio que no solicita impuesto: **servicio público** (confirmado).
> - Preguntas abiertas 1 y 2 de abajo: **cerradas** (1 la supera este ajuste; 2 queda como recomendó UX).

---

## Superficie tocada

| # | Superficie | Archivo | Qué cambia |
|---|---|---|---|
| 1 | Cola de Impuestos, celda **Estado** | `components/flito/impuestos/ImpuestosColumnas.tsx` | En una fila `pendiente` no habilitada, el chip de condición **sustituye** al chip «Pendiente» y debajo va el motivo |
| 2 | Cola de Impuestos, **barra de selección** | `pages/FlitoImpuestos.tsx` (`BarraSeleccion`, `puedeEnviarFila`) | `puedeEnviarFila` exige además `condicion === 'habilitado'`; la línea de desajuste dice por qué quedan fuera |
| 3 | Cola de Impuestos, **resultado del envío** | `pages/FlitoImpuestos.tsx` | Toast cerrable con las que quedaron fuera (además del `AvisoAnalisis` que ya existe para las enviadas) |
| 4 | Cola de Impuestos, vista **«Listos para enviar»** | `pages/FlitoImpuestos.tsx` (`PRESETS`) | Cambia la descripción (o el filtro, si llega R4) |
| 5 | Detalle del impuesto, zona 2 «aviso contextual» | `components/flito/DetalleImpuesto.tsx` | Frase de detalle de la condición + dato de cilindraje |
| 6 | Gestión de trámites, celda **Impuesto** | `components/flito/tramites/CeldasTramite.tsx` (`CeldaImpuesto`) | Chip de condición en vez de «Pendiente», motivo en la línea de abajo, **sin** «Solicitar» |
| 7 | Gestión de trámites, **detalle** (lateral y botones) | `tramites/detalle/PanelEstadoTramite.tsx`, `ModalDetalleTramite.tsx` | Chip + frase de detalle en «Impuestos»; se ocultan «Solicitar Impuestos» y «Solicitar ambos» |
| 8 | Gestión de trámites, **resultado del lote** | `tramites/ModalResultadoTramites.tsx` (`DetalleImpuestos`) | Tres líneas nuevas, una por condición |

Componente nuevo y único: **`ChipCondicionImpuesto`** en `components/flito/impuestos/`, hermano de
`ChipEstadoImpuesto` y con el mismo mecanismo (`registrarEstados` + `StatusChip` + `IconoEstado`). No es un patrón
visual nuevo: es el chip del kit con tres claves más. Ver «Chip: tono, glifo y contraste».

**Cuándo se pinta la condición:** solo si el impuesto está en `pendiente`, el trámite está vigente y el concepto
no está autogestionado. Es el único caso en que la condición decide algo (el envío). En `solicitado`,
`con_novedad`, `pagado` y `descartado` la fila se ve **exactamente como hoy**, aunque la moto sea de 110 cc: un
impuesto ya enviado o pagado no se reetiqueta como «No aplica» (sería decir que el pago estuvo mal, y eso no lo
decide esta pantalla). El gestor no ve nunca la condición: los `pendiente` quedan fuera de su frontera (CA-10).

---

## Delta de claridad (qué se ve / qué se calla)

**Qué vino a hacer el operador:** mandar al gestor los impuestos pendientes. La pregunta de cada fila es
«¿esta la puedo enviar?». Hoy la fila dice «Pendiente» a todo, incluida la moto de 110 cc que nunca se va a
enviar y la que no tiene factura; el operador solo lo descubre si el envío falla o no pasa nada.

**Qué se ve primero (en la fila):** el chip responde la pregunta. «Pendiente» = se puede enviar. «No aplica»,
«Verificar» o «Sin factura» = no se envía, y la línea de abajo dice por qué o qué falta.

**Por qué el chip sustituye a «Pendiente» y no se suma:** dos chips («Pendiente» + «No aplica») se contradicen
—«pendiente» promete trabajo y «no aplica» lo niega— y en Gestión de trámites romperían la regla de celda de la
Épica #14707 (R5: un chip y, como mucho, una cosa más). El estado guardado sigue siendo `pendiente`: el embudo
«Pendiente» las sigue contando y filtrando, y el detalle lo dice. Lo que cambia es el rótulo de la fila.

**Qué se calla y dónde vive:**

| Dato | Fila | Detalle |
|---|---|---|
| Motivo corto (una frase) | Sí, bajo el chip | Sí, en la frase de detalle |
| Cilindraje | **Solo** en «No aplica» por moto ≤125 cc, junto al chip | Siempre que la condición sea de moto («No aplica» moto, «Verificar») |
| Tipo de servicio | No (el chip + motivo «Servicio público…» ya lo dicen) | Ya está en la línea del vehículo (`textoServicioVehiculo`) |
| Clase del vehículo | No | No (el motivo dice «Moto») |
| Valor crudo del cilindraje inválido («abc», vacío) | No | Sí, en «Verificar», para que el operador sepa qué corregir en FLIT |

**Densidad:** la fila **no gana columnas ni chips**: el chip de condición ocupa el sitio del de «Pendiente» y el
motivo ocupa la línea que en las filas `pendiente` hoy está vacía (la certificación RUNT solo aparece en
`solicitado` en adelante). En la cola, densidad **sin cambio** por fila.

**Donde sí empeora (pregunta al PO, ver R4):** la vista «Listos para enviar» filtra solo por `pendiente`. Con la
regla nueva, las motos ≤125 cc y los de servicio público **se quedan en `pendiente` para siempre** y van a llenar
esa vista de filas que no se pueden enviar. Sin un filtro de servidor por condición, «Listos para enviar» deja de
ser verdad.

---

## Wireframe de la fila (ASCII) — cola de Impuestos, celda Estado

Columnas de la cola (sin cambio): `☐ · Vehículo · Estado · Compañía · Gestiona · Solicitado · Pagado · Valor · ⋯`.
Solo cambia la celda **Estado** de las filas `pendiente`. Placas y números ficticios.

```
☐ │ Vehículo                 │ Estado                                     │ Compañía      │ Gestiona …
──┼──────────────────────────┼────────────────────────────────────────────┼───────────────┼───────────
☐ │ QWE12A                   │ [⏸ Pendiente]                              │ Motos Andinas │ Medellín
  │ 9FB0000000000001         │                                            │               │ Gestor del org.
  │ Trámite FLIT 400101      │                                            │               │
──┼──────────────────────────┼────────────────────────────────────────────┼───────────────┼───────────
☐ │ ABC12D                   │ [— No aplica]  110 cc                      │ Motos Andinas │ Medellín
  │ 9FB0000000000002         │ Moto ≤125 cc: no se solicita impuesto      │               │ Gestor del org.
  │ Trámite FLIT 400102      │                                            │               │
──┼──────────────────────────┼────────────────────────────────────────────┼───────────────┼───────────
☐ │ TUV345                   │ [— No aplica]                              │ Taxis del Sur │ Cali
  │ 9FB0000000000003         │ Servicio público: no se solicita impuesto  │               │ Gestor del org.
  │ Trámite FLIT 400103      │                                            │               │
──┼──────────────────────────┼────────────────────────────────────────────┼───────────────┼───────────
☐ │ XYZ98E                   │ [! Verificar]                              │ Motos Andinas │ Bogotá
  │ 9FB0000000000004         │ Moto sin cilindraje válido: corregir en    │               │ Gestor del org.
  │ Trámite FLIT 400104      │ FLIT                                       │               │
──┼──────────────────────────┼────────────────────────────────────────────┼───────────────┼───────────
☐ │ LMN678                   │ [▤ Sin factura]                            │ Autos Norte   │ Bogotá
  │ 9FB0000000000005         │ Se envía cuando FLIT tenga la factura de   │               │ Gestor del org.
  │ Trámite FLIT 400105      │ venta                                      │               │
```

- `[ ]` = `StatusChip` (etiqueta con punta del kit). El glifo va dentro del chip, `aria-hidden`.
- «110 cc» va **en la misma línea del chip**, `text-xs tabular-nums`, color `--color-text-secondary`. No es un
  segundo chip.
- El motivo es `text-xs`, color `--color-text-secondary`, **sin truncar** (son frases fijas y cortas) y envuelve
  como mucho a dos líneas. No va en rojo: no es un error, y el tono del chip ya marca la atención.
- Los demás chips de la pila de Estado (`ChipSinGestion`, «Diferencia de valor», `ChipDocumentos`) no aplican a un
  `pendiente`; si alguno llegara a coincidir (p. ej. `ChipDocumentos` con liquidación cargada), se queda en la misma
  fila de chips que envuelve, como hoy.

### Celda Impuesto en Gestión de trámites

Misma lógica, respetando R5 (chip + una cosa más). En esa celda los chips van **sin glifo**, como sus vecinos
(`CeldaConcepto`): se calca la celda, no la cola.

```
 Impuesto (habilitado)          Impuesto (No aplica, moto)        Impuesto (Verificar)
 [● Pendiente]                  [● No aplica]  110 cc             [● Verificar]
 ( Solicitar )                  Moto ≤125 cc: no se solicita      Moto sin cilindraje válido:
                                impuesto                          corregir en FLIT

 Impuesto (No aplica, público)  Impuesto (Sin factura)
 [● No aplica]                  [● Sin factura]
 Servicio público: no se        Se envía cuando FLIT tenga la
 solicita impuesto              factura de venta
```

- Sin «Solicitar» en las cuatro no habilitadas. Lo que lo sustituye es el motivo; **no** un botón deshabilitado
  (un botón que no puede actuar es peor que su ausencia; mismo criterio que `BarraTablaTramites`).
- El motivo deja de usar el `max-w-[12rem] truncate` del motivo de novedad: aquí se permite envolver a dos líneas
  (`max-w-[14rem]`), porque truncar «Moto ≤125 cc: no se solicita impuesto» lo deja en «Moto ≤125 cc: no se
  sol…» y se pierde lo que importa.
- Precedencia dentro de la celda (sin cambio para lo existente): trámite no vigente → «Descartado»/histórico ·
  autogestionado → «Impuestos autogestionado» · sin registro → «Sin registro» · `descartado` → «Descartado» ·
  **`pendiente` no habilitado → condición** · resto → como hoy.

---

## Chip: tono, glifo y contraste

| Condición | Rótulo del chip | `ChipTone` → tono kit | Glifo (cola y detalle) | Clave en `registrarEstados` |
|---|---|---|---|---|
| `no_aplica` | **No aplica** | `neutral` → `neutro` | `menos` | `impuesto-no_aplica` |
| `verificar` | **Verificar** | `warning` → `warn` | `exclamacion` | `impuesto-verificar` |
| `sin_factura` | **Sin factura** | `warning` → `warn` | `documento` | `impuesto-sin_factura` |

- **Por qué esos tonos:** «No aplica» es un cierre, no un trabajo pendiente: el neutro del kit, el mismo de
  «Descartado» (que también comparte `menos`: los dos dicen «aquí no hay nada que hacer», y el texto los separa;
  nunca coinciden en la misma fila porque `descartado` gana). «Verificar» y «Sin factura» bloquean hasta que algo
  cambie: `warn`. Se distinguen entre sí por texto y glifo, no solo por color. **No** `danger`: rojo es «Con
  novedad», un rechazo del gestor; usarlo aquí diluiría la señal.
- **No `info`/azul:** el azul es «Solicitado» y el único par con waiver (`etiqueta/info`, ADR-0050). Ninguno de los
  tres chips nuevos usa el azul, así que **ninguno entra en `scripts/contraste-waivers.json`**: todos deben dar
  ≥ 4.5:1 de texto en claro y en oscuro.
- **Contraste:** `neutro` y `warn` son tonos que el kit ya pinta (`styles/kit/kit-react.css`) y que ya mide
  `npm run check:contraste` en los dos temas (están en uso: «Pendiente», «Descartado», «Incompleta», «Diferencia de
  valor»). No se crea ningún token ni color. Ningún HEX en el código.
- **Texto del motivo y del cilindraje:** `--color-text-secondary` (no `--color-text-tertiary`, que es el tenue de
  «Descartado» y está pensado para lo que ya no importa; el motivo sí importa). Si `check:contraste` no cubre
  `secondary` a 12 px sobre la superficie de la tabla en oscuro, el frontend lo mide y lo declara.
- El glifo es decorativo (`aria-hidden`); el estado lo dice el texto del chip.

---

## Estados (4) + copy

Solo cambian donde se tocan. Lo que no cambia, se dice.

| Estado | Cola de Impuestos | Gestión de trámites |
|---|---|---|
| **Cargando** | No cambia: el esqueleto de `DataTable` con las mismas columnas. La condición llega en la misma respuesta de la cola: no hay un segundo cargando por fila. | No cambia. |
| **Error (con reintento)** | No cambia: error de la tabla con «Reintentar» (`onRetry={refrescar}`). Fallo total del envío: el `InlineAlert` que ya existe sobre la cola (sin cambio). | No cambia: error de la tabla y `errorAccion` del lote. |
| **Vacío** | Sin cambio en los vacíos genéricos. **Solo si llega R4** («Listos para enviar» filtra por condición): «No hay impuestos listos para enviar. Los Pendientes que no aplican, por verificar o sin factura no salen en esta vista: quita la vista para verlos.» (la cola tutea: se calca). | No cambia. |
| **Lleno** | Filas como en el wireframe. | Celdas como en el wireframe. |

### Barra de selección de la cola (lote mixto)

`puedeEnviarFila = esOperaciones && estado === 'pendiente' && condicion === 'habilitado'`. Con eso, los botones
que ya existen cuentan solo las habilitadas: `Enviar al gestor (3 de 8)` / `Gestionar en Operaciones (3 de 8)`.
Los dos destinos excluyen lo mismo (la regla vive en `enviarAlGestor`, que es el único punto de control para ambos).

La **primaria no cambia**: «Enviar al gestor (n)» sigue siendo la única con peso de primaria en la barra
(«Gestionar en Operaciones» sigue secundaria).

Línea de desajuste (bajo «N seleccionado(s)», `span.block`, la que ya existe). Se reescribe así:

| Caso | Copy |
|---|---|
| Hay enviables y otras quedan fuera por condición | «De las 8 filas marcadas, 3 se envían. Quedan fuera por su condición: 2 No aplica · 1 Verificar · 2 Sin factura.» |
| Ninguna enviable; alguna marcada es `pendiente` con condición | «Ninguna de las 3 filas marcadas se puede enviar: 2 No aplica · 1 Sin factura.» (hoy este caso no muestra nada porque `desajuste` exige al menos una acción: hay que ampliar la condición) |
| Sigue como hoy | La frase de certificación y «Descargar soportes usa las 8.» se añaden detrás, igual que ahora |

- Los rótulos van con el **mismo texto del chip** («No aplica», «Verificar», «Sin factura») para que el operador
  los encuentre en la tabla. Solo se nombran los que tienen conteo > 0.
- Las filas marcadas que no son `pendiente` (p. ej. solicitadas para certificar) **no** se desglosan aquí: siguen
  como hoy.

### Resultado del envío (notificación)

| Situación | Patrón | Copy |
|---|---|---|
| Se enviaron N > 0 | **Aviso en página** que ya existe (`AvisoAnalisis`): es estado persistente (el análisis sigue corriendo). Sin cambio. | Sin cambio («3 impuestos enviados al gestor. 3 quedan en análisis…») |
| Quedaron fuera M > 0 (las marcadas no habilitadas **más** las que el servidor excluyó por dato cambiado entre la lectura y el envío) | **Toast** `toastOk(…, { id: 'impuestos-fuera', duracionMs: 8000 })`: cerrable, `role="status"`, una frase. No es un error: no `toastError`. | «5 impuestos no se enviaron: 2 no aplican, 1 por verificar y 2 sin factura de venta. Cada fila dice el motivo.» |
| Todo el lote quedó fuera en el servidor (N = 0) | Solo el toast (el `AvisoAnalisis` no se pinta con N = 0) y la cola se refresca | El mismo copy del toast |
| Fallo del envío (red, 500) | Sin cambio: `InlineAlert` sobre la cola | Sin cambio; nunca el error crudo |

Por qué toast **y** aviso no es «los dos por costumbre»: dicen cosas distintas. El aviso es el estado que sigue
siendo cierto (las enviadas están en análisis); el toast es el resultado puntual de la exclusión. Lo persistente
de las excluidas ya está en su propia fila (chip + motivo), así que no se repite en un aviso.

En singular: «1 impuesto no se envió: no aplica.» / «…: está por verificar.» / «…: no tiene factura de venta.»

### Gestión de trámites: resultado del lote

Aquí el resultado de «Solicitar Impuestos» / «Solicitar ambos» ya va en `ModalResultado` (cerrable, «Entendido»).
Se calca ese patrón: **no** se añade toast (sería duplicar). Tres líneas nuevas en `DetalleImpuestos`, tono del
punto entre paréntesis:

| Línea (solo si n > 0) | Tono del punto |
|---|---|
| «{n} no aplican (moto ≤125 cc o servicio público): no se solicitan.» | `neutral` |
| «{n} por verificar: falta un cilindraje válido de la moto en FLIT.» | `warning` |
| «{n} sin factura de venta: se envían cuando FLIT la tenga.» | `warning` |

La línea existente «{n} no enviables: autogestionados o no están en Pendiente.» **ya no debe contar** estos tres
grupos (R3). El vacío «Ningún trámite tenía impuesto por enviar.» se muestra solo si todos los contadores son 0.

---

## Tabla de copys final

| Condición | Chip | Motivo (fila, bajo el chip) | Detalle (zona de aviso del detalle) | Dato extra en el detalle |
|---|---|---|---|---|
| `no_aplica` · moto ≤125 cc | No aplica | Moto ≤125 cc: no se solicita impuesto | No se envía al gestor: cilindraje ≤125 cc. | «Cilindraje en FLIT: 110 cc» (y «110 cc» junto al chip en la fila) |
| `no_aplica` · servicio público | No aplica | Servicio público: no se solicita impuesto | No se envía al gestor: servicio público. | — |
| `verificar` | Verificar | Moto sin cilindraje válido: corregir en FLIT | No se envía al gestor hasta corregir el cilindraje de la moto en FLIT. La siguiente sincronización lo habilita. | «Cilindraje en FLIT: 0» · «Cilindraje en FLIT: sin dato» · «Cilindraje en FLIT: “abc”» (el valor crudo, entre comillas) |
| `sin_factura` | Sin factura | Se envía cuando FLIT tenga la factura de venta | No se envía al gestor: el trámite no tiene factura de venta en FLIT. La siguiente sincronización lo habilita cuando FLIT la tenga. | — (la fila «Factura de venta: Sin factura en FLIT» de los datos ya existe) |
| `habilitado` | (Pendiente, sin cambio) | — | — | — |

Notas de copy:
- Las cuatro frases de motivo son **impersonales**: no fuerzan «tú» ni «usted», así que encajan en la cola
  (tutea) y en Gestión de trámites sin mezclar tratamientos. Las frases del toast y de la barra, también.
- «Verificar», no «Revisar» (decisión 5 de la Épica: no chocar con Revisiones del OCR). Ningún copy de esta
  entrega dice «revisar».
- «Sin factura» y no «Sin factura de venta» en el chip, por ancho; el motivo y el detalle sí dicen «factura de
  venta» (glosario).
- «Gestor» y «sincronización» ya son vocabulario de esta cola (`docs/dominio.md`). No se dice «sync».
- El motivo de «Sin factura» dice **qué sigue** (se envía cuando…), no repite el chip.
- El motivo de «Verificar» dice **qué hacer** (corregir en FLIT): es la única condición que pide acción humana.

### Detalle del impuesto (cola) — dónde va

En `DetalleImpuesto`, zona 2 del lateral («aviso contextual», orden de `flito-soat-impuestos-patron-unificado.md`
§4.1): un aviso en página (`role="status"`, tarjeta del kit con borde de tono) con el chip, la frase de detalle y,
si aplica, el dato de cilindraje. Tono del aviso = tono del chip. Si el estado no es `pendiente`, no se pinta.

### Detalle del trámite (Gestión de trámites)

- `PanelEstadoTramite`, fila «Impuestos»: `ChipCondicionImpuesto` (con glifo, como el `ChipEstadoImpuesto` que ya
  pinta ahí) y debajo la frase de **detalle** en `text-xs` `--color-text-secondary`. El panel sigue sin botones.
- `ModalDetalleTramite`, bloque de botones: con condición ≠ `habilitado` se ocultan **«Solicitar Impuestos»** y
  **«Solicitar ambos»** («ambos» solo mandaría el SOAT y el nombre mentiría; para eso está «Solicitar SOAT», que
  se queda). Mismo criterio que la celda: ausencia, no botón deshabilitado.

---

## Responsive + feedback del delta

**Móvil (<`lg`):**
- Cola: la tabla conserva el scroll horizontal del kit (`DataTable`); la celda Estado no gana ancho fijo. El chip
  y «110 cc» envuelven como la fila de chips de hoy (`flex-wrap`); el motivo envuelve a dos líneas como máximo.
- Barra de selección: los botones ya envuelven (`flex flex-wrap`); la línea de desajuste es un bloque que envuelve
  bajo «N seleccionado(s)». Sin `min-w` nuevo.
- Toast: el del kit, mismo comportamiento en móvil.
- Gestión de trámites: la celda Impuesto usa `max-w-[14rem]`, que cabe en la columna de la tabla con scroll; el
  panel lateral del detalle ya pasa debajo del contenido en móvil (sin cambio).

**Feedback de interacción:**
- El delta **no añade controles**. Los chips y el motivo **no** son interactivos y **no** llevan hover (darles hover
  diría «púlsame» sin que pase nada).
- La casilla de las filas no habilitadas sigue marcable, con el mismo hover/foco que hoy.
- Los botones de la barra (`GradientButton`) y el ✕ del toast (`kit-aviso__cerrar`) ya traen hover y foco del kit:
  sin cambio.
- Al desaparecer «Solicitar» de una celda no queda un hueco interactivo: el motivo ocupa su lugar.

---

## Permiso / slug

Sin cambios.
- Cola: ruta `/flito/impuestos`, `PageSlug` `flito_impuestos`. Envío y selección para enviar:
  `impuestos.tramite.enviar` (`esOperaciones`). El gestor no ve la condición (no ve `pendiente`).
- Gestión de trámites: ruta `/flito/tramites`, `PageSlug` `flito_tramites`; «Solicitar» con los permisos que ya
  cuelgan de `onSolicitar` / `acciones.impuestos`.
- Roles: los de `USER_ROLES`; no se usa `operaciones` (fusionado en `admin`).
- PII: ninguna nueva. Cilindraje y tipo de servicio no son datos personales. Nada en la URL.

---

## Datos — requerimientos para architecture/backend (no inventar endpoints)

| # | Qué | Dónde | Obligatorio |
|---|---|---|---|
| R1 | `condicion: 'habilitado' \| 'no_aplica' \| 'verificar' \| 'sin_factura'`, `motivoCondicion: 'servicio_publico' \| 'moto_bajo_cilindraje' \| null`, `cilindraje: string \| null` (crudo, para el detalle de «Verificar» y el «110 cc») | `ImpuestoItem` (cola `GET /api/flito/impuestos`), detalle `GET /api/flito/impuestos/:id`, `TramiteFila.impuesto` (cola de trámites) — vía `packages/shared-types` | Sí |
| R2 | Respuesta de `POST /api/flito/impuestos/enviar` con `excluidos: Array<{ id, condicion, motivoCondicion }>` (el diseño ya dice «devuelve el motivo por id») | `flito-impuestos` | Sí |
| R3 | `ResImpuestos` de `solicitar-impuestos` y `solicitar-ambos` con `noAplica`, `verificar`, `sinFactura` (contadores), **fuera** de `noEnviables` | `flito-tramites` | Sí |
| R4 | Filtro de servidor por condición en la cola, para que «Listos para enviar» = `pendiente` + `habilitado` | `GET /api/flito/impuestos` | **Pregunta al PO** (abajo) |
| R5 | Precedencia de la función pura cuando concurren varias: **`no_aplica` (servicio público, luego moto) > `verificar` > `sin_factura`** | `elegibilidadImpuesto` | Sí (ver nota) |

**Nota R5:** la tabla de §2.1 del diseño pone `sin_factura` primero. Si eso es precedencia, una moto de 110 cc sin
factura se vería «Sin factura» con el motivo «Se envía cuando FLIT tenga la factura de venta», y la promesa sería
falsa: al llegar la factura pasaría a «No aplica». La fila tiene que decir primero la respuesta final. No cambia
ninguna regla cerrada (las cuatro siguen bloqueando); solo qué motivo se muestra cuando hay dos.

---

## Preguntas abiertas (no bloquean la maqueta; sí la HU de frontend)

1. **R4 — «Listos para enviar».** ¿Se pide el filtro de servidor por condición? Recomendación: **sí**; las motos
   ≤125 y los de servicio público no salen nunca de `pendiente` y van a llenar la vista del día. Si es **no**, la
   descripción del preset cambia a: «Pendientes; cada fila dice si no se envía y por qué.» y la vista deja de
   garantizar que todo lo que muestra se puede enviar.
2. **Barra de Gestión de trámites.** «Solicitar Impuestos (n)» cuenta hoy trámites *accionables* (Asignado con
   empresa y secretaría), con un único conteo compartido por SOAT, Impuestos, ambos y Entregar; ya hoy no descuenta
   los impuestos ya solicitados. La regla «la barra no cuenta las no habilitadas» la aplico a la **cola de
   Impuestos**, cuyo conteo sí es por impuesto. En trámites recomiendo **dejar el conteo como está** y reportar en
   `ModalResultado` (arriba). Si el PO quiere que también allí descuente, el botón tendría su propio conteo
   («Solicitar Impuestos (3 de 8)») distinto del de los otros tres botones: confirmarlo.

---

## Accesibilidad

- Chip: texto visible = nombre accesible; glifo `aria-hidden`. Estado por texto + glifo, no solo por color.
- Contraste: tonos `neutro` y `warn` existentes, ≥ 4.5:1 en claro y oscuro (sin waiver; el azul no se usa).
  Motivo y cilindraje en `--color-text-secondary`.
- Casilla de una fila no habilitada: `aria-describedby` apuntando al `id` del motivo de esa fila, para que quien
  recorre las casillas con lector de pantalla oiga «Seleccionar ABC12D… Moto ≤125 cc: no se solicita impuesto»
  sin ir a la celda. El `aria-label` actual no cambia.
- El conteo sigue **dentro del nombre accesible** del botón («Enviar al gestor (3 de 8)»), como ya hace la barra.
- Toast: `role="status"` (no `alert`: no es un error), cerrable con ✕ «Cerrar aviso».
- Aviso del detalle: `role="status"`.
- «≤» se lee «menor o igual que» en los lectores habituales; si el E2E de a11y lo marca, se acepta (el copy es de la
  Épica).

---

## Notas para QA (≤10)

1. Fila `pendiente` moto 110 cc → chip «No aplica», «110 cc» junto al chip, motivo «Moto ≤125 cc: no se solicita
   impuesto»; en trámites, sin «Solicitar».
2. Servicio público (cualquier clase) → «No aplica» con su motivo y **sin** cilindraje en la fila.
3. Moto con cilindraje 0, vacío y «abc» → «Verificar»; el detalle muestra «Cilindraje en FLIT: 0 / sin dato /
   “abc”».
4. Sin factura de venta (no moto) → «Sin factura» y su motivo; bloquea el envío.
5. Moto 110 cc **sin** factura → «No aplica» (R5), nunca «Sin factura».
6. Lote 8 marcadas (3 habilitadas) → «Enviar al gestor (3 de 8)»; la petición lleva **solo** 3 ids; línea de
   desajuste con el desglose; tras enviar, `AvisoAnalisis` con 3 y toast cerrable con 5.
7. Lote solo de no habilitadas → no aparece «Enviar al gestor»; sí la línea «Ninguna de las N…».
8. Impuesto `solicitado` / `pagado` de moto 110 cc → la fila se ve como hoy (sin condición).
9. Corregir el dato en FLIT + sincronizar → la fila vuelve a «Pendiente» y se puede enviar (sin estado guardado).
10. Tema oscuro: los tres chips, el motivo y el toast se leen; `npm run check:contraste` en verde sin waiver nuevo.

Ayuda in-app: el cambio es visible en dos módulos con ficha (`content/ayuda/flito_impuestos.md`,
`flito_tramites.md`) → `flit-ayuda-flito` con delta en el PR.

---

## Decisiones y descartes

- **Sustituir «Pendiente», no sumar un chip.** Sumar daba dos chips contradictorios y rompía R5 en trámites.
- **Ocultar «Solicitar», no deshabilitarlo.** Criterio ya asentado en `BarraTablaTramites`; el motivo explica.
- **No mostrar la condición fuera de `pendiente`.** Reetiquetar un impuesto ya pagado como «No aplica» abriría una
  discusión que la regla no pide.
- **Sin columna nueva** («Condición» o «Cilindraje»): la cola ya se recortó de 12 a 8 columnas (Épica #14560); el
  dato cabe en la celda Estado.
- **Sin `danger` ni rojo.** Rojo = rechazo del gestor. Estas condiciones son reglas, no fallos.
- **Sin toast en Gestión de trámites.** Su resultado ya va en `ModalResultado`; se añaden líneas.
- **Sin botón «Ir a FLIT» en «Verificar».** No hay un enlace profundo verificado a la ficha del vehículo en FLIT; un
  enlace inventado sería diseñar contra un endpoint que no existe. Si existe, es otra pregunta.
- Sin animaciones, sombras, ilustraciones ni tokens nuevos.

---

## Brief de mockup

Archivo: `docs/ux/mockups/epica-14713-no-aplica-verificar.html` (autocontenido, sin red, sin JS de negocio; clases
y tokens del kit: `kit-etiqueta` + `data-tono`, `--color-text-secondary`, `--color-border`,
`--color-surface-elevated`, `kit-aviso`; nunca HEX). Capturas 1366×768 y 375×812, **tema claro y oscuro**.

Vistas:
1. **Cola de Impuestos — lleno**: las 5 filas del wireframe (Pendiente, No aplica moto con «110 cc», No aplica
   público, Verificar, Sin factura) + una fila `solicitado` de moto 110 cc que se ve como hoy (chip «Solicitado»,
   sin condición). Columnas: casilla · Vehículo · Estado · Compañía · Gestiona · Solicitado · Pagado · Valor · ⋯.
2. **Cola — lote mixto**: 8 marcadas, barra con «Enviar al gestor (3 de 8)» (primaria), «Gestionar en Operaciones
   (3 de 8)» (secundaria), «Descargar soportes (8)», y la línea «De las 8 filas marcadas, 3 se envían. Quedan fuera
   por su condición: 2 No aplica · 1 Verificar · 2 Sin factura. Descargar soportes usa las 8.»
3. **Cola — solo no habilitadas**: 3 marcadas, sin botones de envío, línea «Ninguna de las 3 filas marcadas se
   puede enviar: 2 No aplica · 1 Sin factura.»
4. **Cola — tras enviar**: `AvisoAnalisis` («3 impuestos enviados al gestor…») + toast «5 impuestos no se enviaron:
   2 no aplican, 1 por verificar y 2 sin factura de venta. Cada fila dice el motivo.» con ✕.
5. **Cola — cargando / error / vacío**: sin cambio respecto a hoy (una captura de cada una basta, con el copy
   actual: error con «Reintentar»; vacío «Ningún impuesto coincide con los filtros.»). Si se aprueba R4, añadir el
   vacío de «Listos para enviar».
6. **Detalle del impuesto**: aviso de zona 2 para «Verificar» («No se envía al gestor hasta corregir el cilindraje
   de la moto en FLIT. La siguiente sincronización lo habilita.» + «Cilindraje en FLIT: 0») y para «No aplica»
   moto.
7. **Gestión de trámites — celda Impuesto**: las 5 variantes del wireframe en una tabla corta (placa, SOAT,
   Impuesto), chips sin glifo, sin «Solicitar» en las 4 no habilitadas.
8. **Gestión de trámites — ModalResultado** de «Solicitar Impuestos» con: 3 enviados, 2 no aplican, 1 por verificar,
   2 sin factura.
9. **Móvil (375 px)**: vistas 1, 2 y 7 con el scroll horizontal de la tabla y la barra envolviendo.

Datos ficticios (prohibido PII real): placas `QWE12A`, `ABC12D`, `TUV345`, `XYZ98E`, `LMN678`; VIN
`9FB000000000000N`; trámites FLIT `4001NN`; compañías «Motos Andinas», «Taxis del Sur», «Autos Norte»; organismos
Medellín, Cali, Bogotá. Sin nombres ni documentos de compradores.

Qué **no** mostrar: columna nueva de condición o cilindraje; clase del vehículo en la fila; cilindraje en filas que
no sean «No aplica» por moto; botón «Solicitar» deshabilitado; chip «Pendiente» junto al de condición; rojo en
cualquiera de las tres condiciones.
