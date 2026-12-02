# UX slim — Reemplazar o eliminar un soporte y conservar el anterior (Épica #14783)

> **Maqueta aprobada por David (1-dic-2026):** `docs/ux/mockups/flito-tramites-reemplazar-eliminar-soporte-14783.html`
> (20 vistas, `?vista=v1…v20`) y capturas `docs/ux/mockups/flito-soportes-cambio-14783-*.png`.
>
> Modo **slim**: extiende `VisorSoportes` (modal `full` ya existente) y el diálogo de reversa existente de
> `DetalleSoat` / `DetalleImpuesto`. Sin página ni `PageSlug` nuevos.
> Base aprobada: demo HTML del PO (franja · tarjeta «1 · Documentos vigentes» · tarjeta «2 · Evidencia
> del documento anterior» · aviso «¿Seguro que quieres hacer este cambio?»). Si esta spec y la demo
> no coinciden en un detalle visual, **manda la demo**; en estados, copy de error y a11y, manda esta spec.
>
> **Delta 1-dic-2026** (decisiones del humano): «Quitar» → «Eliminar» en todo; tres entradas con acciones
> (trámite, SOAT, impuesto); eliminar un comprobante que respalda un estado devuelve el registro a
> «Solicitado» con «Motivo (opcional)»; la reversa retira el comprobante y su motivo pasa a opcional; el PDF
> de SOAT con contraseña pide la clave en el panel; copys de `en_revision` y `tipo_no_admitido`.
> **Alineación con arquitectura (1-dic-2026):** el panel de reemplazo **no** ofrece «usar el nombre del archivo
> como contraseña» (el nombre acabaría en la evidencia y el historial); copys de `soat_otro_abierto`,
> `derecho_registrado` (409) y `motivoNoVivo = sin_tramites`; el 503 cubre también el PDF protegido.
>
> **Delta 2 — segunda ronda (1-dic-2026, David; manda sobre lo anterior):** Eliminar es flexible y el panel
> **siempre** dice el efecto antes del botón (`efectoEliminar` + `advertenciasEliminar`). `ya_enviado_a_flit`
> **deja de ser** motivo de «no se elimina»: pasa a advertencia irreversible con casilla obligatoria
> (`confirmarIrreversible: true`), también en la reversa; nuevos 409 `confirmacion_requerida` y `envio_en_curso`.
> `derecho_registrado` solo bloquea Eliminar cuando es el **único** comprobante del derecho registrado; con otro
> vigente, Eliminar se permite con la advertencia `queda_otro_vigente` (informativa, sin casilla; `efectoEliminar = null`).
> El soporte que llegó de otro trámite lleva la marca «Llegó del trámite FL-…» (`heredadoDe`). Sin cambio de UI:
> «En revisión», SOAT sin trámites y hermanos de otra compañía.
>
> Mockup: `docs/ux/mockups/flito-tramites-reemplazar-eliminar-soporte-14783.html` (lo genera el hilo a partir del brief del final).

Tratamiento: **tú** en todo el visor y en el delta de reversa (calca del copy aprobado: «Vas a eliminar…», «Indica el archivo nuevo.»).
Glosario: «soporte» = documento relacionado al trámite, al SOAT o al impuesto; «evidencia» = documento que dejó de ser soporte y se conserva.
«FLIT», en este documento, es la **plataforma externa** a la que se envía el comprobante, no el nombre de esta app (que es FLITO).
Nombres de motivo y de código: los de `architecture-agent` (`docs/diseno/epica-14783-reemplazar-eliminar-soportes.md`); la UI decide **por código**, nunca por el texto del API; la variante del aviso de eliminar **por `efectoEliminar`** y sus añadidos **por `advertenciasEliminar`**, nunca deduciendo reglas de negocio en el front.

---

## Superficie tocada

| Qué | Cambio |
|---|---|
| `components/flit/VisorSoportes.tsx` | Gana, **solo cuando se abre en modo gestión** (prop explícita `gestion={{ contexto, id }}`, `contexto` = `tramite` \| `soat` \| `impuesto`): franja, barra de acciones del documento activo, panel de confirmación en línea (con efecto, advertencias, casilla irreversible, motivo opcional y, en SOAT, contraseña), marca de soporte heredado y tarjeta de evidencia. Sin esa prop se comporta exactamente como hoy. |
| Entrada 1 · trámite | `pages/FlitoTramites.tsx` (botón de la fila en Gestión de trámites) y `tramites/detalle/SeccionSoportes.tsx` (el **visor** que abre la pestaña Soportes; la pestaña en sí sigue de consulta). `contexto: 'tramite'`. |
| Entrada 2 · SOAT | `flito/soat/DetalleSoat.tsx`, botón «Ver soporte» → visor con `contexto: 'soat'`. |
| Entrada 3 · impuesto | `flito/DetalleImpuesto.tsx`, botón «Ver soporte» → visor con `contexto: 'impuesto'`. |
| Reversa (existente) | `DetalleSoat` y `DetalleImpuesto`, sección «Corregir el caso» → «Reversar»: delta de copy, de validación y el bloque irreversible de FLIT (ver «Delta de la reversa»). No se rediseña. |
| Llamadores que **no** cambian | `FinanzasReporteCostos`, `FlitoDerechos`, `DetalleComprobante`: siguen solo de consulta, sin prop `gestion`. |
| Canal con enlace (Cliente, proveedor) | Si `DetalleSoat` se abre en canal Cliente o proveedor, el visor **no** recibe `gestion`: queda idéntico a hoy (las rutas de gestión excluyen a los usuarios con enlace). |

Quien abre el visor viene a **comprobar qué documentos tiene el trámite, el SOAT o el impuesto** y, si es Operaciones (rol `admin`) y uno está mal o sobra (el caso más común: dos comprobantes del mismo vehículo, por un anulado o un VIN/placa repetido), **corregirlo sin perder el anterior y sabiendo antes qué pasa**. La consulta sigue siendo lo primero; la corrección es una acción sobre el documento que estás mirando, no una columna más en la lista.

---

## Delta de claridad (qué se ve / qué se calla)

**Siempre visible (tarjeta 1):** la lista de vigentes (como hoy) + la vista del documento activo. Encima de la vista, una sola línea: tipo y nombre del documento activo y, a la derecha, sus acciones (o el motivo de que no las tenga).

**Lo que se añade y dónde:**

| Elemento | Dónde | Por qué ahí |
|---|---|---|
| Franja | Primera línea del modal. Trámite: `StatusChip` del estado + `FL-…` · placa. SOAT / impuesto: «SOAT · placa» o «Impuesto · placa» + el conteo de trámites (ver «Franja SOAT e impuesto») | Dice de un vistazo si se puede corregir. Si nada está en curso, la franja **es** el aviso. |
| «Reemplazar» · «Eliminar» | Barra sobre la vista, **solo del documento activo** | No se repiten botones en cada ítem: la lista sigue siendo de consulta y no se densifica. |
| Motivo de «solo consulta» o de «no se elimina» | En el lugar del botón que falta, texto `text-xs` en tinta terciaria, sin ícono ni chip | Explica sin ruido. No se marca en la lista. |
| Panel de confirmación | Sustituye a la barra de acciones (entre la cabecera de la vista y el PDF) | Dentro del visor, sin modal sobre modal; el PDF sigue visible debajo. |
| **Efecto de eliminar (siempre)** | Dentro del panel de eliminar, en el texto de la acción, **en todas las variantes** | D1: nadie confirma sin saber qué pasa. El efecto se dice donde se decide, no antes. |
| «Queda vigente: «…»» | En el mismo texto de la acción, **solo** si `advertenciasEliminar` incluye `queda_otro_vigente` | Es el efecto de ese caso: nada más cambia. Informativo, sin casilla. |
| Bloque «ya se envió a FLIT» + casilla | Dentro del panel de eliminar (y de la reversa), justo bajo el texto de la acción, **solo** si `advertenciasEliminar` incluye `ya_enviado_a_flit` (reversa: si el comprobante vigente ya se envió) | Es lo único que no tiene vuelta atrás: se lee y se acepta antes del botón. No aparece en la barra ni en la lista. |
| «Motivo (opcional)» | Dentro del panel de eliminar, **solo** en las variantes con efecto sobre el registro (`efectoEliminar` no `null`) | El motivo acompaña al cambio de estado (va al historial del registro, como el de la reversa). Si nada cambia de estado, no se pide. |
| «El nuevo comprobante se enviará a FLIT.» (P-29) | Dentro del panel de reemplazar, una línea `text-sm` en tinta primaria bajo el texto de la acción, **solo** si `avisoReemplazo = 'se_reenvia_a_flit'` (pago o recibo de caja ya enviado) | Informativa: sin casilla ni bloque; no cambia la primaria. Con `ya_cargado_gestor` el servidor no la manda. |
| Contraseña del PDF (SOAT) | Dentro del panel de reemplazar, bajo el archivo elegido, **solo** tras `archivo_protegido` | Aparece cuando hace falta, nunca de entrada. |
| ~~«Compartido con FL-…»~~ | **Sustituida (ronda 2):** el contrato retiró `compartidoCon`; el impuesto que viene de un hermano lleva la misma marca «Llegó del trámite FL-…» (`heredadoDe`), que cubre impuesto y SOAT | Una sola manera de decir «este comprobante vino de otro trámite». |
| **«Llegó del trámite FL-…»** | Lista: una línea `text-xs` secundaria en el ítem, tras la fecha. Documento activo: la misma marca + una frase que explica por qué, con el número enlazable | Solo si el soporte trae `heredadoDe`. En la lista basta la marca (orienta sin saturar); el porqué vive en el activo, donde se mira. |
| Tarjeta 2 · Evidencia | Debajo de la tarjeta 1, con el scroll del modal | Es consulta; está a un scroll. |

**Ítems de la lista para impuesto:** el rótulo pasa de «Impuesto» a **«Impuesto · Liquidación» / «Impuesto · Pago» / «Impuesto · Recibo de caja»** (dato `tipo` del soporte). Sin esto no se sabe cuál de los tres vas a cambiar. Los demás ítems no cambian.

**Lo que se calla:** ids internos, rutas de almacenamiento, resultado del OCR (placa leída, confianza), el detalle técnico del rechazo, la contraseña del PDF (nunca se repite ni se muestra), el estado interno del envío a FLIT (solo se dice «ya se envió» o «se está enviando»). La auditoría técnica no tiene UI nueva. El motivo opcional no se pinta en la tabla de evidencia (vive en el historial del registro). En la barra y en la lista **no** se anuncia que un comprobante ya se envió a FLIT: se dice en el panel, cuando vas a eliminarlo.

