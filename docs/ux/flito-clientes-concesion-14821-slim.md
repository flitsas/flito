# UX slim — Bloque «Concesión» en la ficha del cliente + aviso de pendientes (Épica #14821)

Módulo: **FLITO**, `flito-jerarquia` (nuevo, solo lectura) sobre Clientes. No toca módulos legacy.
Diseño técnico de referencia: `docs/diseno/epica-14821-jerarquia-concesiones.md` §3.1 (RN-JER), §5.3, §5.4; `docs/adr/ADR-0054-flito-jerarquia-de-companias-de-concesion.md` (decisiones 7 y 9).
Mockup: `docs/ux/mockups/flito-clientes-concesion-14821.html` (lo genera el hilo; ver «Brief de mockup»).

## Revisión vigente (2026-12-02) — manda sobre el resto del documento

Tras ver la maqueta, el humano ajustó el copy y la ubicación. Donde una sección de abajo difiera, **manda esta**.

**Principio:** lo normal (cliente independiente) no se anuncia. Un cliente sin concesión ve la ficha de siempre.

| Estado | Qué se renderiza | Copy exacto |
|---|---|---|
| Cargando | **Nada** (sin «Cargando concesión…»). El bloque aparece solo si el dato llega y el cliente tiene concesión | — |
| Independiente (`posicion: 'independiente'`) | **Nada**: ni bloque, ni título «Concesión», ni línea «no pertenece». No existe `concesion-vacio` en el DOM; el E2E comprueba que `concesion` **no existe** | — |
| Error | Línea discreta, **sin** `kit-alerta` y sin ocupar color: `<p role="status">` + «Reintentar» secundario `type="button"` (dentro de un `<form>`). El resto de la ficha sigue editable | «No pudimos cargar la concesión de este cliente. Puede seguir editando.» |
| Hijo vinculado | «Pertenece a la concesión de **{padre}**» + `dl` de dos celdas: Nombre en la concesión («Padre / Hijo») y Padre (nombre · NIT) | — |
| Cabeza con hijos | Conteo + región con scroll con los hijos (nombre «Padre / Hijo» y NIT); **sin** rótulo «Cabeza de concesión» | «N hijos vinculados como cliente» |
| Cabeza sin hijos | **Una sola línea simple**, sin rótulo de rol | «Todavía no tiene hijos creados como cliente.» |
| Padre pendiente | `kit-alerta` `data-tono="warn"` `role="status"` corto (2 líneas), sin botón ni enlace | «Esta compañía es hija de **{padre}** (NIT …) que aún no es cliente en FLITO. Créela con «Nuevo cliente» para ver el vínculo aquí.» |

**Sin tipo en la ficha (decisión del humano, 2026-12-02):** FLIT 2 usa `RENTING`=Radicadora, `CONCESIONARIO`=Cliente concesión, `FLIT`, `CONCESION`=Concesión, `MARCA_BLANCA`=Marca Blanca; FLITO no muestra ningún tipo ni mantiene tabla de traducción. **Enmienda 2026-12-02 (decisión del PO): Marca Blanca no es concesión; su red se ignora.** Ni la Marca Blanca ni sus hijas muestran el bloque «Concesión»: se ven como cliente independiente (estado vacío). «Cabeza de concesión» y «Pertenece a la concesión de …» solo aplican a redes encabezadas por `CONCESION`. Se retira `concesion-tipo` de los `data-testid`. Una cabeza sin hijos se reconoce por su tipo (`CONCESION`) en el backend.

**Sin aviso en la lista (decisión del humano, 2026-12-02):** una compañía de concesión, o una hija, puede no gestionarse en FLITO; por eso se **retira la Pieza 2** (aviso «compañías de concesión sin crear», «Ver cuáles», lista y `data-testid` `concesiones-pendientes*`) y la ruta `GET /pendientes`. Clients.tsx no cambia. Las secciones «Pieza 2» de más abajo quedan **sin vigencia**.

**Sin rótulo de rol (decisión del humano, 2026-12-02):** no se escribe «Cabeza de concesión» (ni «Pertenece…» se sustituye: el hijo conserva «Pertenece a la concesión de {padre}»). La cabeza muestra solo el conteo y la lista de hijos, o «Todavía no tiene hijos creados como cliente.»; no hay línea de hijos por crear.

**Copy del padre pendiente (final):** «Esta compañía es hija de **{padre}** (NIT …) que aún no es cliente en FLITO. Créela con «Nuevo cliente» para ver el vínculo aquí.» (nombre desconocido → «una compañía»; NIT desconocido → se omite).

**Fidelidad con la UI real:** se mantiene, solo para la ficha (`ModalCliente`): disco `empresas` de 52 px, pills, filas de servicio con interruptor; el bloque «Concesión» entra entre el `dl` de datos y «Servicios» con el mismo `h3`.

