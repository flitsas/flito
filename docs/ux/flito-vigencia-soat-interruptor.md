# UX slim — Grupo «Vigencia SOAT» en Sincronización (Épica #14596, bloque 6)

Mockup: `docs/ux/mockups/vigencia-soat-interruptor.html` (pendiente; ver «Brief de mockup»). Sin el «ok» del humano a la
maqueta no se lanza `frontend-agent`.

Público: **operador interno**. Lo cambia el `admin` (`tramites.sincronizacion.configurar`); lo lee quien tenga
`sync.sync.ver_estado`. No es canal Cliente. Pantalla: **Gestión Trámites → acordeón «Sincronización»**
(`apps/web/src/components/flito/tramites/SincronizacionTramites.tsx`). Patrón que se replica: el grupo «Detector RUNT»
(`DetectorAdquirido.tsx` + `DetectorCorrida.tsx`, spec `docs/ux/flito-detector-runt-estado-corrida.md`, maqueta
aprobada `docs/ux/mockups/detector-runt-estado-corrida.html`). Lo que este documento no dice, se calca de ese grupo.

Decisiones del humano que no se reabren: proceso aparte del detector; interruptor + hora (00:10 por defecto, rango
12:00 a. m.–7:00 p. m.) + última corrida (verificados, sin respuesta); **arranca apagado** en cada ambiente; confirma al
encender, no al apagar; solo el admin lo cambia; **sin reintento manual**; los dos procesos nunca consultan el RUNT a
la vez; descripción nueva del detector.

## Superficie tocada

1. **Grupo nuevo «Vigencia SOAT»**, cuarto grupo de la sección, en una fila a **ancho completo debajo de «Detector RUNT»**
   (`lg:col-span-2`, mismo `GRUPO` y `ESTILO_GRUPO`).
2. **Resumen de la cabecera del acordeón:** cuarta entrada `Vigencia SOAT: Apagada | Encendida`.
3. **Descripción del grupo «Detector RUNT»:** se cambia por el texto que fijó el humano (ver «Copy exacto»).
4. **Ayuda del campo de hora, en los dos grupos RUNT:** una segunda frase condicional cuando las dos horas quedan a
   menos de una hora y el otro proceso está encendido (ver «Los dos procesos no consultan a la vez»).

No cambian: los grupos FLIT 1 y FLIT 2, el resto del grupo «Detector RUNT» (corrida, conteos, avisos, «Reintentar
ahora», diálogos), el subtítulo de la sección.

## Nombre

**«Vigencia SOAT»**, en el título del grupo y en el resumen de la cabecera. Concuerda en femenino (`Encendida` /
`Apagada`), como FLIT 1 y FLIT 2. El nombre largo, **«verificación de vigencia SOAT»**, solo va donde hace falta la
frase completa: el diálogo de encendido, el `aria-label` del interruptor y la ficha de Ayuda.

Descartados: «Verificación de vigencia SOAT» como título (a 375 px el título, el interruptor y el estado no caben en
una fila) y «Vigencia RUNT» (no dice que es de SOAT, y el detector también consulta el RUNT).

## Delta de claridad (qué se ve / qué se calla)

**Qué vino a hacer quien abre esto:** saber si la vigencia de los SOAT con comprobante **se está verificando**, si la
última corrida terminó bien y, si es admin, encenderla o moverle la hora. También tiene que quedar claro que **no es el
detector**: uno marca adquiridos y el otro confirma la vigencia.

**Qué se ve primero:** el título con el interruptor y el estado. Debajo va la descripción, que contrasta con la del
detector. Las dos dicen «una vez al día», y lo que cambia es el universo y el resultado:

| | Detector RUNT | Vigencia SOAT |
|---|---|---|
| Qué revisa | SOAT solicitados y derechos aprobados **sin** comprobante | SOAT **con** comprobante cargado |
| Qué hace | **Marca** los que el RUNT muestra como adquiridos | **Confirma** que siguen vigentes en el RUNT |
| Dónde se ve | Marca «Adquirido · falta comprobante» | Vigencia de la bandeja SOAT, su filtro, el Excel y la Torre |

| Siempre visible (con datos) | Se calla (y dónde vive) |
|---|---|
| Interruptor + `Encendida`/`Apagada` (solo lectura: el estado en texto) | Placas, pólizas o lista de SOAT revisados (PII): la vigencia de cada uno está en la bandeja SOAT |
| Quién la cambió y cuándo (solo admin, como el detector) | Cuántos SOAT cambiaron de vigencia en la corrida (`cambiaron`), motivos técnicos del RUNT, número de intento: logs del cron |
| Titular de la última corrida + dos conteos: `Verificados` (con `de {total}`) y `El RUNT no respondió` | Hora de cierre, duración, ids de corrida |
| Una línea muted con lo que pasa con los que el RUNT no respondió | Aviso ámbar o rojo: este proceso no tiene acción manual y una falla no pide nada urgente (ver Decisiones) |
| Apagada: aviso azul con la consecuencia (la vigencia de la bandeja deja de actualizarse) | Pastilla con spinner y refresco en vivo: este proceso no publica su avance |
| Hora de la corrida (admin: campo; lectura: texto) | «Reintentar ahora» (decisión del humano) |

