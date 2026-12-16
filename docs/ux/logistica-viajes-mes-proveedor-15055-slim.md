# UX slim — Viajes adicionales y «Mes del proveedor» (Épica #15055, B3)

Manda [ADR-0065](../adr/ADR-0065-flito-logistica-viajes-gestor-mes-proveedor.md) (R1–R42, P1–P15). Aquí va lo que se ve y se lee.
Maqueta: `docs/ux/maquetas/epica-15055-viajes-mes/` (kit real, datos ficticios). **Sin el «ok» de David no se programa la interfaz.**

Público: Operaciones y, solo en el mes, Financiera. Trato de **usted** en todo lo que se toca: los textos con tuteo de
`ModalRegistrarViaje`, `ViajesLogistica` y `ViajesMasivo` se reemplazan por los de aquí.

| Pantalla | A qué viene la persona | Qué ve primero | Primaria |
|---|---|---|---|
| Registrar viaje adicional | Cobrar un viaje extra de un trámite | El motivo (y, si lo hay, el aviso de envío ya cobrado) | Registrar viaje |
| Lista del trámite | Saber qué viajes se cobran y por qué | Motivo, quién lo hizo y valor | Registrar viaje adicional |
| Viajes adicionales por placa | Registrar el mismo viaje a muchas placas | Las placas y sus valores | Registrar N viajes |
| Motivos de viaje | Mantener el catálogo | El motivo y dónde se usa | Nuevo motivo |
| Muro de la cuenta | Ver qué entra a la cuenta | Placa y estado en la cuenta | Agregar a la cuenta (no cambia) |
| Mes del proveedor | Saber cuánto se cobró a clientes por los viajes de un proveedor | El total «Cobrado a clientes» | Ninguna: es de consulta |

## 1. Palabras

| En pantalla | No se usa |
|---|---|
| Motivo | causal, causa |
| Quién hizo el viaje · Lo hizo | gestor (en FLITO «gestor» es el de SOAT, `docs/dominio.md`) |
| Proveedor de logística | operador, transportador |
| Un tercero: la transportadora que hizo **un viaje extra** | tercero para el envío ya cobrado por paquetería o correo |
| Valor que se le cobra al cliente · Cobrado a clientes | valor del viaje, total del proveedor, por pagar |
| Sin registrar | nulo, desconocido, «—» |

Dinero en pesos enteros con `pesos()`. Las fechas, en hora de Bogotá.

## 2. Registrar viaje adicional (PR 1; en PR 2 también desde el muro)

`FlitModal wide` · antetítulo «Placa ZZA 101 · Traspaso F-20101» · título «Registrar viaje adicional».

```
[! Este trámite ya tiene un envío cobrado ............ solo si envioExterno ]
Motivo (obligatorio)            [ Segunda entrega            v ]
¿Cuál fue el motivo? ..........  solo si exigeDetalle
Quién hizo el viaje             Valor que se le cobra al cliente
(o) Un proveedor de logística   (o) La tarifa de la compañía: $ 45.000
    Proveedor [ sugerido v ]    ( ) Otro valor
( ) Un tercero                      Valor en pesos [$        ]
    Transportadora [        ]    Se suma a lo que se cobra por la logística.
                                     [ Cancelar ] [ Registrar viaje ]
```

- Solo se ve el campo de la opción elegida. Al cambiar de opción y volver, lo escrito sigue ahí; se envía solo lo elegido.
- **Aviso de envío cobrado** (`InlineAlert warn`, no impide): título «Este trámite ya tiene un envío cobrado»; texto
  «{transportadora}, por {paquetería | correo}: {valor}. Registre este viaje solo si fue otro, aparte de ese envío.» Sin
  transportadora: «Por {paquetería | correo}: {valor}. …».
- **Motivo:** «Elija un motivo…» y los activos que sirven para viajes adicionales, en el orden del catálogo. Con «Otro»:
  «¿Cuál fue el motivo? (obligatorio)», 300 caracteres, ayuda «No escriba datos personales.» y contador.
