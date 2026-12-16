# UX slim — Interruptor del detector RUNT en «Sincronización» (Épica #14596, bloque 3)

Mockup: `docs/ux/mockups/interruptor-detector-runt.html` (vistas por `?vista=N`, tema oscuro con
`&tema=oscuro`). Pendiente de «ok» humano antes de `frontend-agent`.

Público: operador interno (Administrador y equipo de Trámites). Pantalla: **Gestión Trámites**
(`apps/web/src/pages/FlitoTramites.tsx`), acordeón **«Sincronización»**
(`components/flito/tramites/SincronizacionTramites.tsx` + `InterruptorSincronizacion.tsx`).
Spec del panel que se extiende: `docs/ux/flito-tramites-sincronizacion-interruptores.md` (HU #13237/#13238).

## Superficie tocada

- Un **tercer grupo** dentro del acordeón, debajo de los gemelos FLIT 1 / FLIT 2: **Detector RUNT**.
- Dentro del grupo, la fila **«Hora de la corrida»** (admin: campo de hora; solo lectura: texto).
- Una **tercera entrada** en el resumen de la cabecera del acordeón: `Detector RUNT: Apagado`.
- Un **diálogo de confirmación al encender** (`FlitModal`).
- Nada más cambia: subtítulo de la sección, grupos FLIT 1/FLIT 2, sus avisos y sus barras quedan igual.

**Qué viene a hacer quien abre esto:** saber si el detector está trabajando y si la última corrida
terminó bien; el admin, además, encenderlo, apagarlo o cambiar la hora. **Lo primero que se ve** (con
el acordeón abierto): el estado del interruptor a la derecha del rótulo y, debajo, qué hace, a qué hora
corre y cómo le fue la última vez. Con el acordeón cerrado basta el resumen de la cabecera.

**Control reutilizado:** `FlitSwitch` (`components/flit/FlitSwitch.tsx`, clase `.kit-interruptor`)
exactamente como en `CabeceraFuente`: mismo esqueleto de carga (`kit-esqueleto h-9 w-[68px]`), mismo
texto de estado al lado, misma línea muted quién/cuándo, mismo «no optimista». **No** se usa la
variante `alerta` (encendido no es una emergencia). La hora usa `FlitField` + `flitInp` con
`type="time"`. No hay control nuevo.

## Delta de claridad (qué se ve / qué se calla)

| Siempre visible en el grupo | Se calla (y dónde vive) |
|---|---|
| Rótulo, interruptor (solo admin) y estado en texto | Número de intento, reintentos programados, motivos por fuente (timeout, circuito…): logs del cron, no la UI |
| Una frase que dice qué hace el detector | Lista de SOAT/derechos marcados: viven en sus pantallas con la marca «Adquirido · falta comprobante» |
| Hora de la corrida (campo para admin, texto para solo lectura) | Hora exacta de arranque/cierre de cada corrida (el día es lo que informa) |
| Línea de última corrida: día · revisados · pendientes | Desglose SOAT vs derechos (ver Decisiones: un solo total) |
| Aviso si la última corrida quedó **parcial** (solo con el detector encendido) | — |
| Quién/cuándo lo cambió (solo admin, línea muted, calca FLIT 1/2) | — |

**Densidad:** el grupo nuevo ocupa **una fila a ancho completo** bajo los gemelos (`lg:col-span-2`),
no una tercera columna: a 1366 tres columnas apretarían FLIT 2, que es el grupo más cargado. El grupo
no tiene barra de acciones. El resumen de la cabecera gana una entrada y envuelve. **Densidad: sin
cambio** en lo existente; el bloque nuevo es corto (descripción, hora y una línea de corrida).

**Primaria:** la sección sigue **sin primaria** (decisión vigente del panel: el interruptor es control
de estado, no acción). «Guardar hora» es **secundario** y solo aparece con un cambio pendiente. Dentro
del diálogo de encender, «Encender» es la única primaria.

### Wireframe — 1366, admin, acordeón abierto, detector encendido (lleno)

```
┌ Sincronización ▾   FLIT 1: Encendida   FLIT 2: Encendida   Detector RUNT: Encendido ───────────────┐
│ Cada fuente trae trámites a FLITO en este ambiente. Apagarla detiene la entrada; lo que ya entró     │
│ no cambia.                                                                                           │
│                                                                                                      │
│ ┌ FLIT 1 ──────────────── [══●] Encendida ┐   ┌ FLIT 2 ──────────────── [══●] Encendida ┐          │
│ │ (sin cambios)                           │   │ (sin cambios)                           │          │
│ │                  [Parámetros de lectura]│   │                       [Acceso a FLIT 2] │          │
│ └─────────────────────────────────────────┘   └─────────────────────────────────────────┘          │
│                                                                                                      │
│ ┌ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐      │
│ │ Encendido por Administrador Demo hoy a las 9:02 a. m.                       (muted 11 px)   │      │
│ │ Consulta al RUNT para verificar los SOAT y derechos que ya aparecen en el RUNT y cuyo        │      │
│ │ comprobante no ha sido cargado.                                                              │      │
│ │ Hora de la corrida                                                                           │      │
│ │ [ 12:10 a. m. ]   (+ [Guardar hora] solo si hay un cambio pendiente)                         │      │
│ │ Entre 12:00 a. m. y 7:00 p. m.                                              (ayuda)          │      │
│ │ Última corrida: hoy · 1.325 revisados · 0 pendientes                                         │      │
│ └──────────────────────────────────────────────────────────────────────────────────────────────┘      │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Variante **parcial** (encendido; la última corrida cerró `parcial`):

```
│ ┌ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐ │
│ │ Consulta al RUNT para verificar …                                                           │ │
│ │ Hora de la corrida  [ 12:10 a. m. ]  Entre 12:00 a. m. y 7:00 p. m.                         │ │
│ │ Última corrida: 1 dic. · 1.200 revisados · 125 pendientes                                   │ │
│ │ ┌ aviso kit-alerta (azul), role=status ─────────────────────────────────────────────────┐ │ │
│ │ │ 125 quedaron sin respuesta del RUNT; se revisan de nuevo en la próxima corrida.        │ │ │
│ │ └────────────────────────────────────────────────────────────────────────────────────────┘ │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────┘ │
```

Variante **hora fuera de rango** (admin):

```
│ │ Hora de la corrida                                                                          │ │
│ │ [ 08:30 p. m. ] (borde de error, aria-invalid)   [Guardar hora]                             │ │
│ │ La hora debe estar entre 12:00 a. m. y 7:00 p. m.   (--kit-rojo-texto; sustituye la ayuda)      │ │
```

Variante **solo lectura** (con `sync.sync.ver_estado`, sin `tramites.sincronizacion.configurar`):

```
│ ┌ Detector RUNT ─────────────────────────────────────────────────────────────────── Apagado ┐ │
│ │ Consulta al RUNT para verificar …                                                           │ │
│ │ Hora de la corrida: 12:10 a. m.                                                             │ │
│ │ Aún no ha corrido.                                                                          │ │
│ │ Solo un administrador puede cambiarlo.                                     (muted 11 px)    │ │
│ └────────────────────────────────────────────────────────────────────────────────────────────┘ │
```

### Wireframe — 375 (sin scroll horizontal)

```
┌ Sincronización ▾ ───────────────────┐
│ FLIT 1: Encendida                    │   ← el resumen envuelve: una entrada por línea
│ FLIT 2: Encendida                    │
│ Detector RUNT: Encendido             │
├──────────────────────────────────────┤
│ Cada fuente trae trámites a FLITO …  │
│ ┌ FLIT 1          [══●] Encendida ┐  │
│ └─────────────────────────────────┘  │
│ ┌ FLIT 2          [══●] Encendida ┐  │
│ └─────────────────────────────────┘  │
│ ┌──────────────────────────────────┐ │
│ │ Detector RUNT    [══●] Encendido │ │   ← misma fila SIEMPRE, igual que FLIT 1/2: el control
│ │ Encendido por Administrador Demo │ │     no baja (shrink-0); si faltara espacio, el rótulo
│ │ hoy a las 9:02 a. m.             │ │     parte en dos líneas
│ │ Consulta al RUNT para verificar  │ │
│ │ los SOAT y derechos que ya       │ │
│ │ aparecen en el RUNT y cuyo       │ │
│ │ comprobante no ha sido cargado.  │ │
│ │ Hora de la corrida               │ │
│ │ [ 12:10 a. m.                  ] │ │   ← campo a ancho completo
│ │ [         Guardar hora         ] │ │   ← solo con cambio pendiente; ancho completo
│ │ Entre 12:00 a. m. y 7:00 p. m.   │ │
│ │ Última corrida: hoy · 1.325      │ │
│ │ revisados · 0 pendientes         │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

### Diálogo al encender (1366 y 375)

```
┌ ¿Encender el detector RUNT? ───────────────────── ✕ ┐
│ Cada día a las 12:10 a. m. consultará el RUNT por    │
│ los SOAT y derechos sin comprobante. Son consultas   │
│ reales desde este ambiente.                          │
│                                                      │
│                          [ Cancelar ] [ Encender ]   │  ← 375: los dos a ancho completo,
└──────────────────────────────────────────────────────┘     Cancelar arriba (orden del DOM)
```

## Copy exacto

**Tratamiento.** La pantalla **tutea** hoy («Enciéndela», «Pídele a un administrador»). El copy nuevo
es **impersonal y declarativo** para no mezclar tratamientos (principio de Voz); mismo criterio que
`docs/ux/adquirido-falta-soporte-slim.md`. El error de rango también es impersonal («La hora debe estar entre 12:00 a. m. y 7:00 p. m.»), decisión del hilo del 2026-12-03 que cierra la pregunta abierta al PO.

| Elemento | Copy |
|---|---|
| Rótulo (h3) | `Detector RUNT` |
| Nombre accesible del interruptor (`etiqueta` de `FlitSwitch`) | `Detector RUNT de adquirido` (contiene el rótulo visible, WCAG 2.5.3) |
| Descripción (siempre visible) | `Consulta al RUNT para verificar los SOAT y derechos que ya aparecen en el RUNT y cuyo comprobante no ha sido cargado.` |
| Hora de la corrida — etiqueta (admin; `FlitField` + `flitInp h-10`, `type="time"`, `min="00:00"`, `max="19:00"`, `step="60"`, por defecto `00:10`) | `Hora de la corrida` |
| Hora de la corrida — ayuda (admin, en `aria-describedby`; visible salvo con error) | `Entre 12:00 a. m. y 7:00 p. m.` |
| Hora de la corrida — guardar (admin; secundario `h-10`, solo con cambio pendiente) | `Guardar hora` |
| Hora de la corrida — fuera de rango (`aria-invalid="true"` en el input; mensaje en `aria-describedby`, `--kit-rojo-texto`; **sustituye** a la ayuda) | `La hora debe estar entre 12:00 a. m. y 7:00 p. m.` |
| Hora de la corrida — solo lectura | `Hora de la corrida: 12:10 a. m.` |
| Estado encendido / apagado | `Encendido` / `Apagado` |
| Estado mientras guarda | `Guardando…` |
| Resumen de cabecera | `Detector RUNT: Encendido` · `Detector RUNT: Apagado` · `Detector RUNT: Cargando…` · `Detector RUNT: estado no disponible` |
| Quién/cuándo (solo admin, `actualizadoEn ≠ null`; calca `quienCuando`) | `Encendido por {nombre} hoy a las 9:02 a. m.` / `Apagado por {nombre} el 28 nov. a las 4:15 p. m.` |
| Última corrida — completa | `Última corrida: hoy · 1.325 revisados · 0 pendientes` (`hoy` si es el día de Bogotá; si no, `1 dic.`) |
| Última corrida — parcial (línea) | `Última corrida: 1 dic. · 1.200 revisados · 125 pendientes` |
| Aviso parcial (solo con el detector encendido; `role="status"`) | `125 quedaron sin respuesta del RUNT; se revisan de nuevo en la próxima corrida.` |
| Corrida en curso | `Corrida de hoy en curso · 980 revisados hasta ahora` |
| Corrida en curso con reintento programado | `Corrida de hoy en curso · 980 revisados · 125 pendientes; nuevo intento a la {hora del reintento}.` |
| Aún no ha corrido — admin, apagado | `Aún no ha corrido.` |
| Aún no ha corrido — encendido (cualquier rol) | `Aún no ha corrido. La primera es a las {hora}.` |
| Aún no ha corrido — solo lectura, apagado | `Aún no ha corrido.` |
| Solo lectura (muted, al final del grupo, con o sin corridas) | `Solo un administrador puede cambiarlo.` |
| Error de lectura (`role="alert"`) | `No se pudo consultar el detector.` + botón `Reintentar` (`aria-label="Reintentar la consulta del detector RUNT"`) |
| Diálogo — título | `¿Encender el detector RUNT?` |
| Diálogo — cuerpo | `Cada día a las {hora} consultará el RUNT por los SOAT y derechos sin comprobante. Son consultas reales desde este ambiente.` |
| Diálogo — botones | `Cancelar` (secundario, con el foco al abrir) · `Encender` (`flitBtnPrimary`) |
| Toast éxito — encendido | `Detector RUNT encendido. Corre cada día a las {hora}.` |
| Toast éxito — apagado | `Detector RUNT apagado.` |
| Toast éxito — hora guardada | `Hora del detector: {hora}. Aplica desde la próxima corrida.` (p. ej. `6:00 a. m.`) |
| Toast error — red / 5xx (con acción Reintentar del toast, como hoy; interruptor y hora) | `No se pudo guardar el cambio.` |
| Toast error — 400/409 (sin Reintentar) | `La página quedó desactualizada; al recargar se ve el estado actual.` |
| Toast error — 403 (sin Reintentar; el grupo pasa a solo lectura) | `Solo un administrador puede cambiar el detector RUNT.` |

`{hora}` = hora configurada en formato `es-CO` de 12 h (`12:10 a. m.` por defecto). **Rango
12:00 a. m.–7:00 p. m.**: la corrida puede arrancar hasta 1 h después de la hora elegida y luego
reintenta 3 veces, una por hora; todo tiene que caer antes de la medianoche (19:00 + 1 + 3 = 23:00).
Números con separador de miles `es-CO` (`1.325`). Fechas con el `fmtDia` de
`InterruptorSincronizacion.tsx` (zona `America/Bogota`). Nunca se pinta `e.message`, código ni status.

## Estados (4) del bloque nuevo + copy

| Estado | Qué se ve | Siguiente paso |
|---|---|---|
| **Cargando** | Rótulo real + esqueleto del interruptor (`kit-esqueleto h-9 w-[68px]`, solo admin) + descripción (estática) + esqueleto del campo de hora (`h-10 w-44 max-w-full`, solo admin) + esqueleto de una línea (`h-3 w-64 max-w-full`). Resumen: `Detector RUNT: Cargando…`. `aria-busy` en el grupo | — |
| **Error** | Hueco del interruptor vacío y sin fila de hora (no se adivinan valores), descripción, línea `role="alert"` en `--kit-rojo-texto`: `No se pudo consultar el detector.` + `Reintentar`. Resumen: `estado no disponible`. El error es **del grupo**: FLIT 1/2 siguen pintando | Reintentar (componente `Reintentar` de `LecturaFlit1.tsx`) |
| **Vacío** (sin corridas) | Interruptor + estado + descripción + hora + `Aún no ha corrido.…` (variante según estado, ver copy) | Admin apagado: el interruptor, a la vista. Encendido: la línea dice cuándo es la primera. Solo lectura: `Solo un administrador puede cambiarlo.` |
| **Lleno** | Interruptor + estado + quién/cuándo (admin) + descripción + hora + `Última corrida: …`. Si `parcial` y encendido: aviso azul. Si `en_curso`: línea de corrida en curso | Parcial: nada que hacer, se reconsulta sola (el aviso lo dice) |

Estados transitorios del control (calcan FLIT 1/2): `Guardando…` con `aria-disabled` + `aria-busy`
sin perder el foco; no optimista (el valor cambia con la respuesta del PUT); 403 → solo lectura.
«Guardar hora» durante el PUT: `aria-busy` + deshabilitado, mismo texto; el campo conserva el valor
editado si falla.

**Hora — cuándo se guarda:** con el secundario **«Guardar hora»**, que aparece solo cuando el valor
del campo difiere del guardado. No se guarda al salir del campo: el kit no tiene patrón de guardado
automático, y el `input type="time"` cambia de valor a cada segmento tecleado (guardaría horas a medias).
Fuera de rango: el error se pinta al confirmar (blur o «Guardar hora»), sin PUT; el valor guardado no
cambia. Volver al valor guardado oculta el botón.

**Confirmación:** **encender sí, apagar no** — al revés que FLIT 1/2, y a propósito. La regla del
panel es confirmar la dirección cuyo efecto es costoso o silencioso: en las fuentes eso es apagar (deja
de entrar trabajo sin que nada se vea roto); en el detector es **encender** (desata consultas reales a
una fuente externa, también desde DEV/QA). Apagar es volver al estado sembrado y no tiene coste.
Cambiar la hora no se confirma: no desata consultas nuevas, solo las mueve.

## Responsive + feedback del delta

- **<`lg`:** el grupo del detector va tercero, apilado bajo FLIT 1 y FLIT 2 (la rejilla ya es
  `grid-cols-1 lg:grid-cols-2`; el grupo lleva `lg:col-span-2`). **Rótulo e interruptor en la misma
  fila siempre**, igual que FLIT 1/2: fila `flex items-center justify-between` **sin** `flex-wrap`,
  rótulo `min-w-0 break-words`, bloque control+estado `shrink-0` y estado `whitespace-nowrap`; si
  faltara espacio, parte el rótulo, no baja el control. Campo de hora `w-full sm:w-44`; «Guardar hora»
  `w-full sm:w-auto` (debajo del campo en móvil). Textos con `break-words`, sin `min-w`. El resumen de
  la cabecera envuelve (ya es `flex-wrap`). En el diálogo los botones van `w-full sm:w-auto`. Sin scroll
  horizontal a 375.
- **Hover/foco:** interruptor con el hover del kit (`.kit-interruptor:hover`) y el foco global
  `:focus-visible` (2 px `--color-action`); campo de hora con el hover/foco de `flitInp` (borde
  `--kit-azul` + `--kit-sombra`); `Guardar hora`, `Reintentar`, `Cancelar` y `Encender` con el
  hover/foco de sus clases del kit (`flitBtnSecondary`, `flitBtnPrimary`). En solo lectura no hay control
  interactivo (estado y hora en texto).
- **Toast vs aviso:** el resultado de mover el interruptor o guardar la hora → **toast** cerrable (éxito
  ~4 s; error hasta cerrarlo o ≥ 6 s), `id="detector-runt"` para no apilar. Lo que sigue siendo cierto
  al mirar (corrida parcial) → **aviso en página** `role="status"`. Error de lectura → `role="alert"` en
  el grupo; error de rango → mensaje bajo el campo. Ninguno de los dos va en toast.

## Accesibilidad

- `FlitSwitch` ya da `<button type="button" role="switch" aria-checked={encendido}>`, nombre por
  `aria-labelledby` (`Detector RUNT de adquirido`) y `aria-describedby` → id del texto de estado
  (`detector-estado-texto`) + id del aviso parcial cuando exista.
- Texto de estado con `aria-live="polite"` (solo admin), para que `Guardando…` → `Encendido` se anuncie.
  En solo lectura, prefijo `sr-only` «Detector RUNT: » (calca `CabeceraFuente`).
- Campo de hora: `<label for>` asociado, `aria-describedby` → ayuda o error (uno de los dos),
  `aria-invalid="true"` solo fuera de rango; el error no depende del color (texto explícito).
- Rótulo como `<h3>`, igual que FLIT 1/2. El estado no se comunica solo por color: siempre hay texto.
- Diálogo: `FlitModal` con trampa de foco, foco inicial en `Cancelar`, `Esc`/✕ cancelan, foco vuelve al
  interruptor (`restoreFocusRef`).
- Contraste: textos con `--color-text-primary/secondary/tertiary` y `--kit-rojo-texto` (pares claro/
  oscuro ya verificados en el panel); el dibujo del interruptor y el foco ≥ 3:1. Revisar en los dos temas.

## Permiso/slug

- **Sin `PageSlug` nuevo** (la página ya existe).
- **Mover el interruptor y cambiar la hora:** `tramites.sincronizacion.configurar` (sembrada solo a
  `admin`, 0217) — la misma del panel; no se crea función nueva. Si architecture prefiere una función
  propia del detector, también solo `admin`.
- **Ver el grupo (solo lectura):** `tramites.sincronizacion.configurar` **o** `sync.sync.ver_estado`.
  Motivo: quien opera Trámites necesita saber si el detector corre para entender por qué un SOAT o un
  derecho tiene (o no) la marca «Adquirido · falta comprobante». Quien solo tiene
  `tramites.flit2.ver_acceso` no lo ve (viene a lo de FLIT 2).

**Datos — requerimiento para architecture/backend.** Forma mínima que consume esta spec (nombres a
decidir por architecture):

```
GET  /api/flito/<módulo>/detector          (configurar | sync.sync.ver_estado)
PUT  /api/flito/<módulo>/detector  { encendido? , hora? }   (configurar; audit())
→ { encendido: boolean,
    hora: 'HH:MM',                         // 00:00–19:00, por defecto '00:10'; el PUT rechaza fuera de rango (400)
    actualizadoEn: string | null, actualizadoPor: { nombre } | null,   // solo para configurar
    ultimaCorrida: null | { dia: 'YYYY-MM-DD', estado: 'en_curso'|'completa'|'parcial',
                            verificados: number, sinVerificar: number,
                            proximoIntentoEn: string | null } }
```

Endpoint **propio** (no se mete en `GET /flito/sync/interruptores`): así un fallo del detector no tumba
los interruptores de FLIT 1/2 y viceversa. Sin PII: solo conteos y el nombre del admin que lo cambió
(operador, no titular). `verificados` = acumulado del día; `sinVerificar` = del último intento.

## Notas para QA (≤10)

1. Admin, BD recién sembrada: grupo `Apagado`, hora `12:10 a. m.`, `Aún no ha corrido.`; resumen `Detector RUNT: Apagado`.
2. Encender: abre el diálogo con la hora configurada y foco en `Cancelar`; `Esc` no cambia nada y el foco vuelve al interruptor.
3. `Encender`: `Guardando…` + `aria-disabled`; tras el PUT, `Encendido`, toast `Detector RUNT encendido. Corre cada día a las 12:10 a. m.`, línea quién/cuándo. Apagar: sin diálogo; toast `Detector RUNT apagado.`
4. Hora: cambiar a 6:00 a. m. muestra `Guardar hora`; guardar → toast `Hora del detector: 6:00 a. m. Aplica desde la próxima corrida.` y el botón desaparece. Volver al valor guardado sin guardar también lo oculta.
5. Hora 8:30 p. m. (o 19:01): `aria-invalid="true"`, `La hora debe estar entre 12:00 a. m. y 7:00 p. m.`, sin PUT. 7:00 p. m. y 12:00 a. m. se aceptan (bordes).
6. PUT 500: nada cambia; toast `No se pudo guardar el cambio.` con Reintentar. PUT 400/409: toast de página desactualizada sin Reintentar. PUT 403: grupo en solo lectura.
7. GET 500: solo el grupo del detector muestra `No se pudo consultar el detector.` con `Reintentar`; FLIT 1/2 siguen bien; resumen `estado no disponible`.
8. Corrida `parcial` con detector encendido: aviso azul con el conteo; con el detector apagado, sin aviso (solo la línea).
9. Usuario con `ver_estado` sin configurar: estado y hora en texto, sin switch ni campo, sin quién/cuándo, `Solo un administrador puede cambiarlo.`
10. 375 px: sin scroll horizontal (`scrollWidth <= 375`); rótulo e interruptor del detector en la misma fila; botones del diálogo a ancho completo; tema oscuro revisado en lleno, parcial, error y rango.

## Decisiones y descartes

- **Fila a ancho completo, no tercera columna:** el detector no es una fuente gemela; tres columnas a
  1366 aprietan FLIT 2.
- **Hora con «Guardar hora» explícito, no autoguardado:** el campo `time` emite valores intermedios al
  teclear y el kit no tiene patrón de autoguardado; un secundario que solo aparece con cambio pendiente
  no compite con nada (la sección no tiene primaria) y deja claro cuándo se aplicó.
- **El error de rango sustituye a la ayuda:** dicen lo mismo; mostrar los dos duplicaba la frase.
- **Rango hasta 7:00 p. m.:** arranque hasta +1 h y 3 reintentos horarios deben caer el mismo día.
- **Un solo total de verificados** (SOAT + derechos), como lo guarda hoy la tabla de corridas: el
  desglose no cambia ninguna decisión de quien mira. Si el PO lo quiere, es dato nuevo del backend.
- **Sin hora en la línea de corrida:** la hora configurada ya está en su fila; el día es lo que informa.
- **Parcial = aviso azul informativo, sin «Requiere atención»:** no hay acción del operador; se
  reconsulta sola. Con el detector apagado no hay «próxima corrida», así que el aviso no se muestra.
- **Solo lectura siempre dice quién puede cambiarlo:** con el copy corto («Aún no ha corrido.») el
  vacío de solo lectura se quedaba sin siguiente paso.
- **Sin intentos/motivos en la UI:** jerga del cron; viven en los logs.
- **Descartado:** un botón «Correr ahora» (sería una segunda acción y consultas fuera de ventana), una
  variante `alerta` del switch, un selector de hora propio, iconos o chips nuevos.

## Brief de mockup

Archivo: `docs/ux/mockups/interruptor-detector-runt.html` (autocontenido, CSS del kit embebido, sin JS
de negocio ni red). Capturas `docs/ux/mockups/interruptor-detector-runt-<vista>.png` a 1366×768 y 375×812.

- **Estructura:** el acordeón «Sincronización» abierto con FLIT 1 y FLIT 2 como hoy (contenido resumido,
  encendidas) y el grupo nuevo debajo, a ancho completo.
- **Kit:** `FlitAcordeon`, grupos `rounded-lg border p-4` (`--color-border`, `--color-surface-elevated`),
  `.kit-interruptor`, `FlitField` + `flitInp` (`type="time"`), `kit-esqueleto`, `kit-alerta` con
  `--c: var(--kit-azul)`, `FlitModal`, `flitBtnSecondary`, `flitBtnPrimary`, toast de `ToastFlito`.
  Solo tokens (`--color-*`, `--kit-*`, `--flit-*`), nada de HEX.
- **Vistas (`?vista=`):** `1` admin apagado sin corridas · `2` admin encendido, completa · `3` admin
  encendido, parcial · `4` cargando · `5` error con Reintentar · `6` diálogo de encender · `7` solo
  lectura apagado · `8a` toast éxito (encendido) · `8b` toast error de red (con Reintentar) · `8c` toast
  apagado · `8d` toast 400/409 · `9` hora guardada a 6:00 a. m. con su toast · `9p` hora editada a
  6:00 a. m. sin guardar (`Guardar hora` visible) · `10` hora fuera de rango (8:30 p. m.).
- **Datos ficticios:** `Administrador Demo`, fechas `hoy` / `1 dic.` / `28 nov.`, conteos de arriba.
  Sin placas, cédulas ni nombres reales.
- **No mostrar:** intentos, motivos del RUNT, desglose SOAT/derechos, hora de arranque de la corrida,
  botón «Correr ahora».
