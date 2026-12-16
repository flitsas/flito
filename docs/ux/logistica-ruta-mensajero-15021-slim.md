# La ruta del mensajero · Épica #15021, bloque 2 (UX slim)

| | |
|---|---|
| **Modo** | **slim.** Extiende «Mi ruta» (`/flito/ruta`, PageSlug `flito_logistica_ruta`) y tres piezas que ya existen en Operaciones. No hay entrada nueva en el menú ni PageSlug nuevo. La parada, agregar y cerrar son subpantallas de Mi ruta, con el patrón de la 14111: lista → paso → listo |
| **Épica / bloque** | #15021 Logística administrada · bloque 2 «La ruta del mensajero». El código arranca cuando se mergee el bloque 1 y David dé el «ok» a esta maqueta |
| **Fuentes** | Diseño técnico cerrado `docs/diseno/epica-15021-logistica-recogida-del-dia.md` (contrato §7.2, archivos §9.2) · bloque 1 `docs/ux/logistica-recogida-dia-15021-slim.md` · Mi ruta de hoy `docs/ux/logistica-confirmar-recogida-14111-full.md`, `apps/web/src/pages/FlitoRuta.tsx` y `components/flito/ruta/` · oficio `docs/ux/_principios-flito.md` |
| **Maqueta** | `docs/ux/maquetas/epica-15021-ruta-mensajero/`, descartable y hecha con el kit real `components/flit/`. Capturas en `capturas/` (§15) |
| **Estado** | **Propuesta.** Falta el «ok» de David y su respuesta a la ronda única: 3 decisiones de UX (§11) y 11 preguntas (§12) |
| **Fuera de alcance** | El orden de las paradas por recorrido (bloque 4). El aviso [OT-ABIERTA] en la campana (bloque 5). El flujo de entrega («Entregar», «Devolver el viaje», «Mis recogidas»), que no cambia salvo el copy si se aprueba P9 |

Reglas del mensajero que manda el pedido y que la maqueta cumple en todas las pantallas: botones de **48 px** o más, texto de **16 px** o más, **una acción primaria por pantalla**, **trato de usted**, «**licencia**» y nunca «LT», y **sin confirmación del líder**: la parada aparece en la ruta en cuanto Operaciones la manda.

---

## 1. Qué vino a hacer cada quien

| Quién | Qué vino a hacer | Qué tiene que ver primero | Primaria |
|---|---|---|---|
| **Mensajero** (`mensajero`, celular, en la calle y con una mano) | Recoger en cada organismo lo que Operaciones le mandó, marcar qué recogió y qué no estaba, agregar lo que le entreguen de más, cerrar con la firma de quien entrega y saber a dónde lleva cada cosa | Sus paradas por recoger, en qué va cada una y, después, sus entregas | Una por pantalla: la tarjeta de la parada → «Continuar al cierre» → «Cerrar la parada» → «Volver a Mi ruta» |
| **Operaciones** (`admin`, escritorio) | Enterarse de lo que el mensajero encontró distinto a su lista y resolverlo, ver en qué va cada OT, decidir por compañía a dónde va lo recogido y tener protegido el motivo del sistema | Las novedades abiertas y el avance de lo enviado hoy | «Resolver…» en cada novedad que lo pide; lo demás es del bloque 1 |

## 2. Dónde vive

| Superficie | Archivo (§9.2 del diseño) | Qué cambia |
|---|---|---|
| Mi ruta · lista | `pages/FlitoRuta.tsx` + `ruta/ListaParadas` | Sección nueva «Para recoger · N» antes de «Entregas · N». Encima, el aviso de señal y los cambios que no se guardaron. «Recoger licencias» pasa al final como «Recoger sin parada» (P1) |
| Parada | `ruta/ParadaOt` + `ruta/ItemParada` | Subpantalla nueva |
| Agregar a esta parada | `ruta/ExtraParada`, que reutiliza el campo de placa y la tarjeta del vehículo de `IngresoManual` y el `Escaner` | Subpantalla nueva |
| Cerrar la parada | `ruta/CierreOt` + `ruta/LotesPorDestino` + `PasoFirma` (sin cédula) | Subpantalla nueva |
| Sin señal | `lib/offlineQueue.ts` | Marcar, agregar y cerrar entran en la cola. Un 409 ya no se descarta |
| Operaciones · Logística › Hoy | `logistica/hoy/NovedadesRecogida.tsx` (nuevo) + tarjetas del bloque 1 | Sección «Novedades de la ruta» y avance por OT (P11) |
| Clientes y proveedores › Editar compañía | `clientes/ServiciosCliente.tsx` | «Destino al cerrar la OT» |
| Logística › Motivos de llegada | `logistica/TabMotivosLlegada.tsx` | Motivo del sistema protegido |
| Ayuda | `content/ayuda/flito_logistica_ruta.md` | Delta de la ficha (`flit-ayuda-flito`) |

**Navegación.** Las subpantallas son rutas hijas de Mi ruta, con el id opaco de la OT: `/flito/ruta/parada/:otId`, `…/agregar` y `…/cerrar`. Así el botón o gesto «atrás» del celular vuelve un paso y no saca de la app. **La placa nunca va en la URL** (regla 14 de `AGENTS.md`): cuando «Agregar ZZC 305» llega desde la búsqueda, la placa viaja en el `state` del router y no en la query. Al cerrar, la confirmación **reemplaza** a la pantalla de cierre en el historial (`replace`), y desde ella tanto «atrás» como «Volver a Mi ruta» llevan a Mi ruta. Una parada cerrada ya no se abre: su URL lleva a Mi ruta.

## 3. Reglas de negocio que la pantalla respeta

| Regla (diseño técnico) | Cómo se ve |
|---|---|
| Una OT es organismo × proveedor. En la app del mensajero cada OT es una **parada**, y dos OT del mismo organismo (recogidas distintas) son dos paradas | Una tarjeta por OT: «Tránsito de Loma Verde · Recogida 1» y «Tránsito de Loma Verde · Recogida 3» van por separado |
| La OT se ve en la ruta en cuanto Operaciones la manda, **sin confirmación del líder**. El mensajero ve las suyas en `enviada` o `iniciada` (`otVisibleEnRuta`). Quien opera ajenas (`operaAjenas`) las ve todas | La tarjeta aparece como «Por empezar». No hay paso de aceptar |
| La primera escritura del mensajero (marcar, agregar o cerrar) **inicia** la OT. Desde ahí Operaciones ya no cambia el mensajero, ni devuelve, ni libera (D2, 409) | En Operaciones la OT pasa a «En curso» y pierde «Liberar OT» y «Devolver a pendientes» (§5.3) |
| Lo de la lista se marca **sin escanear** (AC2): recogido o no estaba | Dos botones por documento: «La recogí» y «No estaba» |
| «No estaba» devuelve el documento a pendientes **en el acto** (AC3). Mientras la OT no se cierre se puede corregir a «La recogí» | El par de botones es un interruptor. El sentido contrario es P2 |
| Lo que no está en la lista se agrega como **extra**, escaneado o a mano (`{ escaneo } \| { placa }`). Resultados: enlazado, reubicado (estaba en otra OT), pendiente de trámite y duplicado (ya recogido antes: no entra y no bloquea) | «Agregar uno que no está en la lista» y una fila por extra con su resultado (§4.4) |
| **Lo físico manda.** Si recoge algo excluido («Lo gestiona el cliente» o «Llega por correo a FLIT»), entra: la exclusión se revierte con el motivo «Recogido por el mensajero» y queda la novedad `recogido_excluido` | El extra dice «Agregada» y explica de dónde salió. Operaciones lo ve en «Novedades de la ruta» |
| **Cerrar** pide la firma de quien entrega en el organismo (nombre y firma, **sin cédula**) si hubo recogidos (400 sin ella). Lo no marcado se cierra como «No estaba» solo si el mensajero lo confirma (`pendientesComoNoEstaba`; sin eso, 409). Una firma vale para las actas, que son una por compañía | Diálogo «¿No estaban los N que faltan?» y un bloque de firma con nombre y firma, sin cédula |
| **Lotes por destino.** Un lote por compañía, con el destino por defecto de la compañía («FLIT» si no dice otra cosa, Q2). Solo se cambia **hacia FLIT**, una vez por lote y con motivo, más una nota opcional de hasta 300 caracteres (decisión 22; 422 si no). Si el defecto ya es FLIT, el motivo lo pone FLITO: «Ruta por FLIT» | «A dónde va cada compañía»: «Va a FLIT» sin acción, o «Va directo a la compañía» con «Pasarlos por FLIT» |
| Al cerrar, cada lote queda como tramo organismo → destino, `en_ruta` | El mensajero lo encuentra en «Entregas» |
| **Cola sin señal:** marcar, agregar y cerrar van en cola con `Idempotency-Key`. Al sincronizar, los 409 (OT reasignada, cerrada o liberada; documento devuelto) **se muestran** | Aviso de señal, «Sin enviar» en lo pendiente y la sección «Cambios que no se guardaron» |
| Novedades para Operaciones: `duplicado`, `extra_sin_tramite`, `extra_reubicado` y `recogido_excluido`. Se resuelven con `asignado_tramite`, `devuelto`, `descartado` o `sin_accion` (409 si ya estaba resuelta) | «Novedades de la ruta» en «Hoy» (§5.1) |
| El motivo de llegada con `clave` (sembrado `ruta_por_flit`) no se renombra ni se desactiva (409) | Fila «Ruta por FLIT · Del sistema», sin «Editar» ni ⋮ (§5.5) |

