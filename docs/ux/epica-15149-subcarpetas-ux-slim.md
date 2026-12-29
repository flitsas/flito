# UX slim · Épica #15149 · Subcarpetas en la pestaña Archivos (Drives y secretarías)

Autora: adiris · Modo: **slim** (extensión de `PanelArchivos` / `DetalleConexion` / `PanelHistorial`) · Tono de la pantalla: **tú** (ficha de ayuda: **usted**).
Fuentes leídas: `docs/ux/_principios-flito.md`, `PanelArchivos.tsx`, `DetalleConexion.tsx`, `PanelHistorial.tsx`, `AutomaticoConexion.tsx`, kit (`flitPageKit` `FlitTable`, `Miga`, `FlitSwitch`, `FiltroSegmentado`, `CampoFiltro`, `PanelFiltros`, `Paginacion`), ficha `flito_drives_secretarias.md`, capturas `01-1366-claro-activa.png` y `04-375-claro-desactivada.png`.

---

## 0. Qué vino a hacer el usuario y qué se ve primero

**Trabajo de la visita:** llegar a la carpeta del mes que toca (o a la que el automático no cubre), ver qué PDF están nuevos o con error y procesarlos. A veces, decirle al automático que no lea una carpeta.

**Qué se ve primero:** dónde estoy (migas) y la acción de esa carpeta (**Procesar**). Después, las subcarpetas para seguir bajando, y la lista de PDF con su estado.

**Dirección:** la pestaña se comporta como un explorador de carpetas **sobrio**: la navegación (migas + subcarpetas) y el trabajo (PDF + Procesar) se separan visualmente porque son trabajos distintos. Nada de árbol lateral, iconografía de Drive ni vistas de cuadrícula de archivos: FLITO no es un cliente de Drive, es una bandeja de PDF por procesar que sabe dónde está cada uno. El alcance del automático se dice **solo donde cambia algo** (franja de la carpeta y chip «Excluida»), nunca como una etiqueta repetida en cada fila.

---

## 1. Decisión a tomar: ¿subcarpetas como filas de la tabla o bloque separado?

| | **A. Filas propias arriba en la misma tabla** | **B. Bloque «Subcarpetas» encima de la tabla de PDF** (recomendada) |
|---|---|---|
| Pros | Patrón conocido de Drive/Explorador. Una sola superficie. | Navegar y procesar no se mezclan. La tabla de PDF queda limpia: casilla, fecha, tamaño y estado siempre tienen valor. Filtro, búsqueda, paginación y «Seleccionar todos» actúan solo sobre PDF, sin excepciones. En móvil las carpetas no se convierten en tarjetas con campos vacíos. |
| Contras | Columnas vacías (fecha, tamaño, estado, casilla) en cada carpeta. ¿El filtro «Con error» esconde carpetas? ¿Cuentan en las 25 por página? «Seleccionar todos» tiene que saltarlas. En móvil (modo tarjetas del kit) cada carpeta es una tarjeta con 4 rótulos sin valor. | Un bloque más en la pestaña. Con muchas subcarpetas (p. ej. por día) hace falta «Ver todas». |

**Recomendación: B.** Las estructuras reales son «año → mes» o «mes»: en la raíz hay pocas carpetas (años) y casi ningún PDF suelto; dentro del mes hay PDF y ninguna subcarpeta. El bloque separado es corto en la práctica y deja a la tabla un solo trabajo. **Los wireframes siguen B**; si el humano elige A, el resto del documento sigue valiendo salvo §3 (bloque) y la nota de selección.

---

## 2. Wireframes

Ancho de referencia escritorio: tarjeta de detalle a 1366 px (contenido ≈ 870 px). Lo que está por encima de las pestañas (cabecera, fichas, bloque Automático) **no cambia**, salvo el texto de ayuda del automático (§6.1).

### (a) Raíz con subcarpetas y PDF sueltos — escritorio

```
 ( Archivos )  Historial                                              <- FlitPillGroup existente
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Carpeta raíz                                        [Actualizar listado]  [Procesar nuevos (2)] │  <- fila 1: migas + acciones
│ [🔍 Buscar PDF por nombre                ]   Estado  (Todos) Nuevos Procesados Con error Vistos │  <- fila 2: filtros de PDF
└───────────────────────────────────────────────────────────────────────────────────────────┘
 Procesa los nuevos de esta página. No entra en las subcarpetas.                    (ayuda, xs)

 Subcarpetas (3)                                                               <- h4 xs semibold
 ┌──────────────────────────┐ ┌──────────────────────────┐ ┌──────────────────────────┐
 │ ▸ 2026                 › │ │ ▸ 2025      [Excluida] › │ │ ▸ 2024                 › │
 └──────────────────────────┘ └──────────────────────────┘ └──────────────────────────┘

 PDF en esta carpeta
 ┌───────────────────────────────────────────────────────────────────────────────────────┐
 │ ☐  NOMBRE                        MODIFICADO              TAMAÑO    ESTADO              │ <- encabezado fijo
 │───────────────────────────────────────────────────────────────────────────────────────│
 │ ☐  recibo-demo.pdf               16 de dic de 2026…      240 KB    (Nuevo)             │
 │ ☐  liquidacion-0412.pdf          15 de dic de 2026…      1,2 MB    (Nuevo)             │
 │ ☐  consolidado-nov.pdf           30 de nov de 2026…      3,4 MB    (Procesado) [Ver detalle] │
 └───────────────────────────────────────────────────────────────────────────────────────┘
```

