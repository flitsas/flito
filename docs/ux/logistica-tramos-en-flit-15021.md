# En camino y En FLIT: lo que pasa por las instalaciones de FLIT (Épica #15021 · pieza B3U) · UX full · v1

| | |
|---|---|
| Modo | **full**: dos pestañas nuevas en la consola de Logística (`/flito/logistica`), tres modales nuevos y siete deltas sobre pantallas que ya existen. Todo compuesto con el kit `components/flit/`; ningún componente ni color nuevo |
| Fuentes | Encargo B3U del hilo coordinador · contrato `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (tabla de eventos de tramo, §3.9 precio por origen/destino/medio, §3.10 cobro una vez por trámite, rutas de `/api/flito/logistica/flit`, §13.6 compatibilidad, §15 Q4 y Q5) · ADR-0039 (D4: el proveedor no ve precios; R13: entregas con mensajeros de FLITO) · `docs/ux/_principios-flito.md` · maquetas aprobadas de los bloques 1 y 2 (`epica-15021-recogida-dia`, `epica-15021-ruta-mensajero`) y su spec `logistica-recogida-dia-15021-slim.md` · código actual: `pages/FlitoLogistica.tsx`, `logistica/TabActas.tsx`, `logistica/ModalDespacharActa.tsx`, `ruta/LlegadaFlit.tsx`, `ruta/PasoEntrega.tsx`, `pages/FlitoRuta.tsx`, `logistica/FilaViajeLogistica.tsx`, `pages/tarifas/PanelLogistica.tsx`, `finanzas/PanelViajesLogistica.tsx`, `logistica/TabMotivosLlegada.tsx` |
| Maqueta | `docs/ux/maquetas/epica-15021-tramos-en-flit/`: descartable, con el shell y el kit reales y datos sintéticos. Vistas y capturas en el §19 |
| Estado | **Propuesta, pendiente del «ok» de David.** Sin ese «ok» `jiwoon` no codea. Quedan decisiones de forma con alternativas (§17) y preguntas de contrato (§18) |
| Fuera de alcance | Libreta de direcciones (bloque 4; hasta entonces la dirección es libre o vacía) · campana y push al mensajero (bloque 5) · consola por etapas (bloque 5) · «Hoy» y la recogida de «Mi ruta» (bloques 1 y 2, no cambian) · cobro al proveedor |

---

## 1. Qué vino a hacer cada quien

| Quién | Dónde | Qué vino a hacer | Qué ve primero |
|---|---|---|---|
| **Operaciones** | Escritorio, 1366. A veces, el celular en la recepción de FLIT | Confirmar lo que le entregan (un mensajero o un envío por correo) y sacar lo que espera en FLIT: con un mensajero, por paquetería o con un tercero | En «En camino», un grupo por mensajero con su primaria «Recibí todo lo de …». En «En FLIT», un grupo por compañía con los días y la alerta |
| **Coordinador del proveedor** | Escritorio | Saber qué de lo suyo va camino a FLIT y qué espera allí. Programar la entrega con uno de sus mensajeros | Lo mismo, solo de sus compañías y mensajeros. Sin precios (ADR-0039 D4) y sin salidas externas |
| **Mensajero** | Celular, 375 (PWA) | Saber qué lleva a FLIT, sin firmar nada, y qué tiene que recoger en FLIT para entregar | «Entregas» de «Mi ruta», con el estado dicho en palabras en cada tarjeta |
| **Financiera** | Escritorio | Fijar la tercera tarifa y ver qué se cobró por cada tramo de un trámite | El panel «Entrega de FLIT a cliente» en Tarifas. Los conceptos, en el panel «Viajes de logística» del Reporte de costos |

## 2. Dónde vive

- **Consola de Logística** (`/flito/logistica`): dos pestañas nuevas, «En camino» y «En FLIT», justo después de «Hoy» y en el orden del recorrido.
  - No llevan conteo: piden sus datos al entrar, como «Entregas».
  - Las ve quien tiene `logistica.consola.ver` y es Operaciones o proveedor (`soloSinEnlaceOProveedor`). El enlace compañía no las ve.
  - Con diez pestañas, a 1366 la última se corta y la tira se desplaza (comportamiento del kit). Ver D5.
- **«Actas»** (misma consola): «Firmar y despachar» pasa a «Despachar» y «Firmar llegada» pasa a «Recibir en «En camino»» (§10.1).
- **«Mi ruta»** del mensajero (`/flito/ruta`), sección «Entregas»: tres estados nuevos de tarjeta y el paso de entrega desde FLIT (§10.2).
- **Tarifas** de la compañía: tercer panel en el grupo «Logística» (§10.4).
- **Reporte de costos**, panel «Viajes de logística»: medio, conceptos nuevos y «Aplicar tarifa» (§10.5).
- **Detalle del trámite**, sección «Viajes adicionales»: medio y guía en la fila (§10.6).
- **«Motivos de llegada»**: los dos motivos del sistema, protegidos (§10.7).

## 3. Reglas de negocio que la pantalla respeta

| Regla (contrato) | Cómo se ve |
|---|---|
| **AC8.** Ningún paso interno pide dibujar firma a un usuario con sesión | Recibir, recibir por correo y despachar son un botón. Las líneas de efecto lo dicen: «queda registrado con su usuario y la hora; no hace falta firma». El lienzo queda solo para quien no tiene sesión: el tercero que recoge en FLIT y quien recibe en la compañía |
| **AC5.** En FLIT y paquetería = tarifa FLIT + costo | El panel de viajes muestra el «Viaje a FLIT» con su tarifa y la «Entrega desde FLIT» por paquetería con el costo del envío (captura `finanzas-externo`) |
| **AC6.** Enviar al cliente sin dirección no bloquea | «Sin dirección por ahora» está siempre disponible. El mensajero lo ve como «Sin dirección: llame a la compañía y confirme dónde entregar» |
| **Q4.** La paquetería queda «En tránsito» hasta que Operaciones confirma con sesión | El modal lo anuncia antes de registrar y el toast lo repite. Dónde se confirma después es la pregunta P7 |
| **Q5.** Un viaje automático sin tarifa se crea igual, con «sin tarifa» y «Aplicar tarifa» | Programar entrega no se bloquea; un aviso informativo lo explica. En Finanzas la línea lleva el chip «Sin tarifa», el botón «Aplicar tarifa» y no suma al total |
| **Un cuerpo = una compañía** (`companiaId` en programar y en salida externa) | En «En FLIT» la selección vive dentro de cada grupo de compañía (D1) |
| **Recibir por correo: un costo por compañía** (`porCompania[1..20]`) | Una sección por compañía, cada una con su «Costo del envío» |
| **R13.** Entregas con mensajeros del proveedor de la compañía y de FLITO | `<optgroup>` «Mensajeros de FLITO» y «Mensajeros de <proveedor>», en el mismo orden que `ModalDespacharActa`. Al coordinador, solo los suyos y sin rótulo |
| **ADR-0039 D4.** El proveedor no ve precios | El coordinador no ve tarifas ni costos, ni «Salida externa» |
| `dias_alerta_en_flit = 3` | «Día 1» neutro, «Día 2» advertencia y, desde el día 3, «Día 3 · alerta» en rojo. La palabra va en el texto, no solo en el color |
| **Cobro una vez por trámite** (LT antes que placa) | La placa del mismo tramo se ve como «Incluido · se cobra una vez por trámite» |
| Motivos automáticos `ruta_por_flit` y `correo_externo` | En «Motivos de llegada» aparecen con «Del sistema» y «Protegido», al final y sin flechas |
| `GET /en-camino` trae tramos `en_ruta` hacia FLIT más lo que está `por_correo`. `GET /en-flit` trae solo `en_flit` | Lo programado (`en_acta`) sale de «En FLIT». Lo encuentra en «Actas» (ver P8) |
| 422 `ProveedorLogisticaRequeridoError` al recibir por correo | La compañía sin proveedor sale bloqueada en la selección con el chip «Bloqueado · sin proveedor» y no entra a la barra |

## 4. Flujos

### F1. Recibir lo que trae un mensajero (Operaciones)

1. Ana llega a la recepción con su paquete. Operaciones abre «En camino» y ve el grupo «Ana Prueba · Logística Andina (7)».
2. Revisa los documentos contra la tabla.
3. Si todo está: pulsa **«Recibí todo lo de Ana Prueba (7)»**. El botón pasa a «Registrando…», el grupo sale de la lista y queda el toast «Recibidos en FLIT: 7 documentos de Ana Prueba. Ya están en «En FLIT».».
4. **Si falta uno:** pulsa «No llegó» en su fila. El modal «No llegó» pide el motivo (obligatorio); «Marcar «No llegó»» lo deja marcado en la fila (chip, motivo y «Deshacer»). Hasta aquí no se guarda nada.
5. La primaria pasa a **«Recibí 6 de Ana Prueba»**. Al confirmar se envían los recibidos y las excepciones en una sola petición. El toast dice: «… El que no llegó sigue en camino con su motivo.».

**Caminos tristes:**
- **409 (un tramo ya no está `en_ruta`: otra persona lo recibió o cambió):** no cambia nada. Toast cerrable «Lo de Ana Prueba cambió mientras lo revisaba. Actualizamos la lista; revise y vuelva a confirmar.» y la pestaña recarga. *(Sin vista en la maqueta.)*
- **Sin red o 5xx:** el grupo queda como estaba, con las marcas «No llegó». `toastError` del kit, con «Reintentar»: «No se pudo registrar la recepción. Revise la conexión e inténtelo de nuevo.». *(Sin vista en la maqueta.)*
- **403 (permiso o alcance):** el texto canónico de `MENSAJE_ESCRITURA_RECHAZADA`, y la pestaña recarga.
- **Todos marcados «No llegó»:** la primaria se deshabilita («Recibí 0 de …»). Que pueda guardarse una recepción con cero recibidos es la pregunta P4.

### F2. Recibir un envío por correo (Operaciones)

1. Llega el sobre de una transportadora. En «Llegan por correo», Operaciones marca lo que trajo el envío. La barra dice «3 seleccionados» y la primaria **«Recibir por correo (3)»**.
2. Si marcó un documento de una compañía sin proveedor, la primaria cuenta solo lo recibible («Recibir por correo (3 de 4)») y la barra explica el resto en la línea de desajuste.
3. Se abre el modal: transportadora (obligatoria), número de guía (opcional), una sección por compañía con sus documentos marcados y su **«Costo del envío»** (obligatorio; 0 si no tuvo costo).
4. **«Recibir 3 documentos»**: los documentos quedan en FLIT y salen de la lista. Toast: «Recibidos en FLIT por correo: 3 documentos. Ya están en «En FLIT».».

**Caminos tristes** (aviso rojo dentro del modal, nunca el error crudo; el modal no se cierra):
- **Campos vacíos:** errores bajo cada campo, y el foco va al primero.
- **409 `DocumentoEnOtError`:** «ZZC 320 entró en una recogida que sigue abierta: espere a que el mensajero cierre esa OT o libérela en «Hoy». Lo quitamos de esta recepción; revise y vuelva a confirmar.». El documento queda desmarcado con el chip «En una OT abierta».
- **409 `DocumentoNoPendienteError`:** «… ya no está pendiente: lo recogió un mensajero o ya avanzó. Lo quitamos …», con el chip «Ya no está pendiente».
- **422 compañía sin proveedor** (por carrera, si cambió mientras tanto): «<Compañía> no tiene proveedor de logística: asígnele uno en Parametrización para recibir sus documentos. La quitamos de esta recepción; puede confirmar el resto.».
- **422 documento de otra compañía:** no debería poder pasar desde esta UI, porque cada documento va en la sección de su compañía. Si llega, se trata como «cambió mientras lo revisaba» y la lista recarga.
- **Un documento llegó en el sobre pero no está en la lista:** se marca primero en «Hoy» como «Llega por correo a FLIT» (nota al pie de la sección; ver D3).

### F3. Programar la entrega de lo que espera en FLIT (Operaciones o coordinador)

1. En «En FLIT», dentro del grupo de la compañía, marca los documentos que salen. La barra del grupo muestra **«Programar entrega (3)»** y «Salida externa (3)» (esta última solo para Operaciones).
2. El modal lista los documentos con sus días, pide el **mensajero** y la **dirección de entrega**. La dirección viene preseleccionada con la de la ficha de la compañía; también se puede elegir «Sin dirección por ahora».
3. Operaciones ve la tarifa que se cobrará: «Se cobra la tarifa «Entrega de FLIT a cliente» de la compañía: $ 14.000 por trámite.». Si falta, ve un aviso informativo y no se bloquea (Q5; ver P12).
4. **«Programar entrega (3)»**: los documentos salen de «En FLIT». Toast: «Entrega programada con Ana Prueba: 3 documentos de Leasing Prueba S.A. Despáchela en «Actas» cuando pase a recogerla.». Al coordinador: «… FLIT se los entrega cuando pase a recogerlos.».
5. Ana lo ve en «Mi ruta» como «Recoger en FLIT y entregar» (ver P9).

**Caminos tristes:**
- **422 mensajero no asignable:** el error va bajo el select («Bruno Ejemplo ya no está disponible para entregas. Elija otro mensajero.») y la lista de mensajeros se recarga en silencio.
- **409 (un documento ya no está en FLIT o ya tiene un tramo vivo):** aviso rojo «No se programó nada.», con las placas quitadas, y la lista se ajusta. El resto sigue marcado para volver a confirmar.
- **Compañía sin dirección en la ficha:** el modal abre en «Sin dirección por ahora» con su explicación. El grupo ya lo advertía en su resumen («sin dirección en la ficha»).
- **Dirección incompleta:** con «Escribir la dirección», la dirección y el municipio son obligatorios: «Escriba la dirección, o elija «Sin dirección por ahora».».

### F4. Despachar la entrega programada (Operaciones, con sesión)

1. Ana pasa por FLIT. En «Actas», la fila «Leasing Prueba S.A. · Desde FLIT · entrega programada» tiene **«Despachar»**.
2. El modal «Despachar el viaje» muestra qué lleva, a dónde y cuándo se programó. El mensajero viene preseleccionado y se puede cambiar (R13).
3. **«Despachar a Ana Prueba»**: sin lienzo ni nombre (`acta_firmas.modo = 'sesion'`). Toast: «Viaje despachado a Ana Prueba.» (el mismo de hoy).
4. Los caminos tristes son los de hoy: 422 mensajero no asignable (recarga la lista y deja el modal abierto) y 403/404 (lista vieja: cierra y recarga).

### F5. Salida por paquetería (Operaciones)

1. En «En FLIT», marca y elige **«Salida externa (2)»**. En «¿Cómo sale?» queda elegida «Paquetería».
2. Transportadora, número de guía y costo del envío: **los tres obligatorios**. Debajo va la dirección (libre o vacía).
3. La línea de efecto avisa: «Quedan «En tránsito» hasta que usted confirme que la transportadora los entregó. …».
4. **«Registrar salida por paquetería»**. Toast: «Salida por paquetería registrada: 2 documentos de Leasing Prueba S.A., guía 7781-2290. Quedan en tránsito hasta que confirme la entrega.».

**Caminos tristes:**
- **400 o campos vacíos:** errores bajo cada campo. Si no hubo costo, se escribe 0.
- **409** (lo mismo que en F3): «No salió nada.», con las placas quitadas.
- **Confirmar que la transportadora entregó:** pregunta P7.

### F6. Lo recoge un tercero (Operaciones y el tercero, en FLIT)

1. En «Salida externa», «¿Cómo sale?»: **«Lo recoge un tercero»**.
2. Nombre de quien recoge y **firma dibujada** (el tercero no tiene sesión). No hay dirección: se lo lleva de FLIT (D8).
3. La línea de efecto avisa: «Quedan entregados al confirmar, con la firma de quien los recoge. No se cobra.».
4. **«Entregar a Marta Ejemplo»** (el botón toma el nombre escrito). Toast: «Entregados a Marta Ejemplo: 2 documentos de Leasing Prueba S.A.».
5. Si falta el nombre o la firma: «Escriba el nombre de quien recoge.» o «Falta la firma de quien recoge.».

### F7. El mensajero

- **Lleva a FLIT** (cerró la OT con destino FLIT): la tarjeta dice «Esperando confirmación de FLIT. Entréguelas en la recepción de FLIT. Allí confirman que llegaron: usted no tiene que firmar nada.». Ya no tiene «Firmar llegada».
- **Recoger en FLIT y entregar** (entrega programada, aún sin despachar): «Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar».». No tiene botones.
- **Para entregar** (ya despachado desde FLIT): «Entregar» y «Devolver el viaje», como hoy. Sin dirección: «Sin dirección: llame a la compañía y confirme dónde entregar.».
- El paso de entrega es el de hoy (nombre, cédula, firma y foto de quien recibe en la compañía), con el copy en usted y «licencia».

### F8. Finanzas

- **Ver qué se cobró:** el panel agrupa por viaje (tramo) y muestra el medio, la transportadora, la guía y la fecha. Por cada documento muestra el precio o el concepto.
- **Aplicar tarifa:**
  - con tarifa vigente: la línea toma el precio y queda el toast «Tarifa aplicada: $ 14.000 a la entrega desde FLIT.»;
  - sin vigencia: aviso persistente en el panel, «No se aplicó la tarifa. <Compañía> todavía no tiene tarifa «Entrega de FLIT a cliente». Cuando Financiera la fije en Tarifas, vuelva a aplicarla. La línea sigue sin tarifa.».
- Quién ve ese botón es la pregunta P6.

---

## 5. «En camino»

### 5.1 Escritorio (1366)

```
+------------------------------------------------------------------------------------------+
| Logística                                                                                |
| Trámites aprobados a la espera de su licencia de tránsito: de la recogida ... firmada.   |
+------------------------------------------------------------------------------------------+
  Hoy  [EN CAMINO]  En FLIT  Trámites 1.204  Viajes 12  Entregas  Actas 3  Viajes adic… >