**Densidad.** El grupo es más corto que el del detector: dos conteos en vez de cuatro y ningún botón salvo «Guardar
hora» cuando hay un cambio pendiente. Los dos conteos usan **la misma rejilla** del detector (`grid-cols-2
sm:grid-cols-4`), así que a 1366 caen bajo las dos primeras columnas del detector y no se estiran a ancho completo. La
sección gana un grupo y una entrada en el resumen, que es el alcance pedido. El acordeón sigue contraído en cada
visita, así que no crece lo que se ve al entrar a Trámites.

**Primaria.** La sección **sigue sin primaria**, igual que hoy: el interruptor es un control de estado. En el grupo
solo puede aparecer `Guardar hora`, que es secundario y existe solo con un cambio pendiente. En el diálogo, `Encender`
es la única primaria.

## Wireframes

### 1366 — admin, acordeón abierto, Vigencia SOAT encendida con corrida completa (lleno de referencia)

```
┌ Sincronización ▾  FLIT 1: Encendida  FLIT 2: Encendida  Detector RUNT: Encendido  Vigencia SOAT: Encendida ─────────┐
│ Cada fuente trae trámites a FLITO en este ambiente. Apagarla detiene la entrada; lo que ya entró no cambia.          │
│ ┌ FLIT 1 ──────────────────────── … ┐  ┌ FLIT 2 ──────────────────────── … ┐                                         │
│ └───────────────────────────────────┘  └───────────────────────────────────┘                                         │
│ ┌ Detector RUNT ─────────────────────────────────────────────────────────────────────────────── [══●] Encendido ┐   │
│ │ Encendido por Administrador Demo hoy a las 9:02 a. m.                                                          │   │
│ │ Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante   │   │
│ │ cargado, y marca los que el RUNT ya muestra como adquiridos.                                                   │   │
│ │ … (corrida, conteos, avisos: sin cambio) …                                                                     │   │
│ │ Hora de la corrida  [ 2:00 a. m. ]                                                                             │   │
│ │ Entre 12:00 a. m. y 7:00 p. m.                                                                                 │   │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘   │
│ ┌ Vigencia SOAT ─────────────────────────────────────────────────────────────────────────────── [══●] Encendida ┐   │
│ │ Encendida por Administrador Demo hoy a las 9:05 a. m.                                       (muted 11 px)      │   │
│ │ Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se actualiza  │   │
│ │ la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.                   (text-sm, 2.ª)     │   │
│ │                                                                                                                │   │
│ │ Última corrida: hoy · completa                                                     (text-sm font-medium)       │   │
│ │ Verificados             El RUNT no respondió                                       ← dt text-xs terciario      │   │
│ │ 2.300 de 2.300          0                                                          ← dd text-sm semibold       │   │
│ │                                                                                                                │   │
│ │ Hora de la corrida                                                                                             │   │
│ │ [ 12:10 a. m. ]   (+ [Guardar hora] solo con cambio pendiente)                                                 │   │
│ │ Entre 12:00 a. m. y 7:00 p. m.                                                                                 │   │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

El detector se dibujó a las 2:00 a. m. para que la frase de coincidencia no salga. Con las dos a las 12:10 a. m., ver (f).

### (a) Apagada, sin corridas: el estado con el que arranca cada ambiente (vacío)

```
│ ┌ Vigencia SOAT ─────────────────────────────────────────────────────────────────────────────── [●══] Apagada ──┐   │
│ │ Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. …                      │   │
│ │ Aún no ha corrido.                                                                                             │   │
│ │ ┌ kit-alerta azul (--c: var(--kit-azul)), role=status, id=vigencia-motivo ──────────────────────────────────┐  │   │
│ │ │ (i) La verificación está apagada: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se     │  │   │
│ │ │     actualiza. Enciéndala con el interruptor para que se verifique cada día.                              │  │   │
│ │ └────────────────────────────────────────────────────────────────────────────────────────────────────────────┘  │   │
│ │ Hora de la corrida  [ 12:10 a. m. ]                                                                            │   │
│ │ Entre 12:00 a. m. y 7:00 p. m.                                                                                 │   │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘   │
```

No hay línea de quién/cuándo porque nadie la ha cambiado (`actualizadoEn = null`). El siguiente paso es el
interruptor, que está en la misma fila del título.

### (b) Encendida, aún no corre

```
│ │ Aún no ha corrido. La primera es a las 12:10 a. m.                                                             │
```

Con corridas de días anteriores: `Última corrida: 2 dic. · completa` + conteos, y debajo, en muted, `La de hoy es a las
12:10 a. m.` solo si esa hora aún no ha llegado (calca `lineaProxima` del detector).

### (c) Encendida, corrida de hoy en curso

```
│ │ Corrida de hoy · en curso                                                                                      │
│ │ Verificados             El RUNT no respondió                                                                   │
│ │ 2.175 de 2.300          125                                                                                    │
│ │ Los SOAT sin respuesta del RUNT se reintentan solos, cada hora.                              (muted 11 px)     │
```

`en curso` cubre dos casos: el proceso está consultando y el proceso espera su reintento horario. Este proceso no
publica cuál de los dos es (ver Decisiones). La línea muted solo sale si `El RUNT no respondió` > 0.

### (d) Encendida, reintentos agotados (`parcial`)

```
│ │ Última corrida: hoy · parcial                                                                                  │
│ │ Verificados             El RUNT no respondió                                                                   │
│ │ 2.275 de 2.300          25                                                                                     │
│ │ Los SOAT sin respuesta del RUNT se revisan de nuevo en la próxima corrida.                   (muted 11 px)     │
```

Si es de otro día, el titular dice `Última corrida: 2 dic. · parcial`, con la misma línea.

### (e) Apagada con la corrida de hoy abierta

```
│ ┌ Vigencia SOAT ──────────────────────────────────────────────────────────────────────────────── [●══] Apagada ┐
│ │ Apagada por Administrador Demo hoy a las 10:05 a. m.                                                           │
│ │ Una vez al día confirma en el RUNT …                                                                           │
│ │ Corrida de hoy · sin terminar                                                                                  │
│ │ Verificados             El RUNT no respondió                                                                   │
│ │ 2.175 de 2.300          125                                                                                    │
│ │ ┌ kit-alerta azul, role=status ──────────────────────────────────────────────────────────────────────────────┐  │
│ │ │ (i) La verificación está apagada: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se     │  │
│ │ │     actualiza. Enciéndala con el interruptor para que se verifique cada día.                              │  │
│ │ └────────────────────────────────────────────────────────────────────────────────────────────────────────────┘  │
```

Apagada nunca se anuncia un reintento: no sale la línea «se reintentan solos» (H5 del detector). El aviso azul es el
único aviso del grupo y sale siempre que está apagada, haya corrido o no.

### (f) Las dos horas coinciden (la cola compartida del RUNT)

Las dos encendidas, a menos de una hora entre sí. Por ejemplo, las dos a las 12:10 a. m., que es la hora de fábrica:

```
│ │ Hora de la corrida                                                                                             │
│ │ [ 12:10 a. m. ]                                                                                                │
│ │ Entre 12:00 a. m. y 7:00 p. m. A esta hora también corre el detector RUNT: nunca consultan el RUNT a la vez,   │
│ │ así que una espera a que la otra termine.                                                                      │
```

El grupo del detector lleva la frase espejo (`… también corre la verificación de vigencia SOAT: …`).

### (g) Solo lectura (`sync.sync.ver_estado` sin `configurar`, o tras un 403)

```
│ ┌ Vigencia SOAT ─────────────────────────────────────────────────────────────────────────────────────── Apagada ┐
│ │ Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. …                     │
│ │ Aún no ha corrido.                                                                                             │
│ │ ┌ kit-alerta azul ───────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ │ (i) La verificación está apagada en este ambiente: la vigencia que muestran la bandeja SOAT, el Excel y la│ │
│ │ │     Torre no se actualiza. Pídale a un administrador que la encienda.                                     │ │
│ │ └────────────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│ │ Hora de la corrida: 12:10 a. m.                                                                                │
│ │ Solo un administrador puede cambiarla.                                                       (muted 11 px)     │
│ └────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Sin interruptor: el estado va en texto (`sr-only` «Vigencia SOAT: » delante). Sin la línea de quién/cuándo, como el
detector. Mismos titulares y conteos que el admin.