- **Proveedor:** preseleccionado el sugerido. Ayuda: «Es el de la compañía. Puede elegir otro.»; si se cambió, «El de la compañía
  es {nombre}.»; sin sugerido, «Elija un proveedor…» y «La compañía no tiene proveedor de logística.»
- **Tercero:** detalle «La transportadora que hizo este viaje extra.»; campo «Transportadora (obligatorio)», 120 caracteres.
- **Valor:** con tarifa, entra elegida. Ayuda del grupo: «Se suma a lo que se cobra por la logística.»
  Tarifa en $0: opción deshabilitada, «Está en $ 0 y no se puede copiar. Escriba el valor.»
  Sin tarifa: deshabilitada, «La compañía no tiene tarifa de logística. Escriba el valor.» En los dos casos entra «Otro valor».
- **Validación al pulsar** (el botón no se deshabilita por campos pendientes): cada campo dice qué falta y el foco va al primero
  (`useFocoAlPrimerInvalido`). «Elija el motivo.» · «Escriba el motivo.» · «Elija el proveedor.» · «Escriba el nombre de la
  transportadora.» · «Escriba un valor mayor que $ 0.»
- **Enviando:** «Registrando…», sin poder cerrar ni repetir. «Registrar viaje» de nuevo tras un fallo de red usa la **misma** clave;
  cualquier cambio en el formulario la renueva.
- **Al terminar:** se cierra y la lista o la fila se relee. Desde el muro, toast «Viaje adicional registrado: ZZA 101, $ 45.000.»

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto con la forma del formulario; nombre «Cargando los datos del viaje…» |
| Error al cargar | «No pudimos cargar los datos del viaje. Revise la conexión e intente de nuevo.» + Reintentar |
| Sin motivos activos | El selector queda deshabilitado: «No hay motivos para viajes adicionales. Active uno en «Configuración › Motivos de viaje».» |
| Sin proveedores activos | Selector deshabilitado: «No hay proveedores de logística activos.» «Un tercero» sigue disponible |

## 3. Lista de viajes del trámite (PR 1)

Encabezado «Viajes adicionales» con «3 viajes · $ 137.000» a la derecha. Línea: «Se le cobran al cliente aparte del viaje 1, que va en
la logística del trámite.» Por fila:

1. «Viaje 4 · Segunda entrega» y, a la derecha, el valor. Con «Otro», el texto escrito debajo.
2. «Lo hizo: Transportes Demo Norte» · «Lo hizo: Paquetería Demo (tercero)» · «Lo hizo: Sin registrar» (los de antes de B3).
3. En pequeño: «Tarifa de la compañía» | «Valor escrito · la tarifa era $ 45.000» | «Valor escrito · sin tarifa», y quién y cuándo lo registró.

- **Quitar** se confirma en la misma fila: «Se quita el viaje 4, de $ 45.000, y deja de cobrarse. Un viaje no se edita: para
  corregirlo, quítelo y regístrelo de nuevo.» [Cancelar] [Quitar viaje].
- **Bloqueada:** sin «Quitar» ni «Registrar». Donde iba «Quitar», candado y «Liquidado» o «Facturado». Encima, aviso (`info`):
  - «El trámite está liquidado» — «No se pueden registrar ni quitar viajes. Para cambiarlos, reverse la liquidación en «Reporte de costos».»
  - «El trámite está facturado» — «No se pueden registrar ni quitar viajes, y la liquidación ya no se puede reversar.»
- **FLITO no gestiona la logística:** «FLITO no gestiona la logística de este trámite, así que no se le registran viajes.»
- **Cargando:** el esqueleto de hoy. **Error:** «No pudimos cargar los viajes del trámite. Revise la conexión e intente de nuevo.» + Reintentar.
- **Vacío:** «Este trámite no tiene viajes adicionales. Si hubo otro viaje, regístrelo aquí.» Sin permiso de registrar, solo la primera frase.
- El panel del Reporte de costos (`PanelViajesLogistica`) muestra lo mismo por viaje: motivo, «Lo hizo: …» y valor.
- **Usuario de una compañía:** no ve la línea «Lo hizo» (le llega vacía y «Sin registrar» sería falso) ni «Registrar viaje adicional».