**Fidelidad con la UI real (la maqueta replica el marcado de `Clients.tsx` / `ServiciosCliente.tsx`):** la ficha lleva disco `empresas` de 52 px, pills «Datos y servicios · Datos fiscales · Tarifas» y filas de servicio con interruptor «FLITO gestiona»; el bloque «Concesión» entra entre el `dl` de datos y «Servicios» con el mismo `h3` (`text-sm font-semibold`). La página lleva `PageHeaderCard`, `Pestanas` Clientes/Proveedores, «Nuevo cliente» solo, `FlitCard` con aviso de logística + aviso nuevo + filtros + `DataTable` (Empresa · Documento · Servicios · Facturación · Acciones) + «Mostrando X de Y». Sin «Ver compañías» ni «Nuevo cliente» para quien solo puede ver.

**Capturas (en `docs/ux/mockups/`):** 1366 px claro: v2 error, v3 independiente, v4 hijo, v5 cabeza, v6 cabeza con 12 hijos, v7 cabeza sin hijos, v8 padre pendiente; oscuro 1366: v2, v4, v8; móvil 375: v4, v5, v8.


## Superficie tocada

Solo dos piezas. Ninguna pantalla nueva, ningún `PageSlug` nuevo, ningún filtro nuevo.

| # | Pieza | Dónde | Cambio |
|---|---|---|---|
| 1 | Bloque «Concesión» (`BloqueConcesion`) | Modal «Editar · {nombre}», pestaña «Datos y servicios» (`ServiciosCliente.tsx`), **después** del `<dl>` Documento/Ciudad/Teléfono/Email y **antes** de «Servicios» | Sección nueva de solo lectura |
| 2 | Aviso de pendientes (`AvisoConcesionesPendientes`) | Pestaña «Clientes» de `Clients.tsx`, mismo contenedor y **inmediatamente debajo** del aviso existente «sin proveedor de logística» | `kit-alerta` persistente + lista desplegable |

Público: operador/administrador y financiera de FLITO (quien tiene `clients.clientes.ver`). Análoga del mismo público: el propio modal de la ficha. Tratamiento de la pantalla: **usted** (el copy actual de Clientes dice «Asígnele…», «Cree el primero…»; se calca).

**Qué vino a hacer quien abre esto.**
- En la ficha: confirmar de un vistazo si este cliente pertenece a una concesión (de quién es hijo o cuáles son sus hijos). Es un dato de consulta, no de operación.
- En la lista: enterarse de que FLIT 2 informa compañías de concesión que aún no existen como cliente y, si puede crear clientes, saber qué crear.

## Delta de claridad (qué se ve / qué se calla)

**Ficha (pieza 1)**
- Se ve primero (dentro del bloque): la **relación en una frase** («Pertenece a la concesión de X» / «Cabeza de concesión · TIPO»). El estado más común (cliente independiente) cuesta **una sola línea** de texto secundario, así que la densidad del modal casi no cambia.
- Va a lista o `dl` solo lo que identifica: etiqueta «Padre / Hijo», NIT y tipo (crudo, como llega).
- Se calla: tenant ids, motivos técnicos del vínculo, historial de cambios (`flito_compania_flit2_cambios`), cualquier dato del titular (teléfono, correo, dirección) y la navegación a la ficha del otro cliente. **No hay botones de edición ni enlaces** en el bloque.
- Densidad: **sin cambio** en el caso común; +3 a 6 líneas solo cuando hay concesión.

**Lista (pieza 2)**
- Se ve primero: **una frase con el conteo**. Los nombres, NIT y motivos están a un clic («Ver cuáles»), no en la primera fila.
- Se calla: el detalle de anomalías técnicas; solo se cuenta y se manda a revisar en FLIT 2.
- Densidad: **sin cambio** si no hay pendientes (no hay aviso). Con pendientes, una tarjeta de aviso más (junto a otra que ya existe, ver Decisiones). Si el conjunto se ve apretado en la maqueta, se pregunta al PO antes de seguir.

**Una sola primaria**
- Modal: la primaria sigue siendo «Guardar cambios» (existente). El bloque **no añade ninguna**; «Reintentar» es **secundaria** (`claseBoton('secondary')`, `data-variante="secundario"`), nunca `GradientButton` primario, para no competir con «Guardar cambios».
- Lista: la primaria sigue siendo «Nuevo cliente» (existente). «Ver cuáles» es secundaria. **La invitación a crear el cliente es solo texto** (no hay botón nuevo): la acción real ya vive en «Nuevo cliente». Con permiso `clients.clientes.crear` se añade la frase; sin él, no se menciona.

## Tipo y etiqueta (decisiones ya tomadas, solo se aplican)

- **Tipo**: se pinta **como llega** de FLIT 2 (`CONCESIONARIO`, `FLIT`, …; una compañía `MARCA_BLANCA` no llega a pintarse: es independiente) en texto plano, sin traducir, sin mapa de etiquetas, sin transformar mayúsculas. Si es `null` → «—».
- **Etiqueta «Padre / Hijo»**: viene calculada del backend en un solo campo (`etiqueta`); el web **no** la recalcula ni la compone. Si dos hijos comparten nombre, el backend ya añade ` (NIT …)`.
- **NIT**: si el DTO trae `nit: null` (cliente persona natural) se **omite** el segmento completo («NIT 900… ·»), sin placeholder.
- El rol y el tipo van **siempre en texto**, nunca solo en color o icono.