### (h) Cargando y error de lectura (regla 9)

```
Cargando (aria-busy en el grupo):
│ Vigencia SOAT ─────────────────────────────────────────────────────────── [▒▒▒▒▒▒] (esqueleto del switch, solo admin) │
│ Una vez al día confirma en el RUNT …                                   (la descripción sí se pinta: es fija)          │
│ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒                            (titular: kit-esqueleto h-3 w-64)                              │
│ ▒▒▒▒▒▒   ▒▒▒▒▒▒                                       (2 × kit-esqueleto h-8, en la rejilla grid-cols-2 sm:grid-cols-4)│
│ ▒▒▒▒▒▒▒▒▒▒▒▒                                          (hora: h-10 w-44, solo admin)                                  │

Error de lectura:
│ Vigencia SOAT                                                                                                        │
│ Una vez al día confirma en el RUNT …                                                                                 │
│ No se pudo consultar la vigencia SOAT. [Reintentar]              (role=alert, --kit-rojo-texto)                      │
```

El error es solo de este grupo: FLIT 1, FLIT 2 y el detector siguen pintando (GET propio, como el detector).

### 375 — admin, encendida, corrida en curso

```
┌ Vigencia SOAT ──────── [══●] Encendida ┐
│ Encendida por Administrador Demo hoy a │
│ las 9:05 a. m.                          │
│ Una vez al día confirma en el RUNT que  │
│ los SOAT con comprobante cargado siguen │
│ vigentes. Con eso se actualiza la       │
│ vigencia que muestran la bandeja SOAT,  │
│ su filtro, el Excel y la Torre.         │
│                                         │
│ Corrida de hoy · en curso               │
│ Verificados        El RUNT no respondió │
│ 2.175 de 2.300     125                  │
│ Los SOAT sin respuesta del RUNT se      │
│ reintentan solos, cada hora.            │
│                                         │
│ Hora de la corrida                      │
│ [ 12:10 a. m.                         ] │  ← w-full
│ [            Guardar hora             ] │  ← w-full, solo con cambio pendiente
│ Entre 12:00 a. m. y 7:00 p. m.          │
└─────────────────────────────────────────┘
```