- `▸` = glifo de carpeta del kit (`IconoGlifo`/`Icono`, decorativo, `aria-hidden`). `›` = chevron de «entrar».
- En la raíz **no** hay franja de alcance (el bloque Automático de arriba ya lo explica) ni interruptor de exclusión.
- Raíz con solo carpetas (caso habitual «por año»): la tabla se cambia por la línea de §4.3 «sin PDF sueltos»; la fila 2 de filtros se oculta.

### (b) Dentro de una subcarpeta de nivel 2 **excluida** — escritorio

```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Carpeta raíz › 2026 › Diciembre                    [Actualizar listado]  [Procesar nuevos (7)] │
│ [🔍 Buscar PDF por nombre                ]   Estado  (Todos) Nuevos Procesados Con error Vistos │
└───────────────────────────────────────────────────────────────────────────────────────────┘
┌ franja de carpeta (borde --color-border, radio 9px, p-3; como el bloque Automático) ──────────┐
│ [■■ ON]  No leer en automático                                                             │
│ El automático no lee esta carpeta. Puedes procesar sus PDF a mano.                          │
└───────────────────────────────────────────────────────────────────────────────────────────┘

 PDF en esta carpeta
 ┌───────────────────────────────────────────────────────────────────────────────────────┐
 │ ☐  NOMBRE                        MODIFICADO              TAMAÑO    ESTADO              │
 │ ☐  secretaria-1201.pdf  …                                          (Nuevo)             │
 │ …  (25 filas; la caja mide como máximo min(36rem, 60vh) y hace scroll por dentro)      │
 └───────────────────────────────────────────────────────────────────────────────────────┘
 Mostrando 1–25 de 61 PDF                                     [‹ Anterior]  2 / 3  [Siguiente ›]  <- Paginacion
```

- Nivel 2 sin subcarpetas: no se pinta el bloque «Subcarpetas» (ni un vacío para él).
- Si Diciembre tuviera subcarpetas (nivel 3), el bloque lleva **una** línea encima, no un chip por carpeta: «El automático no llega a estas subcarpetas: sus PDF se procesan a mano.»
- Misma carpeta **no excluida**: interruptor en OFF y texto «El automático lee esta carpeta.»

### (c) Subcarpeta de nivel 3 (fuera del alcance del automático)

```
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ Carpeta raíz › 2026 › Diciembre › Semana 1         [Actualizar listado]  [Procesar nuevos (4)] │
│ [🔍 Buscar PDF por nombre                ]   Estado  (Todos) Nuevos Procesados Con error Vistos │
└───────────────────────────────────────────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ (i) El automático no llega a esta carpeta: está a más de 2 niveles de la carpeta raíz.      │
│     Procesa sus PDF a mano.                                                                 │
└───────────────────────────────────────────────────────────────────────────────────────────┘
 PDF en esta carpeta  … (tabla igual que en b)
```

- Sin interruptor (no hay nada que excluir). La franja es texto, `role` ninguno (es contenido estático de la carpeta, no un aviso que aparece).
- Igual a 4, 5… niveles: sin límite de profundidad; el texto no cambia.

### (d) La barra — anatomía y comportamiento

```
 fila 1 (navegación + acciones de ESTA carpeta)       justify-between, flex-wrap, gap-2, items-center
 ┌ MigaCarpeta (flex-1, min-w-0) ──────────────────┐   ┌ acciones (flex, gap-2, shrink-0) ──────────┐
 │ Carpeta raíz › 2026 › Diciembre                 │   │ [Actualizar listado]  [Procesar nuevos (7)] │
 └─────────────────────────────────────────────────┘   └─────────────────────────────────────────────┘
 fila 2 (filtros de la lista de PDF)                  flex-wrap, gap-2, items-center
 ┌ búsqueda (flex-1, min-w-[14rem], max-w-[22rem]) ┐   ┌ FiltroSegmentado «Estado» ─────────────────┐
 │ 🔍 Buscar PDF por nombre                        │   │ (Todos) Nuevos Procesados Con error Vistos │
 └─────────────────────────────────────────────────┘   └────────────────────────────────────────────┘
```

- **Una altura de control:** todo a `h-10` — botones (`GradientButton` ya es `h-10`), chips de `FiltroSegmentado` (`h-10 min-h-0`), búsqueda `.control` con `h-10 min-h-0` (el `.control` del kit trae `min-height: 44px`: anularlo solo aquí con utilidades, no tocar la clase global).
- **Primaria única:** `Procesar …` es la única `GradientButton` sólida; `Actualizar listado` sigue `variant="ghost"`.
- **Etiqueta de la primaria:** sin casillas → `Procesar nuevos (N)` con N = nuevos de la página visible; con casillas → `Procesar seleccionados (N)` (como hoy). N=0 → deshabilitado con ayuda.
- **Búsqueda:** en el servidor (la lista pagina en el servidor), con espera de 350 ms al teclear; `Escape` borra. Solo en la carpeta actual, no recursiva. **El término va en el cuerpo de la petición, no en la query** (los nombres de PDF de secretarías suelen llevar placa o cédula → cuasi-PII, regla 14 de `AGENTS.md`). Nota para `architecture-agent`/`danny`.
- **Estado:** `Todos · Nuevos · Procesados · Con error · Vistos` (mapeo §4.5). En servidor.
- **Al cambiar de carpeta:** se reinician búsqueda, página y selección; **el filtro de Estado se conserva** (quien caza errores recorre los meses con «Con error» puesto). Siempre está a la vista, así que no es estado oculto.
- **Al cambiar búsqueda o Estado:** página 1 y selección vacía.
- Fila 2 oculta cuando la carpeta no tiene ningún PDF (no hay nada que filtrar).