---

## Pieza 1 — Bloque «Concesión»

### Estructura común

```
<section aria-labelledby="{id}-conc-t" data-testid="concesion">
  <h3 id="{id}-conc-t">Concesión</h3>          <- siempre presente, en los 4 estados (estable, sin saltos)
  [ contenido del estado ]
</section>
```

`<h3>` con la misma tipografía que «Servicios» (`text-sm font-semibold`, `var(--color-text-primary)`). La sección usa el mismo ritmo vertical (`space-y-4` del `<form>`) y **no** lleva tarjeta ni borde propios: es otro bloque del modal, igual que «Servicios».

### Estado 1 — Cargando (`concesion-cargando`)

```
Concesión
 (o) Cargando concesión…          <- Girador del kit + texto secundario, role="status" aria-live="polite"
```
- `Girador` compacto (no el `Cargador` de 132 px). Altura de una línea para que al resolver no salte el modal.
- No bloquea nada: el usuario puede seguir editando «Servicios» y guardar.

### Estado 2 — Error (`concesion-error`)

```
Concesión
 ┌─ kit-alerta (role="alert") ─────────────────────────────────────────────┐
 │ (!) No pudimos cargar la concesión de este cliente. Intente de nuevo.   │
 │                                                       [ Reintentar ]    │
 └─────────────────────────────────────────────────────────────────────────┘
```
- `kit-alerta` con `data-tono="warn"`, `role="alert"`.
- «Reintentar»: `<button type="button">` (**obligatorio**: está dentro de un `<form>`; sin `type="button"` enviaría «Guardar»), secundario, hover del kit + foco visible. Al pulsarlo vuelve a **Cargando**.
- Un 404 (el cliente ya salió de la lista vigente) se muestra igual que cualquier error: mismo copy y mismo «Reintentar». Nunca el mensaje crudo del API ni el código HTTP.
- **El error no impide editar** el resto de la ficha ni guardar.
- Sin toast: es un estado persistente de la sección.

### Estado 3 — Vacío = cliente independiente (`concesion-vacio`)

```
Concesión
 Este cliente no pertenece a una concesión.
```
- Una línea, `text-sm`, `var(--color-text-secondary)`. Sin ilustración, sin acción.
- No es un error: así queda también todo cliente mientras FLIT 2 no informe jerarquía (ADR-0054 §5), así que el copy no debe sonar a falta.
- También cae aquí, de forma defensiva, un `posicion: 'cabeza'` sin hijos vinculados **y** con `hijosPendientes = 0`.

### Estado 4 — Lleno (`concesion-lleno`), tres variantes

#### 4a. Hijo vinculado (`posicion: 'hijo'`, `padre` presente)

```
Concesión
 Pertenece a la concesión de Transportes Andina S.A.S.      <- padre en negrita
 ┌───────────────────────────────┬───────────────────────────────┐
 │ Nombre en la concesión        │ Tipo de concesión             │
 │ Transportes Andina S.A.S. /   │ CONCESIONARIO                 │
 │ Andina Norte S.A.S.           │                               │
 ├───────────────────────────────┴───────────────────────────────┤
 │ Padre                                                         │
 │ Transportes Andina S.A.S. · NIT 900.000.001-1                 │
 └───────────────────────────────────────────────────────────────┘
```
- `<dl>` con `grid-cols-1 sm:grid-cols-2`, mismos `dt` (`text-[11px] font-semibold`, secundario) y `dd` (`text-sm`, primario, `break-words`) que el `<dl>` de datos del modal.
- «Nombre en la concesión» = `etiqueta` del backend, tal cual.
- «Tipo de concesión» = `padre.tipoFlit2` tal cual; «—» si es `null`.
- «Padre» = nombre · NIT (el segmento NIT solo si `padre.nit` no es null). Ocupa las dos columnas (`sm:col-span-2`) para que el nombre largo no se parta mal.

#### 4b. Cabeza (`posicion: 'cabeza'`)

