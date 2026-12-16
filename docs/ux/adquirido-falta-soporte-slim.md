# UX slim — «Adquirido · falta comprobante» junto a «Valor pagado» (Épica #14596)

- **Modo:** slim (extensión de superficies existentes: cola SOAT, ficha SOAT, Derechos).
- **Base:** ADR-0055 (estado: Propuesto, pendiente de aprobación humana). La marca es derivada en el API; la UI no recalcula la regla.
- **Texto único:** `apps/web/src/components/flito/adquirido.ts` (`ETIQUETA_ADQUIRIDO_SIN_SOPORTE`, `detalleAdquiridoSinSoporte(fecha)`).
- **Mockup:** pendiente de brief (sección final). Ruta prevista: `docs/ux/mockups/adquirido-falta-soporte.html`.

---

## Encargo

Decidir cómo se presenta la marca «Adquirido · falta comprobante» junto a «Valor pagado» en:

1. Tabla de cola SOAT: `apps/web/src/components/flito/soat/TablaColaSoat.tsx` (columna Valor, alineada a la derecha, `whitespace-nowrap`).
2. Ficha SOAT: `apps/web/src/components/flito/soat/DetalleSoat.tsx` (fila «Valor pagado», ~L343).
3. Derechos: `apps/web/src/pages/FlitoDerechos.tsx` (tabla Registrados, ~L571-629) y `apps/web/src/components/drflit/gestion/TarjetaDerecho.tsx`.

Criterios pedidos: (a) posición, (b) tono, (c) móvil <`lg`, (d) detalle en la ficha SOAT, (e) copy desde la constante.

---

## Hallazgos que cambian el encargo (leer antes de la decisión)

1. **Derechos: hoy la marca no tiene dónde pintarse.** La tabla «Registrados» y `TarjetaDerecho` listan **recibos cargados**. Cada fila tiene `flito_derechos_tramite`, y el ADR define el soporte como la existencia de esa fila (ADR §Decisión, punto 3). Por tanto `sinSoporte` es falso en todas las filas que esta vista puede mostrar. El hecho de derechos vive en `flito_derechos_por_verificar`, que esta vista no lista. Además, la pregunta abierta 1 del ADR (qué consulta RUNT confirma la compra de derechos) bloquea el Bloque 2 de derechos. **Decisión: en derechos no se pinta la marca en este slim** (ver (a)-(e) para derechos).
2. **SOAT ya tiene el contrato de datos en tipos.** `soat/tipos.ts` declara `adquiridoEn?` y `sinSoporte?` como opcionales (el API los deriva). No están cableados en `TablaColaSoat.tsx` ni en `DetalleSoat.tsx`: lo cablea `frontend-agent`.
3. **Gate humano.** Para UI, incluido slim, la matriz exige maqueta y «ok» humano antes de `frontend-agent`. La línea `ux:` de este documento queda condicionada a ese «ok».

---

## Decisión

### (a) Posición: línea bajo el valor, dentro de la misma celda (tabla) o fila (ficha)

- **Justificación:** no añade columna ni pastilla nueva. La tabla SOAT volvió a 8 columnas por el desborde a 1280 px que quitó la HU 11905 (comentario de `TablaColaSoat.tsx`, L95-99). La celda Estado ya puede llevar hasta dos pastillas (mismo comentario, L96-99) y la marca no es un estado.
- El monto sigue siendo la lectura principal. La marca lo matiza y no lo sustituye.
- **Descartado: chip en la misma línea del monto.** El monto es `whitespace-nowrap`; sumar ~27 caracteres de chip fuerza el ancho de la columna y, además, un «— + chip» se lee como un monto.
- **Descartado: columna propia** (densidad, ver arriba).
- **Descartado: chip en la celda Estado** (ya apilada; la marca no es un estado, ADR-0055).

### (b) Tono: `tinta` (`<StatusChip tono="tinta">`), sin icono

