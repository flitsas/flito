# UX — Cliente 360 (Épica #14911, PR a · ficha de solo lectura)

Módulo: **FLITO** (nuevo, `flito-informes`, solo lectura). No toca módulos legacy (`soat`, `tramites`, `liquidacion`).
Público: **operador interno de Operaciones (rol `admin`)**, no el cliente. Análogas del mismo público: la Torre
interna (`apps/web/src/pages/torre/Torre360.tsx`) y la torre del cliente (`apps/web/src/components/torre-cliente/*`),
de donde salen casi todas las piezas.

Maqueta descartable **v4 (vigente)**: `docs/ux/maquetas/epica-14911-ficha-360/` — React con el shell y el kit
**reales** de `apps/web/src` (ver §13). Las maquetas v1 (HTML, borrada) y v2/v3 (mismo sitio, sobrescritas) quedan
superadas.

---

## Revisión v4 — 2026-12-11 (manda sobre todo lo anterior)

Aplica las decisiones de David del 2026-12-11. **Este documento ya está reescrito en v4**: lo que no aparece aquí de
las revisiones v2/v3 está superado (resumen en §14, Historial).

### Decisiones de David aplicadas

| # | Decisión | Cómo queda |
|---|---|---|
| 1 | Ruta y nombre | Página `/flito/clientes-360`, ítem **«Cliente 360»** en la sección Operaciones. Miga **Inicio › Cliente 360**. Cabecera de página «Cliente 360» (no cambia al elegir cliente). |
| 2 | «Su día en Operaciones» se queda | Tarjeta al final de la ficha, diseñada para servir a los dos orígenes posibles (§6.8). Origen pendiente: pregunta P1. |
| 3 | «Lo que vería el cliente» sale | Movido a la Épica #14682. Fuera de la maqueta y del doc. |
| 4 | «Quién radica» = gestores con nombre | Barras por gestor + «Sin gestor» (en gris). Cada cifra abre el detalle. El detalle proyecta la columna **Gestor**. |
| 5 | Alertas = las 7 de la torre del cliente | `BloqueAlertas` real (Borradores abandonados · Radicados sin respuesta del organismo · SOAT por vencer · SOAT sin soporte · Impuestos sin soporte · Aprobados sin soporte de pago · Trámites retenidos) con «Ver cuáles →» que abre el `PanelDetalle` real. Las alertas *proxy* de la v3 (placas revocadas, pagos en anulados, logística sin sincronizar, % anulados, facturación cerrada) salen. |
| 6 | Flota omitida | No hay sección Flota. El impuesto no tiene vencimiento (el comprobante no trae vigencia): no se muestra ninguna fecha de impuesto en ninguna parte. |
| 7 | Salud calculada | Punto verde/naranja/rojo = **peor severidad de sus 7 alertas** de hoy. Siempre con texto: «Al día» / «Requiere atención» / «Con alertas críticas». |
| 8 | Selector de cliente | Tira de tarjetas **ordenadas por alertas**. Cuando no caben, la tira muestra los primeros y aparece el combobox **«Más clientes (n)»** con el resto, cada opción con su resumen («Autoland · 2 críticas, 1 atención» / «Al día»). Maqueta con 22 clientes ficticios. |
| 9 | Supuestos | Ver «Supuestos» abajo (S1–S3 son los que pidió declarar). |

### Respuesta a las 8 preguntas de la Revisión v3

1. **«Su día en Operaciones»: ¿lista editable, catálogo fijo o ilustrativa? ¿Entra?** → **Entra** (decisión 2). El
   origen sigue abierto: es la pregunta P1 de esta revisión.
2. **«Lo que vería el cliente»: ¿se queda, se quita u otra épica?** → **Sale**: Épica #14682 (decisión 3).
3. **«Quién radica»: ¿nombres de gestores o canal?** → **Gestores con nombre** + «Sin gestor» (decisión 4). El corte
   por canal de la v2 (C-3) queda descartado.
4. **Alertas propias de la cuenta vs. las 7 de la torre** → **Las 7 de la torre del cliente**; las propias salen
   (decisión 5).
5. **¿Se amplía el motor (fugas, etapas unificadas, importes, serie diaria)?** → **No** (supuesto S1): solo etapas y
   estados que ya existen; sin fugas anulado/revocado/abortado ni importes. La serie de aprobaciones ya existe en el
   motor (tendencia por día/semana/mes).
6. **Flota, concesión y periodo: ¿se descartan o vuelven?** → **Flota omitida** (decisión 6). **Periodo Desde/Hasta y
   alcance por concesión vuelven** como en la v2 (supuestos S2 y S3).
7. **Salud: ¿regla calculada o etiqueta de Operaciones?** → **Calculada** por la peor severidad de sus alertas
   (decisión 7).
8. **Tira con 40+ clientes** → **Orden por alertas + combobox con el resto** y resumen de alertas por opción
   (decisión 8).

### Supuestos (no confirmados por David; la maqueta los aplica)