```
Concesión
 Cabeza de concesión · CONCESIONARIO
 3 hijos vinculados como cliente
 ┌ Hijos de la concesión (región con scroll, tabIndex=0) ───────────┐
 │ • Transportes Andina S.A.S. / Andina Norte S.A.S.                │
 │   NIT 900.000.002-2 · Tipo CONCESIONARIO                         │
 │ • Transportes Andina S.A.S. / Andina Sur S.A.S.                  │
 │   NIT 900.000.003-3 · Tipo FLIT                                  │
 │ • Transportes Andina S.A.S. / Andina Centro S.A.S.               │
 │   NIT 900.000.004-4 · Tipo —                                     │
 └──────────────────────────────────────────────────────────────────┘
 2 hijos informados por FLIT 2 aún no existen como cliente.   <- solo si hijosPendientes > 0
```
- «Cabeza de concesión · {tipo propio}»; «—» si el tipo es null.
- «N hijos vinculados como cliente» (singular: «1 hijo vinculado como cliente»). Es el conteo que se ve **sin hacer scroll**.
- Lista `<ul>` dentro de un contenedor `max-h-56 overflow-y-auto` con `tabIndex={0}`, `role="region"`, `aria-label="Hijos de la concesión"` y foco del kit (`flit-focus`). Borde `var(--color-border)`, radio del kit.
- Fila: línea 1 = `etiqueta` (`text-sm font-semibold`, primario, `break-words`); línea 2 = «NIT {nit} · Tipo {tipo}» (`text-xs`/`text-sm`, secundario, `flex-wrap`). Sin NIT (persona natural) → solo «Tipo {tipo}».
- La línea de pendientes va **fuera** de la región con scroll, en texto secundario (no es `kit-alerta`: el detalle ya está en el aviso de Clientes). Copy: «1 hijo informado por FLIT 2 aún no existe como cliente.» / «N hijos informados por FLIT 2 aún no existen como cliente.»
- **Cabeza con 0 hijos vinculados pero con pendientes:** no se pinta la región vacía; en su lugar, «Ningún hijo está vinculado todavía como cliente.» y luego la línea de pendientes. El conteo «0 hijos vinculados» no se muestra.

#### 4c. Hijo cuyo padre aún no existe como cliente (`posicion: 'hijo'`, `padre: null`, `padrePendiente` presente)

```
Concesión
 ┌─ kit-alerta data-tono="warn" ───────────────────────────────────────────┐
 │ (!) FLIT 2 informa que pertenece a la concesión de Transportes Andina   │
 │     S.A.S. (NIT 900.000.001-1), que aún no existe como cliente en       │
 │     FLITO.                                                              │
 └─────────────────────────────────────────────────────────────────────────┘
```
- `kit-alerta` con `data-tono="warn"` y `role="status"` (no `alert`: es un estado de datos, no un fallo). Sin botón y sin enlace: la acción real (crear el cliente) vive en «Nuevo cliente» en la lista y se invita desde el aviso de Clientes.
- Sin `dl` (no hay padre vinculado que mostrar). Sin «Nombre en la concesión».
- Nombre del padre null → «una compañía»; NIT null → se omite « (NIT …)».
- No se repite aquí la invitación a crear: la lleva el aviso de la lista, que tiene la acción a mano.

### Acciones y validaciones (pieza 1)
- Acciones: solo «Reintentar» (en error). No hay formularios ni validaciones; el bloque no entra en `cambios` ni en el `PATCH`.
- Se carga al abrir la pestaña «Datos y servicios» (`GET /api/flito/jerarquia/companias/:id`, id opaco en path, sin NIT en URL). Al cambiar de pestaña y volver se puede reutilizar lo cargado; al reabrir el modal se vuelve a pedir.
- No hay estado «guardando» propio: el bloque es ajeno al guardado.

---

## Pieza 2 — Aviso de pendientes en Clientes

### Wireframe

Colapsado (con permiso de crear):

```
┌─ kit-alerta data-tono="warn" role="status" ─────────────────────────────────────────────┐
│ (!) 3 compañías de concesión informadas por FLIT 2 aún no existen como cliente.         │
│     Cree el cliente con el mismo NIT para vincularlas.                                  │
│     1 con inconsistencias; revíselas en FLIT 2.                                         │
│                                                                      [ Ver cuáles ]     │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

Desplegado (`aria-expanded="true"`):

```
┌─ kit-alerta ... (igual) ────────────────────────────────────────────────────────────────┐
└─────────────────────────────────────────────────────────────────────────────────────────┘
┌ Compañías de concesión pendientes (región con scroll, tabIndex=0) ──────────────────────┐
│ • Andina Norte S.A.S. · NIT 900.000.002-2 · Hijo sin cliente en FLITO                   │
│ • Transportes Costa S.A.S. · NIT 900.000.010-0 · Padre sin cliente en FLITO              │
│ • Andina Oriente S.A.S. · NIT 900.000.011-1 · Hijo sin cliente en FLITO                  │
│ Con inconsistencias en FLIT 2                                                           │
│ • Costa Sur S.A.S. · NIT 900.000.012-2 · Es hijo de una compañía que ya es hija          │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

Sin permiso de crear: igual, **sin** la frase «Cree el cliente con el mismo NIT para vincularlas.» (la lista de qué falta sigue visible; solo se calla la invitación).

### Copy exacto

Texto principal (`N` = pendientes de tipo `hijo_sin_cliente` + `padre_sin_cliente`):