375, diálogo de encendido:

```
┌ ¿Encender la verificación de     ✕ ┐
│ vigencia SOAT?                      │
│ Cada día a las 12:10 a. m.          │
│ consultará el RUNT por los SOAT con │
│ comprobante cargado para confirmar  │
│ su vigencia. Son consultas reales   │
│ desde este ambiente.                │
│ [            Cancelar             ] │
│ [            Encender             ] │
└─────────────────────────────────────┘
```

### Resumen de la cabecera (acordeón cerrado)

```
Sincronización ▸   FLIT 1: Encendida   FLIT 2: Encendida   Detector RUNT: Encendido   Vigencia SOAT: Apagada
```

- Valores: `Encendida` / `Apagada`. Mientras carga: `Cargando…`; si el GET falla: `estado no disponible` (los dos del
  `ResumenFuente` existente).
- **Nunca** lleva `Requiere atención` (ver Decisiones) ni `· corrida en ejecución` (el proceso no publica que está
  ejecutando).
- La fila del resumen ya es `flex-wrap`: a 375 la cuarta entrada baja a otra línea.

## Diálogo de encendido (calca «¿Encender el detector RUNT?»)

```
┌ ¿Encender la verificación de vigencia SOAT? ───────────────── ✕ ┐
│ Cada día a las 12:10 a. m. consultará el RUNT por los SOAT con   │
│ comprobante cargado para confirmar su vigencia. Son consultas    │
│ reales desde este ambiente.                                      │
│                                                                  │
│                                    [ Cancelar ] [ Encender ]     │
└──────────────────────────────────────────────────────────────────┘
```

- Componente: `FlitModal`. El foco inicial va a `Cancelar`; `Esc` y ✕ cancelan, y el foco vuelve al interruptor
  (`restoreFocusRef`).
- La hora del cuerpo es la **guardada**, no la que esté en edición en el campo.
- Apagar no pide confirmación: el PUT va directo y el resultado se ve en el toast.

## Copy exacto

**Tratamiento:** usted en lo que se dirige a la persona (`Enciéndala`, `Pídale`). El resto es impersonal, como el grupo
del detector. Ninguna frase del grupo tutea.

**Formato:**
- Horas con `hora12()` / `aLas()` existentes.
- Números con separador `es-CO`.
- `SOAT` no cambia en plural.