---

## 4. Mensajero (celular, 360–390 px)

### 4.0 Flujo

```
Mi ruta ──tarjeta──▶ Parada ──«Continuar al cierre»──▶ ¿faltan? ─sí─▶ diálogo «¿No estaban…?»
   ▲                   │  ▲                               │ no                  │ «Sí, no estaban»
   │                   │  └──── resultado del extra ──┐   ▼                     ▼
   │                   └─«Agregar uno que no está…»─▶ Agregar a esta parada   Cerrar la parada
   │                                                                            │ «Cerrar la parada»
   └──────────────── «Volver a Mi ruta» ◀────────────── Parada cerrada ◀────────┘
                                                        (o «Cierre guardado en el celular», sin señal)
Caminos tristes: sin señal (cola, §4.8) · cambios que no se guardaron (409, §4.9) · error de carga y vacíos (§6) · sin permiso (§6)
```

### 4.1 Mi ruta

```
 Inicio › Mi ruta
 Mi ruta                                         (h1)
 Recoja los documentos de cada parada y
 entréguelos firmados.
 (               Mis recogidas  ›              )   contorno, 48 px

 [aviso de señal, si aplica · §4.8]
 [Cambios que no se guardaron · N, si hay · §4.9]

 Para recoger · 3                                (h2)
 ┌───────────────────────────────────────────┐
 │ Tránsito de Loma Verde                  › │   toda la tarjeta es un botón
 │ Recogida 1 · 9:10 a. m.                   │
 │ En curso · 4 de 9 marcados                │   azul
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ Tránsito de Valle Claro                 › │
 │ Recogida 1 · 9:10 a. m.                   │
 │ Por empezar · 4 documentos                │
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ Tránsito de Loma Verde                  › │   otra OT del mismo organismo:
 │ Recogida 3 · 12:35 p. m.                  │   otra parada
 │ Por empezar · 2 documentos                │
 └───────────────────────────────────────────┘

 Entregas · 2                                    (h2)
 [tarjetas de entrega de hoy, con el copy a usted (P9)]

 ▸ Recoger sin parada                             FlitAcordeon nivel 2, plegado (P1)
   Solo si le entregan licencias en un organismo donde no tiene parada.
```

- **Sin primaria en la lista:** cada tarjeta es la acción. Las tarjetas de «Entregas» conservan su «Entregar», como hoy.
- **Estados de la tarjeta** (texto de 16 px, con ícono cuando el color dice algo):

| Estado | Texto | Tono |
|---|---|---|
| Nada marcado | «Por empezar · 4 documentos» | secundario |
| Con marcas | «En curso · 4 de 9 marcados» | azul de acción |
| Todo marcado y sin cerrar | [alerta] «Falta cerrarla · 9 de 9 marcados» | naranja, con ícono `alerta` |
| Cerrada sin señal | [nube] «Cierre sin enviar» y «La cerró sin señal. Se envía sola al recuperarla.» | secundario, con ícono `nube-sin`. **No es botón**: no hay nada que hacer |

- **Orden** (S2): «Falta cerrarla», «En curso», «Por empezar» y «Cierre sin enviar». Dentro de cada grupo, por número de recogida y luego por organismo.
- Quien opera ajenas ve también el mensajero en la segunda línea: «Recogida 1 · 9:10 a. m. · Ana Prueba» (S9).

### 4.2 La parada

```
 ‹ Mi ruta                                       48 px
 Tránsito de Loma Verde                          (h2; recibe el foco)
 Recogida 1 · 9:10 a. m. · 9 documentos
 Marque cada documento cuando se lo entreguen.
 No hace falta escanearlo.

 Buscar placa                                    desde 9 documentos
 [                                           ]

 ┌───────────────────────────────────────────┐
 │ [ ZZC 302 ]                  ✓ Recogida   │   verde
 │ Licencia de tránsito · Leasing Prueba S.A.│
 │ ( ✓ La recogí )      (   No estaba    )   │   role=group · aria-pressed
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ [ ZZC 314 ]       [devolución] No estaba  │   secundario
 │ Licencia de tránsito · Renting Ejemplo …  │
 │ (   La recogí   )    ( ✓ No estaba    )   │
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ [ ZZC 325 ]                               │   sin marcar: sin estado
 │ Licencia de tránsito · Leasing Prueba S.A.│
 │ (   La recogí   )    (   No estaba    )   │
 └───────────────────────────────────────────┘
 …
 Agregados en esta parada · 1                    (h3, si hay)
 [fila del extra con su resultado · §4.4]

 ┌───────────────────────────────────────────┐
 │ +  Agregar uno que no está en la lista    │   fila de contorno, 48 px
 └───────────────────────────────────────────┘
 ╔═══════════════════════════════════════════╗   pie fijo
 ║ Faltan 5 por marcar.                      ║   «Todos marcados.» al terminar
 ║ (          Continuar al cierre          ) ║   primaria
 ╚═══════════════════════════════════════════╝
```

- **Marcar:** «La recogí» y «No estaba» son un par exclusivo (`aria-pressed`). Tocar el otro cambia la marca (el sentido «La recogí» → «No estaba» es P2). Tocar el que ya está marcado no hace nada: el contrato no tiene «desmarcar». Cada marca se manda en el acto. Sin señal, va a la cola y la tarjeta lo dice (§4.8).
- **El estado se lee arriba de la tarjeta** («✓ Recogida», «[devolución] No estaba») y no solo en el botón presionado, que al sol se distingue poco.
- **Orden fijo por placa:** la lista no salta al marcar (S3).
- **Buscar placa** (desde 9 documentos) filtra por lo escrito. Sin coincidencias aparece una tarjeta `role="status"` con «ZZC 999 no está en la lista de esta parada.» y «Agregar ZZC 999», que abre «Agregar a esta parada» con la placa ya escrita.
- **«Continuar al cierre»** siempre está habilitado. Si falta marcar algo, abre el diálogo del §4.3.
- Una parada con **un solo documento** usa la misma pantalla.

### 4.3 Diálogo «¿No estaban los N que faltan?»

```
 ┌─ FlitModal ───────────────────────────────┐
 │ ¿No estaban los 5 que faltan?        [×]  │
 │ Si sigue, quedan como «No estaba» y       │
 │ vuelven a pendientes para otra recogida:  │
 │ ZZC 325, ZZC 333, ZZC 339, ZZC 342 y      │
 │ 1 más.                                    │
 │ (            Sí, no estaban             ) │   primaria
 │ (            Volver a marcar            ) │   contorno
 └───────────────────────────────────────────┘
```

- Con uno solo: «¿No estaba ZZC 325?» y «Sí, no estaba».
- **Sin nada recogido** (S5): «¿No estaba ninguno?», «Si sigue, los 9 vuelven a pendientes. La parada se cierra sin firma.» y «Sí, no estaba ninguno».
- «Sí…» lleva al cierre con `pendientesComoNoEstaba = true`. «Volver a marcar», [×] o Escape cierran el diálogo y el foco vuelve a «Continuar al cierre».

### 4.4 Agregar a esta parada (el extra)

```
 ‹ Volver a la parada
 Agregar a esta parada                           (h2)
 Tránsito de Loma Verde · Recogida 1
 Si le entregan un documento que no está en su
 lista, agréguelo aquí: queda como recogido.

 Placa
 [ ZZC305                                    ]
 ┌───────────────────────────────────────────┐   role=status, con señal
 │ [ ZZC 305 ]                               │
 │ Chevrolet Spark · 2021                    │
 │ Leasing Prueba S.A. · Traspaso            │
 └───────────────────────────────────────────┘
 Si la licencia tiene el código, también puede
 escanearla:
 (     [cámara] Escanear la licencia        )   contorno: el escáner es opción
 ╔═══════════════════════════════════════════╗
 ║ (          Agregar a la parada          ) ║   primaria
 ╚═══════════════════════════════════════════╝
```

- **A mano primero y el escáner como opción**, como pide el pedido. La placa se escribe en mayúsculas, sin espacios ni guiones, de 5 a 7 caracteres. «Agregar a la parada» está deshabilitado mientras la placa esté incompleta, como las primarias del bloque 1.
- **Solo placa** (P6): el contrato del extra a mano es `{ placa }`. No se piden el N.º de licencia ni el de sustrato. Con señal, la tarjeta del vehículo (`consultar-vehiculo`, la de `IngresoManual`) sirve para comprobar que la placa es la correcta. Sin señal: «Sin señal: no podemos mostrar el vehículo. Revise bien la placa.».
- **Escanear** abre el `Escaner` de hoy a pantalla completa. Al leer el código, agrega directo y vuelve a la parada.
- **Al agregar** se vuelve a la parada, el foco va a la fila nueva de «Agregados en esta parada» y se anuncia el resultado («ZZC 305 agregada: queda como recogida.»).

**Resultado del extra** (fila en «Agregados en esta parada»):

