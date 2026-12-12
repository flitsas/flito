# UX — Informes a clientes y «Su día en Operaciones» (Épica #14911, PR b)

Modo **full**: dos páginas nuevas (`/flito/informes`, `/flito/informes/modelos`), una página de detalle
(`/flito/informes/:id`), un formulario nuevo (`/flito/informes/nuevo`) y una tarjeta nueva en la ficha Cliente 360.
Módulo **FLITO** (`flito-informes` y `flito-clientes-360`). No toca módulos legacy.

- Fuentes: `docs/diseno/epica-14911-clientes-360-informes.md` §2.8, §3 y §7 · oficio `docs/ux/_principios-flito.md` ·
  doc anterior `docs/ux/epica-14911-ficha-360.md` (estilo, decisiones P1–P5).
- Maqueta descartable: `docs/ux/maquetas/epica-14911-informes/` (§12). Capturas `captura-*.png` en la misma carpeta.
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
