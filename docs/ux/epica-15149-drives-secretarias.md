# UX FULL — Épica #15149 · Drives y secretarías

> **Modo:** FULL. Solo artefactos UX sobre la Épica. **No** Features / User Stories / Bugs.
>
> **Público:** operador interno (Operaciones / `admin` / quien tenga el PageSlug). **Tono: tutea**, como Derechos / Envío de soportes.
>
> **Manda el intake:** [`docs/diseno/intake-catalogo-drives-secretarias.md`](../diseno/intake-catalogo-drives-secretarias.md) (D1–D9) · Ops: [`docs/ops/guia-drives-secretarias.md`](../ops/guia-drives-secretarias.md).
>
> **Oficio:** [`docs/ux/_principios-flito.md`](_principios-flito.md). Kit: `apps/web/src/components/flit/` + `shell/`. Cero CSS propio, cero HEX, cero componente de kit nuevo.
>
> **Maqueta:** [`docs/ux/mockups/epica-15149-drives-maqueta.html`](mockups/epica-15149-drives-maqueta.html).
>
> **Modelo A (cerrado):** sin OAuth por usuario. **No** existe «Conectar Google» / «Conectar OneDrive» estilo Outlook (#15147). Alta = formulario + IDs + **Probar acceso**. Identidades globales viven en secretos; la UI solo guarda organismo, proveedor, IDs de carpeta y automático.
>
> **Enmiendas (David, 2026-12-17) — ADR D10–D12:** (1) desplegar trámites asociados; (2) acceso **híbrido** por conexión — identidad FLITO **o** credenciales propias del proveedor (cifradas en catálogo); (3) sin selector de conceptos — OCR clasifica.

---

## 0. Oficio (antes de dibujar)

| Pregunta | Respuesta |
|---|---|
| ¿Qué vino a hacer? | Dar de alta o mantener una **conexión Drive** por organismo, listar PDFs de esa carpeta, procesar (manual o automático) y ver el resultado. |
| ¿Qué se ve primero? | El **catálogo de conexiones** (organismo + proveedor + estado) y, al elegir una, los **archivos PDF** de esa carpeta con la acción de procesar. |
| Primaria | **Una** por superficie activa (§2.2). Nunca «Nueva conexión» + «Procesar» compitiendo en el mismo encabezado. |
| ¿Qué se calla? | Valor en claro de JSON SA / client_secret tras guardar, kill-switch env, hashes técnicos, `graph_item_id` crudo, stack OCR. (Alta en modo propias: sí se pegan una vez; luego solo «configurada».) |
| Vacío / error con siguiente paso | Sí (§2.5). |
| Efectos vistosos | No. Hover sutil + `flit-focus`. Interruptor = `FlitSwitch` (kit). |
| Distinto de Outlook | Outlook = OAuth delegado + buzón. Aquí = carpeta compartida + IDs + Probar acceso. |

**Flujo acordado (intake D1–D9):**

1. Ops pide a la secretaría compartir la carpeta con la identidad FLITO (SA Google o app Entra).
2. En **Drives y secretarías** → **Nueva conexión** → organismo + proveedor + IDs/enlace → Guardar → **Probar acceso** (sin claves ni conceptos).
3. Día a día: elige la conexión → lista PDFs → procesa a mano; el OCR clasifica y asocia.
4. Opcional: enciende **Automático** por conexión (hora fija **o** intervalo); primer encendido marca visto lo existente y solo procesa lo nuevo.
5. En **Archivos** / **Historial**, un PDF con trámites abre una **modal** (no acordeón en la tabla) con el detalle del archivo y la lista de trámites. Cada trámite con placa tiene **Ver trámite** → `/flito/tramites?placa=…` (otra pestaña).

---

## 1. Rutas, PageSlug, menú y permisos

| | Valor propuesto |
|---|---|
| Ruta SPA | `/flito/drives-secretarias` |
| `PageSlug` | `flito_drives_secretarias` → «Operaciones — Drives y secretarías» |
| Registro | `App.tsx` `lazy()` + `hasPage` / `ProtectedRoute page="flito_drives_secretarias"` |
| Menú (`navEntradas.ts`) | sección `operaciones`, rótulo **«Drives y secretarías»**, keywords: drive google onedrive secretaria organismo carpeta derechos impuestos |
| Grupo permisos UI | `PAGE_GROUPS` → Operaciones (junto a derechos / impuestos) |
| Ícono cabecera | clave nueva `flito-drives-secretarias` en MAPA **o** reutilizar glifo carpeta/drive existente si hay uno cercano (pregunta §8) |
| Miga | `miga={[{ etiqueta: 'Operaciones' }, { etiqueta: 'Drives y secretarías' }]}` |

### Capacidades (UI por `hasFuncion`, nunca por rol)

| Capacidad (árbol propuesto) | Qué habilita | Sin ella |
|---|---|---|
| `ver` | Ver catálogo, archivos e historial | `ProtectedRoute` corta la ruta |
| `crear` | **Nueva conexión** + Guardar alta | Sin botón (no muerto) |
| `editar` | Editar IDs/conceptos/etiqueta + Guardar | Solo lectura de ficha |
| `probar` | **Probar acceso** | Sin botón |
| `procesar` | Procesar PDF(s) manual | Sin botones de procesar |
| `automatico` | Switch + modo hora/intervalo | Switch oculto o solo lectura |

> Nombres exactos del árbol los fija architecture/shared-types; la UX exige **separar** ver / crear-editar / procesar / automático para no forzar «todo o nada».

---

## 2. Página «Drives y secretarías»

### 2.1 Análogas y qué se copia

| Análoga | Qué se copia |
|---|---|
| **Envío de soportes · Config** (#14712) | Config con estado: `Fichas` + `StatusChip` + edición; `InlineAlert` para fallos persistentes |
| **Comprobantes desde Outlook** (#15147) | Contenedor `max-w-[1600px]`, `PageHeaderCard`, `FlitEmpty`, toast `kit-aviso`, modal `kit-modal`, tabla `kit-tabla-flit` — **no** el OAuth |
| **Procesos automáticos** | Interruptor `FlitSwitch` + copy de encendido/apagado; aviso persistente si el cron global está off (ops) |
| **Derechos / Impuestos** | Tono tutea; resultado de procesar en copy de producto (asocia / bolsa), no telemetría OCR |

### 2.2 Primaria por superficie

| Superficie | Condición | Primaria | Secundarias |
|---|---|---|---|
| Página · **vacío** | 0 conexiones | **Nueva conexión** (header o empty) | — |
| Página · **catálogo** | ≥1 conexión, detalle sin dirty | **Nueva conexión** (header) | En fila/detalle: Probar acceso, Editar, Procesar… |
| Detalle · pestaña **Archivos** | Hay PDF no procesados / selección | **Procesar seleccionados** si hay checks; si no, **Procesar nuevos** | Actualizar listado (`ghost`/`secondary sm`) |
| Detalle · **Automático** dirty | Cambió switch o frecuencia | **Guardar automático** | Cancelar cambios (`ghost`) |
| Modal **Nueva / Editar** | Form abierto | **Guardar conexión** | Cancelar; tras guardar → **Probar acceso** en detalle |
| Página · **error carga** | Fallo GET catálogo | **Reintentar** | — |
| Conexión · **sin acceso** | Probar falló / listar 403 | Primaria del aviso: **Probar acceso** de nuevo | Editar IDs |

**Regla:** la primaria del **header** es **Nueva conexión** cuando el catálogo existe o está vacío. La primaria de **procesar** vive en el bloque del detalle (no se duplica en el header). Con modal abierto, solo manda la primaria del modal.

### 2.3 Layout (pantalla única)

**Escritorio (≥ `lg`):** dos columnas.

```
┌ PageHeaderCard ……………………………… [ Nueva conexión ] ─┐
├──────────────────┬──────────────────────────────────────┤
│ Catálogo         │ Detalle de la conexión seleccionada  │
│ (lista/tabla)    │ Chip estado · Fichas · Automático    │
│                  │ Pills: Archivos | Historial          │
│                  │ Tabla + acciones                     │
└──────────────────┴──────────────────────────────────────┘
```

**Móvil (&lt; `lg`):** apilado. Primero selector de conexión (lista compacta o `<select>` + cards); debajo el detalle a ancho completo. Barras `flex-wrap`; tablas con scroll del kit.

**Sin** segunda ruta para «detalle». Selección = estado de UI (query opcional `?c=<id>` para deep-link; no PII).

### 2.4 Árbol de componentes

```
div.mx-auto.flex.max-w-[1600px].flex-col.gap-5.lg:gap-6
  PageHeaderCard
    title="Drives y secretarías"
    icono="flito-drives-secretarias"  // o glifo carpeta
    miga=[Operaciones, Drives y secretarías]
    subtitle="Conecta carpetas compartidas de secretarías (Google o OneDrive) para listar y procesar PDF de derechos e impuestos."
    actions=
      [has crear] GradientButton primary «Nueva conexión»
  div.space-y-2.empty:hidden
    [? kill-switch global off] InlineAlert warn (solo lectura ops)
    [conexión seleccionada sin acceso] InlineAlert danger + Probar acceso
  [cargando] PageContentSkeleton
  [error] InlineAlert danger + Reintentar
  [vacío] FlitEmpty + Nueva conexión
  [lleno] div.grid.lg:grid-cols-[minmax(280px,360px)_1fr].gap-5
    section aria-labelledby="titulo-catalogo"
      h2#titulo-catalogo «Conexiones»
      FlitTable o lista seleccionable (organismo · proveedor · estado · auto)
    section aria-labelledby="titulo-detalle"  // si hay selección
      h2 + StatusChip + proveedor
      Fichas (carpeta / conceptos / último acceso / automático)
      bloque Automático (FlitSwitch + modo hora|intervalo) si has automatico
      FlitPillGroup Archivos | Historial
      [Archivos] tabla PDF + checkboxes + Procesar…
      [Historial] tabla resultados
  FlitModal «Nueva conexión» / «Editar conexión»
  FlitModal confirma «Apagar automático» (opcional si el apagado es inmediato sin dirty)
```

### 2.5 Copy de estados (español, tutea)

| Estado | Título / cuerpo | CTA |
|---|---|---|
| Cargando | Esqueleto: cabecera + 2 columnas (lista + card) | — |
| Error carga | **No se pudo cargar el catálogo de Drives.** Comprueba la conexión e inténtalo de nuevo. | Reintentar |
| Vacío | **Aún no hay conexiones.** Da de alta la carpeta compartida de una secretaría (Google o OneDrive). La secretaría debe compartirla antes con la identidad de FLITO. | Nueva conexión |
| Catálogo sin selección | Lista a la izquierda; derecha: **Elige una conexión** para ver sus archivos. | — |
| Archivos vacío (carpeta OK) | **No hay PDF en esta carpeta.** Cuando la secretaría suba soportes, aparecen aquí. | Actualizar listado |
| Archivos · filtro/proceso vacío | **No hay PDF nuevos por procesar.** | — |
| Historial vacío | **Todavía no hay procesamientos en esta conexión.** Procesa un PDF o espera al automático. | Ir a Archivos (ghost) |
| Probar acceso OK | Toast: «Acceso correcto. Se listaron N archivos.» (N ≥ 0) | — |
| Probar acceso fallo | Aviso en detalle: **FLITO no pudo leer esta carpeta.** Revisa que esté compartida con la identidad de FLITO y que los IDs sean correctos. | Probar acceso / Editar |
| Guardar conexión OK | Toast: «Conexión guardada.» | — |
| Procesar OK (parcial) | Toast: «Se procesaron X de Y PDF.» + si fallos, aviso en historial (no volcado API) | — |
| Procesar error total | Toast error: «No se pudo procesar. Revisa el historial e inténtalo de nuevo.» | — |
| Automático ON (primer vez) | Toast: «Automático encendido. Lo que ya estaba en la carpeta se marca como visto; solo se procesará lo nuevo.» | — |
| Automático OFF | Toast: «Automático apagado en esta conexión.» | — |
| Guardar frecuencia OK | Toast: «Frecuencia guardada.» | — |
| Identidad global ausente (503) | **Google Drive / OneDrive no está disponible en este ambiente.** Avisa a quien administra FLITO. | Sin Nueva conexión Google/OneDrive según proveedor caído |

### 2.6 Catálogo (lista)

**Columnas / fila (lo que decide «abro esta»):**

| Visible | Contenido |
|---|---|
| Organismo | Nombre + código DIVIPOLA en meta (`Medellín · 05001`) |
| Proveedor | Chip o texto: **Google** / **OneDrive** |
| Estado | `StatusChip`: **Activa** · **Pausada** · **Sin acceso** (último Probar/listar falló) |
| Automático | Texto corto «Auto · 06:00» / «Auto · cada 2 h» / «Manual» |

Fila seleccionada: velo `--flit-bg-hover` / `--flit-bg-app` + `aria-selected="true"`. Clic = selecciona (no navega a otra ruta).

Acciones en fila (opcional `sm`): menú «⋯» o botones contorno **Editar** — no primarias.

**Qué no va en la fila:** folder IDs largos, secretos, conteo OCR.

### 2.7 Detalle · Fichas y acciones

**Fichas (`Bloques.Fichas`):**

| Ficha | Ejemplo |
|---|---|
| Carpeta | Truncar ID o etiqueta amigable; ayuda «Google · folder …abc» / «OneDrive · sitio + carpeta» |
| Conceptos | Derechos · Impuestos (o uno solo) |
| Último acceso | «Hace 12 min» / «Nunca» / «Falló hace 1 h» |
| Automático | «Apagado» / «Todos los días a las 06:00» / «Cada 2 horas» |

**Acciones del detalle (secundarias salvo procesar):**

- **Probar acceso** (`secondary`) — siempre visible si `probar`
- **Editar** (`contorno`/`secondary sm`) — abre modal con form
- **Actualizar listado** (`ghost`)

### 2.8 Archivos (PDFs)

Solo PDF (D4). Columnas:

| Columna | Contenido |
|---|---|
| (check) | Selección múltiple; «Seleccionar todos» en cabecera |
| Nombre | `recibo-ABC123.pdf` |
| Modificado | Fecha relativa o absoluta corta |
| Tamaño | `245 KB` |
| Estado | **Nuevo** · **Visto** · **Procesado** · **Error** (chip o texto) |

Primaria del bloque:

- Con ≥1 check → **Procesar seleccionados**
- Sin check → **Procesar nuevos** (solo estado Nuevo; si no hay nuevos, botón deshabilitado + `aria-disabled` + ayuda)

**No** previsualizar PDF en v1 (fuera). Clic en nombre no abre blob en UI salvo que architecture entregue URL firmada — pregunta §8 (recomendación: sin preview en v1).

**Detalle en modal (Archivos e Historial, D11 — decisión David 2026-12-17):** la fila **no** es acordeón. El conteo de trámites (o «Ver N trámites») abre `FlitModal` con:

1. **Detalle del archivo** — nombre (título del modal), tamaño, modificado/cuándo, clasificación OCR, estado/resultado, conteo.
2. **Trámites asociados** — lista scrolleable (placa · id FLIT · concepto · resultado). Cada ítem con placa: **Ver trámite** → `/flito/tramites?placa=<placa>` (otra pestaña; `hrefVerTramite`). Sin placa: «Sin enlace». Consolidado = N filas.

Primaria del modal: **Cerrar** (secundaria). Una sola modal a la vez (no apilar con Nueva conexión).

### 2.9 Historial / lo procesado

Misma sección, pill **Historial**:

| Columna | Contenido |
|---|---|
| Cuándo | Fecha/hora |
| Archivo | Nombre PDF |
| Resultado | **OK** · **Parcial** · **Error** (chip) |
| Resumen | Una frase: «Asociado a trámite» / «No se encontró trámite» / «PDF ilegible» — **nunca** stack ni `e.message`; sin «bolsa descontada» en la lista |

Misma **modal** de detalle (no acordeón) al pulsar «Ver N trámites». Sin PII en la URL de esta pantalla (solo `placa` al saltar a Gestión Trámites).

### 2.10 Automático por conexión (D9)

Bloque bajo las fichas (o ficha expandida):

1. **`FlitSwitch`** etiquetado «Procesar en automático» (`aria-checked` + texto Encendido/Apagado).
2. Si ON: elegir modo con radios o pills:
   - **Hora fija** → `<input type="time">` + ayuda «Hora Colombia (America/Bogota).»
   - **Intervalo** → número + unidad (horas; mínimo a fijar en ADR, propuesta UX: mín. 1 h) + ayuda «No más frecuente que el mínimo para no disparar OCR de más.»
3. Copy al primer ON (toast + línea de ayuda persistente la primera vez): marcar visto lo existente; solo lo nuevo.
4. Kill-switch global env: si off, `InlineAlert warn` en página: **El procesamiento automático está pausado en el servidor.** Los switches por conexión se ven pero no corren hasta que ops lo reactive. No sustituye el switch por fila.

Dirty: cambia switch o campos → aparece **Guardar automático** (primaria del bloque). Alternativa aceptable (pregunta §8): switch guarda al instante (como Procesos automáticos) y solo la hora/intervalo pide Guardar.

**Recomendación UX:** switch **inmediato** (toast) + hora/intervalo con **Guardar** si dirty — calca Procesos automáticos / Vigencia SOAT.

### 2.11 Alta / edición (modal) — sin OAuth · acceso híbrido

`FlitModal` título **Nueva conexión** / **Editar conexión**.

Campos comunes (todos con `<label>`):

| Campo | UI |
|---|---|
| Organismo | Select searchable de organismos FLITO (código + nombre) |
| Proveedor | Radios: **Google Drive** · **OneDrive** |
| Cómo accede FLITO | Radios: **Identidad de FLITO** · **Credenciales que entrega la secretaría / proveedor** |
| Etiqueta (opcional) | Texto corto («Soportes Palmira») |
| Carpeta | Según proveedor (abajo) |

**Sin** checkboxes de conceptos (D10): el OCR clasifica cada PDF.

#### Carpeta por proveedor

| Proveedor | UI |
|---|---|
| **Google** | Input ID o enlace; ayuda: «Pega el ID o el enlace de la carpeta…» |
| **OneDrive** | Input enlace **o** site / drive / item (propuesta: un campo enlace + resolución al guardar; si falla, campos ID) |

#### Credenciales propias — **formularios distintos** (no unificar)

Visible solo si modo = credenciales propias. Al cambiar proveedor se **intercambia** el bloque (no se muestran campos ajenos).

| Proveedor | Campos | Ayuda |
|---|---|---|
| **OneDrive** | Id. de inquilino (`tenant`) · Id. de aplicación (`client_id`) · Secreto de cliente (`password`) | App-only Graph Files; secreto no se re-muestra tras guardar |
| **Google** | Textarea **JSON de la cuenta de servicio** (pegar completo) | Usa `client_email` + `private_key`; **no** pedir tenant/client_secret Entra |

Aviso info (identidad FLITO) / warn (propias): las propias van cifradas en la conexión; no a gitops.

Botones: **Cancelar** · **Guardar conexión** (primaria).

Tras Guardar OK: cierra modal, selecciona la fila, toast, y foco en **Probar acceso** (pregunta §8; recomendación: **sí auto-probar** una vez tras alta).

**Prohibido en el modal:** botones «Conectar con Google/Microsoft», pantallas OAuth, password de usuario de secretaría, mezclar campos Google↔OneDrive en el mismo bloque.

### 2.12 Wireframes ASCII

#### A · Vacío

```
┌ PageHeaderCard ──────────────────────────────────────── [ Nueva conexión ] ─┐
│ Operaciones › Drives y secretarías                                          │
│ Drives y secretarías                                                        │
│ Conecta carpetas compartidas de secretarías (Google o OneDrive)…            │
└─────────────────────────────────────────────────────────────────────────────┘

┌ FlitEmpty ──────────────────────────────────────────────────────────────────┐
│  (disco carpeta)                                                            │
│  Aún no hay conexiones.                                                     │
│  Da de alta la carpeta compartida de una secretaría…                        │
│                         [ Nueva conexión ]                                  │
└─────────────────────────────────────────────────────────────────────────────┘
```

#### B · Catálogo + archivos (día a día)

```
┌ Header ──────────────────────────────────────────────── [ Nueva conexión ] ─┐
├─ Conexiones ──────────┬─ Medellín · 05001 ──────────────────────────────────┤
│ ● Medellín  OneDrive  │ StatusChip Activa · OneDrive                        │
│   Auto · 06:00        │ [ Probar acceso ]  [ Editar ]                       │
│   Palmira   Google    │ Fichas: Carpeta · Conceptos · Último acceso · Auto  │
│   La Calera Google    │ Automático [ON]  Hora fija [06:00]                  │
│                       │ ( Archivos ) ( Historial )                          │
│                       │ ☑ recibo-a.pdf  Nuevo   12 KB                       │
│                       │ ☐ consolidado.pdf Nuevo  1.2 MB                     │
│                       │              [ Actualizar ] [ Procesar seleccionados ]│
└───────────────────────┴─────────────────────────────────────────────────────┘
```

#### C · Modal nueva conexión

```
┌ Nueva conexión ────────────────────────────────────── ✕ ─┐
│ Organismo        [ Medellín (05001)            ▾ ]       │
│ Proveedor        ( ) Google Drive  (•) OneDrive          │
│ Conceptos        [x] Derechos  [x] Impuestos             │
│ Enlace o IDs     [ https://… / siteId…          ]        │
│ Etiqueta         [ Soportes Medellín            ]        │
│                                                          │
│                    [ Cancelar ]  [ Guardar conexión ]    │
└──────────────────────────────────────────────────────────┘
```

#### D · Sin acceso

```
┌ InlineAlert danger ─────────────────────────────────────────────────────────┐
│ FLITO no pudo leer esta carpeta.                                            │
│ Revisa el compartido con la identidad FLITO y los IDs.                      │
│                                              [ Probar acceso ]              │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.13 Responsive (&lt; lg)

- Header: **Nueva conexión** a ancho completo bajo el título.
- Catálogo: lista vertical a ancho completo; al elegir, scroll al detalle.
- Fichas: `grid-cols-1 sm:grid-cols-2`.
- Switch + campos de hora: apilan; Guardar full-width.
- Tabla archivos: scroll horizontal kit; checks usables (área ≥ 44px táctil).
- Modal: acciones en columna.

### 2.14 Accesibilidad

- Todo input con `<label>` asociado.
- Lista de conexiones: `role="listbox"` o tabla con fila `aria-selected`; teclas ↑↓ + Enter.
- `FlitSwitch` con `aria-checked` y label visible «Procesar en automático».
- Checks de archivos: `<label class="sr-only">` o `aria-label` por fila («Seleccionar recibo-a.pdf»).
- Chips: texto «Activa» / «Sin acceso» — el color no es la única señal.
- Modal: foco atrapado; Esc cierra; foco inicial en primer campo; al cerrar vuelve a Nueva conexión / Editar.
- Toasts `aria-live="polite"`; avisos de sin acceso `role="alert"`.
- Contraste ≥ 4.5:1; danger con `--flit-danger-ink` / tokens kit.
- Orden de foco: avisos → header → catálogo → detalle (fichas → automático → pills → tabla → primaria procesar).

---

## 3. Flujos (paso a paso)

### 3.1 Alta

1. Clic **Nueva conexión**.
2. Completa organismo, proveedor, conceptos, IDs/enlace.
3. **Guardar conexión** → toast → fila seleccionada.
4. **Probar acceso** (auto o manual, §8) → listado o aviso sin acceso.
5. Si sin acceso: corregir compartido en Drive **fuera** de FLITO → Editar IDs si hace falta → Probar de nuevo.

### 3.2 Listar y procesar manual

1. Selecciona conexión.
2. Pill Archivos → **Actualizar listado** si hace falta.
3. Marca PDF o usa **Procesar nuevos**.
4. Feedback toast + filas pasan a Procesado / Error; Historial se alimenta.

### 3.3 Automático

1. Enciende switch → toast primer ON (marcar visto).
2. Elige hora fija o intervalo → **Guardar** si aplica.
3. Cron (backend) respeta switch + kill-switch global.
4. Historial muestra corridas automáticas con mismo copy que manual.

### 3.4 Editar / pausar conexión

- **Editar:** modal con mismos campos; Guardar; Probar acceso recomendado si cambiaron IDs.
- **Pausada (catálogo):** estado de negocio opcional (deshabilitar procesar sin borrar). Si v1 solo tiene Activa/Sin acceso, **Pausada** = apagar automático + no ofrecer Procesar (pregunta §8). Recomendación: chip **Pausada** = flag `activa=false` en catálogo (secundaria «Pausar conexión» en Editar).

---

## 4. Notificaciones

| Hecho | Patrón |
|---|---|
| Guardó / probó OK / procesó / auto ON·OFF | Toast cerrable, una frase |
| Sin acceso a carpeta / kill-switch global | **Aviso en página** (persistente) |
| Error de campo en modal | En línea |
| Error carga catálogo | InlineAlert + Reintentar |

---

## 5. Tokens y componentes (inventario para jiwoon)

| Pieza | Kit |
|---|---|
| Cabecera | `PageHeaderCard` |
| Avisos | `InlineAlert` (+ acción móvil tipo AvisoConAccion) |
| Chip estado | `StatusChip` (Activa / Pausada / Sin acceso) |
| Fichas | `Bloques.Fichas` / patrón Config envíos |
| Interruptor | `FlitSwitch` |
| Vacío | `FlitEmpty` |
| Tabla | `FlitTable` / `FlitTh` / `FlitTr` |
| Pills | `FlitPillGroup` |
| Modal | `FlitModal` |
| Inputs | `flitInp` + label |
| Botones | `GradientButton` / `claseBoton` (`flitBtnPrimary` / Secondary / ghost) |
| Toast | `ToastFlito` |
| Esqueleto | `PageContentSkeleton` |
| API | solo `src/lib/api.ts` |

---

## 6. Decisiones y descartes

| Decisión | Elegida | Descartada |
|---|---|---|
| Auth | Modelo A: IDs + Probar acceso | OAuth «Conectar Google/OneDrive» (Outlook) |
| Pantalla | Una sola con catálogo + detalle | Wizard multi-ruta / bandeja separada |
| Primaria header | Nueva conexión | Procesar en header |
| Automático | Switch por conexión + hora **o** intervalo | Solo cron global; solo intervalo |
| Primer ON | Marcar visto sin procesar (molde `barrerDrive`) | Reprocesar histórico al encender |
| Preview PDF | No en v1 | Visor embebido |
| Mezcla Outlook | Cero | Misma pantalla / mismo PageSlug |

---

## 7. Fuera de alcance (UX v1)

- OAuth delegado / «Conectar con Microsoft» para Drives.
- JPEG/PNG; multi-carpeta anidada.
- Mezclar con Épica #15147.
- Secretos **globales** de identidad FLITO desde la UI (siguen en gitops). Credenciales **propias por conexión** sí van en el modal (cifradas; formularios distintos Google vs OneDrive).
- Features/HUs en ADO (este entregable no las abre).

---

## 8. «ok» humano — **aprobado** (David, 2026-12-17)

Preguntas §8 cerradas con las propuestas de la tabla (Sí / Solo menú / auto-Probar / switch inmediato / Pausada / rótulos / PageSlug / sin preview PDF).

**Ajustes post-maqueta aceptados el mismo día:**
- Credenciales propias: formularios **distintos** OneDrive vs Google.
- Detalle de archivo/trámites en **modal** (no acordeón).
- Copy de trámites: **sin** «Bolsa descontada» en lista/resumen.

**HARD-STOP:** Features / HUs / Bugs solo con pedido explícito (este entregable UX no los abre).

---

## 9. Capturas Playwright (2026-12-17)

Entorno vía Playwright MCP + `python3 -m http.server` sobre `docs/ux/mockups/`. **No** SIN-ENTORNO.

| Archivo | Vista |
|---|---|
| `epica-15149-drives-catalogo-1366-claro.png` | Catálogo + archivos (conteo abre modal; sin acordeón) |
| `epica-15149-drives-detalle-archivo-1366-claro.png` | Modal detalle archivo + trámites + Ver trámite |
| `epica-15149-drives-catalogo-375-claro.png` | Idem móvil (apilado) |
| `epica-15149-drives-vacio-1366-claro.png` | Vacío · Nueva conexión |
| `epica-15149-drives-vacio-375-claro.png` | Idem móvil |
| `epica-15149-drives-alta-1366-claro.png` | Modal alta identidad FLITO (sin secretos) |
| `epica-15149-drives-alta-credenciales-1366-claro.png` | Credenciales propias **OneDrive** (tenant + client_id + secret) |
| `epica-15149-drives-alta-credenciales-google-1366-claro.png` | Credenciales propias **Google** (JSON SA; formulario distinto) |
| `epica-15149-drives-alta-credenciales-375-claro.png` | Credenciales propias móvil |
| `epica-15149-drives-sin-acceso-1366-claro.png` | Aviso Sin acceso + Probar acceso |
| `epica-15149-drives-historial-1366-claro.png` | Historial · detalle + Ver trámite por placa |
| `epica-15149-drives-auto-dirty-1366-claro.png` | Automático dirty · Guardar automático |

Maqueta: [`mockups/epica-15149-drives-maqueta.html`](mockups/epica-15149-drives-maqueta.html) (`?vista=…`).

---

## 10. HANDOFF

```
HANDOFF
  Agente: adiris
  Modo: full
  Resultado: OK (§8 aprobado 2026-12-17)
  Épica: #15149
  Features/HUs: NO se abren
  Spec: docs/ux/epica-15149-drives-secretarias.md
  Maqueta: docs/ux/mockups/epica-15149-drives-maqueta.html
  Capturas: PNG bajo docs/ux/mockups/epica-15149-drives-*.png
  PageSlug: flito_drives_secretarias
  Ruta: /flito/drives-secretarias
  Menú: Operaciones · «Drives y secretarías»
  Modelo: A + híbrido D12; modal detalle archivo; sin «Bolsa descontada» en UI de trámites
  Primarias: Nueva conexión (header) · Procesar en detalle · Guardar en modal/auto
  Siguiente: Paso 0 flit-flujo-local → impl sobre Épica (sin Features/HUs)
  ADO Discussion UX: opcional (hilo pide «sí» para escribir)
  Commits: no (salvo que el hilo lo pida)
```
