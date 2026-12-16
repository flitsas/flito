# ADR-0062 — Logística administrada en FLITO: entrada continua de lo aprobado, recogidas por envío con OT por organismo y proveedor, tramos con medio y cobro por trámite, viajes automáticos por evento, confirmación con sesión, direcciones copiadas, avisos por evento y web push

- **Estado:** Propuesto — 2026-12-12 (architecture-agent). Revisado el mismo día con cuatro tandas de respuestas de David; la cuarta cierra la ronda. Pendiente de que David lo acepte.
- **Fecha:** 2026-12-12
- **Work item:** Épica ADO #15021 «Logística administrada en FLITO: recogida del día, tramos, entregas y direcciones».
  - Es una Épica sola, sin Features ni HUs (instrucción de David).
  - Se entrega en cinco bloques de PR en serie desde `develop` (`EPICA/15021-davidchica-<bloque>`, título `EPICA 15021: …`).
  - El Bug #15022 (lector PDF417 en iPhone y computador) va por su propia rama `BUG/` y **no** lo cubre este ADR.
- **Fuente de producto:**
  - el plan aprobado por David, con las decisiones 1–23 cerradas en la ronda P9 (`~/.claude/plans/revisemos-el-flujo-de-calm-firefly-of-f5dfdf21-43a4-4951-bb03-6bad5ca3696b.md`);
  - la ronda del 2026-12-12, en cuatro tandas:
    - la primera cierra Q1, Q6/D4, Q7/D1, D2, D3, P-A y P-B, y cambia el modelo de entrada;
    - la segunda elimina «Quitar de hoy», admite varias recogidas al día y lleva la elección del mensajero al envío. La confirmación del líder sale del flujo, pendiente de que David la confirme;
    - la tercera (17:40) fija que un mensajero solo recoge documentos de compañías de su proveedor y que el envío lo controla. «Descartar» un registro es no seleccionarlo;
    - la cuarta cierra la ronda: David aprueba la maqueta v2, sigue todas las recomendaciones del §15 del diseño y corrige el alcance de D2 (se pueden devolver documentos de una recogida enviada).

  Este ADR no reabre nada de eso. No queda ninguna pregunta abierta: el §15 del diseño registra cada decisión.
