# UX — Administración › Procesos automáticos (Épica #14596, bloque 6)

Mockup: `docs/ux/mockups/procesos-automaticos.html` (pendiente; ver «Brief de mockup»). Sin el «ok» del humano a la
maqueta no se lanza `frontend-agent`.

Modo **full**: es ruta y `PageSlug` nuevos. El contenido de los dos grupos **ya está aprobado** y no se rediseña:

| Grupo | Spec que manda | Maqueta aprobada |
|---|---|---|
| Detector RUNT | `docs/ux/flito-detector-runt-estado-corrida.md` (bloque 5, sobre el bloque 3 `docs/ux/interruptor-detector-runt-slim.md`) | `docs/ux/mockups/detector-runt-estado-corrida.html` |
| Vigencia SOAT | `docs/ux/flito-vigencia-soat-interruptor.md` | `docs/ux/mockups/vigencia-soat-interruptor.html` |

Este documento solo define **la página que los contiene**, la mudanza desde Trámites y los pocos ajustes que la
mudanza obliga (sección «Lo que cambia al mudar los grupos»). Lo que no se dice aquí, se calca de esas dos specs.

Decisión del humano (David, 2026-12-03) que no se reabre: módulo nuevo en **Administración**; el detector se muda
**tal cual** con la descripción nueva; la vigencia SOAT va junto a él; **en Trámites no queda nada del detector**.

---

## Contexto y roles

**Qué vino a hacer quien abre esto.** Revisar, de un vistazo, los dos procesos que FLITO corre solo cada noche contra
el RUNT: si están encendidos, a qué hora corren y cómo terminó la última corrida. El administrador, además, los
enciende o apaga, les cambia la hora y, en el detector, pide «Reintentar ahora» cuando el RUNT no respondió.

**Público:** operador interno. No es canal Cliente.

| Quién | Qué ve |
|---|---|
| `admin` (reparto por defecto de la página; tiene `tramites.sincronizacion.configurar`) | Vista **editable** de los dos grupos: interruptores, hora, «Reintentar ahora», diálogos |
| Cualquier otro rol al que un administrador le conceda la página en **Roles y permisos** (sin la función de configurar) | Vista **de solo lectura** de los dos grupos: (i) del detector y (g) de la vigencia |
| Quien no tiene la página | No ve el ítem en el menú; la ruta responde con la guarda de `ProtectedRoute` como cualquier página |

**Qué no es esta pantalla.** No es un tablero de todos los crons del sistema, ni un historial de corridas, ni un
lugar para ver placas: es el panel de dos procesos con efecto de negocio que el administrador gobierna.

---

## Qué se ve / qué se calla

**Qué se ve primero:** la cabecera con el nombre de la página y, debajo, **la tarjeta del detector RUNT** con su
interruptor y el titular de su última corrida. Justo debajo, la tarjeta de la vigencia SOAT.

| Siempre visible | Se calla (y dónde vive) |
|---|---|
| Título `Procesos automáticos` + subtítulo de una frase | Mecánica interna (cron, `withLock`, latidos, ventana de arranque): no va en el subtítulo ni en la página |
| Dos tarjetas, una por proceso, cada una con lo que su spec pone a la vista | Placas, pólizas, intentos, duración, motivos técnicos: lo callan ya las dos specs |
| — | Un resumen o KPIs de página («2 procesos · 1 encendido»): repetiría lo que dice el estado de cada tarjeta |
| — | Un aviso de «el detector se mudó de Trámites»: es transitorio; lo explica la ficha de Ayuda |

**Primaria.** La página **no tiene primaria**, igual que la sección de la que salen los grupos: los interruptores son
controles de estado, `Guardar hora` y `Reintentar ahora` son secundarios y aparecen solo cuando aplican. Cada diálogo
tiene **una** primaria (`Encender` / `Reintentar ahora`). La cabecera no lleva acciones. Esto cumple «como mucho una
primaria por superficie»: inventar un botón para tener «una» sería adorno.

**Densidad.** Baja: dos tarjetas a ancho completo, una debajo de otra. La página gana aire respecto a Trámites, donde
los grupos vivían dentro de un acordeón junto a FLIT 1 y FLIT 2.