| Resultado (`ExtraResultadoDto`) | Estado | Texto |
|---|---|---|
| enlazado | ✓ «Agregada» (verde) | «Queda como recogida en esta parada.» |
| enlazado, estaba excluido (lo físico manda) | ✓ «Agregada» | «Estaba marcada como «{Lo gestiona el cliente \| Llega por correo a FLIT}». Como usted la recogió, entra a esta parada y Operaciones queda avisada.» |
| reubicado | ✓ «Agregada» | «Estaba en la lista de otra parada. Como usted la tiene, pasa a esta y Operaciones queda avisada.» |
| duplicado | [alerta] «No entró» (rojo) | «Esta licencia ya se había recogido antes. No entra a esta parada y Operaciones queda avisada. Guárdela aparte y llévela a FLIT.» (P5) |
| pendiente de trámite | [alerta] «Sin trámite» (naranja) | «No encontramos un trámite aprobado para esta placa. Va con la firma, sin acta: Operaciones elige el trámite. Llévela a FLIT.» (P5) |
| sin señal (en cola) | [nube] «Por revisar» | «Sin señal: la revisamos al recuperar la señal.» |

Si el DTO no dice de dónde venía el documento (G2), las dos filas de «estaba…» caen al texto de «enlazado».

### 4.5 Cerrar la parada

```
 ‹ Volver a la parada
 Cerrar la parada                                (h2)
 Tránsito de Loma Verde · Recogida 1
 8 recogidos · 2 no estaban                       (+ «· 1 sin trámite» si hay)

 A dónde va cada compañía                        (h3)
 ┌───────────────────────────────────────────┐
 │ Leasing Prueba S.A.                  (h4) │
 │ 4 documentos                              │
 │ Va a FLIT                                 │   defecto FLIT: sin acción
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ Renting Ejemplo S.A.S.               (h4) │
 │ 4 documentos                              │
 │ Va directo a la compañía                  │
 │ (            Pasarlos por FLIT          ) │   contorno
 └───────────────────────────────────────────┘
 Los 2 que no estaban vuelven a pendientes.

 Firma de quien entrega en el organismo          (legend del fieldset)
 Nombre completo
 [                                           ]
 Firma
 ┌───────────────────────────────────────────┐
 │                                           │   FirmaCanvas
 └───────────────────────────────────────────┘
 Firme aquí                          (Limpiar)
 Una firma sirve para las 2 actas: una por
 compañía. No se pide cédula.
 ╔═══════════════════════════════════════════╗
 ║ (            Cerrar la parada           ) ║   primaria
 ╚═══════════════════════════════════════════╝
```

Lote cambiado a FLIT:

```
 │ Renting Ejemplo S.A.S.                    │
 │ 4 documentos                              │
 │ Pasa por FLIT                             │   naranja: se salió del defecto
 │ Motivo: El cliente pidió pasar por FLIT   │   (+ «. {nota}» si la escribió)
 │ (            Llevarlos directo          ) │
```

- **Una sola pantalla** para lotes y firma (D-UX-2): quien firma ve encima qué está firmando.
- **Lotes:** uno por compañía con al menos un recogido. Defecto FLIT: «Va a FLIT», sin acción (no se puede cambiar a «directo»). Defecto compañía: «Va directo a la compañía» con «Pasarlos por FLIT». «Llevarlos directo» deshace el cambio y no pide nada.
- **Con un solo lote:** «Con esta firma queda el acta de la compañía.».
- **Sin recogidos** (todo «No estaba» o solo duplicados): «No recogió nada en esta parada. Los 9 vuelven a pendientes y la parada se cierra sin firma.». No hay lotes ni firma, y la primaria sigue siendo «Cerrar la parada».
- **Firma:** «Nombre completo» exige 3 caracteres o más y **no acepta dígitos**, para que nadie escriba ahí una cédula. Sin cédula (contrato). «Limpiar» y la leyenda de `FirmaCanvas` se agrandan en Mi ruta a 48 px y 16 px (§8).
- **Validación al pulsar «Cerrar la parada»:** los errores aparecen bajo cada campo y el foco va al primero. «Escriba el nombre completo de quien entrega.» · «Falta la firma de quien entrega.».
- **Mientras envía:** «Cerrando…», deshabilitado y con `aria-busy`. Los botones de los lotes también quedan deshabilitados.
- **Respuestas del servidor:** §7, «Errores al cerrar».

### 4.6 Diálogo «Pasar por FLIT»

```
 ┌─ FlitModal ───────────────────────────────┐
 │   Renting Ejemplo S.A.S. · 4 documentos   │   antetítulo
 │ Pasar por FLIT                       [×]  │
 │ Esta compañía recibe sus documentos       │
 │ directo. Si los lleva a FLIT, diga por    │
 │ qué.                                      │
 │ Motivo *                                  │
 │ [ Elija un motivo                    ▾ ]  │   FlitSelect: activos, sin los del sistema (P7)
 │ Nota (opcional)                           │
 │ [                                      ]  │   textarea, 300 máx.
 │ (             Pasar por FLIT            ) │   primaria
 │ (                Cancelar               ) │   contorno
 └───────────────────────────────────────────┘
```

- Sin motivo, al pulsar: «Elija un motivo.» bajo el select y foco en él. Sin `autoFocus` (corrección del bloque 1 sobre la trampa de foco).
- Se pide **una vez por lote** (decisión 22). Para cambiar el motivo se usa «Llevarlos directo» y se vuelve a pasar.
- Al guardar, el diálogo se cierra, el lote queda «Pasa por FLIT» y el foco vuelve a su «Llevarlos directo».

### 4.7 Parada cerrada

```
 ┌───────────────────────────────────────────┐
 │ ✓ Parada cerrada                     (h2) │   verde
 │ Tránsito de Loma Verde · Recogida 1       │
 │ 8 recogidos:                              │
 │  • 4 de Leasing Prueba S.A. van a FLIT.   │
 │  • 4 de Renting Ejemplo S.A.S. van        │
 │    directo a la compañía.                 │   («pasan por FLIT» si se cambió)
 │ 2 no estaban: vuelven a pendientes.       │
 │ Ya están en «Entregas» para que los       │
 │ lleve.                                    │
 │ (           Volver a Mi ruta            ) │   primaria
 └───────────────────────────────────────────┘
```

Sin señal, la misma tarjeta con [nube] «Cierre guardado en el celular» y el texto «Se envía solo al recuperar la señal. Mientras tanto la parada sigue en su ruta como «Cierre sin enviar» y sus entregas aparecen cuando se envíe. Puede seguir con la siguiente.».

Esta pantalla es el aviso persistente del cierre, así que no lleva toast (S6).

### 4.8 Sin señal

```
 ┌───────────────────────────────────────────┐
 │ [nube] Sin señal · 3 cambios por enviar.  │   role=status, bajo la cabecera
 │   Se envían solos al recuperar la señal.  │
 └───────────────────────────────────────────┘
 Con señal y cola pendiente:  «3 cambios por enviar.»  ( Enviar ahora ) → «Enviando…»
```

- Cada documento marcado sin señal dice [nube] «Sin enviar: se envía al recuperar la señal.».
- El extra sin señal queda «Por revisar» (§4.4).
- El cierre sin señal lleva a «Cierre guardado en el celular» y la tarjeta de la parada queda «Cierre sin enviar».
- La cola se envía sola con el evento `online` y al volver a la app. «Enviar ahora» la fuerza.
- **Abrir Mi ruta sin señal después de recargar** hoy no funciona: el *service worker* no guarda `/api/`. Guardar la última ruta en el celular es P8.

### 4.9 Cambios que no se guardaron (409 al sincronizar)

```
 Cambios que no se guardaron · 2                 (h2, arriba de «Para recoger»)
 Operaciones cambió algo de su ruta antes de que llegaran. Revise cada uno.
 ┌───────────────────────────────────────────┐   borde rojo
 │ [alerta] No se guardó                     │
 │ Tránsito de Santa Brisa ya no está en su  │   (h3)
 │ ruta                                      │
 │ Operaciones le pasó la recogida 1 de ese  │
 │ organismo a otro mensajero antes de que   │
 │ llegaran sus marcas. No se guardaron: 3   │
 │ recogidas (ZZD 402, ZZD 407 y ZZD 411) y  │
 │ 1 que no estaba (ZZD 415).                │
 │ Si tiene esas licencias en la mano, llame │   negrita
 │ a Operaciones antes de entregarlas.       │
 │ (  Reintentar  )   (   Entendido   )      │
 │ «Reintentar» sirve si Operaciones se la   │
 │ devuelve.                                 │
 └───────────────────────────────────────────┘
 ┌───────────────────────────────────────────┐
 │ [alerta] No se guardó                     │
 │ ZZA 104 salió de su lista            (h3) │
 │ Operaciones la devolvió a pendientes      │
 │ antes de que llegara su «La recogí» en    │
 │ Tránsito de Valle Claro.                  │
 │ Si la tiene en la mano, agréguela a la    │
 │ parada: queda como recogida.              │
 │ ( Agregarla a la parada ) ( No la tengo ) │
 └───────────────────────────────────────────┘
```