| Caso | Copy |
|---|---|
| N = 1, con crear | «1 compañía de concesión informada por FLIT 2 aún no existe como cliente. Cree el cliente con el mismo NIT para vincularla.» |
| N ≥ 2, con crear | «N compañías de concesión informadas por FLIT 2 aún no existen como cliente. Cree el cliente con el mismo NIT para vincularlas.» |
| N = 1, sin crear | «1 compañía de concesión informada por FLIT 2 aún no existe como cliente.» |
| N ≥ 2, sin crear | «N compañías de concesión informadas por FLIT 2 aún no existen como cliente.» |
| Anomalías M ≥ 1 (segunda línea, `text-sm`, mismo aviso) | «1 con inconsistencias; revíselas en FLIT 2.» / «M con inconsistencias; revíselas en FLIT 2.» |
| N = 0 y M ≥ 1 (solo anomalías) | Línea principal: «M compañía(s) de concesión con inconsistencias en FLIT 2. Revíselas allá: FLITO no las puede corregir.» (singular: «1 compañía de concesión con inconsistencias en FLIT 2. Revísela allá: FLITO no la puede corregir.») Sin segunda línea. |
| N = 0 y M = 0 | **No hay aviso.** |

Motivo en la lista (lenguaje claro, nunca el código):

| `motivo` | Texto |
|---|---|
| `hijo_sin_cliente` | «Hijo sin cliente en FLITO» |
| `padre_sin_cliente` | «Padre sin cliente en FLITO» |
| `profundidad_invalida` | «Es hijo de una compañía que ya es hija» |
| `nit_duplicado` | «NIT repetido en FLIT 2» |

Fila de la lista: «{nombre} · NIT {nit} · {motivo}». NIT null → «{nombre} · {motivo}». Los pendientes se listan primero; las anomalías después, bajo el subtítulo «Con inconsistencias en FLIT 2» (solo si hay). `break-words`; los segmentos envuelven con `flex-wrap`. **No se muestra el tipo ni el tenant id** (el aviso responde a «qué cliente falta crear», no a auditar FLIT 2).

### Estados (4) del aviso

El aviso es un **enriquecimiento**, no una vista de datos: la tabla de clientes conserva sus 4 estados propios y el aviso no los altera.

| Estado | Render | Notificación |
|---|---|---|
| Cargando | **No se muestra nada** (sin esqueleto: evita un salto de layout encima de la tabla que ya tiene su propio «Cargando compañías…») | — |
| Error | **No se muestra** (degradación silenciosa). El fallo va a la consola **sin PII** (sin nombres ni NIT) | **Sin toast** ni aviso: el usuario no pidió esto y su tarea (revisar clientes) no se bloquea |
| Vacío (sin pendientes ni anomalías) | **No se muestra** | — |
| Lleno | Aviso `kit-alerta` + «Ver cuáles» | Aviso persistente de página (`role="status"`), **no toast** |

Se refresca al montar la pestaña y tras crear un cliente (junto a `recargar`), de modo que al crear el cliente faltante el aviso baje o desaparezca. Nota: el vínculo se resuelve en la **corrida siguiente del sync**, no al instante (ADR-0054, Consecuencias): puede pasar un rato entre crear el cliente y que el pendiente salga. No se promete inmediatez en el copy.

### Acciones (pieza 2)
- «Ver cuáles»: `<button type="button" aria-expanded aria-controls="{id}-lista">`, secundario del kit, **etiqueta fija** (el estado lo dice `aria-expanded`, no el texto). Hover del kit + foco visible. Despliega/oculta la región de la lista; no navega.
- Sin otras acciones. Los ítems de la lista **no son clicables** (no hay a dónde ir; son texto). Si dos filas parecen botones, es un fallo.

---

## Estados (4) + copy — resumen

| Pieza | Cargando | Error | Vacío | Lleno |
|---|---|---|---|---|
| Bloque en la ficha | «Cargando concesión…» | «No pudimos cargar la concesión de este cliente. Intente de nuevo.» + **Reintentar** | «Este cliente no pertenece a una concesión.» | 4a / 4b / 4c |
| Aviso en Clientes | no se muestra | no se muestra (consola sin PII) | no se muestra | aviso + «Ver cuáles» |

## Responsive + feedback del delta

**Móvil (<`lg`, probar a 375 px)**
- Bloque: el `<dl>` cae a **una columna** (`grid-cols-1 sm:grid-cols-2`); todos los textos con `break-words`; las filas de hijos usan `flex-wrap` (la línea «NIT · Tipo» baja bajo la etiqueta); «Reintentar» baja bajo el texto del `kit-alerta` (`flex-wrap`), sin ancho mínimo. La región de hijos conserva su `max-h` con scroll **vertical** únicamente; sin scroll horizontal de página.
- Aviso: texto y «Ver cuáles» envuelven (`flex-wrap`); el botón queda bajo el texto, alineado a la izquierda. La lista desplegada ocupa el ancho completo, con scroll vertical interno y filas que envuelven.
- El modal ya es `wide` y responde por el kit.

