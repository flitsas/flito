---
resumen: Cargue cualquier comprobante y revise lo que FLITO leyó.
palabras_clave:
  - comprobantes
  - cargar comprobante
  - lectura
  - OCR
consultas:
  - cómo cargo un comprobante
  - qué leyó FLITO del comprobante
  - por qué me pide un motivo
version: 1.12
fecha: 2026-12-22
---
## Qué es

La puerta única para los comprobantes de pago y los soportes de un trámite: facturas de SOAT,
recibos de impuesto y de derechos de tránsito, facturas de servicios, transferencias y cualquier
documento del trámite. FLITO lee cada documento y le muestra qué es, a qué llave corresponde
(**ID FLIT**, **placa** o **VIN**) y qué valores trae, con la confianza de cada dato. Lo que cruza
con un único trámite se aplica solo; el resto queda en **Pendientes** para que usted lo revise, lo
asocie a su trámite y lo aplique como pago o lo adjunte como documentación.

## Para quién

Financiera y Administrador. El Auditor no entra a esta pantalla.

## Cómo se entra

En la barra de navegación al pie de la pantalla, pulse **Financiera** y, en el panel que se abre, el ítem **Comprobantes**. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «comprobantes».

Para que los PDF lleguen solos desde su correo de Outlook, pulse **Desde Outlook**, junto a **Cargar comprobantes** (si su usuario tiene acceso). Allí conecta su buzón y elige de qué remitentes se toman los PDF; esos documentos entran a esta misma cola y se asocian igual que los cargados a mano. Si su Outlook se pausó, esta pantalla lo avisa con **Reconectar**.

## Pasos

1. Pulse **Cargar comprobantes**. Elija PDF o imágenes (JPG, PNG, WEBP). En una carga caben hasta **150 archivos**, cada uno de hasta **15 MB**. El modal le muestra cuántos archivos eligió y cuánto pesan frente al tope (por ejemplo **2 archivos · 0.0 MB de 250 MB**); si se pasa, FLITO se lo dice y no envía nada: quite archivos y vuelva a intentar. Un PDF que traiga varios documentos seguidos se lee **documento por documento**: cada uno aparece con sus páginas (por ejemplo **p. 3-4**). ![Ventana Cargar comprobantes con dos imágenes elegidas, el contador de archivos y peso, y los botones Subir y procesar y Cancelar](./flito_comprobantes/01-cargar.png)
2. Pulse **Subir y procesar**. Con muchos archivos verá **enviando X de N archivos**. No cierre la ventana: lo que ya se envió queda guardado aunque cierre.
3. Al terminar, lea el resultado por documento: **Aplicado** (FLITO lo cruzó con un único trámite y ya quedó en su concepto; el detalle dice cuál y por cuánto; el chip **Aplicados** cuenta cuántos fueron), **Pendiente** (leído, con el motivo por el que espera: sin llave de cruce, tipo o concepto sin identificar, lectura poco confiable, sin lectura…), **Duplicado** (ese archivo ya se había cargado; **Ver el original** lo abre) o **Fallido** (no es PDF ni imagen, o el PDF pasa de 150 páginas). Pulse **Listo**: la cola queda filtrada por esa carga; la ✕ del chip la quita.
4. En la cola, cada carga va agrupada con su fecha, hora y quién la subió. Las pastillas **Pendientes**, **Aplicados**, **Descartados** y **Todos** cambian lo que ve; **Solo esta carga** filtra por esa carga; el selector **Estado de asociación** separa los pendientes de asociar de los rechazados como pago, y los aplicados automáticos de los manuales y de los adjuntados como documentación; los selectores **Concepto** y **Motivo** afinan lo que ve. El selector **Origen** (**Todos los orígenes**, **Correo**, **Manual**) separa lo que llegó por correo de lo que se cargó a mano: los de correo llevan el chip **Correo** y, bajo él, el remitente («de …»); los cargados a mano dicen **Manual**. Si filtra por **Correo** y no hay filas, la cola lo dice («No hay comprobantes llegados por correo con estos filtros»). También puede filtrar por **Trámite (ID FLIT)** (de 2 a 30 caracteres), por **Placa** (mínimo 3 caracteres; no queda en la dirección de la página) y con **Aplicados sin descuento en bolsa**, que le recuerda que algunos comprobantes no descuentan a propósito (organismo o compañía autogestionada, o trámite sin bolsa): revise cada caso. Cuando el documento parece de otro concepto, la fila muestra **Parece: {concepto}**; en un aplicado, un clic en esa etiqueta abre **Cambiar concepto…** con ese concepto. En una fila con trámite, **Ver trámite** abre Gestión Trámites filtrada por esa placa en otra pestaña. ![Cola de comprobantes agrupada por carga: tres pendientes de asociar con su motivo y uno aplicado automático, uno de ellos llegado por correo con el chip Correo en la columna Origen, y los filtros arriba, incluido Origen](./flito_comprobantes/02-cola.png)
5. Pulse **Asociar** en un pendiente (o **Ver** en un aplicado o descartado). A la izquierda verá el documento (abierto en su primera página); a la derecha, lo que FLITO leyó con la confianza de cada dato: **Alta**, **Media**, **Baja** o **Sin lectura**. FLITO nunca inventa un dato: si no lo leyó, el campo va vacío. **Abrir el archivo original** muestra el archivo completo en otra pestaña. Si el documento llegó por correo, la cabecera trae un bloque **Correo** con el remitente y el asunto del mensaje. En la cabecera, **Ver soportes** muestra todos los documentos que ese trámite ya tiene (SOAT, impuesto, derecho, logística y comprobantes), si su usuario puede verlos. ![Panel de asociación: a la izquierda el documento demo; a la derecha lo leído con su confianza, el botón Releer, el trámite sugerido por placa, el concepto y los botones Descartar y Aplicar](./flito_comprobantes/03-asociar.png)
6. Si algo se leyó mal, o no se leyó, pulse **Releer** en el detalle de cualquier pendiente: FLITO vuelve a leer el documento. Si el lector no está disponible, se lo dice y el documento no cambia.