+------------------------------------------------------------------------------------------+
| En camino a FLIT                                                                         |
| Lo que los mensajeros traen de los organismos y lo que llega por correo. Cuando le       |
| entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora,    |
| sin firma.                                                                               |
+------------------------------------------------------------------------------------------+
  Con mensajero · 3 mensajeros
+------------------------------------------------------------------------------------------+
| v Ana Prueba · Logística Andina  (7)                                                     |
|   2 organismos · cerró su última OT a las 10:05 a. m.                                    |
|  PLACA    TRÁMITE              DOCUMENTO             COMPAÑÍA          VIENE DE          |
|  ZZA 123  Traspaso             Licencia de tránsito  Leasing Prueba    Tránsito de Loma  |
|           Trámite 48201                                                Verde             |
|                                                                        cerró la OT a las |
|                                                                        9:20 a. m. [No llegó] |
|  ... (7 filas)                                                                           |
|  Revise que tiene los 7 documentos en la mano.        ( Recibí todo lo de Ana Prueba (7) )|
|  Si falta alguno, márquelo «No llegó».                                                   |
+------------------------------------------------------------------------------------------+
| v Carla Muestra · Mensajería del Valle  (4)   1 organismo · cerró la OT a las 10:40 a. m.|
|  ...                                                   ( Recibí todo lo de Carla Muestra (4) )|
+------------------------------------------------------------------------------------------+
| v Elena Ficticia · Envíos del Norte  (1)   ...         ( Recibí todo lo de Elena Ficticia (1) )|
+------------------------------------------------------------------------------------------+
| v Llegan por correo  (4)                                                                 |
|   No vienen con un mensajero: llegan en el envío de una transportadora. Marque lo que    |
|   trajo el envío y pulse «Recibir por correo».                                           |
|  [4 seleccionados  ( Recibir por correo (3 de 4) )                    Limpiar selección ]|
|  [1 marcado es de una compañía sin proveedor de logística: no se puede recibir hasta que |
|   se le asigne uno en Parametrización.                                                  ]|
|  [x] PLACA   TRÁMITE   DOCUMENTO   COMPAÑÍA            ORGANISMO     POR QUÉ LLEGA POR CORREO |
|  [x] ZZA 101 Traspaso  Licencia    Renting Ejemplo     T. Valle      Organismo fuera de ruta |
|                                                                      Se espera desde el 9 dic. |
|  [x] ZZE 510 Traspaso  Licencia    Comercial Ficticia  T. Santa      «Lo envían por correo   |
|                                    (Bloqueado · sin proveedor)        a FLIT» · Operador Demo |
|  ¿En el envío llegó un documento que no está en esta lista? Márquelo primero en «Hoy» como |
|  «Llega por correo a FLIT» y vuelva aquí.                                                |
+------------------------------------------------------------------------------------------+
```

Con una excepción marcada (captura `en-camino-excepcion`):

```
|  ZZB 221  Inscripción de prenda ...   (No llegó) El mensajero dice que se    [Deshacer]  |
|                                                  quedó en el organismo.                  |
|  1 marcado «No llegó»: sigue en camino con su motivo.     ( Recibí 6 de Ana Prueba )      |
```

### 5.2 Orden y contenido

1. Cabecera de la etapa (`CabeceraEtapa`): qué hay aquí y qué se hace, en una frase. Al coordinador: «Lo que sus mensajeros llevan a FLIT y lo que se espera por correo. FLIT confirma la recepción cuando se lo entregan.».
2. «Con mensajero · N mensajeros» y un `FlitAcordeon` (nivel 3) por mensajero, abierto por defecto, ordenado por la hora del último cierre.
   - **Título:** «<Mensajero> · <Proveedor>». **Cantidad:** documentos. **Resumen:** organismos y hora del último cierre.
   - **Tabla:** Placa · Trámite (tipo y número) · Documento · Compañía · Viene de (organismo y «cerró la OT a las …»).
   - **Columna de acción:** «No llegó» (`flitBtnSecondarySm`) o el chip «No llegó» con su motivo y «Deshacer».
   - **Pie del grupo:** la línea guía a la izquierda y la primaria a la derecha. Es la única primaria de la superficie; cada grupo tiene la suya porque cada mensajero llega por separado.
3. «Llegan por correo» (`FlitAcordeon` nivel 2): selección con la barra del kit (`.barra-tabla`), como «Hoy». Columnas: Placa · Trámite · Documento · Compañía · Organismo · Por qué llega por correo (motivo y desde cuándo o quién lo marcó).
4. Para el coordinador todo es de solo lectura: sin «No llegó», sin primarias y sin casillas. Ve sus mensajeros y el correo de sus compañías.

### 5.3 Celular (375)

`DataTable` pasa a tarjetas por documento (kit), con «No llegó» dentro de cada tarjeta. El pie del grupo apila la línea guía y la primaria a todo el ancho, y la barra de la selección del correo envuelve (`max-sm:grid-cols-1`). Captura `en-camino-375-claro-completo`.

Los grupos largos se pliegan con el acordeón. Por eso cada grupo cierra con su primaria: no hace falta recorrer todos.

## 6. Modal «Recibir por correo»

```
+-----------------------------------------------------------------+
|                 3 documentos · 2 compañías                  [x] |
|                       Recibir por correo                        |
| [! No se recibió nada.                                         ]|  <- solo tras 409/422
| [  ZZC 320 entró en una recogida que sigue abierta: ...        ]|
| Transportadora (obligatorio)       Número de guía (opcional)    |
| [Correo Ejemplo S.A.S.        ]    [5520-131               ]    |
| +-------------------------------------------------------------+ |
| | Renting Ejemplo S.A.S. · 2 documentos                        | |
| | [x] ZZA 101  Licencia de tránsito · Traspaso · Trámite 48213 | |
| | [x] ZZA 104  Licencia de tránsito · Levantamiento de prenda  | |
| | Costo del envío (obligatorio)                                | |
| | [$ 9.500                                                   ] | |
| | Lo que cobró la transportadora por los documentos de esta    | |
| | compañía. Se le cobra a la compañía.                         | |
| +-------------------------------------------------------------+ |
| | Flota Demo S.A.S. · 1 documento                              | |
| | [x] ZZC 320  ...                       (En una OT abierta)   | |
| | Costo del envío [$ 7.000] (deshabilitado si no hay marcados) | |
| +-------------------------------------------------------------+ |
| Quedan en FLIT, cada compañía con su costo. Queda registrado    |
| con su usuario y la hora; no hace falta firma.                  |
|                         (Cancelar)  (Recibir 3 documentos)      |
+-----------------------------------------------------------------+
```

Reglas:
- Una sección por compañía con su casilla por documento. Desmarcar dentro del modal saca el documento de la recepción.
- Una compañía sin documentos marcados queda fuera: su costo se deshabilita con la ayuda «Sin documentos marcados: esta compañía no entra en la recepción.».
- El costo es obligatorio solo para las compañías que entran. Lleva el prefijo «$» y su `label` oculto dice la compañía («Costo del envío de Renting Ejemplo S.A.S.»).
- La primaria cuenta lo que entra: «Recibir N documentos». Mientras envía: «Recibiendo…», y el cierre del modal queda bloqueado.

## 7. «En FLIT»

### 7.1 Escritorio (1366)

```
+------------------------------------------------------------------------------------------+
| En FLIT                                                                                  |
| Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale |
| y elija cómo: con un mensajero o por una salida externa.                                 |
+------------------------------------------------------------------------------------------+
  Compañía [Todas      v]   Alerta [Todos       v]
  13 documentos de 5 compañías · 5 con alerta (3 días hábiles o más en FLIT). Marque los que salen.
