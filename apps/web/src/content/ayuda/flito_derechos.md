---
resumen: Lo que el organismo cobra por radicar.
palabras_clave:
  - derechos
  - organismo de tránsito
  - radicar
  - pago de derechos
consultas:
  - cuánto cobra el organismo por radicar
  - cómo registro el pago de derechos
version: 1.12
fecha: 2026-12-29
---
## Qué es

Registro de los recibos de derecho de tránsito que emite el organismo; acepta también la «factura de venta» o cuenta de cobro de un organismo. El sistema lee placa, fecha y valor, y los asocia al trámite. El resultado de una carga no es un simple «ok»: cada archivo que usted sube cae en una canasta (Registrados, En revisión, Sin trámite asociado, Duplicados, Páginas omitidas, Fallidos).

## Para quién

Administrador (carga, procesa OneDrive SITTI de Medellín y consulta). Auditor (consulta). Financiera no gestiona esta pantalla: los recibos los carga el Administrador.

## Cómo se entra

En la barra de navegación al pie de la pantalla, pulse **Operaciones** y, en el panel que se abre, el ítem **Derechos**. En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «Derechos».

## Pasos

1. En **Cargar recibos**, elija uno o varios archivos: PDF, imagen, ZIP o un PDF con varios recibos. El **Organismo (opcional)** es el código del organismo (por ejemplo, 05001) y solo afina la lectura; el trámite se determina por la placa del recibo.
2. Pulse **Cargar**; el botón dice cuántos archivos eligió, por ejemplo **Cargar (1)**, y mientras lee dice **Procesando…**. Al terminar, un aviso le dice cuántos derechos quedaron registrados y aparece **Resultado de la carga**: cada archivo en su canasta —**Registrados**, **En revisión**, **Sin trámite asociado**, **Duplicados**, **Páginas omitidas** o **Fallidos**—, con el archivo, la placa, el trámite, el valor y el detalle. **Cerrar** oculta el panel cuando termine. ![Resultado de la carga de un recibo demo: canastas Registrados, En revisión y Duplicados, cada una con archivo, placa, trámite, valor y detalle](./flito_derechos/01-resultado-de-la-carga.png)
3. Lo **En revisión** se resuelve en **Revisiones OCR**, no aquí. Allí llega una placa con varios trámites y también un recibo que no cruza con ningún trámite (por ejemplo, la placa se leyó mal): ya no se descarta, va a la cola con el motivo visible y la nota de si la placa de moto se corrigió o quedó dudosa. Las placas de moto tienen 3 letras, 2 dígitos y 1 letra; el sistema corrige la última letra solo cuando hay evidencia de que es moto (la clase del documento o el trámite conocido).
4. En la pestaña **Drive · Medellín** están los consolidados de Medellín en OneDrive SITTI (carpetas mensuales), con quién los modificó, el tamaño y si ya se procesaron (la fecha, **Nunca** o **Dado por visto**). Para un solo día pulse **Procesar**, o **Reprocesar** si ya se había procesado; el resultado aparece en el mismo panel **Resultado de la carga**. **Ver el registro** muestra cada pasada, aunque el archivo ya no esté en OneDrive. Si la sesión de OneDrive caducó, verá el aviso **La sesión de OneDrive SITTI caducó.** y el botón **Renovar acceso**: complete el inicio de sesión (incluido el segundo factor si se lo pide) con la cuenta de contabilidad y pulse **Listo, ya inicié sesión**; el listado se actualiza solo. Si aparece **La cuenta no tiene permiso sobre la carpeta de OneDrive SITTI.**, la sesión no caducó: la cuenta con la que se entró no puede ver la carpeta; pulse **Renovar acceso** e ingrese con una autorizada, o avise a operaciones. Si aparece **Ya hay una renovación de acceso en curso**, puede pulsar **Descartar y abrir una nueva**: si otra persona la está usando, se le cerrará. Si prefiere no hacerlo, pulse **Cancelar** e inténtelo más tarde. Si no puede renovar ahora, cargue los recibos a mano desde **Cargar recibos**. ![Pestaña Drive · Medellín con el registro de procesamientos abierto y la lista de consolidados demo con Procesar, Reprocesar y Procesar todo](./flito_derechos/02-drive.png)
   - **Procesamiento automático.** La tarjeta dice si está **Encendido** o **Apagado**. Con el interruptor se enciende o apaga y en **Hora diaria (Colombia)** se elige la hora en punto; cada cambio se guarda al hacerlo. Al encender, los consolidados que ya estaban en la carpeta no se procesan solos. Apagarlo detiene la corrida en curso antes del siguiente archivo. Quien no puede procesar ve el estado y la hora, sin controles.
   - **Procesar todo.** Procesa los pendientes, del más antiguo al más reciente: **Todos los pendientes** o **Desde una fecha** (incluida esa fecha). Antes de empezar se muestra cuántos archivos son y se confirma con **Procesar N archivos**. El avance sigue en segundo plano (puede salir de la pantalla y volver) y muestra los que fallan con su motivo. **Detener** termina el archivo en curso y no empieza el siguiente. Si el proceso se corta porque la sesión caducó, pulse **Renovar acceso** y después **Continuar con N**.