## 4. Registro por placa (PR 1)

La pantalla de hoy, con motivo y quién lo hizo **comunes a la tanda**. En `lg`, dos columnas: motivo y «Mismo valor para varias» | «Quién
hizo los viajes». Debajo, la lista.

- (o) **El proveedor de cada compañía** — «Si la compañía de una placa no tiene proveedor, esa placa no se registra.» (por defecto)
- ( ) **Un mismo proveedor para todas** — selector «Proveedor (obligatorio)», sin preselección.
- ( ) **Un tercero para todas** — «La transportadora que hizo estos viajes extra.» y el campo «Transportadora (obligatorio)».

Valor por placa: «Escriba un valor mayor que $ 0.» · «Use solo números, sin decimales.» Cualquier cambio renueva la clave del envío.

**Resultado**, en este orden: resumen («Se registraron **3 viajes** por **$ 150.000**. No se registraron **3 placas**.») → aviso de envíos
ya cobrados → «No se registraron» (placa y por qué) → «Registrados» (placa, trámite, viaje, **quién lo hizo** y valor; abierto, porque ahí
se confirma el proveedor que tomó cada placa).

- Aviso (`warn`): «{n} placas ya tenían un envío cobrado por paquetería o correo» — «{placas}. Los viajes quedaron registrados. Si
  alguno era ese mismo envío, quítelo en el detalle del trámite.»
- Primaria «Corregir {n} placas», solo con rechazos que se arreglan aquí: placa, valor y sin proveedor. Vuelve a la lista con esas
  placas, su valor, el motivo y quién lo hizo. Si no hay, «Empezar otra tanda» pasa a ser el botón principal.

| Rechazo | Texto por placa |
|---|---|
| `NO_ENCONTRADO` | No encontramos un trámite entregado o aprobado con esta placa. Revise que esté bien escrita. |
| `VARIOS_TRAMITES_APROBADOS` | La placa tiene varios trámites (F-20160 y F-20171). Registre el viaje desde el detalle del que corresponda. |
| `SIN_PROVEEDOR` | La compañía no tiene proveedor de logística. Registre esta placa eligiendo quién hizo el viaje. |
| `VALOR_INVALIDO` | Escriba un valor mayor que $ 0, sin decimales. |
| `PLACA_INVALIDA` | La placa no tiene un formato válido. Corríjala. |
| `PLACA_REPETIDA` | La placa estaba repetida; se tomó una sola vez. |
| `TRAMITE_LIQUIDADO` | El trámite está liquidado. Para registrar el viaje, reverse la liquidación en «Reporte de costos». |
| `LOGISTICA_AUTOGESTIONADA` | FLITO no gestiona la logística de este trámite. |
| `TRAMITE_NO_VIGENTE` | El trámite cambió en FLIT y ya no admite viajes. |
| Otro | No pudimos registrar este viaje. Intente de nuevo. |

## 5. Motivos de viaje (PR 1)

Entrada de «Configuración»: **Motivos de viaje** — «Por qué un documento pasa por FLIT y por qué se cobra otro viaje.» Línea de la página:
«Por qué un documento pasa por FLIT y por qué se cobra un viaje adicional. Se ofrecen en el orden de esta lista.»

- Columnas: Motivo · **Se usa** («Al pasar por FLIT» · «En viajes adicionales» · «En los dos») · Estado · Acciones.
- «Otro» lleva la línea «En viajes adicionales pide escribir cuál fue.» No se cambia desde la pantalla (R27).
- Del sistema: chip «Del sistema» y «Protegido» en lugar de las acciones, como hoy.
- Diálogo «Nuevo motivo» / «Editar motivo»: Nombre y «Dónde se usa», dos casillas:
  - **Al pasar por FLIT** — «Lo elige el mensajero, o quien registra un viaje hacia FLIT.»
  - **En viajes adicionales** — «Dice por qué se le cobra otro viaje al cliente.»
  - Ninguna: «Marque al menos un lugar.» Un motivo nuevo entra sin casillas marcadas.
