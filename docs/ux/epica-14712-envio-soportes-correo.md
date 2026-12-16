# UX FULL — Épica 14712 · Envío de soportes por correo (v2, kit real)

> **Reemplaza por completo** la v1 de este archivo y la maqueta HTML
> `docs/ux/maquetas/epica-14712-envio-soportes/index.html` (rechazada por David: «el diseño no es fiel a FLITO»).
> Lo que se descarta de la v1 está en §9.
>
> **Modo:** FULL en Bandeja (`flito_envios`) y Configuración (`flito_envios_config`); SLIM en la sección
> «Envíos» de `ModalDetalleTramite`.
>
> **Público:** operador interno (Operaciones / `admin`), no el Cliente. **Tono: tutea**, como Gestión Trámites,
> Entregas a FLIT 2 y Tarifas.
>
> **Manda sobre el modelo de datos:** `docs/diseno/epica-14712-envio-soportes-correo-delta-bloques-1-2.md`
> (D2: una fila abierta por compañía con historial de vigencias, estados `activa | en_prueba | pausada`,
> orígenes Para/CC combinables, «Probar envío» al usuario de prueba de la config; D3: avisos derivados del
> outbox con «reconocer»). El esquema que hoy está en el worktree (`activa|pausada`, `usar_*`/`rol_*`) es
> anterior al delta: esta spec sigue el delta.
>
> **Regla de construcción:** todo se compone con componentes que ya existen en `apps/web/src/components/flit/`
> y `components/shell/`, con sus props reales. **Cero CSS propio, cero HEX, cero componente de kit nuevo.**
> Lo único nuevo son los componentes de página (`pages/envios/…`) que *componen* el kit.

---

## 0. Oficio (antes de dibujar)

| Pregunta | Bandeja de envíos | Configuración de envíos | Detalle · Envíos (slim) |
|---|---|---|---|
| ¿Qué vino a hacer? | Ver qué trámites ya pueden salir por correo, qué les falta, qué salió o falló, y **enviar a mano** los que marque. | Decidir **a quién, qué soportes, con qué asunto y a qué horas** le llega el correo a una compañía, y si está activa, en prueba o pausada. | Ver qué correos salieron de **este** trámite y **reenviarlo**. |
| ¿Qué se ve primero? | La tabla de trámites con su estado de soportes y de último envío, filtrada en «Por enviar». | La lista de compañías con el estado de su configuración; al elegir una, su configuración vigente. | El registro de envíos y la configuración que aplica. |
| Primaria | **«Enviar soportes (k)»**, solo con selección (barra fija). Sin selección no hay primaria: no se envía «todo» por accidente. | En lectura: **«Editar configuración»** (o **«Configurar envíos»** si no tiene). En edición: **«Guardar configuración»**. Nunca dos a la vez. | **«Reenviar»** (secundaria sm, como las acciones del bloque Vehículo: la modal no tiene primaria). |
| ¿Qué se calla? | Correos de destinatarios (PII: van al modal de confirmación y al detalle), ids de outbox, intentos, stack SMTP, firma de soportes. | Remitente (From): solo lo ve y edita el administrador, en los ajustes del motor (lo comparten soportes e informes). Cuerpo del correo (ver Q3). Ids de vigencia (van en `data-*`). | Ids de outbox, `messageId`, hashes. |
| Vacío / error con siguiente paso | Sí (§2.6). | Sí (§3.6). | Sí (§4.4). |
| Efectos vistosos | No. Hover sutil del kit + `flit-focus`. | No. | No. |

---

## 1. Rutas, PageSlug, menú y permisos

| | Bandeja | Configuración |
|---|---|---|
| Ruta | `/flito/envios` | `/flito/envios/config` y `/flito/envios/config/:companiaId` (id numérico de **empresa**, como Tarifas; ningún correo en la URL) |
| `PageSlug` (ya en `permissions.ts` del worktree) | `flito_envios` → «FLITO — Envío de soportes» | `flito_envios_config` → «FLITO — Configuración de envíos» |
| Registro | `App.tsx`, `lazy()` + `ProtectedRoute page="flito_envios"` | `lazy()` + `ProtectedRoute page="flito_envios_config"` |
| Menú (`components/shell/navEntradas.ts`) | sección `operaciones`, rótulo **«Envío de soportes»** | sección `operaciones`, rótulo **«Configuración de envíos»** (ver Q6) |
| Ícono de cabecera (`PageHeaderCard icono`) | clave nueva **`flito-envios`** → glifo existente `correo` en `MAPA_ICONO` (`components/flit/kit/iconos-mapas.ts`; una línea, el glifo ya existe: lo usa `invitado`). En la maqueta, `icono="flito-tramites"` hasta que exista. | misma clave `flito-envios` |
| Miga | `miga={[]}` (como Gestión Trámites y Entregas a FLIT 2) | `miga={[{ etiqueta: 'Envío de soportes', to: '/flito/envios' }]}` |

Capacidades (nombres orientativos; los definitivos son las `FUNCION_ENVIO_SOPORTES_*` de shared-types, bloque 1 de
`danny`). La UI decide por `hasFuncion(...)` y por `capacidades` del servidor, **nunca** por rol:

| Capacidad | Qué habilita en UI | Sin ella |
|---|---|---|
| `ver_bandeja` | La bandeja | La ruta la corta `ProtectedRoute` |
| `enviar` | Casillas de selección + barra «Enviar soportes» | Tabla sin columna de casillas (ausencia, no botón muerto) |
| `probar` | Opción «Probar envío» del ⋮ | La opción no existe |
| `ver_registro` | Sección «Envíos» del detalle con destinatarios (PII → `logPiiAccess`) | `FlitEmpty` «Tu usuario no tiene acceso al registro de envíos.» |
| `reenviar` | «Reenviar» en el detalle | Sin botón |
| `config.ver` / `config.editar` / `config.historial` | Lectura / Editar, Pausar / Historial | Sin los botones respectivos; la ficha se ve |

---

## 2. Bandeja de envíos (`/flito/envios`, `flito_envios`)

### 2.1 Análogas nombradas y qué se copia de cada una