| Elemento | Copy |
|---|---|
| Título del grupo | `Vigencia SOAT` |
| Estado (junto al interruptor / en texto) | `Encendida` · `Apagada` · `Guardando…` (mientras va el PUT) |
| `aria-label` del interruptor | `Verificación de vigencia SOAT` |
| Quién/cuándo (solo admin) | `Encendida por {nombre} hoy a las 9:05 a. m.` / `Apagada por {nombre} el 2 dic. a las 10:05 a. m.` |
| Descripción | `Una vez al día confirma en el RUNT que los SOAT con comprobante cargado siguen vigentes. Con eso se actualiza la vigencia que muestran la bandeja SOAT, su filtro, el Excel y la Torre.` |
| **Descripción del detector (cambia)** | `Una vez al día revisa en el RUNT los SOAT solicitados y los derechos aprobados que aún no tienen comprobante cargado, y marca los que el RUNT ya muestra como adquiridos.` |
| Titular — sin corridas, apagada | `Aún no ha corrido.` |
| Titular — sin corridas, encendida | `Aún no ha corrido. La primera es a las {hora}.` |
| Línea muted — encendida, última de otro día, la hora de hoy aún no llega | `La de hoy es a las {hora}.` |
| Titular — completa | `Última corrida: {hoy \| 2 dic.} · completa` |
| Titular — en curso, encendida | `Corrida de hoy · en curso` |
| Titular — en curso, apagada | `Corrida de hoy · sin terminar` |
| Titular — parcial | `Última corrida: {hoy \| 2 dic.} · parcial` |
| Titular — `en_curso` de un día anterior (el proceso murió y el día cambió) | `Última corrida: 2 dic. · parcial` (se lee como parcial: ya no habrá más intentos ese día) |
| Conteos — rótulos (`dt`) | `Verificados` · `El RUNT no respondió` |
| Conteos — valor de Verificados con total | `{verificados} de {total}` (p. ej. `2.275 de 2.300`); sin total: solo `{verificados}` |
| Conteos — sin dato | `—` (con `sr-only` `sin dato`) |
| Línea muted — en curso, encendida, sin respuesta > 0 | `Los SOAT sin respuesta del RUNT se reintentan solos, cada hora.` (1: `El SOAT sin respuesta del RUNT se reintenta solo, cada hora.`) |
| Línea muted — parcial, sin respuesta > 0 | `Los SOAT sin respuesta del RUNT se revisan de nuevo en la próxima corrida.` (1: `El SOAT sin respuesta del RUNT se revisa de nuevo en la próxima corrida.`) |
| Aviso azul — apagada, admin | `La verificación está apagada: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Enciéndala con el interruptor para que se verifique cada día.` |
| Aviso azul — apagada, solo lectura | `La verificación está apagada en este ambiente: la vigencia que muestran la bandeja SOAT, el Excel y la Torre no se actualiza. Pídale a un administrador que la encienda.` |
| Campo — rótulo | `Hora de la corrida` |
| Campo — ayuda | `Entre 12:00 a. m. y 7:00 p. m.` |
| Campo — error de rango (en línea, `aria-invalid`) | `La hora debe estar entre 12:00 a. m. y 7:00 p. m.` |
| Campo — frase de coincidencia (grupo Vigencia) | `A esta hora también corre el detector RUNT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.` |
| Campo — frase de coincidencia (grupo Detector) | `A esta hora también corre la verificación de vigencia SOAT: nunca consultan el RUNT a la vez, así que una espera a que la otra termine.` |
| Botón del campo | `Guardar hora` |
| Hora en solo lectura | `Hora de la corrida: {hora}` |
| Pie de solo lectura | `Solo un administrador puede cambiarla.` |
| Error de lectura | `No se pudo consultar la vigencia SOAT.` + `Reintentar` (`aria-label="Reintentar la consulta de la vigencia SOAT"`) |
| Resumen de cabecera | `Vigencia SOAT: Encendida` · `Vigencia SOAT: Apagada` · `Vigencia SOAT: Cargando…` · `Vigencia SOAT: estado no disponible` |
| Diálogo — título | `¿Encender la verificación de vigencia SOAT?` |
| Diálogo — cuerpo | `Cada día a las {hora} consultará el RUNT por los SOAT con comprobante cargado para confirmar su vigencia. Son consultas reales desde este ambiente.` |
| Diálogo — botones | `Cancelar` (secundario, foco inicial) · `Encender` (`flitBtnPrimary`) |
| Toast — encendida | `Vigencia SOAT encendida. Corre cada día a las {hora}.` |
| Toast — apagada | `Vigencia SOAT apagada.` |
| Toast — hora guardada | `Hora de la vigencia SOAT: {hora}. Aplica desde la próxima corrida.` |
| Toast — 403 (el grupo pasa a solo lectura) | `Solo un administrador puede cambiar la vigencia SOAT.` |
| Toast — 400/409 (sin ser el rango de la hora) | `La página quedó desactualizada; al recargar se ve el estado actual.` |
| Toast — red / 5xx (con la acción Reintentar del toast) | `No se pudo guardar el cambio.` |

Al calcar `hora12()` hay que fijarse en un detalle del código actual: la hora ya termina en «m.», así que el
implementador **no añade otro punto** (`…a las 12:10 a. m.` y no `…a. m..`). En la tabla el punto final se escribió
por legibilidad; manda la regla del código.

**Nota sobre el 409 `runt_ocupado` del detector** (D5 del diseño b6, fuera de este grupo): el texto propuesto allí,
«Ahora mismo hay otra consulta al RUNT en curso (la verificación diaria de vigencia de los SOAT). Inténtalo en unos
minutos.», **tutea** y usa un nombre distinto. Se sugiere alinearlo así:

> Ahora mismo está corriendo la verificación de vigencia SOAT, que también consulta el RUNT. Puede intentarlo en unos minutos.

## Estados (4)

| Estado | Qué se ve | Siguiente paso |
|---|---|---|
| **Cargando** | Esqueleto del titular, 2 esqueletos de conteo en la misma rejilla, esqueleto del switch y del campo de hora (solo admin). La descripción sí se pinta. En el resumen: `Cargando…`. `aria-busy` en el grupo | — |
| **Error** | `No se pudo consultar la vigencia SOAT.` + `Reintentar`, solo en este grupo. En el resumen: `estado no disponible` | `Reintentar` |
| **Vacío** (sin corridas) | (a) apagada, que es el estado de arranque de cada ambiente; (b) encendida | Apagada: el interruptor y el aviso azul que dice qué se pierde. Encendida: a qué hora es la primera. Solo lectura: pedirle a un administrador |
| **Lleno** | Referencia, (c), (d), (e), (f) | En curso: esperar, porque se reintenta sola. Parcial: la próxima corrida. Apagada: encender |

**Transitorios** (calcan el detector):
- **Interruptor:** el estado pasa a `Guardando…` y el switch queda `aria-disabled` sin perder el foco. No es optimista:
  el valor cambia cuando responde el PUT.
- **`Guardar hora`:** queda `disabled` + `aria-busy` con el mismo texto mientras responde.

**Refresco:** este grupo **no** se refresca en vivo, no hay intervalo. Se lee al abrir la sección y después de cada PUT.

## Los dos procesos no consultan el RUNT a la vez: si se comunica y dónde

**Sí se comunica, en un solo lugar:** la frase de coincidencia bajo el campo de hora (vista f), en el grupo cuya hora
choca con la del otro.

