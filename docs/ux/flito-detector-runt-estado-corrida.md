# UX slim — Estado de la corrida del detector RUNT (Épica #14596, bloque 5)

Mockup: `docs/ux/mockups/detector-runt-estado-corrida.html` (pendiente; ver «Brief de mockup»). Sin «ok»
humano al mockup no se lanza `frontend-agent`.

Público: **operador interno** (administrador que gobierna el detector; roles con `sync.sync.ver_estado`
en solo lectura). No es canal Cliente. Pantalla: **Gestión Trámites → acordeón «Sincronización» → grupo
«Detector RUNT»** (`apps/web/src/components/flito/tramites/DetectorAdquirido.tsx`, montado en
`SincronizacionTramites.tsx`). Spec que se extiende: `docs/ux/interruptor-detector-runt-slim.md`
(bloque 3). Todo lo que este documento no toca sigue como dice esa spec.

Origen: hallazgos H2–H5 de la sesión de evidencias en DEV y las cuatro decisiones cerradas del humano
(spinner + refresco en vivo; conteos por resultado sin placas; «Reintentar ahora» solo admin; origen
del fallo ámbar vs rojo). No se reabren.

## Superficie tocada

1. **Bloque «Corrida»** del grupo (hoy una línea de texto plano, `data-testid="detector-corrida"`):
   pasa a **titular + conteos por resultado + aviso** según el estado. Es el núcleo del cambio.
2. **Orden dentro del grupo:** el bloque «Corrida» sube **encima** de «Hora de la corrida».
3. **Aviso de página** (`kit-alerta`) con tres tonos según el origen: azul (apagado con día abierto),
   ámbar (el RUNT no respondió), rojo (error interno). Sustituye al aviso azul «parcial» de hoy.
4. **Botón «Reintentar ahora»** dentro del aviso ámbar (solo admin) + **diálogo de confirmación**.
5. **Resumen de la cabecera del acordeón:** la entrada «Detector RUNT» gana `· corrida en ejecución`
   mientras corre y la marca existente «Requiere atención» con fallo interno.
6. **Refresco automático** del grupo mientras hay una corrida en ejecución.

No cambian: rótulo, interruptor y su diálogo de encender, línea quién/cuándo, descripción, campo de
hora y su validación, grupos FLIT 1 / FLIT 2, subtítulo de la sección.

## Delta de claridad (qué se ve / qué se calla)

**Qué vino a hacer quien abre esto:** saber, en un vistazo, si el detector **está trabajando ahora**,
**cómo le fue** a la corrida de hoy y, si algo quedó sin revisar, **por qué** (el RUNT no contestó o
falló FLITO) y **qué sigue**. El admin, además, puede forzar un reintento de los pendientes.

**Qué se ve primero (acordeón abierto):** el estado del interruptor (sin cambio) y, justo debajo de la
descripción, el **titular de la corrida** —con spinner si está en ejecución— y sus cuatro conteos. El
aviso, si lo hay, va pegado a los conteos. La hora configurada baja al final: se ajusta una vez y se
consulta poco, mientras el estado de la corrida es lo que se viene a mirar cada día.

| Siempre visible (con datos) | Se calla (y dónde vive) |
|---|---|
| Titular: de qué día es la corrida y en qué quedó (o pastilla con spinner si está en ejecución) | Placas, lista de vehículos o de conceptos marcados (decisión PII): los marcados se ven en sus pantallas con «Adquirido · falta comprobante» |
| Cuatro conteos: Procesados · Marcados como adquiridos · Sin registro en el RUNT · El RUNT no respondió | Número de intento («2 de 3»), motivos técnicos del RUNT (timeout, circuito), ids de corrida: logs del cron |
| Mientras corre: desde qué hora y que el avance se actualiza solo | Hora de cierre de cada corrida y duración |
| Aviso con el **origen** cuando algo quedó sin revisar o falló, y el siguiente paso | El error crudo del API o del cron (nunca) |
| Admin: «Reintentar ahora» dentro del aviso ámbar, solo cuando aplica | Desglose SOAT vs derechos (un solo total, decisión vigente del bloque 3) |
| Apagado con el día abierto: que **no** habrá más intentos hoy | «Nuevo intento a las …» con el detector apagado (H5: no va a ocurrir) |

**Densidad.** El bloque pasa de una línea a titular + una fila de cuatro conteos (+ aviso si aplica).
El aumento es la decisión 2 del humano y es justo lo que se vino a ver; se compensa bajando la hora al
final y eliminando la frase larga «· N revisados · N pendientes; nuevo intento…» que mezclaba tres
ideas (H4). Los conteos se muestran **siempre los cuatro**, también en cero, para que la estructura no
salte cuando el panel se refresca. Resto del panel: **sin cambio**.

**Primaria.** El panel **sigue sin primaria** (decisión vigente de «Sincronización»: el interruptor es
control de estado, no acción). En cada estado hay **como mucho una acción**: en (f) y (g) es
«Reintentar ahora» (secundario, dentro del aviso ámbar); en (j) es «Reintentar» la lectura; en el
diálogo, «Reintentar ahora» es la única primaria. «Guardar hora» sigue apareciendo solo con un cambio
pendiente y no convive con otra acción en el mismo bloque.

