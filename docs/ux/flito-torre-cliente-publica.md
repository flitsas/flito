# UX — Torre de control por cliente, vista pública y bloque de administración (Épica #14682)

- **Modo:** full. **Autor:** ux-agent. **Fecha:** 2026-12-09.
- **Diseño técnico:** `docs/diseno/epica-14682-torre-cliente-enlace.md` (contrato §5.2, lista blanca de orígenes §5.3) · `docs/adr/ADR-0058-flito-torre-cliente-enlace-publico.md`.
- **Referencias obligatorias (de aquí sale cada pieza):** `flito-torre-control.md`, `flito-torre-detalle-universal.md`, `flito-torre-vistas-flexibles.md`; maquetas `torre-360-para-hoy.html`, `torre-kpi-explicable.html`, `torre-operativa-inventario.html`, `torre-detalle.html`, `torre-explorador-ver-registros.html`, `torre-ficha-placa.html`, `torre-360.html` y `torre-maqueta.css`.
- **Mockup:** `docs/ux/mockups/torre-cliente-publica.html`. Lo arma el hilo con la §14 y se aprueba antes de lanzar `frontend-agent`. Excel del admin (§7.7): `docs/ux/mockups/torre-cliente-admin-excel.html`.
- **Módulos:** `flito-torre-cliente` (FLITO, nuevo). En web: página pública nueva y una pestaña en `ModalCliente` (módulo legacy «Clientes y proveedores», sin unificar nada).

> **DECISIÓN APROBADA POR DAVID (2026-12-09) — manda sobre §4.1–4.4 y §6 donde choquen.**
> La maqueta aprobada es `docs/ux/mockups/torre-cliente-publica.html` (capturas `torre-cliente-publica-*.png`, 1366 y 375, oscuro y claro). Cambios frente a esta spec:
> 1. **Página única, sin pestañas** (D1 cerrada). Orden: cabecera → periodo → «Alertas de hoy» (las 7 alertas del catálogo §10 en **tarjetas**, también las que están en 0, como «Al día») → «Cómo va el periodo» (5 KPI con **minigráfica** de la serie del periodo; «En curso hoy» con barra apilada por estado y cada estado clicable) → [Creados vs. aprobados (barras con su valor encima, cada barra abre su detalle; «Ver las cifras» despliega la matriz) | «Avance de los trámites creados»] → [Por organismo (barra dentro de la columna Creados) | Antigüedad (barra apilada + filas con barra de color)] → 4 tarjetas: Por estado · Por tipo · Por gestor (barras creados/aprobados, solo nombre) · Por compañía de la concesión (solo cabeza) → «SOAT, impuestos y derechos de tránsito» (3 tarjetas) → pie con el alcance.
> 2. **El embudo es «Avance de los trámites creados»** (D2 cerrada): Creados → Radicados → Aprobados, con la nota del porcentaje entre pasos; sin «Entregados» ni la palabra «embudo». La KPI «Tasa de aprobación» queda como KPI simple.
> 3. Cada tarjeta lleva una **frase que destaca algo** del dato (p. ej. «Bello tiene la respuesta más lenta (9 días)»), calculada en la web a partir de las filas que manda el API.
> 4. **Atajos del periodo** separados (`gap-2` / 8–12 px, no el `gap-1` de `FiltroSegmentado`); en ≥ 768 px en una sola fila.
> 5. Colores de serie solo de la paleta del kit (`--kit-azul`, `--kit-turquesa`, `--kit-verde`, `--kit-amarillo`, `--kit-naranja`, `--kit-rojo`, `--kit-gris`). Las clases `tc-*` de `torre-maqueta.css` son de la maqueta: en React se componen con utilidades Tailwind y piezas de `components/flit/`, sin HEX sueltos.
> Cerrado por David (2026-12-09): D3 = «Trámites en curso que están detenidos y no avanzan hasta que se resuelva su novedad». Supuestos aceptados: cliente desactivado → torre «inactiva»; cliente borrado → enlace «no válido» (404).

> **Por qué existe este documento.** David rechazó una maqueta anterior con estilo propio porque «no es similar al diseño actual de FLITO». Esta spec no crea estética nueva: **cada pieza sale de una clase o un componente que ya existe en la Torre interna**. La §6 es el contrato, y quien implemente o maquete no debe salirse de él.

---

## 1. Contexto y roles

### 1.1 Qué viene a hacer quien abre esto

| Superficie | Quién | El trabajo de esa visita |
|---|---|---|
| **Vista pública** `/torre-cliente#<token>` | Persona de la compañía cliente, sin cuenta en FLITO. Suele abrirla **en el teléfono**, desde un enlace que le compartieron | 1) Saber si hay algo atascado que deba mover hoy (borradores abandonados, SOAT por vencer, trámites retenidos). 2) Ver cómo va el periodo: cuánto creó, cuánto se aprobó y en cuánto tiempo. 3) Poder ver **cuáles** registros forman cada cifra, y bajarlos a Excel. |
| **Pestaña «Torre de control»** en `ModalCliente` | Admin (Operaciones = rol `admin`, con la función `clients.torre_cliente.gestionar`) | Encender o apagar la torre de un cliente, **copiar el enlace** para enviarlo y, si el enlace se filtró, regenerarlo. |

### 1.2 Qué **no** es esta pantalla

- No es la Torre interna con otro nombre. No tiene Explorador, ficha de placa, «Abrir trámite», filtros de compañía, organismo o tipo, umbrales ni subvistas por área.
- No es una pantalla de operación: el cliente **mira** y descarga, nunca cambia nada (RN-5: ni el tema guarda configuración).
- No muestra dinero, canal, proveedor, quién despachó, correos, cédulas ni propietarios.

### 1.3 Decisión sobre el canal Cliente (excepción acotada)

`flito-torre-control.md:22` dice que la Torre «**no es el canal Cliente**». Eso sigue siendo cierto para la Torre interna. Esta vista es una **excepción acotada**, que el ADR-0058 D1 ya fija en lo técnico. En lo de UX, la regla queda así:

| Regla del canal Cliente | Cómo se cumple aquí |
|---|---|
| Tratamiento | **Usted** en toda la página pública y en sus vacíos, errores y toasts. La pestaña de admin calca el tono de `ModalCliente`, que ya usa usted («Elija el proveedor…»). |
| Sin jerga de trastienda | No aparecen «ANS», «bolsa», «proveedor», «frente», «OT», «flit_estado», «conjunto», «cohorte», «foto de hoy» ni «valor pagado». «OT» se dice «organismo de tránsito», y «Foto de hoy» se dice **«Hoy»**, con un `title` que explica que no depende del periodo. |
| Sin dinero | Ninguna cifra en pesos, ni en el tablero ni en el detalle ni en el Excel. |
| Copy que no supone que conoce FLITO | Cada bloque lleva un subtítulo de una frase y un «¿Cómo se calcula?» en palabras de negocio. |
| Mismo kit, menos ruido | Los componentes y las clases son los de la Torre interna (§6). Lo que cambia es el **peso**: hay menos controles y la barra de filtros solo tiene el periodo. |
| Alcance de la excepción | Vale **solo** para `/torre-cliente`. No autoriza a exponer otra pantalla de la Torre al rol `cliente` ni a enlaces públicos. |

**Nota de glosario.** En `docs/dominio.md`, «gestor» es el gestor de **SOAT**, es decir, el proveedor. Aquí «Gestor» es la persona que gestiona el trámite (`flito_tramites.nombre_gestor`). En esta página no hay gestores de SOAT, así que no hay choque visible. Aun así, el «¿Cómo se calcula?» de la tabla lo dice: «Persona que gestiona el trámite».

---

## 2. Qué se ve / qué se calla

### 2.1 Jerarquía de la vista pública

1. **Primero, sin bajar:** de quién es la torre (el nombre de la compañía en `h1` y el chip «Torre activa»), qué periodo se mira y **las alertas de hoy**. Las alertas son lo único que puede pedirle una acción al cliente, y van **encima de las pestañas** para que se vean desde cualquiera.
2. **A un toque, en pestañas:** el resumen del periodo (indicadores y gráficas), el desglose de trámites (tablas) y los servicios (SOAT, impuestos y derechos de tránsito).
3. **A un toque más, en el panel de detalle:** los registros que forman **cualquier** cifra.
4. **No está:** dinero, PII del titular, quién despachó, estados internos con nombre técnico, la ficha de placa y el «Abrir trámite».

**En una frase:** se ve primero *qué está atascado hoy* y, debajo, *cómo va el periodo*. Lo demás vive en pestañas o en el detalle.

### 2.2 Dos disposiciones evaluadas (la arquitectura no es obvia: 22 piezas, y el uso principal es en el teléfono)

| | **A — Una sola página larga** (el orden de §8 del diseño técnico: alertas → 5 KPI → tendencia + embudo → organismo + antigüedad → estado/tipo/gestor/compañía → servicios) | **B — Alertas fijas arriba y tres pestañas (recomendada)** |
|---|---|---|
| Qué se ve primero | Alertas y KPI. El resto queda a 6–10 pantallas de scroll en el teléfono. | Alertas y la pestaña «Resumen» (KPI y dos gráficas). |
| Densidad | 22 piezas en una superficie: incumple «una idea dominante por superficie». | Cada pestaña responde a una sola pregunta: ¿cómo va el periodo?, ¿dónde se concentra?, ¿cómo van mis servicios? |
| Descubrimiento | Todo está, pero hay que bajar mucho. | Hay tres pestañas con nombre claro. El riesgo de que no se vean «Servicios» es bajo con tres pestañas visibles. |
| Patrón | `torre-360.html` (bloques apilados). | `kit-pestanas` de la Torre interna (`torre-kpi-explicable.html`, `torre-operativa-inventario.html`). Es el patrón **más reconocible** de la Torre. |
| Coste técnico | Ninguno. | Ninguno: el API ya trae todo en un `/consultar`. La pestaña activa vive en el estado de la página, **no** en la URL (el fragmento es el token). |

**Recomendación: B.** Con las mismas piezas de la Torre, el teléfono deja de ser un scroll infinito. Las alertas siguen siempre a la vista, que es el trabajo número uno de la visita. Al recargar se vuelve a «Resumen», y es lo esperado. **Lo decide el producto** (§13, D1). Si David prefiere A, las piezas y los wireframes de cada bloque no cambian: solo se quitan las pestañas y se apilan los bloques en el orden de la columna A.

### 2.3 El «embudo» (propuesta)

David no entendió el bloque, y con razón. Había **dos cifras de aprobados distintas** en la misma pantalla:
- el KPI «Aprobados» cuenta los aprobados **en** el periodo, sin importar cuándo se crearon;
- el embudo cuenta los creados en el periodo que **ya** se aprobaron (la cohorte).

Además, con «Entregados» fuera, el embudo se queda en tres pasos (creados → radicados → aprobados), y el último paso es exactamente la **Tasa de aprobación**, que ya es un KPI.

**Propuesta (recomendada): quitar el bloque y llevar su información a la KPI «Tasa de aprobación».** La tasa se explica con el avance en la frase, y el desglose tiene un enlace por paso:

```
┌ Tasa de aprobación ──────────────── ┐
│ 43 %                                │
│ De los 420 trámites creados en el   │
│ periodo, 310 ya se radicaron y 180  │
│ ya están aprobados.                 │
│ ▼ 3 puntos frente al periodo        │
│   anterior (46 %).                  │
│ Creados 420 → Radicados 310 (74 %)  │  ← tres botones, cada uno abre su lista
│ → Aprobados 180 (43 %)              │
│ ¿Cómo se calcula? ▾                 │
└─────────────────────────────────────┘
```

- **Por qué:** la pregunta del cliente («de lo que mandé, ¿cuánto avanzó?») queda contestada **en la cifra que la resume**, con palabras y sin una forma geométrica que haya que interpretar. Se quita un bloque entero, y con él la confusión entre las dos cifras de aprobados. El KPI «Aprobados» dice explícitamente «sin importar cuándo se crearon».
- **Alternativa B (si David quiere un bloque aparte):** «**Avance de los trámites creados en el periodo**». Son tres filas con el patrón de ranking de la Torre (`AvanceBarra` + cifra-botón): Creados 100 % · Radicados 74 % · Aprobados 43 %, y la frase «De cada 100 trámites creados en el periodo, 74 ya se radicaron y 43 ya están aprobados». **Nunca** con el nombre «embudo» ni con forma de embudo.
- **Impacto en el contrato:** el paso `entregado` y el origen `entregados_de_creados` salen del alcance, y el conjunto `entregados_cohorte` ya no hace falta. Con eso se resuelve el punto §12.1 del diseño técnico (§12 de este documento).

---

## 3. Flujo de usuario

### 3.1 Visitante (sin login)

```mermaid
flowchart TD
  A[Abre /torre-cliente#token] --> B{¿Token con forma válida?}
  B -- no --> X1[«Este enlace no es válido»]
  B -- sí --> C[POST /consultar · mes en curso]
  C -->|404| X1
  C -->|503 / red| X2[Error de página + Reintentar]
  C -->|429| X3[«Hizo muchas consultas seguidas» + Reintentar]
  C -->|inactiva| X4[«La torre de control de este cliente está inactiva»]
  C -->|sin_datos| X5[«Sin datos para este cliente»]
  C -->|activa| D[Alertas + pestaña Resumen]
  D --> E{Qué hace}
  E -->|Cambia Desde/Hasta o un atajo| C
  E -->|Cambia pestaña| F[Desglose / Servicios, sin consultar de nuevo]
  E -->|Toca una cifra > 0| G[Panel de detalle: POST /detalle]
  G --> H{Dentro del panel}
  H -->|Busca placa| G
  H -->|Cambia página o tamaño| G
  H -->|Descargar Excel| I[POST /detalle/exportar → toast]
  H -->|Cerrar / Esc| D
  E -->|Descargar Excel de la página| J[POST /exportar → toast]
  E -->|Cambia tema| K[data-theme claro u oscuro · solo en su navegador]
```

### 3.2 Admin

```mermaid
flowchart TD
  A[Clientes y proveedores → Editar cliente] --> B[Pestaña «Torre de control»]
  B --> C[GET …/enlace]
  C -->|error| C1[Aviso + Reintentar]
  C -->|existe=false| D[Interruptor apagado · «Al activarla se crea el enlace» · Excel]
  C -->|existe, activa| E[Interruptor encendido · enlace · Copiar · Abrir · Regenerar · Excel]
  C -->|existe, inactiva| F[Interruptor apagado · enlace conservado · Copiar · Regenerar · Excel]
  D -->|Activa| E
  E -->|Inactiva| F
  F -->|Activa| E
  E -->|Copiar enlace| T1[Toast «Enlace copiado»]
  E -->|Regenerar enlace| G[Confirmación: el enlace actual deja de funcionar]
  F -->|Regenerar enlace| G
  G -->|Cancelar| E
  G -->|Regenerar| H[Enlace nuevo · foco en Copiar · toast]
  B -->|Excel: periodo + Descargar| XL[POST …/companias/:id/exportar → toast]
```

---

## 4. Pantalla 1 — Vista pública (`/torre-cliente`)

### 4.1 Wireframe de escritorio (≥ lg), lleno, pestaña «Resumen»