### Dos disposiciones (se elige la A)

| | A — Dos tarjetas apiladas (recomendada) | B — Lista de procesos + detalle |
|---|---|---|
| Forma | Cabecera + tarjeta «Detector RUNT» + tarjeta «Vigencia SOAT», cada una con todo su contenido | Cabecera + tabla corta (proceso · estado · hora · última corrida) + panel lateral o página de detalle con el grupo |
| Lo que se vino a ver | A la vista sin clics: estado, corrida, conteos y aviso de los dos | Hace falta un clic para ver conteos, avisos y «Reintentar ahora» |
| Con dos procesos | Cabe en una pantalla a 1366 (el detector lleno + la vigencia en reposo) | Una tabla de dos filas es más estructura que contenido |
| Reuso | Los dos grupos aprobados, sin rehacerlos | Obliga a diseñar una fila resumen nueva y un detalle; reabre lo aprobado |
| Alarma (aviso rojo del detector) | Visible al entrar | Escondida tras la fila, salvo con un chip nuevo |

**Se elige A.** Responde a la visita sin clics, no reabre lo aprobado y no añade patrón. B tendría sentido con seis o
más procesos; si llegan, se rediseña entonces (no se prepara ahora).

Descartadas además: **pestañas** (esconden un proceso, que es justo lo que se viene a comparar) y **dos columnas en
`xl`** (los cuatro conteos del detector se parten a media columna; ya se descartó en la spec de vigencia).

---

## Flujo de usuario

```mermaid
flowchart TD
  M[Menú Administración] --> P{¿Tiene la página<br/>procesos_automaticos?}
  P -- No --> X[No ve el ítem; la ruta lo saca como cualquier página sin permiso]
  P -- Sí --> L[Procesos automáticos: cabecera + 2 tarjetas cargando]
  L --> D[Tarjeta Detector RUNT: GET propio]
  L --> V[Tarjeta Vigencia SOAT: GET propio]
  D -- error --> DE[Error en la tarjeta + Reintentar] --> D
  V -- error --> VE[Error en la tarjeta + Reintentar] --> V
  D -- ok --> R{¿Puede configurar?}
  V -- ok --> R
  R -- Sí, admin --> E[Vista editable: interruptor, hora,<br/>Reintentar ahora en el aviso ámbar]
  R -- No --> S[Vista de solo lectura de los dos grupos]
  E -- encender --> K[Diálogo de confirmación] --> T[Toast del grupo]
  E -- apagar / guardar hora / reintentar --> T
  E -- 403 en un PUT/POST --> S
```

El detalle de cada rama dentro de un grupo (diálogos, toasts, 409, refresco en vivo) está en su spec.

---

## Pantalla — Procesos automáticos

**Ruta:** `/admin/procesos-automaticos` (calca `/admin/rendimiento` y `/admin/consumo-ia`). Sin PII en la URL ni en la
query: la página no lleva parámetros.

### Wireframe — 1366, admin, lleno de referencia

Detector encendido con corrida completa (vista (e) del bloque 5) y vigencia encendida con corrida completa (vista de
referencia de su spec), con el detector a las 2:00 a. m. para que no salga la frase de coincidencia.