## Términos y reglas de lectura del estado

Para no repetir H4, la UI distingue tres cosas que hoy viajan mezcladas en `estado: 'en_curso'`:

| Término en UI | Significa | Señal de datos (ver «Datos») |
|---|---|---|
| **en ejecución** | Hay un proceso consultando el RUNT **ahora mismo** | `ejecutando = true` |
| **esperando nuevo intento** | El día quedó abierto con vehículos sin respuesta y hay un reintento automático programado | `ejecutando = false`, `proximoIntentoEn ≠ null` |
| **cerrada** (completa / parcial / no terminó) | No habrá más intentos automáticos ese día | `estado` + `falloInterno` |

**Precedencia de avisos** (solo uno a la vez): rojo (fallo interno) > ámbar (el RUNT no respondió) >
azul (apagado con día abierto). Con la corrida **en ejecución** no se pinta ningún aviso: manda la
pastilla con spinner (el aviso que corresponda aparece al terminar).

**Conteos = consolidado del día**, cada vehículo una vez con su **último** resultado. Así, durante un
reintento «El RUNT no respondió» baja y los otros suben; «Procesados» = suma de los otros tres.
Durante la primera corrida del día, si el servidor conoce el universo, «Procesados» se lee
`420 de 1.325`; si no, solo `420`. Valor nulo (corridas viejas sin desglose) → `—`.

## Wireframes — 1366, admin (editable), acordeón abierto

Cabecera del grupo y descripción iguales en todos; se dibujan completas solo en (e).

### (e) Encendido · cerrada completa (lleno de referencia)

