# UX — «Mis trámites» en la torre pública del cliente (Épica #14682, slim)

Autor: `adiris` (2026-12-11). Decisiones cerradas por David el 2026-12-11: **L1** (bloque al final con atajo), **Z1** (tipos del ZIP en modal), **Q1** ~~factura de venta y recibo de caja solo uno a uno~~ (**revocada el 2026-12-17**: ahora van en el ZIP, ver «Ajuste del ZIP»), **Q2** «Sin soportes» en cerrados no aprobados.
Contrato API: PR #947 (`packages/shared-types/src/flito-torre-cliente-tramites.ts`, diseño §13 en `docs/diseno/epica-14682-torre-cliente-enlace.md`).
Maqueta: `docs/ux/maquetas/epica-14682-mis-tramites/`.

## 0. Qué viene a hacer el cliente

Trabajo nuevo: «necesito el SOAT / el impuesto / el acta de la placa X» o «bájeme los soportes del mes». El trabajo #1 de la página sigue siendo «qué está atascado hoy y cómo va el periodo». D1 (página única, sin pestañas) sigue cerrada: se reorganiza por orden de bloques + atajo. Trato: **usted**.

## 1. Layout (L1)

- La cabecera suma el atajo «Ver mis trámites y soportes ↓» en la línea de chips (`enlace-btn`, `scrollIntoView` + foco al `h2` de la sección con `tabIndex=-1`). **Nunca `href="#…"`**: el hash de la URL es el token.
- «Mis trámites» va **después** de «SOAT, impuestos y derechos de tránsito» y **antes** del pie. Ningún bloque existente cambia.

Escritorio 1366 (contenedor 1240, `LayoutPublico`):

```
┌─ FLITO │ Torre de control ───────────────────────────────────────────── [◐ Tema] ─┐
│ Flota Demo S.A.S.                                              [⤓ Descargar Excel] │
│ Del 1 al 30 de noviembre de 2026: 180 trámites aprobados y 420 creados. …          │
│ ● Torre activa  Concesión: 3 compañías ▾  Ver mis trámites y soportes ↓  Actualizado hoy a las 9:42 a. m. │
│ Periodo  Desde [01/11/2026]  Hasta [30/11/2026]  (Este mes)(Mes anterior)(…)       │
│ ALERTAS DE HOY            [ 3 ][ 0 ][ 5 ][ 1 ][ 0 ][ 2 ][ 0 ]                      │
│ CÓMO VA EL PERIODO        KPIs + gráficas + tablas                                 │
│ SOAT, IMPUESTOS Y DERECHOS DE TRÁNSITO                                             │
│ MIS TRÁMITES · 128 trámites creados · 1–30 nov. 2026 · todos los estados  ← NUEVO  │
│ ─ pie                                                                              │
└────────────────────────────────────────────────────────────────────────────────────┘
```

Móvil 375: la fila de chips de la cabecera envuelve (atajo en su línea); Excel `w-full`; bloques en 1 columna; «Mis trámites» en tarjetas (`data-modo="tarjetas"`); «☐ Seleccionar esta página» visible solo <md; barra de selección fija abajo con contador + «Quitar selección» + «Descargar ZIP» a todo el ancho.

## 2. Bloque «Mis trámites»

Jerarquía: título + alcance → búsqueda por placa + filas por página → lista (casilla · placa · trámite · estado · soportes) → paginación → barra de selección (solo con ≥1 marcado).

```
MIS TRÁMITES   128 trámites creados · 1–30 nov. 2026 · todos los estados
Toque un soporte para descargarlo, o marque varios trámites para descargar sus soportes en un ZIP.
┌─ card ───────────────────────────────────────────────────────────────────────┐
│ Placa [Buscar placa][Buscar]   Filas por página [25 ▾]          (h-10)       │
│ ☐ │ Placa  │ Trámite                     │ Estado        │ Soportes          │
│ ☑ │ ABC123 │ Traspaso                    │ ● Aprobado    │ (⤓ SOAT)(⤓ Liquidación impuesto)(⤓ Pago impuesto)(⤓ Acta de entrega) │
│   │        │ Radicado FL-10234 · 28 nov. │               │                   │
│ ⊘ │ GHJ789 │ Duplicado de placa          │ ● En trámite  │ ◷ En gestión      │
│ ⊘ │ KLM012 │ Traspaso                    │ ● Anulado     │ Sin soportes      │
│ 128 trámites · página 1 de 6                                       ‹  1  ›   │
│ Sin cédulas, propietarios ni valores. La placa nunca viaja en la dirección de la página. │
│┌ barra sticky bottom-0 ───────────────────────────────────────────────────────┐│
││ 18 trámites seleccionados · 5 fuera de esta vista  Quitar selección [⤓ Descargar ZIP] ││
│└──────────────────────────────────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────┘
⊘ = casilla deshabilitada (sin soportes que puedan ir en el ZIP)
```

