# UX — Soporte: tickets, incidentes y avisos (Épica #15202)

- **Modo:** full. **Fecha:** 2026-12-30. **Estado:** propuestas de §11 confirmadas por David el 2026-12-30. `jiwoon` no empieza hasta que David dé la orden de codear.
- **Alcance:** el plan aprobado por David el 2026-12-30. No se diseña nada de «Sale de la épica» ni de «Queda para después».
- **Maqueta:** `docs/ux/epica-15202-soporte-tickets.html`. Se abre con doble clic, sin servidor. La barra superior lleva a cada vista y cambia el tema.
- **Capturas:** `docs/ux/maquetas/epica-15202-soporte-tickets/capturas/` (1366 y 375 px; vistas clave también en oscuro).
- **Maqueta completa con guía:** `docs/ux/maquetas/epica-15202-artefacto/` (es la del artefacto que revisó David).
- **Diseño técnico:** `docs/diseno/epica-15202-soporte-tickets.md`. Permisos, rutas de la API, plazos y límites salen de allí.
- Datos 100 % ficticios. La maqueta usa los componentes reales del kit; su código es descartable.

---

## 1. Qué resuelve

En el Centro de Soporte actual los avisos automáticos tapan los tickets de las personas. Tres quedaron más de 10 días en «Recibido» con recordatorios idénticos. De ahí salen las cuatro ideas del diseño:

1. **Lo que nadie ha tomado va primero, siempre.** La bandeja no abre ordenada por fecha: abre en bloques de atención.
2. **Una caída ocupa una fila.** Un incidente con 14 tickets es una sola línea y no empuja a los demás.
3. **Escribirle al cliente no se parece a escribir una nota.** Es otra puerta, con el nombre del cliente en el botón.
4. **Lo que se aprendió se reutiliza.** Al resolver un incidente se guardan causa y solución, y se proponen en el siguiente caso igual.

---

## 2. Mapa de pantallas

| Pantalla | Ruta | Análoga del producto |
|---|---|---|
| Bandeja | `/flito/soporte` | Envío de soportes |
| Ticket | `/flito/soporte/tickets/:numero` | Página completa: se llega desde el correo y la campana |
| Incidentes · un incidente | `/flito/soporte/incidentes` · `/:numero` | — |
| Personas | `/flito/soporte/personas` | Usuarios |
| Tablero | `/flito/soporte/tablero` | Tablero de trámites |
| Configuración | `/flito/soporte/configuracion/{ans,catalogos,modulos,sistemas}` | Configuración |
| Pedir soporte | Modal desde cualquier página | Ocupa el sitio del botón de Dr. Flit |
| Página del asignado con enlace | `/soporte/asignado#<token>` | Torre de control del cliente (ADR-0058) |
| Página de la pregunta al cliente | `/soporte/responder#<token>` | Ídem |

- **Menú:** una entrada, «Soporte», en Operaciones. Las secciones son pestañas: Tickets · Incidentes · Personas · Tablero. Configuración es un botón secundario de la cabecera, porque se usa poco.
- **En la URL solo viajan números.** Los filtros y la búsqueda van en el cuerpo de la petición; el token, en el fragmento `#`.

---

## 3. Flujos

### 3.1 Atender un ticket
1. Llega un ticket → bloque «Nadie los ha tomado» y campana del equipo.
2. **Tomar** (fila o ficha) → queda a tu nombre y En gestión. O **Asignar** a otra persona → también pasa a En gestión y se le avisa.
3. Se trabaja: notas internas, adjuntos, cambio de prioridad o de área.
4. **Resolver** → se escribe la solución, se ve cómo le llega al cliente y se envía.

**Si algo falla**

| Caso | Qué ve la persona |
|---|---|
| Otra persona lo tomó un segundo antes | Toast «Julián Prueba ya tomó este ticket.» La fila se actualiza |
| Alguien lo cambió mientras lo tenías abierto (409) | Aviso en la página: «Óscar Ficticio cambió este ticket mientras lo tenías abierto.» «Ya ves los datos nuevos. Lo que escribiste sigue aquí: revísalo y vuelve a guardar.» |
| No se pudo guardar | Toast «No pudimos guardar el cambio. Inténtalo de nuevo.» El modal sigue abierto con lo escrito |
| El ticket no existe | «No encontramos este ticket. Revisa el número o búscalo en la bandeja.» + «Ir a la bandeja» |
| Sin permiso | La pantalla estándar de FLITO para páginas sin acceso |

