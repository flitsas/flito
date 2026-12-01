# Diseño — Bug #14815: descuento de bolsa desde los módulos propios + multi-bolsa por compañía

Épica #13412 «Tipos de Bolsa y Descuento por Carga de Comprobante» · Modo **full** · ADR: [ADR-0053](../adr/ADR-0053-flito-bolsas-descuento-por-modulo-y-multibolsa-compania.md) (Propuesto)

Habla con los módulos **FLITO** `flito-bolsas`, `flito-comprobantes`, `flito-impuestos` (+ `flito-recibos.*`), `flito-soat`, `flito-derechos`, `flito-revisiones`, `flito-liquidacion` y `flito-conciliacion`. Ninguno de los legacy sin prefijo (`soat`, `tramites`, `liquidacion`) se toca ni se unifica.

Convención de citas: `archivo:línea` sobre `apps/api/src/` salvo que se diga otra raíz. Lo que no pude verificar en código va marcado **[SUPUESTO]**.

---

## Contexto

### Bug 1 — la bolsa solo descuenta por el comprobante universal

- El único llamador de `descontarComprobante` es `modules/flito-comprobantes/flito-comprobantes.aplicar.ts:332` (más `redescontarTrasReverso`, `modules/flito-bolsas/flito-bolsas.descuento.ts:402`, y el backfill `scripts/flito-bolsas-backfill-comprobantes.ts:128`).
- El módulo de impuestos paga por `conciliar` (`modules/flito-impuestos/flito-recibos.service.ts:619`, UPDATE a `pagado` en :627) sin tocar la bolsa. Caso del humano: placa WYO847, TESLA, Medellín — recibo de pago cargado por el módulo de impuestos, ninguna bolsa descontó.
- Lo mismo vale para SOAT (`pagarEnTx`, `modules/flito-soat/flito-soat.service.ts:1887`) y derechos (`registrar`, `modules/flito-derechos/flito-derechos.service.ts:592`): ninguno llama al gancho.

### Bug 2 — una sola bolsa de compañía

- Índice único parcial `uq_flito_bolsas_unicas_compania` (`db/schema/flito-bolsas-unicas.ts:57`, «D1/D3: 1:1 compañía-bolsa»).
- `bolsaCompaniaBloqueada` (`modules/flito-bolsas/flito-bolsas.libro.ts:159`, `.limit(1)`) asume una; `crearBolsaCompania` responde 409 `bolsa_compania_existe` (`flito-bolsas.catalogo.service.ts:131-147`).

---

## Parte A — Inventario de vías a «pagado» y dónde engancha cada una

**Embudo de cada concepto** (todo lo demás pasa por uno de estos puntos):

