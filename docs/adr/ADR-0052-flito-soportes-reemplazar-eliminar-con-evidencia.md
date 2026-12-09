# ADR-0052 — Reemplazar o eliminar un soporte vigente: retiro con evidencia, núcleo único y adaptadores por tipo

- **Estado:** Aceptado — 2026-12-01, aprobado por el Líder Técnico (David). Ver «Aprobación y riesgos aceptados».
- **Fecha:** 2026-11-30 · **Actualizado:** 2026-12-01 (decisiones del humano de las rondas de cierre del 30-nov y 1-dic, segunda ronda del 1-dic: D1–D6, cuarta ronda del 1-dic: R4, y quinta ronda del 1-dic: R5, que amplía el punto 8 sin cambiar el estado del ADR)
- **Épica:** ADO #14783 (sin Features ni HUs; rama `EPICA/14783-davidchica-…`, 2 PRs en serie con flujo local; la corrección 14707 va dentro del PR 1, sin Bug ni rama aparte, R4)
- **Diseño completo:** [`docs/diseno/epica-14783-reemplazar-eliminar-soportes.md`](../diseno/epica-14783-reemplazar-eliminar-soportes.md)
- **Supersedes parcialmente:**
  - ADR-0020 solo en el efecto local de RN-R3 de `flito-recibos.reemplazo.ts`. El pago reemplazado ya no se
    **descarta** (`descartado = true`): se **retira** con evidencia. Además el outbox gana un camino de **cancelación**
    (`pendiente`/`en_espera`/`error` → `sin_comprobante`) para Eliminar y Reversar. El reenvío y el resto del ADR-0020 no
    cambian.
  - ADR-0049 en dos puntos: (a) el descarte de un SOAT o impuesto por un trámite muerto por **anulado o abortado**
    (`vigenciaLiberaPagos`) **también** descarta sus soportes vigentes (salvo los de conciliación; un revocado los
    conserva, R4; se entrega en el PR 1); (b) un **impuesto** cuyo trámite
    dueño muere **no** se descarta mientras lo comparta un hermano no muerto de la misma compañía (D5; el SOAT ya se
    conservaba por D3a). El resto de ADR-0049 (D3a/D3b/D9/D11) no cambia.
- **Relacionados:** ADR-0049 (trámite muerto; ver «Impacto sobre 14707» en el diseño), ADR-0021 (destino FLIT 1),
  Bug #14569 (PDF de SOAT cifrado), ADR-0053 (bolsas: descuento por módulo y reversión por ítem, Bug #14815; en su PR 1,
  aún no en `develop`; R5).

## Contexto

Operaciones necesita **reemplazar** o **eliminar** un soporte vigente de SOAT, derecho de tránsito o impuesto. En el
impuesto son tres tipos: liquidación, pago y recibo de caja. Puede hacerlo desde tres entradas: Gestión de trámites
(botón de la fila y pestaña Soportes), el detalle del SOAT y el detalle del impuesto. Finanzas, Derechos y Comprobantes
siguen solo consulta. El documento anterior **no se borra**: queda como evidencia consultable («Ver anterior»).

El sistema hoy tiene estas características:

- `flito_soportes` es genérica, sin `tramite_id`. Cuelga de un registro padre: `soat_id`, `impuesto_id` o `derecho_id`.
- El único estado de salida es `descartado`, que la Épica prohíbe usar para esto.
- Cada tipo tiene su propia ingesta (dedup, OCR y validación) en módulos distintos, tres de ellos con techo de líneas congelado.
- Existe un reemplazo del pago, `reemplazarComprobantePago`, que descarta el anterior.
- No hay predicado compartido de «trámite en curso». El de Torre (`EN_CURSO`) es SQL privado de `flito-torre`.
- El outbox del envío a FLIT (`flito_impuesto_envios_flit2`) se programa y reprograma, pero no tiene forma de cancelarse.
- La reversa manual de SOAT e impuesto exige motivo ≥5 y no toca los soportes; hacia `solicitado` no limpia el pago.
- El descarte por trámite muerto (Épica 14707) no toca `flito_soportes`: el hash queda ocupado en el dedup.

## Decisión