**Cuándo sale la frase.** Solo si se cumplen las dos condiciones:
- el **otro** proceso está encendido;
- las dos horas guardadas están a **menos de 60 minutos** entre sí.

Con la hora de fábrica de los dos (12:10 a. m.) y ambos encendidos, sale en los dos grupos.

**Qué es el dato.** Lo calcula la web con las dos lecturas que ya tiene: hora y estado de cada GET. Si uno de los dos
GET falló, la frase no sale. Va en solo lectura también, porque explica por qué la corrida puede empezar más tarde que
su hora. Y se suma a la ayuda del campo: no es un aviso nuevo.

**Por qué ahí:**
- Es justo donde se toma la decisión que provoca la espera, y donde se resuelve: mover una de las dos horas.
- En el resto del panel no hay nada que decir. El servidor no publica «esperando turno», porque `withLock` no escribe
  nada mientras espera.
- Un aviso permanente diría algo que casi siempre es irrelevante.

**El caso del reintento manual del detector** con la vigencia corriendo ya lo cubre el toast del 409 `runt_ocupado`
(nota de copy arriba).

## Responsive + feedback del delta

- **<`lg`:** la sección ya es una columna y el grupo es `GRUPO` sin `lg:col-span-2` efectivo.
  - La fila del título queda `Vigencia SOAT` a la izquierda y el switch + estado a la derecha (`shrink-0`, `whitespace-nowrap`). Cabe a 375.
  - Los conteos van en `grid-cols-2`, los dos en una fila.
  - El input de hora es `w-full` y `Guardar hora` es `w-full justify-center` debajo; desde `sm` van en fila (`sm:w-44` / `sm:w-auto`).
  - El aviso azul es `kit-alerta flex-col` con `break-words`, y todo el texto lleva `break-words`, sin `min-w`.
  - En el diálogo, los botones van `w-full sm:w-auto`, `Cancelar` arriba.
  - La cuarta entrada del resumen envuelve.
  - Sin scroll horizontal a 375.
- **Hover/foco:**
  - El interruptor usa el `FlitSwitch` del kit, que ya trae hover y foco.
  - `Guardar hora` y `Cancelar` llevan el hover y foco de `flitBtnSecondary`; `Encender`, el de `flitBtnPrimary`.
  - `Reintentar` usa el de su componente.
  - La cabecera del acordeón tiene el hover y foco existente de `FlitAcordeon`.
  - Conteos, titular y aviso no son interactivos, así que no llevan hover.
  - Para todo lo demás, el foco global `:focus-visible` del kit.
- **Toast vs aviso:**
  - Va en **toast** cerrable (`id="vigencia-soat"`; éxito unos 4 s; error hasta cerrarlo o al menos 6 s) el resultado
    de encender, apagar o guardar la hora.
  - Va en **aviso de página** (`kit-alerta` azul) o en línea muted lo que sigue siendo cierto al mirar: apagada, en curso, parcial o coincidencia de horas.
  - El error de rango de la hora va en línea, bajo el campo.
  - Nunca se muestra `e.message`, el status ni el código.

## Accesibilidad

- **Encabezado:** `h3` «Vigencia SOAT», igual que el detector (`h2` es el acordeón).
- **Interruptor:** `FlitSwitch` con `role="switch"` y `aria-label="Verificación de vigencia SOAT"`.
  - `aria-describedby` apunta al id del texto de estado y, si está apagada, también al id del aviso azul (`vigencia-motivo`), como `idMotivo` de FLIT 1.
  - El texto de estado lleva `aria-live="polite"` solo en modo admin, para que se anuncie `Guardando…` → `Encendida`.
- **Ids propios:** ninguno choca con los del detector (`vigencia-estado-texto`, `vigencia-hora`, `vigencia-hora-ayuda`,
  `vigencia-motivo`). Los dos grupos viven en la misma página.
- **Campo de hora:**
  - `<label>` por `FlitField` + `inputId`.
  - `aria-describedby` apunta a la ayuda, que incluye la frase de coincidencia cuando sale.
  - `aria-invalid` con el error de rango.
- **Conteos:** en `<dl>` (`dt`/`dd`), sin `aria-live`, con `tabular-nums`. `—` lleva `sr-only` «sin dato».
- **Aviso azul:** `role="status"`, icono `aria-hidden` y texto completo. El significado no depende del color.
- **Error de lectura:** `role="alert"` con `--kit-rojo-texto`. `Reintentar` tiene `aria-label` propio.
- **Diálogo:** `FlitModal` con trampa de foco. El foco inicial va a `Cancelar` y vuelve al switch al cerrar.
- **Solo lectura:** el estado en texto con prefijo `sr-only` «Vigencia SOAT: ».
- **Contraste:** el texto del aviso va en tinta (`--color-text-primary`/`secondary`), no en el azul del tono. Las
  líneas muted usan `--color-text-tertiary` en los dos temas, como el detector. Revisar claro y oscuro.

## Permiso/slug

