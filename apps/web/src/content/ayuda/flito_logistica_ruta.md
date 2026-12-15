---
resumen: Paradas de recogida y entregas asignadas al mensajero.
palabras_clave:
  - mi ruta
  - paradas
  - recogidas
  - entregas
  - viajes
  - mensajero
  - sin señal
  - en flit
  - avisos
  - notificaciones
  - campana
consultas:
  - qué entregas tengo asignadas
  - cómo marco una recogida como hecha
  - cómo cierro una parada
  - qué pasa si no tengo señal
  - qué significa el aviso en flit en una recogida
  - cómo recibo mis paradas en el celular
  - cómo activo los avisos de mi ruta
  - dónde veo la dirección de una entrega
  - cómo llamo al contacto de la entrega
  - qué hago con un viaje a FLIT
  - qué significa recoger en FLIT y entregar
version: 2.15
fecha: 2026-12-14
---
## Qué es

Pantalla de campo del Mensajero: recoger en cada organismo los documentos de las paradas que le manda Operaciones, cerrar la parada con la firma de quien entrega y llevar lo recogido firmado a la compañía o a FLIT. Con señal envía al momento; sin señal guarda los cambios en el celular y los envía solos al recuperarla.

## Para quién

Quien tenga el permiso de **Mi ruta**; de partida, el Mensajero (se reparte desde **Roles y permisos**). También el mensajero de un proveedor de logística, si su proveedor presta ese servicio. El Administrador despacha desde **Logística**; no usa esta vista como consola. Para marcar documentos y cerrar paradas hace falta además el permiso de confirmar recogidas; sin él, la pantalla muestra las paradas y lo avisa.

## Cómo se entra

En la barra de navegación al pie de la pantalla, pulse **Operaciones** y, en el panel que se abre, el ítem **Mi ruta**. (Visible para quien tenga el permiso de **Mi ruta**; de partida, el Mensajero.) En tableta o teléfono no hay barra al pie: pulse el botón de menú de la barra superior y abra la opción en el menú lateral. También puede pulsar **Ctrl + K** (**Command + K** en Mac) y escribir «mi ruta».

## Pasos

