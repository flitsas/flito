# Recogida del día: pestaña «Hoy» de Logística (Épica #15021 · bloque 1) · UX slim · v2.1

| | |
|---|---|
| Modo | **slim**: pestaña nueva **dentro** de la consola de Logística que ya existe (`/flito/logistica`), compuesta con el kit `components/flit/` |
| Fuentes | Plan aprobado por David (decisiones 1–23, «Simplificación del flujo») · decisiones de David del 2026-12-12 transmitidas por el hilo coordinador: v2 (incluida la de las 17:40 sobre el mensajero y la aclaración de «desmarcar») y v2.1 (aprobación de la maqueta v2, puntos a–j y «Liberar OT») · ADR-0039 (OT = organismo × proveedor; un mensajero solo recoge lo de compañías de su proveedor) · ADR-0062 y el diseño técnico `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (leídos, no tocados) · prototipo «Recogida del día FLITO.html» · `docs/ux/_principios-flito.md` · `apps/web/src/pages/FlitoLogistica.tsx`, `BarraTablaTramites`, la bandeja de LT pendientes y `ServiciosCliente.tsx` (análogas del mismo público) |
| Maqueta | `docs/ux/maquetas/epica-15021-recogida-dia/`: descartable, con el kit y el shell reales y **datos sintéticos**. Cómo se levanta, vistas y capturas en el §17 |
| Estado | **Aprobada.** David aprobó la maqueta v2 el 2026-12-12 y siguió todas las recomendaciones. La v2.1 es el delta de esa aprobación: todo está decidido (§14 y §15) y queda lista para `jiwoon` |
| Fuera de alcance | Pantalla del mensajero y progreso de la ruta en vivo (bloque 2) · bandeja «En FLIT» y salidas (bloque 3) · direcciones (bloque 4) · campana, web push (incluido el aviso de la OT sin cerrar), bitácora y consola por etapas (bloque 5) · SOAT y cobro del proveedor · confirmación del líder de logística (descartada por David: anexo A) |

---

## Cambios v2.1 (2026-12-12, aprobación de David)

David aprobó la maqueta v2 y siguió todas las recomendaciones. Este es el delta, punto por punto, tal como lo transmitió el hilo coordinador. El resto de la v2 no cambia.

| # | Qué cambia | Dónde | Origen |
|---|---|---|---|
| a | **Excepción por OT en el envío.** Por defecto, todas las OT del proveedor del mensajero de arriba van con él. En la lista plegada «OT de <proveedor>» se elige otro mensajero para una OT concreta, aunque sea del mismo proveedor. La lista aparece con 2 OT o más de ese proveedor (con una, basta cambiar el de arriba) o si esa única OT ya tiene excepción, para poder deshacerla | §5.1, §5.4, §6 | v2.1 a |
| b | La acción de grupo «Elegir mensajero de <proveedor> para los N marcados» **se queda**. Se retiran la etiqueta «Propuesta» y su nota en la caja «Qué está viendo» | §5.2, §5.4 | v2.1 b |
| c | **En el conflicto, el mensajero se elige por OT** (organismo × proveedor): las filas de una misma OT comparten mensajero, y elegirlo en una lo cambia en las demás, con la línea «Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa OT.». Desmarcar sigue siendo por registro: mientras a una OT en conflicto le quede un registro marcado, necesita un mensajero de su proveedor. Columnas «OT y compañía» y «Mensajero de la OT»; el motivo del pie cuenta OT | §5.2–§5.4, §9, §12 | v2.1 c · ADR-0062 §13 («una OT nunca tiene dos mensajeros») |
| d | **Sin líder de logística**, confirmado. Se retiran las notas «pendiente de confirmar», y su especificación v1 pasa a `retirado-confirmacion-lider/especificacion-v1-lider.md` | §1, §3, anexo A | v2.1 d |
| e | El botón se llama **«Mandar a recoger (N)»**, con contador. Título del modal «Mandar a recoger», ocupado «Mandando…», error «No pudimos mandar la recogida…» y cabecera «…pulse «Mandar a recoger»… Puede mandar varias en el día.». «Recogida N enviada» se queda | todo el documento | v2.1 e |
| f | **«Lo gestiona el cliente» se deshace mientras el trámite siga esperando el documento**, sin el límite del mismo día. Lo que no es de hoy lleva su fecha: «Operador Demo, 11 dic., 4:05 p. m.» | §3, §4.3, §7, §9 | v2.1 f |
| g | Confirmado: se devuelven documentos de una recogida enviada mientras el mensajero no haya empezado, y la recogida que se queda vacía pasa a «Anulada» | §3, §6 | v2.1 g |
| h | Aceptados los supuestos del §15: «Agrupar por» empieza en Compañía; cambiar un filtro vacía la selección; «Cancelar» conserva lo desmarcado; el texto es «Llega por correo a FLIT»; D6: lo que llega por correo no cuenta en «Con alerta» | §14, §15 | v2.1 h |
| i | **Compañía con la logística encendida y sin proveedor de logística:** sus documentos se ven «Bloqueado · sin proveedor», cuentan en «Con alerta» y no se pueden mandar a recoger (sí pasar al cliente o al correo). Un aviso sobre las cifras dice qué pasa y qué hacer: asignarle el proveedor en «Clientes y proveedores» (Nota N17) | §3, §4.3, §4.4, §8, §9 | v2.1 i · ADR-0062 §15 ([SIN-PROVEEDOR], opción a) · RN-PLOGC-1 |
| j | **OT que nadie trabaja ([OT-ABIERTA]).** «Liberar OT», con motivo obligatorio, en el panel «Ver documentos», OT por OT: devuelve a pendientes todos sus documentos mientras el mensajero no haya empezado. Devolver un documento suelto sigue sin motivo. Las recogidas de días anteriores con alguna OT sin cerrar salen en su propia sección, con alerta desde el día hábil siguiente al envío. El aviso en la campana es del bloque 5 | §3, §4.3, §6, §7, §8, §9 | v2.1 j y ajuste posterior del coordinador (diseño técnico cerrado, [OT-ABIERTA]) |
| — | Corrección de la maqueta: los dos diálogos con motivo («Lo gestiona el cliente» y «Liberar OT») **no** usan `autoFocus`. Con él, la trampa de foco del kit guardaba el campo como destino y, al cancelar, el foco acababa en `<body>` | §7, §12 | Hallazgo de esta revisión |
| — | Corrección de la maqueta: el botón del aviso de bloqueados va **debajo** del texto. Puesto en la prop `accion` del kit, a 375 px dejaba el texto en una columna de 52 px | §4.3, §10, §11 | Hallazgo de esta revisión (Nota N20) |
| — | Corrección de la maqueta: la lista de excepción también aparece con una sola OT si esa OT ya tiene excepción. Antes no se podía deshacer. Si la lista desaparece con el foco dentro, el foco va al select de arriba | §5.4, §12 | Hallazgo de esta revisión |

---

## Cambios v2 (2026-12-12)

Qué cambió respecto a la v1 y por qué. Las decisiones son de David, transmitidas por el hilo coordinador. Los supuestos y recomendaciones propias van marcados como tales.

| # | Antes (v1) | Ahora (v2) | Por qué |
|---|---|---|---|
| 1 | FLITO armaba **una** recogida a las 7:00 con lo aprobado; lo aprobado después entraba mañana. Había «Armar recogida ahora» si el corte fallaba | **Sin hora de corte ni armado.** Lo aprobado de una compañía con logística activa entra **al momento** a «Pendientes» | Decisión de David. Desaparecen «FLITO la armó», «Armar recogida ahora», los vacíos «antes del corte» y «sin armar», y las dudas D5 y D7 |
| 2 | Una recogida al día con estados «Por enviar → Enviada → Asignada» | **Varias recogidas al día.** Cada envío de Operaciones es una recogida numerada, «Recogida N · hora», con su(s) mensajero(s) | Decisión de David. Lo pendiente o lo aprobado después de un envío va en la **siguiente recogida** del mismo día. Se retiran los textos de recogida única («la recogida de hoy», «vuelve mañana») |
| 3 | El envío solo cambiaba un chip | **Un envío se ve sí o sí:** los documentos **salen** de «Pendientes» y aparecen como tarjeta en «Recogidas enviadas hoy» (hora, mensajero con su proveedor, documentos y organismos), además del toast | Decisión de David |
| 4 | «Quitar de hoy» y el bloque «Fuera de la recogida de hoy» | **Se retira «Quitar de hoy».** Lo que no se envía sigue pendiente. Se mantienen «Lo gestiona el cliente» (ahora con su bloque, «Los gestiona el cliente») y «Llega por correo a FLIT» | Decisión de David |
| 5 | Todo iba por defecto; las excepciones salían del ⋮ de la fila o del organismo | **Selección múltiple + barra de lote.** Casilla en cada fila, «seleccionar todo» por grupo y «Seleccionar los N» | Decisión de David (D-UX-3 resuelta) |
| 6 | Filtro de píldoras «Todos / Con alerta»; agrupado fijo por organismo | **Filtros** Compañía · OT · Creación del trámite (más Documento, solo si hay de los dos tipos, y Alerta) y **«Agrupar por»** Compañía (por defecto, confirmado en la v2.1) · OT · Ninguno. «OT» se muestra en pantalla como organismo · proveedor | Decisión de David. Desde el ADR-0039 la OT depende del proveedor, así que ya no es jerga: se usa en pantalla |
| 7 | Chips «Nuevo» / «Día 2» / «Día 3 · alerta» por recogidas | La **espera** se cuenta en **días hábiles** (lunes a viernes, menos los festivos que marca Operaciones), con alerta desde el día 3 (parámetro): «Día 1» / «Día 2» / «Día 3 · alerta». **Sin marca «Nuevo»**: lo aprobado después de un envío es un pendiente más | Decisión de David (D4 resuelta) |
| 8 | «Enviar recogida» en la cabecera; el líder asignaba después | **Un clic:** «Mandar a recoger (N)» (nombre de la v2.1), en la barra de lote, abre **directamente** el modal del mensajero | Decisión de David |
| 9 | El líder de logística confirmaba los mensajeros | **Operaciones elige el mensajero.** Arriba del modal, un solo **«Mensajero para toda la recogida»**, preseleccionado con el último usado. Lo de compañías de otro proveedor queda en **conflicto**, agrupado por proveedor: se elige un mensajero de ese proveedor (por OT desde cualquiera de sus filas, o para todo el grupo: v2.1 c) o **se desmarca** con la misma casilla de la lista. «Mandar a recoger» queda deshabilitado mientras quede un conflicto entre lo marcado, y el motivo siempre está a la vista | Decisión de David de las 17:40 y aclaración posterior: «descartar» es **desmarcar**, no «quitar». Lo desmarcado no se envía y sigue pendiente, sin más |
| 10 | — | Recogidas enviadas: «Ver documentos» (panel con «Devolver a pendientes» por documento) y «Cambiar mensajero» (el mismo modal, con «Guardar cambios»). Una recogida que se queda sin documentos pasa a **«Anulada»** y su número no se reutiliza | D2: se puede cambiar mientras el mensajero no haya empezado. «Anulada», confirmado por David (v2.1 g) |
| 11 | Vista del líder de logística | **Sin confirmación del líder**, confirmado por David (v2.1 d). La vista se guardó aparte sin compilar: `maquetas/epica-15021-recogida-dia/retirado-confirmacion-lider/` (anexo A) | Decisión de David: «déjalo fuera sin borrar nada que sirva si vuelve» |
| 12 | — | **Solo en la maqueta, no es producto:** la caja «Qué está viendo» (tres pasos en lenguaje llano, arriba de la página). La etiqueta «Propuesta» que la acompañaba se retiró en la v2.1 | Pedido del coordinador para la revisión con David. `jiwoon` **no** la implementa |

Qué **no** cambió: la pestaña «Hoy» dentro de la consola (D-UX-1), una fila por documento (D-UX-2), «Lo gestiona el cliente» con motivo obligatorio, el bloque «Llegan por correo a FLIT», las LT pendientes como cifra con su botón, los cuatro estados, el trato de usted y los datos sintéticos.

---

## 1. Qué vino a hacer cada quien

| Persona | Trabajo de esta visita | Qué ve primero | Acción primaria |
|---|---|---|---|
| **Operaciones** (`admin`, escritorio) | Marcar lo pendiente que se recoge, mandarlo a recoger con un mensajero y comprobar que salió. Atender lo que lleva días esperando, incluido lo bloqueado y las OT que nadie trabaja. Corregir una recogida enviada mientras el mensajero no haya empezado | La fecha, las recogidas de días anteriores sin cerrar (si hay), lo enviado hoy (tarjetas) y lo pendiente con tres cifras: pendientes, con alerta y LT pendientes | **Mandar a recoger (N)**, que aparece al marcar |
| **Solo consulta** (puede ver, no enviar ni cambiar) | Ver qué salió hoy y qué falta | Lo mismo, sin casillas ni acciones | ninguna |
| **Líder de logística** | No participa: Operaciones elige el mensajero (decisión de David, anexo A) | — | — |

En una frase: **«Hoy» muestra lo enviado y lo que falta por enviar, y la única acción fuerte es mandar a recoger lo marcado, con su mensajero.**

---

## 2. Dónde vive y cómo encaja en el bloque 5

- Es una **pestaña nueva, «Hoy»**, la **primera** de la consola de Logística y la que se abre por defecto. Usa la misma cabecera (`PageHeaderCard` «Logística»), la misma barra `Pestanas` y el mismo patrón de permisos por función: sin la función de ver las recogidas, la pestaña no aparece (igual que hoy con «LT pendientes»).
- **Bloque 1:** «Hoy» convive con las siete pestañas actuales: Trámites · Viajes · Entregas · Actas · Viajes adicionales · LT pendientes · Motivos de llegada.
- **Bloque 5:** la barra pasa a «Hoy · En camino · En FLIT · Entregas · Historial» y **el contenido de «Hoy» no cambia**. En la maqueta se ve con `&consola=etapas`.
- La pestaña **no lleva contador** en la barra: las cifras están dentro.
- **No se construye vista del líder** (anexo A). En la maqueta, `rol=lider` solo muestra un aviso para la revisión.

La alternativa (una página propia) está en el §14, D-UX-1.

---

## 3. Reglas de negocio que la pantalla respeta

| Regla | Origen | Cómo se ve |
|---|---|---|
| Entra a «Pendientes» **solo lo aprobado de compañías con logística activa**, al momento. No hay hora de corte | v2 (cambio 1) | La cabecera no habla de horas; el vacío dice «aparece aquí al momento» |
| Un ítem **por documento**: licencia de tránsito y, si el tipo de trámite lo pide, la placa. El tipo de trámite decide los documentos y no se elige aquí | Dec. 4 y 8 | Una fila por documento. El filtro «Documento» solo se pinta si hay de los dos tipos (hoy casi todo es licencia) |
| **Varias recogidas al día.** Cada envío es «Recogida N · hora», con numeración del día que no se reutiliza | v2 (cambio 2) | Tarjetas en «Recogidas enviadas hoy» |
| **Lo enviado sale de «Pendientes»** | v2 (cambio 3) | Desaparece de la lista; aparece la tarjeta y sale el toast |
| Lo que no se envía, y lo aprobado después de un envío, **sigue pendiente para la siguiente recogida**, con sus días contados y sin marca «Nuevo» | v2 (cambios 2 y 7) | Fila normal, chip «Día 1» |
| **Espera en días hábiles** (lunes a viernes, menos los festivos que marca Operaciones). Alerta desde el umbral (3 por defecto, parámetro) | v2 (cambio 7) | Chip «Día 1» (`neutral`) · «Día 2» (`warning`) · «Día 3 · alerta» (`danger`) y cifra «Con alerta» |
| **Un mensajero solo recoge documentos de compañías de su proveedor.** OT = organismo × proveedor | ADR-0039 | En el modal, cada OT de otro proveedor queda en conflicto hasta tener un mensajero de su proveedor o hasta que se desmarquen sus registros. «OT» se muestra como «Tránsito de Loma Verde · Logística Andina» |
| **Una OT nunca tiene dos mensajeros:** el mensajero se asigna por OT | ADR-0062 §13 · v2.1 c | Las filas de una OT comparten mensajero en el conflicto; la excepción también es por OT |
| **Operaciones elige el mensajero** al mandar a recoger, con el último usado preseleccionado. Una OT de su proveedor puede ir con otro mensajero como excepción | v2 (cambio 9) · v2.1 a | Modal del mensajero y su lista «OT de <proveedor>» |
| **Sin confirmación del líder** | v2 (cambio 11) · v2.1 d | No hay vista del líder |
| Después de enviar se puede **cambiar el mensajero, devolver documentos o liberar una OT** mientras el mensajero no haya empezado. En el bloque 1 siempre se puede: la señal «el mensajero empezó» llega con el bloque 2. Una OT cerrada conserva sus documentos | D2 · v2.1 g y j | «Cambiar mensajero», «Devolver a pendientes» (sin motivo) y «Liberar OT» (con motivo) |
| **Recogida sin documentos:** si se devuelven todos sus documentos o se liberan todas sus OT, queda «Anulada» y su número no se reutiliza | v2.1 g · ADR-0062 §16 | Chip «Anulada» en la tarjeta |
| **OT que nadie trabaja** ([OT-ABIERTA]): alerta desde el día hábil siguiente al envío. La libera Operaciones a mano, con motivo; no hay liberación automática | v2.1 j · diseño técnico §3.6 | Sección «Recogidas de días anteriores sin cerrar» con el chip «Sin cerrar · alerta», y «Liberar OT» en «Ver documentos». El aviso en la campana es del bloque 5 |
| **Compañía con la logística encendida y sin proveedor de logística:** ningún mensajero puede recoger sus documentos. Quedan bloqueados, cuentan en «Con alerta» y no se pueden mandar a recoger; sí pueden pasar al cliente o al correo. Se desbloquean al asignarle un proveedor | v2.1 i · ADR-0062 §15 · RN-PLOGC-1 | Chip «Bloqueado · sin proveedor», aviso sobre las cifras y, al agrupar por OT, grupo «Sin OT» |
| **Lo gestiona el cliente** (in-house): motivo obligatorio. Sale de FLITO: sin tramo, cobro ni alerta. Uno o varios documentos con un mismo motivo, que queda en cada uno | Dec. 2 y 17 · v2 (selección múltiple) · v2.1 f | Diálogo con motivo y bloque «Los gestiona el cliente». Se deshace con «Volver a pendientes» **mientras el trámite siga esperando el documento**, sin límite de tiempo |
| **Llega por correo a FLIT**: sigue en FLITO como tramo organismo → FLIT sin mensajero. El costo real se digita al recibir | Dec. 2 y 16 | Bloque «Llegan por correo a FLIT». Lo marcado a mano puede volver a pendientes |
| Organismos **fuera de ruta** (`logistica_en_ruta = false`) | «Recogida del día» | Bloque de correo, «Organismo fuera de ruta» |
| Lo de correo **no suma** a «Con alerta» | D6, decidido por David (v2.1 h) | Sin chip de espera en el bloque de correo |

---

## 4. La pestaña de Operaciones

### 4.1 Escritorio (≥ lg), con dos recogidas enviadas

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ (ícono) Logística                                                                            │
│ Trámites aprobados a la espera de su licencia de tránsito: de la recogida en el organismo a  │
│ la entrega firmada.                                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
  Hoy │ Trámites 1.204 │ Viajes 12 │ Entregas │ Actas 3 │ Viajes adicionales │ LT pendientes 2 │ Motivos…
  ━━━
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Recogidas del lunes 14 de diciembre                                               (h2)       │
│ Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»:   │
│ cada envío es una recogida, con su mensajero. Puede mandar varias en el día.                 │
└──────────────────────────────────────────────────────────────────────────────────────────────┘

 Recogidas enviadas hoy · 2                                                        (h2)
┌─────────────────────────────────────────────┐ ┌─────────────────────────────────────────────┐
│ Recogida 1 · 9:10 a. m.   (h3)    ◖Enviada  │ │ Recogida 2 · 11:40 a. m.  (h3)    ◖Enviada  │
│ 25 documentos · 4 organismos · Envió        │ │ 8 documentos · 3 organismos · Envió         │
│ Operador Demo                               │ │ Operador Demo                               │
│ ─────────────────────────────────────────── │ │ ─────────────────────────────────────────── │
│ Ana Prueba · Logística Andina               │ │ Bruno Ejemplo · Logística Andina            │
│ 7 documentos: Tránsito de Loma Verde, …     │ │ 8 documentos: Tránsito de Loma Verde, …     │
│ Carla Muestra · Mensajería del Valle        │ │                                             │
│ 16 documentos: Tránsito de Loma Verde, …    │ │                                             │
│ Elena Ficticia · Envíos del Norte           │ │                                             │
│ 2 documentos: Tránsito de Loma Verde y …    │ │                                             │
│ (Ver documentos) (Cambiar mensajero)        │ │ (Ver documentos) (Cambiar mensajero)        │
└─────────────────────────────────────────────┘ └─────────────────────────────────────────────┘

 Pendientes                                                                         (h2)
┌────────────────────────────┐ ┌────────────────────────────┐ ┌────────────────────────────┐
│ Pendientes                 │ │ Con alerta       (naranja) │ │ LT pendientes de trámite   │
│ 33                         │ │ 3                          │ │ 2                          │
│ en 8 OT · n vienen de días │ │ llevan 3 días hábiles o    │ │ ( Ver LT pendientes )      │
│ anteriores                 │ │ más esperando (Ver cuáles) │ │                            │
└────────────────────────────┘ └────────────────────────────┘ └────────────────────────────┘
 Compañía       OT            Creación del trámite   Alerta        Agrupar por
 [Todas     ▾]  [Todas    ▾]  [Cualquier fecha ▾]    [Todos    ▾]  [Compañía ▾]  (Limpiar filtros)

 33 documentos pendientes, en 8 OT. Marque los que se recogen.               (Seleccionar los 33)
   ── con algo marcado, en su lugar va la barra de lote (sticky, la de BarraTablaTramites) ──
 ┌────────────────────────────────────────────────────────────────────────────────────────────┐
 │ 3 seleccionados  (Mandar a recoger (3)) (Lo gestiona el cliente (3)) (Llega por correo a   │
 │ FLIT (3))                                          Seleccionar los 33 · Limpiar selección   │
 └────────────────────────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ▾ Concesionario Muestra S.A. (9)                                                      (h3)   │
│   Mensajería del Valle · Todo está en su primer día                                          │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ [☐] PLACA     TRÁMITE                  DOCUMENTO             OT                     ESPERA    │
│ [☐] [ZZA 115] Matrícula inicial        Licencia de tránsito  Tránsito de Valle Claro ◖Día 1 [⋮]│
│               48240 · creado el 9 dic.                       Mensajería del Valle            │
│  …                                                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
   (un grupo por compañía, en orden alfabético; dentro, más días primero)
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ▸ Llegan por correo a FLIT (2)                                                        (h2)   │
│   No van con el mensajero: se reciben en FLIT. Organismos fuera de ruta y lo que usted marque│
└──────────────────────────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ▸ Los gestiona el cliente (1)       ← solo si hay algo                                (h2)   │
│   Salen de FLITO: no van en ninguna recogida ni generan viaje o cobro. Puede volverlos a     │
│   pendientes mientras el trámite siga esperando el documento.                                │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Celular (360–390 px)

```
┌───────────────────────────────┐
│ ≡  flit             🔍 ◐ (OD) │  ← barra del shell
├───────────────────────────────┤
│ (ícono) Logística …           │
│ Hoy │ Trámites │ Viajes │ En…→│  ← la barra de pestañas se desliza
├───────────────────────────────┤
│ Recogidas del lunes 14 de     │
│ diciembre                     │
│ Lo aprobado entra solo a …    │
├───────────────────────────────┤
│ Recogidas enviadas hoy · 2    │
│ ┌───────────────────────────┐ │
│ │ Recogida 1 · 9:10 a. m.   │ │  ← tarjetas apiladas, una por fila
│ │              ◖Enviada     │ │
│ │ 25 documentos · 4 organ…  │ │
│ │ Ana Prueba · Logística A… │ │
│ │ (Ver documentos)          │ │
│ │ (Cambiar mensajero)       │ │
│ └───────────────────────────┘ │
├───────────────────────────────┤
│ Pendientes                    │
│ [Pendientes 2] [Con alerta 0] │  ← las tres cifras se apilan (Nota N6)
│ [LT pendientes de trámite 2]  │
│ ( ▼ Filtros )                 │  ← FiltrosPlegables: los campos se abren en bloque
│ 2 documentos pendientes, en 2 │
│ OT. Marque los que se recogen.│
│ ( Seleccionar los 2 )         │
│ ▸ Concesionario Muestra (1)[☐]│  ← grupos plegados; la casilla del grupo va en el
│   Mensajería del Valle · …    │    encabezado porque la tabla en tarjetas no tiene thead
│ ▸ Renting Ejemplo S.A.S. (1)[☐]│
│ ▸ Llegan por correo a FLIT (2)│
└───────────────────────────────┘
  Al abrir un grupo, cada documento es una tarjeta (modo tarjeta de DataTable) con su casilla
  «Seleccionar», la placa como título y el ⋮ a la derecha.