- **Sin `PageSlug` nuevo.**
- **Ver el grupo y su entrada en el resumen:** `tramites.sincronizacion.configurar` **o** `sync.sync.ver_estado`.
  Es la misma regla del detector.
- **Encender, apagar y cambiar la hora:** `tramites.sincronizacion.configurar` (solo `admin`), con `audit()`, quién y
  cuándo.
- **Rol `operaciones`:** no existe y no se usa.

**Datos: requerimiento para architecture/backend.** Este punto **cambia el diseño b6**: allí D2.3 enciende la vigencia
por `SOAT_VIGENCIA_CRON_ENABLED` con 00:10 fija, y el humano pidió interruptor y hora en el panel. Los nombres los
decide architecture; se sugiere calcar el detector:

```
GET  /api/flito/sync/vigencia-soat              // configurar | sync.sync.ver_estado
  → { encendido: boolean,                       // false al crear la fila en cada ambiente
      hora: 'HH:MM',                            // '00:10' por defecto; rango HORA_DETECTOR_ADQUIRIDO
      actualizadoEn: ISO | null, actualizadoPor: string | null,   // nombre visible, como el detector
      ultimaCorrida: null | {
        dia: 'YYYY-MM-DD',
        estado: 'en_curso' | 'completa' | 'parcial',
        total: number | null,                   // universo del día (columna `total`)
        verificados: number | null,
        sinRespuesta: number | null             // `fallidos` consolidado del día
      } }
PUT  /api/flito/sync/vigencia-soat/interruptor  { encendido }  // configurar; audit()
PUT  /api/flito/sync/vigencia-soat/hora         { hora }       // configurar; audit(); 400 fuera de rango
```

Notas del contrato:
- Sin PII: solo conteos.
- Sin `ejecutando`, sin `proximoIntentoEn` y sin reintento: la UI no los necesita.
- Una corrida `en_curso` de un día anterior se lee como parcial.
- Lo que la API puede normalizar, mejor.

## Notas para QA (≤10)

1. Ambiente recién desplegado: el grupo está `Apagada`, dice `Aún no ha corrido.`, muestra el aviso azul con
   `Enciéndala con el interruptor…` y no tiene línea de quién/cuándo. El resumen cerrado dice `Vigencia SOAT: Apagada`.
2. Encender: sale el diálogo con la hora guardada y el foco en `Cancelar`; `Esc` no envía nada. Con `Encender` el
   estado pasa a `Guardando…` → `Encendida`, sale el toast `Vigencia SOAT encendida. Corre cada día a las 12:10 a. m.`
   y desaparece el aviso azul.
3. Apagar: **no** hay diálogo. Sale el toast `Vigencia SOAT apagada.` y vuelve el aviso azul.
4. Hora: `7:30 p. m.` muestra el error en línea sin PUT. Una hora válida muestra `Guardar hora` y, al guardar, el toast
   `…Aplica desde la próxima corrida.` Sin cambio pendiente no aparece el botón.
5. Coincidencia: con el detector y la vigencia encendidos y a menos de 60 min entre sí, la frase sale bajo la hora de
   **los dos** grupos. Con uno apagado, a 2 h, o con un GET fallido, no sale.
6. En curso con `sinRespuesta = 1`: la línea va en singular. Con la vigencia apagada y el día abierto, el titular dice
   `sin terminar` y **no** sale la línea `se reintentan solos`.
7. Solo lectura: no hay switch, ni campo, ni quién/cuándo. Sí salen `Hora de la corrida: 12:10 a. m.`, `Solo un
   administrador puede cambiarla.` y el aviso azul con `Pídale a un administrador…`. Un 403 en el PUT pasa el grupo a
   solo lectura con su toast.
8. Error del GET de la vigencia: solo este grupo muestra `No se pudo consultar la vigencia SOAT.` + `Reintentar`, y el
   resumen dice `estado no disponible`. FLIT 1, FLIT 2 y el detector siguen pintando.
9. La descripción del detector es la nueva y las dos descripciones se leen distintas: una dice **sin** comprobante y
   **marca adquiridos**, la otra **con** comprobante y **confirma vigencia**. En ninguna parte del grupo aparece
   «Reintentar ahora» ni una placa.
10. 375 px: título, switch y estado en una fila; conteos 2×1; hora y `Guardar hora` a ancho completo; diálogo con los
    botones apilados; sin scroll horizontal. Revisar el tema oscuro en (a), referencia y diálogo.

## Decisiones y descartes

- **Fila propia a ancho completo, debajo del detector.** Se descartó ponerlo junto al detector en dos columnas: el
  detector ya está aprobado a ancho completo, y a media columna sus cuatro conteos se partirían.
- **Mismo orden que el detector: estado arriba, configuración abajo.** Así los dos grupos RUNT se leen igual.
- **Un solo aviso posible, el azul de apagada.** Es el patrón de FLIT 1 («está apagada: … no se actualiza»), no el del
  detector apagado, y la razón es que este proceso **arranca apagado** en cada ambiente: sin el aviso, nadie se
  enteraría de que la vigencia de la bandeja está congelada. Sin respuesta y parcial van en una línea muted, sin aviso
  ámbar: no hay acción posible (no hay reintento manual) y el proceso se reintenta solo. Un aviso ámbar sin acción
  competiría con el del detector, que sí la tiene.