- **Justificación:** `tinta` es la tinta del kit (`kit-react.css`): `#162744` sobre claro y `#e6f0ff` sobre oscuro. Cálculo a ojo: ≈15:1 sobre blanco. Verificar con `check:contraste` en los dos temas. Tiene el mayor margen sobre el velo de la fila marcada y sobre el tema oscuro.
- **Descartado `ok`:** es el verde de «pagado»; la marca no puede parecer pagada.
- **Descartado `warn`:** naranja de alerta (`#ff4e00`, texto `#bd3a00`); la marca no es una alerta.
- **Descartado `info`:** azul. ADR-0050 exime solo `#557eff`, y el texto de `info` usa `--color-action`, que no he verificado.
- **Descartado `danger`:** rojo de error; no hay error.
- **Descartado `neutro`:** `#5e6a7b` ≈5,5:1 sobre blanco. Cumple, pero pierde margen sobre el velo y en oscuro. Es la alternativa si el PO quiere una marca más discreta.

### (c) Móvil (<`lg`)

- **Cola SOAT:** el `DataTable` pasa a modo tarjeta por debajo de 900 px (comentario de `TablaColaSoat.tsx`). En la tarjeta, la marca va bajo el monto, alineada a la derecha, y envuelve (`flex-wrap`). Solo el monto conserva `whitespace-nowrap`. Sin ancho fijo.
- **Ficha SOAT:** columna única de `Fichas`. Chip y detalle envuelven (`break-words`).
- **Derechos (tabla):** `FlitTable` con scroll horizontal del kit. Sin cambio, porque la marca no se pinta hoy.
- **Derechos (`TarjetaDerecho`):** la tarjeta ya usa `dl` con columna `6rem` y `minmax(0,1fr)`. Si algún día llega la marca, va como `dd` bajo Valor y envuelve.

### (d) Detalle en la ficha SOAT

- **Justificación:** el detalle (fecha de confirmación RUNT + «falta cargar el comprobante») es consulta, no decisión. Va al detalle (principios, «Qué se ve», punto 2).
- En la ficha, bajo «Valor pagado»: el chip `tinta` con `ETIQUETA_ADQUIRIDO_SIN_SOPORTE` y, debajo, en `text-xs`, `detalleAdquiridoSinSoporte(fecha)`.
- `fecha` = el formateador de **día** que ya usa «Trámite creado» (`fechaDia`). No el de hora.
- **Solo se muestra si `sinSoporte === true` y `adquiridoEn` no es nulo.** Si llega `sinSoporte` sin `adquiridoEn`, se pinta solo el chip, sin detalle.
- **Fallback si `Fichas` tipa `valor` solo como string:** no se toca la fila «Valor pagado». Se añade una fila debajo cuya etiqueta es `ETIQUETA_ADQUIRIDO_SIN_SOPORTE` y cuyo valor es `detalleAdquiridoSinSoporte(fecha)`. Así tampoco se duplica texto literal.
- **En la tabla solo va la etiqueta.** El detalle es largo y, sin hover en móvil, no se puede dejar en un `title`.

### (e) Copy: una sola fuente

- Los componentes importan `ETIQUETA_ADQUIRIDO_SIN_SOPORTE` y `detalleAdquiridoSinSoporte`. Ningún literal de la marca en `TablaColaSoat.tsx`, `DetalleSoat.tsx` ni derechos.
- No se cambia el copy. No se añade «Valor pagado» dentro de la marca.
- Encabezado de la tabla: se mantiene «Valor». No se renombra a «Valor pagado» (cambiaría el ancho de la columna). Ver pregunta 4.

### Derechos: decisión para este slim

- **Hoy: sin marca.** Ni en la tabla Registrados ni en `TarjetaDerecho`. Motivo: ver hallazgo 1. Pintarla sería un fallo de oficio: una marca que nunca se cumple en la vista.
- **Regla para cuando llegue el dato (Bloque 2, con la pregunta 1 del ADR resuelta):** mismo patrón que SOAT. Chip `tinta` bajo Valor. En una fila sin recibo el valor es «—», así que la marca explica el «—». Sin columna nueva. El encabezado «Valor» se mantiene.
- Si el dato llega en una vista distinta (lista de «por verificar»), esa vista es una pantalla nueva y tendrá su propio `ux full`. No se resuelve en este slim.

---

## Wireframes

### Cola SOAT (escritorio ≥ `lg`), con una fila marcada