### 3.2 Pedir un dato al cliente
1. **Escribir al cliente** → «Pedirle un dato» → pregunta → «Enviar pregunta a Laura».
2. El ticket pasa a En espera y el reloj se pausa. La ficha dice desde cuándo se espera y hasta cuándo.
3. El cliente abre el enlace, responde una vez y ve «Gracias, ya recibimos su respuesta».
4. El ticket vuelve a En gestión, el reloj corre y se avisa al responsable.
- **No responde en 7 días:** vuelve solo a En gestión y se avisa. No se cierra solo.
- **Retomar antes de tiempo:** el enlace deja de servir. El toast lo dice.

### 3.3 Una falla común
1. Cinco personas reportan lo mismo en menos de una hora → FLITO los junta en un incidente. A los clientes no les llega nada.
2. El incidente aparece primero, en «Nadie los ha tomado». Una persona elige **Tomar incidente** o **No es lo mismo** (los separa y FLITO no los vuelve a juntar).
3. Los tickets nuevos iguales entran solos.
4. **Resolver todos**, paso 1: causa y qué se hizo (equipo) y respuesta (clientes). Paso 2: «Le vas a escribir a 12 personas.», cómo les llega y quiénes son.
5. «Resolver 14 y avisar a 12 personas».
- **Entra otro ticket mientras se escribe:** queda abierto y se avisa: «Resolviste 14 tickets. Entró 1 más mientras escribías y sigue abierto.»
- **Un correo no sale:** los tickets quedan resueltos y un aviso en la página ofrece «Reintentar el correo».
- **Agrupar a mano:** marcar filas en la bandeja → «Agrupar en un incidente» → crear uno o elegir uno abierto.

### 3.4 Asignar a alguien sin acceso
1. En «Asignar», la persona aparece con «Sin cuenta» o «Sin acceso». Antes de confirmar se lee: «Óscar no tiene cuenta en FLITO. Le llega un correo con un enlace seguro para ver este ticket y responder.»
2. Abre el enlace, ve el caso y responde. Su respuesta entra a la bitácora como nota interna y se avisa a quien asignó.
3. Cuando le crean la cuenta, en Personas aparece **Vincular cuenta**. Conserva tickets e historial.

### 3.5 Pedir soporte desde FLITO
Cualquier persona con sesión → botón «Pedir soporte» → qué pasa, detalle y correo → ve su número de ticket. No entra a la consola ni ve la trazabilidad.

---

## 4. Pantallas

### 4.1 Bandeja — capturas 01 a 06
**De arriba abajo**
1. Cabecera: «Soporte» · «Los tickets de todos los sistemas, en un solo lugar. Primero ves los que nadie ha tomado.» Acciones: **Crear ticket** (primaria) y Configuración.
2. Pestañas. «Incidentes» lleva la cuenta de abiertos.
3. `Embudo` con los cuatro estados y su cuenta. Tocar uno filtra; tocarlo otra vez quita el filtro. Las cuentas son de tickets, no de filas.
4. `FiltroSegmentado`: Todos · Sin asignar · Míos. Búsqueda «Número, título, persona o placa». Botón Filtros: Sistema, Área, Prioridad, Responsable y ANS (Vencido, Por vencer, A tiempo, En pausa).
5. Tabla en bloques fijos:

| Bloque | Qué entra | Orden |
|---|---|---|
| **Nadie los ha tomado · N** — «El más antiguo espera hace 1 día y 1 h» | Sin responsable, o con responsable desactivado (chip «Responsable inactivo») | Incidentes primero, luego el que más espera |
| **Vencidos o por vencer · N** | En gestión, vencido o con menos del 25 % del tiempo | Incidentes primero, luego el más vencido |
| **En curso, a tiempo · N** | El resto en gestión | Vence antes, primero |
| **En espera · N** — «El reloj está en pausa» | En espera | El que más lleva en espera |

