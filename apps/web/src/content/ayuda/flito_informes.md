---
resumen: Los informes en PDF que se preparan para cada cliente, con su modelo y su periodo.
palabras_clave:
  - informe
  - informe a cliente
  - PDF del cliente
  - hallazgos
  - informe mensual
consultas:
  - cómo genero el informe del mes de un cliente
  - cómo reviso y confirmo un informe por revisar
  - por qué el informe salió sin hallazgos
  - cómo descargo el PDF de un informe
version: 1.1
fecha: 2026-12-11
---
## Qué es

La pantalla donde Operaciones prepara el informe en PDF de un cliente para un periodo, revisa lo que dice y lo deja listo para entregárselo. Cada informe usa un **modelo** (qué secciones lleva y si hay que revisarlo) y guarda una copia de ese modelo: si el modelo cambia después, los informes ya generados no cambian.

## Para quién

Administrador (Operaciones). Quien solo tiene permiso de consulta ve la lista y el detalle, pero no genera, no edita los hallazgos ni confirma.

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
- **Lleno:** la lista con el cliente, el modelo, el periodo, el estado y quién lo generó. Los estados son **Por revisar** y **Generado**.
- **La IA no respondió:** el informe se genera igual, sin hallazgos, y la tarjeta lo avisa para que usted los escriba si quiere.
- **Otra persona guardó antes:** si alguien cambió los hallazgos mientras usted editaba, el aviso dice quién y cuándo, y su texto no se pierde: aparece **Cargar la versión actual** para traer el de la otra persona.
- **Otra persona ya lo confirmó:** si alguien confirmó el informe antes que usted, el aviso dice quién y cuándo; pulse **Recargar el informe** para ver la versión vigente.

## Qué no hace

- No envía el informe por correo ni lo programa: por ahora se descarga y se entrega a mano.
- No muestra datos por persona: el PDF nunca lleva nombres de gestores, cédulas ni placas.
- Las secciones **Causales de rechazo** e **Identidad FLIT 2.0** salen con «Sin dato en FLITO»: hoy FLITO no tiene de dónde sacarlas.
- No borra informes.