```
┌ PageHeaderCard ─────────────────────────────────────────────────────────────────────────────────────────┐
│ Administración                                                              (miga)                        │
│ [icono] Procesos automáticos                                                (h1)                          │
│ Lo que FLITO hace solo cada día en este ambiente: si está encendido, a qué hora corre y cómo terminó la   │
│ última corrida.                                                             (subtítulo, una frase)        │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ section.card (aria-labelledby → h2) ────────────────────────────────────────────────────────────────────┐
│ Detector RUNT  (h2)                                                                  [══●] Encendido     │
│ Encendido por Administrador Demo hoy a las 9:02 a. m.                                (muted 11 px)       │
│ Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen         │
│ comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.                                 │
│                                                                                                          │
│ Última corrida: hoy · completa                                                                           │
│ Procesados        Marcados como adquiridos     Sin registro en el RUNT      El RUNT no respondió         │
│ 1.325             37                           1.288                        0                            │
│                                                                                                          │
│ Hora de la corrida                                                                                       │
│ [ 2:00 a. m. ]                                                                                           │
│ Entre 12:00 a. m. y 7:00 p. m.                                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ section.card ───────────────────────────────────────────────────────────────────────────────────────────┐
│ Vigencia SOAT  (h2)                                                                  [══●] Encendida     │
│ Encendida por Administrador Demo hoy a las 9:05 a. m.                                                    │
│ Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se      │
│ actualiza la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.                      │
│                                                                                                          │
│ Última corrida: hoy · completa                                                                           │
│ Verificados          El RUNT no respondió                                                                │
│ 2.300 de 2.300       0                                                                                   │
│                                                                                                          │
│ Hora de la corrida                                                                                       │
│ [ 12:10 a. m. ]                                                                                          │
│ Entre 12:00 a. m. y 7:00 p. m.                                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Orden fijo: detector arriba, vigencia abajo.** El detector es el que tiene acción manual y la única alarma (aviso
  rojo); es lo que más se mira. Es también el orden ya aprobado en las maquetas.
- **Contenedor de cada grupo:** `section.card`, el de las páginas de Administración (Rendimiento). Sustituye al
  `GRUPO` (`rounded-lg border p-4`, `--color-surface-elevated`) que tenían dentro del acordeón: en página, una tarjeta
  con borde dentro de otra sería doble marco. El espaciado entre tarjetas es el de `.card` en esa página; no se
  añade margen propio. El contenido de cada tarjeta, su orden interno y sus clases no cambian.
- Los conteos conservan su rejilla (`grid-cols-2 sm:grid-cols-4`): los dos de la vigencia quedan bajo los dos
  primeros del detector y se leen alineados.

### Wireframe — 375, admin

```
┌ PageHeaderCard ─────────────────────┐
│ Administración                       │
│ [icono] Procesos automáticos         │
│ Lo que FLITO hace solo cada día en   │
│ este ambiente: si está encendido, a  │
│ qué hora corre y cómo terminó la     │
│ última corrida.                      │
└──────────────────────────────────────┘
┌ Detector RUNT ───── [══●] Encendido ┐
│ (contenido de su spec a 375: conteos │
│  2×2, «Reintentar ahora» y hora a    │
│  ancho completo)                     │
└──────────────────────────────────────┘
┌ Vigencia SOAT ──── [══●] Encendida ┐
│ (contenido de su spec a 375: conteos │
│  2×1, hora y «Guardar hora» a ancho  │
│  completo)                           │
└──────────────────────────────────────┘
```

### Wireframe — solo lectura (rol con la página, sin configurar)

```
┌ PageHeaderCard: Procesos automáticos (mismo subtítulo) ────────────────────────────────────────────────┐
┌ Detector RUNT ───────────────────────────────────────────────────────────────────────────── Encendido ┐
│ (vista (i) del bloque 5: sin interruptor, sin quién/cuándo, hora en texto, sin «Reintentar ahora»;     │
│  en (f)/(g) el aviso ámbar añade «Un administrador puede reintentarlos ahora.»)                       │
│ Hora de la corrida: 2:00 a. m.                                                                          │
│ Solo un administrador puede cambiarlo.                                                                  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Vigencia SOAT ───────────────────────────────────────────────────────────────────────────── Apagada ──┐
│ (vista (g) de su spec: aviso azul «… Pídale a un administrador que la encienda.»)                     │
│ Hora de la corrida: 12:10 a. m.                                                                         │
│ Solo un administrador puede cambiarla.                                                                  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

La cabecera es la misma en las dos vistas: el subtítulo no promete acciones («si está encendido…», no «enciéndalos
aquí»), así que es cierto también para quien solo lee.

### Wireframe — cargando y errores (nivel de página)