1. **Retiro como estado aparte.** `flito_soportes` gana `retirado_en`, `retirado_por_id` y `retiro_accion`
   (`'reemplazado' | 'eliminado'`). «Vigente» pasa a ser `descartado = false AND retirado_en IS NULL`, expresado por **un
   solo helper** (`soporteVigente()`). Todo filtro existente sobre `descartado = false` se **clasifica**. Los que
   preguntan por lo vigente usan el helper. Los de retención y purga leen **todas** las filas. Un test de guarda impide
   reintroducir el filtro crudo. Un retirado no cuenta para el dedup.
2. **Evidencia en tabla propia.** `flito_soporte_evidencias`, colgada del **registro padre**. Guarda el contexto desde
   donde se actuó y la vía (`cambio` | `reversa`). `UNIQUE(soporte_anterior_id)` hace de respaldo de concurrencia. El
   motivo opcional **no** va en la evidencia: va al historial y al audit del registro.
3. **Núcleo único con adaptadores por tipo.** Módulo nuevo `flito-soportes-cambio`: resolución de contexto, regla de
   vivo, transacción con `FOR UPDATE`, retiro, evidencia, `audit` e historial. Cada tipo aporta un adaptador en **su**
   módulo, en un archivo nuevo, con `preparar()` (fuera de la tx), `aplicar()` y `alRetirar()` (dentro). La primitiva de
   retiro (`retirarSoporteEnTx`) vive en `shared/soportes/` para que la usen también las reversas sin ciclo de imports.
4. **Rutas por contexto con un router factory**, montado tres veces bajo `/api/flito/{tramites|soat|impuestos}` con el
   `conAlcance` de cada módulo.
5. **El pago vigente tiene un solo servicio.** `reemplazarComprobantePago` queda como envoltorio del núcleo y **también
   exige el trámite en curso** (409 `TRAMITE_NO_VIVO`).
6. **Predicado de vivo en `shared-types`** (`tramiteEnCurso()`, `ESTADOS_FLIT_CERRADOS`, `CODIGO_TRAMITE_NO_VIVO`) y SQL
   `TRAMITE_EN_CURSO()` en `shared/tramite-vigente.ts`, que Torre importa (Torre deja de contar anulados en curso).
7. **Permiso.** Operación `tramites.soportes.cambiar` y acción `accion.tramites.cambiar_soportes`, sembradas a `admin`
   (no al auditor). Las lecturas nuevas usan la función de lectura de soportes de cada contexto, más `soloSinEnlace()`.
