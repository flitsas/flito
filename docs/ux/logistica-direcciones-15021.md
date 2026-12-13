# Direcciones de entrega (Épica #15021 · pieza B4) · UX slim · v1

| | |
|---|---|
| Modo | **slim**: una sección nueva, la libreta, en dos entradas que ya existen, más dos deltas. El primero cambia el bloque de dirección de «Programar entrega» y «Salida externa». El segundo es el bloque «Dónde entregar» de «Mi ruta». Todo se compone con el kit `components/flit/`, sin componentes de kit ni colores nuevos |
| Fuentes | Encargo B4 del hilo coordinador. Contrato `docs/diseno/epica-15021-logistica-recogida-del-dia.md`: §5.4, §7.4, §8, §9.4, §13.1 y §14.6. ADR-0062 D1 · `docs/ux/_principios-flito.md` · spec B3U `logistica-tramos-en-flit-15021.md` (§8, §9, §10.2 y §17). Análogas: `logistica/TabMotivosLlegada.tsx`, `clientes/CorreosEnvioSoportes.tsx` y `shell/useDesdeLg.ts` |
| Maqueta | `docs/ux/maquetas/epica-15021-direcciones/`: descartable, con el shell y el kit reales y datos sintéticos. Vistas y capturas en el §14 |
| Estado | **Aprobada por el equipo el 2026-12-13, por delegación de David (transmitida por S1).** Es el mismo «ok» de la maqueta del §12; no es un «ok» directo de David. Decisiones en el §12 y preguntas de contrato cerradas en el §13 |
| Fuera de alcance | Menú «Configuración» de la consola (B5U, sesión S1) · DIVIPOLA · geocodificación o mapa embebido · reactivar una dirección desactivada · teléfono de la compañía cuando la entrega sale sin dirección (es texto de B3U) |

---

## 1. Qué vino a hacer cada quien

| Quién | Dónde | Qué vino a hacer | Qué ve primero |
|---|---|---|---|
| **Operaciones** | Escritorio, 1366 | Dejar listas las direcciones de cada compañía. Al programar, que la entrega salga a la dirección correcta sin escribirla otra vez | En la ficha de la compañía, la lista con la predeterminada arriba. En «Programar entrega», la predeterminada ya elegida |
| **Coordinador del proveedor** | Escritorio | Lo mismo, solo con sus compañías | La pestaña «Direcciones de entrega» de la consola, con su compañía ya elegida si solo tiene una |
| **Mensajero** | Celular, 375 (PWA) | Llegar y entregar: saber a qué dirección va, abrirla en el mapa y llamar al contacto | En «Dónde entregar», la dirección en grande, «Abrir en mapas» y «Llamar al …» |

## 2. Dónde vive

- **Clientes** (`/clients`, `ModalCliente` de `ServiciosCliente.tsx`): sexta pestaña «Direcciones de entrega», al final. Es para Operaciones (D1).
  - Guarda sola, dirección por dirección, como «Envío de soportes». No pasa por el «Guardar» de «Datos y servicios».
- **Consola de Logística** (`/flito/logistica`): pestaña «Direcciones de entrega», al final de la tira. La ven Operaciones y el proveedor.
  - Arriba lleva el selector «Compañía». El proveedor solo ve sus compañías y, si tiene una sola, viene elegida.
  - Es temporal: B5U la lleva a «Configuración» junto con «Motivos de llegada» (D2).
- **«Programar entrega»** y **«Salida externa»**, solo con «Paquetería» (modales de B3U): `SelectorDireccion` reemplaza el bloque de dirección. «Lo recoge un tercero» sigue sin dirección (B3U D8).
- **«Mi ruta»** (`/flito/ruta`):
  - En `PasoEntrega`, el bloque «Dónde entregar».
  - En la tarjeta de «Entregas», la línea «dirección, municipio».
- **Permisos.** Sin `logistica.direcciones.ver`, la pestaña no se pinta.
  - Con `.ver` solo, la libreta es de solo lectura.
  - Con `.gestionar` aparecen agregar, editar, «Marcar como predeterminada», «Desactivar» y «Guardar para la próxima».
  - Los dos permisos son de `admin` y del rol de proveedor de logística (decisión 19). El enlace compañía no entra (`soloSinEnlaceOProveedor`).

## 3. Reglas que la pantalla respeta

- **Campos.** Una libreta por compañía, con estos campos (cada campo lleva su `maxLength`):
  - alias, obligatorio y único en la compañía sin distinguir mayúsculas: 80;
  - dirección: 300;
  - municipio, texto libre sin DIVIPOLA: 120;
  - indicaciones: 300;
  - contacto: 150 y teléfono: 30, los dos opcionales.
