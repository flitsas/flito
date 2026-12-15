# UX — Informes a clientes y «Su día en Operaciones» (Épica #14911, PR b)

Modo **full**: dos páginas nuevas (`/flito/informes`, `/flito/informes/modelos`), una página de detalle
(`/flito/informes/:id`), un formulario nuevo (`/flito/informes/nuevo`) y una tarjeta nueva en la ficha Cliente 360.
Módulo **FLITO** (`flito-informes` y `flito-clientes-360`). No toca módulos legacy.

- Fuentes: `docs/diseno/epica-14911-clientes-360-informes.md` §2.8, §3 y §7 · oficio `docs/ux/_principios-flito.md` ·
  doc anterior `docs/ux/epica-14911-ficha-360.md` (estilo, decisiones P1–P5).
- Maqueta descartable: `docs/ux/maquetas/epica-14911-informes/` (§12). Capturas `captura-*.png` en la misma carpeta.
- **PR (c2), modo slim:** envío por correo y programaciones en las §17–§24 (al final). Extiende estas mismas pantallas;
  sin PageSlug ni entrada de menú nuevos.
- Fuera de este PR, a propósito: correo, destinatarios, outbox y programaciones (PR c). En (b) **no** hay botón
  «Enviar» ni «Programar», tampoco deshabilitados ni «Próximamente» (mismo criterio que la P5 de la ficha: un control que
  no hace nada parece roto). La spec deja escrito dónde entran en (c) (§5.6, §7.5).

---

## 1. Problema y público

**Quién:** Operaciones (rol `admin`), interno. Tono **usted** en todas las pantallas nuevas (como Cliente 360).

**Qué vino a hacer:**
1. Preparar el informe del periodo de un cliente, **revisar** lo que dice (sobre todo los hallazgos que escribió la IA)
   y dejarlo listo para el cliente.
2. Encontrar un informe que ya existe (por cliente, estado, modelo o periodo) y descargarlo.
3. (Menos a menudo) definir **modelos**: qué secciones lleva un tipo de informe y si hay que revisarlo.
4. En la ficha de un cliente: ver **qué se hace cada día** con él y qué hace FLITO solo, y mantener al día la parte manual.

**Qué se ve primero:**
- Lista: qué informes hay **por revisar** (aviso) y la lista con su estado.
- Detalle: el **PDF tal como lo recibirá el cliente** y los hallazgos al lado; la única primaria es «Confirmar informe».
- Su día: la rutina ordenada por hora, con quién hace cada tarea.

**Reglas que limitan la interacción**
- Filtros y datos de consulta en el **body** (`POST /informes/buscar`); en la URL solo ids opacos (`/flito/informes/:id`).
- El PDF **nunca** lleva nombres de gestores ni datos por persona (ANS por tipo, nunca por funcionario).
- Lo que FLITO no puede calcular sale «Sin dato en FLITO» con su motivo, nunca una cifra inventada (Q-2).
- La IA puede fallar: el informe se genera igual y los hallazgos quedan vacíos y editables (§3.5 del diseño).
- Confirmar es de cualquiera con `informes.generar`; no hay cuatro ojos (§3.3 del diseño).

## 2. Navegación y rutas

```
Menú › Operaciones › Cliente 360            (existe, PR a)
Menú › Operaciones › Informes               (nuevo · PageSlug flito_informes)
Menú › Operaciones › Modelos de informe     (nuevo · PageSlug flito_informes_modelos)

/flito/informes                  Lista + «Nuevo informe»
/flito/informes/nuevo            Formulario (cliente, modelo, periodo) → genera y abre el detalle
/flito/informes/:id              Detalle: previa del PDF, hallazgos, confirmar
/flito/informes/modelos          Lista de modelos + panel lateral crear/editar + eliminar
/flito/clientes-360/:clienteId   Ficha (PR a) + tarjeta «Su día en Operaciones» al final + «Nuevo informe» en la cabecera
```

- Las tres rutas `informes*` (salvo `modelos`) van con `ProtectedRoute page="flito_informes"`; `modelos` con
  `flito_informes_modelos`. `lazy()` en `App.tsx`. `/nuevo` y `/modelos` son estáticas: ganan a `/:id` en react-router 6.
- **Desde la ficha Cliente 360:** «Nuevo informe» (primaria de la cabecera, como se anticipó en la P5) navega a
  `/flito/informes/nuevo` con `state: { clienteId }` (estado del router, no query) y el formulario abre con el cliente
  elegido. Si se recarga la página, el estado se pierde y el campo queda vacío: aceptable.
- Generar → el detalle del informe nuevo (`navigate(…, { replace: true })` para que «Atrás» vuelva a la lista y no al
  formulario ya usado).
- Miga: «Inicio › Informes» · «Inicio › Informes › Nuevo informe» · «Inicio › Informes › {Cliente}» · «Inicio ›
  Informes › Modelos de informe».

## 3. `/flito/informes` — Lista

### 3.1 Wireframe (≥ lg)