Tema por defecto: **oscuro**. El wireframe no cambia por tema.

```
┌ Barra pública · LayoutPublico (.barra, data-kit="barra-publica") ────────────────────────────────────┐
│ [logo]  │ Torre de control                                                     [◐] ← .tema-kit       │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
  main#contenido · ancho 1240 (= .kit-main)
┌ PageHeaderCard (.page-header.kit-header--sin-ilus) — sin miga ───────────────────────────────────────┐
│ Transportes Demo S.A.S.                                                       [⤓ Descargar Excel]    │
│ ▬▬▬                                                                              (PRIMARIA única)     │
│ Cómo van sus trámites con FLITO en el periodo que elija.                                             │
│ (● Torre activa)   Concesión: 4 compañías ▾   ·   Actualizado hoy a las 10:42                        │
│   └ al abrir: Demo Norte Uno · Demo Norte Dos · Demo Norte Tres · Transportes Demo S.A.S.            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ section aria-label="Periodo" (.fila, misma barra de fechas que RangoTorre) ──────────────────────────┐
│ Desde                Hasta                  Atajos (Este mes) (Mes anterior) (Últimos 6 meses) (Este año)│
│ [01/12/2026] →  [09/12/2026]                                                                        │
│ Se compara con el periodo anterior: 1 – 9 nov 2026.                                     (.pie-gris)  │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ BloqueTorre «Alertas de hoy: 4 para atender»                                            (Hoy) ──────┐
│ Ordenadas por gravedad. Cada cifra abre la lista.                                                   │
│ ┌ .frente ───────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ (● Crítico)   14   SOAT llevan más de 24 horas sin soporte.                       Ver los 14 → │ │
│ ├ .frente ───────────────────────────────────────────────────────────────────────────────────────┤ │
│ │ (● Atención)  12   trámites llevan más de 5 días en borrador.                     Ver los 12 → │ │
│ │ (● Atención)   9   trámites radicados llevan más de 2 días sin respuesta del      Ver los 9 →  │ │
│ │                    organismo de tránsito.                                                       │ │
│ │ (● Atención)   7   SOAT vencen en los próximos 30 días.                           Ver los 7 →  │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ Al día: impuestos sin soporte · aprobados sin soporte de pago · trámites retenidos.    (.pie-gris)  │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
 ┌ .kit-pestanas ───────────────────────────────────────────────┐
 │ RESUMEN │ DESGLOSE DE TRÁMITES │ SERVICIOS                     │
 └──────────────────────────────────────────────────────────────┘
┌ .rejilla-kpi (auto-fit 220 px) ──────────────────────────────────────────────────────────────────────┐
│┌ Creados ─────────┐┌ Aprobados ───────┐┌ Tasa de aprobación┐┌ Tiempo a aprobación┐┌ En curso   (Hoy)┐│
││ 420              ││ 180              ││ 43 %             ││ 6 días             ││ 312             ││
││ Trámites creados ││ Aprobados en el  ││ De los 420 crea- ││ La mitad se aprobó ││ Siguen en       ││
││ del 1 al 9 dic.  ││ periodo, sin     ││ dos, 310 ya se   ││ en 6 días o menos; ││ trámite hoy.    ││
││ ▲ 12 % frente al ││ importar cuándo  ││ radicaron y 180  ││ 9 de cada 10, en   ││ Radicado 87 ·   ││
││ anterior (375).  ││ se crearon.      ││ ya están         ││ 14 o menos.        ││ En revisión 50 ·││
││                  ││ ▼ 4 % (188).     ││ aprobados.       ││ ▼ 1 día (7).       ││ Enviado al org. ││
││                  ││                  ││ ▼ 3 puntos (46 %)││                    ││ 98 · otros 77   ││
││                  ││                  ││ Creados 420 →    ││                    ││                 ││
││                  ││                  ││ Radicados 310 →  ││                    ││                 ││
││                  ││                  ││ Aprobados 180    ││                    ││                 ││
││¿Cómo se calcula?▾││¿Cómo se calcula?▾││¿Cómo se calcula?▾││ ¿Cómo se calcula? ▾││¿Cómo se calc.? ▾││
││   Ver los 420 →  ││   Ver los 180 →  ││                  ││ Ver los 180 →      ││ Ver los 312 →   ││
│└──────────────────┘└──────────────────┘└──────────────────┘└────────────────────┘└─────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ .rejilla-2 ──────────────────────────────────────────────────────────────────────────────────────────┐
│┌ BloqueTorre «Creados y aprobados por día» ────────┐┌ BloqueTorre «Antigüedad de lo que está en curso»┐│
││ 1 – 9 dic 2026                                    ││ Días en su estado actual · hoy          (Hoy) ││
││ ▇▆ ▇▅ ▆▆ ▇▇ ▆▄ ▅▃ ▇▆ ▇▅ ▃▁   BarrasGrupo fluido  ││ 0–2 días     ███████████░░░ 33 %   [101]     ││
││ ■ Creados  ■ Aprobados                            ││ 3–7 días     ████████████░░ 33 %   [104]     ││
││ ┌ Cifras de la gráfica (.tabla-wrap.kit-matriz) ┐ ││ 8–15 días    ███████░░░░░░░ 21 %    [65]     ││
││ │           │1 dic│2 dic│3 dic│…│9 dic│ ◄ scroll ││ 16–30 días   ███░░░░░░░░░░░  8 %    [24]     ││
││ │ Creados   │ [52]│ [48]│ [44]│…│ [12]│          ││ Más de 30    ██░░░░░░░░░░░░  6 %    [18]     ││
││ │ Aprobados │ [20]│ [31]│ [—] │…│  [9]│          ││ Cada cifra abre la lista.        (.pie-gris) ││
││ └───────────────────────────────────────────────┘ │└──────────────────────────────────────────────┘│
│└───────────────────────────────────────────────────┘                                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
 [n] = .celda-btn (abre el detalle) · — = .celda-cero (0, sin enlace)
```

- **Título de la tendencia:** sale de la agrupación que manda el API: «… por día» si el rango es de 31 días o menos, «… por semana» si es de 183 o menos, «… por mes» si es mayor.
- **«Cifras de la gráfica»:** es una matriz de 2 filas (Creados y Aprobados) por N cortes. Se ve **siempre**, bajo la gráfica, y es la vía para abrir el detalle de cada barra, mes o día. Tiene la primera columna fija y el scroll arranca en el corte más reciente, igual que `MarcoEje`. Ver §13, descarte 3.

### 4.2 Pestaña «Desglose de trámites» (escritorio)

```
┌ BloqueTorre «Por organismo de tránsito» — ancho completo ────────────────────────────────────────────┐
│ Creados y aprobados en el periodo, y lo creado hoy.                         ¿Cómo se calcula? ▾      │
│ .tabla-wrap.kit-matriz (data-modo="matriz")                                                          │
│ Organismo           │ Creados │ Creados hoy │ Aprobados │ % rechazo │ Días de respuesta              │
│ Medellín            │  [210]  │     [6]     │   [88]    │   [4 %]   │   5                            │
│ Envigado            │  [132]  │     [3]     │   [61]    │   [2 %]   │   4                            │
│ Bello               │   [78]  │      —      │   [31]    │     —     │   9                            │
│ Sin organismo       │   [12]  │      —      │    —      │     —     │   —                            │
│ Total               │  [432]  │     [9]     │  [180]    │   [3 %]   │   6                            │ ← .fila-total
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ .rejilla-2 ──────────────────────────────────────────────────────────────────────────────────────────┐
│┌ «Por estado actual» ──────────────────────────┐┌ «Por tipo de trámite» ──────────────────────────┐│
││ Estado        │ Creados │ Creados hoy         ││ Tipo               │ Creados │ Creados hoy │ Aprob.││
││ Borrador      │  [41]   │   [3]               ││ Traspaso           │  [230]  │    [5]      │ [96] ││
││ Radicado      │  [87]   │   [2]               ││ Matrícula inicial  │  [140]  │    [3]      │ [61] ││
││ …             │         │                     ││ …                  │         │             │      ││
││ Total         │ [420]   │   [9]               ││ Total              │  [420]  │    [9]      │[180] ││
│└───────────────────────────────────────────────┘└──────────────────────────────────────────────────┘│
│┌ «Por gestor» ─────────────────────────────────┐┌ «Por compañía de la concesión» (solo cabeza) ────┐│
││ Gestor          │ Creados │ Creados hoy │Aprob.││ Compañía           │ Creados │ Creados hoy │Aprob.││
││ Gestor Demo 1   │  [120]  │    [4]      │ [52] ││ Demo Norte Uno     │  [180]  │    [4]      │ [80] ││
││ Gestor Demo 2   │   [96]  │    [2]      │ [40] ││ …                  │         │             │      ││
││ Sin gestor      │   [14]  │     —       │  [3] ││ Total              │  [420]  │    [9]      │[180] ││
││ Los demás (6)   │    61   │     2       │  27  ││                                                  ││
││ Total           │  [420]  │    [9]      │[180] ││                                                  ││
││ «Los demás» está completo en el Excel.          ││                                                  ││
│└───────────────────────────────────────────────┘└──────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Reglas de las tablas:
- **Columnas:** «Creados» y «Aprobados» son del **periodo**, y «Creados hoy» cuenta los creados hoy, sea cual sea el periodo. En el contrato, `FilaTablaTorreCliente.hoy` = creados hoy.
- **«Por estado actual» no lleva «Aprobados»:** un trámite aprobado está en la fila «Aprobado», así que la columna repetiría la fila. Es la única tabla con dos columnas de cifras.
- **Derivadas:** «% rechazo» es un botón que abre los **rechazados** de ese organismo (el numerador). «Días de respuesta» es texto, **sin** botón, porque abriría la misma lista que «Aprobados» de esa fila.
- **«Los demás (n)»** no es clicable si su `detalle` es `null`, y la nota lo explica. «Sin gestor», «Sin organismo» y similares **sí** abren, con `valor: null`.
- **Orden de las filas:** por «Creados», de mayor a menor. La fila «Total» va siempre al final, con `.fila-total`.
- **«Por compañía de la concesión»** solo existe si `porCompania !== null`. Si no existe, «Por gestor» ocupa el ancho completo.

### 4.3 Pestaña «Servicios» (escritorio)

```
┌ .rejilla-kpi (3 BloqueTorre; auto-fit) ──────────────────────────────────────────────────────────────┐
│┌ «SOAT» ─────────────────────────┐┌ «Impuestos vehiculares» ─────────┐┌ «Derechos de tránsito» ───────┐│
││ .lista-fila                     ││ Por estado                  (Hoy)││ Pagados en el periodo   [120] ││
││ Pagados en el periodo   [64]    ││ Pendiente de pago          [22]  ││ Con soporte             [100] ││
││ ─────────────────────────────── ││ Pagado                     [140] ││ Sin soporte              [20] ││
││ Vigencia en el RUNT        (Hoy)││ Con novedad                [9]   ││ ───────────────────────────── ││
││ Vigente                [301]    ││ ──────────────────────────────── ││ Con soporte + sin soporte =   ││
││ Sin registro             [6]    ││ Novedades                        ││ pagados en el periodo.        ││
││ Sin verificar           [12]    ││ Diferencia en el valor     [5]   ││                               ││
││ ─────────────────────────────── ││ Dirección por confirmar    [4]   ││                               ││
││ Vencen en las próximas semanas  ││                                  ││                               ││
││ 14 – 20 dic              [3]    ││                                  ││                               ││
││ 21 – 27 dic              [2]    ││                                  ││                               ││
││ 28 dic – 3 ene           [2]    ││                                  ││                               ││
│└─────────────────────────────────┘└──────────────────────────────────┘└───────────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Cada fila es `lista-fila` (`ListaFila` del kit): a la izquierda el rótulo (`lista-fila__texto`) y a la derecha la cifra como `.celda-btn`. Los subgrupos de cada tarjeta llevan un `h3` pequeño (`.area-titulo`) y el chip «Hoy» cuando no dependen del periodo.

### 4.4 Teléfono (< lg, 375 px), lleno

```
┌ 375 px ─────────────────────────────┐
│ [logo] │ Torre de control      [◐]  │ ← la barra no envuelve: logo, producto y tema caben
├─────────────────────────────────────┤
│ Transportes Demo S.A.S.             │
│ ▬▬                                  │
│ Cómo van sus trámites con FLITO en  │
│ el periodo que elija.               │
│ (● Torre activa)                    │ ← los chips envuelven (flex-wrap)
│ Concesión: 4 compañías ▾            │
│ Actualizado hoy a las 10:42         │
│ [⤓ Descargar Excel] (ancho total)   │ ← la acción se apila bajo el título
├─────────────────────────────────────┤
│ Desde          Hasta                │ ← 2 columnas (grid-cols-2), como RangoTorre
│ [01/12/2026]   [09/12/2026]         │
│ Atajos (Este mes)(Mes anterior)(Últ…│ ← una fila con scroll táctil (.kit-segmentado)
│ Se compara con 1 – 9 nov 2026.      │
├─────────────────────────────────────┤
│ Alertas de hoy: 4 para      (Hoy)   │
│ atender                             │
│ ┌─────────────────────────────────┐ │
│ │ (● Crítico) 14                  │ │ ← .frente <lg: chip + cifra arriba
│ │ SOAT llevan más de 24 horas sin │ │   frase en la línea completa
│ │ soporte.                        │ │
│ │ Ver los 14 →                    │ │   enlace alineado a la izquierda
│ └─────────────────────────────────┘ │
│ …                                   │
│ Al día: impuestos sin soporte ·     │
│ aprobados sin soporte de pago · …   │
├─────────────────────────────────────┤
│ RESUMEN │ DESGLOSE DE TRÁM… │ SERV… │ ← .kit-pestanas con scroll horizontal
├─────────────────────────────────────┤
│ ┌ Creados ────────────────────────┐ │ ← una KPI por fila (auto-fit 220 → 1 col)
│ │ 420 …                           │ │
│ └─────────────────────────────────┘ │
│ … (las 5 KPI apiladas)              │
│ ┌ Creados y aprobados por día ────┐ │
│ │ Deslice para ver todos los      │ │ ← BarrasGrupo fluido: eje Y fijo y scroll
│ │ cortes. ▇▆ ▇▅ ▆▆ …              │ │
│ │ Cifras de la gráfica  ◄ scroll  │ │ ← matriz de 2 filas, 1.ª columna fija
│ └─────────────────────────────────┘ │
│ ┌ Antigüedad de lo en curso ──────┐ │
│ │ 0–2 días                        │ │ ← RankingTorre <sm: rótulo arriba,
│ │ ███████████░░ 33 %      [101]   │ │   barra y cifra en la misma línea
│ └─────────────────────────────────┘ │
└─────────────────────────────────────┘
```

- **Tablas del desglose en el teléfono:** `.tabla-wrap.kit-matriz` con scroll horizontal y la **primera columna fija**, igual que la captura `torre-operativa-inventario-lleno-375.png`. No pasan a tarjetas: son matrices de números para comparar en columna.
- **Servicios en el teléfono:** las tres tarjetas se apilan y cada `lista-fila` ocupa el ancho completo.

### 4.5 Estados de página