- **Tope.** Máximo **50 activas**. Con 50, «Agregar dirección» y «Guardar para la próxima» se deshabilitan, y el motivo queda a la vista.
- **Predeterminada.** Hay a lo sumo una. Marcar otra reemplaza la anterior, y se dice antes de guardar («Reemplaza a «X».»).
- **Desactivar.** Nunca se borra: se **desactiva**. En esta pieza no hay deshacer; si la vuelve a necesitar, se agrega otra vez.
  - Al desactivarla se borran el nombre y el teléfono del contacto (Ley 1581, minimización). Lo que ya salió en las actas no cambia.
- **Copia al acta.** Al programar, la dirección se **copia** al acta, así que editar o desactivar no cambia lo que ya salió. El formulario y la confirmación lo dicen.
- **Sin dirección.** El vacío siempre se permite (AC6): «Sin dirección» nunca bloquea.
- **Ficha.** Se propone la dirección de la ficha (`clients.address` + `city`) cuando no hay libreta, cuando falta `.ver` o cuando la libreta no cargó.
- **Contacto.** Es un dato personal (§13.1). Lo ven Operaciones, el proveedor de la compañía y el mensajero del acta.
  - Nunca va en URL, toast, log ni aviso.
  - Los toasts nombran el alias y nada más.
  - El proveedor sigue sin ver precios (ADR-0039 D4, ya resuelto en B3U).

## 4. Flujos

- **F1. Gestionar** (Operaciones en la ficha, o los dos roles en la consola):
  - **Agregar.** «Agregar dirección» abre el formulario, que reemplaza la lista en la misma tarjeta. Al guardar sale el toast, la lista se actualiza y el foco vuelve a «Agregar dirección».
  - **Editar.** «Editar» abre el mismo formulario con los datos y la nota de que lo ya programado no cambia.
  - **⋮ «Marcar como predeterminada».** Se aplica al instante y sale un toast. Es reversible: se marca otra.
  - **⋮ «Desactivar».** Pide confirmación en la misma tarjeta, con aviso si es la predeterminada. Al confirmar sale un toast y la dirección deja la lista.
- **F2. Programar con una guardada:** al abrir el modal viene elegida la predeterminada, con su resumen. Se cambia en el select y se confirma.
- **F3. Otra dirección y guardarla:**
  1. Elegir «Otra dirección» y llenar dirección y municipio.
  2. Marcar «Guardar para la próxima» y escribir el alias.
  3. Confirmar. Con un 409 no se programa nada (P1): el error queda en el alias, que recibe el foco.
- **F4. Compañía sin libreta:** vienen «Escribir la dirección», con la dirección de la ficha ya puesta, y «Sin dirección». Si la ficha no tiene dirección, viene «Sin dirección».
- **F5. Mensajero:**
  1. En la tarjeta de «Entregas» ve «dirección, municipio».
  2. En «Entregar» ve «Dónde entregar»: «Abrir en mapas» abre la app de mapas y «Llamar al …» abre el marcador.
  3. Firma como en B3U.

## 5. La libreta (`LibretaDirecciones` + `FormDireccion`)

Hay **un** componente con dos variantes: **tabla**, en la consola desde `lg`, como «Motivos de llegada»; y **lista**, en la ficha (un modal de 672 px donde cinco columnas no caben) y en la consola por debajo de `lg` (`useDesdeLg()`, como `TabActas`). Las dos variantes comparten datos, acciones, textos y estados.

```
Consola ≥ lg: h2 «Direcciones de entrega» + descripción (§8) + Compañía [Leasing Prueba S.A. ▾]
┌ FlitCard ───────────────────────────────────────────────────────────────────────────────┐
│ La predeterminada viene elegida al programar una entrega;       [ Agregar dirección ] ← primaria │
│ las demás se eligen en la lista.                                                         │
│ ⓘ {cia} tiene 50 direcciones guardadas, el máximo. …          ← solo con 50                │
│ ALIAS                       DIRECCIÓN                      MUNICIPIO   CONTACTO     ACCIONES │
│ Sede principal ◖PREDETERMINADA◗ Calle 10 # 43-20, oficina 501  Loma Verde  Laura Demo  [Editar] [⋮] │
│                             Recepción del piso 5, …                    3000000101              │
│ 4 de 50 direcciones                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────────┘
Ficha (pestaña «Direcciones de entrega») y consola < lg: la misma tarjeta, con una lista en vez de tabla
│ Sede principal ◖PREDETERMINADA◗                                [Editar] [⋮] │  (<sm: acciones debajo)
│ Calle 10 # 43-20, oficina 501 · Loma Verde                                │
│ Recepción del piso 5, preguntar por Contabilidad                          │
│ Contacto: Laura Demo · 3000000101          (o «Sin contacto»)             │
```