```
┌ PageHeaderCard (icono reportes) ── Inicio › Informes ───────────────────────────────────────────────┐
│ Informes                                                                  [ + Nuevo informe ]  ← única│
│ Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo.          primaria │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ InlineAlert info (solo si hay ≥1 por revisar y el filtro Estado no es ya «Por revisar») ────────────┐
│ (i) Hay 2 informes por revisar. Revíselos y confírmelos antes de enviarlos al cliente. [Ver solo esos]│
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ card ───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Cliente                   Estado              Modelo               Periodo del informe            │
│ [Todos los clientes ▾]    [Todos los estados▾][Todos los modelos ▾] [ Cualquier fecha          ]  │
│                                                                                   Limpiar filtros │
│ ┌ DataTable ───────────────────────────────────────────────────────────────────────────────────┐  │
│ │ CLIENTE                  MODELO                    PERIODO         ESTADO        GENERADO     │  │
│ │ Concesionario Demo Norte Informe mensual completo  Noviembre 2026  (Por revisar) 11 dic, 9:58 │ Abrir│
│ │                                                                                 Operador Demo │  │
│ │ Demo Norte Renting       Resumen ejecutivo         Octubre 2026    (Generado)   4 nov, 10:40 │ Abrir│
│ │ Hija de Concesionario Demo Norte                                                Operador Demo │  │
│ │ …                                                                                              │  │
│ └───────────────────────────────────────────────────── 10 informes · ‹ 1 › ─────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Contenido

| Columna | Contenido | Nota |
|---|---|---|
| Cliente | Nombre (semibold); si es hija, segunda línea «Hija de {padre}» | Cliente de la cabecera de concesión: el informe incluye a sus hijas |
| Modelo | Nombre del modelo **de la instantánea** (`modelo_snapshot`) | Si el modelo se eliminó después, se sigue viendo el nombre de la instantánea |
| Periodo | «Noviembre 2026» si es un mes calendario completo; si no «1 – 15 nov 2026» / «1 oct – 30 nov 2026» | |
| Estado | `StatusChip` con texto (§3.3) | Nunca solo color |
| Generado | «11 dic 2026, 9:58» + segunda línea con la persona, o «Programado» (PR c, `generado_por_id` NULL) | Hora de Bogotá |
| (acción) | «Abrir» (ghost, `aria-label` «Abrir el informe de {cliente}, {periodo}») | Toda la fila también abre (`onFilaClick`) |

Orden: `generado_en` descendente. 25 por página (`Paginacion` del kit).

### 3.3 Chip de estado (los cuatro, para que (c) encaje sin tocar la lista)

| Estado | Texto | Tono `StatusChip` | En (b) |
|---|---|---|---|
| `por_revisar` | Por revisar | `warning` | Sí |
| `generado` | Generado | `active` | Sí |
| `enviado` | Enviado | `success` | Llega con (c) |
| `error_envio` | Error de envío | `danger` | Llega con (c) |

El filtro Estado ofrece en (b) solo «Todos los estados · Por revisar · Generado»; (c) añade «Enviado · Error de
envío». Una opción que nunca puede dar resultados confunde. La maqueta muestra la lista de (c) con `?vista=lista-c`.

### 3.4 Filtros (body de `POST /informes/buscar`)

| Filtro | Control | Valor por defecto |
|---|---|---|
| Cliente | El combobox de Cliente 360 (`FlitComboboxBuscable`, lista de activos filtrada en el navegador) con primera opción «Todos los clientes» | Todos |
| Estado | `FlitSelect` | Todos los estados |
| Modelo | `FlitSelect` con los modelos vigentes; un modelo eliminado que tenga informes aparece como «{nombre} (eliminado)» (`nota` de `FlitSelect`) | Todos los modelos |
| Periodo del informe | `RangoFechas` | Cualquier fecha. Semántica propuesta: informes **cuyo periodo se cruza** con el rango (P-B2) |

- Cada cambio de filtro consulta de nuevo (sin botón «Aplicar»): son cuatro controles visibles, no un panel.
- «Limpiar filtros» (ghost sm) aparece solo con algún filtro activo.
- Los filtros viven en el estado de la página (no en la URL ni en `localStorage`).

### 3.5 Estados (copy final)

| Estado | Qué se ve | Copy |
|---|---|---|
| Cargando | Esqueleto de la tabla (`DataTable status="loading"`); filtros usables | — |
| Error | `ErrorVista` dentro de la tabla + Reintentar; el aviso «por revisar» no se pinta | «No pudimos cargar los informes. Intente de nuevo.» |
| Vacío, sin filtros, con `informes.generar` | `Vacio` | «Todavía no hay informes.» / «Genere el primero con «Nuevo informe»: elija el cliente, el modelo y el periodo.» |
| Vacío, sin filtros, sin `informes.generar` | `Vacio` | «Todavía no hay informes.» / «Cuando alguien de Operaciones genere un informe, aparecerá aquí.» |
| Sin resultados con filtros | `Vacio` + «Limpiar filtros» | «Ningún informe coincide con estos filtros.» / «Cambie el periodo o quite algún filtro.» |
| Lleno | Tabla + aviso «por revisar» si aplica | Aviso: «Hay 1 informe por revisar.» / «Hay {n} informes por revisar.» + «Revíselos y confírmelos antes de enviarlos al cliente.» + botón «Ver solo esos» (fija Estado = Por revisar) |
| Combobox de cliente sin carga | Estado `error` del combobox | «No pudimos cargar la lista de clientes.» (la tabla sigue usable) |
| Catálogo de modelos sin carga | `FlitSelect` con `mensaje`/`fallo`/`onReintentar` | «No pudimos cargar los modelos.» + «Reintentar cargar los modelos» |

El conteo del aviso sale de la misma respuesta (`porRevisar` total, sin filtros) — ver §11 nota N4.

## 4. «Nuevo informe»

### 4.1 Alternativas (decide David, P-B1)

| | **A. Formulario de una página (recomendado, en la maqueta)** | B. Asistente en pasos |
|---|---|---|
| Forma | `/flito/informes/nuevo`: tres campos en orden (cliente → modelo → periodo) y «Generar informe». La previa es el **detalle del informe** recién creado | Modal o página con `FlitWizardSidebar`: 1 Cliente · 2 Modelo y periodo · 3 Previa y revisión (· 4 Envío en (c)) |
| A favor | Tres campos no justifican pasos; un solo «Generar». La previa vive en una URL propia (`/:id`): se puede recargar, volver, compartir el enlace interno, y es la misma pantalla que se abre desde la lista | Refleja literalmente el flujo descrito en la Épica; el envío de (c) sería «paso 4» |
| En contra | El «paso» de previa no se ve como paso | El informe **ya existe** al generar (registro + PDF en S3): cerrar el asistente en el paso 3 deja un informe creado que el usuario cree descartado; recargar pierde el asistente; duplica la pantalla de detalle |
| (c) | El detalle suma «Enviar al cliente» como primaria cuando el informe está `generado` | El paso 4 |

### 4.2 Wireframe (opción A)

```
┌ PageHeaderCard ── Inicio › Informes › Nuevo informe ────────────────────────────────────────┐
│ Nuevo informe                                                                                │
│ Elija el cliente, el modelo y el periodo. Verá la previa del PDF antes de enviarlo.          │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌ card (max-w-3xl) ───────────────────────────────────────────────┐
│ Cliente                                                          │
│ [ Concesionario Demo Norte                                 ▾ ]   │
│ El informe incluye a sus 2 compañías hijas: Demo Norte Renting   │
│ y Demo Norte Leasing.                                            │
│                                                                  │
│ Modelo de informe                                                │
│ [ Informe mensual completo                                 ▾ ]   │
│ ┌ resumen (superficie hundida) ────────────────────────────────┐ │
│ │ 10 secciones: Portada · Indicadores clave · …                │ │
│ │ Requiere revisión: el informe quedará «Por revisar» hasta    │ │
│ │ que alguien lo confirme.                                     │ │
│ │ Causales de rechazo e Identidad FLIT 2.0 saldrán con «Sin    │ │
│ │ dato en FLITO»: hoy no hay de dónde sacarlas.                │ │
│ └──────────────────────────────────────────────────────────────┘ │
│ [ Periodo del informe   1 nov 2026 → 30 nov 2026            ]    │
│ Por defecto, el mes anterior. Máximo 24 meses.                   │
│ ──────────────────────────────────────────────────────────────── │
│ [ Generar informe ]  Cancelar   Tarda hasta un minuto.           │
└──────────────────────────────────────────────────────────────────┘
```

### 4.3 Campos, ayudas y validación

| Campo | Ayuda (bajo el control) | Validación (al pulsar «Generar», error en línea `role="alert"`, foco al primer error) |
|---|---|---|
| Cliente | Sin elegir: «Solo aparecen los clientes activos.» · Cabeza: «El informe incluye a sus {n} compañías hijas: {A} y {B}.» · Hija: «Solo esta compañía. Para toda la concesión, elija {padre}.» | Vacío: «Elija el cliente del informe.» · 422 `CLIENTE_SIN_DATOS_FISCALES`: «Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes y vuelva a generar.» + enlace «Abrir Clientes» (solo con `hasPage('clients')`) |
| Modelo | Resumen del modelo elegido (secciones, revisión, secciones sin fuente) | Vacío: «Elija un modelo de informe.» |
| Periodo | «Por defecto, el mes anterior. Máximo 24 meses.» | Incompleto: «Elija el periodo del informe: la fecha inicial y la final.» · Futuro: «El periodo no puede terminar después de hoy.» · Largo: «El periodo no puede pasar de 24 meses.» (`RangoFechas` ya ordena inicio ≤ fin al elegir; el API lo vuelve a validar: 400 → mismo copy de campo) |

Valor por defecto del periodo: **mes calendario anterior** (supuesto S-B1: un informe a cliente suele ser de un mes
cerrado).

### 4.4 Generando (puede tardar: cifras + IA + render)

- El formulario queda `fieldset disabled`, el botón pasa a «Generando…» (`GradientButton ocupado`, `aria-busy`) y
  aparece `AvisoProcesando`: «Generando el informe de {cliente}… puede tardar hasta un minuto.» + línea: «FLITO calcula
  las cifras del periodo, la IA escribe los hallazgos y se arma el PDF. No cierre esta página.»
- **Sin barra de progreso inventada**: el API responde una sola vez. Las tres fases son texto, no pasos con check.
- Doble clic: el botón deshabilitado lo impide; el limitador por usuario del API es la red de seguridad.
- Éxito → navega al detalle (sin toast: la página nueva es la confirmación).

### 4.5 Errores al generar

| Caso | Dónde | Copy |
|---|---|---|
| 422 `CLIENTE_SIN_DATOS_FISCALES` | Error del campo Cliente (§4.3) | — |
| 429 (limitador) | `InlineAlert` warn sobre los botones | «Ya está generando otro informe. Espere a que termine e intente de nuevo.» |
| 5xx / red | `InlineAlert` danger + «Reintentar» (reenvía) | «No pudimos generar el informe. Intente de nuevo; si vuelve a fallar, avise a soporte.» |
| Tiempo agotado del cliente (`api.ts` corta a 90 s) | `InlineAlert` warn + «Ver informes» | «La generación está tardando más de lo normal. Puede que el informe sí se haya creado: revise la lista de informes antes de volver a intentarlo.» |
| IA no disponible | **No es error aquí**: el informe se genera y el detalle lo avisa (§5.4) | — |
| Sin modelos | `FlitSelect` deshabilitado con mensaje «Todavía no hay modelos de informe.» + `InlineAlert` info «Para generar un informe necesita al menos un modelo: qué secciones lleva y si requiere revisión.» + «Crear modelo» (solo con `informes.modelos.gestionar`); «Generar informe» deshabilitado | — |
| Sin `informes.generar` (entra por URL) | La página muestra solo un `InlineAlert` info | «No tiene permiso para generar informes.» / «Puede consultar los que ya existen en Informes. Si necesita generar uno, pídale el permiso a un administrador.» |

## 5. `/flito/informes/:id` — Detalle: previa, hallazgos y confirmar

### 5.1 Wireframe (≥ lg)

```
┌ PageHeaderCard ── Inicio › Informes › Concesionario Demo Norte ───────────────────────────────────────┐
│ Concesionario Demo Norte                                                       [⇩ Descargar PDF]     │
│ Informe mensual completo · Noviembre 2026                                        (secundario)        │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ card «Estado del informe» ────────────────────────────────────────────────────────────────────────────┐
│ (Por revisar) Revise la previa y los hallazgos. Al confirmarlo, queda listo        [Confirmar informe] │
│ para el cliente.                                                                    ← única primaria   │
│ Generado el 11 dic 2026, 9:58 por Operador Demo · versión 1                                            │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Previa del PDF ─────────────────────────── ↗ Abrir en otra pestaña ┐ ┌ Hallazgos y recomendaciones ──┐
│ Versión 1 · 6 páginas · así lo recibirá el cliente                  │ │ Escritos por la IA. Revíselos │
│ ┌ VisorPdf (scroll propio, máx. 78vh) ────────────────────────────┐ │ │ antes de confirmar.           │
│ │ ┌ hoja ────────────────────────┐                                │ │ │ Texto del PDF                 │
│ │ │ [logo]                       │                                │ │ │ ┌───────────────────────────┐ │
│ │ │ Informe de operación         │                                │ │ │ │ En noviembre se crearon…  │ │
│ │ │ Concesionario Demo Norte     │                                │ │ │ │ …                         │ │
│ │ │ Noviembre 2026               │                                │ │ │ └───────────────────────────┘ │
│ │ └──────────────────────────────┘                                │ │ │ Texto sin formato…  510/4.000 │
│ │ ┌ hoja 2: Indicadores · Visión general ┐ …                      │ │ │ [Guardar y actualizar el PDF] │
│ └─────────────────────────────────────────────────────────────────┘ │ │  (activo solo con cambios)    │
└─────────────────────────────────────────────────────────────────────┘ └───────────────────────────────┘
                     (grid lg: 1.6fr / 1fr; la tarjeta de hallazgos es sticky en lg)
```

### 5.2 Tarjeta «Estado del informe»

| Estado | Chip | Frase | Acción |
|---|---|---|---|
| `por_revisar` | Por revisar | «Revise la previa y los hallazgos. Al confirmarlo, queda listo para el cliente.» | **«Confirmar informe»** (primaria; solo con `informes.generar`) |
| `generado` | Generado | «Listo para el cliente: descargue el PDF.» | Ninguna en (b). En (c): «Enviar al cliente» (primaria) |
| `enviado` (c) | Enviado | «Enviado a {n} destinatarios el {fecha}.» | (c) «Reenviar» |
| `error_envio` (c) | Error de envío | «No pudimos enviar el correo. Revise los destinatarios e intente de nuevo.» | (c) «Reintentar envío» |

Línea de metadatos: «Generado el {fecha}, {hora} por {persona}» (o «por una programación», PR c) · «versión {n}» ·
si se confirmó: «· confirmado por {persona} el {fecha}, {hora}».

Confirmar:
- Deshabilitado mientras hay cambios sin guardar en los hallazgos, con el motivo **visible** debajo (y
  `aria-describedby`): «Guarde o descarte los cambios de los hallazgos antes de confirmar.»
- Sin modal de confirmación (la acción es de revisión, de bajo riesgo, y se audita). Ocupado: «Confirmando…».
- Éxito: el chip pasa a «Generado», desaparece el botón y toast «Informe confirmado. Ya está listo para el cliente.»
- 409 (otra persona ya lo confirmó): sin toast de error; la tarjeta se refresca y muestra
  `InlineAlert` info «{Persona} ya confirmó este informe a las {hora}.»
- Otro fallo: toast de error «No pudimos confirmar el informe. Intente de nuevo.» con Reintentar.

### 5.3 Previa del PDF

- En producto, `VisorPdf` del kit (pdf.js; **no** ejecuta JavaScript del PDF) sobre un **blob** de
  `GET /informes/:id/pdf` pedido con `api.ts` (el endpoint exige el token: no sirve un `src` directo).
- Frase: «Versión {n} · {p} páginas · así lo recibirá el cliente».
- «Abrir en otra pestaña» (ghost sm, en el extremo de la tarjeta): abre el `objectURL` del mismo blob.
  «Descargar PDF» (cabecera): nombre de archivo «Informe {cliente} {periodo}.pdf» (sin caracteres de ruta).
- Cargando: esqueleto de 560 px «Cargando la previa del PDF».
- Error del PDF (S3 no responde) con los metadatos bien: `InlineAlert` danger dentro de la tarjeta
  «No pudimos cargar el PDF. Intente de nuevo.» + Reintentar. La tarjeta de hallazgos sigue usable.
- Actualizando (tras guardar hallazgos): velo sobre el visor con «Actualizando el PDF…» (`role="status"`), la previa
  anterior se queda debajo hasta que llega la nueva versión.

### 5.4 Hallazgos y recomendaciones

| Caso | Qué se ve |
|---|---|
| El modelo no lleva la sección | «El modelo «{nombre}» no lleva esta sección.» (sin editor) |
| Frase de origen | `ia`: «Escritos por la IA. Revíselos antes de confirmar.» · `editado`: «Editados por {persona} el {fecha}, {hora}.» · `sin_ia`: «La IA no los escribió.» |
| IA no disponible (`sin_ia` y vacío) | `InlineAlert` warn: «La IA no pudo escribir los hallazgos esta vez. El informe se generó igual, sin esta sección. Si quiere incluirla, escríbala usted y guarde.» (sin la última frase si no tiene permiso) |
| Editor (con `informes.generar`) | `<textarea>` 14 filas, etiqueta «Texto del PDF», placeholder «Escriba aquí lo más importante del periodo y qué le recomienda al cliente.», ayuda «Texto sin formato. Los saltos de línea se respetan. Si lo deja vacío, la sección no sale en el PDF.» y contador «{n} / 4.000» (P-B16) |
| Botones | «Guardar y actualizar el PDF» (secundario sm; deshabilitado sin cambios) · «Descartar cambios» (ghost; solo con cambios) |
| Guardando | Botón «Guardando…», textarea deshabilitado, velo en la previa. Éxito: versión +1, origen «editado», toast «Hallazgos guardados. El PDF ya está actualizado (versión {n}).» |
| Conflicto 409 (`version` vieja) | `InlineAlert` danger: «Otra persona guardó cambios en este informe mientras usted editaba. Su texto no se guardó y sigue abajo: cópielo si lo necesita antes de cargar la versión actual.» + «Cargar la versión actual» (reemplaza el texto y la previa). «Guardar» queda deshabilitado hasta cargarla |
| Error al guardar | `InlineAlert` danger en la tarjeta: «No pudimos guardar los hallazgos. Intente de nuevo.» (el texto se conserva) |
| Sin permiso | El texto como párrafo (`whitespace-pre-line`) o «Este informe no tiene hallazgos.» |
| Informe ya `generado` | Nota bajo el editor: «Cambiar los hallazgos crea una versión nueva del PDF; el informe sigue «Generado».» (P-B8) |

Salir de la página con cambios sin guardar: aviso nativo `beforeunload` y, en la navegación interna, `FlitModal`
«¿Salir sin guardar?» / «Los cambios de los hallazgos se perderán.» / «Salir sin guardar» (secundario) · «Seguir
editando» (primario). No está en la maqueta.

### 5.5 Estados de página

| Estado | Copy |
|---|---|
| Cargando | Cabecera «Informe» + esqueletos de la previa y de los hallazgos |
| Error | `ErrorVista`: «No pudimos cargar este informe. Intente de nuevo.» + Reintentar |
| 404 / id inválido | `Vacio` (icono documento): «No encontramos este informe.» / «Puede que el enlace esté incompleto. Búsquelo en la lista de informes.» + «Ir a Informes» |
| Sin permiso | Guarda estándar del shell |

### 5.6 Dónde entra el PR (c) (para que no haya que repintar)

- Cabecera de la tarjeta de estado: «Enviar al cliente» como **primaria** cuando el estado es `generado`, `enviado`
  (reenviar) o `error_envio` (reintentar). «Confirmar informe» y «Enviar» nunca conviven: en `por_revisar` solo existe
  Confirmar.
- La línea de metadatos suma el último envío. La lista suma los chips `enviado`/`error_envio` y «Programado».

## 6. Forma del PDF (para el molde de `danny`; la maqueta lo simula en HTML)

| # | Sección (catálogo propuesto) | Contenido | Fuente |
|---|---|---|---|
| 1 | Portada (**fija**, P-B5) | [logo] · «Informe de operación» · cliente · periodo · «Incluye: {hijas}» si es cabeza · «Generado el {fecha}» | compañía + rango |
| 2 | Indicadores clave | Tarjetas con los indicadores elegidos en el modelo + línea «Periodo anterior: …» | motor torre-cliente |
| 3 | Visión general | «De los {n} trámites creados en el periodo, dónde están hoy.» + barras por estado del flujo | `creados` × `flit_estado` |
| 4 | Tiempos de servicio por tipo de trámite (ANS) | Tabla: tipo · aprobados · mediana (días) · 9 de cada 10 (días). **Nunca por persona** | tiempo a aprobación × tipo |
| 5 | Trámites creados (por OT) | Barras por semana (≤ 6 meses) o por mes | `tendencia` de creados (Q-3: OT = trámites creados) |
| 6 | Tipos de trámite | Tabla: tipo · creados · aprobados | `porTipo` |
| 7 | Causales de rechazo | «**Sin dato en FLITO.** FLITO todavía no registra la causal del rechazo.» | sin fuente (Q-2) |
| 8 | Identidad FLIT 2.0 | «**Sin dato en FLITO.** FLITO todavía no tiene la fuente de estos indicadores.» | sin fuente (Q-2) |
| 9 | Hallazgos y recomendaciones | Texto (escapado) con sus saltos de línea. **Si está vacío, la sección no sale** (P-B4) | `hallazgos` |
| 10 | Notas metodológicas | Qué se cuenta (creados entre {desde} y {hasta}, cabeza + hijas), qué es la mediana y «9 de cada 10», «Los anulados y abortados no se cuentan.» | fijo |

Pie de cada hoja: «{cliente} · {periodo} · versión {n}» + «Página {i} de {total}». Lienzo blanco (es papel; excepción
del tema oscuro). Ningún nombre de gestor, ninguna cédula, ningún documento de titular. Sin el nombre del modelo en
el PDF (es vocabulario interno).

## 7. `/flito/informes/modelos` — Modelos de informe

### 7.1 Lista

```
┌ PageHeaderCard (icono reportes-detallados) ── Inicio › Informes › Modelos de informe ──────────────┐
│ Modelos de informe                                                         [ + Nuevo modelo ]       │
│ Qué secciones lleva cada informe, si hay que revisarlo antes de enviarlo y si se puede programar.   │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ card · DataTable ───────────────────────────────────────────────────────────────────────────────────┐
│ MODELO                                       REQUIERE REVISIÓN  PERMITE PROGRAMACIÓN  ACTUALIZADO  ⋮ │
│ Informe mensual completo                     Sí                 Sí                    2 dic 2026   ⋮ │
│ 10 secciones: Indicadores clave, Visión…                                              Operador Demo  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Fila clicable → panel de edición (o de lectura sin permiso). `MenuFila` «Acciones de {nombre}»: Editar · Eliminar
  (peligro). Sin `informes.modelos.gestionar`: sin «Nuevo modelo», sin ⋮, botón «Ver» por fila.