```
┌ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐
│ Encendido por Administrador Demo hoy a las 9:02 a. m.                       (muted 11 px)  │
│ Consulta al RUNT para verificar los SOAT y derechos que ya aparecen en el RUNT y cuyo       │
│ comprobante no ha sido cargado.                                                             │
│                                                                                             │
│ Última corrida: hoy · completa                                     (text-sm font-medium)    │
│ Procesados          Marcados como adquiridos   Sin registro en el RUNT    El RUNT no respondió  │  ← dt text-xs terciario
│ 1.325               37                         1.288                  0                     │  ← dd text-sm semibold, tabular-nums
│                                                                                             │
│ Hora de la corrida                                                                          │
│ [ 12:10 a. m. ]   (+ [Guardar hora] solo con cambio pendiente)                              │
│ Entre 12:00 a. m. y 7:00 p. m.                                                              │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### (a) Apagado · sin corridas

```
│ Detector RUNT ─────────────────────────────────────────────────────────── [●══] Apagado    │
│ Consulta al RUNT para verificar …                                                           │
│ Aún no ha corrido.                                                                          │  ← sin conteos
│ Hora de la corrida  [ 12:10 a. m. ]  Entre 12:00 a. m. y 7:00 p. m.                         │
```

Siguiente paso: el interruptor, a la vista en la misma fila del rótulo (sin cambio respecto al bloque 3).

### (b) Apagado · corrida de hoy abierta (H5)

```
│ Detector RUNT ─────────────────────────────────────────────────────────── [●══] Apagado    │
│ Apagado por Administrador Demo hoy a las 10:05 a. m.                                        │
│ Consulta al RUNT para verificar …                                                           │
│ Corrida de hoy · sin terminar                                                               │
│ Procesados   Marcados como adquiridos   Sin registro en el RUNT   El RUNT no respondió          │
│ 1.325        37                         1.163                 125                           │
│ ┌ kit-alerta azul (--kit-azul), role=status ──────────────────────────────────────────────┐ │
│ │ El detector está apagado: hoy no habrá más intentos.                                    │ │
│ │ Los 125 vehículos sin respuesta del RUNT se revisan en la próxima corrida después de    │ │
│ │ encenderlo.                                                                              │ │
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
│ Hora de la corrida  [ 12:10 a. m. ] …                                                       │
```

**Qué NO se dice:** ninguna hora de «nuevo intento» (aunque `proximoIntentoEn` venga con valor), ni
«Reintentar ahora» (apagado = sin consultas al RUNT). Si el día abierto **no** tiene vehículos sin
respuesta, no hay aviso: solo el titular y los conteos.

Variante **apagado durante una ejecución** (el servidor sigue diciendo `ejecutando = true`): se pinta
como (d) y bajo los conteos la línea muted cambia a `El detector está apagado: al terminar esta
corrida no habrá más intentos hoy.` (sujeto a la pregunta abierta 1).

### (c) Encendido · aún no corre hoy

Sin ninguna corrida registrada:

```
│ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐
│ Consulta al RUNT para verificar …                                                           │
│ Aún no ha corrido. La primera es a las 12:10 a. m.                                          │
│ Hora de la corrida  [ 12:10 a. m. ] …                                                       │
```

Con corridas de días anteriores, el titular es el de la última (p. ej. `Última corrida: 2 dic. ·
completa` + conteos) y debajo, muted 11 px: `La de hoy es a las 12:10 a. m.` (solo si la hora de hoy
aún no ha pasado; si ya pasó y no arrancó, no se dice nada: la ventana de arranque es de 1 h y el
refresco puntual de «Cadencia» lo resuelve).

### (d) Encendido · en ejecución (H2)

```
│ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐
│ Consulta al RUNT para verificar …                                                           │
│ ( ◌ Corrida de hoy en ejecución… )      ← AvisoProcesando (pastilla, spinner, role=status) │
│ Procesados          Marcados como adquiridos   Sin registro en el RUNT    El RUNT no respondió  │
│ 420 de 1.325        12                         401                    7                     │
│ Empezó a las 12:10 a. m. · el avance se actualiza solo.                     (muted 11 px)   │
│ Hora de la corrida  [ 12:10 a. m. ] …                                                       │
```

Variantes del texto de la pastilla y de la línea muted:

| Qué corre | Pastilla | Línea muted |
|---|---|---|
| Corrida programada | `Corrida de hoy en ejecución…` | `Empezó a las 12:10 a. m. · el avance se actualiza solo.` |
| Reintento automático | `Reintento automático en ejecución…` | `Empezó a las 10:31 a. m. · consulta solo los vehículos sin respuesta del RUNT.` |
| Reintento manual | `Reintento manual en ejecución…` | `Empezó a las 10:42 a. m. · consulta solo los vehículos sin respuesta del RUNT.` |

No hay botón ni aviso mientras corre. «Reintentar ahora» desaparece (decisión 3).

### (f) Encendido · el RUNT no respondió por algunos, reintento automático programado

```
│ Detector RUNT ─────────────────────────────────────────────────────────── [══●] Encendido ┐
│ Consulta al RUNT para verificar …                                                           │
│ Corrida de hoy · esperando nuevo intento                                                    │
│ Procesados   Marcados como adquiridos   Sin registro en el RUNT   El RUNT no respondió          │
│ 1.325        37                         1.163                 125                           │
│ ┌ kit-alerta ámbar (data-tono="warn"), role=status ───────────────────────────────────────┐ │
│ │ (!) El RUNT no respondió por 125 vehículos.                              (semibold)     │ │
│ │     Nuevo intento automático a las 10:31 a. m.                                          │ │
│ │                                                               [ Reintentar ahora ]      │ │  ← flitBtnSecondary, solo admin
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
│ Hora de la corrida  [ 12:10 a. m. ] …                                                       │
```

### (g) Encendido · reintentos automáticos agotados, día «parcial»

```
│ Última corrida: hoy · parcial                                                               │
│ Procesados   Marcados como adquiridos   Sin registro en el RUNT   El RUNT no respondió          │
│ 1.325        52                         1.248                 25                            │
│ ┌ kit-alerta ámbar (data-tono="warn"), role=status ───────────────────────────────────────┐ │
│ │ (!) El RUNT no respondió por 25 vehículos.                               (semibold)     │ │
│ │     Ya se hicieron los reintentos automáticos de hoy; se revisan de nuevo en la próxima │ │
│ │     corrida.                                                                             │ │
│ │                                                               [ Reintentar ahora ]      │ │  ← solo admin y solo si el día es hoy
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
```

Si la corrida parcial es de **otro día**: titular `Última corrida: 2 dic. · parcial`, mismo aviso
ámbar **sin** botón (el reintento manual es del mismo día).

### (h) Fallo interno

```
│ Última corrida: hoy · no terminó                                                            │
│ Procesados   Marcados como adquiridos   Sin registro en el RUNT   El RUNT no respondió          │
│ 640          18                         622                   0                             │
│ ┌ kit-alerta roja (data-tono="danger"), role=status ──────────────────────────────────────┐ │
│ │ (!) La corrida no terminó por un error interno.                          (semibold)     │ │
│ │     No es una falla del RUNT. Siguiente paso: avisar a soporte de FLITO.                │ │
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
```

Sin botón, sin código ni mensaje técnico. Si el servidor trae un reintento automático programado y
el detector está encendido, se añade una tercera línea: `Nuevo intento automático a las 11:31 a. m.`
Los conteos muestran lo que alcanzó a procesar (si todo es 0, se muestran en 0: dice que no avanzó).

### (i) Solo lectura (`sync.sync.ver_estado` sin `configurar`, o tras un 403)

Mismo bloque «Corrida» que el admin en todos los estados (pastilla, conteos, avisos), con estas
diferencias: sin interruptor (estado en texto), sin quién/cuándo, hora en texto, **sin «Reintentar
ahora»**, y al final `Solo un administrador puede cambiarlo.` En (f) y (g) el aviso ámbar añade como
última línea: `Un administrador puede reintentarlos ahora.` (solo cuando el admin vería el botón).

```
│ Detector RUNT ───────────────────────────────────────────────────────────────── Encendido  │
│ Consulta al RUNT para verificar …                                                           │
│ Última corrida: hoy · parcial                                                               │
│ Procesados 1.325 · Marcados como adquiridos 52 · Sin registro en el RUNT 1.248 · …  (misma rejilla) │
│ ┌ kit-alerta ámbar ───────────────────────────────────────────────────────────────────────┐ │
│ │ (!) El RUNT no respondió por 25 vehículos.                                              │ │
│ │     Ya se hicieron los reintentos automáticos de hoy; se revisan de nuevo en la próxima │ │
│ │     corrida. Un administrador puede reintentarlos ahora.                                │ │
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
│ Hora de la corrida: 12:10 a. m.                                                             │
│ Solo un administrador puede cambiarlo.                                      (muted 11 px)   │
```

### (j) Cargando · error al leer (regla 9)

```
Cargando (aria-busy en el grupo):
│ Detector RUNT ────────────────────────────────────────────── [▒▒▒▒▒▒] (esqueleto, solo admin) │
│ Consulta al RUNT para verificar …                                                           │
│ ▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒▒                          (titular: kit-esqueleto h-3 w-64)        │
│ ▒▒▒▒▒▒   ▒▒▒▒▒▒   ▒▒▒▒▒▒   ▒▒▒▒▒▒                   (conteos: 4 × kit-esqueleto h-8, misma rejilla) │
│ ▒▒▒▒▒▒▒▒▒▒▒▒                                        (hora: h-10 w-44, solo admin)            │