8. **Eliminar es flexible y siempre advierte el efecto (decisión 1 y D1).** Las restricciones de política son
   advertencias en la confirmación; solo bloquea lo que rompe integridad o concurrencia: revisión pendiente, tipo no
   admitido, envío a FLIT en vuelo (409 transitorio `envio_en_curso`), SOAT sin trámites, único comprobante de un
   derecho registrado (`derecho_registrado`, único valor de `MotivoNoEliminable`: deja Reemplazar) y la factura que
   sostiene un SOAT `pagado` con otro SOAT abierto del vehículo (`soat_otro_abierto`, índices únicos de ADR-0049). La
   regla de vivo y los soportes de solo consulta (`siigo`, `conciliacion`, `logistica`) no cambian. Eliminar el
   comprobante que **sostiene** un estado devuelve el registro a «Solicitado», con motivo opcional y aviso previo
   (`efectoEliminar`):
   - SOAT `pagado` (última `factura_soat`): → `solicitado` vía `reversarEnTx` + limpieza de `pagado_en`/`valor_pagado`
     (archivo nuevo; `flito-soat.service.ts` está congelado).
   - Impuesto `pagado` (último pago/caja): se cancela el envío pendiente en la misma tx y el impuesto vuelve a
     `solicitado` limpiando `pagado_en`/`valor_pagado`/`marcado_por_diferencia`. Si el envío **ya salió** (D2), Eliminar
     se permite con la advertencia `ya_enviado_a_flit` y exige `confirmarIrreversible: true` (si no, 409
     `confirmacion_requerida`): FLIT conserva lo que recibió, FLITO no intenta retirarlo, el outbox no se toca y una
     nueva carga reabre el envío. La evidencia y el `audit` registran `ya_enviado_a_flit`.
   - Única liquidación de un impuesto `solicitado`: eliminable; sigue `solicitado` y pierde `liquidado_en` y
     `valor_liquidado` (**excepción explícita** a RN-R4 generalizada). En un `pagado` es complemento: sin cambio.
   - Si tras eliminar queda **otro vigente con el mismo papel** (SOAT, impuesto —pago ↔ caja— o derecho), se advierte
     `queda_otro_vigente` con `quedaVigente` (cuál queda) y el estado no cambia (`efectoEliminar = null`). En el derecho
     registrado con duplicado, el registro pasa a apuntar al que queda (D3).
   - **Ampliación R5 (2026-12-01, quinta ronda, decidida por David).** Cuando Eliminar devuelve un SOAT o un impuesto
     `pagado` a «Solicitado» (`vuelve_a_solicitado`), la misma tx **revierte el descuento cobrado a la bolsa**, igual que
     la Reversa del Bug #14815. Eliminar pasa por `reversarEnTx`, que tras el PR 1 de 14815 llama a `bolsaAlReversarSoat`
     / `bolsaAlReversarImpuesto` (`exigirDescuentoDeItemReversible` + `revertirDescuentoDeItem`, ADR-0053 D4), así que la
     Épica no añade un segundo contrato de dinero. El orden de locks es trámite → bolsa → ítem (ADR-0053 D3), también en
     el núcleo y en los envoltorios de Reversa. Si el descuento cayó en un periodo de bolsa cerrado, Eliminar se bloquea
     con **409 `periodo_cerrado`** (`{ bolsaId, bolsaNombre, periodo }`, el código de 14815): es integridad contable,
     compatible con D1. El aviso previo dice «se devuelve $X a la bolsa» (`CambioSoporteVista.devolucionBolsa: { valor:
     number } | null`). Con `queda_otro_vigente` el estado no cambia y la bolsa no se toca. Reversar no cambia (ya trae
     `bolsaAlReversar*`). Reemplazar el pago de un impuesto `pagado` conserva RN-R5 de 14815
     (`recobrarAlReemplazarImpuesto`, neto cero) dentro del núcleo; el SOAT no tiene equivalente. B2 y B3 se implementan
     después del merge del PR 1 de 14815.
9. **Envío a FLIT: cancelar lo pendiente, no tocar lo que ya salió (D2).** Helper nuevo `cancelarEnvioPendienteEnTx` y
   dos predicados: `ENVIO_SALIO` (estado `enviado`/`ya_cargado_gestor`, o `soporte_enviado_id`/`adjunto_id`/
   `archivo_flit1_id` presentes; alimenta la advertencia, por impuesto) y `ENVIO_EN_VUELO` (tomada por un worker dentro
   del arriendo; 409 `envio_en_curso`). Pendiente → `sin_comprobante` con `version + 1`: la guarda de versión del worker
   anula cualquier desenlace tardío, y `programarEnvioComprobante` la reabre si el impuesto se vuelve a pagar. Ya salida
   → no-op (`programarEnvioComprobante` reabre `enviado` con la carga siguiente; `ya_cargado_gestor` no, como hoy).