- Columnas: Ticket (número · título, y debajo sistema · módulo) · Prioridad · Estado · ANS · Responsable · acciones. **No se muestra quién reportó:** no hace falta para elegir qué atender y son datos personales.
- Los resueltos no salen en «Todos»; se ven al tocar «Resuelto» en el embudo (bloque «Resueltos en los últimos 30 días»).
- Un bloque sin filas no se dibuja. La paginación respeta el orden de los bloques.
- Fila: **Tomar** solo si nadie lo tiene. Menú `…`: Ver ticket, Asignar o Reasignar, Agregar a un incidente.
- Con filas marcadas aparece la barra «2 tickets marcados» · Quitar selección · Agrupar en un incidente.

| Estado | Texto |
|---|---|
| Cargando | Seis filas de esqueleto. Cabecera, pestañas y filtros ya visibles |
| Error | «No pudimos cargar los tickets.» «Revisa tu conexión y vuelve a intentarlo.» + Reintentar |
| Vacío | «Todavía no hay tickets. Llegan solos desde los sistemas conectados, y también puedes crear uno aquí.» + Crear ticket |
| Filtro sin resultados | «Ningún ticket coincide con lo que buscas. Quita un filtro o cambia la búsqueda.» + Quitar filtros |

### 4.2 Ticket — capturas 09 a 16, 43 y 46
- **Cabecera:** «100042 · título», estado, ANS y prioridad. Una sola primaria según la situación:

| Situación | Primaria | Secundarias |
|---|---|---|
| Nadie lo tiene | Tomar ticket | Asignar |
| En gestión | Resolver | Reasignar, Cambiar estado |
| En espera | Retomar | Reasignar, Cambiar estado |
| Dentro de un incidente | Ninguna; el aviso lleva «Ver incidente» | Reasignar, Cambiar estado (sin «Resuelto») |
| Resuelto | Ninguna | Reabrir |

- **Avisos bajo la cabecera** (uno a la vez, el primero que aplique): cambio ajeno · nadie lo ha tomado · esperamos la respuesta · es parte de un incidente.
- **Columna principal:** Lo que reportó (detalle y adjuntos) · Esto ya se resolvió antes (si hay coincidencia, hasta tres) · Bitácora.
- **Columna lateral:** Quién lo reportó (nombre, correo y **Escribir al cliente**) · Datos. Editar solo cambia área, tipo, prioridad, módulo, cliente y trámite; lo que escribió la persona no se edita.
- Con un responsable que responde por correo, Datos muestra «Responde por correo» y «Reenviar enlace».
- **Estados:** cargando (esqueleto), error «No pudimos cargar el ticket.» + Reintentar, no existe (§3.1) y lleno. Bitácora filtrada sin resultados: «Todavía no hay nada aquí.»

#### Nota interna y mensaje al cliente
Es la decisión más importante de la pantalla. **No se usa una sola caja con un interruptor «interna / pública»:** el descuido más caro es dejar el interruptor donde no era.

| | Nota interna | Mensaje al cliente |
|---|---|---|
| Dónde se escribe | En la página, dentro de la Bitácora | En un modal que se abre junto a los datos del cliente |
| Cómo se ve | Fondo azul velado y candado | Encabezado «Esto lo va a leer Laura Peña Ficticia.» «Llega a laura.pena@correo.test y no se puede deshacer.» |
| Botón | «Guardar nota interna» | «Enviar pregunta a Laura» · «Enviar avance a Laura» · «Resolver y avisar a Laura» |
| Antes de enviar | — | Vista «Así le llega», con el correo real |
| En la bitácora | Candado, fondo velado, chip «Interna» | Sobre azul, borde azul, chip «Lo recibió el cliente» |

- Una nota en curso **nunca** se copia al mensaje. Cerrar el modal con texto pide confirmación: «¿Salir sin enviar? Se pierde lo que escribiste.»
- La diferencia no depende del color: siempre hay icono y texto.
- Bitácora: filtro Todo · Notas internas · Lo que recibió el cliente. No se edita ni se borra; una nota equivocada se corrige con otra.

#### Modales del ticket