| Estado | Qué se ve | Copy exacto |
|---|---|---|
| **Cargando** (primera carga) | Barra pública real. Cabecera con el `h1` en esqueleto (`kit-esqueleto`, 22 rem × 1 em) y chips en esqueleto. Barra de periodo **real** (ya se conocen las fechas por defecto). Esqueleto de «Alertas» con la forma de `EsqueletoParaHoy` (4 filas). Esqueleto de 5 KPI (`esq-kpi`, 168 px) y de 2 gráficas (`esq-graf`). `aria-busy="true"` en `main` | Lector de pantalla: «Cargando la torre de control» |
| **Cargando** (cambio de periodo o reintento) | Se queda el último resultado con `opacity: .6` y `aria-busy`, sin volver al esqueleto (igual que el detalle universal §5.3) | `role="status"`: «Periodo: 1 de noviembre a 30 de noviembre de 2026» (lo anuncia RangoTorre) |
| **Error** (503, red, tiempo de 90 s) | Barra pública y cabecera **sin** nombre (`h1` «Torre de control»). En lugar del contenido: `.card > .kit-vacio[role=alert]` con disco y **Reintentar** (`btn secondary sm`). Sin Excel | «No pudimos cargar la torre de control.» · small: «Revise su conexión e intente de nuevo en un momento.» · [Reintentar] |
| **Demasiadas consultas** (429) | Igual que el error | «Hizo muchas consultas seguidas.» · small: «Espere un minuto e intente de nuevo.» · [Reintentar] |
| **Enlace no válido** (404, o token ausente o mal formado) | Barra pública. `kit-vacio` **sin** botón de reintento, porque reintentar no lo arregla | «Este enlace no es válido.» · small: «Puede que lo hayan cambiado. Pida el enlace vigente a su contacto en FLITO.» |
| **Inactiva** | Cabecera con el nombre de la compañía y el chip **«Torre inactiva»** (`kit-etiqueta data-tono="neutro"`). **Sin** periodo, alertas, pestañas ni Excel: ninguna cifra (RN-2). `card > kit-vacio` | «**La torre de control de este cliente está inactiva.**» · small: «Cuando FLITO la active, verá aquí sus cifras con este mismo enlace.» |
| **Sin datos** (`sin_datos`) | Cabecera con el nombre y el chip «Torre activa». **Sin** periodo, pestañas ni Excel: no hay nada que filtrar ni descargar. `card > kit-vacio` | «**Sin datos para este cliente.**» · small: «Todavía no hay trámites, SOAT, impuestos ni derechos de tránsito registrados en FLITO. Cuando los haya, aparecerán aquí.» |
| **Lleno** | §4.1–4.3 | — |
| **Rango inválido** | Igual que RangoTorre: error en línea bajo las fechas (`aria-invalid`, ⚠ más el color) y **se queda el último resultado válido**, con un `InlineAlert` informativo | «La fecha "Desde" es posterior a "Hasta". Corrija una de las dos.» · «El periodo puede tener hasta 24 meses. Acorte "Desde" o "Hasta".» · «Las fechas llegan hasta hoy. Corrija "Hasta".» · aviso: «Las cifras corresponden al último periodo válido: 1 – 9 dic 2026.» |

### 4.6 Estados por bloque (dentro de «activa»)

Cada bloque recibe su sobre `ok | error` (RN-11). Un bloque con error **no** tumba a los demás.

| Estado del bloque | Qué se ve | Copy |
|---|---|---|
| **Error** | Dentro de la tarjeta del bloque: `kit-alerta data-tono="danger" role="alert"` con **Reintentar**, que repite `/consultar` y conserva los demás bloques a la vista. La tarjeta mantiene su título | «No pudimos cargar este bloque. Intente de nuevo.» · Tiempo agotado: «Este bloque tardó demasiado. Acorte el periodo e intente de nuevo.» |
| **Vacío** (hay datos, pero ninguno en el periodo) | `p.grafico-vacio` en el lugar de la gráfica o la tabla. La tarjeta sigue | Tendencia: «No se crearon ni aprobaron trámites en este periodo. Pruebe con un periodo más largo.» · Tablas: «Sin trámites creados en este periodo. Pruebe con un periodo más largo.» · Antigüedad: «Hoy no hay trámites en curso.» · SOAT: «Sin SOAT en este periodo.» (el resto de la tarjeta, si tiene datos, sigue) |
| **Alertas en cero** | El título cambia y no hay filas | Título: «Alertas de hoy: nada para atender» · texto: «Hoy ninguna alerta pasa su límite. Si algo se atasca, aparecerá aquí.» |
| **KPI sin dato** | Cifra «—», con la frase que dice por qué, y sin «Ver» (patrón «Entregas al primer intento» de `torre-kpi-explicable.html`) | Tasa sin creados: «No hubo trámites creados en el periodo.» · Tiempo sin aprobados: «No hubo trámites aprobados en el periodo.» · Variación sin periodo anterior: no se pinta la línea de comparación |

### 4.7 Acciones y validaciones

| Acción | Peso | Comportamiento |
|---|---|---|
| **Descargar Excel** | **Primaria única de la página** (`GradientButton` primario o `.btn[data-variante=primario]`) | `POST /exportar` con el mismo rango (RN-9). Mientras dura: el botón dice «Preparando Excel…», queda deshabilitado y `aria-busy`. Al terminar va un toast (§9). No aparece en «inactiva», «sin datos», error ni 404 |
| Desde / Hasta | Campos `type="date"` con `<label>` (patrón `RangoTorre.campos`) | Por defecto, el mes en curso de Bogotá hasta hoy. `max=hoy`. Se consulta **solo** con un rango válido de 24 meses o menos (el mismo validador más el tope). Nada va a la URL ni a `localStorage` |
| Atajos | `FiltroSegmentado` «Atajos» | Este mes · Mes anterior · Últimos 6 meses · Este año. Llenan Desde/Hasta con sus fechas reales, y editar a mano los desmarca (RangoTorre). Es un subconjunto de `ATAJOS_PERIODO` |
| Concesión: N compañías ▾ | `.enlace-btn` con `aria-expanded` | Despliega bajo la cabecera la lista de nombres (`companias`). Solo si `esCabeza` |
| Pestañas | `kit-pestanas` (`Pestanas` con `onElegir`, sin `to`) | Cambian de vista **sin** consultar de nuevo. Estado en memoria; al recargar, «Resumen» |
| Cualquier cifra > 0 | `.celda-btn` en tablas, listas y rankings · `.enlace-btn` «Ver los N →» en alertas y KPI | Abre el **panel de detalle** (§5) con `PedidoDetalleTorreCliente` tal cual lo manda el API. Si `detalle === null` o la cifra es 0, se muestra `.celda-cero` «—» o la cifra en texto, sin botón |
| ¿Cómo se calcula? | `BotonComoSeCalcula` + `DefinicionCalculo` (`ComoSeCalcula.tsx`) | Disclosure con `aria-expanded`. Esc lo cierra y devuelve el foco (ya lo hace `useComoSeCalcula`) |
| Tema | `.tema-kit` en la barra pública | Alterna claro y oscuro. Arranca en **oscuro** salvo que exista `localStorage['flito-torre-cliente-tema']`. **No** escribe `flit-tema` (RN-5, diseño §8). `aria-pressed` = oscuro |

### 4.8 Permiso y comportamiento por rol

- Es una **ruta pública**: no lleva `PageSlug` ni `ProtectedRoute`. Se registra en `App.tsx` con `lazy()` fuera de la guarda, junto a `/tramite/portal/:token` (diseño técnico §8). Es la excepción explícita de la regla 10, declarada en la Épica.
- Visible para cualquiera con el enlace, y nada más. Un usuario logueado que la abre ve **lo mismo** que un anónimo: no hay shell, menú ni sesión.
- `<meta name="robots" content="noindex">` y `<meta name="referrer" content="no-referrer">`. `<title>`: «Torre de control · FLITO». **Sin** el nombre de la compañía en el `<title>`: el historial y las pestañas del navegador son lugares más expuestos que la página.

### 4.9 Datos

- `POST /api/public/torre-cliente/consultar`, `/detalle`, `/exportar` y `/detalle/exportar`, todos a través de `lib/torreClientePublica.ts` (regla 8). Contrato: diseño técnico §5.2.
- El tema, la pestaña y el periodo viven en el estado de la página. El token vive **solo** en el estado: se lee de `location.hash` y nunca se escribe en ningún otro sitio.
- Requerimientos que esta spec le pide al contrato: ver §12.

---

## 5. Pantalla 2 — Panel de detalle (dentro de la vista pública)

### 5.1 Contenedor elegido: `FlitModal` con `full`, no `Drawer`

El `Drawer` del kit mide como máximo 30 rem (480 px), y el detalle de trámites tiene 8–9 columnas. En 480 px, la mitad de la lista quedaría escondida tras un scroll horizontal, justo lo contrario de «poder ver cuáles». `FlitModal full` mide como máximo 96 rem por `100dvh − 3rem`. Es el mismo componente del kit (velo, X, trampa de foco y Esc ya resueltos). En el teléfono ocupa toda la pantalla, y `DataTable` pasa a tarjetas. Al cerrarlo, el foco vuelve a la cifra que lo abrió (`restoreFocusRef`). El contenido es el de `torre-detalle.html`, sin miga ni «Volver» (la X es el volver). Detalle en §13, descarte 4.

### 5.2 Wireframe de escritorio (≥ lg), lleno