- **Orden:** primero la predeterminada; después, el alias por orden alfabético (`localeCompare('es')`).
- **Acciones:** «Editar» a la vista, más un `MenuFila` («Acciones de {alias}») con «Marcar como predeterminada» (no aparece en la predeterminada) y «Desactivar» en `tono: 'peligro'`. Sin `.gestionar`, ni acciones ni primaria.
- **Formulario** (reemplaza la lista en la tarjeta; en la ficha nunca hay modal sobre modal): título «Nueva dirección de {cia}» o «Editar «{alias}»». Rejilla de 2 columnas desde `sm`: Alias (con la otra columna vacía), Dirección · Municipio, Indicaciones a lo ancho, Contacto · Teléfono, y la nota de dato personal.
  - Casilla «Usar como predeterminada»: viene marcada solo si la compañía no tiene predeterminada (D7) y no aparece si ya lo es.
  - Botonera «Cancelar» + «Guardar dirección» / «Guardar cambios». Mientras guarda, los campos se deshabilitan y el botón dice «Guardando…».
- **Desactivar** (también en la tarjeta): título «Desactivar «{alias}»», el texto del §8, la caja con la dirección y, si es la predeterminada, un `InlineAlert` warn. Botones «Cancelar» + «Desactivar» (`flitBtnDanger`, «Desactivando…»).

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de **esta** vista (`role="status"`, «Cargando las direcciones de {cia}»): la barra de arriba y tres filas |
| Error | `ErrorVista` «No pudimos cargar las direcciones de entrega. Revise su conexión e inténtelo de nuevo.» + «Reintentar» |
| Vacío | `Vacio` con icono `ruta` (el kit no tiene pin de mapa) y **la primaria dentro** (`accion`). El texto, el detalle y el caso sin `.gestionar` están en el §8 |
| Lleno | La tabla o la lista y el pie «N de 50 direcciones» |
| Tope (50) | «Agregar dirección» deshabilitado con `aria-describedby` hacia el `InlineAlert` info del §8 |
| 409 alias | Error en Alias (copy §8). El foco vuelve al Alias **después** del render que lo rehabilita: `focus()` sobre un input `disabled` no hace nada; está medido en la maqueta |
| 404 | Ya la desactivó otra persona: toast de error «Esa dirección ya no está. Recargamos la lista.» Se recarga y se vuelve a la lista (calco de «Motivos de llegada») |
| Otro fallo | Toast de error (§8). El formulario conserva lo escrito y la lista no cambia |
| Consola sin compañía | `Vacio` icono `empresas` «Elija una compañía para ver sus direcciones de entrega.» |

## 6. El selector (`SelectorDireccion`)

```
Dirección de entrega                                   (fieldset + legend)
(•) Una guardada    ( ) Otra dirección    ( ) Sin dirección
Dirección guardada
[ Sede principal (predeterminada) · Loma Verde          ▾]   ← <select> nativo con flitInp, como «Mensajero»
┌ Calle 10 # 43-20, oficina 501 · Loma Verde                 ← resumen de solo lectura (lo que se copia)
│ Recepción del piso 5, preguntar por Contabilidad
└ Contacto: Laura Demo · 3000000101
— «Otra dirección»: Dirección* · Municipio* | Indicaciones | Contacto · Teléfono del contacto
  [✓] Guardar para la próxima      Si no la guarda, vale solo para esta entrega.
      Alias* [Bodega Sur                                   ]   (sangrado bajo la casilla)
— «Sin dirección»: La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. …
```

| Situación al abrir | Viene elegido (D4) |
|---|---|
| Hay predeterminada | «Una guardada» con la predeterminada |
| Una sola guardada, sin predeterminada | «Una guardada» con esa |
| Varias, sin predeterminada | «Una guardada» **sin elegir**. Si se confirma así: «Elija una dirección guardada, o cambie a «Otra dirección» o «Sin dirección».» y foco en el select |
| Sin guardadas, sin `.ver` o la lista no cargó | «Escribir la dirección» (la opción «Otra dirección» se llama así) con la ficha ya puesta y la nota «Tomada de la ficha de la compañía.»; «Una guardada» no aparece |
| Nada de lo anterior y sin dirección en la ficha | «Sin dirección» |