| Conflicto (409 / 422) | Título | Texto | Botones |
|---|---|---|---|
| `OtReasignada` | «{organismo} ya no está en su ruta» | Ver la tarjeta de arriba | «Reintentar» (vuelve a mandar lo de esa OT) · «Entendido» (lo descarta) |
| `OtLiberada` | «{organismo} ya no está en su ruta» | «Operaciones liberó la recogida {N} de ese organismo antes de que llegaran sus marcas. No se guardaron: … Si tiene esas licencias en la mano, llame a Operaciones antes de entregarlas.» | «Entendido» |
| `ItemDevuelto` | «{ZZA 104} salió de su lista» | Ver la tarjeta de arriba | «Agregarla a la parada» (la manda como extra con su placa; si la parada ya está cerrada, no se ofrece) · «No la tengo» (la descarta) |
| `OtCerrada` | «La parada de {organismo} ya estaba cerrada» | «Esta marca llegó después del cierre y no se guardó.» | «Entendido» |
| 422 de un cierre en cola | «No se pudo cerrar {organismo}» | «La compañía cambió a dónde recibe sus documentos. Abra la parada y ciérrela de nuevo.» (G4 lo evita) | «Abrir la parada» |
| Otro 4xx | «No se guardó un cambio en {organismo}» | «Ábrala y revise.» | «Abrir la parada» · «Entendido» |

- La sección **persiste** hasta que se atiende cada tarjeta. No es un toast ni un diálogo (D-UX-3). Con cero tarjetas no se pinta.
- Al atender una tarjeta, el foco pasa a la siguiente. Con la última, va al `h2` «Para recoger».

---

## 5. Operaciones (escritorio, 1366 px)

### 5.1 «Novedades de la ruta» en «Hoy»

Orden de «Hoy» (bloque 1, §4.3) con la sección nueva:

1. cabecera «Recogidas del lunes 14 de diciembre»;
2. avisos persistentes;
3. **«Novedades de la ruta · N»** (nueva; solo si hay abiertas);
4. «Recogidas de días anteriores sin cerrar · N» (si hay);
5. «Recogidas enviadas hoy · N»;
6. «Pendientes» y lo demás, sin cambios.

Va antes de lo viejo porque cada novedad se resuelve ahí mismo, documento por documento.

```
 Novedades de la ruta · 4                                                                 (h2)
 Lo que el mensajero encontró distinto a su lista. Cada una dice qué pasó y, si le toca algo, qué.
 ┌──────────────────┬─────────────────────────┬────────────────────┬───────────────────────────────────┬────────────────────┐
 │ NOVEDAD          │ DOCUMENTO               │ DÓNDE              │ QUÉ PASÓ                          │                    │
 ├──────────────────┼─────────────────────────┼────────────────────┼───────────────────────────────────┼────────────────────┤
 │ (Duplicado)      │ [ZZC 290]               │ Tránsito de Loma   │ Ya se había recogido el 11 dic.   │ ( Resolver… )      │
 │                  │ Renting Ejemplo S.A.S.  │ Verde              │ (recogida 2, Bruno Ejemplo). No   │                    │
 │                  │ Licencia de tránsito ·  │ Ana Prueba ·       │ entró a la OT: revise si es un    │                    │
 │                  │ Traspaso 48186          │ 10:41 a. m.        │ papel repetido.                   │                    │
 │ (Estaba excluido)│ [ZZC 340] …             │ …                  │ Estaba en «Lo gestiona el         │ ( Entendido )      │
 │                  │                         │                    │ cliente» (Operador Demo, 11 dic.).│                    │
 │                  │                         │                    │ Como el mensajero la recogió,     │                    │
 │                  │                         │                    │ salió de ahí y va en su OT.       │                    │
 │ (Sin trámite)    │ [ZZK 901]               │ …                  │ No tiene un trámite aprobado.     │ ( Ir a LT          │
 │                  │ Sin trámite aprobado    │                    │ Quedó en «LT pendientes» para     │   pendientes )     │
 │                  │                         │                    │ asignarle uno o devolverla.       │                    │
 │ (Cambió de OT)   │ [ZZC 305] …             │ …                  │ Estaba en la OT de Bruno Ejemplo  │ ( Entendido )      │
 │                  │                         │                    │ (recogida 2). Ana Prueba la       │                    │
 │                  │                         │                    │ recogió primero y pasó a su OT.   │                    │
 └──────────────────┴─────────────────────────┴────────────────────┴───────────────────────────────────┴────────────────────┘
```

| Tipo | Chip (`StatusChip`) | «Qué pasó» | Acción (P4) |
|---|---|---|---|
| `duplicado` | «Duplicado» · `danger` | «Ya se había recogido el {fecha} (recogida {N}, {mensajero}). No entró a la OT: revise si es un papel repetido.» | «Resolver…» → diálogo §5.2 |
| `recogido_excluido` | «Estaba excluido» · `warning` | «Estaba en «{exclusión}» ({quién}, {fecha}). Como el mensajero la recogió, salió de ahí y va en su OT.» | «Entendido» (`sin_accion`) |
| `extra_sin_tramite` | «Sin trámite» · `warning` | «No tiene un trámite aprobado. Quedó en «LT pendientes» para asignarle uno o devolverla.» | «Ir a LT pendientes». Se cierra sola al asignar trámite (`asignado_tramite`) o al devolver (`devuelto`) |
| `extra_reubicado` | «Cambió de OT» · `neutral` | «Estaba en la OT de {mensajero} (recogida {N}). {mensajero} la recogió primero y pasó a su OT.» | «Entendido» (`sin_accion`) |

- `DataTable` del kit: a menos de `lg` cada fila es una tarjeta, como ya hace el kit (captura `ops-novedades-375-claro.png`).
- Orden: la más vieja primero, y entran todas las abiertas, también las de días anteriores (P10). En «Dónde», una novedad de otro día lleva la fecha: «Ana Prueba · 11 dic., 10:41 a. m.».
- «Entendido» y «Marcar como resuelta» sacan la fila y muestran el toast «Novedad resuelta.». El foco pasa a la acción de la fila siguiente; si era la última, al `h2` de la sección que sigue.
- Las acciones van en `flitBtnSecondarySm` con nombre accesible completo («Entendido: Estaba excluido de ZZC 340»). **En solo consulta** no hay columna de acción.

### 5.2 Diálogo «Resolver la novedad» (duplicado)

```
 ┌─ FlitModal ─────────────────────────────────────────────┐
 │               Duplicado · ZZC 290                  [×]  │   antetítulo
 │               Resolver la novedad                       │
 │ Ana Prueba registró en Tránsito de Loma Verde una       │
 │ licencia que ya se había recogido el 11 dic. ¿Qué pasó  │
 │ con ese papel?                                          │
 │ ( ) Era la misma licencia, registrada dos veces: no hay │   sin_accion
 │     nada que hacer                                      │
 │ ( ) Era un papel repetido: se descartó                  │   descartado
 │ ( ) El papel se devolvió al organismo o a la compañía   │   devuelto
 │ Nota (opcional)                                         │
 │ [                                                    ]  │   300 máx.
 │                       ( Cancelar ) ( Marcar como resuelta )
 └─────────────────────────────────────────────────────────┘
```

- Sin elegir, al pulsar: «Elija qué pasó con el papel.» (`role="alert"`) y foco en la primera opción.
- Mientras guarda: «Guardando…» con `cierreBloqueado`.
- 409 (ya resuelta): se cierra, toast «Otra persona ya resolvió esta novedad.» y la tabla se refresca.
- Otro error: `InlineAlert` `danger` dentro del diálogo, «No se pudo guardar. Inténtelo de nuevo.».
- Cancelar o Escape: el foco vuelve a «Resolver…».

### 5.3 En qué va cada OT («Recogidas enviadas hoy» y «Ver documentos») · P11

```
 ┌─ Recogida 1 · 9:10 a. m. ──────────────────── (Enviada) ─┐
 │ 20 documentos · Envió Operador Demo                      │
 │ ──────────────────────────────────────────────────────── │
 │ Ana Prueba · Logística Andina                            │
 │ Tránsito de Loma Verde                (En curso · 4 de 9)│
 │ Tránsito de Valle Claro                (Por empezar · 4) │
 │ Tránsito de Puerto Arena                                 │
 │                  (Cerrada · 5 recogidos, 2 no estaban)   │   el chip baja de línea a la derecha
 │ ( Ver documentos ) ( Cambiar mensajero )                 │
 └──────────────────────────────────────────────────────────┘
```

| Estado de la OT | Chip | Tono |
|---|---|---|
| `enviada` | «Por empezar · {esperados}» | `neutral` |
| `iniciada` | «En curso · {recogidos + noEstaba} de {esperados}» | `active` |
| `cerrada` | «Cerrada · {recogidos} recogidos, {noEstaba} no estaban» (sin la segunda parte en 0) | `success` |
| `liberada` | «Liberada» | `draft` |

- Sale de `OtRecogidaDto` (`estado`, `iniciadaEn`, `cifras`), que ya trae el contrato del bloque 1. No hace falta contrato nuevo.
- En **«Ver documentos»**, cada OT `iniciada` lleva bajo su encabezado «El mensajero empezó a las 10:05 a. m.: ya no se puede devolver ni liberar.». Pierde «Liberar OT» y «Devolver a pendientes», como ya anticipa el bloque 1 (§6). Cada fila lleva su estado en texto: «Recogido», «No estaba», «Por marcar» o «Agregado por el mensajero». Una OT `cerrada` dice «Cerrada» y conserva sus documentos.
- «Cambiar mensajero» solo ofrece las OT `enviada`. Si todas empezaron, no se pinta.

### 5.4 «Destino al cerrar la OT» (Editar compañía)