### (e) Móvil 375 px

```
┌─────────────────────────────────────┐
│ ( Archivos )  Historial              │
│                                      │
│ Carpeta raíz › … › Diciembre         │  <- con >2 tramos se colapsa el medio en «…» (botón)
│ [Actualizar]   [ Procesar nuevos (7)]│  <- primaria flex-1; «Actualizar listado» → «Actualizar»
│ ┌──────────────────────────────────┐ │
│ │ 🔍 Buscar PDF por nombre          │ │  <- ancho completo
│ └──────────────────────────────────┘ │
│ Estado (Todos)(Nuevos)(Procesados)(C▸│  <- una fila, scroll horizontal (comportamiento del kit)
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ [■■ ON] No leer en automático     │ │  <- franja: interruptor + texto apilado
│ │ El automático no lee esta carpeta.│ │
│ │ Puedes procesar sus PDF a mano.   │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Subcarpetas (12)                     │
│ ┌──────────────────────────────────┐ │
│ │ ▸ Semana 1                      › │ │  <- 1 columna, primeras 6
│ │ ▸ Semana 2           [Excluida] › │ │
│ │ …                                 │ │
│ └──────────────────────────────────┘ │
│ [ Ver las 12 subcarpetas ]           │  <- ghost
│                                      │
│ ☐ Seleccionar todos                  │
│ ┌ tarjeta (modo tarjetas-auto) ────┐ │
│ │ ☐                                 │ │
│ │ Nombre      secretaria-1201.pdf   │ │
│ │ Modificado  16 de dic de 2026…    │ │
│ │ Tamaño      240 KB                │ │
│ │ Estado      (Nuevo)               │ │
│ └──────────────────────────────────┘ │
│ … 25 tarjetas como máximo            │
│ 1–25 de 61 PDF   [‹] 1/3 [›]         │
└─────────────────────────────────────┘
```

- **Sin scroll interno en móvil:** por debajo de `lg` la tabla ya es tarjetas (`tarjetas-auto`), el encabezado no existe y una caja con scroll dentro de una página con scroll es una trampa táctil. El tope lo pone la paginación de 25.
- Migas en móvil: si hay más de 2 tramos se muestran `Carpeta raíz › … › <actual>`; «…» es un botón (`aria-label="Mostrar la ruta completa"`, `aria-expanded`) que despliega la ruta entera en línea (envuelve). En escritorio la ruta va completa y envuelve si hace falta.

---

## 3. Componentes

### 3.1 Reutilizados del kit (sin clones)

| Pieza | Componente | Notas |
|---|---|---|
| Pestañas | `FlitPillGroup` / `FlitPillButton` | Sin cambios |
| Acciones | `GradientButton` (primaria y `ghost`) | Sin cambios de API |
| Filtro de estado | `FiltroSegmentado` (`rotulo="Estado"`, `ariaLabel="Filtrar PDF por estado"`) | Ya es `h-10` y hace scroll táctil <768 px |
| Búsqueda | `.control-icono` + `<input class="control" type="search">` + `Icono nombre="buscar"` (el mismo marcado que `PanelFiltros`) | Con `h-10 min-h-0`. No se usa `PanelFiltros` entero: trae botón «Filtros» y panel plegable que aquí sobran |
| Exclusión | `FlitSwitch` | Etiqueta sr-only + texto visible `aria-hidden` (mismo patrón que `AutomaticoConexion`) |
| Marca «Excluida» | `StatusChip tone="draft"` | Gris, ya tiene par oscuro |
| Tabla | `FlitTable`, `FlitTh`, `FlitTr`, `FlitEmpty` | Ver 3.2 |
| Paginación | `Paginacion` (`sustantivo="PDF"`) | Límite 25 |
| Avisos | `InlineAlert` (info/danger), `PanelCargando` / `PanelError` (de `drives/PanelEstado`) | |
| Toasts | `toastOk` / `toastError` (con reintento) | |

### 3.2 Huecos del kit (se cubren **en el kit**, no con un clon local)

1. **`FlitTable` con alto acotado y encabezado fijo.** Hoy no lo soporta. Propuesta: prop aditiva `altoMax?: string` (p. ej. `"min(36rem, 60vh)"`), que solo a partir de `lg`:
   - pone `max-height` + `overflow-y: auto` en el contenedor de scroll que ya existe (el mismo que hace el scroll X);
   - `thead th { position: sticky; top: 0; z-index: 1; background: <el fondo de cabecera actual del kit> }` en `kit-react.css`, con par oscuro;
   - da `tabIndex=0` a la región también cuando desborda en **Y** (hoy solo en X): una región con scroll debe poder recorrerse con teclado;
   - por debajo de `lg` (`tarjetas-auto`) no aplica nada.
   Otras pantallas no cambian: la prop es opcional.