- **Estados.**
  - **Cargando:** esqueleto con `role="status"` y la primaria del modal deshabilitada. El GET lleva `timeoutMs` de 10 s (`request()` lo admite) para que una conexión lenta no bloquee.
  - **Error o tiempo vencido:** `InlineAlert` warn «No pudimos cargar las direcciones guardadas.» + «Reintentar». Mientras tanto vale la ficha. «Guardar para la próxima» no aparece, porque no se sabe ni el tope ni el alias.
  - **Reintentar con éxito:** vuelve a aplicar la tabla de arriba.
- **«Guardar para la próxima».**
  - Viene desmarcada. Solo aparece con `.gestionar` y si la lista cargó.
  - Al marcarla aparece Alias, que es obligatorio.
  - Con 50 direcciones se deshabilita y explica el motivo.
  - El 409 queda en Alias, con foco y sin cerrar el modal. Las dos salidas son cambiar el alias o desmarcar la casilla.
- **Una primaria por modal**, la de B3U.
  - Los errores se muestran al confirmar. El foco va al primer `aria-invalid` del diálogo.
  - El toast de éxito suma «… «{alias}» quedó guardada en las direcciones de la compañía.» si se guardó.
- **«Salida externa».** El selector va solo con «Paquetería», después de la guía y el costo. Tiene las mismas reglas. El costo conserva el prefijo «$».

## 7. «Mi ruta»: `PasoEntrega` y la tarjeta de «Entregas»

```
375 · «Entregar» → arriba del formulario de B3U
┌ Dónde entregar ─────────────────────────────┐   tarjeta `card`
│ Calle 10 # 43-20, oficina 501   (lg, semibold)│
│ Loma Verde                                   │
│ Recepción del piso 5, preguntar por …        │   (solo si hay indicaciones)
│ (  ⤳ Abrir en mapas  ↗  )   ← contorno, ancho │
│ ──────────────────────────────────────────── │
│ Contacto                                     │   (solo si hay nombre o teléfono)
│ Laura Demo                      (lg, semibold)│
│ (  ▯ Llamar al 3000000101  )   ← `tel:`       │   (solo si hay teléfono)
└──────────────────────────────────────────────┘
```

- **«Abrir en mapas»:** `https://www.google.com/maps/search/?api=1&query=` + `encodeURIComponent("{dirección}, {municipio}, Colombia")`.
  - **Nunca** lleva indicaciones (pueden traer nombres) ni contacto.
  - Abre con `target="_blank"` y `rel="noopener noreferrer"`. Ícono `ruta` delante y `externo` detrás (D6).
- **«Llamar al {teléfono}»:** `href="tel:"` con solo dígitos y `+` (D5).
- **Altura.** Estos botones tienen la misma altura que los demás de «Mi ruta». B3U pide 48 px, pero la regla V9 del kit (`kit-responsive.css`, `min-height: 44px !important` por debajo de `lg`) los deja en **44 px**. Está medido en la maqueta, y lo mismo le pasa hoy a «Confirmar entrega». El texto va a 16 px.
- **Sin dirección**, la tarjeta y el paso muestran el texto de B3U: «Sin dirección: llame a la compañía y confirme dónde entregar.»
- **Datos.** Salen de la copia del acta (`direccion_entrega`, `direccion_municipio`, `direccion_indicaciones`, `contacto_nombre` y `contacto_telefono`), nunca de la libreta. El alias no viaja.

## 8. Copy (usted; sin «S.A..»)

**Regla:** una oración no termina en el nombre de la compañía. «Leasing Prueba S.A.» + «.» daría «S.A..». Donde no se pueda evitar, se usa `conPunto` (`flito/envios/enviosUi.ts`). Los toasts de B3U «Entrega programada con … de {cia}.» y «Entregados a … de {cia}.» tienen hoy ese defecto. El delta de B4 los cierra con `conPunto`.