- Cabeza de concesión (`compania !== null`): segunda línea pequeña con el nombre de la compañía bajo la placa.
- **Primaria del bloque:** «Descargar ZIP» de la barra; solo existe con selección. El chip es la acción por fila.
- **Placa** en `<strong>`; `null` → «Sin placa». **Trámite** = `tipoTramite` («Sin tipo» si vacío) + «Radicado {idFlit} · creado el {fechaCorta(creadoEn)}».
- **Estado:** `StatusChip` con el estado capitalizado (`_` → espacio). Tono: `aprobado` success · `rechazado` danger · `anulado`/`abortado`/`revocado` neutral · `borrador` draft · resto active (lógica de `colorEstado` de `TablaTorreCliente`). `null` → «Sin estado».
- **Sin soportes (`[]`)** (decisión Q2): estado en `ESTADOS_FLIT_CERRADOS` y ≠ `aprobado` → «Sin soportes»; resto (incluido aprobado sin soporte) → «◷ En gestión». Texto terciario, **nunca** con aspecto de chip.
- **Casilla:** habilitada solo si la fila tiene ≥1 soporte con tipo ZIP (tabla §3); si no, `disabled` con `title`/`aria-label`.
- **Selección:** persiste al paginar y al buscar; **se borra al cambiar el periodo** (aviso `aria-live="polite"`). Cabecera tri-estado (`indeterminate`). Tope **300** (`ZIP_SOPORTES_MAX_REGISTROS`): al llegar se deshabilitan las casillas no marcadas. Fila marcada con `--flit-bg-hover`. La selección guarda la fila completa (`Map<id, TramiteTorreCliente>`).
- **Chip de soporte (`ChipSoporte`, `<button type="button">`):** `kit-etiqueta` con contorno y tinta `--flit-blue-text` + `Icono nube-bajar` 14 px; h-8 escritorio / h-10 <md; `gap-2` + `flex-wrap`. Hover: `--flit-bg-hover` + subrayado. Foco: anillo del kit. Descargando: ícono `girador`, `disabled` + `aria-busy`, sin cambio de ancho. Éxito/error por toast (id fijo `torre-cliente-soporte`, patrón `useDescargaExcelTorre`). Orden fijo: SOAT → Factura de venta → Liquidación impuesto → Pago impuesto → Recibo de caja → Derecho de tránsito → Acta de entrega. Rótulo repetido de distinto origen → «Factura de venta (SOAT)» / «Factura de venta (impuesto)». `aria-label`/`title`: «Descargar {etiquetaLarga} de {placa}» (+ «, compartido con el radicado {heredadoDeIdFlit}» si viene).
- **Paginación:** `Paginacion` modo total; filas 25/50/100 (`TAMANOS_PAGINA_TORRE_CLIENTE`); cambiar tamaño, periodo o placa → página 1.
- **Carga:** perezosa (`IntersectionObserver`, `rootMargin` ~400 px, o al tocar el atajo) porque `/tramites` comparte `torreClienteDetalleLimiter`. `AbortController` en búsquedas y cambios de página.
- **Visibilidad:** solo con torre `activa`.

## 3. Tipos de soporte ↔ chip ↔ ZIP

| origen / tipo (API) | Chip | etiquetaLarga | ZIP (`TipoZipTorreCliente`) |
|---|---|---|---|
| soat / `factura_soat` | SOAT | el SOAT | `factura_soat` «SOAT» |
| soat / `factura_venta` | Factura de venta | la factura de venta | `factura_venta_soporte` «Factura de venta» |
| impuesto / `recibo_impuesto_sin_marca_agua` | Liquidación impuesto | la liquidación del impuesto | `liquidacion_impuesto` |
| impuesto / `recibo_impuesto` | Pago impuesto | el pago del impuesto | `pago_impuesto` |
| impuesto / `recibo_caja_impuesto` | Recibo de caja | el recibo de caja del impuesto | `recibo_caja_impuesto` «Recibo de caja» |
| impuesto / `factura_venta` | Factura de venta | la factura de venta | `factura_venta_soporte` |
| derecho / `derecho_tramite` | Derecho de tránsito | el recibo del derecho de tránsito | `derecho_transito` |
| logistica / `acta_entrega` | Acta de entrega | el acta de entrega | `logistica_entrega` |
| otro (defensa) | Soporte | el soporte | no |