1. En **Para recoger**, cada tarjeta es una parada: el organismo, el número de la recogida con la hora en que se la mandaron y el avance (**Por empezar · N documentos**, **En curso · N de M marcados** o **Falta cerrarla**). Las que faltan por cerrar van primero. Toque la tarjeta para abrir la parada. ![Para recoger con dos paradas, una en curso y otra por empezar, y debajo las entregas](./flito_logistica_ruta/01-para-recoger.png)
2. En la parada, marque cada documento (licencia de tránsito o placa) cuando se lo entreguen: **La recogí** o **No estaba**. No hace falta escanearlo, y puede cambiar la marca mientras la parada siga abierta. Si le entregan una licencia que no está en la lista, pulse **Agregar uno que no está en la lista**, escriba la placa, revise el vehículo y pulse **Agregar a la parada** (con 9 documentos o más aparece **Buscar placa**; si la placa no está en la lista, el botón **Agregar** con esa placa lleva al mismo paso). La fila nueva dice qué pasó: **Agregada**, **Sin trámite** (va con la firma, sin acta; llévela a FLIT) o **No entró** (ya se había recogido antes: guárdela aparte y llévela a FLIT). ![Parada con una licencia recogida y otra con los botones La recogí y No estaba](./flito_logistica_ruta/02-parada.png)
3. Pulse **Continuar al cierre**. Si quedan documentos sin marcar, la pantalla pregunta si no estaban: **Sí, no estaban** los devuelve a pendientes para otra recogida y **Volver a marcar** regresa a la parada. En **Cerrar la parada**, **A dónde va cada compañía** muestra un grupo por compañía: **Va a FLIT**, o **Va directo a la compañía** con **Pasarlos por FLIT** (elija el motivo y, si quiere, escriba una nota; **Llevarlos directo** lo deshace). Escriba el **Nombre completo** de quien entrega en el organismo, haga que firme en **Firma** y pulse **Cerrar la parada**: el equipo pide la ubicación. Una firma sirve para todas las actas, una por compañía, y no se pide cédula; si no recogió nada ni agregó una **Sin trámite**, la parada se cierra sin firma, y si al cerrar el sistema encuentra algo por firmar que la pantalla no mostraba, le pide la firma ahí mismo. Verá **Parada cerrada** y lo que va directo a la compañía queda en **Entregas**, con la dirección predeterminada de la compañía (si no tiene una guardada, sale sin dirección). ![Cerrar la parada con el resumen, el destino de cada compañía y la firma de quien entrega](./flito_logistica_ruta/03-cerrar-parada.png)
4. En **Entregas**, cada viaje para llevar a la compañía es una tarjeta con la empresa, sus licencias y la dirección (dirección y municipio; si no la tiene, **Sin dirección de entrega. Llame a la compañía y confirme dónde entregar.**). Lo que sale de FLIT lleva el rótulo **Desde FLIT**. Una entrega que FLIT le programó y que aún está en FLIT aparece como **Recoger en FLIT y entregar**: **Pase por FLIT a recogerlas. Cuando se las entreguen allí, aquí aparece «Entregar».** No tiene botones: cuando le entregan los documentos en FLIT, la tarjeta pasa a ser una entrega con **Entregar**. Un viaje con destino FLIT lleva el rótulo **A FLIT** y dice **Esperando confirmación de FLIT**: entregue las licencias en la recepción de FLIT, que confirma que llegaron; usted no firma nada. En esa tarjeta solo está **Devolver el viaje**. En un viaje a la compañía pulse **Entregar**: el paso sustituye el listado. Arriba, **Dónde entregar** muestra la dirección, el municipio y las indicaciones con las que salió la entrega; **Abrir en mapas** la abre en la aplicación de mapas del celular (solo con la dirección y el municipio), y si la entrega trae contacto verá su nombre y **Llamar al** (teléfono), que marca desde el celular. Debajo, el número de licencias dice si salen **desde FLIT** o **directo** del organismo. ![Paso de entrega con Dónde entregar: la dirección, el municipio y las indicaciones, Abrir en mapas, el contacto con Llamar al y las licencias desde FLIT](./flito_logistica_ruta/06-donde-entregar.png) En **Licencias de este viaje** deje sin marcar las que entrega; marque las que **NO** entrega. Capture **Nombre de quien recibe**, **Cédula de quien recibe** (solo números, 5 a 12 dígitos) y **Firma de quien recibe**; si quiere, **Adjuntar foto (opcional)**. Pulse **Confirmar entrega**: el equipo pide la ubicación. Si marca todas las licencias, **Confirmar entrega** se apaga y aparece **Devolver el viaje**. ![Paso de entrega con las licencias, nombre y cédula de quien recibe, firma trazada y el botón Confirmar entrega](./flito_logistica_ruta/04-entregar.png)
5. Si quien recibe no toma el viaje, pulse **Devolver el viaje** en la tarjeta, escriba el **Motivo (obligatorio)** y pulse **Devolver el viaje**.
6. Sin señal puede seguir marcando y cerrando: arriba verá **Sin señal · N cambios por enviar. Se envían solos al recuperar la señal.**, cada documento marcado dice **Sin enviar: se envía al recuperar la señal.** y una parada cerrada sin señal queda como **Cierre sin enviar**. Con señal y cambios pendientes, pulse **Enviar ahora** para no esperar. Si una parada tiene cambios por enviar, lo nuevo que marque en ella también queda **Sin enviar** y sale detrás, en el orden en que lo hizo; al cerrarla, primero se envían esos cambios. Si intenta cerrar sesión con cambios sin enviar, la pantalla le avisa que se borran: pulse **Cancelar** y envíelos antes. ![Aviso Sin señal con un cambio por enviar y una licencia marcada Sin enviar](./flito_logistica_ruta/05-sin-senal.png)
7. Si Operaciones u otro mensajero cambió algo mientras usted marcaba (otro registró esa licencia, ya se había recogido, la licencia cambió de parada, la parada ya no está en su ruta), aparece **Cambios que no se guardaron** con una tarjeta que explica qué pasó y qué hacer: **Entendido**, **Abrir la parada**, **Agregarla a la parada**, **No la tengo** o **Reintentar**, según el caso. Con señal, si la licencia cambió de parada justo mientras la marcaba, la parada se actualiza y el aviso del pie se lo dice hasta que vuelva a marcar o salga de la parada.
8. Para recibir sus paradas y entregas en el celular aunque no tenga FLITO abierto, en la tarjeta **Reciba sus paradas en el celular**, debajo de **Cambios que no se guardaron**, pulse **Activar avisos** y acepte el permiso que le pide el celular. El aviso solo dice dónde recoger y cuántos documentos son: nunca placas ni datos de personas. **Ahora no** oculta la tarjeta; al final de **Mi ruta**, la línea **Avisos apagados en este celular · Activar avisos** los activa cuando quiera, y **Avisos activos en este celular · Desactivar** los apaga. En iPhone, los avisos llegan solo si abre FLITO desde su ícono en la pantalla de inicio: la tarjeta le explica cómo agregarlo. La campana de la barra superior muestra los mismos avisos: púlsela para ver **Avisos sin ver** y vaya a **Mi ruta** desde el aviso.
9. **Recoger sin parada**, al final de la pantalla, es solo para licencias que le entregan en un organismo donde no tiene parada. Pulse **Escanear licencia** (o **Escanear otra licencia**) y apunte al código de barras del reverso: acerque la licencia hasta que el código llene de lado a lado el recuadro blanco, manténgala quieta y derecha, y deje debajo del código, dentro del recuadro, el número que empieza por **LT**. Si el código no es de una licencia, verá **Ese código no es de una licencia de tránsito. Apunte al código de barras del reverso de la licencia.** Si no hay cámara o el código no se lee, pulse **Ingresar a mano** y escriba la **Placa**, el **N.º de licencia de tránsito (frente)** y el **N.º de sustrato (reverso)**, que siempre empieza por **LT**; al escribir la placa aparece **Confirme que es el vehículo**, y si dice **No se encontró un trámite para esta licencia**, no se puede agregar. Pulse **Agregar licencia**. Cada tarjeta muestra el estado: **Lista**, **Con novedad**, **Ya registrada**, **Sin trámite** (debajo, **Revise los datos o quite esta licencia.**), **Pendiente de trámite** o **Sin validar** (sin señal); las ingresadas a mano llevan **A mano**. Si la placa tiene varios trámites, se abre **¿A cuál corresponde esta licencia?**: toque el que corresponda, **No sé cuál: dejar pendiente** (solo con ese permiso) o **Cancelar (quitar esta licencia)**.
10. Pulse **Continuar a la firma (N)**, escriba **Nombre** y **Cédula** del funcionario del organismo, haga que firme y pulse **Confirmar recogida** (necesita señal); se genera un acta por compañía. Si el funcionario no puede firmar, **Confirmar sin firma** deja las licencias con el acta pendiente de firma; luego pulse **Firmar acta**. **Mis recogidas** muestra arriba las licencias **Pendientes de firma** (con **En FLIT** si ya están en las instalaciones de FLIT): márquelas y pulse **Firmar N licencias**; las ya firmadas muestran **Firmada**.