| Análoga | Archivo | Patrón concreto que se copia |
|---|---|---|
| **Entregas a FLIT 2** (Épica 14782, maqueta aprobada con el kit real) | `docs/ux/mockups/epica-14782-entregas-maqueta.tsx.txt` (`SeccionListos`) → hoy `components/flito/lotes/TablaListosLote.tsx` | Es la gemela funcional: «lista de trámites listos + selección + primaria que actúa sobre lo marcado». Se copia: fila de `CampoFiltro` en `flex flex-wrap items-end gap-3` con `w-full sm:w-auto sm:min-w-[200px]`; barra de selección `div.barra-tabla[data-modo="seleccion"]` con `h2` «k marcados» + «Quitar selección» + primaria `w-full sm:w-auto`; casilla `<input type="checkbox">` en `FlitTh estrecha` y por fila con `aria-label` «Marcar el trámite …»; `FlitTr marcada`; esqueleto `div[role=status][data-kit=esqueleto]` de 5 `kit-esqueleto h-12`; error `InlineAlert tono="danger"` con Reintentar `claseBoton('secondary','sm')`; vacío `FlitEmpty` con enlace a Gestión Trámites; pie `.paginacion-tramites`. |
| **Gestión Trámites** | `pages/FlitoTramites.tsx`, `components/flito/tramites/CabeceraTramites.tsx`, `FilaTramite.tsx`, `BarraTablaTramites.tsx` | Zona de avisos `div.space-y-2.empty:hidden` bajo la cabecera; la celda Trámite como **botón-enlace** que abre `ModalDetalleTramite` (no hay columna «Ver»); trámite no accionable = **casilla sin acción** (14707: «Seleccionar todos» lo salta); línea de desajuste `.barra-tabla__desajuste` («De las 5 filas marcadas, 3 …»); toasts de acción con `toastOk` / `toastError` de `components/flit/ToastFlito.tsx`, nunca el error crudo; pie `PieTramites` (conteo + paginación). |
| **Finanzas — Comprobantes** | `pages/FlitoComprobantes.tsx` | Estados de la cola como filtro de conjunto arriba de la tabla con contador en la etiqueta («Pendientes 12»); `PageContentSkeleton`; vacío filtrado vs vacío real con dos copys distintos (`COPY_VACIO_FILTRADO` / `COPY_VACIO`). Aquí el filtro de conjunto es `FiltroSegmentado` (el que usa la fuente del trámite, HU #13071), no `FlitPillGroup`, porque es exclusivo y lleva conteo. |

### 2.2 Árbol de componentes (nombres exactos y props)

```
<div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">         ← mismo contenedor que FlitoTarifas/FlitoComprobantes
  PageHeaderCard
    title="Envío de soportes"
    icono="flito-envios"   miga={[]}
    subtitle="Los soportes de cada trámite salen por correo según la configuración de su compañía. Aquí ves qué falta, qué salió y envías a mano."
    actions={puedeVerConfig && <Link to="/flito/envios/config" className={claseBoton('secondary')}>Configuración de envíos</Link>}
  div.space-y-2.empty:hidden                                                   ← zona de avisos (§2.5)
    InlineAlert tono="danger"|"warn" titulo=… accion={<>GradientButton variant="secondary" size="sm" · GradientButton variant="ghost" size="sm"</>}
  section aria-labelledby="titulo-envios" className="space-y-3"
    div (barra)  → sin selección: h2#titulo-envios «Trámites (n)» + FiltroSegmentado
                 → con selección: div.barra-tabla[data-modo=seleccion] (§2.4)
    FiltroSegmentado<EstadoFila>
      ariaLabel="Filtrar por estado de envío"
      opciones=[Por enviar · n | Faltan soportes · n | En cola · n | Enviados · n | Con problema · n | Todos · n]
      valor="por_enviar" (por defecto)
    div.flex.flex-wrap.items-end.gap-3 role="group" aria-label="Filtros de la bandeja de envíos"
      CampoFiltro tipo="multi" rotulo="Compañía" todos="Todas" nombreGrupo="Compañías"
      CampoFiltro tipo="multi" rotulo="Soporte que falta" todos="Todos" nombreGrupo="Soportes que faltan"
                  opciones=[SOAT, Impuestos, Derechos de tránsito, Correo del comprador]
      CampoFiltro tipo="fechas" rotulo="Último envío"
      input type="search" className={flitInp} aria-label="Buscar por placa o ID FLIT" placeholder="Placa o ID FLIT"   ← va en el BODY de POST …/buscar (regla 14)
      GradientButton variant="ghost" size="sm" «Limpiar» (solo con filtros)
    [estado de la tabla: esqueleto | InlineAlert error | FlitEmpty | FlitTable]
    FlitTable label="Trámites para envío de soportes"
      thead FlitTr: FlitTh estrecha(☐ todas) · Trámite · Vehículo · Compañía · Soportes · Último envío · FlitTh estrecha(sr-only «Acciones»)
      tbody FlitTr marcada={…} por fila (§2.3)
    Paginacion total page totalPaginas sustantivo="trámites" singular="trámite" onPrev onNext   ← components/flit/Paginacion.tsx
  FlitModal (Enviar soportes)  (§2.4)
  FlitModal (Probar envío)     (§2.4)
  ModalDetalleTramite (al pulsar el ID; abre en la sección «envios»)   (§4)
</div>
```

### 2.3 Wireframe ASCII y contenido de la fila

Escritorio (≥ lg), estado «lleno», filtro por defecto «Por enviar»:

```
┌ PageHeaderCard ───────────────────────────────────────────────────────────────────────────────┐
│ (ícono)  Inicio › Envío de soportes                                                            │
│          Envío de soportes                                        [ Configuración de envíos ]  │ ← secundaria
│          Los soportes de cada trámite salen por correo según la configuración de su compañía.  │
│          Aquí ves qué falta, qué salió y envías a mano.                                        │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ InlineAlert danger ────────────────────────────────────────────────────────────────────────────┐
│ ⚠ 3 envíos fallaron tras 5 intentos.                               [Ver los fallidos] [Entendido]│
│   El servidor de correo los rechazó. Revísalos y vuelve a enviarlos.                            │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
Trámites (37)
( Por enviar 37 ) ( Faltan soportes 112 ) ( En cola 4 ) ( Enviados 1.204 ) ( Con problema 5 ) ( Todos 1.362 )
[Compañía: Todas ▾] [Soporte que falta: Todos ▾] [Último envío: Cualquier fecha ▾] [Placa o ID FLIT______]
┌ FlitTable ─────────────────────────────────────────────────────────────────────────────────────┐
│☐│ Trámite      │ Vehículo │ Compañía                 │ Soportes                 │ Último envío      │⋮│
├─┼──────────────┼──────────┼──────────────────────────┼──────────────────────────┼───────────────────┼─┤
│☐│ FL2-48211 ↗  │ [ZZA101] │ Transportes Ejemplo S.A.S│ ●SOAT ●Impuestos         │ Sin enviar        │⋮│
│ │ Traspaso     │          │                          │                          │                   │ │
│☐│ FL2-48218    │ [ZZB104] │ Logística Demo Ltda.     │ ●SOAT ●Derechos          │ Enviado           │⋮│
│ │ Traspaso     │          │ ◆En prueba               │                          │ 9 dic, 8:02 a. m. │ │
│ │              │          │                          │                          │ Soporte reemplazado│ │
│–│ FL2-48225    │ [ZZC107] │ Carga Prueba S.A.        │ ●SOAT ●Impuestos         │ Sin enviar        │⋮│
│ │ Mat. inicial │          │ ◆Pausada                 │                          │                   │ │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
                               ‹ Anterior · 37 trámites · Página 1 de 1 · Siguiente ›
```

(`–` = casilla deshabilitada con motivo; `◆` = `StatusChip`; `●` = punto del `StatusChip`.)

Contenido de cada celda:

| Columna | Componente | Contenido |
|---|---|---|
| ☐ | `<input type="checkbox">` | `aria-label="Marcar el trámite FL2-48211"`. **Deshabilitada** (`disabled` + `aria-describedby` a un `sr-only` con el motivo, y `title` con el mismo texto) si: faltan soportes («Falta el impuesto»), configuración pausada («La configuración de Carga Prueba S.A. está pausada»), ya en cola («Ya está en cola»). Enviados y con problema **sí** se pueden marcar (reenvío, ver Q5). La casilla de cabecera marca solo las habilitadas de la página. |
| Trámite | botón-enlace (patrón Bandeja de 14782: `flit-focus rounded text-sm font-semibold tabular-nums text-[color:var(--color-action)] transition-colors hover:underline`) + `div.text-xs` tipo | `aria-label="Ver el detalle del trámite FL2-48211"`; abre `ModalDetalleTramite` desplazado a «Envíos». |
| Vehículo | `Placa placa=… size="md"` | Solo la placa. |
| Compañía | texto `text-sm` + `StatusChip` | Chip solo si la config **no** está activa: `tone="active"` «En prueba» · `tone="neutral"` «Pausada». Activa no lleva chip (es lo normal; no se pinta ruido). |
| Soportes | `span.flex.flex-wrap.gap-1.5` de `StatusChip` | Un chip por **tipo que pide la configuración** (los demás no se pintan): tiene → `tone="success"` «SOAT» / «Impuestos» / «Derechos»; falta → `tone="warning"` «Falta SOAT» / «Falta impuesto» / «Faltan derechos»; soporte que no es PDF → `tone="warning"` «Impuesto no es PDF». Si la config manda al correo del trámite y el trámite no tiene correo: `tone="warning"` «Sin correo del comprador». El texto nunca depende solo del color. |
| Último envío | `StatusChip` + 1–2 líneas `text-xs` secundario | «Sin enviar» (texto, sin chip) · `active` «En cola» + «Sale a las 2:00 p. m.» · `success` «Enviado» + fecha corta + origen si no es automático («Manual · Ana Pérez», «Reenvío · Ana Pérez») o «Soporte reemplazado» si fue reenvío automático por firma nueva · `danger` «Falló» + motivo corto · `warning` «Omitido» + motivo corto. Los envíos `en_prueba` llevan además «A prueba» (texto) para no confundirlos con envíos reales. |
| ⋮ | `MenuFila etiqueta="Acciones del trámite FL2-48211"` | Opciones: «Ver envíos» (abre el detalle en Envíos) · «Probar envío» (solo con `probar`; `deshabilitada` + `motivo` «Faltan soportes para armar el correo» si no está listo). |

Motivos (copy corto en la celda, largo en el detalle). Las etiquetas viven en shared-types (`MOTIVO_ENVIO_SOPORTES_LABEL`, a cargo de `danny`), la UI no las inventa:

| Código | Corto (celda) | Largo (detalle / aviso) |
|---|---|---|
| `smtp_error` | El servidor lo rechazó | El servidor de correo rechazó el envío después de 5 intentos. |
| `sobrepeso` | Adjuntos de más de 50 MB | Los soportes juntos pasan de 50 MB; no caben en un correo. |
| `sin_destinatarios` | Sin destinatarios | No había a quién enviarlo: revisa el correo del trámite y la configuración. |
| `pdf_incompleto` / `soporte_no_pdf` | Un soporte no es PDF | Uno de los soportes no es PDF. Reemplázalo por el PDF. |
| `sin_soportes` | Faltan soportes | Al momento de enviar faltaba un soporte que pide la configuración. |
| `config_pausada` | Configuración pausada | La configuración se pausó antes de que saliera; no se envió. |

### 2.4 Selección, «Enviar soportes» y «Probar envío»

**Barra con selección** (calco de `SeccionListos` 14782 + `BarraTablaTramites`): sticky, opaca, `div.barra-tabla[data-modo="seleccion"]`:

```
┌ barra-tabla (fija) ──────────────────────────────────────────────────────────────────────────┐
│ Trámites (37) · 5 marcados                         [ Quitar selección ]  [ Enviar soportes (5) ]│
│ De los 5 marcados, 2 son de Logística Demo Ltda., que está en prueba: esos van solo a su       │
│ usuario de prueba. 1 ya se había enviado: sale otra vez.                                       │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- `h2` con `<span className="max-sm:sr-only">Trámites (37) · </span><span aria-live="polite">5 marcados</span>`.
- `GradientButton variant="secondary"` «Quitar selección»; `GradientButton className="w-full sm:w-auto"` «Enviar soportes (5)» — **la única primaria de la pantalla**.
- Línea de desajuste `p.barra-tabla__desajuste` solo si hay mezcla (en prueba / ya enviados).

**Modal «Enviar soportes»** — `FlitModal title="Enviar soportes" icono="correo"`:

```
┌ Enviar soportes ─────────────────────────────────────────────────────┐
│ Salen 5 correos, uno por trámite, con sus soportes adjuntos.         │
│                                                                      │
│ ┌ Transportes Ejemplo S.A.S. · 3 trámites ─────────────────────────┐ │
│ │ Para: correo del trámite                                         │ │
│ │ CC: ops@ejemplo.example, gerencia@ejemplo.example                │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ ┌ Logística Demo Ltda. · 2 trámites · En prueba ───────────────────┐ │
│ │ Solo a Admin Demo (admin.demo@example.com), con «[PRUEBA]»        │ │
│ │ en el asunto.                                                    │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ 1 de ellos ya se había enviado: se envía otra vez.                   │
│                                                                      │
│                                   [ Cancelar ]  [ Enviar (5) ]       │
└──────────────────────────────────────────────────────────────────────┘
```

- Bloques por compañía: `ul.list-none.space-y-2` de `li.rounded-[9px].border.border-[color:var(--color-border)].px-3.py-2.text-sm` (mismo marcado que «Quedan fuera» del `ModalGenerarLote` de 14782). Para/CC de la config **actual** (no se piden al body: el servidor los resuelve).
- Pie: `div.flex.flex-wrap.justify-end.gap-2` → `GradientButton variant="secondary"` «Cancelar» · `GradientButton` «Enviar (5)».
- Al confirmar: el modal se cierra, las filas pasan a «En cola», `toastOk('5 envíos en cola. Salen en los próximos minutos.')`.
- Respuesta parcial (alguna compañía se pausó entre tanto): `toastError` «3 envíos en cola. 2 no se enviaron: la configuración de Carga Prueba S.A. se pausó mientras tanto.» y la tabla se refresca.

**Modal «Probar envío»** — `FlitModal title="Probar envío" icono="correo"`:

```
┌ Probar envío ───────────────────────────────────────────────────────┐
│ Se arma el correo real de FL2-48211 (ZZA101) con sus soportes, pero │
│ sale solo a Admin Demo (admin.demo@example.com), el usuario de      │
│ prueba de Transportes Ejemplo S.A.S., con «[PRUEBA]» en el asunto.  │
│ No le llega a nadie más y no cuenta como enviado.                   │
│                                  [ Cancelar ]  [ Enviar prueba ]    │
└─────────────────────────────────────────────────────────────────────┘
```

- Sin usuario de prueba en la config: el cuerpo dice «Transportes Ejemplo S.A.S. no tiene usuario de prueba. Elígelo en la configuración de envíos.» + `Link` `claseBoton('secondary')` «Ir a la configuración»; sin botón «Enviar prueba».
- Éxito: `toastOk('Correo de prueba en cola para Admin Demo.')`.
- Funciona también con la config **pausada** (es un ensayo, no un envío real) — ver Q7.

### 2.5 Avisos del módulo (fallidos / omitidos) — aviso en página, no toast

Derivados del outbox (delta D3), en la zona de avisos, máx. 3, en este orden:

| Caso | `InlineAlert` | Copy | Acciones |
|---|---|---|---|
| Falta el remitente (`sin_from`) | `tono="danger"` | **No está saliendo ningún correo.** Falta el correo remitente. Los envíos esperan en cola sin gastar intentos. Pídele a un administrador que lo guarde en Configuración de envíos. | Ninguna (dura hasta que se arregle). |
| Servidor de correo sin configurar (`smtp_off`) | `tono="danger"` | **No está saliendo ningún correo.** Falta configurar el servidor de correo. Los envíos esperan en cola sin gastar intentos. Avísale a Tecnología. | Ninguna (dura hasta que se arregle). |
| Fallidos sin reconocer | `tono="danger"` | **3 envíos fallaron tras 5 intentos.** El servidor de correo los rechazó. Revísalos y vuelve a enviarlos. | `GradientButton variant="secondary" size="sm"` «Ver los fallidos» (pone el segmento «Con problema») · `variant="ghost" size="sm"` «Entendido» (`POST …/avisos/:id/reconocer`). |
| Omitidos sin reconocer | `tono="warn"` | **2 envíos se omitieron.** No tenían a quién enviarse o sus soportes no cabían en un correo. Revisa la configuración o los soportes. | «Ver los omitidos» · «Entendido». |
| Compañía que usa sus correos pero no tiene | `tono="warn"` | **Logística Demo Ltda. no tiene correos de compañía**, y su configuración los usa en CC. | `Link` `claseBoton('secondary','sm')` «Revisar la configuración». |

Singular: «1 envío falló tras 5 intentos.» / «1 envío se omitió.» Reconocer quita el aviso de inmediato (optimista) y un fallo al reconocer es `toastError('No se pudo marcar el aviso como visto. Intenta de nuevo.')`.

### 2.6 Cuatro estados (más vacíos de filtro)

| Estado | Qué se pinta | Copy |
|---|---|---|
| Cargando | Cabecera real + `FiltroSegmentado` sin contadores + `div[role=status][aria-label="Cargando la bandeja de envíos"][data-kit=esqueleto]` con 5 `kit-esqueleto h-12 w-full` | — |
| Error | `InlineAlert tono="danger" titulo="No pudimos cargar la bandeja de envíos."` + Reintentar | «Revisa tu conexión y vuelve a intentarlo.» |
| Vacío (ninguna compañía con configuración) | `FlitEmpty` + `Link` a config | «Todavía ninguna compañía tiene envío de soportes configurado. Cuando configures una, sus trámites aparecen aquí.» → «Configurar envíos» (`claseBoton('secondary')`) |
| Vacío del segmento «Por enviar» | `FlitEmpty` | «No hay trámites por enviar. Un trámite queda listo cuando tiene todos los soportes que pide la configuración de su compañía; los que esperan un soporte están en «Faltan soportes».» + botón «Ver los que faltan» (cambia el segmento) |
| Vacío con filtros | `FlitEmpty` | «Ningún trámite coincide con el filtro. Quita algún filtro o usa «Limpiar».» |
| Lleno | Tabla | — |

### 2.7 Comportamiento < lg

- Cabecera: el kit apila `actions` bajo el título y a ancho completo ≤ 640 px (`PageHeaderCard`).
- `FiltroSegmentado`: una fila con scroll táctil y desvanecido (comportamiento del kit < 768 px).
- `CampoFiltro`: cada uno `w-full sm:w-auto`; la búsqueda también `w-full sm:w-auto`.
- `FlitTable` pasa a tarjetas < md (comportamiento del kit, como en 14782); la casilla queda arriba a la izquierda de cada tarjeta y el ⋮ arriba a la derecha.
- Barra de selección: fija; «Enviar soportes (k)» debajo, a ancho completo; «Trámites (37) ·» se oculta (`max-sm:sr-only`).
- Modales: `FlitModal` a ancho completo (kit).

### 2.8 Accesibilidad

- Orden de foco: miga → «Configuración de envíos» → avisos (sus botones) → segmentos → filtros → casilla de cabecera → por fila: casilla, ID, ⋮ → paginación. Con selección, la barra fija va antes de la tabla en el DOM.
- Casilla deshabilitada: el motivo es alcanzable por lector (`aria-describedby` a un `span.sr-only`), no solo `title`.
- `FiltroSegmentado` ya da `role="group"` + `aria-pressed`; el conteo va dentro del nombre accesible («Por enviar 37»).
- Chips nunca como único canal: el texto dice «Falta impuesto», no solo el color.
- Toasts del kit (`role="status"`); avisos `InlineAlert` (`role="alert"` en warn/danger).
- Al cerrar un modal, el foco vuelve al disparador (`FlitModal restoreFocusRef`; `MenuFila` ya devuelve el foco al ⋮ antes de abrir).
- Contraste: solo tokens del kit en ambos temas; ningún color nuevo.

---

## 3. Configuración de envíos (`/flito/envios/config[/:companiaId]`, `flito_envios_config`)

### 3.1 Análoga nombrada y qué se copia

| Análoga | Archivo | Patrón concreto que se copia |
|---|---|---|
| **Tarifas** | `pages/FlitoTarifas.tsx` (`TarifasClientes`, `PanelCliente`) | Rejilla `grid gap-5 lg:grid-cols-[300px_1fr] lg:gap-6`; `aside` sticky `lg:sticky lg:top-[calc(var(--kit-alto-barra))] lg:self-start` con `FlitCard`: `h2` «Clientes (n)», `input type="search" className={flitInp}` «Buscar cliente…», `FlitPillGroup`/`FlitPillButton` de filtro, lista `ul[aria-label="Clientes"]` de botones con `aria-current`, `hover:bg-[var(--kit-hover)]`, y en < lg la lista se pliega a `FlitSelect label="Cliente"` con `opcionesConEstado`. Inactivo visible y no elegible (HU #13950). **No se preselecciona** compañía. URL con el id de empresa y `navigate(..., { replace: true })`. Confirmación al cambiar de compañía con cambios sin guardar. Panel derecho `FlitCard` con cabecera `flex flex-wrap items-start justify-between gap-3` (h2 nombre + `flitBtnSecondary` «Historial»); 404 «Ese cliente ya no existe.»; anuncio `p.sr-only[role=status]`. |
| **Tarifas · historial de vigencias** | `pages/tarifas/HistorialTarifas.tsx` | `FlitAcordeon titulo descripcion abierto onToggle`, se pide al abrir, tabla `FlitTable label=…` con Desde / Hasta (`StatusChip tone="success"` «Vigente») / Fijado por / Cerrado por, sus 4 estados y el foco al título al abrir desde un botón. |
| **Tarifas · matriz** | `pages/tarifas/MatrizTarifas.tsx` | Edición **en sitio** con «Guardar» como única primaria; al guardar se cierra la vigencia abierta y se abre otra (aquí, de la configuración entera). Toast con `react-hot-toast` vía `toastOk`. |
| Formulario con radios | `components/flito/BolsaForm.tsx` | `fieldset` + `legend` + `<input type="radio">` nativos con `FlitField`. |

### 3.2 Árbol de componentes

```
<div className="mx-auto flex max-w-[1600px] flex-col gap-5 lg:gap-6">
  PageHeaderCard title="Configuración de envíos" icono="flito-envios"
    miga={[{ etiqueta: 'Envío de soportes', to: '/flito/envios' }]}
    subtitle="A quién le llegan los soportes de cada compañía, cuáles y a qué horas."
  p.sr-only[role=status] {anuncio}
  div.grid.gap-5.lg:grid-cols-[300px_1fr].lg:gap-6
    aside (lg:sticky)
      FlitCard.space-y-3
        h2 «Compañías (n)»
        input[type=search] className={flitInp} aria-label="Buscar compañía" placeholder="Buscar compañía…"
        FlitPillGroup label="Filtro de compañías"
          FlitPillButton «Todas · n» · «Configuradas · n» · «Sin configurar · n»
        div.lg:hidden → FlitSelect label="Compañía" opciones={opcionesConEstado(…)}
        div.hidden.lg:block → ul[aria-label="Compañías"] > li > button[aria-current]
             {nombre} + StatusChip (Activa success | En prueba active | Pausada neutral) | nada si sin configurar
    section.min-w-0.space-y-5 aria-label="Configuración de la compañía"
      FlitCard (sin elección)            §3.6
      | PanelConfigCompania (lectura)    §3.3
      | EditorConfigCompania (edición)   §3.4
      HistorialConfigEnvios (FlitAcordeon) §3.5
  FlitModal «Pausar envíos» (confirmación)
</div>
```

### 3.3 Lectura (configuración vigente)

```
┌ Compañías (24) ──────────┐  ┌ FlitCard ──────────────────────────────────────────────────────────┐
│ [Buscar compañía…      ] │  │ Transportes Ejemplo S.A.S.   ◆Activa          [Historial] [Pausar envíos]│
│ (Todas 24)(Configuradas 6)│  │ Vigente desde 2 dic 2026, 10:14 a. m. · Ana Pérez                    │
│ (Sin configurar 18)      │  │                                                                    │
│ ──────────────────────── │  │ ┌ Fichas ─────────────────────────────────────────────────────────┐│
│ › Transportes Ejemplo ◆Ac│  │ │ Soportes        SOAT · Impuestos                                ││
│   Logística Demo    ◆Prue│  │ │ Para            Correo del trámite                              ││
│   Carga Prueba      ◆Paus│  │ │ CC              Correos de la compañía (2) · otro@example.com   ││
│   Flota Demo             │  │ │ Asunto          Soportes {placa} · {compania}                   ││
│   …                      │  │ │ Horas           8:00 a. m. · 2:00 p. m. (2 al día, hora Colombia)││
│                          │  │ │ Usuario de prueba Admin Demo                                    ││
│                          │  │ │ Correos de la compañía ops@ejemplo.example, gerencia@ejemplo…   ││
│                          │  │ └─────────────────────────────────────────────────────────────────┘│
│                          │  │ Un correo por trámite con todos sus soportes adjuntos.             │
│                          │  │ Próximo envío automático: hoy, 2:00 p. m.                          │
│                          │  │                                             [ Editar configuración ]│ ← primaria
│                          │  └────────────────────────────────────────────────────────────────────┘
│                          │  ▸ Historial de la configuración — Cada versión, de la más reciente…   │
└──────────────────────────┘
```

- Cabecera del panel: `h2` nombre + `StatusChip` de estado; a la derecha `flitBtnSecondary` «Historial» (abre y enfoca el acordeón) y `flitBtnSecondary` «Pausar envíos» (solo `activa`/`en_prueba` y `config.editar`).
- Cuerpo: `Fichas items=[…]` (`components/flit/Bloques.tsx`) — es el bloque etiqueta/valor del kit para datos de consulta.
- Línea fija bajo las fichas: «Un correo por trámite con todos sus soportes adjuntos.» (modo agrupado: no es un control, es un hecho).
- «Próximo envío automático: hoy, 2:00 p. m.» (`activa`); en `en_prueba`: «Próximo envío de prueba: hoy, 2:00 p. m. (solo a Admin Demo).»; en `pausada` no se pinta.
- Pie: `GradientButton` «Editar configuración» alineado a la derecha (`flex justify-end`).
- **Pausada:** encima de las fichas, `InlineAlert tono="warn" titulo="Envíos pausados desde el 5 dic 2026 por Ana Pérez."` + «No sale ningún correo de esta compañía, ni automático ni a mano.» + `accion` `GradientButton variant="secondary" size="sm"` «Reanudar» (abre el editor con el foco en «Estado»).
- **En prueba:** `InlineAlert tono="info"` «En prueba: todo sale solo a Admin Demo, con «[PRUEBA]» en el asunto. Cuando estés conforme, cámbiala a Activa.»
- **Pausar envíos** → `FlitModal title="Pausar envíos"`: «Mientras esté pausada, no sale ningún correo de Transportes Ejemplo S.A.S., ni automático ni a mano. Lo que está en cola se queda esperando.» Pie: «Cancelar» (secondary) · «Pausar envíos» (`GradientButton variant="alerta"`). Guarda una vigencia nueva solo con el estado. Toast: «Envíos de Transportes Ejemplo S.A.S. pausados.»

### 3.4 Edición (en sitio, como la matriz de Tarifas)

El `FlitCard` del panel cambia a formulario; la lista sigue visible; el historial se mantiene. En edición **desaparecen** «Historial» y «Pausar envíos» del encabezado del panel: la única primaria es «Guardar configuración».

```
┌ FlitCard · Transportes Ejemplo S.A.S. — Editar configuración ───────────────────────────────────┐
│ 1  Soportes que se envían                                                                       │
│    [x] SOAT   [x] Impuestos   [ ] Derechos de tránsito                                           │
│    Un correo por trámite con todos estos soportes; si falta alguno, el trámite espera.          │
│                                                                                                 │
│ 2  Destinatarios                                                                                │
│    ┌ FlitTable matriz ───────────────────────────────────────────────────────────────┐          │
│    │ Origen                                         │ Para │  CC  │ No se usa │          │
│    │ Correo del trámite                             │  (•) │  ( ) │    ( )    │          │
│    │   La columna «Correo» de Gestión Trámites      │      │      │           │          │
│    │ Correos de la compañía (2)                     │  ( ) │  (•) │    ( )    │          │
│    └────────────────────────────────────────────────────────────────────────────────┘          │
│    Correos de la compañía     [ops@ejemplo.example, gerencia@ejemplo.example          ]         │
│                               Uno por línea o separados por coma. Máximo 10.                    │
│    Otros correos en Para      [                                                         ]       │
│    Otros correos en CC        [otro@example.com                                         ]       │
│                                                                                                 │
│ 3  Asunto                     [Soportes {placa} · {compania}                            ]       │
│    Puedes usar {placa}, {tramite}, {compania} y {tipoTramite}.                                 │
│    Así se verá: «Soportes ZZA101 · Transportes Ejemplo S.A.S.»                                  │
│                                                                                                 │
│ 4  Horas de envío (hora de Colombia)                                                            │
│    (12 a. m.)(1 a. m.)…(7 a. m.)[8 a. m.](9 a. m.)…[2 p. m.]…(11 p. m.)                         │
│    2 envíos al día: 8:00 a. m. y 2:00 p. m.                                                     │
│                                                                                                 │
│ 5  Usuario de prueba          [ Admin Demo · admin.demo@example.com             ▾]              │
│    Recibe los correos cuando la configuración está en prueba y los de «Probar envío».           │
│                                                                                                 │
│ 6  Estado                                                                                       │
│    (•) Activa      Envía a los destinatarios reales a las horas elegidas.                       │
│    ( ) En prueba   Envía todo, pero solo al usuario de prueba, con «[PRUEBA]» en el asunto.     │
│    ( ) Pausada     No sale ningún correo: ni automático ni a mano.                              │
│                                                                                                 │
│    Al guardar, esta versión reemplaza a la vigente y la anterior queda en el historial.        │
│                                              [ Cancelar ]  [ Guardar configuración ]            │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

(Los números 1–6 son solo de la spec: en pantalla son `h3`/`legend` sin numerar.)

Componentes por bloque:

> **Enmienda 2026-12-10 (decisión de David, migración 0349):** «Otros correos» (origen `libre`) puede ir en Para y en CC a la vez; el correo del trámite y los de la compañía siguen yendo en Para o en CC, y un mismo correo sigue sin poder estar en los dos.

| Bloque | Componentes del kit | Notas |
|---|---|---|
| Soportes | `fieldset` + `legend` + 3 `<input type="checkbox">` con `<label>`; nota `p.text-sm` secundario | ≥ 1 obligatorio. |
| Destinatarios · matriz | `FlitTable matriz label="Origen de los destinatarios"` con `FlitTh`/`FlitTr`; en cada fila un grupo de 3 `<input type="radio" name="origen-comprador|origen-compania">` con `aria-label` («Correo del trámite en Para») | Los radios hacen imposible poner el mismo origen en Para y CC (CHECK «disjuntos» del delta D2). La fila «Correos de la compañía» dice el conteo; con 0 correos, sus radios Para/CC quedan `disabled` con la nota «Escribe al menos un correo de la compañía para usarlos». |
| Correos de la compañía | `FlitField label="Correos de la compañía"` + `<textarea className={flitInp} rows={2}>` + ayuda | Es el campo nuevo `clients.correos_envio_soportes` (máx. 10). Se guarda con la configuración (el PATCH de Clientes no lo toca, delta D7). Ver Q4. |
| Otros correos en Para / en CC | 2 × `FlitField` + `<textarea className={flitInp} rows={2}>` | `para_libres` / `cc_libres`. Mismo formato de entrada. |
| Asunto | `FlitField label="Asunto"` + `<input className={flitInp} maxLength={200}>` + ayuda + «Así se verá: …» con datos del primer trámite de la compañía (o de ejemplo si no tiene) | Variables cerradas: `{placa}`, `{tramite}`, `{compania}`, `{tipoTramite}`. |
| Horas | `FlitPillGroup label="Horas de envío"` con 24 `FlitPillButton active pressed` (toggle, `aria-pressed`) en rejilla `grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12`; resumen `p[aria-live=polite]` | Rótulos en 12 h como `hora12` de `components/flito/procesos-automaticos/DetectorCorrida.tsx` («8 a. m.»). ≥ 1 obligatorio. Ver alternativa en §8. |
| Usuario de prueba | `FlitField label="Usuario de prueba" inputId=…` + `FlitComboboxBuscable` (opciones: usuarios internos; `principal`=nombre, `detalle`=correo) | Obligatorio si «En prueba». Opcional si «Activa» (sin él, «Probar envío» explica que falta). |
| Estado | `fieldset` + `legend` «Estado» + 3 radios con su descripción en la misma `label` | — |
| Pie | `div.flex.flex-wrap.justify-end.gap-2`: `GradientButton variant="secondary"` «Cancelar» · `GradientButton` «Guardar configuración» | «Cancelar» con cambios pide confirmación («Tienes cambios sin guardar en la configuración de Transportes Ejemplo S.A.S. ¿Salir y perderlos?», mismo `window.confirm` que Tarifas). |

Validación (en línea bajo el campo, `role="alert"` en el resumen superior si hay varios; foco al primer campo con error):

| Regla | Copy |
|---|---|
| Ningún soporte | Elige al menos un soporte. |
| Para vacío | Elige al menos un destinatario en Para: el correo del trámite, los de la compañía u otro correo. |
| Correo mal escrito | «juan@ejemplo» no es un correo válido. |
| Mismo correo en Para y CC | «ops@ejemplo.example» está en Para y en CC. Déjalo solo en uno. |
| Más de 10 correos de compañía | Máximo 10 correos de la compañía. |
| Compañía como origen sin correos | Elegiste los correos de la compañía, pero no tiene ninguno. Escríbelos arriba o cambia el origen. |
| Asunto vacío | Escribe el asunto. |
| Variable desconocida | {cliente} no es una variable válida. Usa {placa}, {tramite}, {compania} o {tipoTramite}. |
| Ninguna hora | Elige al menos una hora. |
| En prueba sin usuario | Para dejarla en prueba, elige el usuario de prueba. |
| 409 (otro guardó antes) | Alguien guardó otra versión de esta configuración mientras editabas. Tus cambios no se guardaron. → `flitBtnSecondary` «Ver la vigente» |
| Error de red | `role="alert"` en el pie: «No se pudo guardar la configuración. Intenta de nuevo.» (nunca `e.message`) |

Toasts (`toastOk`): «Configuración de envíos de Transportes Ejemplo S.A.S. guardada.»; si pasó a Activa: «… guardada. El próximo envío automático es hoy a las 2:00 p. m.»; si pasó a Pausada: «Envíos de Transportes Ejemplo S.A.S. pausados.»

### 3.5 Historial de la configuración

`FlitAcordeon titulo="Historial de la configuración" descripcion="Cada versión, de la más reciente a la más antigua"`; se pide al abrir (como `HistorialTarifas`).

```
┌ FlitTable label="Historial de la configuración de Transportes Ejemplo S.A.S." ─────────────────┐
│ Desde               │ Hasta              │ Estado    │ Qué cambió                        │ Por        │
│ 2 dic, 10:14 a. m.  │ ◆Vigente           │ ◆Activa   │ Estado: En prueba → Activa        │ Ana Pérez  │
│ 28 nov, 4:30 p. m.  │ 2 dic, 10:14 a. m. │ ◆En prueba│ Horas: + 2 p. m. · CC: + otro@…   │ Ana Pérez  │
│ 27 nov, 9:00 a. m.  │ 28 nov, 4:30 p. m. │ ◆En prueba│ Creada                            │ Luis Gómez │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Cuatro estados del acordeón (copy calcado de Tarifas): cargando (3 `kit-esqueleto h-8`, `aria-label="Cargando el historial"`); error («No se pudo cargar el historial.» + `flitBtnSecondary` «Reintentar»); vacío («Esta compañía todavía no tiene versiones. Cuando se guarde la primera, aquí quedará cada cambio con quién lo hizo y cuándo.»); lleno. «Qué cambió» necesita del servidor el diff entre versiones o la versión anterior completa (nota para `danny`).

### 3.6 Cuatro estados de la pantalla

| Estado | Qué se pinta | Copy |
|---|---|---|
| Cargando | La rejilla con dos `FlitCard` de esqueletos (calco de Tarifas) `aria-label="Cargando la configuración de envíos"` | — |
| Error de la lista | `FlitCard` centrada `max-w-xl` | «No se pudo cargar la lista de compañías.» + `flitBtnSecondary` «Reintentar» |
| Sin compañías | `FlitEmpty` | «Todavía no hay compañías. Créalas en Clientes y proveedores; cuando existan, aquí se configura su envío de soportes.» → «Ir a Clientes y proveedores» |
| Sin elección | `FlitCard` | «Elige una compañía de la lista para ver o configurar su envío de soportes.» + «6 compañías tienen envío configurado; 1 está pausada.» |
| Compañía sin configuración | `FlitCard` con `FlitEmpty` | «Transportes Ejemplo S.A.S. todavía no tiene envío de soportes. Al configurarlo eliges a quién le llegan, qué soportes y a qué horas.» → `GradientButton` «Configurar envíos» (primaria) |
| Error del panel | dentro del `FlitCard` | «No se pudo cargar la configuración de Transportes Ejemplo S.A.S.» + «Reintentar»; 404: «Esa compañía ya no existe.» + «Ver la lista» |
| Búsqueda sin resultados | `FlitEmpty` en la lista | «Ninguna compañía se llama así. Prueba con otra parte del nombre.» + «Limpiar búsqueda» |
| Lleno | Lectura §3.3 | — |

Una compañía nueva arranca el editor con: SOAT + Impuestos marcados, Correo del trámite en Para, Correos de la compañía en CC si tiene, asunto «Soportes {placa} · {compania}», 8 a. m., **estado «En prueba»** y el usuario de sesión como usuario de prueba (ver Q2: que nadie active envíos reales sin pasar por prueba).

### 3.7 Comportamiento < lg

- La lista de compañías se pliega a `FlitSelect label="Compañía"` (calco de Tarifas); el estado viaja en la etiqueta («Logística Demo Ltda. · en prueba»).
- `Fichas` pasa a una columna (comportamiento de `.detalle__fichas`).
- Botones de la cabecera del panel envuelven (`flex-wrap`); «Editar configuración» a ancho completo < sm.
- Matriz de destinatarios: `FlitTable matriz` conserva la tabla con scroll horizontal del kit (3 columnas cortas: cabe en 360 px).
- Horas: rejilla de 4 columnas (6 filas) < sm.
- Pie del editor: «Guardar configuración» arriba y «Cancelar» debajo, ambos a ancho completo < sm.

### 3.8 Accesibilidad

- Orden de foco en edición: Soportes → matriz (por fila, de izquierda a derecha) → Correos de la compañía → Otros Para → Otros CC → Asunto → Horas (24 botones, Tab normal) → Usuario de prueba → Estado → Cancelar → Guardar.
- Cada radio de la matriz con `aria-label` completo; la fila es `th scope="row"`.
- Cada `textarea` con `<label>` (`FlitField`) y la ayuda por `aria-describedby`; el error del campo también.
- Resumen de horas con `aria-live="polite"`.
- Al abrir «Reanudar», el foco va al `legend` de Estado; al guardar, al `h2` del panel; al abrir «Historial», al título del acordeón (`tituloRef`, como Tarifas).

---

## 4. Detalle del trámite · sección «Envíos» (SLIM)

### 4.1 Análoga

`components/flito/tramites/detalle/ModalDetalleTramite.tsx` (`SECCIONES`, índice `kit-modal__indice`) y
`SeccionesDetalle.tsx` (`Seccion`, `Cargando`, `ErrorSeccion`, `SeccionHistorial` — su tabla es el molde exacto).

### 4.2 Cambio en el modal

- `SECCIONES` gana `['envios', 'Envíos']` **después de** `['soportes', 'Soportes']`.
- Componente nuevo `components/flito/tramites/detalle/SeccionEnvios.tsx` con la firma de `SeccionHistorial`:
  `{ id, tramiteId, placa, puedeVer, puedeReenviar, onReenviar }`. Pide `GET /flito/envio-soportes/tramites/:id/registro`
  solo si `puedeVer`.
- Desde la bandeja, el modal abre ya desplazado a `envios` (`det.abrir(fila, 'envios')`, el mismo mecanismo que `'historial'`).

### 4.3 Wireframe

```
┌ Seccion id=…-envios titulo="Envíos" acciones=[Reenviar] ────────────────────────────────┐
│ Envíos                                                                    [ Reenviar ]   │
│ Transportes Ejemplo S.A.S. · ◆Activa · SOAT, Impuestos · Para: correo del trámite ·      │
│ CC: correos de la compañía (2), otro@example.com                                         │
│ ┌ FlitTable ──────────────────────────────────────────────────────────────────────────┐  │
│ │ Fecha              │ Resultado │ Origen      │ Destinatarios                  │ Por │  │
│ │ 9 dic, 8:02 a. m.  │ ◆Enviado  │ Automático  │ Para: comprador@example.com    │FLITO│  │
│ │                    │           │             │ CC: ops@…, gerencia@…, otro@…  │     │  │
│ │ 8 dic, 2:01 p. m.  │ ◆Falló    │ Manual      │ Para: comprador@example.com    │Ana P│  │
│ │                    │ El servidor rechazó…    │                                │     │  │
│ │ 7 dic, 8:00 a. m.  │ ◆A prueba │ Automático  │ Para: admin.demo@example.com   │FLITO│  │
│ └────────────────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

- `Seccion acciones={puedeReenviar && <button className={claseBoton('secondary','sm')}>Reenviar</button>}` (mismo estilo que los botones del bloque Vehículo).
- Línea de configuración: `p.text-sm` + `StatusChip` del estado de la config.
- Tabla calcada de `SeccionHistorial`: celdas `px-3 py-2`, fecha `text-xs` tenue `whitespace-nowrap`; Resultado `StatusChip` (`success` Enviado · `danger` Falló · `warning` Omitido · `active` En cola · `neutral` A prueba) + motivo largo `text-xs` debajo; Origen: Automático · Manual · Reenvío · Prueba; Por: nombre del usuario o «FLITO» (automático).
- **Reenviar** → `FlitModal title="Reenviar soportes"` (el modal horizontal pasa `trampaActiva={false}` mientras tanto, como con los diálogos de solicitud):
  «Se envía otra vez el correo de FL2-48211 (ZZA101) con sus soportes vigentes (SOAT, Impuestos) a los destinatarios **actuales** de la configuración: Para: comprador@example.com · CC: ops@ejemplo.example, gerencia@ejemplo.example, otro@example.com.» Pie: «Cancelar» · «Reenviar». En prueba: «…sale solo a Admin Demo (admin.demo@example.com), con «[PRUEBA]» en el asunto.» Éxito: `toastOk('Reenvío de ZZA101 en cola.')` y la tabla gana la fila «En cola».

### 4.4 Estados de la sección

| Estado | Copy |
|---|---|
| Sin `ver_registro` | `FlitEmpty`: Tu usuario no tiene acceso al registro de envíos. |
| Cargando | `Cargando que="los envíos"` → «Cargando los envíos…» |
| Error | `ErrorSeccion texto="No se pudo cargar el registro de envíos." rotulo="Reintentar los envíos"` |
| Compañía sin configuración | `FlitEmpty`: La compañía de este trámite no tiene envío de soportes configurado. + (con `config.ver`) enlace «Configurar envíos de Transportes Ejemplo S.A.S.» → `/flito/envios/config/:id` |
| Vacío con configuración | `FlitEmpty`: Este trámite todavía no tiene envíos. Sale solo en el próximo envío automático cuando tenga todos sus soportes (hoy faltan: Impuestos). |
| Config pausada | Línea de config + `InlineAlert tono="warn"`: La configuración de Transportes Ejemplo S.A.S. está pausada: no se puede reenviar. — sin botón «Reenviar». |
| Lleno | Tabla + «Reenviar» (con permiso y config activa o en prueba; falta un soporte → botón ausente y nota «Para reenviar, el trámite necesita todos sus soportes.») |

< lg: igual que las demás secciones del modal (la tabla del kit pasa a tarjetas; «Reenviar» queda en `bloque-cabeza`, que envuelve). A11y: `section aria-labelledby` del `Seccion`; el ítem «Envíos» del índice con `aria-current` al estar a la vista.

---

## 5. Copy transversal

- Nombre del módulo en menú, cabecera y enlaces: **«Envío de soportes»**; config: **«Configuración de envíos»**.
- «Correo del trámite» = columna «Correo» de Gestión Trámites (`compradorPrincipal.correo`); en ayudas se aclara «La columna «Correo» de Gestión Trámites».
- Estados de config: **Activa · En prueba · Pausada**. Estados de envío: **Sin enviar · En cola · Enviado · Falló · Omitido · A prueba**.
- Horas: siempre «hora de Colombia», formato 12 h del producto («2:00 p. m.»).
- Nunca «FLIT» como nombre de esta app; nunca `e.message`.

---

## 6. PII (Ley 1581)

- La bandeja **no** muestra correos; solo «Sin correo del comprador» (booleano). Los correos aparecen en los modales de confirmación (Enviar/Probar/Reenviar), en la lectura de la config y en la sección Envíos del detalle → esas lecturas van con `logPiiAccess` (delta D7, `ver_registro`).
- Búsqueda por placa / ID FLIT en el **body** (`POST …/buscar`), no en query.
- Ningún correo ni id de usuario en la URL; solo el id numérico de compañía.
- Nada de destinatarios en `console.*`.

---

## 7. Especificación de la maqueta descartable (para que la construya un agente de frontend)

**Mecanismo:** el mismo de la Épica 14782 (maqueta aprobada con el kit real): página React descartable dentro del
**shell real** (AppShell, topbar, menú), con datos ficticios, capturada con un spec Playwright del proyecto `capturas`
que intercepta todo `/api/**`. Referencias exactas:
`docs/ux/mockups/epica-14782-entregas-maqueta.tsx.txt` y `docs/ux/mockups/epica-14782-entregas-maqueta.capturas.spec.ts.txt`
(helpers `loginAs`/`ADMIN_USER` de `e2e/helpers/auth`, `interceptarApiDemo` de `e2e/helpers/datos-demo`, tema por
`localStorage.setItem('aura-theme', t)`, `page.mouse.move(0,0)` + `blur` antes de capturar, comprobación de
`scrollWidth <= ancho`).

### 7.1 Archivos (ninguno se commitea en `apps/`; al terminar se archivan como `.txt` en `docs/ux/mockups/`)

| Archivo temporal | Contenido |
|---|---|
| `apps/web/src/pages/maqueta-envios/MaquetaEnvios.tsx` | Enrutador por `?pantalla=bandeja|config|detalle&vista=…`. Default `bandeja` + `lleno`. |
| `apps/web/src/pages/maqueta-envios/datos.ts` | Datos ficticios (§7.3). |
| `apps/web/src/pages/maqueta-envios/BandejaMaqueta.tsx` | §2 completo. |
| `apps/web/src/pages/maqueta-envios/ConfigMaqueta.tsx` | §3 completo (lista + lectura + editor + historial + modal pausar). |
| `apps/web/src/pages/maqueta-envios/DetalleEnviosMaqueta.tsx` | `FlitModalHorizontal` real con `indice` (las 7 secciones, «Envíos» activa), `lateral` con `Fichas` mínimas, una `Seccion` «Vehículo» con `Placa`, una `Seccion` «Soportes» con 2 `StatusChip`, y la **sección Envíos** de §4 compuesta con `Seccion` + `FlitTable`/`FlitTh`/`FlitTr` + `StatusChip` + `FlitEmpty` + `ErrorSeccion` + `Cargando` (importados de `SeccionesDetalle.tsx`). No monta `ModalDetalleTramite` real (exigiría fixtures de todo el detalle). |
| `apps/web/src/App.tsx` (cambio local, se revierte) | Ruta `/flito/maqueta-envios` → `lazy(() => import('./pages/maqueta-envios/MaquetaEnvios'))` con `ProtectedRoute page="flito_tramites"` (el admin demo la tiene). |
| `apps/web/e2e/tests/maqueta-envios.capturas.spec.ts` | Recorre §7.4. Corre a mano: `AYUDA_CAPTURAS=1 PW_PORT=<puerto> npx playwright test --project=capturas --grep maqueta-envios`. |
| Archivo final | `docs/ux/mockups/epica-14712-envios-maqueta.tsx.txt` (los 5 `.tsx`/`.ts` concatenados con separadores) y `docs/ux/mockups/epica-14712-envios-maqueta.capturas.spec.ts.txt`. |

**Imports permitidos (todos existen):** `PageHeaderCard`, `GradientButton` + `claseBoton`, `InlineAlert`, `StatusChip`,
`Placa`, `CampoFiltro`, `FiltroSegmentado`, `FlitModal`, `FlitModalHorizontal`, `MenuFila`, `Paginacion`,
`FlitAcordeon`, `FlitSelect` + `opcionesConEstado`, `FlitComboboxBuscable`, `Fichas` (de `Bloques`),
`FlitTable`/`FlitTh`/`FlitTr`/`FlitCard`/`FlitEmpty`/`FlitField`/`FlitPillGroup`/`FlitPillButton`/`flitInp`/
`flitBtnSecondary`/`flitBtnPrimary` (de `flitPageKit`), `Seccion`/`Cargando`/`ErrorSeccion` (de
`components/flito/tramites/detalle/SeccionesDetalle`), `toastOk` (de `ToastFlito`). Clases globales ya existentes:
`barra-tabla`, `barra-tabla__desajuste`, `paginacion-tramites`, `kit-esqueleto`, `kit-modal__indice`, `indice-lista`,
`flit-focus`. **Prohibido:** `style` con colores, HEX, `bg-white`, `slate-*`/`gray-*`, CSS nuevo, componentes copiados
del kit con cambios. Si algo no se puede componer, el agente para y lo reporta (no lo inventa).

### 7.2 Vistas (`?pantalla=…&vista=…`)

| Pantalla | Vistas |
|---|---|
| `bandeja` | `lleno` (segmento Por enviar, 3 avisos: fallidos, omitidos, compañía sin correos) · `todos` (segmento Todos: se ven las 6 variantes de «Último envío» y las casillas deshabilitadas) · `seleccion` (5 marcadas, 2 en prueba, 1 ya enviada → línea de desajuste) · `modal-enviar` · `modal-probar` · `modal-probar-sin-usuario` · `menu` (⋮ abierto con «Probar envío» deshabilitado con motivo en una fila con falta) · `sin-remitente` (aviso danger «No está saliendo ningún correo») · `cargando` · `error` · `vacio` (sin compañías configuradas) · `vacio-por-enviar` · `vacio-filtro` |
| `config` | `sin-eleccion` · `lectura-activa` · `lectura-prueba` · `lectura-pausada` · `sin-config` (compañía sin configuración) · `edicion` (Transportes Ejemplo) · `edicion-errores` (Para vacío, correo inválido, en prueba sin usuario) · `historial` (acordeón abierto, 3 versiones) · `modal-pausar` · `cargando` · `error` |
| `detalle` | `lleno` · `vacio` · `pausada` · `sin-permiso` · `sin-config` · `modal-reenviar` · `cargando` · `error` |

### 7.3 Datos ficticios (`datos.ts`)

Reglas de `e2e/helpers/datos-demo.ts`: placas `ZZ…`, dominios `example.com` / `.example`, nada real.

- Compañías (24 en la lista; 6 configuradas): `Transportes Ejemplo S.A.S.` (activa; SOAT + Impuestos; Para: correo del trámite; CC: compañía [`ops@ejemplo.example`, `gerencia@ejemplo.example`] + libre `otro@example.com`; horas 8 y 14; usuario de prueba `Admin Demo` · `admin.demo@example.com`), `Logística Demo Ltda.` (en prueba; SOAT + Derechos; CC compañía **vacía** → aviso), `Carga Prueba S.A.` (pausada desde «5 dic 2026» por «Ana Pérez»), `Flota Demo S.A.S.`, `Rutas Ejemplo Ltda.`, `Andes Prueba S.A.` (activas); 18 más sin configurar (`Compañía Demo 01…18`) y una inactiva («Inactivo» en la lista, no elegible).
- Trámites (37 por enviar; total 1.362): `FL2-48211 + i*7`, tipos Traspaso / Matrícula inicial / Levantamiento de prenda, placas `ZZA101…`. Mezcla en vista `todos`: Sin enviar, En cola («Sale a las 2:00 p. m.»), Enviado (automático, manual «Ana Pérez», reenvío por «Soporte reemplazado»), A prueba, Falló («El servidor lo rechazó»), Omitido («Adjuntos de más de 50 MB», «Sin destinatarios»); faltas: «Falta impuesto», «Faltan derechos», «Impuesto no es PDF», «Sin correo del comprador».
- Registro del detalle (FL2-48211): 4 filas (Enviado automático 9 dic 8:02 a. m.; Falló manual 8 dic 2:01 p. m. por Ana Pérez; A prueba 7 dic 8:00 a. m.; En cola reenvío hoy).
- Historial de config: 3 versiones (Creada 27 nov por Luis Gómez en prueba; 28 nov + 2 p. m. y CC libre; 2 dic En prueba → Activa por Ana Pérez).
- Avisos: 3 fallidos, 2 omitidos, Logística Demo sin correos de compañía.

### 7.4 Capturas (PNG en `docs/ux/mockups/`, nombre `epica-14712-envios-<pantalla>-<vista>-<ancho>-<claro|oscuro>.png`)

| Pantalla · vista | 1366 claro | 1366 oscuro | 375 claro |
|---|---|---|---|
| bandeja · lleno | ✓ | ✓ | ✓ |
| bandeja · todos | ✓ | | |
| bandeja · seleccion | ✓ | ✓ | ✓ |
| bandeja · modal-enviar | ✓ | ✓ | ✓ |
| bandeja · modal-probar | ✓ | | |
| bandeja · menu | ✓ | | |
| bandeja · sin-remitente | ✓ | | |
| bandeja · cargando / error / vacio-por-enviar | ✓ | | |
| config · sin-eleccion | ✓ | | ✓ |
| config · lectura-activa | ✓ | ✓ | ✓ |
| config · lectura-pausada | ✓ | | |
| config · sin-config | ✓ | | |
| config · edicion | ✓ (página completa) | ✓ | ✓ (página completa) |
| config · edicion-errores | ✓ | | |
| config · historial | ✓ | | |
| config · modal-pausar | ✓ | | |
| detalle · lleno | ✓ | ✓ | ✓ |
| detalle · pausada / vacio / modal-reenviar | ✓ | | |

Criterio del spec: cada captura verifica `document.documentElement.scrollWidth <= ancho` (sin desborde horizontal) y que
el `h1` visible es el esperado. El `npm run dev`/servidor que levante el agente se cierra al terminar (P10).

### 7.5 Ok humano

David ve las capturas (o la maqueta viva en `/flito/maqueta-envios`) y responde «ok». Después: se borra la ruta y los
archivos temporales, se archivan los `.txt` y recién entonces `jiwoon` implementa (bloques 3 config, 4 bandeja, 5 detalle).

---

## 8. Decisiones y descartes

| Decisión | Por qué | Alternativa descartada |
|---|---|---|
| Bandeja con **selección + barra fija** y primaria «Enviar soportes (k)» | Es el patrón de Entregas a FLIT 2 y Gestión Trámites (mismo operador, mismo gesto). Enviar en lote es el trabajo real. | v1: «Enviar ahora» por fila (una primaria por fila = N primarias en pantalla). |
| Sin primaria sin selección | Enviar «todos los listos» de golpe es irreversible (sale correo a terceros). | «Enviar los 37 listos» al estilo «Generar lote con los 37 listos»: en un lote se puede anular; un correo no. |
| Segmentos de estado con `FiltroSegmentado`, default «Por enviar» | Lo que se vino a hacer primero es enviar; el resto es consulta. | `FlitPillGroup` (no lleva desborde táctil en móvil). |
| Config **una por compañía**, lectura en `Fichas` + edición en sitio | Delta D2 (vigencias); calca Tarifas (edición en sitio, historial en acordeón). | v1: `FlitTable` de varias filas por compañía con ⋮. Ver Q1 (Drawer). |
| Matriz origen × Para/CC/No se usa con radios | Hace imposible el mismo origen en Para y CC (CHECK del delta) sin mensaje de error. | Filas «+ Añadir destinatario» con select de origen (v1): permitía duplicar y escondía el error hasta guardar. |
| Horas como 24 botones-pill | Se ven todas las horas elegidas de un vistazo y se marcan con un toque. | Lista de `<select>` de hora + «+ Añadir hora»: más pasos y no muestra el día entero. |
| Correos en textarea con validación | No hay chip-input en el kit; inventarlo es patrón nuevo. | Chip-input nuevo en `components/flit/`. |
| Reenvío también desde la bandeja (selección) y desde el detalle | El operador corrige un fallo donde lo ve. Ver Q5. | Solo detalle (v1). |
| Ícono `flito-envios` → glifo `correo` existente | Cabecera con su ícono como todo módulo; no se dibuja nada. | Reusar el de Trámites (confunde el menú). |

---

## 9. Qué se descarta de la maqueta y la spec anteriores

De `docs/ux/maquetas/epica-14712-envio-soportes/index.html` (se borra la carpeta entera al aprobarse esta v2):

- **Todo el CSS propio**: `:root` con `--ink`, `--muted`, `--line`, `--bg`, `--card`, `--brand`, `--ok`, `--warn`, `--err`, `--chip` (14 HEX sueltos), `font: system-ui`, `.card`, `.row`, `.col`, `.list`, `.chip`, tablas y botones propios. Se sustituye por el kit (`flit-tokens.css` vía componentes).
- **Las pestañas en el `<header>`** para alternar Config/Bandeja: son dos rutas con su `PageSlug`, su entrada de menú y su `PageHeaderCard`.
- **Header propio** sin shell: la maqueta nueva vive dentro de `AppShell` real (topbar, menú, miga).
- **Tabla y chips genéricos**: ahora `FlitTable` (con tarjetas en móvil) y `StatusChip` con los tonos del kit.
- **Contenido de negocio superado por el delta**: estados solo Activa/Pausada (ahora + En prueba); varias filas de config por compañía con ⋮; «Probar envío» al usuario de la sesión (ahora al usuario de prueba de la config); filas de destinatario con select de origen; «Enviar ahora» por fila; lista global de prueba.

De la spec v1 se conservan, reescritos: dos `PageSlug` y sus rutas, reenvío en el detalle, copy de vacíos/errores adaptado, regla de no mostrar From.

---

## 10. Checklist de oficio

- [x] Qué vino a hacer y qué se ve primero (§0) en las tres superficies
- [x] Una primaria por superficie: «Enviar soportes (k)» solo con selección · «Editar/Configurar» o «Guardar configuración» · «Reenviar» secundaria en la modal
- [x] Lo que no es de la visita, al detalle (correos fuera de la bandeja)
- [x] Vacío y error con siguiente paso (§2.6, §3.6, §4.4)
- [x] Sin efectos ni patrón visual nuevo: solo kit; los dos componentes «nuevos» son de página
- [x] < lg descrito por pantalla
- [x] Hover + foco: todo control es del kit (`claseBoton`, `FlitPillButton`, `MenuFila`, `flit-focus`)
- [x] Toast (resultado de acción) vs aviso en página (fallidos, omitidos, pausada, sin remitente)
- [x] Copy FLITO, tuteo en las tres pantallas, subtítulos de una frase sin mecánica interna
- [x] Canal: solo operador interno

---

## HANDOFF (adiris → hilo / agente de frontend de la maqueta)

```
HANDOFF adiris · Épica 14712 · UX FULL v2 (kit real) + SLIM detalle
Veredicto: LISTO-PARA-MAQUETA (ok humano pendiente; Q1–Q7 abiertas, ninguna bloquea la maqueta)
Reconocimiento: 26 llamadas

Entregado:
- docs/ux/epica-14712-envio-soportes-correo.md (reescrito; reemplaza la v1)
- Análogas con archivo y patrón: Entregas a FLIT 2 (maqueta 14782 .tsx.txt / TablaListosLote), FlitoTramites +
  CabeceraTramites/FilaTramite/BarraTablaTramites, FlitoComprobantes, FlitoTarifas + HistorialTarifas/MatrizTarifas,
  ModalDetalleTramite + SeccionesDetalle (SeccionHistorial), BolsaForm (radios)
- Árbol de componentes del kit con props, wireframes, 4 estados, < lg y a11y por pantalla
- Especificación de maqueta React descartable (§7): archivos, imports permitidos, vistas, datos, capturas

Siguiente:
1. Agente de frontend construye la maqueta (§7) con el kit real y captura con Playwright (proyecto `capturas`)
2. David da «ok» (y responde Q1–Q7)
3. Borrar docs/ux/maquetas/epica-14712-envio-soportes/ y archivar la maqueta en docs/ux/mockups/*.txt
4. jiwoon: bloque 3 (config), 4 (bandeja), 5 (sección Envíos)

Notas para danny (no UX): historial necesita diff o versión anterior para «Qué cambió»; etiquetas de motivos en
shared-types (MOTIVO_ENVIO_SOPORTES_LABEL); la bandeja pide «Sin correo del comprador» como booleano (sin PII);
conteos por segmento en la misma respuesta; «Próximo envío» calculado en servidor (reloj Bogotá).
```

### Preguntas abiertas para David

1. **Q1 · Dónde se edita la configuración.** (a) **En el mismo panel** (recomendada, como Tarifas): la lista sigue a la vista, se ve qué cambias frente a lo vigente, móvil sin capas. Contra: el formulario es largo y empuja el historial hacia abajo. (b) **Panel lateral (`Drawer`)**: el panel de lectura queda detrás como referencia. Contra: modal largo con scroll propio, en móvil ocupa toda la pantalla y es un patrón que Tarifas no usa. La maqueta muestra (a).
2. **Q2 · Corte de arranque (riesgo).** Al activar una compañía, ¿qué trámites salen? Con la regla actual («listo y nunca enviado») saldrían **todos sus trámites históricos** con soportes en el primer envío automático. Propuesta: solo los que queden listos **después** de activar (los anteriores aparecen en la bandeja y se envían a mano si se quiere). Y que toda configuración nueva arranque **en prueba**. ¿De acuerdo?
3. **Q3 · Cuerpo del correo.** ¿Texto fijo de FLITO (recomendado: el operador solo toca el asunto) o editable por compañía? El esquema tiene `cuerpo_plantilla_html`; editar HTML en la UI suma un editor y riesgo de formato roto.
4. **Q4 · Correos de la compañía.** Se editan en esta configuración (el formulario de Clientes no los toca, delta D7). ¿Deben verse también en la ficha del cliente (solo lectura)? ¿Su cambio entra en el historial de la configuración?
5. **Q5 · Reenviar desde la bandeja.** ¿Se permite marcar un trámite ya enviado y enviarlo otra vez desde la bandeja (con aviso en el modal), o el reenvío queda solo en el detalle del trámite?
6. **Q6 · Menú.** ¿Dos entradas en Operaciones («Envío de soportes» y «Configuración de envíos») o solo la bandeja, con el botón «Configuración de envíos» en su cabecera?
7. **Q7 · «Probar envío» con la configuración pausada.** ¿Se permite (es un ensayo que solo llega al usuario de prueba; útil para ajustar antes de reanudar) o pausada bloquea todo, incluida la prueba?