```
 Servicios
 Logística                                  FLITO gestiona (ON)
   Proveedor de logística *
   [ Logística Andina                                      ▾ ]
   Destino al cerrar la OT *
   [ Directo a la compañía                                 ▾ ]   FLIT | Directo a la compañía
   Al cerrar la OT en el organismo, el mensajero lleva lo que recogió directo a la compañía.
   Si hace falta, puede pasarlo por FLIT diciendo por qué. Aplica a las OT que se cierren desde ahora.
```

- `FlitSelect` obligatorio, justo después de «Proveedor de logística». Solo se ve con Logística encendida. Al apagarla, el valor se conserva.
- Ayuda según el valor:
  - **FLIT:** «Al cerrar la OT en el organismo, el mensajero lleva a FLIT lo que recogió de esta compañía. Aplica a las OT que se cierren desde ahora.»
  - **Directo a la compañía:** el texto de arriba.
- Las compañías de hoy y las nuevas empiezan en «FLIT» (Q2). Se guarda con el «Guardar» del modal, con sus mensajes de hoy. La lista de compañías no cambia.

### 5.5 Motivo del sistema («Motivos de llegada»)

```
 Motivos de llegada                                                         ( Nuevo motivo )
 Motivos por los que un organismo llega a las instalaciones de FLIT. El orden de esta lista es el
 que verá al registrar un viaje a FLIT y el que ve el mensajero cuando pasa por FLIT lo que iba
 directo a la compañía.
 ┌────────────────────────────────────────────────────┬──────────┬───────────────────────────┐
 │ MOTIVO                                             │ ESTADO   │ ACCIONES                  │
 │ El cliente pidió pasar por FLIT                    │ (Activo) │ (↑)(↓) ( Editar ) (⋮)     │
 │ …                                                  │          │                           │
 │ Ruta por FLIT  ([candado] Del sistema)             │ (Activo) │ [candado] Protegido       │
 │ FLITO lo pone solo cuando una compañía va a FLIT   │          │                           │
 │ al cerrar la OT. No se puede renombrar ni          │          │                           │
 │ desactivar.                                        │          │                           │
 └────────────────────────────────────────────────────┴──────────┴───────────────────────────┘
```

- La fila del sistema va **al final y sin flechas**: con P7 nadie lo elige a mano, así que su orden no se ve en ninguna lista. Si David elige otra cosa en P7, recupera sus flechas.
- «Protegido» es texto con el candado y `aria-describedby` hacia la línea explicativa. No es botón.
- 409 del API (por ejemplo, con la pantalla desactualizada): toast «Ese motivo es del sistema: no se puede renombrar ni desactivar.» y la tabla se refresca.

---

## 6. Los cuatro estados de cada vista

| Vista | Cargando | Error (con reintento) | Vacío | Lleno |
|---|---|---|---|---|
| Mi ruta · «Para recoger» | Esqueleto de 2 tarjetas en **una sola** región `role="status"` «Cargando su ruta…». El esqueleto de «Entregas» es solo visual (`aria-hidden`) | Tarjeta «No pudimos cargar su ruta.» + «Revise la señal e inténtelo de nuevo. Lo que ya marcó en el celular no se pierde.» + «Reintentar» (48 px) | «No tiene paradas por recoger. Cuando Operaciones le mande una recogida, aparece aquí.» | Tarjetas (§4.1) |
| Mi ruta · «Entregas» | Esqueleto visual | El error de la página | «No tiene viajes para entregar. Cuando cierre una parada o le despachen un viaje, aparece aquí.» | Tarjetas de hoy |
| Parada | Al abrirla por URL: el esqueleto de la lista | Ya no está en su ruta: lleva a Mi ruta con la tarjeta de conflicto que corresponda | Una OT visible siempre tiene documentos. Si la búsqueda no encuentra nada: «ZZC 999 no está en la lista de esta parada.» + «Agregar ZZC 999» | Documentos y agregados |
| Agregar | Tarjeta del vehículo: «Buscando el vehículo…» | «No pudimos buscar el vehículo. Puede agregarla igual.» · sin señal, el texto del §4.4 | Sin placa: primaria deshabilitada | Tarjeta del vehículo |
| Cerrar | Se arma con lo que ya está en pantalla: no carga | Errores de campo y del servidor (§7) | Sin recogidos: «No recogió nada…» (§4.5) | Lotes y firma |
| Parada cerrada | — | — | — | Con señal y sin señal (§4.7) |
| Cambios que no se guardaron | — | — | No se pinta | Tarjetas (§4.9) |
| **Sin permiso** (falta la función `logistica.recogida.confirmar`) | — | `InlineAlert` `warn` arriba de «Para recoger»: «Puede ver sus paradas, pero no marcarlas ni cerrarlas: le falta el permiso para confirmar recogidas. Pídaselo a Operaciones.». Los botones de marcar y cerrar no se pintan (S11) | — | Paradas en solo lectura |
| Ops · Novedades | Filas esqueleto del `DataTable` (`status="loading"`) | «No pudimos cargar las novedades.» + «Reintentar» (estado de error del `DataTable`) | No se pinta, como «Recogidas de días anteriores sin cerrar» | Tabla |
| Ops · Resolver | «Guardando…» | 409 y otros errores (§5.2) | — | Diálogo |
| Ops · Destino | Parte del modal de la compañía | El error de guardado del modal | — (siempre tiene valor) | Select con ayuda |
| Ops · Motivos | El de la pestaña | 409 (§5.5) | El de la pestaña | Tabla con la fila del sistema |

**Conexión lenta.** Marcar es optimista: el botón cambia en el acto y no hay spinner por documento. Si la respuesta tarda más de 10 s, la marca pasa a la cola y dice «Sin enviar», igual que sin señal. Cerrar sí espera la respuesta («Cerrando…»). Si tarda más de 20 s, se guarda en el celular como cierre sin señal (§4.7). Como va con la misma `Idempotency-Key`, no se duplica si el primero sí llegó. Ningún paso deja al mensajero mirando un spinner sin salida (S16).

## 7. Copy (textos reales, trato de usted)

**Mensajero**

| Dónde | Texto |
|---|---|
| Cabecera | «Mi ruta» · «Recoja los documentos de cada parada y entréguelos firmados.» · «Mis recogidas ›» |
| Secciones | «Para recoger · 3» · «Entregas · 2» · «Recoger sin parada» / «Solo si le entregan licencias en un organismo donde no tiene parada.» |
| Tarjeta de parada | «Recogida 1 · 9:10 a. m.» · «Por empezar · 4 documentos» · «En curso · 4 de 9 marcados» · «Falta cerrarla · 9 de 9 marcados» · «Cierre sin enviar» / «La cerró sin señal. Se envía sola al recuperarla.» |
| Parada | «Recogida 1 · 9:10 a. m. · 9 documentos» · «Marque cada documento cuando se lo entreguen. No hace falta escanearlo.» · «Buscar placa» · «La recogí» · «No estaba» · «Recogida» · «Agregados en esta parada · 1» · «Agregar uno que no está en la lista» · «Faltan 5 por marcar.» / «Todos marcados.» · «Continuar al cierre» |
| Anuncios al marcar (`aria-live`) | «ZZC 302: recogida.» · «ZZC 314: no estaba. Vuelve a pendientes.» |
| Diálogo de faltantes | «¿No estaban los 5 que faltan?» · «Si sigue, quedan como «No estaba» y vuelven a pendientes para otra recogida: ZZC 325, ZZC 333, ZZC 339, ZZC 342 y 1 más.» · «Sí, no estaban» · «Volver a marcar» · sin recogidos: «¿No estaba ninguno?» / «Sí, no estaba ninguno» |
| Agregar | «Agregar a esta parada» · «Si le entregan un documento que no está en su lista, agréguelo aquí: queda como recogido.» · «Placa» · «Si la licencia tiene el código, también puede escanearla:» · «Escanear la licencia» · «Agregar a la parada» · resultados en el §4.4 |
| Cierre | «Cerrar la parada» · «8 recogidos · 2 no estaban» · «A dónde va cada compañía» · «Va a FLIT» · «Va directo a la compañía» · «Pasarlos por FLIT» · «Pasa por FLIT» · «Motivo: …» · «Llevarlos directo» · «Los 2 que no estaban vuelven a pendientes.» · «Firma de quien entrega en el organismo» · «Nombre completo» · «Firma» · «Una firma sirve para las 2 actas: una por compañía. No se pide cédula.» · «Cerrando…» |
| Pasar por FLIT | Antetítulo «Renting Ejemplo S.A.S. · 4 documentos» · «Pasar por FLIT» · «Esta compañía recibe sus documentos directo. Si los lleva a FLIT, diga por qué.» · «Motivo» / «Elija un motivo» · «Nota (opcional)» · «Pasar por FLIT» · «Cancelar» · error «Elija un motivo.» |
| Cerrada | «Parada cerrada» · «8 recogidos:» · «4 de Leasing Prueba S.A. van a FLIT.» · «… pasan por FLIT.» · «… van directo a la compañía.» · «2 no estaban: vuelven a pendientes.» · «Ya están en «Entregas» para que los lleve.» · «Volver a Mi ruta» · sin señal: el texto del §4.7 |
| Sin señal | «Sin señal · 3 cambios por enviar. Se envían solos al recuperar la señal.» · «3 cambios por enviar.» · «Enviar ahora» / «Enviando…» · «Sin enviar: se envía al recuperar la señal.» |
| Conflictos | §4.9 |
| Entregas (P9) | «Lleve estas licencias a FLIT. Allí firman la llegada.» · «Entregar» · «Devolver el viaje» |