```
Cargando (los dos GET en curso):
┌ PageHeaderCard completa (es estática: se pinta de inmediato) ┐
┌ Detector RUNT ── esqueleto (j1 del bloque 5), aria-busy ─────┐
┌ Vigencia SOAT ── esqueleto (h1 de su spec), aria-busy ───────┐

Error en los dos (red caída, sesión con problemas):
┌ PageHeaderCard ┐
┌ Detector RUNT ───────────────────────────────────────────────┐
│ No se pudo consultar el detector. [Reintentar]               │  ← j2 del bloque 5
└──────────────────────────────────────────────────────────────┘
┌ Vigencia SOAT ───────────────────────────────────────────────┐
│ No se pudo consultar la vigencia SOAT. [Reintentar]          │  ← h2 de su spec
└──────────────────────────────────────────────────────────────┘

Error en uno solo: la otra tarjeta pinta normal (cada una tiene su GET).

Sin permiso de lectura (GET 403, ver «Datos»):
┌ Vigencia SOAT ───────────────────────────────────────────────┐
│ Su rol no puede consultar este proceso. Pídale a un          │  ← sin Reintentar: reintentar no lo arregla
│ administrador el permiso en Roles y permisos.                │
└──────────────────────────────────────────────────────────────┘
```

### Estados (4) a nivel de página

Los estados **de cada grupo** no se reescriben aquí: son los de sus specs (detector (a)–(j) y diálogo; vigencia
(a)–(h) y diálogo). La página solo los compone.

| Estado | Qué se ve | Siguiente paso |
|---|---|---|
| **Cargando** | Cabecera completa (estática) + las dos tarjetas con **su** esqueleto y la descripción ya pintada. Sin `PageContentSkeleton` genérico ni spinner de página: la estructura real ya está. `aria-busy` en cada tarjeta, no en la página | — |
| **Error** | Cada tarjeta muestra su error con `Reintentar`; si fallan las dos, se ven los dos errores. Nunca un error de página que tape la tarjeta que sí cargó. GET 403: copy de permiso, sin `Reintentar` | `Reintentar` en la tarjeta; con 403, pedir el permiso a un administrador |
| **Vacío** | **No aplica a nivel de página**: los dos procesos existen siempre (la fila de configuración se crea en cada ambiente). El «vacío» real es de cada grupo: `Aún no ha corrido.` (detector (a)/(c), vigencia (a)/(b)). El estado de arranque de un ambiente nuevo es detector como esté + vigencia **apagada** con su aviso azul | El interruptor (admin) o «Pídale a un administrador…» (lectura), según la spec de cada grupo |
| **Lleno** | Las dos tarjetas con sus datos | El de cada grupo |

### Acciones y validaciones

**Ninguna acción nueva.** Interruptores, hora (rango 12:00 a. m.–7:00 p. m., error en línea), «Reintentar ahora»,
diálogos y toasts son los de cada spec, con sus mismos `id` de toast (`detector-runt`, `vigencia-soat`). La cabecera
no lleva botones (ni «Actualizar»: el detector se refresca solo mientras corre y la vigencia no publica avance; un
botón de recarga competiría con los controles reales sin aportar dato nuevo).

### Permiso y comportamiento por rol

- **`PageSlug` nuevo:** `procesos_automaticos`, etiqueta `Procesos automáticos`. Va en el grupo
  `Administración` del catálogo de páginas (`permissions.ts`, junto a `admin_rendimiento` e `ia_consumo`).
- **Reparto por defecto:** solo `admin` (decisión del humano). Otros roles, solo si un administrador se la concede en
  Roles y permisos.
- **Registro:** `App.tsx` con `lazy()` + `ProtectedRoute page="procesos_automaticos"` (regla 10).
- **Editable** = tiene `tramites.sincronizacion.configurar` y el servidor no la revocó (403 → solo lectura, como hoy
  en cada grupo). Sin ella, solo lectura.
- **Rol `operaciones`:** no existe; no se usa.
- **Consecuencia que se declara:** quien hoy ve el detector en Trámites por tener `sync.sync.ver_estado` **sin** ser
  admin deja de verlo, porque en Trámites ya no está y la página nueva solo la tiene `admin`. Es lo que pide la
  decisión («admin por defecto»); si el PO quiere que algún rol lo siga viendo, se le concede la página desde Roles y
  permisos, sin código.

### Datos (endpoints existentes + un requerimiento)

Los dos GET y sus PUT/POST **ya existen o están en curso** en el bloque 6 y no cambian de forma:

| Grupo | Lectura | Escrituras |
|---|---|---|
| Detector RUNT | `GET /api/flito/sync/detector-adquirido` | interruptor, hora, `POST …/reintento` (bloques 3 y 5) |
| Vigencia SOAT | `GET /api/flito/sync/vigencia-soat` (nombre a confirmar por architecture) | `PUT …/interruptor`, `PUT …/hora` |

**Requerimiento para architecture/backend (1):** **tener la página debe bastar para leer los dos GET.** Hoy los GET
piden `tramites.sincronizacion.configurar` **o** `sync.sync.ver_estado`. Si un admin concede la página a otro rol y
ese rol no tiene `sync.sync.ver_estado`, las dos tarjetas responderían 403 en cada visita: es la pantalla regalada que
el catálogo de permisos ya prohíbe (comentario de `roles_permisos`). Recomendación, calcando `admin_rendimiento`
(que concede `rum.resumen.ver`): que la página **conceda** una función de lectura propia (p. ej.
`procesos.automaticos.ver`) y que los dos GET la acepten. Se desaconseja que conceda `sync.sync.ver_estado`, porque
esa función también abre el estado de FLIT 1 y FLIT 2 en Trámites. Las escrituras siguen con
`tramites.sincronizacion.configurar` (solo admin); si architecture prefiere renombrarla, la UI no cambia. El nombre y
la migración de siembra los decide architecture.

Sin PII: los dos contratos devuelven solo conteos y el nombre visible de quien cambió el interruptor (ya aprobado).

---

## Lo que cambia al mudar los grupos

Lo único que se toca de lo aprobado. Todo es consecuencia de salir del acordeón; ningún copy de negocio cambia salvo la
descripción del detector que fijó el humano.

| Qué | En Trámites (antes) | En Procesos automáticos (ahora) |
|---|---|---|
| Contenedor | `GRUPO` dentro de `FlitAcordeon`, detector con `lg:col-span-2` | `section.card` de página, ancho completo, sin `col-span` |
| Encabezado del grupo | `h3` (el `h2` era el acordeón) | `h2` (el `h1` es `PageHeaderCard`); `section` con `aria-labelledby` a ese `h2` |
| Descripción del detector | `Consulta al RUNT para verificar los SOAT y derechos…` | `Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.` |
| Resumen en la cabecera del acordeón (`Detector RUNT: …`, `· corrida en ejecución`, `Requiere atención`; `Vigencia SOAT: …`) | Existía | **Desaparece**: la página no tiene acordeón. Lo que decía ya está a la vista en cada tarjeta (pastilla en ejecución, aviso rojo) |
| Refresco en vivo del detector | «Mismo ritmo con el acordeón cerrado» | Mientras la página esté montada; sigue pausando con la pestaña oculta. Al salir de la página se detiene |
| `aria-busy` | En la sección `Sincronización` | En cada tarjeta |
| Frase de coincidencia de horas | Bajo la hora de cada grupo | **Igual**, sin cambio de copy: los dos grupos siguen en la misma página |
| Diálogos, toasts, avisos, solo lectura, «Reintentar ahora» | — | **Sin cambio** |

Copy de Trámites que menciona el detector fuera de este panel (p. ej. el toast 409 `runt_ocupado`, ya alineado a
«Ahora mismo está corriendo la verificación de vigencia SOAT, que también consulta el RUNT. Puede intentarlo en unos
minutos.»): sigue valiendo, no nombra Trámites.

## Delta en Trámites (acordeón «Sincronización»)