El camino de un comprobante, de un vistazo:

![Diagrama: se cargan los comprobantes y FLITO lee cada documento; si cruza con un único trámite queda aplicado automático; si no, queda pendiente y se asocia para aplicarlo como pago o adjuntarlo como documentación, o se descarta con motivo](./flito_comprobantes/camino-comprobante.svg)

## Asociar y aplicar

1. Diga qué es el documento: **Comprobante de pago** o **Documentación del trámite**. Si FLITO lo leyó con confianza, ya viene marcado; si no, márquelo usted.
2. Elija el **Trámite**. FLITO sugiere los trámites que coinciden con lo leído (**Sugerido · por placa**, **por VIN** o **por ID FLIT**); con un solo sugerido ya viene puesto. Si el suyo no está, escriba al menos 3 caracteres del **ID FLIT**, la **placa** o el **VIN** y elija uno de los resultados. La ✕ **Quitar trámite** vacía el campo.
3. Elija el **Concepto**. Junto a cada opción verá si ese trámite lo admite o por qué no (**ya pagado**, **liquidado**, **no gestionado**, **ya documentado**, **estado no permitido**). En un pago de **Servicios adicionales**, elija además el **Tipo de servicio** del catálogo activo: al aplicar, ese servicio queda asignado al trámite con el valor del comprobante. Si el tipo ya estaba asignado a mano, la lista lo marca **Ya asignado · se actualizará el valor** y el comprobante corrige ese valor. Si ya lo pagó otro comprobante, lo marca **Ya tiene un comprobante aplicado** y no se puede elegir: un tipo lleva un solo comprobante por trámite. Sin tipo, **Aplicar** no se habilita.
4. Revise los datos leídos y corrija lo que haga falta. En un pago, el **Valor** es obligatorio (pesos, sin puntos ni signo); en documentación no se pide.
5. Si FLITO le pregunta por qué, escriba el motivo (mínimo 5 caracteres). Solo lo pide cuando usted contradice algo leído con seguridad: usa una placa distinta de la que vieron dos lecturas iguales, cambia un concepto o un dato que se leyó con seguridad, aplica como pago un documento que no parece un pago o aplica como pago un impuesto en el que no se vio el sello de pago. El motivo queda en la auditoría del comprobante. No escriba datos personales.
6. Pulse **Aplicar** (pago) o **Adjuntar** (documentación). Si falta algo, FLITO se lo marca y no envía nada. Al terminar, la cola se actualiza y verá el mensaje **Comprobante aplicado a …** o **Documentación adjuntada a …**.
7. Si el trámite no admite ese pago (por ejemplo, ya está pagado), FLITO se lo dice y le ofrece **Adjuntar como documentación**: el documento queda en el trámite sin contar como pago. Si ya había otro comprobante con ese valor, **Reemplazar** le pide un motivo, descarta el anterior y aplica este.
8. Para sacar un documento de la cola, pulse **Descartar**, escriba el motivo (mínimo 5 caracteres) y confirme. El archivo deja de contar como duplicado: se podrá volver a cargar.

## Aplicar, descartar o cambiar concepto en masa