2. **Miga dentro de un panel.** `Miga` no sirve tal cual: siempre antepone «Inicio», usa `<Link>` de rutas y `aria-current="page"`. Propuesta: nuevo `components/flit/MigaCarpeta.tsx` que **reutiliza las clases `.miga` / `.miga__actual`** (mismo aspecto que la miga de la cabecera) con tramos `<button>` y `aria-current="location"`, más el colapso «…» de móvil. Alternativa equivalente: prop `onPaso` + `sinInicio` en `Miga`. Que lo decida `jiwoon` según cuál deja `Miga` más legible; lo que no vale es un `<nav>` ad hoc dentro de `drives/`.
3. **Botón de subcarpeta** (la «tesela»). No hay un equivalente en el kit; es un `<button>` con clases del kit, local a `drives/` (`TeselaCarpeta`), porque es específico de esta pantalla: `flex h-11 w-full items-center gap-2 rounded-[9px] border px-3 text-left text-sm font-semibold transition-colors`, borde `--color-border`, fondo `--color-surface-elevated`, hover `--flit-bg-hover`, `flit-focus`. Rejilla: `grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2`.

### 3.3 Piezas nuevas en `drives/` y sus estados

**`BarraCarpeta`** (filas 1 y 2 de la barra) — estados: normal · cargando (Actualizar y Procesar deshabilitados, migas ya muestran el destino) · procesando (`Procesando…`, `ocupado`, casillas y navegación deshabilitadas: no se cambia de carpeta en mitad de un lote) · pausada (Procesar deshabilitado + ayuda existente).

**`FranjaCarpeta`** (alcance del automático en la carpeta actual):

| Caso | Contenido |
|---|---|
| Raíz | No se pinta |
| Nivel 1–2, incluida, con permiso `gestionar` | Interruptor OFF + «El automático lee esta carpeta.» |
| Nivel 1–2, excluida, con permiso | Interruptor ON + «El automático no lee esta carpeta. Puedes procesar sus PDF a mano.» |
| Nivel 1–2, excluida por la carpeta de arriba (si se confirma la herencia, P2) | Interruptor ON deshabilitado (`deshabilitado`, enfocable) + «No se lee en automático porque «2025» está excluida.» |
| Nivel 1–2, sin permiso `gestionar` | Sin interruptor. Excluida: «Esta carpeta no se lee en automático.» Incluida: no se pinta |
| Conexión pausada | Interruptor deshabilitado + «La conexión está pausada: reactívala en «Editar» para cambiar el automático.» |
| Nivel ≥ 3 | Sin interruptor: «El automático no llega a esta carpeta: está a más de 2 niveles de la carpeta raíz. Procesa sus PDF a mano.» |
| Guardando | `FlitSwitch ocupado`; el texto no cambia hasta la respuesta |

Si el automático de la conexión está **apagado**, el interruptor sigue disponible (se configura de antemano) y se añade al final: «Aplica cuando enciendas el automático.»

**`BloqueSubcarpetas`** — encabezado `Subcarpetas (N)`; teselas ordenadas por **modificación más reciente primero** (el mes en curso arriba); a partir de 9 (escritorio) / 6 (móvil) se muestran esas y un `ghost` «Ver las N subcarpetas» / «Ver menos». Tesela: glifo + nombre (trunca con `…`, nombre completo en el `aria-label`) + chip «Excluida» si aplica + `›`. Estados: hover velo, foco `flit-focus`, deshabilitada durante `procesando`. Nivel actual 2 → línea «El automático no llega a estas subcarpetas: sus PDF se procesan a mano.» encima de las teselas.

**Tabla de PDF** — igual que hoy (columnas, chip, «Ver detalle»), con `label` «PDF de <carpeta>», límite 25, `altoMax` en `lg+`.

### 3.4 Historial

Sin columna nueva (densidad): la carpeta va como **segunda línea bajo el nombre del archivo**, `text-xs` color secundario:

```
 CUÁNDO              ARCHIVO                         RESULTADO    RESUMEN
 16 de dic, 11:00    consolidado-demo.pdf            (OK)         Asociado a 2 trámites.
                     2026 › Diciembre
 15 de dic, 09:12    recibo-raiz.pdf                 (Error)      …
                     Carpeta raíz
 14 de dic, 18:40    acta-03.pdf                     (OK)         …
                     … › Diciembre › Semana 1
```

- **Ruta corta:** relativa a la raíz, los 2 últimos tramos; si hay más, `… ›` delante. PDF de la raíz: «Carpeta raíz». Sin dato (procesamientos anteriores a esta Épica): no se pinta la línea.
- La ruta **completa** («Carpeta raíz › 2026 › Diciembre › Semana 1») va en `ModalDetalleArchivo` como ficha «Carpeta». Para que el lector no se quede con la versión cortada, la celda lleva la completa en un `<span class="sr-only">` y la corta `aria-hidden`.
- Móvil: la tarjeta muestra la ruta bajo el archivo igual.

---

