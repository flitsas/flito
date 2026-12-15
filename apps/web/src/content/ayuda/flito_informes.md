---
resumen: Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo.
palabras_clave:
  - informe
  - informe a cliente
  - PDF del cliente
  - hallazgos
  - informe mensual
  - enviar informe por correo
  - programación de informes
  - informe automático
consultas:
  - cómo genero el informe del mes de un cliente
  - cómo reviso y confirmo un informe por revisar
  - por qué el informe salió sin hallazgos
  - cómo descargo el PDF de un informe
  - cómo envío el informe al cliente por correo
  - por qué el informe quedó en error de envío
  - cómo programo el informe mensual de un cliente
  - por qué una programación no está generando informes
version: 1.3
fecha: 2026-12-15
---
## Qué es

La pantalla donde Operaciones prepara el informe en PDF de un cliente para un periodo, revisa lo que dice, lo deja listo y se lo envía por correo. En la pestaña **Programaciones** se configura que FLITO prepare solo el informe de un cliente en cada corte (diario, mensual, trimestral, semestral o anual). Cada informe usa un **modelo** (qué secciones lleva y si hay que revisarlo) y guarda una copia de ese modelo: si el modelo cambia después, los informes ya generados no cambian.

## Para quién

Administrador (Operaciones). Quien solo tiene permiso de consulta ve la lista y el detalle, pero no genera, no edita los hallazgos ni confirma. Enviar el informe al cliente y la pestaña **Programaciones** exigen sus propios permisos: sin ellos no aparecen el botón **Enviar al cliente** ni la pestaña.

## Cómo se entra

En la barra de navegación, pulse **Operaciones** y, en el panel que se abre, el ítem **Informes**. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «Informes». Desde la ficha de un cliente en **Cliente 360**, el botón **Nuevo informe** abre el formulario con ese cliente ya elegido.

## Pasos

1. En la lista, use los filtros **Cliente**, **Estado**, **Modelo** y **Periodo del informe** para encontrar un informe. El periodo busca los informes cuyo periodo se cruza con las fechas que elija. **Limpiar filtros** los quita todos.
2. Si hay informes por revisar, un aviso lo dice arriba de la lista; **Ver solo esos** deja solo esos.
3. Para preparar uno nuevo, pulse **Nuevo informe**. Elija el **Cliente**, el **Modelo de informe** y el **Periodo del informe** (por defecto, el mes anterior; máximo 24 meses) y pulse **Generar informe**.
4. Espere: FLITO calcula las cifras del periodo, la IA escribe los hallazgos y se arma el PDF. Puede tardar hasta un minuto; no cierre la página. Al terminar se abre el informe.
5. En el informe, revise la **Previa del PDF** (así lo recibirá el cliente) y la tarjeta **Hallazgos y recomendaciones**. Si cambia el texto, pulse **Guardar y actualizar el PDF**: se crea una versión nueva del PDF. **Descartar cambios** vuelve al texto guardado.
6. Si el informe está **Por revisar**, pulse **Confirmar informe**: queda **Generado**, listo para el cliente.
7. **Descargar PDF** guarda el archivo; **Abrir en otra pestaña** lo muestra aparte.
8. Para enviarlo, pulse **Enviar al cliente** en la tarjeta del estado. El panel llega con los destinatarios, el asunto y el mensaje propuestos (de la programación del cliente, del último envío o, si es el primero, con **Para** vacío). Revise **Para** y **CC (opcional)**: escriba un correo y pulse Enter o coma; cada correo queda como una etiqueta que se quita con su **✕** (máximo 10 en cada uno). Ajuste **Asunto** y **Mensaje** y pulse **Enviar al cliente**. El PDF va adjunto, en la misma versión de la previa.
9. La tarjeta pasa a **Enviando**: puede salir de la página, el envío sigue. Cuando sale, la tarjeta dice **Enviado** con a cuántos destinatarios y cuándo. **Reenviar** lo manda otra vez; si quedó en **Error de envío**, corrija los destinatarios y pulse **Reintentar envío**.
10. Para programar, abra la pestaña **Programaciones** y pulse **Nueva programación**. Elija el **Cliente**, el **Modelo** (solo los que permiten programación), la **Frecuencia**, el **Día** (del 1 al 28) y la **Hora**; el recuadro de abajo dice cuándo sale el primer informe y qué periodo cubre. Escriba los destinatarios, el asunto y el mensaje que se propondrán al enviarlo (puede usar {cliente}, {periodo}, {desde} y {hasta}) y pulse **Crear programación**.
11. En la lista de programaciones, toque una fila para editarla. El menú **⋮** de cada fila tiene **Editar**, **Pausar** / **Reanudar** y **Eliminar**.