| Modal | Contenido |
|---|---|
| Asignar / Reasignar | «Buscar persona» (nombre o área), lista con área, abiertos y chip Con cuenta · Sin cuenta · Sin acceso. Mensaje opcional: «Queda como nota interna. El cliente no lo ve.» Aviso de cómo se entera. Botón «Asignar a Óscar» |
| Cambiar estado | En gestión «El reloj del ANS corre.» · En espera «El reloj se pausa hasta que lo retomes.» + **¿Qué estamos esperando?** (A un tercero · Una entrega de Tecnología · Otra razón) · Resuelto «Primero escribes la solución que recibe el cliente.» |
| Escribir al cliente | Pedirle un dato · Contarle un avance · Darle la solución. «Trátalo de usted y no incluyas datos internos.» |
| Reabrir | «¿Por qué lo reabres?» obligatorio. «Queda en la bitácora. A Laura Peña Ficticia no le llega ningún correo.» |

### 4.3 Crear ticket — capturas 07 y 08
Para el equipo. Obligatorios: Sistema, Título, Detalle, y Nombre y Correo de quien reporta, con el atajo «Lo reporto yo». Lo opcional va plegado en «Agregar más datos»: módulo, submódulo, tipo, prioridad (Media), área («Según el módulo»), responsable, trámite y adjuntos (PDF, JPG o PNG, hasta 5 de 10 MB).

Errores, al enviar y bajo cada campo: «Elige el sistema donde pasó.» · «Escribe un título.» · «Cuenta qué pasó.» · «Escribe el nombre.» · «Escribe el correo.» · «Revisa el correo: debe tener la forma nombre@dominio.com.» · Adjunto: «Ese archivo no se puede subir. Usa PDF, JPG o PNG de hasta 10 MB.» El foco va al primer campo con error.
Éxito: «Creaste el ticket 100078. Ya le avisamos a Laura por correo.»

### 4.4 Pedir soporte — capturas 41 y 42
Para cualquier persona con sesión. Botón fijo abajo a la derecha, donde hoy está Dr. Flit, reutilizando su reserva de espacio. No se dibuja dentro de Soporte a quien ya tiene «Crear ticket».
Campos: «¿Qué pasa?» · «Cuéntanos más» · «¿A qué correo te respondemos?» (con el correo de la cuenta, si lo hay) · captura opcional. El sistema es FLITO y no se pregunta.
Éxito, en el mismo modal: «Recibimos tu ticket» · **100078** · «Te escribimos a … cuando esté resuelto o si necesitamos un dato.»
Error: «No pudimos enviar tu solicitud. Lo que escribiste sigue aquí: inténtalo de nuevo.»

### 4.5 Incidentes — capturas 17 a 22, 39 y 40
- **Lista:** arriba, los que FLITO agrupó y nadie ha tomado, con el motivo («5 personas reportaron una falla en FLITO · Comprobantes en 40 minutos.»), **Tomar incidente** y No es lo mismo. Debajo, «En gestión».
- **Tomar un incidente** pone a tu nombre sus tickets sin responsable y los pasa a En gestión. Los que ya tenían responsable no cambian.
- **Un incidente:** su ANS es el del ticket que vence primero. Tabla: ticket, quién reportó, hora, por dónde entró y **Sacar**.
- **Sacar:** «Vuelve a la bandeja con su responsable y su reloj, y FLITO no lo vuelve a agrupar. No se le va a responder cuando resuelvas este incidente.»
- **Resolver:** §3.3. Bajo «Qué se hizo»: «Se guarda para proponerlo cuando vuelva a pasar. No escribas nombres, correos ni placas.»
- **Resuelto:** tarjeta «Cómo se resolvió» con causa, qué se hizo y lo que recibió el cliente.
- **Vacío:** «No hay incidentes abiertos. Cuando varias personas reporten lo mismo en poco tiempo, FLITO junta sus tickets aquí. También puedes marcarlos en la bandeja y agruparlos tú.»
- **Incidente sin tickets:** «Este incidente se quedó sin tickets. Puedes cerrarlo o agregarle otros.»