**Errores al cerrar** (respuesta del servidor; los de campo salen antes, en el cliente):

| Caso | Dónde | Texto |
|---|---|---|
| 400 sin firma | Bajo la firma | «Falta la firma de quien entrega.» |
| 409 con documentos sin marcar | `InlineAlert` `danger` sobre el pie | «Faltan documentos por marcar. Vuelva a la parada.» + «Volver a la parada» |
| 422 de destino (la compañía cambió su defecto) | `InlineAlert` `warn` sobre los lotes, que se recargan | «La compañía cambió a dónde recibe sus documentos. Revise «A dónde va cada compañía» y cierre de nuevo.» |
| 409 `OtReasignada` / `OtLiberada` | Vuelve a Mi ruta con su tarjeta de conflicto | §4.9 |
| 403 sin permiso | `InlineAlert` `danger` | «No tiene permiso para cerrar paradas. Pídaselo a Operaciones.» |
| 429 (`recogidaConfirmarLimiter`) | `InlineAlert` `warn` | «Hizo muchos intentos seguidos. Espere un minuto e inténtelo de nuevo.» |
| Error de red o del servidor (5xx) | — | No es error: el cierre se guarda en el celular (§4.7) |

Nunca se muestra el mensaje crudo del API (regla 13).

**Operaciones:** §5.1 a §5.5. Toasts: «Novedad resuelta.» · «Otra persona ya resolvió esta novedad.» · «Ese motivo es del sistema: no se puede renombrar ni desactivar.».

**Glosario.** «Parada» es la OT vista por el mensajero (S1). «Licencia» o «licencia de tránsito», nunca «LT», en la app del mensajero. En Operaciones se conservan «OT» y el nombre de la pestaña «LT pendientes».

## 8. Componentes y estados

| Pieza | Base del kit | Default | Hover / foco | Activo / presionado | Deshabilitado | Cargando | Error |
|---|---|---|---|---|---|---|---|
| Tarjeta de parada (`ListaParadas`) | `card` + `<button>` | Título, recogida y estado | `--kit-hover` + `flit-focus` | — | «Cierre sin enviar» no es botón | Esqueleto | — |
| `Estado` (texto de estado, 16 px + ícono) | Tokens `--kit-*-texto` | ok · warn · danger · neutro · info · primario | — | — | — | — | — |
| Par «La recogí» / «No estaba» (`ItemParada`) | Contorno del kit (`flitBtnSecondarySmToggle`) llevado a 48 px; `px-3`, sin partir el texto | Contorno azul | Borde azul + `--kit-hover` · `flit-focus` | `aria-pressed`: borde azul, fondo `--kit-hover` y ✓ | Sin permiso: no se pintan | — (optimista) | La marca rechazada va a «Cambios que no se guardaron» |
| Contorno de 48 px (`btnContorno`) | Igual, a 48 px y 16 px | — | Ídem | — | `opacity-50` | Texto «…ando» | — |
| Fila de acción («Agregar uno que no está en la lista») | Contorno, esquinas de tarjeta (`rounded-2xl`), texto a la izquierda | — | Ídem | — | — | — | — |
| Pie fijo (`PieFijo`) | `sticky bottom-3`, superficie y borde del kit | Estado de la pantalla + primaria | — | — | Primaria deshabilitada según la pantalla | «Cerrando…» | — |
| Primaria a ancho completo | `flitBtnPrimary` + `w-full`, 48 px | — | Del kit | — | Del kit | «Cerrando…» + `aria-busy` | — |
| Lote (`LotesPorDestino`) | `card` + `h4` | «Va a FLIT» / «Va directo a la compañía» | — | «Pasa por FLIT» en naranja + motivo | Mientras cierra | — | — |
| Diálogos de faltantes y de «Pasar por FLIT» | `FlitModal` + `FlitSelect` + `flitInp` | — | Del kit | — | — | — | «Elija un motivo.» |
| Firma (`PasoFirma` sin cédula + `FirmaCanvas`) | Existentes | «Firme aquí» | — | «Firmado» | Mientras cierra | — | «Falta la firma de quien entrega.» |
| Aviso de señal | `card` + `role="status"` | Sin señal / con cola | Botón del kit | — | «Enviando…» | — | — |
| Tarjeta de conflicto | `card` con borde `--kit-rojo-texto` | Título, texto y botones | Contorno | — | — | — | — |
| Novedades (`NovedadesRecogida`) | `DataTable` + `StatusChip` + `Placa` + `flitBtnSecondarySm` | Tabla | Del kit | — | En solo consulta, sin acciones | Filas esqueleto | Estado de error del `DataTable` |
| Resolver la novedad | `FlitModal` + radios + `flitInp` | — | Opción con `--kit-hover` | Opción elegida | — | «Guardando…» + `cierreBloqueado` | `role="alert"` |
| Chip de avance de OT | `StatusChip` | §5.3 | — | — | — | — | — |
| Destino al cerrar la OT | `FlitSelect` con `ayuda` | FLIT | Del kit | — | Con Logística apagada no se ve | — | El del modal |
| Fila del motivo del sistema | `StatusChip neutral` + `candado` | «Del sistema» + «Protegido» | — | — | Sin «Editar», ⋮ ni flechas | — | Toast 409 |

**Lo que se agrega y por qué.** Todo vive en `components/flito/ruta/` y compone tokens y clases del kit: no se toca `components/flit/`.

- El kit no tiene un contorno de 48 px: `flitBtnSecondarySm` mide 32 px, por debajo de la regla del mensajero. Se arma en Mi ruta con las mismas clases y tokens.
- Los chips del kit tienen texto de 13 px, por debajo de los 16 px. En Mi ruta el estado va en texto de 16 px con ícono (`Estado`); en Operaciones sigue el `StatusChip`.
- Los campos del kit (`flitInp`) son `text-sm`. Mi ruta los lleva a 16 px con `[&_input]:text-base [&_select]:text-base [&_textarea]:text-base` en su contenedor. Eso evita además que iOS haga zoom al enfocar.
- `FirmaCanvas` (compartido) en Mi ruta: «Limpiar» a 48 px y la leyenda «Firme aquí / Firmado» a 16 px, con una prop de tamaño. No cambia en las demás pantallas.

## 9. Responsive

| Pieza | Celular (360–390 px, el caso real) | Tablet / escritorio |
|---|---|---|
| Mi ruta y subpantallas | Una columna, contenedor `max-w-md`, `p-3` y `pb-24` para que el pie fijo no tape lo último | La misma columna centrada. Quien opera ajenas puede abrirla en escritorio |
| Par de marcas | `grid-cols-2`, sin partir «La recogí» a 375 px | Igual |
| Placa + estado del ítem | `flex-wrap`: el estado baja de línea si no cabe | En línea |
| Pie fijo | `bottom-3` | `lg:bottom-6` |
| Novedades | Tarjetas del `DataTable` por debajo de `lg` | Tabla de 5 columnas. «Dónde» tiene un ancho mínimo para que la hora no se parta |
| Tarjetas de recogida | 1 columna | `md:` 2 · `xl:` 3. El chip de avance baja de línea alineado a la derecha |
| Modal de la compañía | Ancho completo | `wide` |

## 10. Accesibilidad

- **Encabezados.**
  - Mi ruta: `h1` «Mi ruta» → `h2` «Cambios que no se guardaron» (si hay) → `h2` «Para recoger» → `h2` «Entregas» → `h2` del acordeón «Recoger sin parada».
  - Subpantallas: `h2` con el organismo, «Agregar a esta parada», «Cerrar la parada» o «Parada cerrada» → `h3` «Agregados en esta parada» o «A dónde va cada compañía» → `h4` por compañía.
  - Operaciones: `h2` «Novedades de la ruta», entre los `h2` del bloque 1.
- **Foco al cambiar de pantalla.**
  - Al entrar a cada subpantalla, el foco va a su `h2` (`tabIndex={-1}`, sin anillo porque no es un control) y la página sube al inicio.
  - Al volver de «Agregar», el foco va a la fila nueva o, si se canceló, a «Agregar uno que no está en la lista».
  - Al volver a Mi ruta desde una parada, el foco va a la tarjeta de esa parada. Después de «Volver a Mi ruta», al `h2` «Para recoger».
- **Orden de foco.**
  - Parada: atrás → búsqueda → por documento «La recogí», «No estaba» → agregados → «Agregar uno…» → «Continuar al cierre».
  - Cierre: atrás → botones de los lotes → nombre → firma → «Limpiar» → «Cerrar la parada».
- **Roles.**
  - Cada documento es un `role="group"` con nombre «ZZC 302, licencia de tránsito», y sus dos botones usan `aria-pressed`.
  - Una región `aria-live="polite"` oculta anuncia marcas y resultados de extras. El aviso de señal es `role="status"`. Los errores de campo son `role="alert"` y van unidos a su campo con `aria-describedby`. El lienzo de firma es `role="img"` con «Firma de quien entrega, vacía» o «…, capturada».
  - La firma se hace con el dedo; «Limpiar» y los campos se operan con teclado.