Vive en `components/torre-cliente/soportesTorreCliente.ts` (chips + conteos del modal); el tipo de ZIP sale de `tipoZipDeSoporteTorreCliente` (shared-types), la misma tabla del API, para que chip y ZIP no diverjan.

## 4. Modal del ZIP (Z1, `FlitModal`)

```
┌ Mis trámites ───────────────────────────────────── ✕ ┐
│ Descargar soportes en ZIP                             │
│ 18 trámites seleccionados. Recibirá un ZIP con un     │
│ archivo por soporte, en una carpeta por trámite, con  │
│ los tipos que marque.                                 │
│ ┌ Qué soportes incluir ──────────────────────────────┐ │
│ │ ☑ SOAT                         en 15 de los 18     │ │
│ │ ☑ Factura de venta             en 10 de los 18     │ │
│ │ ☑ Liquidación del impuesto     en 12 de los 18     │ │
│ │ ☑ Pago del impuesto            en 9 de los 18      │ │
│ │ ☑ Recibo de caja               en 6 de los 18      │ │
│ │ ☑ Derecho de tránsito          en 4 de los 18      │ │
│ │ ⊘ Acta de entrega   Ninguno de los seleccionados lo tiene │
│ └────────────────────────────────────────────────────┘ │
│                          [Cancelar] [⤓ Descargar ZIP]  │
└───────────────────────────────────────────────────────┘
```

Por defecto marcados los tipos con conteo > 0; los de 0 deshabilitados. Conteos en cliente sobre la selección completa. Envío: `tramiteIds` + `tipos`. Descargando: «Preparando ZIP…» (`GradientButton ocupado`, `aria-busy`) + «Puede tardar hasta un minuto si son muchos trámites. No cierre esta página.»; un pedido a la vez; «Cancelar» aborta. Éxito: cierra, toast, la selección se mantiene. Al cerrar, el foco vuelve a «Descargar ZIP». Errores: `InlineAlert` danger dentro del modal. 404 → estado de página «Este enlace no es válido.». Ya no hay nota de «uno por uno»: las 7 opciones van en el ZIP (orden: SOAT, Factura de venta, Liquidación, Pago, Recibo de caja, Derecho, Acta). Éxito sin faltantes: cierra y toast corto; con faltantes: cierra y aviso persistente (§ «Ajuste del ZIP»).

## 5. Copy (usted)

- Título «Mis trámites». Detalle «{n} trámites creados · {rangoCorto} · todos los estados» (n=1 «1 trámite creado»); cargando «Creados · {rangoCorto} · todos los estados».
- Ayuda «Toque un soporte para descargarlo, o marque varios trámites para descargar sus soportes en un ZIP.»
- Atajo «Ver mis trámites y soportes ↓» («↓» `aria-hidden`).
- Búsqueda: «Placa» · placeholder «Buscar placa» · «Buscar» · validación «Escriba al menos 3 caracteres de la placa (letras y números).»
- «Filas por página». Columnas: casilla · «Placa» · «Trámite» · «Estado» · «Soportes».
- «Radicado {idFlit} · creado el {fecha}». «En gestión» / «Sin soportes».
- Pie «Sin cédulas, propietarios ni valores. La placa nunca viaja en la dirección de la página.»
- Selección: cabecera `aria-label` «Seleccionar los trámites de esta página» (móvil visible «Seleccionar esta página»); fila «Seleccionar {placa}, {trámite}»; deshabilitada «{placa}: todavía no tiene soportes para el ZIP» / «{placa}: sus soportes se descargan uno por uno» (solo para un tipo de soporte que el web no conozca).
- Barra: «{n} trámites seleccionados» (n=1 «1 trámite seleccionado») + « · {m} fuera de esta vista» · «Quitar selección» (foco → casilla de cabecera) · «Descargar ZIP».
- Tope «Llegó al máximo de 300 trámites por ZIP. Quite algunos para marcar otros.» Periodo «Se quitó la selección porque cambió el periodo.»
- Modal: antetítulo «Mis trámites»; título «Descargar soportes en ZIP»; leyenda «Qué soportes incluir»; opciones «SOAT», «Factura de venta», «Liquidación del impuesto», «Pago del impuesto», «Recibo de caja», «Derecho de tránsito», «Acta de entrega»; «en {k} de los {n}»; «Ninguno de los seleccionados lo tiene»; validación «Marque al menos un tipo de soporte.»; «Cancelar» · «Descargar ZIP» → «Preparando ZIP…»; éxito «Listo: se descargó el ZIP con los soportes de {n} trámites.»

