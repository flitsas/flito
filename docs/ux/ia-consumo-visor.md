# UX — Visor de consumo de IA (Épica #14548, bloques C1 y C2)

Modo: **full** (ruta y `PageSlug` nuevos). Diseño técnico de referencia:
`docs/diseno/epica-14548-consumo-ia-visor.md` (§6 C1/C2, §8 contrato, §8.5 errores, §16 R6).
Mockup: `docs/ux/mockups/ia-consumo-visor.html` (la escribe el hilo con el brief del final; sin «ok»
humano no arranca `frontend-agent`, C1-01).

---

## Contexto y roles

| | |
|---|---|
| **Quién** | Operador interno de Administración. Por defecto solo `admin`; el panel de permisos puede conceder las acciones a otros roles. No es canal Cliente. |
| **Qué vino a hacer** | Auditar llamadas a IA: **encontrar las llamadas de un rango** (por usuario, módulo, proceso, modelo o resultado) y **entender una**: cómo terminó, cuánto tardó, cuántos tokens usó y cuánto costó. |
| **Qué hace a veces** | Leer el prompt y la respuesta de **una** llamada, dando un motivo que queda auditado. Exportar el rango a CSV. |
| **Qué NO es** | No es un tablero de costos (sin KPIs, sin totales: el contrato no devuelve total). No es una herramienta para corregir ni reintentar llamadas: es de solo lectura. No muestra texto de prompts en la lista ni en el detalle. |
| **Ruta** | `/admin/consumo-ia`, `lazy()` + `ProtectedRoute page="ia_consumo"`. **Ningún dato de filtro en la URL** (ni query ni path). |
| **Menú** | Sección Administración, entrada «Consumo de IA», solo con `hasPage('ia_consumo')` (C1-06). |
| **Capacidades** | Desde `GET /catalogos` → `capacidades.verContenido`, `capacidades.exportar`. Nunca por nombre de rol. |
| **Tratamiento** | **Tú** en toda la pantalla: los mensajes del módulo (§8.5) tutean y el visor los reutiliza; no se mezcla con usted. |

---

## Qué se ve / qué se calla

**Qué se ve primero (una frase):** el rango de fechas y, debajo, la lista de llamadas más recientes
con su proceso, usuario, modelo y resultado — lo que decide «abro esta fila o no».

| Nivel | Qué |
|---|---|
| **Siempre visible (página)** | Rango de fechas (obligatorio, con su límite escrito), buscador de usuario, botón «Filtros» con cuenta de activos, chips de filtros aplicados, tabla de 8 columnas, «Cargar más». «Exportar CSV» si hay capacidad. |
| **Columnas de la tabla** | Fecha y hora · Proceso (módulo debajo) · Usuario · Modelo · Resultado (`StatusChip`) · Tokens (entrada / salida) · Costo (USD) · Duración. |
| **A un clic (panel lateral)** | Todo lo demás de A-11: proveedor, modelos solicitado/respondido, tipo de tarea, origen, placa, entidad, archivo, prompt (código/versión/hash), HTTP, motivo de fin, error (código y mensaje), tokens de caché, máx. tokens, costo con 6 decimales, inicio/fin, trazabilidad (id, correlación, intento, pasada, aplicativo, servicio, ambiente, tenant, id del proveedor), metadatos, tamaños del contenido y llamadas relacionadas. |
| **A dos clics + motivo (modal)** | Texto del prompt y de la respuesta. Solo con `capacidades.verContenido`. |
| **No está** | Totales, sumas de costo, gráficas, KPIs. Texto de prompts en lista o detalle. `error_mensaje` y `metadatos` en la lista (A-15). La placa en la lista (es filtro y detalle, no columna: no decide la apertura de la fila). |

**Densidad:** 8 columnas es el techo. Se justifican porque cada una responde a la auditoría (quién,
para qué, con qué, cómo terminó, cuánto). Proveedor no es columna: el modelo ya lo dice y el
proveedor vive en el detalle. Si alguien pide otra columna, va al detalle o se pregunta al PO.

### Dos disposiciones consideradas

| | A. Bandeja + panel lateral (`Drawer`) — **recomendada** | B. Vista partida (tabla a la izquierda, detalle fijo a la derecha) |
|---|---|---|
| Lectura de la lista | Tabla a todo el ancho; las 8 columnas caben a 1366 px. | La tabla pierde ~30 rem: a 1366 px quedan 4–5 columnas legibles; habría que esconder Tokens/Costo/Duración, que son el motivo de la visita. |
| Detalle | Se abre sobre la página, con foco atrapado; cerrar devuelve el foco a la fila. | Siempre visible, pero vacío («Elige una llamada») la mayor parte del tiempo. |
| Móvil | El `Drawer` ocupa todo el ancho: mismo componente. | Colapsa a A de todos modos. |
| Kit | `Drawer` (= `FlitModal lateral`) ya existe; precedente: `torre/FichaPlacaDrawer.tsx`. | Patrón nuevo (no hay split view en el kit). |

**Elegida A.** Lista primero y a todo el ancho (principio «lo que vino a ver, a la vista»), detalle
a un clic, sin patrón nuevo.

---

## Flujo de usuario

```mermaid
flowchart TD
  A[Entra por Administración › Consumo de IA] --> B{hasPage ia_consumo}
  B -- no --> X[Acceso denegado del shell<br/>sin peticiones a la API]
  B -- sí --> C[GET /catalogos<br/>cabecera + esqueleto]
  C -- error --> CE[Error de página + Reintentar]
  CE --> C
  C -- ok --> D[Rango por defecto: últimos 7 días<br/>POST /registros/buscar]
  D --> E{Resultado}
  E -- error --> EE[Error en tabla + Reintentar]
  E -- vacío --> EV[«No hay registros en este rango»<br/>+ ampliar rango / limpiar filtros]
  E -- filas --> F[Tabla: 50 filas]
  F -- hay siguienteCursor --> G[Cargar más → añade 50]
  F --> H[Cambia rango / filtros<br/>validación local]
  H -- inválido --> HE[Error bajo el rango, sin llamar a la API]
  H -- válido --> D
  F --> I[Clic en fila → Drawer<br/>GET /registros/:id]
  I --> J{capacidades.verContenido}
  J -- no --> K[Detalle sin bloque de contenido]
  J -- sí --> L{tieneContenido y proceso no restringido}
  L -- no --> M[Texto explicativo, sin botón]
  L -- sí --> N[Ver contenido → modal de motivo]
  N --> O[Motivo válido 10–150 → POST /contenido]
  O -- 200 --> P[Visor de contenido<br/>texto plano; se borra al cerrar]
  O -- 403 restringido / 404 --> Q[Explicación en el modal, sin texto]
  O -- 503 auditoría --> R[Cierra el modal<br/>aviso persistente, no toast]
  O -- 429 / red --> S[Error en el modal, motivo conservado]
  I --> T[Relacionadas → abre otra llamada en el mismo Drawer]
  F --> U{capacidades.exportar}
  U -- sí --> V[Exportar CSV → POST /registros/exportar]
  V -- 200 --> W[Descarga + toast cerrable]
  V -- 422 / 429 / 503 / red --> Y[Aviso de página con el siguiente paso]
```