```
 Vehículo          Estado            Gestiona         Solicitado   Pagado        Valor
 ─────────────────────────────────────────────────────────────────────────────────────────
 ZZZ000            [Solicitado]      Proveedor Demo   20/11/2026   —                 —     [Ver ›]
 Renault Logan
 ─────────────────────────────────────────────────────────────────────────────────────────
 YYY111            [Pagado]          Proveedor Demo   01/11/2026   05/11/2026   $ 420.000  [Ver ›]
 Chevrolet Spark
 ─────────────────────────────────────────────────────────────────────────────────────────
 XXX222            [Aprobado]        Proveedor Demo   25/11/2026   —                 —     [Ver ›]
 Mazda 3                                                          [Adquirido · falta comprobante]
```

- La marca solo aparece en XXX222 (`sinSoporte=true`). La fila YYY111 es pagada: no la lleva, como exige el ADR.
- La columna Estado no cambia. No aparece pastilla nueva.

### Ficha SOAT (sección de datos, ~L329-347)

```
 SOAT · ZZZ000                                                             [Cerrar]
 Renault Logan · 2020
 ─────────────────────────────────────────────────────────────────────────────────
 Compañía           Aseguradora Demo
 Organismo          —
 Trámite creado     20/11/2026
 Trámite aprobado   Sin aprobar
 Gestiona           Proveedor Demo
 Enviado            20/11/2026
 Valor pagado       —
                    [Adquirido · falta comprobante]
                    Confirmado en el RUNT el 01/12/2026; falta cargar el comprobante
 Vigencia           (texto de vigencia existente)
 Último dato del RUNT   01/12/2026 08:10
```

- «Confirmado en el RUNT el…» (`adquiridoEn`) y «Último dato del RUNT» (`verificadaEn`) son fechas distintas. Cada una lleva su etiqueta. Ver nota QA 9.

### Derechos, tabla Registrados (hoy, sin marca)

```
 Trámite · Vehículo · Creado/Aprobado · Empresa · Organismo · Concepto del recibo · Valor · Fecha de pago · Origen · Soporte · Documentos
 (sin columna nueva; ninguna fila de esta vista trae sinSoporte=true)
```

---

## Estados (4) — lo tocado

### Cola SOAT y ficha SOAT

Sin cambio en cargando, error y vacío: se conservan los de hoy. Solo cambia el estado **lleno**: la marca aparece en las filas o fichas con `sinSoporte === true`. Sin `sinSoporte` (o `false`, o campo ausente en un bundle anterior al API) no se pinta nada.

### Derechos: vista completa (cuatro estados)

| Estado | Qué se ve | Copy (sin pronombre; no mezcla usted y tú) | Siguiente paso |
|---|---|---|---|
| **Cargando** | Esqueleto con las columnas actuales (encabezados de `ENCABEZADOS_COMUNES` + Empresa, Organismo, Concepto del recibo, Valor, Fecha de pago, Origen, Soporte, Documentos) y 3 filas de esqueleto. Usar `PageContentSkeleton` si el kit lo cubre; si no, el estado de carga de `EstadoVista`. | — | — |
| **Error** | Aviso en página (`EstadoVista`), no toast. Sin tabla vacía. | «No se pudieron cargar los derechos.» | Botón **Reintentar** (secundario, `flitBtnSecondary`). |
| **Vacío, sin filtros** | Aviso en página, en lugar de la tabla. | «Todavía no hay derechos registrados. Los derechos aparecen cuando se carga su recibo, con el trámite aprobado.» | Ninguno: el texto explica la condición. Sin botón primario. |
| **Vacío, con filtros** | Aviso en página. El filtro sigue visible. | «No hay derechos que coincidan con los filtros. Quitar un filtro amplía la lista.» | El texto dice qué hacer. |
| **Lleno** | Tabla actual con paginación. Ninguna fila lleva la marca (ver «Decisión»). | — | — |

- Cambio de copy en el vacío sin filtros: el texto actual («Todavía no hay derechos de tránsito registrados.») no dice el siguiente paso. El nuevo sí. Confirmar con el PO (pregunta 3).
- Verificar que `EstadoVista` acepte los estados de carga y error. Si no, usar `PageContentSkeleton` para la carga y el aviso de página para el error.

---

## Responsive (<`lg`) y feedback