```

### 4.3 Orden y contenido

1. **Cabecera** (`FlitCard`): `h2` «Recogidas del lunes 14 de diciembre» (día de la semana y fecha largos, sin año) y una línea que dice qué se hace aquí. **Sin chip y sin primaria**: el estado de cada envío vive en su tarjeta y la primaria aparece al marcar.
2. **Avisos persistentes** bajo la cabecera, cuando aplican: otro usuario envió (`InlineAlert` `info`) y «No se pudo actualizar» (`AvisoNoActualizado`).
3. **«Recogidas de días anteriores sin cerrar · N»** (`h2` y la rejilla de tarjetas del §6), **solo** si el API trae recogidas de días anteriores con alguna OT sin cerrar ([OT-ABIERTA], v2.1 j). Va antes de lo de hoy porque es lo más viejo:
   - Debajo del `h2`, la línea «Tienen alguna OT que el mensajero no ha cerrado. Si nadie la va a trabajar, libérela desde «Ver documentos»: sus documentos vuelven a pendientes.». En solo consulta, solo la primera frase.
   - La tarjeta lleva la fecha en el título («Recogida 2 · viernes 11 de diciembre, 4:10 p. m.») y el chip `danger` «Sin cerrar · alerta». La alerta empieza el día hábil siguiente al envío y la marca el API. Mientras no la marque (por ejemplo, un sábado con una recogida del viernes), el chip es `warning` «Sin cerrar».
   - Una recogida que se anula (se liberaron o se devolvieron todos sus documentos) sale de la sección. Si la sección queda vacía, desaparece.
4. **«Recogidas enviadas hoy · N»** (`h2` y rejilla de `FlitCard`, una por recogida y en orden de envío). Sin envíos todavía, en su lugar va una `FlitCard` con «Todavía no ha enviado ninguna. Cada envío aparece aquí como una recogida, con su hora, su mensajero y sus documentos.». Detalle de la tarjeta en el §6.
5. **«Pendientes»** (`h2` con `tabIndex={-1}`, que también es el destino de foco de reserva):
   - **Aviso de bloqueados** ([SIN-PROVEEDOR], v2.1 i): `InlineAlert` `warn` con `titulo` y `accion`, justo bajo el `h2` y antes de las cifras, solo si hay documentos bloqueados.
     - Título: «2 documentos bloqueados: su compañía no tiene proveedor de logística». Con varias compañías: «sus compañías no tienen».
     - Texto: «Distribuidora Ficticia S.A.S. tiene la logística encendida, pero no tiene proveedor de logística: ningún mensajero puede recoger sus documentos. Asígnele uno en «Clientes y proveedores» y podrá mandarlos a recoger, con sus días contados.». Con varias: «… tienen la logística encendida, pero no tienen…» y «Asígneles uno…». Con un documento: «mandarlo».
     - Acción: «Ir a Clientes y proveedores» (`flitBtnSecondarySm`), que navega a `/clients` (Nota N17). Va **debajo del texto**, dentro del aviso, y no en la prop `accion` (Nota N20).
     - Sin acceso a esa página (`hasPage('clients')`), no hay botón y el texto termina en «Pídale a quien administra «Clientes y proveedores» que le asigne uno.» (con varias, «que les asigne uno»). En la maqueta, esa variante se ve añadiendo `&clientes=0` a la vista `sin-proveedor`.
   - **Tres cifras** (`KpiCard`), calculadas sobre **todo** lo pendiente, no sobre lo filtrado:
     - «Pendientes»: pie «en 8 OT · 3 vienen de días anteriores». Con bloqueados: «en 8 OT y 2 sin proveedor · 11 vienen de días anteriores». En 0: «nada por enviar».
     - «Con alerta»: lo que llega al umbral de días hábiles **más** lo bloqueado. Va en naranja (`pendiente`) cuando es mayor que 0, con el botón «Ver cuáles», que aplica el filtro Alerta.
       - Pie: «llevan 3 días hábiles o más esperando» (solo por días), «bloqueados: sin proveedor de logística» (solo bloqueados; con uno, «bloqueado: …») o «3 por días hábiles · 2 sin proveedor» (los dos).
       - En 0, el pie es «nada llega a 3 días hábiles» y no hay botón.
     - «LT pendientes de trámite»: el conteo de `useLtPendientes`, con «Ver LT pendientes», que abre esa pestaña. Sin la función que resuelve LT, no se pinta. En la barra del bloque 5 va sin botón, con el pie «por asignar trámite».
   - **Barra de filtros** (`FiltrosPlegables modo="linea"` con `CampoFiltro`, una sola altura h-10 y `flex-wrap`):
     - Compañía (multi; «Todas»; cada opción con su conteo de pendientes).
     - OT (multi; «Todas»; «Tránsito de Loma Verde · Logística Andina (5)»; solo las OT con pendientes). Lo bloqueado no tiene OT y no figura aquí.
     - Creación del trámite (fechas; «Cualquier fecha»).
     - Documento (única: «Todos» · «Licencia de tránsito (n)» · «Placa (n)»). **Solo** si hay pendientes de los dos tipos o si ya se está filtrando por él.
     - Alerta (única: «Todos» · «Con alerta (3)»). Incluye lo bloqueado.
     - Agrupar por (única: Compañía · OT · Ninguno; empieza en Compañía; nombre accesible «Agrupar por: Compañía»).
     - «Limpiar filtros» (`GradientButton` `ghost`), solo con algún filtro activo. «Agrupar por» no cuenta como filtro.
     - **Cambiar un filtro vacía la selección**, para no actuar sobre filas que ya no se ven (D-UX-5).
   - **Línea de estado o barra de lote** (§4.4).
   - **Grupos** (`FlitAcordeon nivel={3}`):
     - Con «Agrupar por: Compañía», en orden alfabético.
       - `resumen`: «Mensajería del Valle · 2 de días anteriores · 1 con alerta». La primera parte es el proveedor de la compañía y las partes en 0 no se escriben.
       - Si todo es del primer día: «Todo está en su primer día». Con el filtro Alerta: «2 con alerta».
       - Una compañía sin proveedor: «Sin proveedor de logística · 2 bloqueados», sin la parte del proveedor.
     - Con «OT», un grupo por OT («Tránsito de Loma Verde · Logística Andina») con el mismo resumen sin proveedor. Al final va el grupo **«Sin OT»** con lo bloqueado («Sin proveedor de logística · 2 bloqueados»).
     - Con «Ninguno», una sola tabla sin acordeones.
     - Abiertos en escritorio y **plegados en celular** (< 768 px). Al elegir el filtro Alerta se abren los grupos que tienen alertas.
     - `accion`: **solo** la casilla «seleccionar todo» del grupo, y solo por debajo de lg (§4.4).
   - **Tabla de pendientes** (`DataTable` con `seleccion` y `filaMarcada`). Columnas:
     - casilla;
     - Placa;
     - Trámite («Traspaso» y, debajo, «48231 · creado el 8 dic.» en tinta secundaria);
     - Documento;
     - [Compañía];
     - [OT, en dos líneas: organismo y proveedor; lo bloqueado lleva el organismo y «Sin proveedor»];
     - Espera (chip de días; lo bloqueado lleva en su lugar el chip `danger` «Bloqueado · sin proveedor»);
     - ⋮.
     
     Lo que ya dice el grupo no se repite: agrupando por compañía no hay columna Compañía, y agrupando por OT no hay columna OT. Orden: lo bloqueado primero, luego más días, luego placa, y la licencia antes que la placa.
   - ⋮ de la fila (`MenuFila`): «Lo gestiona el cliente…» · «Llega por correo a FLIT». Lo bloqueado tiene las dos.
6. **«Llegan por correo a FLIT»** (`FlitAcordeon nivel={2}`, plegado por defecto, con `cantidad`). Reúne los organismos fuera de ruta **y** lo que Operaciones marcó como correo.
   - Columnas: casilla · Placa · Trámite · Documento · Compañía · Organismo · Por qué · ⋮.
   - «Por qué» dice «Organismo fuera de ruta» o «Marcado por Operador Demo, 8:20 a. m.». Si no fue hoy, lleva la fecha: «Marcado por Operador Demo, 11 dic., 4:05 p. m.».
   - El ⋮ ofrece «Volver a pendientes» (solo en lo marcado a mano) y «Lo gestiona el cliente…».
   - Sin chip de espera (D6). Si está vacío, no se pinta. Con el filtro Alerta se oculta.
7. **«Los gestiona el cliente»** (`FlitAcordeon nivel={2}`, plegado por defecto). Lo que pasó al cliente y sigue esperando su documento, también de días anteriores, porque se puede volver a pendientes sin el límite del mismo día (v2.1 f). Cuánto se ve sin filtrar lo decide el API (Nota N18).
   - Columnas: casilla · Placa · Trámite · Documento · Compañía · Organismo · Motivo · botón «Volver a pendientes».
   - «Motivo» lleva el texto entre comillas (««El cliente lo recoge con su propio mensajero»») y, debajo, «Operador Demo, 8:19 a. m.», o «Operador Demo, 11 dic., 4:05 p. m.» si no fue hoy.
   - Si está vacío, no se pinta. Con el filtro Alerta se oculta.

### 4.4 Selección y barra de lote

- **Casillas** en las filas de pendientes, de correo y del cliente, con nombre accesible «Seleccionar la licencia de ZZA 101». La de la cabecera de cada tabla marca o desmarca **solo sus filas**: la selección es una sola para toda la página.
- **Casilla del grupo** en el encabezado del acordeón (`accion`), **solo < lg**, porque ahí la tabla pasa a tarjetas y no tiene cabecera. Su nombre accesible es «Seleccionar los 9 documentos de Concesionario Muestra S.A.».
- **Sin selección:** la línea de estado `role="status"` «33 documentos pendientes, en 8 OT. Marque los que se recogen.» (con filtros: «Se ven 5 de 33 documentos pendientes.»), y a la derecha «Seleccionar los 33» (`GradientButton` secundario `sm`), que marca **lo visible**.
- **Con selección**, la línea se sustituye por la **barra de lote**: el patrón `.barra-tabla` de `BarraTablaTramites`, opaca y sticky, que solo existe con selección.
  - A la izquierda, «3 seleccionados» (`aria-live="polite"`).
  - Acciones; la que no aplica a lo marcado no se pinta:
    - **«Mandar a recoger (3)»**: primaria; aplica a los pendientes que no están bloqueados y **abre el modal del mensajero en un clic** (§5). Si todo lo marcado está bloqueado, no se pinta.
    - «Lo gestiona el cliente (3)»: aplica a pendientes (también los bloqueados) y correo; abre el diálogo con motivo.
    - «Llega por correo a FLIT (3)»: aplica a pendientes (también los bloqueados); es inmediata.
    - «Volver a pendientes (1)»: aplica a lo del cliente y al correo marcado a mano; es inmediata.
  - A la derecha, «Seleccionar los 33» (si quedan visibles sin marcar) y «Limpiar selección» (`ghost`).
  - **Conteo de cada acción:** «(3)» si aplica a todo lo marcado y «(3 de 4)» si lo marcado mezcla bloques o incluye bloqueados. Debajo aparece una línea que lo explica:
    - Bloques mezclados: «De los 4 marcados: 3 pendientes y 1 por correo. Cada acción dice a cuántos aplica.».
    - Con bloqueados: «De los 4 marcados: 3 pendientes y 1 bloqueado. Cada acción dice a cuántos aplica; el bloqueado no se puede mandar a recoger.» (con varios, «los bloqueados no se pueden»).
    - Todo lo marcado bloqueado (no hay «Mandar a recoger»): «El marcado está bloqueado: no se puede mandar a recoger hasta que su compañía tenga proveedor de logística.» o «Los 2 marcados están bloqueados: no se pueden mandar a recoger hasta que su compañía tenga proveedor de logística.».
- Mientras responde una acción del lote, las acciones de la barra quedan deshabilitadas y las filas afectadas, ocupadas.

---

## 5. «Mandar a recoger»: el modal del mensajero

Lo abre «Mandar a recoger (N)» de la barra de lote, **directo y en un clic**. «Cambiar mensajero» de una tarjeta abre el mismo modal en modo cambio (§6).

`FlitModal` `wide` (`max-w-2xl`), `icono="empresas"`. Antetítulo «Recogida 3 · lunes 14 de diciembre» y título «Mandar a recoger». El número es el que tendrá la recogida; las recogidas de días anteriores no cuentan.

**El mensajero se asigna por OT** (organismo × proveedor, ADR-0039): una OT nunca tiene dos mensajeros (ADR-0062 §13).
- Arriba se elige el mensajero para toda la recogida.
- Las OT de su proveedor van con él, salvo que se cambie una como excepción (§5.1).
- Las OT de otro proveedor necesitan un mensajero de su proveedor (§5.2).

### 5.1 Caso a: todo es del proveedor del mensajero

```
┌───────────────────────────────────────────────────────────────┐
│                           (ícono)                          ✕  │
│              Recogida 1 · lunes 14 de diciembre               │
│                      Mandar a recoger                         │
│ Van 3 documentos de 2 OT. Lo que no está marcado sigue        │
│ pendiente para la siguiente recogida.                         │
│                                                               │
│ Mensajero para toda la recogida                               │
│ [ Ana Prueba · Logística Andina                ▾]             │
│ Es el último que usó.                                         │
│ ┌───────────────────────────────────────────────────────────┐ │
│ │ ✓ Ana Prueba (Logística Andina) puede recoger los 3       │ │  InlineAlert ok
│ │   documentos: todos son de compañías que trabajan con     │ │
│ │   Logística Andina.                                       │ │
│ └───────────────────────────────────────────────────────────┘ │
│ ▸ OT de Logística Andina (2)                          (h3)    │  FlitAcordeon nivel 3, plegado
│   Las 2 van con Ana Prueba. Puede cambiar el mensajero de     │
│   una OT como excepción.                                      │
├───────────────────────────────────────────────────────────────┤  ← pie fijo (D-UX-4)
│ Sale Ana Prueba con 3 documentos.                             │
│                        ( Cancelar ) ( Mandar a recoger (3) )  │
└───────────────────────────────────────────────────────────────┘
```

Con la excepción desplegada (vista `enviar-excepcion`), la OT de Puerto Arena va con Bruno Ejemplo y la de Valle Claro sigue con Ana Prueba:

```
│ Mensajero para toda la recogida                                               │
│ [ Ana Prueba · Logística Andina                ▾]                             │
│ Es el último que usó.                                                         │
│ ┌───────────────────────────────────────────────────────────────────────────┐ │
│ │ ✓ Los 3 documentos son de compañías que trabajan con Logística Andina: no │ │  InlineAlert ok
│ │   hay nada por resolver.                                                  │ │
│ └───────────────────────────────────────────────────────────────────────────┘ │
│ ▾ OT de Logística Andina (2)                                         (h3)     │  desplegada
│   Con otro mensajero: Tránsito de Puerto Arena (Bruno Ejemplo). La otra va    │
│   con Ana Prueba.                                                             │
│ ┌───────────────────────────────────────────────────────────────────────────┐ │
│ │ Tránsito de Puerto Arena      [ Bruno Ejemplo                        ▾]   │ │  un select por OT
│ │ 2 documentos                                                              │ │
│ ├───────────────────────────────────────────────────────────────────────────┤ │
│ │ Tránsito de Valle Claro       [ Ana Prueba (el de toda la recogida)  ▾]   │ │
│ │ 1 documento                                                               │ │
│ └───────────────────────────────────────────────────────────────────────────┘ │
├───────────────────────────────────────────────────────────────────────────────┤
│ Salen 2 mensajeros: Bruno Ejemplo con 2 documentos y Ana Prueba con 1.        │
│                                        ( Cancelar ) ( Mandar a recoger (3) )  │
└───────────────────────────────────────────────────────────────────────────────┘
```

### 5.2 Caso b: hay documentos de compañías de otro proveedor

```
│ Van 9 documentos de 7 OT. Lo que no está marcado sigue pendiente para la siguiente recogida. │
│ Mensajero para toda la recogida                                                              │
│ [ Ana Prueba · Logística Andina                ▾]                                            │
│ Es el último que usó.                                                                        │
│ ▸ OT de Logística Andina (2) · Las 2 van con Ana Prueba. Puede cambiar el mensajero de una   │
│   OT como excepción.                                                                         │
│                                                                                              │
│ Mensajería del Valle · 4 documentos                                                    (h3)  │
│ ┌──────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ ⚠ 4 documentos son de compañías que trabajan con Mensajería del Valle. Ana Prueba        │ │  warn
│ │   (Logística Andina) no puede recogerlos. Elija un mensajero de Mensajería del Valle o   │ │
│ │   desmárquelos para no incluirlos en esta recogida.                                      │ │
│ └──────────────────────────────────────────────────────────────────────────────────────────┘ │
│ Elegir mensajero de Mensajería del Valle para los 4 marcados                                 │
│ [ Elija un mensajero                           ▾]                                            │
│ Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa  │
│ OT.                                                                                          │
│ [☑] DOCUMENTO                OT Y COMPAÑÍA                MENSAJERO DE LA OT                 │
│ [☑] [ZZC 318]                Tránsito de Loma Verde       [ Elija un mensajero    ▾]         │  aria-invalid
│     Licencia de tránsito ·   Flota Demo S.A.S.                                               │
│     Traspaso 48238                                                                           │
│ [☑] [ZZD 402] …              Tránsito de Santa Brisa      [ Elija un mensajero    ▾]         │
│ [☑] [ZZA 107] …              Tránsito de Valle Claro      [ Elija un mensajero    ▾] ┐       │  misma OT:
│ [☑] [ZZA 115] …              Tránsito de Valle Claro      [ Elija un mensajero    ▾] ┘       │  un solo valor
│                                                                                              │
│ Envíos del Norte · 2 documentos       (mismo patrón; sin línea de ayuda: una fila por OT)    │
├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ Faltan 5 OT por resolver: elija un mensajero de su proveedor o desmarque sus documentos.     │
│                                          ( Cancelar ) ( Mandar a recoger (9) ) deshabilitado │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.3 Caso b resuelto