---

## Pantalla 1 — Página «Consumo de IA»

### Wireframe — escritorio (≥ `lg`), estado lleno

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ (◎)  Inicio › Administración › Consumo de IA                          [ Exportar CSV ]   │
│      Consumo de IA                                                     Todo el rango y    │
│      Llamadas a modelos de IA de los últimos 3 meses: quién las hizo,  filtros, hasta    │
│      para qué, cuánto costaron y cómo terminaron.                      2.000 filas, sin   │
│                                                                        prompts.           │
└──────────────────────────────────────────────────────────────────────────────────────────┘
 [aviso de página — solo si hay uno vigente: export fallido / auditoría no disponible     ✕ ]

 Rango de fechas
 [ 24 nov 2026 – 30 nov 2026  ▾ ]   Hasta 31 días por consulta. Puedes consultar desde el 30 ago 2026.

 [🔍 Usuario (login o id exacto)                ]  [⚲ Filtros (2)]
 [ Resultado: Error del proveedor ✕ ] [ Módulo: soat ✕ ]  Limpiar todo

┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ FECHA Y HORA        │ PROCESO            │ USUARIO          │ MODELO            │ RESULTADO          │ TOKENS      │ COSTO (USD) │ DURACIÓN │
├─────────────────────┼────────────────────┼──────────────────┼───────────────────┼────────────────────┼─────────────┼─────────────┼──────────┤
│ 30 nov · 10:42:15   │ ocr_factura_soat   │ operador.demo    │ claude-haiku-4-5  │ (● Éxito)          │ 3.412 / 288 │ 0,0049      │ 2,1 s    │
│                     │ soat               │                  │                   │                    │             │             │          │
│ 30 nov · 10:41:58   │ ocr_factura_soat   │ operador.demo    │ claude-haiku-4-5  │ (● Error del prov.)│ 3.410 / 0   │ —           │ 30,0 s   │
│                     │ soat               │                  │                   │                    │             │             │          │
│ 30 nov · 09:15:02   │ conciliar_banco    │ Tarea programada │ claude-sonnet-4-5 │ (● Éxito)          │ 12.904 / 1.1│ 0,0553      │ 8,4 s    │
│ …                                                                                                                                       │
└──────────────────────────────────────────────────────────────────────────────────────────┘
 Se muestran 50 llamadas, de la más reciente a la más antigua.            [ Cargar más ]
```

- Fecha en hora de Colombia: `30 nov · 10:42:15`; si el rango cruza de año, `30 nov 2026 · 10:42:15`.
- Proceso: slug en `font-mono` (es el identificador por el que se filtra), módulo debajo en tinta
  terciaria.
- Usuario: `usuario_login`; si es nulo, según `origen`: `job` → «Tarea programada», `sistema` →
  «Sistema», `ciudadano` → «Ciudadano», otro → «—». En tinta terciaria cuando no es un login.
- Modelo: `modelo_respondido ?? modelo_solicitado` sin el sufijo de fecha (`-20251001`); el nombre
  completo en el detalle.
- Tokens: `entrada / salida` con separador de miles colombiano.
- Costo: 4 decimales con coma (`0,0049`); nulo → «—» con texto para lector «sin costo calculado».
- Duración: `< 1000 ms` → «820 ms»; si no, segundos con un decimal («2,1 s»).
- La fila abierta en el panel queda marcada (`filaMarcada` de `DataTable`).

### Wireframe — móvil (< `lg`, 375 px)

```
┌───────────────────────────────┐
│ Inicio › Administración ›     │
│ Consumo de IA                 │
│ Llamadas a modelos de IA de   │
│ los últimos 3 meses: …        │
│ [      Exportar CSV         ] │  ← acciones a todo el ancho bajo el título
│ Todo el rango y filtros, …    │
└───────────────────────────────┘
 Rango de fechas
 [ 24 nov – 30 nov 2026     ▾ ]
 Hasta 31 días por consulta.
 Puedes consultar desde el 30 ago 2026.
 [🔍 Usuario (login o id)     ]
 [⚲ Filtros (2)]
 [Resultado: Error… ✕] [Módulo: soat ✕]
 Limpiar todo
┌───────────────────────────────┐
│ 30 nov · 10:42:15             │ ← título de la tarjeta (botón)
│ PROCESO   ocr_factura_soat    │
│           soat                │
│ USUARIO   operador.demo       │
│ MODELO    claude-haiku-4-5    │
│ RESULTADO (● Éxito)           │
│ COSTO     0,0049              │
└───────────────────────────────┘
┌───────────────────────────────┐
│ 30 nov · 10:41:58             │
│ …                             │
└───────────────────────────────┘
 Se muestran 50 llamadas, de la
 más reciente a la más antigua.
 [        Cargar más          ]
