# Bug #15200 · Selector de organismos y «Eliminar programación» (UX slim)

Pantalla `/flito/envios/config` (módulo FLITO `flito-envio-soportes`). Delta sobre
`apps/web/src/pages/envios/EditorConfigEnvios.tsx`, `LecturaConfigEnvios.tsx` y `pages/FlitoEnviosConfig.tsx`.
Maqueta descartable: `docs/ux/bug-15200-organismos-eliminar-programacion.html`
(capturas `bug-15200-maqueta-escritorio.png`, `bug-15200-maqueta-movil-selector.png`).
Tono de la pantalla: **tú** (se conserva).

## Qué vino a hacer el usuario

1. **Editor:** armar la lista de organismos de tránsito que reciben los soportes de esa programación, sabiendo
   cuáles reciben de verdad (tienen correo) y cuáles se omitirán.
   *Qué se ve primero:* lo que ya está elegido y cuántos son; después, el buscador.
2. **Lectura:** dar de baja una programación que ya no se usa, entendiendo que su cola se cancela.
   *Qué se ve primero:* la tarjeta igual que hoy; «Eliminar» no compite con «Editar programación».

## 1. Selector «Organismos incluidos»

### Wireframe (escritorio; en móvil es la misma columna)

```
┌ fieldset ─────────────────────────────────────────────────────────────────────┐
│ Organismos incluidos  (legend)                              [ Quitar todos ]   │ ← solo con ≥2 elegidos
│ 3 de 48 elegidos · 1 sin correo (se omitirá al enviar)        (aria-live)       │
│ (Tránsito de Envigado ✕) (Secretaría de Movilidad de Medellín · sin correo ✕)  │ ← chips, envuelven
│ (Tránsito de Itagüí ✕)                                                          │
│                                                                                │
│ Buscar organismo                                                               │
│ [🔍 Nombre, alias o código (p. ej. 05266)                                   ]  │
│ 14 de 48 organismos coinciden                                 (aria-live)       │
│ ┌ lista con scroll (max-h ≈ 6 filas) ─────────────────────────────────────┐    │
│ │ ☐ Tránsito de Barranquilla                                               │    │
│ │   08001 (● Sin correo · se omite al enviar)                              │    │
│ │ ☐ Tránsito de Bello                                                      │    │
│ │   05088 · soportes.bello@…                                               │    │
│ │ ☑ Tránsito de Envigado                                                   │    │
│ │   05266 · soportes.envigado@…                                            │    │
│ └──────────────────────────────────────────────────────────────────────────┘    │
│ Se fijan al guardar. Un organismo sin correo se omite en el envío automático;  │
│ en el envío manual puedes escribir el Para a mano.                             │
│ [error de campo si aplica]                                                     │
└────────────────────────────────────────────────────────────────────────────────┘
```

### Comportamiento

- Contenedor: `<fieldset>` con `<legend>` «Organismos incluidos» (hoy es un `<p>` y un `div` con
  `aria-describedby`, que no agrupa nada). `aria-describedby` del fieldset = id del conteo + `ayuda-org`
  + `error-organismos` si hay error.
- **Conteo** (`aria-live="polite"`): `«{n} de {total} elegidos»` en negrita + si hay sin correo
  `« · {k} sin correo (se omitirá|se omitirán al enviar)»`. Con 0: «Ninguno elegido todavía.».
  `total` = largo del catálogo cargado.
- **Chips de elegidos** (`<ul aria-label="Organismos elegidos">`), en el orden en que se eligieron.
  Texto = `alias || nombre`, truncado con ellipsis (`max-w-full`). Botón ✕ propio por chip,
  `aria-label="Quitar {nombre}"` (+ « (sin correo)» si aplica). Sin correo: fondo/borde de tono `warn`
  y sufijo «· sin correo» en `--kit-naranja-texto`. Código guardado que ya no está en el catálogo:
  chip `warn` «Código {codigo} · ya no está en la lista» + nota bajo los chips:
  «Se quitó de Tránsito → Organismos después de guardar esta programación. Quítalo o se guardará igual y no recibirá nada.»
  Al quitar un chip el foco pasa al chip siguiente (o al anterior; si no queda ninguno, al buscador).
- **Quitar todos**: `flitBtnSecondarySm`, solo con ≥ 2 elegidos; sin confirmación (nada se guarda hasta
  «Guardar configuración»); foco al buscador.
- **Buscador**: `<label for>` «Buscar organismo», `type="search"`, placeholder
  «Nombre, alias o código (p. ej. 05266)». Filtra en cliente sin acentos ni mayúsculas (reusar
  `normalizeSearch` de `FlitOrganismoCombobox`) sobre `nombre`, `alias` y `codigo`. Debajo, `aria-live`:
  sin texto «{total} organismos»; con texto «{k} de {total} organismos coinciden».
