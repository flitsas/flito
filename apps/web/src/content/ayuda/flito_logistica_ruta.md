---
resumen: Recogidas y entregas asignadas al mensajero.
palabras_clave:
  - mi ruta
  - recogidas
  - entregas
  - viajes
  - mensajero
  - en flit
  - avisos
  - notificaciones
  - campana
consultas:
  - qué entregas tengo asignadas
  - cómo marco una recogida como hecha
  - qué significa el aviso en flit en una recogida
  - cómo recibo mis paradas en el celular
  - cómo activo los avisos de mi ruta
version: 2.11
fecha: 2026-12-13
---
## Qué es

Pantalla de campo del Mensajero: escanear las licencias de tránsito en el organismo y entregarlas firmadas en la compañía. Con señal envía al momento; sin señal encola el cambio.

## Para quién

Quien tenga el permiso de **Mi ruta**; de partida, el Mensajero (se reparte desde **Roles y permisos**). También el mensajero de un proveedor de logística, si su proveedor presta ese servicio. El Administrador despacha desde **Logística**; no usa esta vista como consola.

## Cómo se entra

En la barra de navegación al pie de la pantalla, pulse **Operaciones** y, en el panel que se abre, el ítem **Mi ruta**. (Visible para quien tenga el permiso de **Mi ruta**; de partida, el Mensajero.) En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «mi ruta».

## Pasos

1. En **Recoger licencias**, pulse **Escanear LT** (o **Escanear otra LT**) y apunte al código de barras del reverso: acerque la licencia hasta que el código llene de lado a lado el recuadro blanco, manténgala quieta y derecha, y deje debajo del código, dentro del recuadro, el número que empieza por **LT**. Si el código no es de una licencia, verá **Ese código no es de una licencia de tránsito. Apunte al código de barras del reverso de la licencia.** Si pasan unos segundos sin que lo lea, la pantalla le sugiere acercar la licencia y, si sigue sin leer, pulsar **Listo** y luego **Ingresar a mano**. Si la licencia entra pero la pantalla avisa que no se pudo leer el número que empieza por **LT**, escríbalo en **N.º de LT** de la tarjeta de esa licencia. Si no hay cámara o el código no se lee, pulse **Ingresar a mano** y escriba la **Placa**, el **N.º de licencia de tránsito (frente)** y el **N.º de sustrato (reverso)**, que siempre empieza por **LT**. Al escribir la placa aparece **Confirma que es el vehículo** (VIN, organismo y vehículo); si dice **No se encontró un trámite para esta licencia** y **Revisa la placa e inténtalo de nuevo.**, no se puede agregar. Pulse **Agregar LT**.
2. Cada tarjeta muestra la placa, el N.º de LT y el estado: **Lista**, **Con novedad**, **Ya registrada**, **Sin trámite** (con el aviso **No se encontró un trámite para esta licencia** o, para Operaciones, el motivo concreto, como que el trámite aún no tiene compañía asignada; si todos sus trámites ya tienen licencia, **Sin trámite pendiente**; debajo, **Revisa los datos o quita esta LT.**), **Pendiente de trámite** o **Sin validar** (sin señal). Las ingresadas a mano llevan además **A mano**. **Ver datos** muestra VIN, licencia, combustible y propietario; al mensajero de un proveedor no le muestra el propietario. Si la placa tiene varios trámites se abre **Elige el trámite**: toque el que corresponda o **Cancelar (quitar esta LT)**. Si su usuario tiene el permiso de dejar licencias pendientes, verá además **No sé cuál: dejar pendiente**; sin él, quite esta LT y consúltelo antes de seguir. El mensajero de un proveedor no tiene esa opción.
3. Pulse **Continuar a la firma (N)**. Revise las LT por compañía (se genera 1 acta por compañía), escriba **Nombre** y **Cédula** del funcionario del organismo, haga que firme en **Firma** y pulse **Confirmar recogida**. Verá **Recogida confirmada** con las actas generadas. Para confirmar necesita señal. Si el funcionario no puede firmar, **Confirmar sin firma** deja las LT escaneadas con el acta pendiente de firma; luego pulse **Firmar acta**. Quien tenga el permiso de confirmar recogidas ve también **Mis recogidas** (cédula del funcionario enmascarada): arriba aparecen las LT **Pendientes de firma** (placa, N.º LT, compañía y organismo; «Pendiente de trámite» si Operaciones aún no elige el trámite) con el aviso **Falta firma**; si esa licencia ya está en las instalaciones de FLIT, la fila muestra además **En FLIT**. Márquelas y pulse **Firmar N LT** para firmarlas, y las recogidas ya firmadas muestran **Firmada**; sin ese permiso puede escanear y guardar, pero no confirmar.
4. En **Entregas**, cada viaje despachado al cliente es una tarjeta con la empresa, la dirección y sus licencias. Un viaje con destino FLIT no aparece aquí: quien tiene la función de firmar la llegada lo firma en la consola de Logística, solo con la firma de su sesión, sin cédula. El mensajero de un proveedor sí lo ve, con el rótulo **A FLIT**, el aviso **Lleva estas LT a FLIT. Allí firman la llegada.** y solo la opción **Devolver el viaje**: la firma la toma Operaciones de FLITO. Pulse **Entregar**: el paso sustituye el listado. En **LT de este viaje** deje sin marcar las que entrega; marque las que **NO** entrega. Capture **Nombre de quien recibe**, **Cédula de quien recibe** (solo números, 5 a 12 dígitos) y **Firma de quien recibe**; si quiere, **Adjuntar foto (opcional)**. Pulse **Confirmar entrega**: el equipo pide la ubicación. Si marca todas las LT, **Confirmar entrega** se apaga y aparece **Devolver el viaje**. ![Paso de entrega con las LT, nombre y cédula de quien recibe, firma trazada y el botón Confirmar entrega](./flito_logistica_ruta/04-entregar.png)
5. Si quien recibe no toma el viaje, pulse **Devolver el viaje** en la tarjeta, escriba el **Motivo (obligatorio)** y pulse **Devolver el viaje**.
6. Para recibir sus paradas y entregas en el celular aunque no tenga FLITO abierto, en la tarjeta **Reciba sus paradas en el celular** pulse **Activar avisos** y acepte el permiso que le pide el celular. El aviso solo dice dónde recoger y cuántos documentos son: nunca placas ni datos de personas. **Ahora no** oculta la tarjeta; al final de **Mi ruta**, la línea **Avisos apagados en este celular · Activar avisos** los activa cuando quiera, y **Avisos activos en este celular · Desactivar** los apaga. En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio: la tarjeta le explica cómo agregarlo. La campana de la barra superior muestra los mismos avisos: púlsela para ver **Avisos sin ver** y vaya a **Mi ruta** desde el aviso.
7. Sin red verá **Trabajando offline** o **Sin conexión · N cambio(s) sin sincronizar**: lo que registre queda en cola. Con señal, pulse **Reintentar** (verá **Sincronizando…**). ![Aviso Sin conexión · 1 cambio(s) sin sincronizar y una LT En cola](./flito_logistica_ruta/05-sin-conexion.png)