Errores del ZIP (en el modal):

| Caso | Copy | Reintentar |
|---|---|---|
| 409 `CODIGO_ZIP_SIN_SOPORTES` | «Ninguno de los trámites seleccionados tiene soportes de los tipos marcados. Marque otros tipos o cambie la selección.» | no |
| 422 `zip_demasiado_grande` | «Los soportes elegidos pesan demasiado para un solo ZIP. Quite algunos trámites o tipos de soporte e intente de nuevo.» | no |
| 400 `zip_demasiados_registros` | «Son demasiados trámites para un solo ZIP. Seleccione hasta 300 e intente de nuevo.» | no |
| 400 otro | «No pudimos preparar el ZIP con esta selección. Quite la selección, márquela de nuevo e intente otra vez.» | no |
| 429 | «Demasiadas descargas seguidas. Espere un minuto e intente de nuevo.» | sí |
| 503 | `MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE` | sí |
| timeout | «La descarga tardó demasiado. Intente con menos trámites o en un momento.» | sí |
| red | «No pudimos conectar con FLITO. Revise su conexión e intente de nuevo.» | sí |

Soporte individual (toast cerrable): éxito «Listo: se descargó {etiquetaLarga} de {placa}.»; 404 → re-pedir `/tramites`: si también 404 → «Este enlace no es válido.»; si no → «Este soporte ya no está disponible. Actualizamos la lista.» + refresco; 429 como arriba; 503/timeout/red «No pudimos descargar {etiquetaLarga} de {placa}. Intente de nuevo.» + «Reintentar».

Estados de la lista:
- **Cargando:** esqueleto (barra 2×h-10 + 8 filas `kit-esqueleto h-11`, `role="status"`, `aria-label="Cargando sus trámites"`); en recargas, filas previas con `aria-busy` y opacidad 0,6.
- **Error primera carga:** «No pudimos cargar sus trámites. {mensaje}» + [Reintentar]. **Error en recarga:** «No pudimos actualizar la lista. {mensaje}» + [Reintentar], filas previas visibles.
- **Vacío por periodo:** «No hay trámites creados en este periodo.» / «La lista muestra los trámites según la fecha en que se crearon. Elija un periodo más amplio para ver los anteriores.» + [Cambiar periodo] (foco a «Desde»).
- **Vacío por búsqueda:** «Ninguna placa de este periodo empieza por «{placa}».» / «Revise la placa o borre la búsqueda. La búsqueda solo mira los trámites creados en el periodo.» + [Borrar búsqueda].

## 6. Componentes

Reutilizar (`components/flit/`): `LayoutPublico`, `InlineAlert`, `Paginacion`, `StatusChip`, `GradientButton`/`claseBoton('secondary')`, `FlitModal`, `ToastFlito`, `kit/Icono`; clases `kit-esqueleto`, `kit-vacio`, `enlace-btn`, `tabla-wrap` con `data-kit="tabla"` + `data-modo="tarjetas"` + `data-etiqueta`; casilla de `DataTable`. De `torre-cliente/piezas`: `TituloSeccion`, `fechaCorta`, `rangoCorto`, `fmt`. Revisar si `DataTable` con `seleccion` admite filas deshabilitadas + `aria-label` por fila + tarjetas; si no, marcado de `PanelDetalle`.

Nuevos en `components/torre-cliente/`: `BloqueMisTramites`, `ChipSoporte`, `BarraSeleccionZip` (`role="region"`, `aria-label="Selección para descargar"`, contador `aria-live`), `ModalZipSoportes`, `soportesTorreCliente.ts`. Opcional: extraer `BuscarPlaca` de `PanelDetalle`.

`lib/torreClientePublica.ts`: `listarTramitesTorreCliente`, `descargarSoporteTorreCliente`, `descargarZipTorreCliente` + traductor de errores propio del ZIP (hoy `tipoPorEstado` traduce 422 → `filas_excedidas`, falso para el ZIP: leer `codigo` en 400, 409 = sin soportes, 422 = `zip_demasiado_grande`).

A11y: tab Placa → Buscar → Filas → cabecera → por fila (casilla → chips) → paginación → barra. Sección `aria-labelledby` a su `h2`; tabla `aria-label="Mis trámites, {rangoCorto}"`. Contraste 4,5:1 en ambos temas (azul `#557eff` solo en los pares de `scripts/contraste-waivers.json`). Oscuro: barra sobre superficie de tarjeta, borde superior, sin sombra vistosa.

## Supuestos (no cambian el API)