**Feedback de controles (nada plano)**
- «Reintentar» y «Ver cuáles»: `claseBoton('secondary')` ⇒ hover sutil del kit (`transition-colors`) y foco `flit-focus`. Si en la maqueta el hover se ve igual al reposo dentro del `kit-alerta`, se afina con `--kit-hover` como en los chips de servicio (`hover:bg-[var(--kit-hover)]`), no con sombras ni escalas.
- Regiones con scroll (`tabIndex={0}`): foco visible con `flit-focus` (anillo del kit).
- Filas de la lista y de hijos: **no interactivas**, sin hover (no deben parecer clicables).
- Sin animaciones, sin despliegue animado (el panel aparece/desaparece sin transición), sin sombras nuevas.

**Notificación**
- Nada de este delta dispara toast: no hay acción con resultado. Error del bloque = aviso en sección con «Reintentar»; aviso de pendientes = aviso persistente de página; fallo de carga del aviso = silencioso. Copy siempre propio, nunca el error del API.

## Accesibilidad (reglas 9 y 12)

- Bloque: `<section aria-labelledby>` + `<h3>` (jerarquía: dentro del modal «Editar · …», al mismo nivel que «Servicios»). Datos en `<dl>/<dt>/<dd>`; hijos y pendientes en `<ul>/<li>`; subtítulo «Con inconsistencias en FLIT 2» como `<p>`/`<h4>` de la región, sin romper la lista.
- Rol («Cabeza» / «Hijo») y tipo **en texto** en todas las variantes; ningún dato depende de color o icono.
- Carga: `role="status" aria-live="polite"`. Error: `role="alert"`. Padre pendiente y aviso de Clientes: `role="status"`.
- «Reintentar» y «Ver cuáles»: texto visible (sin `aria-label` sustituto), foco visible, `type="button"`.
- Regiones con scroll: `tabIndex={0}`, `role="region"`, `aria-label` («Hijos de la concesión» / «Compañías de concesión pendientes») para que el scroll sea alcanzable con teclado y el lector las nombre.
- Contraste ≥ 4.5:1 con `--color-text-primary/secondary`; el aviso usa `kit-alerta` (ya cubierto en claro y oscuro). Sin HEX sueltos, sin `bg-white`/`slate-*`.
- El icono del aviso lleva `alt=""` `aria-hidden` (como el existente).
- Tema oscuro: se verifica en los dos temas (tokens con par oscuro; regiones con borde `--color-border`).

## `data-testid` (E2E)

**Bloque en la ficha**

| `data-testid` | Elemento |
|---|---|
| `concesion` | `<section>` (siempre presente) |
| `concesion-cargando` | Estado cargando |
| `concesion-error` | `kit-alerta` de error |
| `concesion-reintentar` | Botón «Reintentar» |
| `concesion-vacio` | Línea de cliente independiente |
| `concesion-lleno` | Contenedor del estado lleno (las tres variantes) |
| `concesion-rol` | Línea «Pertenece a la concesión de …» / «Cabeza de concesión · …» (con `data-rol="hijo\|cabeza"`) |
| `concesion-etiqueta` | `dd` «Nombre en la concesión» (hijo) |
| `concesion-padre` | `dd` «Padre» (hijo) |
| `concesion-tipo` | `dd` «Tipo de concesión» (hijo) |
| `concesion-hijos` | Región con scroll de la lista de hijos (cabeza) |
| `concesion-hijo-{clienteId}` | Cada `li` de hijo |
| `concesion-hijos-conteo` | «N hijos vinculados como cliente» |
| `concesion-hijos-ninguno` | «Ningún hijo está vinculado todavía como cliente.» |
| `concesion-hijos-pendientes` | Línea «N hijos informados por FLIT 2 aún no existen…» |
| `concesion-padre-pendiente` | `kit-alerta` de padre sin cliente (variante 4c) |

**Aviso en Clientes**

| `data-testid` | Elemento |
|---|---|
| `concesiones-pendientes` | Contenedor del aviso (solo existe con pendientes o anomalías) |
| `concesiones-pendientes-texto` | Frase principal con el conteo |
| `concesiones-pendientes-invitacion` | Frase «Cree el cliente…» (solo con `clients.clientes.crear`) |
| `concesiones-pendientes-anomalias` | Segunda línea de inconsistencias |
| `concesiones-pendientes-ver` | Botón «Ver cuáles» |
| `concesiones-pendientes-lista` | Región desplegada |
| `concesiones-pendientes-item-{tenantId}` | Cada `li` |

## Permiso/slug