Error de la lectura inicial (sin cambio de copy):
│ Detector RUNT                                                                               │
│ Consulta al RUNT para verificar …                                                           │
│ No se pudo consultar el detector. [Reintentar]                  (role=alert, --kit-rojo-texto) │

Error del refresco en vivo (3 fallos seguidos; se conservan los últimos datos):
│ ( ◌ Corrida de hoy en ejecución… )   ← la pastilla pasa a tono «neutro» y deja de girar      │
│ Procesados 420 de 1.325 · …                                                                 │
│ No se pudo actualizar el avance. [Reintentar]                   (text-xs, --kit-rojo-texto)  │
```

En el fallo del refresco la pastilla pierde el spinner (`AvisoProcesando` sin giro → se pinta como
texto con `tono="neutro"`: `Corrida de hoy en ejecución (avance sin actualizar)`), para no prometer
movimiento que la pantalla ya no ve.

### Resumen de la cabecera del acordeón (acordeón cerrado)

```
Sincronización ▸   FLIT 1: Encendida   FLIT 2: Encendida   Detector RUNT: Encendido · corrida en ejecución
Sincronización ▸   FLIT 1: Encendida   FLIT 2: Encendida   Detector RUNT: Encendido  (!) Requiere atención
```

Solo texto (sin spinner en la cabecera). «Requiere atención» (marca existente de `ResumenFuente`)
únicamente con fallo interno; el RUNT que no respondió no la dispara (se reintenta sola).

## Diálogo «Reintentar ahora» (calca «¿Encender el detector RUNT?»)

```
┌ ¿Reintentar los vehículos sin respuesta? ──────────────── ✕ ┐
│ Se consultará otra vez el RUNT solo por los 125 vehículos     │
│ que no tuvieron respuesta hoy. Son consultas reales desde     │
│ este ambiente y queda registrado quién lo pidió.              │
│ El intento automático de las 10:31 a. m. sigue programado.    │  ← solo en (f)
│                                                               │
│                         [ Cancelar ] [ Reintentar ahora ]     │  ← 375: ancho completo, Cancelar arriba
└───────────────────────────────────────────────────────────────┘
```

`FlitModal`, foco inicial en `Cancelar`, `Esc`/✕ cancelan, foco vuelve al botón «Reintentar ahora»
(`restoreFocusRef`). Primaria única: `Reintentar ahora` (`flitBtnPrimary`).

## Copy exacto

Tratamiento **impersonal**, como el resto del grupo (bloque 3): la pantalla tutea en otros grupos y
el detector no mezcla. Horas con `aLas()` / `hora12()` existentes (`a las 9:31 a. m.`, `a la 1:31 p. m.`).
Números con separador `es-CO` (`1.325`). `{n}` = número formateado; plural por regla `n === 1`.

| Elemento | Copy |
|---|---|
| Titular — sin corridas, apagado | `Aún no ha corrido.` |
| Titular — sin corridas, encendido | `Aún no ha corrido. La primera es a las {hora}.` |
| Línea muted — encendido, última corrida de otro día, hora de hoy aún no llega | `La de hoy es a las {hora}.` |
| Titular — completa | `Última corrida: {hoy \| 2 dic.} · completa` |
| Titular — día abierto, esperando nuevo intento | `Corrida de hoy · esperando nuevo intento` |
| Titular — día abierto con detector apagado | `Corrida de hoy · sin terminar` |
| Titular — parcial | `Última corrida: {hoy \| 2 dic.} · parcial` |
| Titular — fallo interno | `Última corrida: {hoy \| 2 dic.} · no terminó` |
| Pastilla — en ejecución (corrida / automático / manual) | `Corrida de hoy en ejecución…` · `Reintento automático en ejecución…` · `Reintento manual en ejecución…` |
| Anuncio estable de la pastilla (`anuncio` de `AvisoProcesando`) | `Corrida del detector RUNT en ejecución.` |
| Línea muted en ejecución — corrida | `Empezó a las {hora} · el avance se actualiza solo.` |
| Línea muted en ejecución — reintento | `Empezó a las {hora} · consulta solo los vehículos sin respuesta del RUNT.` |
| Línea muted en ejecución — detector apagado | `El detector está apagado: al terminar esta corrida no habrá más intentos hoy.` |
| Conteos — rótulos (`dt`) | `Procesados` · `Marcados como adquiridos` · `Sin registro en el RUNT` · `El RUNT no respondió` |
| Conteos — valor con universo | `{procesados} de {universo}` (p. ej. `420 de 1.325`) |
| Conteos — sin dato | `—` (con `sr-only` `sin dato`) |
| Aviso ámbar — línea 1 | `El RUNT no respondió por 1 vehículo.` / `El RUNT no respondió por {n} vehículos.` |
| Aviso ámbar — línea 2, (f) | `Nuevo intento automático {aLas(hora)}.` |
| Aviso ámbar — línea 2, (g) | `Ya se hicieron los reintentos automáticos de hoy; se revisan de nuevo en la próxima corrida.` |
| Aviso ámbar — línea 2, parcial de otro día | `Se revisan de nuevo en la próxima corrida.` |
| Aviso ámbar — solo lectura, cuando el admin vería el botón | (añade) `Un administrador puede reintentarlos ahora.` (1 vehículo: `reintentarlo`) |
| Aviso ámbar — botón (admin) | `Reintentar ahora` |
| Aviso azul — apagado con día abierto, línea 1 | `El detector está apagado: hoy no habrá más intentos.` |
| Aviso azul — línea 2 (solo si hay sin respuesta) | `El vehículo sin respuesta del RUNT se revisa en la próxima corrida después de encenderlo.` / `Los {n} vehículos sin respuesta del RUNT se revisan en la próxima corrida después de encenderlo.` |
| Aviso rojo — línea 1 | `La corrida no terminó por un error interno.` |
| Aviso rojo — línea 2 | `No es una falla del RUNT. Siguiente paso: avisar a soporte de FLITO.` |
| Aviso rojo — línea 3 (solo si encendido y hay reintento programado) | `Nuevo intento automático {aLas(hora)}.` |
| Error del refresco en vivo | `No se pudo actualizar el avance.` + `Reintentar` (`aria-label="Reintentar la actualización del detector RUNT"`) |
| Pastilla sin actualizar (tras fallo del refresco) | `Corrida de hoy en ejecución (avance sin actualizar)` |
| Anuncio al terminar (región `sr-only`, `aria-live="polite"`, una vez) | `Terminó la corrida del detector RUNT.` |
| Resumen de cabecera — en ejecución | `Detector RUNT: Encendido · corrida en ejecución` (apagado: `Apagado · corrida en ejecución`) |
| Resumen de cabecera — fallo interno | `Detector RUNT: Encendido` + `Requiere atención` (marca existente) |
| Diálogo — título | `¿Reintentar los vehículos sin respuesta?` |
| Diálogo — cuerpo | `Se consultará otra vez el RUNT solo por {el vehículo \| los {n} vehículos} que no {tuvo \| tuvieron} respuesta hoy. Son consultas reales desde este ambiente y queda registrado quién lo pidió.` |
| Diálogo — cuerpo, línea extra en (f) | `El intento automático {aLas(hora)} sigue programado.` |
| Diálogo — botones | `Cancelar` (secundario, foco inicial) · `Reintentar ahora` (`flitBtnPrimary`) |
| Toast éxito | `Reintento en marcha para 1 vehículo.` / `Reintento en marcha para {n} vehículos.` |
| Toast 409 — ya hay ejecución | `Ya hay una corrida en ejecución; el panel muestra su avance.` |
| Toast 409 — sin pendientes / apagado / día cerrado | `El estado del detector cambió; el panel ya muestra el actual.` |
| Toast 429 | `Hay que esperar un momento antes de pedir otro reintento.` |
| Toast 403 (grupo pasa a solo lectura; copy existente) | `Solo un administrador puede cambiar el detector RUNT.` |
| Toast red / 5xx (con acción Reintentar del toast, como hoy) | `No se pudo iniciar el reintento.` |

Se retiran: `Corrida de hoy en curso · … revisados …`, `Última corrida: … · N revisados · N pendientes`
y `N quedaron sin respuesta del RUNT; se revisan de nuevo en la próxima corrida.` (los sustituyen
titular + conteos + aviso). «Pendientes» deja de usarse como palabra suelta (H4).

## Estados (4) del bloque tocado

| Estado | Qué se ve | Siguiente paso |
|---|---|---|
| **Cargando** (lectura inicial) | Esqueleto del titular + rejilla de 4 esqueletos de conteo (misma estructura) + esqueletos existentes de switch y hora. Resumen `Cargando…` | — |
| **Error** (lectura inicial) | Sin cambio: `No se pudo consultar el detector.` + `Reintentar`. Solo este grupo. | Reintentar |
| **Error** (refresco en vivo) | Últimos datos + pastilla neutra sin giro + `No se pudo actualizar el avance.` + `Reintentar` | Reintentar (reanuda el refresco) |
| **Vacío** (sin corridas) | (a) / (c) | Apagado: el interruptor. Encendido: cuándo es la primera. Solo lectura: quién puede cambiarlo |
| **Lleno** | (b) (d) (e) (f) (g) (h) | (f)/(g): esperar el automático o «Reintentar ahora» (admin). (h): avisar a soporte. (b): encender |

Estados transitorios de «Reintentar ahora» (calca `Guardar hora`): al confirmar se cierra el diálogo,
el botón queda `disabled` + `aria-busy` con el mismo texto y el foco sigue en él; con la respuesta
(que ya trae `ejecutando = true`) el aviso desaparece, aparece la pastilla y el foco pasa a la
pastilla (`tabIndex={-1}`, sin anillo extra) para no caer en `body`. No optimista.

## Cadencia de actualización

- **Refresca solo mientras `ejecutando = true`**: `GET /flito/sync/detector-adquirido` silencioso
  cada **10 s** (sin pasar por «cargando», sin esqueletos, sin mover el foco ni pisar la hora en
  edición). Arranca al recibir un estado en ejecución (lectura inicial, respuesta de «Reintentar
  ahora» o del refresco puntual).
- **Para** cuando la respuesta trae `ejecutando = false` (esa última lectura pinta los conteos finales
  y el aviso), al desmontar, o tras **3 fallos seguidos** (estado «error del refresco»).
- **Pausa** con la pestaña oculta (`visibilitychange`) y, al volver, una lectura inmediata.
- Mismo ritmo con el acordeón cerrado (el resumen también cambia); no hay segundo intervalo.
- **Refresco puntual (uno, no intervalo):** con el detector encendido y la página abierta, una
  lectura a `proximoIntentoEn + 60 s` y otra a la hora de la corrida de hoy `+ 60 s`, para que el
  panel no se quede diciendo «Nuevo intento a las 10:31 a. m.» a las 10:45 sin saber que ya arrancó.
- Requisito de servidor: una ejecución cuyo latido lleve más de ~10 min sin moverse se declara
  `falloInterno`; si no, el spinner giraría para siempre.

## Responsive + feedback del delta

- **<`lg`:** el grupo ya es una columna. Conteos en `<dl className="grid grid-cols-2 gap-x-6 gap-y-2
  sm:grid-cols-4">` (2×2 en móvil). Pastilla `AvisoProcesando` a ancho completo (ya lo hace <`lg`).
  Avisos `kit-alerta flex-col`; «Reintentar ahora» debajo del texto, `w-full sm:w-auto`. Titulares y
  líneas con `break-words`, sin `min-w`. Diálogo con botones `w-full sm:w-auto`. Sin scroll horizontal a 375.