Selección persiste al paginar/buscar y se borra al cambiar el periodo; tope 300 en cliente (400 del API como red); carga perezosa; orden fijo de chips; toast de éxito también en descarga individual.

## Nota (P4, preexistente)

El bloque «Por estado» muestra la clave cruda de `flit_estado`; podría no coincidir con el estado capitalizado de la lista. Fuera de esta ráfaga.

## Aprobación (2026-12-11)

David dio el «ok» a la maqueta (`docs/ux/maquetas/epica-14682-mis-tramites/capturas/`, referencia `MisTramitesMaqueta.tsx`) y decidió:

- **Estados con mapa de etiquetas:** texto fijo con tilde (p. ej. `en_tramite` → «En trámite», `con_novedad` → «Con novedad»); la regla mecánica (capitalizar + `_`→espacio) solo para estados fuera del mapa.
- Desviaciones de la maqueta aceptadas para PR3: controles a 44 px (altura del kit), «Seleccionar esta página» visible por debajo de `lg` (el modo tarjetas del kit dura hasta 1023 px), `forwardRef` en `GradientButton` / `id`+`tabIndex` en `TituloSeccion` / regla del kit para `tr[aria-selected="true"]` en lugar de los parches inline de la maqueta.

## 7. Ajuste del ZIP y «Seleccionar todos los del periodo» (2026-12-17, decidido por David; sin HU nueva)

- **Q1 revocada.** El ZIP sale de la misma fuente que la lista (incluye los impuestos compartidos y los SOAT heredados). Es **un archivo por soporte en una carpeta por trámite** (`<placa> - <idFlit>/…`), ya no un PDF por trámite; la factura de venta y el recibo de caja **sí** van. Límite compartido con el Excel: **15 descargas cada 15 min** por IP. Copy del 429 del ZIP: «Llegó al límite de 15 descargas en 15 minutos (ZIP y Excel cuentan juntos). Espere unos minutos e intente de nuevo.»
- **Botón «Seleccionar todos los del periodo»** (secundario, 44 px, junto a «Seleccionar esta página»; la barra envuelve en móvil y el botón va a todo el ancho <`sm`). Pide `POST /tramites/seleccion` con el periodo y la placa vigentes (token y placa en el body) y **reemplaza** la selección con las filas devueltas (hasta 300). Estados: ocupado «Seleccionando…» (`aria-busy`, deshabilitado mientras responde; cambiar periodo o placa lo cancela y borra el resultado); error `InlineAlert` danger con «Reintentar» (429: «Hizo muchas selecciones seguidas. Espere un minuto e intente de nuevo.», otro limitador que el del ZIP); resultado:
  - `total > marcadas`: aviso info persistente «Marcamos los primeros 300 de {total} trámites con soportes. Descargue este ZIP y repita con otro periodo o con una placa.» (con «Cerrar aviso»).
  - `truncado` sin más total que mostrar (se revisó solo una parte del periodo): «Marcamos {n} trámites con soportes, pero el periodo tiene más de los que pudimos revisar. Descargue este ZIP y repita con otro periodo o con una placa.»
  - vacío: «Ningún trámite de este periodo tiene soportes para el ZIP.» (con placa: «…de este periodo con esa placa…»); la selección existente no se toca.
  - completo: sin aviso visible; anuncio `aria-live` «Marcamos {n} trámites con soportes del periodo.»
  Se respeta el tope de 300 y cambiar el periodo borra la selección con el aviso de siempre.
- **Aviso tras el ZIP (estado persistente de página, `InlineAlert` warn, no toast).** El cliente lee `X-Soportes-Incluidos`, `X-Soportes-Registros` y `X-Soportes-Omitidos`; los trámites que no aportaron nada son `seleccionados − registros` (el API no distingue por qué). Si todo entró: toast corto como antes. Si faltó algo:
  - «Incluimos los soportes de {registros} de {seleccionados} trámites ({incluidos} archivos). {n} no se pudieron incluir; descárguelos uno por uno desde la lista.» (n=1: «1 no se pudo incluir; descárguelo…»).
  - Si además `omitidos > 0`: « Además, {k} documentos no se pudieron leer y quedaron fuera del ZIP.» (k=1: «un documento no se pudo leer y quedó fuera del ZIP»). Si solo hay omitidos: «El ZIP lleva los soportes de {registros} trámites ({incluidos} archivos), pero {k} … Descárguelo uno por uno desde la lista.»
  - Se cierra con «Cerrar aviso» o al cambiar la selección (marcar/desmarcar, «Quitar selección», seleccionar todos, cambio de periodo).