- Desactivar: «Si desactiva «X», no se podrá elegir {al pasar por FLIT | en viajes adicionales | en ninguno de los dos}. Lo ya registrado lo
  conserva.» Al editar y quitar un uso no se pregunta nada: se guarda.
- Cargando, error, vacío y filtro sin resultados: los de hoy, cambiando «motivos de llegada» por «motivos de viaje».

## 6. Muro de la cuenta (PR 2)

- Columna nueva **Viajes adicionales** (con `logistica.viajes.ver`): «3 viajes · $ 137.000», «Último: Segunda entrega, $ 45.000» y quién lo
  hizo. Con un solo viaje, el motivo sin «Último». Sin viajes, «Ninguno». Si FLITO no gestiona el trámite, «—» («No aplica» para el lector).
- Liquidado o facturado: candado y «Trámite liquidado» / «Trámite facturado» en esa celda. Nada más en la fila lo dice.
- «Logística» deja de ser columna: pasa a segunda línea de «Compañía» («Logística prendida» / «Logística apagada»).
- ⋮ en todas las filas (con `logistica.viajes.registrar` **y** `logistica.viajes.ver`): «Registrar viaje adicional…». Cuando no se
  puede, la opción se ve deshabilitada y se puede enfocar, con su porqué debajo (`MenuFila`, `deshabilitada` + `motivo`):

| `viajeBloqueado` | Por qué |
|---|---|
| `no_entra` | El trámite no entra a la cuenta. |
| `liquidado` | El trámite está liquidado. Reverse la liquidación en «Reporte de costos». |
| `facturado` | El trámite está facturado. |

- «Quitar de la cuenta…» sigue igual. Con viajes: «No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el
  detalle del trámite.», y solo queda «Cerrar» (como `EN_RECOGIDA`).

## 7. «Cuenta»: el muro y el mes (PR 2)

Dos vistas con el segmentado del kit, como «Entregas»: **Muro de la cuenta** (`/flito/logistica/cuenta`) y **Mes del proveedor**
(`/flito/logistica/cuenta/mes`). La URL no lleva mes, proveedor ni placa. La etapa pasa a `end: false`.

- Cabecera de la etapa, encima del segmentado y sin repetir el nombre de la vista: «Cuenta» — «Qué trámites entran a la
  cuenta y cuánto se cobró por los viajes adicionales.» Quien solo ve el muro conserva la de hoy.
- Con una sola vista permitida no hay segmentado; con una sola etapa, no hay tira de etapas.
- **Quien solo ve el mes (Financiera):** ni tira ni segmentado ni «Configuración»; `/cuenta` lleva al mes. Subtítulo de la
  página: «Lo cobrado a clientes por viajes adicionales de logística.» (el de hoy habla de licencias que no ve). Cabecera de la
  etapa: «Mes del proveedor» — «Elija el mes y el proveedor. Es solo de consulta.»
- Un 403 del mes quita solo el mes; el muro sigue.

**Mes del proveedor**, de arriba abajo:

1. **Filtros:** Mes (los últimos 12, de más reciente a más antiguo; entra el actual) y Proveedor (entra el primero de la lista;
   «{nombre} (inactivo)» si ya no está activo). El mes vale para los dos grupos; el proveedor, solo para el primero. Al cambiar de mes se
   conserva el proveedor elegido, aunque no tenga viajes. Al lado (debajo en móvil): «Cada viaje cuenta en el mes en que se registró.»
2. **«{Proveedor} · diciembre de 2026»**. Línea: «Es lo que se les cobra a las compañías, no lo que se le paga al proveedor. Incluye viajes de
   trámites sin liquidar.» A la derecha, «Cobrado a clientes», la cifra grande y «5 viajes registrados».
   Tabla: Placa · Trámite · Compañía · Motivo (y el texto de «Otro») · Registrado · Cobrado al cliente. De más reciente a más antiguo; 50 por página.
