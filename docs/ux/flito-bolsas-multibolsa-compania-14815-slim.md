# UX slim — Bolsas: varias bolsas de compañía por compañía (Bug #14815, PR 2)

Épica #13412 · Modo **slim** (extensión de `/flito/bolsas`, sin ruta ni `PageSlug` nuevos) · Módulo **FLITO** `flito-bolsas` (no el legacy).
Fuente técnica: `docs/diseno/bug-14815-bolsas-descuento-y-multibolsa.md` Parte D · ADR-0053 (D6).
Spec madre de la pantalla: `docs/ux/flito-bolsas.md` (lo que este delta no nombra, **no cambia**).
Mockup: `docs/ux/mockups/flito-bolsas-multibolsa-compania-14815.html` (lo genera el hilo con el brief del final).

**Decisiones cerradas por el humano (no se reabren aquí):** una compañía puede tener N bolsas; un concepto no puede estar en dos bolsas **activas** de la misma compañía (se bloquea al crear, al editar conceptos y al reactivar); la UI distingue cada bolsa por un nombre visible.

---

## Superficie tocada

| Superficie | Archivo | Qué cambia |
|---|---|---|
| Listado de compañías y «Alertas de saldo» | `BolsasTablero.tsx` | Una fila **por bolsa**; segunda línea con el nombre de la bolsa cuando hace falta distinguirla |
| Crear bolsa (rama Compañía) | `BolsaForm.tsx` · `RamaCompania` | Se retira el bloqueo «Esta compañía ya tiene bolsa»; conceptos ocupados por otra bolsa activa aparecen deshabilitados y con el nombre de esa bolsa; campo **Nombre de la bolsa (opcional)** |
| Editar conceptos | `BolsaForm.tsx` · `RamaCompania` (edición) | Mismos conceptos ocupados; carga de las bolsas hermanas |
| Detalle | `BolsaDetalleCompania.tsx` | Selector de bolsa cuando la compañía tiene más de una; entrada por compañía con varias bolsas pide elegir; título con compañía + bolsa |
| Reactivar | `BolsaDetalleCompania.tsx` · `ModalEstadoBolsa` | Pre-chequeo de solape; si hay, explica qué bolsa tiene el concepto y no ofrece reactivar |
| Cierre, libro, extracto, CSV | `BolsaAcciones.tsx`, `BolsaMovimientos.tsx`, `BolsaExtracto` (vía `comoBolsaConRiesgo`) | Solo el **nombre** que muestran (compañía + bolsa) y que las llamadas lleven `bolsaId`. Sin cambio de estructura |

**Lo que vino a hacer quien abre esto** (Financiera / admin): encontrar la bolsa de un cliente que le descuenta un concepto, ver su saldo y operarla (recargar, cerrar, editar conceptos, inactivar/reactivar). Con varias bolsas por compañía, la pregunta nueva es **«¿cuál de las bolsas de este cliente?»**, y la regla nueva es **«cada concepto, en una sola bolsa activa»**. Todo el delta responde a esas dos cosas; nada más.

Tono: la pantalla **tutea** («Elige una compañía…», «Marca al menos un concepto», «Reactiva la bolsa primero»). Este delta calca el tú.

---

## Delta de claridad (qué se ve / qué se calla)

### Nombre visible de la bolsa (regla única para toda la pantalla)

Propuesta de etiqueta de la bolsa (`nombre` que entrega el servidor en `BolsaResumenDto`/`BolsaDetalleDto`, en `datos.solapes[].bolsaNombre` y en `datos.bolsas[].bolsaNombre`):

| Caso | Etiqueta | Ejemplo |
|---|---|---|
| La bolsa tiene nombre propio | El nombre propio | «Bolsa operación Medellín» |
| Sin nombre y es la **única** bolsa de la compañía (activa o inactiva) | El nombre de la compañía (como hoy) | «Transportes Andina S.A.S.» |
| Sin nombre y la compañía tiene **más de una** | «Bolsa de » + conceptos | «Bolsa de SOAT» · «Bolsa de derecho de tránsito e impuesto» |

Conceptos en la etiqueta: en minúscula salvo «SOAT», en el orden de `CONCEPTOS_BOLSA_COMPANIA`, unidos con «, » y con « y » antes del último (« e » si el último empieza por «i»/«hi»: «e impuesto»). Con 4 o más: los dos primeros + « y N más» («Bolsa de derecho de tránsito, SOAT y 2 más»). Se cuentan **todas** las bolsas de la compañía (activas e inactivas) para que la etiqueta no cambie al inactivar una.

La UI compone el **nombre completo** donde la compañía no está ya dicha por el contexto:

```
nombreCompleto = etiqueta === companiaNombre ? companiaNombre : `${companiaNombre} · ${etiqueta}`
```

Se usa en: título del detalle, títulos de los modales de editar/inactivar/reactivar, toast de alta, texto del cierre de periodo, nombres de los CSV y la columna del libro. Dentro del formulario y del selector de una compañía ya elegida, basta la **etiqueta** (la compañía ya está a la vista).