## 4. Estados de la vista (Archivos, por carpeta)

### 4.1 Cargando
- Barra visible: migas **ya con el destino**, filtros visibles, acciones deshabilitadas.
- `PanelCargando` con esqueleto de **esta** estructura: 3 teselas grises + cabecera de tabla + 5 filas. Etiqueta sr: «Cargando la carpeta Diciembre».
- Contenedor con `aria-busy="true"`.
- Conexión lenta (> 8 s): bajo el esqueleto, `text-xs` secundario: «La carpeta está tardando en responder. Sigue cargando…» (sin botón; si falla, entra 4.2).

### 4.2 Error al leer la carpeta (con reintento)
- **Raíz:** como hoy (`PanelError` «No se pudo leer la carpeta.» + **Reintentar**; un 502 sigue activando el aviso de página «FLITO no pudo leer esta carpeta.»).
- **Subcarpeta, error transitorio:** `PanelError` «No se pudo leer «Diciembre».» + **Reintentar**. **No** marca la conexión como «Sin acceso».

### 4.3 Vacío
| Caso | Copy | Acción |
|---|---|---|
| Carpeta sin PDF ni subcarpetas | **Esta carpeta está vacía.** / Cuando la secretaría suba soportes, aparecen aquí. | En subcarpeta: botón `ghost` «Volver a «2026»». En raíz: el «Actualizar listado» de la barra |
| Carpeta con subcarpetas y sin PDF sueltos (raíz por años) | En lugar de la tabla, una línea secundaria: **No hay PDF sueltos aquí. Entra en una subcarpeta para ver sus PDF.** | Las teselas de arriba |
| Sin resultados de búsqueda/filtro | **Ningún PDF coincide con «abc» en Con error.** (variantes: solo búsqueda «Ningún PDF coincide con «abc».»; solo estado «No hay PDF con error en esta carpeta.» / «No hay PDF nuevos en esta carpeta.» …) | `ghost` **Quitar filtros** (borra búsqueda y vuelve a Todos; foco a la búsqueda) |

En los tres casos Procesar queda deshabilitado con su ayuda: «No hay PDF nuevos por procesar.» (la de hoy).

### 4.4 Lleno
Wireframes (a)–(c). Lo primero que se lee: migas → Procesar → teselas → tabla.

### 4.5 Sin acceso a esa subcarpeta
Cuando el proveedor responde que la subcarpeta no existe o no está compartida (403/404 del proveedor; distinto del 502 de la raíz):

```
┌ InlineAlert tono="danger" ──────────────────────────────────────────────────────────┐
│ No puedes abrir «Diciembre».                                                          │
│ Puede que la hayan movido, borrado o dejado de compartir con FLITO.                   │
│ Revisa la carpeta en Google Drive o pide a la secretaría que la comparta de nuevo.    │
│ [Volver a «2026»]  [Reintentar]                                                       │
└───────────────────────────────────────────────────────────────────────────────────────┘
```
- Proveedor en el texto según la conexión («Google Drive» / «OneDrive»).
- La conexión **no** pasa a «Sin acceso»: el resto de carpetas puede leerse.
- Si el usuario llega aquí desde las migas a un tramo que ya no existe, el mismo aviso con «Volver a la carpeta raíz».

### 4.6 Mapeo de estados de archivo al filtro
| Filtro | Chip que se ve en la fila | Dato |
|---|---|---|
| Nuevos | Nuevo | pendiente / nuevo |
| Procesados | Procesado | completado |
| Con error | Error | error |
| Vistos | Visto | omitido (lo marcado como visto al encender el automático) |
| Todos | todos, incluido «Procesando» | — |

«Omitido» se rotula **Vistos** porque es el nombre que ya muestra el chip en la tabla; un filtro que dice «Omitidos» y unas filas que dicen «Visto» serían dos nombres para lo mismo (pregunta P5).

---

## 5. Copy exacto (tú)

**Migas y navegación**
- Primer tramo: `Carpeta raíz`
- `nav aria-label`: `Ruta de la carpeta`
- Colapso móvil: botón `…`, `aria-label="Mostrar la ruta completa"`
- Encabezado del bloque: `Subcarpetas (12)`
- Tesela `aria-label`: `Abrir la carpeta Diciembre` / `Abrir la carpeta 2025, excluida del automático`
- Ver más: `Ver las 12 subcarpetas` / `Ver menos`
- Título de la tabla (visible, xs semibold): `PDF en esta carpeta`; `FlitTable label`: `PDF de Diciembre`

**Barra**
- Búsqueda placeholder: `Buscar PDF por nombre`; label (sr-only): `Buscar PDF por nombre en esta carpeta`
- Filtro: rótulo `Estado`; opciones `Todos`, `Nuevos`, `Procesados`, `Con error`, `Vistos`
- Botones: `Actualizar listado` (móvil `Actualizar`), `Procesar nuevos (7)`, `Procesar seleccionados (3)`, `Procesando…`
- Ayuda de Procesar (xs, bajo la barra, `aria-describedby` de la primaria): `Procesa los nuevos de esta página. No entra en las subcarpetas.` · con casillas: `Procesa los PDF que marcaste.` · sin nuevos: `No hay PDF nuevos por procesar.` · pausada: la de hoy.