Para varios comprobantes a la vez, use las casillas de la cola. Solo se trabaja **una clase a la vez** (pendientes, o aplicados) y hasta **100 por operación**.

1. Marque la casilla de cada fila, o la de la cabecera **Seleccionar los pendientes/aplicados de esta página**. Para tomar todo lo filtrado, pulse **Seleccionar todos los pendientes del filtro (hasta 100)**. Aplicar y descartar solo admiten pendientes: los ya aplicados o descartados no se tocan en masa, para no perder sus costos.
2. **Aplicar N**: abre una confirmación con un selector opcional **Aplicar todos como…** (por defecto, **El concepto de cada comprobante**). Confirme para aplicar. FLITO omite, con su razón, los impuestos sin sello de pago y los que tienen una placa que contradice a su trámite: aplíquelos uno a uno con su motivo. Los que se leyeron como «no es un pago» se adjuntan como documentación.
3. **Descartar N…**: pide un motivo obligatorio de 5 a 500 caracteres. No escriba datos personales.
4. **Cambiar concepto…** (sobre aplicados): solo cambia los del mes en curso. Pulse **Ver qué cambiará**; FLITO le muestra el resultado esperado y a qué bolsa descontará. Confirme con el monto a la vista. Los pagos de **Servicios adicionales** se cambian uno a uno desde el detalle, no en masa. Si el nuevo concepto es un derecho y el módulo de derechos lo rechaza, el comprobante queda **pendiente** y FLITO le avisa que lo vuelva a aplicar.
5. Al terminar verá el **resultado** con un resumen (**aplicados**, **descartados**, **omitidos** y **fallidos**) y el motivo de cada fila. Los omitidos y fallidos quedan marcados en la cola para que los reintente.

## Corregir un comprobante aplicado

Si un comprobante quedó aplicado al trámite o con el concepto equivocado, ábralo con **Ver**:

1. **Desaplicar**: elija si vuelve a la cola (para asociarlo otra vez) o se descarta, escriba el
   motivo (mínimo 5 caracteres) y confirme. Se deshace lo que el comprobante registró en el trámite.
2. **Reemplazar**: elija el comprobante pendiente que va en su lugar y escriba el motivo. El
   original queda descartado y el nuevo se aplica al mismo trámite y concepto. Si no hay
   pendientes, cargue primero el comprobante correcto.

No siempre se puede corregir aquí: si el descuento cae en un periodo cerrado de la bolsa, si el
pago se corrige en su propio módulo, si el trámite ya está liquidado o si es un pago de servicios
adicionales que se corrige en **Servicios adicionales**, FLITO se lo explica y no cambia nada.

## Estados

- Cargando: la tabla muestra su esqueleto; en el modal, **Procesando…** y **enviando X de N archivos**.
- Error: **No se pudo cargar la cola de comprobantes** con **Reintentar**. En la carga, si el servidor
  no admite el peso o no termina a tiempo, FLITO se lo dice con el siguiente paso y conserva lo que sí
  se procesó.
- Vacío: **No hay comprobantes por asociar.** Con filtros, **Ningún comprobante coincide con los
  filtros** y **Limpiar filtros**.
- Lleno: una fila por documento, agrupadas por carga, con lo leído, la llave, el valor, el estado
  (**Pendiente de asociar**, **Rechazado como pago**, **Aplicado automático**, **Aplicado manual**,
  **Adjuntado** o **Descartado**) y su motivo, y **Asociar** (pendientes) o **Ver** (aplicados y
  descartados).

- En los diálogos de masa: cargando mientras calcula o envía, error con **Reintentar**, vacío si no hay filas elegibles y lleno con el resumen y el motivo por fila.
- En el panel: **Buscando…** mientras busca trámites; **Ningún trámite coincide con «…»** si no hay
  resultados; **No se pudo buscar. Vuelve a intentarlo.** si falla la búsqueda; **Aplicando…** o
  **Adjuntando…** mientras envía.

## Qué no hace

- No mueve de concepto los comprobantes de meses anteriores, ni reclasifica servicios adicionales en masa.
- No reparte un pago entre varios trámites: cada comprobante va a un solo trámite.
- No acepta diferencias de valor frente a la tarifa: eso se hace desde el reporte de costos.
- No abre archivos ZIP: suba los PDF o las imágenes sueltos.
- No carga SOAT del canal Cliente: esas solicitudes no tienen trámite y siguen su propio camino.
- No reemplaza la carga masiva de **SOAT** ni la de **Impuestos**: siguen en sus pantallas. Un
  archivo que ya entró por ahí sale aquí como **Duplicado**.
- No muestra ni guarda datos de personas del documento: FLITO no los lee.