| Dónde | Texto |
|---|---|
| Libreta, línea de arriba | La predeterminada viene elegida al programar una entrega; las demás se eligen en la lista. |
| Vacío | {cia} todavía no tiene direcciones de entrega. · Agregue la primera: vendrá elegida al programar una entrega. Mientras no haya ninguna, se propone la dirección de su ficha. (sin `.gestionar`: «Mientras no haya ninguna, al programar una entrega se propone la dirección de su ficha.») |
| Tope | {cia} tiene 50 direcciones guardadas, el máximo. · Para agregar otra, desactive una que ya no use. Las entregas que ya salieron no cambian. |
| Alias (ayuda) | Así la reconoce en la lista y al programar una entrega. No se repite en la compañía. · selector: «Así la encuentra la próxima vez. No se repite en la compañía.» |
| Nota de dato personal | El contacto solo lo ven Operaciones, el proveedor de la compañía y el mensajero que lleva la entrega. |
| Usar como predeterminada | Viene elegida al programar una entrega. Reemplaza a «{actual}». |
| Editar (nota) | Los cambios valen para las entregas que se programen desde ahora. Las ya programadas conservan la dirección con la que salieron. |
| Desactivar | Si la desactiva, deja de aparecer al programar entregas; las que ya salieron con ella conservan su copia. No se puede deshacer: si la vuelve a necesitar, agréguela de nuevo. · Aviso: «Es la predeterminada.» «{cia} queda sin predeterminada hasta que marque otra.» |
| Errores de campo | Escriba el alias. · Escriba la dirección. · Escriba el municipio. · (selector) Escriba la dirección, o elija «Sin dirección». · Escriba un alias para guardarla, o desmarque «Guardar para la próxima». |
| 409 alias | Ya existe una dirección con el alias «{alias}». Cambie el alias o edite la que ya está en la lista. · (selector) Ya existe una dirección guardada con el alias «{alias}». Cambie el alias o desmarque «Guardar para la próxima». |
| Tope al guardar (carrera) | {cia} ya tiene 50 direcciones guardadas, el máximo. Desactive una que ya no use para agregar otra. · (selector) Ya hay 50 direcciones guardadas. Desmarque «Guardar para la próxima» para programar con esta dirección. |
| Toasts ok | Dirección «{alias}» agregada. · Cambios guardados en «{alias}». · Ahora «{alias}» es la predeterminada. · Dirección «{alias}» desactivada. |
| Toasts de error | No pudimos guardar la dirección. Revise su conexión e inténtelo de nuevo. · No pudimos marcar «{alias}» como predeterminada. Inténtelo de nuevo. · No pudimos desactivar «{alias}». Inténtelo de nuevo. · Esa dirección ya no está. Recargamos la lista. |
| Selector | Elija una dirección… · Tomada de la ficha de la compañía. · Si no la guarda, vale solo para esta entrega. · {cia} aún no tiene direcciones guardadas: si la guarda, la próxima vez viene elegida. · {cia} ya tiene 50 direcciones guardadas, el máximo. Esta vale solo para esta entrega. · La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir. |
| Consola | Las direcciones de cada compañía. Se eligen al programar una entrega o una salida por paquetería: la predeterminada viene elegida. (proveedor: «Las direcciones de sus compañías. Se eligen al programar una entrega: la predeterminada viene elegida.») |

## 9. Componentes y estados (§9.4 de jiwoon)

| Archivo | Compone | Estados |
|---|---|---|
| `direcciones/LibretaDirecciones.tsx` | `FlitTable`/`FlitTh`/`FlitTr`, lista `<ul>`, `StatusChip tone="active"`, `MenuFila`, `InlineAlert`, `Vacio`, `ErrorVista`, `toastOk`/`toastError`, `flitBtnPrimary`/`flitBtnSecondarySm`/`flitBtnDanger` | Modos `lista` · `nueva` · `editar` · `desactivar`. Cargando · error · vacío · lleno · tope · solo lectura |
| `direcciones/FormDireccion.tsx` | `Campo` sobre `flitInp` con rótulo, ayuda y error enlazados, una casilla y la botonera de B3U | Default · inválido · guardando · 409 · tope |
| `direcciones/SelectorDireccion.tsx` | `fieldset` + radios (`Opcion` de B3U), `<select>` nativo `flitInp`, el resumen y los campos libres | Cargando · error con la ficha de respaldo · guardada · libre (con o sin guardar) · vacía · 409 · tope · sin `.gestionar` |
| `en-flit/ModalProgramarEntrega.tsx`, `ModalSalidaExterna.tsx` | Reemplazan el bloque de dirección de B3U por `SelectorDireccion` | Primaria deshabilitada mientras carga la lista |
| `clientes/ServiciosCliente.tsx` | Sexta píldora y `LibretaDirecciones variante="lista"` | Se pinta con `.ver` |
| `ruta/PasoEntrega.tsx` (+ tarjeta de «Entregas») | Tarjeta `card` «Dónde entregar» con dos enlaces de contorno | Con o sin dirección, indicaciones, contacto y teléfono |
| `lib/api.ts` · ayuda · `e2e/flito-logistica-direcciones.spec.ts` | Los cinco endpoints del §7.4. La ficha de ayuda de Logística (`flit-ayuda-flito`). E2E de F1 a F4 y del 409 | — |