- Orden: nombre A→Z (supuesto).
- Estados: cargando (esqueleto de tabla) · error «No pudimos cargar los modelos. Intente de nuevo.» + Reintentar ·
  vacío «Todavía no hay modelos de informe.» / con permiso «Cree el primero con «Nuevo modelo»: elija sus secciones y
  si requiere revisión.» / sin permiso «Cuando un administrador cree un modelo, aparecerá aquí.»

### 7.2 Crear / editar (panel lateral `FlitModal lateral`)

```
┌ Modelo de informe ─────────────────────── ✕ ┐
│ Editar modelo                                │
│ Nombre                                       │
│ [ Resumen ejecutivo                       ]  │
│ Secciones del PDF                            │
│ Salen en este orden. Nunca muestran datos    │
│ por persona.                                 │
│ [■] Portada (deshabilitada)                  │
│     Siempre sale: lleva el cliente y el…     │
│ [✓] Indicadores clave                        │
│     Las cifras del periodo que elija abajo.  │
│ [ ] Causales de rechazo                      │
│     Hoy sale «Sin dato en FLITO». FLITO…     │
│ …                                            │
│ Indicadores clave                            │
│ [✓] Trámites creados   [✓] Trámites aprob.   │
│ …                                            │
│ ──────────────────────────────────────────── │
│ Requiere revisión                    (●──)   │
│ El informe queda «Por revisar» hasta que…    │
│ Permite programación                 (──○)   │
│ Se podrá usar para generar informes…         │
│ (i) Los cambios aplican a los informes que   │
│ se generen desde ahora. Los ya generados no  │
│ cambian.                    (solo al editar) │
│ ──────────────────────────────────────────── │
│ [ Guardar cambios ]  Cancelar                │
└──────────────────────────────────────────────┘
```

| Campo | Regla | Error |
|---|---|---|
| Nombre | Obligatorio, ≤ 80, único sin distinguir mayúsculas entre los no eliminados | «Escriba el nombre del modelo.» · 409: «Ya existe un modelo con este nombre. Use otro.» |
| Secciones | Casillas en el orden del catálogo (P-B6). Portada marcada y deshabilitada. Las sin fuente dicen «Hoy sale «Sin dato en FLITO». {motivo}» | «Elija al menos una sección además de la portada.» |
| Indicadores | Habilitados solo con «Indicadores clave» marcada; si no: «Marque la sección «Indicadores clave» para elegirlos.» | «Elija al menos un indicador o quite la sección «Indicadores clave».» |
| Requiere revisión | `FlitSwitch`, por defecto **sí** en un modelo nuevo | — |
| Permite programación | `FlitSwitch`, por defecto no | (c): apagarlo con programaciones activas — P-B17 |

Botones: «Crear modelo» / «Guardar cambios» (primaria del panel; «Guardando…») · «Cancelar». Éxito: cierra, el foco
vuelve a la fila o al botón que lo abrió, toast «Modelo «{nombre}» creado.» / «Modelo «{nombre}» guardado.». Error
de red: `InlineAlert` danger en el panel «No pudimos guardar el modelo. Intente de nuevo.». En lectura: todo
deshabilitado, título = nombre del modelo, botón «Cerrar».

### 7.3 Eliminar (`FlitModal`, icono papelera)

- Título «¿Eliminar este modelo?»
- «Va a eliminar «{nombre}». Ya no se podrá elegir para informes nuevos.»
- «Los informes que ya se generaron con él no cambian: guardan una copia del modelo.»
- Programaciones: `n = 0` → «Ninguna programación lo usa.» · `n = 1` → aviso warn «1 programación usa este modelo:
  quedará sin modelo y no generará informes hasta que le asigne otro.» · `n > 1` → «{n} programaciones usan este
  modelo: quedarán sin modelo y no generarán informes hasta que les asigne otro.» (en (b) siempre 0; el copy existe;
  `?vista=modelo-eliminar-c`).
- «Eliminar modelo» (variante `alerta`) · «Cancelar». Toast «Modelo «{nombre}» eliminado.». Error: `InlineAlert`
  danger «No pudimos eliminar el modelo. Intente de nuevo.».
- La cifra de programaciones debe conocerse **antes** de borrar (nota N3).

### 7.4 Catálogo de indicadores (propuesta para `shared-types`)

Trámites creados · Trámites aprobados · Tasa de aprobación · Días a aprobación (mediana) · Días a aprobación (9 de
cada 10) · Rechazados por el organismo · SOAT pagados · Impuestos vehiculares pagados. Todos existen en el motor de la
torre del cliente; ninguno es por persona ni lleva importes.

### 7.5 (c)

El panel no cambia en (c). La lista puede sumar una columna «Programaciones» si David la pide; no se propone ahora.

## 8. «Su día en Operaciones» (tarjeta al final de la ficha Cliente 360)

### 8.1 Wireframe (≥ sm)