```

`DataTable` por defecto (tarjetas ≤ 900 px). Tokens y Duración van `soloEscritorio`: en la tarjeta
quedan las 6 que deciden abrirla; el resto está en el detalle.

### Estados (4) de la página

La página tiene dos cargas: catálogos (una vez) y búsqueda (cada consulta).

| Estado | Qué se ve | Copy |
|---|---|---|
| **Cargando catálogos** | Cabecera real + `PageContentSkeleton` (barra de filtros y tabla). | (lector) «Cargando el consumo de IA…» |
| **Error de catálogos** | Cabecera + `ErrorVista` en lugar de filtros y tabla. Sin filtros: no hay ventana para validar. | «No pudimos abrir el visor de consumo de IA. Revisa tu conexión y vuelve a intentarlo.» · botón **Reintentar**. Si es 403: «Tu usuario ya no tiene acceso al consumo de IA. Pídeselo a un administrador.» (sin Reintentar). |
| **Cargando búsqueda** | Filtros visibles y usables; la tabla muestra el esqueleto de `DataTable` (mismas 8 columnas). «Cargar más» y el pie se ocultan. | — |
| **Error de búsqueda** | `DataTable status="error"`: **ninguna fila** (ni las de la búsqueda anterior, lección del Bug #11772), mensaje y, si aplica, **Reintentar**. Sin pie. | Ver tabla de errores abajo. |
| **Vacío** | `DataTable status="empty"`. Sin pie. | Mensaje: **«No hay registros en este rango»** (C1-04, exacto). Detalle: «Amplía el rango de fechas (hasta 31 días) o quita algún filtro.» Si hay filtros aplicados, `emptyCta` = botón **Limpiar filtros** (secundario). |
| **Lleno** | 50 filas; pie con el texto y «Cargar más» si hay `siguienteCursor`. **Nunca total.** | Pie: «Se muestran {n} llamadas, de la más reciente a la más antigua.» Sin cursor: «No hay más llamadas en este rango.» |
| **Cargando más** | Las filas ya cargadas se quedan; el botón pasa a «Cargando…» con `aria-busy` y deshabilitado. | — |
| **Error al cargar más** | Las filas ya cargadas **se quedan** (son ciertas); bajo la tabla, `InlineAlert tono="danger"` con `role="alert"` y botón. | «No pudimos traer más llamadas. Vuelve a intentarlo.» · **Reintentar**. Si es `cursor_invalido`: «La página ya no es válida. Vuelve a buscar desde el principio.» · **Buscar de nuevo** (relanza la búsqueda sin cursor). |

**Errores de búsqueda (copy en UI; se decide por `codigo`, nunca se pinta `e.message` crudo):**

| Caso | Mensaje | Reintentar |
|---|---|---|
| `rango_invalido` | «El rango de fechas no es válido. La fecha de inicio debe ser anterior o igual a la de fin, y no puede ser futura.» | No (el paso siguiente es cambiar el rango) |
| `rango_demasiado_amplio` | «Una consulta admite hasta 31 días. Acota el rango.» | No |
| `fuera_de_ventana` | «Solo se puede consultar desde el {ventana.desde}, los últimos {meses} meses.» | No |
| `datos_invalidos` | «Revisa los filtros: hay un valor que no es válido.» | No |
| `consulta_demasiado_lenta` (503) | «La consulta tardó demasiado. Reduce el rango de fechas y vuelve a intentarlo.» | Sí |
| 429 | «Demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.» | Sí |
| `consulta_fallida` (500) u otro | «No se pudo consultar el registro. Inténtalo de nuevo.» | Sí |
| Sin respuesta (`status 0`) | «No pudimos conectar con FLITO. Revisa tu conexión y vuelve a intentarlo.» | Sí |
| 403 | «Tu usuario ya no tiene acceso al consumo de IA. Pídeselo a un administrador.» | No |

Los cuatro primeros casi nunca llegan: la validación local los atrapa antes (ver abajo). Se cubren
igual porque el servidor manda.

### Acciones y validaciones

**Una primaria por superficie.** En la página no hay botón de peso primario permanente: la acción
de la visita es **buscar**, y su primaria es «Aplicar filtros» dentro del panel de `PanelFiltros`
(el `GradientButton` del kit, el único de la página). «Exportar CSV», «Cargar más», «Limpiar
filtros» y «Reintentar» son secundarios.

| Acción | Control | Cuándo busca |
|---|---|---|
| Cambiar rango | `RangoFechas` (etiqueta «Rango de fechas») | Al completar el rango (inicio y fin), si es válido. |
| Buscar por usuario | Buscador de `PanelFiltros`, `aria-label` «Usuario (login o id exacto)» | Al pulsar Enter (`onEnviarBusqueda`). **No** busca al teclear (limitador de 60/min). |
| Resto de filtros | Botón «Filtros» → panel con campos → **Aplicar filtros** | Al aplicar. |
| Quitar un filtro | ✕ del chip | Inmediato. El rango **no** genera chip (no se puede quitar). |
| Limpiar | «Limpiar todo» / «Limpiar» | Inmediato; conserva el rango. |
| Abrir detalle | Clic en la fila o en el botón de la primera celda | — |
| Cargar más | Botón bajo la tabla | Con el mismo cuerpo + `cursor`. |

Toda búsqueda nueva descarta el cursor y las filas anteriores. Un cambio de filtros mientras hay
una búsqueda en vuelo gana la última (la respuesta anterior se ignora).

**Campos del panel «Filtros»** (rejilla `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`, cada uno con
`<label>` visible):

| Etiqueta | Control | Valores | Validación local (mensaje en línea, `aria-describedby`) |
|---|---|---|---|
| Placa | texto | — | Se normaliza a mayúsculas y sin espacios al aplicar. |
| Id de entidad | texto | 1–64 | «El id de entidad admite hasta 64 caracteres.» |
| Origen | `FlitSelect` | Todos · Usuario · Tarea programada · Sistema · Ciudadano · Prueba de prompt | — |
| Módulo | `FlitSelect` | Todos · los de `catalogos.modulos` (incluye «desconocido») | — |
| Proceso | `FlitSelect` | Todos · `catalogos.procesos`; si hay módulo elegido, solo los de ese módulo | — |
| Tipo de tarea | `FlitSelect` | Todos · Lectura de documento (OCR) · Clasificación · Orientación · Partición · Chat · Redacción · Captcha · Validación de identidad · Recorte · Chequeo de salud | — |
| Proveedor | `FlitSelect` | Todos · Anthropic · OpenAI · Kimi · DeepSeek · Tesseract | — |
| Modelo | texto, `placeholder` «p. ej. claude-haiku-4-5» | — | Se pasa a minúsculas. Si no cumple `^[a-z0-9.\-]{1,60}$`: «Usa solo minúsculas, números, punto y guion (p. ej. claude-haiku-4-5).» Aplicar queda deshabilitado mientras haya un error. |
| Resultado | `FlitSelect` | Todos · Éxito · Límite del proveedor · Tiempo agotado · Error de red · Error del proveedor · Rechazado · Respuesta inválida · Cancelado · Sin configurar | — |

Usuario (buscador): 1–80 caracteres, recortado. Más de 80: «El usuario admite hasta 80 caracteres.»

**Validación local del rango** (bajo `RangoFechas`, `role="alert"`, enlazada por `describedBy`; no
se llama a la API mientras no se corrija; la tabla conserva el último resultado válido):

| Regla | Mensaje |
|---|---|
| Inicio > fin | «La fecha de inicio debe ser anterior o igual a la de fin.» |
| Fin > hoy (Colombia) | «La fecha de fin no puede ser futura.» |
| Inicio < `ventana.desde` | «Solo se puede consultar desde el {30 ago 2026}, los últimos {3} meses.» |
| Más de 31 días | «Una consulta admite hasta 31 días. Acota el rango.» |

Rango por defecto al entrar: `hasta` = hoy en Colombia, `desde` = hoy − 6 (7 días incluidos). El
estado vive en memoria del componente; **no** en la URL, ni en `localStorage`.

**Chips de filtros aplicados** (`FiltroAplicado`): «Usuario: operador.demo», «Placa: TST123»,
«Resultado: Error del proveedor»… Etiqueta con el nombre legible, nunca el slug del catálogo
salvo en módulo/proceso/modelo (que son slugs). `ariaQuitar`: «Quitar filtro {etiqueta}».

### Exportar CSV (C2)

- Visible solo con `capacidades.exportar`. Si no, el botón **no se monta** (no `disabled` ni
  `hidden`).
- Botón secundario en el hueco de acciones de la cabecera: «Exportar CSV»; en vuelo «Preparando el
  archivo…» con `aria-busy` y candado de doble clic (patrón `useExportCola`: `ref`, no solo
  `disabled`).
- Nota bajo el botón: «Todo el rango y los filtros aplicados, hasta {exportacion.maxFilas} filas,
  sin el texto de prompts ni respuestas.» (cifra de `GET /catalogos`, no compilada).
- Exporta lo aplicado (rango + filtros de los chips), no lo que se está escribiendo en el panel sin
  aplicar. Si el rango tiene un error local, el botón queda deshabilitado con el error ya visible.
- Descarga con `api.downloadPostNamed` + `esNombreDeExport('consumo-ia', nombre, 'csv')` (C2-04).

| Resultado | Patrón | Copy |
|---|---|---|
| 200 | **Toast** `toastOk`, cerrable, ~4 s | «Archivo descargado: {nombre}» |
| 422 `export_demasiado_grande` | **Aviso de página** (`AvisoVisible`, tono error), sin Reintentar | Eco del servidor si trae texto; respaldo: «El filtro supera las {tope} filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.» (`tope` del cuerpo del 422) |
| 429 | Aviso de página, con Reintentar | «Se descargaron demasiados archivos seguidos. Espera un minuto y vuelve a intentarlo.» |
| 503 `auditoria_no_disponible` | Aviso de página, con Reintentar | «No pudimos registrar el acceso a datos personales, así que no generamos el archivo. Intenta de nuevo en un momento.» |
| 400 de rango/ventana | Aviso de página, sin Reintentar | El mismo copy de la tabla de errores de búsqueda. |
| Sin respuesta / otro | Aviso de página, con Reintentar | «No se pudo generar el archivo. Vuelve a intentarlo; si sigue fallando, avisa a soporte.» |
| Nombre de archivo inválido | Aviso de página, sin Reintentar | «El archivo recibido no tiene el nombre esperado y no se guardó. Avisa a soporte.» |

El aviso de página se cierra con ✕ o desaparece al iniciar otra exportación con éxito.

### Permiso y comportamiento por rol

| Situación | Comportamiento |
|---|---|
| Sin `hasPage('ia_consumo')` | No hay entrada de menú; la ruta muestra el acceso denegado del shell y **no** hace ninguna petición (C1-02). |
| Con la página, sin `verContenido` | El detalle no muestra el bloque «Contenido» (ni texto que anuncie que existe). |
| Con la página, sin `exportar` | No hay botón ni nota de exportación. |
| `admin` (por defecto) | Las tres capacidades. |

### Datos

| Uso | Endpoint | Notas |
|---|---|---|
| Catálogos, ventana, tope, capacidades | `GET /api/ia-consumo/catalogos` | Una vez al entrar. |
| Lista | `POST /api/ia-consumo/registros/buscar` | Cuerpo §8.3; ≤ 50 `items` + `siguienteCursor`; sin total. |
| Detalle | `GET /api/ia-consumo/registros/:id` | `:id` uuid en path (permitido); A-11. |
| Contenido | `POST /api/ia-consumo/registros/:id/contenido` | `{ motivo }`. |
| Exportación | `POST /api/ia-consumo/registros/exportar` | Rango y filtros aplicados. |

Todo por `src/lib/api.ts` (C2-06). **Requerimientos nuevos de datos: ninguno.**

---

## Pantalla 2 — Panel de detalle (`Drawer`)

### Wireframe — escritorio (panel de 30 rem a la derecha, sobre la página)

```
                                    ┌─────────────────────────────────────────┐
                                    │ Consumo de IA                       (✕) │
                                    │ Detalle de la llamada                   │
                                    ├─────────────────────────────────────────┤
                                    │ (● Error del proveedor)                 │
                                    │ 30 nov 2026 · 10:41:58                  │
                                    │ ocr_factura_soat · soat                 │
                                    │                                         │
                                    │ ┌ Error ──────────────────────────────┐ │
                                    │ │ overloaded_error                    │ │
                                    │ │ El proveedor está saturado; volver  │ │
                                    │ │ a intentar más tarde.               │ │
                                    │ └─────────────────────────────────────┘ │
                                    │                                         │
                                    │ Llamada                                 │
                                    │  Proveedor          Anthropic           │
                                    │  Modelo solicitado  claude-haiku-4-5    │
                                    │  Modelo que respondió —                 │
                                    │  Tipo de tarea      Lectura de doc. OCR │
                                    │  Origen             Usuario             │
                                    │  Usuario            operador.demo       │
                                    │  Inicio · Fin       10:41:28 · 10:41:58 │
                                    │  Duración           30,0 s              │
                                    │  Código HTTP        529                 │
                                    │  Motivo de fin      —                   │
                                    │                                         │
                                    │ Consumo                                 │
                                    │  Tokens de entrada  3.410               │
                                    │  Tokens de salida   0                   │
                                    │  Caché (lectura)    0                   │
                                    │  Caché (escritura)  0                   │
                                    │  Máx. de tokens     1.024               │
                                    │  Costo estimado     — (sin costo calc.) │
                                    │                                         │
                                    │ Contexto                                │
                                    │  Placa              TST123              │
                                    │  Entidad            tramite · 4f1c…     │
                                    │  Archivo            PDF · 182 KB · 2 p. │
                                    │  Prompt             factura_soat · v3   │
                                    │                                         │
                                    │ Contenido                                │
                                    │  Prompt 12,4 KB · Respuesta 3,1 KB      │
                                    │  Para verlo te pediremos un motivo;     │
                                    │  el acceso queda registrado.            │
                                    │  [ Ver contenido ]                      │
                                    │                                         │
                                    │ ▸ Trazabilidad                          │
                                    │ ▸ Metadatos                             │
                                    │                                         │
                                    │ Misma operación (2)                     │
                                    │  10:41:12  ocr_factura_soat (● Éxito) › │
                                    │  10:40:50  clasificar_doc   (● Éxito) › │
                                    └─────────────────────────────────────────┘