- Sin `PageSlug` nuevo. Las dos piezas viven en pantallas ya registradas (Clientes).
- Datos: ambos `GET` con `authMiddleware` + `exigirFuncion('clients.clientes.ver')`. Roles: los que ya entran a Clientes (`admin`, `financiera`, etc., según `USER_ROLES`); el rol `operaciones` no existe.
- Invitación en el aviso: solo si `hasFuncion('clients.clientes.crear')`.
- PII: tipo y NIT de compañía no son PII; el DTO no trae contacto ni dirección; NIT omitido en persona natural. Sin NIT ni nombres en URL, query ni consola.
- Endpoints: ya definidos en el diseño §5 (`GET /api/flito/jerarquia/companias/:id`, `GET /api/flito/jerarquia/pendientes`). **Requerimientos nuevos de datos: ninguno.** (Dos pedidos menores de contrato, ya contemplados: que `padrePendiente.nombre`/`nit` puedan ser null, y que `etiqueta` y `tipoFlit2` lleguen listos para pintar.)

## Oficio (respuestas)

| Pregunta | Respuesta |
|---|---|
| ¿Qué vino a hacer? | Consultar la concesión de un cliente (ficha); enterarse de qué cliente falta crear (lista). |
| ¿Qué se ve primero? | Una frase de relación (ficha) / una frase con conteo (lista). El detalle va a lista de hijos o «Ver cuáles»; el tenant id, los historiales y los datos del titular se callan. |
| ¿Una primaria? | Sí, la ya existente en cada pantalla («Guardar cambios», «Nuevo cliente»). Lo nuevo es solo secundario. |
| ¿Vacío y error con siguiente paso? | Error: «Reintentar» y «puede seguir editando»; vacío: «no pertenece a una concesión» (estado normal, no falta). Aviso: dice qué crear. |
| ¿Efectos o patrón nuevo? | Ninguno: `kit-alerta`, `Girador`, `claseBoton`, `<dl>`/`<ul>`, tokens existentes. |
| ¿Móvil? | Escrito arriba. |
| ¿Feedback de controles? | Escrito arriba. |
| ¿Notificación? | Sin toasts; aviso persistente y degradación silenciosa. |

## Notas para QA (≤10)

1. Abrir un cliente **independiente**: aparece solo «Este cliente no pertenece a una concesión.» (`concesion-vacio`) y «Servicios» sigue igual debajo.
2. Hijo vinculado: etiqueta «Padre / Hijo» tal cual la entrega el API; dos hijos con el mismo nombre muestran ` (NIT …)`; tipo crudo, «—» si es null.
3. Cabeza: conteo visible sin scroll; con muchos hijos (≥ 12) la región hace scroll y se alcanza con Tab (foco visible); nombres largos se parten sin scroll horizontal a 375 px.
4. Cabeza sin hijos vinculados y con pendientes: «Ningún hijo está vinculado todavía…» + línea de pendientes, sin región vacía.
5. Hijo con padre pendiente: `kit-alerta` con nombre y NIT del padre; sin NIT en persona natural.
6. Error del bloque (forzar 500/404): «No pudimos cargar…» + «Reintentar»; **no** envía el formulario ni cierra el modal; «Guardar cambios» sigue funcionando; reintento exitoso muestra el estado correcto.
7. Aviso en Clientes: con 0 pendientes y 0 anomalías no existe en el DOM; con carga fallida no existe y no hay toast ni error visible; con pendientes muestra el conteo correcto (singular/plural).
8. «Ver cuáles» alterna `aria-expanded` y la lista (nombre · NIT · motivo en español, sin códigos); anomalías bajo su subtítulo.
9. La frase «Cree el cliente con el mismo NIT…» (`concesiones-pendientes-invitacion`) aparece solo con `clients.clientes.crear`; con solo `clients.clientes.ver` no aparece.
10. Revisar los dos temas y 1366 / 375 px; sin HEX ni `bg-white`; persona natural no muestra NIT en ningún punto.

## Decisiones y descartes

