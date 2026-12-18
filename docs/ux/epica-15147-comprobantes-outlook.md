# UX FULL — Épica #15147 · Comprobantes desde Outlook

> **Modo:** FULL. Solo artefactos UX sobre la Épica. **No** Features / User Stories / Bugs.
>
> **Público:** operador interno (Operaciones / `admin` / quien tenga el PageSlug). **Tono: tutea**, como Finanzas — Comprobantes.
>
> **Manda el diseño técnico:** [`docs/diseno/epica-15147-ingesta-outlook-comprobantes.md`](../diseno/epica-15147-ingesta-outlook-comprobantes.md) § UX superficies · ADR-0066.
>
> **Oficio:** [`docs/ux/_principios-flito.md`](_principios-flito.md). Kit: `apps/web/src/components/flit/` + `shell/`. Cero CSS propio, cero HEX, cero componente de kit nuevo.
>
> **Maqueta:** [`docs/ux/mockups/epica-15147-outlook-maqueta.html`](mockups/epica-15147-outlook-maqueta.html) · galería [`epica-15147-outlook-galeria.html`](mockups/epica-15147-outlook-galeria.html) · ref [`epica-15147-outlook-maqueta.tsx.txt`](mockups/epica-15147-outlook-maqueta.tsx.txt).
>
> **Enmienda 2026-12-17 (ADR-0066 D10):** Client ID, Tenant ID y el encendido de la ingesta ya no están en env: se editan en esta misma página, en el bloque admin «Configuración global de la ingesta» (§2.10), con el permiso `accion.comprobantes_outlook.configurar` (hoy solo `admin`). La maqueta HTML original **no** incluye ese bloque; la fuente es §2.10 y la implementación.
>
> **Alineación visual (2026-12-17):** maqueta recalibrada al kit vivo — contenedor `max-w-[1600px]`, `PageHeaderCard` + miga `.miga__actual`, `StatusChip` con punta (`kit-etiqueta`), `FlitEmpty` / `Fichas`, toast `kit-aviso` arriba, modal `kit-modal`, cola con pills + `kit-tabla-flit` (calco de Comprobantes / Config envíos).

---

## 0. Oficio (antes de dibujar)

| Pregunta | Página Outlook | Delta cola Comprobantes |
|---|---|---|
| ¿Qué vino a hacer? | Conectar / mantener / pausar-reconectar el buzón, y fijar **quién puede mandar PDF** y **cada cuánto** se consulta. Día a día **no** vuelve aquí: los PDF llegan solos a la cola. | Distinguir de un vistazo si el comprobante entró por correo o a mano, y filtrar por origen. |
| ¿Qué se ve primero? | El **estado de la conexión** (chip) + la acción primaria de ese estado. | Chip/columna **Origen** en la fila; filtro Origen en la barra. |
| Primaria | **Una** por estado (§2.2). Nunca Conectar + Guardar a la vez. | Sin primaria nueva: la cola sigue con **Cargar comprobantes**. |
| ¿Qué se calla? | Tokens, `graph_message_id`, stack Graph, `last_error_code` crudo, variables de entorno (`OUTLOOK_*`). El encendido de la ingesta y los IDs de la app **solo** aparecen en el bloque admin (§2.10). Remitente/asunto de la cola: en detalle o celda secundaria, no en URL. | No rediseñar la cola: solo origen + filtro + proyección mínima. |
| Vacío / error con siguiente paso | Sí (§2.4). | Vacío filtrado «correo» con copy propio (§3.3). |
| Efectos vistosos | No. Hover sutil + `flit-focus`. | No. |

**Flujo acordado (David, 2026-12-17):**

1. Entra a Comprobantes → **Desde Outlook**.
2. Primera vez: **Conectar Outlook** → redirect Microsoft → vuelve **Activa**.
3. Configura remitentes (email o `@dominio`) + frecuencia (mín. 5, default 15).
4. Día a día: PDF a la cola con origen correo; solo vuelve para config / desconectar / reconectar.
5. Auth vencida: **Pausada** + aviso persistente + **Reconectar**.
6. Desconectar elimina tokens; **no** mueve correos en Outlook.

---