```
Cerrado:
Sincronización ▸   FLIT 1: Encendida   FLIT 2: Encendida

Abierto, 1366:
┌ Sincronización ▾  FLIT 1: Encendida  FLIT 2: Encendida ───────────────────────────────────────────────┐
│ Cada fuente trae trámites a FLITO en este ambiente. Apagarla detiene la entrada; lo que ya entró no     │
│ cambia.                                                                                                 │
│ ┌ FLIT 1 ────────────────────────────────────┐  ┌ FLIT 2 ────────────────────────────────────┐        │
│ │ (sin cambio)                               │  │ (sin cambio)                               │        │
│ └────────────────────────────────────────────┘  └────────────────────────────────────────────┘        │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Sale el grupo «Detector RUNT» y su entrada del resumen. **No entra** «Vigencia SOAT» (su spec la ponía aquí; esa
  parte queda sustituida por este documento).
- El subtítulo de la sección **no cambia** y vuelve a ser exacto (solo quedan fuentes que traen trámites): se cierra
  así la pregunta abierta 2 de la spec de vigencia.
- `aria-busy` de la sección deja de esperar al detector. La visibilidad de la sección no cambia (`configurar`,
  `sync.sync.ver_estado` o `tramites.flit2.ver_acceso`).
- Sin enlace ni aviso «el detector ahora está en Administración» (el humano pidió que no quede nada); el traslado lo
  cuenta la ficha de Ayuda.

## Menú

- Ítem **`Procesos automáticos`** en la opción **Administración**, después de `Rendimiento` y `Consumo de IA` y antes
  de `Organismos STT`, que la spec de Administración fija como el último.
- Palabras de búsqueda del menú: `procesos automaticos detector runt vigencia soat corrida nocturna interruptor hora
  adquirido comprobante`.
- Icono: reusar uno existente de `iconosNav.ts` / `Icono` (el de la sección, `ajustes`, si no hay uno más preciso ya
  en el kit). No se dibuja icono nuevo.

---

## Copy exacto (solo lo nuevo)

Tratamiento: **impersonal**, como los dos grupos; donde se dirige a la persona, **usted** (`Pídale`), como ya hacen las
dos specs. Ninguna frase de la página tutea.

| Elemento | Copy |
|---|---|
| Ítem del menú / etiqueta del `PageSlug` | `Procesos automáticos` |
| Miga | `Administración` |
| Título (`h1`) | `Procesos automáticos` |
| Subtítulo | `Lo que FLITO hace solo cada día en este ambiente: si está encendido, a qué hora corre y cómo terminó la última corrida.` |
| Descripción del detector (fijada por el humano) | `Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.` |
| Tarjeta con GET 403 (los dos grupos) | `Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos.` |
| `<title>` del documento (si la app lo fija por página) | `Procesos automáticos · FLITO` |

Todo lo demás (títulos de grupo, estados, titulares, conteos, avisos, ayudas de hora, diálogos, toasts) es el copy
exacto de las dos specs.

---

## Responsive (< lg)

- **Página:** la cabecera envuelve el subtítulo bajo el título; no hay acciones que apilar. Las dos tarjetas ya van
  en una columna en todos los anchos, a ancho completo del contenido.
- **Cada tarjeta:** el comportamiento < `lg` de su spec, sin cambios (fila título + interruptor + estado con
  `shrink-0 whitespace-nowrap`; conteos 2×2 / 2×1; hora, `Guardar hora` y `Reintentar ahora` a ancho completo; avisos
  `flex-col break-words`; diálogos con botones apilados y `Cancelar` arriba).
- **Menú:** el del shell (dock/menú móvil), sin cambios.
- Sin scroll horizontal a 375.

## Interacción y notificaciones

- **Feedback de controles:** ningún control nuevo. El ítem del menú usa el hover y foco del nav del shell; los
  controles de las tarjetas, los de su spec (`FlitSwitch`, `flitBtnSecondary`, `flitBtnPrimary`, `Reintentar`). Las
  tarjetas, titulares, conteos y avisos no son interactivos: sin hover.
- **Notificaciones:** las de cada grupo, sin cambio. Toast cerrable para el resultado de una acción (encender,
  apagar, guardar hora, reintentar); aviso en página para lo que sigue siendo cierto (apagada, en ejecución, el RUNT
  no respondió, fallo interno). La página no lanza toasts propios: el GET 403 es estado, va en la tarjeta.

## Accesibilidad

- Un solo `h1` (`PageHeaderCard`); cada tarjeta es `<section aria-labelledby>` con su `h2`. El orden de lectura y de
  foco es cabecera → detector → vigencia.
- `aria-busy` por tarjeta mientras carga su GET; un fallo en una no deja la otra en `aria-busy`.
- Los `id` de los dos grupos ya son distintos (`detector-…`, `vigencia-…`); conviven en la misma página como
  convivían en el acordeón.
- La región `sr-only` del detector (`Terminó la corrida del detector RUNT.`) y la pastilla `AvisoProcesando` siguen
  como en su spec.
- El error 403 de una tarjeta va en `role="status"` (es estado al abrir, no resultado de una acción) con tinta
  `--color-text-primary`; los errores de lectura de cada grupo conservan su `role="alert"`.
- Contraste revisado en claro y oscuro: la página solo usa tokens que ya pasan (`card`, `PageHeaderCard`).

## Notas para QA

1. Admin: el menú Administración muestra `Procesos automáticos` antes de `Organismos STT`; la página tiene miga
   `Administración`, título y el subtítulo exacto, sin botones en la cabecera.
2. Orden: detector arriba, vigencia abajo, cada uno en su tarjeta; los encabezados son `h2`.
3. La descripción del detector es la nueva, y la de la vigencia se lee distinta (sin comprobante / marca adquiridos
   vs con comprobante / confirma vigencia).
4. Trámites → Sincronización: cerrado dice solo `FLIT 1: … FLIT 2: …`; abierto, solo los dos grupos. Ni el grupo ni
   la palabra «Detector RUNT» ni «Vigencia SOAT» en ninguna parte de Trámites.
5. Cargando: cabecera inmediata y un esqueleto por tarjeta. Con la red del GET de la vigencia bloqueada, solo su
   tarjeta muestra `No se pudo consultar la vigencia SOAT.` + `Reintentar`; el detector pinta normal (y viceversa).
6. Un rol sin `configurar` al que se le concedió la página: las dos tarjetas en solo lectura, sin interruptores, sin
   campo de hora, sin «Reintentar ahora», y sin 403 en la red (requerimiento de datos).
7. Un rol sin la página: no ve el ítem; la URL directa la bloquea la guarda de la ruta.
8. El detector en ejecución se refresca solo cada ~10 s con la página abierta, pausa con la pestaña oculta y deja de
   pedir al salir de la página (comprobable en red).
9. Frase de coincidencia: con los dos encendidos a las 12:10 a. m. sale en las dos tarjetas.
10. 375 px y tema oscuro: sin scroll horizontal; revisar lleno, la vista con el aviso rojo del detector y el diálogo
    de encendido de la vigencia en los dos temas.

## Decisiones y descartes

- **Disposición A (tarjetas apiladas)** frente a lista + detalle o pestañas: ver la tabla de «Dos disposiciones».
- **Sin primaria en la página**, heredado de la sección de origen: los procesos se gobiernan con controles de estado.
  Forzar un botón (p. ej. «Correr ahora», ya descartado en el bloque 3) sería inventar alcance.
- **Sin resumen ni KPIs de página**: con dos procesos, el estado de cada tarjeta ya es el resumen.
- **Sin aviso de mudanza** en Trámites ni en la página: el humano pidió que en Trámites no quede nada, y un aviso
  transitorio se vuelve ruido permanente. Lo cuenta la ficha de Ayuda.
- **`section.card` en vez de `GRUPO`**: es el contenedor de las páginas de Administración; reusar `GRUPO` dentro de
  una `card` haría doble marco. El interior no cambia.
- **Sin ancho máximo propio**: las páginas de Administración usan el ancho del contenido; un `max-w` sería un patrón
  nuevo para esta sola página.
- **Errores por tarjeta, no de página**: cada proceso tiene su GET y su verdad; un error global taparía el que sí cargó.
- **Sin efectos**: ni animación de entrada de las tarjetas ni ilustración en la cabecera. El único movimiento es el
  spinner aprobado de la pastilla del detector, que respeta `prefers-reduced-motion`.

## Preguntas abiertas (no bloquean la maqueta)

1. **Función de lectura** que concede la página (requerimiento de datos): la decide architecture. Sin ella, la vista
   de solo lectura solo funciona para roles que además tengan `sync.sync.ver_estado`.
2. **Ficha de Ayuda:** la de Trámites explica hoy el detector (bloque 5). Hay que sacarlo de allí y crear la ficha de
   `procesos_automaticos` (`flit-ayuda-flito`, gate pre-PR).

---

## Brief de mockup

**Archivo:** `docs/ux/mockups/procesos-automaticos.html`. Un solo archivo autocontenido, con el **mismo CSS del kit
embebido** que `vigencia-soat-interruptor.html` (que ya trae el del detector), sin JS de negocio ni red. Igual que esas
dos maquetas: una sección por vista con su rótulo, el botón `Ver en tema oscuro` y `?vista=<id>` para mostrar solo
una (capturas). Se añade lo mínimo de shell para que se lea como página: `PageHeaderCard` (miga, icono existente,
`h1`, subtítulo) y `section.card` por grupo. Sin dock completo; en `menu` basta la opción Administración desplegada.

**Capturas:** `docs/ux/mockups/procesos-automaticos-<vista>.png` a 1366×768 y 375×812, claro y oscuro.

**Kit:** `PageHeaderCard`, `.card`, y dentro de cada tarjeta exactamente lo de las dos maquetas aprobadas
(`.kit-interruptor`, `AvisoProcesando`, `<dl class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">`,
`kit-alerta` azul / `warn` / `danger`, `FlitField` + `flitInp`, `flitBtnSecondary`, `flitBtnPrimary`, `FlitModal`,
`kit-esqueleto`, toast de `ToastFlito`, `Reintentar`), `FlitAcordeon` + `ResumenFuente` para la vista de Trámites.
Solo tokens `--color-*`, `--kit-*`, `--flit-*`; ningún HEX.