- **Sin `Requiere atención` en el resumen.** Este proceso no tiene «fallo interno» publicado y, si se cae, el siguiente
  latido lo retoma. Apagada es una decisión del admin, no una alarma; la dice el resumen (`Apagada`) y el aviso azul.
- **Sin pastilla ni refresco en vivo.** El proceso no publica `ejecutando` ni avance. Un spinner sin esa señal
  prometería un movimiento que la pantalla no ve. `en curso` dice la verdad que se conoce.
- **Dos conteos, no tres.** `cambiaron` (cuántos cambiaron de vigencia) es de trastienda: la vigencia de cada SOAT ya se
  ve en la bandeja.
- **La coincidencia de horas va en la ayuda del campo, no en un aviso.** Es donde se decide la hora y donde se resuelve.
- **Descartado:**
  - un subtítulo «Consultas al RUNT» que agrupe los dos grupos: es un nivel más de jerarquía para dos tarjetas que ya
    se explican con su descripción;
  - una barra de progreso;
  - la lista o el conteo por placa (PII);
  - el número de intento, la hora de cierre y la duración;
  - un botón «Correr ahora».

## Preguntas abiertas (no bloquean el mockup; sí el contrato)

1. **¿Desaparece `SOAT_VIGENCIA_CRON_ENABLED`?** Con interruptor en BD (`false` al crear la fila), «arranca apagado en
   cada ambiente» ya se cumple sin la variable. Si architecture la mantiene como maestro del servidor, el grupo
   necesita el estado `Apagada en el servidor` de FLIT 2, que esta spec **no** diseña. Recomendación: retirar la
   variable.
2. **Subtítulo de la sección** («Cada fuente trae trámites a FLITO… Apagarla detiene la entrada»). Ya no describe bien
   a los dos grupos RUNT, que no traen trámites. Queda fuera del pedido y no se toca. Si el PO quiere ajustarlo, va en
   otra HU.

## Brief de mockup

**Archivo:** `docs/ux/mockups/vigencia-soat-interruptor.html`. Autocontenido, con el CSS del kit embebido (el mismo
de `detector-runt-estado-corrida.html`), sin JS de negocio ni red.

**Capturas:** `docs/ux/mockups/vigencia-soat-interruptor-<vista>.png` a 1366×768 y 375×812, en claro y en oscuro
(`&tema=oscuro`).

- **Estructura:** acordeón «Sincronización» abierto.
  - FLIT 1 y FLIT 2 resumidos.
  - «Detector RUNT» completo, con la **descripción nueva** y en estado completa.
  - Debajo, «Vigencia SOAT» a ancho completo.
- **Kit:**
  - `FlitAcordeon` + `ResumenFuente` (4 entradas);
  - grupo `flex min-w-0 flex-col gap-3 rounded-lg border p-4 lg:col-span-2` (`--color-border`, `--color-surface-elevated`);
  - `FlitSwitch` (`.kit-interruptor`);
  - `<dl class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">`;
  - `kit-alerta` azul (`--c: var(--kit-azul)`) con icono `alerta`;
  - `FlitField` + `flitInp`, `flitBtnSecondary`, `flitBtnPrimary`;
  - `FlitModal`, `kit-esqueleto`, toast de `ToastFlito`, `Reintentar`.
  - Solo tokens `--color-*`, `--kit-*` y `--flit-*`; ningún HEX.
- **Vistas (`?vista=`):**

  | Vista | Contenido |
  |---|---|
  | `a` | Apagada, sin corridas (arranque) |
  | `b` | Encendida, aún no corre |
  | `ref` | Encendida, completa 2.300 de 2.300 / 0; detector a las 2:00 a. m. |
  | `c` | En curso: 2.175 de 2.300 / 125 |
  | `c1` | En curso con 1 sin respuesta (singular) |
  | `d` | Parcial: 2.275 de 2.300 / 25 |
  | `e` | Apagada con el día abierto |
  | `f` | Coincidencia de horas (los dos a las 12:10 a. m.); se ve la frase en los dos grupos |
  | `g` | Solo lectura apagada |
  | `h1` | Cargando |
  | `h2` | Error de lectura |
  | `k` | Diálogo de encendido |
  | `t1` | Toast encendida |
  | `t2` | Toast error 5xx |
  | `r` | Resumen de cabecera cerrado con `Vigencia SOAT: Apagada` |

  En móvil (375) se capturan `c`, `f`, `g` y `k`.
- **Datos ficticios:** `Administrador Demo`, los conteos de los wireframes y las fechas `hoy` y `2 dic.`. Sin placas,
  pólizas, cédulas, nombres ni teléfonos reales.
- **No mostrar:**
  - «Reintentar ahora» en el grupo de vigencia;
  - una pastilla con spinner;
  - un aviso ámbar o rojo en la vigencia;
  - `Requiere atención` en su entrada del resumen;
  - el conteo `cambiaron`;
  - placas;
  - el número de intento;
  - la hora de cierre.