5. En la pestaña **Registrados**, busque por placa o trámite y, en **Filtros**, filtre por **Secretaría**, **Origen** o el rango **Pagado** (cada filtro puesto aparece debajo del buscador con su X para quitarlo); en **Vista**, **Con advertencia** deja solo los recibos cuyo concepto no coincide con el del trámite. Bajo el origen va el archivo y la página de donde salió cada recibo (o **Archivo no registrado** en los antiguos). **Ver PDF** abre el soporte y **Ver todos** abre los documentos del trámite (derecho, SOAT e impuesto). Una fila con duda muestra **Con advertencia**. ![Pestaña Registrados con el buscador, los filtros y tres derechos demo, uno de ellos Con advertencia](./flito_derechos/03-registrados.png)

![Diagrama: los recibos entran por Cargar recibos o por Drive · Medellín, el sistema lee placa, fecha y valor, y cada uno cae en Registrados, En revisión, Sin trámite asociado, Duplicados, Páginas omitidas o Fallidos; lo En revisión se resuelve en Revisiones OCR](./flito_derechos/canastas-de-carga.svg)

## Estados

- Cargando: **Consultando OneDrive SITTI…** al listar los consolidados; **Cargando…** en el registro de procesamientos; **Procesando…** en el botón mientras se lee una carga o un consolidado (no cierre la pestaña: se lee cada página); **Consultando el estado del automático…**; **Procesando todo** con la barra de avance.
- Error: aviso al fallar la carga o el procesamiento; en **Drive · Medellín**, el motivo queda además en una tarjeta. Si la sesión caducó, aparecen **Renovar acceso** y **Reintentar**; si el servicio no está disponible por configuración, solo el aviso genérico (sin renovar). Si no se puede consultar el automático o el avance, se avisa y se ofrece **Reintentar**.
- Vacío: **Todavía no hay derechos de tránsito registrados.** (el mismo texto sale cuando los filtros no encuentran nada). En **Drive · Medellín**: **No hay PDF en las carpetas mensuales de OneDrive SITTI.** o **Todavía no se ha procesado ningún archivo.**
- Lleno: listado con el trámite, el vehículo, las fechas, la empresa, el organismo, el concepto del recibo, el valor, la fecha de pago y el origen (**Carga manual** o **Drive de la secretaría**).

## Qué no hace

- No avisa del resultado de la corrida automática en el avance: se consulta en **Ver el registro**.
- No despacha SOAT ni impuestos, ni entrega el trámite.
- No resuelve ambigüedades de placa: eso es **Revisiones OCR**.
- No **Factura** ni hace **emisión electrónica**.
- No cubre secretarías distintas de Medellín en OneDrive SITTI: esas se cargan a mano desde **Cargar recibos**.
- No abre OneDrive fuera de **Renovar acceso** en **Drive · Medellín**: si la sesión caducó, renueve desde ese botón; si el servicio no está configurado, avise a operaciones.