## 1. Rutas, PageSlug, menú y permisos

| | Valor |
|---|---|
| Ruta SPA | `/flito/comprobantes/outlook` |
| Query post-OAuth | `?conectado=1` (toast una vez; limpiar query) · `?error=oauth` (aviso danger + Reintentar) |
| `PageSlug` | `flito_comprobantes_outlook` → «Finanzas — Comprobantes desde Outlook» |
| Registro | `App.tsx` `lazy()` + `hasPage` / `ProtectedRoute page="flito_comprobantes_outlook"` |
| Menú (`navEntradas.ts`) | sección `financiera`, rótulo **«Desde Outlook»**, keywords: outlook correo comprobantes ingesta buzón |
| Entrada desde cola | En `FlitoComprobantes` header `actions`: si `hasPage('flito_comprobantes_outlook')`, enlace secundario **«Desde Outlook»** (`claseBoton('secondary')` o `Link` pill) **a la izquierda** de «Cargar comprobantes» (la primaria de la cola no cambia) |
| Ícono cabecera | clave `flito-comprobantes` (mismo disco; no inventar glifo) o alias `flito-comprobantes-outlook` → mismo glifo si se prefiere clave distinta en MAPA |
| Miga | `miga={[{ etiqueta: 'Finanzas' }, { etiqueta: 'Comprobantes', to: '/flito/comprobantes' }]}` |

### Capacidades (UI por `hasFuncion`, nunca por rol)

| Capacidad (árbol) | Qué habilita | Sin ella |
|---|---|---|
| `ver` | Cargar estado propio | `ProtectedRoute` corta la ruta |
| `conectar` | Botón Conectar / Reconectar | Ausencia del botón (no muerto) |
| `desconectar` | Desconectar + modal confirma | Sin botón |
| `editar_propia` | Frecuencia + lista remitentes + Guardar | Solo lectura del bloque config |
| `editar_ajena` (admin) | Sección «Otras conexiones» + editar remitentes ajenos | Sección no existe |
| `configurar` (`accion.comprobantes_outlook.configurar`, hoy solo admin) | Bloque «Configuración global de la ingesta» (§2.10) | El bloque no existe |

---

## 2. Página «Comprobantes desde Outlook»

### 2.1 Análogas y qué se copia