- **Mensajería del Valle:** con «Elegir mensajero de Mensajería del Valle para los 4 marcados» se eligió Carla Muestra para sus 3 OT. El aviso pasa a `ok`: «Listo: los 4 van con Carla Muestra.».
- **Envíos del Norte:**
  - La OT de ZZF 601 va con Elena Ficticia, elegida en el select de su fila.
  - ZZF 604 está **desmarcado** con su casilla. La celda del mensajero dice «Desmarcado: sigue en pendientes».
  - El aviso: «Listo: 1 va con Elena Ficticia y 1 desmarcado sigue en pendientes.».
- **Intro:** «Van 8 documentos de 6 OT. …».
- **Pie:** «Salen 3 mensajeros: Carla Muestra con 4 documentos, Ana Prueba con 3 y Elena Ficticia con 1.» y **«Mandar a recoger (8)» habilitado**. Detrás, la barra de la página ya dice «8 seleccionados».

### 5.4 Reglas de la interacción

1. **«Mensajero para toda la recogida»** (`<select>` nativo con `flitInp`, en un contenedor `max-w-[26rem]`):
   - Opciones: **todos** los mensajeros activos, como «Ana Prueba · Logística Andina», ordenados por proveedor y luego por nombre. Primera opción «Elija un mensajero».
   - Preselección: el último usado por Operaciones (en cualquier recogida). Ayuda debajo: «Es el último que usó.»; si se cambia, «El último que usó fue Bruno Ejemplo.».
   - Si el último usado ya no está activo, el select abre vacío con la ayuda «El último que usó, Bruno Ejemplo, ya no está activo: elija otro mensajero.». Este caso **no** está en la maqueta.
2. **Cada OT marcada toma su mensajero así:**
   - **OT del proveedor del de arriba:** va con él, salvo excepción (regla 3). Si todo es de ese proveedor (caso a), sale el aviso `ok` y la primaria queda habilitada.
   - **OT de otro proveedor:** queda **en conflicto** (caso b). Va en una sección por proveedor (`h3` «Mensajería del Valle · 4 documentos»), en el orden fijo de proveedores. Las secciones solo listan lo que está en conflicto.
3. **Excepción por OT** (v2.1 a), en la lista plegada «OT de Logística Andina» (`FlitAcordeon nivel={3}`, con `cantidad` = número de OT):
   - Aparece con **2 OT o más** del proveedor del de arriba; con una, basta cambiar el de arriba. También aparece si esa única OT ya tiene excepción, para poder deshacerla. Pasa, por ejemplo, al volver a un mensajero de arriba de otro proveedor. Empieza plegada.
   - Si la lista desaparece con el foco dentro, porque se deshizo la única excepción, el foco va al select de arriba. Nunca `<body>`.
   - Plegada, el resumen dice cómo van las OT:
     - Sin excepciones: «Las 2 van con Ana Prueba. Puede cambiar el mensajero de una OT como excepción.».
     - Con excepciones: «Con otro mensajero: Tránsito de Puerto Arena (Bruno Ejemplo). La otra va con Ana Prueba.». Con varias que siguen al de arriba, «Las demás van con Ana Prueba.»; si no queda ninguna, la segunda frase no va.
   - Desplegada, una lista (`ul`, nombre accesible «Mensajero de cada OT de Logística Andina») con una fila por OT, en orden de ruta:
     - el organismo en negrita y, debajo, «2 documentos»;
     - un select con los mensajeros de ese proveedor, con nombre accesible «Mensajero de la OT Tránsito de Puerto Arena · Logística Andina». El de arriba aparece como «Ana Prueba (el de toda la recogida)».
   - Elegir otro mensajero convierte esa OT en excepción. Volver a elegir el de arriba la deshace, y desde ese momento la OT sigue al de arriba aunque se cambie.
   - Con alguna excepción, el aviso `ok` dice «Los 3 documentos son de compañías que trabajan con Logística Andina: no hay nada por resolver.» (con uno: «El documento es de una compañía que trabaja con Logística Andina: no hay nada por resolver.») y el pie cuenta cada mensajero.
4. **Cada sección en conflicto** tiene:
   - un aviso (`InlineAlert` `warn`) con el texto del §9, que pasa a `ok` cuando todas sus OT quedan resueltas;
   - la **acción de grupo**: el select «Elegir mensajero de Mensajería del Valle para los 4 marcados» («para el marcado» si es uno). Pone ese mensajero en **todas** las OT del grupo y muestra «Varios mensajeros» si sus OT tienen mensajeros distintos. No aparece si el proveedor no tiene mensajeros activos ni si todo el grupo está desmarcado;
   - la línea de ayuda «Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa OT.», **solo** si alguna OT del grupo tiene dos filas o más;
   - una `DataTable` con selección y las filas ordenadas por OT, en orden de ruta, para que las de una misma OT queden juntas. Columnas:
     - Documento: la placa y, debajo, «Licencia de tránsito · Traspaso 48222»;
     - OT y compañía: el organismo y, debajo, la compañía;
     - Mensajero de la OT.
5. **El select de cada fila es el de su OT** (v2.1 c):
   - Lista **solo los mensajeros de ese proveedor**, por nombre y sin repetir el proveedor, y lleva `aria-invalid` mientras falte.
   - Las filas de una misma OT **comparten el valor**: elegirlo en una lo cambia en todas. Es lo que explica la línea de ayuda, enlazada desde cada select con `aria-describedby`.
   - Nombre accesible: «Mensajero de la OT Tránsito de Valle Claro (la licencia de ZZA 107)».
6. **Desmarcar** = la **misma casilla** de la lista (David: «descartar» es desmarcar). Se desmarca **por registro**:
   - Lo desmarcado **no se envía** y **sigue pendiente** como estaba. No pasa nada más y el copy nunca dice «quitar».
   - Mientras a una OT en conflicto le quede un registro marcado, sigue necesitando un mensajero de su proveedor. Si se desmarcan todos sus registros, la OT deja de contar.
   - Al desmarcar se actualizan **el conteo del botón, el aviso del grupo, el resumen del pie y la barra de la página**, porque la selección es la misma.
   - Volver a marcarlo lo devuelve al envío, con el mensajero que tenga su OT.
   - Para desmarcar los N de un proveedor de una vez: la casilla de la cabecera de la tabla del grupo (≥ lg) o la casilla delante del título del grupo (< lg).