- **Áreas táctiles:** todo lo del mensajero mide 48 px o más (botones, tarjetas, atrás, campos). «Limpiar» se agranda (§8).
- **Color nunca solo:** cada estado lleva texto y, cuando el tono dice algo, ícono (check, devolución, alerta, nube).
- **Contraste** (fórmula WCAG, calculado sobre los tokens del kit):

| Tema | Texto | Sobre tarjeta | Sobre fondo |
|---|---|---|---|
| Claro | Verde `--kit-verde-texto` #4f7121 | 5,65:1 | 4,92:1 |
| Claro | Naranja `--kit-naranja-texto` #bd3a00 | 5,57:1 | 4,85:1 |
| Claro | Rojo `--kit-rojo-texto` #c10000 | 6,43:1 | 5,59:1 |
| Claro | Secundario #162744 | 14,92:1 | 12,98:1 |
| Claro | Azul de acción y títulos #557eff | 3,61:1 | 3,14:1 · hover 3,01:1, **pares con waiver ADR-0050** |
| Oscuro | Verde #a6d95f | 9,03:1 | 10,53:1 |
| Oscuro | Naranja #ff7a40 | 5,76:1 | 6,72:1 |
| Oscuro | Rojo #ff6b6b | 5,38:1 | 6,27:1 |
| Oscuro | Texto #e6f0ff | 12,98:1 | 15,13:1 |
| Oscuro | Acción #8fb0ff | 6,98:1 | 8,13:1 · hover 5,47:1 |

  El tema oscuro de la maqueta está capturado en todas las vistas del mensajero.
- **Datos personales** (para `william`, regla 14): en la URL solo va el `otId` opaco. El nombre y la firma de quien entrega nunca van a la URL ni a la consola. El campo del nombre rechaza dígitos.

## 11. Decisiones de UX con alternativas (las decide David)

| # | Decisión | Opción A (recomendada) | Opción B | Por qué A |
|---|---|---|---|---|
| **D-UX-1** | Marcar los documentos | **Dos botones por documento**, «La recogí» y «No estaba». Sin «marcar todo» | Casilla por documento + «Marcar todos como recogidos» | A dice los dos resultados del AC sin ambigüedad y obliga a mirar cada papel; un «marcar todo» registra recogido lo que no se vio. B ahorra toques cuando el organismo entrega todo junto. Con la búsqueda desde 9 documentos, A sigue siendo rápida |
| **D-UX-2** | Cierre | **Una pantalla**: lotes y firma juntos, con la primaria en el pie | Dos pasos: «A dónde va» → «Firma» | Quien firma ve encima lo que firma. Hay un toque menos y no se va y vuelve entre pasos. B da pantallas más cortas, pero parte algo que el funcionario firma de una vez |
| **D-UX-3** | Cambios que no se guardaron (409) | **Sección persistente** arriba de Mi ruta | Diálogo al sincronizar | El mensajero puede ir caminando o manejando; un diálogo lo interrumpe y se cierra sin leer. Un toast se pierde. La sección espera a que la atienda y no tapa la ruta |

## 12. Preguntas para David (una sola ronda, P9): cerradas

**Cerradas por el equipo el 2026-12-13, por delegación expresa de David:** P1 a P11 y D-UX-1 a D-UX-3 quedan con la recomendación de cada fila. La maqueta queda aprobada por el equipo con esas decisiones.

| # | Pregunta | Recomendación | Qué cambia según la respuesta |
|---|---|---|---|
| **P1** | Con las paradas, ¿qué pasa con «Recoger licencias» (el escaneo libre de la 14111)? a) se retira; b) queda al final, plegado, como «Recoger sin parada»; c) queda como está, arriba | **b.** Cubre la licencia que entregan en un organismo donde no hay parada sin competir con las paradas. Hoy es la primera sección de Mi ruta y confundiría el orden de trabajo | a) sale de Mi ruta. b) se mueve a un acordeón. c) compite con la lista |
| **P2** | ¿Se puede corregir «La recogí» → «No estaba» antes de cerrar? El diseño solo dice el sentido contrario | **Sí, en los dos sentidos hasta cerrar.** Un toque errado pasa en los dos sentidos, y el papel físico es lo que manda | Si no: «La recogí» queda bloqueado una vez marcado y hace falta un aviso |
| **P3** | Si quien entrega en el organismo no puede o no quiere firmar, ¿qué hace el mensajero? Hoy «Recoger licencias» tiene «Confirmar sin firma» | **Firma obligatoria (contrato actual).** La parada queda abierta, el mensajero llama a Operaciones y la OT aparece como [OT-ABIERTA]. Para las OT se retira «Confirmar sin firma» | Si se quiere cerrar sin firma: «Cerrar sin firma» con motivo, un cambio de contrato (`firmante` opcional con motivo) y un acta sin firma |
| **P4** | ¿Cómo se resuelve cada novedad? | **Duplicado:** diálogo «Resolver la novedad» con `sin_accion`, `descartado` o `devuelto` y nota. **Sin trámite:** se resuelve en «LT pendientes» y la novedad se cierra sola (`asignado_tramite` o `devuelto`). **Estaba excluido** y **Cambió de OT:** «Entendido» (`sin_accion`) | Las acciones y los textos del §5.1 y del §5.2 |
| **P5** | ¿Qué hace el mensajero con el papel de un **duplicado** (no entra a la OT) y con el de uno **sin trámite** (sin compañía, así que sin lote)? | **Llevarlos a FLIT.** El duplicado, «guárdela aparte»; el sin trámite va con la firma, sin acta. Operaciones decide allá | El texto de esas dos filas (§4.4) y, si van en un lote, el cierre |
| **P6** | El extra a mano, ¿solo con la placa (el contrato es `{ placa }`) o también con el N.º de licencia y el de sustrato, como el ingreso manual de hoy? | **Solo la placa** y la tarjeta del vehículo para confirmar. Lo de la lista ya no pide números (AC2) y el escáner los trae cuando hay código | Si se piden: dos campos más en «Agregar» y un cambio de contrato para guardarlos |
| **P7** | El motivo del sistema «Ruta por FLIT», ¿lo puede elegir alguien a mano? | **Nadie**: ni el mensajero al «Pasar por FLIT» ni Operaciones al registrar un viaje a FLIT. Su sentido es «la compañía va a FLIT por defecto». Si se agrega al catálogo activo, sin esta regla aparecería solo en «Registrar viaje a FLIT» | Si se permite: aparece en esos selects y recupera sus flechas en «Motivos de llegada» |
| **P8** | ¿Se guarda en el celular la última ruta para poder abrirla sin señal? Hoy, al recargar sin señal, Mi ruta no carga: el *service worker* no guarda `/api/` | **Sí**, para el mensajero que recarga dentro de un organismo sin señal. Guarda placas y compañías en el celular (dato cuasi personal), así que pasa por `william`: se borra al cerrar sesión y al día siguiente | Si no: sin señal solo funciona lo que ya estaba abierto, y el error de carga lo dice |
| **P9** | ¿Se pasa **todo** Mi ruta a usted y a «licencia» en este bloque? Eso incluye «Entregas», «Recoger licencias», «Mis recogidas», `IngresoManual`, `PasoFirma`, `PasoEntrega`, `recogidaTipos` y la ayuda. Hoy tutea y dice «LT» | **Sí.** Paradas y entregas comparten pantalla, y los principios prohíben mezclar usted y tú en la misma pantalla. Es solo copy, pero toca los asertos de copy de los E2E | Si no: la pantalla mezcla usted y tú hasta otro bloque |
| **P10** | Una novedad de otro día, ¿sigue en «Hoy» hasta resolverse? | **Sí**: todas las abiertas, la más vieja primero, con su fecha. Si no, se pierden al cambiar el día | Si no: hace falta otro lugar donde verlas (bloque 5) |
| **P11** | ¿Entra en este bloque el avance por OT en «Hoy» (chips y «Ver documentos», §5.3)? El bloque 1 lo dejó para la ruta, pero el §9.2 del diseño no lista esos archivos | **Sí.** Sale del `OtRecogidaDto` que ya existe, sin contrato nuevo, y es como Operaciones ve que la ruta avanza | Si no: las tarjetas siguen diciendo solo «Enviada» hasta otro bloque |

## 13. Supuestos (no cambian el producto; se listan para que no queden implícitos)

- **S1.** En la app del mensajero, una OT se llama «parada». Operaciones sigue diciendo «OT».
- **S2.** Orden de las paradas: «Falta cerrarla», «En curso», «Por empezar» y «Cierre sin enviar». Dentro de cada grupo, por número de recogida y por organismo. El orden por recorrido es del bloque 4.
- **S3.** Los documentos van en orden de placa y no saltan al marcar. La búsqueda aparece desde 9 documentos.
- **S4.** Lo de la lista no pide número de licencia ni escaneo (AC2).
- **S5.** Sin recogidos (todo «No estaba» o solo duplicados), la parada se cierra sin firma ni lotes: el contrato pide la firma solo si hay recogidos.
- **S6.** La pantalla «Parada cerrada» es el aviso del cierre; no lleva toast.
- **S7.** «Novedades de la ruta» no se pinta en cero, igual que las secciones condicionales del bloque 1.
- **S8.** El cambio de destino de una compañía aplica a las OT que se cierren desde ese momento, como dice la ayuda del select.
- **S9.** Quien opera ajenas ve todas las paradas con el nombre del mensajero en la tarjeta.
- **S10.** El cierre manda la ubicación del celular (`lat`/`lng`) como ya lo hace «Recoger licencias». Si el celular no la da, cierra igual.
- **S11.** El mensajero sin la función `logistica.recogida.confirmar` ve sus paradas en solo lectura, con aviso (§6).
- **S12.** Al cerrar, los lotes aparecen en «Entregas» con el flujo de entrega de hoy (G10).
- **S13.** OT reasignada con documentos en la mano: tarjeta de conflicto persistente, «llame a Operaciones» y «Reintentar» por si se la devuelven. El servidor no aplica las marcas a la OT del otro (contrato: 409).
- **S14.** Mi ruta se recarga al volver a la app y al recuperar la señal. Una parada nueva se anuncia por `aria-live`: «Tiene una parada nueva: Tránsito de Valle Claro.».
- **S15.** Un extra en cola que al sincronizar resulta duplicado, con la parada ya cerrada, no se le muestra al mensajero; Operaciones lo ve por la novedad.
- **S16.** Umbrales de conexión lenta: 10 s para una marca y 20 s para el cierre (el cliente HTTP corta hoy a los 90 s). Son ajustables.