+------------------------------------------------------------------------------------------+
| v Leasing Prueba S.A.  (5)                                                               |
|   Logística Andina · el más antiguo va en el día 4 · 3 con alerta                        |
|  [3 seleccionados  ( Programar entrega (3) )  [Salida externa (3)]    Limpiar selección ]|
|  [x] PLACA    TRÁMITE                 DOCUMENTO      LLEGÓ A FLIT                EN FLIT |
|  [x] ZZA 107  Traspaso · 48231        Licencia de t. 9 dic. · con Ana Prueba    (Día 4 · alerta) |
|                                                      desde Tránsito de Loma Verde        |
|  [x] ZZC 318  Traspaso · 48238        Licencia de t. 10 dic. · con Bruno Ejemplo (Día 3 · alerta) |
|  [ ] ZZC 314  Cambio de color · 48236 Licencia de t. Hoy · por correo           (Día 1)  |
|                                                      Mensajería Exprés Demo              |
+------------------------------------------------------------------------------------------+
| v Renting Ejemplo S.A.S. (3) · Logística Andina · el más antiguo va en el día 4 · 2 con alerta |
| v Concesionario Muestra S.A. (2) · Mensajería del Valle · ... · sin dirección en la ficha |
| v Transportes Ejemplo S.A.S. (2: licencia y placa de ZZF 604) ...                        |
+------------------------------------------------------------------------------------------+
```

### 7.2 Orden y contenido

1. Cabecera de la etapa.
2. Filtros (`FlitSelect`): «Compañía» (solo las que tienen documentos) y «Alerta» («Todos» / «Solo con alerta»). Son filtros locales, sin URL.
3. Línea de resumen: totales, alertas con su umbral explicado y la instrucción.
4. Un `FlitAcordeon` (nivel 3) por compañía, ordenado por el día más antiguo.
   - **Resumen:** proveedor (no se muestra al coordinador) · «el más antiguo va en el día N» o «todo llegó hoy» · «N con alerta» · «sin dirección en la ficha».
   - **Tabla con selección:** Placa · Trámite · Documento · Llegó a FLIT (fecha y «con <mensajero>» o «por correo», y debajo el organismo o la transportadora) · En FLIT (chip de días).
   - **Barra de selección del grupo** (aparece al marcar): primaria «Programar entrega (N)», secundaria navy «Salida externa (N)» (solo Operaciones) y «Limpiar selección».
5. Al coordinador: solo sus compañías, sin precios ni «Salida externa». La cabecera dice «… Marque lo que sale y programe la entrega con uno de sus mensajeros.».
6. Si se marca en dos compañías, cada grupo tiene su barra y su acción: un cuerpo lleva una sola compañía (D1).

### 7.3 Celular (375)

Los filtros se apilan, la tabla pasa a tarjetas con casilla y la barra del grupo envuelve con las acciones a todo el ancho. Captura `en-flit-seleccion-375-claro-completo`.

## 8. Modal «Programar entrega»

```
+-----------------------------------------------------------------+
|              Leasing Prueba S.A. · 3 documentos             [x] |
|                       Programar entrega                         |
| [! No se programó nada. ZZC 318 ya no está en FLIT ...       ]  |  <- solo tras 409
| +-------------------------------------------------------------+ |
| | ZZA 107  Licencia de tránsito · Traspaso · 48231 (Día 4 · alerta) |
| | ZZA 112  ...                                    (Día 4 · alerta) |
| | ZZC 318  ...                                    (Día 3 · alerta) |
| +-------------------------------------------------------------+ |
| Mensajero (obligatorio)                                         |
| [Ana Prueba                                               v]    |
|   (optgroup «Mensajeros de FLITO», «Mensajeros de Logística Andina») |
| Del proveedor de la compañía o de FLITO. La ve en su ruta para  |
| pasar a recogerla en FLIT.                                      |
| Dirección de entrega                                            |
| (o) Escribir la dirección   ( ) Sin dirección por ahora         |
| Dirección (obligatorio)          Municipio (obligatorio)        |
| [Calle 10 # 43-20, oficina 501]  [Loma Verde              ]     |
| Indicaciones (opcional)                                         |
| [Ej.: recepción del piso 5, preguntar por Contabilidad    ]     |
| Contacto (opcional)              Teléfono del contacto (opcional) |
| Tomada de la ficha de la compañía. Si la cambia aquí, vale solo |
| para esta entrega.                                              |
| Se cobra la tarifa «Entrega de FLIT a cliente» de la compañía:  |
| $ 14.000 por trámite.                                           |
| Ana Prueba la ve en «Mi ruta» como «Recoger en FLIT y           |
| entregar». Los documentos siguen en FLIT hasta que usted se los |
| despache en «Actas».                                            |
|                       (Cancelar)  (Programar entrega (3))       |
+-----------------------------------------------------------------+
```

Variantes:
- **Sin dirección en la ficha** (captura `programar-sin-direccion`): abre en «Sin dirección por ahora», con «La entrega sale sin dirección: el mensajero confirma con la compañía dónde entregar. No hace falta para seguir.».
- **Sin tarifa** (Operaciones): aviso informativo «Sin tarifa «Entrega de FLIT a cliente»» con el texto «<Compañía> no tiene esa tarifa vigente. La entrega se programa igual y el viaje queda «sin tarifa» hasta que Financiera la fije y se aplique.».
- **Coordinador:** sin la línea de tarifa; solo sus mensajeros, sin rótulos de grupo; y el texto de efecto dice «… hasta que FLIT se los entregue.».
- **422 mensajero** (captura `programar-error-mensajero`) y **409 documentos** (captura `programar-error-docs`): ver F3.

## 9. Modal «Salida externa»

```
+-----------------------------------------------------------------+      +--------------------------------------------+
|              Leasing Prueba S.A. · 2 documentos             [x] |      |  ... ¿Cómo sale?                           |
|                        Salida externa                           |      |  ( ) Paquetería   (o) Lo recoge un tercero |
| ZZA 107 Licencia de tránsito · Traspaso · 48231                 |      |  Nombre de quien recoge (obligatorio)      |
| ZZA 112 Licencia de tránsito · Traspaso · 48235                 |      |  [Marta Ejemplo                       ]    |
| ¿Cómo sale?                                                     |      |  Firma de quien recoge (obligatorio)       |
| (o) Paquetería                   ( ) Lo recoge un tercero       |      |  +--------------------------------------+  |
|     Una transportadora lo lleva      Alguien lo recoge en FLIT  |      |  |            (lienzo de firma)         |  |
|     a la compañía. Se cobra el       y firma aquí. Sin cobro.   |      |  +--------------------------------------+  |
|     costo del envío.                                            |      |  Firmado                         Limpiar  |
| Transportadora (oblig.)  Número de guía (oblig.)  Costo (oblig.)|      |  Quedan entregados al confirmar, con la    |
| [Mensajería Exprés Demo] [7781-2290        ]     [$ 22.500   ]  |      |  firma de quien los recoge. No se cobra.   |
|                                                  Se le cobra a  |      |         (Cancelar) (Entregar a Marta Ejemplo) |
|                                                  la compañía.   |      +--------------------------------------------+
| Dirección de entrega: (o) Escribir la dirección ( ) Sin dirección por ahora |
| ... (mismo bloque que «Programar entrega»)                      |
| Quedan «En tránsito» hasta que usted confirme que la            |
| transportadora los entregó. Queda registrado con su usuario y   |
| la hora.                                                        |
|                 (Cancelar)  (Registrar salida por paquetería)   |
+-----------------------------------------------------------------+
```

Reglas:
- Solo Operaciones (`soloSinEnlace`).
- El radio cambia el formulario. Lo escrito en el otro medio no se pierde mientras el modal sigue abierto.
- La primaria nombra el resultado: «Registrar salida por paquetería» o «Entregar a <nombre>» («Entregar al tercero» mientras no haya nombre).
- La firma se pide aquí porque el tercero no tiene sesión. En el celular (de pie en la recepción) el lienzo ocupa todo el ancho (captura `salida-tercero-375-claro`).

---

## 10. Deltas sobre pantallas que ya existen

### 10.1 «Actas» y `ModalDespacharActa.tsx` → «Despachar el viaje»

Fila de «Actas» (`TabActas.tsx`; tabla y tarjetas):

```
| EMPRESA                                  LIC.  MENSAJERO      ESTADO       RECEPTOR  ACCIONES                     |
| Leasing Prueba S.A.                       3    Ana Prueba     (Generada)   —         Ver · Despachar              |
|   Desde FLIT · entrega programada                                                                                 |
| Concesionario Muestra S.A.                2    Carla Muestra  (Despachada) —         Ver · Recibir en «En camino» |
|   A FLIT                                                                                                          |
```

- «Firmar y despachar» → **«Despachar»** (`aria-label` «Despachar acta de <empresa>»).
- «Firmar llegada» → **«Recibir en «En camino»»**: cambia a esa pestaña, donde se recibe por mensajero (D4).
- La fila de una entrega programada lleva el subtítulo «Desde FLIT · entrega programada». Al coordinador le dice «Desde FLIT. Operaciones de FLITO la despacha cuando su mensajero pase por ella.» y no le muestra «Despachar» (P14).
- La fila de una entrega programada no muestra «Devolver»: el contrato no trae cómo se anula (P13).

Modal (captura `despachar-1366-claro`):

```
+---------------------------------------------------+
|     Entrega programada · Leasing Prueba S.A.  [x] |
|               Despachar el viaje                  |
| Lleva        3 documentos: ZZA 107, ZZA 112, ZZC 318 |
| Entrega en   Calle 10 # 43-20, oficina 501, Loma Verde |
| Programada   hoy, 11:20 a. m.                     |
| Mensajero (obligatorio)                           |
| [Ana Prueba                                  v]   |
| El que se eligió al programar la entrega. Si se   |
| la lleva otro, cámbielo aquí.                     |
| Los documentos salen de FLIT con Ana Prueba.      |
| Queda registrado con su usuario (Operador Demo) y |
| la hora: no hace falta firma.                     |
|             (Cancelar)  (Despachar a Ana Prueba)  |
+---------------------------------------------------+
```

- Se quitan «Nombre de quien entrega» y el lienzo (D6). El título pasa de «Firmar entrega y despachar» a «Despachar el viaje».
- Se conservan:
  - la carga de mensajeros por acta (`GET /actas/:id/mensajeros`) con sus estados (cargando, error con «Reintentar» y «sin mensajeros»);
  - el 422 y la recarga silenciosa;
  - el toast «Viaje despachado a <mensajero>.».
- Lo nuevo del dato: el mensajero programado preseleccionado, y «Entrega en» con «Sin dirección» si va vacía (P11).

### 10.2 «Mi ruta» del mensajero: `LlegadaFlit.tsx`, `FlitoRuta.tsx` y `PasoEntrega.tsx`

```
+-----------------------------------------+
| Entregas · 3                            |
| +-------------------------------------+ |
| | Leasing Prueba S.A.          A FLIT | |
| | 4 licencias: ZZB 215, ZZB 221, ...  | |
| | Esperando confirmación de FLIT      | |
| | Entréguelas en la recepción de FLIT.| |
| | Allí confirman que llegaron: usted  | |
| | no tiene que firmar nada.           | |
| |                  (Devolver el viaje)| |
| +-------------------------------------+ |
| | Leasing Prueba S.A.     Desde FLIT  | |
| | 3 licencias: ZZA 107, ZZA 112, ...  | |
| | Calle 10 # 43-20, oficina 501, ...  | |
| | Recoger en FLIT y entregar          | |
| | Pase por FLIT a recogerlas. Cuando  | |
| | se las entreguen allí, aquí aparece | |
| | «Entregar».                         | |
| +-------------------------------------+ |
| | Renting Ejemplo S.A.S.  Desde FLIT  | |
| | 2 licencias: ZZB 204, ZZB 207       | |
| | Sin dirección: llame a la compañía  | |
| | y confirme dónde entregar.          | |
| | (            Entregar             ) | |
| | (Devolver el viaje)                 | |
| +-------------------------------------+ |
+-----------------------------------------+
```

- **`LlegadaFlit.tsx`:**
  - `LlegadaFlitForm` sale del recorrido del mensajero. La tarjeta del viaje a FLIT pierde «Firmar llegada» y dice «Esperando confirmación de FLIT».
  - `LlegadaFlitModal` («Firmar llegada» desde «Actas») deja de abrirse: la recepción es la de «En camino».
  - El estado `esperando_flit` es el tramo `en_ruta` con destino FLIT.
- **`FlitoRuta.tsx`:** la tarjeta nueva «Recoger en FLIT y entregar» (tramo `registrado` de una entrega programada; ver P9) y la etiqueta «Desde FLIT» en las entregas con origen FLIT. «Devolver el viaje» no cambia.
- **`PasoEntrega.tsx`:** el paso de entrega al cliente es el de hoy. Cambia esto:
  - **origen FLIT:** «N licencias · desde FLIT»;
  - **sin dirección:** «Sin dirección: llame a la compañía y confirme dónde entregar.»;
  - **copy en usted y sin «LT»:**

| Hoy | Pasa a |
|---|---|
| «LT de este viaje» | «Licencias de este viaje» |
| «Marca las que NO entregas. Las demás quedan entregadas.» | «Marque las que no entrega. Las demás quedan entregadas.» |
| «Para devolver las N LT usa Devolver el viaje, no esta entrega.» | «Para devolver las N licencias use «Devolver el viaje», no esta entrega.» |
| «Escribe el nombre completo de quien recibe» | «Escriba el nombre completo de quien recibe.» |
| «La cédula debe tener solo números (5 a 12 dígitos)» | «Escriba la cédula solo con números (de 5 a 12).» |
| «La firma es muy pesada. Bórrala y vuelve a firmar con trazos más cortos.» | «La firma es muy pesada. Bórrela y vuelva a firmar con trazos más cortos.» |
| «N LT · destino Cliente» | «N licencias · desde FLIT» (o «… · directo» si viene del organismo) |
| `lib/viajesCliente.ts`: «La entrega necesita al menos una LT. Para devolver todas usa Devolver el viaje.» | «La entrega necesita al menos una licencia. Para devolver todas, use «Devolver el viaje».» |
| `lib/viajesCliente.ts`: «No se pudo registrar la entrega. Nombre, cédula y firma siguen aquí; vuelve a intentarlo.» | «No se pudo registrar la entrega. Nombre, cédula y firma siguen aquí; vuelva a intentarlo.» |
| `FlitoRuta.tsx`, vacío de «Entregas»: «No tienes viajes despachados para entregar. Cuando te despachen un viaje, aparece aquí.» | «No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí.» (ahora también hay tarjetas que no son viajes despachados) |

Los tres últimos textos no tienen vista en la maqueta.

  - **Tamaños del mensajero:** controles de 48 px y texto de 16 px (los mismos de la maqueta del bloque 2).

### 10.3 «Motivos de llegada» (`TabMotivosLlegada.tsx`)

Calco de la maqueta aprobada del bloque 2, ahora con los dos motivos del sistema:

```
| MOTIVO                                                     ESTADO     ACCIONES              |
| El cliente pidió pasar por FLIT                            (Activo)   [^][v] Editar  ...   |
| ...                                                                                         |
| Ruta por FLIT  (Del sistema)                               (Activo)   Protegido             |
|   FLITO lo pone solo cuando una compañía va a FLIT al cerrar la OT. No se puede renombrar ni desactivar. |
| Llega por correo / externo  (Del sistema)                  (Activo)   Protegido             |
|   FLITO lo pone solo al recibir en FLIT lo que llegó por correo. No se puede renombrar ni desactivar. |
```

Los motivos del sistema van al final, sin flechas, sin «Editar» y sin menú. «Protegido» (candado) se enlaza con su explicación por `aria-describedby`.

### 10.4 Tarifas: tercera tarifa (`PanelLogistica.tsx`)

```
 LOGÍSTICA  (Gestiona FLITO)
+-----------------------+ +-----------------------+ +--------------------------------------+
| Entrega a cliente     | | Entrega a FLIT        | | Entrega de FLIT a cliente            |
| $ 18.000              | | Se cobra solo cuando  | | Se cobra cuando un mensajero lleva al |
| Desde 1 nov 2026 ·    | | la LT pasa por FLIT.  | | cliente lo que esperaba en FLIT.      |
| Financiera Demo       | | $ 16.000              | | Sin configurar (Falta)               |
| (Cambiar) (Historial) | | ...                   | | Mientras falte, esas entregas salen   |
| (Dejar de cobrar)     | |                       | | igual y quedan «sin tarifa» en el     |
|                       | |                       | | Reporte de costos hasta que se aplique. |
|                       | |                       | | (Fijar valor) (Historial) (Dejar de cobrar, deshab.) |
+-----------------------+ +-----------------------+ +--------------------------------------+
```

- **Concepto y nombre:** `logistica_flit_cliente` = **«Entrega de FLIT a cliente»** (`etiquetaLlave`; D10). Nota: «Se cobra cuando un mensajero lleva al cliente lo que esperaba en FLIT.».
- **Aviso de falta propio:** «Mientras falte, esas entregas salen igual y quedan «sin tarifa» en el Reporte de costos hasta que se aplique.». No dice «no se puede registrar», porque Q5 no bloquea.
- **Rejilla:** `grid-cols-1 sm:grid-cols-2 xl:grid-cols-3`, de modo que a 1366 caben las tres en una fila. Edición en sitio, historial y «Dejar de cobrar»: sin cambios.
- **Capturas:** `tarifas` (falta) y `tarifas-lleno` (con valor).
- **B3U-a, el panel antes de N2 (decisión del equipo, 2026-12-13):**
  - Mientras el único camino de FLIT al cliente sea «Enviar a cliente», que responde 422 sin tarifa (decisión de S1 en N1), el aviso de falta dice: «Mientras falte, «Enviar a cliente» no registra viajes desde FLIT para esta compañía.».
  - B3U-b vuelve al texto de arriba cuando exista la entrega programada, que no bloquea y deja `sin_tarifa` (P12, Q5).

### 10.5 Reporte de costos: panel «Viajes de logística» (`PanelViajesLogistica.tsx`)

```
+------------------------------------------------+
| Viajes de logística · 48231 · ZZA107       [x] |
| Estimado con los viajes registrados            |
| [! No se aplicó la tarifa. Renting ... ]       |  <- solo con sinVigencia
| Viaje a FLIT                                   |
| Mensajero · 9 dic.                             |
|   Licencia de tránsito              $ 16.000   |
|   Placa                             Incluido   |
|                  se cobra una vez por trámite  |
| ---------------------------------------------- |
| Entrega desde FLIT                             |
| Mensajero · 14 dic.                            |
|   Licencia de tránsito  (Sin tarifa) (Aplicar tarifa) |
|   Placa                             Incluido   |
| ---------------------------------------------- |
| 2 viajes                Total logística $ 16.000 |
| Una línea sin tarifa no suma al total ni se    |
| liquida hasta que se aplique.                  |
+------------------------------------------------+
```

- **Agrupa por viaje (tramo)** con `trasladoId`. La cabecera del viaje es «Viaje a FLIT», «Llegó a FLIT por correo», «Entrega desde FLIT», «Lo recogió un tercero en FLIT» o «Viaje al cliente». Debajo van el medio, la transportadora, la guía y la fecha.
- **Por documento:**
  - precio (`logistica_*`);
  - «Incluido · se cobra una vez por trámite» (`incluido`);
  - precio y «costo del envío» (`costo_externo`);
  - «Sin cobro» (`sin_cobro`);
  - chip «Sin tarifa» y «Aplicar tarifa» (`sin_tarifa`).
- **Pie:** el conteo de viajes es el de **tramos**, no el de líneas (P10). Con líneas sin tarifa, debajo va la nota en naranja.
- **«Aplicar tarifa»:**
  - es la única acción del panel y rompe su «solo lectura» (D7; P6);
  - mientras aplica dice «Aplicando…»;
  - si aplica, deja un toast;
  - con `sinVigencia`, deja un `InlineAlert` de advertencia persistente dentro del panel (es un estado que sigue ahí, no un evento).
- **Capturas:**
  - `finanzas`: AC5 con mensajero y Q5;
  - `finanzas-externo`: AC5 con paquetería;
  - `finanzas-correo-tercero`: llega por correo y lo recoge un tercero;
  - `finanzas-sin-vigencia`: «Aplicar tarifa» sin tarifa vigente.
- **Nota para `jiwoon`:** hoy las listas del panel usan `divide-y` con `style={{ borderColor }}` en el `<ul>`. En Tailwind 4 eso pinta los separadores en `currentColor` (se ve en la maqueta antes de corregirla). Use `divide-[color:var(--color-border)]`.

### 10.6 Detalle del trámite: «Viajes adicionales» (`FilaViajeLogistica.tsx`)

```
| VIAJES ADICIONALES                                                    |
| 3 viajes                                          $ 38.500 adicionales |
| Viaje 2 · $ 16.000 · Tarifa                                   (Quitar) |
| Mensajero · El cliente pidió pasar por FLIT · Operador Demo · 10 dic 3:40 p. m. |
| Viaje 3 · $ 22.500 · Costo del envío                          (Quitar) |
| Paquetería · Mensajería Exprés Demo · guía 7781-2290 · Operador Demo · 14 dic 10:20 a. m. |
```

La segunda línea empieza por el **medio** (en negrita, tinta 2) y, si hay transportadora y guía, las nombra. Lo demás de la fila (quitar en fila, foco y Esc) no cambia. La forma depende de P5.

### 10.7 Consola: pestañas (`FlitoLogistica.tsx`)

- Operaciones: Hoy · **En camino** · **En FLIT** · Trámites · Viajes · Entregas · Actas · Viajes adicionales · LT pendientes · Motivos de llegada.
- Coordinador: Hoy · **En camino** · **En FLIT** · Trámites · Entregas · Actas.
- Las nuevas aparecen por función (`logistica.consola.ver`) y por enlace (sin enlace o proveedor). Las acciones dentro de ellas, por su función:
  - recibir y recibir por correo: `logistica.flit.recibir`;
  - programar: `logistica.traslado.registrar`;
  - salida externa: Operaciones.
- Sin la función, la acción no se pinta; no se deshabilita.

---

## 11. Los cuatro estados y los caminos tristes

| Vista | Cargando | Error | Vacío | Lleno |
|---|---|---|---|---|
| «En camino» | Esqueleto de la etapa (cabecera y dos grupos con filas y botón), `role="status"` «Cargando lo que viene en camino» | `ErrorVista` «No pudimos cargar lo que viene en camino. Revise su conexión e inténtelo de nuevo.» con «Reintentar» | `Vacio` «Nada en camino a FLIT.» y el detalle de cómo llega algo aquí (cierre de OT con destino FLIT, «Llega por correo a FLIT» en «Hoy») | Grupos por mensajero y la sección de correo |
| «Llegan por correo» (sección) | La de la pestaña | La de la pestaña | «No se espera nada por correo. Lo que se marque «Llega por correo a FLIT» en «Hoy» aparece aquí.» | Tabla con selección |
| «En FLIT» | Esqueleto de la etapa, «Cargando lo que está en FLIT» | `ErrorVista` «No pudimos cargar lo que está en FLIT. …» con «Reintentar» | «No hay documentos en FLIT.» y «Lo que se recibe en «En camino» aparece aquí, por compañía, para programar su entrega.». Con filtros: «Ningún documento en FLIT con estos filtros.» y «Quitar filtros» | Grupos por compañía |
| Modales | — | `InlineAlert` de peligro arriba, con lo que pasó y qué hacer. El modal sigue abierto con lo escrito | — | — |
| «Despachar el viaje» | `select` deshabilitado «Cargando mensajeros…» (hoy) | «No se pudieron cargar los mensajeros.» con «Reintentar» (hoy) | Sin mensajeros: el aviso de hoy | — |
| «Entregas» de «Mi ruta» | Los de hoy (bloque 2) | Los de hoy | El de hoy, con el copy nuevo de §10.2: «No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí.» | Tarjetas con los tres estados nuevos |
| Panel de viajes (Finanzas) | Esqueleto de hoy | Los de hoy (403, 404, reintentable) | Los de hoy | Agrupado por viaje |

**Conexión lenta:**
- Toda primaria muestra su estado ocupado («Registrando…», «Recibiendo…», «Programando…», «Despachando…», «Aplicando…»).
- Durante la petición no se puede pulsar dos veces y el modal no se cierra (`cierreBloqueado`).
- No hay actualización optimista: la lista cambia con la respuesta.

**Permiso denegado:**
- Sin la función, la acción no existe.
- Un 403 al escribir muestra el texto canónico `MENSAJE_ESCRITURA_RECHAZADA` y recarga (como `ModalDespacharActa`).
- Un 403 al leer la pestaña usa `mensajeLecturaLogistica`.

**Concurrencia:** todo 409 se explica en palabras de negocio, recarga lo que cambió y deja la selección ajustada para volver a confirmar. Nunca muestra el error crudo.

## 12. Copy (textos reales, trato de usted)

| Lugar | Texto |
|---|---|
| Pestañas | «En camino» · «En FLIT» |
| Cabecera «En camino» | «En camino a FLIT» / «Lo que los mensajeros traen de los organismos y lo que llega por correo. Cuando le entreguen los documentos, confírmelo aquí: queda registrado con su usuario y la hora, sin firma.» |
| Grupo de mensajero | «Ana Prueba · Logística Andina» (7) · «2 organismos · cerró su última OT a las 10:05 a. m.» |
| Línea guía del grupo | «Revise que tiene los 7 documentos en la mano. Si falta alguno, márquelo «No llegó».» (para uno: «Revise que tiene el documento en la mano. Si no llegó, márquelo «No llegó».») |
| Primaria del grupo | «Recibí todo lo de Ana Prueba (7)» · con excepciones «Recibí 6 de Ana Prueba» · ocupado «Registrando…» |
| Excepción | Botón «No llegó» (`aria-label` «No llegó: Licencia de tránsito ZZB 221») · modal «No llegó», «Motivo (obligatorio)», «Se guarda cuando confirme la recepción de lo de Ana Prueba. Este documento no entra a FLIT: sigue en camino, con su motivo, para revisarlo con el mensajero.», «Marcar «No llegó»» · en la fila: chip «No llegó», motivo y «Deshacer» |
| Toasts de recepción | «Recibidos en FLIT: 7 documentos de Ana Prueba. Ya están en «En FLIT».» · «… El que no llegó sigue en camino con su motivo.» · «Recibidos en FLIT por correo: 3 documentos. Ya están en «En FLIT».» |
| Correo | «Llegan por correo» · «No vienen con un mensajero: llegan en el envío de una transportadora. Marque lo que trajo el envío y pulse «Recibir por correo».» · «Recibir por correo (3 de 4)» · desajuste «1 marcado es de una compañía sin proveedor de logística: no se puede recibir hasta que se le asigne uno en Parametrización.» · nota «¿En el envío llegó un documento que no está en esta lista? Márquelo primero en «Hoy» como «Llega por correo a FLIT» y vuelva aquí.» |
| Modal correo | «Recibir por correo» · «Transportadora (obligatorio)» · «Número de guía (opcional)» · «Costo del envío (obligatorio)» · «Lo que cobró la transportadora por los documentos de esta compañía. Se le cobra a la compañía.» · «Quedan en FLIT, cada compañía con su costo. Queda registrado con su usuario y la hora; no hace falta firma.» · «Recibir 3 documentos» · errores: «Escriba la transportadora que trajo el envío.», «Escriba el costo del envío de esta compañía. Si no tuvo costo, escriba 0.» · aviso «No se recibió nada.» y los textos de F2 |
| Cabecera «En FLIT» | «Lo que está en las instalaciones de FLIT, por compañía, con sus días. Marque lo que sale y elija cómo: con un mensajero o por una salida externa.» |
| Días | «Día 1» · «Día 2» · «Día 3 · alerta» |
| Barra del grupo | «3 seleccionados» · «Programar entrega (3)» · «Salida externa (3)» · «Limpiar selección» |
| Programar | Textos de §8 · toast «Entrega programada con Ana Prueba: 3 documentos de Leasing Prueba S.A. Despáchela en «Actas» cuando pase a recogerla.» |
| Salida externa | Textos de §9 · toasts de F5 y F6 · errores «Escriba la transportadora.», «Escriba el número de guía: con él se sigue el envío.», «Escriba el costo del envío. Si no tuvo costo, escriba 0.», «Escriba el nombre de quien recoge.», «Falta la firma de quien recoge.» |
| Despachar | Textos de §10.1 |
| Mensajero | Textos de §10.2 |
| Tarifas | «Entrega de FLIT a cliente» · nota y aviso de §10.4 |
| Finanzas | Textos de §10.5 |

Voz: FLITO, usted, «licencia» para el mensajero, ninguna mecánica interna (ni «tramo», ni «en_ruta», ni «sesión»). «Con su usuario y la hora» dice lo mismo que «sesión», en palabras de quien lo usa.

## 13. Componentes y sus estados

| Pieza | Kit | Estados |
|---|---|---|
| `EtapaEnCamino` (nueva) | `CabeceraEtapa` (`FlitCard`) · `FlitAcordeon` n3 y n2 · `DataTable` (con selección en el correo) · `GradientButton` · `StatusChip` · `Placa` · `Cargador` | Cargando, error, vacío, lleno · grupo abierto/cerrado · fila normal / «No llegó» · primaria normal/ocupada/deshabilitada (0 recibibles) · solo lectura (coordinador o sin `logistica.flit.recibir`) |
| `ModalNoLlego` (nueva, dentro de la etapa) | `FlitModal` · `textarea` `flitInp` | Vacío (primaria deshabilitada) · con motivo |
| `ModalRecepcionCorreo` (nueva) | `FlitModal` · `Campo` (`flitInp` + rótulo, ayuda y error) · `InlineAlert` danger · `StatusChip` | Lleno · validación · error 409/422 · ocupado · compañía sin marcados (costo deshabilitado) |
| `EtapaEnFlit` (nueva) | `CabeceraEtapa` · `FlitSelect` · `FlitAcordeon` n3 · `DataTable` con selección · `.barra-tabla` · `GradientButton` primary y secondary · `StatusChip` · `Cargador` | Cargando, error, vacío, vacío por filtros, lleno · selección por grupo · coordinador |
| `ModalProgramarEntrega` (nueva) | `FlitModal` · `ListaDocs` · `SelectMensajero` (`<select>` + `optgroup`) · `BloqueDireccion` (`Opcion` radio + `Campo`) · `InlineAlert` info/danger | Lleno · sin dirección · sin tarifa · 422 · 409 · validación · ocupado · coordinador |
| `ModalSalidaExterna` (nueva) | `FlitModal` · `Opcion` · `Campo` · `BloqueDireccion` · `FirmaCanvas` | Paquetería · tercero · validación de cada uno · ocupado |
| `BloqueDireccion` (nueva, compartida) | `fieldset` + `legend` · `Opcion` · `Campo` | Escribir (prellenado de la ficha o vacío) · sin dirección · validación |
| `ModalDespacharActa` (cambia) | Igual que hoy, sin `FirmaCanvas` | Los de hoy, sin el estado «falta firma» |
| Tarjetas de «Entregas» (cambian) | `card` · `Estado` en texto de 16 px · `flitBtnPrimary` / `flitBtnDanger` de 48 px | Esperando confirmación de FLIT · recoger en FLIT · para entregar (con o sin dirección) |
| `PanelLogistica` (cambia) | El mismo `PanelPrecio` | Con valor · falta (aviso propio) · edición en sitio (hoy) |
| `PanelViajesLogistica` (cambia) | Mismo panel lateral · `StatusChip` · `flitBtnSecondarySm` · `InlineAlert` warn | Los de hoy · línea sin tarifa · aplicando · sin vigencia |
| `TabMotivosLlegada` (cambia) | El de hoy y el chip «Del sistema» del bloque 2 | Motivo normal · motivo del sistema protegido |

`QueEstaViendo` (la caja punteada de arriba) es **solo de la maqueta**: no se implementa.

## 14. Tokens

Solo tokens y utilidades del kit, ningún HEX nuevo:
- **Tinta:** `--color-text-primary`, `--color-text-secondary`, `--color-text-tertiary` y `--color-heading`.
- **Superficies y bordes:** `--color-border`, `--color-divider`, `--color-surface`, `--color-surface-elevated` y `--kit-hover`.
- **Acción y estado:** `--color-action`, `--kit-azul` (radios), `--flit-danger-ink` (errores de campo), `--kit-rojo-texto`, `--kit-naranja-texto` (falta, sin tarifa) y `--kit-verde-texto`.
- **Chips:** tonos de `StatusChip` (`neutral`, `warning`, `danger`, `active`, `success`).
- **Botones:** `GradientButton` y `flitBtn*`.

**Tipografía:**
- Operaciones: rótulos de 13 px seminegrita, ayudas de 12 px y cuerpo de 14 px.
- Mensajero: 16 px mínimo y controles de 48 px.

**Espaciado:** el de las piezas vecinas (`space-y-4` entre bloques de la página, `mt-4` entre campos de un modal, botonera `mt-5`).

## 15. Responsive

- **Por debajo de `lg`:**
  - `DataTable` pasa a tarjetas (kit) y la columna de acción entra en la tarjeta;
  - las barras de selección envuelven (`flex-wrap` / `max-sm:grid-cols-1`);
  - los filtros se apilan.
- **Modales en celular:** ocupan el ancho. La botonera se apila con la primaria arriba (`flex-col-reverse`) y los campos en dos columnas pasan a una (`grid-cols-1 sm:grid-cols-2`, `sm:grid-cols-3` en paquetería).
- **Pestañas:** la tira se desplaza horizontalmente (kit). A 1366 ya se desplaza con las diez de Operaciones (D5).
- **Mensajero:** columna de `max-w-md`, tarjetas a todo el ancho, botonera fija al pie en el paso de entrega (la de hoy) y lienzo a todo el ancho.
- **Tarifas:** una, dos o tres columnas según el ancho (`sm:grid-cols-2 xl:grid-cols-3`).

## 16. Accesibilidad

**Orden de foco:**

| Superficie | Orden |
|---|---|
| «En camino» | Pestañas → por grupo: cabecera del acordeón → «No llegó» de cada fila → primaria del grupo → sección de correo: casilla de cabecera → casillas de fila → barra (primaria, «Limpiar selección») |
| «En FLIT» | Pestañas → «Compañía» → «Alerta» → por grupo: cabecera del acordeón → barra (si hay selección) → casilla de cabecera → casillas de fila |
| Modales | El foco entra en el primer control. El orden es el visual, con la primaria al final. Esc y la X cierran salvo en ocupado. El foco vuelve al botón que abrió (`restoreFocusRef`). Tras un intento fallido de validación, el foco va al primer campo inválido |
| Paso de entrega | El foco va al título de la empresa al entrar (programático, sin contorno: no es un control) |

**Roles y nombres:**
- Acordeones: el botón de cabecera del kit con `aria-expanded`.
- Tablas: `aria-label` propio («Documentos de Leasing Prueba S.A. en FLIT», «Documentos que llegan por correo»).
- Casillas: `etiquetaFila` («Seleccionar Licencia de tránsito ZZA 107»).
- Botones de fila con nombre completo: «No llegó: Licencia de tránsito ZZB 221», «Deshacer «No llegó» de …», «Despachar acta de Leasing Prueba S.A.».
- La cuenta de la barra va en `aria-live="polite"`.

**Avisos:**
- `InlineAlert` de peligro y advertencia lleva `role="alert"`; el informativo, no.
- Los errores de campo van en `aria-describedby` con `aria-invalid`, sin `role="alert"` propio: el foco va al campo y el lector lee la descripción.
- Toasts del kit, cerrables.

**Grupos de opciones:**
- «¿Cómo sale?» y «Dirección de entrega» son `fieldset` con `legend` y radios nativos.
- Los costos por compañía llevan la compañía en su `label` oculto.

**Firma y estado:**
- `FirmaCanvas` (`components/flito/FirmaCanvas.tsx`) toma su `aria-label` del rótulo («Firma de quien recoge (obligatorio)») y debajo dice su estado en texto, «Firme aquí» o «Firmado», junto a «Limpiar». Si falta, el error «Falta la firma de quien recoge.» va bajo el lienzo, en `--flit-danger-ink`.
- El estado nunca va solo en color: «Día 3 · alerta», «No llegó», «Sin tarifa», «Bloqueado · sin proveedor» y «Esperando confirmación de FLIT» van en texto.

**Contraste:** solo pares del kit. El azul `#557eff` aparece solo en los pares del waiver (botón primario y enlaces del kit). El texto sobre tinte azul (cabecera de tablas y acordeones) va en tinta.

**Mensajero:** objetivos de 48 px y texto de 16 px, también en casillas (24 px de casilla dentro de una fila de 48 px).

## 17. Decisiones de UX con alternativas

> **Decidido por el equipo el 2026-12-13, por delegación de David (transmitida por S1): opción A en D1–D10.** D5 lo resuelve después la consola por etapas de B5U, que reagrupa las pestañas. El «ok» de la maqueta también es del equipo por la misma delegación.

| # | Decisión | Opción A (recomendada, la de la maqueta) | Opción B | Por qué A |
|---|---|---|---|---|
| D1 | Selección en «En FLIT» | Por compañía: barra dentro de cada grupo | Barra global, con bloqueo si se marcan dos compañías | Cada cuerpo lleva un solo `companiaId`. Con A el error no existe; con B hay que explicarlo |
| D2 | Recepción por mensajero | Confirmar el grupo, con excepción «No llegó» por documento y motivo | Casilla «llegó» por documento, todas marcadas por defecto | Lo normal es que llegue todo: A es un clic. B obliga a revisar casillas que nadie mira y esconde el motivo |
| D3 | Documento que llega en el sobre y no está en la lista | Marcarlo primero en «Hoy» como «Llega por correo a FLIT» | Buscar por placa dentro del modal de correo | A reutiliza la acción que ya existe y el contrato (el documento debe estar `por_correo`). B suma una búsqueda, un endpoint y otra forma de excluir |
| D4 | «Firmar llegada» en «Actas» | «Recibir en «En camino»»: lleva a la pestaña | Quitar el botón | Quien tiene el hábito de entrar por «Actas» encuentra el camino nuevo |
| D5 | Diez pestañas a 1366 (la última se corta) | Aceptar el desplazamiento del kit hasta la consola por etapas del bloque 5 | Sacar «Motivos de llegada» de la tira a un botón «Configurar motivos» en la cabecera | Es temporal y no inventa un patrón. B es mejor si el bloque 5 tarda |
| D6 | Despachar con sesión | Quitar «Nombre de quien entrega» | Dejarlo opcional | Con sesión, quien entrega es el usuario. Un campo opcional que nadie llena es ruido (ver P15) |
| D7 | Dónde vive «Aplicar tarifa» | En el panel de Finanzas, junto a la línea | En la consola de Operaciones (lote de líneas sin tarifa) | A es donde se ve el problema. Rompe el «solo lectura» del panel y depende de quién tenga el permiso (P6) |
| D8 | Dirección cuando lo recoge un tercero | No se pide: se lo lleva de FLIT | Pedirla opcional | Nadie la usa: no hay mensajero que la necesite |
| D9 | Lo programado | Sale de «En FLIT» y se ve en «Actas» | Una sección «Programadas, esperando mensajero» en «En FLIT» | A respeta el contrato (`en_acta` no sale en `GET /en-flit`). B es más claro físicamente (siguen en FLIT), pero pide datos nuevos (P8) |
| D10 | Nombre de la tercera tarifa | «Entrega de FLIT a cliente» | «Entrega desde FLIT» | Sigue la forma de las otras dos («Entrega a cliente», «Entrega a FLIT») y dice de dónde a dónde |

## 18. Preguntas abiertas (contrato y producto: no se inventaron)

> **Cerradas el 2026-12-13 por el equipo, por delegación de David (transmitida por S1).** P4, P7, P13 y P14 quedan con la opción por defecto del delta de diseño (`docs/diseno/epica-15021-n2-b3u-delta.md` §0.1). En P13, el mensajero recibe el aviso por campana y push con el contrato de P. P8 queda como D9 A, y las demás preguntas se resolvieron como contrato en el delta (§0.3 y G1–G16).

1. **P1. `EnCaminoDto`.** La pantalla necesita:
   - por grupo: mensajero `{ id, nombre }`, proveedor `{ nombre }` y la hora del último cierre;
   - por documento: llave (`documentoId` o `{ tramiteId, tipoDocumento }`), `trasladoId` (para `POST /recepciones`), placa, tipo de documento, tipo de trámite, `idFlit`, compañía, organismo y hora de cierre de su OT;
   - por documento del correo: la exclusión (tipo, motivo, quién y cuándo) y el `proveedorLogisticaId` de la compañía, para bloquear la compañía sin proveedor.
2. **P2. `GrupoEnFlitDto`.** La pantalla necesita:
   - por compañía: proveedor, dirección y municipio de la ficha, y la tarifa vigente `logistica_flit_cliente` (solo a Operaciones);
   - por documento: fecha de llegada, «con <mensajero>» o «por correo · <transportadora>», organismo de origen, días hábiles y alerta.
   - Hoy `clients` tiene `address` y `city`. ¿Son lo que se preselecciona como «Dirección» y «Municipio»?
3. **P3. Mensajeros para programar una entrega.** `GET /actas/:id/mensajeros` es por acta y aquí aún no hay acta. ¿Qué endpoint da los del proveedor de la compañía más los de FLITO (R13), y solo los suyos al coordinador?
4. **P4. «No llegó».**
   - ¿El documento sigue en el grupo de «En camino» después de confirmar, con su motivo, quién y cuándo? La maqueta lo deja así.
   - ¿Cómo se resuelve después: se recibe más tarde o vuelve a «Hoy»?
   - ¿Se acepta una recepción con `recibidos = 0` (todo «No llegó»)?
5. **P5. `FilaViajeLogistica`** pinta `ViajeLogistica` (viajes adicionales manuales), que no trae medio ni guía. Los tramos nuevos (paquetería, correo, tercero) no son `ViajeLogistica`. ¿Se extiende el DTO (`medio`, `transportadora`, `guia`), o el «medio y guía» del contrato es para otra lista del detalle? La maqueta asume lo primero.
6. **P6. «Aplicar tarifa».**
   - Lleva guardas de Operaciones (`soloSinEnlace`, `logistica.traslado.registrar`) pero vive en un panel de Finanzas de solo lectura (HU #12628). ¿Quién ve el botón?
   - ¿Hace falta un lugar en Operaciones para aplicarla en lote?
   - `{ aplicadas, sinVigencia }`: ¿son números o listas de ids?
7. **P7. Confirmar que la transportadora entregó** (Q4, `POST /traslados/:id/entregado-transportadora`). ¿Dónde vive esa UI? No está en la lista de `jiwoon`. Propuestas:
   - una sección «En tránsito por paquetería» en «En FLIT», con «La transportadora entregó» por envío;
   - o la acción en «Entregas».
8. **P8.** Lo programado sale de «En FLIT» aunque siga físicamente allí. ¿Basta con «Actas» (D9 A) o se quiere la sección de programadas (D9 B, con datos nuevos)?
9. **P9.** ¿`GET /ruta` trae los tramos `registrado` (programados y aún no despachados) para pintar «Recoger en FLIT y entregar»? Si no, el mensajero solo se entera por el aviso del bloque 5.
10. **P10. Conteo de viajes en Finanzas.** Hoy cuenta líneas (`traslados.length + items.length`): la LT y la placa del mismo viaje cuentan dos. La línea ya trae `trasladoId` para agrupar, pero no los datos del tramo (medio, transportadora, guía, fecha, origen) ni el tipo de documento. ¿Se agregan a `LineaTrasladoLogistica` y se amplía `conceptoPrecio` a los conceptos nuevos?
11. **P11. `ActaFilaLogistica`.** Necesita traer:
   - si es una entrega programada desde FLIT (origen `flit`);
   - el mensajero programado, para preseleccionarlo al despachar;
   - la dirección o su ausencia;
   - la fecha y hora de la programación.
12. **P12. Programar sin tarifa `logistica_flit_cliente`.** ¿Es camino automático (línea `sin_tarifa`, no bloquea) o manual (422, como «Registrar viaje»)? La ruta no lista 422 por tarifa y el evento es `entrega_programada`, así que la maqueta asume `sin_tarifa` y muestra un aviso informativo.
13. **P13.** ¿Cómo se anula una entrega programada antes de despacharla (los documentos vuelven a «En FLIT»)? El contrato no trae la ruta, y la maqueta no muestra «Devolver» en esa fila.
14. **P14.** ¿El coordinador puede despachar una entrega programada desde FLIT? El contrato dice «Operaciones (sesión)», pero la guarda de despachar de hoy deja pasar al proveedor. La maqueta se lo oculta.
15. **P15.** Despachar con sesión: ¿el cuerpo conserva `entregaNombre`? La maqueta quita el campo (D6).

## 19. Maqueta y capturas

Descartable. Usa el shell, el tema y el kit **reales** de `apps/web/src`, y sustituye la autenticación por `authStub.tsx`. Hay tres usuarios: «Operador Demo» (Operaciones), «Coordinador Demo» (proveedor, con `&rol=proveedor`) y «Ana Prueba» (mensajera, vistas `ruta-*`).

Los datos son 100 % sintéticos (`mocks.ts`): placas «ZZ»; compañías, proveedores, organismos, transportadoras y personas inventados. Hay 0,7 a 0,9 s de espera simulada para que se vea el estado ocupado.

Desde la raíz del worktree:

```bash
npx vite --config docs/ux/maquetas/epica-15021-tramos-en-flit/vite.config.mts --port 5192 --strictPort
# http://localhost:5192/?vista=en-camino   (&rol=proveedor · &tema=oscuro)
flock -w 540 /tmp/flito-proceso-pesado.lock node docs/ux/maquetas/epica-15021-tramos-en-flit/capturar.mjs [prefijo]
```

Quien levanta el servidor lo detiene al terminar (P10). `capturar.mjs` es humo y capturas a la vez: espera el texto clave de cada vista, junta los errores de consola y sale con 1 si alguna falla.

**Solo maqueta:** la caja «Solo en la maqueta · Qué está viendo» y la nota «Solo cambia el grupo «Logística»…» de Tarifas.

Capturas en `docs/ux/maquetas/epica-15021-tramos-en-flit/capturas/`. Las 1366 de modales usan 1366 × 1120 para que el modal entre entero; `-completo` es la página completa.

| `vista` | Qué muestra | Capturas |
|---|---|---|
| `en-camino` | Tres grupos por mensajero con su primaria, y el correo con un documento bloqueado | `en-camino-1366-claro.png`, `en-camino-1366-claro-completo.png`, `en-camino-1366-oscuro.png`, `en-camino-375-claro.png`, `en-camino-375-claro-completo.png` |
| `en-camino` (`rol=proveedor`) | El coordinador, de solo lectura, con sus mensajeros y su correo | `en-camino-1366-proveedor-claro.png`, `en-camino-1366-proveedor-claro-completo.png` |
| `en-camino-cargando` / `-error` / `-vacio` | Los tres estados de la pestaña | `en-camino-cargando-1366-claro.png`, `en-camino-error-1366-claro.png`, `en-camino-vacio-1366-claro.png` |
| `en-camino-no-llego` | El modal «No llegó» con su motivo | `en-camino-no-llego-1366-claro.png` |
| `en-camino-excepcion` | Una fila marcada «No llegó» y la primaria «Recibí 6 de Ana Prueba» | `en-camino-excepcion-1366-claro.png` |
| `en-camino-recibido` | Ana ya recibida (sale de la lista) y el toast | `en-camino-recibido-1366-claro.png` |
| `correo-seleccion` | Los cuatro marcados, «Recibir por correo (3 de 4)» y el desajuste | `correo-seleccion-1366-claro.png` |
| `correo` | El modal lleno, con dos compañías y dos costos | `correo-1366-claro.png`, `correo-375-claro.png` |
| `correo-validacion` | Transportadora y costo vacíos tras intentar | `correo-validacion-1366-claro.png` |
| `correo-error-ot` | 409 «En una OT abierta»: el documento queda fuera y aparece el aviso | `correo-error-ot-1366-claro.png` |
| `en-flit` | Cinco compañías con días, alertas y «sin dirección en la ficha» | `en-flit-1366-claro.png`, `en-flit-1366-claro-completo.png` |
| `en-flit` (`rol=proveedor`) | Sus dos compañías, sin proveedor ni salida externa | `en-flit-1366-proveedor-claro.png`, `en-flit-1366-proveedor-claro-completo.png` |
| `en-flit-seleccion` | Tres marcados en Leasing con la barra del grupo | `en-flit-seleccion-1366-claro.png`, `en-flit-seleccion-1366-oscuro.png`, `en-flit-seleccion-375-claro.png`, `en-flit-seleccion-375-claro-completo.png` |
| `en-flit-cargando` / `-error` / `-vacio` | Los tres estados de la pestaña | `en-flit-cargando-1366-claro.png`, `en-flit-error-1366-claro.png`, `en-flit-vacio-1366-claro.png` |
| `programar` | El modal con dirección de la ficha y tarifa | `programar-1366-claro.png`, `programar-1366-oscuro.png`, `programar-375-claro.png` |
| `programar` (`rol=proveedor`) | Solo sus mensajeros, sin tarifa | `programar-1366-proveedor-claro.png` |
| `programar-sin-direccion` | Concesionario sin dirección en la ficha: «Sin dirección por ahora» | `programar-sin-direccion-1366-claro.png` |
| `programar-error-docs` | 409: «No se programó nada.» y la placa quitada | `programar-error-docs-1366-claro.png` |
| `programar-error-mensajero` | 422: el mensajero ya no está disponible; Renting sin tarifa (aviso informativo) | `programar-error-mensajero-1366-claro.png` |
| `salida-paqueteria` | Paquetería con los tres campos y la dirección | `salida-paqueteria-1366-claro.png`, `salida-paqueteria-1366-oscuro.png` |
| `salida-validacion` | Guía y costo vacíos tras intentar | `salida-validacion-1366-claro.png` |
| `salida-tercero` | Lo recoge un tercero, firmado | `salida-tercero-1366-claro.png`, `salida-tercero-375-claro.png` |
| `despachar` | «Despachar el viaje» con sesión, sobre «Actas» | `despachar-1366-claro.png` |
| `actas` | Filas con «Despachar» y «Recibir en «En camino»» | `actas-1366-claro.png`, `actas-1366-proveedor-claro.png` |
| `motivos` | Los dos motivos del sistema, protegidos | `motivos-1366-claro.png`, `motivos-1366-claro-completo.png` |
| `tarifas` / `tarifas-lleno` | La tercera tarifa: falta / con valor | `tarifas-1366-claro.png`, `tarifas-1366-oscuro.png`, `tarifas-lleno-1366-claro.png` |
| `finanzas` | AC5 con mensajero y la línea «Sin tarifa» con «Aplicar tarifa» | `finanzas-1366-claro.png`, `finanzas-1366-oscuro.png` |
| `finanzas-externo` | AC5: tarifa FLIT más costo de paquetería, con guía | `finanzas-externo-1366-claro.png` |
| `finanzas-correo-tercero` | Llegó por correo (costo) y lo recogió un tercero (sin cobro) | `finanzas-correo-tercero-1366-claro.png` |
| `finanzas-sin-vigencia` | «No se aplicó la tarifa.»: la compañía no tiene tarifa | `finanzas-sin-vigencia-1366-claro.png` |
| `fila-viaje` | «Viajes adicionales» con el medio y la guía | `fila-viaje-1366-claro.png` |
| `ruta-entregas` | Mensajero: los tres estados de «Entregas» | `ruta-entregas-375-claro.png`, `ruta-entregas-375-claro-completo.png`, `ruta-entregas-375-oscuro.png` |
| `ruta-paso-entrega` | Entrega desde FLIT sin dirección, en usted y con firma | `ruta-paso-entrega-375-claro.png`, `ruta-paso-entrega-375-claro-completo.png`, `ruta-paso-entrega-375-oscuro.png` |
| `ruta-paso-entrega-error` | Validación en usted | `ruta-paso-entrega-error-375-claro.png`, `ruta-paso-entrega-error-375-oscuro.png` |

Destino de cada pieza nueva (cabecera de cada archivo de la maqueta):

| Pieza | Archivo destino |
|---|---|
| «En camino» | `components/flito/logistica/en-camino/EtapaEnCamino.tsx` |
| Modal de correo | `components/flito/logistica/en-camino/ModalRecepcionCorreo.tsx` |
| «En FLIT» | `components/flito/logistica/en-flit/EtapaEnFlit.tsx` |
| Programar entrega | `components/flito/logistica/en-flit/ModalProgramarEntrega.tsx` |
| Salida externa | `components/flito/logistica/en-flit/ModalSalidaExterna.tsx` |

## 20. Checklist de oficio

- [x] Qué vino a hacer cada quien y qué ve primero (§1).
- [x] Una primaria por superficie:
  - «Recibí todo lo de …» por grupo (cada mensajero llega por separado);
  - «Recibir por correo (N)»;
  - «Programar entrega (N)» por compañía;
  - la del modal en cada modal.
- [x] Lo que no es de esta visita queda fuera o a un clic: bitácora, detalle del trámite, libreta de direcciones y avisos.
- [x] Vacíos, errores, permisos, concurrencia y conexión lenta, con su siguiente paso (§4 y §11).
- [x] Sin efectos vistosos; ningún componente ni color nuevo.
- [x] Comportamiento por debajo de `lg` escrito (§15) y capturado a 375.
- [x] Todo control con hover sutil y foco visible (kit).
- [x] Notificación elegida:
  - toast cerrable para el resultado;
  - `InlineAlert` dentro del modal para el rechazo (el modal sigue abierto);
  - `InlineAlert` persistente para lo que sigue pasando (sin vigencia);
  - aviso informativo para «sin tarifa».
- [x] Copy en español, usted, «licencia» para el mensajero, sin mecánica interna.
- [x] Lo que es solo de la maqueta está marcado.
- [x] Sin PII ni filtros en la URL: filtros locales y vistas de la maqueta por parámetro, solo en la maqueta.