![Recorrido del mensajero: abrir la parada, marcar cada documento con La recogí o No estaba, cerrar la parada con la firma de quien entrega y, en la compañía, entregar con la firma de quien recibe o devolver el viaje; sin señal los cambios quedan en el celular y se envían solos](./flito_logistica_ruta/recorrido-mensajero.svg)

## Estados

- Cargando: el encabezado **Mi ruta** se ve, con las tarjetas de **Para recoger** y de **Entregas** en gris mientras llega la ruta.
- Error: si la ruta no carga, **No pudimos cargar su ruta.** con **Reintentar**, en lugar de las paradas y las entregas; lo que ya marcó en el celular no se pierde. Si su usuario perdió el acceso: **Su usuario ya no tiene acceso a Mi ruta. Pídale a Operaciones de FLITO que lo revise.**, sin reintento. Si al entregar o devolver el viaje ya no es suyo: **Este viaje ya no está en su ruta. Revise la lista actualizada.** y la lista se recarga. Si su sesión se cerró con cambios sin enviar, un aviso le pide iniciar sesión para enviarlos.
- Vacío: **No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí.** y **No tiene viajes para entregar. Cuando le despachen un viaje o le programen una entrega desde FLIT, aparece aquí.**
- Avisos: mientras se activan, **Activando… Acepte el permiso que le pide el celular.**; sin señal, **Necesita señal para activar los avisos.**; si no se activan, **No pudimos activar los avisos** con **Reintentar**. Si el celular los bloqueó, **Los avisos están bloqueados en este celular** con los pasos para permitirlos y **Ya los permití**; si siguen bloqueados, **Siguen bloqueados. Revise los pasos e inténtelo de nuevo.** Si el navegador no los admite, **Este navegador no puede mostrar avisos**; en un iPhone sin actualizar, **Su iPhone necesita una actualización para recibir avisos**. Al activarlos o desactivarlos, un aviso lo confirma: **Avisos activados en este celular.** o **Avisos desactivados en este celular.**
- Lleno: las paradas por recoger y los viajes por entregar. Sin señal, si abre Mi ruta en el mismo día, verá la ruta guardada en el celular con su hora; las entregas se ven con señal.

## Qué no hace

- No crea paradas ni elige mensajero: las recogidas las manda Operaciones desde **Logística**.
- No lista todos los trámites de Operaciones: usted no elige el trámite de una parada; el cruce es por placa.
- No gestiona SOAT, impuestos ni comparendos.
- De partida, el Auditor y el Administrador no tienen el permiso de **Mi ruta** (el Administrador opera la consola **Logística**); el Administrador puede repartirlo desde **Roles y permisos**.
- Los avisos del celular se activan en cada celular por separado; al cerrar sesión, ese celular deja de recibirlos.