3. **«Hechos por terceros · diciembre de 2026»**. Línea: «Viajes de transportadoras que no son proveedores de FLITO. No se suman a ningún
   proveedor.» Su propio «Cobrado a clientes», en cifra menor, y la misma tabla con «Transportadora».
4. **Pie:** «Cifras del 15 dic 2026, 10:32 a. m. Cambian si se registra o se quita un viaje. Los viajes sin registrar quién los hizo no salen aquí.»

- **«No se cobra»:** chip en la columna del valor, **sin la cifra**, y por qué: «El cliente gestiona la logística» · «El trámite se anuló».
- El total es el del servidor (todo el mes), nunca la suma de la página. No hay un total que sume proveedor y terceros.

| Estado | Qué se ve |
|---|---|
| Cargando | Esqueleto de los dos grupos; los filtros siguen a la vista |
| Error | «No pudimos cargar el mes. Revise la conexión e intente de nuevo.» + Reintentar. Si falla solo uno de los dos grupos, el error va en ese grupo; si al entrar no llega la lista de proveedores, ocupa toda la vista |
| Proveedor sin viajes | Total $ 0 y «{Proveedor} no tiene viajes adicionales registrados en {mes}.» «Elija otro mes u otro proveedor.» |
| Sin terceros | Total $ 0 y «Ningún tercero hizo viajes adicionales en {mes}.» |
| Sin proveedores | «No hay proveedores de logística.» en el primer grupo; el de terceros se ve igual |

## 8. Errores del ADR: lo que lee la persona

La pantalla escribe por `codigo`, nunca el `error` del servidor. Los del registro por placa están en §4.

| Código | Dónde sale | Texto | Qué más pasa |
|---|---|---|---|
| `DATOS_INVALIDOS` | Modal | No pudimos registrar el viaje. Revise los datos e intente de nuevo. | — |
| `VALOR_REQUERIDO` | Campo del valor | Escriba un valor mayor que $ 0. | — |
| `TARIFA_LOGISTICA_NO_CONFIGURADA` | Valor | La compañía no tiene tarifa de logística. Escriba el valor. | Pasa a «Otro valor» |
| `TARIFA_EN_CERO` | Valor | La tarifa de la compañía está en $ 0 y no se puede copiar. Escriba el valor. | Pasa a «Otro valor» |
| `CAUSAL_NO_DISPONIBLE` | Motivo | Ese motivo ya no está disponible. Elija otro. | Relee los motivos |
| `CAUSAL_REQUERIDA` | Texto de «Otro» | Escriba el motivo. | — |
| `PROVEEDOR_NO_DISPONIBLE` | Proveedor | Ese proveedor ya no está activo. Elija otro. | Relee los proveedores |
| `TRANSPORTADORA_REQUERIDA` | Transportadora | Escriba el nombre de la transportadora. | — |
| `TRAMITE_LIQUIDADO` | Modal o lista | El trámite ya está liquidado: no se pueden registrar ni quitar viajes. | Solo «Cerrar»; la lista queda bloqueada |
| `LOGISTICA_AUTOGESTIONADA` | Modal o lista | FLITO no gestiona la logística de este trámite, así que no se le registran viajes. | Solo «Cerrar»; se relee |
| Trámite no vigente | Modal | El trámite cambió en FLIT y ya no admite viajes. | Solo «Cerrar»; se relee |
| `VIAJE_NO_ENCONTRADO` | Lista | Ese viaje ya no estaba en el trámite. Actualizamos la lista. | Se relee |
| `CON_VIAJES_ADICIONALES` | Quitar de la cuenta (muro y Trámites) | No se puede quitar: el trámite tiene viajes adicionales. Quítelos primero en el detalle del trámite. | Solo «Cerrar» |
| `MOTIVO_SIN_USO` | «Dónde se usa» | Marque al menos un lugar. | — |
| `MOTIVO_LLEGADA_DEL_SISTEMA` | Toast | Ese motivo es del sistema: no se puede cambiar. | Se relee |
| `LIBRETA_SOLO_LECTURA` (la lee el proveedor) | Libreta y «Guardar para la próxima» | La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas. | Con `soloLectura`, los botones no salen |
| 403 al registrar o quitar | Modal o lista | No tiene permiso para registrar viajes. / …para quitar viajes. | — |
| 429 | Donde ocurra | Hizo muchos cambios seguidos. Espere un minuto e intente de nuevo. | — |
| Red o servidor | Modal | No pudimos registrar el viaje. Revise la conexión e intente de nuevo: no quedará repetido. | Conserva lo escrito |
| Red o servidor | Quitar | No pudimos quitar el viaje. Revise la conexión e intente de nuevo. | — |
| Red, registro por placa | Aviso en la lista | No pudimos confirmar el registro. Sus placas siguen en la lista; intente de nuevo: lo ya registrado no se repite. | Misma clave |