| Vista | Contenido |
|---|---|
| `lleno` | Admin. Detector (e) completa 1.325 / 37 / 1.288 / 0 a las 2:00 a. m. + vigencia referencia 2.300 de 2.300 / 0 a las 12:10 a. m. |
| `arranque` | Ambiente recién desplegado: detector (a) apagado sin corridas + vigencia (a) apagada con aviso azul |
| `ejecucion` | Detector (d) en ejecución 420 de 1.325 / 12 / 401 / 7 + vigencia (c) en curso 2.175 de 2.300 / 125 |
| `alerta` | Detector (h) fallo interno 640 / 18 / 622 / 0 (aviso rojo) + vigencia (d) parcial 2.275 de 2.300 / 25 |
| `reintento` | Detector (f) el RUNT no respondió por 125, intento 10:31 a. m. + `Reintentar ahora` + vigencia referencia |
| `coincide` | Los dos encendidos a las 12:10 a. m.: frase de coincidencia en las dos tarjetas |
| `lectura` | Rol sin configurar: detector (i) parcial con «Un administrador puede reintentarlos ahora.» + vigencia (g) apagada |
| `cargando` | Cabecera + dos tarjetas con su esqueleto |
| `error` | Las dos tarjetas con su error y `Reintentar` |
| `error-uno` | Detector lleno + vigencia con su error |
| `sin-permiso` | Las dos tarjetas con `Su rol no puede consultar este proceso. Pídale a un administrador el permiso en Roles y permisos.` |
| `k-vigencia` | Diálogo `¿Encender la verificación de vigencia SOAT?` sobre la vista `arranque` |
| `k-detector` | Diálogo `¿Reintentar los vehículos sin respuesta?` sobre la vista `reintento` |
| `t1` | Toast `Vigencia SOAT encendida. Corre cada día a las 12:10 a. m.` |
| `tramites` | Trámites → Sincronización: cerrado (`FLIT 1: Encendida   FLIT 2: Encendida`) y abierto con solo FLIT 1 y FLIT 2 |
| `menu` | Opción Administración desplegada con `Procesos automáticos` antes de `Organismos STT` |

Móvil (375): `lleno`, `alerta`, `lectura`, `k-vigencia`. Oscuro: `lleno`, `alerta`, `arranque`, `k-vigencia`.

**Datos ficticios:** `Administrador Demo`; los conteos de la tabla; fechas `hoy` y `2 dic.`. Sin placas, pólizas,
cédulas, nombres ni teléfonos reales.

**No mostrar:** botones en la cabecera de la página; KPIs o resumen de página; aviso de «se mudó desde Trámites»;
resumen tipo acordeón en la página; el detector o la vigencia dentro de Trámites; placas, número de intento, hora de
cierre, duración; `cambiaron` en la vigencia; «Reintentar ahora», pastilla o aviso ámbar/rojo en la vigencia.
