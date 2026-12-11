# Diseño — Reemplazar o eliminar un soporte vigente y conservar el anterior (Épica #14783)

> Modo **full** + **delta del 1-dic-2026** (decisiones de la ronda de cierre en ADO del 30-nov y de la ronda del 1-dic)
> + **delta slim del 1-dic, ronda 2** (decisiones D1–D6 de David; mandan sobre lo anterior donde lo contradigan)
> + **delta slim del 1-dic, ronda 4** (R4: la corrección 14707 vuelve al PR 1 y se acota a anulado/abortado; manda
> sobre D6/P-21).
> + **delta slim del 1-dic, ronda 5** (R5: Eliminar que devuelve un SOAT o impuesto a «Solicitado» devuelve también a
> la bolsa lo cobrado, como la Reversa del Bug #14815; B2 y B3 dependen del PR 1 de 14815).
> ADR: [ADR-0052](../adr/ADR-0052-flito-soportes-reemplazar-eliminar-con-evidencia.md) (**Aceptado** el 1-dic-2026 por el
> Líder Técnico, David).
> Spec UX: [`docs/ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md`](../ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md).
> Maqueta: `docs/ux/mockups/flito-tramites-reemplazar-eliminar-soporte-14783.html`.
> Las Decisiones 1–11 del plan aprobado y las decisiones del 30-nov/1-dic son del humano y aquí no se reabren. Lo que
> este documento deja abierto está en «Preguntas de negocio» (sección «Siguen abiertas»).
> Módulos: **`flito-*`** (`flito-tramites`, `flito-soat`, `flito-impuestos`, `flito-derechos`, `flito-sync` y el nuevo
> `flito-soportes-cambio`). El legacy `tramites` no se toca.
> Leído en `origin/develop` (última migración `0321`, último ADR `0051`).

## Trazabilidad decisión ADO → §

| # | Decisión del humano (30-nov / 1-dic) | Dónde se diseña |
|---|---|---|
| 1 | Eliminar el comprobante que sostiene un estado lo devuelve a «Solicitado» (motivo opcional, aviso); impuesto ya enviado a FLIT = solo reemplazar (**sustituido por D2**); cancelar el envío pendiente; única liquidación de un `solicitado` eliminable; derecho registrado solo reemplazar | §«Eliminar con cambio de estado», §«Cancelación del envío pendiente a FLIT», §Contrato (errores), P-1/P-2/P-3a/P-4 |
| 2 | Reversar también retira el comprobante vigente a la evidencia; motivo de la reversa opcional; misma regla «ya enviado a FLIT» (**sustituida por D2**: advertencia); la desaplicación de conciliación no retira | §«Reversar retira a evidencia» |
| 3 | PDF de SOAT con contraseña: se desbloquea con el flujo del Bug #14569 (`contrasena` opcional en el multipart) | §«SOAT con contraseña», §Contrato |
| 4 | Impuesto compartido = V2 acotada a la misma `compania_id`; Finanzas no ve hermanos (`soportesDeTramite(…, { conHermanos })`) | §«Impuesto compartido (V2 acotada a la misma compañía)» |
| 5 | Corrección de la Épica 14707: al descartar un SOAT/impuesto por trámite muerto, sus soportes pasan a `descartado = true` (incluye el caso B2 de la 0319) + migración de saneo. **R4:** solo si el trámite murió por `anulado` o `abortado` (`vigenciaLiberaPagos`); un revocado conserva sus soportes | §«Corrección 14707: soportes de un registro descartado» |
| 6 | P-3b, P-5, P-6, P-8, P-9, P-10, P-11, P-12, P-13, P-14, P-15, P-16 (→ V2 acotada), P-17 confirmadas | §«Preguntas de negocio» (decididas 1-dic-2026) |
| 7 | Entradas UI: Gestión de trámites (botón de la fila + pestaña Soportes), detalle SOAT y detalle impuesto («Ver soporte»). Finanzas, Derechos y Comprobantes solo consulta | §Contrato (montajes), §Archivos por bloque (bloque F) |
| 7b | Requisitos de datos de `ux-agent` (spec slim): `tramitesTotal`, `efectoEliminar`, `motivoNoEliminable`, `{ motivo? }` fuera de la evidencia, comprobante vigente para el aviso de reversa, contraseña sin «nombre como clave» | §«Impuesto compartido» (frontera), §«Eliminar con cambio de estado», §«Reversar retira a evidencia», §«SOAT con contraseña», §`shared-types`, P-23…P-25 |
| 8 | Rama `EPICA/14783-davidchica-…`, 2 PRs en serie, flujo local con merge retenido; PR 1 = esquema + API + 14707 + Reversar (la 14707 salió a `BUG/` en D6 y **vuelve al PR 1 en R4**, sub-bloque B6, sin Bug ni rama `BUG/`); PR 2 = UI + ayuda + E2E apilado | §«Archivos por bloque», §«Tamaño del PR 1 y corte» |
| D1 | **David 1-dic, ronda 2.** Eliminar es flexible, siempre advirtiendo el efecto: las restricciones de política pasan a advertencias; solo se bloquea integridad o concurrencia (en revisión, tipo no admitido, envío en vuelo, SOAT sin trámites, único comprobante de derecho registrado) | §«Eliminar con cambio de estado» (principio y tabla de bloqueos), §«Regla de vivo…» (`eliminable`), P-26 |
| D2 | **David 1-dic, ronda 2.** FLIT: `ya_enviado_a_flit` sale de `MotivoNoEliminable` y pasa a advertencia irreversible (`advertenciasEliminar`, `confirmarIrreversible`, 409 `confirmacion_requerida`); envío en vuelo = 409 transitorio `envio_en_curso`; FLITO no retira nada de FLIT; Reversar igual; P-22 alimenta la advertencia | §«Eliminar con cambio de estado», §«Cancelación del envío pendiente a FLIT», §«Reversar retira a evidencia», §Contrato (errores), §Modelo (`ya_enviado_a_flit` en la evidencia), §`shared-types`, R-9, R-11, R-13 |
| D3 | **David 1-dic, ronda 2.** Derecho registrado con otro comprobante vigente: Eliminar con `queda_otro_vigente`; único: `eliminable = false` (`derecho_registrado`) | §«Regla de vivo…» (`eliminable`), §«Eliminar con cambio de estado», §Notas backend |
| D4 | **David 1-dic, ronda 2.** `queda_otro_vigente` general (SOAT, impuesto, derecho), `efectoEliminar = null`; el DTO dice cuál queda (`quedaVigente`) | §«Regla de vivo…», §«Eliminar con cambio de estado», §`shared-types` |
| D5 | **David 1-dic, ronda 2.** P-19 resuelta sin ADR aparte: el comprobante vigente pasa (se comparte) al trámite nuevo con marca de origen `heredadoDe`; origen ya anulado = sin herencia; dueño que se anula con un hermano que comparte = el registro no se descarta; doble pago residual aceptado | §«Impuesto compartido» (4) y (5), §`shared-types`, R-7, R-14, P-27, P-28; ADR-0052 (supersede parcial de ADR-0049 ampliado) |
| D6 | **David 1-dic, ronda 2.** P-18, P-20, P-22…P-25 con la recomendación; P-21: la corrección 14707 iba en una rama `BUG/` aparte (**revertido por R4**: vuelve al PR 1, sin Bug); la Épica sigue en 2 PRs; «en revisión» sigue sin acciones | §«Archivos por bloque» (B6), §«Tamaño del PR 1 y corte», §«Corrección 14707», §«Preguntas de negocio» |
| R4 | **David 1-dic, ronda 4.** (1) La corrección 14707 vuelve **dentro de la Épica, en el PR 1** (migración `NNNN+2` en el bloque 0; código en el sub-bloque B6, tras B5), sin Bug ni rama `BUG/`. (2) Solo descarta los soportes si el trámite murió por `anulado` o `abortado` (`vigenciaLiberaPagos`); un **revocado** conserva sus soportes vigentes, como conserva lo cobrado (D11 de ADR-0049). (3) ADR-0052 **Aceptado** con R-13, R-14 y el tamaño del PR 1 como riesgos aceptados | §«Corrección 14707», §(4), §(5), §«Archivos por bloque», §«Tamaño del PR 1 y corte», P-21, P-30, R-7, R-12, R-15; ADR-0052 |
| R5 | **David 1-dic, ronda 5.** Eliminar con `efectoEliminar = 'vuelve_a_solicitado'` (SOAT o impuesto `pagado`) revierte en la **misma tx** el descuento cobrado a la bolsa, como la Reversa del Bug #14815 (ADR-0053 D4). Orden de locks trámite → bolsa → ítem. Periodo de la bolsa cerrado = 409 `periodo_cerrado` (bloqueo de integridad contable, compatible con D1). El panel dice «se devuelve $X a la bolsa» (`devolucionBolsa`). Reversar no cambia (ya trae `bolsaAlReversar*`); Reemplazar el pago conserva RN-R5 (`recobrarAlReemplazarImpuesto`); con `queda_otro_vigente` la bolsa no se toca. B2 y B3 van después del merge del PR 1 de 14815 | §«Devolución a la bolsa (R5)», §«Eliminar con cambio de estado» (bloqueos), §«Reversar retira a evidencia», §«Decisión y justificación» (6), §Contrato, §`shared-types`, §«Archivos por bloque», §Notas backend/frontend, P-31, P-32, R-16, R-17; ADR-0052 (punto 8) |
| D7 | **David 2-dic.** Al **reemplazar** liquidación, pago o recibo de caja de un impuesto, el valor leído con confianza del documento nuevo actualiza `valor_liquidado` / `valor_pagado` y se re-evalúa la coincidencia liquidación↔pago (`evaluarDiferencia`, misma regla de la carga normal: flag por organismo + tolerancia de la compañía) en ambos sentidos; sin lectura confiable no se sobrescribe ni se marca (`valor_no_leido`). No bloquea: `RespuestaCambioSoporte.avisoValor`. La bolsa: ver D8. **Sustituye RN-R4 en lo de valores** | §«Delta 2-dic: valor y coincidencia liquidación↔pago al reemplazar»; `flito-impuestos.valor-cambio.ts` |
| D8 | **David 2-dic («claro que sí»).** Al reemplazar el **pago** (`recibo_impuesto`) de un impuesto `pagado`, la bolsa queda coherente con el `valor_pagado` NUEVO: `recobrarAlReemplazarImpuesto(…, valorNuevo)` devuelve lo cobrado y vuelve a cobrar el valor nuevo leído con confianza, así que el **efecto neto es la diferencia** (nuevo − anterior: sube → se descuenta de más; baja → se devuelve). Mismo `descontarPagoDeItem` que `cobrarPagoImpuesto` (saldo/cobertura idénticos), mismo orden de locks (trámite → bolsa → ítem), `periodo_cerrado` bloquea antes de escribir el valor. Sin valor confiable: neto cero como antes. Liquidación y recibo de caja **no** mueven la bolsa (P-32) | `flito-bolsas.descuento-pago.ts`, `flito-recibos.cambio.ts` |
| D9 | **David 2-dic.** La ruta heredada `POST /flito/impuestos/:id/recibos/reemplazar-pago` (botón «Reemplazar comprobante» del detalle) también lleva la regla de valor: pasa por el núcleo (`aplicar` del pago), y `RespuestaReemplazoComprobante` (variante `reemplazado`) trae `avisoValor?: AvisoValorCambio` con la misma semántica | `flito-recibos.reemplazo.ts`, `flito-envio-flit2.ts` (shared-types) |
| D10 | **David 2-dic (sobre producción).** Reemplazar y Eliminar un soporte se pueden hacer en **CUALQUIER estado del trámite** (Aprobado, Entregado, Anulado, Revocado, Rechazado…). Se **quita** la guardia «trámite en curso» (409 `TRAMITE_NO_VIVO` por estado) del núcleo y de `reemplazar-pago`. **Por qué:** hay trámites aprobados con dos comprobantes de SOAT; el sistema toma el último pero sigue mostrando el viejo y eso genera ruido → hay que poder eliminar el viejo. **Siguen cerrando:** registro padre `descartado` (ADR-0049, `TRAMITE_NO_VIVO` con `motivoNoVivo: 'descartado'`), SOAT sin trámites (`sin_tramites`), en revisión, tipos de solo consulta, único comprobante de un derecho registrado, `soat_otro_abierto`, `envio_en_curso`, `periodo_cerrado` y el aviso irreversible `confirmarIrreversible`. Eliminar el único soporte de un trámite Aprobado/Entregado se permite (el efecto `vuelve_a_solicitado` / `pierde_liquidacion` ya se informa en el aviso). `EstadoCambioSoportes.motivoNoVivo` se estrecha a `'descartado' \| 'sin_tramites' \| null`; `tramitesEnCurso` queda solo informativo | `flito-soportes-cambio.contexto.ts` / `.service.ts`, `flito-recibos.reemplazo.ts`, `flito-soportes-cambio.ts` (shared-types) |
| D11 | **David 2-dic.** **Motivo obligatorio** cuando algún trámite del contexto está **Aprobado** (`motivoNoEnCurso(t) === 'aprobado'`: fecha de aprobación o `flit_estado` aprobado) o **Entregado** (`flito_tramites.estado = 'entregado'`); en los demás estados sigue opcional. Sin motivo (vacío o solo espacios) → **422 `motivo_requerido`**, antes de `preparar` (archivo en storage) y de toda escritura; se recomprueba en la tx. Aplica a Eliminar, Reemplazar (el multipart acepta `motivo?`) y `reemplazar-pago` (`motivo?` en su multipart). Contexto SOAT o impuesto con varios trámites: obligatorio si **alguno** lo está (`EstadoCambioSoportes.motivoObligatorio`). El motivo queda en `audit_logs` (`Comprobante eliminado: …` / `Comprobante reemplazado: …`) y, en Eliminar, en el historial de estado cuando el efecto cambia el estado del padre. **Sin columna ni migración** | `flito-soportes-cambio.service.ts`, `.routes.ts`, `flito-impuestos.recibo-reemplazo.routes.ts` |
| D12 | **David 2-dic.** **Torre no se toca.** `TRAMITE_EN_CURSO()` (`shared/tramite-vigente.ts`), `tramiteEnCurso` / `motivoNoEnCurso` (shared-types) y el `EN_CURSO` de Torre quedan intactos: los conteos de Torre no se mueven. Solo deja de usarse esa cláusula como guardia de Reemplazar/Eliminar; `motivoNoEnCurso` se sigue usando para decidir «Aprobado» y para el contador informativo «X en curso». Test de guarda: el `EN_CURSO` de Torre sigue siendo `TRAMITE_EN_CURSO()` | `flito-torre.catalogo.ts` (solo comentario) |

## Contexto

- **Tabla.** `flito_soportes` (`schema/soat.ts:561`) cuelga de `soat_id`, `impuesto_id`, `derecho_id`,
  `siigo_factura_id` o `conciliacion_boleta_id`. Solo tiene un estado de salida, `descartado`, que libera el hash y saca la fila de los listados.
- **Filtros sobre `descartado`.** Hay unas **26 líneas** con `flitoSoportes.descartado` en 19 archivos de
  `apps/api/src`, más SQL crudo (censo, Torre). Todas responden a la pregunta «¿está vigente?».
- **FKs que apuntan a `flito_soportes`.**
  - `flito_derechos_tramite.soporte_id`: NOT NULL, CASCADE. **El derecho apunta a su soporte.**
  - `flito_revisiones.soporte_id`: CASCADE.
  - `flito_comprobantes.soporte_id` / `soporte_aplicado_id`.
  - `flito_organismo_pagos.soporte_id` y `flito_bolsas_unicas*.soporte_id`: RESTRICT (solo frenan un `DELETE`; un
    `UPDATE … SET descartado`/`retirado_*` no las dispara).
  - `flito_derechos_pendientes.soporte_id`.
- **Ingestas por tipo.**

  | Tipo | Ingesta | Dedup | OCR y veredicto | Archivo |
  |---|---|---|---|---|
  | `factura_soat` | `cargarFactura` (`flito-soat.service.ts:2011`, techo congelado 1052) | `facturaDuplicada` | `abrirFacturaCifrada` (Bug #14569) → `extraerFacturaSoat` + `evaluarExtraccionSoat` (`LLAVE_NO_CRUZA`/`SIN_LLAVE_DE_CRUCE` → 422) | `archivarFactura` |
  | `derecho_tramite` | Solo **masiva por placa** (`POST /flito/derechos/cargar`, `flito-derechos.service.ts`, techo 820). **No hay carga por id** | `duplicadoPorHash` | `extraerDerechoTramite` + `evaluarDerecho` | `archivar`, que inserta con `db` y no en tx |
  | `recibo_impuesto_sin_marca_agua` (liquidación) · `recibo_impuesto` (pago) | `cargarReciboPorFase` | `hashReciboYaCargado` | `validarComprobantePorId`: placa, sello/fase y número de recibo en otro impuesto | `archivar` (comprime) |
  | `recibo_caja_impuesto` | `cargarReciboCaja` | `hashReciboYaCargado` | `extraerReciboCaja` + `evaluarReciboCaja` (sin placa) | `archivar` |

- **Reemplazo existente.** `reemplazarComprobantePago` (RN-R1…R4) descarta el pago, inserta el nuevo y llama a `reprogramarEnvioComprobante`.
  Los rechazos salen como **200** con `resultado`.
- **Outbox del envío a FLIT** (`flito_impuesto_envios_flit2`, una fila por impuesto, destino `flit1|flit2`). Estados:
  `pendiente`, `en_espera`, `enviado`, `ya_cargado_gestor`, `error`, `sin_comprobante` (CHECK: `sin_comprobante ⇔
  soporte_id IS NULL`). La programa `programarEnvioComprobante` (`envio-comun.ts:94`) dentro de la tx del pago y la
  reprograma `reprogramarEnvioComprobante` (`envio-flit2.service.ts:119`, `version + 1`). Los workers toman con
  `FOR UPDATE OF e SKIP LOCKED` solo si `flito_impuestos.estado = 'pagado'`, marcan `tomado_en` (arriendo de 5 min,
  `ARRENDAMIENTO_ENVIO_FLIT{1,2}_MIN`), hacen el HTTP **fuera** de tx y escriben el desenlace solo si `version` no cambió
  (guarda RN-07). **No existe helper que cancele un envío.**
- **Reversa.** `POST /:id/reversar` de SOAT (`flito-soat.routes.ts:674-694`) e impuestos (`flito-impuestos.routes.ts:831-837`)
  exige motivo ≥5 (ruta, `exigirReversable` / servicio). `reversarEnTx` limpia el bloque de pago **solo** hacia
  `pendiente`; hacia `solicitado` no limpia nada. La desaplicación de comprobantes (HU #13903,
  `flito-comprobantes.desaplicar.ts:232,240`) también llama a `reversarEnTx`.
- **Descarte por trámite muerto (Épica 14707).** `flito-sync/descarte-soat.ts` (`marcarDescartado`, casos D3c y D3a) y
  `descarte-impuesto.ts` pasan el registro a `descartado` pero **no tocan `flito_soportes`**: el hash sigue ocupado en el
  dedup y el soporte sigue en los listados. La 0319 hizo el mismo descarte histórico (A, B1, B2) sin tocar soportes.
- **Trámite en curso.** Torre lo resuelve con `EN_CURSO` (`flito-torre.catalogo.ts:122`): `fecha_aprobacion IS NULL` y `flit_estado` fuera de
  `ESTADOS_FLIT_CERRADOS`. Ojo con un **choque de nombres**: en `shared/tramite-vigente.ts`, `TRAMITE_VIVO()` y
  `exigirTramiteVivo` significan «no anulado» (ADR-0049, código `TRAMITE_NO_VIGENTE`). El «vivo» de esta Épica es
  otro concepto (EN_CURSO), por eso el predicado nuevo se llama **`tramiteEnCurso`**, aunque el código de error sea
  `TRAMITE_NO_VIVO` (Decisión 2).

## Alternativas

### Opción A — Núcleo único + adaptadores por tipo + router factory montado por contexto (recomendada)

El módulo nuevo `flito-soportes-cambio` contiene el servicio núcleo, la resolución de contexto, la evidencia y un router
factory `soportesCambioRouter(entrada)`. Se monta tres veces en `app.ts`, cada una con el `conAlcance` del módulo. Cada tipo aporta
un adaptador en **su** módulo, en un archivo nuevo, y reutiliza las piezas de su ingesta exportándolas sin copiarlas.

- **Pros:**
  - Una sola transacción, una sola evidencia y una sola regla de vivo.
  - Sigue patrones ya existentes: el sub-router con su propio archivo (`flito-impuestos.recibo-reemplazo.routes.ts`,
    `flitoSoatDocumentosRoutes` montado en `app.ts`), la frontera de cada módulo y la guarda de función por ruta.
  - No hace crecer archivos con techo congelado: solo se añaden `export`.
- **Contras:**
  - 15 rutas en el contrato (5 × 3).
  - El router factory montado varias veces es poco habitual para el generador del contrato.
- **Esfuerzo:** M (PR 1) + M (PR 2).
- **Riesgos:** el barrido de `descartado` (común a todas las opciones) y el orden de bloqueos.

### Opción B — Recurso centrado en el soporte: `/api/flito/soportes/:soporteId/{reemplazar|eliminar}` con `{contexto, contextoId}` en el body

- **Pros:** 5 rutas, y una URL estable por soporte.
- **Contras:**
  - La base nueva exige un `ModuloFrontera` (`conAlcance`) o entrar en `RUTAS_TRANSVERSALES`.
  - La frontera de cada contexto se resuelve a mano en el handler, lejos del montaje.
  - El inventario de permisos y frontera crece con un caso nuevo.
  - La evidencia sigue necesitando el contexto en la URL o en el body, y un `GET` con body no es idiomático.
- **Esfuerzo:** M.
- **Riesgos:** autorización fuera del patrón del repo. Un error en el resolutor abre soportes de otra compañía.

### Opción C — Un «modo reemplazo» por flujo de carga (calco de `reemplazarComprobantePago` cinco veces)

- **Pros:** cada módulo decide todo localmente.
- **Contras:**
  - Cinco transacciones, cinco escrituras de evidencia y cinco reglas de vivo, que es justo lo que la Decisión 7 prohíbe («dos verdades»).
  - Obliga a crecer `flito-soat.service.ts` y `flito-derechos.service.ts`, que tienen techo congelado.
- **Esfuerzo:** L.
- **Riesgos:** las reglas se separan con el tiempo.

### Sub-decisión: cómo se expresa «vigente»

| Variante | Pros | Contras |
|---|---|---|
| **Helper `soporteVigente()`** + barrido clasificado + test de guarda (recomendada) | Sin DDL extra. Los índices parciales `WHERE descartado = false` siguen sirviendo, porque el predicado nuevo los implica | Barrido de unos 20 archivos |
| Columna generada `vigente` STORED | Indexable | El mismo barrido, más la reconstrucción de 6 índices parciales y el soporte de Drizzle a columnas generadas |
| `descartado = true` + columnas de retiro | Sin barrido | **Prohibido** por la Épica. Mezcla «rechazado en revisión» con «retirado» |

## Decisión y justificación

**Opción A** con el helper de vigencia. Reutiliza el patrón vecino (sub-router en archivo propio y frontera del módulo
de montaje), mantiene una sola verdad (Decisión 7) y no toca archivos congelados. El barrido es inevitable en cualquier
opción que respete «no usa `descartado`», y el test de guarda lo vuelve mantenible.

**Primitiva de retiro compartida.** El retiro (columnas `retirado_*` + fila de evidencia + historial) lo usan **tres**
caminos: el núcleo (Reemplazar/Eliminar), la Reversa de SOAT y la Reversa de impuestos. Para no crear un ciclo de
imports (`flito-soportes-cambio` importa los adaptadores de `flito-soat`/`flito-impuestos`, y las reversas de esos
módulos necesitarían el retiro), la primitiva vive en `apps/api/src/shared/soportes/soporte-retiro.ts`
(`retirarSoporteEnTx`), y tanto el núcleo como las reversas la importan de ahí.

**Convivencia con `reemplazarComprobantePago` (Decisión 7).** Se reescribe como envoltorio del núcleo:

1. Conserva la ruta `POST /:id/recibos/reemplazar-pago`, la función `impuestos.recibos.reemplazar`, la precondición RN-R1
   (`pagado` con pago vigente) y la forma de `RespuestaReemplazoComprobante`. El campo `soportesDescartados` se conserva
   por compatibilidad, con la semántica de «retirados», y su `@deprecated` lo explica.
2. Delega en `cambiarSoporte({ accion: 'reemplazar', soporteId: <pago vigente>, entrada: { contexto: 'impuesto', id } })`.
   Así hereda el retiro, la evidencia, el historial y el reenvío.
3. Los rechazos de OCR/validación siguen saliendo como 200 + `resultado` en **esa** ruta, para no romper
   `DetalleImpuesto` ni `flito-impuestos-envio-flit2.spec.ts`. La ruta nueva responde 422 + `codigo`.
4. Se elige el envoltorio y no retirar la ruta vieja porque mantiene el contrato y el E2E existentes y deja **un solo
   servicio** con la lógica. Retirar la ruta y mover el botón al endpoint nuevo queda como deuda opcional (D-2).
5. **Regla de vivo (P-8, decidida 1-dic):** la ruta vieja **también** exige el trámite en curso. Un no-vivo responde
   **409 `{ codigo: 'TRAMITE_NO_VIVO' }`** (no 200 + `resultado`: es una regla nueva, no un rechazo del documento) y
   `DetalleImpuesto` lo mapea a la copy de «cerrado» en el PR 2. Cambia el comportamiento de hoy: un impuesto pagado de
   un trámite aprobado ya no reemplaza su pago.
6. **RN-R5 del Bug #14815 (R5).** El PR 1 de 14815 añade a `reemplazarComprobantePago`, dentro de su tx,
   `recobrarAlReemplazarImpuesto(tx, impuestoId, ctx)`: devuelve lo cobrado a la bolsa y lo vuelve a cobrar hoy (neto
   cero; periodo cerrado → 409 `periodo_cerrado`). Al convertir la función en envoltorio esa llamada **no se pierde**:
   pasa al adaptador del pago (`flito-recibos.cambio.ts`, en `aplicar`, con el impuesto `pagado`) y vale igual para la
   ruta vieja y la nueva, porque las dos usan el núcleo. Se comprueba con `grep` tras el rebase (§«Archivos por bloque»).


## Delta 2-dic: valor y coincidencia liquidación↔pago al reemplazar

Regla de negocio (David, 2-dic-2026): la liquidación y el pago/recibo de caja de un impuesto deben coincidir. **Sustituye RN-R4 en lo de valores** (el resto de RN-R4 sigue: no se tocan `pagado_en`, `liquidado_en` ni la póliza).

- Reemplazar liquidación → `valor_liquidado` = valor del documento nuevo; reemplazar pago o recibo de caja → `valor_pagado`. Solo si el OCR lee el valor total con `confiable` (mismo criterio que la carga normal).
- Sin lectura confiable: no se sobrescribe nada, no se marca diferencia y la respuesta trae `avisoValor.tipo = 'valor_no_leido'`.
- Tras escribir se recalcula `marcado_por_diferencia` con `evaluarDiferencia` (flag `flitoDiferenciaValorActiva` del organismo, tolerancia `flitoToleranciaValorImpuesto` de la compañía), pudiendo pasar a `true` y volver a `false`.
- No bloquea: el cambio se aplica siempre. `RespuestaCambioSoporte.avisoValor?: AvisoValorCambio` (`tipo: actualizado | diferencia | valor_no_leido`, `documento`, `valorNuevo`, `valorContraparte`, `contraparte`) alimenta el aviso de la UI.
- Auditoría (`audit_logs`) e historial (`registrarCambio`, concepto `impuesto`) con valor anterior → nuevo; sin PII ni contraseña.
- La bolsa no se toca (P-32: la caja no recobra; la diferencia de valor no mueve dinero).
- Eliminar no cambia: `pierde_liquidacion` anula `valor_liquidado` y, sin pago, no hay marca; retirar el pago limpia `marcado_por_diferencia` (`limpiarPagoEnTx`).
- Código: `flito-impuestos.valor-cambio.ts` (`aplicarValorAlReemplazar`), llamado desde `aplicar` de los adaptadores de liquidación, pago y caja en `flito-recibos.cambio.ts`.

## Delta 9-dic (Bug #14908): el pago tiene que cuadrar con la liquidación

Regla de negocio (David, 9-dic-2026), tras el trámite de QA `FLIT-0136` (liquidación y pago reemplazados con valores
distintos y aceptados). **Sustituye el «No bloquea» del Delta 2-dic para el PAGO**; para la liquidación lo matiza.

| Acción | Resultado |
|---|---|
| Cargar por fase (impuesto `solicitado` o `pagado`) o reemplazar el **pago**, \|pago − `valor_liquidado`\| > tolerancia | **Rechazo sin escribir** (ni soporte, ni storage, ni bolsa): `valor_no_coincide`, detalle con ambos valores en pesos |
| Ídem con `valor_liquidado` y el valor del pago **no leído con confianza** | **Rechazo**: `valor_no_legible` («carga una copia legible») |
| Pago sin `valor_liquidado` (null) | Se acepta como antes |
| Pago dentro de la tolerancia | Se acepta; `marcado_por_diferencia` = false |
| Reemplazar la **liquidación** con un valor distinto del pago | **Se permite**; `marcado_por_diferencia` = true y `avisoValor.tipo = 'diferencia'` (hay que reemplazar también el pago) |
| Reemplazar la liquidación con un valor igual (± tolerancia) | Se permite; limpia la marca |

- Tolerancia: `clients.flito_tolerancia_valor_impuesto` (0 = exacto). El flag `flitoDiferenciaValorActiva` del organismo
  **ya no** interviene para liquidación ni pago; sigue gobernando la marca blanda de la carga masiva por placa
  (`conciliar`) y del recibo de caja (fuera del alcance del Bug).
- Punto único: `validarComprobantePorId` (`flito-recibos.service.ts`), compartido por la carga por fase y el `preparar`
  del adaptador del pago; corre después de placa y sello y ANTES de archivar o abrir la tx; el rechazo se audita
  (`audit_logs`, sin PII). Función pura en `flito-impuestos.valor-comparacion.ts` (`difiereMasQueTolerancia`,
  `rechazoPorValorDelPago`); `evaluarDiferencia` usa la misma aritmética con su gate de flag.
- Lo que ve el cliente: carga por fase → 200 `{ resultado: 'valor_no_coincide' | 'valor_no_legible', detalle }`
  (como `placa_no_coincide`); núcleo `POST …/soportes/:soporteId/reemplazar` → 422 `{ error, codigo }` con esos códigos
  (`CodigoErrorCambioSoporte`); ruta heredada `reemplazar-pago` → 200 `{ resultado, detalle }`.
- Secuencia del bug tras el arreglo: liquidación B (se permite, aviso) → pago A rechazado → pago B aceptado y marca limpia.
- Los impuestos que ya quedaron `pagado` con valores distintos no se corrigen retroactivamente.
- Nombres de archivo: multer leía el `filename` como latin1; todas las instancias pasan por
  `shared/archivos/multer-utf8.ts` (`defParamCharset: 'utf8'`) y la migración `0338_corregir_nombres_archivo_utf8.sql`
  repara el mojibake guardado (`flito_soportes.nombre_archivo`, historial `soporte:%`, `flito_soat_incompletas.factura_nombre_archivo`).

## Diagrama de secuencia — Reemplazar

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operaciones (admin)
    participant W as VisorSoportes (web)
    participant R as soportesCambioRouter(entrada)
    participant C as flito-soportes-cambio.service
    participant X as Resolutor de contexto (tramite|soat|impuesto)
    participant A as Adaptador del tipo (módulo dueño)
    participant O as OCR
    participant S as Storage (MinIO/S3)
    participant DB as PostgreSQL

    Op->>W: «Sí, confirmar el cambio» + archivo (+ contraseña si el PDF de SOAT la pide)
    W->>R: POST /api/flito/{ctx}/:id/soportes/:soporteId/reemplazar (multipart: archivo, contrasena?)
    R->>R: authMiddleware → exigirFuncion('tramites.soportes.cambiar') → limiter → recibir (multer) → MIME real → Zod
    R->>C: cambiarSoporte(reemplazar, entrada, soporteId, archivo, contrasena?, actor)
    C->>X: frontera (404) + soporte ∈ registros del contexto (404) + vigente (409) + tipo cambiable (422) + en curso (409)
    X->>DB: lecturas (sin bloqueo)
    C->>A: preparar(soporte, archivo, contrasena?, actor)
    A->>A: factura_soat: abrirFacturaCifrada (qpdf; el cifrado nunca se guarda)
    A->>DB: dedup por hash del PDF abierto (solo vigentes)
    A->>O: extraer (fuera de tx)
    O-->>A: extracción
    alt rechazo (placa, tipo distinto, duplicado, ilegible, protegido, contraseña incorrecta)
        A-->>C: { rechazo: codigo }
        C-->>R: CambioSoporteError 422
        R->>DB: audit() del intento rechazado (sin contenido, nombres ni contraseña)
        R-->>W: 422 { codigo }
    else aceptado
        A->>S: archivar (antes de la tx)
        A-->>C: Preparado { storageKey, hash, ... }
        C->>DB: BEGIN
        C->>DB: padre FOR UPDATE → trámite(s) FOR SHARE → soporte FOR UPDATE
        C->>C: recomprueba vigente + en curso (si no → 409, sin escribir)
        C->>DB: retirarSoporteEnTx (retirado_* + evidencia + historial)
        C->>A: aplicar(tx, anterior, preparado)
        A->>DB: INSERT soporte nuevo (mismo padre) · derecho.soporte_id · reprogramarEnvioComprobante (pago/caja de impuesto pagado)
        C->>DB: auditEnTx (audit_logs)
        C->>DB: COMMIT
        C-->>R: RespuestaCambioSoporte
        R-->>W: 200
    end
```

Si la tx falla después de archivar, el archivo nuevo queda huérfano en storage. Es el mismo comportamiento aceptado de
`cargarReciboPorFase` y `reemplazarComprobantePago` (deuda D-3). **El anterior nunca va a
`flito_storage_borrados_pendientes`.**

## Regla de vivo, contexto y pertenencia (servidor)

| Entrada (`ctx`) | Frontera (404 si falla) | Soportes del contexto | En curso (409 `TRAMITE_NO_VIVO` si no) |
|---|---|---|---|
| `tramite` (`/api/flito/tramites/:id`) | `tramiteEnAlcance(id, alcanceDe(req))` | `soat_id = t.soat_id` ∪ `impuesto_id = imp(t)` ∪ `impuesto_id ∈ compartidosMismaCompania(t)` (V2) ∪ `derecho_id = der(t)` | **ese** trámite (Decisión 3) |
| `soat` (`/api/flito/soat/:id`) | `buscarConAcceso(id, SoatCtx)` | `soat_id = id` | **alguno** de `flito_tramites` con `soat_id = id` en curso. Con **0 trámites** ligados (p. ej. canal Cliente): no vivo, `motivoNoVivo = 'sin_tramites'`, solo consulta (P-23) |
| `impuesto` (`/api/flito/impuestos/:id`) | `exigirCompaniaPropia` + `buscarConAcceso` | `impuesto_id = id` | su trámite **o algún hermano** (de cualquier compañía) en curso (V2, ver «Impuesto compartido») |

En los tres casos el registro padre no puede estar `descartado` (ADR-0049). Si lo está, también responde 409
`TRAMITE_NO_VIVO`: la UX tiene una sola copia para «cerrado».

**Predicado.** El predicado puro está en `shared-types` y el SQL en `shared/tramite-vigente.ts`:

```ts
// packages/shared-types/src/flito-tramite-vigencia.ts (añadido)
export const ESTADOS_FLIT_CERRADOS = ['aprobado', 'anulado', 'abortado', 'rechazado', 'revocado'] as const;
export type MotivoNoEnCurso = (typeof ESTADOS_FLIT_CERRADOS)[number];
export const CODIGO_TRAMITE_NO_VIVO = 'TRAMITE_NO_VIVO' as const;
/** EN_CURSO de Torre + ADR-0049 (un muerto nunca está en curso, aunque `flit_estado` venga vacío). */
export function tramiteEnCurso(t: { fechaAprobacion: string | Date | null; flitEstado: string | null; estado?: string | null }): boolean;
/** Por qué no: `aprobado` si hay fecha de aprobación; si no, el `flit_estado` cerrado; muerto sin flit → `anulado`. */
export function motivoNoEnCurso(t: …): MotivoNoEnCurso | null;
```

```ts
// apps/api/src/shared/tramite-vigente.ts (añadido)
export const TRAMITE_EN_CURSO = (): SQL => sql`(${flitoTramites.fechaAprobacion} IS NULL
  AND COALESCE(lower(${flitoTramites.flitEstado}), '') NOT IN ${[...ESTADOS_FLIT_CERRADOS]}
  AND ${flitoTramites.estado} IS DISTINCT FROM 'anulado')`;
// flito-torre.catalogo.ts: `export const EN_CURSO = TRAMITE_EN_CURSO();` y re-export de ESTADOS_FLIT_CERRADOS.
```

La cláusula `estado IS DISTINCT FROM 'anulado'` **es nueva para Torre** y se aplica (P-11 decidida): un muerto con
`flit_estado` vacío deja de contar como EN_CURSO. Se declara en el cuerpo del PR 1 porque mueve la cifra de Torre.

**Tipos cambiables y motivo de «solo consulta».** Ambos se calculan en `soportes-cambiabilidad.ts`:

| Condición (en este orden) | `cambiable` | `motivoNoCambiable` |
|---|---|---|
| `origen = logistica` | false | `logistica` |
| `factura_electronica_pdf/xml` (Siigo) | false | `siigo` |
| `origen ∈ {conciliacion, comprobante}`, o el soporte lo referencia un comprobante `aplicado`, `flito_organismo_pagos` o una bolsa | false | `conciliacion` |
| Hay una revisión sin resolver sobre el soporte (`flito_revisiones.resuelto = false`) | false | `en_revision` (P-6 decidida: sin acciones) |
| Tipo fuera de `TIPOS_SOPORTE_CAMBIABLES` (p. ej. `factura_venta`) | false | `tipo_no_admitido` (P-5 decidida: solo consulta) |
| `factura_soat`, `derecho_tramite`, `recibo_impuesto_sin_marca_agua`, `recibo_impuesto`, `recibo_caja_impuesto` | true | null |

**`eliminable`** es `cambiable`, salvo el **único** motivo de `MotivoNoEliminable` (D1/D3; ver §«Eliminar con cambio de estado»):

| Condición | `eliminable` | `motivoNoEliminable` |
|---|---|---|
| `derecho_tramite` de un derecho registrado (`flito_derechos_tramite` existe) **y** único `derecho_tramite` vigente de ese derecho | false | `derecho_registrado` |
| Cualquier otro cambiable: el que sostiene un estado (Eliminar lo devuelve a «Solicitado»), el pago/caja de un impuesto ya enviado a FLIT (advertencia), el derecho con otro comprobante vigente (advertencia) | true | null |

`ya_enviado_a_flit` **ya no es** motivo de no-eliminable (D2): pasa a advertencia. El envío **en vuelo** tampoco es
motivo: es un 409 transitorio `envio_en_curso` que solo responde el POST (el GET no lo anticipa; dura ≤5 min).

`CambioSoporteVista` gana además (nombres de la spec UX), calculados por `conCambio` con **las mismas funciones** que usa
el servidor al ejecutar (`efectoDeEliminar` y `advertenciasDeEliminar` en `soportes-cambiabilidad.ts`, una sola verdad):

- `efectoEliminar: 'vuelve_a_solicitado' | 'pierde_liquidacion' | null`: `vuelve_a_solicitado` = el soporte sostiene un
  SOAT o impuesto `pagado`; `pierde_liquidacion` = única liquidación de un impuesto `solicitado`; `null` si no sostiene
  nada (en particular, siempre que haya `queda_otro_vigente`).
- `advertenciasEliminar: AdvertenciaEliminar[]` (vacía = sin aviso adicional):
  - `ya_enviado_a_flit`: pago o recibo de caja de un impuesto cuyo outbox cumple `ENVIO_SALIO` (por impuesto, P-22).
    Exige `confirmarIrreversible: true` en el POST.
  - `queda_otro_vigente`: tras eliminar sigue vigente otro soporte con el **mismo papel** en el registro (D4). Informativa:
    no exige confirmación.
- `quedaVigente: { id: string; tipo: string; archivo: string } | null` (`archivo` = nombre visible del archivo): el que
  queda cuando hay `queda_otro_vigente`, siempre que la haya (D1: el efecto se dice siempre; incluye P-24, pago ↔ caja)
  (para «Queda vigente: …»). Si hay varios, el que el servidor elegiría: `elegirComprobante` en pago/caja; el más reciente
  por `subido_en` en el resto. No añade datos nuevos: es una fila que el visor ya lista.
- `avisoReemplazo: 'se_reenvia_a_flit' | null` (P-29): el pago o recibo de caja de un impuesto `pagado` cuyo outbox
  cumple `ENVIO_SALIO` **y** cuyo estado está en `REPROGRAMABLES` (es decir, el reemplazo lo reabre y FLIT recibirá un
  segundo comprobante). Con `ya_cargado_gestor` vale `null` porque no se reenvía. Informativo: no exige confirmación.
- `devolucionBolsa: { valor: number } | null` (R5): lo que Eliminar devolverá a la bolsa. Solo con `efectoEliminar =
  'vuelve_a_solicitado'`. Es la suma de las salidas vivas del ítem (compañía y tránsito), el mismo conjunto que revierte
  `revertirDescuentoDeItem`, leída con `descuentoVivoDeItem` (§«Devolución a la bolsa (R5)»). `null` si no hay descuento
  (pagado antes del corte, autogestionado, sin bolsa) o si el efecto es otro. Informativo: no exige confirmación.

## Eliminar con cambio de estado (decisión 1)

**Principio (D1, David 1-dic ronda 2).** Eliminar es flexible y **siempre advierte el efecto**. El caso más común son dos
comprobantes en el mismo registro (anulados, VIN/placa repetidos). Las restricciones de política pasan a advertencias en
la confirmación; solo se bloquea lo que rompe integridad o concurrencia:

| Bloqueo | Respuesta | Naturaleza |
|---|---|---|
| Revisión sin resolver sobre el soporte | 422 `tipo_no_cambiable` + `en_revision` (sin acciones, P-6) | integridad: la revisión decide sobre ese documento |
| Tipo fuera de `TIPOS_SOPORTE_CAMBIABLES` | 422 `tipo_no_cambiable` + `tipo_no_admitido` | integridad |
| Envío a FLIT en vuelo (arriendo del worker, ≤5 min) | 409 `envio_en_curso` (transitorio) | concurrencia |
| SOAT sin trámites ligados | 409 `TRAMITE_NO_VIVO` (`motivoNoVivo = 'sin_tramites'`, P-23) | sin trámite a quien atribuir el cambio |
| Único comprobante vigente de un derecho registrado | 409 `derecho_registrado` | integridad: el registro apunta a él |
| Factura que sostiene un SOAT `pagado` con otro SOAT abierto del vehículo | 409 `soat_otro_abierto` | integridad: índices únicos parciales `uq_flito_soat_vehiculo_abierto` / `uq_flito_soat_vin_abierto` (ADR-0049) |
| Eliminar que devuelve a «Solicitado» un SOAT o impuesto cuyo descuento cayó en un periodo de bolsa **cerrado** (R5) | 409 `periodo_cerrado` (`{ bolsaId, bolsaNombre, periodo }`) | integridad contable: lo cobrado en un periodo cerrado no se devuelve (ADR-0053 D4) |
| `ya_enviado_a_flit` sin `confirmarIrreversible: true` | 409 `confirmacion_requerida` (+ `advertencias`) | no es bloqueo: la UI repite con la confirmación |

No cambian (no son políticas de Eliminar sino del plan aprobado, que no se reabre): la regla de vivo
(`TRAMITE_NO_VIVO`), los soportes de solo consulta (`siigo`, `conciliacion`, `logistica`) y `soporte_ya_cambiado`. Ver
P-26.

Se elimina `soporte_sostiene_estado` (y P-1/P-3a como «no permitir»). Eliminar **siempre** retira el soporte a la
evidencia (`accion = 'eliminado'`); lo que cambia según el tipo y el estado del padre es el efecto lateral. El body
pasa a `{ motivo?: string; confirmarIrreversible?: boolean }` (Zod `strict`; `motivo` con `trim`, `max(500)`, vacío ≡
ausente; `confirmarIrreversible` booleano estricto, ausente ≡ `false`). El motivo va al **historial y al
audit del registro** (`registrarCambio` / `flito_tramite_historial` / `auditEnTx`), **no** a la tabla de evidencia
(spec UX); si no viene, el texto es «sin motivo».

**«Sostiene el estado»** = después de retirar el soporte no queda **ningún otro vigente** que cumpla el mismo papel:

- SOAT `pagado`: ningún otro `factura_soat` vigente del SOAT.
- Impuesto `pagado`: `elegirComprobante(tx, impuestoId)` (después del retiro) devuelve `null` (ni pago ni caja vigentes).
- Impuesto `solicitado` con `liquidado_en`: ninguna otra liquidación (`recibo_impuesto_sin_marca_agua`) vigente.

**`queda_otro_vigente` (D4)** es el complemento, en **cualquier** estado del padre: tras el retiro sí queda otro vigente
con el mismo papel. SOAT: otra `factura_soat`. Impuesto: pago o caja (`elegirComprobante` no vacío; pago y caja
comparten papel, P-24). Liquidación: otra `recibo_impuesto_sin_marca_agua`. Derecho: otro `derecho_tramite` del mismo
derecho. Con ella `efectoEliminar = null`: el estado no cambia.

| Tipo · estado del padre | ¿Sostiene? | Efecto de Eliminar (misma tx) |
|---|---|---|
| `factura_soat` · SOAT `pagado` | sí | SOAT → `solicitado` vía `reversarEnTx(tx, soat, SOLICITADO, motivoTexto)` (historial de estado y guarda `hayOtroAbiertoAlReabrir`) + limpieza propia: `pagado_en = NULL`, `valor_pagado = NULL`. **No** se tocan `numero_poliza`, `poliza_runt` ni vigencias (igual que la reversa a Pendiente de hoy; ver R-10). Si `hayOtroAbiertoAlReabrir` → **409 `soat_otro_abierto`**, rollback, nada retirado |
| `factura_soat` · SOAT `pagado` | no (hay otra) | solo retiro; advertencia `queda_otro_vigente` |
| `factura_soat` · SOAT no `pagado` | — | solo retiro (`queda_otro_vigente` si hay otra) |
| `recibo_impuesto` / `recibo_caja_impuesto` · cualquier estado, envío **en vuelo** (`ENVIO_EN_VUELO`) | — | **409 `envio_en_curso`** (transitorio, rollback: «reintenta en unos minutos») |
| `recibo_impuesto` / `recibo_caja_impuesto` · impuesto `pagado`, envío **ya salió** (`ENVIO_SALIO`) | sí | Advertencia `ya_enviado_a_flit`. Sin `confirmarIrreversible: true` → **409 `confirmacion_requerida`** (rollback). Con ella: el outbox **no se toca** (`cancelarEnvioPendienteEnTx` → `ya_salio`; FLITO no retira nada de FLIT) e impuesto → `solicitado` con la misma limpieza de la fila siguiente. Evidencia `ya_enviado_a_flit = true` y `audit` «ya enviado a FLIT». Una nueva carga que lo vuelva a `pagado` reabre el envío (`programarEnvioComprobante` reabre `enviado`) |
| `recibo_impuesto` / `recibo_caja_impuesto` · impuesto `pagado`, envío **ya salió** | no (queda otro) | Advertencias `ya_enviado_a_flit` + `queda_otro_vigente` (confirmación). Solo retiro + `reprogramarEnvioComprobante` si la fila apuntaba al retirado: el que queda sale a FLIT como en un reemplazo (con `ya_cargado_gestor` no se reenvía, igual que hoy) |
| `recibo_impuesto` / `recibo_caja_impuesto` · impuesto `pagado`, envío no salió | sí | `cancelarEnvioPendienteEnTx` (§siguiente) → impuesto → `solicitado` vía `reversarEnTx(tx, imp, SOLICITADO, motivoTexto)` + limpieza propia: `pagado_en = NULL`, `valor_pagado = NULL`, `marcado_por_diferencia = false`. **Se conservan** `enviado_por_id`/`enviado_en` (`solicitado` = en gestión) y `liquidado_en`/`valor_liquidado` (la liquidación sigue vigente) |
| `recibo_impuesto` / `recibo_caja_impuesto` · impuesto `pagado`, envío no salió | no (queda otro) | solo retiro + `reprogramarEnvioComprobante(tx, id, elegido)` si la fila del outbox apuntaba al retirado; advertencia `queda_otro_vigente` |
| `recibo_impuesto` / `recibo_caja_impuesto` · impuesto no `pagado` | — | solo retiro |
| `recibo_impuesto_sin_marca_agua` · impuesto `solicitado`, única vigente | sí | **Excepción explícita a RN-R4 generalizada**: sigue `solicitado`; `liquidado_en = NULL`, `valor_liquidado = NULL`. Historial `campo = 'liquidado_en'` además del de soporte |
| `recibo_impuesto_sin_marca_agua` · impuesto `pagado` | — | complemento: solo retiro, sin cambio de estado ni de valores |
| `recibo_impuesto_sin_marca_agua` · otro estado o no única | — | solo retiro (`queda_otro_vigente` si no es única) |
| `derecho_tramite` · derecho registrado, **único** vigente | — | **409 `derecho_registrado`** (solo Reemplazar; `eliminable = false`) |
| `derecho_tramite` · derecho registrado, con **otro** vigente (duplicado, D3) | no | Advertencia `queda_otro_vigente`. Retiro y, si `flito_derechos_tramite.soporte_id` apuntaba al retirado, `UPDATE … SET soporte_id = <quedaVigente>` en la misma tx (hook `alRetirar` del adaptador) |

- `motivoTexto` = `Comprobante eliminado: <motivo>` o `Comprobante eliminado (sin motivo)`. Es lo que lleva el
  historial de estado (`registrarCambio`) y el `auditEnTx` de la reversa reutilizada.
- La limpieza propia (lo que `reversarEnTx` no hace hacia `solicitado`) vive en archivos **nuevos**:
  `flito-soat/flito-soat.soporte-retiro.ts` (`devolverSoatASolicitadoEnTx`, porque `flito-soat.service.ts` tiene techo
  congelado) y `flito-impuestos/flito-impuestos.soporte-retiro.ts` (`devolverImpuestoASolicitadoEnTx`,
  `limpiarLiquidacionEnTx`). Los llama el adaptador del tipo desde un hook `alRetirar(tx, contexto)` del núcleo.
- **SOAT compartido.** Devolver el SOAT a `solicitado` afecta a todos los trámites que lo comparten. La regla de vivo
  ya lo cubre (contexto `soat`: alguno en curso; contexto `tramite`: ese en curso). El historial de soporte va a todos
  los trámites del SOAT (P-3b).
- **Censo de vigencia.** Con el barrido, `EXISTS_COMPROBANTE_SOAT` usa `soporteVigente()`: un SOAT devuelto a
  `solicitado` sin factura vigente sale del censo esa misma noche.
- **Bloqueos.** (R5: este orden lo **sustituye** el de §«Devolución a la bolsa (R5)», trámite → bolsa → padre.) Orden de siempre (padre `FOR UPDATE` → trámites `FOR SHARE` → soporte `FOR UPDATE`) y, para el impuesto,
  después la fila del outbox `FOR UPDATE` (§siguiente). La comprobación «sostiene», «en vuelo», «ya salió» (advertencias +
  confirmación) y «único derecho» se repite **dentro** de la tx tras los bloqueos. Si el envío salió entre el GET y el
  POST, el POST sin confirmación responde `confirmacion_requerida` con `advertencias` y la UI repregunta.

### Devolución a la bolsa (R5, Bug #14815)

**Decisión (David, 1-dic, ronda 5).** Cuando Eliminar saca un SOAT o un impuesto de `pagado` (`efectoEliminar =
'vuelve_a_solicitado'`, con o sin `ya_enviado_a_flit`), la misma tx revierte el descuento que se cobró a la bolsa, igual
que la Reversa del Bug #14815 (ADR-0053 D4).

**Cómo, sin código nuevo de dinero.** Eliminar ya devuelve el registro con `reversarEnTx(tx, X, SOLICITADO,
motivoTexto)`. En el PR 1 de 14815, `reversarEnTx` de SOAT y de impuestos llama a `bolsaAlReversarSoat` /
`bolsaAlReversarImpuesto` antes de su `UPDATE`, y desde `pagado` hacia otro estado eso ejecuta
`exigirDescuentoDeItemReversible` + `revertirDescuentoDeItem`. Tras el rebase, Eliminar **hereda** la devolución por ese
camino. La Épica no llama a `revertirDescuentoDeItem` por su cuenta: sería un segundo contrato, que ADR-0053 D4 prohíbe
(y la segunda llamada sería un no-op). Lo que la Épica añade es el orden de locks, el 409 antes de escribir y el dato del
panel.

Ítem de bolsa, el mismo de 14815: impuesto `{ concepto: IMPUESTO, registroId: impuestoId, tramiteId:
flito_impuestos.tramite_id }`; SOAT `{ concepto: SOAT, registroId: soatId, tramiteId: null }` (RN-P4 de 14815: el SOAT no
bloquea trámite). Lo construye `itemDeRegistro` (export nuevo en `flito-bolsas`, §«Archivos por bloque»), no cada
adaptador.

**Orden de locks (R5; sustituye al de §«Eliminar con cambio de estado» y al de §Notas backend).** Trámite → bolsa →
ítem, el de ADR-0053 D3, en **todas** las tx del núcleo (Reemplazar y Eliminar) y en los dos envoltorios de Reversa:

1. Los trámites del contexto, en orden de `id`. El trámite dueño de un impuesto (`flito_impuestos.tramite_id`) se toma
   con `bloquearTramite` (`FOR UPDATE`) **directamente**, nunca `FOR SHARE` para subirlo después (dos tx con `SHARE` que
   suben a `UPDATE` se interbloquean). El resto, `FOR SHARE`. SOAT: todos `FOR SHARE`.
2. Las bolsas, solo si el efecto provisional mueve dinero (Eliminar `vuelve_a_solicitado`, Reemplazar el pago de un
   impuesto `pagado`, Reversa desde `pagado`). `exigirDescuentoDeItemReversible(tx, item)` bloquea las bolsas de las
   salidas vivas del ítem (por `bolsa_id`) y lanza `PeriodoCerradoError` → **409 `periodo_cerrado`** antes de la primera
   escritura. No cambia nada: el soporte sigue vigente, no hay evidencia, el estado sigue `pagado` y el outbox queda
   intacto.
3. El padre (`flito_soat` / `flito_impuestos` / `flito_derechos_tramite`) `FOR UPDATE`.
4. El soporte `FOR UPDATE`.
5. (impuesto) La fila del outbox `FOR UPDATE`.

Después, `reversarEnTx` → `bolsaAlReversar*` vuelve a tomar el trámite y las bolsas en la misma tx (Postgres lo
admite sin esperar) y revierte.

**Efecto provisional y recomprobación.** El efecto del paso 2 se calcula **sin** bloqueo con `efectoDeEliminar` (la
misma función del GET) y se recalcula tras el paso 5:

- Provisional `vuelve_a_solicitado` y real otro (alguien subió otra factura entretanto): sigue. Las bolsas bloqueadas
  sobran y no hay movimiento.
- Provisional otro y real `vuelve_a_solicitado` (alguien retiró el otro comprobante entretanto): **409
  `soporte_ya_cambiado`** sin escribir, porque tomar la bolsa después del padre invertiría el orden. La UI ya refresca
  con ese código.
- Residual aceptado: con el periodo cerrado, un provisional `vuelve_a_solicitado` que bajo lock ya no lo sería responde
  409 `periodo_cerrado`. Es una carrera de milisegundos y el reintento ve el estado nuevo.

**`motivo` de la bolsa.** `bolsaAlReversar*` espera `motivo: string` (el del SOAT hace `motivo.trim()`). Como la Épica
cambia `reversarEnTx` a `motivo: string | null`, la llamada pasa `motivo ?? 'sin motivo'`. Desde Eliminar llega
`motivoTexto` (`Comprobante eliminado: …`), así que el movimiento queda como «Reversa del SOAT: Comprobante eliminado:
…». No se edita la lógica de `flito-bolsas`.

**Dato del panel.** `devolucionBolsa = { valor }` sale de `descuentoVivoDeItem(lector, item)`: la suma de `valor` de las
salidas vivas del ítem con el mismo predicado de `revertirDescuentoDeItem` (`delItem` + `salidasVivasDe`), para que el
aviso y lo que se devuelve sean una sola verdad. `conCambio` lo calcula solo para el soporte con `efectoEliminar =
'vuelve_a_solicitado'` (una lectura por registro, no por soporte). El GET no anticipa `periodo_cerrado`, porque es un dato
contable que puede cambiar con un cierre: lo dice el POST.

| Camino | Bolsa |
|---|---|
| Eliminar · `vuelve_a_solicitado` (SOAT o impuesto, con o sin `ya_enviado_a_flit`) | devuelve lo cobrado (`bolsaAlReversar*` vía `reversarEnTx`); periodo cerrado → 409 `periodo_cerrado` |
| Eliminar · `queda_otro_vigente` (`efectoEliminar = null`) | **no se toca**: el estado no cambia (sigue `pagado`) y no hay prefijo de bolsa; `devolucionBolsa = null`; un periodo cerrado no bloquea |
| Eliminar · `pierde_liquidacion` | no se toca (el impuesto sigue `solicitado`; la liquidación no cobra bolsa) |
| Eliminar · derecho duplicado (D3) | no se toca (el derecho sigue registrado) |
| Reversar desde `pagado` | sin cambio de comportamiento: `bolsaAlReversar*` de 14815. El envoltorio solo ordena los locks (pasos 1 y 2) |
| Reemplazar el pago (`recibo_impuesto`) de un impuesto `pagado` | RN-R5: `recobrarAlReemplazarImpuesto` (neto cero; periodo cerrado → 409), por la ruta vieja y por la nueva |
| Reemplazar la caja de un impuesto `pagado` | no se toca: el valor no cambia (RN-R4) y RN-R5 de 14815 solo cubre el pago (P-32) |
| Reemplazar `factura_soat` de un SOAT `pagado` | no se toca: 14815 **no** tiene equivalente de RN-R5 en el SOAT (no existía reemplazo de la factura) y el valor no cambia (RN-R4 generalizada) |
| Reemplazar la liquidación o el derecho | no se toca |

### Cancelación del envío pendiente a FLIT (impuesto)

Archivo nuevo `apps/api/src/modules/flito-impuestos/flito-impuestos.envio-cancelacion.ts`:

```ts
/** FLIT ya recibió algo de este impuesto (no tiene reversa). Alimenta la advertencia `ya_enviado_a_flit` (GET y tx). */
export const ENVIO_SALIO = (e = flitoImpuestoEnviosFlit2): SQL => sql`(
     ${e.estado} IN ('enviado', 'ya_cargado_gestor')
  OR ${e.soporteEnviadoId} IS NOT NULL                    -- algo ya salió antes (p. ej. un reemplazo aún sin enviar)
  OR ${e.adjuntoId} IS NOT NULL OR ${e.archivoFlit1Id} IS NOT NULL)`;   // FLIT 2 / FLIT 1 ya recibió el archivo
/** Un worker la tomó y el arriendo sigue vigente: el HTTP puede estar en curso. Solo en la tx (409 transitorio). */
export const ENVIO_EN_VUELO = (e = flitoImpuestoEnviosFlit2): SQL =>
  sql`(${e.tomadoEn} IS NOT NULL AND ${e.tomadoEn} > now() - make_interval(mins => ${ARRENDAMIENTO_MIN}))`;
export async function envioYaSalio(lector: Lector, impuestoId: string): Promise<boolean>;   // ENVIO_SALIO
/** Dentro de la tx de Eliminar/Reversar, con el impuesto ya bloqueado. */
export async function cancelarEnvioPendienteEnTx(tx: Tx, impuestoId: string, ctx: { userId: number | null; username: string }):
  Promise<{ resultado: 'sin_envio' | 'cancelado' | 'ya_cancelado' | 'ya_salio'; yaEnviadoAFlit: boolean }>;
  // lanza CambioSoporteError(409, 'envio_en_curso') si ENVIO_EN_VUELO
```

Secuencia en la tx (Eliminar y Reversar): bloqueos → `ENVIO_EN_VUELO` ⇒ 409 `envio_en_curso` → advertencias
(`ENVIO_SALIO`) ⇒ sin `confirmarIrreversible` 409 `confirmacion_requerida` → retiro → `alRetirar` (cancelación o no-op).
Todo antes de la primera escritura, así que los dos 409 no dejan nada a medias.

| Estado del outbox | Cuenta como | Qué hace `cancelarEnvioPendienteEnTx` |
|---|---|---|
| sin fila | — | `sin_envio` (no-op); `yaEnviadoAFlit = false` |
| cualquier estado tomado por un worker dentro del arriendo (`ENVIO_EN_VUELO`) | **en vuelo** | **409 `envio_en_curso`** (rollback; transitorio) |
| `sin_comprobante` | pendiente | `ya_cancelado` (no-op); `yaEnviadoAFlit = ENVIO_SALIO` |
| `pendiente`, `en_espera`, `error` (fuera del arriendo) | **pendiente** | `UPDATE … SET estado = 'sin_comprobante', soporte_id = NULL, intentos = 0, proximo_intento_en = NULL, version = version + 1, tomado_por = NULL, tomado_en = NULL, sync_version_espera = NULL, en_espera_desde = NULL, ultimo_resultado = 'cancelado_por_retiro'` (+ `archivo_flit1_id = NULL, ultimo_paso = NULL` si `flit1`) y `audit_logs` como `reprogramarEnvioComprobante` («Envío a FLIT N cancelado por retiro del comprobante (estaba X)»). `yaEnviadoAFlit = ENVIO_SALIO` leído **antes** del UPDATE (p. ej. un reenvío pendiente tras un envío previo: FLIT tiene el anterior) |
| `enviado`, `ya_cargado_gestor` (fuera del arriendo) | **ya salió** | `ya_salio`: **no-op**, `yaEnviadoAFlit = true`. FLITO no retira nada de FLIT (D2). La fila queda como está: `programarEnvioComprobante` reabre `enviado` → `pendiente` con el soporte nuevo cuando el impuesto se vuelva a pagar; `ya_cargado_gestor` no se reabre (igual que hoy en el reemplazo, `REPROGRAMABLES`) |

- **Por qué `sin_comprobante` y no borrar la fila:** respeta los CHECK de la 0219/0221 (`sin_comprobante ⇔ soporte_id
  IS NULL`, `en_espera ⇔ columnas`) y es exactamente el estado del que `programarEnvioComprobante` reabre a `pendiente`
  cuando el impuesto se vuelva a pagar. Dejar la fila `pendiente` con el `soporte_id` retirado sería un defecto: si
  luego una reversa lleva el impuesto a `pagado` sin comprobante vigente, `programarEnvioComprobante` hace
  `onConflictDoNothing` y el worker enviaría el documento retirado.
- **Carrera con el worker.** El worker toma con `FOR UPDATE OF e SKIP LOCKED` (no bloquea `flito_impuestos`), marca
  `tomado_en` y hace el HTTP fuera de tx. Casos: (a) la tx de Eliminar bloquea la fila primero → el worker la salta y,
  tras el commit, ya no es candidata (`sin_comprobante` y el impuesto no está `pagado`); (b) el worker la tomó antes →
  `tomado_en` dentro del arriendo ⇒ `ENVIO_EN_VUELO` ⇒ 409 `envio_en_curso`, nada cambia; (c) un worker cuyo arriendo venció escribe su
  desenlace tarde → la guarda de `version` (RN-07) lo descarta porque la cancelación subió `version`. Orden de bloqueo:
  impuesto → trámites → soporte → fila del outbox (el mismo de `reprogramarEnvioComprobante`, que también se llama con
  el impuesto ya bloqueado). Sin interbloqueo con el worker porque este no bloquea el impuesto.
- **En vuelo = 409 transitorio (D2).** Durante ≤5 min (arriendo) Eliminar y Reversar responden `envio_en_curso`
  («reintenta en unos minutos») aunque el HTTP termine fallando. No es motivo de política: el GET no lo anticipa (R-9).
- **Granularidad (P-22 reinterpretada, D2).** «Ya enviado» se evalúa por **impuesto** (no por soporte) y alimenta la
  **advertencia** `ya_enviado_a_flit` del pago y la caja, no un bloqueo.
- **Trámite anulado (registro descartado) con comprobante ya enviado:** no pasa nada. El descarte por trámite muerto
  (14707) no toca FLIT ni el outbox, y no hay aviso (desde un trámite anulado no se puede Eliminar: `TRAMITE_NO_VIVO`).

### Diagrama de secuencia — Eliminar el pago de un impuesto pagado

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operaciones (admin)
    participant R as soportesCambioRouter
    participant C as flito-soportes-cambio.service
    participant A as Adaptador recibo (flito-recibos.cambio)
    participant K as envio-cancelacion
    participant DB as PostgreSQL
    participant Wk as Worker envío FLIT
    Op->>R: POST …/soportes/:soporteId/eliminar { motivo?, confirmarIrreversible? }
    R->>C: cambiarSoporte(eliminar)
    C->>DB: BEGIN · impuesto FOR UPDATE · trámites FOR SHARE · soporte FOR UPDATE · outbox FOR UPDATE
    alt ENVIO_EN_VUELO
        C-->>R: 409 envio_en_curso → ROLLBACK
    else ENVIO_SALIO y sin confirmarIrreversible
        C-->>R: 409 confirmacion_requerida { advertencias } → ROLLBACK
    else
        C->>DB: retirarSoporteEnTx (retirado_* + evidencia[ya_enviado_a_flit] + historial)
        C->>A: alRetirar(tx)
        A->>DB: elegirComprobante(tx) → null (lo sostenía)
        A->>K: cancelarEnvioPendienteEnTx(tx)
        alt pendiente
            K->>DB: estado = sin_comprobante, version + 1
        else ya salió
            K-->>A: ya_salio (no-op: FLIT conserva lo recibido)
        end
        A->>DB: reversarEnTx(→ solicitado) + limpiar pagado_en/valor_pagado/marcado_por_diferencia
        C->>DB: auditEnTx (yaEnviadoAFlit) · COMMIT
    end
    Wk-->>DB: (en vuelo, arriendo vencido) escribe desenlace solo si version igual → descartado
```

## Reversar retira a evidencia (decisión 2)

**Motivo opcional.** Ruta SOAT y ruta impuestos: `motivo: z.string().trim().max(500).optional()`. La ruta de impuestos
acepta además `confirmarIrreversible: z.boolean().optional()` (D2) y responde los mismos 409 que Eliminar
(`envio_en_curso`, `confirmacion_requerida` con `advertencias: ['ya_enviado_a_flit']`). La ruta del SOAT no lo necesita
(el SOAT no se envía a FLIT); su schema `strict` no lo admite. Se quita el mínimo de
5 en la ruta, en `exigirReversable` (deja de llamar a `exigirMotivo`, que sigue existiendo para otros usos) y en
`reversar` del impuesto. Textos sin motivo:

| Dónde | Con motivo | Sin motivo |
|---|---|---|
| `registrarCambio` (historial de estado) | `Reversa: <motivo>` | `Reversa (sin motivo)` |
| `auditEnTx` impuesto | `Reversa <de>→<a>: <motivo>` | `Reversa <de>→<a> (sin motivo)` |
| `audit` de la ruta (ambas) | `Reversa → <a>: <motivo>` | `Reversa → <a> (sin motivo)` |

Un helper `textoConMotivo(prefijo, motivo?)` en `shared/soportes/soporte-retiro.ts` produce las tres formas (`: x` o
` (sin motivo)`). `reversarEnTx` cambia `motivo: string` por `motivo: string | null` y usa el helper; la desaplicación
(#13903) sigue pasando su motivo, así que su texto no cambia.

**Qué se retira** (`accion = 'eliminado'`, `via = 'reversa'`; solo soportes `cambiable` según
`soportes-cambiabilidad.ts` — los de conciliación, Siigo, logística o en revisión quedan vigentes y la reversa sigue):

| Registro · origen → destino | Se retira | Limpieza adicional |
|---|---|---|
| SOAT `pagado` → `solicitado` / `con_novedad` / `pendiente` | todas las `factura_soat` vigentes | `pagado_en`, `valor_pagado` (hacia `pendiente` ya lo hace `reversarEnTx`) |
| SOAT otro → otro, o → `pagado` | nada | — |
| Impuesto `pagado` → `solicitado` / `con_novedad` | `recibo_impuesto` + `recibo_caja_impuesto` vigentes | en vuelo → 409 `envio_en_curso`; ya salió → advertencia `ya_enviado_a_flit` con `confirmarIrreversible` y outbox intacto (D2); pendiente → `cancelarEnvioPendienteEnTx`; + `pagado_en`, `valor_pagado`, `marcado_por_diferencia` |
| Impuesto `pagado` → `pendiente` | pago + caja **y** la liquidación | lo anterior + `liquidado_en`, `valor_liquidado` (P-18 decidida) |
| Impuesto `solicitado` / `con_novedad` → `pendiente` | la liquidación vigente | `liquidado_en`, `valor_liquidado` (P-18 decidida) |
| Impuesto otro → otro, o → `pagado` | nada | — (a `pagado` sigue `programarEnvioComprobante`) |

- **Dónde vive.** No dentro de `reversarEnTx`: en un envoltorio nuevo por módulo,
  `flito-soat/flito-soat.reversa-retiro.ts` (`reversarConRetiroEnTx`) y `flito-impuestos/flito-impuestos.reversa-retiro.ts`.
  Cada `reversar(...)` reemplaza su `reversarEnTx(tx, …)` por `reversarConRetiroEnTx(tx, …)` (una línea; en
  `flito-soat.service.ts` congelado se compensa la línea del import, **sin crecer**). El envoltorio: bloquea el padre
  `FOR UPDATE`, retira con `retirarSoporteEnTx` (contexto `soat`/`impuesto`, `tramite_id` del impuesto o NULL en SOAT),
  en el impuesto aplica la misma secuencia que Eliminar (en vuelo, advertencia + confirmación, cancelación), llama a `reversarEnTx` y hace la limpieza adicional.
- **Desaplicación de conciliación (HU #13903): NO retira.** Sigue llamando a `reversarEnTx` directo. El comprobante
  aplicado es de conciliación (motivo `conciliacion`, solo consulta) y su ciclo es el de la desaplicación (la fila vuelve
  a `pendiente` o `descartado`). Tampoco aplica la regla «ya enviado» ni la cancelación del outbox en ese camino: se
  declara como Nota (D-5). Sin cambio de comportamiento allí.
- **Sin regla de vivo ni permiso nuevo.** La reversa conserva su función (`soat.solicitud.reversar`,
  `impuestos.tramite.reversar`) y no exige trámite en curso: el retiro es su efecto, no una acción de cambio de soporte.
- **Respuesta.** Las rutas de reversa siguen respondiendo el detalle (`responderDetalle`); los 409 nuevos van con
  `{ error, codigo: 'envio_en_curso' | 'confirmacion_requerida', advertencias? }` (el `handleError` del módulo pasa `codigo` si el error lo trae; si
  `ImpuestoError` no lo soporta, una subclase en el archivo nuevo).
- **Cómo sabe el detalle si hay comprobante vigente (pedido de UX).** Ningún dato que hoy lean `DetalleSoat` /
  `DetalleImpuesto` lo dice con la semántica correcta (vigente = no descartado **y** no retirado, y solo los
  `cambiable`). Se añade `EstadoCambioSoportes.reversa: RetiroAlReversar[]` en `GET {base}/:id/soportes/cambio`
  (contextos `soat`/`impuesto`): por cada destino admitido, qué soportes se retirarían y qué advertencias lleva
  (`comprobanteEnviadoAFlit: true` → la reversa exige `confirmarIrreversible`; ya no hay destino bloqueado, D2). Lo calcula `retiroAlReversar` (`soportes-cambiabilidad.ts`), **la misma función** que usa el
  envoltorio de la reversa al ejecutar. No se toca la respuesta del detalle (`responderDetalle`), que vive en routers
  grandes. El detalle lo pide al abrir el modal de reversa (la función de lectura de soportes ya la tiene `admin`, que
  es quien reversa); si la llamada falla, el modal muestra el aviso genérico y no bloquea la reversa (el servidor
  decide igual).
- **UI (PR 2).** El modal de reversa de `DetalleSoat`/`DetalleImpuesto` deja el motivo opcional y, si
  `reversa[destino].soportes` no está vacío, añade la advertencia («El comprobante actual se retira y queda como
  evidencia»); si `reversa[destino].comprobanteEnviadoAFlit`, añade la advertencia irreversible y un
  check de confirmación, y envía `confirmarIrreversible: true` (D2). Un 409 `envio_en_curso` se muestra en línea.

- **Bolsa (R5).** La Reversa **no cambia** de comportamiento: la devolución a la bolsa ya la hace `reversarEnTx` con
  `bolsaAlReversarSoat` / `bolsaAlReversarImpuesto` (PR 1 de 14815), y las rutas ya traducen `PeriodoCerradoError` a
  409 `periodo_cerrado` (`cuerpoPeriodoCerrado`). Al rebasear, `reversarConRetiroEnTx` conserva esas llamadas (invoca
  `reversarEnTx`, no lo copia) y aplica antes de su `FOR UPDATE` del padre los pasos 1 y 2 de §«Devolución a la bolsa
  (R5)»: trámite (impuesto) → `exigirDescuentoDeItemReversible` → padre. Sin ese prefijo, el envoltorio bloquearía ítem →
  trámite → bolsa, al revés que los embudos de 14815.

## SOAT con contraseña (decisión 3)

Se elimina P-7. El reemplazo de `factura_soat` reutiliza el desbloqueo del Bug #14569:

- **Multipart.** Campo opcional `contrasena` junto a `archivo`. Zod `z.string().min(1).max(128).optional()` sobre
  `req.body` después de `recibir`. Es PII (a menudo la cédula o la placa): **nunca** va a `logger`, `audit`, historial,
  evidencia ni al mensaje de error; el `audit` de rechazo solo lleva el código.
- **Adaptador** (`flito-soat.soporte-cambio.ts`): `preparar()` arma el `ArchivoConClave` como lo hace la carga individual
  y llama a `abrirFacturaCifrada` (`flito-soat-factura-cifrada.ts`) **antes** del dedup: el hash se calcula sobre el PDF
  abierto, y el original cifrado nunca se archiva. Solo aplica a `factura_soat`; en los demás tipos el campo se ignora
  (no se lee).
- **Modo «nombre como contraseña»: no se soporta** en el reemplazo. El multipart **no** acepta `usarNombreComoClave`
  (Zod `strict` sobre los campos de texto: si llega, 400 `archivo_invalido`); el adaptador fija
  `usarNombreComoClave = false`. Técnicamente saldría gratis (un flag), pero en ese modo el nombre del archivo **es** la
  clave, y el reemplazo escribe ese nombre en `nombre_vigente` de la evidencia y en el historial de todos los trámites
  (la clave quedaría a la vista; el Bug #14569 ya dejó ese problema como work item aparte para el audit de la carga
  individual). Además multiplica procesos qpdf por petición. **La UX quita el check** «Usar el nombre del archivo como
  contraseña» del panel de reemplazo; la carga de SOAT de siempre lo conserva.
- **Códigos.**

  | Caso | HTTP | `codigo` |
  |---|---|---|
  | PDF cifrado y sin `contrasena` (`requiere-contrasena`) | 422 | `archivo_protegido` (la UI muestra `CampoContrasenaPdf`) |
  | `PdfContrasenaIncorrectaError` | 422 | `contrasena_incorrecta` (nuevo) |
  | `QpdfNoDisponibleError` | 503 | `ocr_no_disponible` (se reutiliza: misma copia «el procesamiento no está disponible, intenta más tarde»; no se crea `pdf_no_disponible`) |

- **Fuerza bruta.** La cubre `soportesCambioLimiter` (30 / 15 min por usuario). Cada intento rechazado deja audit sin la clave.
- **Web (PR 2).** `PanelCambioSoporte` reutiliza `components/flito/soat/CampoContrasenaPdf.tsx` tras un 422
  `archivo_protegido` y reintenta con `contrasena`; la clave vive solo en el estado del componente y se borra al cerrar.

## Impuesto compartido (V2 acotada a la misma compañía) (decisión 4)

### (1) De dónde sale cada llave en el trámite

| Llave | Fuente en FLITO | Calidad del dato hoy |
|---|---|---|
| **Vehículo** | `flito_tramites.vehiculo_id` (P-13 decidida: no la placa literal) | Estable también en matrícula inicial |
| **Número de documento del propietario** | `flito_compradores.numero_documento` con `tramite_id = T` y **`orden = 0`** (principal; P-12 decidida). Lo escribe el sync: FLIT 1 en `mapeo-compradores.ts`, FLIT 2 en `flit2-mapeo.ts` → `compradoresDesdeFlit2` | En claro. Falta cuando el trámite FLIT 2 viene **enmascarado** (RN-19) o cuando el principal se omitió |
| **Tipo de documento** | `flito_compradores.tipo_documento`: comodín mientras sea NULL (P-14 decidida) | NULL en las filas del sync |
| **Organismo de tránsito** | `flito_tramites.organismo_codigo` | Bueno |
| **Año gravable** (P-15 decidida) | año de `COALESCE(fecha_creacion_flit, created_at)` en `TZ_COLOMBIA` = `anioGravable` del impuesto | Bueno |

**Comprador frente a propietario.** El contrato FLIT 2 (`docs/integraciones/flit2-api.md:216-219`) dice que
`compradores` son los actores `comprador` del trámite y, si no hay ninguno, los `propietario`. El vendedor no se
sincroniza. Se acepta el principal de `flito_compradores` (P-12).

### (2) Cálculo de hermanos — `apps/api/src/modules/flito-impuestos/impuesto-hermanos.ts`

Dos funciones, una sola CTE de llaves (sin proyectar el documento: no es lectura PII hacia afuera, §16):

```ts
/** Todos los trámites hermanos del impuesto (cualquier compañía). Solo para la regla de vivo del contexto `impuesto`. */
export async function tramitesHermanosDeImpuesto(lector: Lector, impuestoId: string): Promise<string[]>;
/** Impuestos «compartidos» con el trámite B: el de un trámite A hermano de B, MISMA compania_id que B, mismo año gravable.
 *  Lo usan la pertenencia/evidencia/historial del contexto `tramite` y `soportesDeTramite(..., { conHermanos: true })`. */
export async function impuestosCompartidosConTramite(lector: Lector, tramiteId: string): Promise<{ impuestoId: string; idFlitDueno: string | null }[]>;
```

```sql
-- núcleo de llaves (A = dueño del impuesto, B = candidato)
JOIN flito_tramites tB    ON tB.vehiculo_id = tA.vehiculo_id AND tB.organismo_codigo = tA.organismo_codigo AND tB.id <> tA.id
JOIN flito_compradores cA ON cA.tramite_id = tA.id AND cA.orden = 0
JOIN flito_compradores cB ON cB.tramite_id = tB.id AND cB.orden = 0
                         AND regexp_replace(cB.numero_documento, '\D', '', 'g') = regexp_replace(cA.numero_documento, '\D', '', 'g')
                         AND (cB.tipo_documento IS NULL OR cA.tipo_documento IS NULL OR cB.tipo_documento = cA.tipo_documento)
WHERE extract(year FROM COALESCE(tB.fecha_creacion_flit, tB.created_at) AT TIME ZONE 'America/Bogota') = i.anio_gravable
-- + en impuestosCompartidosConTramite: AND tA.compania_id = tB.compania_id AND tA.compania_id IS NOT NULL
-- + el impuesto no `descartado`
```

- **Sin llave no hay hermanos** (comprador principal ausente, enmascarado o purgado): vale la regla 1:1; para la regla
  de vivo falla cerrado (solo su trámite).
- **`compania_id` NULL** en cualquiera de los dos lados ⇒ no comparten visibilidad.

### (3) Qué cambia

| Superficie | Cambio |
|---|---|
| Regla de vivo, contexto `impuesto` | en curso si su trámite **o cualquier** hermano (cualquier compañía) está en curso. `EstadoCambioSoportes.tramitesEnCurso` cuenta todos |
| Pertenencia, contexto `tramite` (B) | además de `imp(B)`, los soportes de `impuestosCompartidosConTramite(B)` (misma compañía). Regla de vivo sobre **B** |
| Evidencia, contexto `tramite` (B) | incluye la evidencia de esos impuestos (misma compañía) |
| Historial de soporte de un impuesto | su trámite + los hermanos **de la misma compañía** (como P-3b del SOAT) |
| `soportesDeTramite(tramiteId, opciones?: { conHermanos?: boolean })` (`shared/soportes/soportes-consulta.ts:347`) | con `conHermanos: true` añade los soportes vigentes de los impuestos compartidos con `origen: 'impuesto'` y `heredadoDe` del dueño (D5; sustituye a `compartidoCon`). También activa `heredadoDe` en los soportes del SOAT compartido. **Default `false`** |
| Quién pasa `conHermanos: true` | solo las entradas del visor **sin enlace**: `flito-tramites.routes.ts:184` (Gestión de trámites). Los detalles de SOAT e impuesto ya ven el soporte por su padre. **Finanzas** (`finanzas.routes.ts:340`, reporte de costos) **no** la pasa: sin cambio de comportamiento |

`SoporteVista` gana `heredadoDe?: HeredadoDe | null` (opcional, retrocompatible; ver (5)). El `compartidoCon` del borrador
del 1-dic **se retira**: `heredadoDe` lo cubre y además cubre el SOAT.

**Regla de frontera (decidida: solo misma compañía).** Un documento del impuesto de A es visible y accionable desde B
**solo si** `tA.compania_id = tB.compania_id` (ambos no NULL). Tres capas la sostienen: (1) `tramiteEnAlcance(B)`
acota B a la compañía del usuario; (2) `impuestosCompartidosConTramite` exige la misma compañía en SQL, de modo que la
pertenencia (404 si no), la evidencia, «Ver anterior» y la lista del visor nunca incluyen impuestos de otra compañía;
(3) sin enlace (`soloSinEnlace()` en las rutas nuevas; `conHermanos` solo sin enlace en la lista). Los hermanos de otra
compañía solo entran en el **conteo** de la regla de vivo del contexto `impuesto` (`tramitesTotal`/`tramitesEnCurso`),
que no proyecta ni ids ni documentos suyos. Test obligatorio: hermano de otra compañía → 404 en `…/soportes/:soporteId/…`
y ausente en lista y evidencia.

### (4) Impacto sobre 14707 (ADR-0049) — la fila 1 la resuelve D5

| Punto | Hoy | Qué pasa con impuestos compartidos | Riesgo |
|---|---|---|---|
| `flito-sync/descarte-impuesto.ts` (D5/D6) | El impuesto de un trámite muerto **siempre** pasa a `descartado` por ser 1:1, incluso `pagado` | Si A muere y B (vivo, mismas llaves) dependía de ese impuesto, el impuesto compartido se descarta: sale de reportes y de la cola. **Con la corrección 14707 (PR 1, R4), además sus soportes pasan a `descartado` si A murió por anulado/abortado: B dejaría de ver el comprobante** | **Alto → mitigado por D5** (R-7, ver (5)): el impuesto con hermano no muerto de la misma compañía ya no se descarta. `impuestoBloqueantePorVehiculo` ignora `descartado`; el sync o las excepciones pueden crear un impuesto `pendiente` para B y pagarlo otra vez. D11 libera los comprobantes |
| `impuesto-por-vehiculo.ts` | Bloquea crear otro impuesto si el **vehículo** tiene uno `solicitado`/`pagado` del año en curso | Llave más ancha que la de hermanos | **Medio:** falso bloqueo de un dueño nuevo u otro organismo |
| `flito-recibos.service.ts:498-506` (`buscarCandidato`, D10) | El cruce por placa exige `TRAMITE_VIVO()` | Con A muerto, un recibo del impuesto compartido no cruza aunque B viva | **Medio** |

Resuelto por D5 (P-19, sin ADR aparte; la supersede parcial de ADR-0049 la declara ADR-0052): no se re-ancla; **no se
descarta mientras viva un hermano** de la misma compañía que lo comparte. Detalle en (5). Las filas 2 y 3 siguen como
deuda declarada, fuera de alcance.

### (5) Herencia del comprobante y marca de origen (D5, P-19 resuelta)

**Regla (David).** Si se crea un trámite nuevo con la misma información que uno **vivo o completado** y el comprobante
sigue vigente, el comprobante **pasa (se comparte)** al nuevo, y el visor del nuevo lo marca con su origen. No se copia
ni se mueve ninguna fila: la herencia usa los mecanismos de compartir que ya existen.

| Registro | Cómo llega al trámite nuevo | Qué añade esta Épica |
|---|---|---|
| SOAT | Mecanismo existente: el trámite nuevo queda ligado al mismo `soat_id` (sync / D3a-D3b de ADR-0049). Sin cambio | la marca `heredadoDe` |
| Impuesto | V2 (§(2)): el nuevo es hermano por llaves (misma compañía, mismo año gravable). Se calcula al leer; no se escribe nada | la marca `heredadoDe` (sustituye a `compartidoCon`) y la guarda del descarte (abajo) |
| Derecho | 1:1 con su trámite | — (sin herencia) |

**Cálculo de `heredadoDe`** (`soportes-consulta.ts`, solo con `conHermanos: true` = Gestión de trámites sin enlace;
lectura sin PII):

- **Origen del registro.** Impuesto: su trámite dueño (`flito_impuestos.tramite_id`). SOAT: el trámite ligado al
  `soat_id` más antiguo por `COALESCE(fecha_creacion_flit, created_at)` (desempate por `id`), en cualquier estado.
- `heredadoDe = { tramiteId: origen.id, idFlit: origen.id_flit }` si el origen **no** es el trámite que se está viendo
  **y** ambos tienen la misma `compania_id` no NULL (frontera de §(3)). Si no, `null`. `idFlit` es el identificador que
  Operaciones ya ve del trámite (el `FL-…` de la franja y de «Compartido con»): `flito_tramites.id_flit`, `NOT NULL
  UNIQUE` (`schema/tramites.ts:314`); no existe una columna `consecutivo`. P-28.
- La evidencia (`EvidenciaSoporte.heredadoDe`) usa la misma regla con el registro padre de la fila.
- En los contextos `soat` e `impuesto` no hay «trámite actual»: `heredadoDe` no aplica; la franja ya dice «Usado en N
  trámites».

**Bordes (D5):**

- **Origen ya muerto cuando nace el nuevo:** no hay herencia. El descarte de ADR-0049 ya sacó el registro (un impuesto
  `descartado` no entra en V2 y un SOAT descartado no se liga). Si el origen murió por anulado/abortado, la corrección
  14707 (PR 1, R4) descartó además sus soportes y el hash queda libre para el trámite nuevo. Si murió por **revocado**,
  los soportes siguen vigentes y su archivo sigue ocupando el hash: el trámite nuevo no puede volver a cargar ese mismo
  documento (`duplicado`), coherente con que el revocado conserva lo cobrado (D11 de ADR-0049). R-15.
- **El dueño se anula mientras un hermano no muerto comparte:** el registro **no** se descarta y el hermano lo conserva.
  - SOAT: ya era así (D3a con consumidor, `soatsConservados`).
  - **Impuesto: no era así.** `descarte-impuesto.ts` lo descarta siempre por ser 1:1 (§(4)). Se añade la guarda
    `impuestoConHermanoNoMuerto(tx, impuestoId)` en `impuesto-hermanos.ts`: misma CTE de llaves, misma compañía (ambas
    no NULL), hermano con `estado IS DISTINCT FROM 'anulado'` (en curso o completado). Si existe, el descarte se salta y
    la traza del orquestador lo registra como conservado (sin PII). Cuando muere el último hermano, la siguiente pasada
    del descarte lo descarta (idempotente). Es supersede parcial de ADR-0049, declarada en ADR-0052 (P-27).
- **Riesgo residual de doble pago** (un operador toma el heredado como propio o paga otra vez): mitigado por la marca
  de origen; aceptado por David (R-14).

## Corrección 14707: soportes de un registro descartado (decisión 5)

> **R4 (David 1-dic, ronda 4; revierte la rama `BUG/` de D6/P-21):** se entrega **dentro de la Épica, en el PR 1**, sin
> Bug en ADO ni rama aparte. Usa `retirado_en`/`soporteVigente()` y comparte `descarte-impuesto.ts` con la guarda D5, así
> que va **después** del esquema: la migración `NNNN+2` en el bloque 0 (tras `NNNN` y `NNNN+1`) y el código caliente en
> el sub-bloque **B6**, tras B5, mismo agente y en serie. **Alcance acotado en R4:** solo trámites muertos por `anulado`
> o `abortado`.

**Regla.** Cuando un SOAT o un impuesto pasa a `descartado` por trámite muerto, **todos sus soportes vigentes** pasan a
`flito_soportes.descartado = true`: el hash queda libre en el dedup (`facturaDuplicada`, `hashReciboYaCargado`,
`duplicadoPorHash`), salen de los listados y el archivo se conserva (no va a `flito_storage_borrados_pendientes`). **No**
va a la evidencia (no es un retiro: el documento ya no tiene validez). Lo que se conserva o hereda para un vivo no se
toca: D3a con consumidor (`soatsConservados`), D3b/D9 (`heredar`) y el pagado de otro origen.

**Alcance por vigencia (R4).** Solo cuando la vigencia del trámite muerto **libera pagos** (`vigenciaLiberaPagos` de
`packages/shared-types/src/flito-tramite-vigencia.ts`: `anulado` o `abortado`; un muerto sin `flit_estado` reconocible
cuenta como `anulado`, igual que en `vigenciaTramite`). Un trámite **revocado** conserva sus soportes vigentes, igual que
conserva lo cobrado (D11/D8 de ADR-0049): su SOAT o impuesto se sigue descartando como hoy, pero sus `flito_soportes` no
pasan a `descartado`, siguen visibles en su visor como hoy y su archivo sigue bloqueando el dedup (R-15). Es el mismo
criterio con que el orquestador ya libera comprobantes y bolsa (`propios = vigenciaLiberaPagos(vigencia)` en
`descarte-tramite-muerto.ts`): soportes y comprobantes se liberan juntos o no se liberan.

**Excepción decidida (documentos de conciliación).** No se descartan los soportes que pertenecen al flujo de
conciliación, porque los gobierna D11 (liberación de comprobantes) y descartarlos ocultaría pruebas de pago en
conciliación, organismo y bolsas:

- `origen IN ('conciliacion', 'comprobante')` o `conciliacion_boleta_id IS NOT NULL`;
- referenciados por cualquier fila de `flito_comprobantes` (`soporte_id` o `soporte_aplicado_id`, **en cualquier
  estado**: así el resultado no depende de si D11 ya liberó el comprobante y el caliente coincide con el saneo);
- referenciados por `flito_organismo_pagos` o `flito_bolsas_unicas*` (FKs RESTRICT). Como el descarte es un `UPDATE`,
  RESTRICT no se dispara; la exclusión es semántica, no de integridad.

Los retirados (`retirado_en IS NOT NULL`) tampoco se tocan: siguen siendo evidencia. Derechos de un trámite muerto:
fuera de alcance (ADR-0049 no los descarta).

**Caliente.** Archivo nuevo `apps/api/src/modules/flito-sync/descarte-soportes.ts`:

```ts
/** Épica #14783 (corrige 14707, R4): descarta los soportes vigentes de un SOAT o impuesto descartado por un trámite
 *  muerto que libera pagos (anulado | abortado). Revocado → 0, sin tocar nada. Devuelve cuántos. */
export async function descartarSoportesDelRegistroEnTx(
  tx: Tx,
  padre: { soatId: string } | { impuestoId: string },
  motivo: MotivoDescarte, // vigencia del trámite muerto: `c.motivo` del ContextoDescarte
): Promise<number>;
```

- **La guarda vive dentro de la función** (`if (!vigenciaLiberaPagos(motivo)) return 0;`): un solo sitio decide, el
  test unitario la cubre sin pasar por el orquestador y ningún llamador filtra por su cuenta.
- `descarte-soat.ts`: una llamada al final de `marcarDescartado` con `c.motivo` (cubre D3c y D3a/B2; no corre en
  `heredar` ni en el conservado). Si `marcarDescartado` no recibe el contexto, se le pasa `motivo` como parámetro.
- `descarte-impuesto.ts`: una llamada tras el `UPDATE` a `descartado`, con `c.motivo`. Va después de la guarda D5 (B5):
  si el impuesto se conserva por un hermano no muerto, no hay descarte ni llamada.
- `descarte-tramite-muerto.ts` (orquestador): **sin cambio de lógica**. La vigencia ya viaja en `c.motivo`
  (`vigenciaTramite(estado, flitEstado)`) y el orquestador ya corta en `'vigente'`. Solo la traza: el `detail` del
  historial y el `log.info` incluyen `soportesDescartados` (sin PII); en un revocado sale `0`.
- `ResultadoDescarte` (`descarte-comun.ts`) gana `soportesDescartados: number` (traza del orquestador, sin PII).
- Mismo predicado de exclusión que la migración, escrito una vez como SQL exportado (`SOPORTE_DE_CONCILIACION`) y
  reutilizado por el test de la migración.

**Saneo histórico — `NNNN+2_flito_soportes_descarte_registro_descartado.sql`** (bloque 0 del PR 1, después de la de
retiro porque usa `retirado_en`; R4: excluye los registros de trámites revocados):

```sql
-- NNNN+2_flito_soportes_descarte_registro_descartado.sql
-- Épica #14783 (ADR-0052, decisión 5; corrige la Épica #14707 / ADR-0049). Los soportes vigentes de un SOAT o impuesto
--   `descartado` (0319 A/B1/B2 y el descarte en caliente previo a este código) pasan a descartado = true: libera el hash
--   del dedup y los saca de los listados; el archivo se conserva. Excluye los documentos de conciliación (D11) y los
--   retirados (evidencia). R4: solo registros descartados por trámite anulado/abortado (o muerto sin flit_estado
--   reconocible = anulado, espejo de vigenciaTramite); un revocado conserva sus soportes (D11 de ADR-0049).
--   Sin BEGIN/COMMIT. Idempotente: la 2.ª corrida actualiza 0 filas.
DO $saneo_NNNN$
DECLARE n integer := 0;
BEGIN
  WITH d AS (
    UPDATE flito_soportes sp
       SET descartado = true
     WHERE sp.descartado = false
       AND sp.retirado_en IS NULL
       AND (   sp.soat_id IN (
                 SELECT s.id FROM flito_soat s
                  WHERE s.estado = 'descartado'
                    AND EXISTS     (SELECT 1 FROM flito_tramites t WHERE t.soat_id = s.id AND t.estado = 'anulado')
                    AND NOT EXISTS (SELECT 1 FROM flito_tramites t WHERE t.soat_id = s.id AND t.estado = 'anulado'
                                       AND lower(btrim(t.flit_estado)) = 'revocado'))
            OR sp.impuesto_id IN (
                 SELECT i.id FROM flito_impuestos i
                   JOIN flito_tramites t ON t.id = i.tramite_id
                  WHERE i.estado = 'descartado'
                    AND t.estado = 'anulado'
                    AND lower(btrim(COALESCE(t.flit_estado, ''))) <> 'revocado'))
       -- (bloque 0) `flito_soportes.origen` no existe: es un campo calculado de `SoporteVista`; lo cubren
       -- `conciliacion_boleta_id IS NULL` y el NOT EXISTS sobre `flito_comprobantes`.
       AND sp.conciliacion_boleta_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM flito_comprobantes c WHERE c.soporte_id = sp.id OR c.soporte_aplicado_id = sp.id)
       AND NOT EXISTS (SELECT 1 FROM flito_organismo_pagos op WHERE op.soporte_id = sp.id)
       -- + un NOT EXISTS por cada tabla flito_bolsas_unicas* con FK a flito_soportes (backend las enumera de pg_constraint)
    RETURNING 1
  )
  SELECT count(*) INTO n FROM d;
  RAISE NOTICE 'saneo 14783: soportes de registros descartados → descartado=%', n;
END $saneo_NNNN$;
```

- `flito_soat.estado = 'descartado'` solo existe desde la 0317 (Épica 14707) y el trigger FL409 impide salir de él: el
  descarte del soporte es coherente e irreversible como el del registro. No hay otro camino que lleve un SOAT/impuesto a
  `descartado`.
- Sin audit por fila (saneo masivo); el conteo va al log del initContainer `db-apply`, como la 0319.
- **Filtro de vigencia (R4).** La normalización de `flit_estado` copia literal la de `vigenciaTramite` (si allí es
  `trim().toLowerCase()`, aquí `lower(btrim(…))`); el test de la migración lo fija. La liga trámite → SOAT es la misma que
  usa `descarte-soat.ts` (`flito_tramites.soat_id`; backend la confirma). Con varios trámites muertos ligados a un SOAT,
  **basta uno revocado para conservar** (conservador; en caliente decide el trámite que dispara el descarte, que es único
  porque FL409 impide volver a descartar). Un impuesto sin `tramite_id` no se sanea (el `JOIN` lo deja fuera).
- **Tests (sub-bloque B6, P1):** `__tests__/db/migracion-NNNN+2.test.ts` (descarta el vigente de un SOAT B2 y de un
  impuesto descartados por trámite anulado, por abortado y por muerto sin `flit_estado` reconocible; **no** toca los de
  un SOAT o impuesto descartado por trámite **revocado**, ni el de conciliación, el referenciado por
  `flito_organismo_pagos`, el retirado ni el de un SOAT vivo; 2.ª corrida = 0) y los tests existentes del descarte de
  `flito-sync` ampliados (D3c y D3a/B2 descartan soportes con anulado y con abortado; D3a conservado y D3b no; **revocado
  → registro `descartado`, soportes intactos, `soportesDescartados = 0` y el mismo PDF en otro registro sigue siendo
  `duplicado`**; el impuesto descartado por anulado libera el hash: cargar el mismo PDF en otro impuesto ya no es
  `duplicado`; impuesto conservado por D5 → soportes intactos).

**Qué no cambia con R4.**

- **D5 / `impuestoConHermanoNoMuerto`:** no cambia. La guarda corre antes del descarte y mira al hermano
  (`estado IS DISTINCT FROM 'anulado'`), no la vigencia del dueño: con un hermano no muerto de la misma compañía el
  impuesto no se descarta, muera el dueño por anulado, abortado o revocado. `heredadoDe` tampoco: se calcula al leer,
  sobre registros no descartados.
- **R-7:** no cambia de nivel ni de residual. Con dueño revocado y sin hermano, el impuesto se descarta (como hoy) y
  conserva sus soportes: nadie lo hereda (no hay hermano) y el hash ocupado impide reusar ese comprobante en otro
  impuesto, que es justo la protección que D11 da a lo cobrado por un revocado.

## Contrato de endpoints

Hay cinco rutas por montaje. `{base}` es `/api/flito/tramites`, `/api/flito/soat` o `/api/flito/impuestos`. Solo van
**uuids opacos** en el path. Todas las rutas llevan `authMiddleware` (en el archivo, por `permisos.reconduccion-cierre`),
`Cache-Control: no-store` y `soloSinEnlace()`. Entradas UI (decisión 7): Gestión de trámites (botón de la fila +
pestaña Soportes del detalle), detalle del SOAT y detalle del impuesto («Ver soporte»). Finanzas, Derechos y
Comprobantes siguen solo consulta (no montan `gestion`).

| Método y ruta | Guarda | Entrada | 200 |
|---|---|---|---|
| `GET {base}/:id/soportes/cambio` | función de lectura del contexto¹ | — | `EstadoCambioSoportes` |
| `GET {base}/:id/soportes/evidencia` | lectura¹ + `logPiiAccess` | — | `EvidenciaSoporte[]` (desc, tope 200) |
| `GET {base}/:id/soportes/evidencia/:evidenciaId/anterior` | lectura¹ + `logPiiAccess` | — | `DocumentoAnterior` `{ url, nombreArchivo, contentType }` |
| `POST {base}/:id/soportes/:soporteId/reemplazar` | `exigirFuncion('tramites.soportes.cambiar')` → `soportesCambioLimiter` → `recibir` → `archivoConMimeReal` | multipart: `archivo` (uno; PDF/JPG/PNG; ≤ 15 MB) + `contrasena?` (1–128, solo `factura_soat`, PII). **No** acepta `usarNombreComoClave` | `RespuestaCambioSoporte` |
| `POST {base}/:id/soportes/:soporteId/eliminar` | `exigirFuncion('tramites.soportes.cambiar')` → `soportesCambioLimiter` | JSON `{ motivo?: string; confirmarIrreversible?: boolean }` (Zod `strict`; `motivo` `trim`, `max(500)`) | `RespuestaCambioSoporte` |

¹ La función de lectura es `tramites.tramite.ver_soportes`, `soat.solicitud.ver_soportes` o `impuestos.tramite.ver_soportes`,
la misma que la de `GET {base}/:id/soportes`. Los enlaces (cliente/proveedor) quedan fuera por `soloSinEnlace()` (P-10).

**Cambios en rutas existentes (PR 1):** `POST /api/flito/soat/:id/reversar` y `POST /api/flito/impuestos/:id/reversar`
(motivo opcional; en el impuesto, `confirmarIrreversible?` y 409 `envio_en_curso` / `confirmacion_requerida`); `POST /api/flito/impuestos/:id/recibos/reemplazar-pago`
(409 `TRAMITE_NO_VIVO`); `GET /api/flito/tramites/:id/soportes` (`heredadoDe` con hermanos y SOAT compartido).

**Errores.** El cuerpo es `{ error: string; codigo: CodigoErrorCambioSoporte; motivo?: MotivoNoCambiable; advertencias?: AdvertenciaEliminar[] }`
(`advertencias` solo con `confirmacion_requerida`). `error`
es texto interno: la UI decide **por `codigo`**, nunca por el texto.

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 400 | `archivo_invalido` | Falta el archivo, el MIME real no se admite, se excede el tamaño, o el body no pasa Zod |
| 403 | (el cuerpo de `exigirFuncion`) | Sin función |
| 404 | `no_encontrado` | Contexto fuera de frontera o inexistente; el soporte o la evidencia no pertenecen al contexto |
| 409 | `TRAMITE_NO_VIVO` | No está en curso, o el padre está `descartado` (antes del OCR y de nuevo dentro de la tx) |
| 409 | `soporte_ya_cambiado` | El soporte ya no está vigente (antes, o dentro de la tx, o por `23505` en `UNIQUE(soporte_anterior_id)`) |
| 409 | `envio_en_curso` | Eliminar pago/caja, o reversar un impuesto `pagado`, con la fila del outbox tomada por un worker dentro del arriendo (≤5 min). Transitorio: «reintenta en unos minutos» |
| 409 | `confirmacion_requerida` | Hay advertencia `ya_enviado_a_flit` (Eliminar o reversa del impuesto) y el body no trae `confirmarIrreversible: true`. Lleva `advertencias` |
| 409 | `derecho_registrado` | Eliminar el **único** comprobante vigente de un derecho registrado (con otro vigente se permite con `queda_otro_vigente`, D3) |
| 409 | `soat_otro_abierto` | Eliminar la factura que sostiene un SOAT `pagado` cuando el vehículo ya tiene otro SOAT abierto (`hayOtroAbiertoAlReabrir`) |
| 422 | `tipo_no_cambiable` (+ `motivo`: `siigo` · `conciliacion` · `logistica` · `en_revision` · `tipo_no_admitido`) | Soporte de solo consulta |
| 422 | `placa_no_coincide` | Placa o VIN leídos con confianza y distintos (impuesto: `placa_no_coincide`; SOAT: `LLAVE_NO_CRUZA`; derecho: placa leída ≥ umbral ≠ placa del trámite) |
| 422 | `tipo_distinto` | El sello o la fase contradicen el tipo (`fase_no_coincide`) |
| 422 | `duplicado` | Mismo hash que un soporte **vigente** del mismo tipo, o número de recibo en otro impuesto |
| 422 | `ilegible` | La extracción salió vacía, o el SOAT viene `SIN_LLAVE_DE_CRUCE` |
| 422 | `archivo_protegido` | PDF de SOAT cifrado y sin `contrasena` (la UI pide la clave) |
| 422 | `contrasena_incorrecta` | La `contrasena` no abre el PDF |
| 429 | — | `soportesCambioLimiter`: 30 cada 15 min por usuario, cubo `rl:flito-soportes-cambio:` |
| 503 | `ocr_no_disponible` | `OcrNoDisponibleError` o `QpdfNoDisponibleError` (no se archiva ni se escribe nada) |

**Trazabilidad de la ruta (Decisión 8).**

- Los 4xx de negocio (409, 422, 404 sobre soporte) se registran con `audit(req, { action: 'update', resource: 'flito_soporte', resourceId: soporteId, detail: 'Cambio de soporte rechazado (<accion>, <codigo>) desde <ctx> <id>.' })`.
- Los cambios confirmados ya dejaron su `auditEnTx`.
- El 403 lo registra `permisos_intentos_denegados` (ya existe).
- Nunca se registran el nombre del archivo, la URL firmada, la placa leída ni la `contrasena`.

**`logPiiAccess`.** `PiiAuditOpts.resourceId` es `number`: el uuid no cabe. Por eso va
`{ resourceTipo: 'flito_soporte_evidencia', resourceId: null, accion: 'read', camposAccedidos: ['documento_anterior'], motivo: 'evidencia:<evidenciaId>' }`.
En la lista se usa `camposAccedidos: ['evidencia_soportes']` y `motivo: '<ctx>:<id>'`. Falla abierto (regla 16:
documentos, colas y bandejas).

**Delta R5 (bolsa).** `POST {base}/:id/soportes/:soporteId/eliminar` (efecto `vuelve_a_solicitado`) y `…/reemplazar`
(pago de un impuesto `pagado`) responden además **409 `periodo_cerrado`** con el cuerpo de 14815, `cuerpoPeriodoCerrado(e)`
= `{ error, codigo: 'periodo_cerrado', bolsaId, bolsaNombre, periodo }`. La ruta vieja `reemplazar-pago` y las de
reversa ya lo hacen desde 14815. `GET {base}/:id/soportes/cambio` gana `cambio.devolucionBolsa`.

## Modelo de datos (Drizzle)

`apps/api/src/db/schema/soat.ts`, dentro de `flitoSoportes` (tras `descartado`):

```ts
// Épica #14783 (ADR-0052): retiro con evidencia. NO es `descartado`: el retirado se conserva y se consulta como
// evidencia; vigente = `descartado = false AND retirado_en IS NULL` (helper `soporteVigente()`).
retiradoEn: timestamp('retirado_en', { withTimezone: true }),
retiradoPorId: integer('retirado_por_id').references(() => users.id),
retiroAccion: varchar('retiro_accion', { length: 12 }), // 'reemplazado' | 'eliminado'
// …y en el callback de la tabla:
retiroChk: check('flito_soportes_retiro_chk', sql`(${t.retiradoEn} IS NULL AND ${t.retiroAccion} IS NULL AND ${t.retiradoPorId} IS NULL)
  OR (${t.retiradoEn} IS NOT NULL AND ${t.retiroAccion} IN ('reemplazado', 'eliminado'))`),
```

`apps/api/src/db/schema/flito-soportes-evidencia.ts` (nuevo; se re-exporta en el barril `schema.ts`):

```ts
export const flitoSoporteEvidencias = pgTable('flito_soporte_evidencias', {
  id: uuid('id').primaryKey().defaultRandom(),
  accion: varchar('accion', { length: 12 }).notNull(),                 // 'reemplazado' | 'eliminado'
  tipo: varchar('tipo', { length: 40 }).notNull(),                     // tipo del soporte anterior
  soporteAnteriorId: uuid('soporte_anterior_id').notNull().references(() => flitoSoportes.id, { onDelete: 'cascade' }),
  soporteVigenteId: uuid('soporte_vigente_id').references(() => flitoSoportes.id, { onDelete: 'cascade' }),
  // Registro padre: exactamente uno (la evidencia se lista por padre: un SOAT compartido la ve en todos sus trámites).
  soatId: uuid('soat_id').references(() => flitoSoat.id, { onDelete: 'cascade' }),
  impuestoId: uuid('impuesto_id').references(() => flitoImpuestos.id, { onDelete: 'cascade' }),
  derechoId: uuid('derecho_id').references(() => flitoDerechosTramite.id, { onDelete: 'cascade' }),
  // Desde dónde se actuó (Decisión 3). `tramite_id` NULL cuando se actuó desde el detalle del SOAT.
  contexto: varchar('contexto', { length: 10 }).notNull(),             // 'tramite' | 'soat' | 'impuesto'
  // Por qué camino (decisión 2): 'cambio' = Reemplazar/Eliminar; 'reversa' = retiro al reversar el estado.
  via: varchar('via', { length: 10 }).notNull().default('cambio'),
  // D2: el pago/caja retirado ya estaba en FLIT (FLIT lo conserva; sin reversa). false en el resto.
  yaEnviadoAFlit: boolean('ya_enviado_a_flit').notNull().default(false),
  tramiteId: uuid('tramite_id').references(() => flitoTramites.id, { onDelete: 'set null' }),
  nombreAnterior: varchar('nombre_anterior', { length: 300 }).notNull(),
  nombreVigente: varchar('nombre_vigente', { length: 300 }),
  usuarioId: integer('usuario_id').references(() => users.id),
  usuarioNombre: varchar('usuario_nombre', { length: 150 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  anteriorUq: uniqueIndex('uq_flito_soporte_evid_anterior').on(t.soporteAnteriorId),
  vigenteIdx: index('idx_flito_soporte_evid_vigente').on(t.soporteVigenteId).where(sql`${t.soporteVigenteId} IS NOT NULL`),
  soatIdx: index('idx_flito_soporte_evid_soat').on(t.soatId, t.createdAt).where(sql`${t.soatId} IS NOT NULL`),
  impuestoIdx: index('idx_flito_soporte_evid_impuesto').on(t.impuestoId, t.createdAt).where(sql`${t.impuestoId} IS NOT NULL`),
  derechoIdx: index('idx_flito_soporte_evid_derecho').on(t.derechoId, t.createdAt).where(sql`${t.derechoId} IS NOT NULL`),
  tramiteIdx: index('idx_flito_soporte_evid_tramite').on(t.tramiteId).where(sql`${t.tramiteId} IS NOT NULL`),
  accionChk: check('flito_soporte_evid_accion_chk', sql`${t.accion} IN ('reemplazado', 'eliminado')`),
  contextoChk: check('flito_soporte_evid_contexto_chk', sql`${t.contexto} IN ('tramite', 'soat', 'impuesto')`),
  viaChk: check('flito_soporte_evid_via_chk', sql`${t.via} IN ('cambio', 'reversa') AND (${t.via} = 'cambio' OR ${t.accion} = 'eliminado')`),
  padreChk: check('flito_soporte_evid_padre_chk', sql`num_nonnulls(${t.soatId}, ${t.impuestoId}, ${t.derechoId}) = 1`),
  vigenteChk: check('flito_soporte_evid_vigente_chk', sql`(${t.accion} = 'reemplazado') = (${t.soporteVigenteId} IS NOT NULL)`),
}));
```

Por qué las FKs a soporte son CASCADE y no RESTRICT: la retención y las purgas de SOAT borran `flito_soat` →
`flito_soportes` en cascada. Con RESTRICT en la evidencia, esa cascada fallaría según el orden de borrado. La
evidencia no debe sobrevivir a su registro padre.

### SQL — `NNNN_flito_soportes_retiro_evidencia.sql` (provisional `0322`; se numera al integrar)

```sql
-- NNNN_flito_soportes_retiro_evidencia.sql
-- Épica #14783 (ADR-0052) — Retiro de soportes con evidencia. Columnas de retiro en flito_soportes (separadas de
--   `descartado`) y la tabla flito_soporte_evidencias, listada por registro padre. `via` distingue el retiro por
--   Reemplazar/Eliminar del retiro al reversar el estado. El motivo opcional NO se guarda aquí: va al historial/audit.
-- Reglas: sin BEGIN/COMMIT (lo envuelve el runner); idempotente (IF NOT EXISTS / pg_constraint); sin backfill.

ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retirado_en timestamptz;
ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retirado_por_id integer REFERENCES users(id);
ALTER TABLE flito_soportes ADD COLUMN IF NOT EXISTS retiro_accion varchar(12);

DO $retiro_NNNN$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_soportes_retiro_chk') THEN
    -- NOT VALID + VALIDATE: no bloquea la tabla con ACCESS EXCLUSIVE mientras recorre (todas las filas son NULL).
    ALTER TABLE flito_soportes ADD CONSTRAINT flito_soportes_retiro_chk CHECK (
      (retirado_en IS NULL AND retiro_accion IS NULL AND retirado_por_id IS NULL)
      OR (retirado_en IS NOT NULL AND retiro_accion IS NOT NULL AND retiro_accion IN ('reemplazado', 'eliminado'))) NOT VALID;
    -- (bloque 0) `IS NOT NULL` explícito: `NULL IN (…)` es NULL y un CHECK NULL deja pasar la fila.
    ALTER TABLE flito_soportes VALIDATE CONSTRAINT flito_soportes_retiro_chk;
  END IF;
END $retiro_NNNN$;

CREATE TABLE IF NOT EXISTS flito_soporte_evidencias (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accion              varchar(12)  NOT NULL CONSTRAINT flito_soporte_evid_accion_chk CHECK (accion IN ('reemplazado', 'eliminado')),
  tipo                varchar(40)  NOT NULL,
  soporte_anterior_id uuid         NOT NULL REFERENCES flito_soportes(id) ON DELETE CASCADE,
  soporte_vigente_id  uuid                  REFERENCES flito_soportes(id) ON DELETE CASCADE,
  soat_id             uuid                  REFERENCES flito_soat(id) ON DELETE CASCADE,
  impuesto_id         uuid                  REFERENCES flito_impuestos(id) ON DELETE CASCADE,
  derecho_id          uuid                  REFERENCES flito_derechos_tramite(id) ON DELETE CASCADE,
  contexto            varchar(10)  NOT NULL CONSTRAINT flito_soporte_evid_contexto_chk CHECK (contexto IN ('tramite', 'soat', 'impuesto')),
  via                 varchar(10)  NOT NULL DEFAULT 'cambio',
  ya_enviado_a_flit   boolean      NOT NULL DEFAULT false,
  tramite_id          uuid                  REFERENCES flito_tramites(id) ON DELETE SET NULL,
  nombre_anterior     varchar(300) NOT NULL,
  nombre_vigente      varchar(300),
  usuario_id          integer               REFERENCES users(id),
  usuario_nombre      varchar(150) NOT NULL,
  created_at          timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT flito_soporte_evid_via_chk     CHECK (via IN ('cambio', 'reversa') AND (via = 'cambio' OR accion = 'eliminado')),
  CONSTRAINT flito_soporte_evid_padre_chk   CHECK (num_nonnulls(soat_id, impuesto_id, derecho_id) = 1),
  CONSTRAINT flito_soporte_evid_vigente_chk CHECK ((accion = 'reemplazado') = (soporte_vigente_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_soporte_evid_anterior ON flito_soporte_evidencias (soporte_anterior_id);
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_vigente  ON flito_soporte_evidencias (soporte_vigente_id) WHERE soporte_vigente_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_soat     ON flito_soporte_evidencias (soat_id, created_at)     WHERE soat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_impuesto ON flito_soporte_evidencias (impuesto_id, created_at) WHERE impuesto_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_derecho  ON flito_soporte_evidencias (derecho_id, created_at)  WHERE derecho_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soporte_evid_tramite  ON flito_soporte_evidencias (tramite_id)              WHERE tramite_id IS NOT NULL;
```

### SQL — `NNNN+1_permiso_tramites_soportes_cambiar.sql` (calco de `0321`)

Esta migración va aparte de la de esquema, como en las 0220 y 0321, para que db-review y permisos no se mezclen.

- `permisos_funciones`:
  - la operación `('tramites.soportes.cambiar', 'tramites', 'Reemplazar o eliminar soportes', 'Reemplazar o eliminar un soporte vigente de SOAT, derecho o impuesto de un trámite en curso. El anterior queda como evidencia.', 'operacion')`;
  - la acción de árbol `accion.tramites.cambiar_soportes`, colgada de `pagina.flito_tramites` y **generada** con
    `npm run permisos:seed -w apps/api -- --arbol …`. La fila se copia literal entre `-- ÁRBOL GENERADO (inicio/fin)`.
- `permisos_rol_funcion`: `admin` recibe la acción y su cadena (`JOIN permisos_roles`, `ON CONFLICT DO NOTHING`).
  **El auditor no la recibe**: no es `lectura: true`.
- Bloque `DO $resumen…$` con `RAISE EXCEPTION` si la operación no quedó sembrada.

### SQL — `NNNN+2_flito_soportes_descarte_registro_descartado.sql`

Ver §«Corrección 14707». Orden obligatorio: `NNNN` (retiro) → `NNNN+1` (permiso) → `NNNN+2` (saneo). Va en el bloque 0
del PR 1 (R4) y excluye los registros de trámites revocados.

## Impacto en `shared-types`

Archivo nuevo `packages/shared-types/src/flito-soportes-cambio.ts`, exportado desde `index.ts`:

```ts
export const TIPOS_SOPORTE_CAMBIABLES = [TipoSoporte.FACTURA_SOAT, 'derecho_tramite', TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA,
  TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_CAJA_IMPUESTO] as const;
export type AccionCambioSoporte = 'reemplazado' | 'eliminado';
export type ContextoCambioSoporte = 'tramite' | 'soat' | 'impuesto';
export type ViaRetiroSoporte = 'cambio' | 'reversa';
export type MotivoNoCambiable = 'siigo' | 'conciliacion' | 'logistica' | 'en_revision' | 'tipo_no_admitido';
/** D3: único comprobante vigente de un derecho registrado. `ya_enviado_a_flit` ya no es motivo (D2). */
export type MotivoNoEliminable = 'derecho_registrado';
/** D2/D4: avisos de la confirmación de Eliminar (y de la reversa). `ya_enviado_a_flit` exige `confirmarIrreversible: true`. */
export type AdvertenciaEliminar = 'ya_enviado_a_flit' | 'queda_otro_vigente';
export const CodigoErrorCambioSoporte = {
  NO_ENCONTRADO: 'no_encontrado', TRAMITE_NO_VIVO: 'TRAMITE_NO_VIVO', SOPORTE_YA_CAMBIADO: 'soporte_ya_cambiado',
  ENVIO_EN_CURSO: 'envio_en_curso', CONFIRMACION_REQUERIDA: 'confirmacion_requerida', DERECHO_REGISTRADO: 'derecho_registrado', SOAT_OTRO_ABIERTO: 'soat_otro_abierto',
  PERIODO_CERRADO: 'periodo_cerrado', // R5: mismo literal que `CodigoErrorBolsa.PERIODO_CERRADO` (flito-bolsas.ts)
  TIPO_NO_CAMBIABLE: 'tipo_no_cambiable', ARCHIVO_INVALIDO: 'archivo_invalido', PLACA_NO_COINCIDE: 'placa_no_coincide',
  TIPO_DISTINTO: 'tipo_distinto', DUPLICADO: 'duplicado', ILEGIBLE: 'ilegible', ARCHIVO_PROTEGIDO: 'archivo_protegido',
  CONTRASENA_INCORRECTA: 'contrasena_incorrecta', OCR_NO_DISPONIBLE: 'ocr_no_disponible',
} as const;
export type CodigoErrorCambioSoporte = (typeof CodigoErrorCambioSoporte)[keyof typeof CodigoErrorCambioSoporte];

/** Efecto de Eliminar sobre el registro padre (aviso antes de confirmar; nombres de la spec UX). */
export type EfectoEliminar = 'vuelve_a_solicitado' | 'pierde_liquidacion';

/** Bloque opcional de cada `SoporteVista` (solo en las 3 rutas de entrada, solo sin enlace). */
export interface CambioSoporteVista {
  cambiable: boolean; motivoNoCambiable: MotivoNoCambiable | null;
  eliminable: boolean; motivoNoEliminable: MotivoNoEliminable | null;
  /** `vuelve_a_solicitado`: sostiene un SOAT/impuesto pagado. `pierde_liquidacion`: única liquidación de un solicitado.
   *  null si no sostiene nada (siempre que haya `queda_otro_vigente`). */
  efectoEliminar: EfectoEliminar | null;
  /** D2/D4. Vacía = sin aviso adicional. */
  advertenciasEliminar: AdvertenciaEliminar[];
  /** D4: el que queda vigente con el mismo papel (solo con `queda_otro_vigente`). */
  quedaVigente: { id: string; tipo: string; archivo: string } | null;
  /** P-29: el reemplazo reenviará a FLIT un comprobante que ya salió. Informativo. */
  avisoReemplazo: 'se_reenvia_a_flit' | null;
  /** R5: lo que Eliminar devolverá a la bolsa (salidas vivas del ítem, compañía + tránsito). Solo con
   *  `efectoEliminar = 'vuelve_a_solicitado'`; null sin descuento o con otro efecto. */
  devolucionBolsa: { valor: number } | null;
  /** Retirados del mismo registro padre y tipo (el contador «N anteriores»). */
  anteriores: number;
}
export interface EstadoCambioSoportes {
  contexto: ContextoCambioSoporte;
  vivo: boolean;                         // en curso (Decisión 2; código TRAMITE_NO_VIVO)
  /** `sin_tramites`: SOAT (p. ej. del canal Cliente) sin ningún trámite ligado → solo consulta (P-23). */
  motivoNoVivo: MotivoNoEnCurso | 'descartado' | 'sin_tramites' | null;
  /** Franja: solo en contexto `tramite` (o `impuesto`, el de su trámite). */
  tramite: { idFlit: string | null; estado: string | null; flitEstado: string | null } | null;
  /** SOAT e impuesto: franja «Usado en N trámites; X en curso». Impuesto: su trámite + hermanos (todas las compañías). null en `tramite`. */
  tramitesTotal: number | null;
  tramitesEnCurso: number | null;
  /** Solo contextos `soat`/`impuesto`: qué retiraría la reversa a cada destino (aviso del modal de reversa). */
  reversa: RetiroAlReversar[] | null;
}
/** Una fila por destino de reversa admitido desde el estado actual. */
export interface RetiroAlReversar {
  destino: string;
  /** Soportes vigentes que se retirarían (vacío = la reversa no retira nada: sin aviso). */
  soportes: { id: string; tipo: string; nombreArchivo: string }[];
  /** D2: true = impuesto `pagado` cuyo comprobante vigente ya salió a FLIT (`ENVIO_SALIO`); la reversa a este destino exige `confirmarIrreversible: true`. Siempre false en SOAT.
   *  Sustituye a `bloqueadaPor` (ya no hay destino bloqueado). */
  comprobanteEnviadoAFlit: boolean;
}
export interface EvidenciaSoporte {
  id: string; accion: AccionCambioSoporte; via: ViaRetiroSoporte; tipo: string; registro: 'soat' | 'impuesto' | 'derecho';
  nombreAnterior: string; nombreVigente: string | null;
  usuarioNombre: string; creadoEn: string; contexto: ContextoCambioSoporte;
  /** D5: trámite origen cuando el registro es compartido/heredado (misma compañía); null si es propio. Sustituye a `compartidoCon`. */
  heredadoDe: HeredadoDe | null;
  /** D2: el pago/caja retirado ya estaba en FLIT (FLIT lo conserva; sin reversa). */
  yaEnviadoAFlit: boolean;
}
export interface DocumentoAnterior { url: string; nombreArchivo: string; contentType: string }
export interface RespuestaCambioSoporte {
  accion: AccionCambioSoporte; evidenciaId: string; soporteAnteriorId: string;
  /** El nuevo, ya firmado, para activarlo en la vista (null al eliminar). */
  soporteVigente: { id: string; tipo: string; nombreArchivo: string; url: string; subidoEn: string } | null;
  /** Efecto que produjo Eliminar sobre el padre (null si no hubo). */
  efectoAplicado: EfectoEliminar | null;
  /** Solo pago o recibo de caja de un impuesto pagado. */
  envio?: EnvioComprobante | null;
}
export interface ErrorCambioSoporte {
  error: string; codigo: CodigoErrorCambioSoporte; motivo?: MotivoNoCambiable;
  /** Solo con `confirmacion_requerida`: las advertencias vigentes al ejecutar (la UI repregunta). */
  advertencias?: AdvertenciaEliminar[];
  /** Solo con `periodo_cerrado` (R5): el cuerpo de `cuerpoPeriodoCerrado` de 14815. */
  bolsaId?: string; bolsaNombre?: string; periodo?: string;
}
/** D5: trámite origen del registro compartido/heredado (misma compañía). `idFlit` = `flito_tramites.id_flit` (el `FL-…` que ve Operaciones). */
export interface HeredadoDe { tramiteId: string; idFlit: string }
/** Body de `POST …/soportes/:soporteId/eliminar`. La reversa del impuesto acepta los mismos dos campos junto a su destino. */
export interface CuerpoEliminarSoporte { motivo?: string; confirmarIrreversible?: boolean }
```

- `SoporteVista` (API, `soportes-consulta.ts`) gana `cambio?: CambioSoporteVista` y `heredadoDe?: HeredadoDe | null` (sustituye a
  `compartidoCon`, D5).
  Ambos opcionales y retrocompatibles: finanzas, derechos y comprobantes no los reciben.
- Reversa: el tipo del body de `reversar` en web (`motivo` pasa a opcional; en impuestos, `confirmarIrreversible?: boolean`, D2). Si vive en `shared-types`, se ajusta allí.
- `flito-tramite-vigencia.ts` gana `ESTADOS_FLIT_CERRADOS`, `MotivoNoEnCurso`, `tramiteEnCurso`, `motivoNoEnCurso` y
  `CODIGO_TRAMITE_NO_VIVO`.
- Etiqueta por tipo para la lista («Impuesto · Liquidación / Pago / Recibo de caja»): `ETIQUETA_TIPO_SOPORTE` en el
  mismo archivo, si no existe ya en web (frontend hace `grep`).
- Regla 7: `grep` de `SoporteVista`/`TipoSoporte`/`flito-tramite-vigencia`/`reversar` en `apps/web` antes de tocar.
  Después, `npm run build -w packages/shared-types` y `npm run contrato:generar`.

## Archivos por bloque (contract-first → backend ∥ frontend)

Rama `EPICA/14783-davidchica-reemplazar-eliminar-soportes`. **2 PRs en serie**, flujo local (merge retenido hasta la
sesión local de la Épica completa): **PR 1** = bloque 0 + bloque B (esquema, API, Reversar, herencia D5, corrección 14707);
**PR 2** = bloque F (UI, ayuda, E2E), apilado sobre el PR 1. Las migraciones se numeran **al integrar**. La corrección
14707 va **dentro del PR 1** (R4): su migración en el bloque 0 y su código en el sub-bloque B6, tras B5.

**Dependencia del Bug #14815 (R5).** B2 y B3 se implementan **después** del merge a `develop` del PR 1 de 14815, y la
rama de la Épica rebasea sobre él antes de empezarlos. El bloque 0 y B1 no dependen de 14815 y pueden ir antes. Funciones
de 14815 que consumen (en `flito-bolsas/flito-bolsas.descuento-pago.ts`, salvo donde se indica):

| Función (firma del diff de 14815) | Consumidor | Uso |
|---|---|---|
| `exigirDescuentoDeItemReversible(tx: Tx, item: Pick<PagoItem, 'concepto' \| 'registroId' \| 'tramiteId'>): Promise<void>` | B2 (impuesto) y B3 (SOAT): hook `antesDeBloquearPadre` del adaptador y prefijo de `reversarConRetiroEnTx` | bloquea las bolsas; `PeriodoCerradoError` antes de escribir |
| `revertirDescuentoDeItem(tx: Tx, item: Pick<PagoItem, 'concepto' \| 'registroId' \| 'tramiteId'>, ctx: CtxUsuario, o: { motivo: string; compensacion?: boolean })` | **nadie directamente**: lo llaman `bolsaAlReversar*` y `recobrarAlReemplazarImpuesto` | — |
| `bolsaAlReversarImpuesto(tx: Tx, impuestoId: string, desde: string, hacia: string, motivo: string, quien: QuienPaga): Promise<void>` | B2: se conserva en `reversarEnTx` de `flito-impuestos.service.ts` (Eliminar y Reversa pasan por ahí) | `motivo ?? 'sin motivo'` |
| `bolsaAlReversarSoat(tx: Tx, soatId: string, desde: string, hacia: string, motivo: string, quien: QuienPaga): Promise<void>` | B3: se conserva en `reversarEnTx` de `flito-soat.service.ts` | ídem |
| `recobrarAlReemplazarImpuesto(tx: Tx, impuestoId: string, quien: QuienPaga): Promise<void>` | B2: pasa de `flito-recibos.reemplazo.ts` al adaptador del pago (`flito-recibos.cambio.ts`, `aplicar`, impuesto `pagado`) | RN-R5 |
| `class PeriodoCerradoError` (`flito-bolsas.descuento.ts`: `bolsaId`, `periodo`, `bolsaNombre`) y `cuerpoPeriodoCerrado(e: PeriodoCerradoError)` | B2: `handleError` de `flito-soportes-cambio.routes.ts` | 409 `periodo_cerrado` |
| `bloquearTramite(tx: Tx, tramiteId: string)` (`finanzas-servicios-adicionales.service.ts`; **ya está en `develop`**) | B1: paso 1 del orden de locks | trámite dueño del impuesto `FOR UPDATE` |

**Verificación tras el rebase.** Es bloqueante antes de cerrar B2 y B3 (R-17: riesgo de perder RN-R5 en silencio). Cada
`grep` debe devolver al menos una línea; si alguno sale vacío, el sub-bloque no se cierra:

```bash
grep -n  "bolsaAlReversarImpuesto"         apps/api/src/modules/flito-impuestos/flito-impuestos.service.ts
grep -n  "bolsaAlReversarSoat"             apps/api/src/modules/flito-soat/flito-soat.service.ts
grep -n  "recobrarAlReemplazarImpuesto"    apps/api/src/modules/flito-impuestos/flito-recibos.cambio.ts
grep -rn "exigirDescuentoDeItemReversible" apps/api/src/modules/flito-impuestos/ apps/api/src/modules/flito-soat/
grep -rn "PeriodoCerradoError"             apps/api/src/modules/flito-soportes-cambio/
```

Además, `recobrarAlReemplazarImpuesto` ya **no** debe aparecer en `flito-recibos.reemplazo.ts`: el envoltorio delega en el
núcleo, y dos llamadas dejarían movimientos de más.

**Bloque 0: contract-first.** En serie, un solo agente (`backend-agent`), PR 1.

| Archivo | Acción |
|---|---|
| `apps/api/src/db/migrations/NNNN_flito_soportes_retiro_evidencia.sql` | crear |
| `apps/api/src/db/migrations/NNNN+1_permiso_tramites_soportes_cambiar.sql` | crear |
| `apps/api/src/db/migrations/NNNN+2_flito_soportes_descarte_registro_descartado.sql` | crear (R4: vuelve al PR 1; saneo 14707 acotado a anulado/abortado, después de `NNNN` y `NNNN+1`). Su test va en B6 porque reutiliza `SOPORTE_DE_CONCILIACION` |
| `apps/api/src/db/schema/soat.ts` | 3 columnas + `retiroChk` en `flitoSoportes` |
| `apps/api/src/db/schema/flito-soportes-evidencia.ts` | crear (con `via`; sin `motivo`) |
| `apps/api/src/db/schema.ts` | una línea de re-export |
| `apps/api/src/shared/soportes/soporte-vigente.ts` | crear: `soporteVigente()` y `soporteVigenteEn(alias)` para SQL crudo |
| `packages/shared-types/src/flito-soportes-cambio.ts` + `src/index.ts` | crear / exportar |
| `packages/shared-types/src/flito-tramite-vigencia.ts` | predicado de en curso |
| `apps/api/src/modules/flito-soportes-cambio/flito-soportes-cambio.routes.ts` | crear con las 5 rutas como **stubs** (`501`), con guardas, limiter, multer y Zod reales (`contrasena`, `motivo`) |
| `apps/api/src/app.ts` | 3 montajes `conAlcance(...)`, **antes** del router de cada módulo |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` · `permisos/arbol/acciones-gestion.ts` | operación y acción |
| `apps/api/__tests__/fixtures/permisos-rutas-reconducidas.ts` · `__tests__/helpers/permisos-seed-sql.ts` | inventario y migración de siembra |
| `contracts/openapi/flito-api.v1.yaml` | **regenerado** (`npm run contrato:generar`), nunca a mano (al final del bloque B también, por los cambios de reversa) |

**Bloque B: backend** (`backend-agent`, PR 1). Sub-bloques en orden; B1→B2 en serie (B2 depende de la primitiva de B1).

| Sub-bloque | Archivo | Acción |
|---|---|---|
| B1 núcleo | `shared/soportes/soporte-retiro.ts` | crear: `retirarSoporteEnTx` (retirado_* + evidencia + historial), `textoConMotivo` |
| B1 | `modules/flito-soportes-cambio/flito-soportes-cambio.service.ts` | crear: `cambiarSoporte`, tx, hook `alRetirar`, `auditEnTx` genérico |
| B1 | `modules/flito-soportes-cambio/flito-soportes-cambio.contexto.ts` | crear: 3 resolutores (frontera, pertenencia con compartidos, en curso con hermanos) |
| B1 | `modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.ts` | crear: registro `TipoCambiable → AdaptadorSoporte` |
| B1 (R5) | `flito-soportes-cambio.service.ts` · `.adaptadores.ts` · `shared/soportes/soportes-cambiabilidad.ts` | orden de locks R5 (trámites por `id`, el dueño del impuesto con `bloquearTramite`); hooks opcionales `antesDeBloquearPadre(tx, registro, efecto)` y `devolucionBolsa(lector, registro)` en `AdaptadorSoporte` (por defecto no-op y `null`); recomprobación del efecto (409 `soporte_ya_cambiado`); `devolucionBolsa` en `conCambio`. **Sin** imports de 14815 |
| B1 | `modules/flito-soportes-cambio/flito-soportes-cambio.evidencia.ts` | crear: lista + «Ver anterior» |
| B1 | `modules/flito-soportes-cambio/flito-soportes-cambio.routes.ts` | rellenar los stubs |
| B1 | `shared/soportes/soportes-cambiabilidad.ts` | crear: `conCambio(soportes, entrada)` (motivos, eliminable, `efectoDeEliminar`, `advertenciasDeEliminar`, `quedaVigente`, anteriores) y `retiroAlReversar(lector, registro)` (lo usan el GET y los envoltorios de reversa) |
| B1 | `shared/soportes/soportes-consulta.ts` | `soporteVigente()` en las 3 consultas + `cambio?` + `soportesDeTramite(id, { conHermanos })` + `heredadoDe` (D5) |
| B1 | `modules/flito-tramites/flito-tramites.routes.ts` (:182-184) · `flito-soat/flito-soat.routes.ts` (:610) · `flito-impuestos/flito-impuestos.routes.ts` (:603) | `conCambio(...)` cuando no hay enlace; en trámites además `{ conHermanos: true }` sin enlace |
| B1 | `shared/tramite-vigente.ts` · `modules/flito-torre/flito-torre.catalogo.ts` | `TRAMITE_EN_CURSO()`; Torre la importa |
| B1 | **Barrido de `descartado`** (clasificar cada sitio): `soportes-consulta.ts`, `soportes-zip.ts`, `siigo.archivo-documentos.service.ts`, `siigo.facturacion-tramites.service.ts`, `flito-soat.service.ts`, `flito-soat-documentos.service.ts`, `flito-soat-censo.ts`, `flito-soat.export-pago.ts`, `flito-impuestos.service.ts`, `flito-impuestos.envio-comun.ts`, `flito-recibos.service.ts`, `finanzas.service.ts`, `flito-torre.financiera.service.ts`, `flito-derechos.service.ts`, `flito-conciliacion.comprobante.service.ts`, `flito-comprobantes.carga.ts`, `flito-bolsas.service.ts` + SQL crudo | `soporteVigente()` en las consultas de vigencia; **sin cambio** (o explícitamente «todas las filas») en retención y purga: `flito-soat-retencion.*`, `flito-soat-masivo-purga.ts`, `flito-soat-borrados-pendientes.*` |
| B2 impuestos | `modules/flito-impuestos/flito-recibos.cambio.ts` | crear: adaptadores de liquidación, pago y caja (con `alRetirar`) |
| B2 | `modules/flito-impuestos/flito-impuestos.envio-cancelacion.ts` | crear: `ENVIO_SALIO`, `ENVIO_EN_VUELO`, `envioYaSalio`, `cancelarEnvioPendienteEnTx` (D2: `ya_salio` no-op, 409 `envio_en_curso`) |
| B2 | `modules/flito-impuestos/flito-impuestos.soporte-retiro.ts` | crear: `devolverImpuestoASolicitadoEnTx`, `limpiarLiquidacionEnTx` |
| B2 | `modules/flito-impuestos/flito-impuestos.reversa-retiro.ts` | crear: `reversarConRetiroEnTx` (impuesto) |
| B2 | `modules/flito-impuestos/flito-impuestos.service.ts` | `reversar`: sin mínimo de motivo, llama a `reversarConRetiroEnTx`; `reversarEnTx`: `motivo: string \| null` + `textoConMotivo` |
| B2 | `modules/flito-impuestos/flito-impuestos.routes.ts` (:831) | `reversarSchema.motivo` opcional + `confirmarIrreversible?`; texto de `audit` sin motivo; `codigo` (+ `advertencias`) en los 409 |
| B2 | `modules/flito-impuestos/flito-recibos.reemplazo.ts` | pasa a envoltorio del núcleo (409 `TRAMITE_NO_VIVO`) |
| B2 | `modules/flito-impuestos/flito-recibos.service.ts` | solo `export` de `abrirLote`, `umbralDelCandidato` y `docDe` + barrido |
| B2 | `modules/flito-impuestos/impuesto-hermanos.ts` | crear: `tramitesHermanosDeImpuesto`, `impuestosCompartidosConTramite`, `impuestoConHermanoNoMuerto` (D5) |
| B2 bolsa (R5) | `modules/flito-bolsas/flito-bolsas.descuento-pago.ts` · `flito-bolsas.descuento.ts` (de 14815) | añadir `itemDeRegistro(lector, { tipo: 'soat' \| 'impuesto'; id })` y `descuentoVivoDeItem(lector, item): Promise<number \| null>`; `export` de `salidasVivasDe` (que acepte `DbOrTx`). ≈ 25 líneas: vigilar `max-lines` |
| B2 bolsa (R5) | `flito-recibos.cambio.ts` · `flito-impuestos.reversa-retiro.ts` · `flito-impuestos.service.ts` · `flito-soportes-cambio.routes.ts` | hook `antesDeBloquearPadre` (impuesto) con `exigirDescuentoDeItemReversible`; `devolucionBolsa` del adaptador; RN-R5 en `aplicar` del pago; prefijo de locks en la reversa; `reversarEnTx` conserva `bolsaAlReversarImpuesto` con `motivo ?? 'sin motivo'`; `PeriodoCerradoError` → 409 `cuerpoPeriodoCerrado` |
| B3 SOAT | `modules/flito-soat/flito-soat.soporte-cambio.ts` | crear: adaptador `factura_soat` (con `abrirFacturaCifrada`, `alRetirar`) |
| B3 | `modules/flito-soat/flito-soat.soporte-retiro.ts` | crear: `devolverSoatASolicitadoEnTx` |
| B3 | `modules/flito-soat/flito-soat.reversa-retiro.ts` | crear: `reversarConRetiroEnTx` (SOAT) |
| B3 | `modules/flito-soat/flito-soat.service.ts` (congelado) | `export` de `datosCargaPorId`, `facturaDuplicada`, `archivarFactura`, `docDe`; `reversar` llama a `reversarConRetiroEnTx`; `reversarEnTx` con `textoConMotivo` + barrido. **Sin crecer** (compensar) |
| B3 | `modules/flito-soat/flito-soat-vigente.ts` | `exigirReversable` sin `exigirMotivo` |
| B3 | `modules/flito-soat/flito-soat.routes.ts` (:686) | `reversarSchema.motivo` opcional; texto de `audit` sin motivo |
| B3 bolsa (R5) | `flito-soat.soporte-cambio.ts` · `flito-soat.reversa-retiro.ts` · `flito-soat.service.ts` (congelado) | hook `antesDeBloquearPadre` (SOAT, sin trámite: RN-P4) con `exigirDescuentoDeItemReversible`; `devolucionBolsa`; prefijo en la reversa; `reversarEnTx` conserva `bolsaAlReversarSoat` con `motivo ?? 'sin motivo'`, **sin crecer** |
| B4 derechos | `modules/flito-derechos/flito-derechos.soporte-cambio.ts` | crear: adaptador `derecho_tramite` (Eliminar: único vigente → 409 `derecho_registrado`; con otro vigente → retiro + `soporte_id` al otro en `alRetirar`, D3). Separa archivado de inserción (`subirDerecho()`) |
| B4 | `modules/flito-derechos/flito-derechos.service.ts` (congelado) | `export` de `duplicadoPorHash`, `parametrosOrganismo`, `esPaginaSinContenido`; dividir `archivar` en storage + insert **sin crecer** |
| B5 herencia (D5) | `modules/flito-sync/descarte-impuesto.ts` | guarda: no descarta el impuesto si `impuestoConHermanoNoMuerto` (supersede parcial de ADR-0049) |
| B6 corrección 14707 (R4) | `modules/flito-sync/descarte-soportes.ts` | crear: `descartarSoportesDelRegistroEnTx(tx, padre, motivo)` con la guarda `vigenciaLiberaPagos` dentro, y `SOPORTE_DE_CONCILIACION` |
| B6 | `modules/flito-sync/descarte-soat.ts` · `descarte-impuesto.ts` | una llamada cada uno con `c.motivo` (en `descarte-impuesto.ts`, tras la guarda D5 de B5: mismo agente, en serie) |
| B6 | `modules/flito-sync/descarte-comun.ts` · `descarte-tramite-muerto.ts` | `soportesDescartados` en `ResultadoDescarte`; el orquestador solo lo lleva a la traza (`detail` + `log.info`), sin cambio de lógica |
| Tests (P1) | `__tests__/services/flito-soportes-cambio.{reemplazar,eliminar,contexto,evidencia}.test.ts`, `flito-soportes-cambio.eliminar-estado.test.ts` (SOAT/impuesto → solicitado, liquidación única, `ya_enviado_a_flit` sin/con `confirmarIrreversible` → `confirmacion_requerida`/éxito con evidencia `ya_enviado_a_flit`, `envio_en_curso`, `queda_otro_vigente` con `efectoEliminar = null`, `soat_otro_abierto`, derecho único → `derecho_registrado`, derecho duplicado → `soporte_id` al otro), `flito-impuestos.envio-cancelacion.test.ts` (tabla de estados con `ya_salio` no-op y en vuelo → 409, + carrera por `version`), `flito-soportes-cambio.contrasena.test.ts` (422 `archivo_protegido`/`contrasena_incorrecta`, 503, la clave no aparece en audit/log), `impuesto-hermanos.test.ts` (misma compañía sí, otra no, año, sin comprador; `impuestoConHermanoNoMuerto`), `flito-reversa-retiro.test.ts` (tabla origen→destino, motivo vacío, desaplicación no retira, envío salido sin/con confirmación), `soporte-vigente.guard.test.ts`, `__tests__/db/migracion-NNNN.test.ts`, test del descarte de `flito-sync` (impuesto con hermano no muerto de la misma compañía no se descarta; de otra compañía o con el hermano anulado, sí), `flito-soportes-consulta.heredado.test.ts` (`heredadoDe` SOAT e impuesto; otra compañía → null; propio → null); actualizar `flito-recibos.reemplazo.routes.test.ts`, los tests de `reversar` de SOAT e impuestos (motivo ≥5 → opcional) y `permisos.auditor-observa.test.ts`; **B6 (R4):** `__tests__/db/migracion-NNNN+2.test.ts` y el test del descarte de `flito-sync` ampliado (anulado/abortado descartan soportes; revocado los deja intactos; detalle en §«Corrección 14707») |
| Tests (P1, R5; tras el rebase) | `__tests__/services/flito-soportes-cambio.eliminar-bolsa.test.ts` (crear): (1) eliminar el pago único de un impuesto `pagado` con descuento → `solicitado`, entrada `rev:` por el valor y saldo restituido; el GET previo daba el mismo `devolucionBolsa.valor`; (2) lo mismo con la `factura_soat` de un SOAT `pagado` (compañía y tránsito); (3) periodo cerrado, en impuesto y en SOAT → 409 `periodo_cerrado` con `bolsaId`/`periodo` y **nada cambia** (soporte vigente, sin evidencia ni historial, estado `pagado`, sin movimientos, outbox intacto); (4) `queda_otro_vigente` con descuento y periodo cerrado → 200, sin movimientos, `devolucionBolsa = null`; (5) `pagado` sin descuento → `devolucionBolsa = null` y eliminar sin movimientos; (6) con `ya_enviado_a_flit` + `confirmarIrreversible` → también devuelve; (7) reemplazar el pago de un impuesto `pagado` → RN-R5 neto cero por la ruta nueva y por la vieja, y periodo cerrado → 409; (8) carrera Eliminar del pago ∥ `cobrarPagoImpuesto` del mismo trámite, sin deadlock. `flito-reversa-retiro.test.ts` (ampliar): reversa desde `pagado` con descuento retira **y** devuelve (las llamadas de 14815 sobreviven al envoltorio) |

**Bloque F: frontend** (`frontend-agent`, PR 2, apilado sobre el PR 1).

| Archivo | Acción |
|---|---|
| `apps/web/src/lib/api.ts` | `soportesCambio.{estado, evidencia, verAnterior, reemplazar(…, contrasena?), eliminar(…, { motivo?, confirmarIrreversible? })}`; `reversar` con motivo opcional (+ `confirmarIrreversible?` en impuestos) |
| `apps/web/src/components/flit/VisorSoportes.tsx` | prop `gestion?: { contexto, id }`. Sin ella, idéntico a hoy |
| `apps/web/src/components/flit/soportes/{FranjaCambioSoportes,BarraAccionesSoporte,PanelCambioSoporte,TarjetaEvidenciaSoportes}.tsx` + `copy-cambio-soporte.ts` | crear (mapa `codigo → copy` de la spec UX; `PanelCambioSoporte` reutiliza `components/flito/soat/CampoContrasenaPdf.tsx` **sin** el check «Usar el nombre del archivo como contraseña»; aviso de `efectoEliminar`; `advertenciasEliminar` (+ `quedaVigente`) con check de `confirmarIrreversible`; marca `heredadoDe`; motivo opcional) |
| `pages/FlitoTramites.tsx` · `components/flito/tramites/detalle/SeccionSoportes.tsx` · `components/flito/soat/DetalleSoat.tsx` · `components/flito/DetalleImpuesto.tsx` | pasar `gestion`; modal de reversa con motivo opcional + advertencia de retiro (+ advertencia irreversible y `confirmarIrreversible` en impuesto); `DetalleImpuesto` mapea 409 `TRAMITE_NO_VIVO` del botón viejo |
| `apps/web/src/content/ayuda/flito_tramites.md` (+ fichas de SOAT e impuestos si existen) | delta de ayuda (`flit-ayuda-flito`) |
| `apps/web/e2e/tests/flito-soportes-cambio.spec.ts` | crear |

**Archivos compartidos entre bloques:** ninguno entre B y F. `app.ts`, `shared-types` y el YAML del contrato son
exclusivos del bloque 0 (el YAML se regenera de nuevo al cerrar B). Dentro de B, `flito-impuestos.service.ts` lo tocan
B1 (barrido) y B2 (reversa), `flito-soat.service.ts` B1 y B3, y `flito-sync/descarte-impuesto.ts` B5 (guarda D5) y
B6 (llamada 14707): **mismo agente, en serie**. Si B necesita cambiar un
tipo de `shared-types`, para y lo pide al hilo.
R5: `flito-soportes-cambio.routes.ts` lo tocan B1 y B2, y `flito-bolsas/*` (de 14815) solo B2: mismo agente, en serie.

Gates de la corrección 14707: los del PR 1. `db-review-agent` ya dispara por el esquema y revisa también el saneo de
PDN de la `NNNN+2`; no hay work item, rama ni gates propios (R4).

### Tamaño del PR 1 y corte

Estimación de líneas de producto (sin tests, sin YAML generado), recalculada tras R4 (con la 14707 dentro):

| Pieza | Líneas aprox. |
|---|---|
| Migraciones (retiro 58 + permiso 60) y schema (47) | 165 |
| `shared-types` (soportes-cambio 115 + vigencia 30) | 145 |
| Núcleo `flito-soportes-cambio` (routes 220, service 320, contexto 200, adaptadores 40, evidencia 90) | 870 |
| `shared/soportes` (retiro 90, cambiabilidad 175, vigente 20, consulta +90 con `heredadoDe`) | 375 |
| Impuestos (recibos.cambio 230, envio-cancelacion 95, soporte-retiro 70, reversa-retiro 85, hermanos 115, envoltorio 30, service/routes 20) | 645 |
| SOAT (soporte-cambio 170, soporte-retiro 50, reversa-retiro 70, routes/vigente 10) | 300 |
| Derechos (soporte-cambio 155, con el duplicado de D3) | 155 |
| Guarda de herencia en `descarte-impuesto.ts` (D5) | 15 |
| Corrección 14707 (R4): `descarte-soportes.ts` 55 con la guarda de vigencia, 3 llamadas + traza 10, saneo `NNNN+2` 35 con el filtro de revocado | 100 |
| Barrido de `descartado` (~20 archivos) + Torre + permisos + `app.ts` | 100 |
| Devolución a la bolsa (R5): orden de locks y hooks del núcleo 25, adaptadores y envoltorios 20, exports de `flito-bolsas` 25 | 70 |
| **Total PR 1** | **≈ 2 940** (≈ 2 770 + ≈ 100 de la 14707 —≈ 90 más ≈ 10 del filtro de revocado— + ≈ 70 de R5) |

**Decidido (R4, revisa D6/P-21):** la Épica sigue en **2 PRs**. El PR 1 (≈ 2 870) incluye la corrección 14707 y se
revisa por sub-bloques B1…B6, con un commit por sub-bloque y la tabla de clasificación del barrido en el cuerpo; PR 2 =
UI. Meter la 14707 sube el PR 1 en ≈ 100 líneas (≈ 3,6 %) y ata el saneo de datos de PDN a la promoción de la Épica; se
acepta a cambio de no abrir Bug ni rama aparte. Riesgo declarado y aceptado con el ADR-0052: revisión larga de un diff
con esquema + dinero + PII + saneo; sigue por encima de ~1 500 con el corte en 2 PRs aceptado.
R5 suma ≈ 70 líneas (≈ 2,4 %) dentro del mismo riesgo aceptado y no cambia el corte.

## Notas operativas por agente

**backend-agent**

- Orden de bloqueo en la tx (**R5**, el de ADR-0053 D3; siempre el mismo para no interbloquear con los embudos de
  14815, `cargarReciboPorFase`, el envoltorio y las reversas):
  1. los trámites del contexto en orden de `id`: el dueño de un impuesto con `bloquearTramite` (`FOR UPDATE`, directo,
     sin subir desde `SHARE`); el resto `FOR SHARE` (frena el sync solo durante el commit);
  2. si el efecto provisional mueve dinero, las bolsas con `exigirDescuentoDeItemReversible` (409 `periodo_cerrado`);
  3. el padre (`flito_impuestos` / `flito_soat` / `flito_derechos_tramite`) `FOR UPDATE`;
  4. el soporte `FOR UPDATE`;
  5. (impuesto) la fila de `flito_impuesto_envios_flit2` `FOR UPDATE`.

  [SUPUESTO: el único camino de 14815 que bloquea el ítem antes que el trámite es `reemplazarComprobantePago`, y
  desaparece al pasar al núcleo. Si tras el rebase `grep` muestra otro embudo de 14815 con el `FOR UPDATE` del ítem antes
  de `bloquearTramite`, se declara como Nota del PR y no se corrige en la Épica.]
- Recomprobar dentro de la tx: vigente, en curso, «sostiene», en vuelo, «ya salió» (advertencias +
  `confirmarIrreversible`), único derecho. Los dos 409 de FLIT van antes de la primera escritura. Un `23505` sobre
  `uq_flito_soporte_evid_anterior` se traduce a 409 `soporte_ya_cambiado`.
- Adaptador del **pago**: después del `INSERT`, `reprogramarEnvioComprobante(tx, impuestoId, nuevoId, ctx)` solo si el
  impuesto está `pagado`. Con **caja**, reprograma cuando `elegirComprobante` (después del barrido) elige al nuevo.
- La **liquidación** nunca se envía.
- RN-R4 generalizada (P-9 decidida): al **reemplazar** no se reescriben `extraccion`, `valor_*`, `pagado_en`,
  `liquidado_en` ni la póliza del SOAT. Las únicas limpiezas de valores son las de §«Eliminar con cambio de estado» y
  §«Reversar retira a evidencia».
- **Derecho:** en el reemplazo, `UPDATE flito_derechos_tramite SET soporte_id = nuevo`. Eliminar: único vigente → 409
  `derecho_registrado`; con otro vigente → `soporte_id = <quedaVigente>` si apuntaba al retirado (D3).
- **Contraseña:** nunca en `logger`, `audit`, historial, evidencia ni mensaje. Revisa que el `audit` de rechazo no
  serialice `req.body`.
- **Historial:** `flito_tramite_historial` con `campo = 'soporte:<tipo>'`, `valor_anterior = nombre_anterior`,
  `valor_nuevo = nombre_vigente | null`, `origen = 'usuario'` y `usuario_id`. Filas: contexto `tramite` → ese trámite;
  soporte de SOAT → todos los trámites con ese `soat_id` (P-3b); impuesto → su trámite + hermanos de la misma compañía;
  derecho → su trámite. Eliminar con cambio de estado añade el `registrarCambio` de `reversarEnTx`.
- **`auditEnTx`:** detalle `Soporte <tipo> <accion> desde <ctx> <id>: <anteriorId> → <nuevoId|—>. Hash <sha256>.`
  (+ `Estado <de>→solicitado.` si aplica; + `Comprobante ya enviado a FLIT <N>: FLIT conserva lo recibido.` si
  `yaEnviadoAFlit`), con `resource` `flito_soat`, `flito_impuesto` o `flito_derecho`. Sin nombres
  de archivo.
- **Archivos congelados** (`flito-soat.service.ts`, `flito-derechos.service.ts`): la lógica nueva va en archivos nuevos;
  en ellos solo `export`, la línea de `reversar` y el barrido, compensando líneas.
- **Reconocimiento:** con este documento y los paths, el presupuesto P8 alcanza.
- **Gates del PR 1:** `security-agent` (multer, `contrasena` PII, rutas nuevas, reversa) ∥ `db-review-agent` (esquema y
  saneo).

**frontend-agent**

- Acciones con `hasFuncion('tramites.soportes.cambiar')` **y** `estado.vivo`. Por soporte, `cambio.cambiable` y `cambio.eliminable`.
- Con `estado` en error o cargando, **no** se pintan botones (falla cerrado).
- Copys de `en_revision`, `tipo_no_admitido`, `derecho_registrado`, `envio_en_curso`, `confirmacion_requerida`,
  `archivo_protegido`, `contrasena_incorrecta`, `soat_otro_abierto`, de los avisos `efectoEliminar`, de las advertencias
  `ya_enviado_a_flit` / `queda_otro_vigente` (+ `quedaVigente`) y de la marca `heredadoDe`: vienen del delta de
  `ux-agent` (mismos nombres). Lo que falte se pide, no se inventa.
- La contraseña nunca va a la URL, a `console` ni a `localStorage`; se borra al cerrar el panel.
- `ya_enviado_a_flit` en `advertenciasEliminar` (o `reversa[].comprobanteEnviadoAFlit`): la confirmación exige un check
  explícito (copy de la spec UX: FLIT conserva lo que recibió; no tiene reversa) y envía `confirmarIrreversible: true`.
  Un 409 `confirmacion_requerida` (el envío salió entre el GET y el POST) reabre la confirmación con las `advertencias`
  del cuerpo.
- 4 estados en las dos tarjetas. Toasts solo en éxito (cerrables). Rechazos en línea, por `codigo`.
- **R5:** con `cambio.devolucionBolsa` no nulo, el aviso de `vuelve_a_solicitado` añade «se devuelve $X a la bolsa»
  (formato de moneda del kit; copy del delta de `ux-agent`). Un 409 `periodo_cerrado` (en Eliminar y en Reemplazar el
  pago) es un rechazo en línea con `bolsaNombre` y `periodo` del cuerpo: no cambió nada y el panel sigue abierto.

## Preguntas de negocio

### Decididas (1-dic-2026)

| # | Pregunta | Decisión |
|---|---|---|
| P-1 | Eliminar el pago/caja que sostiene un impuesto `pagado` | **Permitido**: el impuesto vuelve a `solicitado` y se cancela el envío pendiente. **Ronda 2 (D2):** si el envío ya salió, permitido con advertencia irreversible (`ya_enviado_a_flit` + `confirmarIrreversible`); en vuelo, 409 transitorio `envio_en_curso` |
| P-2 | Eliminar la liquidación | Única liquidación de un `solicitado`: permitido, sigue `solicitado` y pierde `liquidado_en` y `valor_liquidado` (excepción a RN-R4). Impuesto `pagado`: complemento, sin cambio |
| P-3a | Eliminar la `factura_soat` de un SOAT `pagado` | **Permitido**: el SOAT vuelve a `solicitado` (limpia `pagado_en`, `valor_pagado`; 409 `soat_otro_abierto` si el vehículo tiene otro abierto) |
| P-3b | SOAT compartido: historial | En todos los trámites del SOAT |
| P-4 | Eliminar el soporte de un derecho registrado | Único vigente: no, solo Reemplazar (`derecho_registrado`); la maqueta no debe mostrar «Eliminado · Derecho de tránsito» para él. **Ronda 2 (D3):** con otro vigente (duplicado), sí, con `queda_otro_vigente` |
| P-5 | `factura_venta` | Solo consulta (`tipo_no_admitido`) |
| P-6 | Revisión pendiente | Sin acciones (`en_revision`) |
| P-7 | PDF de SOAT cifrado | **Se desbloquea** con `contrasena` (Bug #14569); `archivo_protegido` / `contrasena_incorrecta` |
| P-8 | El botón viejo «Reemplazar comprobante» exige trámite en curso | Sí (409 `TRAMITE_NO_VIVO`) |
| P-9 | Reescribir valores al reemplazar | No (salvo la excepción de la liquidación de P-2) |
| P-10 | Enlaces ven la evidencia | No (`soloSinEnlace()`) |
| P-11 | Torre excluye anulados de `EN_CURSO` | Sí, declarado en el PR 1 |
| P-12 | «Propietario» = principal de `flito_compradores` | Sí |
| P-13 | Placa o vehículo | `vehiculo_id` |
| P-14 | Tipo de documento | Comodín mientras sea NULL |
| P-15 | Año gravable | Sí, acota los hermanos |
| P-16 | Variante de hermanos | **V2 acotada a la misma `compania_id`**; otras compañías solo cuentan para la regla de vivo; Finanzas sin hermanos |
| P-17 | Dedup cuenta un retirado | No |

### Decididas (1-dic-2026, ronda 2 — D5/D6)

| # | Pregunta | Decisión |
|---|---|---|
| P-18 | Reversa del impuesto a `pendiente`: ¿retira la liquidación? | **Sí**: retira la liquidación y limpia `liquidado_en`/`valor_liquidado` |
| P-19 | Impuesto compartido frente a ADR-0049 (R-7) | **Resuelta por D5, sin ADR aparte:** herencia por el mecanismo de compartir con marca `heredadoDe`; origen ya anulado = sin herencia; dueño que muere con hermano no muerto de la misma compañía = el impuesto no se descarta (supersede parcial de ADR-0049 declarada en ADR-0052). §«Impuesto compartido» (5) |
| P-20 | Excepción de conciliación en la corrección 14707 | **Sí**: no se descartan los soportes de conciliación, comprobantes (cualquier estado), organismo y bolsas |
| P-21 | Tamaño del PR 1 | ~~La corrección 14707 sale a una rama `BUG/` aparte~~ (ronda 2). **Ronda 4: dentro de la Épica**, en el PR 1 (migración `NNNN+2` en el bloque 0, código en B6), sin Bug ni rama `BUG/`; la Épica sigue en 2 PRs (PR 1 ≈ 2 870) |
| P-22 | «Ya enviado» por impuesto | **Sí**, por impuesto, pero alimenta la **advertencia** `ya_enviado_a_flit` (D2), no un bloqueo |
| P-23 | SOAT con 0 trámites | **Sí**, solo consulta (`motivoNoVivo = 'sin_tramites'`) |
| P-24 | Impuesto `pagado` con pago y caja: eliminar uno | **Sí**: el otro queda vigente (`queda_otro_vigente`), sigue `pagado` y el outbox se reprograma al que queda si apuntaba al eliminado. Con el envío ya salido ambos son eliminables con advertencia (D2 sustituye «ninguno es eliminable») |
| P-25 | Frontera de hermanos | **Sí**, tal cual: misma `compania_id` (ambas no NULL); `compania_id` NULL = no comparten |
| — | Soporte en revisión | Sigue sin acciones (P-6) |

### Decididas (1-dic-2026, ronda 3 — David: «Estoy de acuerdo con lo recomendado»)

| # | Pregunta | Decisión |
|---|---|---|
| P-26 | ¿Se abren a cambios los trámites completados («vivo o completado» de D2)? | **No.** Se mantiene la regla de vivo (`TRAMITE_NO_VIVO`): un trámite completado es solo consulta desde su propio visor. «Completado con envío salido» solo se alcanza desde el detalle del SOAT o del impuesto cuando otro trámite que lo comparte está en curso, y lleva el aviso irreversible. `siigo` / `conciliacion` / `logistica` siguen como solo consulta |
| P-27 | Guarda `impuestoConHermanoNoMuerto` en el descarte del impuesto como supersede parcial de ADR-0049 dentro de ADR-0052 | **Sí** |
| P-28 | `heredadoDe` con origen de otra compañía | **`null`**: no se marca el origen ni se exponen identificadores ajenos |
| P-29 | Reemplazar un comprobante ya enviado a FLIT (el nuevo se reenvía) | **Línea informativa sin casilla** en el panel de reemplazo: «El nuevo comprobante se enviará a FLIT.» Dato: `avisoReemplazo = 'se_reenvia_a_flit'` (§`eliminable` / DTO) |
| — | `soat_otro_abierto` sigue bloqueando aunque D1 no lo nombra | Se mantiene: protege los índices únicos `uq_flito_soat_vehiculo_abierto` / `uq_flito_soat_vin_abierto` (integridad, ADR-0049). Presentado a David el 1-dic sin objeción |

### Decididas (1-dic-2026, ronda 4 — R4)

| # | Pregunta | Decisión |
|---|---|---|
| P-21 (rev.) | ¿Dónde va la corrección 14707? | **Dentro de la Épica, en el PR 1**, sin Bug ni rama `BUG/` (revierte la ronda 2) |
| P-30 | ¿La corrección 14707 aplica a todo trámite muerto? | **No: solo anulado y abortado** (`vigenciaLiberaPagos`). Un revocado conserva sus soportes vigentes, como conserva lo cobrado (D11 de ADR-0049) |
| — | ADR-0052 | **Aceptado** por el Líder Técnico (David), 1-dic-2026, con R-13, R-14 y el tamaño del PR 1 como riesgos aceptados |

### Decididas (1-dic-2026, ronda 5 — R5)

| # | Pregunta | Decisión |
|---|---|---|
| P-31 | Eliminar que devuelve a «Solicitado» un SOAT o impuesto `pagado` con descuento en la bolsa | **Revierte el descuento en la misma tx**, como la Reversa de 14815. Orden trámite → bolsa → ítem. Periodo cerrado = 409 `periodo_cerrado`. El panel dice «se devuelve $X a la bolsa». Reversar no cambia; Reemplazar el pago conserva RN-R5; `queda_otro_vigente` no toca la bolsa |
| P-32 | ¿RN-R5 (revertir y volver a cobrar) aplica también al reemplazo del **recibo de caja** de un impuesto `pagado`? | **Ratificada por David (1-dic):** no. «El recibo de caja representa lo mismo que el comprobante de pago, con la diferencia de que se sube cuando solo se sube la liquidación». 14815 la define solo para el pago, el valor no cambia (RN-R4) y aplicarla solo añadiría un 409 con el periodo cerrado sin mover dinero |

No quedan preguntas de negocio abiertas ni prerrequisitos humanos de diseño: el ADR-0052 está aceptado y la corrección
14707 no necesita work item propio.

## Riesgos abiertos y deuda declarada

- **R-1 (Alto): barrido de `descartado` mal clasificado.**
  - Si un sitio de **vigencia** queda sin `soporteVigente()`, lo retirado sigue en ZIP, finanzas, envío a FLIT o censo.
  - Si un sitio de **retención o purga** lo recibe, los retirados quedan fuera de la política de retención (Ley 1581).
  - Mitigación: test de guarda, tabla de clasificación en el cuerpo del PR 1 y `db-review-agent`.
- **R-2: interbloqueo.** (R5: el orden pasa a trámite → bolsa → padre → soporte → outbox; ver R-16.) Orden fijo padre → trámites `FOR SHARE` → soporte → outbox. Puede chocar con el sync (actualiza
  `flito_tramites` y luego impuestos/SOAT al descartar). Mitigación: misma secuencia en envoltorio y reversas, revisión de
  `db-review-agent`. Alternativa si aparece: no bloquear los trámites.
- **R-3: generador del contrato.** Router factory montado tres veces. Si el generador no lo soporta, tres archivos
  delgados que importan los handlers.
- **R-4: archivo huérfano** si la tx falla después de archivar (deuda D-3). Solo el **nuevo**, nunca el anterior.
- **R-5: `pii_access_log.resource_id` es entero.** El uuid va en `motivo`.
- **R-6: nombres de archivo (historial y evidencia) y motivos libres (historial y audit).** Pueden llevar placa o nombre. Misma audiencia que
  el visor y el historial de reversa de hoy. Se declara.
- **R-7 (Medio, antes Alto): impuestos compartidos frente a ADR-0049 (doble pago).** Mitigado por D5: el impuesto con
  hermano no muerto de la misma compañía ya no se descarta, así que la corrección 14707 no le quita el comprobante. R4
  no lo cambia: la guarda D5 no depende de la vigencia del dueño (§«Corrección 14707», «Qué no cambia con R4»).
  Residual: hermano de otra compañía, trámite creado después de la muerte del dueño (sin herencia, por decisión) y la
  llave más ancha de `impuesto-por-vehiculo.ts` (§(4)).
- **R-8: spec UX** debe cubrir los códigos nuevos (`envio_en_curso`, `confirmacion_requerida`, `derecho_registrado`,
  `soat_otro_abierto`, `contrasena_incorrecta`), las advertencias (`ya_enviado_a_flit`, `queda_otro_vigente` +
  `quedaVigente`), la marca `heredadoDe` y los avisos de Eliminar/Reversa. `ux-agent` corre en paralelo con estos nombres.
- **R-9: envío en vuelo = 409 transitorio (D2).** Durante ≤5 min (arriendo) Eliminar y Reversar responden
  `envio_en_curso` aunque el HTTP termine fallando; el GET no lo anticipa. Conservador a propósito (no se cancela una
  fila que el worker puede estar enviando).
- **R-10: póliza y vigencia del SOAT devuelto a `solicitado`.** Se conservan `numero_poliza` y las vigencias leídas
  (igual que la reversa a Pendiente de hoy). Si la factura eliminada traía una póliza ajena, el índice de póliza
  duplicada podría frenar la carga de esa póliza en otro SOAT hasta reemplazarla. Se declara; limpiarlas sería una regla
  nueva (P-9).
- **R-11: retirado (D2, 1-dic ronda 2).** La reversa del impuesto desde `pagado` con el envío ya salido **no** responde
  error: advierte y pide `confirmarIrreversible`, igual que Eliminar. Ver R-13.
- **R-12: saneo en PDN (PR 1, R4).** La `NNNN+2` toca filas de producción (soportes de registros ya descartados por
  trámites anulados o abortados; los de revocados no). Viaja con la promoción de la Épica: revertir el commit de GitOps
  no deshace el `UPDATE` (el archivo se conserva). Idempotente y acotada; `pg_dump` previo a la promoción (AGENTS.md) y
  conteo en el log de `db-apply`.
- **R-13 (aceptado por David con advertencia, D2): comprobante eliminado ya enviado a FLIT.** FLIT conserva lo que
  recibió y FLITO no lo retira: tras Eliminar o Reversar, FLIT puede tener un comprobante que en FLITO es evidencia.
  Mitigación: advertencia irreversible con `confirmarIrreversible`, evidencia y `audit` con `ya_enviado_a_flit`, y una
  nueva carga que lo vuelva a `pagado` reabre el envío (`programarEnvioComprobante` reabre `enviado`). Excepción: con
  `ya_cargado_gestor` no se reabre (igual que hoy en el reemplazo); va a la ayuda in-app.
- **R-14 (aceptado por David, D5): doble pago por herencia.** Un trámite nuevo comparte un comprobante vigente de otro
  (vivo o completado) y alguien podría tomarlo como propio o pagar otra vez. Mitigación: marca de origen `heredadoDe`
  en el visor y en la evidencia. Residual aceptado.
- **R-15 (decidido por David, R4): un revocado conserva sus soportes.** Su SOAT o impuesto queda `descartado`, pero los
  soportes siguen vigentes: siguen visibles en el visor del trámite revocado (como hoy), no pasan a la evidencia y el
  archivo sigue ocupando el hash del dedup (cargar el mismo PDF en otro registro da `duplicado`). Es intencional:
  protege contra reusar un pago que el revocado conserva (D11/D8 de ADR-0049). Liberar uno no tiene acción hoy (el
  trámite no está en curso: `TRAMITE_NO_VIVO`); sería un pedido nuevo.
- **R-16 (R5): orden de locks nuevo.** trámite → bolsa → padre → soporte → outbox sustituye a padre → trámites →
  soporte → outbox (R-2). Mitigado con el mismo orden en el núcleo y en los dos envoltorios de Reversa, el dueño del
  impuesto en `FOR UPDATE` directo y la recomprobación del efecto (409 `soporte_ya_cambiado` si bajo lock aparece un
  efecto con dinero cuyas bolsas el prefijo no bloqueó). Test de carrera (8) de los tests R5.
- **R-17 (R5): perder RN-R5 o `bolsaAlReversar*` en el rebase.** El envoltorio reescribe `flito-recibos.reemplazo.ts` y
  B2/B3 tocan `reversarEnTx`: una resolución de conflictos puede borrar la llamada sin que falle ningún test de la Épica.
  Mitigado con los `grep` bloqueantes de §«Archivos por bloque» y con los casos (1), (2) y (7) de los tests R5.
- **Deuda D-1 (preexistente, Nota):** `GET …/soportes` de los tres módulos no llama a `logPiiAccess`.
- **Deuda D-2:** dos funciones de permiso para reemplazar el pago (`impuestos.recibos.reemplazar` y
  `tramites.soportes.cambiar`).
- **Deuda D-3:** `recibir`/`archivoConMimeReal` viven en `flito-impuestos.recibo-fase.routes.ts` y se importan desde
  el módulo nuevo.
- **Deuda D-4:** la validación del recibo de caja al reemplazar es débil (no tiene placa): solo dedup y «no vacío».
- **Deuda D-5 (Nota):** la desaplicación de conciliación (#13903) lleva el impuesto de `pagado` a
  `pendiente`/`solicitado` sin cancelar el outbox ni aplicar «ya enviado». No cambia aquí.