### Franja SOAT e impuesto (contextos `soat` e `impuesto`)

Un SOAT puede estar en varios trámites; basta con que **uno** esté en curso para poder cambiar sus soportes. Un impuesto cuenta su trámite **y sus trámites hermanos** (misma placa, mismo propietario, mismo organismo, misma compañía, mismo año); basta uno en curso. Desde el impuesto y desde cualquier trámite hermano se ven **los mismos soportes y la misma evidencia** del impuesto. Los hermanos de otra compañía no muestran documentos (sin cambio de UI).

Formato: «**SOAT · ZZZ999**» (o «**Impuesto · ZZZ999**») en tinta primaria, seguido, en tinta secundaria, del conteo. Sin `StatusChip`: el estado del SOAT o del impuesto ya está en el detalle que abriste; lo que la franja responde es «¿se puede corregir?».

| Situación (`tramitesTotal` = N, `tramitesEnCurso` = X, `motivoNoVivo`) | Copy | Rol |
|---|---|---|
| N = 1, X = 1 | «Usado en 1 trámite, en curso.» | texto (franja) |
| N > 1, X ≥ 1 | «Usado en {N} trámites; {X} en curso.» | texto (franja) |
| N = 1, X = 0 | «Su trámite está cerrado: sus soportes solo se consultan.» | aviso `role="status"` |
| N > 1, X = 0 | «Todos sus trámites están cerrados: sus soportes solo se consultan.» | aviso `role="status"` |
| `motivoNoVivo = 'sin_tramites'` (SOAT aún sin trámite) | «Este SOAT todavía no está en ningún trámite: sus soportes solo se consultan.» | aviso `role="status"` |
| `motivoNoVivo = 'descartado'` | «Este {SOAT \| impuesto} está descartado: sus soportes solo se consultan.» | aviso `role="status"` |

`sin_tramites` y `descartado` mandan sobre el conteo (la UI elige el copy por `motivoNoVivo` primero). Con aviso, ningún documento muestra botones ni motivos; la evidencia sigue visible (igual que el trámite cerrado).

**Trámite cerrado** (contexto `tramite`: aprobado, anulado, abortado, rechazado o revocado): la franja se convierte en aviso de página (`role="status"`, no toast), sin botones en ningún documento:
> «Este trámite está {estado en minúscula}: sus soportes ya no se cambian, solo se consultan.»

Excepción ya decidida por arquitectura y que la UI solo refleja: en un trámite cerrado, los soportes del **impuesto** compartido con un hermano en curso tampoco se cambian desde ese trámite; sí desde el detalle del impuesto o desde el hermano vivo. El aviso no cambia.

### Motivos de «solo consulta» (sin «Reemplazar» ni «Eliminar»; copy exacto)

| `motivoNoCambiable` | Texto en el lugar de los botones |
|---|---|
| `siigo` | «La factura electrónica la emite Siigo; aquí solo se consulta.» |
| `conciliacion` | «Este comprobante ya está aplicado en una conciliación; aquí solo se consulta.» |
| `logistica` | «Los documentos de logística aquí solo se consultan.» |
| `en_revision` | «Este documento tiene una revisión de lectura pendiente: se podrá cambiar cuando se resuelva.» |
| `tipo_no_admitido` | «Este tipo de documento aquí solo se consulta.» |

`tipo_no_admitido` es un cajón (factura de venta y otros); el copy no nombra el origen porque la UI no sabe cuál es. La alternativa «Este documento lo aporta el cliente; aquí solo se consulta.» se descarta porque sería falsa para los tipos que no vienen del cliente.

`siigo`, `conciliacion` y `logistica` dependen del **origen** del documento, no de una política de eliminación, y la segunda ronda no los nombra: **sin cambio** mientras el contrato los conserve (ver HANDOFF). El SOAT sin trámites (`motivoNoVivo = 'sin_tramites'`) se dice en la franja, no aquí.

### Motivo de «no se elimina» (solo «Reemplazar»; copy exacto)

El botón «Reemplazar» se queda; en el lugar de «Eliminar», el texto terciario:

| `motivoNoEliminable` | Cuándo | Texto |
|---|---|---|
| `derecho_registrado` | Es el **único** comprobante vigente de un derecho de tránsito ya registrado | «Es el único comprobante del derecho ya registrado: solo puedes reemplazarlo.» |

`ya_enviado_a_flit` **ya no es** motivo de «no se elimina»: un comprobante enviado a FLIT muestra «Reemplazar» y «Eliminar» como cualquier otro, y la advertencia va en el panel (ver «Bloque irreversible de FLIT»). Un derecho registrado con **otro** comprobante vigente también muestra los dos botones; su panel dice «Queda vigente: …».

Quien **no** tiene la función de cambiar soportes no ve botones **ni** motivos: el visor es para él idéntico al de hoy + franja + evidencia + marca de heredado. No se le habla de permisos que nunca tuvo.

### Soporte heredado de otro trámite (`heredadoDe`)

Cuando un trámite nuevo se crea con la misma información que uno vivo o completado, el comprobante vigente pasa al nuevo. En el visor del trámite nuevo (contexto `tramite`; en `soat` / `impuesto` solo si el API la manda):

| Dónde | Copy | Forma |
|---|---|---|
| Ítem de la lista | «Llegó del trámite {idFlit}» | Línea `text-xs`, `--color-text-secondary`, debajo de la fecha. Sin chip ni ícono. No es enlace (la fila ya es un botón: nada de controles anidados). |
| Documento activo (bajo su nombre) | «Llegó del trámite **{idFlit}**. Este trámite se creó con los mismos datos y el comprobante vigente pasó aquí.» | `text-xs` secundaria; «{idFlit}» es **enlace** al detalle del trámite de origen (ruta con `tramiteId` opaco) **solo** si el usuario tiene la página de Gestión de trámites (`hasPage` del slug existente); sin ella, texto plano. Enlace con tinta `--flit-blue-text`, subrayado en hover y `flit-focus`. |

El enlace navega en la misma pestaña (el visor se cierra; «Atrás» vuelve). Mientras el panel de confirmación está abierto, el enlace queda deshabilitado como el resto de la lista. La marca no cambia acciones ni motivos: un heredado se reemplaza o se elimina igual que cualquier otro.

**Densidad:** la lista gana, como mucho, una línea corta en los heredados y el sufijo de tipo en impuesto. Lo nuevo vive en la barra del documento activo, en el panel (que aparece a pedido) y en una tarjeta aparte. **Aliviada respecto de** la alternativa descartada (botones por fila) y **sin cambio** respecto de la primera ronda: la advertencia de FLIT reemplaza al motivo terciario de la barra, no se suma.

### Una primaria

- **Vista de lista (consulta):** no hay botón con peso de primaria, a propósito: la visita es mirar. «Reemplazar» y «Eliminar» son **secundarios** (`flitBtnSecondary`); «Eliminar» con tinta neutra (como `BotonEliminarAdicional`: no se alarma en una lista de consulta).
- **Panel abierto:** la única primaria es **«Sí, confirmar el cambio»**. Reemplazar: `GradientButton` primario. Eliminar (todas sus variantes): estilo de peligro de `ConfirmarEliminarAdicional` (`PELIGRO`: borde y tinta `--kit-rojo-texto`). «Cancelar» es secundario. El PDF con contraseña **no** añade un segundo botón: reintenta la misma primaria. La casilla de FLIT **no** es otra acción: habilita la misma primaria (deshabilitada hasta marcarla).

---

## Wireframes

### Desktop (≥ `lg`) — trámite, lleno, con función, en curso

```
┌ Documentos de FL-DEMO-0042 ───────────────────────────────────────────────────── ✕ ┐
│ [En curso]  FL-DEMO-0042 · ZZZ999                                       ← franja   │
│                                                                                    │
│ ┌ 1 · Documentos vigentes ───────────────────────────────────────────────────────┐ │
│ │ 5 documento(s)   Actualizar │ Impuesto · Pago — pago_impuesto_2026.pdf          │ │
│ │ ┌──────────────────────────┐│                          [Reemplazar] [Eliminar]  │ │
│ │ │ SOAT                     ││ ┌───────────────────────────────────────────────┐ │ │
│ │ │ soat_poliza.pdf          ││ │                                               │ │ │
│ │ │ 12 nov 26                ││ │                VisorPdf                       │ │ │
│ │ ├──────────────────────────┤│ │      (documento activo, alto completo)        │ │ │
│ │ │ Impuesto · Pago      ◀ac.││ │                                               │ │ │
│ │ │ pago_impuesto_2026.pdf   ││ │                                               │ │ │
│ │ ├──────────────────────────┤│ └───────────────────────────────────────────────┘ │ │
│ │ │ Factura electrónica  …   ││                                                   │ │
│ │ └──────────────────────────┘│                                                   │ │
│ └────────────────────────────────────────────────────────────────────────────────┘ │
│ ┌ 2 · Evidencia del documento anterior ──────────────────────────────────────────┐ │
│ │ Acción        Documento anterior        Quedó vigente      Quién     Cuándo     │ │
│ │ [Reemplazado] Impuesto · Pago           pago_imp…2026.pdf  Op. Demo  28 nov 26  │ │
│ │               pago_impuesto_v1.pdf                                   10:42 [Ver anterior]
│ │ [Eliminado]   Impuesto · Liquidación    Ninguno            Op. Demo  27 nov 26  │ │
│ │               liquidacion_duplicada.pdf                              16:05 [Ver anterior]
│ └────────────────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────┘
```

Documento activo sin acciones (p. ej. Factura electrónica): a la derecha de la barra, en `text-xs` terciario, el motivo de su `motivoNoCambiable` en lugar de los botones. Un comprobante ya enviado a FLIT se ve **igual** que este (los dos botones): la diferencia aparece al abrir «Eliminar».

### Desktop — soporte heredado (`heredadoDe`)