- **Supersedes:** ninguno. Cambia dos reglas que hoy viven **solo en código**, no en un ADR de `docs/adr/`:
  1. el cobro $0 del tramo FLIT→cliente (`flito-logistica-traslados.service.ts:207-212`, HU #14122), que se retira **solo para viajes nuevos**;
  2. la firma dibujada de usuarios con sesión al recibir en FLIT (`firmarLlegadaFlit`, que la exige) y al despachar (`ModalDespacharActa.tsx` la dibuja; `despacharTraslado` ya la acepta opcional).

  Los comentarios del módulo citan «ADR-0030 §6/§17», pero el `ADR-0030` de `docs/adr/` es de SOAT. Esa referencia apunta a un diseño de la Épica #13758, no a un ADR aceptado.
- **Relacionado:**
  - **ADR-0039** (Aceptado):
    - el proveedor es dueño del documento (§6.3);
    - hay que llamar a `exigirMensajeroAsignable` en **todo** camino que asigne mensajero (R14), y a `pasarAlProveedorVigente` al cerrar actas;
    - R13: Operaciones puede despachar **actas** con mensajeros propios de FLITO;
    - R17: el proveedor no ve nada anterior a su corte.

    Este ADR lo respeta en las rutas nuevas. La regla de David de la tercera tanda aplica a las **recogidas**; R13 (actas) no cambia.
  - **ADR-0040:** el rol `proveedor` trae el perfil de coordinador de logística.
  - **ADR-0049 §7** (Aceptado): los avisos por usuario guardan **solo referencias**; la placa y los nombres se resuelven con JOIN al leer. Se amplía a eventos de logística sin romper esa regla.
  - **ADR-0060:** molde de outbox con `FOR UPDATE SKIP LOCKED`, `withLock`, `reloj-bogota` y siembra de permisos por árbol.
  - **ADR-0035:** migraciones SQL a mano; nunca `drizzle-kit`.
  - Diseño: [`docs/diseno/epica-15021-logistica-recogida-del-dia.md`](../diseno/epica-15021-logistica-recogida-del-dia.md).
- **Módulos:** todo FLITO.
  - `flito-logistica` (`/api/flito/logistica`), con routers nuevos por subdominio:
    - `/recogida` (bloques 1 y 2);
    - `/flit` (bloque 3);
    - `/direcciones` (bloque 4);
    - `/historial` (bloque 5).
  - `flito-avisos` (`/api/flito/avisos`).
  - `flito-parametrizacion`: tarifas y configuración logística de la compañía.

  **No** habla con los legacy `tramites`, `soat` ni `liquidacion`.

## Cambios tras la ronda con David (2026-12-12)

**Primera tanda**

1. **Cambio de modelo, letra (a).** David: «realmente todo lo que se vaya aprobando va entrando a la logística, siempre y cuando la compañía tenga habilitada la logística».
   - Ya no hay corte de las 07:00 ni instantánea diaria.
   - Se retiran:
     - el cron del corte y su variable `LOGISTICA_RECOGIDA_CORTE_CRON_ENABLED`;
     - `hora_corte`, `corte_en`, «Armar ahora» y el `UNIQUE(fecha)` de la recogida;
     - el `origen` corte/arrastre y la OT `vencida`;
     - la exclusión automática «por correo».
   - La letra (a) se rehace: lista derivada, con el documento materializado al primer toque. La alternativa que la versión anterior descartó (lista derivada) pasa a ser la elegida. Abajo se explica por qué cambia la conclusión.
2. **Contador (D4, cerrada).**
   - Cuenta días hábiles: de lunes a viernes, sin los festivos que marca Operaciones. Para eso hay una tabla nueva, `flito_logistica_festivos`.
   - La alerta salta desde 3, para todo lo pendiente.
3. **OT (Q7/D1, cerrada).**
   - OT = organismo × proveedor.
   - La OT solo ofrece mensajeros de su proveedor, y se listan junto con él.
4. **Asignación (D2 y D3, cerradas).**
   - **D2 sigue vigente:** hasta que el mensajero empieza la OT, se puede cambiar su mensajero y, desde la cuarta tanda, devolver documentos a pendientes (punto 16).
   - **D3 queda sin objeto** tras la segunda tanda (punto 12).
5. **Placa (Q1, cerrada).** Es una lista de tipos de trámite que edita Operaciones y que arranca vacía, así que al inicio solo se esperan licencias. El diseño ya la tenía así. Lo nuevo es la regla que evita que agregar un tipo resucite placas viejas (diseño §3.3).
6. **UI pedida por David:** selección múltiple con acciones en lote, filtros y agrupación. Esto agrega decisiones a la letra (a):
   - contrato del lote: aplicación parcial, devolviendo los omitidos;
   - filtros en el cliente, con respaldo en el servidor.
7. **P-A (cerrada): lo aprobado después de un envío.**
   - David: «Operaciones siempre debe mandar el listado de lo que se debe recoger, cuando esto pase, se debe encolar para mandar a la siguiente recogida».
   - No hay unión automática a la OT ya enviada ni botón especial.
   - Lo aprobado después de un envío aparece como pendiente y viaja en el siguiente.
   - **A la OT enviada no se le agrega nada.** Cada envío crea OT nuevas. Sacar documentos sí se puede mientras no empiece (punto 16).
   - Se retira la recomendación anterior: el «Nuevo» que se sumaba a la OT y `nuevosVistos`.
8. **P-B (cerrada): fecha de la depuración.**
   - David: «Si, la misma fecha para todos».
   - Es una sola fecha fija, igual en DEV, QA y producción: el día del despliegue en DEV del bloque que trae la depuración, menos 15 días.
   - Va como literal en la migración y se fija al integrar ese bloque.
   - Se retira la recomendación anterior de un corte relativo por ambiente.

**Segunda tanda**

9. **Se elimina «Quitar de hoy».**
   - La exclusión «solo ese día» sale del modelo, del contrato y de los tests. Ya no existen el tipo `quitar_hoy`, la columna `fecha` de las exclusiones ni la situación `quitado_hoy`.
   - Quedan «Lo gestiona el cliente» y «Llega por correo a FLIT», más su reversión, «Volver a pendientes».
   - El contador no cambia.
10. **Varias recogidas al día.** Una recogida es un envío de Operaciones, con su hora, que agrupa sus OT (organismo × proveedor), cada una con su mensajero.
    - Puede haber N recogidas por día, y un organismo puede tener varias OT el mismo día, de envíos distintos.
    - Lo no enviado sigue pendiente. Lo aprobado después de un envío se encola para el siguiente, que puede ser el mismo día.
    - **Ningún único ni índice asume una recogida por fecha.** `flito_logistica_recogidas` no tiene columna de fecha, y la OT es única por `(recogida, organismo, proveedor)`.
    - **El modelo y el código dejan el nombre «recogida del día».** El módulo es `flito-logistica-recogida.*`, las rutas `/api/flito/logistica/recogida/…` y las funciones `logistica.recogida.ver|operar|asignar`. Los archivos de este ADR y del diseño conservan el título de la Épica.
11. **El mensajero se elige en el envío, en un solo paso.**
    - Operaciones elige **un mensajero para todo el lote**, y puede cambiarlo en una OT concreta.
    - Se preselecciona el último mensajero usado.
    - El envío manda los **documentos seleccionados**, no todo lo pendiente.
    - Esto reemplaza la preasignación y la confirmación en bloque de la versión anterior. El punto 13 fija qué pasa cuando el lote mezcla proveedores.
12. **La confirmación del líder de logística sale del flujo** [CONFIRMA-LIDER].
    - Así se lee el mensaje de David: «ese botón debería mostrar la modal de selección del mensajero». La selección en el envío ocupa el lugar de la confirmación.
    - El mensajero ve la OT en cuanto se envía.
    - D3 queda sin objeto mientras no haya confirmación. Sí se conserva el registro de quién eligió el mensajero (`asignado_por_id`).
    - David lo confirmó en la cuarta tanda: no hay confirmación del líder, y sale del plan la rama aditiva (migración y ruta de confirmar).

**Tercera tanda (17:40)**

13. **Un mensajero solo recoge documentos de compañías de su proveedor, y el envío lo controla.**
    - Si todos los documentos del lote son de compañías del proveedor del mensajero elegido, ese mensajero sirve para todo el lote.
    - Si al menos un documento es de una compañía de otro proveedor, ese registro no puede ir con ese mensajero. El usuario elige otro mensajero, del proveedor de esa compañía, o lo deselecciona.
    - **«Descartar» es no seleccionar** (aclaración de David). No hay acción de quitar: lo no seleccionado no viaja en el envío y sigue pendiente como estaba. No lleva ruta, estado ni auditoría propios.
    - **El envío es todo o nada.** El servidor valida cada documento contra el proveedor vigente de su compañía y no confía en la validación del cliente. Si hay conflictos, rechaza el envío entero con 422 y la lista de documentos en conflicto, con ids opacos y sin PII. Si algún documento dejó de estar por enviar, rechaza el envío entero con 409.
    - **La asignación viaja por OT** (alternativa AS1 en (a.5)). Como todos los documentos de una OT comparten proveedor, «otro mensajero para ese registro» es otro mensajero para su OT. Una OT nunca tiene dos mensajeros.
    - Reemplaza el envío parcial con omitidos y el mensajero «por proveedor» como valor por defecto que traía la versión de la segunda tanda.
14. **D1-FLITO queda cerrada por esa regla** (confirmada por David en la cuarta tanda). Los mensajeros propios de FLITO, que no tienen proveedor, no toman OT de compañías con proveedor. R13 (actas) no cambia.
15. **Compañías con la logística encendida y sin proveedor.** Hoy el código hace lo siguiente:
    - RN-PLOGC-1 (`flito-logistica-proveedor-compania.service.ts`) exige proveedor al encender la logística; si no lo hay, responde 422.
    - Las compañías que ya estaban encendidas al migrar la 0279 quedaron sin proveedor.
    - Registrar un viaje para una de ellas responde 422 `PROVEEDOR_LOGISTICA_REQUERIDO` (`flito-logistica-traslados.service.ts:215-216`).
    - Un documento sin proveedor es «solo Operaciones» (ADR-0039 §6.3).

    Con la regla del punto 13, ningún mensajero puede recoger sus documentos. David eligió la opción (a) [SIN-PROVEEDOR]: quedan `bloqueado · sin proveedor` en «Hoy», con contador y alerta, hasta que se les asigne proveedor en Parametrización.

**Cuarta tanda (cierre de la ronda)**

16. **D2 permite sacar documentos de una recogida enviada.** David, en la primera ronda: «cambiar la recogida después de enviar se puede hasta que el mensajero empiece ese organismo». Esto corrige la lectura anterior, que aplicaba «la OT enviada no cambia» también a las bajas.
    - P-A se mantiene: a una OT enviada no se le agrega nada.
    - Mientras la OT esté `enviada`, Operaciones devuelve documentos sueltos a pendientes desde la recogida enviada («Ver documentos»).
    - «Liberar OT» es devolver todos los documentos de la OT, con motivo. Es la misma operación.
    - Una recogida que se queda sin documentos pasa a `anulada`, y su número del día no se reutiliza.
    - La señal «el mensajero empezó» llega con el bloque 2. En el bloque 1, por tanto, siempre se puede.
17. **David siguió todas las recomendaciones del §15 del diseño:**
    - D1-FLITO confirmada;
    - [SIN-PROVEEDOR]: opción (a);
    - sin confirmación del líder;
    - D6: lo que llega por correo no cuenta;
    - P-C: no entra;
    - [OT-ABIERTA]: alerta desde el día hábil siguiente y «Liberar OT» manual, con motivo;
    - Q2: `flit`;
    - Q4: en tránsito, más confirmación;
    - Q5: el viaje se crea, con «sin tarifa» marcada.
18. **El mensajero del lote se puede cambiar en cualquier OT**, también por otro del mismo proveedor (excepción). La acción de grupo de la modal, que pone un mensajero de un proveedor en todas sus OT marcadas, es solo UI: el contrato sigue con una asignación por OT.
19. **Otros:**
    - «Lo gestiona el cliente» se deshace sin límite de día, mientras el documento siga en ese estado.
    - El botón del envío dice «Mandar a recoger».

**Correcciones de la versión anterior.**
- Las cifras eran incorrectas: son **11 tablas nuevas y 11 migraciones**.
- `flito_tramites.vehiculo_id` es NOT NULL, así que la alerta «sin vehículo» no puede ocurrir y se retira.

## Contexto

Hoy Operaciones arma la recogida de licencias en Excel. El módulo `flito-logistica` funciona «escaneo primero»:
- La LT nace al escanearla (`flito-logistica.escaneo.ts:291`).
- «Pendiente de recogida» es un derivado en consulta (`flito-logistica.consulta.ts:94-96`): trámite aprobado sin documento, o con documento `generado`. De ese derivado salen los ~4.499 trámites viejos que siguen en esa columna.
- `flito_tramites.fecha_aprobacion` llega de FLIT en el sync (`flito-sync.service.ts:550`, `flit2-lectura.service.ts:381`). La consola ya la usa para ordenar, y la Torre de Control la tiene indexada (`idx_flito_tramites_compania_aprobacion`).

Lo que ya existe:
- actas por punto;
- traslados OT→cliente, OT→FLIT y FLIT→cliente, con precio congelado por línea;
- motivos de llegada;
- LT pendientes de trámite;
- la regla de proveedor en los viajes: `LT_DE_OTRO_PROVEEDOR` (409) y `PROVEEDOR_LOGISTICA_REQUERIDO` (422).

Lo que falta:
- la lista de trabajo, los envíos por OT y la elección del mensajero por OT;
- una ruta simple para el mensajero;
- el contador de días;
- las salidas de FLIT sin mensajero;
- el in-house por documento;
- las direcciones;
- los avisos por evento: `flito_avisos_usuario` admite un solo tipo, `solicitud_retirada`;
- la notificación al celular: la PWA ya existe (`apps/web/public/sw.js`, registrada en `main.tsx`), pero sin evento `push`.

Restricciones de plataforma:
- DEV, QA y PDN corren en k3s, así que hay que asumir **más de una réplica** de la API.
- Las migraciones las aplica el initContainer `db-apply` en cada rollout.
- PDN tiene `pg_dump` previo a cada promoción.

## Decisión (resumen)

1. **(a) Lo aprobado entra solo y en el acto; la lista es derivada y cada envío es una recogida.** Un documento esperado aparece en «Hoy» en cuanto se cumplen tres condiciones: su trámite está aprobado, está vivo y su compañía tiene la logística habilitada (`logistica_autogestionable = false`). No hay corte ni instantánea.
   - **Un solo predicado** define la entrada y lo comparten «Hoy» y la consola. Vive en el archivo nuevo `flito-logistica.elegibilidad.ts`.
   - **Documentos esperados:** la LT siempre; la placa, si el tipo de trámite está en la lista que edita Operaciones.
   - **El documento se materializa al primer toque.**
     - Su fila `generado` nace cuando alguien actúa sobre él: acción en lote, envío, extra, escaneo o recepción por correo.
     - Lo crea un solo helper, `asegurarDocumentos`, con `ON CONFLICT (tramite_id, tipo) DO NOTHING`.
     - Hasta entonces, la llave del documento es `(tramite_id, tipo)`.
   - **Contador:** días hábiles desde la entrada (`fecha_aprobacion`). Se calcula al leer, con los festivos de una tabla que edita Operaciones. La alerta salta desde 3.
   - **Cada envío de Operaciones es una recogida** (P-A, segunda y tercera tanda).
     - Operaciones selecciona documentos y los envía. Puede haber varios envíos en el día.
     - Cada envío crea OT **nuevas**: una por organismo × proveedor entre lo seleccionado, con un ítem por documento.
     - El mensajero se elige en el mismo paso: uno para todo el lote, preseleccionado con el último usado, y cambiable por OT.
     - **Un mensajero solo recoge documentos de compañías de su proveedor.** Una OT de otro proveedor necesita un mensajero de ese proveedor; si no, sus registros se deseleccionan y siguen pendientes.
     - **El envío es todo o nada.** El servidor valida cada documento contra el proveedor vigente de su compañía. Un conflicto rechaza el envío entero (422, con la lista de documentos), y también un documento que ya no está por enviar (409).
     - **A una OT enviada no se le agrega nada** (P-A). Lo no seleccionado y lo aprobado después esperan al siguiente envío.
     - **Hasta que la OT empiece (D2)** se puede cambiar su mensajero y devolver documentos a pendientes.
       - «Liberar OT» es devolverlos todos, con motivo.
       - Una recogida que se queda sin documentos pasa a `anulada`, y su número del día no se reutiliza.
     - No hay confirmación del líder (decidido por David).
   - **Acciones en lote** sobre documentos: «Lo gestiona el cliente», «Llega por correo a FLIT» y «Volver a pendientes».
     - Corren en una sola transacción.
     - Se aplica lo que se pueda; lo demás vuelve como omitido, con su motivo.
     - No sacan documentos de una OT: eso lo hace la devolución.
   - **Filtros y agrupación** se resuelven en el cliente sobre el pool completo, hasta 2.000 filas. Si el pool pasa de ahí, el mismo servicio filtra en el servidor, con los filtros en el body.
   - **Concurrencia:** las operaciones de Operaciones que cambian el pool pasan por un candado transaccional, `pg_advisory_xact_lock`, con la forma de `flito-lotes.conciliacion.ts:29`.
2. **(b) Los tramos llevan medio.** Se extiende `flito_logistica_traslados` con `medio` (`mensajero | correo_externo | paqueteria | tercero`), transportadora, guía, costo y la clave del evento que lo creó.
   - El precio se decide por `(origen, destino, medio)`, con vigencias. Hay un concepto nuevo, `logistica_flit_cliente`.
   - Los medios sin tarifa cobran el **costo digitado** (`costo_externo`).
   - «Lo recoge un tercero» cobra 0 (`sin_cobro`).
   - El $0 FLIT→cliente se retira para los viajes nuevos. Ninguna línea vieja se recalcula.
   - Dentro de un tramo se cobra **una vez por trámite**. La primera línea del trámite lleva el precio; las demás van en 0, con `concepto = 'incluido'` y una referencia a la línea que cobra.
3. **(c) El in-house se marca por documento**, como acción en lote. Se registra como exclusión `in_house`, y el documento pasa a un estado nuevo, `gestion_cliente`.
   - Es reversible.
   - No entra a la recogida, no genera tramo ni cobro y no alerta.
   - No hay configuración nueva por compañía, y `clients.logistica_autogestionable` no cambia: sigue siendo todo o nada.
4. **(d) Los viajes y actas son automáticos por evento.** Se crean dentro de la transacción del servicio que atiende el evento: cerrar OT, recibir por correo en FLIT, programar entrega o salida externa.
   - Todos pasan por un **núcleo de tramo** que comparten con el registro manual. Ese núcleo congela el precio.
   - Son idempotentes por tres vías:
     - la clave HTTP de idempotencia en las escrituras de campo;
     - únicos de BD por evento y por línea viva;
     - transiciones de estado bajo `FOR UPDATE`.
   - Sin tarifa configurada, el evento **no** falla: la línea queda `sin_tarifa` como excepción visible, y Operaciones la corrige.
   - «Registrar viaje» queda como herramienta de corrección.
5. **(e) Quien tiene sesión confirma con un botón.** `flito_logistica_acta_firmas` gana el campo `modo` (`dibujada | sesion`).
   - Con `sesion`, la imagen es opcional y `usuario_id` es obligatorio.
   - Usuario, fecha y hora e IP quedan en `audit()`.
   - Solo dibujan firma dos personas:
     - la de la OT, con nombre y firma, sin cédula;
     - el receptor del cliente o el tercero que recoge en FLIT.
   - La cédula pasa a ser opcional en `flito_logistica_recogida_firmantes`; la columna ya admite NULL.
6. **(f) Web push con la dependencia `web-push`.**
   - Hay una tabla nueva de suscripciones por usuario, `flito_push_suscripciones`.
   - Las claves VAPID van por variable de entorno: en DEV y QA, como sealed-secrets de `flit-gitops`; en PDN, en el `.env` del VPS.
   - El envío sale de un despacho posterior al commit: una patada inmediata más un barrido con `SKIP LOCKED`. El payload no lleva PII.
   - Solo se envía a endpoints de servicios de push conocidos (anti-SSRF). Las suscripciones que responden 404 o 410 se borran.
   - En iOS solo funciona con la PWA instalada (16.4 o superior).
7. **(g) Direcciones por compañía.** Hay una tabla `flito_cliente_direcciones`, con una sola predeterminada activa.
   - La dirección elegida o escrita se **copia** al acta del viaje, así que editar la libreta no cambia el historial.
   - El vacío está permitido: nunca bloquea.
8. **(h) Depuración del histórico.** Se crea la tabla `flito_logistica_cierres_historicos`, con una fila por trámite cerrado y su lote, motivo, criterio y reversión.
   - La llena una migración de datos con **una sola fecha fija, la misma en los tres ambientes** (P-B): el día del despliegue en DEV del PR 1a, menos 15 días, escrita como literal en la migración.
   - «Hoy» y la consola excluyen los cierres vivos.
   - Sin corte diario, la depuración es la única barrera contra la avalancha del primer día. Por eso viaja en el mismo PR que habilita «Hoy».
9. **(i) Avisos por evento.** Se generaliza `flito_avisos_usuario` con:
   - tipos de logística;
   - referencias tipadas, sin datos del titular;
   - una `clave` de idempotencia;
   - el estado del push.

   Los destinatarios se resuelven con `usuariosConFuncion()` y el alcance del proveedor.
   - La campana y la bitácora son para todos; el push, solo para el mensajero.
   - El mensajero recibe `ot_asignada` cuando se le envía una OT y cuando se la reasignan.
   - Las alertas por días salen de un cron diario que corre a las 07:00 de Bogotá en días hábiles. Ese cron solo crea avisos: no toca el pool.

## Alternativas y decisión por tema

### (a) Entrada a la logística y modelo de «Hoy»

**(a.1) Cómo nacen los documentos esperados**

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **A1 — Lista derivada en consulta y documento materializado al primer toque** | <ul><li>Entra en el acto: lo aprobado aparece en la siguiente lectura, sin cron ni retraso.</li><li>Cero ganchos en el sync.</li><li>Todo cambio de elegibilidad se refleja solo: compañía que apaga la logística, trámite anulado o que deja de estar aprobado, proveedor recién configurado, organismo resuelto tarde.</li><li>Un solo predicado para «Hoy» y la consola. Es el patrón que el módulo ya usa (`consulta.ts:94-96`).</li></ul> | <ul><li>El documento tiene dos llaves: `(tramite_id, tipo)` antes del primer toque y `documento_id` después. Las rutas que actúan sobre lo no materializado reciben la llave compuesta y materializan dentro de su transacción.</li><li>El contador no se guarda: se calcula al leer.</li><li>La consulta del pool corre en cada lectura de «Hoy».</li></ul> | M | Bajo: el único `(tramite_id, tipo)` hace idempotente la materialización |
| A2 — Documento creado al aprobarse, con un gancho en el sync | <ul><li>El documento existe desde el día 1 (RN-01/RN-06).</li><li>El contador se puede guardar.</li></ul> | <ul><li>Al menos siete caminos vuelven elegible un trámite: el sync de FLIT 1, la lectura de FLIT 2, `liberarTramitesRetenidos`, una compañía que enciende la logística, un proveedor recién asignado, un organismo resuelto tarde y la reapertura de un cierre histórico. Otros tantos le quitan la elegibilidad. Un gancho olvidado pierde documentos en silencio.</li><li>Acopla el sync, que es otro dominio, a la logística.</li><li>No puede crear documentos sin organismo, porque la columna es NOT NULL.</li></ul> | L | Alto: pérdida silenciosa |
| A3 — Reconciliador periódico (un cron que materializa lo elegible) | <ul><li>Un solo lugar, y atrapa todos los caminos.</li></ul> | <ul><li>Retraso de hasta un ciclo: lo aprobado no entra en el acto.</li><li>Otro cron, con candado y varias réplicas.</li><li>Aun así hay que filtrar al leer lo que dejó de ser elegible.</li><li>Es el corte con otro nombre.</li></ul> | M | Medio |
| A4 — Corte diario con instantánea (la primera versión de este ADR) | <ul><li>Instantánea por día.</li><li>Historia del arrastre.</li></ul> | <ul><li>David la descarta: «todo lo que se vaya aprobando va entrando».</li><li>Supone una recogida por día, y David pide varias.</li></ul> | — | — |

**Elegida: A1.** La primera versión de este ADR descartaba la lista derivada por tres razones, y el cambio de modelo deshace las tres:
- **«Enviar» no congelaba nada.** Ahora sí congela: los ítems de la OT son la foto de lo que se mandó, y esa foto no cambia (P-A).
- **El contador salía de `fecha_aprobacion`.** Ahora el contador **debe** salir de la entrada, que es lo que pide D4.
- **El problema de los ~4.499.** No venía de derivar la lista, sino de que nadie cerraba lo viejo. Eso lo resuelven la depuración (h) y la fecha de habilitación de la compañía [P-C].

El riesgo de las dos llaves se contiene así:
- Toda ruta que recibe documentos sin materializar usa la llave `{ tramiteId, tipoDocumento }`.
- Esas rutas llaman a un solo helper, `asegurarDocumentos(tx, llaves)`.
  - El helper inserta en `generado` con `ON CONFLICT DO NOTHING` y devuelve los ids.
  - También materializa la placa hermana cuando se espera. Así, una LT marcada in-house deja su placa esperada (AC4).

**(a.2) Contador**

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **C1 — Días hábiles desde la entrada, calculados al leer** | <ul><li>Es lo que pide D4.</li><li>No se guarda nada que pueda desfasarse: marcar o quitar un festivo corrige todos los contadores en la siguiente lectura.</li><li>Es una función pura y fácil de probar.</li></ul> | <ul><li>Depende de `fecha_aprobacion`, que llega de FLIT. Si falta, se usa `created_at`, que sobrecuenta: el error queda a la vista, no se esconde.</li></ul> | S | Bajo |
| C2 — Días hábiles desde el primer envío | <ul><li>Mide solo el tiempo «en la calle».</li></ul> | <ul><li>Un documento que nadie envía no cuenta, y es justo lo que la alerta debe mostrar.</li></ul> | S | Alto |
| C3 — Días calendario | <ul><li>Trivial.</li></ul> | <ul><li>D4 lo descarta.</li></ul> | — | — |

**Elegida: C1.** Las reglas:
- El día de entrada efectivo es el primer día hábil igual o posterior a la fecha de entrada, en hora de Bogotá.
- Los días son los días hábiles transcurridos después de ese día y hasta hoy. El día de entrada cuenta 0. El diseño §3.4 trae un ejemplo.
- «No estaba» y «Liberar OT» no reinician el contador: sale siempre de la entrada.
- No cuentan para «Con alerta» lo in-house, porque ya no se espera, ni lo que llega por correo (D6, decidido por David).

**(a.3) Acciones en lote**

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **L1 — Una transacción con aplicación parcial; los omitidos vuelven con su motivo** | <ul><li>La selección se arma en una pantalla que puede llevar segundos desactualizada: el documento salió en otro envío, u otro operador ya lo excluyó.</li><li>Lo aplicable se aplica, y lo demás vuelve con su motivo.</li></ul> | <ul><li>La UI tiene que mostrar los omitidos.</li></ul> | S | Bajo |
| L2 — Todo o nada (409 si uno no aplica) | <ul><li>Semántica simple.</li></ul> | <ul><li>Un documento que cambió por otra persona bloquea a los otros 499.</li><li>El operador reintenta a ciegas.</li></ul> | S | Medio (fricción) |
| L3 — Una petición por documento | <ul><li>Sin contrato nuevo.</li></ul> | <ul><li>Hasta 500 peticiones.</li><li>Sin transacción.</li><li>Auditoría ruidosa.</li></ul> | S | Medio |

**Elegida: L1**, solo para las acciones en lote. El envío no sigue esta regla: es todo o nada (a.5).
- Una forma inválida (Zod `.strict()`) responde 400 para toda la petición.
- Lo demás responde 200, con `aplicados` y `omitidos[]`.
- Un documento que ya está en una OT se omite (`en_ot`): sacarlo de su OT es la devolución (a.5).
- Cada documento deja un evento en su bitácora.
- Cada petición deja un solo `audit()` con conteos.
- El tope es de 500 documentos por petición.

**(a.4) Filtros y agrupación**

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **F1 — En el cliente sobre el pool completo; el servidor filtra solo si el pool pasa de 2.000** | <ul><li>Filtrar y agrupar es instantáneo.</li><li>Las facetas son exactas.</li><li>Seleccionar «todo el grupo» no cuesta otra consulta.</li><li>Volumen esperado tras la depuración: decenas a cientos de documentos por día.</li></ul> | <ul><li>Una lectura trae todo el pool, hasta 2.000 filas pequeñas.</li></ul> | S | Bajo |
| F2 — Siempre en el servidor, con paginación | <ul><li>Escala a cualquier volumen.</li></ul> | <ul><li>Cada filtro es una ida al servidor.</li><li>El lote y el envío necesitan las llaves de lo que no está visible.</li><li>El agrupado se parte entre páginas.</li></ul> | M | Medio |

**Elegida: F1.**
- Con `truncado = true`, la UI pasa a `POST …/recogida/hoy/buscar`. Esa ruta usa el mismo servicio, con los filtros en el body.
- Ningún filtro es PII, pero la compañía se trata como cuasi-PII por la regla 14, y el body deja crecer los filtros sin rediseñar.
- Agrupar por compañía, por OT o sin agrupar siempre se resuelve en el cliente.

**(a.5) Recogidas, OT, mensajero y envío**

*Granularidad de la asignación.*

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **AS1 — Asignación explícita por OT; el servidor valida cada documento contra el proveedor de su compañía** | <ul><li>Una OT, un mensajero, por construcción: no hace falta otra regla ni otro error para impedir dos.</li><li>Como OT = organismo × proveedor, todos los documentos de una OT comparten proveedor. «Otro mensajero para ese registro» es otro mensajero para su OT.</li><li>El cliente manda la asignación final de cada OT; el servidor no completa nada por su cuenta, solo valida.</li><li>Una entrada por OT, no una por documento.</li></ul> | <ul><li>La modal debe dejar claro que cambiar el mensajero de un registro lo cambia para todos los registros de su OT.</li></ul> | S | Bajo |
| AS2 — Asignación por documento | <ul><li>Literal a «por registro».</li></ul> | <ul><li>Permite dos mensajeros en una OT. Habría que impedirlo con otra regla y otro error, o partir la OT, lo que rompe OT = organismo × proveedor y su único.</li><li>Hasta 500 entradas que repiten el mismo dato.</li></ul> | S | Medio |
| AS3 — Un mensajero por proveedor con excepciones, y el servidor completa lo que falta (versión de la segunda tanda) | <ul><li>Menos datos en la petición.</li></ul> | <ul><li>El servidor infiere asignaciones que el usuario no vio.</li><li>David pide un mensajero para el lote, y que el conflicto se resuelva a la vista, registro por registro.</li></ul> | S | Medio |

*Alcance del envío.*

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **EN1 — Todo o nada** | <ul><li>Viaja exactamente lo que el usuario vio y confirmó.</li><li>Un conflicto se corrige en la misma modal, sin envíos a medias.</li><li>«Descartar» es deseleccionar, sin acción propia.</li></ul> | <ul><li>Si otro operador envió un documento segundos antes, hay que recargar y volver a enviar.</li></ul> | S | Bajo |
| EN2 — Parcial con omitidos (versión de la segunda tanda) | <ul><li>Menos reintentos.</li></ul> | <ul><li>Sale algo distinto de lo que el usuario confirmó.</li><li>Un conflicto de proveedor dejaría una OT a medias.</li><li>David pide rechazar el envío entero.</li></ul> | S | Medio |

**Elegidas: AS1 y EN1.** Las reglas:
- **La recogida es el envío.**
  - `flito_logistica_recogidas` tiene una fila por envío, con la hora (`enviada_en`) y quién lo hizo.
  - No tiene columna de fecha, y ningún único limita cuántas hay en un día: puede haber N recogidas al día. Cada una lleva su número del día (`numero`), que se asigna bajo el candado del pool y no se reutiliza, ni siquiera si la recogida se anula.
- **La OT es organismo × proveedor dentro de un envío.**
  - Es única por `(recogida_id, organismo_codigo, proveedor_logistica_id)`, así que un organismo puede tener varias OT el mismo día, de envíos distintos.
  - Con un solo proveedor equivale a «por organismo». Con varios, mantiene la regla de ADR-0039: un mensajero solo mueve documentos de su proveedor.
  - Lleva un ítem por documento: la LT y la placa de un trámite son ítems distintos.
  - Tiene un solo mensajero. Para repartir un organismo entre dos mensajeros, se hacen dos envíos.
- **A una OT enviada no se le agrega nada (P-A, cerrada).**
  - Operaciones siempre manda el listado a mano.
  - Lo no seleccionado y lo aprobado después aparecen en «Hoy» como pendientes y salen en el siguiente envío.
- **Devolver a pendientes (D2, cuarta tanda).** Mientras la OT esté `enviada`, Operaciones saca documentos sueltos de la recogida enviada, y vuelven a pendientes con su contador.
  - Es todo o nada: con la OT `iniciada` o `cerrada`, responde 409 y no devuelve nada.
  - En el bloque 1 no existe la señal de inicio (llega con el bloque 2), así que ahí siempre se puede.
  - El ítem devuelto no se borra: queda `devuelto`, con quién, cuándo y el motivo, si lo hay. Borrarlo perdería la traza de lo que salió y de quién lo devolvió.
  - «Liberar OT» es la misma operación sobre todos los documentos de la OT, con motivo obligatorio.
  - Una OT sin documentos vigentes pasa a `liberada`. Una recogida sin documentos vigentes pasa a `anulada`, y su número del día no se reutiliza.
  - Cada devolución deja su evento en la bitácora y un `audit()`.
- **Validación del envío en el servidor, todo o nada.** El orden y los códigos siguen el patrón del módulo:
  - 422 para lo que la petición pide y no se puede, como `TRASLADO_COMPANIA_MIXTA` (con la lista de ids) y `MENSAJERO_NO_ASIGNABLE`;
  - 409 para lo que cambió en los datos, como `LT_YA_EN_TRASLADO` y `LT_DE_OTRO_PROVEEDOR` (los dos con la lista de ids).

  Los pasos:
  1. Cada mensajero de la petición pasa R14 (`exigirMensajeroAsignable`). Si uno falla, responde 422 `MENSAJERO_NO_ASIGNABLE`, con el mismo mensaje para todos los casos, como hoy.
  2. Si un documento ya no está por enviar, responde 409 `DOCUMENTOS_NO_ENVIABLES`, con `[{ tramiteId, tipoDocumento, motivo }]`.
  3. La OT de cada documento es su organismo × el proveedor **vigente** de su compañía, y el mensajero asignado a esa OT debe ser de ese proveedor. Si no lo es, o si la OT no trae asignación, responde 422 `MENSAJERO_DE_OTRO_PROVEEDOR`, con `[{ tramiteId, tipoDocumento, proveedorLogisticaId }]`. Son ids opacos, sin placa ni nombres.

  Como los documentos pueden no estar materializados, las listas usan la llave `{ tramiteId, tipoDocumento }`, no `documentoIds`. Cualquier error deja la transacción sin efecto: no se crea nada.
- **Proveedor del documento.** El envío alinea el proveedor estampado de los documentos `generado` con el vigente de su compañía, con la regla de ADR-0039 (`pasarAlProveedorVigente`). Así, el cierre de la OT no choca con `LT_DE_OTRO_PROVEEDOR`.
- **Lista de mensajeros.**
  - La OT solo ofrece mensajeros de su proveedor (D1). `mensajerosParaOt` filtra `mensajerosAsignables` por el proveedor.
  - Los mensajeros propios de FLITO no entran, por la regla de la tercera tanda.
- **Preselección.**
  - Para el lote, se toma el mensajero usado más recientemente con alguno de los proveedores de la selección. Para una OT en conflicto, el último usado con su proveedor.
  - Se deriva de `flito_logistica_recogida_ots` con un índice `(proveedor, created_at DESC)`, sin tabla extra.
- **Cambio de mensajero (D2).**
  - Se puede mientras la OT está `enviada`. Con la OT `iniciada`, responde 409.
  - Usa concurrencia optimista con `version`, y valida el proveedor como el envío.
  - Cambia la asignación de la OT, no su contenido.
- **Sin confirmación del líder** (David, cuarta tanda). El mensajero ve la OT en cuanto se envía.
  - La visibilidad vive en un solo predicado, `otVisibleEnRuta`.
  - D2 también lo usa, para que el mensajero anterior deje de ver la OT.
- **Concurrencia.**
  - Las operaciones de Operaciones que cambian el pool toman el candado `pg_advisory_xact_lock(hashtext('flito_logistica_recogida_pool'))`. Son el envío, las acciones en lote, la devolución (incluido «Liberar OT») y la recepción por correo.
  - El candado es transaccional y bloquea en vez de fallar. No se usa `withLock`, que devuelve null si el candado está ocupado: eso sirve para crons, pero un operador debe esperar unos milisegundos, no recibir un error.
  - El mensajero no toma ese candado. Cambiar el mensajero tampoco: solo bloquea la OT y verifica la `version`.
  - Después del candado van las OT, los ítems y los documentos, en ese orden y con `ORDER BY id`.

### (b) Tramos con medio y cobro

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **B1 — Extender `flito_logistica_traslados` con `medio`, transportadora, guía, costo y clave de evento** | <ul><li>Un tramo es un tramo, sea cual sea el medio.</li><li>Reutiliza actas, líneas, liquidación, ciclo y precio congelado.</li><li>Es lo que fijó el plan.</li></ul> | <ul><li>Los CHECK del traslado crecen: medio válido por ruta.</li><li>`concepto_precio` pasa de `varchar(20)` a `varchar(30)`.</li></ul> | M | Bajo |
| B2 — Tabla nueva `flito_logistica_salidas_externas` para paquetería, tercero y correo | <ul><li>Aísla los medios nuevos.</li></ul> | <ul><li>Dos modelos de tramo: la liquidación, la línea de tiempo y la consola leen de dos tablas.</li><li>El documento tendría dos caminos de estado.</li></ul> | M | Medio |
| B3 — Costo externo como servicio adicional del trámite (`flito_tramite_servicios_adicionales`) | <ul><li>Sin cambios en logística.</li></ul> | <ul><li>El costo no queda ligado al tramo, la guía ni el documento.</li><li>No sirve para cobrar una vez por trámite dentro del tramo.</li></ul> | S | Alto de trazabilidad |

**Elegida: B1.** El cobro por trámite dentro del tramo:
- **C1 (elegida):**
  - La primera línea del trámite lleva el precio. El orden es LT antes que placa, y luego por `documento_id`.
  - Las demás llevan `precio = 0`, `concepto_precio = 'incluido'` y `cobra_en_linea_id`.
- **Traslado del cobro.** Si la línea que cobra se anula o se devuelve, y queda viva otra del mismo trámite en el tramo, el cobro **se traslada** a esa otra. Pasa con el mismo precio y la misma vigencia: es un traslado, no un recálculo.
- **Descartadas:**
  - prorratear entre las líneas, que deja decimales y cambia lo ya liquidado;
  - una tabla aparte de cobros por tramo, que duplica la fuente de verdad de lo cobrado.

### (c) In-house por documento

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **IH1 — Exclusión `in_house` + estado de documento `gestion_cliente`** | <ul><li>La consola, la línea de tiempo y la máquina de estados lo ven como un estado propio.</li><li>Sale del pendiente.</li><li>Es reversible: vuelve a `generado`.</li></ul> | <ul><li>`ALTER TYPE … ADD VALUE` necesita su propia migración: un valor nuevo no se puede usar en la misma transacción (55P04). Precedente: la 0275, con `en_flit`.</li></ul> | S | Bajo |
| IH2 — Solo la fila de exclusión; el documento sigue `generado` | <ul><li>Sin cambio de enum.</li></ul> | <ul><li>La consola y el pendiente tendrían que cruzar las exclusiones en cada consulta.</li><li>Es fácil olvidarlo en una consulta nueva e inflar otra vez el pendiente.</li></ul> | S | Medio |
| IH3 — Configuración in-house por compañía y tipo de documento | <ul><li>Automático.</li></ul> | <ul><li>La decisión 17 lo descarta: «solo documento por documento».</li></ul> | — | — |

**Elegida: IH1.**
- Al marcar in-house se apaga `acta_organismo_pendiente`, porque nunca habrá acta de organismo. Al revertir, se vuelve a encender.
- Marcar materializa la LT y su placa hermana. Así, la placa sigue esperándose (AC4).

### (d) Eventos → viajes y actas automáticos

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **E1 — En la transacción del servicio que atiende el evento, con un núcleo de tramo compartido con el registro manual** | <ul><li>Atómico: el documento no queda recogido sin su tramo.</li><li>Una sola regla de precio para el camino manual y el automático.</li><li>La idempotencia sale de los únicos de BD y de la clave HTTP.</li><li>Es lo que pide el plan.</li></ul> | <ul><li>La transacción del cierre de OT crece (decenas de líneas).</li><li>Hay que extraer el núcleo de `registrarTraslado` sin cambiar su contrato.</li></ul> | M | Bajo |
| E2 — Outbox de eventos + un worker que crea los viajes después | <ul><li>Transacciones cortas.</li></ul> | <ul><li>Ventana en la que el documento está recogido sin tramo.</li><li>Reintentos y orden de eventos.</li><li>Operaciones vería estados intermedios.</li></ul> | L | Medio |
| E3 — Trigger de BD | <ul><li>Imposible de olvidar.</li></ul> | <ul><li>Precios y vigencias en PL/pgSQL, fuera del patrón routes/service.</li><li>Difícil de probar con Vitest.</li></ul> | M | Alto |

**Elegida: E1.** El evento nunca falla por la configuración comercial:
- **Sin tarifa vigente:**
  - La línea nace con `concepto_precio = 'sin_tarifa'` y `precio` NULL. Para eso, el CHECK se relaja a `precio IS NOT NULL OR concepto IN ('legado','sin_tarifa')`.
  - Operaciones la resuelve con «Aplicar tarifa». Toma la vigencia a la fecha del evento o, si no existe, la vigente, y deja traza.
- La liquidación excluye `sin_tarifa` y lo alerta.
- El registro **manual** conserva su error 422 actual (`PrecioTrasladoNoConfiguradoError`): ahí hay una persona delante que puede configurar la tarifa.
- El PDF del acta se genera **después del commit** y es best-effort, como hoy (`try { await generarActaPdf(…) }`). Además, se regenera al descargarlo si falta.

### (e) Confirmación con sesión

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **S1 — Fila en `flito_logistica_acta_firmas` con `modo = 'sesion'`** (imagen opcional, `usuario_id` obligatorio) | <ul><li>Una sola tabla responde «quién entregó y quién recibió».</li><li>El PDF y la línea de tiempo no se bifurcan.</li><li>Lo cuidan los CHECK `modo='dibujada' ⇒ firma_storage_key` y `modo='sesion' ⇒ usuario_id`.</li></ul> | <ul><li>`firma_storage_key` deja de ser NOT NULL.</li></ul> | S | Bajo |
| S2 — Columnas `confirmado_por/en` en el acta, sin fila de firma | <ul><li>No toca `acta_firmas`.</li></ul> | <ul><li>Dos lugares para «quién recibió».</li><li>El PDF y el único `(acta, rol)` dejan de ser la fuente completa.</li></ul> | S | Medio |
| S3 — Mantener la firma dibujada | Ninguno | <ul><li>La decisión 21 la descarta.</li><li>Captar un rasgo biométrico de un empleado ya autenticado es tratamiento innecesario (Ley 1581, minimización).</li></ul> | — | — |

**Elegida: S1.** La IP no se guarda en la firma: queda en `audit()`, que la toma de la petición. Si `audit()` no la guarda hoy, se añade ahí, no en una tabla nueva.

### (f) Web push

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **W1 — `web-push` (VAPID + payload cifrado según RFC 8291)** | <ul><li>Texto útil en la notificación, por ejemplo «Tiene una entrega programada desde FLIT: 3 documentos».</li><li>Librería de facto, mantenida por web-push-libs, con pocas dependencias (`http_ece`, `jws`, `asn1.js`).</li><li>Es lo que fijó el plan (decisión 18).</li></ul> | <ul><li>Dependencia nueva, que pasa por `william` (`npm audit`: 0 Critical/High).</li></ul> | S | Bajo |
| W2 — Push **sin payload**, con VAPID propio (`node:crypto`, ES256 `ieee-p1363`) | <ul><li>Sin dependencia nueva: solo firma un JWT.</li></ul> | <ul><li>El service worker solo puede mostrar un texto genérico («Tiene novedades en FLITO»).</li><li>No puede pedir el detalle, porque el token vive en `localStorage` y el service worker no tiene acceso.</li><li>Peor experiencia.</li></ul> | S | Bajo |
| W3 — Servicio externo (FCM directo, OneSignal) | <ul><li>Paneles y métricas.</li></ul> | <ul><li>Un tercero con datos de empleados.</li><li>Cuenta y SDK nuevos.</li><li>Más superficie que W1.</li></ul> | M | Medio (PII y proveedor) |

**Elegida: W1**, con estas garantías frente a lo que ya hay en el repo:
- El envío sale del API, igual que el correo de ADR-0060 (outbox con `SKIP LOCKED`), y nunca dentro de la transacción del negocio.
- El servidor hace POST a una URL que entrega el cliente. Para evitar SSRF, el endpoint se valida contra una lista de hosts de servicios de push: FCM, Mozilla, Apple y WNS.
- El endpoint y las claves de la suscripción nunca se loguean, porque son una capacidad.
- La notificación se lee con el celular bloqueado, así que el payload lleva solo:
  - el tipo y la cantidad;
  - el alias del organismo o el nombre comercial de la compañía;
  - la ruta interna.

  Nunca lleva placa, nombres de personas ni direcciones.
- Sin claves VAPID configuradas, el push queda apagado y el log lo dice al arrancar. La campana sigue funcionando.

### (g) Direcciones de entrega

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **D1 — Libreta por compañía + copia al acta del viaje** | <ul><li>Editar la libreta no cambia el historial.</li><li>Hay una dirección predeterminada.</li><li>Se permite el vacío.</li><li>`flito_logistica_actas.direccion_entrega` ya existe.</li></ul> | <ul><li>Columnas nuevas en el acta para la copia: municipio, indicaciones, teléfono y `direccion_id` informativo.</li></ul> | S | Bajo |
| D2 — Acta con FK viva a la libreta, sin copia | <ul><li>Sin duplicar datos.</li></ul> | <ul><li>Editar la libreta reescribe el pasado, y la decisión del plan lo descarta.</li></ul> | S | Alto |
| D3 — Solo texto libre en cada despacho | <ul><li>Nada nuevo.</li></ul> | <ul><li>Sin reuso ni predeterminada.</li><li>Contradice «Guardar para la próxima».</li></ul> | S | — |

**Elegida: D1.** Si la compañía no tiene libreta, se preselecciona `clients.direccion`, como hace hoy `registrarTraslado`.

### (h) Depuración del histórico (~4.499)

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **H1 — Tabla de cierres por trámite (lote, motivo, criterio, reversión), llenada por migración** | <ul><li>Trazado por trámite.</li><li>Reversible por lote o uno a uno.</li><li>No inventa documentos.</li><li>Se ensaya en el propio camino develop → staging → release: el mismo SQL, con el conteo de cada ambiente en el log de `db-apply`.</li></ul> | <ul><li>«Hoy» y la consola tienen que excluir los cierres vivos, con un `NOT EXISTS` indexado.</li></ul> | S | Bajo, con el criterio confirmado |
| H2 — Crear 4.499 documentos en un estado terminal nuevo | <ul><li>El estado queda en `documentos`.</li></ul> | <ul><li>Contamina la tabla del documento físico.</li><li>Exige vehículo y organismo por fila.</li><li>Mete datos falsos en la línea de tiempo.</li></ul> | M | Medio |
| H3 — Fecha de corte en el código | <ul><li>Sin datos.</li></ul> | <ul><li>Ni trazado ni reversible por trámite.</li><li>Es una regla implícita que nadie ve.</li></ul> | S | Medio |

**Elegida: H1**, con **una sola fecha fija para los tres ambientes** (P-B, cerrada: «Si, la misma fecha para todos»).
- **La fecha** es el día del despliegue en DEV del PR 1a, menos 15 días. Va como literal en un CTE al inicio de la migración, y la misma fila de `criterio` la deja escrita.
- **Se fija al integrar el bloque.** Mientras la migración no se haya aplicado en ningún ambiente, se puede corregir. Una vez aplicada en DEV, no se toca: QA y PDN corren el mismo SQL con la misma fecha.
- **Si se escanea un trámite cerrado así,** el cierre se revierte con el motivo «documento escaneado» y el trámite sigue el flujo normal.

### (i) Avisos por evento

| Opción | Pros | Contras | Esfuerzo | Riesgos |
|---|---|---|---|---|
| **AV1 — Generalizar `flito_avisos_usuario`:** tipos nuevos; referencias tipadas (`ref_tipo`, `ref_id`, `organismo_codigo`, `compania_id`, `cantidad`); `clave` única por usuario; `push_estado` | <ul><li>Una campana, un «visto» y una purga (90/180 días, RN-AV4).</li><li>La fila del aviso es la cola del push: no hace falta otra tabla.</li><li>Mantiene «solo referencias» (ADR-0049 §7).</li></ul> | <ul><li>Hay que relajar `concepto`, `registro_id` y `motivo` a NULL, con un CHECK que los exige en `solicitud_retirada`.</li><li>El DTO pasa a una unión discriminada, con grep de usos en `apps/web` (regla 7).</li></ul> | M | Bajo |
| AV2 — Tabla de avisos de logística aparte + UNION al leer | <ul><li>No toca la tabla existente.</li></ul> | <ul><li>Dos purgas y dos «visto».</li><li>Una lectura con UNION y orden compartido.</li></ul> | M | Medio |
| AV3 — Outbox genérica de eventos + worker que crea los avisos | <ul><li>Desacopla.</li></ul> | <ul><li>Una pieza más para el mismo resultado: la campana no necesita salir de la transacción; solo el push.</li></ul> | L | Medio |

**Elegida: AV1.**
- **Destinatarios.**
  - Los resuelve `usuariosConFuncion(codigo)` (`shared/permisos-efectivos.ts:373`), filtrando por el alcance del proveedor de la OT o de la compañía.
  - «Operaciones» son quienes tienen `logistica.recogida.operar`.
  - El «líder» es quien tiene `logistica.recogida.asignar`, la función que permite cambiar el mensajero de una OT.
  - El mensajero es el asignado. Recibe `ot_asignada` (campana + push) cuando se le envía una OT y cuando se la reasignan.
- **No se crea un rol «líder».** Los roles salen solo de `USER_ROLES` (regla 14). El líder es una persona con la función, que se reparte desde el panel.
- **Alertas.**
  - Las alertas por días se agregan una vez por día hábil y por usuario (`clave = alerta_sin_recoger:<fecha>`), nunca una por documento.
  - Las genera un cron nuevo, `flito-logistica-alertas.cron.ts`: corre a las 07:00 de Bogotá, solo en días hábiles, con `withLock` y sin variable de entorno. Es idempotente por `clave`, como `flito-avisos.cron.ts`.
  - El mismo cron avisa de las OT abiertas desde un día hábil anterior.

## Consecuencias

**Positivas.**
- El Excel desaparece.
- Lo aprobado entra solo, en el acto, y Operaciones decide qué se manda, cuándo y con quién.
- Operaciones envía y elige el mensajero en un solo paso, y puede hacer varias recogidas en el día.
- Ningún mensajero recoge documentos de compañías de otro proveedor: lo controla el servidor, no solo la pantalla.
- El pendiente vuelve a ser trabajo real: los ~4.499 salen trazados.
- Cada documento tiene su destino y su cobro (LT in-house y placa gestionada).
- Operaciones deja de registrar viajes en el flujo normal.
- Los usuarios con sesión no dibujan firmas.
- El mensajero se entera de una OT nueva o de una entrega programada sin abrir FLITO.

**Negativas y costos.**
- **Esquema:**
  - Once tablas nuevas: siete en el bloque 1, dos en el 2, una en el 4 y una en el 5.
  - Un estado de documento nuevo.
  - Once migraciones, repartidas en los cinco bloques.
- **Dependencias y configuración:**
  - La dependencia `web-push`.
  - Variables nuevas: VAPID en `flit-gitops` y en el `.env` de PDN.
- **Rendimiento:** la consulta del pool corre en cada lectura de «Hoy». Lleva un índice parcial sobre los aprobados, y `albert` revisa el `EXPLAIN` sobre el volumen de DEV.
- **Concurrencia:** dos llaves para el mismo documento antes del primer toque, contenidas por `asegurarDocumentos`. Un envío que se cruza con otro se rechaza entero y hay que reenviarlo.
- **Compañías encendidas sin proveedor:** sus documentos quedan bloqueados hasta que se les asigne proveedor ([SIN-PROVEEDOR], opción (a)).
- **Código a revisar:**
  - Los filtros `tipo = LT` por donde viaja la placa.
  - La liquidación debe aprender los conceptos nuevos. Hoy `flito-logistica-traslados-liquidacion.ts:64` filtra solo `logistica_cliente|logistica_flit`. Sin ese cambio, el bloque 3 **subcobraría en silencio**, así que su test es bloqueante.
- **Fecha fija de la depuración (P-B):**
  - En DEV entran los aprobados de los últimos 15 días.
  - En QA y PDN entran, además, los aprobados entre esa fecha y su propio despliegue. Si la promoción a PDN tarda semanas, el primer día de PDN trae 15 días más esas semanas, y muchos documentos ya llegan con alerta.
  - Es lo que decidió David. Operaciones debe saberlo antes del lanzamiento.
  - Si el volumen resulta excesivo, se cierra un lote adicional con una migración **nueva**, nunca editando la aplicada.

**Operativas (humano y `tarhos`, fuera de los PR).**
- **No hay variable que encender:** sin corte, «Hoy» funciona en cuanto el bloque 1 se despliega.
- **Fecha de la depuración:**
  - Quien integra el PR 1a escribe la fecha literal (despliegue en DEV − 15 días) y la revisa justo antes del merge a `develop`.
  - Después, hay que leer el `NOTICE` en el log del initContainer `db-apply` de cada ambiente.
  - Si el conteo no cuadra, se revierte por lote antes de que Operaciones envíe.
- **Festivos:** Operaciones carga los festivos del año antes de usar «Hoy». Mientras falten, el contador los cuenta como hábiles: sobrecuenta, y se ve.
- **Proveedores:** antes del lanzamiento, Operaciones asigna proveedor a las compañías encendidas que no lo tienen ([SIN-PROVEEDOR], opción (a)).
- **Proceso de Operaciones:** el envío ya trae el mensajero, y no hay paso de confirmación del líder (decidido por David).
- **Claves VAPID:** se generan una vez por ambiente. Rotarlas invalida todas las suscripciones.
- **Tarifas:** pedir a Financiera las tarifas `logistica_flit_cliente` antes de que el bloque 3 llegue a uso real. Mientras falten, las líneas `sin_tarifa` quedan visibles.
- **AC de la Épica:** el PO actualiza en ADO los AC1 y AC3 de la Épica, porque hablan de «armar» y «al día siguiente». La propuesta de redacción está en el diseño §1.1. Los agentes no escriben Épicas.

## Cumplimiento

- **Ley 1581 / regla 14:**
  - La búsqueda por placa de la línea de tiempo va en el **body** (`POST …/historial/buscar`).
  - Los filtros de «Hoy» con servidor van en el body (`POST …/recogida/hoy/buscar`).
  - Las acciones en lote y el envío llevan las llaves de los documentos en el body.
  - Los errores del envío listan documentos solo con ids opacos (`tramiteId`, `tipoDocumento`, `proveedorLogisticaId`), sin placa ni nombres.
  - En el path solo van ids opacos (`uuid` de OT, proveedor o trámite) y la fecha de un festivo, que no es dato personal. No hay PII en query strings.
  - El endpoint de push se da de baja por body, no por path.
- **Regla 16:**
  - «Hoy», «Mi ruta», «En FLIT» y los avisos no proyectan columnas del titular, porque no llevan propietario. ADR-0049 §8 sirve de precedente, y `william` lo confirma.
  - El PDF417 solo se captura en un escaneo. Para lo que está en la lista, el escaneo pasa a ser **opcional**, así que se tratan menos datos que hoy.
  - La foto del propietario y las firmas siguen su retención vigente (RN-RET1).
- **Regla 4:**
  - Toda ruta nueva lleva `authMiddleware` + `exigirFuncion(<código>)` en la misma línea, además de `soloSinEnlace()` o `soloSinEnlaceOProveedor()`.
  - Las rutas de avisos y push son personales: `authMiddleware` y `RUTAS_TRANSVERSALES`, sin función, como `flito-avisos.routes.ts`.
- **Regla 18:** hay limitadores en el envío, las acciones en lote, marcar, extras, cerrar OT, recepciones, búsqueda por placa y suscripción push.
- **Regla 6 / ADR-0035:** SQL a mano e idempotente. `ADD VALUE` va en su propia migración.
