# ADR-0053 — Bolsas: descuento al quedar pagado desde cualquier vía y varias bolsas por compañía

- **Estado:** Aceptado — David Chica, en la sesión del 2026-12-01 (aprobó el ADR y el plan de 2 PRs). Decisiones de esa sesión: el backfill fecha el movimiento con el **día real del pago** (si ese periodo está cerrado, `periodoImputable` lo corre); en derechos, «pagado» = **registrar el derecho con su comprobante** (módulo propio o universal); un concepto en dos bolsas activas de la misma compañía se **bloquea** (no solo se advierte).
- **Fecha:** 2026-12-01
- **Work item:** Bug #14815 (hijo de la Épica #13412)
- **Supersedes (parcial):** ADR-0029, decisiones D1/D3 «1:1 compañía-bolsa» (citadas en `apps/api/src/db/schema/flito-bolsas-unicas.ts:55-57`). El resto de ADR-0029 (gancho, llaves, corte, reversión D13/D14) sigue vigente y se **extiende**.
- **Relacionado:** ADR-0006 (llaves `salida:`/`consumo:`), ADR-0052 (Épica #14783, reemplazar/eliminar soportes; sin trackear al momento de escribir esto).
- Diseño: `docs/diseno/bug-14815-bolsas-descuento-y-multibolsa.md`

## Contexto

1. Hoy solo el comprobante universal descuenta la bolsa (`flito-comprobantes.aplicar.ts:332` es el único llamador de `descontarComprobante`). Un pago cargado por el módulo de impuestos (`conciliar`), SOAT (`pagarEnTx`) o derechos (`registrar`) no mueve ninguna bolsa.
2. Una compañía solo puede tener una bolsa (`uq_flito_bolsas_unicas_compania`) y el código lo asume (`bolsaCompaniaBloqueada`, `.limit(1)`).

El humano decidió: (1) se descuenta cuando el ítem queda **pagado**, venga de donde venga; (3) la reversión en los módulos propios es la del universal; (4) backfill dry-run por defecto; (5) varias bolsas por compañía, con el **mismo concepto bloqueado** (409) entre bolsas activas.

## Decisión

### D1. Gancho por ítem, no por comprobante

Se crea `descontarPagoDeItem` (archivo nuevo `flito-bolsas.descuento-pago.ts`) y se llama dentro de la tx de cada embudo a «pagado»: `conciliar` (impuestos: masiva, caja, por fase, universal), la resolución manual de revisiones de impuestos, `pagarEnTx` (SOAT) y `registrar` (derechos). Reutiliza las reglas RN-C1…C10 y la autogestión (`gestionaConcepto`) del gancho del universal.

### D2. Idempotencia por registro, no por comprobante

Impuesto y derecho pasan a la llave `salida:<concepto>:<tramiteId>` (SOAT conserva `salida:soat:<soatId>`), tanto en el universal como en el módulo, más un chequeo semántico de «salida viva del ítem» que reconoce las llaves previas `salida:comprobante:<id>` (que **no se reescriben**). Cargar por dos vías no cobra dos veces; un movimiento con `comprobante_id` NULL cobrado por módulo cuenta como «ya cobrado» para el universal. Los movimientos de módulo **no** atan `soporte_id` (ver D4).

### D3. Orden de locks

Se extiende RN-C9: el embudo toma el lock del **trámite antes de escribir su propia fila**; luego bolsa compañía y bolsa tránsito. Con N bolsas por compañía, las que debe tocar una operación se bloquean **ordenadas por `bolsa_id`**.

### D4. Reversión por ítem

`exigirDescuentoDeItemReversible` + `revertirDescuentoDeItem` (periodo cerrado = 409 `periodo_cerrado`, todo o nada) se invocan al reversar un SOAT/impuesto desde `pagado` y en el reemplazo del comprobante de pago de impuestos (revertir y volver a descontar en la misma tx). Cualquier flujo futuro que elimine o reemplace un soporte de pago (Épica #14783) **debe** llamar a las mismas funciones; el movimiento de módulo no referencia el soporte, para no impedirlo por la FK `RESTRICT`.

### D5. Backfill

Script one-shot `flito-bolsas-backfill-pagos-modulo.ts`, patrón HU #13910: simulación por defecto, `--apply` explícito, una tx por ítem, idempotente, solo ids en el reporte. Candidatos: ítems `pagado` desde el corte sin salida viva. Se corre en QA solo con aprobación humana.

### D6. Multi-bolsa: invariante en la BD

`flito_bolsas_unicas_conceptos` gana `compania_id` y `activa` (copias de la bolsa), una **FK compuesta `(bolsa_id, compania_id, activa)` → `flito_bolsas_unicas(id, compania_id, activa)` con `ON UPDATE CASCADE`**, y el índice único parcial `(compania_id, concepto) WHERE activa`. Se elimina `uq_flito_bolsas_unicas_compania`. Garantiza que **(compañía, concepto) → a lo sumo una bolsa activa**, también al editar conceptos y al reactivar una bolsa (el UPDATE de `activa` propaga el cambio y el índice rechaza el solape). El servicio valida antes para dar un 409 `concepto_en_otra_bolsa` que nombra la bolsa que ya cubre cada concepto, y traduce el 23505 de las carreras al mismo error.

La resolución pasa a ser determinista: `bolsaCompaniaPorConceptoBloqueada(tx, companiaId, concepto)`. Los llamadores que asumían «la bolsa de la compañía» (recargas, manuales, cierres, extracto) pasan a operar **por `bolsaId`**; las rutas `/:companiaId/*` aceptan `bolsaId` opcional y responden 409 `bolsa_ambigua` si hay más de una y falta.

## Alternativas consideradas

| Alternativa | Veredicto |
|---|---|
| Descontar solo en el universal y forzar a usarlo | Descartada: contradice la decisión 1 del humano; el módulo de impuestos seguiría sin descontar. |
| Descontar en el módulo y dejar de hacerlo en el universal | Descartada: el universal ya está en producción con reversión por `comprobanteId` (HU #13903/#13905) y SOAT se paga post-commit; perdería atomicidad. |
| Origen nuevo `pago_modulo` en el CHECK de movimientos | Descartada: toca el CHECK, las etiquetas y el extracto; `comprobante_id IS NULL` ya distingue. |
| Reescribir las llaves previas `salida:comprobante:<id>` | Descartada: solo `rev:` se reescribe por regla del libro (`libro.ts:447`); basta el chequeo semántico. |
| Invariante multi-bolsa con trigger | Descartada: lógica oculta, no sigue el patrón de índices/CHECK declarados en `schema.ts` + migración. |
| Invariante multi-bolsa solo en servicio con lock | Descartada: el humano pidió priorizar la invariante en BD. |
| `EXCLUDE` GiST | Imposible: cruza dos tablas. |

## Consecuencias

- Positivas: el descuento ya no depende de la puerta por la que entra el pago; el invariante de solape no se puede saltar desde un script; el patrón copia-`activa` ya existe en tránsito.
- Negativas / costos: columnas copiadas y un índice extra en la bolsa; los tres embudos con techo congelado de líneas obligan a extraer código en el mismo PR; el reemplazo de un PDF de impuestos con periodo cerrado dará 409 aunque el valor no cambie (decisión 3).
- Riesgos abiertos (ver el diseño): lado tránsito por módulo, orden dueño↔universal en la misma tx, semántica de «pagado» en derechos, fecha del movimiento del backfill.
- Datos existentes: ninguna bolsa cambia; la migración copia `compania_id`/`activa` y aborta si hubiera solapes (no puede haberlos con 1:1).
- Ley 1581: logs solo con ids; el reporte del backfill no lleva placa, VIN, NIT ni nombres; el `bolsaId` en query/body es un uuid opaco y se contiene con la verificación de pertenencia a la compañía.

## Entrega

Dos PRs del mismo Bug: PR 1 (D1-D5, backend) y PR 2 (D6, esquema + backend + UI).

## Adenda (2026-12-01, David Chica, tras aprobar la maqueta del PR 2)

- El **nombre** de la bolsa de compañía es **obligatorio** (3–120 tras `trim`) al crear y al editar; se puede renombrar. Las bolsas de compañía existentes sin nombre reciben el de su compañía en la migración del PR 2. La etiqueta derivada de conceptos queda descartada: la bolsa se identifica siempre por su nombre.
- **Nombre único por compañía** (todas sus bolsas, activas e inactivas; sin distinguir mayúsculas ni espacios de los extremos): repetido → 409 con código propio; garantizado en servidor.
- Reactivar con choque de conceptos: solo se resuelve en la otra bolsa (sin editar conceptos de una bolsa inactiva); la UI lo avisa.
- Detalle de UX: `docs/ux/flito-bolsas-multibolsa-compania-14815-slim.md`, sección «Decisiones del humano tras ver la maqueta».