### 4.6 Personas — capturas 23, 24 y 45
«A quién se le puede asignar un ticket. No necesitan cuenta en FLITO.» Filtro Todas · Con cuenta · Sin cuenta.
- **Le avisamos por** traduce la situación: «Correo y campana» o «Correo con enlace seguro». Quien tiene cuenta sin permiso se marca «Sin acceso a Soporte» y también recibe enlace.
- **Agregar persona:** correo, nombre y área. «Si ese correo ya tiene cuenta en FLITO, te proponemos vincularla.»
- **Vincular cuenta:** propone la del mismo correo con el chip «Coincide», o buscar otra. Siempre lo confirma una persona. Error: «Esa cuenta ya está vinculada a otra persona.»
- **Desactivar:** «Ya no se le podrán asignar tickets y sus enlaces dejan de servir ahora mismo. Sus 6 tickets abiertos vuelven a «Nadie los ha tomado» para que alguien los reciba.»
- **Vacío:** «Todavía no hay personas. Agrega a quienes atienden los tickets, aunque no usen FLITO.»

### 4.7 Tablero — captura 25
Tres cifras: Sin asignar («El más antiguo, hace 1 día y 1 h»), Vencidos («Pasaron su ANS») y Abiertos («24 están en 3 incidentes»). Tabla por sistema: abiertos, vencidos y sin asignar. Cada cifra abre la bandeja ya filtrada. Sin gráficas: con cuatro sistemas, la tabla se lee mejor.

### 4.8 Configuración — capturas 26 a 31 y 44

| Pestaña | Contenido |
|---|---|
| **ANS y avisos** | Horas por prioridad (4, 8 y 24), días y horario, excepciones por cliente y correo de Soporte. Aviso «No hay festivos cargados para 2027.» «Mientras falten, cuentan como días hábiles y los tickets vencen antes de tiempo.» |
| **Tipos y áreas** | Dos listas. Se cambia el nombre o se deja de ofrecer; no se borra. «Los tickets que ya lo tienen lo conservan.» |
| **Módulos y áreas** | Por revisar · Área de cada sistema · Revisados. Es la regla de asignación: manda el área del módulo; si no tiene, la de su sistema; si tampoco, el ticket entra sin área. Al revisar se puede unir con un módulo que ya existe |
| **Sistemas** | Quién puede crear tickets por la API, si reporta sus fallas o es un canal, último uso y vencimiento de la clave. «Claves» muestra hasta dos a la vez, para cambiarlas sin corte |

- **No hay pestaña «Reglas».** La primera versión tenía una lista ordenada a mano; repetía lo que ya se dice en Módulos y dejaba dos sitios donde configurar lo mismo.
- La clave se muestra una vez: «No la volvemos a mostrar.» «Entrégala por un medio seguro a quien conecta el sistema. No la envíes por correo ni por chat.»
- Suspender: «Sus usuarios no podrán crear tickets hasta que lo actives. Los que ya llegaron siguen en la bandeja.»

### 4.9 Páginas externas — capturas 32 a 37 y 47
`LayoutPublico`, sin menú ni sesión. Se trata de **usted**.

| | Asignado con enlace | Pregunta al cliente |
|---|---|---|
| Ve | Número, título, estado, ANS, prioridad, detalle, dónde pasó, adjuntos y el mensaje de quien asignó | Número y pregunta. Nada más |
| No ve | Correo ni teléfono del cliente, notas internas, incidente, otros tickets | El caso, los adjuntos ni el estado |
| Hace | Responde las veces que necesite, con un archivo por respuesta | Responde una vez, con un archivo opcional |
| Aclaración | «La lee el equipo de Soporte. Al cliente no le llega.» | «Puede responder una sola vez. Revise antes de enviar.» |

| Caso | Asignado | Cliente |
|---|---|---|
| Cargando | «Abriendo su ticket…» | «Abriendo la pregunta…» |
| Sin conexión | «No pudimos abrir el ticket. Revise su conexión e intente de nuevo.» | «No pudimos abrir la pregunta. Revise su conexión e intente de nuevo.» |
| Enviado | «Recibimos su respuesta» + Escribir otra respuesta | «Gracias, ya recibimos su respuesta» |
| Ya usado | No aplica | «Esta pregunta ya se respondió» |
| Venció por tiempo | «Este enlace venció» · «Por seguridad, cada enlace dura 30 días. Le enviamos uno nuevo al mismo correo donde recibió este.» + Enviarme un enlace nuevo | «Este enlace venció» · «Duraba 7 días. Si todavía quiere respondernos, le enviamos uno nuevo al mismo correo.» |
| Revocado o inexistente | «Este enlace no sirve» · sin botón | Igual |

