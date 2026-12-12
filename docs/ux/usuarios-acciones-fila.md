# UX slim: Usuarios, acciones de la fila

**Work item:** Épica **#14706** (ampliación de alcance aprobada por David el 2026-12-11). Rama
`EPICA/14706-davidchica-acciones-usuarios`, directo a DEV. **Estado:** todas las decisiones están
cerradas (§4 y §6); la spec es la alternativa A (§3) más la corrección de «Descargar Excel» (§5).

Pantalla **Gestión de usuarios** (`/users`, pestaña **Usuarios**). Archivos:
`apps/web/src/pages/users/UsersTable.tsx` (celda «Acciones»), `UsersGestion.tsx` (handlers y
confirmaciones) y `UsersToolbar.tsx` (botón «Descargar Excel», §5). Modo **slim**: extiende una pantalla que ya existe y no toca el API.
Tratamiento **usted**, como el resto de la pantalla.

Público: operador interno con `usuarios.usuario.crear` (hoy, Administrador). **Qué vino a hacer:**
encontrar a una persona y cambiarle algo: rol o ámbito (Editar), credenciales (Contraseña, MFA) o
acceso (Desactivar, Dar de baja). **Qué se ve primero:** quién es, su rol, su estado y su MFA. Las
acciones están disponibles, pero no compiten con esos datos.

> **Resuelto (David, 2026-12-11).** El addendum de `docs/ux/14706-mfa-authenticator.md` decía
> *«sin menú ⋮»*. David eligió A sin MFA visible, y ese addendum ya está corregido: desde Usuarios,
> el modal «MFA de {nombre}» se abre con «Gestionar MFA» dentro del ⋮ de la fila.

---

## 1. Diagnóstico: por qué se ve sucia

Medido sobre `.playwright-mcp/ux-usuarios/usuarios-acciones-actual.png` (17 usuarios en DEV):

1. **La fila pesa más que la página.** Cada fila trae 5 píldoras **rellenas**: 3 azul marino
   (`secondary`) y 2 naranjas (`alerta`). Son 85 botones rellenos en la vista, y cada uno pesa
   tanto como la primaria «Nuevo usuario». La regla de «una primaria por superficie» se rompe 17
   veces.
2. **El naranja se gasta.** Hay 34 botones naranjas de destrucción a la vista, más los chips
   naranjas de rol (Auditor) y de MFA (Por vincular). El naranja ya no avisa: es ruido, y el
   único chip naranja que importa («Por vincular») se pierde entre ellos.
3. **La fila crece por los botones, no por los datos.** Con `flex-wrap` + `lg:min-w-[14rem]`, los
   5 botones caen en 3 líneas, y la fila mide unos 105 px cuando sus datos caben en una. La tabla
   ocupa unos 1850 px de alto para 17 personas. La columna «Acciones» es la más ancha de la tabla.
4. **Lo raro está al mismo nivel que lo frecuente.** Editar (se usa a diario) y Dar de baja (se
   usa pocas veces y es lo más grave) tienen el mismo tamaño y están a un clic los dos, uno al
   lado del otro. Un clic errado acaba en el `confirm()` nativo como única red.
5. **Dos acciones parecidas, pegadas y del mismo color.** «Desactivar» y «Dar de baja» se ven
   iguales (naranja, contiguas) y no se distinguen sin leer. La diferencia (suspensión
   reversible frente a baja lógica que saca a la persona de la lista) no aparece en ningún sitio.
6. **Lo deshabilitado no dice por qué.** En la fila propia, «Desactivar» y «Dar de baja» salen en
   naranja desvaído, sin motivo, y parecen rotos.
7. **Confirmaciones del navegador.** `confirm()` no sigue el tema (en oscuro sale un cuadro claro),
   no marca la acción destructiva y no se parece a Clientes, que ya confirma con `FlitModal`.

---

## 2. Alternativas

### A (elegida por David el 2026-12-11): «Editar» visible + menú ⋮ con lo demás

