# UX slim — Gestión de trámites: ficha técnica, soportes uno a uno y visor de factura (Épica #14713, bloque 6 de 6)

Modo: **slim**, porque extiende pantallas que ya existen. Manda la **Decisión 12** de la Épica: (a) descarga individual de soportes, (b) un visor de factura de venta más grande que carga el archivo bajo demanda y (c) el detalle completo del trámite, con la factura y la ficha técnica que trae FLIT 2.
Módulo: `flito-tramites` (`/api/flito/tramites`), no el legacy `tramites`.
Mockup: `docs/ux/mockups/epica-14713-bloque6-detalle-tramite.html` (lo genera el hilo con el brief del final).

Análogas leídas: `ModalDetalleTramite.tsx`, `SeccionesDetalle.tsx`, `SeccionSoportes.tsx`, `ModalFacturaVenta.tsx`, `VisorSoportes.tsx` y `FlitoTramites.tsx` (cómo se abre hoy la factura). Todas son de Operaciones y todas tutean, así que **esta spec tutea**.

---

## Superficie tocada

| # | Superficie | Componente | Cambio |
|---|---|---|---|
| 1 | Detalle del trámite → sección **Vehículo** | `BloqueVehiculo` (`SeccionesDetalle.tsx`) | Se agrega una subsección **Ficha técnica** debajo de la tarjeta de placa |
| 2 | Detalle del trámite → sección **Soportes** | `SeccionSoportes.tsx` | Se agrega la fila **Factura de venta de FLIT**, cada documento recibe su botón **Descargar** y el copy de error se pule |
| 3 | Visor de la factura de venta | `ModalFacturaVenta.tsx` | Pasa a pantalla grande (`FlitModal full`), pide el archivo **cuando se abre** y tiene sus 4 estados propios |
| 4 | Tabla → celda Soportes → «Factura de venta» | `CeldaFacturaVenta` + `verFactura` en `FlitoTramites.tsx` | El enlace abre el visor **de inmediato**. La carga y los errores pasan dentro del visor; se quita el toast de 404 |

**Lo que no cambia:** las columnas, los filtros y la barra de la tabla; el lateral «Estado de la gestión»; el índice del detalle (siguen siendo seis entradas); las acciones del bloque Vehículo; el ZIP; Costos; Historial.

---

## Delta de claridad (qué se ve y qué se calla)

**Quién abre el detalle y para qué:** un operador (`admin`, o `auditor` en modo consulta) quiere consultar un trámite y bajar sus papeles. Tiene que poder confirmar con qué vehículo trabaja (clase, cilindraje y demás, que es lo que esta Épica corrige con el ≤125 cc) y obtener **un** documento concreto sin armar un ZIP.

**Qué se ve primero:** no cambia. Primero el bloque Vehículo, con placa, nombre y acciones. La ficha técnica va **dentro** del bloque Vehículo, debajo de la tarjeta de placa: es dato del vehículo y no merece una séptima entrada en el índice. Las acciones (Solicitar / Entregar) siguen en el encabezado del bloque, por encima de la ficha. La ficha no las desplaza.

**Qué se calla:** la tabla no gana nada. Ningún dato de la ficha técnica sube a la fila; viven solo en el detalle, a un clic. La factura **no se descarga** al pintar la fila ni al abrir el detalle: el detalle solo sabe *si existe* (`costos.tieneFacturaVenta`).

**Densidad:** la tabla queda igual. El detalle crece con 7 datos y 1 fila de soporte, porque así lo pidió el PO en la Decisión 12. Se contiene así: la ficha va en una subsección con su propio rótulo y los identificadores largos (motor y serie) quedan en su propia fila.

### 1. Ficha técnica (dentro de Vehículo)

Rótulo de la subsección: **Ficha técnica**, en `text-xs font-semibold` y en el tono `secundario`, igual que «Propietario principal» y «Empresa gestora».

Se pinta en dos grupos `dl`, en este orden:

| Orden | Etiqueta | Origen (requerimiento R1) | Formato |
|---|---|---|---|
| 1 | **Clase** | la clase tal como la manda FLIT (`vehicles.vehicle_class`), que es la que decide el ≤125 cc | Texto tal cual |
| 2 | **Carrocería** | `vehicles.carroceria` | Texto tal cual |
| 3 | **Cilindraje** | `vehicles.cilindraje` (texto) | Si es numérico: decimal con coma y sufijo «cc», **sin redondear ni recortar** (`124.6` → «124,6 cc»; `0` → «0 cc»). Si no es numérico, el texto crudo |
| 4 | **Capacidad** | FLIT 2 (R1: confirmar columna y unidad) | Tal como la manda FLIT. **No se inventa la unidad**: si FLIT la manda («5 pasajeros», «1,5 t»), se muestra; si no, solo el número |
| 5 | **Año modelo** | `vehicles.year` | Número de 4 cifras, **sin separador de miles** («2025», nunca «2.025») |
| 6 | **Número de motor** | `vehicles.num_motor` | `tabular-nums break-all` |
| 7 | **Número de serie** | `vehicles.num_serie` | `tabular-nums break-all` |

- Grupo A (1–5): el `grid` del detalle (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-3`).
- Grupo B (6–7): `grid-cols-1 sm:grid-cols-2`. Los identificadores largos van juntos y no rompen la rejilla corta.
- La línea meta de la tarjeta (tipo de vehículo · servicio · VIN) **no cambia**. Ahí sale el tipo de vehículo de FLITO; «Clase» en la ficha es la clase de FLIT. Son datos distintos, cada uno con su lugar.

**Cuando falta un dato: «Sin dato»**, con el estilo `sinDato` que ya existe (cursiva, tono tenue). Descarté las otras dos opciones:
- «—» lo leen distinto los lectores de pantalla («guion», o nada) y en Cilindraje se puede confundir con 0.
- «Sin dato de FLIT» repetido 7 veces es ruido. Además, todo el resto del detalle ya usa «Sin dato» y mezclar dos rótulos en la misma ventana es inconsistente.

El origen se nombra **una vez**, en el vacío de la subsección (ver Estados).

### 2. Soportes

Orden dentro de la sección:

1. **Factura de venta de FLIT**: una fila propia arriba, que sale solo si `tieneFacturaVenta`. Lleva «Ver factura» (`claseBoton('secondary','sm')`) y «Descargar» (`claseBoton('ghost','sm')`, solo con permiso de descarga).
   - Depende del **detalle**, no de la lista de soportes: si la lista falla, la factura sigue a mano.
   - **Sin duplicados:** si la lista trae un documento de tipo `factura_venta`, ese no se repite como tarjeta.
2. **Documentos del trámite**: las tarjetas de hoy (origen · nombre del archivo · fecha). Cada una suma, abajo a la derecha, el botón **Descargar** (`claseBoton('ghost','sm')`), solo con permiso de descarga.
3. «Ver los documentos» (secundario), igual que hoy.
4. El fieldset «Descargar en un ZIP», igual que hoy.

- El conteo «Soportes (n)», en el título y en el índice, **incluye la factura** cuando se muestra. El número tiene que coincidir con lo que se lista.
- El botón de descarga lleva **texto «Descargar», no un ícono**. El kit (`kit/Icono`) no tiene glifo de descarga y crear uno sería un patrón nuevo. Además, el texto se entiende sin pasar el puntero.

### 3. Visor de la factura de venta

- Usa `FlitModal` con `full`, el mismo tamaño que «Documentos de…» (`VisorSoportes`). Hoy es `max-w-md` con un iframe de 70vh, y en escritorio queda angosto.
- Título: **Factura de venta · FLIT-0132456**. Debajo, en una línea secundaria, la placa y el nombre con el que se descargará el archivo.
- **Bajo demanda:** el visor se abre al instante y pide `GET /flito/tramites/:id/factura-venta` **una vez abierto**.
  - No hay precarga en la fila ni en el detalle, y no se guarda en caché entre aperturas (`no-store`): cada apertura pide el archivo de nuevo.
  - Si se cierra mientras carga, la respuesta se descarta.
  - Al cerrar se revoca la URL `blob:`.
- El componente lo comparten Gestión de trámites e Impuestos (es el mismo documento). El cambio aplica a los dos, con un prop `puedeDescargar` que en Impuestos queda en `true` por defecto, para no cambiar el permiso de ese módulo.

### Acción primaria (una por superficie)

- **Detalle:** no cambia. Ninguna de las piezas nuevas tiene peso primario: «Ver factura» es secundaria y cada «Descargar» es ghost. No se suma ninguna primaria.
- **Visor de factura:** la primaria es **Descargar**, y «Cerrar» es secundario. Sin permiso de descarga no hay primaria: el visor queda en modo consulta y solo muestra «Cerrar».

---

## Wireframes

### Detalle — escritorio (≥ `lg`), solo la parte que cambia

```
┌ Gestión Trámites · 12 de 340 ───────────────────────────────────────────────────────────────┐
│ FLIT-0132456   [FLIT 2] [Asignado]                         ‹ Anterior  Siguiente ›    ✕     │
├───────────────────────┬─────────────────────────────────────────────────────────────────────┤
│ Estado de la gestión  │ Vehículo                       [Solicitar SOAT] [Solicitar…] [Entregar]│
│ (sin cambios)         │  ┌──────────┐ YAMAHA NMAX 155                                       │
│                       │  │ ABC12D   │ Motocicleta · Particular · VIN 9FKXXXXXXXXXXXX01      │
│ ─────────────         │  └──────────┘                                                       │
│ Vehículo  ◀           │  Ficha técnica                                                      │
│ Resumen               │  Clase            Carrocería          Cilindraje                    │
│ Propietario y gestora │  MOTOCICLETA      SIN CARROCERÍA      155,1 cc                      │
│ Soportes (4)          │  Capacidad        Año modelo                                        │
│ Costos y facturación  │  2 pasajeros      2025                                              │
│ Historial             │  Número de motor               Número de serie                      │
│                       │  G3R9E-0123456                 Sin dato                             │
│                       │ ─────────────────────────────────────────────────────────────────── │
│                       │ Resumen …                                                           │
│                       │ Propietario y gestora …                                             │
│                       │ Soportes (4)                                                        │
│                       │  Factura de venta de FLIT                [Ver factura]  Descargar   │
│                       │  ─────────────────────────────────────────────────────────────────  │
│                       │  ┌ SOAT ───────────────────────┐ ┌ Impuesto ──────────────────────┐ │
│                       │  │ ABC12D-SOAT.pdf             │ │ liquidacion-ABC12D.pdf         │ │
│                       │  │ 12 nov 2026       Descargar │ │ 10 nov 2026          Descargar │ │
│                       │  └─────────────────────────────┘ └────────────────────────────────┘ │
│                       │  ┌ Impuesto ───────────────────┐                                    │
│                       │  │ pago-ABC12D.pdf             │                                    │
│                       │  │ 11 nov 2026       Descargar │                                    │
│                       │  └─────────────────────────────┘                                    │
│                       │  [Ver los documentos]                                               │
│                       │  ── Descargar en un ZIP (sin cambios) ──                            │
│                       │  [■ Descargar seleccionados (.zip)]                                 │
└───────────────────────┴─────────────────────────────────────────────────────────────────────┘
```

En el ejemplo, «Soportes (4)» son la factura más tres documentos. Si un documento falla al descargarse, el error sale **debajo de esa tarjeta** (ver Notificaciones).

### Detalle — móvil (< `lg`, 375 px)

```
┌ Gestión Trámites · 12 de 340      ✕ ┐
│ FLIT-0132456  [FLIT 2] [Asignado]   │
│ ‹ Anterior   Siguiente ›            │
│ Estado de la gestión (arriba, igual)│
│ [Vehículo|Resumen|…] índice sticky  │
├─────────────────────────────────────┤
│ Vehículo                            │
│ [Solicitar SOAT] [Entregar]  (wrap) │
│ ┌──────┐ YAMAHA NMAX 155            │
│ │ABC12D│ Motocicleta · Particular   │
│ └──────┘                            │
│ Ficha técnica                       │
│ Clase                               │
│ MOTOCICLETA                         │
│ Carrocería                          │
│ SIN CARROCERÍA                      │
│ Cilindraje                          │
│ 155,1 cc                            │
│ … (una columna: Capacidad, Año      │
│ modelo, Número de motor, Número de  │
│ serie — partido con break-all)      │
│                                     │
│ Soportes (4)                        │
│ Factura de venta de FLIT            │
│ [Ver factura]  Descargar     (wrap) │
│ ┌ SOAT ───────────────────────────┐ │
│ │ ABC12D-SOAT.pdf                 │ │
│ │ 12 nov 2026          Descargar  │ │
│ └─────────────────────────────────┘ │
│ … (tarjetas en una columna)         │
└─────────────────────────────────────┘
```

### Visor de la factura — escritorio (`FlitModal full`)

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                        Factura de venta · FLIT-0132456                               ✕   │
│                  ABC12D · Se descarga como ABC12D-MEDELLIN.pdf                           │
│ ┌──────────────────────────────────────────────────────────────────────────────────────┐ │
│ │                                                                                      │ │
│ │                    <iframe: la factura, toda la altura restante>                     │ │
│ │                                                                                      │ │
│ │                                                                                      │ │
│ └──────────────────────────────────────────────────────────────────────────────────────┘ │
│ [■ Descargar]  [Cerrar]                                                                  │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

### Visor de la factura — móvil

```
┌ Factura de venta · FLIT-0132456   ✕ ┐
│ ABC12D · ABC12D-MEDELLIN.pdf        │
│ ┌─────────────────────────────────┐ │
│ │ <iframe, alto restante>         │ │
│ │                                 │ │
│ └─────────────────────────────────┘ │
│ ¿No ves la factura? Abrir en otra   │
│ pestaña                             │
│ [■ Descargar]  [Cerrar]      (wrap) │
└─────────────────────────────────────┘
```

---

## Estados (4) + copy

### A. Ficha técnica (subsección de Vehículo, depende de `/detalle`)

| Estado | Qué se ve |
|---|---|
| Cargando | Un esqueleto de esa estructura (5 pares rótulo/valor y luego 2) con `aria-busy`. Si `Cargando` del kit no lo da, se usa `Cargando que="la ficha técnica"`. La tarjeta de placa y las acciones **no esperan**: salen de la fila |
| Error | `ErrorSeccion`: «No se pudo cargar la ficha técnica del vehículo. Vuelve a intentarlo.» y el botón **Reintentar**, con el mismo `nonce` del detalle. Nunca `errorMessage(e)` |
| Vacío | Si **los 7** campos vienen nulos: `FlitEmpty` «FLIT no trajo la ficha técnica de este vehículo. Si la necesitas, revísala en FLIT; aquí se verá en la próxima sincronización.» Si el trámite es de FLIT 1 y backend confirma (R1) que FLIT 1 no la envía: «Los trámites de FLIT 1 no traen la ficha técnica del vehículo. Consúltala en FLIT.» |
| Lleno | Los dos grupos, con «Sin dato» en cada campo que falte |

### B. Lista de soportes (sección Soportes)

| Estado | Qué se ve |
|---|---|
| Cargando | Como hoy (`Cargando que="los soportes"`). La fila de la factura sale en cuanto llega el detalle, sin esperar la lista |
| Error | **Cambia el copy.** Hoy concatena `errorMessage(e)`. Pasa a: «No se pudieron cargar los soportes de este trámite. Vuelve a intentarlo.» con el botón **Reintentar los soportes**. Si hay factura, su fila sigue arriba y operable |
| Vacío | Sin documentos y sin factura: «Este trámite todavía no tiene documentos. Aparecerán aquí cuando se cargue el SOAT, el impuesto o la factura de FLIT.» Con factura y sin documentos: solo la fila de la factura, sin vacío ni «Ver los documentos» |
| Lleno | Factura arriba, tarjetas con «Descargar», «Ver los documentos» y ZIP |
| Sin permiso de ver (`ver_soportes`) | Como hoy: «Tu usuario no tiene acceso a los soportes de los trámites.» Sin fila de factura |

### C. Descarga de un documento (por tarjeta y en la fila de la factura)

| Estado | Qué se ve |
|---|---|
| En curso | El botón dice «Descargando…», queda `disabled` con `aria-busy="true"`. Los demás botones siguen activos, porque cada descarga es independiente. Hay un guardia anti doble clic por documento |
| Éxito | El navegador baja el archivo con el nombre que manda el servidor. El botón vuelve a «Descargar». Sin toast (ver Notificaciones); hay un anuncio `aria-live="polite"` oculto: «Descargado: ABC12D-SOAT.pdf» |
| Error | En línea, debajo de esa tarjeta o fila, con `role="alert"` y en `--flit-danger-ink`. Copy en la tabla siguiente |

### D. Visor de la factura

| Estado | Qué se ve | Acciones |
|---|---|---|
| Cargando | Esqueleto del área del documento a toda la altura, más `role="status"`: «Trayendo la factura desde FLIT…» | Solo «Cerrar» (Descargar aparece cuando hay archivo) |
| Error transitorio (502, red, timeout) | `role="alert"` dentro del modal: «No pudimos traer la factura desde FLIT. Puede ser algo pasajero: vuelve a intentarlo.» | **Reintentar** (secundario) y Cerrar |
| Vacío, «no existe» (404 «no tiene factura») | `FlitEmpty`: «Este trámite no tiene factura de venta en FLIT. Cuando FLIT la cargue, la verás aquí después de la próxima sincronización.» | Solo Cerrar; no hay nada que reintentar |
| Lleno | El iframe con la factura | **Descargar** (primaria, con permiso) y Cerrar; en móvil, también «Abrir en otra pestaña» |

### Copy de errores (de la factura y de cualquier soporte)

Tratamiento: **tú**, como el resto de Gestión de trámites. Nunca se muestra `e.message`, un código HTTP ni la URL firmada.

| Caso | Dónde | Copy | Siguiente paso |
|---|---|---|---|
| **No disponible en FLIT** (404 «ya no está disponible en FLIT») | Visor / fila de la factura | «FLIT ya no tiene disponible esta factura. Pídele a FLIT que la vuelva a cargar y ábrela de nuevo.» | Cerrar (sin Reintentar: el 404 es definitivo) |
| **Documento que ya no existe** (404 de un soporte) | Bajo la tarjeta | «Este documento ya no está disponible. Actualiza la lista para ver los soportes vigentes.» | **Actualizar soportes**, que vuelve a pedir la lista |
| **Fallo de descarga** (502 / red / timeout) | Visor, o bajo la tarjeta | Factura: «No pudimos traer la factura desde FLIT. Puede ser algo pasajero: vuelve a intentarlo.» Otro soporte: «No se pudo descargar «ABC12D-SOAT.pdf». Vuelve a intentarlo.» | **Reintentar** |
| **Sin permiso** (403, p. ej. el permiso se retiró durante la sesión) | Visor, o bajo la tarjeta | Ver: «Tu usuario no tiene acceso a la factura de venta. Si la necesitas, pídele acceso a un administrador.» Descargar: «Tu usuario no tiene permiso para descargar soportes. Puedes consultarlos con «Ver los documentos».» | Cerrar / «Ver los documentos» |

---

## Responsive y feedback del delta

**Móvil (< `lg`):**
- **Ficha técnica:** cae a una columna. Motor y serie se parten con `break-all` y nada desborda.
- **Fila de la factura:** el rótulo arriba y los botones debajo (`flex flex-wrap gap-2`).
- **Tarjetas de soporte:** una columna (ya es `grid-cols-1 sm:grid-cols-2`). La línea fecha + «Descargar» va en `flex flex-wrap justify-between`.
- **Visor:** `full` ocupa toda la altura útil y el iframe se lleva el resto. Hay una línea extra solo en móvil, «¿No ves la factura? Abrir en otra pestaña» (enlace al `blob:` con `target="_blank" rel="noopener"`), porque Chrome de Android no pinta un PDF dentro de un iframe. El pie de botones envuelve.

**Feedback:** «Descargar», «Ver factura», «Reintentar», «Actualizar soportes» y «Abrir en otra pestaña» usan `claseBoton`, que ya trae el hover sutil (`--flit-bg-hover` / tono del token), `transition-colors` y el foco del kit (`flit-focus`). Todos los botones de una misma fila tienen la misma altura (`sm`). La tarjeta de soporte **no** es clicable entera, para no tener dos objetivos por documento: solo su botón responde. No hay animaciones, sombras nuevas ni íconos nuevos.

**Notificaciones:**
- **Errores de descarga y del visor:** en línea dentro del modal, con `role="alert"`, como manda el principio «error de un modal → en el modal, no toast». Se cierran al reintentar o al cerrar el modal.
- **Éxito de una descarga individual: sin toast.** La barra de descargas del navegador ya lo confirma y un toast por archivo apilaría ruido. Para lector de pantalla queda el anuncio `aria-live` oculto.
- **El ZIP** conserva su aviso en página (`AvisoVisible`), como hoy.
- **Celda de la tabla:** se retira el `toastError` del 404 de `verFactura`, porque ahora el visor abre y muestra el estado dentro.

---

## Permiso / slug

Sin `PageSlug` nuevo; la página sigue siendo `FlitoTramites`.

| Acción | Función | Notas |
|---|---|---|
| Ver la ficha técnica | La del detalle actual (`GET /:id/detalle`) | Sin cambio |
| Ver la fila de la factura, abrir el visor y ver las tarjetas | `tramites.tramite.ver_soportes` | `admin` y `auditor` |
| «Descargar» por documento, «Descargar» de la factura (fila y visor) | `tramites.soportes.descargar` | Solo `admin` de partida. **Decisión:** es la misma función del ZIP, por coherencia con el AC7 («auditoría no descarga»). Hoy, en Gestión de trámites, el visor ofrecía «Descargar» a todo el que veía; desde aquí se alinea. En Impuestos no cambia (`puedeDescargar` por defecto en `true`) |

**Datos sensibles:**
- Número de motor y número de serie no son datos personales del titular, pero **no van en ninguna URL**. Salen solo en el JSON de `GET /:id/detalle` (uuid en el path, `no-store`).
- La descarga individual usa ids opacos en el path, nunca placa, motor, serie ni nombre de archivo.
- La factura lleva datos del comprador y su lectura ya queda en `pii_access_log`. La descarga individual de un soporte con datos del titular debe registrarse igual (R2).

### Requerimientos de datos (para `architecture-agent` / `backend-agent`)

- **R1 — Ficha técnica en el contrato.** Ampliar `TramiteDetalleVehiculo` (`packages/shared-types/src/flito-tramites-detalle.ts`) con `claseFlit` (de `vehicles.vehicle_class`), `carroceria`, `cilindraje` (texto crudo, con su decimal), `capacidad`, `anioModelo`, `numeroMotor` y `numeroSerie`, todos `string | null` salvo `anioModelo: number | null`.
  - Esto **revierte** RN-0044-2 («sin motor ni año-modelo», decisión del 2026-11-18) por la Decisión 12, y la cabecera del servicio y del tipo debe decirlo.
  - Hay que confirmar que el sync de FLIT 2 persiste `num_motor`, `num_serie` y `year`.
  - **Capacidad no tiene columna en `vehicles`:** decidir columna nueva (texto) y unidad, o si FLIT 2 no la trae, quitarla de la ficha (PO).
  - Confirmar si FLIT 1 manda alguno de estos campos, para el vacío diferenciado.
- **R2 — Descarga de un soporte.** Hace falta una ruta autenticada que entregue los bytes con `Content-Disposition` (nombre por servidor, convención placa como en el AC5), con `tramites.soportes.descargar`, `logPiiAccess` y `no-store`. Por ejemplo, `GET /flito/tramites/:id/soportes/:soporteId/archivo`.
  - Si `Soporte.url` ya es una ruta del API, basta confirmarlo. Si es una URL firmada de S3, `<a download>` **no** impone el nombre (es otro origen) y la web no puede bajarla fuera de `src/lib/api.ts` (regla 8).
  - La web usa `api.getBlobNamed`.
  - La factura sigue por `GET /:id/factura-venta`.

---

## Notas para QA (≤10)

1. Abrir el detalle **no** dispara `GET /factura-venta` (pestaña de red). Solo «Ver factura» lo dispara, y cada apertura pide el archivo de nuevo.
2. Cerrar el visor mientras carga no deja el modal pintado al volver la respuesta, y la URL `blob:` se revoca.
3. Cilindraje `124.6` se ve «124,6 cc», `0` se ve «0 cc» y no se redondea. Año modelo `2025` se ve sin punto de miles.
4. Un campo nulo de la ficha muestra «Sin dato». Los 7 nulos muestran el vacío con su siguiente paso.
5. Si la lista trae un soporte `factura_venta`, no aparece dos veces y el conteo «Soportes (n)» coincide con lo listado.
6. Con `auditor` (sin `tramites.soportes.descargar`) no hay ningún «Descargar» (ni en tarjetas, ni en la fila, ni en el visor), pero «Ver factura» y «Ver los documentos» sí funcionan.
7. Con un 502, el visor muestra el copy de fallo y **Reintentar**. Con un 404 «ya no disponible» no hay Reintentar. Nunca aparece texto crudo del API.
8. El `aria-label` de cada «Descargar» nombra el documento («Descargar SOAT ABC12D-SOAT.pdf»). Con dos documentos del mismo origen, los rótulos se distinguen.
9. Con el teclado: Escape cierra solo el visor y el foco vuelve a «Ver factura». La trampa de foco del detalle queda suspendida mientras el visor está abierto.
10. A 375 px: la ficha va en una columna, motor y serie no desbordan, los botones envuelven y aparece «Abrir en otra pestaña». Hay que revisar en tema claro y oscuro.

---

## Accesibilidad (delta)

- La ficha va en `dl` / `dt` / `dd` con el componente `Dato`; la subsección «Ficha técnica» es un `p` rotulador, como «Empresa gestora».
- **«Descargar» de una tarjeta:** `aria-label="Descargar {origen} {nombreArchivo}"` (p. ej. «Descargar SOAT ABC12D-SOAT.pdf»). En curso: `aria-busy="true"` y texto «Descargando…».
- **Fila de la factura:**
  - «Ver factura»: `aria-label="Ver la factura de venta del trámite FLIT-0132456"`, igual que la celda.
  - «Descargar»: `aria-label="Descargar la factura de venta del trámite FLIT-0132456"`.
- **Visor:**
  - `aria-label` del diálogo e `title` del iframe: «Factura de venta del trámite FLIT-0132456».
  - Cargando: `role="status"`. Error: `role="alert"`.
  - Foco inicial en el diálogo; al cerrar vuelve al disparador (`restoreFocusRef`).
- El anuncio de descarga completada va en un `aria-live="polite"` oculto con `sr-only`.
- Contraste: todo con tokens que ya existen. El error va en `--flit-danger-ink`, nunca `text-red-*`.

---

## Decisiones y descartes

- **Ficha dentro de Vehículo, no como sección nueva en el índice:** es dato del vehículo y una séptima entrada alarga el índice por 7 campos.
- **«Sin dato», no «—» ni «Sin dato de FLIT»:** la razón está en el delta. El origen se dice una vez, en el vacío.
- **«Descargar» con texto, no con ícono:** el kit no tiene glifo de descarga y no se crea uno.
- **Sin primaria nueva en el detalle:** la factura es secundaria y la descarga individual es ghost.
- **Descarga gateada por `tramites.soportes.descargar`:** coherente con el AC7 y con el ZIP. Si el PO quiere que `auditor` baje un documento suelto, es un cambio de reparto de funciones, no de UI.
- **El visor gestiona su propia carga:** abre antes de tener el archivo para que el clic tenga respuesta inmediata y los errores se vean dentro del modal, no en un toast detrás.
- **Descartado:** precargar la factura al abrir el detalle (contradice el «bajo demanda» de la Decisión 12, gasta tráfico contra FLIT y deja un acceso PII sin que nadie lo pidiera); visor lateral (drawer de 30rem: queda más chico que el actual); hacer clicable la tarjeta entera; copiar al portapapeles motor y serie (patrón nuevo no pedido); toast de éxito por cada archivo.

---

## Brief de mockup

Archivo: `docs/ux/mockups/epica-14713-bloque6-detalle-tramite.html`. Es estático, autocontenido, usa las clases y tokens del kit (`--flit-*`, `kit-modal`, `claseBoton` equivalentes `secondary`/`ghost`/`primary` en `sm`, `StatusChip`, `FlitEmpty`) y no lleva HEX sueltos. Capturas a 1366×768 y 375×812, en tema claro y oscuro.

**Vistas:**
1. **Detalle, lleno (escritorio):** según el wireframe. Vehículo con la Ficha técnica completa y un «Sin dato» en Número de serie; Soportes (4) con la fila de la factura, 3 tarjetas con «Descargar», «Ver los documentos» y el ZIP plegado igual que hoy.
2. **Detalle, Ficha cargando / error / vacío:** tres recortes del bloque Vehículo con el copy exacto de la tabla A.
3. **Soportes: error de lista con la fila de la factura operable, vacío total, descarga en curso** («Descargando…») **y error bajo una tarjeta** (fallo de descarga, con Reintentar).
4. **Visor de la factura en sus 4 estados:** cargando, error transitorio con Reintentar, «no tiene factura» y lleno. El PDF se simula con un rectángulo blanco con líneas: es el lienzo de un PDF, la única excepción al blanco.
5. **Móvil (375 px):** detalle lleno (ficha en una columna y tarjetas apiladas) y visor lleno con «Abrir en otra pestaña».
6. **Vista sin permiso de descarga (auditor):** la misma vista 1 sin ningún «Descargar».

**Datos ficticios** (sin PII real): trámite `FLIT-0132456`, placa `ABC12D`, YAMAHA NMAX 155, VIN `9FKXXXXXXXXXXXX01`, clase MOTOCICLETA, carrocería SIN CARROCERÍA, cilindraje 155,1 cc, capacidad 2 pasajeros, año modelo 2025, motor `G3R9E-0123456`, archivos `ABC12D-SOAT.pdf`, `liquidacion-ABC12D.pdf`, `pago-ABC12D.pdf` y nombre de descarga de la factura `ABC12D-MEDELLIN.pdf`. Sin nombres de personas ni documentos de identidad: la sección Propietario va colapsada o como «…».

**No mostrar:** nada nuevo en la tabla; ninguna primaria nueva en el detalle; ningún ícono de descarga; ninguna animación ni sombra extra; nunca un texto de error crudo del API.
