# UX slim — Módulo «Entregas a FLIT 2» (Épica #14782, PR3)

Modo: **slim** (extiende la página existente `FlitoLotesEntrega`, ya en DEV con PR #917 + #918).
Público: **operador interno** (Operaciones, `admin`). Tono de la pantalla: **tú** (calca el de hoy).
Mockup: `docs/ux/mockups/epica-14782-modulo-entregas-flit2.html` (lo genera el hilo con el brief del final).

Pedido del humano: «Prefiero un módulo donde se vean los trámites que están listos para ser entregados, en gestión
de trámites me parece demasiado». Decisiones ya cerradas (no se reabren): la página «Lotes para FLIT 2» pasa a ser el
módulo **Entregas a FLIT 2** con entrada propia en el menú; arriba los **listos** con «Generar lote», abajo «Lotes
enviados»; de Gestión Trámites sale **todo** lo que genera lotes; se quedan el chip de la fila y el filtro «Lote».

---

## Superficie tocada

| Superficie | Cambio |
|---|---|
| `/flito/tramites/lotes` (raíz, sin `loteId`) | Pasa de «solo Lotes enviados» a **módulo**: cabecera nueva + tabla **Listos para entregar** (nueva, con selección y «Generar lote») + «Lotes enviados» debajo (igual que hoy). |
| `/flito/tramites/lotes/:loteId` (detalle del lote) | **Igual**. Solo cambian la miga y el botón «Volver» (apuntan al módulo, no a Gestión Trámites). |
| Menú (área Operaciones) | Entrada nueva «Entregas a FLIT 2», justo debajo de «Gestión Trámites». |
| Gestión Trámites (`/flito/tramites`) | **Se quita** todo lo que genera lotes. Se queda el chip de la fila (ahora enlaza al módulo) y el filtro «Lote». Subtítulo nuevo. |
| `ModalGenerarLote` | Se reutiliza sin cambio de mecánica. Se corrige la concordancia de la frase «k de n». |

### Qué vino a hacer quien abre el módulo

**Entregar en FLIT 2 lo que ya está listo**: ver cuántos trámites están listos, acotar si hace falta (compañía,
concesión, tránsito, antigüedad en Asignado) y generar el lote para pegarlo en FLIT 2. En segundo plano, revisar
cómo van los lotes que ya mandó.

**Qué se ve primero:** el título de la sección «Listos para entregar (N)» y el botón «Generar lote con los N listos».
Esa es la frase de la pantalla.

---

## Delta de claridad (qué se ve / qué se calla)

**Siempre visible (raíz del módulo)**
- Cabecera: título, subtítulo de una frase. **Sin botones** en la cabecera (ver «Una primaria»).
- Sección **Listos para entregar (N)**: barra de filtros de una línea, tabla con casillas, la primaria.
- Sección **Lotes enviados**: la tabla de hoy, sin cambios de columnas.

**Se calla (no está en el módulo)**
- Trámites que **no** están listos (Recién llegados, SOAT pendiente, etc.): son el trabajo de Gestión Trámites.
- Solicitar SOAT/impuestos, soportes, factura, historial, detalle del trámite: viven en Gestión Trámites. El módulo
  no abre el detalle del trámite (descarte §Decisiones).
- KPIs en la raíz: **no**. El único número que decide algo (cuántos listos) ya está en el título de la sección y en el
  botón; el número de compañías y los descartes los da el modal al confirmar. Tres tarjetas con «N listos / M
  compañías / X lotes abiertos» serían adorno que duplica el título. Los KPIs del **detalle** del lote se quedan.
- Búsqueda por placa/trámite: no la pidió el humano; los filtros pedidos bastan para armar el lote (descarte).
- Orden: fijo, **lo más antiguo primero** (el mismo de la vista «Listos para entregar» de hoy). Sin selector «Orden».

**Densidad:** la raíz gana una tabla, pero Gestión Trámites **pierde** dos botones de cabecera, una acción de la barra
de selección, una vista rápida y la nota de la fila marcada. Neto: **aliviada** (la bandeja vuelve a ser de SOAT e
impuestos; el lote tiene su sitio).

### Una primaria

Una sola acción con peso de `flitBtnPrimary`/`GradientButton` primario en toda la raíz: **Generar lote**, ubicada en
la **barra de la sección Listos** (a la derecha del título de la sección), no en `PageHeaderCard`. Motivo: su alcance
depende de la selección, y la selección vive en la tabla; en la cabecera quedaría lejos de las casillas y, al hacer
scroll en una página de 50 filas, fuera de la vista. Su rótulo dice el alcance:

| Estado de la selección | Rótulo | Modo del modal |
|---|---|---|
| Sin marcar | `Generar lote con los N listos` (N = total del filtro, todas las páginas) | `{ tipo: 'filtro', filtros }` |
| Con k marcados | `Generar lote con los k marcados` (k = 1 → `Generar lote con el marcado`) | `{ tipo: 'ids', tramiteIds }` |

Con selección, la barra de la sección **queda fija arriba** al hacer scroll (el mismo tratamiento `sticky` que
`BarraTablaTramites` da hoy a la barra de selección) y muestra a la izquierda «k marcados» y, junto a la primaria,
la secundaria **Quitar selección**. No hay un segundo botón de generar en ningún sitio.

`Generar lote` **no se renderiza** sin `tramites.lotes.generar` (y la tabla va sin casillas: es solo consulta).

---

## Wireframes

### Raíz `/flito/tramites/lotes` — 1366 px (estado lleno, sin selección)

```
┌ Menú ───────────┐┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ OPERACIONES     ││ [icono] Entregas a FLIT 2                                                                    │
│  Gestión Trám.  ││ Arma el lote con los trámites listos, pégalo en FLIT 2 y sigue cuánto ha aplicado.           │
│ ▸Entregas FLIT 2││                                                                                              │
│  Derechos       │└──────────────────────────────────────────────────────────────────────────────────────────────┘
│  …              │
│                 │ Listos para entregar (37)                                    [ Generar lote con los 37 listos ]│
│                 │ De FLIT 2, en Asignado aquí y allá, con SOAT o impuestos resueltos y sin otro lote abierto.  │
│                 │ [Empresa gestora ▾] [Concesión ▾] [Tránsito ▾] [Antigüedad en Asignado ▾]  Limpiar  [Columnas]│
│                 │ ┌──┬──────────────┬─────────┬───────────────────────────┬────────────┬───────────────────────┐│
│                 │ │☐ │ Trámite      │Vehículo │ Empresa gestora           │En Asignado │ Resuelto en FLITO     ││
│                 │ ├──┼──────────────┼─────────┼───────────────────────────┼────────────┼───────────────────────┤│
│                 │ │☐ │ FL2-48211    │[FLT101] │ Transportes Ejemplo SAS   │ (12 días)  │ ✓SOAT  ✓Impuestos     ││
│                 │ │  │ Traspaso     │         │                           │            │                       ││
│                 │ │☐ │ FL2-48230    │[FLT114] │ Logística Demo Ltda.      │ (9 días)   │ ✓SOAT  ·Impuestos pend.││
│                 │ │☐ │ FL2-48302    │[FLT120] │ Transportes Ejemplo SAS   │ (2 días)   │ ✓Impuestos  ·SOAT no aplica│
│                 │ │… │              │         │                           │            │                       ││
│                 │ └──┴──────────────┴─────────┴───────────────────────────┴────────────┴───────────────────────┘│
│                 │                                    37 trámites · ‹ Anterior  Página 1 de 1  Siguiente ›    │
│                 │                                                                                              │
│                 │ Lotes enviados                                                                   [Columnas] │
│                 │ El avance sale de la lectura de FLIT 2: un trámite cuenta cuando FLIT 2 lo reporta en …      │
│                 │ ┌─────────┬──────────────────┬────────────┬──────────────────────┐                           │
│                 │ │ Lote    │ Creado           │ Avance     │ Estado               │                           │
│                 │ │ LT-0007 │ 08 dic 2026 4:10 │ 18 de 20   │ (Abierto)            │                           │
│                 │ │ LT-0006 │ 01 dic 2026 9:02 │ 15 de 15   │ (Aplicado)           │                           │
│                 │ └─────────┴──────────────────┴────────────┴──────────────────────┘                           │
└─────────────────┘
```

### Raíz — 1366 px, con 3 marcados (barra fija al hacer scroll)

```
│ ┌──────────────────────────────────────────────────────────────────────────────────────────────┐ ← sticky top
│ │ Listos para entregar (37) · 3 marcados        [Quitar selección] [ Generar lote con los 3 marcados ]│
│ └──────────────────────────────────────────────────────────────────────────────────────────────┘
│ ┌──┬──────────────┬ …
│ │☑ │ FL2-48211    │ …   (fila marcada: `FlitTr marcada`)
```

### Raíz — 375 px (móvil, < `lg`)

```
┌───────────────────────────────────┐
│ ☰  FLITO                          │
├───────────────────────────────────┤
│ Entregas a FLIT 2                 │
│ Arma el lote con los trámites     │
│ listos, pégalo en FLIT 2 y sigue  │
│ cuánto ha aplicado.               │
├───────────────────────────────────┤
│ Listos para entregar (37)         │
│ De FLIT 2, en Asignado aquí y     │
│ allá, con SOAT o impuestos …      │
│ [ Generar lote con los 37 listos ]│  ← ancho completo
│ [Empresa gestora ▾]               │
│ [Concesión ▾]                     │  ← la barra envuelve,
│ [Tránsito ▾]                      │    un control por línea
│ [Antigüedad en Asignado ▾]        │
│ Limpiar          [Columnas]       │
│ ┌──┬───────────┬────────┬──── →   │  ← scroll horizontal
│ │☐ │ FL2-48211 │[FLT101]│ Tra…    │    del kit (FlitTable)
│ │☐ │ FL2-48230 │[FLT114]│ Log…    │
│ └──┴───────────┴────────┴──── →   │
│ 37 trámites  ‹  1 de 1  ›         │
├───────────────────────────────────┤
│ Lotes enviados        [Columnas]  │
│ ┌─────────┬─────────────┬──── →   │
│ │ LT-0007 │ 08 dic 4:10 │ 18…     │
└───────────────────────────────────┘
Con selección, la barra fija ocupa dos líneas:
│ 3 marcados        [Quitar selección]│
│ [ Generar lote con los 3 marcados ] │
```

### Detalle `/flito/tramites/lotes/:loteId`

**Se mantiene igual** (cabecera del lote, KPIs, aviso de varias compañías, texto copiable, «Anular lote», Lotes
enviados con la fila marcada, Pendientes del lote). **No** muestra la tabla de listos: el detalle es del lote.
Solo cambia la navegación:

| Elemento | Hoy | Nuevo |
|---|---|---|
| Miga (`MIGA`) | `Gestión Trámites › …` → `/flito/tramites` | `Entregas a FLIT 2 › …` → `/flito/tramites/lotes` |
| Botón secundario de la cabecera | «Volver a Gestión Trámites» | «Volver a Entregas a FLIT 2» → `/flito/tramites/lotes` |
| «Lote no encontrado» / error de carga | mismo botón | mismo cambio; el copy del cuerpo no cambia |

Menú: en `/flito/tramites/lotes/:loteId` queda activa «Entregas a FLIT 2», no «Gestión Trámites» (ver QA).

---

## Estados (4) + copy — tabla «Listos para entregar»

| Estado | Qué se pinta | Copy |
|---|---|---|
| **Cargando** | Barra de filtros visible; esqueleto de 5 filas `kit-esqueleto h-12` dentro de la sección (`role="status"`, `aria-label="Cargando los trámites listos"`). La primaria se ve **deshabilitada** con el rótulo `Generar lote`. El título dice «Listos para entregar» sin número. | — |
| **Error** | `InlineAlert tono="danger"` en lugar de la tabla, con `Reintentar` (secundario `sm`). La primaria **no se pinta**. «Lotes enviados» carga por su lado (sus estados no cambian). | Título: «No pudimos cargar los trámites listos.» Cuerpo: «Revisa tu conexión y vuelve a intentarlo.» |
| **Vacío sin filtros** | `FlitEmpty` con enlace secundario a Gestión Trámites. Primaria no se pinta. | «No hay trámites listos para entregar. Un trámite queda listo cuando está en Asignado en FLITO y en FLIT 2 y tiene su SOAT o sus impuestos resueltos: resuélvelos en Gestión Trámites. Los que ya van en un lote abierto están abajo, en Lotes enviados.» + enlace «Ir a Gestión Trámites» |
| **Vacío con filtros** | `FlitEmpty`. Primaria no se pinta. | «Ningún trámite listo coincide con el filtro. Quita algún filtro o usa «Limpiar».» (con Concesión marcada se reutiliza `VacioConcesion`, como en la bandeja) |
| **Lleno** | Tabla + pie con conteo y paginación (50 por página). | Título «Listos para entregar (N)». |

**Facetas que fallan** (opciones de Concesión/Tránsito): se reutiliza el aviso de hoy (`AvisoConcesiones` con
reintento) sobre la barra; la tabla carga igual. Empresas que fallan: el filtro queda sin opciones (como en la bandeja).

**«Lotes enviados»:** estados de hoy; solo cambia el copy del vacío, que hoy manda a Gestión Trámites:
«Todavía no hay lotes. Genera el primero con los trámites listos de arriba.»

### Selección

- Casilla por fila y «marcar todos» de **la página** (como la bandeja). Cambiar de página o de filtro **limpia** la
  selección (mismo comportamiento que Gestión Trámites; no hay selección entre páginas).
- Para entregar todo lo filtrado, sin marcar nada: la primaria ya dice «con los N listos» (todas las páginas).

### Filtros (una sola línea, sin acordeón)

Cuatro controles, los **mismos** de `FiltrosTramites` (no componentes nuevos), en una barra `flex-wrap` con una sola
altura de control: **Empresa gestora** (multi, `/flito/parametrizacion/companias`), **Concesión** (multi, facetas),
**Tránsito** (multi, facetas), **Antigüedad en Asignado** (única, `DIAS_ASIGNADO_OPC`). «Limpiar» solo con algún
filtro puesto. `PanelColumnas` al final de la barra. Cambiar un filtro vuelve a la página 1.

Datos: **sin endpoint nuevo**. La tabla es `GET /flito/tramites` con `listosLote=1&orden=antiguos` más
`empresas`/`concesiones`/`transitos`/`asignadoDiasMin`/`asignadoDiasMax` (la misma query que arma hoy la vista
«Listos para entregar»; ningún filtro de este módulo lleva PII). «Generar lote con los N listos» manda esos mismos
filtros **en el body** de `/flito/lotes/previsualizar` y `/flito/lotes` (modo `filtro`, como hoy).

### Columnas (vista de columnas del kit, `PanelColumnas` + `useVistasColumnas`, clave nueva `flito-entregas-listos`)

| Columna | Por defecto | Contenido |
|---|---|---|
| Trámite (**fija**) | sí | `idFlit` en negrita `tabular-nums` + tipo de trámite debajo (texto secundario). Sin enlace (descarte). |
| Vehículo | sí | `Placa` del kit (`formatear={false}`, `size="md"`) o `PlacaVacia`. |
| Empresa gestora | sí | `companiaNombre`. |
| En Asignado | sí | `AntiguedadPill` desde `asignadoDesde` (la del kit que usa la bandeja). |
| Resuelto en FLITO | sí | Dos `StatusChip` cortos: SOAT y Impuestos, con el estado que ya trae la fila (resuelto = `success`, pendiente/no aplica = `neutro`). Responde «¿lo entrego ya o espero el otro concepto?». |
| Concesión | no | `concesion` o «—». |
| Tránsito | no | `transitoNombre` o «—». |
| Asignado desde | no | Fecha corta de `asignadoDesde`. |

Fuente, Estado y chips de lote **no** van: en esta tabla todos son de FLIT 2, en Asignado y sin lote.

---

## Notificación por acción

| Acción | Resultado | Patrón |
|---|---|---|
| Generar lote (éxito) | Navega a `/flito/tramites/lotes/:loteId`. La cabecera «Lote LT-NNNN listo para FLIT 2» **es** la confirmación. | Sin toast (la página nueva lo dice; un toast lo duplicaría). |
| Generar lote (fallo) | Dentro del modal, `role="alert"` (copy de hoy, nunca el error crudo). | Sin toast. |
| Cargar listos (fallo) | Aviso en página con Reintentar. | Aviso. |
| Anular lote (detalle) | Sin cambio (toast de hoy). | — |

### Corrección del modal (concordancia)

Hoy: «**1 de 1** trámites del filtro actual entra al lote». La frase se arma por casos (el sustantivo concuerda con
`n`, el verbo con `k`; «k de n» solo cuando no entran todos). En modo filtro el sujeto pasa a «listos», porque el
módulo solo filtra listos:

| Caso | Modo `ids` | Modo `filtro` |
|---|---|---|
| `n = 1`, `k = 1` | «**El trámite marcado** entra al lote (1 compañía).» | «**El trámite listo** entra al lote (1 compañía).» |
| `k = n > 1` | «**Los 12 trámites marcados** entran al lote (2 compañías).» | «**Los 37 trámites listos** entran al lote (3 compañías).» |
| `k = 1 < n` | «**1 de los 12 trámites marcados** entra al lote (1 compañía).» | «**1 de los 37 trámites listos** entra al lote (1 compañía).» |
| `1 < k < n` | «**9 de los 12 trámites marcados** entran al lote (2 compañías).» | «**35 de los 37 trámites listos** entran al lote (3 compañías).» |
| `k = 0` | Sin la frase «k de n»: solo el `InlineAlert` de hoy «Ningún trámite entra al lote.» + desglose. | igual |

`data-testid="lote-k-de-n"` se conserva. El resto del modal no cambia.

---

## Gestión Trámites — qué queda y qué se quita

| Elemento | Decisión |
|---|---|
| Botón de cabecera «Lotes enviados» | **Se quita** (el módulo está en el menú). |
| Botón de cabecera «Generar lote con el filtro» | **Se quita**. |
| Botón de cabecera «+ Trámite demo» | Se queda (no es de lotes). |
| «Generar lote para FLIT 2 (k de n)» en la barra de selección | **Se quita** (`nLote`, `puedeGenerarLote`, `onGenerarLote` de `BarraTablaTramites`). La barra queda con SOAT / impuestos / ambos / descarga / limpiar. |
| Vista rápida «Listos para entregar» y su pill en «aplicados» | **Se quita** (`alternarListos`, `quitarListos` y el botón del preset en `FiltrosTramites`). «Recién llegados» se queda. |
| `NotaLote` (la nota «por qué no entra al lote» al marcar una fila) | **Se quita** (`notaLote={false}` o se retira la prop): marcar en la bandeja ya no arma lotes, así que la nota perdió su contexto. El chip ya dice si está listo. |
| `ModalGenerarLote` en la bandeja (estado `generarLote`, `navigate` al lote) | **Se quita**. |
| Chip «Listo para entregar» en la fila | **Se queda** y pasa a **enlace al módulo** (`/flito/tramites/lotes`), con `title="Ver los listos en Entregas a FLIT 2"`, `flit-focus` + `hover:opacity-80` (el mismo trato del chip «En LT-NNNN»). Sin `tramites.lotes.ver` o con enlace: chip plano, como hoy. No preselecciona nada (sin datos en la URL). |
| Chip «En LT-NNNN» | Se queda igual (enlace al lote). |
| Filtro «Lote» (Sin lote / En lote abierto / LT concreto) | Se queda. |
| Filtros «Asignado» y «Antigüedad en Asignado» | Se quedan (son información; no generan nada). |

**Subtítulo nuevo de la cabecera** (una frase, tú):
«Solicita SOAT e impuestos de los trámites Asignados, Entregados o Aprobados; los que quedan listos se entregan en
Entregas a FLIT 2.»

Keywords de `flito_tramites` en `navEntradas.ts`: quitar `lote entregado` (para que la paleta lleve «lote» al módulo
nuevo); `flit 2` se queda (la bandeja sincroniza con FLIT 2).

---

## Menú, ruta y permisos

**Entrada nueva** en `NAV_ENTRADAS`, justo después de `flito_tramites` (línea 89):

```ts
{ page: 'flito_tramites', to: '/flito/tramites/lotes', section: 'operaciones', funcion: 'tramites.lotes.ver',
  etiqueta: 'Entregas a FLIT 2',
  keywords: 'entregas entregar entregado lote lotes listos flit 2 cambio masivo asignado pegar texto conciliacion avance' },
```

**Ruta: se conserva `/flito/tramites/lotes`** (y `/:loteId`). Recomendación:
- El menú ya resuelve el prefijo: `sectionMeta` pone `end` en `/flito/tramites` cuando otra entrada empieza por
  `/flito/tramites/`, así que solo se ilumina «Entregas a FLIT 2» en el módulo y en el detalle de un lote.
- Cambiarla (p. ej. `/flito/entregas-flit2`) costaría: 2 rutas en `App.tsx` + redirección de las viejas (los enlaces
  de DEV y los textos ya compartidos apuntan a `/flito/tramites/lotes/<uuid>`), el enlace del chip en `FilaTramite`,
  el del código en `TablaLotesEnviados`, `MIGA`/«Volver» y el `navigate` tras generar en `FlitoLotesEntrega`, los
  specs E2E de la Épica y la ficha de ayuda. Todo por una URL que el operador no lee. No compensa.
- Sí cambia el **comentario** de `App.tsx` («Sub-ruta de Gestión Trámites (mismo slug, **sin entrada de menú**)»):
  ahora tiene entrada.

**Permisos (sin slug nuevo):**
- Ver el módulo (menú + ruta): página `flito_tramites` **y** `tramites.lotes.ver` (`ProtectedRoute` + `FuncionGate`
  de hoy).
- Casillas y «Generar lote»: `tramites.lotes.generar`. Sin ella, la tabla de listos es de consulta.
- «Anular lote» (detalle): `tramites.lotes.generar`, como hoy.
- **Enlaces (R8, ya decidido):** el montaje de lotes está cerrado a todo enlace. Hoy la bandeja lo aplica con
  `&& sinEnlace`, pero `navItemPermitido` y `FuncionGate` no miran `tipoEnlace`. El módulo debe **fallar cerrado** con
  `tipoEnlace !== 'ninguno'`: sin tabla de listos ni generar, y un `InlineAlert tono="info"` «Esta sección es de
  Operaciones: no está disponible para tu cuenta.». Si ningún rol con enlace tiene `tramites.lotes.ver` en el cuadro
  (verificarlo), esto es defensa en profundidad y la entrada nunca se le muestra.

---

## Responsive + feedback del delta

**Móvil (< `lg`):** la cabecera apila título y subtítulo; en la barra de la sección Listos el título va arriba y la
primaria debajo a ancho completo (`w-full sm:w-auto`); la barra de filtros envuelve, un control por línea, «Limpiar» y
«Columnas» comparten la última línea; las dos tablas usan el scroll horizontal de `FlitTable`; la barra fija de
selección envuelve en dos líneas («k marcados · Quitar selección» / primaria a ancho completo); la paginación es la de
hoy. El detalle del lote no cambia (ya es responsive).

**Feedback:** primaria y secundarias por `GradientButton`/`claseBoton` (hover y foco del kit); casillas del kit con
`flit-focus`; chip-enlace «Listo para entregar» con `hover:opacity-80` + `flit-focus` (igual que «En LT-NNNN»);
enlace «Ir a Gestión Trámites» del vacío con el trato de enlace del kit (`text-[color:var(--color-action)]`,
`hover:underline`, `flit-focus`). Las filas **no** son clicables (no llevan hover de fila). Primaria deshabilitada
mientras carga: estilo `disabled` del kit, distinguible.

**Accesibilidad:** sección `aria-labelledby` al `h2` «Listos para entregar»; `FlitTable label="Trámites listos para
entregar"`; casilla de fila `aria-label="Marcar el trámite FL2-48211"`, la de cabecera «Marcar todos los de esta
página»; el conteo «k marcados» en `aria-live="polite"`; la primaria lleva el alcance en su texto (no hace falta
`aria-label` aparte); el error de carga con `InlineAlert` (anunciado); al generar, el foco llega a la cabecera del lote
(navegación). Tokens `--flit-*`/`--color-*` con par oscuro; nada de HEX ni `bg-white`.

---

## Archivos que tocaría `frontend-agent`

| Archivo | Cambio |
|---|---|
| `apps/web/src/pages/FlitoLotesEntrega.tsx` | Raíz: cabecera «Entregas a FLIT 2» + `TablaListosLote` + `TablaLotesEnviados` + `ModalGenerarLote` (al generar, `navigate` al lote). `MIGA` y «Volver» → el módulo. Fallo cerrado con enlace. Comentario de cabecera. |
| `apps/web/src/components/flito/lotes/TablaListosLote.tsx` (**nuevo**) | Sección Listos: filtros, barra con la primaria (fija con selección), tabla con columnas por vista, 4 estados, paginación. Si pasa de ~250 líneas, su estado de filtros va en un hook aparte (`useFiltrosListos.ts`). |
| `apps/web/src/components/flito/lotes/ModalGenerarLote.tsx` | Frase «k de n» por casos (tabla de concordancia); «del filtro actual» → «listos». |
| `apps/web/src/components/flito/lotes/TablaLotesEnviados.tsx` | Copy del vacío. |
| `apps/web/src/pages/FlitoTramites.tsx` | Quitar botones «Lotes enviados» y «Generar lote con el filtro», el modal, el estado `generarLote`, `nLote`/`onGenerarLote`, `notaLote`. Subtítulo nuevo. Comentario de cabecera. |
| `apps/web/src/components/flito/tramites/BarraTablaTramites.tsx` | Quitar la acción de lote de la selección. |
| `apps/web/src/components/flito/tramites/FiltrosTramites.tsx` + `useFiltrosTramites.ts` | Quitar la vista rápida «Listos para entregar» y su pill (`alternarListos`/`quitarListos`/`PRESET_LISTOS_ENTREGAR`). El parámetro `listosLote` de `queryTramites` se conserva: lo usa el módulo. |
| `apps/web/src/components/flito/tramites/FilaTramite.tsx` | Chip «Listo para entregar» → enlace al módulo (con `enlazarLote`); retirar `NotaLote` si queda sin uso. |
| `apps/web/src/components/shell/navEntradas.ts` | Entrada nueva; keywords de `flito_tramites`. |
| `apps/web/src/App.tsx` | Solo el comentario de la ruta (la ruta no cambia). |
| Vistas de columnas | Si `useVistasColumnas` exige registrar la clave de tabla (`flito-entregas-listos`) en `shared-types`/API, ese registro es parte del contrato: verificarlo antes de codear. |
| `apps/web/e2e/tests/…` (specs de la Épica 14782) | Mover la generación de lote de la bandeja al módulo; cubrir la entrada de menú. |
| `apps/web/src/content/ayuda/…` | Delta de la ficha de Gestión Trámites (si la tiene) vía `flit-ayuda-flito`. |

---

## Notas para QA (≤10)

1. Con `tramites.lotes.ver`, el menú Operaciones muestra «Entregas a FLIT 2» debajo de «Gestión Trámites»; sin ella, no
   aparece y la URL directa la bloquea `FuncionGate`.
2. En `/flito/tramites/lotes` y en `/flito/tramites/lotes/<uuid>` queda activa **solo** «Entregas a FLIT 2» en el menú.
3. La tabla de listos solo trae trámites FLIT 2, en Asignado aquí y en FLIT 2, con ≥1 concepto resuelto y sin lote
   abierto (mismo conteo que la vista «Listos para entregar» de antes, con los mismos filtros).
4. Sin marcar: «Generar lote con los N listos» → modal en modo filtro con los filtros en el body (no en la URL);
   con k marcados: «…con los k marcados» → modo `ids`. Nunca dos botones de generar a la vez.
5. Concordancia del modal en los cuatro casos de la tabla (incluido `n = 1`, que ya no dice «1 de 1 trámites»).
6. Al generar, navega al detalle del lote; al volver por la miga, ese trámite ya no está en listos y el lote aparece
   en «Lotes enviados».
7. Cuatro estados de la tabla de listos (forzar error de red → Reintentar; filtro sin resultados → copy con filtro;
   sin listos → copy con enlace a Gestión Trámites).
8. Sin `tramites.lotes.generar`: tabla sin casillas ni primaria. Usuario con enlace: aviso de no disponible.
9. Gestión Trámites: sin «Lotes enviados», «Generar lote con el filtro», acción de lote en la selección ni vista
   «Listos para entregar»; el chip «Listo para entregar» lleva al módulo y «En LT-NNNN» al lote; el filtro «Lote» sigue.
10. Móvil 375 px: filtros envueltos, primaria a ancho completo, tablas con scroll horizontal; tema oscuro sin superficies
    blancas.

---

## Decisiones y descartes

- **Primaria en la barra de la sección, no en la cabecera:** el alcance depende de la selección; en la cabecera se
  pierde con el scroll y obligaría a un segundo botón en la barra de selección (dos primarias).
- **Un solo botón con rótulo por alcance** en vez de «Generar con el filtro» + «Generar con los marcados»: el rótulo
  dice qué entra; el modal da el desglose.
- **Sin KPIs en la raíz:** el conteo está en el título y en el botón; las compañías y descartes, en el modal.
- **Sin detalle del trámite ni enlace a la bandeja por fila:** el módulo entrega lo listo; resolver un trámite es
  trabajo de Gestión Trámites (el vacío lo dice). Mantiene el módulo liviano y sin duplicar el detalle.
- **Filtros en una línea, sin acordeón:** son cuatro; el acordeón de la bandeja se justifica con quince.
- **Ruta conservada:** ver «Menú, ruta y permisos».
- **Se quita `NotaLote` de la bandeja:** marcar allí ya no arma lotes.
- **Sin efectos:** sin animación en la barra fija, sin sombra nueva (la de `BarraTablaTramites`, si la tiene, se
  reutiliza tal cual), sin ilustración en el vacío.

---

## Brief de mockup

Archivo: `docs/ux/mockups/epica-14782-modulo-entregas-flit2.html` (autocontenido, clases y tokens del kit, sin JS de
negocio). Capturas `docs/ux/mockups/epica-14782-modulo-entregas-flit2-<estado>.png` a 1366×768 y 375×812, en claro y
oscuro.

**Vistas (una sección cada una):**
1. Raíz lleno sin selección (wireframe 1366) — shell con el menú Operaciones y «Entregas a FLIT 2» activo.
2. Raíz con 3 marcados y la barra fija (scroll simulado).
3. Raíz cargando (esqueleto, primaria deshabilitada «Generar lote»).
4. Raíz error de listos (InlineAlert + Reintentar; «Lotes enviados» lleno debajo).
5. Raíz vacío sin filtros (copy exacto + «Ir a Gestión Trámites»).
6. Raíz vacío con filtro (copy exacto).
7. Modal «Generar lote para FLIT 2» en modo filtro con `k = n = 37` y en modo ids con `9 de los 12` + desglose.
8. Gestión Trámites cabecera nueva (solo «+ Trámite demo») y una fila con el chip «Listo para entregar» enlazado.
9. Móvil 375 de la vista 1 y de la vista 2.

**Kit:** `PageHeaderCard`, `GradientButton`/`claseBoton`, `InlineAlert`, `FlitEmpty`, `FlitTable`/`FlitTh`/`FlitTr`
(`marcada`), `StatusChip`, `Placa`, `AntiguedadPill`, `PanelColumnas`, `kit-esqueleto`, `FlitModal`. Tokens
`--flit-*`/`--color-*`; ningún HEX.

**Datos ficticios** (nada real): trámites `FL2-48211`, `FL2-48230`, `FL2-48302`…; placas `FLT101`, `FLT114`, `FLT120`;
compañías «Transportes Ejemplo S.A.S.», «Logística Demo Ltda.», «Carga Prueba S.A.»; concesiones «Concesión Norte»,
«Concesión Sur»; tránsitos «Tránsito Ejemplo»; lotes `LT-0006` (Aplicado, 15 de 15), `LT-0007` (Abierto, 18 de 20).

**Copy exacto:** el de las tablas de este documento (título, subtítulo, sección, rótulos de la primaria, vacíos, error,
frases del modal, subtítulo nuevo de Gestión Trámites).

**No mostrar:** KPIs en la raíz, trámites no listos, columnas Fuente/Estado/Lote en la tabla de listos, botones de
lote en Gestión Trámites, selector «Orden», búsqueda.