- **Hover/foco:** «Reintentar ahora» y los botones del diálogo con el hover/foco de `flitBtnSecondary`
  / `flitBtnPrimary`; `Reintentar` con el del componente `Reintentar`. Conteos, pastilla y avisos no
  son interactivos (sin hover). El foco global `:focus-visible` del kit en todo lo demás.
- **Toast vs aviso:** resultado de pedir el reintento → **toast** cerrable (`id="detector-runt"`, éxito
  ~4 s, error hasta cerrarlo o ≥ 6 s). Lo que sigue siendo cierto al mirar (en ejecución, el RUNT no
  respondió, apagado con día abierto, fallo interno) → **aviso en página** (pastilla o `kit-alerta`),
  nunca toast. El fin de la corrida **no** lanza toast: el panel cambia y la región `sr-only` lo anuncia.

## Accesibilidad

- Pastilla: `AvisoProcesando` (ya `role="status" aria-live="polite"`, spinner `motion-reduce:animate-none`)
  con `anuncio` estable, para que los conteos que cambian cada 10 s **no** se re-anuncien.
- Conteos en `<dl>` (`dt` rótulo, `dd` valor), sin `aria-live`. `tabular-nums` para que no bailen.
- Fin de la corrida: región `sr-only` `aria-live="polite"` que anuncia una vez `Terminó la corrida del
  detector RUNT.`; el aviso que aparezca después lleva `role="status"` (incluido el rojo: es estado
  persistente, no un error de acción; su severidad va en el texto y el icono `alerta`, no solo en el color).