**Franja / exclusión**
- Interruptor (etiqueta accesible): `No leer Diciembre en automático`; texto visible: `No leer en automático`
- Incluida: `El automático lee esta carpeta.`
- Excluida: `El automático no lee esta carpeta. Puedes procesar sus PDF a mano.`
- Heredada: `No se lee en automático porque «2025» está excluida.`
- Sin permiso, excluida: `Esta carpeta no se lee en automático.`
- Nivel ≥3: `El automático no llega a esta carpeta: está a más de 2 niveles de la carpeta raíz. Procesa sus PDF a mano.`
- Bloque con subcarpetas de nivel 3: `El automático no llega a estas subcarpetas: sus PDF se procesan a mano.`
- Automático apagado (sufijo): `Aplica cuando enciendas el automático.`
- Chip: `Excluida`

**Toasts** (cerrables; éxito ~4 s, error hasta cerrar / ≥ 6 s; uno por acción)
- Excluir OK: `«Diciembre» ya no se lee en automático. Puedes seguir procesándola a mano.`
- Incluir OK: `«Diciembre» vuelve a leerse en automático desde la próxima revisión.`
- Excluir/incluir error (con **Reintentar**): `No se pudo cambiar el automático de «Diciembre». Inténtalo de nuevo.`
- Procesar OK: `Se procesaron 5 de 7 PDF de «Diciembre».` (en la raíz: `…de la carpeta raíz.`)
- Procesar sin éxito / límite: los de hoy, sin cambios.

**Anuncios para lector de pantalla** (región `role="status"` `aria-live="polite"`, sr-only, una por panel)
- Carpeta cargada: `Diciembre: 2 subcarpetas y 61 PDF.` · `Diciembre: 18 PDF.` · `Diciembre está vacía.`
- Filtro/búsqueda: `12 PDF coinciden.` · `Ningún PDF coincide.`
- Exclusión: el mismo texto del toast.

---

## 6. Comunicar el alcance del automático (sin ruido)

Tres sitios, y solo tres:

1. **Bloque Automático** (`AutomaticoConexion`, texto de ayuda bajo el interruptor). Sustituye la línea de encendido:
   - Encendido: `Lee la carpeta raíz y hasta 2 niveles de subcarpetas, salvo las que excluyas. Solo procesa los PDF nuevos.`
   - Antes de encenderlo: `Lee la carpeta raíz y hasta 2 niveles de subcarpetas. Al encenderlo por primera vez, lo que ya está ahí se marca como visto y solo se procesará lo nuevo.`
   - Resumen de excluidas (si se aprueba, P6), una línea más: `No lee: 2025 · 2026 › Marzo.` (≤ 3 rutas cortas) o `No lee 5 subcarpetas.` (más de 3). Así una exclusión a nivel 2 no queda invisible desde la raíz.
2. **Franja de la carpeta actual** (§3.3): dice qué pasa **aquí**.
3. **Chip «Excluida»** en la tesela: solo la excepción; las incluidas no llevan marca.

No se pinta «Incluida», ni «Nivel 2», ni un chip por carpeta de nivel 3 (la línea única del bloque lo cubre).

---

## 7. Accesibilidad

- **Migas:** `<nav aria-label="Ruta de la carpeta">` con lista ordenada; tramos anteriores `<button>`; el actual es texto con `aria-current="location"` (no `page`: no cambia la página, cambia la ubicación dentro de la vista) y `tabIndex={-1}` para recibir foco. Separador `›` `aria-hidden`. Hay dos `nav` de migas en la página: la de cabecera conserva «Miga de pan», esta «Ruta de la carpeta».
- **Entrar en una carpeta:** clic o `Enter`/`Espacio` en la tesela. Mientras carga, `aria-busy` en el panel. Al cargar: foco al tramo actual de las migas (el lector dice «Diciembre, ubicación actual») + anuncio polite «Diciembre: 2 subcarpetas y 61 PDF.» No se mueve el scroll de la página si el tramo ya es visible; si no, `scrollIntoView({ block: 'nearest' })`.
- **Subir:** clic en un tramo. Al cargar, el foco va a la **tesela de la carpeta de la que vienes** (la hija en el camino); si no se ve (está tras «Ver las N»), se despliega; si no existe, al tramo actual. Igual que un explorador de archivos: no se pierde el sitio.
- **Botón atrás del navegador:** no navega carpetas (la ruta vive en el estado del componente, no en la URL — los nombres de carpeta pueden llevar datos de la secretaría y la regla 14 prohíbe PII en URLs de páginas). Se dice en la ficha de ayuda que se vuelve con la ruta.
- **Búsqueda:** `<label class="sr-only" for=…>Buscar PDF por nombre en esta carpeta</label>`, `type="search"`, ícono `aria-hidden`.
- **Filtro:** `FiltroSegmentado` con `ariaLabel="Filtrar PDF por estado"` (sus botones exponen `aria-pressed`).
- **Interruptor:** `FlitSwitch` con `etiqueta="No leer Diciembre en automático"`, `describedBy` → id del texto de la franja; deshabilitado con `aria-disabled` (sigue enfocable para leer el motivo). Cambio de estado anunciado por el toast + región polite.
- **Tesela:** `<button>` con nombre completo en `aria-label`; el chip «Excluida» forma parte del nombre accesible (no solo color). Foco `flit-focus`, hover `--flit-bg-hover`.
- **Tabla acotada:** la región con scroll es enfocable (`tabIndex=0`) y tiene nombre (`label`); el encabezado fijo no tapa la fila enfocada (`scroll-padding-top` = alto del `thead`).
- **Orden de foco:** pestañas → migas → Actualizar → Procesar → búsqueda → Estado → franja (interruptor) → teselas → «Ver las N» → casilla «Seleccionar todos» → filas → paginación. (Orden visual = orden DOM; en móvil igual.)
- **Contraste:** todo con tokens existentes (`--color-text-secondary` sobre tarjeta, `StatusChip draft`, `.miga`): sin colores nuevos ni pares nuevos en `contraste-waivers.json`. Revisar los dos temas.
- **Movimiento:** solo `transition-colors` del kit; sin animación al entrar/salir de carpetas.