> [!IMPORTANTE]
> Una programación **no envía nada sola**: cada informe que prepara queda **Por revisar** y alguien tiene que confirmarlo y enviarlo con **Enviar al cliente**.

> [!NOTA]
> El correo sale desde la dirección de FLITO, que no recibe respuestas. Es la misma del envío de soportes: un administrador la guarda en **Envío de soportes › Configuración de envíos**, en el campo **Remitente**. Si espera que el cliente le responda, dígale en el mensaje a dónde escribir.

> [!NOTA]
> Si el cliente no tiene documento o nombre registrados, el formulario lo avisa al elegirlo: el informe los lleva en la portada. Complételos en **Clientes** y vuelva a generar.

> [!NOTA]
> Si ya existe un informe del mismo cliente, modelo y periodo, el formulario lo avisa con **Abrir el informe**. Puede abrirlo o generar otro.

> [!IMPORTANTE]
> Si deja los hallazgos vacíos, la sección no sale en el PDF. Puede confirmar el informe igual.

## Estados

- **Cargando:** la tabla muestra filas grises mientras llegan los informes; en el informe, la previa y los hallazgos aparecen en gris.
- **Error:** «No pudimos cargar los informes. Intente de nuevo.» con **Reintentar**. Si solo falla el PDF, la tarjeta de la previa lo dice y los hallazgos siguen usables.
- **Vacío:** «Todavía no hay informes.»; con filtros, «Ningún informe coincide con estos filtros.» con **Limpiar filtros**.
- **Lleno:** la lista con el cliente, el modelo, el periodo, el estado y quién lo generó (o «Programado»). Los estados son **Por revisar**, **Generado**, **Enviado** y **Error de envío**.
- **Enviando:** el correo está en cola. Si un intento falla, FLITO lo reintenta solo (hasta 5 veces) y la tarjeta dice a qué hora. Mientras se envía no se pueden cambiar los hallazgos. Si tarda más de dos minutos, pulse **Actualizar** para ver cómo terminó.
- **Error de envío:** la tarjeta dice por qué no salió (por ejemplo, después de 5 intentos o porque el PDF es muy pesado) y ofrece **Reintentar envío**.
- **Cambió después del envío:** si edita los hallazgos de un informe ya enviado, vuelve a **Generado** con una versión nueva; el cliente se queda con la anterior hasta que le envíe la nueva.
- **Falta el correo remitente:** el panel avisa «Falta configurar el correo remitente» y no envía nada. Pídale a un administrador que lo guarde en **Envío de soportes › Configuración de envíos**, en el campo **Remitente**; mientras tanto puede descargar el PDF.
- **Servidor de correo sin configurar:** el panel avisa «El servidor de correo no está configurado» y no envía nada. Eso lo resuelve Tecnología; mientras tanto puede descargar el PDF.
- **Programaciones:** la lista muestra a cuántos destinatarios va (sin las direcciones), cuándo se genera, el próximo informe y el último resultado con qué hacer. Si alguna activa no está generando informes (sin modelo válido, cliente sin datos fiscales o que ya no existe), un aviso arriba lo cuenta. Vacía: «Todavía no hay programaciones.»; con el filtro de cliente, «Este cliente no tiene programaciones.» con **Limpiar filtro**; si falla, **Reintentar**.
- **Programación repetida:** un cliente no puede tener dos programaciones con el mismo modelo y la misma frecuencia, aunque una esté en pausa: edite la que ya existe.
- **La IA no respondió:** el informe se genera igual, sin hallazgos, y la tarjeta lo avisa para que usted los escriba si quiere.
- **Otra persona guardó antes:** si alguien cambió los hallazgos mientras usted editaba, el aviso dice quién y cuándo, y su texto no se pierde: aparece **Cargar la versión actual** para traer el de la otra persona.
- **Otra persona ya lo confirmó:** si alguien confirmó el informe antes que usted, el aviso dice quién y cuándo; pulse **Recargar el informe** para ver la versión vigente.

## Qué no hace

- No envía nada sin que alguien lo confirme y pulse **Enviar al cliente**, ni siquiera los informes de una programación.
- No genera los cortes que ya pasaron: una programación nueva (o reanudada) empieza en el próximo corte. Para periodos anteriores use **Nuevo informe**.
- No recibe las respuestas del cliente: el correo de FLITO no tiene buzón de respuesta.
- No muestra datos por persona: el PDF nunca lleva nombres de gestores, cédulas ni placas.
- Las secciones **Causales de rechazo** e **Identidad FLIT 2.0** salen con «Sin dato en FLITO»: hoy FLITO no tiene de dónde sacarlas.
- No borra informes.