## 9. Responsive y accesibilidad

- **375:** el modal pasa a una columna (motivo, quién, valor) y los botones ocupan el ancho, con «Registrar viaje» arriba. Muro, mes, motivos y
  resultado pasan a tarjetas con `DataTable`: la placa (o el motivo) es el título y cada dato lleva su rótulo. Los filtros del mes se apilan y
  el total baja bajo el título, alineado a la izquierda. Nada se desborda a lo ancho.
  Dentro de una tarjeta, la segunda línea de un dato va a la derecha, como la primera (`DosLineas` hoy la deja a la izquierda).
- **1366:** el muro cabe sin desplazarse a lo ancho; el modal muestra los botones sin desplazarse, aun con el aviso de envío cobrado y «Otro».
- **Foco:** al abrir el modal, en «Motivo»; al cerrar, en lo que lo abrió (el ⋮ de la fila o «Registrar viaje adicional»). Al quitar un viaje,
  en «Registrar viaje adicional». Al cambiar de mes o de proveedor, se queda en el filtro.
- **Lector:** «Quién hizo el viaje», «Valor que se le cobra al cliente» y «Dónde se usa» son `fieldset` con `legend`. Cada error va
  enlazado con `aria-describedby`. El mes anuncia «{Proveedor}, {mes}: {total} cobrado a clientes» en un `role="status"`.
- **Claro y oscuro:** solo tokens del kit. Todo estado lleva palabra; el color y el candado acompañan. Sin colores ni componentes nuevos.

## 10. Por decidir o corregir antes de programar

| # | Qué | Recomendación |
|---|---|---|
| 1 | **Un viaje de un trámite Entregado no se puede quitar desde ninguna pantalla.** El muro y el registro por placa aceptan Entregado (R15, R39), pero el detalle solo se abre desde «Historial › Todos los trámites aprobados», que lista solo Aprobado (`aprobadoSql`). El texto de R22 y el aviso de envíos ya cobrados (§4) mandan a un sitio al que no se llega | Sumar «Ver viajes adicionales» al ⋮ del muro, que abre ese mismo detalle. No está en la maqueta |
| 2 | `noSeCobra` tiene dos valores y R33 tiene tres casos: falta «trámite liquidado sin este viaje» | Sumar `fuera_de_liquidacion`: «El trámite se liquidó sin este viaje». Mientras tanto, «No se cobra» sin motivo |
| 3 | El detalle solo recibe `liquidado: boolean`: no distingue **facturado** | Sumar a `ViajesLogisticaDeTramite` el bloqueo que ya tendrá el muro (`'liquidado' \| 'facturado' \| null`). Sin él: «…reverse la liquidación en «Reporte de costos». Si ya está «Facturado», no se puede reversar.» |
| 4 | `cantidad` del mes no dice si cuenta las líneas que no se cobran | Que cuente todas: la paginación lo necesita y la pantalla dice «viajes registrados» |

Fuera de esta especificación: la dirección del viaje manual al cliente (R40) no cambia ninguna pantalla.