El enlace nuevo va solo al correo registrado; la página nunca pide escribir uno. Si falla el envío, el texto no se pierde: «No pudimos enviar su respuesta. Lo que escribió sigue aquí: inténtelo de nuevo.»

---

## 5. Correos y campana — captura 38

Remitente visible: «Soporte de FLIT». El cliente conoce a FLIT, no a FLITO. Cierre al cliente: «Soporte de FLIT · Este correo no recibe respuestas.»

| Correo | Asunto | Cuerpo |
|---|---|---|
| Creado | Recibimos su ticket 100042 | «Ya lo tenemos y lo estamos revisando. Le escribimos cuando esté resuelto o si necesitamos algún dato.» + número. Sin título, por seguridad |
| Pedir un dato | Necesitamos un dato para su ticket 100042 | La pregunta + **Responder** + «El enlace es solo para usted, sirve una vez y vence en 7 días.» |
| Resuelto | Resolvimos su ticket 100042 | La solución + «Si vuelve a pasar, cree un ticket nuevo desde donde lo hizo y mencione el número 100042.» |
| Avance *(pregunta 1)* | Avance de su ticket 100042 | «Queremos contarle cómo va su ticket sobre «…»:» + el avance |
| Asignado con acceso | Te asignaron el ticket 100056 | Título, prioridad, sistema, vencimiento + **Ver el ticket en FLITO** |
| Asignado sin acceso | Te asignaron el ticket 100042 | Igual + **Ver el ticket y responder** + «No necesitas cuenta. El enlace es solo tuyo, dura 30 días y no debes reenviarlo.» |
| ANS vencido | Venció el ANS del ticket 100051 | Quién lo tiene, o «Nadie lo ha tomado. Espera hace 1 día y 1 h.» + **Ver y tomar el ticket** |

- En un incidente, quien reportó dos veces recibe **un** correo con sus dos números.
- Al cliente nunca le llegan el nombre del responsable, el área, el ANS, la causa ni el número del incidente.

**Campana:** «Hernán Supuesto respondió» · «FLITO agrupó 5 tickets en el incidente 13» · «Te asignaron el ticket 100056» · «Llegaron 2 tickets nuevos» (uno solo cada 10 minutos, con la cantidad) · «Venció el ticket 100051». Un aviso por vencimiento, sin recordatorios repetidos.

---

## 6. Permisos visibles

Si falta la función, el control **no se dibuja**. Se decide con `hasFuncion`, nunca por rol.

| Control | Función |
|---|---|
| Entrada de menú, bandeja, ticket, incidentes | `tickets.consola.ver` |
| Crear ticket | `tickets.consola.crear` |
| Tomar, asignar, cambiar estado, editar datos, nota interna, pedir dato, avance | `tickets.gestion.operar` |
| Resolver y Reabrir | `tickets.gestion.resolver` |
| Marcar filas, agrupar, tomar incidente, separar, sacar | `tickets.incidentes.gestionar` |
| Resolver todos | `tickets.incidentes.gestionar` y `tickets.gestion.resolver` |
| Tablero | `tickets.tablero.ver` |
| Personas y Configuración, salvo Sistemas | `tickets.configuracion.administrar` |
| Pestaña Sistemas | `tickets.credenciales.administrar` |
| Pedir soporte | Basta la sesión |

Quien solo puede ver no encuentra la caja de nota ni «Escribir al cliente». La lista para asignar necesita leer personas con `tickets.gestion.operar`, sin abrir la pestaña Personas: `danny` debe exponerla con esa función.

---

## 7. Componentes y tokens