- **Lista**: `role="group" aria-label="Organismos de tránsito"`, borde del kit, `max-h-[19.5rem]`
  (≈ 6 filas) con scroll. Orden alfabético **estable** (los elegidos no saltan arriba: los chips ya los
  resumen). Cada fila es un `<label>` con casilla nativa, `min-h-[52px]`, hover `bg-[var(--kit-hover)]`,
  separador `--color-border`. Línea 1: `alias || nombre` (`font-medium`). Línea 2 (`text-xs` secundario):
  `codigo · correo` o `codigo` + `StatusChip tone="warning"` «Sin correo · se omite al enviar».
  El correo se muestra completo con `break-all` (son buzones institucionales, no PII de titular).
- **Tope** (`LIMITES_ENVIO_SOPORTES.maxOrganismosPorProgramacion`, hoy 50): al llegar, `InlineAlert tono="warn"`
  `role="status"` encima de la lista: «Llegaste al máximo de 50 organismos. Quita uno para elegir otro.»
  y las casillas **no elegidas** pasan a `disabled` (las elegidas siguen desmarcables). La validación
  de `validar()` se mantiene como red.
- **Error de validación** (sin cambios de copy): «Elige al menos un organismo de tránsito, o marca «No se usa».»
  bajo la ayuda; el buscador lleva `aria-invalid`.

### 4 estados

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de **esta** estructura: barra de 40 px (buscador) + 3 filas `kit-esqueleto`; `role="status" aria-label="Cargando organismos"`. Si es edición, los chips ya se pintan con «Código {codigo}». |
| Error | `InlineAlert tono="danger" role="alert"` «No se pudo cargar la lista de organismos.» + «Lo que ya tenías elegido se conserva. Revisa tu conexión y vuelve a intentarlo.» + `flitBtnSecondary` «Reintentar» (nonce actual). Chips por código siguen visibles y quitables. |
| Vacío (catálogo) | «No hay organismos de tránsito configurados, así que no puedes elegir ninguno.» + «Créalos en **Tránsito → Organismos** y vuelve aquí. Mientras tanto, la fila «Organismos de tránsito» queda en «No se usa».» (enlace del router a la página de organismos; la fila de la matriz sigue deshabilitada como hoy). |
| Búsqueda sin resultados | Dentro del marco de la lista: «Ningún organismo coincide con «{texto}».» + «Prueba con el código DIVIPOLA o una parte del nombre. Si no existe, créalo en Tránsito → Organismos.» + `GradientButton variant="ghost" size="sm"` «Limpiar búsqueda» (vacía y enfoca el buscador). |
| Lleno | Wireframe de arriba. |

### Responsive (<lg)

Misma columna única. Chips envuelven (`flex-wrap`, chip con `max-w-full` + ellipsis); «Quitar todos»
baja bajo los chips a ancho completo en <`sm`. Lista con `max-h-[15rem]`. Nada con `min-w` fijo.

## 2. «Eliminar programación»

### Ubicación (tarjeta `FichaProgramacion`)