```

- `Drawer` con `title="Detalle de la llamada"`, `antetitulo="Consumo de IA"`.
- Cabecera del cuerpo: `StatusChip` del resultado + fecha y hora completa + `proceso · módulo`.
  Es lo que identifica la llamada.
- **Bloque «Error»**: solo si `resultado ≠ exito` y hay `errorCodigo` o `errorMensaje`.
  `InlineAlert tono="danger"`, título = `errorCodigo` (mono), cuerpo = `errorMensaje` como **texto
  plano** (nodo de texto, `whitespace-pre-wrap`, `break-words`), recortado a 6 líneas con
  «Ver completo» (botón que expande en sitio). Es dato del registro, no copy de la UI: se muestra
  tal cual porque es lo que se audita (A-11), nunca con `dangerouslySetInnerHTML`.
- **Llamada / Consumo / Contexto**: `Fichas` (etiqueta/valor). Valores nulos → «—». Archivo:
  `mime · tamaño legible · páginas`; SHA-256 en «Trazabilidad». Entidad: `entidadTipo · entidadId`.
  Prompt: `promptCodigo · promptVersion`; el hash en «Trazabilidad». Costo con 6 decimales y «USD».
  Modelo con el nombre completo (con sufijo de fecha).
- **Contenido** (solo si `capacidades.verContenido`):

  | Caso | Se muestra |
  |---|---|
  | `tieneContenido` y proceso fuera de `PROCESOS_CONTENIDO_RESTRINGIDO` | Tamaños («Prompt 12,4 KB · Respuesta 3,1 KB»), nota «Para verlo te pediremos un motivo; el acceso queda registrado.» y botón secundario **Ver contenido**. Si `posiblementeRecortado`: línea adicional «Puede estar recortado: el registro guarda hasta 64 KB por texto.» |
  | Proceso restringido | «El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.» Sin botón. |
  | `!tieneContenido` | «Esta llamada no tiene contenido guardado.» Sin botón. |

- **Trazabilidad** (`FlitAcordeon`, cerrado): Id, Correlación, Intento, Pasada, Aplicativo,
  Servicio, Ambiente, Tenant, Id de respuesta del proveedor, Hash del prompt, SHA-256 del archivo.
  Valores largos en mono con `break-all`.
- **Metadatos** (`FlitAcordeon`, cerrado): si `metadatos` no es nulo, JSON con sangría en bloque mono
  (texto plano). Si es nulo y `metadatosBytes` > 0: «Los metadatos ocupan {n} KB y no se muestran
  aquí. Están completos en la exportación CSV (hasta 4 KB por celda).» Si ambos nulos: «Sin
  metadatos.» (Si la persona no tiene `exportar`, se omite la segunda frase.)
- **Misma operación ({n})**: `ListaFila` con hora, proceso y `StatusChip`; cada fila es un botón
  que carga esa llamada **en el mismo panel** (el foco vuelve al título del panel). Si son 20:
  «Se muestran hasta 20.» Si 0: la sección no se pinta (no es dato de esta visita).

### Estados (4) del panel

| Estado | Qué se ve | Copy |
|---|---|---|
| Cargando | Esqueleto: chip + dos líneas + tres bloques de `Fichas` (mismas proporciones). | (lector) «Cargando el detalle…» |
| Error | `ErrorVista` con Reintentar. | «No pudimos cargar el detalle de esta llamada. Vuelve a intentarlo.» |
| No encontrado (404) | `Vacio` sin Reintentar, con botón **Cerrar**. | «No encontramos ese registro.» · detalle: «Puede haber salido de la ventana de consulta de los últimos {meses} meses.» |
| Lleno | Lo descrito arriba. | — |

Vacío propiamente no existe (una llamada siempre tiene datos); el caso equivalente es el 404.

**Primaria del panel: ninguna.** El panel es de consulta. «Ver contenido» es secundario a
propósito: es excepcional y auditado, no debe invitar.

### Wireframe — móvil

El `Drawer` ocupa todo el ancho (`max-w-[min(30rem,100vw)]` del kit). `Fichas` en una columna
(etiqueta arriba, valor abajo si no caben en línea). «Ver contenido» a todo el ancho. Igual
estructura y orden que en escritorio.

```
┌───────────────────────────────┐
│ Consumo de IA             (✕) │
│ Detalle de la llamada         │
├───────────────────────────────┤
│ (● Éxito)                     │
│ 30 nov 2026 · 10:42:15        │
│ ocr_factura_soat · soat       │
│ Llamada                       │
│  Proveedor                    │
│  Anthropic                    │
│  …                            │
│ Contenido                     │
│  Prompt 12,4 KB · Resp. 3,1 KB│
│ [       Ver contenido       ] │
│ ▸ Trazabilidad                │
└───────────────────────────────┘
```

---

## Pantalla 3 — Modal de motivo (C2)

### Wireframe — estado inicial (escritorio y móvil, `FlitModal` estándar `max-w-md`)

```
┌──────────────────────────────────────────────┐
│ Ver contenido de la llamada              (✕) │
├──────────────────────────────────────────────┤
│ El prompt y la respuesta pueden contener      │
│ datos personales. Escribe por qué necesitas   │
│ verlos: el motivo queda en la auditoría de    │
│ accesos con tu usuario.                       │
│                                               │
│ Motivo del acceso                             │
│ ┌──────────────────────────────────────────┐  │
│ │ Revisar por qué falló la lectura de la   │  │
│ │ factura reportada por soporte            │  │
│ └──────────────────────────────────────────┘  │
│ Entre 10 y 150 caracteres. Sin números de     │
│ documento ni correos.                 63/150  │
│                                               │
│              [ Cancelar ]  [ Ver contenido ]  │
└──────────────────────────────────────────────┘
```

- `<label for>` «Motivo del acceso» asociado al `<textarea>` (3 filas, `maxLength=150`).
- Ayuda y contador enlazados por `aria-describedby`. El contador dice `{n}/150`; por debajo de 10
  dice «{n}/150 · mínimo 10». El contador es texto visible, **no** región viva (anunciarlo en cada
  tecla aturde); al llegar a 150 se anuncia una vez por `role="status"`: «Llegaste al máximo de 150
  caracteres.»
- **Primaria: «Ver contenido»** (`GradientButton`), **deshabilitada** hasta que el motivo (recortado)
  tenga 10–150 caracteres, sin 6 o más dígitos seguidos y sin correo (C2-01). «Cancelar» secundario.
- Validación en línea (tras el primer intento de enviar o al salir del campo, no mientras se
  escribe), `role="alert"`, tinta `--flit-danger-ink`:
  - Menos de 10: «Escribe al menos 10 caracteres.»
  - Dígitos: «Quita el número largo: el motivo no puede incluir números de 6 o más cifras.»
  - Correo: «Quita el correo: el motivo no puede incluir direcciones de correo.»
- Foco al abrir: el `<textarea>`. Al cerrar: vuelve a «Ver contenido» del panel (`restoreFocusRef`).
- En vuelo: «Consultando…», `aria-busy`, botones deshabilitados y `cierreBloqueado` (no se cierra a
  medias; la respuesta tarda poco).

### Estados del modal (respuestas del `POST …/contenido`)

| Respuesta | Qué pasa | Copy (en el modal, `InlineAlert` con `role="alert"` salvo el 503) |
|---|---|---|
| 200 | Se cierra el modal de motivo y se abre el **visor** (Pantalla 4). El motivo se descarta. | — |
| 403 `contenido_restringido` | Se oculta el campo; queda la explicación y un único botón **Cerrar**. Sin texto. | `InlineAlert tono="info"`: «El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.» |
| 404 `sin_contenido` | Igual: explicación + **Cerrar**. | «Este registro no tiene contenido guardado.» |
| 404 `no_encontrado` | Igual: explicación + **Cerrar**. | «No encontramos ese registro. Puede haber salido de la ventana de consulta.» |
| 400 `datos_invalidos` | Error del campo; el motivo se conserva. | «El motivo debe tener entre 10 y 150 caracteres y no puede incluir números de 6 o más cifras ni correos.» |
| 429 | Error en el modal; motivo conservado; la primaria vuelve a habilitarse. | «Hiciste demasiadas consultas seguidas. Espera un minuto y vuelve a intentarlo.» |
| 403 de permiso (`funcion`) | Explicación + **Cerrar**. | «Tu usuario ya no puede ver el contenido de las llamadas. Pídeselo a un administrador.» |
| 503 `auditoria_no_disponible` | **Se cierra el modal** y aparece el **aviso persistente** (no toast). El foco vuelve a «Ver contenido». | `InlineAlert tono="danger"`, título «No se mostró el contenido», cuerpo: «No pudimos registrar el acceso a datos personales, así que no mostramos la información. Intenta de nuevo en un momento.» · ✕ para descartar. |
| Sin respuesta / 500 | Error en el modal; motivo conservado. | «No pudimos traer el contenido. Vuelve a intentarlo.» |

**Dónde va el aviso del 503 de contenido** (C2-03, «aviso de página, no toast»): el panel de
detalle es modal y vela la página, así que un aviso pintado detrás no se leería. Se pinta en la
**cabecera del cuerpo del panel** (primer elemento bajo el título), que es la superficie que la
persona tiene delante, y se queda ahí hasta que la cierre, abra otra llamada o consiga ver el
contenido. Es persistente, no un toast. Ver «Dudas abiertas» (1).

### Wireframe — restringido

```
┌──────────────────────────────────────────────┐
│ Ver contenido de la llamada              (✕) │
├──────────────────────────────────────────────┤
│ ┌ ⓘ ──────────────────────────────────────┐  │
│ │ El contenido de este tipo de consulta no │  │
│ │ se muestra desde aquí, por política de   │  │
│ │ datos personales.                        │  │
│ └──────────────────────────────────────────┘  │
│                                  [ Cerrar ]   │
└──────────────────────────────────────────────┘
```

---

## Pantalla 4 — Visor de contenido (C2)

### Wireframe — escritorio (`FlitModal full`)

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ Consumo de IA                                                                     (✕) │
│ Contenido de la llamada                                                               │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ 30 nov 2026 · 10:42:15 · ocr_factura_soat · claude-haiku-4-5-20251001                 │
│ Este acceso quedó registrado en la auditoría con tu motivo.                           │
│ ┌ △ Uno de los textos puede estar recortado: el registro guarda hasta 64 KB por texto.┐│  ← solo si posiblementeRecortado
│ └─────────────────────────────────────────────────────────────────────────────────────┘│
│                                                                                       │
│ Prompt  (12,4 KB)                         │ Respuesta  (3,1 KB)                       │
│ ┌───────────────────────────────────────┐ │ ┌───────────────────────────────────────┐ │
│ │ Eres un asistente que lee facturas de │ │ │ {"numero_factura": "FV-00012",        │ │
│ │ SOAT. Extrae el número de factura, la │ │ │  "valor_total": 512300,               │ │
│ │ fecha y el valor total del documento  │ │ │  "fecha": "2026-11-28"}               │ │
│ │ adjunto…                              │ │ │                                       │ │
│ │                          (scroll ↕)   │ │ │                                       │ │
│ └───────────────────────────────────────┘ │ └───────────────────────────────────────┘ │
│                                                                                       │
│                                                                         [ Cerrar ]    │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- Texto como **nodos de texto** en un bloque `font-mono text-[0.8125rem] whitespace-pre-wrap
  break-words`, con su propio scroll vertical en escritorio. Cada bloque es una región enfocable
  (`tabIndex=0`, `role="region"`, `aria-label="Prompt"` / `"Respuesta"`) para desplazarla con
  teclado. Nada de `dangerouslySetInnerHTML`, ni resaltado, ni markdown renderizado (C2-02).
- Texto nulo: «No se guardó el prompt de esta llamada.» / «No se guardó la respuesta de esta
  llamada.»
- **Sin botón «Copiar»** (ver Decisiones). **Primaria: ninguna**; «Cerrar» secundario.
- Al cerrar (✕, Escape, velo o «Cerrar») el texto **se borra del estado** y el foco vuelve a
  «Ver contenido». Volver a verlo exige un motivo nuevo (cada lectura es un acceso auditado).
  Cerrar el panel de detalle también lo borra (C2-02).
- Foco al abrir: el título del modal.

### Wireframe — móvil

```
┌───────────────────────────────┐
│ Consumo de IA             (✕) │
│ Contenido de la llamada       │
├───────────────────────────────┤
│ 30 nov 2026 · 10:42:15        │
│ ocr_factura_soat              │
│ Este acceso quedó registrado  │
│ en la auditoría con tu motivo.│
│ Prompt (12,4 KB)              │
│ Eres un asistente que lee     │
│ facturas de SOAT. Extrae …    │
│ …(sigue, sin scroll interno)  │
│ Respuesta (3,1 KB)            │
│ {"numero_factura": …}         │
│ [          Cerrar           ] │
└───────────────────────────────┘
```

Una columna: Prompt y luego Respuesta, apilados, sin scroll interno (scroll del modal). «Cerrar» a
todo el ancho al final.

---

## Responsive (< `lg`)

| Pieza | Comportamiento |
|---|---|
| Cabecera | Acciones (Exportar CSV + nota) se apilan bajo el título a todo el ancho (`PageHeaderCard` ≤ 640 px ya lo hace). |
| Rango | `RangoFechas` a todo el ancho; la ayuda pasa debajo. |
| Barra de filtros | Envuelve (`flex-wrap`); buscador a todo el ancho, «Filtros» debajo. Panel: rejilla de 1 columna (2 desde `sm`). Una sola altura de control por barra. |
| Tabla | `DataTable` en tarjetas ≤ 900 px; la primera celda (fecha, botón) es el título; Tokens y Duración `soloEscritorio`. |
| Pie | Texto arriba, «Cargar más» a todo el ancho abajo. |
| Panel | `Drawer` a todo el ancho; `Fichas` en una columna. |
| Modal de motivo | `FlitModal` estándar con margen de 12 px; botones en columna (primaria arriba) por debajo de `sm`. |
| Visor | `full`; columnas → apiladas, sin scroll interno. |

## Interacción y notificaciones

**Feedback de controles (nada plano):**

| Control | Hover | Foco |
|---|---|---|
| Fila de la tabla | Velo `--kit-hover` del `DataTable`; cursor `pointer` | El botón de la primera celda con `flit-focus` |
| Fila marcada (panel abierto) | `filaMarcada` (velo + filete del acento) | — |
| Chips de filtro, ✕ | Los del kit `.filtro-activo` | `flit-focus` |
| «Exportar CSV», «Cargar más», «Ver contenido», «Cerrar», «Reintentar» | `flitBtnSecondary` / `flitBtnSecondarySm` (tono de fondo del token) | `flit-focus` |
| «Aplicar filtros», «Ver contenido» (modal) | `GradientButton` | `flit-focus`; `disabled` distinguible (opacidad del kit + `cursor-not-allowed`) |
| Filas de «Misma operación» | Velo `--flit-bg-hover` + chevron | `flit-focus` |
| Acordeones | Los de `FlitAcordeon` | `flit-focus` |
| Regiones de texto del visor | — | `flit-focus` (son enfocables) |

Transiciones solo `transition-colors` ≤ `--flit-duration-base`. Sin animaciones de entrada propias
(el `Drawer` y el modal usan las del kit, si las tienen, sin añadir).

**Notificaciones (una por acción):**

| Acción | Resultado | Patrón |
|---|---|---|
| Buscar / cambiar filtros | Error | Estado de error de la tabla (no toast) |
| Cargar más | Error | `InlineAlert` bajo la tabla (no toast) |
| Abrir detalle | Error / 404 | Estados del panel (no toast) |
| Ver contenido | Error de campo o del servidor | En el modal, `role="alert"` (no toast) |
| Ver contenido | 503 auditoría | Aviso persistente en el panel (no toast) |
| Exportar | Éxito | Toast cerrable `toastOk`, una frase |
| Exportar | Error (422, 429, 503, red) | Aviso de página `AvisoVisible`, cerrable |

Anuncios para lector (`role="status"` siempre montado, polite): «Se cargaron {n} llamadas.» tras
cada búsqueda o «Cargar más»; «Preparando el archivo de consumo de IA.» al exportar.

---

## Accesibilidad (checklist)

- [ ] Una sola `<h1>` («Consumo de IA»); títulos de bloque del panel como `<h2>`/`<h3>` en orden.
- [ ] `RangoFechas` con `etiqueta="Rango de fechas"` y `describedBy` hacia la ayuda y el error.
- [ ] Buscador con `aria-label` «Usuario (login o id exacto)» (el placeholder no basta como nombre).
- [ ] Cada campo del panel con `<label>` visible asociado; errores enlazados con `aria-describedby` y `role="alert"`.
- [ ] Tabla con `ariaLabel="Llamadas a IA"`; la primera celda es un `<button>` con nombre accesible «Ver detalle de la llamada del {30 nov 2026, 10:42:15}». La fila clicable no es la única vía.
- [ ] `StatusChip` con texto (no solo color).
- [ ] Costo nulo «—» con texto oculto «sin costo calculado»; usuarios no-login («Tarea programada») son texto, no iconos.
- [ ] `Drawer`, modal de motivo y visor: `role="dialog"` + `aria-modal` (kit), foco atrapado, Escape cierra el de más arriba, foco devuelto al control que lo abrió.
- [ ] `<textarea>` con `<label>`, ayuda y contador en `aria-describedby`; botón deshabilitado con motivo explicado en la ayuda visible.
- [ ] Botones con texto («Ver contenido», «Exportar CSV», «Cargar más», «Cerrar»); ✕ con `aria-label`.
- [ ] «Cargando…» y «Preparando el archivo…» con `aria-busy`.
- [ ] Regiones de texto del visor enfocables y con `aria-label`.
- [ ] Contraste ≥ 4,5:1 en claro y oscuro; error con `--flit-danger-ink`; aviso con `--flit-warning-text`; único waiver: pares de `scripts/contraste-waivers.json`. Tinta terciaria solo para texto secundario que cumpla 4,5:1.
- [ ] Sin dependencia del color: resultado, recortado y restringido tienen texto.
- [ ] Revisado en los dos temas (tokens `--flit-*` / `--kit-*`, sin `bg-white` ni grises crudos).

## Notas para QA

1. La URL es `/admin/consumo-ia` en todo momento: cambiar rango, filtros, abrir detalle o ver contenido no añade query ni path (C1-03, C1-08).
2. Sin `ia_consumo`: sin entrada de menú, acceso denegado y **cero** peticiones a `/api/ia-consumo` (C1-02, C1-06).
3. Al entrar: rango = últimos 7 días en hora Colombia y búsqueda automática.
4. Rango de 32 días, fin futuro, inicio antes de la ventana: error local bajo el rango y **ninguna** petición; 31 días exactos busca.
5. Escribir en el buscador no busca; Enter sí. Aplicar filtros busca una vez.
6. 50 filas + «Cargar más» añade sin borrar; sin `siguienteCursor` el pie dice «No hay más llamadas en este rango.» Nunca aparece un total.
7. Error de búsqueda tras una con filas: la tabla queda **sin filas** y con Reintentar; error en «Cargar más»: las filas se quedan.
8. Panel: ninguna cadena de prompt/respuesta en el DOM antes de dar un motivo; «Ver contenido» ausente sin `verContenido`, y sustituido por texto en restringido o sin contenido.
9. Motivo: 9 caracteres → botón deshabilitado; con `123456` o un correo → error en línea; 10 y 150 → habilitado. 200 → texto visible; cerrar y reabrir el panel → el texto ya no está en el DOM.
10. Exportar: nombre `consumo-ia_AAAAMMDD-HHmm.csv` + toast; 422 → aviso de página con el tope, sin Reintentar; 503 de contenido → aviso persistente, no toast.

## Decisiones y descartes

- **Disposición A (bandeja + `Drawer`)** sobre vista partida: ver tabla comparativa arriba.
- **Análoga del mismo público: `pages/PesvLogPii.tsx`** (log de accesos PII, admin): misma familia
  (cabecera + rango + filtros + tabla de auditoría). **No se copia** su peso: las tarjetas de «Top»
  (KPIs) no responden a esta visita, sus inputs no tienen `<label>` y sus filtros van en query
  (prohibido aquí). Sí se hereda su lección del Bug #11772: bajo error no se afirma nada (ni filas
  viejas ni «0»). Panel lateral: precedente `components/torre/FichaPlacaDrawer.tsx`. Exportación:
  `components/flito/ExportarCola.tsx` (`avisoDeError`, `AvisoVisible`, candado, nota bajo el botón).
- **Sin primaria permanente en la página**: la acción de la visita es buscar, y su peso lo lleva
  «Aplicar filtros» del kit. Exportar es secundario (mismo criterio que las colas). Una primaria por
  superficie: página → Aplicar filtros; panel → ninguna; modal → Ver contenido; visor → ninguna.
- **«Ver contenido» secundario en el panel**: es un acceso excepcional y auditado; darle peso de
  primaria lo convertiría en la acción por defecto.
- **Contenido en un modal aparte, no dentro del panel**: el panel queda siempre sin texto (C1-05) y
  el texto vive en una superficie efímera que se borra al cerrar (C2-02). El visor es `full` porque
  un prompt puede pesar 64 KB y en 30 rem no se lee.
- **Restringido/sin contenido avisados en el panel antes de pedir motivo**: no se pide escribir un
  motivo para una consulta que el servidor va a rechazar. El 403/404 del servidor se sigue
  manejando en el modal porque el servidor manda (lista de restringidos puede cambiar, R1).
- **Sin «Copiar» en el visor**: copiar un texto con datos personales al portapapeles es una vía de
  fuga que la auditoría no registra. Si el humano lo quiere, se pregunta; no se añade por costumbre.
- **Búsqueda por Enter, no al teclear**: el limitador es de 60/min y el filtro de usuario es exacto.
- **Sin chip para el rango**: es obligatorio; un ✕ que no se puede usar confunde.
- **`DataTable` en tarjetas por debajo de 900 px** (comportamiento por defecto del kit), no
  `matriz` con scroll lateral: con 8 columnas, la tarjeta con 6 campos se lee mejor en 375 px.
- **Slugs de proceso/módulo en mono**, sin nombres «bonitos»: no hay catálogo de nombres legibles y
  el slug es lo que se filtra y lo que sale en el CSV. Inventar nombres sería alcance nuevo.
- **Éxito de exportación en toast, errores en aviso de página**: el éxito es puntual; el 422 sigue
  siendo cierto mientras no cambie el filtro (principios, «Notificaciones»). Difiere de las colas
  SOAT/Impuestos (que usan la banda también para el éxito); se elige el principio sobre la costumbre.
- **Sin efectos**: ni KPIs, ni gráficas, ni iconos decorativos en filas, ni animaciones propias.
  Ningún componente nuevo de kit: todo es `PageHeaderCard`, `RangoFechas`, `PanelFiltros`,
  `FlitSelect`, `DataTable`, `StatusChip`, `Drawer`, `Fichas`, `ListaFila`, `FlitAcordeon`,
  `InlineAlert`, `FlitModal`, `GradientButton`, `flitBtnSecondary*`, `Cargador`
  (`ErrorVista`/`Vacio`), `PageContentSkeleton`, `ToastFlito`, `AvisoVisible`.

### Mapeo de resultado → `StatusChip`

| `resultado` | Texto | Tono |
|---|---|---|
| `exito` | Éxito | `success` |
| `rate_limit` | Límite del proveedor | `warning` |
| `timeout` | Tiempo agotado | `warning` |
| `cancelado` | Cancelado | `neutral` |
| `no_configurado` | Sin configurar | `neutral` |
| `red` | Error de red | `danger` |
| `error_proveedor` | Error del proveedor | `danger` |
| `rechazado` | Rechazado | `danger` |
| `respuesta_invalida` | Respuesta inválida | `danger` |

## Dudas abiertas

1. **Aviso del 503 de contenido.** C2-03 dice «aviso de página». Con el panel abierto la página
   queda velada; la spec lo pinta **dentro del panel** (la superficie visible), persistente y no
   toast. Alternativa literal: cerrar también el panel y pintarlo sobre la tabla (se pierde el
   contexto de la llamada). Recomendación: dentro del panel. El E2E de C2 debe buscar el aviso ahí.
2. **Restringido antes del motivo.** La spec usa `PROCESOS_CONTENIDO_RESTRINGIDO` de
   `shared-types` para no ofrecer «Ver contenido» en esos procesos. El E2E de C2-05 («un registro de
   `validar_identidad` muestra la restricción») pasa igual, pero ve la explicación en el panel, no
   tras el 403. Si el humano prefiere forzar siempre el viaje al servidor, el botón se muestra y la
   explicación sale en el modal.

---

## Brief de mockup (maqueta HTML descartable)

**Archivo:** `docs/ux/mockups/ia-consumo-visor.html`, autocontenido, con las clases y patrones de
`components/flit/` y `components/shell/` (tokens `--flit-*` / `--kit-*`, sin HEX sueltos), sin JS
de negocio ni red. Capturas `docs/ux/mockups/ia-consumo-visor-<estado>.png` a 1366×768 y 375×812,
en tema claro y una muestra en oscuro (página llena + visor).

**Vistas a mostrar (una sección por vista):**

| # | Vista | Estado | Escritorio | Móvil |
|---|---|---|---|---|
| 1 | Página | Cargando catálogos (`PageContentSkeleton`) | sí | — |
| 2 | Página | Error de catálogos con Reintentar | sí | — |
| 3 | Página | Lleno: 8 filas visibles de 50, chips «Resultado: Error del proveedor» y «Módulo: soat», pie + «Cargar más», botón y nota de exportar | sí | sí (tarjetas) |
| 4 | Página | Cargando búsqueda (esqueleto de tabla, filtros visibles) | sí | — |
| 5 | Página | Error de búsqueda: «La consulta tardó demasiado. Reduce el rango de fechas y vuelve a intentarlo.» + Reintentar | sí | — |
| 6 | Página | Vacío: «No hay registros en este rango» + «Amplía el rango de fechas (hasta 31 días) o quita algún filtro.» + Limpiar filtros | sí | sí |
| 7 | Página | Error local del rango: «Una consulta admite hasta 31 días. Acota el rango.» bajo el selector | sí | — |
| 8 | Página | Panel «Filtros» abierto con los 9 campos y «Aplicar filtros» | sí | sí |
| 9 | Página | Aviso de página del 422: «El filtro supera las 2.000 filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.» | sí | — |
| 10 | Panel | Lleno, llamada con error del proveedor (bloque Error, Contenido con botón, «Misma operación (2)») | sí | sí |
| 11 | Panel | Variantes del bloque Contenido: restringido / sin contenido / puede estar recortado | sí (tres recortes del bloque) | — |
| 12 | Panel | Cargando (esqueleto) y 404 «No encontramos ese registro.» | sí | — |
| 13 | Panel | Aviso persistente del 503 de contenido en la cabecera del cuerpo | sí | — |
| 14 | Modal motivo | Inicial con 6 caracteres («mínimo 10», primaria deshabilitada) | sí | sí |
| 15 | Modal motivo | Válido (63/150, primaria habilitada) | sí | — |
| 16 | Modal motivo | Error en línea por dígitos | sí | — |
| 17 | Modal motivo | Restringido (explicación + Cerrar) | sí | — |
| 18 | Visor | Lleno con aviso «puede estar recortado» | sí | sí (apilado) |

**Datos ficticios (sin PII real):** usuarios `operador.demo`, `analista.prueba`, «Tarea programada»;
placa `TST123`; entidad `tramite · 4f1c9a2e-…`; procesos `ocr_factura_soat` (soat),
`ocr_recibo_impuesto` (impuestos), `ocr_derecho_tramite` (tramites), `validar_identidad`; modelos
`claude-haiku-4-5-20251001`, `claude-sonnet-4-5-20250929`; tokens 3.412/288, 12.904/1.102; costos
`0,0049`, `0,0553`, `—`; duraciones `2,1 s`, `820 ms`, `30,0 s`; ventana desde 30 ago 2026; rango
24–30 nov 2026; tope 2.000. Prompt ficticio: «Eres un asistente que lee facturas de SOAT. Extrae el
número de factura, la fecha y el valor total del documento adjunto y responde en JSON.» Respuesta:
`{"numero_factura": "FV-00012", "valor_total": 512300, "fecha": "2026-11-28"}`. Error ficticio:
código `overloaded_error`, mensaje «El proveedor está saturado; volver a intentar más tarde.»

**No mostrar:** totales, KPIs, gráficas, columna Proveedor o Placa en la tabla, texto de prompt en
la tabla o el panel, botón «Copiar», filtros en la barra de direcciones simulada, segunda primaria
en ninguna vista.