```
│ │ ┌──────────────────────────┐│ SOAT — soat_poliza.pdf                            │ │
│ │ │ SOAT                ◀ac. ││ Llegó del trámite FL-DEMO-0037. Este trámite se creó     │ │
│ │ │ soat_poliza.pdf          ││ con los mismos datos y el comprobante vigente     │ │
│ │ │ 12 nov 26                ││ pasó aquí.  (text-xs; «FL-DEMO-0037» = enlace si hay      │ │
│ │ │ Llegó del trámite FL-DEMO-0037  ││ permiso)                 [Reemplazar] [Eliminar]  │ │
│ │ ├──────────────────────────┤│ ┌ VisorPdf ─────────────────────────────────────┐ │ │
│ │ │ Derecho de tránsito      ││ │                                               │ │ │
│ │ │ derecho_2026.pdf         ││ │                                               │ │ │
```

En la lista: solo la marca, sin la explicación ni enlace. En el activo: marca + porqué + enlace.

### Desktop — barra con «no se elimina» (`derecho_registrado`, único comprobante)

```
│ │ … lista │ Derecho de tránsito — derecho_2026.pdf                                     │
│ │         │   Es el único comprobante del derecho ya registrado:       [Reemplazar]    │
│ │         │   solo puedes reemplazarlo.  (text-xs, terciario)                          │
│ │         │ ┌ VisorPdf ────────────────────────────────────────────────────────────┐   │
```

### Desktop — franja en contexto SOAT (abierto desde «Ver soporte» del detalle del SOAT)

```
┌ Documentos de SOAT ZZZ999 ─────────────────────────────────────────────────────── ✕ ┐
│ SOAT · ZZZ999   Usado en 3 trámites; 1 en curso.                        ← franja   │
│ ┌ 1 · Documentos vigentes ───────────────────────────────────────────────────────┐ │
│ │ 1 documento(s)   Actualizar │ SOAT — soat_poliza.pdf                            │ │
│ │ ┌──────────────────────────┐│                          [Reemplazar] [Eliminar]  │ │
│ │ │ SOAT                ◀ac. ││ ┌ VisorPdf ─────────────────────────────────────┐ │ │
│ │ └──────────────────────────┘│ └───────────────────────────────────────────────┘ │ │
│ ┌ 2 · Evidencia del documento anterior ─ (la del SOAT) ──────────────────────────┐ │
```

Impuesto: «Documentos de Impuesto ZZZ999» · franja «Impuesto · ZZZ999   Usado en 2 trámites; 1 en curso.» Todos cerrados:

```
│ ┌ (aviso, role=status) ────────────────────────────────────────────────────────┐ │
│ │ SOAT · ZZZ999   Todos sus trámites están cerrados: sus soportes solo se       │ │
│ │                 consultan.                                                    │ │
│ └──────────────────────────────────────────────────────────────────────────────┘ │
```

### Desktop — panel «Reemplazar» abierto (sustituye a la barra)

```
│ │ … lista (bloqueada) │ Impuesto · Pago — pago_impuesto_2026.pdf                │ │
│ │                     │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────┐ │ │
│ │                     │ │ Vas a reemplazar «pago_impuesto_2026.pdf». Deja de    │ │ │
│ │                     │ │ ser el soporte y queda como evidencia. El archivo     │ │ │
│ │                     │ │ nuevo ocupa su lugar. Esta acción no se deshace sola. │ │ │
│ │                     │ │ ┌ - - - - - - - - - - - - - - - - - - - - - - - - ┐  │ │ │
│ │                     │ │ │  ⇪  Archivo nuevo *                              │  │ │ │
│ │                     │ │ │     Pago del impuesto · PDF, JPG o PNG · 15 MB   │  │ │ │
│ │                     │ │ └ - - - - - - - - - - - - - - - - - - - - - - - - ┘  │ │ │
│ │                     │ │ pago_corregido.pdf · 0,4 MB                           │ │ │
│ │                     │ │ (error en línea aquí, role="alert")                   │ │ │
│ │                     │ │                     [Cancelar] [Sí, confirmar el cambio]│ │ │
│ │                     │ └───────────────────────────────────────────────────────┘ │ │
│ │                     │ ┌ VisorPdf (sigue mostrando el documento a reemplazar) ┐ │ │
```

Si el soporte lo usan varios registros (SOAT en N > 1 trámites; impuesto con hermanos), el texto de la acción añade una frase: «Este SOAT lo usan {N} trámites: el cambio se ve en todos.» / «Este impuesto lo comparten {N} trámites: el cambio se ve en todos.» Aplica a reemplazar y a eliminar.

### Desktop — panel «Reemplazar» del SOAT pidiendo contraseña (tras `archivo_protegido`)

```
│ │                     │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────┐ │ │
│ │                     │ │ Vas a reemplazar «soat_poliza.pdf». …                 │ │ │
│ │                     │ │ [ caja «Archivo nuevo» ]                              │ │ │
│ │                     │ │ poliza_nueva.pdf · 0,3 MB          ← NO se limpia     │ │ │
│ │                     │ │ ┌ (borde --color-border) ─────────────────────────┐   │ │ │
│ │                     │ │ │ 🔒 Este PDF está protegido con contraseña.       │   │ │ │
│ │                     │ │ │ Contraseña                                       │   │ │ │
│ │                     │ │ │ [••••••••                    ]                   │   │ │ │
│ │                     │ │ │ La contraseña no abre este PDF.  (si aplica)     │   │ │ │
│ │                     │ │ └──────────────────────────────────────────────────┘   │ │ │
│ │                     │ │                     [Cancelar] [Sí, confirmar el cambio]│ │ │
│ │                     │ └───────────────────────────────────────────────────────┘ │ │
```