![Recorrido del mensajero: escanear la licencia, ver el resultado de la validación, confirmar la recogida, y en la entrega firmar con quien recibe o devolver el viaje; sin señal los cambios quedan en cola hasta sincronizar](./flito_logistica_ruta/recorrido-mensajero.svg)

## Estados

- Cargando: el encabezado **Mi ruta** se ve; **Entregas** aparece al llegar la ruta.
- Error: banda roja con el mensaje; en la tarjeta o en el paso de firma, un aviso con **Reintentar**. Si su usuario perdió el acceso: **Tu usuario ya no tiene acceso a las entregas. Pide a Operaciones de FLITO que lo revise.**, sin reintento. Si al entregar o devolver el viaje ya no es suyo: **Este viaje ya no está en tu ruta. Revisa la lista actualizada.** y la lista se recarga.
- Vacío: **Aún no has escaneado licencias.** en la recogida; **No tienes viajes despachados para entregar. Cuando te despachen un viaje, aparece aquí.** si aún no hay entregas.
- Avisos: mientras se activan, **Activando… Acepte el permiso que le pide el celular.**; sin señal, **Necesita señal para activar los avisos.**; si no se activan, **No pudimos activar los avisos** con **Reintentar**. Si el celular los bloqueó, **Los avisos están bloqueados en este celular** con los pasos para permitirlos y **Ya los permití**; si siguen bloqueados, **Siguen bloqueados. Revise los pasos e inténtelo de nuevo.** Si el navegador no los admite, **Este navegador no puede mostrar avisos**; en un iPhone sin actualizar, **Su iPhone necesita una actualización para recibir avisos**. Al activarlos o desactivarlos, un aviso lo confirma: **Avisos activados en este celular.** o **Avisos desactivados en este celular.**
- Lleno: tarjetas de LT recogidas y viajes por entregar. Mensaje verde al guardar (**Guardado sin conexión — se enviará al recuperar señal.**).

## Qué no hace

- No lista todos los trámites de Operaciones: usted no elige el trámite; el cruce es por placa y VIN.
- No genera actas ni elige mensajero: eso es **Logística**.
- No gestiona SOAT, impuestos ni comparendos.
- De partida, el Auditor y el Administrador no tienen el permiso de **Mi ruta** (el Administrador opera la consola **Logística**); el Administrador puede repartirlo desde **Roles y permisos**.
- Los avisos del celular se activan en cada celular por separado; al cerrar sesión, ese celular deja de recibirlos.