- **S1 — Línea de vida y KPIs solo con lo que tiene el motor.** La línea de vida son los **trámites creados en el
  periodo según su estado de hoy**, con los estados del flujo que ya conoce la torre: Borrador → Enviado a OT →
  Asignado → Entregado → Aprobado (`creados` + corte `flit_estado`). Los **rechazados** van en una línea aparte
  (origen existente `rechazados_de_creados`). **No** se pintan anulados, abortados ni revocados, y el texto lo dice
  («Los anulados y abortados no se muestran.»), porque la suma de las columnas no cuadra con «creados». **Sin
  importes**: SOAT e impuestos se cuentan, no se suman en pesos.
- **S2 — Periodo.** Se mantiene `PeriodoTorreCliente` (Desde/Hasta + atajos Este mes · Mes anterior · Últimos 6 meses
  · Este año; tope 24 meses), por defecto **Este mes** (el default del motor). Solo afecta a «Operación del periodo».
  La tira de clientes, la cabecera, las alertas y «Su día» son **foto de hoy** y no cambian con el periodo.
- **S3 — Concesión.** Como en la v2 (ADR-0054, Épica #14821): el padre **incluye a sus hijas** en todos los bloques,
  alertas incluidas; segmentado **Alcance** («Toda la concesión (n)» · «Solo {padre}») solo en el padre; la hija es de
  un nivel y enlaza a su padre. Marca Blanca no es concesión.
- **S4 — «Quién radica» = gestor del trámite.** Es el corte `gestor` del motor sobre los creados del periodo
  («Persona que gestiona el trámite. «Sin gestor» = no tiene uno registrado»). El motor **no** tiene «quién hizo la
  radicación» (`radicados_de_creados` solo corta por organismo). Ver P3.
- **S5 — Orden de la tira y del combobox.** Críticas ↓ · alertas abiertas (críticas + atención) ↓ · trámites
  afectados (suma de las 7 cifras) ↓ · nombre A→Z. Con alcance «concesión» (el padre suma a las hijas).
- **S6 — Hijas fuera de la tira.** Sus alertas ya cuentan en el padre; ocuparían dos puestos con los mismos problemas.
  Sí están en el combobox con «Hija de {padre}». Ver P2.
- **S7 — Ruta de producto** `/flito/clientes-360/:companiaId` (id opaco de la compañía, el mismo que usa la torre). La
  confirma `architecture-agent`.

### Preguntas abiertas para David (cambian producto)

- **P1 — Origen de «Su día en Operaciones».** La tarjeta sirve a las dos opciones; cambia de dónde salen las filas,
  si hay edición y el copy del vacío.

  | | A. Rutina derivada de automatizaciones reales | B. Lista editable por Operaciones |
  |---|---|---|
  | Qué se ve | Tareas programadas de FLITO para el cliente («FLITO lo hace») + tareas manuales registradas («Operaciones») | Lo que Operaciones escribió (hora/frecuencia, tarea, quién la hace) |
  | A favor | Siempre cierta; con el tiempo puede mostrar «Hecho 8:02 / Pendiente / Falló» de hoy | Se puede usar desde el día 1 para todos los clientes; refleja acuerdos que no están en el sistema |
  | En contra | Hoy casi ningún cliente tiene automatizaciones: la mayoría vería el vacío | Se desactualiza; exige un editor (pantalla nueva) y contradice «solo lectura» del PR (a) |
  | Vacío | «Todavía no hay una rutina registrada para este cliente.» + «Aparecerá aquí cuando FLITO tenga tareas programadas para este cliente.» | «Todavía no hay una rutina registrada para este cliente.» + «Operaciones puede escribirla en la configuración del cliente.» |

  La maqueta muestra solo la primera línea del vacío, común a las dos.
- **P2 — Hijas en la tira.** Propuesta (S6): fuera de la tira, dentro del combobox. Alternativa: tratarlas como un
  cliente más (más visibles, pero repiten las alertas del padre y empujan fuera a otros clientes).
- **P3 — «Quién radica» con el dato del gestor.** ¿Vale que el título diga «Quién radica» cuando el dato es el gestor
  asignado al trámite (S4)? Si se quiere *quién hizo la radicación*, es un corte nuevo del motor.
- **P4 — (sigue de la v1) Acceso desde Clientes:** ¿se añade en (a) «Ver Cliente 360» en el menú de la fila de
  `Clients.tsx`? Toca otra pantalla.
- **P5 — (sigue de la v1) Informes (bloque b) en (a):** propuesta, nada en (a) (ni botón deshabilitado ni
  «Próximamente»); en (b), «Nuevo informe» será la única primaria de la cabecera de la ficha.

### Fuera de esta ficha, a propósito

«Lo que vería el cliente» (#14682), Flota, alertas propias de la cuenta, importes en pesos, fugas
anulado/revocado/abortado, chat/WhatsApp, la nota «Qué hace falta en FLITO» y el pie «Demo preparado por…» de la demo.

---

## 1. Problema y público

**Quién:** operador de Operaciones (rol `admin`). Vista interna: se permite vocabulario interno (organismo,
radicación, gestor) y nombres de gestores, pero no jerga de trastienda (ids, «tenant», estados crudos).

**Qué vino a hacer:** saber **qué cliente está peor hoy** y, abierto uno, **qué está en riesgo y cómo va su
operación**, antes de llamarlo o escalar algo. Hoy eso exige abrir Torre, Gestión Trámites y Clientes con filtros.

**Qué se ve primero:** la tira de clientes ordenada por alertas (quién necesita atención) y, en la ficha, las
**alertas de hoy**; después, la operación del periodo; al final, su rutina.

**Reglas que limitan la interacción**
- Solo lectura. Ningún control de la página muta datos. Una sola acción primaria: **no hay** en (a) (ver P5).
- Concesión (S3).
- Sin PII en la URL: el path lleva el id interno de la compañía, nunca NIT ni razón social. La búsqueda del combobox
  filtra en el cliente la lista ya cargada (nunca query string).
- Sin inventar cifras: lo que no se puede calcular es «—» con motivo, nunca 0.

## 2. Navegación

```
Menú › Operaciones › Cliente 360          (ítem nuevo; PageSlug nuevo, p. ej. `flito_cliente_360`)
  /flito/clientes-360                     → tira + vacío «elija un cliente»
  /flito/clientes-360/:companiaId         → tira + ficha de ese cliente
```

- Elegir un cliente (tarjeta o combobox) cambia la ruta con `replace` y repinta la ficha; la tira y el combobox
  siguen donde estaban. El foco **no se mueve** (queda en la tarjeta o vuelve al combobox); una región
  `aria-live="polite"` anuncia «Ficha de {cliente}».
- Las hijas se abren desde la cabecera del padre (enlaces) o desde el combobox; la hija enlaza a su padre.
- Toda cifra con detalle («Ver cuáles →» de alertas y KPIs, números de la línea de vida, de «Dónde opera» y de «Quién
  radica») abre el `PanelDetalle` real en la misma página (modal con búsqueda por placa en el body, 25/50/100 filas,
  «Descargar Excel»). No hay navegación de salida.

## 3. Jerarquía de la página

| Orden | Bloque | Responde | Depende de | Fuente (para arquitectura) |
|---|---|---|---|---|
| 0 | Cabecera de página `PageHeaderCard` «Cliente 360» | ¿Dónde estoy? ¿De cuándo son los datos? | — | `generadoEn` |
| 1 | **Clientes** (tira + «Más clientes») | ¿Quién está peor hoy? | hoy | por cliente: las 7 alertas (valor + severidad) y en curso hoy |
| 2 | Cabecera del cliente | ¿De quién es la ficha, cómo está, cómo opera? | hoy | compañía, etiquetas/descripción del modelo, jerarquía de concesión |
| 3 | **Alertas de hoy** (`BloqueAlertas`) | ¿Qué está en riesgo ahora? | hoy | bloque `alertas` del motor de la torre del cliente |
| 4 | **Operación del periodo**: periodo · Línea de vida · Productos y ritmo · Dónde opera · Quién radica | ¿Cómo va el trabajo? | periodo | `creados` + cortes `flit_estado`/`organismo`/`gestor`, `rechazados_de_creados`, `aprobados`, tiempo a aprobación, `soat_pagados`, `impuestos_por_estado` (pagado), tendencia de aprobados |
| 5 | **Su día en Operaciones** (chip «Hoy») | ¿Qué se hace cada día con este cliente y qué hace FLITO solo? | hoy | P1 |

Cada bloque se pide y se pinta **por separado** con sus 4 estados: un error en uno no tumba los demás.

## 4. Wireframes

### 4.1 Escritorio (≥ lg) — padre de concesión, lleno (`?vista=lleno`)

Cifras ilustrativas; las exactas son las de la maqueta.

```
Topbar real · Dock real (Operaciones activo; ítem «Cliente 360»)
┌ PageHeaderCard ─ Inicio › Cliente 360 ─────────────────────────────────────────────────────────────┐
│ (disco) Cliente 360                                                                                 │
│         Cómo va cada cliente: sus alertas, su operación del periodo y su día en Operaciones ·       │
│         actualizado hoy a las 10:42                                                                 │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
CLIENTES                                              Ordenados por sus alertas de hoy · 22 clientes
┏━━━━━━━━━━━━━━┓┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌──────────────┐┌─────
┃● Andina Movil┃│● Camiones del││● Rentacar Pac││● Motos del Va││● Vitrina Nort││● Autoland    ││● Flo…
┃3 críticas, 4 ┃│3 críticas, 4 ││2 críticas, 4 ││2 críticas, 3 ││2 críticas, 3 ││2 críticas, 1 ││1 crí…
┃187 en curso h┃│41 en curso ho││93 en curso ho││53 en curso ho││37 en curso ho││14 en curso ho││23 e…
┗━━━━━━━━━━━━━━┛└──────────────┘└──────────────┘└──────────────┘└──────────────┘└──────────────┘└─────
Más clientes (15)
[ Elija otro cliente…                                ▾ ]   (max-w-md)
┌ card ──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Andina Movilidad  [● Con alertas críticas]          Concesionario con dos compañías hijas. Por cada │
│ (Concesión)(Matrícula inicial)(SOAT + impuesto)…    matrícula: SOAT siempre, impuesto en Antioquia… │
│ ─────────────────────────────────────────────────────────────────────────────────────────────────── │
│ Concesión · incluye 2 compañías hijas: Andina Renting · Andina Leasing     Alcance (Toda la         │
│                                                                            concesión (3) | Solo …)  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
ALERTAS DE HOY                                          Lo que pide atención hoy · no depende del periodo
[4 Borradores…][6 Radicados sin resp.][9 SOAT por vencer][3 SOAT sin soporte][2 Impuestos…][1 Aprob…][3 Retenidos]
  (BloqueAlertas real: 7 columnas en xl, «Crítico/Atención», «Ver cuáles →», «¿Cómo se calcula?»)
OPERACIÓN DEL PERIODO                            Línea de vida, productos, dónde opera y quién radica
┌ PeriodoTorreCliente: Desde [01/12/2026] Hasta [11/12/2026] · Atajos (Este mes|Mes anterior|…) ─────┐
│ Se compara con el periodo anterior: 20 nov – 30 nov 2026.                                           │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Línea de vida del trámite ─ De los 604 trámites creados en el periodo, dónde están hoy. ───────────┐
│    50              19              37              81             397                               │
│  ▐████▌           ▐█▌            ▐███▌          ▐██████▌     ▐████████████▌  (Aprobado en azul fuerte)│
│  Borrador     Enviado a OT      Asignado        Entregado        Aprobado                           │
│ Rechazados por el organismo: 19          Los anulados y abortados no se muestran. Toque una cifra…  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Productos y ritmo ─ Aprobaciones, tiempos y pagos del periodo ─────────────────────────────────────┐
│ [397 aprobados ·Ver cuáles→][3,2 días mediana · 9 de cada 10 en 7][434 SOAT pagados][298 impuestos]│
│ Aprobaciones por día   ▁▃▆▅▂▁▇▆▅▆▃   - - - promedio 36/día                                          │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ Dónde opera ─────────────────────────────┐ ┌ Quién radica ───────────────────────────────────────┐
│ Itagüí     ████████████████████  285     │ │ Julián Ortiz   ███████████████████  211             │
│ Chía       ███████████           167     │ │ Natalia Gil    █████████            105             │
│ Medellín   ███████                99     │ │ Sin gestor     ████ (gris)           74             │
│ …                                        │ │ ¿Cómo se calcula? ▾                                 │
└──────────────────────────────────────────┘ └─────────────────────────────────────────────────────┘
┌ Su día en Operaciones ─ 4 de 6 tareas las hace FLITO solo. ───────────────────────────── [Hoy] ────┐
│ 8:00   Revisar los SOAT pagados ayer y sus soportes                              [FLITO lo hace]    │
│ 8:30   Pedir SOAT e impuestos de los trámites nuevos                             [Operaciones]      │
│ …                                                                                                   │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Móvil (375 px)

```
┌ Inicio › Cliente 360 ───────────┐
│ Cliente 360                     │   (≤640: sin disco — PageHeaderCard)
│ Cómo va cada cliente: …         │
└─────────────────────────────────┘
CLIENTES
┏━━━━━━━━━━━━━┓┌─────────────┐      (caben 2: mínimo 150 px por tarjeta bajo 640 px)
┃● Andina Mo… ┃│● Camiones … │
┃3 críticas,… ┃│3 críticas,… │
┗━━━━━━━━━━━━━┛└─────────────┘
Más clientes (21)
[ Elija otro cliente…        ▾ ]      (a todo el ancho)
┌ Andina Movilidad ───────────────┐
│ [● Con alertas críticas]        │
│ (chips que envuelven)           │
│ Descripción del modelo          │
│ Concesión · incluye 2 hijas: …  │
│ Alcance (Toda la… | Solo …) →   │   (segmentado con su scroll táctil)
└─────────────────────────────────┘
ALERTAS DE HOY                         (1 col; ≥420 px: 2)
┌ Línea de vida ──────────────────┐
│ 50  19  37  81  397             │   (5 columnas siempre; rótulos en 2 líneas)
│ ▌   ▏   ▌   █   ███             │
│ Borr. Env. Asig. Entr. Aprob.   │
└─────────────────────────────────┘
Productos y ritmo: KPIs 2×2 + gráfico a ancho completo
Dónde opera / Quién radica: apilados
Su día: hora arriba-izquierda; la pastilla baja bajo la tarea
```

### 4.3 Sin cliente elegido (`?vista=sin-cliente`)

Tira + combobox normales; debajo, `FlitCard` con `Vacio` (icono `empresas`): «Todavía no ha elegido un cliente.» /
«Toque un cliente de la lista de arriba para ver sus alertas, su operación y su día en Operaciones.»

## 5. Componentes (todos existentes; ningún componente nuevo de kit)

| Pieza | Componente | Path |
|---|---|---|
| Cabecera de página | `PageHeaderCard` (`icono="flito-clientes"`, miga automática «Inicio › Cliente 360») | `components/flit/PageHeaderCard.tsx` |
| Combobox «Más clientes» | `FlitField` + `FlitComboboxBuscable` (`principal` = nombre, `secundario` = resumen de alertas, `detalle` = «Hija de …» / «n en curso hoy», `chip` = salud) | `components/flit/flitPageKit.tsx`, `components/flit/FlitComboboxBuscable.tsx` |
| Alcance (solo padre) | `FiltroSegmentado` (`rotulo="Alcance"`) | `components/flit/FiltroSegmentado.tsx` |
| Salud en la cabecera, pastillas de rutina | `StatusChip` (`danger`/`warning`/`success`; rutina `success`/`neutral`) | `components/flit/StatusChip.tsx` |
| Vacíos de página | `Vacio` | `components/flit/Cargador.tsx` |
| Alertas de hoy (las 7, con sus 4 estados) | `BloqueAlertas` | `components/torre-cliente/BloqueAlertas.tsx` |
| Periodo | `PeriodoTorreCliente` | `components/torre-cliente/PeriodoTorreCliente.tsx` |
| Tarjetas de bloque, títulos, estados | `Tarjeta`, `TituloSeccion`, `ChipHoy`, `ErrorBloque`, `Esqueleto`, `VacioBloque`, `ComoSeCalcula` | `components/torre-cliente/piezas.tsx` |
| Cifras clicables | `CifraBoton`, `VerCuales` + `AbrirDetalleContexto` | idem |
| Panel de detalle | `PanelDetalle` | `components/torre-cliente/PanelDetalle.tsx` |

**Componentes de página** (los nombra `jiwoon`; en la maqueta son funciones locales de `FichaCliente360.tsx`):
`SelectorClientes` (+ `TarjetaCliente`), `CabeceraCliente`, `LineaDeVida`, `ProductosYRitmo` (+ `GraficoSerie`),
`DondeOpera`, `QuienRadica` (comparten `Barras`), `SuDia`.

**Notas para `jiwoon` / `danny`**
- `PanelDetalle` y `lib/torreClientePublica.ts` hablan hoy con rutas **públicas** (token). La página necesita la misma
  pieza contra la ruta interna autenticada de `flito-informes` (inyectar la función de consulta). Wiring, no diseño.
  La maqueta lo simula interceptando `fetch`.
- La tira **no** tiene scroll horizontal: mide su ancho (`ResizeObserver`) y calcula cuántas tarjetas caben
  (`floor((ancho + 10) / (mínimo + 10))`, mínimo 172 px; 150 px bajo 640 px). El resto va al combobox. Con todos
  cabiendo, no hay combobox.
- Si el cliente elegido no está en la tira, el combobox lo muestra como seleccionado («Grupo Cafetero Motor · 2
  atención») y ninguna tarjeta queda pulsada.
- `FlitComboboxBuscable` pinta `principal` en monoespaciada (pensado para el N.º FLIT). La maqueta lo usa tal cual
  para el nombre del cliente; no se cambia el kit en este PR.

## 6. Estados por bloque (copy final, tratamiento **usted**)

### 6.1 Página

| Estado | Qué se ve | Copy |
|---|---|---|
| Sin cliente | Tira + combobox + `Vacio` | «Todavía no ha elegido un cliente.» / «Toque un cliente de la lista de arriba para ver sus alertas, su operación y su día en Operaciones.» |
| Cliente no encontrado (404, id inválido, compañía eliminada) | Tira + combobox + `Vacio` | «No encontramos este cliente.» / «Puede que se haya eliminado o que el enlace esté incompleto. Elija otro en la lista de arriba.» |
| Cargando la ficha | Esqueleto de cabecera + esqueletos por bloque; el periodo sigue usable | `aria-label` «Cargando la ficha del cliente» |
| Sin permiso | No aparece en el menú; por URL, la guarda estándar del shell | (copy del shell) |

### 6.2 Clientes (tira + combobox)

| Estado | Qué se ve | Copy |
|---|---|---|
| Cargando | Esqueletos de 92 px, tantos como caben | `aria-label` «Cargando los clientes» |
| Error | `ErrorBloque` + Reintentar; **la ficha de la URL se sigue pintando** (`?vista=error-lista`) | «No pudimos cargar este bloque. Intente de nuevo.» |
| Vacío (ningún cliente activo) | `Vacio` en tarjeta; sin ficha | «Todavía no hay clientes activos.» / «Los clientes aparecen aquí cuando se crean en Clientes y tienen trámites en FLITO.» |
| Lleno | Tarjetas: punto + nombre · resumen de alertas · «{n} en curso hoy» (o «Sin trámites en curso»). Rótulo «Ordenados por sus alertas de hoy · {n} clientes» | Resumen: «{n} crítica(s), {n} atención» / «Al día» |
| Combobox | «Más clientes ({n})»; placeholder «Elija otro cliente…»; búsqueda «Nombre del cliente» | Sin resultados: «Ningún cliente coincide con «{texto}». Revise el nombre.» Error: «No pudimos cargar la lista de clientes.» |

### 6.3 Cabecera del cliente

| Caso | Copy |
|---|---|
| Salud | `StatusChip`: «Con alertas críticas» (danger) / «Requiere atención» (warning) / «Al día» (success). `title`: «Calculado con sus alertas de hoy: {resumen}.» / «Ninguna de sus alertas pasa su límite hoy.» |
| Independiente / Marca Blanca | Nada de concesión (lo normal no se anuncia) |
| Padre con hijas | «Concesión · incluye {n} compañías hijas: {Hija 1} · {Hija 2}» (enlaces) + `FiltroSegmentado` Alcance |
| Hija | «Pertenece a la concesión de {padre}.» (enlace) |
| Error de jerarquía | Línea `role="status"`: «No pudimos cargar la concesión de este cliente.» + «Reintentar» pequeño; el resto con alcance de un nivel |

### 6.4 Alertas de hoy

Los de `BloqueAlertas`: cargando = 7 esqueletos de 150 px; error = `ErrorBloque`; todas en 0 = «Hoy ninguna alerta
pasa su límite. Si algo se atasca, aparecerá aquí.» (`?vista=al-dia`); lleno = 7 tarjetas (las de 0 con ✓ y «Al
día.»), frases y definiciones del motor con el umbral de `TorreUmbrales`.

### 6.5 Línea de vida del trámite

| Estado | Copy |
|---|---|
| Cargando | Esqueleto de 190 px, «Cargando la línea de vida» |
| Error | `ErrorBloque` + Reintentar |
| Sin creados en el periodo | «Este cliente no tiene trámites creados en el periodo.» + botón secundario **«Ver este año»** (no aparece si ya está en «Este año») |
| Creados, pero ninguno en el flujo ni aprobado | «Ninguno de los trámites creados en el periodo sigue en el flujo ni está aprobado.» |
| Lleno | Frase: «De los {creados} trámites creados en el periodo, dónde están hoy.» (la cifra abre el detalle). Pie: «Rechazados por el organismo: {n}» · «Los anulados y abortados no se muestran. Toque una cifra para ver cuáles.» Una cifra en 0 se pinta «—» no clicable |

### 6.6 Productos y ritmo

| Estado | Copy |
|---|---|
| Cargando / Error | Esqueletos (KPIs + gráfico) / `ErrorBloque` (`?vista=error-seccion`) |
| Sin trámites | «Sin trámites en el periodo: no hay aprobaciones ni pagos que mostrar.» |
| Lleno | KPIs: «{n} · aprobados en el periodo · Ver cuáles →» · «{m} días · mediana de creación a aprobación · 9 de cada 10 en {p90} días o menos» (sin aprobados: «—» + «Sin aprobados en el periodo») · «{n} · SOAT pagados · Ver cuáles →» · «{n} · impuestos vehiculares pagados · Ver cuáles →». Gráfico «Aprobaciones por {día \| semana \| mes}» (regla del motor: ≤31 días → día, ≤183 → semana, más → mes) con línea «promedio {n}/{unidad}» y pie «Aprobaciones por {unidad}: promedio {n}, máximo {m} ({tramos}).» Sin aprobaciones: «Sin aprobaciones en el periodo.» |

### 6.7 Dónde opera · Quién radica

| Estado | Dónde opera | Quién radica |
|---|---|---|
| Frase | «Trámites creados en el periodo por organismo de tránsito» | «Trámites creados en el periodo por gestor» |
| Cargando / Error | Esqueleto 180 px / `ErrorBloque` | ídem |
| Vacío | «Sin trámites por organismo en el periodo.» | «Sin trámites con gestor en el periodo.» |
| Lleno | Barras ordenadas ↓; la cifra abre el detalle (`creados` + corte `organismo`) | Barras ↓; «Sin gestor» en gris con su cifra; detalle `creados` + corte `gestor` (`null` = Sin gestor). «¿Cómo se calcula?»: «Trámites creados en el periodo según la persona de FLIT que los gestiona. «Sin gestor» = el trámite no tiene uno registrado.» |

### 6.8 Su día en Operaciones (sirve a P1 A y B)

| Estado | Copy |
|---|---|
| Cabecera | Título «Su día en Operaciones» + `ChipHoy` («Es la situación de hoy: no depende del periodo.») |
| Cargando / Error | Esqueleto 200 px / `ErrorBloque` |
| Vacío | «Todavía no hay una rutina registrada para este cliente.» (+ segunda línea según P1) |
| Lleno | Frase «{x} de {n} tareas las hace FLITO solo.» Filas: **cuándo** (hora «8:00» o frecuencia «Lunes», «Diario») · tarea · `StatusChip` «FLITO lo hace» (success) / «Operaciones» (neutral, no es un problema). Si P1 = A, cabe una cuarta pieza opcional por fila con el resultado de hoy («Hecho 8:02» / «Pendiente» / «Falló»), que no está en la maqueta |

## 7. Interacción y feedback

- Todo control del kit trae hover sutil y foco visible; las tarjetas de cliente usan `--kit-hover` y el anillo azul
  del kit al estar pulsadas (borde 2 px + halo), no solo color de fondo.
- Sin toasts: no hay acciones con resultado puntual. Todo estado es aviso en página.
- Cambiar el **periodo** recarga solo «Operación del periodo» (esqueletos en Línea de vida, Productos y ritmo, Dónde
  opera, Quién radica); alertas y «Su día» se quedan. Cambiar el **alcance** o el **cliente** recarga todo menos la tira.
- Periodo inválido (Desde > Hasta, > 24 meses): error de campo de `PeriodoTorreCliente`, no se consulta.

## 8. Accesibilidad

- **Orden de foco:** miga → tarjetas de cliente (orden visual) → combobox «Más clientes» → enlaces de concesión →
  Alcance → «Ver cuáles →» y «¿Cómo se calcula?» de cada alerta → Desde → Hasta → atajos → cifras de la línea de vida
  → «Ver este año» (si aplica) → «Ver cuáles →» de KPIs → cifras de organismos → cifras de gestores → «¿Cómo se
  calcula?» → (panel de detalle, con su propio atrapado de foco).
- **Estructura:** una `h1` («Cliente 360»). `h2`: «Clientes», nombre del cliente, «Alertas de hoy», «Operación del
  periodo» y cada `Tarjeta` (con `aria-labelledby`); `h3` «Aprobaciones por {unidad}».
- **Tira:** `role="group" aria-label="Clientes con más alertas"`, cada tarjeta `<button aria-pressed>`; el lector oye
  «Andina Movilidad, con alertas críticas: 3 críticas, 4 atención. 187 en curso hoy».
- **Color nunca solo:** salud con texto visible en la cabecera y en el chip del combobox; en la tira, texto del resumen
  + texto para lector; severidad de alertas con la etiqueta «Crítico/Atención» de `BloqueAlertas`; «Sin gestor» se
  distingue por su nombre, no por el gris.
- **Gráficos:** barras de la línea de vida y de «Dónde/Quién» son `aria-hidden`; los datos van en texto (cifras
  clicables con `aria-label` «Ver los {n} trámites de {contexto}»). El SVG de aprobaciones lleva `role="img"` +
  `aria-label` con promedio y máximo, repetido en el pie visible.
- **Estados:** esqueletos con `role="status" aria-busy="true"` y nombre; `ErrorBloque` usa `InlineAlert` de peligro;
  `aria-live="polite"` anuncia «Ficha de {cliente}».
- **Contraste:** solo tokens del kit; chips del modelo en tinta sobre `--color-accent-soft` (no azul sobre azul). Las
  cifras clicables en azul `#557eff` caen en los pares de `scripts/contraste-waivers.json` (ADR-0050); lo demás ≥ 4.5:1.
  Revisado en claro y oscuro (`&tema=oscuro`).
- **Iconos:** decorativos (`aria-hidden`).

## 9. Responsive (< lg)

- Tira: 2 tarjetas a 375 px, más a medida que crece; nunca scroll horizontal; combobox a todo el ancho <`sm`,
  `max-w-md` desde `sm`.
- Cabecera del cliente: `flex-wrap` (nombre + salud, chips, descripción y alcance envuelven).
- Alertas: rejilla de `BloqueAlertas` (`1 · ≥420px:2 · md:4 · xl:7`).
- Línea de vida: 5 columnas siempre; rótulos centrados que parten en dos líneas.
- Productos y ritmo: KPIs `grid-cols-2 xl:grid-cols-4`; gráfico al ancho real (rótulos del eje espaciados ≥ 56 px).
- Dónde opera / Quién radica: `grid-cols-1 lg:grid-cols-2`.
- Su día: la pastilla pasa bajo la tarea <`sm`.
- Verificado en la maqueta: **sin desborde horizontal** a 375 y 1366 px en las 11 vistas.

## 10. Datos y PII (para `architecture-agent` / `william`)

- La ficha muestra datos de **compañía**, **placas** (en el detalle, igual que la torre) y **nombres de gestores**
  (personal interno de FLIT, decisión 4). No muestra propietarios, cédulas, teléfonos ni correos. Los gestores no son
  datos del titular: por la regla 16 de `AGENTS.md` no exigirían `logPiiAccess`; lo confirma `william`.
- El detalle de la ficha interna **sí** proyecta la columna «Gestor» (en la torre pública no).
- Sin PII en URL; búsqueda de cliente en el cliente sobre la lista cargada.
- Cada bloque con su sobre `{ estado: 'ok' | 'error' }` (patrón del motor) para pintar los 4 estados por sección.
- La tira necesita, para **todos** los clientes activos, las 7 alertas (valor + severidad) y «en curso hoy»: es una
  consulta por lote, no N fichas. La resuelve arquitectura (rendimiento/caché como `conCacheTablero`).

## 11. Decisiones y descartes

| Decisión | Alternativa descartada | Por qué |
|---|---|---|
| Tira sin scroll + combobox con el resto | Tira con scroll horizontal (v3) | Con 20+ clientes el scroll esconde a los que más alertas tienen y no se puede buscar |
| Tira y combobox son foto de hoy | Tira con «trámites del periodo» (v3) | El orden es por alertas (de hoy); mezclar el periodo confunde por qué un cliente va primero |
| Alertas **antes** del periodo | Periodo arriba de todo | Las alertas no dependen del periodo; ponerlas bajo el control haría creer que se filtran |
| Línea de vida en HTML (columnas con cifra clicable) | SVG con fugas (v3) | Cada cifra abre su detalle, se lee con lector y se adapta al ancho sin dibujar a mano; las fugas salen (S1) |
| «Operaciones» en la rutina como chip neutral | Chip naranja (v3) | Una tarea manual no es una alerta: el naranja competía con las alertas reales |
| Sin componente nuevo de kit | Tarjeta de cliente en el kit | Es una pieza de una sola página; si otra pantalla la pide, se promueve |
| Sin entrada a Informes en (a) | Botón deshabilitado «Próximamente» | Un control que no hace nada parece roto (P5) |

## 12. Decisiones de David sobre las preguntas abiertas (2026-12-11)

Maqueta v4 con «ok» de David; se aceptan todas las recomendaciones:
- **P1** «Su día en Operaciones»: lista editable por Operaciones + filas derivadas «FLITO lo hace» de solo lectura, en el **PR (b)**. El PR (a) no pinta la tarjeta.
- **P2** Hijas: fuera de la tira; en el combobox con «Hija de {padre}».
- **P3** «Quién radica» = gestor del trámite (corte `gestor` sobre trámites creados), con nombres.
- **P4** Enlace «Ver Cliente 360» en la fila de `Clients.tsx` (con `hasPage('flito_clientes_360')`).
- **P5** Nada de Informes en (a).

## 13. Maqueta

`docs/ux/maquetas/epica-14911-ficha-360/` — maqueta React **descartable** con el shell real (`AppShell`), el CSS de
entrada real (`apps/web/src/index.css`) y los componentes reales de `components/flit/*` y `components/torre-cliente/*`.
`authStub.tsx` sustituye `lib/auth.tsx` (administrador ficticio); `main.tsx` inyecta el ítem «Cliente 360» en el menú e
intercepta `fetch` para el panel de detalle. Datos 100 % ficticios (22 clientes, gestores y placas inventados). No
toca código de producto.

```bash
# desde la raíz del worktree (con npm install)
npx vite --config docs/ux/maquetas/epica-14911-ficha-360/vite.config.mts --port 5191 --strictPort
# http://localhost:5191/?vista=lleno      (&tema=oscuro · &cliente=301…322)
```

| `?vista=` | Qué muestra |
|---|---|
| `lleno` | Andina Movilidad: padre de concesión, primero de la tira, con alertas críticas, rutina completa |
| `hija` | Andina Renting (hija): elegida desde el combobox, «Pertenece a la concesión de…» |
| `al-dia` | Renting Ecovía: todas las alertas en 0 (salud «Al día»), con operación |
| `independiente-vacio` | Comercial Orinoquía (nuevo): vacíos de todos los bloques + «Ver este año» |
| `combobox` | Grupo Cafetero Motor elegido desde «Más clientes», con el combobox abierto (opciones con resumen y chip) |
| `cargando` | Esqueletos en tira, cabecera y todos los bloques |
| `error-seccion` | «Productos y ritmo» y «Su día» con `ErrorBloque` + Reintentar; el resto lleno |
| `error-lista` | La tira falla (Reintentar) y la ficha de la URL se pinta igual |
| `sin-clientes` | Ningún cliente activo |
| `sin-cliente` | Tira sin elección + vacío que orienta |
| `no-encontrado` | Id inexistente |

Interactivo: elegir clientes (tira y combobox), Alcance en el padre, periodo (recarga solo la operación), «Ver
cuáles →» y cifras abren el `PanelDetalle` con filas ficticias, Reintentar.

## 14. Historial (superado)

- **v1** (HTML, borrada): selector combobox + alcance; «Requiere atención» con 5 KPIs; Operación con ANS/promedio;
  Flota con vencimiento de impuesto.
- **v2**: piezas de la torre del cliente; 7 alertas; mediana/p90; «Quién radica» por canal; Flota sin vencimiento de
  impuesto. Vigente de ella en v4: alertas reales, `PanelDetalle`, periodo, concesión.
- **v3**: reordenada según la demo de Operaciones: tira con scroll, línea de vida con fugas, alertas propias *proxy*,
  rutina, «Lo que vería el cliente»; sin Flota, periodo ni concesión. Vigente de ella en v4: tira, cabecera con modelo,
  línea de vida (sin fugas), Productos y ritmo (sin importes), Dónde opera, Quién radica (ahora por gestor), Su día.