- **Reutilizados:** `AppShell`, `PageHeaderCard`, `Pestanas`, `Embudo`, `FiltroSegmentado`, `PanelFiltros`, `CampoFiltro`, `FlitTable`, `StatusChip`, `EtiquetaEstado`, `MenuFila`, `FlitModal`, `FlitAcordeon`, `FlitUploadBox`, `InlineAlert`, `KpiCard`, `Paginacion`, `Cargador`, `LayoutPublico`, `GradientButton`, `ToastFlito`.
- **Nuevos, en `components/flito/tickets/`:** `BitacoraTicket`, `ModalCliente`, `CorreoVista`, `ModalAsignar`, `OpcionRadio`. Ningún token nuevo.
- **Estados** con `registrarEstados`: Nuevo azul y asterisco · En gestión tinta y avance · En espera neutro y pausa · Resuelto verde y check.
- **ANS** con `StatusChip`: Vencido `danger` · Por vencer `warning` · A tiempo `neutral` · En pausa `draft`. Rojo y naranja se reservan para lo que pide actuar; «Alta» va en negrita y con flecha, sin color.
- **`CorreoVista` debe pintar el texto que devuelve el servidor**, no una copia escrita en la web. Si se separan, la vista previa miente.
- **Icono de menú:** clave nueva `flito-soporte` con el glifo `log-mensajes`. La maqueta usa el de Quala porque el mapa es del producto.

**Dos defectos del kit, anteriores a esta épica.** Se ven en oscuro y se corrigen en el kit, no en la página:
1. `EtiquetaEstado` en tonos tinta y neutro pinta el glifo blanco sobre un disco casi blanco (`styles/kit/kit-react.css:42`). La maqueta lo muestra corregido.
2. `Paginacion`: el número de la página actual tiene contraste 2,14:1. La maqueta lo deja como está hoy.

---

## 8. Móvil (menos de 1024 px)

- Las tablas pasan a tarjetas con el modo del kit. La celda del título lleva `data-celda-titulo` y su contenido va dentro de un `<div>`; la columna de acciones usa `<FlitTh aria-label="Acciones" />` vacío. Con texto oculto dentro, el kit la pinta como un dato más.
- Ticket: lo que reportó → solución sugerida → quién lo reportó → datos → bitácora. Los botones de la cabecera ocupan todo el ancho.
- Modales: botones apilados, la acción principal arriba. Embudo en una fila de cuatro.
- Las páginas externas se diseñaron primero para teléfono: se llega desde el correo.

## 9. Accesibilidad

- **Foco:** al abrir un modal entra en él; al cerrar vuelve al botón que lo abrió. Tras Tomar o Sacar, si la fila desaparece, va al título del bloque.
- **Orden en el ticket**, igual en escritorio y móvil: acciones de cabecera → aviso → lo que reportó → sugerencia → quién lo reportó → datos → nota interna → filtros y bitácora.
- Los bloques de la bandeja son `<th scope="rowgroup">`. Los botones repetidos dicen de qué son: «Tomar el ticket 100051».
- La bitácora es una lista ordenada. «Lo recibió el cliente» e «Interna» son texto, no solo color.
- Los toasts se anuncian con `role="status"`; los errores de formulario se enlazan con `aria-describedby` y `aria-invalid`.
- Contraste mínimo 4,5:1. Las únicas excepciones son las del azul de marca en `scripts/contraste-waivers.json`.
- Movimiento: solo el del kit; respeta `prefers-reduced-motion`.

---

## 10. Decisiones de diseño

| Decisión | Alternativa descartada y por qué |
|---|---|
| Ticket en página completa | Panel lateral: se llega desde correo y campana, y la bitácora necesita ancho |
| Bandeja en bloques | Tabla ordenable por fecha: es lo que dejó tickets sin tomar durante 10 días |
| Mensaje al cliente en modal | Caja única con interruptor: un descuido envía una nota interna |
| Incidente en una fila | Mostrar sus tickets sueltos: una caída taparía todo lo demás |
| Resolver incidente en dos pasos | Un paso con confirmación genérica: no deja ver a cuántas personas se escribe |
| Módulos y reglas en una sola pestaña | Reglas ordenadas a mano: dos sitios para lo mismo |
| Tablero sin gráficas | Barras por sistema: con cuatro filas no aportan |

---

## 11. Preguntas para David, ya respondidas