---

## 8. Datos que la UI necesita (para `architecture-agent` / `danny`; no es diseño técnico)

Por carpeta (id opaco del proveedor): `ruta` ([{id, nombre}] desde la raíz), `nivel`, `subcarpetas` ([{id, nombre, modificadoEn, excluida, excluidaPor?}]), página de PDF (25, `total`) con filtro `estado` y búsqueda **en el cuerpo**; un error distinguible «subcarpeta inaccesible» (≠ 502 de la raíz). Historial: `rutaCarpeta` por ítem. Conexión: lista corta de excluidas (si P6 = sí). Excluir/incluir: mutación con `audit()`, permiso `gestionar`.

---

## 9. Delta de la ficha de ayuda `apps/web/src/content/ayuda/flito_drives_secretarias.md` (usted)

**Front-matter:** `version: 1.2`; añadir a `palabras_clave`: `subcarpetas`, `excluir carpeta`; a `consultas`: `cómo entro en una subcarpeta`, `qué carpetas lee el automático`, `cómo excluyo una carpeta del automático`.

**Pasos — nueva sección, antes de «Procesar PDF a mano»:**

```markdown
### Navegar por las subcarpetas

1. Elija la conexión y abra **Archivos**. Arriba verá la ruta, que empieza en **Carpeta raíz**.
2. En **Subcarpetas**, pulse una carpeta para entrar. Dentro verá sus subcarpetas y sus PDF. Puede bajar tantos niveles como tenga la carpeta.
3. Para volver, pulse cualquier tramo de la ruta (por ejemplo **Carpeta raíz** o **2026**). El botón Atrás del navegador no cambia de carpeta.
4. Para encontrar un PDF, escriba parte del nombre en **Buscar PDF por nombre** o elija un **Estado** (Nuevos, Procesados, Con error, Vistos). La búsqueda y el filtro actúan solo sobre la carpeta en la que está.
```

**«Procesar PDF a mano» — reemplazar 1 y 2:**

```markdown
1. Entre en la carpeta que quiere procesar. Use **Actualizar listado** si hace falta.
2. Marque los PDF y pulse **Procesar seleccionados**. Sin marcas, **Procesar nuevos** procesa los PDF nuevos de la página que está viendo. Procesar no entra en las subcarpetas: entre en cada una.
```

**«Procesar en automático» — añadir paso y nota:**

```markdown
4. El automático lee la **carpeta raíz** y hasta **2 niveles de subcarpetas** (por ejemplo, *2026 › Diciembre*). Las carpetas más profundas no las lee: sus PDF se procesan a mano.

> [!NOTA]
> La primera vez que lo enciende, lo que ya estaba en la carpeta y en esas subcarpetas se marca como **visto** y no se procesa; solo se procesará lo que llegue después.
```
(La nota sustituye a la actual.)

**Nueva sección, tras «Procesar en automático»:**

```markdown
### Excluir una subcarpeta del automático

1. Entre en la subcarpeta.
2. Encienda **No leer en automático**. La carpeta queda marcada como **Excluida** en la lista de subcarpetas.
3. Puede seguir entrando en ella y procesando sus PDF a mano.
4. Para que el automático vuelva a leerla, apague el interruptor.

La carpeta raíz no se puede excluir: para dejar de procesar en automático, apague el automático de la conexión.
```
(Añadir, según P2: «Al excluir una carpeta también se excluyen sus subcarpetas.»; según P3, qué pasa con sus PDF al volver a incluirla.)

**Procesar a mano, paso 4 / Historial:** añadir «En **Historial**, bajo el nombre de cada archivo verá la carpeta donde estaba.»

**Tabla «Estados» — añadir filas:**

```markdown
| Carpeta vacía | **Esta carpeta está vacía** | Volver a la carpeta anterior o **Actualizar listado** |
| Carpeta solo con subcarpetas | **No hay PDF sueltos aquí** | Entrar en una subcarpeta |
| Sin resultados | **Ningún PDF coincide…** | **Quitar filtros** |
| Subcarpeta inaccesible | **No puede abrir «…»** | Pedir a la secretaría que la comparta; **Volver**, **Reintentar** |
| Subcarpeta excluida | Chip **Excluida** | Procesar a mano o apagar **No leer en automático** |
```
(Ojo de tono: en la ficha, «No puede abrir» en usted; en la pantalla es «No puedes abrir».)