El mismo patrón que **Clientes** (`Clients.tsx`, HU #13949): una secundaria visible y el
`MenuFila` del kit. Lo reversible (Desactivar o Activar) va en tinta normal, como en Clientes. Lo
grave (Dar de baja) va al fondo, solo, tras un divisor y en tinta de peligro.

Escritorio (≥ `lg`), una sola línea por fila:

```
 USUARIO      NOMBRE            EMAIL                ROL            ÁMBITO      ESTADO    MFA            ACCIONES
 auditor      auditor           —                    (Auditor…)     —           (Activo)  (Inactiva)     ( Editar ) [⋮]
 davi         davivienda user   david.chica@…        (Cliente)      Davivienda  (Activo)  (Por vincular) ( Editar ) [⋮]
 operaciones (tú) Operaciones…  david.chica@…        (Administr.)   —           (Activo)  (Inactiva)     ( Editar ) [⋮]
                                                                                                                  │
                                                                                         ┌────────────────────────┤
                                                                                         │ Cambiar contraseña     │
                                                                                         │ Gestionar MFA          │
                                                                                         │ Desactivar             │ ← reversible: tinta normal (como Clientes)
                                                                                         │ ────────────────────── │
                                                                                         │ Dar de baja            │ ← tinta de peligro, aislada
                                                                                         └────────────────────────┘
```

Móvil (< 900 px; `DataTable` pasa a tarjetas):

```
┌──────────────────────────────────────┐
│ Usuario    davi                       │
│ Nombre     davivienda user            │
│ Email      david.chica@flitsas.io     │
│ Rol        (Cliente)                  │
│ Ámbito     Davivienda                 │
│ Estado     (Activo)                   │
│ MFA        (Por vincular)             │
│                      ( Editar ) [⋮]   │ ← una línea; el panel del ⋮ se ajusta al viewport (360 px)
└──────────────────────────────────────┘
```

| Pros | Contras |
|---|---|
| Una línea por fila; la tabla baja de unos 1850 px a unos 1000 px de alto | Contraseña y MFA pasan a 2 clics (antes, 1) |
| El naranja desaparece de la vista: el peligro solo se ve al abrir el menú, donde importa | Obliga a corregir el addendum del 2026-12-11 («sin menú ⋮»); ya está corregido |
| Componente que ya existe y está probado (`MenuFila`: teclado, portal, motivo visible) | |
| Mismo patrón que Clientes y Proveedores: no hay drift entre pantallas de Administración | |
| La fila propia dice **por qué** no se puede desactivar ni dar de baja | |

### B: fila sin botones, panel lateral por usuario

La fila entera se puede pulsar (con un `‹ Ver ›` al final para teclado) y abre `Drawer` con la
ficha del usuario y todas las acciones agrupadas.

```
 USUARIO   NOMBRE            …  ESTADO    MFA             ACCIONES          ┌ davivienda user ─────────────── ✕ ┐
 davi      davivienda user   …  (Activo)  (Por vincular)   ‹ Ver ›   ──▶    │ davi · Cliente · Davivienda      │
                                                                           │ (Activo)  MFA (Por vincular)     │
                                                                           │                                  │
                                                                           │ ( Editar datos y rol )           │
                                                                           │ Acceso                           │
                                                                           │ ( Cambiar contraseña ) ( MFA )   │
                                                                           │ ──────────────────────────────── │
                                                                           │ Zona de peligro                  │
                                                                           │ ( Desactivar )  ( Dar de baja )  │
                                                                           └──────────────────────────────────┘
Móvil: el Drawer ocupa toda la pantalla; la tarjeta de la lista muestra solo Usuario, Nombre, Estado y MFA.
```

| Pros | Contras |
|---|---|
| La fila más limpia posible | Patrón nuevo en Administración (Clientes usa ⋮): drift |
| Hay sitio para explicar Desactivar frente a Dar de baja | **Todo** pasa a 2 clics, Editar incluido, que es lo más frecuente |
| | Modales sobre un drawer (Editar, Contraseña y MFA ya son `FlitModal`): dos capas y foco más difícil |
| | El drawer repite datos que ya están en la fila; es más trabajo para `jiwoon` sin ganancia para esta visita |

**Recomendación: A. Elegida por David el 2026-12-11.** Resuelve los siete puntos del diagnóstico con un componente que ya existe,
calca Clientes y deja a un clic lo frecuente. B solo valdría la pena si la ficha tuviera información
propia que mostrar (último ingreso, sesiones, historial del usuario), y hoy no la hay.

---

## 3. Detalle de la alternativa A

### 3.1 Celda «Acciones»

- Contenedor: `flex items-center justify-end gap-2 whitespace-nowrap`. **Se quita**
  `flex-wrap` y `lg:min-w-[14rem]`. Cabecera «Acciones» sin cambios (`align: 'right'`,
  `acciones: true`).
- **Usuario en alta** (`deletedAt == null`):
  - `GradientButton variant="secondary" size="sm"` con el texto **«Editar»** y
    `aria-label="Editar {username}"` (como Clientes). Abre el `EditForm` de siempre.
  - `MenuFila` con `etiqueta="Acciones de {name || username}"`.
- **Usuario dado de baja** (`deletedAt != null`): solo `GradientButton variant="secondary"
  size="sm"` con el texto **«Reactivar»** y `aria-label="Reactivar a {name || username}"`. Pasa de
  `success` (verde) a `secondary` para que todas las filas pesen igual. **No lleva ⋮**: ninguna
  otra acción aplica a una cuenta dada de baja.
- El botón y el ⋮ tienen **la misma altura**, la que ya tiene Clientes («Editar» `sm` + ⋮
  `h-10 w-10`). Si en Usuarios midieran distinto, se iguala con la clase de Clientes, sin inventar
  un tamaño nuevo.

### 3.2 Orden y contenido del menú ⋮

| # | Texto | Tono | Visible cuando | Al elegir |
|---|---|---|---|---|
| 1 | **Cambiar contraseña** | normal | siempre (en alta) | abre `PasswordForm` («Contraseña — {username}») |
| 2 | **Gestionar MFA** | normal | siempre (en alta) | abre `ModalMfaAdmin` («MFA de {nombre}»). En la fila propia **no** se deshabilita: el modal ya muestra sus acciones bloqueadas y el motivo |
| 3a | **Desactivar** | normal | `active === true` | diálogo de confirmación D1 (botón `alerta`) |
| 3b | **Activar** | normal | `active === false` | diálogo de confirmación D2 |
| — | *divisor* (lo pinta `MenuFila` solo, antes del ítem `peligro`) | | | |
| 4 | **Dar de baja** | `peligro` | siempre (en alta) | diálogo de confirmación D3 (botón `alerta`) |

- **Desactivar** y **Activar** nunca aparecen juntos.
- **Por qué Desactivar no va en tinta de peligro.** (1) Es reversible desde el mismo menú, y el
  diálogo D1 sí la marca con el botón `alerta`. (2) Es lo que hace Clientes (#13949): Desactivar
  normal y solo Eliminar en peligro. (3) `MenuFila` pinta un divisor antes de **cada** ítem
  `peligro`. Con las dos en peligro saldrían dos divisores seguidos (Desactivar ─ Dar de baja),
  y evitarlo exige tocar el kit. Así queda un único divisor y un único ítem rojo, que es el que
  saca a la persona de la lista.
- **Fila propia** (`u.id === meId`): «Desactivar» y «Dar de baja» con `deshabilitada: true` y
  `motivo` visible bajo el texto:
  - Desactivar: «No puede desactivar su propia cuenta.»
  - Dar de baja: «No puede dar de baja su propia cuenta.»
  Se enfocan con las flechas, pero no se eligen (`aria-disabled`, como ya hace el kit).
- **Permisos.** Hoy la tabla entera se muestra solo con `usuarios.usuario.crear` (`Users.tsx`) y
  no hay permisos por acción. El arreglo de opciones se arma en `UsersTable` y, si mañana una
  acción tiene su propia función, se filtra allí. `MenuFila` no se pinta si queda vacío: nunca se
  muestra un ⋮ que abra un menú vacío. Mientras no se decida otra cosa, **no** se inventan
  funciones nuevas.
- «Cambiar contraseña» y «Gestionar MFA» son verbos porque un ítem de menú dice la acción. El
  título de cada modal no cambia. «MFA» se mantiene como término (nada de «TOTP» ni «2FA»).

### 3.3 Confirmaciones (sustituyen a `confirm()`)

Un `FlitModal` (ancho por defecto, `max-w-md`) con **una** primaria, como el diálogo de estado de
Clientes. Es un componente local `pages/users/DialogoAccionUsuario.tsx`, **no kit**: tres textos
y un handler, con un único consumidor. Estructura común:

```
┌ {Título} ─────────────────────────────── ✕ ┐
│ {Cuerpo: qué pasa y cómo se deshace}        │
│                                             │
│ {error en línea, role="alert", si falla}    │
│                                             │
│                  ( Cancelar )  [ {Acción} ] │
└─────────────────────────────────────────────┘
```

| | Título | Cuerpo | Botón de acción (variante) | Toast de éxito |
|---|---|---|---|---|
| **D1** Desactivar | Desactivar a {nombre} | {nombre} no podrá iniciar sesión mientras esté inactivo. Conserva su rol, su ámbito y su MFA. Puede activarlo de nuevo desde este mismo menú. | **Desactivar** (`alerta`) | {nombre} quedó inactivo |
| **D2** Activar | Activar a {nombre} | {nombre} podrá volver a iniciar sesión con su usuario y su contraseña actuales. | **Activar** (`success`) | {nombre} quedó activo |
| **D3** Dar de baja | Dar de baja a {nombre} | {nombre} dejará de poder iniciar sesión y saldrá de la vista «En alta». Su historial se conserva. Puede reactivarlo desde la vista «Dados de baja». | **Dar de baja** (`alerta`) | {nombre} quedó dado de baja |
| **D4** Reactivar | Reactivar a {nombre} | {nombre} volverá a la vista «En alta» y podrá iniciar sesión. | **Reactivar** (`success`) | {nombre} quedó reactivado |

- **Cancelar** es `secondary`, va a la izquierda de la primaria y es el **foco inicial** en D1 y
  D3, para que un Enter despistado no destruya nada. En D2 y D4 el foco inicial es la primaria.
- `{nombre}` = `u.name || u.username`.
- Los textos de D1 y D3 explican la diferencia entre suspender y dar de baja, que es justo lo que
  hoy no se dice en ningún sitio.
- Los toasts son cerrables y siguen el patrón del kit. Los errores **no** van en toast: van en
  línea dentro del diálogo (ver 3.5).

### 3.4 Teclado y lector de pantalla

- Orden de foco por fila: **Editar → ⋮**, y luego la fila siguiente. Una sola parada para el
  menú entero (antes eran 5 por fila, 85 en la vista).
- ⋮: `aria-label="Acciones de {nombre}"`, `aria-haspopup="menu"`, `aria-expanded`. Enter,
  Espacio o ↓ abren el menú y enfocan el primer ítem; ↑ lo abre y enfoca el último. Dentro del
  menú: ↑/↓ circulares, Inicio/Fin, Enter/Espacio eligen, Esc cierra y devuelve el foco al ⋮, y Tab
  cierra y sigue el orden normal. Todo esto ya lo hace `MenuFila`; no se reimplementa.
- Las opciones deshabilitadas se anuncian como deshabilitadas, con el motivo por
  `aria-describedby`.
- Al elegir una opción, el foco vuelve al ⋮ antes de abrir el diálogo (lo hace `MenuFila`), y
  `FlitModal` lo devuelve al ⋮ al cerrarse con Cancelar o con ✕.
- **Tras una acción con éxito**, la lista se recarga (`recargar()` y el estado `loading`
  reemplazan la tabla), así que el ⋮ desaparece. El foco va al `h2` «Lista de usuarios»
  (`tituloPanel`, que ya existe y ya es visible al enfocarse) y el toast anuncia el resultado.
- Contraste: la tinta de peligro (`--flit-danger-text`) y la normal (`--flit-text-primary`) del
  menú ya pasan `check:contraste` en claro y en oscuro (Clientes). El foco es el del kit
  (`flit-focus`). No hay colores nuevos.

### 3.5 Estados

| Estado | Comportamiento |
|---|---|
| Lista cargando, con error, vacía o llena | Sin cambios (`UsersTable` ya cubre los 4). |
| Menú abierto | Panel en portal, alineado al borde derecho del ⋮; abre hacia arriba si no cabe abajo y nunca se sale del viewport en 360 px (lo hace `MenuFila`). |
| Acción en curso (D1 a D4) | La primaria pasa a «Desactivando…», «Activando…», «Dando de baja…» o «Reactivando…», con `aria-busy` y `disabled`. Cancelar también queda `disabled` y el diálogo no se cierra (`cierreBloqueado`) para que no se pierda el resultado. |
| Conexión lenta | Lo mismo que «acción en curso», sin límite de tiempo propio: el API corta a los 90 s y entonces aplica la fila «Error». |
| Error | El diálogo **sigue abierto**. Sobre los botones aparece un aviso en línea con `role="alert"`, «No se pudo desactivar a {nombre}. Inténtelo de nuevo.», y debajo el mensaje formateado (`formatErrors`, nunca el error crudo). La primaria vuelve a estar habilitada para reintentar. |
| Éxito | El diálogo se cierra, se muestra el toast de la tabla 3.3, se ejecuta `recargar()` y el foco va al `h2` de la lista. |
| Guardas que hoy son toast (fila propia) | Desaparecen como toast: la opción ya sale deshabilitada con su motivo. El guarda del handler se mantiene como defensa. |

### 3.6 Componentes

| Pieza | Origen |
|---|---|
| `DataTable`, `StatusChip` | kit, sin cambios |
| `GradientButton` (`secondary` / `alerta` / `success`, `sm`) | kit |
| `MenuFila` (`OpcionMenuFila` con `tono`, `deshabilitada`, `motivo`) | kit, **sin cambios**. Ya cubre todo lo que pide esta spec |
| `FlitModal` (`cierreBloqueado`, `restoreFocusRef` si hiciera falta) | kit |
| `DialogoAccionUsuario.tsx` | **nuevo, local** a `pages/users/` (no kit) |

No falta ningún componente del kit.

### 3.7 Qué no cambia

Columnas, filtros, conteo por rol, «Nuevo usuario» (sigue siendo la única primaria de la página), los modales Editar, Contraseña y MFA por dentro, y el API.

---

## 4. Decisiones (cerradas por David el 2026-12-11)

David aceptó las seis recomendaciones de esta spec.

| # | Pregunta | Decisión |
|---|---|---|
| 1 | ¿A o B? | **A**: «Editar» visible + menú ⋮ (`MenuFila`). B descartada |
| 2 | ¿MFA visible en la fila (variante A') o en el ⋮? | **En el ⋮**, como «Gestionar MFA». A' descartada. Se corrige el addendum «sin menú ⋮» de `14706-mfa-authenticator.md` |
| 3 | ¿Qué acción queda visible? | **«Editar»** |
| 4 | ¿`confirm()` o `FlitModal`? | **`FlitModal`** para las cuatro confirmaciones (D1 a D4), con el componente local `pages/users/DialogoAccionUsuario.tsx` |
| 5 | ¿Tono de «Desactivar» en el menú? | **Tinta normal** (como en Clientes). Solo «Dar de baja» va en peligro, tras un divisor. `MenuFila` no se toca |
| 6 | ¿«Activar» y «Reactivar» confirman? | **Sí**, siguen confirmando (D2 y D4) |

---

## 5. Botón «Descargar Excel» en escritorio (corrección pedida por David)

Comentario de David sobre la maqueta: *«el botón de descargar excel en pantalla de escritorio
siento que se ve desalineado y pequeño»*.

**Causa** (`UsersToolbar.tsx`): el botón va en `size="sm"` (36 px) y los selects miden 40 px
(`h-10`). Además, la nota «Todas las coincidencias del filtro» va **debajo** del botón. Con la
barra en `items-end`, lo que se alinea con el borde inferior de los selects es la nota, así que el
botón queda unos 20 px más arriba y 4 px más bajo que ellos. Se rompen dos reglas: «una sola altura
de control por barra» y la alineación con los campos.

**Patrón del kit que se sigue** (no se inventa nada):
- En escritorio (`@media (min-width: 641px)` en `styles/kit/kit-propuesta.css`), las barras de
  filtros igualan sus botones a 40 px con `min-height: 40px; padding-top: 0; padding-bottom: 0`
  (`.filtros__boton`, `.filtros__pie .btn`). En móvil, el `.btn` conserva sus 44 px de objetivo
  táctil.
- El botón de exportar de una barra es el `GradientButton` de tamaño normal con icono de 18 px,
  como el «Exportar a Excel» de la Torre (`components/torre/MoldeTablero.tsx`). No va en `sm`.
- Los campos de la barra son «rótulo arriba, control abajo». La nota de alcance ocupa el lugar
  del rótulo del botón.

### Spec para `UsersToolbar.tsx`

```
Escritorio (≥ 640 px)
 ROL                     VISTA                                    Todas las coincidencias del filtro
 [Todos los roles  ▾]    [En alta        ▾]                                 ( ⤓ Descargar Excel )
 ├──────── 40 px ───────┤├──────── 40 px ───────┤                          ├──────── 40 px ───────┤
 USUARIOS POR ROL (Administrador: 1) (Cliente: 1) …  17 activos · 0 inactivos

Móvil (< 640 px): todo apilado y a lo ancho
 ROL
 [Todos los roles                 ▾]   40 px
 VISTA
 [En alta                         ▾]   40 px
 Todas las coincidencias del filtro
 ( ⤓        Descargar Excel          )  44 px (objetivo táctil del kit)
```

| Pieza | Spec |
|---|---|
| Contenedor del bloque derecho | `flex w-full flex-col gap-1 sm:w-auto sm:items-end`, con el **mismo `gap-1`** que los campos Rol y Vista. Orden en el DOM: nota y luego botón |
| Nota | `<span id="alcance-descarga" className="text-xs">` con `color: var(--color-text-tertiary)`. Pasa de `text-[11px]` a `text-xs`, que tiene la misma interlínea (16 px) que los rótulos «ROL» y «VISTA». Así la fila de rótulos mide igual y el botón empieza y termina donde los selects. Sentence case y sin `uppercase`: es una descripción, no un rótulo. Texto sin cambios |
| Botón | `GradientButton variant="secondary"` **sin `size`** (tamaño normal), `className="w-full sm:w-auto sm:!min-h-10 sm:!py-0"`. Se usa `min-height` y no una altura fija para que el texto no se recorte con zoom al 200 % o con espaciado de texto aumentado (WCAG 1.4.4 y 1.4.12). En móvil no hay override y mide 44 px |
| Icono | `<Icono nombre="nube-bajar" size={18} />` (antes 16), como en la Torre |
| Accesibilidad | Se mantiene `aria-describedby="alcance-descarga"`. El lector lee «Descargar Excel, botón, Todas las coincidencias del filtro». Contraste de la nota medido en la maqueta: **5,56:1** en claro y **7,45:1** en oscuro. El foco es el del kit |
| Descargando | `ocupado={descargando}` (el giro y el `aria-busy` del kit, como en la Torre) y el texto «Generando…» con elipsis tipográfica en lugar de «...». El ancho no salta porque el botón mantiene su caja |
| Sin permiso de exportar | Sin cambios: no se pinta ni el botón ni la nota |

**Verificación (maqueta, Playwright a 1440 px):** `#f-rol`, `#f-vista` y `#btn-excel` en
y=367,1 con 40 px de alto; el rótulo «ROL» y la nota en y=345,1 con 18 px de alto. Es la misma
línea en claro y en oscuro. A 390 px el botón ocupa todo el ancho y mide 44 px, con la nota encima.

Capturas: `.playwright-mcp/ux-usuarios/usuarios-excel-escritorio-1440.png`,
`usuarios-excel-escritorio-1440-oscuro.png`, `usuarios-excel-movil-390.png` y
`usuarios-propuesta-a-escritorio-1440.png`.

**Nota (no bloquea):** hoy la lista no pagina, así que el archivo trae lo mismo que se ve y la nota
de alcance es redundante. Se mantiene porque el producto ya la tiene, David no pidió quitarla y
seguirá siendo cierta cuando la lista pagine.

---

## 6. Decididas (David, 2026-12-11)

- **Alternativa A**, con las decisiones 2 a 6 de la §4: MFA en el ⋮ («Gestionar MFA»), «Editar»
  visible, confirmaciones con `FlitModal` (`DialogoAccionUsuario.tsx`), «Desactivar» en tinta
  normal, y Activar y Reactivar con confirmación.
- **«Descargar Excel» en escritorio:** corregido según la §5. La nota «Todas las coincidencias del
  filtro» **se mantiene** (David no pidió quitarla).
- **Addendum de MFA:** corregido en `14706-mfa-authenticator.md` en el mismo cambio.
- **Trazabilidad:** Épica **#14706** (ampliación de alcance aprobada por David). Rama
  `EPICA/14706-davidchica-acciones-usuarios`, directo a DEV. Implementa `jiwoon` en `apps/web`
  (`UsersTable.tsx`, `UsersGestion.tsx`, `UsersToolbar.tsx` y el nuevo
  `DialogoAccionUsuario.tsx`).
- **Maqueta de referencia:** `docs/ux/maquetas/usuarios-acciones-fila.html`, variante «A». Las
  variantes «Actual» y «A'» quedan solo como comparación.