## 10. Tokens

Las tres piezas de `direcciones/` componen el kit: no hay tokens, HEX ni utilidades nuevas. Tinta: `--color-text-primary` y `--color-text-secondary`. Bordes: `--color-border`. Superficie: `--color-surface-elevated`. Hover: `--kit-hover` y `--kit-azul`. Acción: `--color-action`. El chip usa el tono `active` del kit. Las capturas en oscuro (§14) muestran que todo sale de `--flit-*`/`--color-*`.

## 11. Accesibilidad

- **Orden de foco en la libreta:** compañía (en la consola), luego «Agregar dirección» y después cada fila: «Editar», luego ⋮.
  - Al abrir el formulario o la confirmación, el foco va al título (`tabIndex={-1}` + `flit-focus rounded-md`, el patrón de `DrFlitSoporte`).
  - Al cancelar o guardar, vuelve a «Agregar dirección». Está verificado con Playwright en la maqueta.
- **Nombres accesibles.** «Editar» lleva `aria-label="Editar {alias}"` y ⋮ lleva «Acciones de {alias}».
  - La tabla y la lista llevan «Direcciones de entrega de {cia}».
  - El tope enlaza «Agregar dirección» con `aria-describedby`.
- **Selector.** Usa `fieldset`/`legend` y radios nativos. El select lleva `label`, y su `aria-describedby` apunta al error y al resumen.
  - Al confirmar con errores, el foco va al primer `aria-invalid="true"` del diálogo.
  - Tras un 409, va al alias en el siguiente render, nunca mientras siga `disabled`.
- **Errores.** `role="alert"` llega por `InlineAlert` warn/danger. Los toasts se pueden cerrar y no llevan datos personales.
- **«Mi ruta».** «Abrir en mapas» lleva `aria-label="Abrir en mapas (abre otra aplicación)"`, que empieza por el texto visible (2.5.3).
  - «Llamar al {teléfono}» no lleva `aria-label`: el nombre es el texto visible.
  - Los íconos llevan `aria-hidden`. El objetivo táctil es de 44 × ancho completo, con texto de 16 px.
- **Contraste.** Solo tokens del kit, revisados en claro y en oscuro. El texto de ayuda de la casilla deshabilitada sigue en `--color-text-secondary`.

## 12. Decisiones de UX (A = la de la maqueta)

> **Decidido por el equipo el 2026-12-13, por delegación de David (transmitida por S1): opción A en D1–D7.** El «ok» de la maqueta también es del equipo por la misma delegación. `william` revisa D5 (`tel:`) y D6 (enlace de mapas) en el gate del PR que los implemente.

| # | Decisión | Opción A (recomendada) | Opción B | Por qué A |
|---|---|---|---|---|
| D1 | Entrada en Clientes | Sexta pestaña «Direcciones de entrega» en `ModalCliente`, que guarda sola | Sección dentro de «Datos y servicios», bajo el proveedor de logística | «Datos y servicios» tiene un solo «Guardar» para todo, y cada dirección tiene su guardado, su 409 y su desactivar: mezclarlos confunde qué guarda qué. Contra: la tira ya se desliza con cinco pestañas, y la sexta se alcanza deslizando |
| D2 | Entrada del proveedor antes de B5U | Pestaña temporal al final de la consola. B5U la mueve a «Configuración» | B4 crea ya el botón «Configuración» con un solo ítem | A no se adelanta al diseño de S1 y calca el patrón vigente. Contra: Operaciones queda con 11 pestañas, y la última se alcanza deslizando, como en B3U D5. Si B5U se mergea antes, B4 solo agrega el ítem a su menú |
| D3 | Forma del selector | Tres opciones + select nativo + resumen de solo lectura | Una tarjeta-radio por dirección | A escala a 50 sin alargar el modal, y el resumen muestra lo que se copia al acta |
| D4 | Varias guardadas sin predeterminada | Ninguna elegida: hay que elegir | «Sin dirección» preelegida | Con B, las entregas salen sin dirección por inercia. A cuesta un clic y solo pasa hasta que alguien marca la predeterminada |
| D5 | Teléfono en «Mi ruta» | Botón `tel:` «Llamar al …» | Texto plano | Un toque en la puerta. RUM solo envía la ruta normalizada (`lib/rum.ts`), así que el número no sale del teléfono. `william` lo confirma |
| D6 | Mapas | Un botón «Abrir en mapas», con el enlace universal de Google Maps | Dos botones, Google Maps y Waze | Una acción que sirve en Android y en iPhone. Quien usa Waze copia la dirección, que es texto seleccionable. El enlace lleva a Google la dirección y el municipio solo cuando el mensajero toca; `william` lo valida con la regla 14 |
| D7 | Primera dirección de la compañía | «Usar como predeterminada» viene marcada si no hay predeterminada | Siempre desmarcada | Con B, en cuanto llega la segunda dirección, cada programación pide elegir (D4) |