- Avisos con icono `alerta` `aria-hidden` y texto completo; ninguno depende del color.
- «Reintentar ahora»: botón con texto; `aria-describedby` → id de la línea 1 del aviso ámbar.
- Diálogo: `FlitModal` (trampa de foco), foco inicial en `Cancelar`, foco de vuelta al botón.
- Contraste: `--kit-naranja` / `--kit-rojo` (par oscuro ya definido en `kit-react.css`) dentro de
  `kit-alerta`; texto del aviso en tinta (`--color-text-primary`/`secondary`), no en el color del tono.
  Revisar los dos temas.

## Permiso/slug

- Sin `PageSlug` nuevo. Ver el bloque: `tramites.sincronizacion.configurar` **o** `sync.sync.ver_estado`
  (sin cambio).
- **«Reintentar ahora»:** `tramites.sincronizacion.configurar` (solo `admin`), mismo permiso que el
  interruptor; `audit()` con quién y cuándo. Se muestra solo si `editable` **y** el servidor dice
  `reintentoManualDisponible = true`.
- `reintentoManualDisponible` lo calcula el **servidor**: detector encendido · corrida del día de hoy ·
  `ejecutando = false` · `falloInterno = false` · `sinRespuesta > 0`. La UI no replica la regla.

**Datos — requerimiento para architecture/backend** (nombres a decidir allí; hoy el contrato solo
trae `estado`, `verificados`, `sinVerificar`, `proximoIntentoEn`):