David confirmó las recomendaciones el 2026-12-30. Dos salvedades: las áreas (12) arrancan con las del ejemplo porque no indicó otras, y el 25 % de «Por vencer» (9) estaba en la guía, pero no se le preguntó aparte. La maqueta muestra la recomendación. Entre paréntesis, la pregunta equivalente del diseño técnico.

| # | Pregunta | Recomendación | Qué cambia si es no |
|---|---|---|---|
| 1 | ¿«Contarle un avance» le envía correo al cliente? El plan solo menciona creado y resuelto (P3) | Sí. El cliente no entra a FLITO: sin correo nadie leería la respuesta | Se quita esa opción del modal |
| 2 | ¿FLITO agrupa solo desde 5 personas en 60 minutos? (P8) | Sí. No avisa a nadie y se deshace con un clic | Habría que confirmar cada grupo |
| 3 | Al tomar un incidente, ¿quedan a tu nombre los tickets que nadie tenía? | Sí. Si no, el incidente tendría dueño y sus tickets seguirían «sin asignar» | Se asignan uno por uno |
| 4 | Al asignar a otra persona, ¿el ticket pasa de una vez a En gestión? | Sí, es más simple. Costo: puede estar «En gestión» sin que nadie lo haya abierto; lo cubre el aviso de vencimiento | Se queda en Nuevo hasta que esa persona actúe |
| 5 | Si el cliente no contesta, ¿vuelve a En gestión a los 7 días? (P6) | Sí, con aviso al responsable y sin cierre automático | El reloj quedaría pausado sin límite |
| 6 | ¿Un enlace vencido permite pedir otro al mismo correo? (P14) | Sí, tope de tres por día | Se quita el botón |
| 7 | ¿Se puede adjuntar un archivo al responder con enlace? (P13) | Sí, uno de 10 MB. Requiere el visto bueno de `william` | Se quita el campo |
| 8 | ¿«Pedir soporte» lo ven todos, también clientes y proveedores con cuenta? (P5) ¿Va donde hoy está Dr. Flit? | Sí a las dos: ya saben buscar ayuda ahí | Se limita, o va en el menú de usuario |
| 9 | ¿«Por vencer» es cuando queda menos del 25 % del tiempo? | Sí: 1 h en Alta, 2 h en Media, 6 h en Baja | Se cambia el umbral |
| 10 | Al reabrir, ¿el ANS empieza de cero y no se avisa al cliente? (P7) | Sí; se le avisa al volver a resolver | Se añade un correo |
| 11 | ¿«Soporte» va en el menú de Operaciones? | Sí | Se mueve; no cambia nada más |
| 12 | ¿Cuáles son las áreas iniciales? (P11) | Las define David. La maqueta usa Soporte, Tecnología, Operaciones y Financiera como ejemplo | — |

**Por acordar con arquitectura, no bloquea la maqueta:**
- La pregunta 3 necesita que tomar un incidente actualice sus tickets en la misma transacción.
- En un ticket suelto la causa interna es opcional. No va en el modal del cliente, para no mezclar texto interno con el que se envía. Propuesta: tras resolver, la ficha muestra «¿Qué lo causó?» con Causa y Qué se hizo, ambos opcionales.
- El mensaje de quien asigna se le muestra al asignado con enlace. Es la única nota interna que sale; el modal lo aclara: «Le llega a Óscar y queda como nota interna. El cliente no lo ve.»

---

## 12. Comprobaciones hechas sobre la maqueta

- 104 capturas: sin errores de consola ni desborde a lo ancho, y sin controles sin nombre. Contraste medido en cada una: solo queda el defecto del paginador en oscuro (§7).
- Recorridos probados en Chromium: tomar un ticket, pedir un dato, resolver el incidente, tomar un incidente, responder como cliente y errores al crear. La página no hace peticiones a la red.
- **No comprobado:** lector de pantalla, Safari y Firefox, ni la apariencia real de los correos en Outlook o Gmail.
- Recompilar: `node docs/ux/maquetas/epica-15202-soporte-tickets/construir.mjs`. Capturar: `node docs/ux/maquetas/epica-15202-soporte-tickets/capturar.mjs [prefijo]`.