## 13. Preguntas de contrato (no se inventaron)

> **Cerradas el 2026-12-13 por el equipo (S2, dueño de B4), por delegación de David.** Quedan así en B4-API:
> - **P1.** `libre.alias` (1–80, sin vacíos) es obligatorio cuando `guardar: true`. Un 409 de alias o el tope hacen fallar todo el cuerpo: la transacción del llamador se revierte y no se programa nada. Si la compañía no tiene predeterminada activa, la dirección guardada queda como predeterminada (coherente con D7).
> - **P2.** El tope de 50 también responde 409, con un código distinto del de alias: `DIRECCION_ALIAS_REPETIDO` frente a `DIRECCIONES_TOPE`.
> - **P3.** Sí: desactivar la predeterminada le quita la marca en la misma transacción.
> - **P4.** Se reutiliza el listado de compañías de la consola si ya filtra al proveedor. Si no existe, B4-API añade `GET /api/flito/logistica/direcciones/companias`, con las mismas guardas de `ver`.
> - **P5.** Sí: POST y PATCH aceptan `predeterminada` y hacen el cambio en la misma transacción. `POST /:id/predeterminada` se mantiene.
> - **P6.** `GET /companias/:id` → `{ direcciones, ficha: { direccion, municipio } | null }`, con `ficha` tomada de `clients.address` y `clients.city`.
> - **P7.** El DTO de «Mi ruta» lo amplía **B4-UI** (reparto del 2026-12-13, S1 ↔ S2; antes estaba asignado a B2b) con la copia del acta: municipio, indicaciones, contacto y teléfono. La lectura va en la misma fila de `logPiiAccess` de `GET /mi-ruta`. B4-API solo agrega las columnas del acta.
> - **Contacto en el acta.** Si la dirección elegida tiene contacto, `contacto_nombre` es ese contacto; si no, queda el nombre de la compañía, como en N1. `contacto_telefono` es el de la dirección o `null`. `contacto_documento` no cambia.
> - **Cierre de OT «directo al cliente» (contrato para B2a).** Usa la predeterminada de la libreta y, si no hay, la dirección de la ficha (opción A).

- **P1 `guardar: true`.** `libre` no trae alias. Propuesta: `libre.alias`, obligatorio cuando `guardar`.
  - Con un 409 de alias o con el tope, ¿falla todo el cuerpo? La maqueta asume que sí: no se programa nada y se corrige en el modal.
  - Si la compañía no tiene predeterminada, ¿la guardada queda como predeterminada? Lo coherente con D7 es que sí.
- **P2 Tope.** ¿Qué status devuelve el tope de 50 y cómo se distingue del 409 de alias? Propuesta: 409 con `codigo: 'alias_repetido' | 'tope_direcciones'`.
- **P3.** ¿Al desactivar la predeterminada, el servicio le quita la marca en la misma transacción? El CHECK `NOT predeterminada OR activa` lo obliga, y la UI dice «queda sin predeterminada».
- **P4.** ¿Qué endpoint lista las compañías del selector de la consola, filtrado al proveedor?
- **P5.** ¿`DireccionClienteCuerpo` (POST y PATCH) acepta `predeterminada`? Si no, la UI encadena `POST /:id/predeterminada`: dos peticiones y dos fallos posibles. Propuesta: que lo acepte.
- **P6.** ¿De dónde saca el modal la dirección de la ficha? Hoy el servidor copia `clients.address` al acta sin pasar por la UI. Propuesta: `GET /companias/:id` → `{ direcciones, ficha: { direccion, municipio } | null }`. Alternativa: que el grupo de compañía de `GET /en-flit` la traiga.
- **P7.** ¿El DTO de `miRuta` expone `direccion_municipio`, `direccion_indicaciones`, `contacto_nombre` y `contacto_telefono` de la copia del acta?

## 14. Maqueta y capturas