```
ultimaCorrida: null | {
  dia: 'YYYY-MM-DD',
  estado: 'en_curso' | 'completa' | 'parcial',        // del día (en_curso = día abierto)
  ejecutando: boolean,                               // NUEVO: hay un proceso consultando ahora
  intentoEnEjecucion: null | { tipo: 'corrida' | 'reintento_automatico' | 'reintento_manual', desde: ISO },  // NUEVO
  conteos: { procesados, adquiridos, sinSoat, sinRespuesta },   // NUEVO, consolidado del día; null en corridas viejas
  universo: number | null,                           // NUEVO, opcional (solo la corrida programada)
  falloInterno: boolean,                             // NUEVO: el último intento terminó por error de FLITO
  proximoIntentoEn: ISO | null,
  reintentoManualDisponible: boolean                 // NUEVO, calculado en servidor
}
POST /api/flito/sync/detector-adquirido/reintento    // configurar; audit(); rateLimiter;
  → 200 EstadoDetectorAdquirido (ejecutando = true)  // 409 con código: ya_en_ejecucion | sin_pendientes | apagado | dia_cerrado
```

Sin PII: solo conteos (ningún identificador de vehículo en respuesta, logs ni toasts).

## Notas para QA (≤10)

1. (d) Con una corrida en ejecución: pastilla con spinner `Corrida de hoy en ejecución…`, conteos que cambian sin recargar cada ~10 s, línea `Empezó a las …`; el lector de pantalla no re-anuncia los números.
2. Al terminar: la pastilla desaparece sin recargar, se anuncia `Terminó la corrida del detector RUNT.`, quedan conteos finales; el refresco se detiene (sin peticiones tras el final, comprobable en red).
3. (f) Con `sinRespuesta = 1`: `El RUNT no respondió por 1 vehículo.` (singular) y hora del intento en `a las 10:31 a. m.`; con 125: plural. Nunca aparece «pendientes» suelto.
4. (b) H5: apagado con día abierto y `proximoIntentoEn` con valor → ninguna hora de reintento en pantalla; aviso azul `hoy no habrá más intentos`; sin botón.
5. (h) Fallo interno: aviso rojo sin botón, sin código ni mensaje técnico; resumen de cabecera con `Requiere atención`. (f) no la muestra.
6. «Reintentar ahora» (admin): solo en (f)/(g) del día de hoy; no aparece en ejecución, apagado, fallo interno, parcial de otro día ni en solo lectura. Diálogo con foco en Cancelar; `Esc` no envía nada.
7. Confirmar: toast `Reintento en marcha para 125 vehículos.`, pastilla `Reintento manual en ejecución…`; 409 ya en ejecución → toast y panel actualizado; 500 → `No se pudo iniciar el reintento.` con Reintentar; 403 → grupo en solo lectura.
8. Refresco con 3 fallos seguidos: datos conservados, pastilla sin giro `(avance sin actualizar)`, `No se pudo actualizar el avance.` + Reintentar que lo reanuda. Pestaña oculta: no hay peticiones.
9. Solo lectura: mismos titulares, conteos y avisos; sin interruptor, sin campo de hora, sin botón; en (g) `Un administrador puede reintentarlos ahora.`
10. 375 px: conteos 2×2, botón del aviso a ancho completo, sin scroll horizontal; tema oscuro revisado en (d), (f), (h) y diálogo; `prefers-reduced-motion` detiene el giro.

## Decisiones y descartes

- **El estado de la corrida sube por encima de la hora:** es lo que se viene a mirar cada día; la hora
  es configuración de una vez. Estado arriba, configuración abajo.
- **Spinner = `AvisoProcesando` del kit**, no un spinner nuevo: ya resuelve pastilla, `role="status"`,
  anuncio estable y movimiento reducido. Sin barra de progreso: el avance real depende del RUNT y una
  barra prometería un ritmo que no existe; «420 de 1.325» basta.
- **Cuatro conteos siempre visibles, también en cero:** estructura estable mientras refresca y
  respuesta directa a «¿cómo le fue?». `<dl>` del patrón existente (`BloqueConcesion`), sin tarjetas
  ni KPIs adornados.