- **Bloque dentro de la pestaña existente**, no pestaña nueva (ADR-0054 #9): no es un flujo, es un dato del cliente que debe verse sin un clic más.
- **Estados compactos**, no `EstadoVista` a tamaño completo (`Cargador` 132 px y `Vacio` 72 px serían desproporcionados en un bloque de modal).
- **«Tipo de concesión»** como rótulo (en lugar de «Tipo» a secas) para que no se lea como el tipo del hijo; el valor sigue siendo el código crudo del padre. Es solo el rótulo; no se traduce ni mapea el valor.
- **«Reintentar» secundario**, no `GradientButton` primario: el modal ya tiene «Guardar cambios» y dos primarias en un formulario es fallo de oficio.
- **Invitación a crear = texto, no botón**: «Nuevo cliente» ya existe; un segundo botón duplicaría la primaria de la pantalla.
- **Lista de pendientes fuera del `kit-alerta`**, en una región propia debajo: el `kit-alerta` es una fila de icono + texto + acción y no está pensado para alojar una lista con scroll; evita tocar el kit.
- **Aviso sin esqueleto de carga**: un hueco que aparece y desaparece movería la tabla; como es un enriquecimiento, solo aparece cuando hay algo que decir.
- **Posición del aviso:** en el mismo contenedor que el de logística, **debajo** de él (el existente es accionable sobre la propia lista; el nuevo es informativo). Si ese contenedor solo se pinta con la lista llena, el aviso hereda ese comportamiento: con la lista vacía ya aparece «Cree el primero con “Nuevo cliente”», que es el siguiente paso útil. Si en la maqueta dos avisos juntos saturan la parte alta de la lista, se pregunta al PO (opción: un solo aviso con dos líneas); no se resuelve aquí.
- **No se muestra el tipo en el aviso de pendientes**: responde a «qué cliente falta crear», no a auditar FLIT 2.
- **No se añaden**: enlaces a la ficha del otro cliente, filtros por concesión, columna «Concesión» en la tabla, consolidados, ilustración, animaciones. Fuera de alcance (ADR-0054, alternativa D como decisión futura).

## Brief de mockup

**Archivo:** `docs/ux/mockups/flito-clientes-concesion-14821.html` (autocontenido, clases Tailwind y patrones reales de `components/flit/`; sin JS de negocio ni red). Capturas con Playwright MCP en `docs/ux/mockups/flito-clientes-concesion-14821-<estado>-<ancho>.png`, a **1366×768** y **375×812**, en **claro y oscuro** para las vistas marcadas ★.

**Datos ficticios (obligatorio; se commitean):** compañías «Transportes Andina S.A.S.» (cabeza, CONCESIONARIO), hijos «Andina Norte S.A.S.», «Andina Sur S.A.S.», «Andina Centro S.A.S.»; NIT claramente ficticios `900.000.001-1` … `900.000.012-2`; tipos `CONCESIONARIO`, `FLIT` y uno sin tipo («—»); la maqueta ya generada puede mostrar un tipo de Marca Blanca en un hijo, que tras la enmienda del 2026-12-02 no se pinta (solo texto corregido; maqueta sin regenerar). Sin cédulas, placas ni teléfonos reales; el `dl` de datos del modal con valores genéricos («Ciudad: Bogotá», «Teléfono: 300 000 0000», «Email: contacto@ejemplo.test»).

**Vistas del modal «Editar · {nombre}», pestaña «Datos y servicios»** (mostrar la sección completa entre el `dl` de datos y «Servicios», con «Servicios» visible debajo para ver el ritmo):
1. Cargando (`concesion-cargando`).
2. Error con «Reintentar» (`concesion-error`) ★.
3. Vacío: cliente independiente (`concesion-vacio`).
4. Lleno 4a: hijo vinculado ★.
5. Lleno 4b: cabeza con 3 hijos + línea de pendientes (1 hijo informado).
6. Lleno 4b con **12 hijos** (región con scroll y foco visible en la región) y una fila con **nombre muy largo** (≥ 80 caracteres) + una fila con tipo «—» y otra **sin NIT** (persona natural).
7. Lleno 4b: cabeza con **0 hijos vinculados** y 2 pendientes («Ningún hijo está vinculado todavía…»).
8. Lleno 4c: hijo con padre pendiente (`kit-alerta`).

**Vistas de la pestaña Clientes** (tabla corta con 4 filas ficticias, botón «Nuevo cliente» como única primaria; avisos sobre la tabla):
9. Aviso existente de «sin proveedor de logística» + aviso nuevo debajo, colapsado, **con** invitación a crear, 3 pendientes + 1 inconsistencia ★.
10. Mismo aviso desplegado (`aria-expanded="true"`) con la lista: 3 pendientes (motivos «Hijo sin cliente en FLITO» / «Padre sin cliente en FLITO») y el subtítulo «Con inconsistencias en FLIT 2» con 1 fila.
11. Aviso **sin** invitación (usuario solo con `ver`), singular (1 pendiente).
12. Caso «cargando», «error» y «sin pendientes» del aviso: una sola captura que muestre la lista **sin aviso** (los tres estados se ven igual: ausencia), con una nota en el HTML que lo diga.

**Móvil 375×812:** vistas 2, 4, 6 (nombre largo sin desborde horizontal), 8, 9 y 10. Confirmar: `dl` en una columna, «Reintentar»/«Ver cuáles» bajo el texto, sin scroll horizontal de página.

**Componentes del kit a usar por nombre:** `FlitModal` (wide) con `FlitPillGroup`/`FlitPillButton` para las pestañas; `kit-alerta` (`data-tono="warn"`, `data-kit="alerta"`, icono `/kit/aviso-alerta.svg`); `Girador`; `claseBoton('secondary')`; `GradientButton` solo para «Guardar cambios»/«Nuevo cliente» ya existentes; `flit-focus`; tokens `--color-text-*`, `--color-border`, `--kit-hover`. Nunca HEX sueltos.

**Qué NO mostrar:** tenant ids, motivos en código (`hijo_sin_cliente`, etc.), historial de cambios, teléfono/correo/dirección de los hijos, botones de edición, enlaces a otras fichas, pestaña nueva, columna «Concesión» en la tabla.

**Aprobación:** sin «ok» humano a la maqueta no se lanza `frontend-agent`.