Usa el shell, el tema y el kit **reales**; `authStub.tsx` reemplaza la autenticación.

- **Usuarios:** «Andrés Demo» (Operaciones), «Ana Demo Prueba» (coordinadora de Logística Andina, con `&rol=proveedor`) y «Mensajero Demo» (vistas `ruta-*`).
- **Datos 100 % sintéticos** (`mocks.ts`): nombres de `NOMBRES_DEMO`, teléfonos `3000000xxx`, compañías y direcciones inventadas.
- **Solo maqueta:** la caja «Qué está viendo» y el desplazamiento automático de la pestaña activa.

```bash
npx vite --config docs/ux/maquetas/epica-15021-direcciones/vite.config.mts --port 5193 --strictPort
# http://localhost:5193/?vista=direcciones   (&rol=proveedor · &tema=oscuro)
flock -w 540 /tmp/flito-proceso-pesado.lock node docs/ux/maquetas/epica-15021-direcciones/capturar.mjs [prefijo]
```

`capturar.mjs` sirve de humo y de capturas a la vez: sale con 1 si una vista falla o hay errores de consola. La última corrida dio 34 vistas y 0 fallos. Las vistas de modal y de formulario a 1366 usan 1366 × 1120. Las capturas están en `capturas/`.

| `vista` | Qué muestra | Capturas |
|---|---|---|
| `direcciones` | Consola: tabla, con la predeterminada arriba | `direcciones-1366-claro(-completo)`, `-1366-oscuro`, `-1366-proveedor-claro`, `-375-claro(-completo)` (lista) |
| `direcciones` + ⋮ | El menú de la fila | `direcciones-menu-1366-claro` |
| `direcciones-elegir` · `-cargando` · `-error` · `-vacia` | Sin compañía · esqueleto · error con reintento · vacío con la primaria | `direcciones-{elegir,cargando,error,vacia}-1366-claro` |
| `direcciones-editar` · `-alias-409` · `-tope` · `-desactivar` | Editar · 409 · 50 de 50 · confirmar la desactivación de la predeterminada | `direcciones-{editar,alias-409,tope,desactivar}-1366-claro` |
| `ficha-direcciones` | Clientes: la sexta pestaña, en lista | `ficha-direcciones-1366-claro` |
| `programar` · `-otra` | La guardada con su resumen · «Otra dirección» + «Guardar para la próxima» | `programar-1366-{claro,oscuro,proveedor-claro}`, `programar-375-claro(-completo)`, `programar-otra-1366-{claro,oscuro}`, `programar-otra-375-claro(-completo)` |
| `programar-alias-409` · `-tope` · `-elegir` | 409 en el alias · casilla deshabilitada · varias sin predeterminada | `programar-{alias-409,tope,elegir}-1366-claro` |
| `programar-sin-libreta` · `-sin-direccion` · `-cargando` · `-error` | Ficha propuesta · sin nada · esqueleto · error con la ficha de respaldo | `programar-{sin-libreta,sin-direccion,cargando,error}-1366-claro` |
| `salida` | Paquetería con el selector | `salida-1366-claro` |
| `ruta-entregas` · `ruta-paso-entrega` | La línea de dirección en las tarjetas · «Dónde entregar» | `ruta-entregas-375-{claro,oscuro}`, `ruta-entregas-375-claro-completo`, `ruta-paso-entrega-375-{claro,oscuro}`, `ruta-paso-entrega-375-claro-completo`, `ruta-paso-entrega-1366-claro` |

## 15. Checklist de oficio

- [x] Qué vino a hacer cada quien y qué ve primero (§1).
- [x] Una primaria por vista: «Agregar dirección», «Guardar…», «Desactivar» o la del modal de B3U.
- [x] Lo que no es de esa visita se queda fuera: «Marcar como predeterminada» y «Desactivar» van en el ⋮.
- [x] Vacío y error tienen siguiente paso: la primaria dentro del vacío y «Reintentar».
- [x] Sin efectos vistosos ni patrón nuevo: calco de «Motivos de llegada», de «Envío de soportes» y de `useDesdeLg`.
- [x] Móvil dicho (§5, §6 y §7): lista por debajo de `lg`; los radios y las barras envuelven.
- [x] Feedback de control del kit: hover sutil y `flit-focus`.
- [x] Toast cerrable para lo puntual y aviso en página para lo persistente (tope, predeterminada, error de carga). Copy sin errores crudos.
- [x] Usted en todas las pantallas. Glosario FLITO: compañía, entrega, acta, mensajero.