- **Un solo aviso a la vez, con precedencia rojo > ámbar > azul:** dos avisos apilados dirían lo mismo dos veces.
- **Rojo también `role="status"`:** es un estado que se encuentra al abrir, no el resultado de una
  acción; `alert` al cargar la página interrumpiría cada visita.
- **«Reintentar ahora» secundario dentro del aviso ámbar**, no primario: el aviso ya da el peso; un
  gradiente dentro de un aviso naranja gritaría y competiría con el interruptor. La sección sigue sin primaria.
- **Sin «Reintentar ahora» con el detector apagado** (decisión de diseño, ver pregunta abierta 2):
  apagado significa «sin consultas al RUNT»; reintentar con él apagado contradiría el interruptor.
- **Sin toast al terminar la corrida:** el cambio es de estado, no de una acción del usuario; lo dice la página.
- **Resumen de cabecera solo con texto** y «Requiere atención» solo en fallo interno: el RUNT que no
  respondió se reintenta solo y no pide acción urgente.
- **Descartado:** lista o conteo por placa (PII), número de intento «2 de 3» (jerga del cron), hora de
  cierre y duración, barra de progreso, sonido o parpadeo al terminar, botón «Correr ahora» fuera de los
  pendientes (sigue descartado desde el bloque 3).

## Preguntas abiertas (no bloquean el mockup; sí el contrato)

1. **Apagar durante una ejecución:** ¿la corrida en curso termina su lote o se corta? La UI pinta lo que
   diga `ejecutando`; el copy de (b)-variante asume «termina y no hay más intentos». Lo cierra architecture/backend.
2. **Reintento manual con el detector apagado:** este diseño lo oculta. Si el PO lo quiere permitido, cambia
   solo la regla de `reintentoManualDisponible` y el aviso azul de (b) gana el botón.
3. **«Sin registro en el RUNT»** (rótulo cerrado por el humano): si el conteo incluye vehículos revisados solo por
   derechos, architecture debe confirmar que el rótulo sigue siendo cierto.

## Brief de mockup

Archivo: `docs/ux/mockups/detector-runt-estado-corrida.html` (autocontenido, CSS del kit embebido, sin
JS de negocio ni red). Capturas `docs/ux/mockups/detector-runt-estado-corrida-<vista>.png` a 1366×768 y
375×812, en claro y en oscuro (`&tema=oscuro`).

- **Estructura:** acordeón «Sincronización» abierto con FLIT 1 / FLIT 2 resumidos (encendidas) y el grupo
  «Detector RUNT» a ancho completo debajo, con el bloque «Corrida» **encima** de «Hora de la corrida».
- **Kit:** `FlitAcordeon` + `ResumenFuente`, grupo `rounded-lg border p-4` (`--color-border`,
  `--color-surface-elevated`), `.kit-interruptor`, `AvisoProcesando` (tono `activo` y `neutro`),
  `<dl>` `grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4`, `kit-alerta` con `data-tono="warn"` /
  `"danger"` y azul por `--c: var(--kit-azul)`, `kit-alerta__icono` (icono `alerta`), `flitBtnSecondary`,
  `flitBtnPrimary`, `FlitModal`, `FlitField` + `flitInp`, `kit-esqueleto`, toast de `ToastFlito`,
  `Reintentar` de `LecturaFlit1`. Solo tokens (`--color-*`, `--kit-*`, `--flit-*`), ningún HEX.
- **Vistas (`?vista=`):** `a` apagado sin corridas · `b` apagado con día abierto (125 sin respuesta) ·
  `c` encendido sin corridas · `c2` encendido, última de ayer, hoy aún no corre · `d` en ejecución
  (420 de 1.325) · `d2` reintento manual en ejecución · `e` completa · `f` RUNT sin respuesta + intento
  10:31 a. m. + botón · `f1` igual con 1 vehículo (singular) · `g` parcial agotado + botón · `h` fallo
  interno · `i` solo lectura en `g` · `j1` cargando · `j2` error de lectura · `j3` error del refresco ·
  `k` diálogo «Reintentar ahora» (sobre `f`) · `t1` toast éxito · `t2` toast 409 · `t3` toast 500 ·
  `r1` resumen de cabecera cerrado en ejecución · `r2` cerrado con fallo interno. Móvil (375): `d`, `f`, `h`, `k`.
- **Datos ficticios:** `Administrador Demo`; conteos de los wireframes (1.325 / 37 / 1.163 / 125;
  1.325 / 52 / 1.248 / 25; 640 / 18 / 622 / 0; 420 de 1.325 / 12 / 401 / 7); fechas `hoy` y `2 dic.`.
  Sin placas, cédulas, nombres ni teléfonos reales.
- **No mostrar:** placas o listas de vehículos, número de intento, motivos técnicos del RUNT, códigos de
  error, hora de cierre o duración, barra de progreso, desglose SOAT/derechos, «Reintentar ahora» con el
  detector apagado o en ejecución.