```
┌ Su día en Operaciones ───────────────────────────────────────────────── (Hoy) [ + Añadir tarea ] ┐
│ 3 de 7 tareas las hace FLITO solo.                                                              │
│ 7:00   Enviar los soportes de SOAT e impuestos del día anterior             (FLITO lo hace)      │
│        Lo configura Envío de soportes · Concesionario Demo Norte                                 │
│ 7:00   Enviar los soportes de SOAT e impuestos del día anterior             (FLITO lo hace)      │
│        Lo configura Envío de soportes · Demo Norte Renting                                       │
│ 8:00   Revisar los trámites retenidos y llamar al asesor del concesionario  (Operaciones)    ⋮    │
│ 8:00   Pedir al organismo de Itagüí respuesta de los radicados con más…     (Operaciones)    ⋮    │
│ 11:30  Confirmar con el cliente las matrículas que se entregan mañana       (Operaciones)    ⋮    │
│ 14:00  Enviar los soportes de SOAT e impuestos de la mañana                 (FLITO lo hace)      │
│        Lo configura Envío de soportes · Concesionario Demo Norte                                 │
│ 16:00  Cerrar el día: borradores abandonados y SOAT sin soporte             (Operaciones)    ⋮    │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 8.2 Reglas

- **Orden:** por hora; a la misma hora, primero «FLITO lo hace» y luego las de Operaciones por su `orden`.
- **Filas «FLITO lo hace» (derivadas, solo lectura):** una por hora de envío de la configuración **vigente** de
  `flito-envio-soportes` de cada compañía del alcance (cabeza + hijas en la ficha de la cabeza; la hija, solo la suya).
  Segunda línea «Lo configura {Envío de soportes} · {compañía}» con enlace a `/flito/envios/config/:companiaId` (solo
  con `hasPage('flito_envios_config')`; sin permiso, texto plano). Sin ⋮. Envío **pausado**: la fila se mantiene con
  chip neutral «En pausa» en lugar de «FLITO lo hace» (supuesto S-B4). En (c) se suman las programaciones de informes
  **diarias**.
- **Filas «Operaciones» (editables con `clients.clientes_360.editar_rutina`):** chip neutral «Operaciones» (una tarea
  manual no es una alerta). `MenuFila` «Acciones de la tarea de las {hora}: {tarea}»: Editar · Subir · Bajar ·
  Eliminar (peligro). Subir/Bajar solo mueven entre tareas de Operaciones **a la misma hora**; si no hay con quién,
  quedan deshabilitadas con motivo visible «Solo se ordena entre tareas a la misma hora.» / «Ya es la primera de las
  8:00.» / «Ya es la última de las 8:00.» (P-B13). Mover no cierra el menú.
- Frase de la tarjeta: «{x} de {n} tareas las hace FLITO solo.»; sin filas: «Qué se hace cada día con este cliente y
  qué hace FLITO solo.». `ChipHoy` en el extremo (no depende del periodo).
- «Añadir tarea» (secundario sm) en el extremo: no compite con «Nuevo informe», que es la primaria de la página.

### 8.3 Añadir / editar tarea (`FlitModal`, antetítulo = cliente)

| Campo | Control | Ayuda | Error |
|---|---|---|---|
| Hora | `<input type="time" step="300">` | «Hora de Colombia. Se repite todos los días.» | «Indique la hora.» |
| Tarea | Texto, ≤ 160 | «La hace Operaciones.» + contador «{n} / 160» | «Escriba la tarea.» |

Botones «Guardar tarea» (primaria del modal) · «Cancelar». Éxito: toast «Tarea añadida.» / «Tarea guardada.». Error:
`role="alert"` en el modal «No pudimos guardar la tarea. Intente de nuevo.». 404 al editar (otra persona la borró):
«Esta tarea ya no existe: otra persona la eliminó.» y se recarga la tarjeta.

Eliminar: `FlitModal` «¿Eliminar esta tarea?» / ««{tarea}», a las {hora}, deja de aparecer en el día de {cliente}.» /
«Eliminar tarea» (`alerta`) · «Cancelar». Toast «Tarea eliminada.».

Tope: 30 tareas de Operaciones por cliente (P-B16). Al llegar, «Añadir tarea» deshabilitado con motivo visible «Llegó
al máximo de 30 tareas. Elimine alguna para añadir otra.».

### 8.4 Estados

| Estado | Copy |
|---|---|
| Cargando | Esqueleto 200 px «Cargando su día en Operaciones» |
| Error total | `ErrorBloque` «No pudimos cargar este bloque. Intente de nuevo.» + Reintentar (sin «Añadir tarea») |
| Error solo de las derivadas | `InlineAlert` warn «No pudimos cargar las tareas que FLITO hace solo. Por ahora se ven solo las de Operaciones.» + Reintentar; la lista manual sigue editable |
| Vacío, con permiso | «Todavía no hay una rutina para este cliente.» / «Añada las tareas que Operaciones hace cada día con él. Las que FLITO hace solo aparecen aquí sin que las escriba.» |
| Vacío, sin permiso | «Todavía no hay una rutina para este cliente.» / «Cuando Operaciones registre su rutina, aparecerá aquí.» |
| Solo derivadas | Lista + pie «Operaciones todavía no ha registrado sus tareas con este cliente.» |
| Lleno | §8.1 |

## 9. Matriz de permisos

| Operación (árbol) | Sin ella el usuario… |
|---|---|
| `informes.ver` (página `flito_informes`) | No ve «Informes» en el menú; la ruta muestra la guarda del shell |
| `informes.generar` | Ve la lista y el detalle, pero **sin** «Nuevo informe» (oculto, no deshabilitado), sin «Confirmar informe», con los hallazgos en solo lectura; en la ficha, sin «Nuevo informe»; `/nuevo` muestra el aviso de §4.5 |
| `informes.modelos.ver` (página `flito_informes_modelos`) | No ve «Modelos de informe» en el menú. **Ojo:** el formulario de nuevo informe necesita listar modelos (N1) |
| `informes.modelos.gestionar` | Ve los modelos en lectura: sin «Nuevo modelo», sin ⋮, botón «Ver» → panel deshabilitado con «Cerrar»; en `/nuevo` sin modelos, sin «Crear modelo» |
| `clients.clientes_360.ver` | No ve la ficha (PR a). **Ojo:** el selector de cliente del informe usa su lista (N1) |
| `clients.clientes_360.editar_rutina` | Ve «Su día» completo en lectura: sin «Añadir tarea» ni ⋮; vacío con el copy sin permiso |
| (c) `informes.enviar` / `informes.programar` | (c) |

En la maqueta: `&permisos=lectura` = solo las operaciones de lectura.

## 10. Responsive (< lg)

- **Lista:** cabecera apila la primaria a todo el ancho (comportamiento de `PageHeaderCard` ≤ 640 px). Filtros en
  rejilla `1 · sm:2 · xl:5` columnas. **Bajo `sm`** los cuatro filtros ocupan la primera pantalla entera
  (`captura-lista-movil.png`): `jiwoon` los pliega con `FiltrosPlegables` del kit («Filtros (n)») en móvil; en ≥ `sm`
  quedan visibles. La tabla pasa a tarjetas (`DataTable` modo tarjeta), «Abrir» a la derecha.
- **Nuevo informe:** la tarjeta ocupa el ancho; botones envuelven (`flex-wrap`).
- **Detalle:** una columna. Orden: cabecera → estado (con «Confirmar informe» a todo el ancho) → **hallazgos** → previa.
  En móvil se lee antes lo que se edita; la previa sigue en su contenedor con scroll propio y «Abrir en otra pestaña».
  (En la maqueta la previa va primero por orden del DOM; `jiwoon` usa `order-*` bajo `lg`).
- **Modelos:** tabla → tarjetas; el panel lateral ocupa el 100 % del ancho (`max-w-[min(30rem,100vw)]`), indicadores
  en una columna.
- **Su día:** hora a la izquierda, tarea en el centro, ⋮ arriba a la derecha; el chip baja bajo la tarea (rejilla de 3
  columnas < `sm`, 4 desde `sm`).
- Verificado en la maqueta a 375 px: sin desborde horizontal (`scrollWidth` 365 ≤ 375) en lista, detalle y Su día.

## 11. Accesibilidad

- **Una `h1` por página** (la de `PageHeaderCard`). `h2` por tarjeta (`Tarjeta` con `aria-labelledby`); la previa
  simula `h3` por sección dentro del PDF (en producto el PDF es imagen de pdf.js).
- **Orden de foco — lista:** miga → «Nuevo informe» → «Ver solo esos» → Cliente → Estado → Modelo → Periodo → «Limpiar
  filtros» → filas/«Abrir» → paginación.
- **Nuevo:** Cliente → (Abrir Clientes) → Modelo → (Crear modelo) → Periodo → Generar → Cancelar. Errores con
  `role="alert"` y `aria-describedby`; el foco va al primer campo con error.
- **Detalle:** miga → Descargar PDF → Confirmar informe → Abrir en otra pestaña → región de la previa (`role="region"`
  `tabIndex=0` `aria-label="Previa del PDF, {n} páginas"`, desplazable con teclado) → textarea → Guardar → Descartar.
  El motivo de «Confirmar» deshabilitado es texto visible enlazado con `aria-describedby`.
- **Modelos:** las casillas van en `fieldset`/`legend` («Secciones del PDF», «Indicadores clave»); la portada
  deshabilitada dice por qué. `FlitSwitch` con nombre accesible y su descripción por `describedBy`. Los paneles y
  modales usan el atrapado de foco de `FlitModal` y devuelven el foco al disparador (`restoreFocusRef`).
- **Su día:** `<ul aria-label="Rutina diaria de {cliente}">`; el ⋮ dice de qué tarea es; las opciones deshabilitadas
  se enfocan y leen su motivo (`MenuFila`).
- **Anuncios:** «Generando…» con `AvisoProcesando` (`role="status"`); «Actualizando el PDF…» `role="status"`; contador
  de caracteres `aria-live="polite"`; toasts del kit (cerrables).
- **Color nunca solo:** estados con texto en el chip; «FLITO lo hace» / «Operaciones» con texto.
- **Contraste:** solo tokens; errores en `--flit-danger-ink`; revisado en claro y oscuro (`&tema=oscuro`,
  `captura-informe-sin-ia-oscuro.png`). Enlaces azules dentro de pares de `contraste-waivers.json` (ADR-0050).

## 12. Maqueta

`docs/ux/maquetas/epica-14911-informes/` — React descartable con el shell real (`AppShell`), el CSS real y el kit real
(`components/flit/*`, piezas de `components/torre-cliente/piezas.tsx`); mismo montaje que la ficha 360
(`vite.config.mts`, `index.html`, `main.tsx`, `authStub.tsx`, `mocks.ts`, `maqueta.css`). Datos 100 % ficticios
(«Concesionario Demo Norte», «Operador Demo»…). La previa del PDF es HTML que **simula** las hojas: en producto es
`VisorPdf`. No toca código de producto. Tipos verificados con el `tsconfig` de `apps/web` (exit 0).

```bash
# desde la raíz del worktree (con npm install)
npx vite --config docs/ux/maquetas/epica-14911-informes/vite.config.mts --port 5192 --strictPort
# http://localhost:5192/?vista=lista      (&tema=oscuro · &permisos=lectura)
```

| `?vista=` | Qué muestra |
|---|---|
| `lista` · `lista-c` | Lista con aviso «por revisar» · con los estados de (c) |
| `lista-cargando` · `lista-error` · `lista-vacia` · `lista-sin-resultados` | Estados de la lista |
| `nuevo` · `nuevo-generando` · `nuevo-error` · `nuevo-tiempo` · `nuevo-sin-datos-fiscales` · `nuevo-sin-modelos` | Formulario y sus estados (interactivo: «Generar» crea un informe y abre su detalle) |
| `informe-por-revisar` · `informe-generado` · `informe-sin-ia` · `informe-modelo-sin-hallazgos` | Detalle por estado |
| `informe-conflicto` · `informe-guardando` · `informe-pdf-error` · `informe-cargando` · `informe-error` · `informe-no-encontrado` | Caminos tristes del detalle |
| `modelos` · `modelos-cargando` · `modelos-error` · `modelos-vacio` | Lista de modelos |
| `modelo-nuevo` · `modelo-editar` · `modelo-duplicado` · `modelo-eliminar` · `modelo-eliminar-c` | Panel y modal (eliminar con 0 y con 2 programaciones) |
| `su-dia` · `su-dia-solo-flito` · `su-dia-vacio` · `su-dia-error` · `su-dia-error-flito` · `su-dia-cargando` · `su-dia-editar` | Tarjeta en la ficha |

Capturas en la carpeta: `captura-lista.png`, `captura-lista-movil.png`, `captura-nuevo.png`,
`captura-informe-por-revisar.png`, `captura-informe-sin-ia-oscuro.png`, `captura-modelo-editar.png`,
`captura-su-dia.png`, `captura-su-dia-movil.png`.

## 13. Notas para `danny` / `jiwoon` / `architecture-agent` (contrato, no producto)

- **N1. Lecturas de apoyo.** `/nuevo` necesita `GET /modelos` y la lista de clientes activos. Hoy exigen
  `informes.modelos.ver` y `clients.clientes_360.ver`. Propuesta: que `informes.generar` lleve esas dos lecturas como
  `apoyo` en el árbol (molde de `ver_detalle` → `apoyo: clientes_360.ver`), o un `GET /informes/opciones` propio.
- **N2. Tiempo de generación vs `api.ts`.** El cliente corta a 90 s. Si el render + IA puede acercarse, la llamada de
  generación necesita un `timeout` propio o el API debe responder antes (la IA tiene su tope). El copy de §4.5 cubre el
  caso, pero el informe podría quedar creado sin que el usuario lo sepa.
- **N3. Programaciones por modelo antes de borrar.** El copy del modal necesita `programaciones` en cada fila de
  `GET /modelos` (el `DELETE` lo devuelve después, tarde para avisar).
- **N4. Conteo «por revisar».** `POST /informes/buscar` devuelve `porRevisar` (total sin filtros) para el aviso, sin
  una segunda llamada.
- **N5. Conflicto.** El 409 de `PUT /hallazgos` y de `confirmar` devuelve la versión actual, quién y cuándo, para el
  copy de §5.2/§5.4 sin otra lectura.
- **N6. PDF por blob.** `GET /informes/:id/pdf` con el token de `api.ts` → `Blob` → `objectURL` para `VisorPdf`,
  «Abrir en otra pestaña» y «Descargar PDF»; revocar el `objectURL` al salir.
- **N7. Su día.** Una respuesta con las filas derivadas (compañía, hora, estado activa/pausada) y las manuales, cada
  parte en su sobre `ok | error` (para §8.4 «error solo de las derivadas»).
- **N8. Ruta prellenada.** Desde la ficha: `navigate('/flito/informes/nuevo', { state: { clienteId } })`; nada en query.

## 14. Decisiones y descartes

| Decisión | Descarte | Por qué |
|---|---|---|
| Formulario de una página + detalle como previa (A) | Asistente modal (B) | El informe existe al generar; la previa merece URL propia (§4.1). Lo decide David |
| «Confirmar informe» en una tarjeta de estado, no en la cabecera | En la cabecera junto a «Descargar» | Su motivo de deshabilitado tiene que verse; y la cabecera queda con una sola acción |
| Hallazgos siempre editables con «Guardar» explícito | Modo «Editar» aparte · guardado automático | Cada guardado re-renderiza el PDF y sube la versión: debe ser una acción consciente; un modo extra añade un clic sin aportar |
| Filtros visibles en la lista | `PanelFiltros` (buscador + panel) | Cuatro filtros y ninguna búsqueda por texto libre; esconderlos tras «Filtros» solo agrega un clic (en móvil sí se pliegan) |
| Aviso «Hay {n} informes por revisar» | Pestañas por estado · KPIs | Es el trabajo pendiente de la visita; una línea basta |
| Modelo en panel lateral | Página propia · modal centrado | La lista sigue a la vista; el formulario es largo para un modal centrado y corto para una página |
| Portada fija y orden fijo de secciones | Configurables | Un informe sin cliente ni periodo no se entiende; el orden libre no lo pidió nadie (P-B5, P-B6) |
| Sin «Enviar»/«Programar» en (b) | Botones deshabilitados «Próximamente» | Un control que no hace nada parece roto (criterio de la P5) |
| «Operaciones» en chip neutral; derivadas sin ⋮ | Todas editables | Lo automatizado nunca miente (decisión Q-1) |
| Subir/Bajar solo a la misma hora | Orden libre | La hora manda el orden del día; el orden manual solo desempata (P-B13) |
| Sin componentes nuevos de kit | — | Todo sale de `components/flit/*` y `torre-cliente/piezas.tsx` |

## 15. Supuestos (no cambian comportamiento de fondo; los aplica la maqueta)

- **S-B1** Periodo por defecto: mes calendario anterior.
- **S-B2** Lista ordenada por fecha de generación, 25 por página; modelos A→Z.
- **S-B3** «Requiere revisión» encendido por defecto en un modelo nuevo.
- **S-B4** Envío de soportes en pausa → fila derivada con chip «En pausa».
- **S-B5** Al generar desde la lista o la ficha, el formulario no recuerda la última elección.

## 16. Preguntas abiertas para David (cambian producto)

| # | Pregunta | Recomendación |
|---|---|---|
| **P-B1** | «Nuevo informe»: ¿formulario de una página con la previa en el detalle (A) o asistente en pasos (B)? (§4.1) | **A** |
| **P-B2** | Filtro de fechas de la lista: ¿por **periodo del informe** (informes cuyo periodo se cruza con el rango) o por **fecha de generación**? | Periodo del informe |
| **P-B3** | Cliente sin documento o nombre: ¿avisarlo **al elegirlo** (opción deshabilitada con «Sin documento o nombre»; exige que la lista traiga ese dato) o **al generar** (422, como está)? | Al elegirlo, si el contrato lo permite; si no, al generar |
| **P-B4** | Hallazgos vacíos: ¿la sección **no sale** en el PDF, o sale con «Sin hallazgos en este periodo»? | No sale |
| **P-B5** | ¿Portada **fija** en todo modelo? | Sí |
| **P-B6** | Orden de las secciones: ¿fijo (el del catálogo) o configurable por modelo? | Fijo |
| **P-B7** | Indicadores: ¿solo si el modelo lleva «Indicadores clave», con al menos uno? | Sí |
| **P-B8** | Editar los hallazgos de un informe **ya confirmado**: ¿sigue «Generado» (nueva versión) o vuelve a «Por revisar» si el modelo requiere revisión? | Sigue «Generado» (no hay cuatro ojos y se audita) |
| **P-B9** | ¿Se puede confirmar con los hallazgos vacíos si el modelo lleva la sección? | Sí (la sección no sale); bloquearlo dejaría el informe atascado cuando la IA falla |
| **P-B10** | «ANS por tipo»: FLITO no tiene una **meta** de días por tipo. ¿La sección muestra solo tiempos (mediana y 9 de cada 10), o hay que definir metas (fuente nueva, fuera de (b))? | Solo tiempos en (b) |
| **P-B11** | Marca del PDF que recibe el cliente: ¿logo de **FLIT** (la empresa) o de **FLITO**? ¿Pie «Generado con FLITO»? | Logo de la empresa; sin pie de producto |
| **P-B12** | Su día: ¿las tareas escritas a mano son **siempre** «Operaciones», o se permite marcar a mano una tarea como «FLITO lo hace»? | Siempre «Operaciones» (lo automático sale solo, y así no miente) |
| **P-B13** | Orden en Su día: ¿solo entre tareas a la misma hora, u orden libre aunque contradiga la hora? | Solo a la misma hora |
| **P-B14** | Su día en la ficha de la cabeza de concesión: ¿filas derivadas de la cabeza **y sus hijas** + la rutina manual de la cabeza? (la hija ve solo lo suyo) | Sí |
| **P-B15** | ¿Avisar al generar si ya existe un informe del mismo cliente, modelo y periodo («Ya hay uno generado el 3 dic. Puede abrirlo o generar otro.»)? Necesita una consulta más | Sí, aviso no bloqueante |
| **P-B16** | Topes: hallazgos 4 000 caracteres · 30 tareas por cliente · tarea 160 caracteres (este último ya está en el esquema) | Aceptar |
| **P-B17** | (Para (c), conviene decidirlo ya) Apagar «Permite programación» en un modelo con programaciones activas: ¿se bloquea con un mensaje o se desactivan esas programaciones? | Bloquear: «{n} programaciones usan este modelo. Cámbielas de modelo antes de apagar la programación.» |

---

# PR (c2) — Enviar al cliente y programaciones (modo slim)

Fuentes: diseño `docs/diseno/epica-14911-clientes-360-informes.md` §4.2–§4.4, §4.9, §4.10 y **D-c1…D-c12** (aceptadas
por David el 2026-12-11) · contrato C0 de `danny` en `packages/shared-types/src/flito-informes.ts` (tipos de envío y
programación, `CODIGOS_ERROR_ENVIO_INFORME`, `RESULTADOS_CORTE_INFORME`) · análoga del mismo público: Envío de
soportes (`/flito/envios/config`, `EditorConfigEnvios.tsx`) y las pantallas de (b). Maqueta: la misma carpeta (§21).

**Qué cambia para Operaciones, en una frase:** el informe confirmado se envía desde su detalle con un panel prellenado;
y un cliente puede tener programaciones que preparan el informe solas en cada corte, **que siempre quedan por revisar**
(D-c1: nada sale solo).

Reglas que mandan sobre la interacción:
- **Nada sale solo** (D-c1). Un programado nace «Por revisar»; confirmado, queda «Generado» y se envía con «Enviar al
  cliente» prellenado con la programación. Ningún texto de la UI puede sugerir envío automático.
- **Correos solo en el body** (AGENTS §14). La lectura de destinatarios (`GET …/envio`, `GET /programaciones/:id`) es
  PII registrada: no se pide hasta abrir el panel. La lista de programaciones y la tarjeta de estado solo dicen
  **cuántos** destinatarios.
- **Una primaria por vista.** «Confirmar informe» y «Enviar al cliente» nunca conviven (§5.6).
- Tono **usted** (como el resto de Informes; Envío de soportes usa «tú», no se copia eso).

## 17. Detalle del informe: enviar al cliente

### 17.1 Tarjeta «Estado del informe» (reemplaza la tabla de §5.2)

```
┌ Estado del informe ─────────────────────────────────────────────────────────────────────────────────────┐
│ (Generado) Listo para el cliente. Revise la previa y envíelo.                    [✉ Enviar al cliente]   │
│ Generado el 5 dic 2026, 14:31 por Operador Demo · versión 2 · confirmado por …         ← única primaria  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Caso (fuente) | Chip | Frase (copy exacto) | Acción |
|---|---|---|---|
| `por_revisar`, manual | Por revisar | Revise la previa y los hallazgos. Al confirmarlo, queda listo para el cliente. | **Confirmar informe** (primaria, `informes.generar`) |
| `por_revisar`, programado | Por revisar | Lo preparó la programación {mensual} de este cliente. Revise la previa y los hallazgos y confírmelo; después, envíelo con «Enviar al cliente». Nada se envía solo. | **Confirmar informe** |
| `generado`, nunca enviado | Generado | Listo para el cliente. Revise la previa y envíelo. *(sin `informes.enviar`: «Listo para el cliente: descargue el PDF.»)* | **Enviar al cliente** (primaria, solo con `informes.enviar`) |
| `generado` con `ultimoEnvio.version < version` (D-c4) | Generado | Cambió después del último envío: el cliente tiene la versión {1}. Envíele la versión {2} si quiere que la vea. | **Enviar al cliente** |
| Envío en curso (`envio.estado = 'pendiente'`, `intentos = 0`) | **Enviando** (tono `active`, girador; `motion-safe`) | Enviando a {3 destinatarios}… Puede salir de esta página: el envío sigue. (`role="status"`) | Ninguna |
| En curso tras un fallo transitorio (`intentos ≥ 1`, `ERROR_SMTP`/`ERROR_S3`) | Enviando | El intento {2} no salió. FLITO lo intenta otra vez a las {10:50 a. m.} (intento {3} de 5). | Ninguna |
| Sondeo agotado (2 min y sigue `pendiente`) | Enviando | El envío está tardando más de lo normal. FLITO lo sigue intentando; actualice en unos minutos para ver cómo terminó. | «Actualizar» (secundario sm: relee `GET /informes/:id`) |
| `enviado` | Enviado | Enviado a {3 destinatarios} el {11 dic 2026, 10:05}. | «Reenviar» (**secundario**, ver §23) |
| `error_envio` | Error de envío | {copy del código, §17.3} Revise los destinatarios e intente de nuevo. *(códigos de PDF: «Recargue la página e intente de nuevo; si sigue igual, avise a soporte.»)* | **Reintentar envío** (primaria) |

Línea de metadatos (suma a §5.2):
- Programado: «Generado el {fecha} por la **programación {mensual}**» — enlace a `/flito/informes/programaciones` solo
  con `informes.programar`; sin él, texto plano.
- «· último envío: versión {n}, {fecha}, {hora}, a {n destinatarios}» **solo** cuando aporta: tras editar (D-c4) o en
  `error_envio` con un envío bueno anterior (D-c5, `enviado_en` se conserva). En `enviado` ya lo dice la frase.

Transiciones:
- 202 de enviar → se cierra el panel, el foco va a la tarjeta de estado (`tabIndex=-1`) y pasa a «Enviando…». **Sin
  toast** al encolar (el estado persistente va en la página, regla 13).
- Sondeo `GET /informes/:id` cada 5 s, máx. 2 min, mientras `envio.estado = 'pendiente'`. Al pasar a `enviado`:
  chip «Enviado» + toast «Informe enviado a {n} destinatarios.» (`1 destinatario` en singular). Al pasar a
  `error_envio`: la tarjeta cambia (sin toast; el aviso persistente es la tarjeta).
- Mientras hay envío en curso, el editor de hallazgos queda deshabilitado con la línea «No se pueden cambiar los
  hallazgos mientras se envía el informe.» (evita el 409 `ENVIO_EN_CURSO` de `PUT …/hallazgos`).
- Nota bajo el editor (sustituye la de §5.4 según estado):
  - `generado`: «Cambiar los hallazgos crea una versión nueva del PDF; el informe sigue «Generado».»
  - `enviado`: «Cambiar los hallazgos crea la versión {n+1} del PDF y el informe vuelve a «Generado»: el cliente se
    queda con la versión {n} hasta que le envíe la nueva.»
  - `error_envio`: «Cambiar los hallazgos crea la versión {n+1} del PDF y el informe vuelve a «Generado».»

### 17.2 Panel «Enviar al cliente» (`FlitModal lateral`, como el de modelos)

```
┌ Vehículos Demo Centro · Noviembre 2026 ────────── ✕ ┐   ← antetítulo = cliente · periodo
│ Enviar al cliente                                     │
│ ┌ (✉) Destinatarios y mensaje del último informe ──┐  │   ← de dónde sale la propuesta
│ │ que se envió a Vehículos Demo Centro. Revíselos… │  │
│ └───────────────────────────────────────────────────┘  │
│ Para                                                  │
│ [gerencia@…example ✕] [compras@…example ✕] [_______]  │   ← chips + input
│ Escriba un correo y pulse Enter o coma. Entre 1 y 10. 2/10│
│ CC (opcional)                                         │
│ [asesor.centro@flit-demo.example ✕] [__________]      │
│ Hasta 10. Reciben una copia.                     1/10 │
│ Asunto                                                │
│ [Informe de operación — Vehículos Demo Centro — 1 al…]│
│ Una sola línea.                                75/200 │
│ Mensaje                                               │
│ [Buenos días: …                                    ]  │
│ Texto sin formato. Los saltos de línea se respetan. n/5.000│
│ Adjunto                                               │
│ ┌ [doc] Informe-2026-11-01_2026-11-30.pdf ─────────┐  │
│ │       Versión 2 · 6 páginas · la misma de la previa│ │
│ └───────────────────────────────────────────────────┘  │
│ Sale desde la dirección de FLITO, que no recibe       │
│ respuestas. Si espera que el cliente le responda,     │
│ dígale en el mensaje a dónde escribir.                │
│───────────────────────────────────────────────────────│
│ [✉ Enviar al cliente]  Cancelar        3 destinatarios│
└───────────────────────────────────────────────────────┘
```

**Frase de la propuesta** (caja hundida con icono `correo`, según `propuesta.fuente`, D-c3):

| `fuente` | Copy |
|---|---|
| `programacion` | Destinatarios, asunto y mensaje de la programación {mensual} de {cliente}. Los cambios valen solo para este envío. |
| `ultimo_envio_informe` | Los mismos destinatarios y el mismo mensaje del último envío de este informe. Revíselos antes de enviarlo de nuevo. |
| `ultimo_envio_cliente` | Destinatarios y mensaje del último informe que se envió a {cliente}. Revíselos antes de enviar. |
| `plantilla` | Es el primer informe que se envía a {cliente}: escriba a quién va. *(Para vacío; asunto y mensaje con el texto por defecto)* |

Reenvío (`enviado`): `InlineAlert` info bajo la frase: «El cliente ya recibió la versión {n} el {fecha}. Se le
enviará otra vez.» Reintento (`error_envio`): la propuesta es la del último intento (`ultimo_envio_informe`), para
corregir la dirección que falló.

**Campos**

| Campo | Regla | Error en línea (`role="alert"`, foco al primero al enviar) |
|---|---|---|
| Para | Chips (§17.4). 1–10. Normaliza trim + minúsculas | Vacío al enviar: «Escriba al menos un correo en Para.» · inválido: «««x»» no es un correo válido. Corríjalo o quítelo.» · >10: «Máximo 10 correos en Para. Quite {n}.» |
| CC (opcional) | Chips. 0–10 | Igual + «««x»» ya está en Para. Un correo va solo en Para o en CC.» |
| Asunto | 1–200, una línea (pegar con saltos los cambia por espacios) | «Escriba el asunto.» |
| Mensaje | 1–5 000, texto plano | «Escriba el mensaje.» |
| Adjunto | Solo lectura: `Informe-<desde>_<hasta>.pdf` (S-c1), versión vigente | — |

`asunto` y `cuerpo` llegan **ya sustituidos** en la propuesta (así lo fija el contrato): el usuario edita texto final,
no plantilla. Por eso aquí **no** se mencionan las variables.

**Botones:** «Enviar al cliente» (primaria, icono `correo`; «Enviando…» con `ocupado`) · «Cancelar» (ghost). Al lado,
`aria-live` «{n} destinatarios» (Para + CC sin repetidos). Mientras envía, el panel no se cierra (`cierreBloqueado`).

**Estados del panel** (`GET /informes/:id/envio`):

| Estado | Qué se ve |
|---|---|
| Cargando | «Preparando el correo…» (`role="status"`) + esqueleto 360 px. Solo «Cancelar» |
| Error | `InlineAlert` danger «No pudimos cargar los destinatarios. Intente de nuevo.» + «Reintentar». Solo «Cancelar» |
| Vacío | `fuente = plantilla` (fila de arriba): Para vacío con su placeholder `nombre@empresa.com` |
| Lleno | Wireframe |
| `enCurso = true` al abrir | No se abre: la tarjeta ya muestra «Enviando…» y no hay botón. Si se abrió en paralelo y el POST da 409, ver abajo |

**Errores al enviar** (el borrador del correo **se conserva** siempre; `InlineAlert` arriba del formulario):

| Respuesta | Tono | Copy |
|---|---|---|
| 409 `ENVIO_EN_CURSO` | warn | Este informe ya se está enviando. Espere a que termine para enviarlo de nuevo. *(al cerrar, la tarjeta se refresca)* |
| 409 `VERSION_DESACTUALIZADA` | warn | El informe cambió mientras preparaba el correo y ahora va en otra versión. Revise la previa antes de enviarlo: su correo sigue aquí. |
| 409 `ESTADO_INVALIDO` | warn | Este informe cambió de estado y ya no se puede enviar así. Recargue la página. |
| 503 `CORREO_SIN_REMITENTE` (hay servidor, falta el remitente) | danger | Falta configurar el correo remitente y el informe no se envió. Pídale a un administrador que lo guarde en Envío de soportes › Configuración de envíos; mientras tanto puede descargar el PDF. |
| 503 `CORREO_NO_DISPONIBLE` (servidor de correo sin configurar) | danger | El servidor de correo no está configurado y el informe no se envió. Avise a Tecnología; mientras tanto puede descargar el PDF. |
| Otro 503 (p. ej. `no_disponible`) | danger | El correo de FLITO no está disponible ahora y el informe no se envió. Avise a soporte; mientras tanto puede descargar el PDF. |
| 404 `PDF_NO_DISPONIBLE` | danger | No encontramos el PDF de este informe y no se envió. Recargue la página; si sigue igual, avise a soporte. |
| 429 | warn | Ha enviado varios informes seguidos. Espere un minuto e intente de nuevo. |
| 400 con campo | — | Junto al campo, con el copy de la tabla de campos (posición del correo, nunca el valor del API crudo) |
| Red / 5xx | danger | No pudimos enviar el informe. Intente de nuevo: su correo sigue aquí. |

### 17.3 Copy por `errorCodigo` (tarjeta en `error_envio`)

| Código | Copy |
|---|---|
| `INTENTOS_AGOTADOS` | No pudimos entregar el correo después de 5 intentos. |
| `SMTP_RECHAZO_TAMANO` | El servidor de correo rechazó el mensaje porque el PDF es muy pesado. |
| `PDF_NO_DISPONIBLE` | No encontramos el PDF para adjuntarlo. |
| `PDF_FORMATO_INVALIDO` | El archivo guardado no es un PDF válido, así que no lo adjuntamos. |
| `VERSION_CAMBIADA` | El informe cambió antes de que saliera el correo. |
| `ERROR_SMTP` / `ERROR_S3` | Transitorios: solo se ven con el envío aún `pendiente` (fila «El intento n no salió…» de §17.1). Si llegaran con el informe en `error_envio`, mismo copy que `INTENTOS_AGOTADOS` |

Nunca se muestra el texto del servidor SMTP (no viaja: el contrato solo da el código).

### 17.4 Campo de correos en chips (pieza nueva, no del kit)

El kit no tiene un input de chips; Envío de soportes usa `textarea` separado por comas. Aquí se pidió chips porque se
revisa una lista prellenada y hay que ver **cuál** correo está mal. Se compone en `pages/informes/` (no en
`components/flit/`), con tokens del kit. Lo usan el panel de envío y el de programaciones.

- Caja con el aspecto de `flitInp` (borde `--color-border-control`, hover y `focus-within` en `--kit-azul` + sombra).
  Dentro: los chips y un `<input type="email">` sin marco propio (anular el estilo global de input).
- Chip: píldora `--color-surface-sunken`, texto 13 px, `break-all` en móvil, botón «✕» de 24×24 con `aria-label`
  «Quitar {correo} de {Para|CC}». Chip inválido: borde y texto `--flit-danger-ink` + icono `exclamacion` + texto
  oculto «(no es un correo válido)». Nunca solo color.
- Agregar: Enter, coma, punto y coma, espacio, salto de línea o salir del campo. Pegar una lista la parte.
  Un repetido no se agrega y se anuncia «{correo} ya estaba en {Para}.».
- Teclado: Backspace con el input vacío lleva el foco al «✕» del último chip; ahí Backspace/Supr lo quita y el foco
  vuelve al input.
- Debajo: ayuda a la izquierda y contador «{n} / 10» a la derecha; el error en línea va debajo.
- `aria-live="polite"`: «{correo} agregado a Para. {n} de 10.» / «{correo} quitado de Para. {n} de 10.»
- Lista con `role="list"` y `aria-label` «Correos en {Para}»; `<label for>` apunta al input; el input lleva
  `aria-invalid` y `aria-describedby` = ayuda + error.

## 18. Pestaña «Programaciones» (`/flito/informes/programaciones`)

### 18.1 Navegación

```
┌ PageHeaderCard (icono reportes) ────────────────────────────────────────────────────────────────────┐
│ Informes                                                                 [ + Nueva programación ]   │
│ FLITO prepara solo el informe de cada cliente en cada corte. Quedan por revisar: nada se envía      │
│ sin que alguien lo confirme.                                                                        │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
 INFORMES   PROGRAMACIONES                                     ← `Pestanas` del kit en modo enlace (`to`)
 ─────────  ══════════════
```

- Mismo PageSlug `flito_informes` (D-c8), sin entrada de menú. Ruta `lazy()` en `App.tsx` con la guarda de
  `informes.programaciones.gestionar`. `/programaciones` es estática: gana a `/:informeId`.
- La tira de pestañas va en las dos rutas (`/flito/informes` y `/programaciones`), **solo** con el permiso de
  programar; sin él no se pinta (una pestaña sola no aporta) y la ruta muestra `InlineAlert` info, título «No tiene
  permiso para programar informes.», texto «Puede consultar los informes en Informes. Si necesita programar uno, pídale
  el permiso a un administrador.»
- Cabecera: título «Informes» en las dos pestañas (es la misma página); la primaria cambia con la pestaña
  («Nuevo informe» / «Nueva programación»). Sin miga extra.

### 18.2 Lista

```
 (!) 2 programaciones activas no están generando informes. Revise su último resultado: cada uno dice qué corregir.
┌ card ─────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Cliente [Todos los clientes ▾]                                                                                │
│ CLIENTE              MODELO                CUÁNDO                     PRÓXIMO INFORME          ÚLTIMO RESULTADO   ⋮│
│ Concesionario Demo   Informe mensual       Mensual                    5 ene 2027, 7:00 a. m.   (Informe generado) 5 dic 2026 │
│ Norte                completo              Día 5 de cada mes,         Periodo: Diciembre 2026  Quedó por revisar. │
│ 3 destinatarios                            7:00 a. m.                                          Ver el informe     │
│ Renting Demo         (Sin modelo válido)   Mensual                    No genera hasta que      (Sin modelo válido) 3 dic 2026 │
│ Pacífico             Era «Informe …»       Día 3 de cada mes, 7:00…   tenga un modelo.         Su modelo se eliminó. Edítela… │
│ Motos Demo Llanos    Resumen ejecutivo     Semestral …                (En pausa)               Todavía no ha generado │
│                                                                       No genera informes.      ningún informe.    │
└───────────────────────────────────────────────────────────────────────────────── 9 programaciones · ‹ 1 › ────┘
```

| Columna | Contenido |
|---|---|
| Cliente | Nombre (semibold) + «{n} destinatarios» (`destinatarios`; singular «1 destinatario»). Sin direcciones |
| Modelo | Nombre; si `modelo.valido = false`: chip warn «Sin modelo válido» + «Era «{nombre}»» |
| Cuándo | Frecuencia («Mensual») + regla legible (tabla abajo) |
| Próximo informe | `proximoCorte`: «{5 ene 2027}, {7:00 a. m.}» + «Periodo: {Diciembre 2026}» (un día: «11 dic 2026»). Pausada: chip neutral «En pausa» + «No genera informes.» · Sin modelo válido: «No genera hasta que tenga un modelo.» |
| Último resultado | Chip + fecha del corte + frase (§18.3) + «Ver el informe» (enlace) si hay `ultimoInformeId` |
| ⋮ | `MenuFila` «Acciones de la programación de {cliente}»: Editar · Pausar / Reanudar (motivo visible: «Empieza en el próximo corte; no genera los que pasaron en pausa.») · Eliminar (peligro) |

Toda la fila abre el panel de edición. Orden: cliente A→Z (supuesto S-C1). 25 por página.

**Regla legible** (también en el resumen del panel; hora con el formato de `horaLarga` de envíos):

| Frecuencia | Copy |
|---|---|
| diaria | Todos los días, 6:00 a. m. |
| mensual | Día 5 de cada mes, 7:00 a. m. |
| trimestral | Día 10 de enero, abril, julio y octubre, 8:00 a. m. |
| semestral | Día 15 de enero y julio, 9:00 a. m. |
| anual | Día 5 de enero de cada año, 7:00 a. m. |

En medio de una frase va en minúscula («…({día 5 de cada mes, 7:00 a. m.})»).

### 18.3 «Último resultado» (copy por `ultimoResultado`)

| Código | Chip (tono) | Frase |
|---|---|---|
| `null` | — | Todavía no ha generado ningún informe. |
| `generado` | Informe generado (success) | Quedó por revisar. + «Ver el informe» |
| `ya_generado` | Ya estaba generado (neutral) | El informe de ese periodo ya existía: no se creó otro. + «Ver el informe» |
| `sin_datos` | Sin datos (neutral) | El cliente no tuvo operación en ese periodo: no se generó informe. |
| `cliente_sin_datos_fiscales` | Cliente sin datos fiscales (warning) | Falta el documento o el nombre del cliente. Complételos en Clientes. |
| `cliente_no_disponible` | Cliente no disponible (danger) | El cliente ya no existe en FLITO. Elimine esta programación. |
| `sin_modelo` | Sin modelo válido (warning) | Su modelo se eliminó. Edítela y elija otro para que vuelva a generar. |
| `error_transitorio` | No se pudo generar (warning) | Falló por un problema temporal. FLITO lo vuelve a intentar solo. |
| `cortes_omitidos` | Cortes sin generar (warning) | FLITO estuvo detenido y no generó algunos cortes. Para esos periodos use «Nuevo informe». |

«Generado» en success aunque el informe esté «Por revisar»: el resultado del **corte** fue bueno; la frase dice que
falta revisar.

**Aviso de atención** (warn, sobre la lista; solo si hay ≥ 1 y la lista cargó): «1 programación activa no está
generando informes.» / «{n} programaciones activas no están generando informes.» + «Revise su último resultado: cada
uno dice qué corregir.» Cuenta las activas con `sin_modelo`, `cliente_sin_datos_fiscales`, `cliente_no_disponible` o
`cortes_omitidos`. Ver N-c2.

### 18.4 Estados de la lista

| Estado | Copy |
|---|---|
| Cargando | Esqueleto de `DataTable`; el filtro sigue usable |
| Error | «No pudimos cargar las programaciones. Intente de nuevo.» + Reintentar; sin aviso de atención |
| Vacío | «Todavía no hay programaciones.» / «Cree una para que FLITO prepare el informe de un cliente en cada corte. Usted lo revisa y lo envía.» + «Nueva programación» (secundario sm) |
| Sin resultados (filtro de cliente) | «Este cliente no tiene programaciones.» / «Cree una con «Nueva programación» o quite el filtro.» + «Limpiar filtro» |
| Lleno | §18.2 |

Filtro: solo **Cliente** (el combobox de Informes con «Todos los clientes»), en el body de `POST /programaciones/buscar`.
Modelo y activa existen en el contrato pero no se ofrecen: con decenas de filas, la columna basta.

### 18.5 Panel de alta / edición (`FlitModal lateral`, antetítulo «Programación de informes»)

```
┌ Programación de informes ───────────────────── ✕ ┐
│ Nueva programación                                │
│ Cliente            [Elija un cliente…        ▾]   │   (edición: texto fijo + «El cliente no se cambia…»)
│ Solo aparecen los clientes activos.               │
│ Modelo             [Elija un modelo…         ▾]   │
│ Solo aparecen los modelos que permiten programación.│
│ Cuándo se genera                                  │
│ Frecuencia [Mensual                          ▾]   │
│ Día [5 ▾]  Del 1 al 28.   Hora [7:00 a. m. ▾]     │   (Día no existe en «Diaria»)
│ ┌ resumen (hundido, aria-live) ─────────────────┐ │
│ │ Día 5 de cada mes, 7:00 a. m.                 │ │
│ │ Cada informe cubre el mes anterior completo.  │ │
│ │ Primer informe: 5 ene 2027, 7:00 a. m., con   │ │
│ │ el periodo diciembre 2026.                    │ │
│ │ No genera informes de periodos que ya pasaron:│ │   ← D-c12
│ │ para esos, use «Nuevo informe».               │ │
│ │ Cada informe queda «Por revisar»: nada se     │ │   ← D-c1
│ │ envía al cliente sin que alguien lo confirme  │ │
│ │ y lo envíe.                                   │ │
│ └───────────────────────────────────────────────┘ │
│ ───────────────────────────────────────────────── │
│ Al enviar cada informe, «Enviar al cliente» se    │
│ abre con estos datos. Se pueden cambiar entonces. │
│ Para [chips]          CC (opcional) [chips]       │
│ Asunto [Informe de operación — {cliente} — {periodo}]│
│ Así se verá: Informe de operación — Concesionario │
│ Demo Norte — 1 al 31 de diciembre de 2026  56/200 │
│ Mensaje [plantilla …]                    n/5.000  │
│ En el asunto y el mensaje puede usar {cliente},   │
│ {periodo}, {desde} y {hasta}: FLITO las cambia…   │
│ ───────────────────────────────────────────────── │
│ Activa                                   (●──)    │
│ Apagada, no genera informes hasta que la vuelva…  │
│ ───────────────────────────────────────────────── │
│ [ Crear programación ]  Cancelar                  │
└───────────────────────────────────────────────────┘
```

| Campo | Control | Ayuda | Error en línea |
|---|---|---|---|
| Cliente | Combobox de Informes (activos). En edición, texto fijo + «El cliente no se cambia. Para otro cliente, cree otra programación.» | Solo aparecen los clientes activos. | Vacío: «Elija el cliente.» · 422 `CLIENTE_SIN_DATOS_FISCALES` (D-c7): «Este cliente no tiene documento o nombre registrados, y el informe los lleva en la portada. Complételos en Clientes antes de programarlo.» + botón «Abrir Clientes» (solo con `hasPage('clients')`) |
| Modelo | `FlitSelect` con los modelos vigentes con `permiteProgramacion` | Solo aparecen los modelos que permiten programación. | Vacío: «Elija el modelo del informe.» · 422 `MODELO_NO_PROGRAMABLE`: «Este modelo ya no permite programación. Elija otro o actívela en Modelos de informe.» · Edición con modelo inválido (al abrir, sin esperar al guardar): «El modelo de esta programación se eliminó. Elija otro para que vuelva a generar informes.» |
| Frecuencia | `FlitSelect`: Diaria · Mensual · Trimestral · Semestral · Anual (defecto Mensual) | En el resumen: qué cubre cada corte | 409 `PROGRAMACION_DUPLICADA` (D-c6): «{Cliente} ya tiene una programación {mensual} con el modelo «{modelo}». Edítela en lugar de crear otra.» |
| Día | `FlitSelect` 1–28 (defecto 5); oculto en Diaria | Del 1 al 28. | — (el select no permite otro valor) |
| Hora | `FlitSelect` 0–23 como «7:00 a. m.» (defecto 7) | Hora de Colombia. | — |
| Para / CC | Chips §17.4 | Para: «Escriba un correo y pulse Enter o coma. Entre 1 y 10.» · CC: «Hasta 10.» | Igual que §17.2 |
| Asunto (plantilla) | Input 1–200 | «Así se verá: {asunto sustituido con el cliente elegido y el periodo del primer corte}» (sin cliente: «Una sola línea.») + contador | «Escriba el asunto.» · «{mes} no es una variable válida. Use {cliente}, {periodo}, {desde} o {hasta}.» |
| Mensaje (plantilla) | Textarea 1–5 000 | «Texto sin formato. Los saltos de línea se respetan.» + contador | «Escriba el mensaje.» · variable inválida (mismo copy) |
| Activa | `FlitSwitch` (defecto encendida) | Apagada, no genera informes hasta que la vuelva a encender. | — |

- Valores por defecto de asunto y mensaje: `ASUNTO_INFORME_POR_DEFECTO` y `CUERPO_INFORME_POR_DEFECTO` del contrato
  (ver la propuesta de copy en N-c4).
- Resumen en edición: «Próximo informe: …»; si cambió frecuencia/día/hora: «Primer informe: …» + `InlineAlert` info «Al
  cambiar la frecuencia, el día o la hora, la programación empieza de nuevo desde el próximo corte.» (`vigenteDesde`).
- Botones: «Crear programación» / «Guardar cambios» (primaria; «Guardando…») · «Cancelar». Éxito: cierra, foco al
  disparador, toast «Programación creada. Primer informe: {5 ene 2027, 7:00 a. m.}.» / «Programación guardada.».
- Red/5xx: `InlineAlert` danger arriba del panel «No pudimos guardar la programación. Intente de nuevo.» (lo escrito
  se conserva). Error al leer `GET /programaciones/:id` al abrir la edición: mismo patrón que §17.2 «No pudimos cargar
  la programación. Intente de nuevo.» + Reintentar.
- **Ningún modelo programable:** en lugar del select, `InlineAlert` info título «Ningún modelo permite programación.»
  + «Para programar un informe, active «Permite programación» en un modelo.» + enlace «Ir a Modelos de informe» (con
  `informes.modelos.gestionar`). «Crear programación» sigue visible y el envío marca el error del campo.

Pausar / reanudar (⋮, `PUT` con `activa`): toasts «Programación en pausa. No generará informes hasta que la reanude.» /
«Programación reanudada. Próximo informe: {fecha}, {hora}.». Error: toast «No pudimos cambiar la programación.
Intente de nuevo.» con Reintentar.

Eliminar (`FlitModal`, icono papelera): título «¿Eliminar esta programación?» · «**{Cliente}** deja de tener el
informe {mensual} «{modelo}» ({día 5 de cada mes, 7:00 a. m.}).» · «Los informes que ya generó no cambian y siguen en
la lista.» · «Eliminar programación» (`alerta`; «Eliminando…») · «Cancelar». Toast «Programación eliminada.». Error:
`InlineAlert` danger en el modal «No pudimos eliminar la programación. Intente de nuevo.».

## 19. Lista de informes y «Su día» (coherencia)

- **Lista (§3):** el filtro Estado suma «Enviado» y «Error de envío» (la maqueta ya lo mostraba en `lista-c`). Los
  chips de §3.3 no cambian. La tira de pestañas de §18.1 va bajo la cabecera.
- **«Programado»:** se mantiene como **segunda línea de texto** en la columna «Generado» (donde va la persona), no como
  chip: un segundo chip junto al de Estado competiría con él. Ya es así en producto (`FlitoInformes.tsx`).
- **Aviso «Hay n por revisar»:** sin cambios (N4). Cubre los programados porque nacen «Por revisar» (D-c2: la única
  señal está en la app).
- **«Su día» (Cliente 360):** una fila «FLITO lo hace» por programación **diaria, activa y con modelo válido** de las
  compañías del alcance (§4.4 del diseño). Copy:
  ```
  6:00   Preparar el informe diario «Resumen ejecutivo» para revisar          (FLITO lo hace)
         Lo configura Programaciones de informes · Demo Norte Renting
  ```
  «Programaciones de informes» es enlace a `/flito/informes/programaciones` solo con `informes.programar` (como
  «Envío de soportes» con su permiso); sin él, texto plano. La tarea dice «para revisar» a propósito: FLITO prepara,
  no envía (D-c1). Ver N-c3 (hoy el diseño fija «Informe diario · {modelo}» y producto pinta otra segunda línea).
  Programaciones mensuales o más largas no pintan fila (no son diarias).

## 20. Responsive, tema oscuro y accesibilidad de (c)

- **375 px:** los dos paneles laterales ocupan el ancho (`max-w-[min(30rem,100vw)]`); los chips envuelven y un correo
  largo parte con `break-all`; Día y Hora van en dos columnas bajo Frecuencia. La lista de programaciones pasa a
  tarjetas del `DataTable`. Verificado sin desborde (`scrollWidth` 365 ≤ 375) en panel de envío, detalle con error,
  lista y panel de programaciones.
- **Tarjeta de estado < lg:** acción a todo el ancho bajo la frase (como «Confirmar»).
- **Tema oscuro:** solo tokens (`--flit-danger-ink`, `--color-surface-sunken`, `--kit-azul`); capturado.
- **Foco:** detalle: miga → Descargar PDF → **Enviar al cliente / Reenviar / Reintentar envío** → previa → hallazgos.
  Panel de envío: (frase) → Para → ✕ de cada chip → CC → Asunto → Mensaje → Enviar → Cancelar; al cerrar, foco al
  disparador (`restoreFocusRef`); tras enviar, foco a la tarjeta de estado. Programaciones: pestañas → Nueva
  programación → Cliente → filas/⋮ → paginación. Panel: Cliente → Modelo → Frecuencia → Día → Hora → Para → CC →
  Asunto → Mensaje → Activa → Crear → Cancelar.
- **Anuncios:** «Enviando…», el resumen del corte y los contadores con `aria-live`/`role="status"`; los errores con
  `role="alert"`; fieldsets con `legend` («Cuándo se genera»; «Correo propuesto» oculto).
- **Movimiento:** el girador del chip «Enviando» va con `motion-safe:`.

## 21. Maqueta (c)

Misma carpeta y mismo arranque que §12 (`npx vite --config docs/ux/maquetas/epica-14911-informes/vite.config.mts
--port 5192 --strictPort`). Archivos nuevos: `EnviarInforme.tsx`, `Programaciones.tsx`; extendidos: `DetalleInforme.tsx`,
`ListaInformes.tsx`, `SuDia.tsx`, `piezas.tsx` (`CampoCorreos`, `AyudaConContador`, `PESTANAS_INFORMES`), `mocks.ts`,
`main.tsx`. Datos ficticios con dominios `.example`. Tipos verificados con el `tsconfig` de `apps/web` (exit 0).
`&permisos=lectura` quita también enviar y programar.

| `?vista=` | Qué muestra |
|---|---|
| `informe-generado` · `informe-enviado` · `informe-error-envio` · `informe-editado-tras-envio` | Tarjeta de estado: listo para enviar · enviado (Reenviar) · error (Reintentar) · cambió tras el envío |
| `informe-enviando` · `informe-reintentando` · `informe-enviando-tarde` | Envío en curso · tras un fallo transitorio · sondeo agotado |
| `informe-programado-por-revisar` · `informe-programado-generado` | Programado por revisar · programado confirmado |
| `enviar` · `enviar-programacion` · `enviar-primero` · `enviar-reintento` | Panel con propuesta del último envío al cliente · de la programación · plantilla (Para vacío) · reintento |
| `enviar-errores` · `enviar-cargando` · `enviar-error` · `enviar-503` · `enviar-version` | Errores en línea (chip inválido, asunto vacío) · cargando · error al leer · correo no disponible · versión desactualizada |
| `programaciones` · `programaciones-cargando` · `programaciones-error` · `programaciones-vacio` | Lista y sus estados |
| `programacion-nueva` · `programacion-editar` · `programacion-duplicada` · `programacion-sin-datos-fiscales` · `programacion-sin-modelo` · `programacion-eliminar` | Panel y modal |
| `su-dia-c` | «Su día» con la fila del informe diario |

En la maqueta «Enviar al cliente» funciona: encola, muestra «Enviando…» y a los 4 s pasa a «Enviado» con toast.

Capturas (`captura-c-*.png`, 1366×768 salvo `-movil` = 375×812; `-oscuro` en tema oscuro): `enviar`,
`enviar-errores`, `enviar-errores-oscuro`, `enviar-primero`, `enviar-movil`, `informe-generado`, `informe-enviando`,
`informe-reintentando`, `informe-error-envio`, `informe-error-envio-oscuro`, `informe-error-envio-movil`,
`informe-editado-tras-envio`, `informe-programado-por-revisar`, `programaciones`, `programaciones-filas`,
`programaciones-oscuro`, `programaciones-movil`, `programaciones-movil-filas`, `programaciones-vacio`,
`programacion-nueva`, `programacion-nueva-movil`, `programacion-duplicada`, `programacion-sin-modelo`, `su-dia`.

## 22. Notas para `danny` / `jiwoon` (contrato, no producto)

- **N-c1. Propuesta ya sustituida.** El panel edita texto final: `propuesta.asunto/cuerpo` llegan sustituidos (así
  está en shared-types). Las plantillas con variables solo aparecen en el panel de programaciones.
- **N-c2. Conteo de atención.** El aviso de §18.3 necesita el total de programaciones activas con resultado que pide
  acción, **sin** filtros, como `porRevisar` (N4). `PaginaProgramaciones` no lo trae hoy. Si no se suma
  (`requierenAtencion: number`), `jiwoon` **omite el aviso** (contarlo sobre la página de 25 mentiría); la columna
  sigue diciéndolo fila a fila.
- **N-c3. «Su día».** Texto de la tarea que arma `listarRutina`: propuesta «Preparar el informe diario «{modelo}» para
  revisar» (el diseño §4.4 dice «Informe diario · {modelo}»). Segunda línea en producto: hoy `SuDiaOperaciones.tsx`
  pinta «Lo configura una programación de informes · {compañía}» sin enlace; propuesta «Lo configura **Programaciones
  de informes** · {compañía}» con enlace condicionado al permiso. Excluir pausadas y sin modelo válido (si no, la fila
  «FLITO lo hace» mentiría).
- **N-c4. Cuerpo por defecto.** `CUERPO_INFORME_POR_DEFECTO` en shared-types dice «Si tiene alguna pregunta, con gusto
  la atendemos.», pero el remitente no recibe respuestas (D-c10, sin Reply-To): el cliente respondería a un buzón
  muerto. Copy propuesto:
  ```
  Buenos días:

  Adjuntamos el informe de operación de {cliente} del {periodo}. Ahí encuentra los indicadores del periodo, los tiempos de servicio por tipo de trámite y nuestros hallazgos y recomendaciones.

  Si tiene preguntas, escríbale a su asesor de FLIT: este correo no recibe respuestas.

  Cordialmente,
  Equipo de Operaciones FLIT
  ```
  (Con `{periodo}` = «1 al 30 de noviembre de 2026», «del {periodo}» se lee bien; «correspondiente al periodo 1 al 30…»
  no.) Ojo: «tiempos de servicio por tipo de trámite» supone un modelo con esa sección; si se prefiere neutro, quitar
  esa frase. Es solo copy: si no se adopta, la UI usa la constante tal cual.
- **N-c5. `{desde}` / `{hasta}`.** La línea «Así se verá» de la maqueta los pinta como «1 nov 2026». El formato real
  lo fija `renderPlantilla` del API; la UI debe reutilizar el mismo formato (o no previsualizar esas dos variables).
- **N-c6.** El 409 `PROGRAMACION_DUPLICADA` idealmente trae el id de la existente, para un futuro «Abrir esa
  programación». No se diseña ahora.
- **N-c7. Sondeo.** Mientras `envio.estado = 'pendiente'`: `GET /informes/:id` cada 5 s, máx. 2 min, parar al
  desmontar; no recargar el PDF si la versión no cambió.

## 23. Decisiones y descartes de (c)

| Decisión | Descarte | Por qué |
|---|---|---|
| Panel lateral para enviar | Modal centrado · sección fija en el detalle | El formulario es largo para un modal centrado; una sección fija añadiría otro bloque permanente a una página que ya tiene previa + hallazgos. Mismo patrón que el panel de modelos |
| En `enviado`, «Reenviar» **secundario** | Primaria (como dice §5.6) | En `enviado` no queda trabajo pendiente: una primaria invitaría a reenviar por inercia. En `generado` y `error_envio` sí es la acción que falta y va primaria |
| Sin toast al encolar; toast al llegar | Toast «Enviando…» | El estado en curso es persistente: va en la tarjeta (regla 13). El toast avisa del desenlace, que puede llegar con la persona en otra parte de la página |
| Hallazgos bloqueados con envío en curso, con motivo | Dejar editar y mostrar el 409 | Evita un error que la UI puede prever |
| Chips para Para/CC | `textarea` por comas (Envío de soportes) | Se revisa una lista prellenada y hay que ver qué correo falla; con chips el inválido se marca en su sitio. Coste: una pieza nueva en `pages/informes/` |
| Pestañas dentro de Informes | Página/menú propio | D-c8 |
| Resumen del corte en vivo con D-c1 y D-c12 escritos | Solo ayuda bajo los campos | Las dos reglas que más sorprenden (no retroactiva, nada sale sola) se leen justo donde se decide |
| Día y hora como selects | Input numérico · `type=time` | 1–28 y horas en punto (`hora 0..23`): un select no deja escribir valores imposibles |
| «Programado» como texto en la lista | Chip | Ver §19 |
| Filtro solo por cliente en Programaciones | Filtros de modelo y activa | Pocas filas; la tabla ya los muestra |

## 24. Supuestos (no cambian comportamiento) y preguntas

- **S-C1** Programaciones ordenadas por cliente A→Z, 25 por página.
- **S-C2** Defectos del alta: Mensual, día 5, 7:00 a. m., activa.
- **S-C3** El sondeo se corta a los 2 min (diseño §4.6) y ofrece «Actualizar».

Preguntas que cambian el producto: **ninguna nueva**. Las de copy y contrato van como notas N-c2 a N-c4 (deciden
`danny`/David sin cambiar comportamiento; si no se adoptan, la UI tiene su salida escrita).