```
┌ FlitModal full (.kit-velo > .kit-modal) ───────────────────────────────────────────────────────────┐
│ Detalle                                                                                      [✕]   │ ← antetitulo
│ Trámites creados                                                                                   │ ← título (etiqueta)
│ 210 trámites · Organismo: Medellín · 1 – 9 dic 2026                                                │ ← total vivo + corte + rango
│ Cómo se calcula: trámites creados en el periodo elegido en Medellín.                               │ ← .det-def (definición)
│ ┌ .barra-detalle ────────────────────────────────────────────────────────────────────────────────┐ │
│ │ Placa                                                                                           │ │
│ │ [🔍 Buscar placa             ]                                          [⤓ Descargar Excel]   │ │
│ │                                                                         (PRIMARIA del panel)  │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ .tabla-wrap[data-modo=tarjetas] (DataTable)                                                        │
│ Placa  │ Tipo de trámite │ Organismo │ Estado        │ Días en el estado │ Creado     │ Aprobado │ Gestor  │
│ XXX101 │ Traspaso        │ Medellín  │ (● Radicado)  │  6                │ 2 dic 2026 │ —        │ Gestor Demo 1 │
│ XXX214 │ Matrícula       │ Medellín  │ (● Aprobado)  │  1                │ 1 dic 2026 │ 8 dic    │ Gestor Demo 2 │
│ …                                                                                                  │
│ .kit-paginacion: Mostrando 1–25 de 210      [25 ▾] por página      ‹ 1 2 3 … 9 ›                  │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Columnas por entidad.** Son las que manda el API y en su orden, como `TablaDetalleTorre`:

| Entidad | Columnas (rótulo visible) | Columna clave / orden fijo |
|---|---|---|
| Trámite | Placa · Tipo de trámite · Organismo · Compañía (solo si es cabeza) · Estado · Días en el estado · Creado · Aprobado · Gestor | Alertas de trámite y en curso: **Días en el estado** ↓ · Creados: **Creado** ↓ · Aprobados: **Aprobado** ↓ · Rechazados y radicados: **Creado** ↓ |
| SOAT | Placa · Estado · Vence el · Vigencia en el RUNT | **Vence el** ↑ |
| Impuesto | Placa · Estado · Novedad | **Estado** |
| Derecho de tránsito | Placa · Fecha de pago · Soporte (Sí/No) | **Fecha de pago** ↓ |

- **Sin ordenar por columna** en esta versión: el contrato público no trae `orden`. La columna clave se marca con `.col-clave` (subrayado azul, igual que `torre-detalle.html`) y la lista llega ordenada por ella. Ver el requerimiento R2 en §12.
- **Placa** en negrita (`<strong>`), como en `TablaDetalleTorre`. **Estado** con `EtiquetaEstado`. **Soporte** con `kit-etiqueta` `ok` «Sí» o `warn` «No». Las fechas con `fechaCorta`. «—» cuando no hay valor.
- **Sin «Abrir trámite»** y sin ficha de placa: esto es canal público.
- **Excel del panel:** primaria del panel. Es otra superficie, así que no compite con la de la página.

### 5.3 Teléfono (< lg)

```
┌ 375 px (FlitModal full = pantalla completa) ┐
│ Detalle                                 [✕] │
│ Trámites creados                            │
│ 210 trámites · Medellín · 1 – 9 dic         │
│ Cómo se calcula: … (2–3 líneas)             │
│ Placa                                       │
│ [🔍 Buscar placa                    ]       │
│ [⤓ Descargar Excel] (ancho total)           │
│ ┌─────────────────────────────────────────┐ │
│ │ XXX101                    (● Radicado)  │ │ ← tarjeta: placa + estado
│ │ Traspaso · Medellín                     │ │
│ │ 6 días en el estado                     │ │ ← columna clave en negrita
│ │ Creado 2 dic · Gestor Demo 1            │ │
│ └─────────────────────────────────────────┘ │
│ …                                           │
│ 1–25 de 210 · [25 ▾] · ‹ 1 2 › (envuelve)   │
└─────────────────────────────────────────────┘
```

### 5.4 Estados del panel

| Estado | Qué se ve | Copy |
|---|---|---|
| **Cargando** | Encabezado real (la etiqueta del catálogo y la cifra clicada). El total va en esqueleto hasta que responde. Esqueleto de 8 filas con las mismas columnas y `aria-busy`. Al paginar o buscar, la tabla anterior queda atenuada (`ocupado`), sin parpadeo | Lector: «Cargando la lista» |
| **Error** | `kit-alerta` peligro con **Reintentar** en el lugar de la tabla. El encabezado y la búsqueda siguen usables | «No pudimos cargar la lista. Revise su conexión e intente de nuevo.» · 429: «Hizo muchas consultas seguidas. Espere un minuto e intente de nuevo.» |
| **Enlace ya no disponible** (404 en `/detalle`: la torre se inactivó o el enlace se regeneró con la página abierta) | `kit-vacio` sin reintento. Al cerrar el panel, la página se vuelve a consultar y muestra «inactiva» o «no válido» | «Este enlace ya no está disponible.» · small: «Cierre este panel para ver el estado de la torre.» |
| **Vacío del conjunto** (total 0 sin búsqueda: puede pasar por la caché del tablero) | `kit-vacio` y el Excel deshabilitado con `title` | «Ya no hay registros en esta lista.» · small: «La cifra cambió después de abrirla. Cierre el panel para ver las cifras al día.» |
| **Vacío por búsqueda** | `kit-vacio` con «Borrar búsqueda» (`btn secondary sm`). Excel deshabilitado | «Ninguna placa de esta lista empieza por "XXX9".» · small: «Revise la placa o borre la búsqueda para ver los 210.» |
| **Lleno** | §5.2. El contador «Mostrando 1–25 de **210**» **cuadra con la cifra clicada** (mismo fragmento, ADR-0047) | — |
| **Excel por encima del tope** (422) | Toast de error; la lista sigue | «Esta lista tiene más de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo.» |

### 5.5 Validaciones del panel

- **Buscar placa:** `input type="search"` con `<label>` «Placa». Se normaliza a mayúsculas sin espacios (`normalizarPlaca`). Busca desde 3 caracteres, con debounce de 400 ms. Con 1–2 caracteres muestra la ayuda en línea «Escriba al menos 3 caracteres.». Va **solo en el body**.
- **Tamaño de página:** 25, 50 o 100 (`Paginacion`). El total paginable tiene tope en 10.000, como `TablaDetalleTorre`.
- **Excel del panel:** `POST /detalle/exportar` con el mismo origen, corte, `hoy`, rango y placa.

---

## 6. Mapa pieza → componente o clase real del kit

**Regla:** si una pieza no está en esta tabla, no se inventa. Se pregunta.

### 6.1 Estructura

| Pieza | Componente en `apps/web` | Clase o marcado en la maqueta HTML | Sale de |
|---|---|---|---|
| Barra pública (marca, producto, tema) | `components/flit/LayoutPublico.tsx` **evolucionado**: `producto="Torre de control"`, `ancho={1240}` y una prop **nueva** `acciones?: ReactNode` que pinta `<div class="barra__acciones">` (la clase ya existe en `kit-propuesta.css:43`) | `header.barra[data-kit=barra-publica] > span.barra__marca (img.logo.logo--claro + img.logo.logo--oscuro + span.barra__producto) + div.barra__acciones` | `LayoutPublico.tsx`, `kit-propuesta.css` / `kit-ui.css` (`.barra`) |
| Botón de tema | `button.tema-kit` con `aria-pressed={oscuro}`, igual que `FlitTopbar.tsx:94`. El estado lo lleva un `TemaTorreCliente` propio (clave `flito-torre-cliente-tema`), **no** `ThemeProvider` | `button.tema-kit[aria-pressed=true][aria-label="Tema oscuro"][data-tip="Cambiar entre tema claro y oscuro"]` | `FlitTopbar.tsx`, `kit-ui.css:55` |
| Cabecera | `PageHeaderCard` (title = nombre de la compañía, subtitle, `actions` = Excel) **sin** `miga`. Los chips y «Actualizado» van como hijos o como prop de meta | `div.page-header.kit-header--sin-ilus > div.page-header__texto (h1, p, div.fila de chips) + div.page-header__acciones` | `torre-360.html`, `torre-detalle.html` |
| Chip «Torre activa» / «Torre inactiva» | `StatusChip tone="success"` / `tone="neutral"` (o `EtiquetaEstado`) | `span.kit-etiqueta[data-tono=ok\|neutro] > span.kit-etiqueta__punto` | `torre-detalle.html` (estados) |
| «Concesión: N compañías ▾» | botón con `ENLACE_KPI` + `aria-expanded` | `button.enlace-btn[aria-expanded] + .chev` | `torre-kpi-explicable.html` («¿Cómo se calcula?») |
| «Actualizado hoy a las 10:42» | texto `text-sm` en `--color-text-tertiary` | `span.nota` | `torre-maqueta.css` `.nota` |
| Primaria «Descargar Excel» | `GradientButton` primario (o `claseBoton('primary')`) | `button.btn[data-variante=primario]` con el svg de descarga de `torre-360.html` | `torre-360.html`, `torre-detalle.html` |
| Barra de periodo | Piezas de `useRangoTorre` **adaptadas**: `campos` (Desde/Hasta con `flitInp`) y `atajos` (`FiltroSegmentado`), **sin** `mes` ni compañía. El tope de 24 meses se suma a `errorRangoTorre` | `section.pila[aria-label=Periodo] > div.fila > div.campo (label + input.control[type=date]) ×2 + div.kit-segmentado (button.chip.chip--sm[aria-pressed]) ×4` + `p.pie-gris` | `RangoTorre.tsx`, `FiltroSegmentado.tsx` |
| Pestañas | `Pestanas` con `onElegir` (sin `to`) | `nav.kit-pestanas > a.kit-pestana[aria-current=page]` (en la app son `button`) | `torre-kpi-explicable.html` |
| Tarjeta de bloque | `BloqueTorre` (`PaginaTorre.tsx:77`): `card` + `card__cabeza`, `h2`, subtítulo y `accion` (chip «Hoy» o «¿Cómo se calcula?») | `section.card.pila > div.card__cabeza > div (h2 + p)` + `span.chip-foto` | `torre-360-para-hoy.html` |
| Rejillas | `REJILLA_KPI` y `REJILLA_2` (`PaginaTorre.tsx:97-98`) | `.rejilla-kpi`, `.rejilla-2` | `torre-maqueta.css` |
| Chip «Hoy» | `StatusChip tone="neutral"` con el texto «Hoy» y `title="Estas cifras son de hoy: no dependen del periodo elegido."` | `span.chip-foto[title=…]Hoy` | `.chip-foto` |
| Panel de detalle | `FlitModal` con `full` y `antetitulo="Detalle"`, más el contenido de `TablaDetalleTorre` adaptado a `ResultadoDetalleTorreCliente` (columnas públicas, sin orden ni «Abrir trámite») y `Paginacion` | `div.kit-velo > div.kit-modal[role=dialog] > div.kit-modal__cabeza (span.kit-modal__ante + h2.kit-modal__titulo + button.kit-modal__cerrar) + div.kit-modal__cuerpo` | `torre-ficha-placa.html` (contenedor), `torre-detalle.html` (contenido) |
| Tabla del detalle | `DataTable` (≥ lg tabla, < lg tarjetas) | `div.tabla-wrap[data-kit=tabla][data-modo=tarjetas] > table` con `td[data-etiqueta]` | `torre-detalle.html` |
| Paginación | `Paginacion` | `div.kit-paginacion.paginador` | `torre-detalle.html` |
| Esqueletos | `kit-esqueleto`, `EsqueletoParaHoy` | `.kit-esqueleto.esq-kpi`, `.esq-graf`, `.esq-fila` | `torre-kpi-explicable.html`, `torre-360.html` |
| Vacío o error de página | `FlitEmpty` / `card` + `kit-vacio` (`role=alert` en el error) | `section.card > div.kit-vacio[data-kit=vacio\|error]` (+ `span.kit-disco.disco-72` con svg) | `torre-ficha-placa.html`, `torre-detalle.html` |
| Error de bloque | `InlineAlert tono="danger"` con `accion` = Reintentar | `div.kit-alerta[data-tono=danger][role=alert] > span + button.btn.secondary.sm` | `torre-360-para-hoy.html` |
| Vacío de bloque | `p.grafico-vacio` (el de `Dona` y `LineaTendencia`) | `p.grafico-vacio` | `Graficos.tsx` |
| Toast | `toastOk` / `toastError` (`ToastFlito.tsx`) | `div.kit-aviso[data-tono=ok\|danger][role=status] > span.kit-aviso__texto + button.kit-aviso__cerrar` | `torre-detalle.html` (vista toast) |

### 6.2 Las 22 piezas de contenido

| # | Pieza | Componente / composición | Clase en la maqueta | Patrón de origen | Abre (origen público §5.3) |
|---|---|---|---|---|---|
| 1 | Alerta: borradores abandonados (> 5 días) | **`ParaHoy` adaptado**: misma `FilaFrente` (`StatusChip` de severidad, cifra, frase y enlace), pero la acción es un `button` con `ENLACE_KPI` que abre el panel, en vez del `Link` a `rutaDestino` (sin `useAuth` ni `hasPage`) | `ul.frentes > li.frente > span.kit-etiqueta[data-tono] + span.frente__cifra + span.frente__frase + button.enlace-btn` | `torre-360-para-hoy.html` | `alerta_borrador_abandonado` |
| 2 | Alerta: radicados sin respuesta del organismo (> 2 días) | ídem | ídem | ídem | `alerta_sin_respuesta_organismo` |
| 3 | Alerta: SOAT por vencer (30 días) | ídem | ídem | ídem | `alerta_soat_por_vencer` |
| 4 | Alerta: SOAT sin soporte (> 24 h) | ídem | ídem | ídem | `alerta_soat_sin_gestion` |
| 5 | Alerta: impuestos sin soporte (> 24 h) | ídem | ídem | ídem | `alerta_impuesto_sin_gestion` |
| 6 | Alerta: aprobados sin soporte de pago | ídem | ídem | ídem | `alerta_aprobado_sin_soporte` |
| 7 | Alerta: trámites retenidos | ídem | ídem | ídem | `alerta_retenido` |
| — | Línea «Al día: …» (alertas en 0) | `p` con `--color-text-tertiary` | `p.pie-gris` | `torre-360-para-hoy.html` | — |
| 8 | KPI Creados | **Composición de `KpiExplicable` sin router**: `KpiCard` + frase + `BotonComoSeCalcula`/`DefinicionCalculo` + un **botón** «Ver los N →» que abre el panel. `KpiExplicable` no se usa tal cual porque depende de `useAuth`, `hasPage` y `Link`. Variación con `textoVariacion` (`formatoTorre.ts:162`) | `div.kpi-exp > div.kpi-exp__cabeza + span.kpi-exp__cifra + p.kpi-exp__frase + div.kpi-exp__acciones (button.enlace-btn--secundario + button.enlace-btn) + p.kpi-exp__definicion[hidden]` | `torre-kpi-explicable.html` | `creados` |
| 9 | KPI Aprobados | ídem | ídem | ídem | `aprobados` |
| 10 | KPI Tasa de aprobación (+ el avance que reemplaza al embudo) | ídem, con `pie` = desglose de tres botones (patrón `DesgloseCifra`, `TablaAreaTorre.tsx:88`) | ídem + `p.kpi-exp__frase` con tres `button.enlace-btn` en línea | `torre-kpi-explicable.html` («Conversión a facturado») | `creados` · `radicados_de_creados` · `aprobados_de_creados` |
| 11 | KPI Tiempo a aprobación (mediana y p90) | ídem; la cifra es la mediana y el p90 va en la frase | ídem | ídem | `aprobados` (la base, §5.3 «cifras derivadas») |
| 12 | KPI En curso ahora, por estado | ídem, con chip «Hoy» y `pie` = desglose por estado (los 3 estados con más trámites y «otros N»), cada uno como botón | ídem + `span.chip-foto` | ídem | `en_curso` (+ corte `flit_estado`) |
| 13 | Tabla por organismo | `FlitTable matriz` (`flitPageKit.tsx:97`) con cifras como `celda-btn` y `fila-total`; primera columna `th[scope=row]` fija | `div.tabla-wrap.kit-matriz[data-modo=matriz] > table.matriz` · `td.num > button.celda-btn` · `span.celda-cero` · `tr.fila-total` | `torre-operativa-inventario.html` | `creados`/`aprobados`/`rechazados_de_creados` + corte `organismo`; «Creados hoy» = `creados` con `hoy:true` |
| 14 | Tabla por gestor (solo el nombre) | ídem, con la fila «Los demás (n)» en texto | ídem | ídem + `torre-explorador-ver-registros.html` («Los demás») | corte `gestor` |
| 15 | Tabla por estado | ídem, **sin** la columna «Aprobados» | ídem | ídem | corte `flit_estado` |
| 16 | Tabla por tipo de trámite | ídem | ídem | ídem | corte `tipo_tramite` |
| 17 | Tabla por compañía de la concesión (solo cabeza) | ídem | ídem | ídem | corte `compania` |
| 18 | Gráfica creados frente a aprobados (por día, semana o mes) | `BarrasGrupo` con `fluido` (series `SERIE_KIT.azul` = Creados y `SERIE_KIT.verde` = Aprobados), más la matriz «Cifras de la gráfica» de 2 filas con `celda-btn` | `div.grafico[data-kit=barras] > svg` (guías `.grafico__guia`, ejes `.grafico__eje`) + `ul.leyenda` + `div.tabla-wrap.kit-matriz` | `torre-360.html` (gráfico), `torre-operativa-inventario.html` (matriz) | `creados` / `aprobados` + corte `dia`/`semana`/`mes` |
| 19 | Antigüedad de lo en curso (5 tramos) | **`RankingTorre` compuesto**: la misma rejilla (rótulo, `AvanceBarra` y cifra), con la cifra como `celda-btn` en vez de `<strong>` | `ul.ranking > li (span + div.avance > span.avance__barra > span[style=width] + small) + button.celda-btn` | `RankingTorre.tsx`, `torre-maqueta.css .ranking` | `en_curso` + corte `tramo_antiguedad` |
| — | ~~Embudo~~ | Fuera: se integra en la pieza 10 (§2.3). La alternativa B usa la misma composición que la 19 | — | — | — |
| 20 | SOAT: pagados en el periodo · vigencia RUNT (vigente, sin registro, sin verificar) · vencen por semana | `BloqueTorre` + `ListaFila` (`Bloques.tsx:38`) con `accion` = `celda-btn` | `section.card > ul.lista-fila > li (span.lista-fila__texto > strong) + button.celda-btn` | `torre-360.html` («Los 5 riesgos de hoy» usa `lista-fila`) | `soat_pagados` · `soat_vigencia` + corte `vigencia` · `soat_por_vencer` + corte `semana` |
| 21 | Impuestos vehiculares: por estado · novedades por motivo | ídem | ídem | ídem | `impuestos_por_estado` + corte `estado` · `impuestos_con_diferencia` · `impuestos_direccion_pendiente` |
| 22 | Derechos de tránsito: pagados, con soporte y sin soporte | ídem, con la nota de suma | ídem + `p.pie-gris` | ídem | `derechos_pagados` · `derechos_con_soporte` · `derechos_sin_soporte` |

**Componentes que se crean** (diseño técnico §9, B2): `components/torre-cliente/{BloqueAlertas, BloqueIndicadores, BloqueGraficas, TablaTorreCliente, BloqueServicios, PanelDetalle, TemaTorreCliente}.tsx`. Son **composiciones** de las piezas de arriba, no un estilo nuevo. **Ningún color, sombra ni radio propio.**

**Lo que no se reutiliza, y por qué:**
- `KpiExplicable`, `ParaHoy`, `EnlaceDestino`, `PaginaTorre` y `BarraFiltrosTorre` dependen de `useAuth`, `hasPage`, `rutaDestino` y `Link` a rutas internas.
- `FichaPlacaDrawer` es interno.

De esos componentes se calca **el marcado y las clases**, y la acción se cambia por un `onAbrirDetalle(pedido)`. Si `frontend-agent` puede extraer una variante «sin router» sin tocar el comportamiento interno (por ejemplo, `FilaFrente` con `accion: ReactNode`), es preferible a duplicar; lo decide él con P8.

---

## 7. Pantalla 3 — Pestaña «Torre de control» en `ModalCliente`

### 7.1 Wireframe de escritorio, activa

```
┌ FlitModal wide «Editar · Transportes Demo S.A.S.» ────────────────────────────────────────────┐
│ ( Datos y servicios ) ( Datos fiscales ) ( Tarifas ) [ Torre de control ]   ← FlitPillGroup   │
│                                                                                               │
│ Torre de control                                                     (h3, text-sm semibold)   │
│ Un enlace sin usuario ni contraseña para que el cliente vea sus trámites y cifras en FLITO.   │
│ ───────────────────────────────────────────────────────────────────────────────────────────── │
│ Torre activa                                                              [ ══● ] FlitSwitch  │ ← fila de FilaServicio
│ ───────────────────────────────────────────────────────────────────────────────────────────── │
│ Enlace                                                                                        │
│ [ https://flito.flit.com.co/torre-cliente#k3Jx…9Qa         (readonly) ] [Copiar enlace]       │ ← primaria
│ Abrir la torre ↗   ·   Regenerar enlace                                                       │ ← enlace-btn · btn ghost
│ (i) Es cabeza de concesión: el enlace incluye sus 4 compañías.          (kit-alerta info)     │
│ ───────────────────────────────────────────────────────────────────────────────────────────── │
│ Enlace creado el 2 dic 2026 · regenerado el 5 dic 2026.                        (.nota)        │
│ ───────────────────────────────────────────────────────────────────────────────────────────── │
│ Excel de la torre: periodo con atajos y [⤓ Descargar Excel] (secundaria). Ver §7.7.           │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.2 Teléfono (< lg)

El modal ocupa el ancho completo. Las pills tienen scroll horizontal, como ya hacen. La URL pasa a ancho completo con «Copiar enlace» **debajo**, también a ancho completo. «Abrir la torre» y «Regenerar enlace» envuelven en una línea. El bloque del Excel se describe en §7.7.2.

### 7.3 Estados

| Estado | Qué se ve | Copy |
|---|---|---|
| **Cargando** | La fila del interruptor y la del enlace con `kit-esqueleto` (dos filas de 40 px), con `aria-busy` | Lector: «Cargando la torre de control del cliente» |
| **Error** (GET falló) | `InlineAlert` peligro con **Reintentar**. Sin interruptor: no se sabe el estado | «No pudimos cargar la torre de control de este cliente. Intente de nuevo.» · [Reintentar] |
| **Nunca activada** (`existe=false`) | Interruptor apagado. En lugar del enlace, un texto de ayuda y «Activar torre» (primaria). Sin Copiar ni Regenerar. El bloque del Excel **sí** está (§7.7, D-E1) | «Al activarla se crea el enlace. Lo podrá copiar aquí y enviarlo al cliente.» |
| **Activa** | §7.1 | — |
| **Inactiva con enlace** | Interruptor apagado. La URL se ve (readonly) y «Copiar enlace» y «Regenerar enlace» siguen. Sin «Abrir la torre». El bloque del Excel sigue (§7.7). Aviso informativo | Aviso: «El enlace se conserva. Mientras la torre esté inactiva, quien lo abra verá que está inactiva y no verá cifras.» |
| **Cliente desactivado** (`clients.active = false`) con la torre activa | Lo mismo que «Activa», más un `kit-alerta warn` | «Este cliente está inactivo: quien abra el enlace verá la torre como inactiva.» |
| **Cambiando** (PUT o POST en curso) | `FlitSwitch ocupado` (`aria-busy`). Los botones afectados quedan deshabilitados con «Activando…», «Regenerando…» | — |

### 7.4 Acciones

| Acción | Peso | Comportamiento y copy |
|---|---|---|
| **Copiar enlace** | **Primaria única de la pestaña** (`claseBoton('primary')`) | `navigator.clipboard.writeText(url)` → toast «Enlace copiado.». Si falla: se **selecciona** el texto del input y va el toast «No pudimos copiar. El enlace quedó seleccionado: cópielo con Ctrl+C.». El botón cambia 2 s a «Enlace copiado ✓», con `aria-live`, igual que el precedente de `DetalleCaso.tsx`. |
| Torre activa (interruptor) | `FlitSwitch` en una fila con la forma de `FilaServicio` | **Se aplica al instante** con `PUT {activa}`. La pestaña no tiene «Guardar»: es como «Tarifas», fuera del formulario de «Datos y servicios». Toasts en §9. Si el PUT falla, el interruptor **vuelve** a su valor y va un toast de error. |
| Abrir la torre ↗ | `.enlace-btn` (`target="_blank" rel="noopener noreferrer"`) | Para que el admin vea lo que ve el cliente. `aria-label="Abrir la torre de control del cliente (se abre en otra pestaña)"`. |
| Regenerar enlace | **Secundaria** (`claseBoton('ghost','sm')`, texto en `--flit-danger-ink`) | Abre la confirmación §7.5. |
| Descargar Excel | Secundaria (`claseBoton('secondary')`, `h-10`) | El libro completo del **periodo elegido** (Desde/Hasta y atajos, con tope de 24 meses), con la torre activa, inactiva o nunca activada. La spec completa está en §7.7. |

### 7.5 Confirmación de «Regenerar enlace»

```
┌ FlitModal (max-w-md) «¿Regenerar el enlace?» ─────────────────────┐
│ El enlace actual dejará de funcionar de inmediato. Quien lo tenga  │
│ verá «Este enlace no es válido» y necesitará el enlace nuevo.      │
│                                                                    │
│ La torre conserva su estado (activa o inactiva).                   │
│                                                                    │
│                         [Cancelar]   [Regenerar enlace]            │
│                       (secundario)   (claseBoton('alerta'))        │
└────────────────────────────────────────────────────────────────────┘
```

- El foco inicial va a **Cancelar**: en una acción destructiva, la salida segura se elige por defecto.
- Si se confirma, el POST se lanza, la URL nueva aparece en el campo, el foco va a «Copiar enlace» y sale el toast «Enlace regenerado. Copie el nuevo y envíelo al cliente.».
- Si el POST falla, la confirmación queda abierta con `role="alert"` en el modal: «No pudimos regenerar el enlace. El enlace actual sigue funcionando. Intente de nuevo.».

### 7.6 Permiso y comportamiento por rol

- La pestaña solo aparece con `hasFuncion('clients.torre_cliente.gestionar')`, que llega como prop desde `Clients.tsx` (igual que `editaAutogestion`). La función se siembra a `admin` y la decisión técnica 6 (exclusiva o delegable) es de architecture o security.
- Sin la función, la pestaña no se pinta. No hay pantalla de «sin permiso».
- No hay roles nuevos: solo `USER_ROLES`. «Operaciones» es `admin`; el rol `operaciones` no existe.


### 7.7 Descargar Excel (B3 · decisión de David, 2026-12-09)

**Qué vino a hacer.** A veces el admin necesita bajar el mismo libro que ve el cliente, con el periodo que él elija. Por ejemplo, el mes anterior para enviárselo, o los últimos 12 meses para preparar una reunión. **El trabajo principal de la pestaña no cambia:** encender la torre y copiar el enlace.

**Dónde va y por qué no compite.**
- Es un bloque propio al **final** de la pestaña, debajo del enlace y de la nota «Enlace creado el…», y lo separa un `border-t` (el mismo borde de la fila del interruptor).
- Lo primero sigue siendo el interruptor y el enlace.
- El bloque **no tiene primaria**: su botón es **secundario**. La primaria de la pestaña sigue siendo la que era: «Copiar enlace», o «Activar torre» en «nunca activada».
- **Funciona con la torre activa, inactiva o nunca activada.** El Excel es del cliente, no del enlace.

#### 7.7.1 Wireframe de escritorio (≥ lg), con la torre activa

```
┌ Pestaña «Torre de control» · parte baja (≥ lg) ───────────────────────────────────────────────┐
│ …(interruptor, enlace con «Copiar enlace» = primaria, «Abrir la torre», «Regenerar enlace»)…  │
│ Enlace creado el 2 dic 2026 · regenerado el 5 dic 2026.                        (.nota)        │
│ ───────────────────────────────────────────────────────────────────────────────────────────── │
│ Excel de la torre                                                     (h4 · text-sm semibold) │
│ El mismo libro que descarga el cliente: todas las hojas y el detalle de trámites con placa.   │
│                                                                                               │
│ Desde            Hasta                                                                        │
│ [01/12/2026]  →  [09/12/2026]          ← flitInp h-10 · max = hoy (Bogotá)                    │
│ Atajos                                                                                        │
│ (● Este mes) (Mes anterior) (Últimos 6 meses) (Últimos 12 meses) (Este año)   ← chips h-10    │
│                                                                                               │
│ Del 1 al 9 de diciembre de 2026 · hasta 24 meses.            [⤓ Descargar Excel] (secundaria) │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Orden del DOM:** título → frase → fechas → atajos → (error) → resumen y botón. Es el mismo en escritorio y en el teléfono.
- **Fechas y atajos:** van en la misma fila con `flex-wrap`, como en `PeriodoTorreCliente`. En el ancho del cuadro (`FlitModal wide`), los 5 atajos caen bajo las fechas.
- **Resumen del rango:** `p` en `--color-text-tertiary` (`.nota`). Se arma con `fraseRango(desde, hasta)` más «· hasta 24 meses.». Avisa del tope **antes** de que haga falta el error.
- **En «nunca activada» e «inactiva»**, la frase suma: «Puede descargarlo aunque la torre no esté activa.». Si es cabeza de concesión en «nunca activada» (donde no se pinta el aviso de alcance), la frase suma también «Incluye sus {n} compañías.».

**Rango inválido (Desde posterior a Hasta):**

```
Desde            Hasta
[20/11/2026]  →  [10/11/2026]      ← los dos con aria-invalid; borde --flit-danger-ink
⚠ La fecha «Desde» es posterior a «Hasta». Corrija una de las dos.      ← p aria-live="polite"
Atajos (Este mes) (Mes anterior) (Últimos 6 meses) (Últimos 12 meses) (Este año)   ← ninguno marcado
Hasta 24 meses por archivo.                          [⤓ Descargar Excel] (deshabilitado)
```

**Preparando:**

```
Desde / Hasta / Atajos                              ← fieldset disabled (no se cambian a mitad)
Del 1 al 9 de diciembre de 2026 · hasta 24 meses.   [◌ Preparando Excel…] (aria-busy, deshabilitado)
```

#### 7.7.2 Teléfono (< lg)

```
┌ 375 px ─────────────────────────────┐
│ Excel de la torre                   │
│ El mismo libro que descarga el      │
│ cliente: todas las hojas y el       │
│ detalle de trámites con placa.      │
│ Desde             Hasta             │ ← grid-cols-2 (como RangoTorre)
│ [01/12/2026]      [09/12/2026]      │
│ Atajos                              │
│ (● Este mes) (Mes anterior)         │ ← envuelven, gap-2 (decisión 4 aprobada)
│ (Últimos 6 meses)                   │
│ (Últimos 12 meses) (Este año)       │
│ Del 1 al 9 de diciembre de 2026 ·   │
│ hasta 24 meses.                     │
│ [⤓ Descargar Excel]  (ancho total)  │ ← w-full sm:w-auto
└─────────────────────────────────────┘
```

En una línea: el cuadro ocupa el ancho completo (§7.2). Desde y Hasta van en 2 columnas, los atajos envuelven con `gap-2`, el error ocupa la línea completa y «Descargar Excel» queda al final, a ancho completo. Ningún control lleva `min-w`.

#### 7.7.3 Controles y validaciones

| Control | Componente del kit | Comportamiento |
|---|---|---|
| Desde / Hasta | El patrón de periodo de la vista pública, `PeriodoTorreCliente` (§4.7 y §6.1 «Barra de periodo»): los `campos` de `useRangoTorre` con `flitInp` **+ `h-10`**, `type="date"` y `<label>` visible | Por defecto, **Este mes** (el 1 del mes en curso de Bogotá hasta hoy). `max` = hoy. Editar a mano desmarca el atajo. Nada va a la URL ni a `localStorage`. Al volver a la pestaña se reinicia en «Este mes» |
| Atajos | `FiltroSegmentado` con rótulo «Atajos» (chip `h-10`, `aria-pressed`, `gap-2`) | **Este mes · Mes anterior · Últimos 6 meses · Últimos 12 meses · Este año.** Llenan Desde y Hasta con `rangoDePeriodo`. «Últimos 12 meses» es **nuevo** y sigue la regla de «Últimos 6 meses»: va alineado a mes (el mes en curso y los 11 anteriores, hasta hoy). En diciembre coincide con «Este año» (D-E2) |
| Resumen del rango | `p.nota` con `aria-live="polite"` | «Del 1 al 9 de diciembre de 2026 · hasta 24 meses.». Con el rango inválido: «Hasta 24 meses por archivo.» |
| **Descargar Excel** | `GradientButton variant="secondary"` con `ocupado` (o `claseBoton('secondary','md','h-10 min-h-0 w-full sm:w-auto')`) y el ícono de descarga de la cabecera pública | Descarga el libro del rango (§7.7.6). **Secundario**: no compite con «Copiar enlace» ni con «Activar torre» |

**Requisitos para `frontend-agent` derivados de reutilizar el patrón (no hay estética nueva):**
- `PeriodoTorreCliente` recibe la lista de atajos por prop. El default son los 4 de la vista pública; el admin pasa los 5.
- `ultimos_12m` se suma a `formatoTorre` solo en la web, porque el contrato manda `desde`/`hasta`, no el preset.
- El validador es el mismo que el de la vista pública (`errorRangoTorre` más el tope de 24 meses).

**Validaciones (error de campo, nunca toast):**

| Caso | Copy (en `p` con `aria-live="polite"`, con ⚠ además del color) | Botón |
|---|---|---|
| Fecha incompleta | Escriba la fecha completa en «Desde» y en «Hasta». | Deshabilitado |
| Desde posterior a Hasta | La fecha «Desde» es posterior a «Hasta». Corrija una de las dos. | Deshabilitado |
| Fecha futura (`max` impide elegirla en el selector; aplica si se escribe a mano) | Las fechas llegan hasta hoy. Corrija «Hasta». | Deshabilitado |
| Más de 24 meses (la misma regla que `exigirTopesRango` del API) | El periodo puede tener hasta 24 meses. Acorte «Desde» o «Hasta». | Deshabilitado |

- Las dos fechas llevan `aria-invalid` y `aria-describedby` hacia el error, con el borde en `--flit-danger-ink` (igual que `RangoTorre`).
- **Diferencia con la vista pública:** aquí **no** va el aviso «Las cifras corresponden al último periodo válido», porque no hay ningún resultado en pantalla que conservar.
- Si el servidor responde `400 RANGO_EXCEDIDO` pese a la validación (por ejemplo, porque cambió el día), se muestra el mismo copy de «más de 24 meses» como error de campo, no como toast.

#### 7.7.4 Estados

**El bloque, según el estado de la pestaña (§7.3):**

| Estado de la pestaña | ¿Se ve el bloque del Excel? |
|---|---|
| Cargando | **No.** Los dos esqueletos actuales no cambian, y el bloque aparece con el resto |
| Error (falló el GET) | **No.** Queda un solo aviso con un solo «Reintentar» |
| Nunca activada | **Sí** (propuesta D-E1), con la frase «Puede descargarlo aunque la torre no esté activa.» |
| Activa | Sí |
| Inactiva con enlace | Sí, con la misma frase añadida |
| Cliente desactivado | Sí |
| Cambiando (PUT o regenerar en curso) | Sí, y se puede usar: el bloque no depende del interruptor |

**La acción (el bloque no carga datos al abrir; sus estados son los de la descarga):**

| Estado | Qué se ve | Copy |
|---|---|---|
| **Reposo (lleno)** | Las fechas en «Este mes», el resumen y el botón habilitado | §7.7.1 |
| **Rango inválido** | El error de campo y el botón deshabilitado | §7.7.3 |
| **Preparando (cargando)** | `GradientButton ocupado` muestra el girador del kit y el texto «Preparando Excel…», con `aria-busy` y el botón deshabilitado. Fechas y atajos quedan en un `fieldset disabled`, para que nadie cambie el rango a mitad. El resto de la pestaña sigue usable. Hay un solo pedido a la vez | Texto para lector (`role="status"`, oculto): «Preparando el Excel del 1 al 9 de diciembre de 2026.» |
| **Listo** | **Toast breve** de éxito (4 s, cerrable), y el botón vuelve a reposo. El rango se conserva y **el foco vuelve al botón**: al deshabilitarse lo había perdido | «Listo: se descargó el Excel del 1 al 9 de diciembre de 2026.» |
| **Error** | **Toast de error** (`toastError`: 10 s, cerrable, `role="alert"`). El rango se conserva y el foco vuelve al botón | Ver la tabla siguiente |
| **Vacío** (el periodo no tiene registros) | **No se inventa un estado.** El libro se descarga igual que el del cliente, con sus hojas vacías y la nota de que no hay registros en ese periodo (lo confirma R11) | — |
| **Cierra el cuadro mientras se prepara** | La descarga **no se cancela**: el archivo baja y el toast sale igual | — |

**Copy de los errores.** Nunca va el mensaje crudo del API. `lib/torreCliente.ts` traduce cada respuesta. Toast con id `torre-cliente-excel-<clienteId>`, uno por acción.

| Respuesta | Toast | «Reintentar» |
|---|---|---|
| 503, red o desconocido | No pudimos generar el Excel. Intente de nuevo en un momento. | **Sí** (otro intento puede salir distinto) |
| Tiempo agotado (90 s, `api.ts`) | El Excel tardó demasiado. Acorte el periodo e intente de nuevo. | No |
| 422 (el detalle de trámites pasa de 10.000 filas) | El detalle de trámites de ese periodo pasa de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo. | No |
| 429 (limitador de exportación) | Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo. | No |
| 403 (perdió la función a mitad de sesión) | Su usuario ya no tiene permiso para gestionar la torre de este cliente. | No |

#### 7.7.5 Feedback de cada control (hover sutil y foco visible)

| Control | Hover | Foco | Seleccionado o deshabilitado |
|---|---|---|---|
| Chips de atajos (`FiltroSegmentado`) | Velo `--kit-hover`. Si está marcado, `brightness .95` | El del kit | `aria-pressed="true"`: relleno azul del kit, la misma forma que la vista pública |
| Desde / Hasta (`flitInp`) | Borde `--kit-azul` | Borde azul y sombra del kit | Inválido: borde `--flit-danger-ink` y ⚠. Deshabilitado (preparando): `--kit-hover` y `cursor: not-allowed` |
| «Descargar Excel» (`.btn.secondary`) | `--color-accent-soft` | `flit-focus` | Deshabilitado: el del kit. Ocupado: girador y `cursor: progress` |

- **Hay que verificarlo en la maqueta:** el girador por defecto del kit (`.btn[aria-busy="true"]::before`, `kit-ui.css:297`) es **blanco**. En `.btn.secondary`, cuyo fondo es la superficie, puede no verse en el tema claro.
- Si no se ve, la corrección es una regla del kit con los tokens de `.girador` (`--kit-hover` / `--kit-azul`), **sin HEX**. La decide `frontend-agent`.
- Sin animaciones, sombras ni gradientes nuevos.

#### 7.7.6 Permiso y datos

- **Permiso:** la misma función `clients.torre_cliente.gestionar` de §7.6. Sin ella, la pestaña no existe y, con ella, el bloque.
- **Endpoint (resuelve R4 con la opción b):** `POST /api/flito/torre-cliente/companias/:clienteId/exportar`.
  - Body `{ desde, hasta }`. Nada va en la query.
  - `authMiddleware` + `requireRole('admin')` + la función.
  - Limitador de exportación (regla 18).
  - El mismo libro que `/exportar` público: `escribirLibro`, las mismas hojas y el mismo alcance (una cabeza incluye su concesión; una hija, solo ella).
  - **No** exige enlace ni torre activa.
  - Se llama desde `lib/torreCliente.ts`, con descarga por blob.
- **Nombre del archivo:** ver D-E3.
- **Datos personales:** el libro lleva placas y nombres de gestor. El registro en `pii_access_log` (regla 16) lo decide `security-agent` (R10).

#### 7.7.7 Mapa al kit

| Pieza | Componente o clase | Maqueta HTML |
|---|---|---|
| Bloque | `section` con `aria-labelledby`, `space-y-3 border-t pt-3` (el borde con `--color-border`) | `section.pila` con `border-top` |
| Título | `h4` `text-sm font-semibold` (`--color-text-primary`) | `h4.area-titulo` |
| Frase | `p` `text-sm` (`--color-text-secondary`) | `p.nota` |
| Fechas y atajos | `PeriodoTorreCliente` (los `campos` de `useRangoTorre` y `FiltroSegmentado`) | `div.campo > label + input.control[type=date]` ×2 · `div.kit-segmentado.tc-atajos > button.chip.chip--sm[aria-pressed]` ×5 |
| Error de rango | `p` con `aria-live="polite"` y `--flit-danger-ink` (la de `RangoTorre`) | `p.pie-gris` con ⚠ |
| Botón | `GradientButton variant="secondary" ocupado` | `button.btn.secondary[data-variante=secundario]` |
| Toasts | `toastOk` / `toastError` (`ToastFlito.tsx`) | `div.kit-aviso[data-tono=ok\|danger]` |

**Sugerencia para quien implemente:** un componente `components/clientes/TorreClienteExcel.tsx` que `TorreClienteEnlace` monta al final del estado «listo». Así la pestaña no crece. El comentario de cabecera de `TorreClienteEnlace.tsx`, línea 9 («Fuera de este bloque: «Descargar Excel» del mes en curso…»), queda desactualizado.

#### 7.7.8 Notas para QA

1. El bloque aparece en «activa», «inactiva», «nunca activada» y «cliente desactivado». No aparece en «cargando» ni en «error».
2. Al abrir: «Este mes» marcado, del 1 del mes hasta hoy (Bogotá). Cada atajo llena sus fechas reales; editar a mano lo desmarca.
3. «Últimos 12 meses» va del 1 del mes de hace 11 meses hasta hoy. En diciembre coincide con «Este año».
4. Desde posterior a Hasta, más de 24 meses, Hasta posterior a hoy y la fecha incompleta muestran el error **en línea** (sin toast), con el botón deshabilitado.
5. Mientras se prepara: el girador es **visible en claro y en oscuro**, el texto dice «Preparando Excel…», fechas y atajos no se pueden cambiar, y el interruptor y «Copiar enlace» siguen usables. Al terminar, el foco vuelve al botón.
6. El libro es el mismo que el del cliente para el mismo rango: mismas hojas, mismo alcance de concesión y el detalle de trámites con placa. Se descarga **con la torre inactiva y sin enlace**.
7. Errores 503, tiempo agotado, 422, 429 y 403: un toast cerrable con el copy de §7.7.4, sin mensaje crudo ni código. «Reintentar» solo aparece en el genérico.
8. Ni las fechas ni el rango aparecen en la URL. El pedido es `POST` con body.
9. Si se cierra el cuadro durante la descarga, el archivo baja igual y sale el toast.
10. A 375 px: las fechas en 2 columnas, los atajos envueltos y el botón a ancho completo. Nada desborda.

#### 7.7.9 Decisiones (David, 2026-12-09: las cinco recomendadas)

| # | Decisión | Decidido | Alternativa descartada |
|---|---|---|---|
| D-E1 | ¿Se descarga en «nunca activada»? | **Sí.** El Excel es del cliente, no del enlace. Exigir la activación obligaría a crear un enlace público solo para bajar un archivo, que es justo lo que no se quiere | Ocultar el bloque hasta activar la torre |
| D-E2 | Atajos | **5:** Este mes · Mes anterior · Últimos 6 meses · Últimos 12 meses · Este año. «Mes anterior» es el caso típico del informe mensual al cliente | Quitar «Este año», que en diciembre repite «Últimos 12 meses» |
| D-E3 | Nombre del archivo | **Con la razón social:** `torre-cliente-<razon-social-en-kebab>-<desde>_<hasta>.xlsx`. El admin baja libros de varios clientes, y el archivo vive en su equipo, no en una URL. `security-agent` confirma que no aplica a un cliente que sea persona natural (R10) | El mismo nombre que el público: `torre-cliente-<desde>_<hasta>.xlsx` |
| D-E4 | Éxito | **Toast breve** (4 s, cerrable): es coherente con §9.2, y dentro del cuadro el indicador de descarga del navegador se pierde fácil | Sin toast |
| D-E5 | ¿El bloque se ve siempre? | **Sí, visible**, con un botón secundario. Plegarlo le suma un clic al caso mensual | Acordeón «Descargar Excel ▾» |

**Descartes:**
- **Excel como primaria:** competiría con «Copiar enlace», que es el trabajo de la visita.
- **El selector «Mes» de `RangoTorre`:** los atajos y las fechas ya cubren el caso, y un tercer control es densidad.
- **Un modal aparte para elegir el periodo:** un clic y una capa más para algo que cabe en la pestaña.
- **El aviso de «último periodo válido»:** aquí no hay resultado que conservar.

**Densidad:** sube de forma acotada. Es un bloque propio bajo el enlace, por decisión de David, y no cambia lo que se ve primero ni la primaria.

---

## 8. Responsive (< lg), pantalla por pantalla

| Pantalla | Comportamiento |
|---|---|
| Barra pública | Logo, producto y tema en una línea. Padding de `kit-ui.css:432`. |
| Cabecera pública | Título y subtítulo arriba. Los chips envuelven y «Descargar Excel» se apila debajo, a ancho completo. |
| Periodo | Desde y Hasta en 2 columnas (`grid-cols-2`). Los atajos en una fila con scroll táctil. El error de rango en la línea completa. |
| Alertas | `.frente` cambia a 2 columnas (chip y cifra arriba; frase y enlace en la línea completa), según `torre-maqueta.css:110-115` y `ParaHoy.tsx:45`. |
| Pestañas | `kit-pestanas` con scroll horizontal. |
| KPI | Una por fila (`auto-fit 220`). El desglose del pie envuelve. |
| Gráfica | `BarrasGrupo fluido`: «Deslice para ver todos los cortes», eje Y fijo. La matriz de cifras con scroll y la primera columna fija. |
| Tablas | Matriz con scroll horizontal y la primera columna fija (patrón del inventario a 375 px). |
| Servicios | Tarjetas apiladas. |
| Panel de detalle | Pantalla completa. `DataTable` en tarjetas. La búsqueda y el Excel a ancho completo. La paginación envuelve. |
| Pestaña de admin | §7.2. |

Ningún control lleva `min-w` que desborde a 360 px. Todos los controles de una barra tienen una sola altura (h-10).

---

## 9. Interacción y notificaciones

### 9.1 Feedback de cada control (hover sutil y foco visible)

| Control | Hover | Foco |
|---|---|---|
| `.celda-btn` (todas las cifras clicables) | Velo `--kit-hover` y subrayado (`torre-maqueta.css:97`) | `outline 2px --color-action` (`:76`) |
| `.enlace-btn` («Ver los N →», «¿Cómo se calcula?», «Concesión ▾», «Abrir la torre») | Velo y subrayado | Ídem |
| `.tema-kit` | **No trae hover en el kit**: se añade `filter: brightness(0.95)` (el mismo de `.kit-interruptor:hover`) | `flit-focus` / `outline 2px --color-action` (el kit tampoco lo trae: se añade) |
| `.btn` (Excel, Reintentar, Copiar, Regenerar, Cancelar) | `brightness .9` (`RELLENO`) / borde azul (`CONTORNO`) | `flit-focus` |
| `kit-pestana`, `chip--sm` (atajos), `FlitPillButton` | Los del kit | Los del kit |
| `kit-modal__cerrar` (✕) | El del kit | El del kit |
| `FlitSwitch` | `brightness .95` | El del kit |

Sin escalas, sombras nuevas ni transiciones de página. Las únicas transiciones son las de color del kit.

### 9.2 Toast frente a aviso, por acción

| Acción o situación | Patrón | Copy |
|---|---|---|
| Excel de la página descargado | **Toast** ok (≈4 s, cerrable) | «Listo: se descargó el Excel del 1 al 9 de diciembre.» |
| Excel del panel descargado | Toast ok | «Listo: se descargó el Excel con los 210 trámites creados.» |
| El Excel falló | Toast de error (hasta cerrarlo, ≥ 6 s) | «No pudimos generar el Excel. Intente de nuevo en un momento.» |
| Excel por encima del tope (422) | Toast de error | «Esta lista tiene más de 10.000 filas y no cabe en un Excel. Acorte el periodo e intente de nuevo.» |
| Límite de descargas (429) | Toast de error | «Ya descargó varios Excel seguidos. Espere unos minutos e intente de nuevo.» |
| Enlace no válido, torre inactiva, sin datos | **Aviso de página** (es un estado que sigue siendo cierto), nunca un toast | §4.5 |
| Rango inválido | Error **en línea** más un aviso informativo persistente | §4.5 |
| Error de un bloque | Aviso dentro del bloque | §4.6 |
| Admin: torre activada | Toast ok | «Torre de control activada para Transportes Demo S.A.S. Ya puede copiar el enlace.» |
| Admin: torre inactivada | Toast ok | «Torre de control inactivada. El enlace se conserva y mostrará que está inactiva.» |
| Admin: no se pudo cambiar | Toast de error, y el interruptor vuelve a su valor | «No pudimos cambiar el estado de la torre. Intente de nuevo.» |
| Admin: enlace copiado | Toast ok | «Enlace copiado.» |
| Admin: no se pudo copiar | Toast de error | «No pudimos copiar. El enlace quedó seleccionado: cópielo con Ctrl+C.» |
| Admin: enlace regenerado | Toast ok | «Enlace regenerado. Copie el nuevo y envíelo al cliente.» |
| Admin: no se pudo regenerar | `role="alert"` **en el modal** de confirmación (error de modal, no toast) | §7.5 |
| Admin: Excel descargado | Toast ok (4 s, cerrable) | «Listo: se descargó el Excel del 1 al 9 de diciembre de 2026.» |
| Admin: el Excel falló (red, tiempo, tope de filas, 429, 403) | Toast de error (10 s, cerrable; «Reintentar» solo en el genérico) | §7.7.4 |
| Admin: rango del Excel inválido | Error **en línea** bajo las fechas y el botón deshabilitado, sin toast | §7.7.3 |

**Nunca** se muestra el mensaje crudo del API, un código HTTP, el token ni un «motivo» técnico. `lib/torreClientePublica.ts` traduce 404, 429, 422 y 503 al copy de arriba.

---

## 10. Copy del catálogo público (etiqueta y «¿Cómo se calcula?»)

El diseño técnico §5.2 deja el copy del catálogo a UX. Va con **usted**, sin jerga. `{n}` y los umbrales salen del API (`umbral`).

| Origen | Etiqueta (título del panel) | Frase en el tablero (alerta o KPI) | Cómo se calcula |
|---|---|---|---|
| `alerta_borrador_abandonado` | Borradores abandonados | «{n} trámites llevan más de {u} días en borrador.» | Trámites que siguen en borrador más de {u} días después de entrar a ese estado. Es la situación de hoy: no depende del periodo. |
| `alerta_sin_respuesta_organismo` | Radicados sin respuesta del organismo | «{n} trámites radicados llevan más de {u} días sin respuesta del organismo de tránsito.» | Trámites radicados ante el organismo de tránsito que llevan más de {u} días sin respuesta. Situación de hoy. |
| `alerta_soat_por_vencer` | SOAT por vencer | «{n} SOAT vencen en los próximos {u} días.» | SOAT de sus vehículos cuya vigencia termina en los próximos {u} días. Situación de hoy. |
| `alerta_soat_sin_gestion` | SOAT sin soporte | «{n} SOAT llevan más de {u} horas sin soporte.» | Solicitudes de SOAT que llevan más de {u} horas sin el soporte de compra. Situación de hoy. |
| `alerta_impuesto_sin_gestion` | Impuestos sin soporte | «{n} impuestos vehiculares llevan más de {u} horas sin soporte.» | Solicitudes de pago de impuesto vehicular que llevan más de {u} horas sin el soporte de pago. Situación de hoy. |
| `alerta_aprobado_sin_soporte` | Aprobados sin soporte de pago | «{n} trámites aprobados no tienen todos sus soportes de pago.» | Trámites aprobados a los que les falta el soporte de pago del SOAT, del impuesto o del derecho de tránsito. Situación de hoy. |
| `alerta_retenido` | Trámites retenidos | «{n} trámites están retenidos.» | **D3 decidido por David (2026-12-09):** «Trámites en curso que están detenidos y no avanzan hasta que se resuelva su novedad.» |
| `creados` | Trámites creados | «{n} trámites creados del {desde} al {hasta}.» | Trámites creados en el periodo elegido. |
| `aprobados` | Trámites aprobados | «{n} trámites aprobados en el periodo, sin importar cuándo se crearon.» | Trámites cuya aprobación cae en el periodo elegido, sin importar cuándo se crearon. |
| `aprobados_de_creados` | Creados en el periodo que ya están aprobados | (en la Tasa) | De los trámites creados en el periodo, los que ya están aprobados. |
| `radicados_de_creados` | Creados en el periodo que ya se radicaron | (en la Tasa) | De los trámites creados en el periodo, los que ya se radicaron ante el organismo de tránsito. |
| `rechazados_de_creados` | Creados en el periodo que fueron rechazados | (en «% rechazo») | De los trámites creados en el periodo, los que el organismo rechazó. |
| `en_curso` | Trámites en curso | «{n} trámites siguen en trámite hoy.» | Trámites que hoy no están en borrador ni terminados. Situación de hoy. |
| (Tasa) | — | «De los {c} trámites creados en el periodo, {r} ya se radicaron y {a} ya están aprobados.» | Trámites creados en el periodo que ya están aprobados, divididos entre todos los creados en el periodo. |
| (Tiempo) | — | «La mitad se aprobó en {m} días o menos; 9 de cada 10, en {p90} días o menos.» | Días entre la creación y la aprobación de los trámites aprobados en el periodo. La mitad tardó lo mismo o menos que la cifra. |
| (Antigüedad) | — | — | Trámites en curso según los días que llevan en su estado actual. Situación de hoy. |
| (Días de respuesta) | — | — | La mitad de los trámites aprobados en el periodo en ese organismo tuvo respuesta en este número de días o menos. **(Architecture confirma desde qué fecha se cuenta, R6.)** |
| (Gestor) | — | — | Persona que gestiona el trámite. «Sin gestor» = el trámite no tiene uno registrado. |
| `soat_pagados` | SOAT pagados | — | SOAT pagados en el periodo elegido. |
| `soat_vigencia` | Vigencia del SOAT en el RUNT | — | SOAT según lo que reporta el RUNT: vigente, sin registro o sin verificar todavía. Situación de hoy. |
| `soat_por_vencer` (por semana) | SOAT que vencen en la semana del {semana} | — | SOAT cuya vigencia termina en esa semana. |
| `impuestos_por_estado` | Impuestos vehiculares: {estado} | — | Solicitudes de impuesto vehicular en ese estado hoy. |
| `impuestos_con_diferencia` | Impuestos con diferencia en el valor | — | Impuestos cuyo valor liquidado no coincide con el que reporta la secretaría de tránsito. |
| `impuestos_direccion_pendiente` | Impuestos con dirección por confirmar | — | Impuestos que no se pueden pagar hasta confirmar la dirección del propietario. |
| `derechos_pagados` | Derechos de tránsito pagados | — | Derechos de tránsito pagados en el periodo elegido. |
| `derechos_con_soporte` / `derechos_sin_soporte` | Derechos de tránsito con soporte / sin soporte | — | De los derechos pagados en el periodo, los que ya tienen (o aún no tienen) el soporte de pago cargado. |

**Plurales.** Siempre singular con 1: «1 trámite lleva…», «Ver el 1 →». Los números en es-CO (`1.240`), los porcentajes con espacio (`43 %`) y las fechas con `fechaCorta`/`fraseRango`.

**Variación.** Es neutra, sin verde ni rojo (no siempre «más» es mejor): «▲ 12 % frente al periodo anterior (375)», y en la tasa, «▼ 3 puntos frente al periodo anterior (46 %)». Sin periodo anterior comparable, la línea no se pinta. La flecha se acompaña de texto («sube», «baja») en el `aria-label`.

---

## 11. Accesibilidad

- **Estructura:**
  - Hay un `h1` (el nombre de la compañía; «Torre de control» en los estados sin nombre).
  - Cada bloque lleva su `h2` (`BloqueTorre`) y cada subgrupo de servicios su `h3`.
  - `LayoutPublico` ya trae el enlace «Saltar al contenido» y `main#contenido`.
  - `lang="es"`.
- **Pestañas:** el componente `Pestanas` del kit con `aria-current` (o el patrón tab que ya implemente). Al cambiar de pestaña **no** se mueve el foco.
- **Cifras clicables:**
  - Siempre `<button>` (nunca `div` con onClick), con `aria-label` completo: «Ver los 12 trámites: borradores abandonados», «Medellín, creados: 210 trámites. Ver cuáles», «Creados el 3 dic: 44. Ver cuáles».
  - Las cifras en 0 no son botones: `span.celda-cero` con `aria-label="sin registros"`.
- **Tablas:**
  - `table` con `aria-label` (o `caption`) que dice que cada número abre su lista.
  - `th scope="col"` y `th scope="row"` en la primera columna.
  - La región con scroll es enfocable y tiene nombre (`role="region" tabIndex=0 aria-label="Tabla por organismo, desplazable"`).
- **Gráficas:**
  - `BarrasGrupo` ya pone `role="img"` y un `aria-label` con todo el resumen.
  - La matriz «Cifras de la gráfica» es la alternativa operable por teclado.
  - El color no es la única señal: hay leyenda con texto, y la matriz tiene rótulos de fila.
- **Barras de antigüedad:** `AvanceBarra` con `role="progressbar"` y `aria-label` («0–2 días: 33 %»). La cifra-botón va aparte.
- **Panel de detalle:**
  - `role="dialog" aria-modal="true"` con nombre (el título).
  - Trampa de foco y Esc (ya en `FlitModal`).
  - Al abrir, el foco va al título del panel. Al cerrar, vuelve a la cifra que lo abrió (`restoreFocusRef`).
  - El total y la paginación se anuncian con `aria-live="polite"`.
- **Tema:** `.tema-kit` con `aria-pressed` y `aria-label="Tema oscuro"`. El `data-tip` no reemplaza al nombre accesible.
- **Formularios:**
  - Desde, Hasta y Placa con `<label>` visible.
  - El error del rango con `aria-invalid` y `aria-describedby`, más un ícono además del color.
  - El input readonly de la URL del admin con `<label>` «Enlace» y `aria-describedby` al texto de ayuda.
- **Estados:**
  - El cargando lleva `aria-busy` y texto para lector.
  - Los errores llevan `role="alert"`.
  - Las alertas de hoy **no** son `role="alert"`: son contenido, no un evento.
- **Contraste:**
  - Todo sale de tokens con par oscuro.
  - En oscuro, el peligro sobre tarjeta va en `--flit-danger-ink` / `--kit-rojo-texto`, nunca `text-red-*`.
  - Se verifica en **los dos temas**, y **el oscuro es el tema por defecto**: es la captura principal.
- **Movimiento:** sin animaciones nuevas. Se respeta `prefers-reduced-motion` en lo que el kit ya anima (el chevron).

---

## 12. Requerimientos para architecture/backend (no inventan endpoints; ajustan el contrato §5.2)

| # | Requerimiento | Por qué |
|---|---|---|
| R1 | **Fuera el paso «entregado»:** se quitan `'entregado'` del bloque `embudo`, el origen `entregados_de_creados` y el conjunto nuevo `entregados_cohorte`. Si D2 = integrar en la Tasa, el bloque `embudo` puede seguir con 3 pasos (es el desglose de la KPI) o fundirse en `indicadores.tasaAprobacion` con `radicados: CifraTorreCliente`. La forma la elige architecture | Decisión de David y §2.3. Resuelve el §12.1 del diseño técnico |
| R2 | **Orden fijo por origen** en `/detalle` y `/detalle/exportar`, con la columna clave de la §5.2. El body no lleva `orden` | Sin orden, la lista llegaría arbitraria; el Excel debe salir en el mismo orden |
| R3 | **Derechos de tránsito:** «con soporte» y «sin soporte» deben **partir** a «pagados en el periodo» (mismo rango). Hoy `derechos_sin_soporte` figura como «foto» y `derechos_con_soporte` como «rango» | La tarjeta dice «Con soporte + sin soporte = pagados en el periodo»; si no suman, la torre se contradice |
| R4 | **Excel desde el admin, resuelto (David, 2026-12-09): opción b.** `POST /api/flito/torre-cliente/companias/:clienteId/exportar` con `authMiddleware` + `requireRole('admin')` + la función `clients.torre_cliente.gestionar`. Body `{ desde, hasta }`, con la validación y el tope de 24 meses de `/exportar`. Limitador de exportación. El mismo libro (`escribirLibro`, mismas hojas y alcance). No exige enlace ni torre activa (§7.7.6) | La opción a (el `/exportar` público con el token) falla con la torre inactiva o nunca activada, y obligaría a crear un enlace público solo para descargar |
| R10 | Excel del admin: el registro en `pii_access_log` (igual que la exportación pública) y el nombre del archivo según D-E3. Lo decide `security-agent` | El libro trae placas y nombres de gestor (regla 16) |
| R11 | Periodo sin registros: confirmar que `/exportar` (público y admin) entrega el libro con las hojas vacías y una línea «Sin registros en este periodo.», y no un error | La §7.7.4 no inventa un estado vacío para la descarga |
| R5 | `porVencerPorSemana[].semana`: la API entrega la **etiqueta legible** («14 – 20 dic») o la fecha del lunes y la web la formatea. Elegir una | Copy de la tarjeta SOAT |
| R6 | «Días de respuesta» por organismo: confirmar **desde qué fecha** se cuenta (radicación → aprobación, o creación → aprobación) | El copy de «¿Cómo se calcula?» depende de eso |
| R7 | `IndicadorTorreCliente.serieMensual` **no se pinta** (no hay sparklines: la tendencia ya está en su bloque). Se puede quitar del contrato o dejarlo sin uso | Menos payload, menos ruido |
| R8 | `porEstado`: la columna «Aprobados» no se pinta (§4.2). El dato se puede omitir | Evita una columna que repite la fila |
| R9 | `LayoutPublico`: prop nueva `acciones?: ReactNode` (aditiva; los portales actuales no cambian) | Barra con el tema |

---

## 13. Decisiones y descartes

**Decide el producto (pocas):**
- **D1.** Pestañas (B, recomendada) frente a página única (A). §2.2.
- **D2.** Embudo: integrarlo en la KPI «Tasa de aprobación» (recomendada) frente al bloque aparte «Avance de los trámites creados en el periodo». §2.3.
- **D3.** Definición de «trámite retenido» para el copy (§10). **Decidido (David, 2026-12-09):** se usa la propuesta.

**Decisiones de UX (tomadas, con su porqué):**
1. **Alertas encima de las pestañas, con el patrón «Para hoy» de la Torre.** Son lo único que pide acción, y se ven desde cualquier pestaña. Solo aparecen las que están por encima de cero, ordenadas por gravedad; las que están en cero se resumen en «Al día: …». Así el cliente sabe que se vigilan, sin 7 filas de ceros.
   - **Descartado:** una fila horizontal de 7 tarjetas. En el teléfono esconde alertas tras un scroll lateral, y 7 tarjetas iguales borran la diferencia entre «crítico» y «atención». «En fila arriba» se interpreta como **franja superior**, no como carrusel.
2. **Sin sparklines en las KPI.** La serie ya vive en la gráfica de tendencia, y repetirla en cinco tarjetas es adorno.
3. **La gráfica de tendencia no es clicable; su matriz de cifras sí.**
   - Una columna de `BarrasGrupo` junta dos series (creados y aprobados), así que un clic sería ambiguo.
   - En el tacto, el toque ya abre el tip.
   - La matriz de 2 filas es operable por teclado y lector, y cumple «cada barra y cada mes abre la lista» sin tocar `Graficos.tsx`.
4. **El detalle va en `FlitModal full`, no en `Drawer`.** Con 480 px no caben 9 columnas (§5.1). Se mantienen el contenido y el comportamiento de `torre-detalle.html`; solo cambia el contenedor, que es del kit. Esto difiere del «panel lateral» del diseño técnico §8: es una decisión de presentación y no toca el contrato.
5. **Sin «Abrir trámite» ni ficha de placa** en el detalle público: son canal interno.
6. **Atajos de periodo (4) además de Desde/Hasta.** Es el patrón de `RangoTorre`. En el teléfono, «Mes anterior» con dos selectores de fecha cuesta 4 o más toques.
7. **Tema oscuro por defecto con `.tema-kit`**, el mismo interruptor del shell, para que el visitante lo reconozca si también usa FLITO. Su propia clave de `localStorage`.
8. **El nombre de la compañía no va en el `<title>`.**
9. **Variación sin color de juicio**: «más trámites» no siempre es bueno ni malo para el cliente.
10. **Admin:**
    - El interruptor se aplica al instante, fuera del formulario «Guardar» de «Datos y servicios», porque la torre no es un servicio que se guarde con los demás.
    - «Copiar enlace» es la primaria, porque es lo que el admin vino a hacer.
    - «Regenerar» es secundaria con confirmación, y el foco inicial va a «Cancelar».

**Descartes de estética (por qué no se adornó):** no hay gradientes nuevos, «héroe» con ilustración, tarjetas con sombra extra, íconos decorativos por KPI, animación de conteo ni embudo dibujado. La maqueta rechazada tenía estilo propio. Esta usa solo `kit-propuesta.css`, `kit-ui.css`, `kit-react.css`, `kit-responsive.css`, `tokens.css` y `torre-maqueta.css`.

**Densidad:** **aliviada** frente al orden de página única del diseño técnico. Hay las mismas 22 piezas (21 más el avance dentro de la Tasa), pero repartidas en alertas y 3 pestañas. Ninguna tabla pasa de 6 columnas.

---

## 14. Guía para la maqueta HTML (`docs/ux/mockups/torre-cliente-publica.html`)

### 14.1 Base y hojas de estilo

- **Copiar como base** el `<head>` y el script de `torre-360-para-hoy.html`: las **mismas** 7 hojas, en el mismo orden.
  ```html
  <link rel="stylesheet" href="../../../apps/web/src/styles/kit/kit-variables.css">
  <link rel="stylesheet" href="../../../apps/web/src/styles/tokens.css">
  <link rel="stylesheet" href="../../../apps/web/src/styles/kit/kit-propuesta.css">
  <link rel="stylesheet" href="../../../apps/web/src/styles/kit/kit-ui.css">
  <link rel="stylesheet" href="../../../apps/web/src/styles/kit/kit-react.css">
  <link rel="stylesheet" href="../../../apps/web/src/styles/kit/kit-responsive.css">
  <link rel="stylesheet" href="torre-maqueta.css">
  ```
- `<html lang="es" data-theme="dark">`. El script cambia el defecto: `tema=claro` pasa a claro y cualquier otro valor deja oscuro. El botón `.tema-kit` alterna `data-theme` en vivo: es demostración, no lógica de negocio.
- `<body class="kit-cuerpo">`. **No** se usa `main.kit-main` como raíz: la raíz es la **barra pública** más un `main#contenido` con la clase `kit-main pila` (1240 px, igual que `ancho={1240}`).
- **Conmutador `?vista=`**, el mismo que el resto de maquetas (`[data-vista]` + `.activa`). Vistas:
  - `lleno` · `desglose` · `servicios` · `cargando` · `error` · `invalido` · `inactiva` · `sindatos` · `bloqueerror` · `rangoinvalido` · `alertascero`
  - `detalle` · `detallecargando` · `detallevaciobusqueda` · `detalleerror` · `toast`
  - `admin` · `adminnueva` · `admininactiva` · `adminconfirmar` · `adminerror`
  - (opcional) `avancebloque`: la alternativa B del embudo
- **Excel del admin (§7.7):** es una maqueta aparte, `docs/ux/mockups/torre-cliente-admin-excel.html`, con el mismo `<head>` y la misma estructura del cuadro de admin. Vistas: `activa` · `nueva` · `inactiva` · `invalido` · `excedido` · `preparando` · `listo` · `error` · `cargando` · `errorcarga`.

### 14.2 Lo único que se añade a `torre-maqueta.css` (sección nueva al final, comentada «Torre del cliente · #14682»)

Son **solo rutas y affordance que en `file://` no resuelven**, sin colores propios:

```css
/* Rutas absolutas del kit que en file:// no resuelven (como las fuentes de arriba). */
.tema-kit { background-image: url('../../../apps/web/public/kit/interruptor-tema-claro.svg'); cursor: pointer; }
.tema-kit[aria-pressed="true"] { background-image: url('../../../apps/web/public/kit/interruptor-tema-oscuro.svg'); }
.kit-interruptor { background-image: url('../../../apps/web/public/kit/interruptor-apagado.svg'); }
.kit-interruptor[aria-checked="true"] { background-image: url('../../../apps/web/public/kit/interruptor-encendido.svg'); }
/* Affordance que el kit no da al botón de tema (spec §9.1). */
.tema-kit:hover { filter: brightness(0.95); }
.tema-kit:focus-visible { outline: 2px solid var(--color-action); outline-offset: 2px; }
/* Panel de detalle a pantalla completa en la demo (FlitModal full). */
.detalle-demo { position: relative; min-height: 860px; overflow: clip; border-radius: 9px; }
.detalle-demo .kit-velo { position: absolute; align-items: center; justify-content: center; padding: 12px; }
.detalle-demo .kit-modal { width: min(96rem, 100%); max-width: none; }
@media (max-width: 640px) { .detalle-demo .kit-velo { padding: 0; } .detalle-demo .kit-modal { border-radius: 0; } }
```

Si alguna clase ya resuelve las rutas al revisar `kit-*.css`, se omite esa línea. Antes de cerrar, se comprueba que ninguna otra maqueta de la Torre cambia (con un vistazo a `torre-ficha-placa.html` basta).

### 14.3 Clases por bloque (copiar el marcado de la maqueta de origen)

| Bloque | Copiar de | Marcado |
|---|---|---|
| Barra pública | — (no hay maqueta; es `LayoutPublico.tsx`) | `<header class="barra" data-kit="barra-publica"><span class="barra__marca"><img class="logo logo--claro" src="../../../apps/web/public/kit/logo-claro.svg" alt="FLIT"><img class="logo logo--oscuro" src="../../../apps/web/public/kit/logo-oscuro.svg" alt="FLIT"><span class="barra__producto">Torre de control</span></span><div class="barra__acciones"><button class="tema-kit" type="button" aria-pressed="true" aria-label="Tema oscuro" data-tip="Cambiar entre tema claro y oscuro"></button></div></header>` |
| Cabecera | `torre-360.html` líneas 31-43 | `.page-header.kit-header--sin-ilus` **sin** `nav.miga`. Debajo del `p`: `<div class="fila">` con `span.kit-etiqueta[data-tono=ok]`, `button.enlace-btn[aria-expanded]` y `span.nota`. Excel: `button.btn[data-variante=primario]` con el svg de descarga |
| Periodo | `torre-detalle.html` (`.fila` + `.campo`) | `div.campo > label + input.control[type=date]` ×2 · `div.kit-segmentado[role=group]` con `button.chip.chip--sm[aria-pressed]` ×4 · `p.pie-gris` |
| Alertas | `torre-360-para-hoy.html` líneas 40-76 (completo, con sus vistas de error y cargando) | `section.card.pila > .card__cabeza (h2 + p) + span.chip-foto` · `ul.frentes > li.frente` · el enlace es `button.enlace-btn` |
| Pestañas | `torre-kpi-explicable.html` líneas 39-44 | `nav.kit-pestanas > a.kit-pestana[aria-current=page]` (3 pestañas) |
| KPI | `torre-kpi-explicable.html` líneas 49-92 | `.rejilla-kpi > div.kpi-exp` (cabeza, cifra, frase, acciones, definición). La Tasa lleva el desglose de tres `button.enlace-btn` dentro de `p.kpi-exp__frase` |
| Tendencia | `torre-360.html` líneas 101-127 (svg dibujado a mano) | `section.card > .card__cabeza` · `div.grafico[data-kit=barras] > svg[role=img]` con `rect` `fill="var(--kit-serie-azul)"` / `fill="var(--kit-serie-verde)"` · `ul.leyenda` · debajo, la matriz de 2 filas |
| Matriz de cifras / tablas del desglose | `torre-operativa-inventario.html` líneas 58-84 | `div.tabla-wrap.kit-matriz[data-modo=matriz] > table.matriz` · `th[scope=row]` · `td.num > button.celda-btn` · `span.celda-cero` · `tr.fila-total` |
| Antigüedad | `torre-maqueta.css .ranking` (como `RankingTorre.tsx`) | `ul.ranking > li > span + div.avance (span.avance__barra > span[style="width:33%"]) + button.celda-btn` |
| Servicios | `torre-360.html` líneas 129-148 (`lista-fila`) | `.rejilla-kpi > section.card` ×3 · `h3.area-titulo` · `ul.lista-fila > li > span.lista-fila__texto > strong` + `button.celda-btn` |
| Estados de página | `torre-ficha-placa.html` líneas 115-131 · `torre-detalle.html` 142-172 | `section.card > div.kit-vacio[data-kit=vacio\|error]` (+ `span.kit-disco.disco-72` con svg) |
| Error de bloque | `torre-360-para-hoy.html` líneas 68-71 | `div.kit-alerta[data-tono=danger][role=alert]` + `button.btn.secondary.sm` |
| Panel de detalle | contenedor: `torre-ficha-placa.html` líneas 32-41 con `.detalle-demo` y **sin** `kit-modal--lateral` · contenido: `torre-detalle.html` líneas 61-111 | `kit-modal__cabeza` (`span.kit-modal__ante` «Detalle» + `h2.kit-modal__titulo`) · `p.det-def` · `div.barra-detalle` (campo de placa + Excel) · `div.tabla-wrap[data-modo=tarjetas]` · `div.kit-paginacion.paginador`. Columna clave: `button.enlace-btn.col-clave` **sin** función de orden (solo la marca) |
| Toast | `torre-detalle.html` líneas 175-180 | `div.kit-aviso[data-tono=ok][role=status]` |
| Admin (modal) | contenedor: `kit-velo > kit-modal` (centrado, como `FlitModal wide`) | Pills: `div.kit-segmentado > button.chip.chip--sm[aria-pressed]` ×4 · `h3` · `p.nota` · fila: `span` + `button.kit-interruptor[role=switch][aria-checked]` · `div.campo > label + input.control[readonly]` + `button.btn[data-variante=primario]` «Copiar enlace» · `a.enlace-btn` «Abrir la torre ↗» · `button.btn.ghost.sm` «Regenerar enlace» · `div.kit-alerta[data-tono=info]` · `button.btn.secondary` «Descargar Excel» |
| Confirmación de regenerar | `kit-velo > kit-modal` pequeño | `h2.kit-modal__titulo` · `p` · `button.btn.secondary` «Cancelar» + `button.btn.alerta` «Regenerar enlace» |

### 14.4 Datos ficticios (la maqueta se commitea: **cero PII real**)

- **Compañía:** «Transportes Demo S.A.S.», cabeza de concesión con «Demo Norte Uno», «Demo Norte Dos» y «Demo Norte Tres».
- **Gestores:** «Gestor Demo 1» a «Gestor Demo 4», más «Sin gestor».
- **Placas:** solo `XXX101`, `XXX214`, `XXX327`… (patrón `XXX` de `torre-ficha-placa.html`; **nunca** placas con formato de una real).
- **Organismos:** Medellín, Envigado, Bello y «Sin organismo».
- **URL de admin:** `https://flito.example/torre-cliente#AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd` (token falso de 43 caracteres).
- **Cifras que cuadran:**
  - creados 420 = 210 + 132 + 78 + 0 (más 12 «Sin organismo» en la tabla; ajustar para que el total sea 420);
  - aprobados 180;
  - radicados de los creados 310;
  - en curso 312 = 101 + 104 + 65 + 24 + 18;
  - derechos 120 = 100 + 20.
- **Fecha:** «hoy» = 9 dic 2026, rango 1 – 9 dic 2026, anterior 1 – 9 nov 2026.

### 14.5 Capturas (Playwright MCP, ventana visible)

- **1366×768 y 375×812**, en **oscuro**: `lleno`, `desglose`, `servicios`, `detalle`, `inactiva`, `sindatos`, `error`, `admin` y `adminconfirmar`.
- **Claro** (solo 1366): `lleno` y `detalle`.
- **Excel del admin:** `torre-cliente-admin-excel.html` en `activa`, `nueva`, `invalido`, `preparando` y `error` (1366 y 375, oscuro), más `activa` y `preparando` en claro (1366), para verificar que el girador del botón secundario se ve en claro. Nombre: `torre-cliente-admin-excel-<vista>-<ancho>[-claro].png`.
- Nombre de archivo: `torre-cliente-publica-<vista>-<ancho>[-claro].png`.
- **Qué NO mostrar en la maqueta:** dinero, correos, cédulas, propietarios, «Abrir trámite», ficha de placa, miga, menú lateral, filtros de compañía u organismo, «Foto de hoy» (se escribe «Hoy») y la palabra «embudo».

---

## 15. Notas para QA

1. **Paridad:** el contador del panel («de **N**») = la cifra clicada, en **cada** tipo de pieza: alerta, KPI, celda de tabla, celda de la matriz de tendencia, tramo, fila de servicio y «Creados hoy». Con la caché fría y el mismo rango, una diferencia es defecto.
2. Una cifra en 0 o con `detalle: null` **no** es botón. «Los demás (n)» no abre.
3. **Tema:**
   - la primera visita sin preferencia arranca en **oscuro**;
   - al cambiar el tema, se recarga y se conserva;
   - `localStorage['flit-tema']` **no** cambia (RN-5);
   - un usuario logueado en el mismo navegador conserva su tema en la app.
4. **Estados de página:** con un token desconocido o regenerado se ve «Este enlace no es válido», sin Reintentar. Con la torre inactiva se ve el copy exacto, sin cifras, Excel ni periodo. En `sin_datos` se ve «Sin datos para este cliente».
5. **Rango:** Desde > Hasta, más de 24 meses y Hasta > hoy dan error en línea, y **se queda** el último resultado válido. Nada del rango ni la placa aparece en la URL; la URL solo tiene `#token`.
6. Un bloque con error no tumba a los demás. Su Reintentar recarga, y los demás bloques no parpadean a esqueleto.
7. **Concesión:**
   - con un enlace de cabeza aparecen «Concesión: N compañías», la tabla «Por compañía de la concesión» y la columna «Compañía» en el detalle de trámites;
   - con el de una hija, ninguna de las tres.
8. **Detalle:** la búsqueda por placa empieza a buscar desde 3 caracteres, y el vacío por búsqueda tiene «Borrar búsqueda». En el teléfono, el detalle va en tarjetas. Esc y ✕ devuelven el foco a la cifra.
9. **Admin:**
   - la pestaña solo aparece con la función;
   - activar crea el enlace;
   - inactivar conserva la URL;
   - «Regenerar» pide confirmación, con el foco en «Cancelar», y después el enlace viejo da «no válido»;
   - un fallo del interruptor lo devuelve a su valor;
   - ningún toast muestra el error crudo.
10. A11y: recorrido completo con teclado (pestañas, cifras, panel, tema), lector de pantalla en 2 cifras, y contraste en **oscuro y claro** (gate `check:contraste`).
11. **Excel del admin:** las notas de §7.7.8.

---

## 16. Resumen de oficio

| Pregunta | Respuesta |
|---|---|
| ¿Qué vino a hacer? | Cliente: ver qué está atascado hoy y cómo va el periodo, y poder ver cuáles registros. Admin: encender la torre y copiar el enlace; a veces, bajar el Excel de un periodo (§7.7). |
| ¿Qué se ve primero? | La compañía, el periodo y las alertas de hoy. Después, el Resumen. El desglose y los servicios van en pestañas, y los registros en el panel. |
| ¿Primaria única? | Página: «Descargar Excel». Panel: «Descargar Excel» (otra superficie). Admin: «Copiar enlace». |
| ¿Vacío y error con siguiente paso? | Sí: §4.5, §4.6, §5.4 y §7.3. |
| ¿Efectos o patrón nuevo? | No. Hay una sola prop aditiva (`LayoutPublico.acciones`), y el affordance de `.tema-kit` se completa con tokens. |
| ¿Móvil? | §4.4, §5.3, §7.2 y §8. |
| ¿Feedback en cada control? | §9.1. |
| ¿Notificación? | §9.2: toast para el Excel y las acciones de admin; aviso de página para los estados. |