> **Requerimiento R1 (backend, PR 2):** el diseño técnico tiene dos reglas distintas (D.3: «Bolsa de <conceptos>»; D.4 último renglón: «<cliente> · <conceptos>»). Esta spec pide **una sola**: la de la tabla de arriba, **sin** anteponer la compañía en el servidor (la antepone la UI). Con una sola bolsa la etiqueta sigue siendo el nombre de la compañía: los clientes 1:1 (la mayoría) no ven ningún cambio.

### Listado (tablero)

- **Siempre visible:** compañía (primera línea, como hoy), estado, saldo, nivel, expediente y «Ver detalle». **Una fila por bolsa.**
- **Nuevo, solo cuando hace falta:** segunda línea de la celda Compañía con la etiqueta de la bolsa, si `etiqueta !== companiaNombre`. Con una sola bolsa sin nombre, la fila queda **idéntica** a hoy.
- **No se añade** columna «Conceptos»: la etiqueta ya los dice cuando importan, y los conceptos completos viven en el detalle. Densidad: **sin cambio** de columnas.
- La columna Expediente es **de la compañía** (#13407): se repite igual en cada bolsa de la misma compañía. Es correcto, no un error.

### Crear bolsa (rama Compañía)

- **Lo que desbloquea el envío:** compañía + conceptos libres marcados.
- Se **retira** el aviso bloqueante «Esta compañía ya tiene bolsa. Ver su bolsa» (AC3 de #13901): ya no es una regla.
- Al elegir una compañía con bolsas activas: una nota de una línea y, en cada concepto ya cubierto, el checkbox deshabilitado con **qué bolsa lo cubre** y un enlace a ella. Se previene el error antes de enviar.
- **Nombre de la bolsa (opcional)** va **después** de los conceptos: la vista previa del nombre por defecto depende de ellos.
- **Se calla:** las bolsas **inactivas** de la compañía (no bloquean crear; si alguien intenta reactivarlas luego, el modal de reactivar explica el choque).

### Editar conceptos

- Mismo bloque de conceptos: los que tiene **otra** bolsa activa de la compañía aparecen ocupados. Los de esta misma bolsa nunca cuentan como ocupados.
- **Se calla:** el nombre (el contrato de PR 2 solo trae `nombre?` en `CrearBolsaDto`; ver Pregunta P1).

### Detalle

- Con **una** bolsa: sin cambio.
- Con **varias**: arriba de la tarjeta del saldo, un selector «Bolsa» (`FiltroSegmentado`) con las etiquetas de las bolsas de la compañía; la activa en `aria-pressed`. Cambiar de pastilla cambia todo el detalle a esa bolsa. Responde a «¿cuál de las bolsas de este cliente?» sin volver al listado.
- **Se calla:** saldos de las hermanas en el selector (el saldo es de la bolsa que se mira; los demás, en el listado).

### Reactivar

- Si alguno de sus conceptos ya lo cubre otra bolsa activa: el modal **no ofrece** reactivar; dice qué concepto, en qué bolsa, y enlaza a esa bolsa. Si no hay choque: igual que hoy.

### Primaria por vista (sin cambio de peso)

| Vista | Única primaria |
|---|---|
| Página | «Crear bolsa» (cabecera), como hoy |
| Crear bolsa | «Crear bolsa» (deshabilitado si no hay conceptos libres marcados) |
| Editar conceptos | «Guardar cambios» |
| Detalle | Ninguna nueva. El selector de bolsa es navegación, no acción; «Editar conceptos» sigue secundario |
| Reactivar | «Reactivar bolsa» (sin choque) · **ninguna** con choque: solo «Cancelar» y el enlace a la otra bolsa |
| Detalle por compañía con varias bolsas | Ninguna: el trabajo es elegir; cada bolsa es un botón secundario |

---

## Wireframes (solo lo que cambia)

### W1 — Listado, compañía con dos bolsas

```
┌ Compañías (4) ───────────────────────────────────────────────────────────────── ▾ ┐
│ Compañía                         Estado     Saldo        Nivel     Expediente      │
│ ─────────────────────────────────────────────────────────────────────────────────  │
│ Transportes Andina S.A.S.        ● Activa   $ 4.200.000  Normal    ● Al día  [Ver detalle] │
│   Bolsa de SOAT                                                                    │
│ Transportes Andina S.A.S.        ● Activa   $ 1.150.000  Bajo      ● Al día  [Ver detalle] │
│   Bolsa de derecho de tránsito e impuesto                                          │
│ Logística del Valle              ● Activa   $   820.000  Crítico   ○ Falta   [Ver detalle] │   ← 1 bolsa: igual que hoy
│ Mensajería Ruta 9                ○ Inactiva $         0  Agotada   ● Al día  [Ver detalle] │
│   Bolsa operación Bogotá                                                           │   ← nombre propio
└────────────────────────────────────────────────────────────────────────────────────┘
```

- Línea 1: `companiaNombre`, semibold, `--color-text-primary`, `truncate` con `title`.
- Línea 2: etiqueta, `text-xs`, `--color-text-secondary`, `truncate` con `title`.
- `aria-label` del botón: «Ver el detalle de la bolsa Bolsa de SOAT de Transportes Andina S.A.S. (compañía)»; con una sola bolsa, el actual.

**Alertas de saldo** (mismo patrón): una fila por bolsa; bajo el nombre de la compañía, la etiqueta si difiere; «Ver detalle» abre **esa** bolsa (Requerimiento R2).

### W2 — Crear bolsa, compañía que ya tiene una bolsa activa con SOAT

```
┌ Crear bolsa ───────────────────────────────────────────────────── ✕ ┐
│ ¿De quién es la bolsa?   (•) Compañía        ( ) Tránsito            │
│                                                                      │
│ Compañía *                                                           │
│ [ Transportes Andina S.A.S.                                     ▾ ]  │
│ ⓘ Transportes Andina S.A.S. ya tiene 1 bolsa activa. Puedes crear   │  role="note"
│   otra con los conceptos que todavía no cubre.                       │
│                                                                      │
│ ¿Qué conceptos descuenta? *                                          │
│ [x] Derecho de tránsito            [ ] SOAT                 (deshab.)│
│                                        Ya lo cubre «Bolsa de SOAT».  │
│                                        Ver esa bolsa                 │
│ [x] Impuesto                       [ ] Trámite digital               │
│ [ ] Logística                      [ ] Servicios adicionales         │
│                                                                      │
│ Nombre de la bolsa (opcional)                                        │
│ [ Ej. Bolsa operación Medellín                                   ]  │
│ Si lo dejas vacío, se verá como «Bolsa de derecho de tránsito e      │
│ impuesto».                                                           │
│                                                                      │
│                                      [Cancelar]  [ Crear bolsa ]     │
└──────────────────────────────────────────────────────────────────────┘
```

- Concepto ocupado: `<input type="checkbox" disabled>` dentro de su `<label>` (texto del rótulo en `--color-text-secondary`, **sin** `opacity`), sin hover (no es interactivo). Debajo, **fuera** del `<label>`, el texto «Ya lo cubre «<etiqueta>».» en `--color-text-secondary` (información, no error) y el enlace «Ver esa bolsa» (`ENLACE` del archivo: subrayado, hover de color, `flit-focus`), que cierra el formulario y abre el detalle de esa bolsa (`onVerBolsa`, ya existe). El input lleva `aria-describedby` hacia ese texto.
- La vista previa del nombre se actualiza al marcar/desmarcar. Sin conceptos marcados: «Si lo dejas vacío, se verá como «Bolsa de» y los conceptos que marques.». Si la compañía **no tiene ninguna** bolsa: «Si lo dejas vacío, se verá con el nombre de la compañía.».

### W3 — Crear o editar: todos los conceptos ocupados

```
│ ¿Qué conceptos descuenta? *                                          │
│ [ ] Derecho de tránsito (deshab.)  Ya lo cubre «Bolsa de tránsito…»  │
│ [ ] SOAT (deshab.)                 Ya lo cubre «Bolsa de SOAT».      │
│ …                                                                    │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ ⚠ Todos los conceptos de Transportes Andina S.A.S. ya están      │ │ role="status"
│ │   cubiertos por sus bolsas activas. Para crear otra, primero     │ │
│ │   quita conceptos de una de ellas o inactívala.                  │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│                                      [Cancelar]  [ Crear bolsa ]  ← deshabilitado
```

### W4 — Choque detectado al guardar (carrera: 409 `concepto_en_otra_bolsa`)

Mismo patrón que el 409 `cobertura_ocupada` de tránsito en el mismo archivo (`aviso-cobertura-ocupada`):

```
│ [x] SOAT                                                             │
│     Ya lo cubre «Bolsa de SOAT». Desmárcalo para guardar.            │  --kit-rojo-texto, aria-describedby
│ [x] Impuesto                                                         │
│     Ya lo cubre «Bolsa de derecho de tránsito e impuesto».           │
│     Desmárcalo para guardar.                                         │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Estos conceptos ya los cubre otra bolsa activa de la compañía.   │ │ role="alert"
│ │ Desmárcalos para guardar:                                        │ │
│ │  • SOAT — en «Bolsa de SOAT» · Ver esa bolsa                     │ │
│ │  • Impuesto — en «Bolsa de derecho de tránsito e impuesto» ·     │ │
│ │    Ver esa bolsa                                                 │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│                                      [Cancelar]  [ Crear bolsa ]  ← deshabilitado mientras siga marcado alguno
```

- La lista se recalcula contra lo marcado (lo que se desmarca sale del aviso), se conserva todo lo escrito, y los conceptos del 409 pasan a ocupados (deshabilitados) **solo después** de que el usuario los desmarque, para no quitarle de las manos lo que ve marcado.
- El texto sale de `datos.solapes` (`concepto` → `CONCEPTO_BOLSA_LABEL`, `bolsaNombre`). **Nunca** `message` del API ni el código.

### W5 — Detalle de una compañía con varias bolsas

```
┌ Transportes Andina S.A.S. · Bolsa de SOAT ──────────────────────── ✕ ┐
│ Bolsa  ( Bolsa de SOAT ) ( Bolsa de derecho de tránsito e impuesto ) │  FiltroSegmentado, rotulo «Bolsa»
│        ( Bolsa de impuesto (inactiva) )                              │
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ ● Activa  ● Normal                [Editar conceptos] [Inactivar] │ │  (sin cambio)
│ │ $ 4.200.000                                                      │ │
│ │ Descuenta: SOAT                                                  │ │
│ └──────────────────────────────────────────────────────────────────┘ │
│ Periodo contable [ noviembre de 2026 ▾ ]  …  (resto sin cambio)      │
```

- `ariaLabel` del grupo: «Bolsas de Transportes Andina S.A.S.». Etiqueta de cada pastilla: la etiqueta de la bolsa, con « (inactiva)» si lo está. Orden: el que entrega el servidor.
- Cambiar de pastilla: el título del modal pasa a la nueva bolsa, el contenido muestra su esqueleto y luego la bolsa; el foco **se queda** en la pastilla pulsada.
- Con una sola bolsa la fila del selector **no se pinta**.

### W6 — Entrar por compañía (alerta o «Ver su bolsa» sin `bolsaId`) cuando tiene varias

```
┌ Transportes Andina S.A.S. ───────────────────────────────────────── ✕ ┐
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ Transportes Andina S.A.S. tiene 3 bolsas. Elige cuál quieres ver.│ │ role="status"
│ │ [Bolsa de SOAT]  [Bolsa de derecho de tránsito e impuesto]       │ │ botones secundarios
│ │ [Bolsa de impuesto (inactiva)]                                   │ │ (flex-wrap)
│ └──────────────────────────────────────────────────────────────────┘ │
```

Con R2 cumplido, las alertas abren la bolsa directamente y esta vista queda solo como red de seguridad (y para el 409 `bolsa_ambigua`, si alguna ruta lo devolviera: se pinta esta misma vista con `datos.bolsas`).

### W7 — Reactivar con choque

```
┌ Reactivar la bolsa «Bolsa de impuesto» de Transportes Andina S.A.S. ✕ ┐
│ ┌──────────────────────────────────────────────────────────────────┐ │
│ │ ⚠ No puedes reactivarla mientras Impuesto esté en otra bolsa     │ │ role="alert"
│ │   activa de la compañía: «Bolsa de derecho de tránsito e         │ │
│ │   impuesto». Quítalo de esa bolsa o inactívala, y vuelve aquí.   │ │
│ │   Ver esa bolsa                                                  │ │ enlace
│ └──────────────────────────────────────────────────────────────────┘ │
│                                                        [Cancelar]    │  sin primaria
└──────────────────────────────────────────────────────────────────────┘
```

- Varios conceptos: «No puedes reactivarla: estos conceptos ya los cubren otras bolsas activas de la compañía.» + lista «• Impuesto — en «…» · Ver esa bolsa» + «Quítalos de esas bolsas o inactívalas, y vuelve aquí.».
- Con choque **no** se pinta el campo Motivo (un campo que no lleva a nada confunde). «Ver esa bolsa» cierra el modal y cambia el detalle a esa bolsa (pastilla del selector).
- Sin choque: el modal de hoy, con el título nuevo si la compañía tiene varias bolsas.

---

## Estados (4) + copy

### Listado (tablero)

Cargando / error / vacío: **no cambian** (los de `BolsasTablero` hoy). Lleno: W1.
Única novedad de copy en vacío: ninguna. «Ninguna compañía tiene bolsa todavía. Pulsa «Crear bolsa» y elige Compañía.» sigue siendo cierto.

### Crear bolsa — bloque «bolsas de la compañía»

Las bolsas de la compañía ya llegan en la misma carga que la lista de compañías (`Promise.all` con `bolsasApi.buscar({ alcance: 'compania' })`); el mapa pasa de `companiaId → bolsa` a `companiaId → bolsas[]`. Sin endpoint nuevo.

| Estado | Qué se ve |
|---|---|
| Cargando | Como hoy: select deshabilitado «Cargando compañías…» |
| Error | Como hoy: «No pudimos cargar las compañías.» + **Reintentar** |
| Vacío (compañía sin bolsas activas) | Sin nota; todos los conceptos libres; vista previa «Si lo dejas vacío, se verá con el nombre de la compañía.» (si no tiene ninguna) |
| Lleno | W2 (nota + conceptos ocupados) · W3 si todos están ocupados |

### Editar conceptos — carga nueva de bolsas hermanas

| Estado | Qué se ve |
|---|---|
| Cargando | Checkboxes visibles con lo de la bolsa; sobre ellos, `role="status"` «Revisando qué conceptos tienen las otras bolsas de la compañía…»; «Guardar cambios» deshabilitado mientras carga |
| Error | No bloquea (el servidor valida): «No pudimos revisar las otras bolsas de la compañía. Puedes guardar igual: si un concepto ya está en otra, te lo diremos al guardar.» + enlace-botón **Reintentar** |
| Vacío (sin otras bolsas activas) | Como hoy |
| Lleno | Conceptos de otras bolsas activas ocupados (W2) · W3 si no queda ninguno libre para añadir (en edición el aviso dice: «Los demás conceptos de <compañía> ya están cubiertos por sus otras bolsas activas.» y **no** deshabilita guardar: aún puede quitar conceptos) |

### Detalle — selector de bolsa

| Estado | Qué se ve |
|---|---|
| Cargando | No se pinta (el contenido de la bolsa tiene su esqueleto); al llegar, aparece encima de la tarjeta |
| Error | Línea `text-xs` `--color-text-secondary`: «No pudimos cargar las otras bolsas de la compañía.» + enlace-botón **Reintentar**. El detalle de la bolsa actual sigue funcionando |
| Vacío (1 bolsa) | No se pinta: comportamiento de hoy |
| Lleno | W5 |

Entrada por compañía: cargando = esqueleto actual; error = el de hoy («No pudimos cargar la bolsa. Intenta de nuevo.» + Reintentar); sin bolsas = `AvisoSinBolsa` de hoy; una bolsa = la abre; varias = W6.

### Reactivar — pre-chequeo

| Estado | Qué se ve |
|---|---|
| Cargando | Texto del modal de hoy + `role="status"` «Revisando los conceptos de las otras bolsas de la compañía…»; «Reactivar bolsa» deshabilitado |
| Error | No bloquea: «No pudimos revisar las otras bolsas de la compañía. Puedes intentarlo igual: si algún concepto choca, te lo diremos.» + **Reintentar**; el modal de hoy sigue usable |
| Vacío (sin choque) | El modal de hoy |
| Lleno (con choque) | W7. Si el choque llega como 409 al confirmar (carrera), se pinta el mismo aviso de W7 en lugar del error genérico y se deshabilita el botón |

### Copy exacto (todo nuevo o cambiado)

| Dónde | Texto |
|---|---|
| Rótulo del campo | «Nombre de la bolsa (opcional)» |
| Placeholder | «Ej. Bolsa operación Medellín» |
| Vista previa (compañía sin bolsas) | «Si lo dejas vacío, se verá con el nombre de la compañía.» |
| Vista previa (con otras bolsas, conceptos marcados) | «Si lo dejas vacío, se verá como «<etiqueta calculada>».» |
| Vista previa (con otras bolsas, nada marcado) | «Si lo dejas vacío, se verá como «Bolsa de» y los conceptos que marques.» |
| Error del nombre (1–2 caracteres) | «Escribe al menos 3 caracteres o déjalo vacío.» |
| Nota al elegir compañía (1 activa) | «<Compañía> ya tiene 1 bolsa activa. Puedes crear otra con los conceptos que todavía no cubre.» |
| Nota (N activas) | «<Compañía> ya tiene <N> bolsas activas. Puedes crear otra con los conceptos que todavía no cubren.» |
| Concepto ocupado | «Ya lo cubre «<etiqueta>».» + enlace «Ver esa bolsa» |
| Todos ocupados (crear) | «Todos los conceptos de <Compañía> ya están cubiertos por sus bolsas activas. Para crear otra, primero quita conceptos de una de ellas o inactívala.» |
| Todos ocupados (editar) | «Los demás conceptos de <Compañía> ya están cubiertos por sus otras bolsas activas.» |
| 409 por concepto | «Ya lo cubre «<etiqueta>». Desmárcalo para guardar.» |
| 409 resumen | «Estos conceptos ya los cubre otra bolsa activa de la compañía. Desmárcalos para guardar:» · ítem «<Concepto> — en «<etiqueta>»» + «Ver esa bolsa» |
| Detalle, entrada por compañía | «<Compañía> tiene <N> bolsas. Elige cuál quieres ver.» |
| Selector, error | «No pudimos cargar las otras bolsas de la compañía.» + «Reintentar» |
| Reactivar, choque (1) | «No puedes reactivarla mientras <Concepto> esté en otra bolsa activa de la compañía: «<etiqueta>». Quítalo de esa bolsa o inactívala, y vuelve aquí.» + «Ver esa bolsa» |
| Reactivar, choque (N) | «No puedes reactivarla: estos conceptos ya los cubren otras bolsas activas de la compañía.» · lista · «Quítalos de esas bolsas o inactívalas, y vuelve aquí.» |
| Títulos con varias bolsas | «Editar la bolsa «<etiqueta>» de <Compañía>» · «Inactivar la bolsa «<etiqueta>» de <Compañía>» · «Reactivar la bolsa «<etiqueta>» de <Compañía>». Con una sola bolsa: los de hoy |
| Toast de alta | «Bolsa creada: <nombreCompleto>.» (p. ej. «Bolsa creada: Transportes Andina S.A.S. · Bolsa de SOAT.»; con una sola: «Bolsa creada: Logística del Valle.») |
| Cierre de periodo | «Vas a cerrar el periodo de **<nombreCompleto>**. …» (resto igual) |

`<Concepto>` = `CONCEPTO_BOLSA_LABEL` («Derecho de tránsito», «SOAT», «Impuesto»…). Comillas latinas «» como el resto del archivo.

### Notificaciones

| Acción | Patrón |
|---|---|
| Crear / editar guardado | **Toast** de éxito cerrable (`toastOk` del kit, no `toast.success` suelto), una frase (copy arriba / «Conceptos de la bolsa actualizados.» sin cambio) |
| Reactivar / inactivar OK | Toast cerrable, sin cambio («Bolsa reactivada.» / «Bolsa inactivada.») |
| Concepto ocupado (previo) | **En línea** junto al concepto; no es error, es estado |
| 409 `concepto_en_otra_bolsa` | **En línea** + `role="alert"` en el modal. **Nunca** toast, nunca el `message` del API |
| Choque al reactivar | `role="alert"` en el modal. Nunca toast |
| Errores de carga de hermanas | En línea con Reintentar. Nunca toast |

---

## Responsive + feedback del delta

**Móvil (<`lg`):**
- Listado: la celda Compañía mantiene las dos líneas, cada una con `truncate` y `title`; la tabla usa el scroll horizontal de `FlitTable` (sin cambio).
- Formulario (modal `wide`): la rejilla de conceptos ya cae a 1 columna <`sm`; el texto «Ya lo cubre…» y «Ver esa bolsa» envuelven bajo su concepto con la misma sangría del rótulo (`pl-6`); el campo nombre a ancho completo; el pie de botones envuelve (`flex-wrap`, ya está).
- Detalle: el selector `FiltroSegmentado` va en una sola fila con scroll táctil y desvanecido <768 px (comportamiento del kit) y envuelve ≥768 px; las etiquetas largas no se cortan dentro de la pastilla (`whitespace-nowrap` del kit) — se desplaza.
- W6 (elegir bolsa): botones en `flex-wrap`, cada uno puede ocupar el ancho completo a 375 px.
- Reactivar con choque: el aviso envuelve; «Cancelar» a la derecha como hoy.

**Feedback (hover sutil + foco):**
- Nuevo input «Nombre de la bolsa»: `flitInp` (foco del kit).
- Enlaces «Ver esa bolsa» y «Reintentar» en línea: clase `ENLACE` del archivo (`flit-focus`, subrayado, `hover:text-[color:var(--color-action)]`, `transition-colors`).
- Pastillas del selector: `chip chip--sm` del kit (hover y `aria-pressed` ya dan estado); foco visible del kit.
- Conceptos libres: el `label` conserva `hover:bg-[var(--kit-hover)]` y el checkbox `flit-focus`. Conceptos ocupados: **sin** hover y `cursor-default` (no son interactivos; un hover mentiría), pero con contraste ≥ 4.5:1 en el rótulo (sin `opacity`).
- Botones de W6: `GradientButton variant="secondary"` (hover del kit).
- Sin animaciones, sombras ni iconos nuevos: solo `Icono` «exclamacion» que ya usa el archivo para avisos.

---

## Permiso/slug

Sin cambios. Página `flito_bolsas` con guarda `bolsas.bolsa.ver`. Crear: `bolsas.bolsa.crear`. Editar conceptos: `bolsas.bolsa.editar`. Inactivar/Reactivar: `bolsas.bolsa.inactivar`. El selector de bolsa y W6 solo requieren ver (`bolsas.bolsa.ver`). Sin PII nueva: el `bolsaId` es un uuid opaco y la búsqueda sigue en el body de `POST /buscar` (Ley 1581). Ninguna ruta del SPA cambia.

---

## Requerimientos para backend (sin endpoints nuevos) y preguntas al PO

**Requerimientos (PR 2):**
- **R1** — Regla única de etiqueta (tabla de «Nombre visible») en `nombre` de `BolsaResumenDto`/`BolsaDetalleDto`, en `solapes[].bolsaNombre` y en `bolsas[].bolsaNombre` de `bolsa_ambigua`; **sin** anteponer la compañía. Reconcilia D.3 y D.4 del diseño técnico.
- **R2** — `alertas.saldo[]` pasa a una fila **por bolsa** (ya lo dice D.4) y cada ítem trae `bolsaId` y `bolsaNombre`, para que «Ver detalle» abra esa bolsa y no la vista de elegir (W6).
- **R3** — `nombre?` de compañía validado 3–120 caracteres tras `trim` (igual que tránsito); vacío = sin nombre.
- **R4** — `POST /buscar` con `texto` también encuentra bolsas de compañía por su nombre propio (el placeholder ya promete «Compañía, bolsa o NIT…»).

**Preguntas al PO (no bloquean este delta; el default va entre paréntesis):**
- **P1** — ¿Se puede **renombrar** una bolsa de compañía después de crearla? El contrato de PR 2 solo trae `nombre?` al crear. (Default: no; quien la creó sin nombre queda con la etiqueta por conceptos.) Si sí: el mismo campo entra en «Editar conceptos», que pasaría a llamarse «Editar bolsa», y `EditarBolsaDto` necesita `nombre?`.
- **P2** — Reactivar con choque deja como única salida tocar la **otra** bolsa, porque una bolsa inactiva no deja editar sus conceptos (`BOLSA_INACTIVA`). ¿Se acepta, o se permite editar conceptos de una bolsa inactiva para quitarle el concepto en conflicto y luego reactivarla? (Default: se acepta; W7 guía a la otra bolsa.)
- **P3** — ¿Dos bolsas de la misma compañía pueden llamarse igual? El servidor no lo impide (sin índice único). (Default: no se valida; si se quiere, aviso en línea «Esta compañía ya tiene una bolsa con ese nombre.».)

---

## Notas para QA (≤10)

1. Compañía 1:1 sin nombre: listado, detalle, títulos y toasts **idénticos** a hoy, salvo el toast de alta («Bolsa creada: <Compañía>.»).
2. Flujo del humano: X = derecho + impuesto ✓; Y = SOAT ✓; al crear Z, SOAT e impuesto salen ocupados con «Ya lo cubre «Bolsa de SOAT»» / «…«Bolsa de derecho de tránsito e impuesto»», y «Crear bolsa» solo se habilita con conceptos libres.
3. Carrera (otra pestaña crea la bolsa con el concepto antes): 409 pinta W4 con los nombres de `datos.solapes`; desmarcar saca el ítem del aviso; nunca aparece el texto ni el código del API.
4. Editar conceptos: los de la propia bolsa nunca aparecen ocupados; error de la carga de hermanas no impide guardar.
5. Reactivar con choque: sin campo Motivo ni primaria; «Ver esa bolsa» cambia el detalle a la otra; tras inactivar la otra, reactivar funciona.
6. Selector del detalle: aparece solo con >1 bolsa; incluye inactivas con « (inactiva)»; recargas, movimientos manuales, cierres, extracto y libro de cada pastilla son **de esa bolsa** (comprobar que el saldo de la hermana no cambia).
7. Entrada por alerta de saldo con varias bolsas: abre la bolsa de la alerta (R2); sin R2, W6.
8. Expediente documental repetido en las bolsas de la misma compañía: esperado.
9. Móvil 375 px y tema oscuro: textos «Ya lo cubre…» y rótulos de conceptos ocupados ≥ 4.5:1; selector con scroll táctil; teclado: Tab llega a «Ver esa bolsa» y a cada pastilla con foco visible.
10. E2E: `data-testid="fila-bolsa-${companiaId}"` deja de ser único con varias bolsas; pasa a `fila-bolsa-${id}` (actualizar specs). Cualquier otra pantalla que llame `/flito/bolsas/:companiaId/*` sin `bolsaId` recibirá `bolsa_ambigua` con compañías multi-bolsa: `frontend-agent` hace `grep` de esos usos.

---

## Decisiones y descartes

- **Sin columna «Conceptos» en el listado:** la segunda línea solo aparece cuando hay que distinguir; los clientes 1:1 no pagan densidad por un caso que no tienen.
- **Prevenir antes que corregir:** concepto ocupado deshabilitado con su porqué, en vez de dejar marcar y fallar al enviar. El 409 queda solo para la carrera.
- **Deshabilitado nativo + texto visible** en vez de ocultar el concepto: ocultarlo haría creer que el concepto no existe; deshabilitarlo sin decir por qué parece un error.
- **Selector con `FiltroSegmentado`** (kit) y no pestañas nuevas ni `<select>`: con 2–3 bolsas, ver las hermanas de un vistazo es la información; el kit ya resuelve scroll en móvil y estado accesible (`aria-pressed`). Sin patrón nuevo.
- **Nombre opcional después de los conceptos**, con vista previa: el nombre por defecto se deriva de ellos; sin vista previa el usuario no sabría cómo se llamará la bolsa.
- **La compañía la antepone la UI** (no el servidor): evita «Transportes Andina · Bolsa de SOAT» repetido dentro del formulario de esa misma compañía.
- **Reactivar con choque sin primaria:** un botón que no puede funcionar es ruido; el enlace a la otra bolsa es el siguiente paso real.
- **Descartado:** banner de página explicando la nueva regla, iconos por concepto, colores por bolsa, contador de bolsas en la fila. Todo adorno o densidad sin trabajo detrás.

---

## Brief de mockup

**Archivo:** `docs/ux/mockups/flito-bolsas-multibolsa-compania-14815.html` (autocontenido, clases Tailwind y patrones de `components/flit/` — `PageHeaderCard`, `FlitCard`, `FlitTable`/`FlitTh`/`FlitTr`, `FlitAcordeon`, `StatusChip`, `FiltroSegmentado` (`chip chip--sm`), `FlitModal`, `GradientButton` primaria/secundaria/alerta, `flitInp`, `Icono` «exclamacion»; colores solo por tokens `--flit-*` / `--color-*` / `--kit-*`, **sin HEX**). Sin JS de negocio ni red.

**Vistas (una sección cada una), a 1366×768 y 375×812:**
1. **Listado lleno** (W1): Transportes Andina S.A.S. con 2 bolsas (Bolsa de SOAT / Bolsa de derecho de tránsito e impuesto), Logística del Valle con 1 sin nombre (igual que hoy), Mensajería Ruta 9 con nombre propio «Bolsa operación Bogotá» inactiva. Alertas de saldo con una fila por bolsa.
2. **Crear bolsa** (W2): Transportes Andina elegida, SOAT ocupado, derecho + impuesto marcados, vista previa del nombre.
3. **Crear — todos ocupados** (W3).
4. **Crear — 409 de carrera** (W4) con dos conceptos en rojo y el resumen.
5. **Editar conceptos**: estado cargando (`role="status"`) y estado lleno con SOAT ocupado; y el estado de error no bloqueante.
6. **Detalle con selector** (W5): pastilla «Bolsa de SOAT» activa, tercera «Bolsa de impuesto (inactiva)»; incluir la variante de error del selector (línea + Reintentar).
7. **Detalle por compañía — elegir bolsa** (W6).
8. **Reactivar con choque** (W7) y, al lado, reactivar sin choque (modal de hoy) para comparar.
9. **Tema oscuro**: vistas 2 y 6 (rótulos de conceptos ocupados legibles).

**Datos ficticios** (prohibido PII real): compañías «Transportes Andina S.A.S.», «Logística del Valle», «Mensajería Ruta 9»; saldos $ 4.200.000, $ 1.150.000, $ 820.000, $ 0; sin NIT, placas, cédulas ni personas.

**Copy:** exactamente el de «Copy exacto».

**Qué NO mostrar:** columna de conceptos en el listado; saldos en las pastillas del selector; campo Motivo en reactivar con choque; bolsas inactivas en la nota de crear; ningún texto de error crudo ni código (`concepto_en_otra_bolsa`).

---

## Decisiones del humano tras ver la maqueta (2026-12-01) — MANDAN sobre lo anterior

Maqueta **aprobada** (David Chica) con estos cambios:

1. **El nombre de la bolsa de compañía es OBLIGATORIO** (no opcional). Rótulo «Nombre de la bolsa *», sin vista previa «Si lo dejas vacío…». Validación 3–120 caracteres tras `trim` (R3). Error vacío: «Escribe el nombre de la bolsa.»; 1–2 caracteres: «Escribe al menos 3 caracteres.». Placeholder: «Ej. Bolsa operación Medellín».
   - **Consecuencia en R1:** la regla de etiqueta por conceptos («Bolsa de …») **desaparece**: la etiqueta de la bolsa es siempre su `nombre`. La UI sigue anteponiendo la compañía donde el contexto no la dice (`nombreCompleto = nombre === companiaNombre ? companiaNombre : \`${companiaNombre} · ${nombre}\``).
   - **Bolsas de compañía existentes sin nombre:** la migración del PR 2 les pone como nombre el de su compañía (`clients.name`), que es lo que la pantalla muestra hoy: ningún cliente 1:1 ve cambio. (Default del hilo; declarado en el PR.)
2. **P1 → Sí se puede renombrar.** «Editar conceptos» pasa a **«Editar bolsa»** (botón y título «Editar la bolsa «<nombre>» de <Compañía>») e incluye el campo nombre (obligatorio). `EditarBolsaDto` gana `nombre`. Toast: «Bolsa actualizada.».
3. **P2 → Sí, y avisarlo:** reactivar con choque solo se resuelve en la otra bolsa; el modal lo avisa (W7 tal cual).
4. **P3 → Nombre repetido en la misma compañía: se avisa y se BLOQUEA**, al crear y al renombrar, contra **todas** las bolsas de la compañía (activas e inactivas), comparando sin distinguir mayúsculas/minúsculas ni espacios de los extremos. Copy en línea bajo el campo (`aria-invalid`): «<Compañía> ya tiene una bolsa con ese nombre. Escribe otro.». El servidor lo garantiza (índice único o validación con lock — lo decide backend con db-review) y responde 409 con código propio (p. ej. `NOMBRE_BOLSA_REPETIDO`); la UI lo pinta en línea, nunca el `message` del API.