- **Cola SOAT:** en modo tarjeta (<900 px), la marca va bajo el monto y envuelve. No hay desborde horizontal.
- **Ficha SOAT:** columna única; chip y detalle envuelven.
- **Derechos:** la tabla mantiene su scroll horizontal del kit. No cambia.
- **Feedback de interacción:** la marca **no es control**. No lleva hover, cursor ni foco: no tiene acción. Esto es correcto, y no es un control plano. Los controles existentes («Ver ›», «Ver PDF», «Ver todos», Reintentar) conservan su feedback del kit.
- **No se añade CTA** («Cargar comprobante» desde la marca). Sería una segunda primaria en la fila. Si el PO lo quiere, es otra decisión.
- **Notificaciones:** la marca es estado, no resultado de una acción. No dispara toast ni aviso. Los avisos de error y vacío de derechos son en página (`EstadoVista`), no toast.

---

## Accesibilidad

- El texto va en el DOM (no solo el color). El tono es un refuerzo, no el único significado.
- Contraste: `tinta` ≥ 4,5:1 en claro y oscuro. Verificar con `check:contraste`.
- En la tabla, el lector anuncia la marca al recorrer la celda Valor. No hace falta `aria-label` extra.
- Sin `title` ni tooltip con el detalle (no accesible en móvil ni por teclado).
- El nombre accesible de las acciones («Ver», «Seleccionar …») no cambia.

---

## Permiso y canal

- **Cola y ficha SOAT:** sin permiso nuevo. La marca vive en la columna Valor, que **ya no se pinta al Cliente** (`!esCliente`). Por tanto el Cliente no ve la marca en este slim (pregunta 1).
- **Derechos:** slug de Derechos existente, sin cambio.
- Sin jerga nueva en el canal Cliente.

---

## Notas para QA (≤10)

1. La marca aparece solo con `sinSoporte === true`. Con `false`, ausente o campo ausente (bundle antiguo), no se pinta nada.
2. Regresión: una fila con `estado` pagado o descartado **nunca** lleva la marca. Si la lleva, es un bug del API; la UI no recalcula la regla.
3. Tabla SOAT: la marca va bajo el monto, alineada a la derecha. El monto conserva `whitespace-nowrap`.
4. Cliente: sin columna Valor, no hay marca (comportamiento de este slim).
5. Ficha SOAT: etiqueta y detalle con el texto exacto de `adquirido.ts`. La fecha es de día.
6. Columna Estado sin cambio: no aparece ninguna pastilla nueva.
7. Móvil 375 px: en modo tarjeta, la marca envuelve; no hay desborde horizontal.
8. Tema oscuro: el chip `tinta` se lee en los dos temas. Pasa `check:contraste`. Ningún HEX en componentes.
9. Ficha: «Confirmado en el RUNT el…» (`adquiridoEn`) y «Último dato del RUNT» (`verificadaEn`) son fechas distintas. Cada una lleva su etiqueta; no se confunden.
10. Derechos: sin marca hoy. QA no debe esperar la marca en «Registrados» ni en `TarjetaDerecho`. Sí debe verificar el copy nuevo de vacío (con y sin filtros) y el de error.

---

## Oficio

| Pregunta | Respuesta |
|---|---|
| ¿Qué vino a hacer quien abre esto? | En la cola SOAT, decidir qué fila abrir. En la ficha, ver el estado y el valor del SOAT. En derechos, consultar registros. |
| ¿Qué se ve primero? ¿Qué se calla y dónde vive? | Primero: la placa y el estado (sin cambio). La marca va bajo el monto. El detalle RUNT va a la ficha. |
| ¿Cuál es la única primaria? | Sin cambio: «Ver ›» en la cola; las acciones de la ficha no cambian. La marca no añade CTA. |
| ¿El vacío y el error dicen el siguiente paso? | Sí para derechos (copy propuesto). SOAT: sin cambio en su vacío y error. |
| ¿Hay efectos o un patrón nuevo injustificado? | No. Chip del kit (`StatusChip`, tono `tinta`). Sin animación ni hover en la marca. |
| ¿Qué pasa en móvil (<`lg`)? | Escrito en «Responsive». |
| ¿Todo control interactivo tiene feedback? | Sí. La marca no es control. Los controles existentes no cambian. |
| ¿Cómo se entera el usuario del resultado? | No hay resultado de acción. La marca es estado; sin toast. |

---

## Decisiones y descartes