## 14. Huecos de datos (para `architecture-agent` y `danny`; no son preguntas de producto)

| # | Hueco | Propuesta |
|---|---|---|
| **G1** | `ParadaRutaDto` | `otId`; recogida (`numero`, `enviadaEn`); organismo; `estado` (`enviada` \| `iniciada`); documentos (`itemId`, placa, `tipoDocumento`, compañía con su `logisticaDestino`, estado); extras con su resultado; y el mensajero, para quien opera ajenas |
| **G2** | `ExtraResultadoDto` no dice de dónde venía el documento | Para el copy de «estaba excluido» o «estaba en otra parada», el estado previo: tipo de exclusión, o la parada de origen. Sin él, se usa el texto genérico |
| **G3** | Motivos para «Pasar por FLIT» | El catálogo es de admin. Incluir en `MiRutaDto` los motivos activos **sin** los del sistema (P7) |
| **G4** | Cierre sin señal con extras «por revisar» de compañía desconocida, o con el defecto de la compañía cambiado entre tanto (422 en cola) | Que `lotes` lleve solo los cambios hacia FLIT y el servidor arme el resto con el defecto vigente al cerrar. Si la firma ya se tomó, el cierre en cola no debería poder fallar por un 422 |
| **G5** | `NovedadRecogidaDto` | Tipo, placa, `tipoDocumento`, trámite (número y tipo) o `null`, compañía o `null`, organismo, recogida, mensajero, `creadaEn` y el contexto de «Qué pasó»: recogida anterior (fecha, número, mensajero), exclusión revertida (cuál, quién, cuándo) u OT de origen |
| **G6** | Motivos de llegada | `clave` o `esSistema` en el DTO para pintar «Del sistema» |
| **G7** | Compañía | `logisticaDestino` en el DTO (ya está en el §9.2) |
| **G8** | `offlineQueue` | Guardar los 409/422 como «conflicto» con lo necesario para el copy (organismo, recogida, placas), y poder reintentar o descartar. Hoy un error HTTP se descarta en silencio |
| **G9** | Avance de la OT | Si se quiere «Cerrada a las …», falta `cerradaEn` en `OtRecogidaDto` |
| **G10** | Entregas | Verificar que `MiRutaDto.entregas` trae los lotes cerrados como viajes |

**Para `william`:**
- La cola guarda en IndexedDB el **nombre y la firma** de quien entrega hasta sincronizar. Se borran al confirmarse el cierre y nunca van a consola ni a la URL.
- P8, si se aprueba, deja placas y compañías en el celular.
- Las URL llevan solo `otId`.

## 15. Maqueta

Descartable, con el kit real (`components/flit/`, `AppShell`, `PageHeaderCard`, `FlitModal`, `FlitSelect`, `DataTable`, `StatusChip`, `Placa`, `FirmaCanvas`). Sin API. Datos ficticios: placas de la serie ZZ, «Ana Prueba», «Operador Demo», compañías «… Ejemplo / Prueba / Demo». La sesión es un stub: mensajero «Ana Prueba · Logística Andina» o, con `?vista=ops-*`, «Operador Demo» admin.

```bash
# desde la raíz del repo
npx vite --config docs/ux/maquetas/epica-15021-ruta-mensajero/vite.config.mts --port 5194 --strictPort
#   → http://localhost:5194/?vista=<vista>&tema=claro|oscuro
npx tsc --noEmit -p docs/ux/maquetas/epica-15021-ruta-mensajero/tsconfig.json     # tipos
node docs/ux/maquetas/epica-15021-ruta-mensajero/capturar.mjs [prefijo]            # humo + capturas (con la maqueta servida)
```

| `?vista=` | Qué muestra |
|---|---|
| `ruta` | Mi ruta: 3 paradas (en curso y por empezar) y 2 entregas |
| `parada` | Loma Verde con 9 documentos: 3 recogidos, 1 no estaba y 5 por marcar, con búsqueda |
| `parada-lista` | La misma con todo marcado («Todos marcados.») |
| `extra` | «Agregar a esta parada» con ZZC305 escrita y la tarjeta del vehículo |
| `extra-resultados` | La parada con los 5 resultados de extra |
| `faltan` / `nada-recogido` | Diálogo de faltantes / sin ningún recogido |
| `cierre` / `cierre-flit` / `cierre-listo` / `cierre-error` | Cierre vacío / diálogo «Pasar por FLIT» / lote cambiado, nombre y firma / errores de nombre y firma |
| `cerrada` / `cerrada-offline` | Confirmación con señal / sin señal |
| `offline` | Sin señal: aviso, marcas sin enviar y una parada «Cierre sin enviar» |
| `conflictos` | Dos cambios que no se guardaron (OT reasignada y documento devuelto) |
| `cargando` / `error` / `vacio` | Estados de Mi ruta |
| `ops-novedades` / `ops-resolver` | «Hoy» con novedades y avance por OT / diálogo «Resolver la novedad» |
| `ops-destino` | Editar compañía con «Destino al cerrar la OT» |
| `ops-motivos` | «Motivos de llegada» con el motivo del sistema |

**Capturas** (`docs/ux/maquetas/epica-15021-ruta-mensajero/capturas/`):

| Archivo | Qué muestra |
|---|---|
| `ruta-375-claro.png` · `ruta-375-oscuro.png` | Mi ruta |
| `parada-375-{claro,oscuro}.png` · `parada-375-completo.png` | La parada (la completa, con el pie al final) |
| `extra-375-{claro,oscuro}.png` · `extra-375-completo.png` | Agregar a esta parada |
| `extra-resultados-375-{claro,oscuro}.png` · `extra-resultados-375-completo.png` | Los 5 resultados del extra |
| `faltan-375-{claro,oscuro}.png` | Diálogo de faltantes |
| `cierre-375-{claro,oscuro}.png` · `cierre-375-completo.png` | Cerrar la parada |
| `cierre-flit-375-{claro,oscuro}.png` | Diálogo «Pasar por FLIT» |
| `cierre-listo-375-{claro,oscuro}.png` | Nombre y firma listos |
| `cerrada-375-{claro,oscuro}.png` | Parada cerrada |
| `offline-375-{claro,oscuro}.png` | Sin señal |
| `conflictos-375-{claro,oscuro}.png` | Cambios que no se guardaron |
| `cargando-375-claro.png` · `error-375-claro.png` · `vacio-375-claro.png` | Estados de Mi ruta |
| `parada-lista-375-claro.png` · `nada-recogido-375-claro.png` · `cierre-error-375-claro.png` · `cerrada-offline-375-claro.png` | Más caminos |
| `ops-novedades-1366-claro.png` · `ops-novedades-1366-completo.png` · `ops-novedades-1366-oscuro.png` · `ops-novedades-375-claro.png` | «Hoy» con novedades y avance; en celular, las tarjetas del `DataTable` |
| `ops-resolver-1366-claro.png` | Resolver la novedad |
| `ops-destino-1366-claro.png` | Destino al cerrar la OT |
| `ops-motivos-1366-claro.png` · `ops-motivos-1366-completo.png` | «Motivos de llegada» y, en la completa, la fila del sistema al final |

## 16. Checklist de oficio (`_principios-flito.md`)

- [x] Lo que se vino a ver va primero: las paradas antes que las entregas, y en Operaciones las novedades antes de lo de rutina.
- [x] Una primaria por pantalla del mensajero, en el pie fijo, a mano del pulgar. La lista no tiene: la tarjeta es la acción.
- [x] Botones de 48 px o más y texto de 16 px o más en todo lo del mensajero, incluidos campos y estados.
- [x] Cuatro estados en cada vista, con el siguiente paso dicho (§6). Lo triste también: sin señal, 409, sin permiso, 429 y lento.
- [x] Hover sutil y foco visible en cada control. El foco se mueve con intención al cambiar de pantalla.
- [x] Responsive a dos anchos (375 y 1366), y tema oscuro capturado.
- [x] Trato de usted y «licencia» en todo lo nuevo. La pantalla compartida depende de P9.
- [x] Kit compuesto, no clonado: lo nuevo vive en `components/flito/ruta/` y usa tokens del kit (§8).
- [x] Toast solo para confirmar una acción en Operaciones. Lo que persiste va en la página (conflictos, sin señal, cierre).
- [x] Sin efectos vistosos ni datos reales.