**«Qué no hace» — añadir:**

```markdown
- El automático no lee carpetas a más de 2 niveles de la carpeta raíz.
- **Procesar** no recorre las subcarpetas: procesa la carpeta en la que está.
```

---

## HANDOFF

**Modo:** slim · **Estado:** listo para maqueta, con 3 preguntas que cambian comportamiento (P1–P3) a cerrar antes de `jiwoon`.

**Decisiones de diseño**
1. Subcarpetas en **bloque separado** de teselas encima de la tabla de PDF (alternativa A con pros/contras en §1; la decide el humano).
2. Barra en dos filas que envuelven: fila 1 migas + Actualizar + Procesar (acciones de esta carpeta); fila 2 búsqueda + `FiltroSegmentado` Estado. Todo `h-10`; una primaria.
3. Exclusión **dentro** de la carpeta (franja con `FlitSwitch`), no en cada tesela: un interruptor por fila en una rejilla de 12 meses es ruido y un control anidado en un botón que navega. En la tesela, solo el chip «Excluida».
4. Alcance del automático en tres sitios exactos (ayuda del bloque Automático, franja, chip); nada para lo incluido; una sola línea para subcarpetas de nivel 3.
5. Tabla acotada `min(36rem, 60vh)` con encabezado fijo **solo ≥ lg**; en móvil, tarjetas sin scroll interno (tope = paginación de 25).
6. Al cambiar de carpeta se reinician búsqueda, página y selección; el filtro Estado se conserva.
7. Ruta de carpeta en estado del componente, no en la URL (regla 14). Término de búsqueda en el cuerpo de la petición.
8. Historial: ruta corta como segunda línea bajo el archivo (sin columna nueva); ruta completa en la modal de detalle.
9. Kit: `FlitTable` gana `altoMax` (sticky thead, tabIndex en desborde Y) y se añade `MigaCarpeta` reutilizando `.miga` (o `onPaso`/`sinInicio` en `Miga`). La tesela es local a `drives/`.

**Preguntas abiertas para el humano**
- **P1 (bloqueante, alcance de «Procesar nuevos»):** con páginas de 25, ¿procesa los nuevos **de la página visible** (recomendado: no exige backend nuevo y el contador lo dice: «Procesar nuevos (7)») o **todos los nuevos de la carpeta** (todas las páginas)?
- **P2 (bloqueante, herencia):** excluir «2025» ¿excluye también «2025 › Marzo»? Recomendado **sí** (lo esperable de «no leer esta carpeta»); la hija muestra el interruptor bloqueado con el motivo.
- **P3 (bloqueante, coste):** al **volver a incluir** una carpeta, sus PDF que llegaron mientras estaba excluida ¿se procesan o se marcan como vistos? Recomendado: **se marcan como vistos**, igual que al encender el automático por primera vez (evita un lote grande de OCR por un clic); se procesan a mano si hace falta. Si se aprueba, el toast de incluir cambia a «…vuelve a leerse en automático. Lo que ya estaba se marca como visto.»
- **P4 (UX, decide el humano):** subcarpetas como bloque separado (B, recomendado) o filas en la tabla (A).
- **P5:** el filtro «omitido» se rotula **Vistos** para coincidir con el chip existente. ¿Conforme?
- **P6:** ¿mostrar en el bloque Automático el resumen de excluidas («No lee: 2025 · 2026 › Marzo»)? Recomendado sí; requiere ese dato en la conexión.
- **P7 (menor):** el interruptor dice «No leer en automático» (encendido = excluida, como se pidió). Una etiqueta en positivo («Leer en automático», encendida por defecto) evita la doble negación y que el verde signifique «no». Se mantiene la decisión del humano salvo que diga lo contrario.

**Supuestos (no cambian comportamiento):** excluir/incluir requiere el permiso `gestionar` (el mismo que el automático); sin él se ve el estado pero no el interruptor. Orden de subcarpetas: modificación más reciente primero.

**Pantallas a maquetar** (HTML con el kit, capturas a 1366 y 375, claro y oscuro donde se indique)
1. Raíz con 3 subcarpetas (una excluida) + 3 PDF — 1366 claro y oscuro.
2. Raíz solo con subcarpetas («No hay PDF sueltos aquí») — 1366.
3. Nivel 2 excluida (Diciembre), 61 PDF, página 2, tabla con scroll interno y encabezado fijo — 1366 claro y oscuro.
4. Nivel 3 (Semana 1) con la franja informativa — 1366.
5. Sin resultados con búsqueda + «Con error» — 1366.
6. Subcarpeta inaccesible — 1366.
7. Cargando (esqueleto) y carpeta vacía — 1366.
8. Móvil 375: nivel 2 excluida con migas colapsadas, filtros, teselas y tarjetas — claro y oscuro.
9. Historial con la ruta bajo el archivo — 1366 y 375.
10. Bloque Automático con el nuevo texto de alcance (y resumen de excluidas si P6 = sí) — 1366.

**Siguiente:** el hilo lleva P1–P7 al humano en un mensaje; con las respuestas, maqueta HTML con el kit en `docs/ux/` y «ok» humano antes de `jiwoon` (y de `danny` para los datos de §8).