10. **Reversar retira a evidencia (decisión 2).** La reversa manual de SOAT e impuesto retira los comprobantes
    cambiables que sostenían el estado de origen (`via = 'reversa'`, `accion = 'eliminado'`), aplica en el impuesto la
    misma secuencia que Eliminar (en vuelo → 409 `envio_en_curso`; ya enviado → advertencia con `confirmarIrreversible`,
    expuesta como `reversa[].comprobanteEnviadoAFlit`; pendiente → cancelación del outbox), y su **motivo pasa a ser opcional** (texto
    «(sin motivo)»). Vive en un envoltorio nuevo por módulo, no en `reversarEnTx`: la desaplicación de comprobantes de
    conciliación (HU #13903) **no** retira (el comprobante aplicado es de conciliación, solo consulta).
11. **PDF de SOAT con contraseña (decisión 3).** El reemplazo acepta `contrasena` opcional (PII, nunca a logs ni audit)
    y reutiliza `abrirFacturaCifrada` / `abrirPdf` del Bug #14569; el original cifrado nunca se guarda. Códigos
    `archivo_protegido` (422), `contrasena_incorrecta` (422) y `ocr_no_disponible` (503, reutilizado para qpdf). El modo
    «nombre del archivo como contraseña» **no** se soporta en el reemplazo: el nombre acaba en la evidencia y el
    historial.
12. **Impuesto compartido = V2 acotada a la misma compañía (decisión 4).** Los soportes y la evidencia del impuesto de
    A son visibles y accionables desde un trámite hermano B **solo si** comparten `compania_id`; los de otra compañía
    solo cuentan para la regla de vivo. Llaves: `vehiculo_id`, documento del principal de `flito_compradores` (tipo
    comodín mientras sea NULL), organismo y año gravable. `soportesDeTramite` gana `{ conHermanos }`, que solo pasa
    Gestión de trámites sin enlace; Finanzas no. **Herencia y marca de origen (D5, P-19 resuelta sin ADR aparte):** un
    trámite nuevo con la misma información que uno vivo o completado comparte el comprobante vigente por el mismo
    mecanismo (SOAT ligado; impuesto por V2), y el visor lo marca con `heredadoDe: { tramiteId, idFlit }` (sustituye a
    `compartidoCon`). Si el origen ya estaba anulado no hay herencia; si el dueño muere mientras un hermano no muerto de
    la misma compañía comparte el impuesto, este no se descarta (supersede parcial de ADR-0049, arriba; P-27 confirmada).
    Con origen de otra compañía, `heredadoDe = null` (P-28). Reemplazar un comprobante ya enviado lleva una línea
    informativa sin casilla («El nuevo comprobante se enviará a FLIT», `avisoReemplazo`, P-29). La regla de vivo no
    cambia: un trámite completado es solo consulta desde su propio visor (P-26).
13. **Corrección de la Épica 14707 (decisión 5, acotada en R4).** Al descartar un SOAT o impuesto por un trámite
    muerto por **anulado o abortado** (`vigenciaLiberaPagos`, el mismo criterio con que D11 libera comprobantes y
    bolsa), sus soportes vigentes pasan a `descartado = true` (libera el hash, salen de los listados, el archivo se
    conserva, no van a la evidencia). Un trámite **revocado** conserva sus soportes vigentes, igual que conserva lo
    cobrado (D11/D8 de ADR-0049): su registro se sigue descartando, pero el archivo sigue ocupando el hash. La guarda
    vive en un solo sitio, `descartarSoportesDelRegistroEnTx(tx, padre, motivo)`. Incluye el caso B2 de la 0319.
    Excluye los documentos de conciliación (origen `conciliacion`/`comprobante`, boleta, o referenciados por
    comprobantes, `flito_organismo_pagos` o bolsas), que gobierna D11. Lo conservado o heredado por un vivo no se toca
    (la guarda D5 no cambia). Migración de saneo idempotente para lo ya descartado, con el mismo filtro de vigencia
    (revocado excluido). Se entrega dentro de la Épica, en el PR 1 (R4: migración en el bloque contract-first tras la
    de retiro; código tras la guarda D5), sin Bug ni rama aparte.

> **Delta 2-dic-2026 (David):** al reemplazar liquidación, pago o recibo de caja de un impuesto, el valor leído con confianza actualiza `valor_liquidado`/`valor_pagado` y se re-evalúa la coincidencia liquidación↔pago; sustituye RN-R4 en lo de valores. No bloquea (`avisoValor` en la respuesta). **D8:** al reemplazar el pago la bolsa se ajusta por la diferencia de valor (devolver y volver a cobrar el valor nuevo; neto = nuevo − anterior; liquidación y caja no mueven la bolsa). **D9:** la ruta heredada `reemplazar-pago` también devuelve `avisoValor`. Ver el diseño, «Delta 2-dic».

> **Delta 9-dic-2026 (David, Bug #14908) — sustituye el «No bloquea» del Delta 2-dic para el PAGO:** cargar (por fase) o reemplazar el comprobante de **pago** (`recibo_impuesto`) cuyo valor difiere de `valor_liquidado` más que la tolerancia de la compañía (`flitoToleranciaValorImpuesto`, 0 = exacto) se **rechaza sin escribir** (`valor_no_coincide`); si hay `valor_liquidado` y el valor del pago no se lee con confianza, también (`valor_no_legible`). Sin `valor_liquidado` se acepta como antes. Reemplazar la **liquidación** con un valor distinto sí se permite, y `marcado_por_diferencia` se evalúa **siempre** (sin el flag `flitoDiferenciaValorActiva` del organismo) con aviso `diferencia`. La carga masiva por placa y el recibo de caja conservan la marca blanda con el flag. Además, los nombres de archivo se leen en UTF-8 (`multerUtf8`) y la migración 0338 repara el mojibake ya guardado. Ver el diseño, «Delta 9-dic».

> **Delta 2-dic-2026 (David, sobre producción) — sustituye la Decisión 2 («en curso»):** Reemplazar y Eliminar se pueden hacer en **cualquier estado del trámite** (Aprobado, Entregado, Anulado, Revocado, Rechazado…). Motivo de negocio: hay trámites aprobados con dos comprobantes de SOAT; el sistema toma el último pero muestra el viejo y genera ruido, así que hay que poder eliminar el viejo. Se quita la guardia por estado (409 `TRAMITE_NO_VIVO`); siguen cerrando el registro padre `descartado` (ADR-0049) y el SOAT sin trámites, más todos los bloqueos que no son de estado del trámite (revisión, solo consulta, derecho registrado, `soat_otro_abierto`, `envio_en_curso`, `periodo_cerrado`, `confirmarIrreversible`). **D11:** con un trámite Aprobado o Entregado el motivo es obligatorio (422 `motivo_requerido`, antes de escribir y de archivar el archivo nuevo); en los demás estados sigue opcional; sin migración. **D12:** `TRAMITE_EN_CURSO()` y el `EN_CURSO` de Torre no se tocan (los conteos de Torre no se mueven). Ver el diseño, D10-D12.

## Alternativas consideradas

| Opción | Resumen | Por qué no |
|---|---|---|
| **A — Núcleo + adaptadores + router por contexto** (elegida) | La descrita arriba | — |
| B — Recurso centrado en el soporte (`/api/flito/soportes/:soporteId/…`) con el contexto en el body | Monta una base nueva | Exige un `ModuloFrontera` nuevo y una frontera resuelta a mano por cada contexto dentro del handler |
| C — Un «modo reemplazo» en cada flujo de carga | Cinco servicios y cinco rutas a la medida | Cinco transacciones, cinco evidencias y cinco reglas de vivo; obliga a crecer archivos congelados |

Para el modelo de vigencia se consideró una columna generada `vigente` STORED (mismo barrido + reconstruir índices
parciales). Para «Eliminar lo que sostiene un estado» se consideró y descartó «no permitirlo» (diseño del 30-nov): el
humano decidió devolver a Solicitado. Para el impuesto compartido se descartó V1 (solo regla de vivo) por decisión del
humano. Para cancelar el envío se descartó borrar la fila del outbox (rompe la reapertura de `programarEnvioComprobante`)
y dejarla `pendiente` con el soporte retirado (enviaría un documento retirado si el impuesto vuelve a `pagado`). Para el
impuesto ya enviado a FLIT se descartó «solo reemplazar» (ronda 1 del 1-dic): FLITO no puede retirar lo que FLIT ya
recibió y bloquear no lo evita, así que el humano eligió permitir con advertencia irreversible (D2). Para P-19 se
descartó un ADR aparte que re-anclara el impuesto al hermano vivo: basta con no descartarlo mientras viva y marcar el
origen (D5).

## Consecuencias

- **Positivas:**
  - Una sola semántica de «vigente», vigilada por un test.
  - La evidencia es visible desde todos los trámites que comparten el registro (y hermanos de la misma compañía).
  - Un solo camino de reemplazo del pago; la reversa deja rastro del comprobante que deja de valer.
  - Torre, ZIP, finanzas y censo dejan de contar lo retirado; el dedup deja de bloquearse con soportes de registros
    descartados por trámite muerto.
- **Negativas y costes:**
  - El barrido toca alrededor de 20 archivos del API en el PR 1, que se estima en ≈ 2 870 líneas de producto con la
    corrección 14707 dentro (≈ 2 770 + ≈ 100; por encima de ~1 500). Decidido (R4, revisa D6): 2 PRs para la Épica,
    con la 14707 en el PR 1.
  - La API pública crece en 15 rutas, y cambian las rutas de reversa (motivo opcional; en el impuesto `confirmarIrreversible?` y
    409 `envio_en_curso` / `confirmacion_requerida`).
  - **Cambios de comportamiento:** el botón viejo «Reemplazar comprobante» exige trámite en curso; Eliminar y la
    reversa mueven dinero de estado (`pagado` → `solicitado`), también con el comprobante ya enviado a FLIT (con
    confirmación); un impuesto de trámite muerto con hermano no muerto de la misma compañía deja de descartarse.
  - **Relación con ADR-0053 (R5):** la Épica consume las funciones de reversión por ítem de ADR-0053 D4 en lugar de
    duplicarlas, como ese ADR exige a «cualquier flujo futuro que elimine o reemplace un soporte de pago». Queda acoplada
    al PR 1 del Bug #14815: B2/B3 rebasean sobre él y comprueban con `grep` que `bolsaAlReversar*` y RN-R5 sobreviven.
    Eliminar y Reemplazar el pago suman el 409 `periodo_cerrado`, y el PR 1 crece ≈ 70 líneas (≈ 2 940).
- **Riesgos:**
  - Un filtro de `descartado` mal clasificado (retirados visibles o fuera de la retención).
  - Interbloqueo: orden trámite → bolsa → padre → soporte → outbox (R5, alineado con ADR-0053 D3; antes, padre →
    trámites `FOR SHARE` → soporte → outbox).
  - Carrera con el worker de envío: mitigada con un 409 transitorio `envio_en_curso` mientras dura el arriendo (≤5 min)
    y con la guarda de `version`.
  - Contraseña del PDF en logs: mitigada con Zod, audit sin cuerpo y test que la busca en audit/log.
  - Impuestos compartidos frente a ADR-0049: mitigado por D5 (no se descarta con un hermano no muerto de la misma
    compañía). Residual: otra compañía, o trámite creado después de la muerte del dueño (sin herencia, por decisión).
  - **Comprobante eliminado ya enviado a FLIT (aceptado por David con advertencia, D2):** FLIT conserva lo que recibió
    y no hay reversa. Mitigado con confirmación explícita (`confirmarIrreversible`), evidencia y `audit` con
    `ya_enviado_a_flit`, y reapertura del envío con la carga siguiente (salvo `ya_cargado_gestor`, como hoy).
  - **Doble pago por herencia (aceptado por David, D5):** un trámite nuevo comparte un comprobante de otro; mitigado
    por la marca de origen `heredadoDe`.
  - Saneo de datos en PDN (soportes de registros descartados por trámites anulados o abortados; los de revocados no):
    idempotente, con conteo en el log de `db-apply` y `pg_dump` previo a la promoción; viaja con la Épica.
  - Un revocado conserva sus soportes (R4): su archivo sigue bloqueando el dedup. Intencional (D11).
  - El generador del contrato con un router montado tres veces.

## Aprobación y riesgos aceptados

Aprobado por el Líder Técnico (David) el **2026-12-01**, con la ronda 4 (R4) incorporada. Riesgos aceptados de forma
explícita:

- **R-13: comprobante eliminado ya enviado a FLIT.** FLIT conserva lo que recibió y FLITO no lo retira. Mitigado con
  `confirmarIrreversible`, evidencia y `audit` con `ya_enviado_a_flit`, y la reapertura del envío con la carga
  siguiente (salvo `ya_cargado_gestor`).
- **R-14: doble pago por herencia.** Un trámite nuevo comparte el comprobante vigente de otro. Mitigado con la marca
  `heredadoDe`. Residual aceptado.
- **Tamaño del PR 1.** ≈ 2 870 líneas de producto (esquema + dinero + PII + saneo de PDN), por encima del umbral de
  ~1 500 de AGENTS.md. Se acepta en 2 PRs, con el PR 1 revisado por sub-bloques B1…B6 y un commit por sub-bloque.

Cualquier cambio a estas decisiones exige un ADR nuevo con `Supersedes`.