| Análoga | Qué se copia |
|---|---|
| **Finanzas — Comprobantes** | Contenedor `mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6`; `PageHeaderCard`; zona avisos `space-y-2.empty:hidden`; toasts `toastOk`/`toastError` (nunca `e.message`); tono tutea |
| **Envío de soportes · Config** (#14712) | Página de **configuración con estado**, no bandeja: lectura con `Fichas` + chip + **Editar configuración**; edición con form + Guardar; `InlineAlert` en pausa |
| **Procesos automáticos** | Aviso persistente + acción en página (`InlineAlert` + botón), no toast para auth vencida |
| **AvisoConAccion** (Mis trámites) | Si el `InlineAlert` con `accion` hermana comprime el texto en móvil: acción **debajo** del texto en `<sm`, a la derecha desde `sm` |

### 2.2 Primaria por estado de pantalla

| Estado UI | Condición de datos | Primaria | Secundarias |
|---|---|---|---|
| **cargando** | `GET /conexion` en vuelo | — | — |
| **error** | Fallo de red / 5xx al cargar | **Reintentar** | Enlace a Comprobantes (ghost) |
| **desconectada** | `null` o `estado=desconectada` | **Conectar Outlook** | — |
| **activa** (limpia) | `activa`, sin dirty | **Editar configuración** (en la card, calco Config envíos) | **Desconectar** (`alerta`); enlace **Ver cola** (`ghost` en header) |
| **activa** (dirty / edición) | Cambió intervalo o remitentes | **Guardar** | Cancelar cambios (`ghost`); Desconectar no compite (queda en el bloque estado) |
| **pausada_auth** | `estado=pausada_auth` | **Reconectar Outlook** | Desconectar; config en solo lectura hasta reconectar (o editable y Guardar sigue si `editar_propia` — ver decisión §8) |

**Decisión UX (cerrada 2026-12-17, David «Está ok»):** con `pausada_auth` la config (remitentes/frecuencia) **sigue editable** y Guardar funciona; la primaria del aviso es **Reconectar**. Si hay dirty, Guardar vive en el bloque config y Reconectar sigue en el aviso — no dos primarias en el mismo encabezado de página.

### 2.3 Árbol de componentes

```
div.mx-auto.flex.max-w-[1600px].flex-col.gap-5.lg:gap-6
  PageHeaderCard
    title="Comprobantes desde Outlook"
    icono="flito-comprobantes"
    miga=[Finanzas, Comprobantes→/flito/comprobantes]
    subtitle="Conecta tu buzón para que los PDF de remitentes permitidos entren solos a la cola. No movemos correos en Outlook."
    actions=  // solo si activa limpia o desconectada sin primaria en header
      ? Link ghost «Ver cola» : null
      // primaria de estado va en el bloque Conexión, no duplicada en header
  div.space-y-2.empty:hidden
    [pausada_auth] InlineAlert tono="warn" titulo=… accion={Reconectar}
    [?conectado=1] toastOk «Outlook conectado. Configura remitentes y frecuencia.» (una vez)
    [?error=oauth] InlineAlert danger + Reintentar conectar
  section aria-labelledby="titulo-conexion"
    h2#titulo-conexion.sr-only «Conexión»
    FlitCard / grupo kit
      cabecera: StatusChip + mailbox_upn (si hay) + botones estado
      [desconectada] FlitEmpty + Conectar
      [activa|pausada] bloques Frecuencia + Remitentes
  [admin + editar_ajena] section «Otras conexiones»
    FlitTable o lista: mailbox · dueño · estado · Editar remitentes
  [configurar] section «Configuración global de la ingesta» (§2.10)
  FlitModal «Desconectar Outlook» (§2.6)
```

### 2.4 Copy de estados (español, tutea)

| Estado | Título / cuerpo | CTA |
|---|---|---|
| Cargando | Esqueleto: cabecera + 2 bloques (`PageContentSkeleton` o `div[data-kit=esqueleto]` h-12 ×3) | — |
| Error carga | **No se pudo cargar el estado de Outlook.** Comprueba la conexión e inténtalo de nuevo. | Reintentar |
| Desconectada (vacío) | **Aún no hay un buzón conectado.** Conecta tu Outlook para que FLITO lea los PDF de los remitentes que autorices. Solo lectura: no movemos ni borramos correos. | Conectar Outlook |
| Activa | Chip **Activa** · buzón `ana.demo@example.com` · «Última consulta: hace 12 min» (si `last_poll_at`) · ayuda «Histórico al conectar: últimos 7 días; luego solo nuevos.» | Guardar si dirty |
| Pausada | Chip **Pausada** · aviso: **Outlook dejó de autorizar a FLITO.** Vuelve a conectar para retomar la lectura. Mientras tanto no entran PDF nuevos por correo. | Reconectar Outlook |
| Guardado OK | Toast: «Configuración guardada.» | — |
| Error guardar | Toast o InlineAlert: «No se pudo guardar. Revisa los remitentes e inténtalo de nuevo.» | — |
| Desconectar OK | Toast: «Outlook desconectado. Ya no leemos tu bandeja.» | — |
| OAuth cancelado / error | **No se completó la conexión con Microsoft.** Puedes intentarlo de nuevo. | Conectar Outlook |
| Sin permiso Entra / 503 / entorno incompleto (`entorno.conectable = false`) | **Outlook no está disponible en este ambiente.** Avisa a quien administra FLITO. | — (sin Conectar) |

### 2.5 Remitentes y frecuencia

**Frecuencia**

- `<label for="intervalo">Cada cuántos minutos consultar</label>`
- `<input type="number" id="intervalo" min={5} max={1440} step={1} className={flitInp} />`
- Ayuda: «Mínimo 5 minutos. Por defecto 15.»
- `aria-invalid` + texto error si &lt; 5 o vacío al blur/guardar: «Indica al menos 5 minutos.»

**Remitentes**

- Lista de chips/píldoras (patrón lista-fila o chips removibles del kit: botón ✕ con `aria-label="Quitar remitente X"`).
- Campo agregar: `<label for="patron">Agregar remitente o dominio</label>` + input + botón secundario **Agregar**.
- Placeholder: `ops@aseguradora.example` o `@aseguradora.example`
- Validación cliente (espejo Zod): email **o** `@` + dominio DNS-like.
- Error en línea: «Usa un correo (ana@ejemplo.com) o un dominio (@ejemplo.com).»
- Vacío de lista (activa sin remitentes): **InlineAlert info** — «Sin remitentes no entra ningún PDF. Agrega al menos un correo o un dominio.» No bloquea Guardar de la frecuencia; sí conviene no fingir que ya llega correo.
- Duplicado (case-insensitive): «Ese remitente ya está en la lista.»

**Qué no se muestra**

- Variables de entorno (`OUTLOOK_*`), tickets Graph, watermark técnico. Al usuario sin `configurar` tampoco se le muestra el interruptor de ingesta ni los IDs de la app.

### 2.6 Desconectar (modal)

`FlitModal title="Desconectar Outlook"`:

```
¿Desconectar ana.demo@example.com?

FLITO dejará de leer tu bandeja y borrará la autorización.
Los comprobantes que ya están en la cola no se eliminan.
Los correos en Outlook no se mueven ni se borran.

                    [ Cancelar ]  [ Desconectar ]
```

- Primaria del modal: **Desconectar** (`variant="alerta"`).
- Cancelar: `secondary` / foco inicial en Cancelar (acción destructiva).

### 2.7 Wireframes ASCII

#### A · Desconectada (primera visita)

```
┌ PageHeaderCard ────────────────────────────────────────────────────────────────┐
│ (ícono)  Inicio › Finanzas › Comprobantes › Comprobantes desde Outlook          │
│          Comprobantes desde Outlook                                             │
│          Conecta tu buzón para que los PDF de remitentes permitidos entren      │
│          solos a la cola. No movemos correos en Outlook.                        │
└─────────────────────────────────────────────────────────────────────────────────┘

┌ FlitCard · Conexión ────────────────────────────────────────────────────────────┐
│  StatusChip draft «Sin conectar»                                                │
│                                                                                 │
│  Aún no hay un buzón conectado.                                                 │
│  Conecta tu Outlook para que FLITO lea los PDF de los remitentes que autorices. │
│  Solo lectura: no movemos ni borramos correos.                                  │
│                                                                                 │
│                         [ Conectar Outlook ]   ← única primaria                 │
└─────────────────────────────────────────────────────────────────────────────────┘
```

#### B · Activa (día a día / config)

```
┌ PageHeaderCard … ──────────────────────────────── [ Ver cola de comprobantes ] ─┐
└─────────────────────────────────────────────────────────────────────────────────┘

┌ FlitCard · Conexión ────────────────────────────────────────────────────────────┐
│  StatusChip success «Activa»   ana.demo@example.com                              │
│  Última consulta: hace 12 min · Histórico al conectar: últimos 7 días.          │
│                                                    [ Desconectar ]              │
├─────────────────────────────────────────────────────────────────────────────────┤
│  Cada cuántos minutos consultar                                                 │
│  [ 15 ]  Mínimo 5 minutos. Por defecto 15.                                      │
│                                                                                 │
│  Remitentes permitidos                                                          │
│  ( ops@demo.example ✕ )  ( @aseguradora.example ✕ )                             │
│  [ agregar________________ ] [ Agregar ]                                        │
│                                                                                 │
│                         [ Cancelar cambios ]  [ Guardar ]  ← Guardar si dirty   │
└─────────────────────────────────────────────────────────────────────────────────┘
```

#### C · Pausada (auth vencida)

```
┌ InlineAlert warn ───────────────────────────────────────────────────────────────┐
│ ⚠ Outlook dejó de autorizar a FLITO.                                            │
│   Vuelve a conectar para retomar la lectura. No entran PDF nuevos por correo.   │
│                                                     [ Reconectar Outlook ]      │
└─────────────────────────────────────────────────────────────────────────────────┘

┌ FlitCard · Conexión ────────────────────────────────────────────────────────────┐
│  StatusChip warning «Pausada»   ana.demo@example.com                             │
│  … frecuencia y remitentes (editables) …                     [ Desconectar ]    │
└─────────────────────────────────────────────────────────────────────────────────┘
```

#### D · Cargando / Error

```
Cargando: esqueleto cabecera + 3 barras h-12 en la card.

Error:
┌ InlineAlert danger ─────────────────────────────────────────────────────────────┐
│ No se pudo cargar el estado de Outlook.                      [ Reintentar ]     │
└─────────────────────────────────────────────────────────────────────────────────┘
```

#### E · Admin · Otras conexiones (solo `editar_ajena`)

```
┌ Otras conexiones ───────────────────────────────────────────────────────────────┐
│ Buzón                    │ Dueño            │ Estado   │                        │
│ ops.demo@example.com     │ Ana Pérez        │ Activa   │ [ Editar remitentes ]  │
│ finanzas@demo.example    │ Luis Gómez       │ Pausada  │ [ Editar remitentes ]  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Modal/drawer admin: misma lista de chips + Agregar + Guardar; **sin** tokens; **sin** Desconectar ajeno en v1 (fuera salvo «sí»).

### 2.8 Responsive (&lt; lg)

- Header: acciones a ancho completo bajo el título (patrón `page-header`).
- Card: una columna; chip + buzón apilan; Desconectar full-width en móvil.
- Chips de remitentes: `flex-wrap`.
- Aviso pausada: botón Reconectar debajo del texto en &lt;`sm` (patrón AvisoConAccion).
- Admin tabla: `FlitTable` tarjetas-auto del kit.

### 2.9 Accesibilidad

- Todo input con `<label>` asociado (`htmlFor` / `id`).
- Primarias y secundarias con texto visible (no solo ícono).
- Chip de estado: texto «Activa» / «Pausada» / «Sin conectar» — el color no es la única señal.
- Foco visible `flit-focus` / anillo del kit; orden: avisos → bloque conexión (chip → acciones → frecuencia → remitentes → Guardar) → admin.
- Modal desconectar: `Esc` cierra; foco atrapado; al cerrar foco vuelve a Desconectar.
- Contraste ≥ 4.5:1; chips con tokens; sin `text-red-600` crudo.
- Live region: toast y `aria-live` en guardado; aviso pausada `role="alert"`.

### 2.10 Bloque admin · Configuración global de la ingesta (enmienda 2026-12-17)

Solo con `hasFuncion('configurar')` (hoy admin). Va **al final de la página**, después de «Otras conexiones». Es configuración **global por ambiente**, no de la conexión del usuario; no compite con la primaria del estado de su buzón.

Contenido:

- **Client ID** y **Tenant ID** de la app de Entra (no son secretos; el secret, la llave de cifrado y el redirect siguen en el servidor y no se muestran ni se editan aquí).
- **Ingesta automática** encendida / apagada (kill-switch). Efecto en ≤ 1 tick del cron (≈60 s).
- Estado del entorno (`entorno` de `GET /conexion`): si falta algo del lado servidor (secret, llave de cifrado, redirect) se dice sin nombrar valores: «Falta configuración en el servidor. Avisa a quien administra FLITO.»
- Primaria del bloque: **Guardar** (una sola, solo si hay cambios).

Copy:

| Situación | Texto |
|---|---|
| Primera vez (BD vacía, ingesta apagada) | InlineAlert info: **Falta registrar la aplicación de Outlook.** Explica dónde están el ID de aplicación y el ID de directorio (tenant) en Entra («Registros de aplicaciones» → «Información general»). |
| Cambió Client ID o Tenant ID con conexiones activas | Modal «Cambiar la aplicación de Outlook» antes de guardar: «Cambiar la aplicación de Entra o el tenant invalida las autorizaciones guardadas. Las N conexiones actuales quedarán en pausa y cada persona deberá volver a conectar su buzón. ¿Continuar?» (Cancelar / Continuar). |
| Guardado OK | Toast: «Configuración guardada. El cambio aplica en el siguiente ciclo (≈1 min), sin reiniciar nada.» |
| Error guardar | Toast: «No se pudo guardar la configuración. Inténtalo de nuevo.» (con reintento); 400 → «Revisa el ID de aplicación y el tenant: alguno no es válido.»; 403 → «No tienes permiso para cambiar esta configuración.» (nunca el error crudo del API) |

Accesibilidad y estados: `<label>` por campo, interruptor con texto «Ingesta automática: encendida/apagada», 4 estados (cargando, error con reintento, vacío = primera vez, lleno).

---

## 3. Delta mínimo · Cola de Comprobantes

**No** rediseñar la cola. Solo:

### 3.1 Columna / badge Origen

| Valor API | UI |
|---|---|
| `correo` | `StatusChip tone="active"` **Correo** (o texto «Correo» + punto info) |
| `manual` o `null` (histórico) | `StatusChip tone="neutral"` **Manual** — o solo texto «Manual» sin chip si se prefiere menos ruido; **recomendación:** chip solo para **Correo**; Manual = texto secundario / sin chip |

**Ubicación:** nueva columna **Origen** tras Concepto (o antes de Asociación). En tarjeta móvil (&lt;1024): etiqueta Origen en el bloque meta.

**Remitente / asunto:** no columnas nuevas obligatorias en el listado (densidad). En fila: si origen correo, segunda línea `text-xs` truncada: `de ops@demo.example` (PII proyectada → backend ya hace `logPiiAccess`). Detalle del comprobante: bloque «Correo» con remitente + asunto completos.

### 3.2 Filtro

En la barra de filtros de `FlitoComprobantes`:

```html
<label>
  <span class="sr-only">Origen de carga</span>
  <select>Todos los orígenes | Correo | Manual</select>
</label>
```

Body `POST …/buscar`: `origenCarga?: 'manual'|'correo'`.

### 3.3 Copy vacío filtrado

- Filtro Correo sin filas: «No hay comprobantes llegados por correo con estos filtros.»
- Aviso compacto opcional al entrar a Comprobantes si la **propia** conexión está `pausada_auth`: `InlineAlert warn` «Tu Outlook está pausado.» + enlace **Reconectar** → `/flito/comprobantes/outlook`. Un solo aviso; no toast.

### 3.4 Wireframe delta (fila)

```
│ … │ Concepto │ Origen     │ Asociación │ …
│ … │ SOAT     │ ◆ Correo   │ Pendiente  │ …
│    │          │ de ops@…   │            │
│ … │ Impuesto │ Manual     │ Aplicado   │ …
```

---

## 4. Navegación y OAuth (UX)

1. Clic **Conectar Outlook** / **Reconectar** → `POST /oauth/iniciar` → `window.location = url` (navegación completa; no popup).
2. Usuario en Microsoft → callback API → 302 SPA `…/outlook?conectado=1`.
3. Página lee query → toast → `replace` sin query → `GET /conexion` → Activa.
4. Si callback falla → `?error=oauth` → InlineAlert + Conectar de nuevo.
5. Mientras espera redirect: botón `ocupado` / deshabilitado «Redirigiendo a Microsoft…».

---

## 5. Notificaciones

| Hecho | Patrón |
|---|---|
| Conectó / guardó / desconectó | Toast cerrable, una frase |
| Auth pausada | **Aviso en página** (persistente mientras `pausada_auth`) |
| Error de campo | En línea |
| Error de carga de página | InlineAlert + Reintentar |

---

## 6. Tokens y componentes (inventario para jiwoon)

| Pieza | Kit |
|---|---|
| Cabecera | `PageHeaderCard` |
| Avisos | `InlineAlert` (+ layout acción móvil tipo AvisoConAccion si hace falta) |
| Chip estado | `StatusChip` (`success` Activa · `warning` Pausada · `draft`/`neutral` Sin conectar) |
| Card | `FlitCard` |
| Inputs | `flitInp` + `<label>` |
| Botones | `GradientButton` / `claseBoton` |
| Vacío | `FlitEmpty` |
| Tabla admin | `FlitTable` / `FlitTh` / `FlitTr` |
| Modal | `FlitModal` |
| Esqueleto | `PageContentSkeleton` o barras `kit-esqueleto` |
| Toast | `ToastFlito` (`toastOk` / `toastError`) |
| API | solo `src/lib/api.ts` (helpers Outlook) |

---

## 7. Decisiones y descartes

| Decisión | Elegida | Descartada |
|---|---|---|
| OAuth UX | Redirect full-page (alineado ADR D6) | Popup |
| Primaria desconectada | Conectar en la card, no en header | Dos primarias |
| Día a día activa | Lectura con Fichas + Editar configuración; dirty → Guardar | «Consultar ahora» (fuera de alcance v1) |
| Auth vencida | Banner + Reconectar | Email / campanita tipificada v1 |
| Cola origen | Chip Correo + filtro; Manual sin chip | Rediseño de cola / columnas remitente+asunto fijas |
| Admin | Solo remitentes ajenos | Desconectar ajeno / ver tokens |
| Config de la app y kill-switch | Bloque admin en la misma página (§2.10), en BD (ADR-0066 D10) | Variables de entorno; pantalla aparte |
| Menú | «Desde Outlook» bajo financiera | Sub-ruta oculta sin entrada de menú |

---

## 8. «ok» humano — cerrado 2026-12-17

David: «Está ok» (maqueta alineada al kit + propuestas §8).

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | Jerarquía y primarias por estado | **OK** (desconectada→Conectar; activa limpia→Editar configuración; dirty→Guardar; pausada→Reconectar; error→Reintentar) |
| 2 | `pausada_auth` + config | **Editable** (Guardar sigue; primaria del aviso = Reconectar) |
| 3 | Entrada de navegación | **Ambos:** menú «Desde Outlook» + enlace en cabecera de Comprobantes |
| 4 | Chip origen en cola | **Solo Correo** (Manual = texto, sin chip) |
| 5 | Admin «Otras conexiones» | **Misma página** (sección al final; no ruta aparte) |

**HARD-STOP:** Features / HUs / Bugs solo con pedido explícito (este entregable UX no los abre).

---

## 9. Capturas Playwright (2026-12-17)

Entorno headed vía Playwright MCP + `python3 -m http.server` sobre `docs/ux/mockups/`. **No** SIN-ENTORNO.

| Archivo | Vista |
|---|---|
| `epica-15147-outlook-desconectada-1366-claro.png` | Desconectada · primaria Conectar |
| `epica-15147-outlook-desconectada-375-claro.png` | Idem móvil |
| `epica-15147-outlook-activa-1366-claro.png` | Activa limpia |
| `epica-15147-outlook-activa-dirty-1366-claro.png` | Activa + Guardar |
| `epica-15147-outlook-pausada-1366-claro.png` | Pausada + Reconectar |
| `epica-15147-outlook-pausada-375-claro.png` | Idem móvil |
| `epica-15147-outlook-cola-delta-1366-claro.png` | Delta cola + aviso |

Galería: [`mockups/epica-15147-outlook-galeria.html`](mockups/epica-15147-outlook-galeria.html).

---

## 10. HANDOFF

```
HANDOFF
  Agente: adiris
  Modo: full
  Resultado: OK (§8 cerrado 2026-12-17 — David «Está ok»)
  Épica: #15147
  Features/HUs: NO se abren hasta pedido explícito
  Spec: docs/ux/epica-15147-comprobantes-outlook.md
  Maqueta: docs/ux/mockups/epica-15147-outlook-maqueta.html (kit vivo)
  Galería: docs/ux/mockups/epica-15147-outlook-galeria.html
  Ref TSX: docs/ux/mockups/epica-15147-outlook-maqueta.tsx.txt
  Capturas: 7 PNG bajo docs/ux/mockups/epica-15147-outlook-*.png
  PageSlug: flito_comprobantes_outlook
  Ruta: /flito/comprobantes/outlook
  Primaria por estado:
    desconectada → Conectar Outlook
    activa limpia → Editar configuración
    activa dirty → Guardar
    pausada_auth → Reconectar Outlook (config editable)
    error → Reintentar
  Delta cola: chip Origen Correo + filtro; menú + enlace header; admin misma página
  Siguiente: «sí» ADR-0066 · Entra (David) · Features/HUs solo a pedido
  ADO Discussion UX: opcional (hilo pide «sí» para escribir)
  Commits: no
```