| # | Concepto | Vía (quién la dispara) | Punto real que escribe «pagado» | Hoy descuenta | Dónde engancha el gancho nuevo |
|---|---|---|---|---|---|
| I1 | impuesto | Carga masiva por fase (ZIP/carpetas) | `escribirPagado` → `conciliar` (`flito-recibos.service.ts:490` → :619) | no | dentro de `conciliar`, tras `registrarCambio` y `programarEnvioComprobante` (:644-651), misma tx |
| I2 | impuesto | Recibo de caja, uno a uno | `cargarReciboCaja` → `conciliar` (:827) | no | idem I1 (mismo embudo) |
| I3 | impuesto | Carga por fase desde el detalle (HU #13208) | `cargarReciboPorFase` (:903) → `escribirPorFase` → `conciliar` | no | idem I1 |
| I4 | impuesto | Comprobante universal | `pagarEnTx` de `flito-comprobantes.duenos.ts:141` → `conciliar` | **sí** (aplicar.ts:332, `salida:comprobante:<id>`) | idem I1, pero el gancho ve la salida viva del universal y **no** cobra otra vez (ver idempotencia) |
| I5 | impuesto | Revisión resuelta a mano | UPDATE inline `modules/flito-revisiones/flito-revisiones.service.ts:315` (**no** pasa por `conciliar`) | no | llamar al gancho justo después del UPDATE y antes de `programarEnvioComprobante` (:322), misma tx |
| I6 | impuesto | Reversa manual de Operaciones **hacia** `pagado` | `reversarEnTx` de impuestos (`flito-impuestos.service.ts:858`, rama `estadoDestino === PAGADO` :877) | no | llamar al gancho en esa rama (valor puede ser NULL → omite `sin_valor`) **[SUPUESTO: se admite la reversa a pagado; el código lo contempla en :877]** |
| I7 | impuesto | Reemplazo del comprobante de pago | `reemplazarComprobantePago` (`flito-recibos.reemplazo.ts:92-103`); no cambia estado | n/a | **reversión + re-descuento** (Parte C), no es una vía a pagado |
| S1 | soat | Carga directa de la factura (OCR aprobado) | `persistirCarga` → `pagarEnTx` (`flito-soat.service.ts:1991`) | no | dentro de `pagarEnTx` (:1887), tras `registrarCambio` (:1914) |
| S2 | soat | Revisión resuelta / universal | `aplicarFacturaSoat` (`flito-revisiones.service.ts:227`) → `marcarPagado` (`flito-soat.service.ts:1937`) → `pagarEnTx` (:1944) | universal sí (aplicar.ts:332, `salida:soat:<soatId>`) | idem S1 (mismo embudo) |
| S3 | soat | Reversa manual hacia `pagado` | `reversarEnTx` (`flito-soat.service.ts:1670`) con destino `pagado` **[SUPUESTO: el enum del `z.enum` de la ruta lo admite]** | no | llamar al gancho en esa rama |
| D1 | derecho | Carga manual / Drive cron | `procesarExtraccion` → `registrar` (`flito-derechos.service.ts:592`; INSERT en :606) | no | dentro de `registrar`, tras `update(flitoSoportes).set({derechoId})` (:622), misma tx |
| D2 | derecho | Revisión resuelta / universal | `registrarDesdeRevision` (:814) → `registrar` | universal sí | idem D1 |

**Verificado:** `grep` de `estado: Estado(Impuesto\|Soat).PAGADO` solo da `flito-soat.service.ts:1904`, `flito-revisiones.service.ts:315` y `flito-recibos.service.ts:627`; `flito_impuestos.tramite_id` y `flito_derechos_tramite.tramite_id` son `UNIQUE` (`db/schema/flito-impuestos.ts:38`, `db/schema/flito-derechos.ts:17`).
**[SUPUESTO]** que no hay otra vía a `pagado` de SOAT fuera de `pagarEnTx` (el comentario de :1883 lo declara «ÚNICO punto»; no barrí el resto del módulo). El backend debe confirmarlo con un `grep` acotado y, si aparece otra, engancharla igual.

### A.1 Una función nueva, un solo contrato

Archivo **nuevo** `modules/flito-bolsas/flito-bolsas.descuento-pago.ts` (no se crece `flito-bolsas.descuento.ts`, 408 líneas, ni los tres embudos):

```
descontarPagoDeItem(tx, item: PagoItem, ctx: CtxUsuario, o?: OpcionesDescuento): Promise<DescuentoBolsaDto | null>
  PagoItem = { concepto: 'soat'|'impuesto'|'derecho'; registroId: string; tramiteId: string | null;
               companiaId: number; valor: string | null; aplicadoEn: Date }
revertirDescuentoDeItem(tx, item, ctx, { motivo, compensacion? }): Promise<MovimientoBolsaDto[]>
exigirDescuentoDeItemReversible(tx, item): Promise<void>      // lanza PeriodoCerradoError
```

Reutiliza **sin copiarlas**: `corteVigente`, `diaColombia`, `gestionaConcepto`, `bolsaCompaniaPara`, `cubiertoPorLiquidacion`, `asentarEnBolsa`, `conMovimiento`/`omitido`/`unir` y `descontarTransito`. Para ello `flito-bolsas.descuento.ts` solo **exporta** lo que hoy es privado (`contextoTramite`, `cubiertoPorLiquidacion`, `omitido*`, `conMovimiento`, `unir`, `REGLAS`): cambio de `export` sin líneas nuevas de lógica. La comprobación de autogestión (RN-C4) usa la **misma** `gestionaConcepto`; `contextoTramite` se generaliza a «por trámite **o** por `soatId`» porque un SOAT puede no tener trámite **[SUPUESTO: `flito_soat` puede pagarse sin fila en `flito_tramites.soat_id`; el movimiento admite `tramite_id` NULL — la conciliación ya lo hace, cabecera de `flito-conciliacion.conciliar.service.ts`]**.

Reglas del gancho de módulo (mismas RN-C1…C10 de la cabecera de `flito-bolsas.descuento.ts:1-37`, con estas diferencias):

1. `aplicadoEn` = **el instante en que el ítem quedó pagado en el sistema** (`new Date()` del embudo), **no** la fecha impresa en el recibo (recibo de caja puede traer fecha anterior al corte). Así «corte» significa lo mismo que en el universal.
2. `valor`: SOAT `valorTotal`, impuesto `valorPagado`, derecho `valor`. Sin valor > 0 → `vacio()` (igual que el universal, :232).
3. Orden de locks **RN-C9 extendido**: el embudo toma `bloquearTramite` **antes** de escribir su propia fila (en `conciliar`, `pagarEnTx`, `registrar`, UPDATE de revisiones), porque hoy esos embudos escriben la fila del dueño primero y el universal toma comprobante → trámite → dueño → bolsa; sin esto un pago por módulo y uno universal sobre el mismo trámite se cruzan (dueño→trámite vs trámite→dueño). Dentro del gancho: bolsa compañía → bolsa tránsito (por `descontarTransito`). `bloquearTramite` es reentrante dentro de la misma tx **[SUPUESTO: es el helper que importa `flito-comprobantes.aplicar.ts`; el backend confirma su módulo de origen y que re-tomar el lock en la misma tx es inocuo (Postgres lo es)]**.
4. Origen del movimiento: `origen='comprobante'`, `comprobante_id = NULL`, `soporte_id = NULL`. **No** se ata `soporte_id`: la FK `RESTRICT` y la regla de la Épica #14783 (`docs/diseno/epica-14783-reemplazar-eliminar-soportes.md:245`, «referenciado por bolsa ⇒ no se descarta») volverían imposible el reemplazo/eliminación del soporte de pago que la decisión 3 exige. El vínculo es `tramite_id` + `concepto` + la llave.
5. **[SUPUESTO — a leer por backend]** `descuento-transito.ts` (151 líneas, no leído) hoy recibe `comprobanteId` y arma `consumo:…` con él. Hay que parametrizarlo con `comprobanteId: string | null` y una llave por ítem (`consumo:<concepto>:<tramiteId>`), manteniendo la que ya usa para el universal. Si no se hace, el lado tránsito no descontaría por módulo. Es parte del bloque backend, y el pronóstico de tamaño lo incluye.

### A.2 Idempotencia entre vías (ADR-0006, `salida:` / `consumo:`)

La llave actual (`llaveDescuento`, `flito-bolsas.descuento.ts:182`) es `salida:soat:<soatId>` para SOAT y `salida:comprobante:<comprobanteId>` para el resto. Con el id del comprobante, dos vías al mismo impuesto/derecho **no chocan** en el índice `uq_flito_bolsas_unicas_mov_llave` (`flito-bolsas-unicas.ts:137`) y cobrarían dos veces. Cambio:

| Concepto | Llave nueva (universal **y** módulo) | Llaves previas que se siguen reconociendo |
|---|---|---|
| soat | `salida:soat:<soatId>` (sin cambio; ya la comparten sellado, conciliación y universal) | — |
| impuesto | `salida:impuesto:<tramiteId>` (1:1 por `UNIQUE tramite_id`) | `salida:comprobante:<comprobanteId>` de movimientos vivos con `tramite_id` y `concepto='impuesto'` |
| derecho | `salida:derecho:<tramiteId>` (1:1 por `UNIQUE tramite_id`) | ídem con `concepto='derecho'` |
| demás (honorarios) | `salida:comprobante:<id>` (sin cambio; solo el universal los paga) | — |

- `llaveDescuento` pasa a recibir `tramiteId` (cambio de firma local; sus únicos llamadores son `descontarCompania` :217 y el nuevo gancho). `descontarComprobante` sigue siendo la entrada del universal.
- **Chequeo semántico antes de la llave** (cubre las llaves previas, que **no se reescriben**: la columna `llave_idempotencia` solo se toca para `rev:`): `salidaVivaDeItem(tx, item)` busca una salida viva (`salida:%`, no `rev:`) de compañía con ese `tramite_id`/`soat_id` y `concepto`. Mapeo de resultado: origen `automatico` → `cubierto_por_liquidacion`; `conciliacion` → `cubierto_por_conciliacion`; `comprobante` → **idempotente, sin movimiento nuevo y sin alerta** (el ítem ya está cobrado, sea por el universal o por otro módulo).
- `motivoLlaveOcupada` (:203) se amplía: `origen==='comprobante'` con `comprobanteId === NULL` (cobrado por módulo) cuenta como «de este mismo ítem» → `null` (idempotente) en vez de `cubierto_por_conciliacion`.
- **Orden universal ↔ dueño.** En SOAT el dueño corre **después** del commit del comprobante (`duenos.ts:149-155`), así que el universal ya cobró y el gancho de `pagarEnTx` ve la salida viva y calla. En impuesto el dueño (`conciliar`) corre dentro de la tx del comprobante: **[SUPUESTO: en `aplicarEnTx` el `descontar` (aplicar.ts:331-334) corre antes o después de `pagarEnTx`; el backend lo verifica en `aplicar.ts` ~345-480]**. Cualquiera sea el orden, el resultado es el mismo: un solo movimiento. Si el dueño corre **primero**, el movimiento queda con `comprobante_id` NULL y la reversión por `comprobanteId` no lo vería; lo cubre `revertirDescuentoDeItem` invocado desde `reversarEnTx` del dueño (Parte C). Se exige un test de **ambos órdenes**.

### A.3 Archivos a tocar por vía (cambio mínimo en los embudos)

Tres de los archivos de embudo están por encima de 800 líneas con techo congelado (`flito-soat.service.ts` 2174, `flito-recibos.service.ts` 980, `flito-derechos.service.ts` 847; AGENTS.md regla 19): cada llamada nueva suma líneas y el ratchet **no permite subir**. El backend debe, en el mismo PR, extraer a un archivo nuevo un número **≥** de líneas que las que añade en cada uno (candidatos: los helpers `auditEnTx`/`aRevision` de recibos y derechos, que ya tienen gemelos). Si no cabe, se declara y se pide al humano subir el techo con ADR; no se hace en silencio. Cada embudo añade una llamada de ~3 líneas (`bloquearTramite` + `descontarPagoDeItem` + captura del resultado).

---

## Parte B — Reversión en módulos propios (decisión 3)

Reutiliza el patrón del universal (`flito-comprobantes.desaplicar.ts:173-188`): `exigirDescuentoReversible` → `revertirDescuentoComprobante`; periodo cerrado = 409 que impide la operación (todo o nada, misma tx).

`salidasVivasDe` (`flito-bolsas.descuento.ts:290`) se parametriza con un predicado: hoy filtra `comprobante_id = X`; el de ítem filtra por `tramite_id`/`soat_id` + `concepto` + llave viva (`salida:%`/`consumo:%`, incluidas las `salida:comprobante:%` previas del mismo trámite/concepto). Mismo `ORDER BY alcance, bolsa_id, id` (orden RN-C9, sin cruce entre reversiones concurrentes). `exigirPeriodoAbierto` y la entrada enlazada (`revierte_movimiento_id`, `contra:<id>`, `llaveReversada`) se reutilizan tal cual.

| Operación | Dónde | Qué hace |
|---|---|---|
| Reversa manual desde `pagado` (SOAT/impuesto) | `reversarEnTx` de SOAT (:1670) y de impuestos (:858): si `soat.estado/imp.estado === PAGADO` y destino ≠ `PAGADO` | `exigirDescuentoDeItemReversible` **antes** del UPDATE, `revertirDescuentoDeItem` tras él |
| Desaplicar/reemplazar universal | ya existe; llama a `reversarEnTx` del dueño (`desaplicar.ts:189`) | tras `revertirDescuentoComprobante` ya no hay salidas vivas: el gancho de ítem es **no-op** (segunda llamada no acredita dos veces; índice único parcial de `revierte_movimiento_id`) |
| Reemplazo del comprobante de pago de impuestos | `reemplazarComprobantePago`, tx de `flito-recibos.reemplazo.ts:92-103` | tras el `FOR UPDATE` del impuesto y **antes** de descartar el soporte: `bloquearTramite` → `exigirDescuentoDeItemReversible` → `revertirDescuentoDeItem` → (swap de soporte) → `descontarPagoDeItem` con `aplicadoEn = now` (la llave quedó liberada por `llaveReversada`) |
| Eliminar/reemplazar soporte de pago (Épica #14783, ADR-0052) | **fuera de este Bug**; **hoy no hay** `eliminar` de soporte de pago en SOAT/impuestos/derechos (`flito-soat-documentos.routes.ts:94` borra documentos adicionales, no la factura) | La Épica #14783 debe llamar a `exigirDescuentoDeItemReversible` + `revertirDescuentoDeItem` en su tx; se deja dicho en el ADR para que no queden dos contratos |
| Derechos | **no existe** reversa propia: `desaplicar` ya responde 409 `dueno_no_reversible` (`desaplicar.ts:6-8`) | Sin cambio. Si #14783 introduce eliminar/reemplazar derecho, usa las mismas dos funciones |
| «Rechazar» | El rechazo de impuestos/SOAT sale de `solicitado` (`flito-impuestos.service.ts:813`, `flito-soat.service.ts:1605`): nunca hay cobro previo | Sin cambio |

409 de periodo cerrado: las rutas de reversa de SOAT e impuestos (`reversar`) y la de reemplazo traducen `PeriodoCerradoError` a 409 con el mismo cuerpo `{ bolsaId, bolsaNombre, periodo }` y código `periodo_cerrado` (hoy lo hace `desaplicar.ts:176-181` para comprobantes). **Consecuencia a confirmar con el humano (no se reabre la decisión):** en el reemplazo de impuestos el valor no cambia (RN-R4, `flito-recibos.reemplazo.ts:17`), así que revertir + volver a cobrar es neto cero, pero con el periodo cerrado el cambio de un PDF queda bloqueado por un 409. Es lo que dice la decisión 3 («igual que el universal»).

---

## Parte C — Backfill (decisión 4)

Script one-shot `apps/api/src/scripts/flito-bolsas-backfill-pagos-modulo.ts` (+ runbook `docs/arquitectura/runbook-bug-14815-backfill-pagos-modulo.md`), patrón de `scripts/flito-bolsas-backfill-comprobantes.ts` (HU #13910): una tx por ítem con el orden de locks del gancho, **simulación por defecto** (mismo camino dentro de una tx que se deshace, `--apply` hace commit), `--usuario=<id>` obligatorio, reporte solo con ids/concepto/valor/motivo (RN-B6, Ley 1581: nunca placa, VIN, NIT ni nombres).

Candidatos (RN-B2 nueva): por concepto, el ítem en `pagado` con `pagado_en >= corte` **sin salida viva** (cualquier llave/origen) de compañía para su `(tramite_id|soat_id, concepto)`:

- impuesto: `flito_impuestos.estado='pagado' AND pagado_en >= corte`;
- soat: `flito_soat.estado='pagado' AND pagado_en >= corte`;
- derecho: `flito_derechos_tramite.created_at >= corte` **[SUPUESTO: derechos no tiene `estado` ni `pagado_en`; «pagado» = registrado. `fecha_pago` es la del recibo (`flito-derechos.service.ts:598`) y no sirve para el corte; el instante de registro es `created_at`]**.

Cada candidato llama `descontarPagoDeItem(tx, item, ctx, { backfill: true, observacion: NOTA_BACKFILL_PAGOS })`. `{ backfill: true }` ya saltaba `antes_del_corte`; aquí además el movimiento se **fecha el día del pago real** (`diaColombia(pagado_en)`) en vez de «hoy», para que el libro refleje cuándo se pagó; si ese mes está cerrado, `periodoImputable` lo corre al primero abierto (misma regla de la HU #13910 RN-B4) **[SUPUESTO: se prefiere el día del pago a «hoy» como #13910; es una decisión contable que el humano puede invertir con una constante]**. Incluye WYO847 por construcción. Idempotente (llave + chequeo semántico); detiene el proceso ante el primer error de BD, igual que #13910 (RN-B3).

**QA:** solo con aprobación humana explícita; primero la simulación, el humano revisa el reporte, luego `--apply`. Sin corte registrado (`flito_bolsas_corte` vacío) termina antes de leer nada (RN-B1 de #13910).

---

## Parte D — Multi-bolsa por compañía

### D.1 Alternativas para el invariante «(compañía, concepto) → a lo sumo una bolsa ACTIVA»

| Opción | Cómo | Pros | Contras | Esfuerzo | Riesgo |
|---|---|---|---|---|---|
| **1 (recomendada)** Denormalizar `compania_id` + `activa` en `flito_bolsas_unicas_conceptos`, **FK compuesta `ON UPDATE CASCADE`** a la bolsa, e índice único parcial `(compania_id, concepto) WHERE activa` | El patrón ya existe en el repo: `flito_bolsas_unicas_cobertura.activa` es «copia de la bolsa: el índice la necesita» (`flito-bolsas-unicas.ts:76`) con `uq_flito_bolsas_unicas_cobertura_activa` | Invariante **en la BD**, sin triggers; la copia no puede divergir (la FK la obliga y el CASCADE la propaga al inactivar/reactivar); reactivar con solape falla solo con 23505 (ya traducido en `reactivarBolsa` para tránsito, `catalogo.service.ts:228`); mismo estilo que tránsito | Una columna copiada más; un índice único extra `(id, compania_id, activa)` sobre la bolsa (necesario para la FK; `id` ya es PK, costo despreciable); en cascada, `UPDATE activa` toca N filas de conceptos | **M** | Bajo. Postgres solo dispara el cascade cuando cambian las columnas referenciadas, no con cada `saldo`. |
| 2 Trigger `BEFORE INSERT/UPDATE` que consulte los solapes | Función PL/pgSQL | Sin columnas copiadas | Lógica oculta fuera del patrón (el repo declara CHECKs/índices en `schema.ts` + migración, lección 0157); condiciones de carrera salvo `LOCK`/advisory; difícil de testear con Drizzle | M | Medio (carrera entre dos altas) |
| 3 Solo servicio con lock | `SELECT … FOR UPDATE` de las bolsas de la compañía y validar | Sin migración de conceptos | Sin red de seguridad en BD: un script o una ruta nueva la salta; el humano pidió priorizar invariante en BD | S | Alto |
| 4 `EXCLUDE USING gist` | — | — | No puede cruzar dos tablas (el `concepto` vive en la hija y `activa` en la madre) | — | Descartada |

**Recomendación: Opción 1**, más validación de servicio previa (para el mensaje claro) y traducción del 23505 (carrera).

### D.2 Migración `0322_flito_bolsas_multibolsa_compania.sql` (SQL plano, idempotente, a mano)

> El número es el siguiente libre hoy (`0321_flito_ia_consumo_permisos.sql` es la última; `grep` de `0322_`/`0323_` en `docs/` y `db/` no da reservas). **Se numera al integrar** (AGENTS.md, Modo Feature punto 10). Nunca `drizzle-kit`.

Pasos, cada uno con guarda para correr dos veces (P6):

1. `ALTER TABLE flito_bolsas_unicas_conceptos ADD COLUMN IF NOT EXISTS compania_id integer, ADD COLUMN IF NOT EXISTS activa boolean`.
2. Backfill: `UPDATE … SET compania_id = b.compania_id, activa = b.activa FROM flito_bolsas_unicas b WHERE b.id = c.bolsa_id AND (c.compania_id IS DISTINCT FROM b.compania_id OR c.activa IS DISTINCT FROM b.activa)`. Es seguro: hoy hay 1 bolsa por compañía (`uq_…_compania`), no puede haber solapes. **Aborta con `RAISE EXCEPTION`** si encuentra dos filas activas con el mismo `(compania_id, concepto)` antes de crear el índice (el patrón de la 0176 que «aborta si queda alguna fila»).
3. `ALTER COLUMN activa SET NOT NULL` (idempotente). `compania_id` queda **NULLABLE**: **[SUPUESTO: el catálogo de tránsito expresa conceptos en `cobertura`, no en `conceptos`; si hubiera filas de tránsito en `conceptos`, tendrían `compania_id` NULL y el índice parcial las ignora con `AND compania_id IS NOT NULL`]**.
4. `CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_bolsas_unicas_id_compania_activa ON flito_bolsas_unicas (id, compania_id, activa)`.
5. FK compuesta, dentro de `DO $$ … IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flito_bolsas_conceptos_bolsa_compania') … $$`: `FOREIGN KEY (bolsa_id, compania_id, activa) REFERENCES flito_bolsas_unicas (id, compania_id, activa) ON UPDATE CASCADE ON DELETE RESTRICT` (MATCH SIMPLE: con `compania_id` NULL no se evalúa). La FK simple actual `bolsa_id → id` se conserva.
6. `CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_bolsas_unicas_conceptos_activo ON flito_bolsas_unicas_conceptos (compania_id, concepto) WHERE activa AND compania_id IS NOT NULL`.
7. `DROP INDEX IF EXISTS uq_flito_bolsas_unicas_compania` y, para las lecturas por compañía que dejaban de tener índice, `CREATE INDEX IF NOT EXISTS idx_flito_bolsas_unicas_compania ON flito_bolsas_unicas (compania_id) WHERE alcance = 'compania'`.
8. Relajación semántica (sin DDL): `nombre` ya es nullable para compañía (`formaChk`, `flito-bolsas-unicas.ts:48-50`). Se permite `nombre` **opcional** en bolsas de compañía para distinguirlas; **sin** índice único (el `uq_…_nombre_transito` es solo de tránsito).

**Datos existentes:** todos conservan su única bolsa; no cambia ningún comportamiento hasta que alguien cree la segunda. Verificación del humano: 0 filas de `conceptos` con `compania_id IS NULL` de alcance compañía tras el paso 2.
Drizzle (`db/schema/flito-bolsas-unicas.ts`): `conceptos` gana `companiaId`, `activa`, `foreignKey({...}).onUpdate('cascade')` y el `uniqueIndex(...).where(sql\`activa AND compania_id IS NOT NULL\`)`; la bolsa gana `uniqueIndex('uq_…_id_compania_activa').on(id, companiaId, activa)`; se elimina `companiaUq` y se declara el índice no único.

### D.3 Reglas de servicio (`flito-bolsas.catalogo.service.ts`, hoy 360 líneas)

- **Crear** (`crearBolsaCompania`, :140): se elimina `existeDe` y `BolsaCompaniaExisteError`. Inserta bolsa y conceptos con `compania_id` y `activa=true` copiados. Antes, `solapesDe(tx, companiaId, conceptos, exceptoBolsaId?)`: `SELECT c.concepto, c.bolsa_id, b.nombre FROM conceptos c JOIN bolsas b … WHERE c.compania_id = $1 AND c.activa AND c.concepto = ANY($2) AND c.bolsa_id <> $3`. Si hay filas → `ConceptoEnOtraBolsaError` 409. Carrera: el 23505 (`esLlaveDuplicada`, `flito-bolsas.libro.ts:128`) se relee fuera de la tx y se traduce al mismo error.
- **Editar** (`editarBolsa`, :179): tras `bloquear(tx, bolsaId)`, `solapesDe(..., exceptoBolsaId = bolsaId)` con los conceptos **nuevos**; conceptos que ya eran de la propia bolsa no cuentan. El INSERT lleva `compania_id`/`activa` copiados de la bolsa bloqueada.
- **Reactivar** (`reactivarBolsa`, :211): el `UPDATE … SET activa = true` dispara el CASCADE a sus conceptos; si otra bolsa activa tomó un concepto mientras esta estuvo inactiva, salta 23505 y se traduce a `ConceptoEnOtraBolsaError` (la tx se deshace, la bolsa sigue inactiva). Pre-chequeo para dar el mensaje sin esperar al error.
- **Inactivar** (:195): el CASCADE actualiza `activa` en conceptos; ya no hace falta código manual para compañía.
- **Mensaje y contrato (409):**
  - código nuevo `concepto_en_otra_bolsa` (`CodigoErrorBolsa`, `packages/shared-types/src/flito-bolsas.ts:345`);
  - `message`: «El concepto SOAT ya lo cubre la bolsa "<nombre>". Quítalo de esta bolsa o inactiva la otra.»; con varios: «Los conceptos SOAT e impuesto ya los cubren otras bolsas de la compañía: SOAT en "<A>", impuesto en "<B>".»;
  - `datos: { solapes: Array<{ concepto: ConceptoCosto; bolsaId: string; bolsaNombre: string }> }`;
  - `bolsaNombre`: `nombre` si lo tiene; si no, «Bolsa de <conceptos legibles>» (p. ej. «Bolsa de derechos e impuestos»). `nombreVisibleBolsa` (`flito-bolsas.descuento.ts:105`) deja de devolver solo el nombre del cliente cuando la compañía tiene más de una bolsa.
  - `bolsa_compania_existe` se **deja** en el enum (compatibilidad con web ya desplegada y con #13407), pero ya nadie lo emite.

Flujo del humano (ver Mermaid): X = derechos+impuestos ✓ · Y = SOAT ✓ · Z = SOAT+impuestos ✗ 409 con `solapes = [soat→Y, impuesto→X]`.

### D.4 Qué cambia en CADA consumidor de `bolsaCompaniaBloqueada`

Cuenta cruzada con `grep`: `deCompania`/`bolsaCompaniaBloqueada`/`exigirBolsaActivaDe`/`estadoBolsaDeCompania`/`asentarSiHayBolsa`. Se **elimina** `bolsaCompaniaBloqueada(tx, companiaId)` y se sustituyen dos funciones nuevas, para que ningún llamador pueda volver a asumir «una sola»:

- `bolsaCompaniaPorConceptoBloqueada(tx, companiaId, concepto)` → `{ bolsa } | { motivo }`: `JOIN conceptos c ON … WHERE c.compania_id=$1 AND c.concepto=$2 AND c.activa` (índice único ⇒ a lo sumo una), luego `FOR UPDATE` de esa bolsa y re-comprobación de `activa` tras el lock (inactivar toma el mismo lock; patrón de `bolsaTransitoPara`, `flito-bolsas.resolver.ts:48-56`). Sin activa: busca una inactiva que cubra el concepto → `inactiva`; si la compañía tiene bolsas pero ninguna cubre el concepto → `concepto_no_cubierto`; sin bolsas → `sin_bolsa`.
- `bolsaCompaniaPorIdBloqueada(tx, companiaId, bolsaId)`: la bolsa por id, con `FOR UPDATE` y verificación de que pertenece a la compañía (404 si no; evita que un `bolsaId` ajeno salte la frontera de `companiaPropia`).

| Consumidor (archivo:línea) | Hoy | Cambio |
|---|---|---|
| `flito-bolsas.resolver.ts:20` `bolsaCompaniaPara` | Una bolsa → mira si marca el concepto | Delega en `bolsaCompaniaPorConceptoBloqueada`. **La firma pública no cambia** (por eso el PR 1 de este Bug la puede usar ya). |
| `flito-bolsas.libro.ts:391` `asentarMovimiento` (recargas, movimientos manuales) | Bolsa única de la compañía | Recibe `bolsaId` obligatorio; usa `…PorIdBloqueada` + `exigirActiva`. |
| `flito-bolsas.libro.ts:408` `asentarSiHayBolsa` (liquidación `registrarSalidasLiquidacion` :470; conciliación `flito-conciliacion.conciliar.service.ts:185`) | Bolsa única; sin bolsa/inactiva → `null` | Exige `datos.concepto` (hoy opcional, `libro.ts:69`; ambos llamadores lo traen: concepto por línea y `CONCEPTO_SOAT`) y resuelve por concepto. La liquidación asienta en serie (:455): se **resuelven primero todas las bolsas de los conceptos y se bloquean ordenadas por `bolsa_id`** para que dos liquidaciones concurrentes de trámites distintos no se crucen (extensión de RN-C9 a N bolsas de compañía). |
| `flito-bolsas.libro.ts:159` `deCompania` y sus usos `flito-bolsas.service.ts:98,124,373,400,493,525` (saldo, movimientos, cierres, extracto, riesgo) | Asumen 1 fila por compañía | `bolsaDe`, `movimientosDe`, `cierresDe`, `extractoDe` pasan a **por `bolsaId`**. Las rutas heredadas `/:companiaId/*` (`flito-bolsas.routes.ts:148-476`) aceptan `bolsaId` opcional (query en GET, campo del form/JSON en POST; uuid opaco, sin PII). Sin `bolsaId`: si la compañía tiene **una** bolsa se usa esa (compatibilidad 1:1 intacta); si tiene **más de una** → 409 `bolsa_ambigua` con `datos.bolsas = [{ bolsaId, bolsaNombre, conceptos }]`. `consolidado`/`riesgo`/`alertas` (`routes.ts:107-123`, `service.ts:564-825`) pasan a **una fila por bolsa**. **[SUPUESTO: no leí `bolsasConRiesgo`, `alertasDeSaldo`, `saldoConsolidado`; si agrupan por `compania_id` hay que agruparlas por bolsa, y `clientes` del consolidado = `count(distinct compania_id)`.]** |
| `flito-bolsas.service.ts:256` `exigirBolsaActivaDe` (recarga) | Bolsa única | Recibe `bolsaId`; usa `…PorIdBloqueada` fuera de la tx de asiento solo para validar. |
| `flito-bolsas.service.ts:438` `cerrarPeriodo` | Bolsa única | Por `bolsaId`. |
| `flito-bolsas.service.ts:249,289` movimientos manuales y corrección | por compañía | Por `bolsaId` (la corrección ya parte de un `movimientoId`: su `bolsa_id` manda). |
| `flito-conciliacion.conciliar.service.ts:414` `saldoCliente` | Saldo de la única bolsa | Saldo de **la bolsa que asentó** (resuelta por concepto SOAT); si no asentó nada, el de la bolsa que cubre SOAT; sin ella, 0. **[SUPUESTO sobre la expectativa del usuario: el «saldo del cliente» tras conciliar SOAT es el de la bolsa SOAT.]** |
| `flito-bolsas.estado-compania.ts:14` `estadoBolsaDeCompania` (contrato (d) con #13407 vía `flito-bolsas-documentos.bolsa-compania.ts:1`) | `.limit(1)` | `existe` = alguna bolsa de compañía; `activa` = **alguna** activa. La forma `{ existe, activa }` no cambia (no rompe #13407). |
| `flito-bolsas.catalogo.service.ts:62,131,140,179,211` | Ver D.3 | — |
| `flito-bolsas.catalogo.service.ts:277-310` `bolsaDetalle`/`buscarBolsas` | Ya devuelven N filas; `nombre` NULL de compañía muestra el cliente | `nombre` opcional visible; si es NULL y la compañía tiene >1 bolsa, la etiqueta es «<cliente> · <conceptos>». `buscar` ya filtra por `companiaAlcance` (:330-334) y lista N. |
| `flito-bolsas.catalogo.routes.ts:232-235` (`/bolsa/:bolsaId/movimientos|recargas|cierres`, guarda `deCompania`) | Rutas por `bolsaId` | **[SUPUESTO: hoy atienden solo tránsito; el nombre `deCompania` de la guarda y los DTO de `api.ts:677-684` (`MovimientoTransitoDto`) lo indican; no leí la guarda]**. No se tocan: las de compañía siguen en `/:companiaId/*` con `bolsaId` opcional. |

### D.5 Frontend (`apps/web`)

`FlitoBolsas.tsx` + `components/flito/BolsaDetalleCompania.tsx` (usa `/flito/bolsas/${companiaId}/extracto|movimientos|cierres`, :241-243), `BolsaAcciones.tsx` (:347 movimientos-manuales, :549 cierres), `BolsasTablero.tsx`, `lib/api.ts:664-684`:

- Crear bolsa: se permite más de una por compañía; campo `nombre` opcional; al recibir 409 `concepto_en_otra_bolsa` se **marca el error en los conceptos solapados** y se nombra la bolsa («SOAT ya lo cubre "<A>"»), nunca el texto crudo del API (AGENTS.md regla 13). Estado persistente = aviso de página, no toast.
- Detalle de compañía: selector de bolsa (pestañas o lista) cuando hay >1; todas las llamadas propagan `bolsaId`; con 1 bolsa el comportamiento actual no cambia.
- Reactivar con solape: el modal muestra el mismo aviso.
- Los 4 estados, accesibilidad y breakpoints siguen siendo bloqueantes (reglas 9, 12, 13). `ux-agent` **slim** para el selector de bolsa (extensión de pantalla) **[no corre aquí; lo despacha el hilo]**.

---

## Diagramas

### Descuento por módulo (todos los embudos)

```mermaid
sequenceDiagram
    participant U as Usuario
    participant E as Embudo (conciliar / pagarEnTx / registrar / revisiones)
    participant T as flito_tramites (lock)
    participant D as descontarPagoDeItem
    participant R as Resolver (compañía, concepto)
    participant L as Libro (asentarEnBolsa)
    U->>E: carga el comprobante de pago (módulo o universal)
    E->>T: bloquearTramite (antes de escribir su fila)
    E->>E: UPDATE a pagado + historial + audit
    E->>D: item {concepto, registroId, tramiteId, valor, ahora}
    D->>D: corte / valor / autogestión (RN-C1..C4)
    D->>L: salida viva del ítem? (llave + chequeo semántico)
    alt ya cobrado (universal u otra vía)
        L-->>D: idempotente, sin movimiento nuevo
    else sin cobro previo
        D->>R: bolsa activa de (compañía, concepto)
        R-->>D: bolsa bloqueada FOR UPDATE o motivo de omisión
        D->>L: salida salida:<concepto>:<tramite|soat>
        D->>L: lado tránsito (consumo:…) tras el de compañía
    end
    D-->>E: DescuentoBolsaDto (saldo negativo = alerta, no bloquea)
```

### Alta con solape (flujo del humano)

```mermaid
sequenceDiagram
    participant UI as UI /flito/bolsas
    participant S as crearBolsaCompania
    participant BD as Postgres
    UI->>S: X {derecho, impuesto}
    S->>BD: INSERT bolsa + conceptos (compania_id, activa)
    BD-->>UI: 201
    UI->>S: Y {soat}
    BD-->>UI: 201
    UI->>S: Z {soat, impuesto}
    S->>BD: solapesDe() -> soat en Y, impuesto en X
    S-->>UI: 409 concepto_en_otra_bolsa + solapes
    Note over S,BD: en carrera, uq_..._conceptos_activo da 23505 y se traduce al mismo 409
```

---

## Contrato de endpoints (delta)

| Endpoint | Cambio |
|---|---|
| `POST /api/flito/bolsas` (crear) | `compania`: acepta `nombre?`; ya no 409 `bolsa_compania_existe`; 409 `concepto_en_otra_bolsa` con `datos.solapes` |
| `PATCH /api/flito/bolsas/bolsa/:bolsaId` (editar conceptos) | mismo 409 |
| `POST /api/flito/bolsas/bolsa/:bolsaId/reactivar` | mismo 409 si solapa |
| `GET /api/flito/bolsas/:companiaId`, `/movimientos`, `/extracto`, `/cierres` | `bolsaId` opcional (query); 409 `bolsa_ambigua` si hay >1 y falta |
| `POST /api/flito/bolsas/:companiaId/{recargas,movimientos-manuales,cierres}` | `bolsaId` opcional en el cuerpo/form; 409 `bolsa_ambigua` si hay >1 y falta |
| `GET /api/flito/bolsas/compania/:companiaId/estado` | sin cambio de forma |
| `POST /api/flito/impuestos/:id/reversar`, `/api/flito/soat/:id/reversar` (rutas del dueño) | nuevo 409 `periodo_cerrado` `{ bolsaId, bolsaNombre, periodo }` |
| `POST /api/flito/impuestos/:id/recibos/reemplazar-pago` (`flito-impuestos.recibo-reemplazo.routes.ts:51`) | nuevo 409 `periodo_cerrado` |
| Cargas por módulo (recibos masivos, por fase, caja, SOAT factura, derechos) | **sin cambio de forma**; el resultado del descuento no se expone en la respuesta del módulo (se registra en log con ids, RN-C10); si el diseño de UX quiere avisar saldo negativo, es otro cambio **[no pedido]** |

El contrato OpenAPI (`contracts/openapi/flito-api.v1.yaml`) se regenera con `npm run contrato:generar` (no se edita a mano).

## Modelo de datos (Drizzle)

Ver D.2. Sin tablas nuevas. `flito_bolsas_unicas_movimientos` **sin cambio** (reutiliza `origen='comprobante'` con `comprobante_id` y `soporte_id` NULL; el CHECK `flito_bolsas_unicas_mov_origen_chk` no se toca). No se agrega un `origen` nuevo: habría que ampliar el CHECK y todas las etiquetas del UI/extracto por una distinción que ya da `comprobante_id IS NULL`.

## Impacto en shared-types

`packages/shared-types/src/flito-bolsas.ts`: `CodigoErrorBolsa` += `CONCEPTO_EN_OTRA_BOLSA`, `BOLSA_AMBIGUA`; `CrearBolsaDto` rama compañía += `nombre?: string`; tipo `SolapeBolsaDto { concepto; bolsaId; bolsaNombre }`; `MotivoOmisionDescuento` (:329-331) **sin cambio** (el chequeo semántico reutiliza `cubierto_por_liquidacion|conciliacion`; el caso «ya cobrado» es idempotente y no se informa). `grep` obligatorio de usos en `apps/web` antes de cerrar (regla 7): `CrearBolsaDto`, `CodigoErrorBolsa`, `BolsaResumenDto`.

---

## Archivos a crear / modificar

**Crear**
- `apps/api/src/db/migrations/0322_flito_bolsas_multibolsa_compania.sql`
- `apps/api/src/modules/flito-bolsas/flito-bolsas.descuento-pago.ts` (gancho, reversa y guardas de ítem)
- `apps/api/src/modules/flito-bolsas/flito-bolsas.resolver-compania.ts` **solo si** `flito-bolsas.libro.ts` (518 líneas) no admite las dos funciones nuevas sin pasar de 800; si cabe, quedan en `libro.ts`
- `apps/api/src/scripts/flito-bolsas-backfill-pagos-modulo.ts`
- `docs/arquitectura/runbook-bug-14815-backfill-pagos-modulo.md`
- tests (ubicación según el vecino de cada módulo **[SUPUESTO: `apps/api/src/__tests__/…`]**): `flito-bolsas.descuento-pago.test.ts`, `flito-bolsas.multibolsa.test.ts`, ampliaciones de los de recibos/SOAT/derechos/reemplazo/backfill

**Modificar (API)**
- `db/schema/flito-bolsas-unicas.ts` (+ barril `db/schema.ts` solo si hay exportes nuevos)
- `modules/flito-bolsas/flito-bolsas.descuento.ts` (exportar helpers, `llaveDescuento(tramiteId)`, `motivoLlaveOcupada`, parametrizar `salidasVivasDe`; **sin crecer de forma neta**)
- `modules/flito-bolsas/flito-bolsas.descuento-transito.ts` (`comprobanteId` nullable + llave por ítem — **[SUPUESTO leer]**)
- `modules/flito-bolsas/flito-bolsas.libro.ts`, `flito-bolsas.resolver.ts`, `flito-bolsas.estado-compania.ts`, `flito-bolsas.catalogo.service.ts`, `flito-bolsas.catalogo.routes.ts` (traducción de errores)
- `modules/flito-bolsas/flito-bolsas.service.ts` (835 líneas, **ya sobre el techo**: solo se puede **reducir**; las funciones por `bolsaId` van al archivo nuevo `flito-bolsas.compania-bolsa.ts` y `service.ts` queda delegando) y `flito-bolsas.routes.ts` (512; `bolsaId` opcional)
- `modules/flito-conciliacion/flito-conciliacion.conciliar.service.ts` (`saldoCliente`)
- Embudos: `flito-impuestos/flito-recibos.service.ts` (980, techo congelado), `flito-soat/flito-soat.service.ts` (2174, techo congelado), `flito-derechos/flito-derechos.service.ts` (847, techo congelado), `flito-revisiones/flito-revisiones.service.ts` (UPDATE :315)
- Reversa: `flito-impuestos/flito-impuestos.service.ts` (`reversarEnTx` :858), `flito-soat/flito-soat.service.ts` (`reversarEnTx` :1670), `flito-impuestos/flito-recibos.reemplazo.ts` (110 líneas), y las rutas `flito-impuestos.recibo-reemplazo.routes.ts` y las de `reversar` de SOAT/impuestos (traducción de `PeriodoCerradoError`)
- `modules/flito-comprobantes/flito-comprobantes.aplicar.ts:332` solo si el orden universal↔dueño obliga (ver A.2)

**Modificar (shared-types / web)**
- `packages/shared-types/src/flito-bolsas.ts`
- `apps/web/src/lib/api.ts` (≈664-684), `pages/FlitoBolsas.tsx`, `components/flito/BolsaDetalleCompania.tsx`, `BolsaAcciones.tsx`, `BolsasTablero.tsx`, y la ficha de ayuda del módulo si existe (`apps/web/src/content/ayuda/`, skill `flit-ayuda-flito`)

---

## Partición en 2 PRs del mismo Bug (decisión 6)

El total supera ~1500 líneas de producto (estimación: PR 1 ≈ 750, PR 2 ≈ 700 backend/esquema + ≈ 450 UI). Se parte, declarado en el cuerpo de ambos:

- **PR 1 — backend, urgente (el Bug de verdad):** Partes A, B y C (gancho por módulo, reversión, backfill). **No depende** del PR 2: `bolsaCompaniaPara(tx, companiaId, concepto)` ya recibe el concepto, así que sigue funcionando hoy con una bolsa y mañana con N.
- **PR 2 — multi-bolsa:** Parte D completa (migración + libro/resolver/catálogo/rutas + UI). Va después: toca la migración y los consumidores de bolsa; ese es el riesgo de esquema que el humano pidió aislar.

Deploy: tras el PR 1 queda corregido WYO847 con el backfill (QA con aprobación humana); el PR 2 puede esperar su sesión de evidencias.

## Notas operativas por agente

**backend-agent (PR 1)**
- Primero leer `flito-bolsas.descuento-transito.ts` y `flito-comprobantes.aplicar.ts` ~345-480 (orden dueño↔descuento); son los dos **[SUPUESTO]** que cambian la implementación.
- Tests (P1, solo archivos del WI): gancho por cada embudo (I1-I6, S1-S3, D1-D2) con corte antes/después; **doble vía** (universal+módulo en ambos órdenes → 1 movimiento); idempotencia con llave previa `salida:comprobante:<id>`; autogestión; sin bolsa/inactiva/concepto no cubierto; saldo negativo no bloquea; reversa y reemplazo con periodo cerrado (409, nada escrito) y abierto (entrada enlazada); derechos sin reversa; backfill dry-run vs apply, idempotente, reanudable.
- Lint: cada archivo de embudo no puede subir su conteo; extraer a archivo nuevo en el mismo PR.
- Logs: solo ids (RN-C10, Ley 1581).

**backend-agent (PR 2)**
- Migración 0322: correr **dos veces** sobre la BD local (P6) y probar con dos bolsas solapadas que el segundo INSERT/reactivar da 23505. Comprobar que `UPDATE saldo` no dispara el cascade (plan/`EXPLAIN` no necesario; basta con el test de rendimiento de un asiento).
- Tests de carrera: dos altas concurrentes con el mismo concepto; reactivar contra una bolsa que tomó el concepto; liquidación concurrente con dos bolsas (sin deadlock: bolsas bloqueadas por `bolsa_id`).

**frontend-agent (PR 2)**: Parte D.5. Tipos desde `@operaciones/shared-types`; datos solo por `lib/api.ts`; 4 estados; E2E del spec de bolsas.

**security-agent**: no aplica al PR 1 salvo que se considere el script (lee cédula/placa? **no**: el reporte lleva solo ids). PR 2: **no aplica** (sin auth/PII/multer/`package*.json`); `bolsaId` ajeno se contiene con `bolsaCompaniaPorIdBloqueada` + `companiaPropia` (declarar, no invocar).
**db-review-agent**: **sí** en PR 2 (migración + `schema/`); ordena M1 una vez al tip.

## Riesgos abiertos y qué falta decidir

1. **Reemplazo con periodo cerrado** (Parte B): revertir+recobrar un PDF de igual valor puede dar 409 sin necesidad. Seguimos la decisión 3; el humano podría luego pedir «si el valor no cambia, no tocar la bolsa».
2. **Fecha del movimiento del backfill:** día real del pago (propuesta) vs «hoy» (#13910). Cambio de una constante.
3. **Derechos «pagado»:** no existe `estado`; se toma el registro como pago. Si el negocio considera que un derecho registrado por Drive/OCR dudoso no es «pagado» hasta revisión, el gancho solo debe disparar donde hoy se escribe `registrar` (ya excluye la revisión: `aRevision` no inserta derecho, `flito-derechos.service.ts:636`).
4. **Tránsito por módulo** (`consumo:`): **[SUPUESTO]** hasta leer `descuento-transito.ts`; riesgo de alcance en el PR 1.
5. **Coordinación con la Épica #14783 (ADR-0052, sin trackear):** su `eliminar/reemplazar soporte` debe invocar `exigirDescuentoDeItemReversible` + `revertirDescuentoDeItem` y **no** debe esperar `soporte_id` en los movimientos de módulo. Se anota en el ADR-0053; el humano decide si ADR-0052 lo recoge.
6. **Trámite muerto / `descartado` (Épica #14707):** un ítem `pagado` de un trámite muerto conserva su cobro; no pedido, se deja como está.
7. Ramas de `reversar` hacia `pagado` (I6, S3) **[SUPUESTO]**: si el producto las prohíbe en la práctica, se quedan como defensa sin tests de UI.
8. Los techos de max-lines de `flito-soat.service.ts`/`flito-recibos.service.ts`/`flito-derechos.service.ts` obligan a extraer código en el mismo PR (A.3).