```
┌ Derechos a OT (prueba Bug 15200) [En prueba] ─────────────────── [ Pausar ] ┐
│ Vigente desde 18 de dic de 2026, 1:07 p. m. · Operaciones FLIT              │
│ … aviso de estado + Fichas …                                                 │
│ Eliminar programación (ghost)                       [ Editar programación ]  │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Pie de la tarjeta: `div.flex.flex-col-reverse.gap-2.sm:flex-row.sm:items-center.sm:justify-between`
  (mismo patrón que el pie del editor). Izquierda `GradientButton variant="ghost"` «Eliminar programación»
  (`aria-haspopup="dialog"`); derecha la primaria actual. En móvil «Editar» queda arriba a ancho completo.
- Visible con `puedeEditar`, en **los tres estados** (activa, en prueba, pausada).
- Motivo: misma altura que «Editar», separado de la primaria, sin otro botón relleno en la cabecera
  (que ya tiene «Pausar» en tinta). El peso de alerta va en el modal.

### Confirmación (`FlitModal`, calca el modal «Pausar programación» de `FlitoEnviosConfig.tsx`)

- `title="Eliminar programación"`, `icono` de alerta si el kit lo tiene, `cierreBloqueado={eliminando}`,
  `restoreFocusRef` al botón que lo abrió.
- Cuerpo (`{nombre}` = `v.nombre` o el título de respaldo «Programación N»):
  - «Vas a eliminar **«{nombre}»** de {compañía}.»
  - Lista:
    - «Desde ya no sale ningún correo de esta programación, ni automático ni a mano.»
    - «**Los correos que tenga en cola se cancelan** y no se envían.»
    - «Su historial se conserva en «Historial de la configuración».»
    - «Las otras programaciones de {compañía} no se tocan.» (se omite si es la única)
  - Secundario: «No se puede deshacer. Si solo quieres detenerla un tiempo, usa **Pausar**: lo que está en cola se queda esperando.»
  - **Si es la única programación abierta**: `InlineAlert tono="warn"` «Es la única programación de {compañía}.»
    + «Después no saldrá ningún soporte automático para esta compañía hasta que crees otra.»
- Botones (derecha, envuelven): `GradientButton variant="secondary"` «Cancelar» (**foco inicial**) y
  `GradientButton variant="alerta"` «Eliminar programación» → «Eliminando…» durante la petición
  (ambos `disabled`).

### Resultado

| Caso | Qué pasa |
|---|---|
| Éxito | Cierra el modal, `setDatos(r)` + `actualizarEstadoLista(r)` (si queda en 0, la compañía sale del filtro «Configuradas»), foco al título de la compañía (`tituloRef`). `toastOk`: «Programación «{nombre}» de {compañía} eliminada. Se cancelaron {k} correos en cola.» · k=1 «Se canceló 1 correo en cola.» · k=0 «No tenía correos en cola.» · sin dato de k: «Sus correos en cola se cancelaron.» |
| Red / 5xx | El modal **sigue abierto**; `InlineAlert tono="danger" role="alert"` dentro: «No se pudo eliminar la programación.» + «No cambió nada. Revisa tu conexión y vuelve a intentarlo.» (copy de `copyErrorEnvios`, nunca el error crudo). Reintento = el mismo botón. |
| 409 (otro la cambió) | Cierra, recarga el panel, `toastError`: «Alguien cambió esta programación mientras tanto. Ya ves la vigente: revísala antes de eliminarla.» (igual que Pausar). |
| 404 / ya cerrada | Cierra, recarga, `toastOk`: «Esa programación ya no estaba abierta: alguien la eliminó antes.» |
| Historial | La última versión queda con «Hasta» = fecha de eliminación y «Qué cambió» = «Eliminada». |

## Accesibilidad

- Orden de foco del selector: Quitar todos → chips (✕ de cada uno) → buscador → casillas → ayuda.
- Todo control con hover (`--kit-hover`) y foco del kit (`flit-focus` / `focus-visible:outline --kit-azul`).
- Contraste (claro): `--kit-naranja-texto #bd3a00` sobre el velo naranja 10 % ≈ 5:1; `--color-text-secondary #4a5878`
  sobre blanco ≈ 7:1; `--kit-rojo-texto` sobre blanco ≈ 5,9:1. En oscuro todos con su par de token;
  **ningún HEX suelto** (la maqueta los usa solo porque es HTML aislado).
- Los ✕ del chip son de 26–32 px; `kit-responsive.css` los lleva a 44 px en táctil, igual que el resto de botones de `.kit-main`/`.kit-modal`.
- Toasts cerrables; el de éxito ~4 s, el de error hasta cerrarlo.

## Dependencias de contrato (para `danny`, no inventar en el front)

1. Endpoint de eliminación por programación (cierra vigencia, marca eliminada, cancela su cola) con
   `versionBaseId` para el 409, que responda la `ConfigCompaniaEnvioSoportesRespuesta` actualizada y,
   si puede, `correosCancelados: number` para el toast.
2. Una marca en la versión cerrada (p. ej. motivo de cierre) para que el historial diga «Eliminada»
   en vez de confundirse con un cierre por edición.
3. Copy del tope de programaciones (`LecturaConfigEnvios`): hoy dice «Pausa o espera a archivar una antes
   de crear otra.»; con eliminar disponible debería decir «Elimina una que ya no uses para crear otra.»
   si las pausadas cuentan para el tope (confirmar).

## Decisiones y descartes

- **Elegido: panel visible (chips + buscador + lista).** Se ve el resumen y el catálogo a la vez, se
  usa igual con ratón, teclado y móvil, y no requiere componente nuevo.
- Descartado **combobox multiselección desplegable** (chips dentro del input): más compacto, pero esconde
  el catálogo, exige `role="listbox"` multiselección con teclado propio y en móvil se sale de la pantalla.
- Descartado **lista doble** (disponibles | elegidos lado a lado): en <lg se apila igual y duplica la lista.
- Descartado filtro «Solo con correo»: la marca por fila y el conteo «k sin correo» ya lo resuelven; un
  control más sería densidad sin trabajo propio de esta visita.
- «Eliminar» en el pie como `ghost` y no en la cabecera junto a «Pausar»: evita dos botones rellenos
  seguidos y la altura dispar con un `Sm`; el peso de alerta va en la confirmación.