Bloque con el patrón de `DetalleSoat` (Bug #14569) **sin la casilla «Usar el nombre del archivo como contraseña»**: en reemplazo el nombre del archivo acabaría en la evidencia y el historial como si fuera la clave, así que esa opción no existe aquí (decisión de arquitectura). Queda el mismo ícono `candado` del kit y `CampoContrasenaPdf` **tal cual** (el componente no trae la casilla; la casilla vive en `DetalleSoat`, así que no hay variante que crear), con `label` «Contraseña de {archivo}» y `rotulo` «Contraseña». `AYUDA_NOMBRE_NO_ABRE` no se usa. Sin botón propio: reintenta «Sí, confirmar el cambio».

Reemplazar **no** lleva el bloque de FLIT (la segunda ronda lo pide solo en Eliminar y Reversar; ver HANDOFF).

### Desktop — panel «Eliminar»

El panel **siempre** dice el efecto antes del botón. Orden fijo dentro del panel: título → texto de la acción (efecto, «Queda vigente», compartido) → bloque de FLIT (si aplica) → «Motivo (opcional)» (si aplica) → error en línea → botones.

Simple (`efectoEliminar = null`, sin advertencias), sin campo:

```
│ │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────────────────────────┐ │
│ │ │ Vas a eliminar «derecho_2026.pdf». Deja de ser soporte. El archivo no se   │ │
│ │ │ borra: queda como evidencia. Esta acción no se deshace sola.              │ │
│ │ │                                       [Cancelar] [Sí, confirmar el cambio]│ │
│ │ └───────────────────────────────────────────────────────────────────────────┘ │
```

Con «Queda vigente» (`advertenciasEliminar` incluye `queda_otro_vigente`, `efectoEliminar = null`), sin campo ni casilla:

```
│ │ … lista (bloqueada) │ Impuesto · Pago — pago_impuesto_2026_dup.pdf            │ │
│ │                     │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────┐ │ │
│ │                     │ │ Vas a eliminar «pago_impuesto_2026_dup.pdf». Deja de  │ │ │
│ │                     │ │ ser soporte y queda como evidencia.                   │ │ │
│ │                     │ │ Queda vigente: «pago_impuesto_2026.pdf», así que      │ │ │
│ │                     │ │ nada más cambia. Esta acción no se deshace sola.      │ │ │
│ │                     │ │                     [Cancelar] [Sí, confirmar el cambio]│ │ │
│ │                     │ └───────────────────────────────────────────────────────┘ │ │
```

Con efecto (`efectoEliminar = 'vuelve_a_solicitado'`), sin FLIT:

```
│ │ … lista (bloqueada) │ Impuesto · Pago — pago_impuesto_2026.pdf                │ │
│ │                     │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────┐ │ │
│ │                     │ │ Vas a eliminar «pago_impuesto_2026.pdf». Es el        │ │ │
│ │                     │ │ comprobante que respalda el pago del impuesto: el     │ │ │
│ │                     │ │ impuesto vuelve a «Solicitado» y el comprobante queda │ │ │
│ │                     │ │ como evidencia. Esta acción no se deshace sola.       │ │ │
│ │                     │ │ Motivo (opcional)                                     │ │ │
│ │                     │ │ [                                                  ]  │ │ │
│ │                     │ │ [                                                  ]  │ │ │
│ │                     │ │ (error en línea aquí, role="alert")                   │ │ │
│ │                     │ │                     [Cancelar] [Sí, confirmar el cambio]│ │ │
│ │                     │ └───────────────────────────────────────────────────────┘ │ │
│ │                     │ ┌ VisorPdf (el comprobante que vas a eliminar) ────────┐ │ │
```

Con efecto **y** ya enviado a FLIT (`advertenciasEliminar` incluye `ya_enviado_a_flit`):

```
│ │                     │ ┌ ¿Seguro que quieres hacer este cambio? ──────────────┐ │ │
│ │                     │ │ Vas a eliminar «pago_impuesto_2026.pdf». Es el        │ │ │
│ │                     │ │ comprobante que respalda el pago del impuesto: el     │ │ │
│ │                     │ │ impuesto vuelve a «Solicitado» y el comprobante queda │ │ │
│ │                     │ │ como evidencia. Esta acción no se deshace sola.       │ │ │
│ │                     │ │ ┌ (borde --color-border, fondo de tarjeta) ───────┐   │ │ │
│ │                     │ │ │ Este comprobante ya se envió a FLIT. (medium)    │   │ │ │
│ │                     │ │ │ Eliminarlo aquí no lo retira de FLIT y no tiene  │   │ │ │
│ │                     │ │ │ reversa.                                         │   │ │ │
│ │                     │ │ │ [ ] Entiendo que eliminarlo aquí no lo retira de │   │ │ │
│ │                     │ │ │     FLIT y que no tiene reversa.                 │   │ │ │
│ │                     │ │ └──────────────────────────────────────────────────┘   │ │ │
│ │                     │ │ Motivo (opcional)                                     │ │ │
│ │                     │ │ [                                                  ]  │ │ │
│ │                     │ │ (error en línea aquí, role="alert")                   │ │ │
│ │                     │ │           [Cancelar] [Sí, confirmar el cambio]░ ← deshabilitado
│ │                     │ └───────────────────────────────────────────────────────┘   hasta marcar
```

La frase de efecto va en el mismo párrafo del texto de la acción, en tinta primaria (no roja: el peso lo da el botón de peligro). El bloque de FLIT es neutro (borde `--color-border`, texto primario, primera frase en `font-medium`), sin ícono ni rojo: lo que lo distingue es la casilla. Con `ya_enviado_a_flit` y sin efecto sobre el registro (p. ej. `queda_otro_vigente`), el bloque va igual, sin «Motivo».

### Móvil (< `lg`, 375 px) — trámite

```
┌ Documentos de FL-DEMO-0042   ✕ ┐
│ [En curso] FL-DEMO-0042·ZZZ999 │
│ ┌ 1 · Documentos vigentes ───┐ │
│ │ 5 documento(s)  Actualizar │ │
│ │ ┌ lista, max-h-44, scroll ┐│ │
│ │ │ SOAT · soat_poliza.pdf  ││ │
│ │ │ Llegó del trámite FL-DEMO-0037 ││ │  ← solo si es heredado
│ │ │ Impuesto · Pago  ◀activo││ │
│ │ └─────────────────────────┘│ │
│ │ Impuesto · Pago             │ │
│ │ pago_impuesto_2026.pdf      │ │
│ │ [ Reemplazar ][ Eliminar ]  │ │  ← envuelve; 44 px de alto
│ │ ┌ VisorPdf (mín. ~60vh) ──┐│ │
│ │ └─────────────────────────┘│ │
│ └────────────────────────────┘ │
│ ┌ 2 · Evidencia del doc. ant. ┐│
│ │ ┌ tarjeta ────────────────┐││
│ │ │ [Reemplazado] 28 nov 26  │││
│ │ │ 10:42                    │││
│ │ │ Antes: Impuesto · Pago   │││
│ │ │ pago_impuesto_v1.pdf     │││
│ │ │ Quedó vigente:           │││
│ │ │ pago_impuesto_2026.pdf   │││
│ │ │ Por Operador Demo        │││
│ │ │ [   Ver anterior      ]  │││  ← ancho completo
│ │ └─────────────────────────┘││
│ └─────────────────────────────┘│
└────────────────────────────────┘
```

### Móvil (375 px) — franja SOAT y barra con `derecho_registrado`

```
┌ Documentos de SOAT ZZZ999    ✕ ┐        ┌ … Derecho de tránsito         ┐
│ SOAT · ZZZ999                  │        │ derecho_2026.pdf              │
│ Usado en 3 trámites; 1 en      │        │ [      Reemplazar       ]     │
│ curso.                         │        │ Es el único comprobante del   │
│ ┌ 1 · Documentos vigentes ───┐ │        │ derecho ya registrado: solo   │
│ │ …                          │ │        │ puedes reemplazarlo.          │
```

La franja envuelve: el conteo cae bajo «SOAT · ZZZ999». El motivo cae bajo el botón.

### Móvil (375 px) — panel eliminar con efecto y FLIT

```
│ │ Impuesto · Pago             │ │
│ │ pago_impuesto_2026.pdf      │ │
│ │ ┌ ¿Seguro que quieres hacer ┐│ │
│ │ │ este cambio?               ││ │
│ │ │ Vas a eliminar             ││ │
│ │ │ «pago_impuesto_2026.pdf».  ││ │
│ │ │ Es el comprobante que …    ││ │
│ │ │ vuelve a «Solicitado» …    ││ │
│ │ │ ┌ Este comprobante ya se ┐ ││ │
│ │ │ │ envió a FLIT. …        │ ││ │
│ │ │ │ [ ] Entiendo que …     │ ││ │  ← casilla con área táctil de 44 px
│ │ │ └────────────────────────┘ ││ │
│ │ │ Motivo (opcional)          ││ │
│ │ │ [                        ] ││ │  ← ancho completo
│ │ │ [ Sí, confirmar el cambio ]││ │  ← flex-col-reverse: confirmar arriba
│ │ │ [        Cancelar         ]││ │
│ │ └────────────────────────────┘│ │
│ │ ┌ VisorPdf ───────────────┐│ │
```

Panel en móvil (todas las variantes, incluida la contraseña): ocupa el ancho de la tarjeta, entre el nombre del documento y el PDF; campos, bloque de FLIT y botones a ancho completo (`flex-col-reverse` como `ConfirmarEliminarAdicional`); nombres de archivo con `break-all`.

---

## Copy del texto de la acción en el panel (exacto)

La variante de eliminar la elige **`efectoEliminar`** del servidor; los añadidos, **`advertenciasEliminar`**. El front no deduce el efecto del tipo, del estado ni de cuántos documentos ve en la lista.

| Variante | Cuándo | Texto |
|---|---|---|
| Reemplazar | siempre | «Vas a reemplazar «{archivo}». Deja de ser el soporte y queda como evidencia. El archivo nuevo ocupa su lugar. Esta acción no se deshace sola.» |
| Eliminar simple | `efectoEliminar = null` y sin `queda_otro_vigente` | «Vas a eliminar «{archivo}». Deja de ser soporte. El archivo no se borra: queda como evidencia. Esta acción no se deshace sola.» |
| Eliminar con otro vigente | `efectoEliminar = null` y `queda_otro_vigente` (SOAT, impuesto o derecho) | «Vas a eliminar «{archivo}». Deja de ser soporte y queda como evidencia. Queda vigente: «{archivo que queda}», así que nada más cambia. Esta acción no se deshace sola.» — sin «Motivo», sin casilla. Defensivo, si el API no manda el nombre: «Queda vigente otro comprobante del mismo tipo, así que nada más cambia.» |
| Eliminar factura de un SOAT pagado | `vuelve_a_solicitado`, SOAT | «Vas a eliminar «{archivo}». Es el comprobante que respalda el pago del SOAT: el SOAT vuelve a «Solicitado» y el comprobante queda como evidencia. Esta acción no se deshace sola.» + «Motivo (opcional)» |
| Eliminar el pago de un impuesto pagado (único comprobante vigente) | `vuelve_a_solicitado`, impuesto, tipo pago | «Vas a eliminar «{archivo}». Es el comprobante que respalda el pago del impuesto: el impuesto vuelve a «Solicitado» y el comprobante queda como evidencia. Esta acción no se deshace sola.» + «Motivo (opcional)» |
| Eliminar el recibo de caja de un impuesto pagado (único comprobante vigente) | `vuelve_a_solicitado`, impuesto, tipo recibo de caja | «Vas a eliminar «{archivo}». Es el recibo de caja que respalda el pago del impuesto: el impuesto vuelve a «Solicitado» y el recibo queda como evidencia. Esta acción no se deshace sola.» + «Motivo (opcional)» |
| Eliminar la única liquidación de un impuesto Solicitado | `pierde_liquidacion` | «Vas a eliminar «{archivo}», la única liquidación del impuesto. El impuesto sigue en «Solicitado», pero deja de estar marcado como liquidado y pierde el valor liquidado. La liquidación queda como evidencia. Esta acción no se deshace sola.» + «Motivo (opcional)» |
| Añadido de bolsa (R5, Bug #14815) | `devolucionBolsa` ≠ `null` (solo con `vuelve_a_solicitado`) | Frase dentro del mismo párrafo del efecto, tras «vuelve a «Solicitado»»: «Se devuelven {valor en pesos, formato del kit} a la bolsa.» Sin bloque ni casilla aparte: es parte del efecto. Con `null`, no se dice nada de bolsas. |
| Añadido si se comparte (cualquier variante) | SOAT en N > 1 trámites; impuesto con hermanos | «Este SOAT lo usan {N} trámites: el cambio se ve en todos.» / «Este impuesto lo comparten {N} trámites: el cambio se ve en todos.» |
| Bloque de FLIT (cualquier variante de eliminar) | `advertenciasEliminar` incluye `ya_enviado_a_flit` | Aviso: «**Este comprobante ya se envió a FLIT.** Eliminarlo aquí no lo retira de FLIT y no tiene reversa.» · Casilla: «Entiendo que eliminarlo aquí no lo retira de FLIT y que no tiene reversa.» |

Con pago y recibo de caja vigentes a la vez (P-24), `efectoEliminar` es `null`: el panel **no** promete «vuelve a «Solicitado»» ni anuncia la reprogramación del envío. Como D1 exige decir el efecto, lo recomendado es que el servidor mande `queda_otro_vigente` con el nombre del que sigue (p. ej. «Queda vigente: «recibo_caja_2026.pdf»…»); si no lo manda, sale la variante simple. La UI no lo deduce.

**409 `periodo_cerrado` (R5):** error en línea en el panel (no toast), con el panel abierto y el soporte intacto: «No se puede: el periodo {periodo} de la bolsa «{bolsaNombre}» ya está cerrado. Pide a Contabilidad que lo reabra o espera al siguiente periodo.» Sin «Reintentar» (no es transitorio); «Cancelar» sigue disponible. Aplica igual en Eliminar y en Reemplazar el pago de un impuesto pagado.

### Bloque irreversible de FLIT (eliminar y reversa)

- Aparece **solo** si el servidor lo pide (`ya_enviado_a_flit` en `advertenciasEliminar`; en la reversa, el dato equivalente del detalle). El servidor lo manda cuando el envío a FLIT sigue vivo o ya se completó; si el trámite en FLIT está anulado, no lo manda y el panel no dice nada de FLIT.
- Casilla **sin marcar** al abrir, siempre (nunca recordada entre aperturas). Sin marcar, «Sí, confirmar el cambio» (o «Confirmar» en la reversa) está **deshabilitado**; al marcarla se habilita y la petición lleva `confirmarIrreversible: true`. Sin el bloque, la petición **no** manda el campo.
- Al cancelar, tras éxito o al cambiar de documento, la casilla se desmarca.

«Motivo (opcional)»: `textarea` con `<label>` asociado (`FlitField`), `maxLength` 500, sin mínimo. Vacío es válido: se envía sin motivo. No lleva placeholder.

---

## Delta de la reversa (existente, `DetalleSoat` y `DetalleImpuesto`)

No se rediseña: misma sección «Corregir el caso», mismo «Estado destino», mismo `FormMotivo`, mismos «Confirmar» / «Cancelar». Cambia:

| Qué | Hoy | Ahora |
|---|---|---|
| Rótulo del motivo | «Motivo de la reversa (mín. 5 caracteres)» | **«Motivo (opcional)»** |
| Validación | «Confirmar» deshabilitado con < 5 caracteres | «Confirmar» habilitado sin motivo (`minLen` 0), salvo el bloque de FLIT sin marcar |
| Advertencia | — | Si el destino elegido es **Pendiente** o **Solicitado** y el registro tiene comprobante vigente, un párrafo entre «Estado destino» y el motivo (tinta primaria, `text-sm`, `aria-live="polite"`): SOAT: «Al reversar a «{destino}», la factura vigente del SOAT deja de ser soporte y queda como evidencia en «Ver soporte».» · Impuesto: «Al reversar a «{destino}», el comprobante de pago vigente deja de ser soporte y queda como evidencia en «Ver soporte».» (si también hay recibo de caja: «…, el comprobante de pago y el recibo de caja vigentes dejan de ser soporte y quedan como evidencia en «Ver soporte».») |
| **Bloque de FLIT** | — | **Solo impuesto** (el SOAT no se envía a FLIT). Si hay advertencia **y** `comprobanteEnviadoAFlit`: el mismo bloque del panel, bajo la advertencia y antes del motivo. Impuesto: «**El comprobante de pago ya se envió a FLIT.** Reversar aquí no lo retira de FLIT y no se puede deshacer.» · Casilla: «Entiendo que este cambio no lo retira de FLIT y no se puede deshacer.» «Confirmar» deshabilitado hasta marcarla; se envía `confirmarIrreversible: true`. Al cambiar el destino a uno sin advertencia, el bloque desaparece y la casilla se desmarca. |
| Destino sin efecto (Pagado, Con novedad…) o sin comprobante | — | Sin advertencia ni bloque de FLIT. |
| Errores nuevos | — | `envio_en_curso` y `confirmacion_requerida`: mismo copy y comportamiento que en el panel (tabla de errores), en línea en «Corregir el caso» (`role="alert"`), no toast. |
| Toast de éxito | «{placa} se reversó a {destino}.» | Con comprobante retirado: «{placa} se reversó a {destino}; el comprobante quedó como evidencia.» Sin él, el de hoy. |

```
Corregir el caso
Estado destino   [ Solicitado ▾ ]
Al reversar a «Solicitado», el comprobante de pago vigente deja de ser soporte y
queda como evidencia en «Ver soporte».
┌ (borde --color-border) ──────────────────────────────────────────────────────┐
│ El comprobante de pago ya se envió a FLIT. Reversar aquí no lo retira de     │
│ FLIT y no se puede deshacer.                                                 │
│ [ ] Entiendo que este cambio no lo retira de FLIT y no se puede deshacer.    │
└──────────────────────────────────────────────────────────────────────────────┘
Motivo (opcional)
[                                                                              ]
                                                    [Cancelar] [Confirmar]░  ← deshabilitado hasta marcar
```

---

## Estados (4) + copy

### Tarjeta 1 · Documentos vigentes

| Estado | Comportamiento y copy |
|---|---|
| Cargando | Como hoy («Cargando…»); la franja no aparece hasta tener el estado de cambio. |
| Error | Como hoy (mensaje + «Reintentar»). Recomendado en el mismo cambio, si no complica: «No pudimos cargar los documentos. Reintenta en un momento.» |
| Vacío (modo gestión) | Trámite: «Este trámite no tiene soportes vigentes. Si se eliminó alguno, lo encuentras abajo, en la evidencia.» · SOAT: «Este SOAT no tiene soportes vigentes. Si se eliminó alguno, lo encuentras abajo, en la evidencia.» · Impuesto: «Este impuesto no tiene soportes vigentes. Si se eliminó alguno, lo encuentras abajo, en la evidencia.» — la tarjeta 2 **se sigue mostrando**. Fuera del modo gestión el vacío no cambia (incluido el de hoy del impuesto). |
| Lleno | Wireframes de arriba (con la marca de heredado donde aplique). |

### Franja (carga con el estado de cambio)

Si el estado de cambio no carga, la franja no se pinta y **ningún** documento muestra botones (falla cerrado); la tarjeta 1 sigue de consulta. Sin copy propio: el «Reintentar» de la tarjeta 1 recarga ambas.

### Tarjeta 2 · Evidencia (carga independiente: si falla, la tarjeta 1 sigue usable)

| Estado | Comportamiento y copy |
|---|---|
| Cargando | Esqueleto de 2 filas con las mismas columnas (móvil: 2 tarjetas esqueleto). |
| Error | «No pudimos cargar la evidencia. Los documentos vigentes no se ven afectados.» + «Reintentar» (solo recarga la tarjeta 2). |
| Vacío | `FlitEmpty`: título «Todavía no hay un documento anterior»; línea: «Cuando se reemplace o se elimine un soporte, el anterior queda aquí.» |
| Lleno | Columnas: **Acción** (`StatusChip` neutro: «Reemplazado» / «Eliminado») · **Documento anterior** (tipo arriba, archivo debajo) · **Quedó vigente** (archivo nuevo, el que quedó vigente, o «Ninguno») · **Quién** · **Cuándo** (fecha y hora, `es-CO`) · **«Ver anterior»**. Más reciente arriba. Tabla con el scroll horizontal del kit. Desde el impuesto y desde un trámite hermano, la evidencia del impuesto es la misma. |

### Panel de confirmación

| Momento | Comportamiento |
|---|---|
| Abierto | Título «¿Seguro que quieres hacer este cambio?» + texto de la variante (tabla de copy) + bloque de FLIT si aplica. Lista, «Actualizar», «Ver anterior» y el enlace de heredado deshabilitados mientras el panel está abierto. |
| Validación (reemplazar) | «Sí, confirmar el cambio» **habilitado**; sin archivo: **«Indica el archivo nuevo.»** (`role="alert"`, ligado por `aria-describedby`). Formato o tamaño inválido al elegir: «El archivo debe ser PDF, JPG o PNG de máximo 15 MB. Elige otro.» (local, sin servidor). |
| Validación (contraseña, SOAT) | Campo vacío al confirmar: «Escribe la contraseña del PDF.» en la `ayuda` de `CampoContrasenaPdf` (`aria-invalid`), nada se envía. |
| Validación (eliminar) | El motivo es opcional. Con bloque de FLIT: «Sí, confirmar el cambio» deshabilitado hasta marcar la casilla (decisión de David); el aviso explica qué falta, sin mensaje de error adicional. |
| Procesando (reemplazar) | Botón **«Verificando el archivo…»** (`aria-busy`, `aria-disabled`, conserva el foco); caja de carga en `uploading`; «Cancelar» y contraseña deshabilitados; `FlitModal` con `cierreBloqueado` (ni ✕ ni Esc cierran). |
| Procesando (eliminar) | Botón «Eliminando…»; motivo y casilla deshabilitados; mismos bloqueos. |
| Éxito | El panel se cierra; lista, franja y evidencia se recargan; en SOAT/impuesto, el detalle de debajo también se refresca (estado y datos). Reemplazar: el nuevo queda activo. Eliminar: queda activo el que quedó vigente, si lo hay, o el primer vigente (o el vacío). **Toast** cerrable, ~4 s (tabla siguiente). |
| PDF protegido (`archivo_protegido`, SOAT) | **No es rechazo:** el panel sigue abierto, el archivo elegido **no** se limpia y aparece el bloque «Este PDF está protegido con contraseña.» con el campo «Contraseña» vacío. |
| Contraseña incorrecta (`contrasena_incorrecta`) | Archivo conservado, campo vaciado, `ayuda` «La contraseña no abre este PDF.» (`aria-invalid`). |
| Rechazo del archivo nuevo (no se aplica nada) | Panel abierto, **el archivo elegido se limpia** (y el bloque de contraseña, si estaba), y en línea (`role="alert"`): el motivo + «El documento vigente no cambió.» Por **código**: `placa_no_coincide` → «El archivo no corresponde a la placa.» · `duplicado` → «Ese archivo ya está cargado.» · `ilegible` → «No pudimos leer el documento. Prueba con el original del portal o una copia más nítida.» · `tipo_distinto` → «El archivo no es {tipo en minúscula, p. ej. «un pago de impuesto»}. Elige el documento correcto.» · `archivo_invalido` → «El archivo debe ser PDF, JPG o PNG de máximo 15 MB. Elige otro.» · `archivo_protegido` fuera de SOAT (defensivo) → «El PDF tiene contraseña. Súbelo sin contraseña.» |
| Error que no es del archivo | En línea en el panel (`role="alert"`), con su acción; nunca toast (la contraseña nunca se conserva entre intentos: se vuelve a escribir): ver tabla siguiente. Nunca el error crudo del API. |

**Errores en línea del panel (por código; también aplican a la reversa los marcados con ✱):**

| Código | Copy | Acción y qué se conserva |
|---|---|---|
| 429 | «Hiciste muchos cambios seguidos. Espera unos minutos y reintenta.» | [Reintentar]; conserva archivo, motivo y casilla |
| 503 `ocr_no_disponible` (lector **o** apertura del PDF protegido) | «El lector de documentos no respondió. No se cambió nada; reintenta en unos minutos.» | [Reintentar]; conserva el archivo |
| red ✱ | «No se pudo completar el cambio. Revisa tu conexión y reintenta.» | [Reintentar] |
| 409 `envio_en_curso` ✱ (solo con bloque de FLIT) | «Se está enviando a FLIT en este momento. No se cambió nada; intenta de nuevo en unos minutos.» | [Reintentar]; el panel sigue abierto y conserva motivo y casilla marcada |
| 409 `confirmacion_requerida` ✱ | «Este comprobante se envió a FLIT mientras hacías el cambio. No se cambió nada: lee el aviso, marca la casilla y confirma de nuevo.» | Sin botón propio: el panel muestra el bloque de FLIT (si no estaba) con la casilla **sin marcar**, conserva el motivo y el foco va a la casilla; «Sí, confirmar el cambio» queda deshabilitado hasta marcarla |
| `TRAMITE_NO_VIVO` | Trámite: «El trámite se cerró mientras hacías el cambio. No se cambió nada.» / SOAT e impuesto: «Ya no hay trámites en curso con este {SOAT \| impuesto}. No se cambió nada.» | [Cerrar] → recarga; aparece el aviso |
| `soporte_ya_cambiado` | «Este documento ya lo cambió otra persona. No se aplicó tu cambio.» | [Cerrar] → recarga |
| `tipo_no_cambiable` | «Este documento ya no se puede cambiar. No se cambió nada.» | [Cerrar] → recarga; aparece su motivo |
| 409 `derecho_registrado` (solo al eliminar) | «Ahora este es el único comprobante del derecho ya registrado: no se eliminó nada. Si está mal, reemplázalo.» | [Cerrar] → recarga; queda «Reemplazar» con su motivo |
| 409 `soat_otro_abierto` (solo al eliminar la factura de un SOAT pagado) | «El vehículo ya tiene otro SOAT abierto, así que este no puede volver a «Solicitado». No se eliminó nada; si la factura está mal, reemplázala.» | [Cerrar] → cierra el panel; el foco vuelve a «Reemplazar» |
| 403 ✱ | «Tu usuario ya no tiene la función para cambiar soportes. Pídela al administrador.» | [Cerrar] → recarga sin botones |

**Toasts de éxito (una frase, cerrables):**

| Acción | Copy |
|---|---|
| Reemplazar | «Reemplazaste «{anterior}»; el anterior quedó como evidencia.» |
| Eliminar simple (`efectoEliminar = null`) | «Eliminaste «{archivo}»; quedó como evidencia.» |
| Eliminar con otro vigente (`queda_otro_vigente`) | «Eliminaste «{archivo}»; quedó como evidencia y sigue vigente «{archivo que queda}».» |
| Eliminar → Solicitado (`vuelve_a_solicitado`) | «Eliminaste «{archivo}»; quedó como evidencia y el {SOAT \| impuesto} volvió a «Solicitado».» |
| Eliminar la única liquidación (`pierde_liquidacion`) | «Eliminaste «{archivo}»; quedó como evidencia y el impuesto ya no está marcado como liquidado.» |

El envío a FLIT no cambia el toast: lo irreversible ya se aceptó en el panel.

### «Ver anterior»

Muestra el archivo anterior **en la misma vista** de la tarjeta 1 (la lista queda sin selección, `aria-pressed=false`), sin relacionarlo de nuevo ni ofrecer acciones. En lugar de la barra, una línea fija:
> «Estás viendo un documento anterior ({Reemplazado|Eliminado} el {fecha}). No es soporte vigente.» · [Volver a los vigentes]

La vista se desplaza a la tarjeta 1 y el foco va a esa línea. «Volver a los vigentes» reactiva el último vigente activo.

### Historial

Solo si el backend registra el cambio en el historial existente (del trámite, del SOAT o del impuesto), el copy es: «Reemplazó el soporte {tipo}: «{anterior}» → «{nuevo}»» / «Eliminó el soporte {tipo}: «{archivo}»» y, si hubo motivo, « Motivo: {motivo}». El cambio de estado a «Solicitado» queda en el historial de estados como hoy queda una reversa. No hay UI nueva de auditoría.

---

## Responsive + feedback del delta

**Móvil (< `lg`):** la lista arriba con `max-h-44` y scroll propio (como hoy); la marca «Llegó del trámite FL-…» envuelve dentro del ítem. Debajo, nombre del documento activo, sus líneas `text-xs` (compartido, heredado con enlace) y la barra que **envuelve** (`flex-wrap`, botones de 44 px); los motivos terciarios caen bajo el botón. El PDF con el resto de la altura (mín. ~60vh). La franja envuelve (el conteo cae bajo «SOAT · placa»; el texto del aviso bajo el chip). El panel, a ancho de la tarjeta, con campos (motivo, contraseña), bloque de FLIT y botones a ancho completo (`flex-col-reverse`); la casilla con área táctil de 44 px (toda la etiqueta es clicable). La evidencia pasa a **tarjetas**. El delta de la reversa vive en el `FormMotivo` de hoy, que ya envuelve; el bloque de FLIT ocupa el ancho de la sección.

**Feedback:** «Reemplazar», «Eliminar», «Cancelar», «Sí, confirmar el cambio», «Ver anterior», «Volver a los vigentes», «Reintentar», la caja de carga (con `alcanzable`), la casilla de FLIT (hover del kit en la etiqueta, `flit-focus` en la casilla), el enlace «{idFlit}» (subrayado en hover, `flit-focus`) y los campos (motivo, contraseña: foco de `flitInp`) llevan hover del kit y foco visible. Deshabilitado y ocupado se distinguen (`opacity-60`, `cursor-not-allowed`): el botón deshabilitado por la casilla se ve como tal, no como roto. Sin animaciones, sombras ni íconos de adorno; íconos admitidos: la papelera del kit en «Eliminar» si la demo la trae y el `candado` del bloque de contraseña (ya existe en el patrón de #14569). El bloque de FLIT no lleva ícono.

**Notificación:** éxito → toast cerrable (una frase). Rechazo, contraseña, `envio_en_curso`, `confirmacion_requerida` y demás errores → en línea dentro del panel o de «Corregir el caso» (`role="alert"` o la `ayuda` del campo), nunca toast: son errores de una confirmación abierta y el usuario sigue en ella. Nada en curso / cerrado / descartado / sin trámites → aviso de página persistente (`role="status"`), nunca toast. La marca de heredado es dato, no notificación.

---

## Accesibilidad

- El panel es `role="group"` con `aria-labelledby` al título «¿Seguro que quieres hacer este cambio?».
- **Foco al abrir:** eliminar (todas las variantes, con o sin FLIT) → «Cancelar» (calco de `ConfirmarEliminarAdicional`), no el motivo ni la casilla; reemplazar → el input «Archivo nuevo» (`FlitUploadBox` con `alcanzable`, `label` «Archivo nuevo», `describedBy` = texto de la acción + error si lo hay).
- **Orden de tabulación del panel de eliminar:** casilla de FLIT → motivo → «Cancelar» → «Sí, confirmar el cambio» (en móvil el orden visual de los botones se invierte con `flex-col-reverse`; el del DOM no).
- **Casilla de FLIT:** `<input type="checkbox">` nativo con `<label>` asociado (el texto de la casilla), `aria-describedby` al texto del aviso. «Sí, confirmar el cambio» / «Confirmar» con `disabled` real mientras no está marcada y `aria-describedby` al aviso; al marcarla, nada se anuncia aparte (el cambio de estado del botón basta). Tras `confirmacion_requerida`, foco a la casilla y el mensaje en `role="alert"`.
- **Motivo (opcional):** `<label>` asociado vía `FlitField`; el `textarea` lleva `aria-describedby` al texto de la acción (así el lector dice el efecto antes de escribir). «Sí, confirmar el cambio» también apunta al texto de la acción.
- **Contraseña (SOAT):** al llegar `archivo_protegido` el foco va directo al campo «Contraseña» (`CampoContrasenaPdf` con `autoFocus`, `type="password"`, `autoComplete="off"`, nombre accesible «Contraseña de {archivo}»), que además apunta por `aria-describedby` a la frase «Este PDF está protegido con contraseña.». Con `contrasena_incorrecta`, foco al campo, `aria-invalid`, la `ayuda` anunciada con el input. La clave solo vive en el estado del panel y en el cuerpo multipart; se limpia al cancelar, al cambiar de archivo, tras éxito y tras cualquier intento fallido; nunca en URL, `localStorage` ni consola, y nunca se deriva del nombre del archivo.
- **Heredado:** la marca de la lista es texto dentro del botón del ítem (el lector la dice con el nombre). En el activo, el enlace tiene texto visible «{idFlit}» y `aria-label` «Ver el trámite {idFlit}, de donde llegó este comprobante»; sin permiso, texto plano sin rol de enlace. Deshabilitado con el panel abierto (`aria-disabled`, fuera del tabulado).
- **Esc** dentro del panel cancela el panel (`stopPropagation`) y **no** cierra el modal; durante el procesamiento no hace nada.
- **Al cancelar** el foco vuelve al botón que abrió el panel. Al terminar con éxito, al ítem de la lista del documento activo (o al título de la tarjeta 1 si quedó vacía). Tras `soat_otro_abierto` → «Cerrar», a «Reemplazar».
- Botones con el objeto en el nombre: `aria-label="Reemplazar {tipo} — {archivo}"`, `aria-label="Eliminar {tipo} — {archivo}"`, `aria-label="Ver anterior: {archivo}"`.
- Motivo de «no se elimina» / «solo consulta»: texto visible normal (no `aria-hidden`), con `id` al que apunta el botón «Reemplazar» que queda (`aria-describedby`), para que el lector sepa por qué falta «Eliminar».
- Franja SOAT/impuesto: texto plano en curso; aviso `role="status"` cuando nada está en curso.
- Reversa: la advertencia y el bloque de FLIT con `aria-live="polite"` (aparecen al cambiar el destino) y `aria-describedby` desde «Confirmar».
- Títulos de tarjeta como `h3`. Tabla de evidencia con `<th scope="col">`; en móvil, rótulos visibles («Antes:», «Quedó vigente:», «Por»).
- Colores solo por tokens con par oscuro (`--kit-rojo-texto` para error y peligro, `--color-text-tertiary` para motivos, `--color-text-secondary` para el conteo de la franja, «Llegó del trámite FL-…», `--flit-blue-text` para el enlace, `--color-border` para los bloques de FLIT y contraseña); revisar ambos temas, contraste ≥ 4.5:1.

---

## Permiso / slug

- **Sin `PageSlug` nuevo**: el visor vive dentro de páginas ya con guarda (Gestión de trámites y su detalle, SOAT, Impuestos).
- Las acciones las ve solo quien tiene la función `tramites.soportes.cambiar` (rol **`admin`**; el rol `operaciones` ya no existe, CF-12). El backend la exige; el front solo esconde. La misma función rige las tres entradas.
- Lectura de franja, evidencia y marca de heredado: la función de ver soportes de cada contexto (la misma de «Ver soporte»). El enlace al trámite de origen, además, solo con la página de Gestión de trámites. Usuarios con enlace (Cliente, proveedor): visor de hoy, sin modo gestión.
- La reversa conserva su función actual (`soat.solicitud.reversar` / la del impuesto).

### Datos — requerimientos para `architecture-agent`

1. `EstadoCambioSoportes`: además de `vivo`, `motivoNoVivo` (incluido `sin_tramites` y `descartado`) y `tramite`, **`tramitesTotal`** (N) junto a `tramitesEnCurso` (X) en los contextos `soat` e `impuesto` (este último contando hermanos).
2. Por soporte: `cambiable` + `motivoNoCambiable` (`siigo` | `conciliacion` | `logistica` | `en_revision` | `tipo_no_admitido`); `eliminable` + `motivoNoEliminable` (**solo** `derecho_registrado`, cuando es el único comprobante del derecho registrado); **`efectoEliminar`** (`'vuelve_a_solicitado' | 'pierde_liquidacion' | null`; `null` cuando queda otro vigente); **`advertenciasEliminar`** (lista de `'ya_enviado_a_flit' | 'queda_otro_vigente'`, vacía si no hay). Con `queda_otro_vigente`, **el nombre del comprobante que queda vigente** (sin él, el panel cae al copy defensivo). Para impuesto, el `tipo` legible (liquidación / pago / recibo de caja). Con `queda_otro_vigente`: **`quedaVigente: { id, tipo, archivo } | null`**. Si llegó de otro trámite (incluido el impuesto de un hermano): **`heredadoDe?: { tramiteId, idFlit } | null`** (`tramiteId` opaco, solo para la ruta del enlace; `idFlit` es lo que se muestra; `null` si el origen es de otra compañía). Cuántos trámites lo comparten sigue en la franja.
3. Eliminar acepta `{ motivo?: string; confirmarIrreversible?: boolean }` (motivo ≤ 500) y responde 409 `confirmacion_requerida`, `envio_en_curso`, `derecho_registrado` y `soat_otro_abierto` además de los ya listados.
4. Reemplazar de SOAT acepta **solo** `contrasena` en el multipart (sin `usarNombreComoClave`) y responde `archivo_protegido` / `contrasena_incorrecta`; el 503 de la apertura del PDF reutiliza `ocr_no_disponible`.
5. Reversa: `motivo` opcional y `confirmarIrreversible`; mismos 409 `confirmacion_requerida` / `envio_en_curso`. El detalle (SOAT/impuesto) debe saber si hay comprobante vigente (y, en impuesto, si hay pago y recibo de caja) para la advertencia, **y si ese comprobante ya se envió a FLIT** para el bloque irreversible: `EstadoCambioSoportes.reversa[].comprobanteEnviadoAFlit`. Solo aplica al impuesto: el SOAT no se envía a FLIT y su reversa no lleva bloque ni `confirmarIrreversible`.
6. Códigos estables: `placa_no_coincide`, `duplicado`, `ilegible`, `tipo_distinto`, `archivo_invalido`, `archivo_protegido`, `contrasena_incorrecta`, `TRAMITE_NO_VIVO`, `soporte_ya_cambiado`, `tipo_no_cambiable`, `derecho_registrado`, `soat_otro_abierto`, `confirmacion_requerida`, `envio_en_curso`, 403, 429, `ocr_no_disponible`. `ya_enviado_a_flit` deja de ser código de error: solo es advertencia.
- IDs en path solo opacos (`uuid`); nada de placa, nombres de archivo ni contraseña en la URL (tampoco en la ruta del enlace al trámite de origen).

---

## Notas para QA (≤12)

1. Tres entradas con acciones (Gestión de trámites: fila y pestaña Soportes; «Ver soporte» del SOAT; «Ver soporte» del impuesto); Finanzas, Derechos y Comprobantes sin franja ni botones. Usuario sin la función: ni botones ni motivos; franja, evidencia y marca de heredado sí. Canal Cliente/proveedor: visor de hoy.
2. Trámite en cada estado cerrado y descartado: aviso de página, ningún botón, evidencia visible, ningún toast. «En revisión» sin acciones; SOAT sin trámites solo consulta.
3. Franja SOAT/impuesto: N=1 en curso, N>1 con X≥1, todos cerrados, `sin_tramites`, `descartado` — copy exacto de la tabla. Impuesto con un hermano en curso: acciones disponibles desde el impuesto y desde el hermano; misma lista y misma evidencia en ambos.
4. Motivos `siigo`, `conciliacion`, `logistica`, `en_revision`, `tipo_no_admitido`: sin botones, con su texto. Derecho registrado **único**: solo «Reemplazar» + «Es el único comprobante del derecho ya registrado: solo puedes reemplazarlo.»; derecho registrado **con otro vigente**: «Eliminar» con «Queda vigente». En ningún lado «Quitar» ni el texto viejo «ya se envió a FLIT: no se elimina».
5. El panel de eliminar **siempre** dice el efecto antes del botón: `vuelve_a_solicitado` (SOAT e impuesto, con «Motivo (opcional)»; confirmar sin motivo funciona), `pierde_liquidacion`, `queda_otro_vigente` (sin motivo ni casilla, el estado no cambia, toast con el que sigue) y simple. Con pago **y** recibo vigentes: nunca promete «Solicitado».
6. FLIT al eliminar: aviso exacto + casilla sin marcar; botón deshabilitado hasta marcarla; la petición lleva `confirmarIrreversible: true` solo con la casilla marcada y no lo lleva sin bloque. `confirmacion_requerida` → copy en línea, aparece el bloque con la casilla sin marcar y foco en ella; `envio_en_curso` → copy en línea, nada cambia, «Reintentar» conserva motivo y casilla. Envío a FLIT anulado: sin bloque.
7. Reversa (SOAT e impuesto): «Motivo (opcional)», «Confirmar» habilitado sin motivo; advertencia solo con destino Pendiente/Solicitado y comprobante vigente; en impuesto (nunca en SOAT) con comprobante ya enviado, bloque de FLIT y «Confirmar» deshabilitado hasta marcar; cambiar a un destino sin efecto quita el bloque y desmarca; mismos 409 en línea; el comprobante aparece en la evidencia.
8. Reemplazar sin archivo → «Indica el archivo nuevo.»; rechazos (`placa_no_coincide`, `duplicado`, `ilegible`, `tipo_distinto`): panel abierto, archivo limpiado, motivo + «El documento vigente no cambió.». Reemplazar no muestra bloque de FLIT.
9. SOAT con PDF protegido: bloque con **solo** el campo «Contraseña» (sin casilla del nombre), **el archivo no se limpia**, foco en el campo; `contrasena_incorrecta` → «La contraseña no abre este PDF.»; 503 → copy del lector; la clave no aparece en URL, query, `localStorage`, consola, evidencia ni historial.
10. Carreras al eliminar: `derecho_registrado` (409) y `soat_otro_abierto` (409) muestran su copy en línea, nada cambia, y tras «Cerrar» queda «Reemplazar» disponible.
11. Heredado: el ítem muestra «Llegó del trámite {idFlit}» y el activo la frase del porqué; «{idFlit}» es enlace solo con permiso de Gestión de trámites (sin él, texto plano), la URL lleva solo el id opaco, y el enlace no responde con el panel abierto. Sin `heredadoDe`, nada.
12. Durante «Verificando el archivo…» / «Eliminando…»: ✕, Esc, Cancelar, lista, «Actualizar», motivo, casilla y contraseña no responden; Esc en el panel abierto cancela el panel, no el modal. 375 px: franja, barra, marca de heredado y bloque de FLIT envuelven, panel a ancho completo, evidencia en tarjetas; claro y oscuro con contraste ≥ 4.5:1.

---

## Decisiones y descartes

- **Acciones en la barra del documento activo, no por fila:** botones por ítem duplicarían ruido en una lista de consulta. Descartado.
- **Panel en línea, no modal sobre modal** (decisión del humano; patrón `ConfirmarEliminarAdicional`). El PDF queda visible debajo.
- **Sin primaria en la vista de consulta:** la primaria aparece solo en el panel; ni la contraseña ni la casilla de FLIT añaden un segundo botón.
- **El efecto sobre el registro va en el texto del panel, en tinta primaria, siempre** (D1): el peso lo da el botón de peligro; un segundo aviso rojo dentro del panel sería ruido.
- **Bloque de FLIT neutro y con casilla, no rojo ni con ícono:** es lo único que no tiene vuelta atrás y lo distingue que hay que aceptarlo (casilla pedida por David), no el color. Va en el panel, no en la barra: se dice donde se decide, y la barra no gana un aviso por cada comprobante enviado.
- **Botón deshabilitado hasta marcar** (decisión de David), a diferencia de «Reemplazar», que valida al pulsar: aquí la condición es una lectura explícita, no un dato que falte.
- **`envio_en_curso` en línea, no toast:** es el resultado de una confirmación que sigue abierta; un toast se perdería y obligaría a reabrir el panel.
- **`queda_otro_vigente` informativo:** sin casilla ni motivo, porque no cambia el estado de nada; basta decir cuál sigue.
- **La variante la decide `efectoEliminar` y los añadidos `advertenciasEliminar`, no el front:** si el front contara vigentes o leyera el envío, el aviso podría prometer un efecto que no ocurre.
- **«Motivo (opcional)» solo cuando el registro cambia:** en la eliminación simple o con otro vigente no aporta y añade un campo.
- **Heredado: marca corta en la fila, el porqué y el enlace solo en el activo:** la lista orienta sin saturarse; el enlace no va en la fila porque la fila ya es un botón.
- **Franja de SOAT/impuesto sin `StatusChip`:** su estado ya está en el detalle de debajo; la franja responde «¿se puede corregir?» con el conteo.
- **«Llegó del trámite FL-…»** sustituye a «Compartido con…» (ronda 2): una sola marca para lo que vino de otro trámite.
- **`tipo_no_admitido` con copy genérico:** la UI no sabe el origen; «lo aporta el cliente» sería falso para otros tipos.
- **`siigo`, `conciliacion` y `logistica` sin cambio:** son motivos de origen, no de política de eliminación; la segunda ronda no los toca de forma explícita (pregunta abierta en el HANDOFF).
- **Contraseña: `CampoContrasenaPdf` tal cual, sin la casilla «Usar el nombre del archivo como contraseña»** (decisión de arquitectura: en reemplazo, el nombre del archivo como clave acabaría en la evidencia y el historial). No se crea variante del componente.
- **Motivo de «solo consulta» como texto terciario**, sin chip ni candado.
- **Modo gestión por prop explícita:** sin la prop nada cambia en Finanzas, Derechos ni Comprobantes.
- Sin animaciones, sombras ni ilustraciones nuevas.

### Decisiones del PO (1-dic-2026) — antes «Preguntas al PO»

1. **¿Dónde aparecen las acciones?** Decidido: tres entradas — Gestión de trámites (fila + pestaña Soportes), detalle del SOAT y detalle del impuesto («Ver soporte»). Finanzas, Derechos y Comprobantes, solo consulta.
2. **Efecto de eliminar en el estado (primera ronda, ajustada por la segunda):** eliminar un comprobante que respalda un estado devuelve el registro a «Solicitado» (con motivo opcional); eliminar la única liquidación deja el impuesto en Solicitado sin marca ni valor de liquidado. La reversa también retira el comprobante y su motivo es opcional. **Pendiente (P-24):** con pago y recibo de caja vigentes, eliminar uno conserva el otro y no devuelve a Solicitado.
3. **PDF de SOAT con contraseña:** decidido. No se rechaza: se pide la contraseña en el panel (solo el campo; sin usar el nombre del archivo).
4. **Renombre:** «Quitar» → «Eliminar» en todo.
5. **Segunda ronda (David):** D1 Eliminar flexible, siempre advirtiendo el efecto; solo consulta queda en `en_revision`, `tipo_no_admitido`, `sin_tramites` y `derecho_registrado` (único comprobante). D2 el comprobante enviado a FLIT se elimina (y se reversa) con aviso irreversible y casilla; `envio_en_curso` transitorio. D3 derecho registrado con otro vigente se elimina con «Queda vigente». D4 `queda_otro_vigente` informativo, `efectoEliminar = null`. D5 marca «Llegó del trámite FL-…». D6 sin cambio para «En revisión», SOAT sin trámites y hermanos de otra compañía.
6. **Tercera ronda (David, «de acuerdo con lo recomendado»):** P-26 los trámites completados siguen como solo consulta desde su visor; P-28 sin marca de origen si viene de otra compañía; P-29 línea informativa «El nuevo comprobante se enviará a FLIT.» en el reemplazo de un comprobante ya enviado (`avisoReemplazo`), sin casilla.

---

## Brief de mockup

**Archivo:** `docs/ux/mockups/flito-tramites-reemplazar-eliminar-soporte-14783.html` (autocontenido, sin JS de negocio ni red). Parte de la demo aprobada del PO; tokens `--flit-*` / `--kit-*` / `--color-*` del kit, nunca HEX sueltos (el lienzo blanco del PDF es la única excepción).

**Kit por nombre:** `FlitModal` (full) · `StatusChip` (estado del trámite; «Reemplazado» / «Eliminado») · lista de `VisorSoportes` (ítems con `aria-pressed`) · `VisorPdf` (placeholder de página) · `flitBtnSecondary` («Reemplazar», «Eliminar», «Cancelar») · `GradientButton` («Sí, confirmar el cambio» en reemplazar) · estilo `PELIGRO` de `ConfirmarEliminarAdicional` (confirmar en eliminar, también en su estado deshabilitado) · `FlitUploadBox` («Archivo nuevo», `alcanzable`) · `FlitField` + `flitInp` («Motivo (opcional)») · `CampoContrasenaPdf` dentro del bloque con ícono `candado` de #14569, **sin casilla** · bloque de FLIT con borde `--color-border` y casilla nativa con `<label>` (mismo estilo de casilla que `DetalleSoat`) · `FlitEmpty` · tabla del kit con scroll · toast del kit.

**Datos ficticios (sin PII real):** trámite `FL-DEMO-0042`, hermano `FL-DEMO-0041`, trámite de origen del heredado `FL-DEMO-0037`, placa `ZZZ999`, usuario «Operador Demo». Vigentes del trámite: SOAT `soat_poliza.pdf` (12 nov 26; heredado de `FL-DEMO-0037` en la vista 13), Derecho de tránsito `derecho_2026.pdf`, Impuesto · Liquidación `liquidacion_2026.pdf`, Impuesto · Pago `pago_impuesto_2026.pdf` (activo; único comprobante vigente), Factura electrónica `FE-DEMO-0001.pdf`. Para la vista «Queda vigente»: un segundo Impuesto · Pago `pago_impuesto_2026_dup.pdf` (el que se elimina). Evidencia: Reemplazado · Impuesto · Pago `pago_impuesto_v1.pdf` → `pago_impuesto_2026.pdf` · 28 nov 26 10:42; Eliminado · Impuesto · Liquidación `liquidacion_duplicada.pdf` → Ninguno · 27 nov 26 16:05. SOAT: «Usado en 3 trámites; 1 en curso.»; archivo nuevo del reemplazo SOAT `poliza_nueva.pdf`.

**Vistas a mostrar (1366×768 y 375×812, tema claro; una en oscuro):**
1. Trámite lleno, con función, en curso (activo: Impuesto · Pago, con «Reemplazar» y «Eliminar»).
2. Activo sin acciones: Factura electrónica con el copy de `siigo`; y un segundo ítem con `en_revision`.
3. **Barra con `derecho_registrado` (único comprobante):** Derecho de tránsito con solo «Reemplazar» y «Es el único comprobante del derecho ya registrado: solo puedes reemplazarlo.»
4. Panel Reemplazar: vacío → «Indica el archivo nuevo.» → archivo elegido → «Verificando el archivo…»; variante del pago ya enviado con la línea informativa «El nuevo comprobante se enviará a FLIT.» (P-29, sin casilla).
5. Panel Reemplazar con rechazo: «El archivo no corresponde a la placa.» + «El documento vigente no cambió.»
6. Panel Reemplazar del SOAT pidiendo contraseña: `poliza_nueva.pdf` conservado, «Este PDF está protegido con contraseña.», campo «Contraseña» (sin casilla) con «La contraseña no abre este PDF.»
7. Panel Eliminar simple (`derecho_2026.pdf` no registrado), foco en «Cancelar».
8. **Panel Eliminar con «Queda vigente»:** `pago_impuesto_2026_dup.pdf`, «Queda vigente: «pago_impuesto_2026.pdf», así que nada más cambia.», sin motivo ni casilla.
9. Panel Eliminar que vuelve a «Solicitado» (sin FLIT): Impuesto · Pago, texto de la variante, «Motivo (opcional)» vacío, confirmar en estilo `PELIGRO`.
10. **Panel Eliminar con advertencia FLIT y casilla:** misma variante que la 9 + bloque «Este comprobante ya se envió a FLIT. Eliminarlo aquí no lo retira de FLIT y no tiene reversa.»; tres subestados: (a) casilla sin marcar y confirmar deshabilitado; (b) casilla marcada y confirmar habilitado; (c) error en línea `envio_en_curso` con «Reintentar».
11. Panel Eliminar con el error `soat_otro_abierto` en línea (SOAT pagado).
12. Éxito: lista recargada + toast «Eliminaste «pago_impuesto_2026.pdf»; quedó como evidencia y el impuesto volvió a «Solicitado».»
13. **Soporte heredado:** ítem SOAT con «Llegó del trámite FL-DEMO-0037» en la lista; activo con «Llegó del trámite FL-DEMO-0037. Este trámite se creó con los mismos datos y el comprobante vigente pasó aquí.» y «FL-DEMO-0037» como enlace (y una variante sin permiso, en texto plano).
14. Franja SOAT (abierto desde «Ver soporte» del SOAT): «SOAT · ZZZ999 Usado en 3 trámites; 1 en curso.»; y su variante de aviso «Todos sus trámites están cerrados: sus soportes solo se consultan.»
15. Trámite cerrado (Anulado): aviso, sin botones, evidencia visible.
16. «Ver anterior» activo: línea «Estás viendo un documento anterior…» + «Volver a los vigentes».
17. Tarjeta 2: cargando (esqueleto), error con «Reintentar», vacío «Todavía no hay un documento anterior». Tarjeta 1 vacía en modo gestión (con evidencia debajo).
18. Reversa del impuesto (delta, sin FLIT): «Estado destino» = Solicitado, advertencia del comprobante, «Motivo (opcional)», «Confirmar» habilitado.
19. **Reversa con advertencia FLIT:** la 18 + bloque «El comprobante de pago ya se envió a FLIT. Reversar aquí no lo retira de FLIT y no se puede deshacer.» con casilla sin marcar y «Confirmar» deshabilitado.
20. Móvil: vista 1 (con un ítem heredado), franja SOAT, barra con `derecho_registrado`, panel eliminar con efecto + FLIT + casilla, y evidencia en tarjetas.

**No mostrar:** placa leída por OCR, ids internos, rutas de almacenamiento, mensajes crudos del API, la contraseña en claro, la casilla «Usar el nombre del archivo como contraseña», botones por fila, chips o candados en la lista para tipos sin acciones, texto de permisos a usuarios sin la función, el motivo opcional en la tabla de evidencia, la palabra «Quitar», el texto viejo «ya se envió a FLIT: no se elimina», avisos de FLIT en la barra o en la lista, la casilla de FLIT ya marcada al abrir, la explicación de heredado repetida en cada ítem, el enlace al trámite de origen sin permiso, el bloque de FLIT en el panel de Reemplazar.

---

## Delta 2-dic-2026 — cualquier estado y motivo obligatorio (Épica #14783)

- **Se quita el modo «solo consulta por estado».** Reemplazar y Eliminar se ofrecen en cualquier estado del trámite (Aprobado, Entregado, Anulado, Revocado, Rechazado…). Ya no existe el aviso «Este trámite está … : sus soportes ya no se cambian, solo se consultan». Solo siguen de consulta: registro descartado, SOAT sin trámites y los tipos/estados que el API sigue marcando (siigo, conciliación, logística, en revisión).
- **Franja:** el chip muestra el estado real del trámite (`tramite.estado`), sin tono «en curso». En SOAT/impuesto se mantiene «Usado en N trámites; X en curso» como dato informativo.
- **Motivo:** el campo aparece en Reemplazar y en Eliminar (en Eliminar, el opcional sigue solo en las variantes con efecto). Con `motivoObligatorio` (trámite Aprobado o Entregado): etiqueta «Motivo (obligatorio)», `aria-required`, ayuda «Este trámite ya está aprobado o entregado: indica por qué cambias el soporte. No escribas datos personales.», máx. 500 y «Sí, confirmar el cambio» deshabilitado mientras esté vacío o solo espacios. Sin obligatoriedad: «Motivo (opcional)» + «No escribas datos personales.».
- **422 `motivo_requerido` (carrera):** en línea, «Indica el motivo del cambio: el trámite ya está aprobado o entregado.», el campo pasa a obligatorio y recibe el foco; el archivo elegido se conserva. Vale también para la ventana «Reemplazar comprobante» (que no se cierra).
- **409 `tramite_no_vivo`:** ya solo por registro descartado; en la ventana de comprobante: «Este comprobante ya no se puede cambiar porque el registro se descartó.».