7. **Sin mensajeros activos en ese proveedor:**
   - El aviso pasa a «… con Envíos del Norte, que no tiene mensajeros activos. Desmárquelos para no incluirlos en esta recogida.».
   - La celda dice «Sin mensajeros activos» y no hay selects. La única salida es desmarcar.
8. **Cambiar el de arriba** recalcula qué OT están en conflicto. Si se elige a Carla Muestra (Mensajería del Valle), el conflicto pasa a ser Logística Andina y Envíos del Norte. Lo elegido a mano en cada OT, sea excepción o conflicto, se conserva.
9. **«Mandar a recoger (N)»** cuenta lo marcado y queda **deshabilitado** hasta que se cumpla todo esto: hay mensajero arriba, queda al menos un documento marcado y **cada OT con algo marcado** tiene un mensajero activo de su proveedor. El pie fijo (D-UX-4) siempre muestra el motivo, en tinta 1 y negrita (no en rojo, porque no es un error), enlazado con `aria-describedby`:
   - «Elija el mensajero para toda la recogida.»
   - «No queda nada marcado: marque al menos un documento.»
   - «Faltan 5 OT por resolver: elija un mensajero de su proveedor o desmarque sus documentos.» Con una OT: «Falta 1 OT por resolver: …». Con un solo documento por resolver, termina en «… o desmarque su documento.».
   - «Falta resolver 2 documentos: desmárquelos para no incluirlos en esta recogida.», cuando solo desmarcar resuelve. Con uno: «Falta resolver 1 documento: desmárquelo para no incluirlo en esta recogida.».
   - Sin motivo, el pie dice lo que va a salir, de más a menos documentos: «Sale Ana Prueba con 3 documentos.» o «Salen 3 mensajeros: Carla Muestra con 4 documentos, Ana Prueba con 3 y Elena Ficticia con 1.».
10. **Al mandar:**
    - El botón pasa a «Mandando…» (`aria-busy`) y el modal no se cierra mientras tanto (`cierreBloqueado`).
    - La petición lleva **un mensajero por OT**, y el API vuelve a validar el ADR-0039 (Nota N11).
    - **Si sale bien:**
      - el modal se cierra y lo enviado **sale de «Pendientes»**;
      - aparece la tarjeta «Recogida N · hora», sale el toast y el foco va al `h3` de la tarjeta nueva;
      - el de arriba pasa a ser el «último usado».
    - **Si falla**, el modal sigue abierto con lo elegido y un `InlineAlert` `danger` arriba. Reintentar es volver a pulsar.
11. **«Cancelar» o Escape** cierra sin mandar. Lo desmarcado dentro del modal **queda desmarcado** en la lista, porque es la misma selección (decidido, v2.1 h). El foco vuelve a «Mandar a recoger» de la barra.

---

## 6. Recogidas enviadas: tarjeta, «Ver documentos», «Liberar OT» y «Cambiar mensajero»

**Tarjeta** (`FlitCard` en rejilla de 1 / `md:` 2 / `xl:` 3 columnas):

- **Título:** `h3` «Recogida 1 · 9:10 a. m.», con `tabIndex={-1}` porque es el destino del foco tras enviar o cambiar. Si es de un día anterior, lleva la fecha: «Recogida 2 · viernes 11 de diciembre, 4:10 p. m.».
- **Chip** (`StatusChip`):
  - `success` «Enviada», si es de hoy;
  - `danger` «Sin cerrar · alerta», si es de un día anterior y tiene alerta. Mientras el API no la marque, `warning` «Sin cerrar» (§4.3);
  - `neutral` «Anulada».
- Línea «25 documentos · 4 organismos · Envió Operador Demo».
- Bajo un divisor, una entrada por mensajero, ordenada por proveedor y luego por nombre: «**Ana Prueba** · Logística Andina» y, debajo, «7 documentos: Tránsito de Loma Verde, Tránsito de Puerto Arena y Tránsito de Valle Claro». Los organismos van en orden de ruta.
- **Botones al pie:** «Ver documentos» y «Cambiar mensajero» (`flitBtnSecondarySm`).
  - Nombres accesibles: «Ver los documentos de la recogida 1» y «Cambiar el mensajero de la recogida 1». Si es de un día anterior: «… de la recogida 2 del viernes 11 de diciembre».
  - En solo consulta, solo «Ver documentos».
- **Anulada** (se devolvieron o se liberaron todos sus documentos):
  - chip `neutral` «Anulada» y la línea «Se devolvieron todos sus documentos · Envió Operador Demo», sin lista ni botones;
  - el número no se reutiliza;
  - si es de un día anterior, **sale** de su sección (§4.3).

**«Ver documentos»** (`Drawer`):

- Antetítulo «Enviada por Operador Demo» y título «Recogida 1 · 9:10 a. m.» (con la fecha si es de un día anterior).
- Intro, solo si puede cambiar: «Mientras el mensajero no haya empezado, puede devolver a pendientes un documento o, con «Liberar OT», todos los de una OT: siguen con sus días contados y puede mandarlos en la siguiente recogida.».
- Una sección por mensajero, con su `h3` «Ana Prueba · Logística Andina · 7 documentos». Dentro, **una caja por OT**, con el borde del kit y en orden de ruta:
  - **Encabezado:** `h4` «Tránsito de Loma Verde · 2 documentos» (el proveedor ya está en el `h3`) y, a la derecha, **«Liberar OT»** (`flitBtnSecondarySm`). Su nombre accesible es «Liberar la OT Tránsito de Loma Verde · Mensajería del Valle de la recogida 2 del viernes 11 de diciembre».
  - **Lista** (`ul`, nombre accesible «Documentos de la OT Tránsito de Loma Verde · Mensajería del Valle»). Cada documento lleva:
    - la placa;
    - «Licencia de tránsito · Traspaso 48213»;
    - la compañía;
    - el botón **«Devolver a pendientes»**, con nombre accesible «Devolver a pendientes la licencia de ZZA 101» y, mientras responde, «Devolviendo…».
- Es un botón por fila y **no** un ⋮: `MenuFila` se pinta por debajo del panel (Nota N1).
- Mientras responde una acción del panel, «Liberar OT» y «Devolver a pendientes» quedan deshabilitados.
- **Devolver un documento** (sin motivo, como hasta ahora):
  - El documento vuelve a «Pendientes» con sus días.
  - Toast «Licencia de ZZC 302 salió de la recogida 2 y volvió a pendientes.».
  - El foco pasa al «Devolver a pendientes» de la fila siguiente, **dentro del panel**.
  - Si era el último documento:
    - el panel se cierra y la recogida queda «Anulada»;
    - el toast añade « La recogida 2 quedó sin documentos y se anuló.»;
    - el foco va al `h3` de la tarjeta o, si la recogida era de un día anterior, al `h2` «Pendientes».
- Al cerrar el panel, el foco vuelve al `h3` de la tarjeta.
- En solo consulta, el panel no lleva intro ni botones.

**«Liberar OT»** (v2.1 j, [OT-ABIERTA]) devuelve a pendientes **todos** los documentos de una OT enviada que el mensajero no ha empezado. Sirve para la OT que nadie va a trabajar.

- Es un diálogo del kit (`FlitModal`, `icono="devolucion"`) **encima del panel**. El kit apila modales: Escape cierra solo el de arriba (Nota N19).
- Antetítulo «Recogida 2 · viernes 11 de diciembre, 4:10 p. m.» y título «Liberar OT».
- La OT en negrita, «Tránsito de Loma Verde · Mensajería del Valle», y debajo «2 documentos con Carla Muestra».
- Campo de texto de una línea «Motivo (obligatorio)», de hasta 300 caracteres, con el ejemplo «Ej.: nadie pudo ir al organismo». Sin `autoFocus` (Nota N19).
- **Texto de efecto**, enlazado al campo con `aria-describedby`:
  - «Sus 2 documentos vuelven a pendientes, con sus días contados, y Carla Muestra ya no los recoge.». Con uno: «Su documento vuelve a pendientes, con sus días contados, y Carla Muestra ya no lo recoge.».
  - Si es la única OT que le queda a la recogida, añade: « Es la única OT que le queda a la recogida 2: la recogida queda anulada.».
- **Botones:** «Cancelar» y la primaria «Liberar OT», deshabilitada mientras el motivo esté vacío (los espacios no cuentan). Mientras responde, «Liberando…» (`aria-busy`) y el diálogo no se cierra (`cierreBloqueado`).
- **Si falla**, el diálogo sigue abierto con el motivo escrito y el error en línea (`role="alert"`): «No pudimos liberar la OT. Inténtelo de nuevo: sus documentos siguen en la recogida.». Reintentar es volver a pulsar.
- **Si sale bien:**
  - el diálogo se cierra y los documentos vuelven a «Pendientes» con sus días;
  - toast «OT Tránsito de Loma Verde · Mensajería del Valle liberada: 2 documentos volvieron a pendientes.»;
  - el foco va a «Liberar OT» de la OT siguiente del panel o, si era la última de la lista, de la anterior.
- **Si era la única OT:**
  - la recogida queda «Anulada» y el panel se cierra;
  - el toast añade « La recogida 2 del viernes 11 de diciembre quedó sin documentos y se anuló.»;
  - el foco va al `h3` de la tarjeta si la recogida es de hoy, o al `h2` «Pendientes» si es de un día anterior, porque su tarjeta sale de la sección.
- El motivo queda en el historial de la OT (bloque 5). Devolver un documento suelto sigue sin pedir motivo.
- **Cancelar o Escape** cierra solo el diálogo, y el foco vuelve a «Liberar OT».
- **Con el bloque 2:** una OT que el mensajero ya empezó o cerró no muestra «Liberar OT» ni «Devolver a pendientes», y una OT cerrada conserva sus documentos. En el bloque 1 toda OT está «enviada», así que siempre se puede.

**«Cambiar mensajero»** (el modal del §5 en modo cambio):

- Antetítulo «Recogida 1 · 9:10 a. m.» y título «Cambiar mensajero».
- Intro: «Lleva 25 documentos de 8 OT. Puede cambiar el mensajero mientras no haya empezado la recogida; lo que desmarque vuelve a pendientes.».
- Abre con el mensajero de arriba de esa recogida y con el de cada OT:
  - las OT de su proveedor que van con otro aparecen como excepción en «OT de Logística Andina (3)»;
  - las secciones de otros proveedores aparecen ya resueltas.
- Resumen del pie en presente: «Van 3 mensajeros: Carla Muestra con 16 documentos, Ana Prueba con 7 y Elena Ficticia con 2.».
- Primaria **«Guardar cambios»** (mientras responde, «Guardando…»).
- Si no cambió nada, se cierra sin escribir.
- Al guardar:
  - toast «Recogida 2: cambios guardados.», y « 1 documento volvió a pendientes.» si desmarcó algo;
  - el foco va al `h3` de la tarjeta.

**Hasta cuándo** se puede devolver, liberar o cambiar (D2, decidido): mientras el mensajero no haya empezado. En el bloque 1 esa señal no existe, así que siempre se puede. Con el bloque 2, el API responde 409 y la pantalla lo dice (§8).

---

## 7. Excepciones por documento: correo y cliente

| Acción | Dónde | ¿Diálogo? | Efecto | Respuesta | Cómo se deshace |
|---|---|---|---|---|---|
| **Llega por correo a FLIT** | ⋮ de la fila de pendientes (también los bloqueados) · barra de lote | No, es inmediata | Pasa al bloque «Llegan por correo a FLIT» como «Marcado por Operador Demo, 8:20 a. m.» | La fila queda ocupada mientras responde el API. Toast «Licencia de ZZC 302: pasó a «Llegan por correo a FLIT».» (en lote: «3 documentos pasaron a «Llegan por correo a FLIT».») | «Volver a pendientes» en el ⋮ de esa fila o en la barra de lote |
| **Lo gestiona el cliente…** | ⋮ de pendientes (también los bloqueados) y de correo · barra de lote | Sí: motivo obligatorio, uno para todo el lote | Sale de FLITO: sin tramo, cobro ni alerta. Pasa a «Los gestiona el cliente» con su motivo | Toast «Licencia de ZZC 302: ahora la gestiona el cliente.» (en lote: «3 documentos: ahora los gestiona el cliente.») | «Volver a pendientes» (botón de la fila o barra de lote) mientras el trámite siga esperando el documento, sin el límite del mismo día (v2.1 f) |
| **Volver a pendientes** | Bloque de correo (solo lo marcado a mano) y bloque del cliente · barra de lote | No | Vuelve a «Pendientes» con sus días. Si es de un organismo fuera de ruta, vuelve a correo | Toast «Licencia de ZZC 314 volvió a pendientes.» (en lote: «2 documentos volvieron a pendientes.») | — |
| **Devolver a pendientes** | Panel «Ver documentos» de una recogida, en cada documento | No: sin motivo | Sale de la recogida y vuelve a «Pendientes» | §6 | Mandarlo en otra recogida |
| **Liberar OT** | Panel «Ver documentos» de una recogida, en cada OT | Sí: motivo obligatorio, de hasta 300 caracteres | Todos los documentos de la OT salen de la recogida y vuelven a «Pendientes» con sus días. Si era su única OT, la recogida queda «Anulada» | «Liberando…» y el toast del §6 | Mandarlos en otra recogida |

Reglas:

- **Las acciones no son optimistas:** la fila queda ocupada hasta que responde el API. Eso es `opacity-60`, un girador en lugar del ⋮ y el botón deshabilitado con `aria-busy`. Si falla, la fila sigue donde estaba y sale `toastError` con «Reintentar».
- **Foco cuando una fila sale de una lista:**
  - va al ⋮ (o al botón) de la fila siguiente; si era la última, al de la anterior;
  - si el grupo quedó vacío, a la línea de estado de la lista;
  - el destino de reserva es el `h2` «Pendientes». Nunca `<body>`.
- Un grupo que se queda sin documentos desaparece: no queda un acordeón vacío.
- **Lo bloqueado** (compañía sin proveedor de logística) puede pasar al correo o al cliente, pero no se manda a recoger. Sobre el correo, ver la Nota N18.
- **Diálogo «Lo gestiona el cliente»** (`FlitModal`, `icono="empresas"`):
  - Con un documento: antetítulo «Licencia de tránsito · ZZA 107» y la línea «Flota Demo S.A.S. · Trámite 48231 · Tránsito de Valle Claro».
  - Con varios: antetítulo «3 documentos» y la lista (placa, documento, compañía y trámite), con su propio scroll si es larga.
  - `textarea` «Motivo (obligatorio)» con el ejemplo «Ej.: el cliente lo recoge con su propio mensajero». Sin `autoFocus`: el kit enfoca el diálogo y, al cerrarlo, devuelve el foco a quien lo abrió (Nota N19).
  - Texto de efecto (§9) y primaria «Marcar como gestión del cliente» o «Marcar como gestión del cliente (3)», deshabilitada sin motivo. Mientras responde, «Guardando…».
  - Si falla, el error va en línea con `role="alert"` y el diálogo sigue abierto.
- **Solo consulta:** no se pintan casillas, ⋮, barra de lote, «Cambiar mensajero», «Devolver a pendientes», «Liberar OT» ni el botón del aviso de bloqueados. La línea de la cabecera cambia (§9).

---

## 8. Los cuatro estados y los caminos tristes