- **Línea bajo el valor** (no columna, no Estado, no misma línea que el monto): ver (a).
- **Tono `tinta`** (no `ok`, `warn`, `info`, `danger`; `neutro` como alternativa): ver (b).
- **Detalle solo en la ficha:** ver (d).
- **Derechos sin marca hoy:** ver hallazgo 1 y «Derechos».
- **Sin CTA:** la marca no lleva acción. Sería una segunda primaria.
- **Sin renombrar «Valor» a «Valor pagado» en la tabla:** cambiaría el ancho de la columna. Pregunta 4.

---

## Preguntas abiertas (decisión de PO)

1. **¿El Cliente debe ver «falta soporte»?** Hoy no ve la columna Valor. La marca dice «falta cargar el comprobante», que es una acción de FLITO. Recomendado: no mostrar en Cliente en este slim.
2. **Derechos, cuándo y dónde.** Depende del Bloque 2 y de la pregunta 1 del ADR (qué consulta RUNT confirma la compra de derechos). Requiere un `ux full` si la marca vive en una lista nueva.
3. **Copy del vacío de derechos** (propuesto arriba). Confirmar, o dejar el actual.
4. **Encabezado «Valor» vs «Valor pagado»** en la tabla SOAT. Recomendado: mantener «Valor».
5. **Tono `tinta` vs `neutro`.** Recomendado: `tinta` por margen de contraste.

---

## Brief de mockup

- **Pantallas a maquetar (HTML estático con el kit real, sin JS de negocio ni red):**
  1. Cola SOAT con 3 filas (una con marca), vista escritorio 1366×768 y móvil 375×812 en modo tarjeta.
  2. Ficha SOAT con la fila «Valor pagado» con marca.
  3. Derechos: los cinco estados (cargando, error con Reintentar, vacío sin filtros, vacío con filtros, lleno).
- **Componentes del kit por nombre:** `DataTable`, `Paginacion`, `StatusChip tono="tinta"`, `Fichas`, `FlitTable` / `FlitTh` / `FlitTr`, `EstadoVista`, `PageContentSkeleton`, botón secundario (`flitBtnSecondary`) para Reintentar. Tokens `--flit-*` o los del kit; nunca HEX sueltos.
- **Datos ficticios (sin PII real):** placas `ZZZ000`, `YYY111`, `XXX222`; vehículos «Renault Logan», «Chevrolet Spark», «Mazda 3»; compañía «Aseguradora Demo»; proveedor «Proveedor Demo»; fecha de confirmación `01/12/2026`; valor `$ 420.000`. Ningún nombre, cédula, teléfono ni placa real.
- **Estados a mostrar:** cola (lleno con marca); ficha (lleno con marca); derechos (cuatro estados más el de cargando).
- **Copy exacto:**
  - Marca: `Adquirido · falta comprobante` (`ETIQUETA_ADQUIRIDO_SIN_SOPORTE`).
  - Detalle: `Confirmado en el RUNT el 01/12/2026; falta cargar el comprobante`.
  - Derechos vacío sin filtros: «Todavía no hay derechos registrados. Los derechos aparecen cuando se carga su recibo, con el trámite aprobado.»
  - Derechos vacío con filtros: «No hay derechos que coincidan con los filtros. Quitar un filtro amplía la lista.»
  - Derechos error: «No se pudieron cargar los derechos.» + Reintentar.
- **Qué NO mostrar:** el detalle en la tabla; columna nueva; pastilla nueva en Estado; marca en derechos; marca al Cliente; CTA en la marca; verde ni naranja.
- **Ruta de la maqueta:** `docs/ux/mockups/adquirido-falta-soporte.html` (pendiente). Capturas: `docs/ux/mockups/adquirido-falta-soporte-<estado>.png` (1366×768 y 375×812). Trazabilidad: se referencia desde el PR y la Épica.
- **Gate:** la maqueta la materializa el hilo con Playwright MCP. Sin «ok» humano, `frontend-agent` no arranca.

---

## Línea para frontend-agent

`ux: slim — marca «Adquirido · falta comprobante» como chip tinta bajo el Valor (tabla SOAT: solo etiqueta, sin columna ni pastilla nueva en Estado; ficha: etiqueta + detalle con fecha de día); derechos sin marca hasta Bloque 2 con dato; móvil envuelve; copy solo desde adquirido.ts; frontend-agent tras «ok» humano al mockup`