| Situación | Qué se ve | Copy | Acción |
|---|---|---|---|
| **Cargando** | Esqueleto de **esta** estructura: cabecera, dos tarjetas, tres cifras, barra de filtros y tres encabezados de grupo (`kit-esqueleto`, `role="status"`, `aria-busy`, `aria-label="Cargando las recogidas"`) | — | — |
| **Error sin datos** | `ErrorVista` dentro de una `FlitCard` | «No pudimos cargar las recogidas.» | «Reintentar» |
| **Error al refrescar** (ya había datos) | `AvisoNoActualizado` bajo la cabecera; lo visible no se borra | «No se pudo actualizar.» | «Reintentar» |
| **Vacío total** (nada pendiente, ni recogidas, ni correo, ni cliente) | `Vacio` (ícono `check`) en lugar de toda la vista | «No hay documentos pendientes.» · «Cuando se apruebe un trámite de una compañía con logística activa, aparece aquí al momento.» | — |
| **Todo enviado** (hay recogidas y nada pendiente) | Tarjetas arriba y `Vacio` en «Pendientes» | «No queda nada pendiente.» · «Lo que se apruebe desde ahora aparece aquí para la siguiente recogida.» | — |
| **Sin pendientes ni recogidas, pero con correo o cliente** | `Vacio` en «Pendientes» y los bloques debajo | «No queda nada pendiente.» · «Lo que hay llega por correo a FLIT o lo gestiona el cliente. Lo que se apruebe aparece aquí al momento.» | — |
| **Sin envíos todavía** | `FlitCard` en «Recogidas enviadas hoy» | «Todavía no ha enviado ninguna. Cada envío aparece aquí como una recogida, con su hora, su mensajero y sus documentos.» | — |
| **Vacío del filtro Alerta** | `Vacio` en la lista | «Ningún documento pendiente lleva 3 días hábiles o más esperando.» | «Ver todos» |
| **Vacío de filtros** | `Vacio` en la lista | «Ningún documento coincide con los filtros.» | «Limpiar filtros» |
| **Compañía sin proveedor de logística** ([SIN-PROVEEDOR]) | Aviso `warn` bajo «Pendientes». Sus filas van primero, con el chip «Bloqueado · sin proveedor», y cuentan en «Con alerta». No se pueden mandar a recoger; sí pasar al cliente o al correo | «2 documentos bloqueados: su compañía no tiene proveedor de logística» · «Distribuidora Ficticia S.A.S. tiene la logística encendida, pero no tiene proveedor de logística: ningún mensajero puede recoger sus documentos. Asígnele uno en «Clientes y proveedores» y podrá mandarlos a recoger, con sus días contados.» | «Ir a Clientes y proveedores» |
| **… y sin acceso a «Clientes y proveedores»** | El mismo aviso, sin botón | «… ningún mensajero puede recoger sus documentos. Pídale a quien administra «Clientes y proveedores» que le asigne uno.» | — |
| **Todo lo marcado está bloqueado** | La barra no pinta «Mandar a recoger» | «El marcado está bloqueado: no se puede mandar a recoger hasta que su compañía tenga proveedor de logística.» | «Lo gestiona el cliente» · «Llega por correo a FLIT» |
| **Recogida de un día anterior con una OT sin cerrar** ([OT-ABIERTA]) | Arriba, la sección «Recogidas de días anteriores sin cerrar · 1». Desde el día hábil siguiente al envío, su tarjeta lleva el chip «Sin cerrar · alerta» | «Tienen alguna OT que el mensajero no ha cerrado. Si nadie la va a trabajar, libérela desde «Ver documentos»: sus documentos vuelven a pendientes.» | «Ver documentos» → «Liberar OT» |
| **Envío lento** | «Mandando…» deshabilitado (`aria-busy`); el modal no se cierra. Sin doble envío: una `Idempotency-Key` por intento, reutilizada al reintentar | — | — |
| **Envío fallido** | `InlineAlert` `danger` dentro del modal; lo elegido se conserva | «No pudimos mandar la recogida. Revise su conexión e inténtelo de nuevo: no salió nada y lo marcado sigue pendiente.» | Volver a pulsar «Mandar a recoger» |
| **Otro usuario ya envió lo marcado** (409) | `InlineAlert` `info` bajo la cabecera; la vista se recarga y la selección se vacía | «Operador Dos envió la recogida 3 a las 2:30 p. m. con los 2 documentos que usted tenía marcados. Le mostramos cómo quedó.» · si fue una parte: «Operador Dos envió la recogida 3 a las 2:30 p. m. con 2 de los 5 documentos que usted tenía marcados. Los otros 3 siguen pendientes.» | — |
| **Proveedor sin mensajeros activos** | Aviso del grupo sin selects; solo se puede desmarcar | «2 documentos son de compañías que trabajan con Envíos del Norte, que no tiene mensajeros activos. Desmárquelos para no incluirlos en esta recogida.» | Desmarcar |
| **Ningún mensajero activo** | `InlineAlert` `warn` en el modal; el select de arriba y la primaria, deshabilitados (no está en la maqueta) | «Ningún mensajero disponible para estos documentos.» · «Aquí salen los usuarios activos del proveedor de logística de cada compañía que pueden entregar actas. Tener entregas pendientes no los quita de la lista. Pida a un administrador que revise esos usuarios.» (copy de la Épica #15055, B5) | — |
| **Último mensajero inactivo** | El select de arriba abre vacío | «El último que usó, Bruno Ejemplo, ya no está activo: elija otro mensajero.» (no está en la maqueta) | Elegir |
| **Liberar sin motivo** | La primaria del diálogo, deshabilitada; el rótulo dice «(obligatorio)» | — | Escribir el motivo |
| **Liberar fallido** | Error en línea (`role="alert"`); el diálogo sigue abierto con el motivo | «No pudimos liberar la OT. Inténtelo de nuevo: sus documentos siguen en la recogida.» | Volver a pulsar «Liberar OT» |
| **La OT ya se había liberado** (409, otra persona) | El diálogo se cierra, la vista se recarga y sale `toastOk` | «Esta OT ya se había liberado: sus documentos están en pendientes.» | — |
| **El mensajero ya empezó** (bloque 2, D2) | 409 al cambiar, devolver o liberar: `toastError` sin «Reintentar», se cierra lo abierto y la vista se recarga | Al cambiar o devolver: «Ana Prueba ya empezó la recogida 1: ya no se puede cambiar.» · al liberar: «Carla Muestra ya empezó la OT Tránsito de Loma Verde · Mensajería del Valle: ya no se puede liberar.» | — |
| **La OT ya está cerrada** (bloque 2, 409) | Igual que la fila anterior | «Carla Muestra ya cerró la OT Tránsito de Loma Verde · Mensajería del Valle: sus documentos se quedan en ella.» | — |
| **Acción de documento fallida** | `toastError`; la fila no se mueve | «No pudimos pasar la licencia de ZZC 302 a «Llegan por correo a FLIT». Inténtelo de nuevo.» · «No pudimos devolver a pendientes la licencia de ZZC 302. Inténtelo de nuevo.» | «Reintentar» |
| **Sin permiso al actuar** (403) | `toastError` sin reintento y recarga de funciones | «No tiene permiso para cambiar las recogidas. Si cree que es un error, pida acceso a un administrador.» | — |
| **Pierde el acceso a la pestaña** (403 al cargar) | Patrón actual de la consola: la pestaña sale de la barra y aparece la tarjeta «Ya no tiene acceso a esta sección…» | (copy existente) | — |
| **Conexión lenta al cargar** | El esqueleto se mantiene; el kit no añade aviso extra | — | — |

---

## 9. Copy (textos reales, trato de usted)

| Lugar | Texto |
|---|---|
| Pestaña | «Hoy» |
| Cabecera | `h2` «Recogidas del lunes 14 de diciembre» · línea: «Lo aprobado entra solo a «Pendientes». Marque lo que se recoge y pulse «Mandar a recoger»: cada envío es una recogida, con su mensajero. Puede mandar varias en el día.» · solo consulta: «Puede consultar las recogidas; mandar a recoger o cambiar el mensajero requiere el permiso de Operaciones.» |
| Recogidas de días anteriores | `h2` «Recogidas de días anteriores sin cerrar · 1» · «Tienen alguna OT que el mensajero no ha cerrado. Si nadie la va a trabajar, libérela desde «Ver documentos»: sus documentos vuelven a pendientes.» (en solo consulta, solo la primera frase) |
| Sección de envíos | `h2` «Recogidas enviadas hoy · 2» · sin envíos: «Todavía no ha enviado ninguna. Cada envío aparece aquí como una recogida, con su hora, su mensajero y sus documentos.» |
| Tarjeta | «Recogida 1 · 9:10 a. m.» / «Recogida 2 · viernes 11 de diciembre, 4:10 p. m.» · chip «Enviada» / «Sin cerrar · alerta» / «Sin cerrar» / «Anulada» · «25 documentos · 4 organismos · Envió Operador Demo» · «Ana Prueba · Logística Andina» / «7 documentos: Tránsito de Loma Verde, Tránsito de Puerto Arena y Tránsito de Valle Claro» · «Ver documentos» · «Cambiar mensajero» · anulada: «Se devolvieron todos sus documentos · Envió Operador Demo» |
| Sección de pendientes | `h2` «Pendientes» |
| Aviso de bloqueados | título: «2 documentos bloqueados: su compañía no tiene proveedor de logística» (varias: «sus compañías no tienen») · «Distribuidora Ficticia S.A.S. tiene la logística encendida, pero no tiene proveedor de logística: ningún mensajero puede recoger sus documentos. Asígnele uno en «Clientes y proveedores» y podrá mandarlos a recoger, con sus días contados.» · sin acceso: «… Pídale a quien administra «Clientes y proveedores» que le asigne uno.» · botón «Ir a Clientes y proveedores» |
| Cifras | «Pendientes» / «en 8 OT · 3 vienen de días anteriores» (1: «viene»; con bloqueados: «en 8 OT y 2 sin proveedor · 11 vienen de días anteriores»; en 0: «nada por enviar») · «Con alerta» / «llevan 3 días hábiles o más esperando» · «bloqueados: sin proveedor de logística» (1: «bloqueado: …») · «3 por días hábiles · 2 sin proveedor» + «Ver cuáles» (en 0: «nada llega a 3 días hábiles») · «LT pendientes de trámite» / «Ver LT pendientes» (bloque 5: «por asignar trámite») |
| Filtros | «Compañía» («Todas») · «OT» («Todas»; grupo «OT: organismo y proveedor») · «Creación del trámite» («Cualquier fecha») · «Documento» («Todos» · «Licencia de tránsito (n)» · «Placa (n)») · «Alerta» («Todos» · «Con alerta (3)») · «Agrupar por» («Compañía» · «OT» · «Ninguno») · «Limpiar filtros» |
| Línea de la lista | «33 documentos pendientes, en 8 OT. Marque los que se recogen.» · con bloqueados: «35 documentos pendientes, en 8 OT y 2 sin proveedor. Marque los que se recogen.» · en solo consulta, sin la segunda frase · con filtros: «Se ven 5 de 33 documentos pendientes.» · «Seleccionar los 33» |
| Barra de lote | «3 seleccionados» · «Mandar a recoger (3)» · «Lo gestiona el cliente (3)» · «Llega por correo a FLIT (3)» · «Volver a pendientes (1)» · «(3 de 4)» · «De los 4 marcados: 3 pendientes y 1 por correo. Cada acción dice a cuántos aplica.» · «De los 4 marcados: 3 pendientes y 1 bloqueado. Cada acción dice a cuántos aplica; el bloqueado no se puede mandar a recoger.» · «El marcado está bloqueado: no se puede mandar a recoger hasta que su compañía tenga proveedor de logística.» · «Los 2 marcados están bloqueados: no se pueden mandar a recoger hasta que su compañía tenga proveedor de logística.» · «Seleccionar los 33» · «Limpiar selección» |
| Resumen del grupo | «Mensajería del Valle · 2 de días anteriores · 1 con alerta» · «Todo está en su primer día» · con Alerta: «2 con alerta» · compañía sin proveedor: «Sin proveedor de logística · 2 bloqueados» · agrupando por OT, el grupo «Sin OT» |
| Columnas | «Placa» · «Trámite» («Traspaso» / «48231 · creado el 8 dic.») · «Documento» · «Compañía» · «OT» (organismo / proveedor; si está bloqueado, organismo / «Sin proveedor») · «Espera» · correo: «Organismo», «Por qué» · cliente: «Organismo», «Motivo» |
| Documento | «Licencia de tránsito» · «Placa» |
| Espera | «Día 1» (`neutral`) · «Día 2» (`warning`) · «Día 3 · alerta» (`danger`) · «Bloqueado · sin proveedor» (`danger`). «alerta» y «Bloqueado» van en el texto: el color no carga solo |
| ⋮ | pendientes (también los bloqueados): «Lo gestiona el cliente…» · «Llega por correo a FLIT» · correo: «Volver a pendientes» (solo lo marcado a mano) · «Lo gestiona el cliente…» · nombre accesible «Acciones de la licencia de ZZC 302» |
| Bloque de correo | «Llegan por correo a FLIT» · «No van con el mensajero: se reciben en FLIT. Organismos fuera de ruta y lo que usted marque.» · «Organismo fuera de ruta» / «Marcado por Operador Demo, 8:20 a. m.» / «Marcado por Operador Demo, 11 dic., 4:05 p. m.» |
| Bloque del cliente | «Los gestiona el cliente» · «Salen de FLITO: no van en ninguna recogida ni generan viaje o cobro. Puede volverlos a pendientes mientras el trámite siga esperando el documento.» · el motivo entre comillas y, debajo, «Operador Demo, 8:19 a. m.» / «Operador Demo, 11 dic., 4:05 p. m.» · «Volver a pendientes» (ocupado: «Volviendo…»; nombre accesible «Volver a pendientes: la licencia de ZZC 314») |
| Modal del mensajero (envío) | antetítulo «Recogida 3 · lunes 14 de diciembre» · título «Mandar a recoger» · «Van 9 documentos de 7 OT. Lo que no está marcado sigue pendiente para la siguiente recogida.» · «Mensajero para toda la recogida» · «Elija un mensajero» · «Es el último que usó.» / «El último que usó fue Bruno Ejemplo.» / «El último que usó, Bruno Ejemplo, ya no está activo: elija otro mensajero.» |
| Caso a | «Ana Prueba (Logística Andina) puede recoger los 3 documentos: todos son de compañías que trabajan con Logística Andina.» · con uno: «Ana Prueba (Logística Andina) puede recoger el documento: es de una compañía que trabaja con Logística Andina.» · con excepciones: «Los 3 documentos son de compañías que trabajan con Logística Andina: no hay nada por resolver.» / «El documento es de una compañía que trabaja con Logística Andina: no hay nada por resolver.» |
| Excepción por OT | acordeón «OT de Logística Andina» con su cantidad · resumen: «Las 2 van con Ana Prueba. Puede cambiar el mensajero de una OT como excepción.» / «Con otro mensajero: Tránsito de Puerto Arena (Bruno Ejemplo). La otra va con Ana Prueba.» / «… Las demás van con Ana Prueba.» · fila: «Tránsito de Puerto Arena» / «2 documentos» · opción «Ana Prueba (el de toda la recogida)» · nombres accesibles: lista «Mensajero de cada OT de Logística Andina», select «Mensajero de la OT Tránsito de Puerto Arena · Logística Andina» |
| Caso b (aviso del grupo) | «4 documentos son de compañías que trabajan con Mensajería del Valle. Ana Prueba (Logística Andina) no puede recogerlos. Elija un mensajero de Mensajería del Valle o desmárquelos para no incluirlos en esta recogida.» · con uno: «1 documento es de una compañía que trabaja con Mensajería del Valle. Ana Prueba (Logística Andina) no puede recogerlo. Elija un mensajero de Mensajería del Valle o desmárquelo para no incluirlo en esta recogida.» · sin mensajeros: «2 documentos son de compañías que trabajan con Envíos del Norte, que no tiene mensajeros activos. Desmárquelos para no incluirlos en esta recogida.» |
| Caso b (grupo y filas) | `h3` «Mensajería del Valle · 4 documentos» · «Elegir mensajero de Mensajería del Valle para los 4 marcados» / «… para el marcado» · «Elija un mensajero» / «Varios mensajeros» · ayuda: «Cada OT va con un solo mensajero: al elegirlo en una fila, cambia en todas las filas de esa OT.» · columnas «Documento» · «OT y compañía» · «Mensajero de la OT» · «Desmarcado: sigue en pendientes» · «Sin mensajeros activos» |
| Caso b resuelto | «Listo: los 4 van con Carla Muestra.» · «Listo: 1 va con Elena Ficticia y 1 desmarcado sigue en pendientes.» · «Desmarcado: sigue en pendientes y no va en esta recogida.» · «Desmarcados: los 2 siguen en pendientes y no van en esta recogida.» |
| Pie del modal | «Sale Ana Prueba con 3 documentos.» · «Salen 2 mensajeros: Bruno Ejemplo con 2 documentos y Ana Prueba con 1.» · «Salen 3 mensajeros: Carla Muestra con 4 documentos, Ana Prueba con 3 y Elena Ficticia con 1.» · motivos: «Elija el mensajero para toda la recogida.» · «No queda nada marcado: marque al menos un documento.» · «Faltan 5 OT por resolver: elija un mensajero de su proveedor o desmarque sus documentos.» · «Falta 1 OT por resolver: elija un mensajero de su proveedor o desmarque su documento.» · «Falta resolver 2 documentos: desmárquelos para no incluirlos en esta recogida.» · «Cancelar» · «Mandar a recoger (8)» (ocupado: «Mandando…») |
| Modal en modo cambio | antetítulo «Recogida 1 · 9:10 a. m.» · título «Cambiar mensajero» · «Lleva 25 documentos de 8 OT. Puede cambiar el mensajero mientras no haya empezado la recogida; lo que desmarque vuelve a pendientes.» · «Va Ana Prueba con 7 documentos.» / «Van 3 mensajeros: Carla Muestra con 16 documentos, Ana Prueba con 7 y Elena Ficticia con 2.» · «Guardar cambios» (ocupado: «Guardando…») |
| Panel de la recogida | antetítulo «Enviada por Operador Demo» · título «Recogida 1 · 9:10 a. m.» · «Mientras el mensajero no haya empezado, puede devolver a pendientes un documento o, con «Liberar OT», todos los de una OT: siguen con sus días contados y puede mandarlos en la siguiente recogida.» · `h3` «Ana Prueba · Logística Andina · 7 documentos» · `h4` «Tránsito de Loma Verde · 2 documentos» · «Liberar OT» · «Devolver a pendientes» (ocupado: «Devolviendo…») · vacía: «Esta recogida se quedó sin documentos.» / «Quedó anulada; su número no se vuelve a usar.» |
| Diálogo «Liberar OT» | antetítulo «Recogida 2 · viernes 11 de diciembre, 4:10 p. m.» · título «Liberar OT» · «Tránsito de Loma Verde · Mensajería del Valle» · «2 documentos con Carla Muestra» · «Motivo (obligatorio)» · «Ej.: nadie pudo ir al organismo» · «Sus 2 documentos vuelven a pendientes, con sus días contados, y Carla Muestra ya no los recoge.» / «Su documento vuelve a pendientes, con sus días contados, y Carla Muestra ya no lo recoge.» · «Es la única OT que le queda a la recogida 2: la recogida queda anulada.» · «Cancelar» / «Liberar OT» (ocupado: «Liberando…») · error: «No pudimos liberar la OT. Inténtelo de nuevo: sus documentos siguen en la recogida.» |
| Diálogo del cliente | título «Lo gestiona el cliente» · antetítulo «Licencia de tránsito · ZZA 107» / «3 documentos» · «Motivo (obligatorio)» · «Ej.: el cliente lo recoge con su propio mensajero» · uno: «Este documento sale de FLITO: no va en ninguna recogida, no genera viaje ni cobro y no alerta por días. Puede deshacerlo después en «Los gestiona el cliente», mientras el trámite siga esperando el documento.» · varios: «Estos documentos salen de FLITO: no van en ninguna recogida, no generan viaje ni cobro y no alertan por días. El motivo queda en cada uno. Puede deshacerlo después en «Los gestiona el cliente», mientras sus trámites sigan esperando los documentos.» · «Cancelar» / «Marcar como gestión del cliente (3)» · «Guardando…» · error: «No pudimos guardar el cambio. Inténtelo de nuevo.» |
| Toasts de éxito (`toastOk`, cerrables) | «Recogida 3 enviada: 1 documento con Bruno Ejemplo (Logística Andina).» · «Recogida 1 enviada: 33 documentos con 3 mensajeros.» · «Recogida 2: cambios guardados. 1 documento volvió a pendientes.» · «Licencia de ZZC 302 salió de la recogida 2 y volvió a pendientes.» · «… La recogida 2 quedó sin documentos y se anuló.» · «OT Tránsito de Loma Verde · Mensajería del Valle liberada: 2 documentos volvieron a pendientes.» · «… La recogida 2 del viernes 11 de diciembre quedó sin documentos y se anuló.» · «Esta OT ya se había liberado: sus documentos están en pendientes.» · «Licencia de ZZC 302: pasó a «Llegan por correo a FLIT».» · «Licencia de ZZA 107: ahora la gestiona el cliente.» · «Licencia de ZZC 314 volvió a pendientes.» |
| Toasts de error (`toastError`) | Los del §8: acción fallida (con «Reintentar»), 403 y los 409 del bloque 2 (sin «Reintentar») |

«FLIT», en «Llegan por correo a FLIT», es la **oficina** de la empresa, no el nombre de la app; la app se llama FLITO en todo el copy. El copy evita «LT» salvo en el nombre de una pestaña existente («LT pendientes») y **no usa «quitar»** en ningún texto (David).

**Verbo de la acción:** «mandar a recoger» en el botón, en la cabecera y en los avisos. El resultado se sigue diciendo con «enviar»: «Recogida N enviada», «Recogidas enviadas hoy» (v2.1 e).

---

## 10. Componentes y sus estados

Todo sale del kit. La única extensión es el **pie fijo** del modal del mensajero (D-UX-4). La caja por OT del panel no es un componente nuevo: es un borde y un divisor con los tokens del kit.

| Pieza | Kit | Default | Hover / foco | Activo | Deshabilitado | Ocupado | Error |
|---|---|---|---|---|---|---|---|
| Cabecera | `FlitCard` | `h2` + línea | — | — | — | esqueleto | parte del error de la vista |
| Tarjeta de recogida (de hoy y de días anteriores) | `FlitCard` + `StatusChip` + `flitBtnSecondarySm` | «Enviada»; de un día anterior, «Sin cerrar · alerta» (`danger`) o «Sin cerrar» (`warning`) | hover y foco del kit en los botones | — | «Cambiar mensajero» deshabilitado mientras hay una acción en curso; en solo consulta no se pinta | — | — |
| Tarjeta anulada | igual | chip `neutral` «Anulada», sin lista ni botones | — | — | — | — | — |
| Aviso de bloqueados | `InlineAlert` `warn` con `titulo`; el botón `flitBtnSecondarySm` va en el contenido, debajo del texto (Nota N20) | título + texto + «Ir a Clientes y proveedores» | foco del kit | — | sin `hasPage('clients')`: sin botón y con el texto «Pídale…» | — | — |
| Cifras | `KpiCard` ×3 (`pendiente` en «Con alerta» > 0) | cifra + pie | botones `flitBtnSecondarySm` | — | — | esqueleto | — |
| Filtros | `FiltrosPlegables` + `CampoFiltro` (`multi` / `fechas` / `unica`) | «Todas» / «Todos» / «Cualquier fecha» | foco del kit | conteo de activos | — | — | — |
| Barra de lote | `.barra-tabla` (de `BarraTablaTramites`) + `GradientButton` | solo con selección | kit | — | todas sus acciones mientras responde una | — | — |
| Grupo | `FlitAcordeon` (`nivel={3}`, `cantidad`, `resumen`, `accion` = casilla < lg) | abierto (en celular, plegado) | velo `--kit-hover` | chevron girado | — | — | — |
| Tabla | `DataTable` con `seleccion` y `filaMarcada`; `Placa`; chip de espera con `StatusChip` (bloqueado: `danger` «Bloqueado · sin proveedor») | filas | hover de fila del kit | fila marcada con tinte | solo consulta: sin `seleccion` | fila `opacity-60` y girador en lugar del ⋮ | toast |
| ⋮ de fila | `MenuFila` | ⋮ de 32 px | contorno azul + velo | panel abierto | solo consulta: no se pinta | girador | — |
| Bloques correo / cliente | `FlitAcordeon` (`nivel={2}`) + `DataTable` | plegados | — | — | — | — | — |
| Modal del mensajero | `FlitModal` `wide` + `<select>` `flitInp` + `InlineAlert` + `FlitAcordeon` + `DataTable` + pie fijo | caso a / b | foco del kit | — | primaria hasta que no quede OT por resolver (motivo en el pie) | «Mandando…» / «Guardando…», `cierreBloqueado` | `InlineAlert` `danger` arriba |
| Excepción por OT | `FlitAcordeon` (`nivel={3}`, `cantidad`, `resumen`) + `ul` + `<select>` `flitInp` | plegada, con el resumen | velo `--kit-hover` | desplegada | selects deshabilitados mientras se manda | — | — |
| Select del mensajero de la OT (conflicto) | `<select>` `flitInp` `min-w-[12rem]` | «Elija un mensajero» con `aria-invalid` | foco del kit | — | mientras se manda | — | borde de `aria-invalid` + el aviso del grupo |
| Panel de la recogida | `Drawer` + caja por OT (`--color-border`, radio 9 px, divisor `--color-divider`) + `h4` + lista + `flitBtnSecondarySm` | — | kit | — | solo consulta: sin botones; con una acción en curso, todos deshabilitados | «Devolviendo…» | toast |
| Diálogo «Liberar OT» | `FlitModal` (`icono="devolucion"`) + `input` `flitInp` (`maxLength={300}`) | campo vacío y primaria deshabilitada | foco del kit | — | primaria sin motivo | «Liberando…», `cierreBloqueado` | en línea, `role="alert"` |
| Diálogo del cliente | `FlitModal` (`icono="empresas"`) + `textarea` `flitInp` | — | — | — | primaria sin motivo | «Guardando…» | en línea, `role="alert"` |
| Avisos persistentes | `InlineAlert` `info` · `AvisoNoActualizado` | — | — | — | — | — | — |
| Vacío / error de vista | `Vacio` / `ErrorVista` (`Cargador.tsx`) | — | — | — | — | — | — |
| Toasts | `toastOk` / `toastError` (`ToastFlito`) | cerrables | — | — | — | — | «Reintentar» solo cuando otro intento puede salir distinto |
| Caja «Qué está viendo» | **solo maqueta** | — | — | — | — | — | — |

---

## 11. Responsive

| Pieza | ≥ lg | < lg (celular 360–390 px) |
|---|---|---|
| Cabecera | texto a ancho completo (`max-w-[80ch]`) | igual, envuelve |
| Tarjetas de recogidas (de hoy y de días anteriores) | `xl:` 3 columnas · `md:` 2 | 1 columna; botones `flex-wrap` |
| Aviso de bloqueados | texto a lo ancho y el botón debajo | igual: el texto envuelve y el botón queda debajo (Nota N20) |
| Cifras | `sm:grid-cols-3` | apiladas (Nota N6) |
| Filtros | una fila h-10 con `flex-wrap` (cada campo `sm:min-w-[200px]`) | `FiltrosPlegables`: botón «Filtros» y campos a ancho completo |
| Barra de lote | una fila; acciones a la izquierda, selección a la derecha | acciones en una columna (`max-sm:grid-cols-1`); sigue sticky |
| Grupos | abiertos | plegados (< 768 px); la casilla del grupo va en el encabezado (< lg) |
| Tablas | tabla | modo tarjeta de `DataTable` (≤ 1023 px, sin thead) |
| Modal del mensajero | `max-w-2xl`; tabla de tres columnas sin scroll horizontal; pie fijo | ancho completo menos márgenes; la tabla pasa a tarjetas; la casilla del grupo va delante del título; los botones se apilan con la primaria arriba; el pie fijo sigue visible |
| Excepción por OT | organismo y select en una fila que envuelve (`flex-wrap`); el select `sm:w-[20rem]` | el select baja bajo el organismo, a ancho completo |
| Select de la OT (conflicto) | `min-w-[12rem]` en el propio select (Nota N16) | a lo ancho de la tarjeta |
| Panel de la recogida | lateral de 30 rem; el `h4` de cada OT envuelve y «Liberar OT» queda a su derecha (`flex-none`) | ancho completo; «Liberar OT» sigue a la derecha del `h4`; en cada documento, el texto envuelve y «Devolver a pendientes» baja |
| Diálogo «Liberar OT» | `FlitModal` estándar; botones en fila, la primaria a la derecha | botones apilados a lo ancho, la primaria arriba |
| Barra de pestañas | la de la consola | la del kit (se desliza) |

Una sola altura de control por barra: filtros h-10; la barra de lote usa los `sm` del patrón de `BarraTablaTramites`.

---

## 12. Accesibilidad

- **Encabezados:**
  - Página: `h1` «Logística» (cabecera de la consola) → `h2` «Recogidas del lunes 14 de diciembre» → `h2` «Recogidas de días anteriores sin cerrar» (si hay) y `h3` por tarjeta → `h2` «Recogidas enviadas hoy» y `h3` por tarjeta → `h2` «Pendientes» → `h3` por grupo (`FlitAcordeon nivel={3}`) → `h2` en los bloques de correo y del cliente (`nivel={2}`).
  - Modal: título del kit, `h3` «OT de Logística Andina» (la excepción) y `h3` por proveedor en conflicto.
  - Panel: `h3` por mensajero y `h4` por OT. El `h4` es un encabezado normal: `FlitAcordeon` no admite nivel 4 (Nota N2).
- **Orden de foco (página):** pestañas → botones de las tarjetas (primero las de días anteriores, luego las de hoy) → «Ir a Clientes y proveedores» (si hay bloqueados) → «Ver cuáles» y «Ver LT pendientes» → filtros → «Seleccionar los N» (o la barra de lote) → por grupo: disparador → casilla del grupo (< lg) → casilla de la cabecera de la tabla → por fila: casilla → ⋮ → bloques de correo y del cliente.
- **Orden de foco (modal):** «Mensajero para toda la recogida» → disparador de «OT de Logística Andina» → (desplegada) el select de cada OT → por grupo en conflicto: casilla del grupo (< lg) → select del grupo → casilla de la cabecera → por fila: casilla → select de la OT → pie: «Cancelar» → «Mandar a recoger».
  - Foco inicial: el propio diálogo (comportamiento del kit, `useFocusTrap`), que se anuncia con su título. El Tab siguiente va a la X y luego al select de arriba.
  - Escape cierra y el foco vuelve a «Mandar a recoger» de la barra (`restoreFocusRef`).
- **Orden de foco (panel):** el panel (kit) → X → por OT, en el orden en que se ven: «Liberar OT» → «Devolver a pendientes» de cada documento.
- **Orden de foco (diálogo «Liberar OT»):** el diálogo (kit) → X → «Motivo» → «Cancelar» → «Liberar OT».
  - Escape o «Cancelar» cierran solo el diálogo y el foco vuelve a «Liberar OT» de esa OT.
  - Sin `autoFocus` en el campo (Nota N19).
- **Nombres:**
  - Casilla de fila: «Seleccionar la licencia de ZZA 101». Casilla del grupo: «Seleccionar los 9 documentos de Concesionario Muestra S.A.».
  - ⋮: «Acciones de la licencia de ZZC 302».
  - Excepción: lista «Mensajero de cada OT de Logística Andina» y select «Mensajero de la OT Tránsito de Puerto Arena · Logística Andina».
  - Select de la OT en conflicto: «Mensajero de la OT Tránsito de Valle Claro (la licencia de ZZA 107)». Lleva `aria-describedby` a la línea de ayuda cuando alguna OT del grupo tiene varias filas.
  - Tablas: «Pendientes de Concesionario Muestra S.A.» y, en el modal, «Documentos de Mensajería del Valle».
  - Panel: lista «Documentos de la OT Tránsito de Loma Verde · Mensajería del Valle»; botones «Liberar la OT Tránsito de Loma Verde · Mensajería del Valle de la recogida 2 del viernes 11 de diciembre» y «Devolver a pendientes la licencia de ZZA 101».
  - Botones de tarjeta con el número de la recogida y, si es de un día anterior, su fecha (§6).
- **Botón deshabilitado con motivo:**
  - La primaria del modal lleva `aria-describedby` al resumen del pie, que es `aria-live="polite"` y dice por qué no se puede mandar o qué va a salir. El motivo está en texto visible, no solo en un tooltip.
  - En el diálogo «Liberar OT», el rótulo «Motivo (obligatorio)» explica la primaria deshabilitada, y el texto de efecto está enlazado al campo.
- **Regiones vivas:**
  - «N seleccionados» en la barra y la línea de estado de la lista (`role="status"`).
  - El resumen del pie del modal y los toasts.
  - El error en línea de los diálogos (`role="alert"`).
  - En el modal, `InlineAlert` añade su propio `role` a cada aviso de grupo: ver la Nota N7 para no repetir anuncios.
- **Foco tras acciones:**
  - Tras mandar o cambiar, el foco va al `h3` de la tarjeta (`tabIndex={-1}`).
  - Tras sacar una fila de la lista, al ⋮ o al botón de la fila vecina.
  - Tras devolver desde el panel, al «Devolver a pendientes» vecino **dentro del panel**. Tras liberar, a «Liberar OT» de la OT vecina.
  - Si la recogida se anuló, al `h3` de su tarjeta (de hoy) o al `h2` «Pendientes» (de un día anterior).
  - Si la lista de excepción desaparece con el foco dentro, al select de arriba.
  - Reserva: `h2` «Pendientes». Nunca `<body>`.
- **Estado sin color:**
  - El chip de espera lleva «alerta» o «Bloqueado» en el texto, y la tarjeta, «Sin cerrar · alerta» o «Anulada».
  - La cifra naranja tiene su rótulo «Con alerta».
  - El conflicto se dice en el aviso, no solo con `aria-invalid` y el borde naranja.
- **Contraste:** solo tokens del kit, en claro y oscuro (capturas `v2-oscuro`). La primaria azul usa pares ya listados en `scripts/contraste-waivers.json`. El motivo del pie va en tinta 1, no en rojo. Sin HEX sueltos.
- **Tacto:** casillas de 16 px dentro de áreas de 32 px; ⋮ de 32 px; selects y botones h-10 en el modal.

---

## 13. Qué cambia respecto al prototipo y por qué

| Prototipo | Diseño v2.1 | Por qué |
|---|---|---|
| Cuatro pestañas por actor (Operaciones · Proveedor · Celular · Seguimiento) | Una pestaña «Hoy» para Operaciones, sin vista del proveedor ni del líder | Operaciones elige el mensajero (decisión de David). La consola real ya filtra por función, y así encaja en las etapas del bloque 5 |
| Barra de cuatro pasos y una recogida al día | Varias recogidas, cada una en su tarjeta con hora, mensajeros y documentos | Decisión de David: el envío tiene que verse |
| Casilla «Incluir» marcada en cada placa | Casillas de **selección** (vacías por defecto) + barra de lote | Operaciones decide qué va en cada recogida; la casilla significa «seleccionar para una acción», no «incluir» |
| Una fila por placa con «Recoger: LT y placa» | Una fila por documento | Cada documento tiene su destino (dec. 8 y 17) y las cifras cuadran con las filas (D-UX-2) |
| Cuatro cifras | Tres cifras de lo pendiente: pendientes, con alerta y LT pendientes | «OT por visitar» y «recogidas / no» son de la ruta (bloque 2) |
| «OT La Calera · Fuera de ruta · Configurable» | Bloque «Llegan por correo a FLIT»: fuera de ruta **más** lo marcado como correo, con «Volver a pendientes» | Dec. 2: correo o externo sigue en FLITO como tramo organismo → FLIT |
| Selector de mensajero por OT + «Enviar a mis mensajeros» | Un «Mensajero para toda la recogida», con excepción por OT y conflicto por proveedor resuelto OT por OT | Decisiones de David (17:40 y v2.1) y ADR-0039: una OT, un mensajero |
| «Seguimiento» (bitácora, vuelven mañana, LT pendientes) | Bitácora en «Historial» (bloque 5); lo que espera se ve con sus días en «Pendientes»; LT pendientes es una cifra con botón | La espera se ve donde se decide |
| Colores, radios y placa propios; emoji | Tokens y componentes del kit | Regla 13, contraste y tema oscuro |
| Tuteo | Usted en toda la pestaña | Un solo tratamiento |
| Toast que se cierra solo a los 3,2 s | Toasts del kit, cerrables; lo enviado queda en su tarjeta | El estado persistente va en la página |
| Placas y compañías de muestra que parecen reales | Datos sintéticos (placas «ZZ», compañías, proveedores y personas inventados) | PII y cuasi-PII |

---

## 14. Decisiones de UX con alternativas (decididas por David)

David eligió en todas la opción A, que es la de la maqueta (aprobación de la v2, 2026-12-12).

**D-UX-1 · Dónde vive «Hoy» en el bloque 1** (decidida: A)

| | A · Pestaña «Hoy», primera de la consola actual (**elegida**) | B · Página propia `/flito/logistica/hoy` con entrada en el menú |
|---|---|---|
| A favor | Es la pantalla del bloque 5, sin ruta que después muera ni `PageSlug` nuevo. Hereda cabecera, permisos y el manejo de 403 | Deja intacta la barra de pestañas; enlace directo desde el menú |
| En contra | Durante los bloques 1 a 4 la barra tiene 8 pestañas; en celular se desliza | En el bloque 5 hay que mudarla; mientras tanto hay dos lugares para lo mismo |

**D-UX-2 · Una fila por documento** (resuelta por David con la columna «Documento»).

**D-UX-3 · Cómo se marcan las excepciones** (resuelta por David: selección múltiple con barra de lote).

**D-UX-4 · Pie fijo en el modal del mensajero** (decidida: A)

| | A · Pie fijo (sticky) con el resumen y los botones (**elegida**) | B · Modal estándar del kit: los botones al final del contenido |
|---|---|---|
| A favor | Con dos proveedores en conflicto, a 1366×768 el contenido no cabe. Con el pie fijo siempre se ven el conteo del envío, el motivo del botón deshabilitado y el efecto de cada desmarque | Es el patrón de todos los modales del kit |
| En contra | Es una extensión del kit, solo en este modal: un borde superior y el fondo del modal | Hay que bajar para saber por qué no se puede enviar. El conteo que cambia al desmarcar queda fuera de la vista |

**D-UX-5 · Cambiar un filtro vacía la selección** (decidida: A)

| | A · Vaciarla (**elegida**, así está la maqueta) | B · Conservarla aunque haya filas marcadas que no se ven |
|---|---|---|
| A favor | Nunca se envía algo que no está a la vista; la barra siempre cuenta lo que se ve | Se puede armar una recogida filtrando por partes (una compañía, luego otra) |
| En contra | Para juntar dos compañías hay que filtrar por las dos a la vez (el filtro es múltiple) | Fácil enviar sin darse cuenta lo que quedó oculto; la barra tendría que decir «2 marcados no se ven» |

---

## 15. Decisiones de David (todo decidido)

Todo lo que estaba abierto quedó decidido con la aprobación de la v2 (2026-12-12). La maqueta y esta spec ya lo reflejan.

1. **Agrupar por, por defecto:** Compañía.
2. **D2, hasta cuándo se cambia una recogida enviada:** mientras el mensajero no haya empezado. En el bloque 1 esa señal no existe, así que siempre se puede; con el bloque 2, el API responde 409 (§8).
3. **OT del mismo proveedor con otro mensajero:** se puede, como excepción, en la lista plegada «OT de <proveedor>» (§5.4, regla 3). Por defecto, todas van con el de arriba.
4. **Acción de grupo «Elegir mensajero de <proveedor> para los N marcados»:** se queda.
5. **Lo desmarcado en el modal queda desmarcado en la lista** aunque se pulse «Cancelar».
6. **Recogida que se queda sin documentos:** pasa a «Anulada» y su número no se reutiliza. Se pueden devolver documentos de una recogida enviada mientras el mensajero no haya empezado.
7. **Texto del botón:** «Mandar a recoger (N)». El toast «Recogida N enviada» se queda.
8. **Texto de la acción de correo:** «Llega por correo a FLIT».
9. **Líder de logística:** no hay. Su vista queda retirada (anexo A).
10. **D6:** lo que llega por correo **no** cuenta en «Con alerta».
11. **«Lo gestiona el cliente» se deshace** mientras el documento siga pendiente, sin el límite del mismo día.
12. **Conflicto:** el mensajero se elige por OT; las filas de una OT comparten mensajero; desmarcar es por registro.
13. **Compañía con la logística encendida y sin proveedor:** la fila queda «Bloqueado · sin proveedor», cuenta en «Con alerta» y no se puede mandar a recoger. El aviso dice qué hacer: asignarle el proveedor (Nota N17).
14. **OT que nadie trabaja:** alerta desde el día hábil siguiente y «Liberar OT» con motivo, en el bloque 1 (§6). El aviso en la campana es del bloque 5.
15. **Cambiar un filtro vacía la selección** (D-UX-5).

### Notas (no cambian producto)

- **N1** · `MenuFila` pinta su panel en un portal con `z-[55]`, por **debajo** de `FlitModal` y `Drawer` (z 60). Dentro de un modal o panel no sirve: por eso el panel de la recogida usa un botón por fila.
- **N2** · `FlitAcordeon` solo admite `nivel` 2 o 3. Los encabezados del §12 están pensados para eso.
- **N3** · Cada `DataTable` calcula sus anchos, así que las columnas no se alinean entre los grupos (en la página y en el modal). Conviene fijar anchos de columna (`table-fixed` o anchos por columna) para que los grupos se lean como una sola lista.
- **N4** · `CampoFiltro` multi dice «2 seleccionados» también para compañías y OT. Si el kit lo permite, usar el género («2 seleccionadas») o el sustantivo («2 compañías»).
- **N5** · En pantallas medianas, «Limpiar filtros» puede bajar sola a la segunda fila de la barra; está bien, siempre que conserve la altura h-10.
- **N6** · En celular las tres cifras se apilan y ocupan casi una pantalla. Valorar una variante compacta de `KpiCard` en una fila (con cuidado: es kit).
- **N7** · En el modal, cada aviso de grupo es `InlineAlert`: `role="alert"` en `warn` y `role="status"` en `ok`. Con dos grupos más el resumen del pie (`aria-live`), el lector anuncia de más. Recomendación: que el pie sea la única región viva del modal y que los avisos de grupo se pinten con el estilo del kit sin rol. Para eso hace falta una opción en `InlineAlert` (cambio pequeño del kit) o un marcado equivalente. Lo decide `jiwoon`.
- **N8** · Pie fijo (D-UX-4): `sticky bottom-0`, fondo `--color-surface-elevated`, borde superior `--color-border` y márgenes negativos iguales al relleno del cuerpo del modal (24 px; 16 px en ≤ 640 px) para que llegue a los bordes. Con `z-index` por encima de la cabecera de la tabla.
- **N9** · Tabla del modal: placa y documento van en **una** columna, para que las tres columnas (Documento · OT y compañía · Mensajero de la OT) quepan en `max-w-2xl` sin scroll horizontal. **Sin** scroll vertical anidado: se desplaza el modal entero. Los selects de un proveedor (el de cada OT, el del grupo y el de la excepción) muestran solo nombres; el de arriba, «Nombre · Proveedor».
- **N10** · `DataTable` no tiene estado `indeterminate` en la casilla de cabecera: con una parte marcada se ve vacía. Las filas sí dicen su estado. Mejora opcional del kit.
- **N11** · El API debe **hacer cumplir el ADR-0039** y la regla de una OT, un mensajero: el proveedor del mensajero tiene que ser el de la compañía, y cada OT lleva un solo mensajero. Que la UI lo impida no basta. Además, el API debe:
  - responder 409 si un documento ya salió en otra recogida;
  - rechazar un documento bloqueado;
  - usar `Idempotency-Key` por intento de envío, reutilizada al reintentar, como las demás escrituras de Logística.
- **N12** · Refresco como en la consola actual: silencioso al volver a la pestaña y después de cada acción. Si falla, `AvisoNoActualizado` y lo visible no se borra. Varias personas de Operaciones pueden enviar a la vez: de ahí el aviso de «otro usuario envió».
- **N13** · Habeas Data: la vista no proyecta datos del titular (ni propietario, ni cédula, ni dirección). Muestra placa, compañía, número de trámite y nombres de mensajeros (usuarios internos), y nada viaja en la URL de la página. Si `architecture-agent` o `william` deciden que la placa cuenta como dato personal en esta lectura, se aplica `logPiiAccess`. Los parámetros `vista`, `rol` y demás son solo de la maqueta.
- **N14** · Los filtros corren en el navegador sobre lo del día: no hace falta endpoint de búsqueda.
- **N15** · La caja «Qué está viendo» es **solo de la maqueta**: no se implementa.
- **N16** · En una tabla de diseño automático, `min-width` en la celda (`td`) no cuenta. Por eso el ancho mínimo del select de la OT va en el propio select (`min-w-[12rem]`). El select de la lista de excepción usa `sm:w-[20rem]` porque `flitInp` ya trae `w-full`.
- **N17** · **«Clientes y proveedores», no «Parametrización».**
  - El proveedor de logística de una compañía se asigna en «Clientes y proveedores» (`/clients`, página `clients`): modal de la compañía › Servicios › Logística › «Proveedor de logística» (`ServiciosCliente.tsx`, RN-PLOGC-1). Allí ya existe el chip «Logística · Sin proveedor».
  - La «Parametrización» del menú es la de Facturación electrónica.
  - Por eso el aviso nombra «Clientes y proveedores» y su botón navega a `/clients`, sin parámetros en la URL (Nota N13) y solo con `hasPage('clients')`.
  - Si David prefiere otro destino, cambian solo el copy y el destino del botón.
- **N18** · **Coherencia con el diseño técnico** (`docs/diseno/epica-15021-logistica-recogida-del-dia.md`). Cuatro puntos para `architecture-agent` y una diferencia de nombre:
  1. **Ventana de «Los gestiona el cliente».** El diseño técnico pinta en «Hoy» lo marcado en los últimos 30 días, pero deshacer no tiene límite. Lo marcado hace más de 30 días seguiría pendiente sin verse en esta pestaña. Hay que decir dónde se deshace (por ejemplo, en la línea de tiempo del bloque 5) o quitar la ventana.
  2. **Correo de un bloqueado.** La pantalla deja marcar «Llega por correo a FLIT» en un documento bloqueado. Pero la recepción por correo (bloque 3) responde 422 `ProveedorLogisticaRequeridoError` para una compañía sin proveedor. Hay dos salidas: que el bloque 3 admita esa recepción, o que la acción no se ofrezca para lo bloqueado. Si se quita, es solo no pintarla en el ⋮ y en la barra.
  3. **El bloque 1 solo nunca cierra OT.** El cierre llega con el bloque 2. Con solo el bloque 1 en producción, toda recogida pasaría al día hábil siguiente a «Recogidas de días anteriores sin cerrar», con alerta. Hay que decidir si esa sección y su alerta se encienden con el bloque 2, o si mientras tanto Operaciones libera a mano.
  4. **Nombre de `volver_a_pendientes`.** David la llamó «Volver a la ruta de hoy» (diseño técnico). La UX mantiene «Volver a pendientes», porque «Pendientes» es la sección a la que vuelve y en el bloque 1 no hay una «ruta» visible. Si David la prefiere, es solo copy.
  5. El nombre de la primaria ya coincide: «Mandar a recoger (N)».
  - **Resuelto por el hilo (2026-12-12), con el diseño técnico.** Ninguno de los cuatro cambia el comportamiento ya decidido:
    1. Los 30 días solo deciden qué se ve sin filtrar (diseño §3.5 y §7.1; decisión de David, cuarta tanda). Con el filtro de situación «Los gestiona el cliente» (`situaciones: ['in_house']`, por `POST …/hoy/buscar`), el API trae todos los vivos sin ventana, y desde ahí se deshacen. La UI ofrece ese filtro.
    2. Se mantiene el diseño: «Llega por correo» aplica a lo bloqueado sin proveedor (matriz §3.7). Para recibirlo en FLIT (bloque 3), la compañía ya debe tener proveedor, como hoy (`ProveedorLogisticaRequeridoError`).
    3. La sección y su alerta van en el bloque 1. La Épica se promueve completa, con una sola sesión de evidencias en DEV, así que en producción el bloque 1 nunca está sin el cierre del bloque 2. En DEV, la alerta del día siguiente es lo esperado y sirve para probar «Liberar OT».
    4. Queda «Volver a pendientes». El diseño deja la etiqueta a la UX, y David aprobó la maqueta v2 con ese nombre.
- **N19** · **Diálogos y foco.**
  - «Liberar OT» abre un `FlitModal` encima del `Drawer`. El kit apila modales, y `useEscape` cierra solo el de arriba.
  - Los campos de motivo (cliente y liberar) van **sin `autoFocus`**. `useFocusTrap` guarda como destino de retorno lo que tiene el foco al montar el diálogo: con `autoFocus`, guardaría el campo y, al cerrar, el foco acabaría en `<body>`.
  - Sin `autoFocus`, el kit enfoca el diálogo, se anuncia su título y, al cerrar, el foco vuelve al botón que lo abrió. Comprobado en la maqueta con Escape y con «Cancelar».
- **N20** · La prop `accion` de `InlineAlert` pinta la acción al lado del texto y no envuelve. Con un botón largo, a 375 px, el texto quedaba en una columna de 52 px. Por eso «Ir a Clientes y proveedores» va en el contenido del aviso, debajo del texto. `accion` sirve solo para botones cortos, como «Reintentar». Si se prefiere, el arreglo de fondo es del kit: que `.kit-alerta` envuelva la acción en pantallas estrechas.
- **N21** · El diseño técnico prevé también el bloqueo `sin_organismo`. Esta spec no lo diseña porque no estaba en el pedido: queda como pregunta para David. Si se parece a `sin_proveedor`, reutiliza el mismo patrón: chip, aviso con qué hacer y la fila primero.
  - **Resuelto por el hilo (2026-12-12).** El diseño técnico lo define: el trámite no tiene organismo, no se manda a recoger y ninguna acción del lote aplica (matriz §3.7: `sin_datos` y `sin_exclusion`). Se pinta con el patrón de `sin_proveedor`: chip «Bloqueado · sin organismo», fila primero y un aviso que dice que hay que corregir el organismo del trámite, sin botón de destino. La barra lo cuenta como no aplicable.

---

## 16. Datos que pinta la pantalla (para `architecture-agent` y `danny`)

No es un contrato: es lo que la UI necesita para no adivinar. Los nombres y endpoints los fija el diseño técnico.

- **Día:** fecha · umbral de alerta (días hábiles) · festivos que marca Operaciones (o los días hábiles ya calculados por documento).
- **Recogidas:** las de hoy (también las anuladas) y las de días anteriores con alguna OT sin cerrar. Por recogida:
  - número · fecha y hora · quién la envió · mensajero de arriba `{id, nombre, proveedor}` · estado (`enviada` | `anulada`);
  - `alerta`, en las de días anteriores, desde el día hábil siguiente al envío;
  - sus OT, como `{id, organismo, proveedor, mensajero, estado, alerta}` (estado `enviada` | `iniciada` | `cerrada` | `liberada`), y sus documentos, cada uno con su OT.
- **Pendientes** (por documento):
  - id opaco · tipo (`licencia_transito` | `placa`) · placa · compañía `{id, nombre}` · proveedor de la compañía (vacío si no tiene);
  - `bloqueo` (`sin_proveedor` | `sin_organismo` | nulo) · organismo `{id, nombre, enRuta}` · OT (nula si está bloqueado);
  - número visible y tipo del trámite · fecha de creación del trámite · días hábiles de espera;
  - `alerta`: la calcula el API (umbral **o** bloqueado), para no duplicar la regla en la web.
- **Correo:** lo anterior más el origen (`fuera_de_ruta` | `marcado`) y, si fue marcado, quién, fecha y hora.
- **Cliente:** lo anterior más el motivo, quién, fecha y hora. El API decide cuánto se ve (Nota N18).
- **Mensajeros activos:** `{id, nombre, proveedor}` de todos los proveedores · último mensajero de arriba usado por Operaciones.
- **Cifras:** se derivan de los pendientes (lo bloqueado cuenta en «Con alerta»). Las LT pendientes ya salen de `useLtPendientes`.
- **Escrituras:**
  - **Mandar a recoger:** documentos, **un mensajero por OT**, mensajero de arriba e `Idempotency-Key`. Devuelve el número y la hora. Responde 409 si algún documento ya salió; rechaza un documento bloqueado o una OT con un mensajero de otro proveedor.
  - **Cambiar recogida:** un mensajero por OT, mensajero de arriba y documentos devueltos.
  - **Devolver un documento a pendientes:** sin motivo.
  - **Liberar OT:** OT y motivo (1 a 300 caracteres). Responde 409 si la OT ya empezó, ya está cerrada o ya se liberó.
  - **Excepciones:** marcar correo (ids) · pasar al cliente (ids y motivo) · volver a pendientes (ids).

---

## 17. Maqueta

Descartable. Usa el shell, el tema y el kit **reales** de `apps/web/src` y sustituye la autenticación por `authStub.tsx`. Datos 100 % sintéticos (`mocks.ts`): placas «ZZ»; organismos, compañías, proveedores y personas inventados.

Levantarla desde la raíz del worktree (en esta sesión ya corre en el puerto 5193):

```bash
npx vite --config docs/ux/maquetas/epica-15021-recogida-dia/vite.config.mts --port 5193 --strictPort
```

y abrir `http://localhost:5193/?rol=operaciones&vista=lleno`.

Parámetros:

- `rol=operaciones|lider`. `lider` solo muestra el aviso «Sin vista del líder.» (anexo A).
- `vista=…` (tabla siguiente).
- `agrupar=compania|ot|ninguno`.
- `placas=1`: «Matrícula inicial» trae también la placa, así que aparece el filtro «Documento».
- `clientes=0`: sin acceso a «Clientes y proveedores»; el aviso de bloqueados va sin botón (se ve en `sin-proveedor`).
- `tema=oscuro`.
- `consola=etapas`: barra del bloque 5.

**Todo es interactivo:**
- marcar, filtrar, agrupar y mandar a recoger;
- cambiar el mensajero de una OT, resolver conflictos y desmarcar;
- ver, devolver y liberar;
- cambiar el mensajero de una recogida;
- correo y cliente.

Hay 0,7 s de espera simulada para que se vea el estado ocupado. Quien levanta el servidor lo detiene al terminar (P10).

**Solo maqueta:** la caja «Qué está viendo» (arriba de la página) y el toast que deja el botón «Ir a Clientes y proveedores» (en la app, ese botón navega a `/clients`).

| `vista` | Qué muestra |
|---|---|
| `lleno` (por defecto) | 33 pendientes en 8 OT, sin envíos todavía |
| `seleccion` | 3 seleccionados (todos de Logística Andina) y la barra de lote |
| `seleccion-mixta` | Selección que mezcla pendientes y correo: conteos «(k de n)» y la línea de desajuste |
| `filtros` | Compañía y fecha de creación activas |
| `alerta` · `sin-alertas` | Filtro Alerta con resultados y sin ellos |
| `sin-resultados` | Vacío de filtros |
| `excepciones` | Un documento del cliente (marcado el 11 dic.) y uno marcado como correo, con los dos bloques abiertos |
| `sin-proveedor` | Compañía con la logística encendida y sin proveedor:<br>- el aviso y las cifras con «2 sin proveedor»;<br>- los 2 bloqueados primero, con su chip;<br>- 3 pendientes y 1 bloqueado marcados, con «(3 de 4)» y la línea que lo explica.<br>Con `&clientes=0`, el aviso va sin botón |
| `cliente` · `cliente-lote` | Diálogo «Lo gestiona el cliente» con uno y con tres |
| `enviar` | **Caso a**: modal con un solo proveedor y la lista de excepción plegada |
| `enviar-excepcion` | Caso a con la excepción desplegada: la OT de Puerto Arena con Bruno Ejemplo |
| `conflicto` | **Caso b**, en conflicto:<br>- Mensajería del Valle: 4 documentos en 3 OT (ZZA 107 y ZZA 115 comparten la de Valle Claro);<br>- Envíos del Norte: 2 documentos en 2 OT.<br>«Mandar a recoger (9)» deshabilitado, con su motivo |
| `conflicto-resuelto` | **Caso b resuelto**:<br>- las OT de Mensajería del Valle con Carla Muestra (acción de grupo);<br>- la de ZZF 601 con Elena Ficticia;<br>- ZZF 604 desmarcado.<br>«Mandar a recoger (8)» habilitado |
| `sin-mensajeros` | Envíos del Norte sin mensajeros activos: solo desmarcar |
| `enviar-todo` | Los 33: 18 en conflicto (5 OT), resolubles con la acción de grupo |
| `error-envio` | Envío fallido dentro del modal |
| `enviada` | Recogidas 1 y 2 enviadas y 2 pendientes aprobados después (el mensajero de arriba preseleccionado es Bruno Ejemplo) |
| `siguiente` | Igual, con los 2 pendientes marcados para la recogida 3 |
| `ver-recogida` | Panel «Ver documentos» de la recogida 1: una caja por OT, con «Liberar OT» |
| `cambiar-mensajero` | Modal en modo cambio de la recogida 1 |
| `ot-abierta` | La recogida 2 del viernes 11 de diciembre sin cerrar, arriba y con alerta, más las 2 de hoy |
| `liberar-ot` | Diálogo «Liberar OT» sobre el panel de la recogida del viernes (OT Tránsito de Loma Verde · Mensajería del Valle) |
| `liberar-ot-error` | El mismo diálogo, con el motivo escrito y el error |
| `todo-enviado` | Tarjetas y «No queda nada pendiente.» |
| `otro-envio` | Otro usuario envió la recogida 3 con lo marcado |
| `desactualizada` | Falló el refresco con datos a la vista |
| `solo-lectura` | Sin permiso de cambiar: sin casillas, ⋮, «Cambiar mensajero», «Devolver a pendientes» ni «Liberar OT» |
| `cargando` · `error` · `vacio` | Estados de la vista |

**Dónde ver cada decisión de David (17:40, «desmarcar» y v2.1):**

- Caso a: `enviar`. Excepción por OT: `enviar-excepcion`.
- Caso b: `conflicto`, con capturas a 1366×768 y a 375×812. Una OT con dos filas: ZZA 107 y ZZA 115.
- Caso b resuelto: `conflicto-resuelto`.
- Solo desmarcar resuelve: `sin-mensajeros`.
- Conflicto grande: `enviar-todo`.
- El mismo modal al editar una recogida: `cambiar-mensajero`.
- Error de envío: `error-envio`.
- Compañía sin proveedor: `sin-proveedor` (y `&clientes=0`).
- OT sin cerrar y «Liberar OT»: `ot-abierta`, `liberar-ot` y `liberar-ot-error`. Desde `ot-abierta`, liberar las dos OT de la recogida del viernes la anula: su tarjeta sale de la sección y el foco va a «Pendientes».
- Flujo de punta a punta: desde `lleno`, `seleccion` o `siguiente`. Se marca, se pulsa «Mandar a recoger», se resuelve o se desmarca y se manda. Al final aparecen la tarjeta y el toast, y el foco va a la tarjeta.
- «Desmarcar los N de <proveedor>» es la casilla de la cabecera de la tabla del grupo (≥ lg) o la casilla delante del título (< lg): el mismo control que en la lista.

**Capturas** (en la carpeta de la maqueta):

| Archivo | Vista | Tamaño | Qué muestra |
|---|---|---|---|
| `v2-lista-seleccion-1366.png` | `seleccion` | 1366, alto de página | Lista con selección y barra de lote |
| `v2-modal-mensajero-un-proveedor-1366.png` | `enviar` | 1366×768 | Caso a, con la lista de excepción plegada |
| `v2-modal-excepcion-ot-1366.png` | `enviar-excepcion` | 1366, alto del modal | Excepción por OT desplegada |
| `v2-modal-conflicto-proveedor-1366.png` | `conflicto` | 1366×768 | Caso b tal como se abre, con el pie fijo y el motivo |
| `v2-modal-conflicto-proveedor-375.png` | `conflicto` | 375×812 | Caso b en celular |
| `v2-modal-conflicto-proveedor-completo-1366.png` | `conflicto` | 1366, alto del modal | Caso b entero, con los dos proveedores y la OT de dos filas |
| `v2-modal-conflicto-resuelto-1366.png` | `conflicto-resuelto` | 1366×768 | Caso b resuelto |
| `v2-modal-conflicto-resuelto-completo-1366.png` | `conflicto-resuelto` | 1366, alto del modal | Resuelto entero: Mensajería del Valle con Carla Muestra, la OT de ZZF 601 con Elena Ficticia y ZZF 604 desmarcado |
| `v2-modal-sin-mensajeros-completo-1366.png` | `sin-mensajeros` | 1366, alto del modal | Proveedor sin mensajeros |
| `v2-recogidas-enviadas-1366.png` | `enviada` | 1366, alto de página | Dos recogidas enviadas y lo pendiente |
| `v2-ver-recogida-1366.png` | `ver-recogida` | 1366×768 | Panel «Ver documentos»: una caja por OT, con «Liberar OT» |
| `v2-cambiar-mensajero-1366.png` | `cambiar-mensajero` | 1366×768 | Modal en modo cambio |
| `v2-error-envio-1366.png` | `error-envio` | 1366×768 | Error de envío en el modal |
| `v2-sin-proveedor-1366.png` | `sin-proveedor` | 1366, alto de página | Compañía sin proveedor: aviso con el botón debajo, cifras y filas bloqueadas |
| `v2-ot-abierta-1366.png` | `ot-abierta` | 1366, alto de página | Recogida del viernes sin cerrar, arriba y con alerta |
| `v2-liberar-ot-1366.png` | `liberar-ot` | 1366×768 | Diálogo «Liberar OT» sobre el panel |
| `v2-liberar-ot-error-1366.png` | `liberar-ot-error` | 1366×768 | Error al liberar |
| `v2-vacio-1366.png` | `vacio` | 1366, alto de página | Vacío total |
| `v2-vacio-todo-enviado-1366.png` | `todo-enviado` | 1366, alto de página | Todo enviado |
| `v2-movil-375.png` | `enviada` | 375, alto de página | Celular |
| `v2-oscuro-1366.png` | `enviada&tema=oscuro` | 1366, alto de página | Tema oscuro |

v2.1:
- Las 16 capturas `v2-` anteriores se regeneraron con el mismo nombre, por el nuevo texto del botón, el modal por OT y el panel por OT.
- Son nuevas `v2-modal-excepcion-ot`, `v2-sin-proveedor`, `v2-ot-abierta`, `v2-liberar-ot` y `v2-liberar-ot-error`.

Las capturas de la v1 están en `v1-modelo-anterior/`: son el modelo anterior y no valen como referencia.

---

## 18. Checklist de oficio

- [x] Se nombra qué vino a hacer cada quien y qué ve primero (§1)
- [x] Una primaria por superficie:
  - «Mandar a recoger (N)» en la barra de lote;
  - «Mandar a recoger (N)» o «Guardar cambios» en el modal;
  - «Liberar OT» en su diálogo;
  - «Marcar como gestión del cliente» en el suyo.
- [x] Lo que no es de esta visita queda fuera o a un clic: progreso de la ruta, bitácora, SOAT, detalle del trámite
- [x] Vacíos y errores con siguiente paso (§8), incluidos conflicto sin mensajeros, envío fallido, envío concurrente, compañía sin proveedor, OT sin cerrar y liberación fallida
- [x] Sin efectos vistosos; la única extensión del kit (pie fijo) está declarada (D-UX-4)
- [x] Comportamiento por debajo de lg escrito (§11)
- [x] Todo control con hover sutil y foco visible (kit)
- [x] Notificación elegida: toast cerrable para el resultado; tarjeta para lo enviado; `InlineAlert` para lo persistente (bloqueados, otro envío, refresco fallido)
- [x] Copy: FLITO, usted, sin «quitar» ni textos de recogida única, sin mecánica interna
- [x] Lo de la maqueta que no es producto está marcado (caja «Qué está viendo» y el toast del botón «Ir a Clientes y proveedores»)

---

## Anexo A · Confirmación del líder de logística (descartada, confirmado por David)

En la v1, el líder de logística confirmaba qué mensajero iba a cada organismo («Confirmar asignación»). Desde la decisión de David del 2026-12-12, **Operaciones elige el mensajero al mandar** y el líder no confirma nada. David lo confirmó al aprobar la v2: **no hay líder**.

Lo que servía se guarda, fuera de la compilación, por si vuelve:

- `docs/ux/maquetas/epica-15021-recogida-dia/retirado-confirmacion-lider/HoyLider.tsx`: la vista del líder tal como estaba.
- `…/retirado-confirmacion-lider/piezas-lider.tsx`: la tabla de asignación, el modal de asignar, la cabecera con chip, las constantes y el texto de los pasos.
- `…/retirado-confirmacion-lider/especificacion-v1-lider.md`: su especificación v1, copiada tal cual (antes era la sección A.1 de este documento), con el punto de enganche si vuelve. Este documento no tiene historial en git: ese archivo es lo que la conserva.
- Capturas de esa vista en `v1-modelo-anterior/` (`captura-lider-lleno.png`, `captura-lider-movil.png`).
