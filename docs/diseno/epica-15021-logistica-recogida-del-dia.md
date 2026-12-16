# Diseño — Épica 15021 «Logística administrada en FLITO: recogida del día, tramos, entregas y direcciones»

- **Modo:** full. Lo justifican:
  - tablas, contratos y un estado de documento nuevos;
  - una dependencia nueva (`web-push`);
  - PII: fotos, firmas y el payload del PDF417;
  - operadores y mensajeros que trabajan a la vez sobre el mismo pool;
  - un cron de alertas con varias réplicas;
  - un cambio en las reglas de cobro.
- **ADR:** [ADR-0062](../adr/ADR-0062-flito-logistica-recogida-del-dia-tramos-y-avisos.md) (Propuesto). Las alternativas y su justificación viven allí; este documento es el mapa de implementación.
- **Fuente de producto:**
  - el plan aprobado por David, con las decisiones 1–23 cerradas (P9);
  - la ronda del 2026-12-12, en cuatro tandas, que se resume abajo. La cuarta la cierra: David aprobó la maqueta v2 y siguió todas las recomendaciones.

  Este diseño no reabre ninguna decisión. El §15 registra lo que decidió David: no queda nada abierto. Los supuestos que no cambian el comportamiento están en §14.
- **Nombre:** el título y los nombres de archivo de este diseño y del ADR son los de la Épica en ADO. En el modelo y en el código **no existe una «recogida del día»**: cada envío de Operaciones es una recogida, y puede haber varias al día (§3.6).
- **Work item:** Épica ADO #15021, sin Features ni HUs. La trazabilidad y el Deploy van sobre la Épica. El Bug #15022 (lector PDF417) es independiente: este diseño no depende de él, porque el escaneo pasa a ser **opcional** para lo que está en la lista.
- **Coexistencia:** todo es FLITO (`flito-logistica`, `flito-avisos` y `flito-parametrizacion`, bajo `/api/flito/…`). No se tocan los legacy `tramites`, `soat` ni `liquidacion`.
- **Cinco bloques en serie.** Cada uno se mergea a `develop` antes de empezar el siguiente.
  - Los bloques 1, 3 y 5 se parten en dos PRs, uno de API y otro de UI, porque mezclan backend de riesgo (datos, cobro, dependencia) con UI. Así lo pide AGENTS.md (Modo Feature, punto 4).
  - El reparto se declara en el cuerpo de cada PR.

  | Bloque | PR | Rama propuesta (≤ 80 car.) | Alcance |
  |---|---|---|---|
  | 1 | 1a | `EPICA/15021-davidchica-recogida-del-dia` (la de este worktree; lleva el ADR y este diseño) | Esquema, entrada derivada, contador de días hábiles y festivos, acciones en lote, envíos con mensajero (recogidas y OT), devolución a pendientes, depuración, API de «Hoy» |
  | 1 | 1b | `EPICA/15021-davidchica-recogida-hoy-ui` | Vista «Hoy» con filtros, agrupación, lote y modal de envío; recogidas enviadas, «Ver documentos» y cambio de mensajero; parámetros y festivos |
  | 2 | 2 | `EPICA/15021-davidchica-ruta-mensajero` | Mi ruta por paradas, extras, duplicados, cierre de OT con lotes por destino |
  | 3 | 3a | `EPICA/15021-davidchica-tramos-api` | Medio del tramo, tarifa FLIT→cliente, viajes y actas automáticos, confirmación con sesión, liquidación |
  | 3 | 3b | `EPICA/15021-davidchica-tramos-en-flit-ui` | «En camino», «En FLIT», salidas externas, tarifas, despacho con sesión |
  | 4 | 4 | `EPICA/15021-davidchica-direcciones-entrega` | Libreta de direcciones y copia al acta |
  | 5 | 5a | `EPICA/15021-davidchica-avisos-push-api` | Avisos por evento, cron de alertas, web push, búsqueda por placa |
  | 5 | 5b | `EPICA/15021-davidchica-consola-etapas-ui` | `sw.js`, campana y bitácora, activar avisos, consola por etapas, historial |

- **Entrega en paralelo (RE-CORTE del 2026-12-12, a pedido de David).** La serie de arriba se reemplaza por dos sesiones de Claude en paralelo; lo que aquí dice «RE-CORTE» manda sobre el texto original.
  - **S1** (sesión principal; única que escribe en ADO, lleva el ledger de migraciones, la M1 y la sesión de evidencias): 1a, 1b, **B2a** (ruta del mensajero, API) y **B2b** (UI), **B5L** (emisores de avisos de logística, cron de alertas, línea de tiempo) y **B5U** (`sw.js`, campana, consola por etapas).
  - **S2**: **N1** (precio por medio, cobro una vez por trámite, núcleo `crearTramo`, tarifa `logistica_flit_cliente`, `motivos_llegada.clave` con sus semillas), **P** (infraestructura de avisos y web push), **N2** (rutas en FLIT, API, con los eventos automáticos), **B3U** («En camino» y «En FLIT», UI, con `TabMotivosLlegada`) y **B4** (direcciones de entrega).
  - El evento `cierre_ot` → tramo va en B2a si N1 ya está en `develop` cuando arranque B2a; si no, en B5L.
  - Migraciones reservadas: 1a 0358-0361 · N1 0362-0363 · P 0364 · B2a 0365 · N2 0366 · B4 0367-0368.
  - Orden de merge: 1a → N1 → P → 1b → B2a → N2 → B2b → B3U → B4 → B5L → B5U. Cada PR declara en su cuerpo qué pieza es.
  - Los clientes web de cada pieza van en un archivo propio importado solo por las páginas lazy (`lib/recogidaApi.ts`, `lib/logisticaTramosApi.ts`, `lib/logisticaDireccionesApi.ts`), nunca re-exportados desde `api.ts`: el chunk de entrada de `/login` tiene un presupuesto de 32 KB (`check:bundle`).

---

## Cambios tras la ronda con David (2026-12-12)

**Cerradas por David, y dónde quedan.**

| Tema | Decisión | Dónde |
|---|---|---|
| Q1 — placa física | Lista de tipos de trámite que edita Operaciones. Arranca vacía, así que al inicio solo se esperan licencias | §3.3 (con la regla que evita resucitar placas viejas), §5.1 |
| Q6 / D4 — contador | Días hábiles, de lunes a viernes, sin los festivos que marca Operaciones. Alerta desde 3, para todo lo pendiente | §3.4, tabla nueva `flito_logistica_festivos` |
| Q7 / D1 — OT | OT = organismo × proveedor. Solo se ofrecen mensajeros de su proveedor, y se listan con él | §3.6, `GET …/recogida/proveedores/:proveedorId/mensajeros` |
| D2 — cambios después del envío | Hasta que el mensajero empieza la OT, se puede cambiar su mensajero y, desde la cuarta tanda, devolver documentos a pendientes | §3.6, `PUT …/recogida/ots/:otId/mensajero`, `POST …/recogida/devoluciones` |
| **P-A** — lo aprobado después de un envío | «Operaciones siempre debe mandar el listado de lo que se debe recoger, cuando esto pase, se debe encolar para mandar a la siguiente recogida». Sin unión automática ni botón especial. El trámite queda por enviar y viaja en el siguiente envío. **A la OT enviada no se le agrega nada.** Sacarle documentos sí se puede hasta que empiece (D2, cuarta tanda) | §3.6, §3.7, §7.2 |
| **P-B** — fecha de la depuración | «Si, la misma fecha para todos». Una sola fecha fija, igual en DEV, QA y PDN: el día del despliegue en DEV del PR 1a menos 15 días. Va como literal en la migración y se fija al integrar. Sigue siendo reversible | §6, §13.7 |
| **Sin «Quitar de hoy»** (segunda tanda) | Desaparece la exclusión «solo ese día», del modelo, del contrato y de los tests. Quedan «Lo gestiona el cliente» y «Llega por correo a FLIT», más «Volver a pendientes». El contador no cambia | §3.5, §3.7, §5.1 |
| **Varias recogidas al día** (segunda tanda) | Una recogida es un envío de Operaciones, con su hora, que agrupa sus OT, cada una con su mensajero. Puede haber N por día, y un organismo puede tener varias OT el mismo día. Lo no enviado sigue pendiente, y lo aprobado después espera al siguiente envío, que puede ser el mismo día | §3.6, §5.1 |
| **Mensajero en el envío** (segunda tanda) | Se elige en la modal del envío, en un solo paso: uno para todo el lote, que se puede cambiar en una OT concreta, preseleccionado con el último usado | §3.6, §7.1 |
| **Un mensajero solo recoge documentos de compañías de su proveedor, y el envío lo controla** (tercera tanda, 17:40) | Si todos los documentos del lote son de compañías del proveedor del mensajero elegido, ese mensajero sirve para todo el lote. Si alguno es de una compañía de otro proveedor, ese registro no puede ir con él: el usuario elige para su OT un mensajero de ese proveedor, o lo deselecciona. La asignación viaja **explícita, una por OT**, y el servidor valida cada documento contra el proveedor vigente de su compañía. Un conflicto rechaza el envío **entero** (422 `MENSAJERO_DE_OTRO_PROVEEDOR`, con la lista de documentos en ids opacos): nada de envíos parciales | §3.6, §7.1, §9.1 |
| **Descartar es no seleccionar** (aclaración de la tercera tanda) | No hay acción de quitar. Lo no seleccionado no viaja en el envío y sigue pendiente como estaba, sin ruta, estado ni auditoría propios | §3.6, §3.8 |
| **Devolver a pendientes desde una recogida enviada** (cuarta tanda, D2) | David: «cambiar la recogida después de enviar se puede hasta que el mensajero empiece ese organismo». A la OT enviada no se le agrega nada (P-A sigue), pero mientras esté `enviada` Operaciones devuelve documentos sueltos a pendientes desde «Ver documentos». «Liberar OT» es devolverlos todos, con motivo. Una recogida que se queda sin documentos pasa a `anulada`, y su número del día no se reutiliza. En el bloque 1 siempre se puede: la señal de inicio llega con el bloque 2 | §3.6, §3.7, §5.1, §7.1, §9.1 |
| **Otro mensajero del mismo proveedor en una OT** (cuarta tanda) | En el envío, el mensajero del lote se puede cambiar en una OT concreta también por otro del mismo proveedor, como excepción. El contrato ya lo permitía; queda como decisión de David. La acción de grupo de la modal (un mensajero de un proveedor para todos sus marcados) se queda: es solo UI, y el contrato sigue siendo una asignación por OT | §3.6 |
| **«Mandar a recoger»** (cuarta tanda) | Es el texto del botón del envío | §3.6, §3.8, §12 |
| **«Lo gestiona el cliente» se deshace sin límite de tiempo** (cuarta tanda) | Mientras el documento siga pendiente, con «Volver a pendientes». Los 30 días solo fijan cuánto se ve en «Hoy» sin filtrar | §3.5, §3.7, §7.1 |
| **Preguntas del §15** (cuarta tanda) | David siguió todas las recomendaciones: [D1-FLITO] confirmada, [D6] no cuenta, sin confirmación del líder, [SIN-PROVEEDOR] (a), [P-C] no entra, [OT-ABIERTA] alerta y liberación manual, Q2 `flit`, Q4 en tránsito más confirmación, Q5 viaje con «sin tarifa» | §15 |

**Cerrada por la regla de las 17:40: [D1-FLITO]**, y confirmada por David en la cuarta tanda. Los mensajeros propios de FLITO no tienen proveedor, así que no toman OT de recogida de compañías con proveedor.
- Salen del diseño la constante `INCLUIR_MENSAJEROS_FLITO_EN_OT` y la pregunta.
- R13 (despachar actas con mensajeros de FLITO) no cambia.

**Sin objeto: D3** (quién confirma la asignación).
- No hay confirmación del líder **[CONFIRMA-LIDER]**: lo confirmó David en la cuarta tanda. La elección del mensajero en el envío ocupa su lugar («ese botón debería mostrar la modal de selección del mensajero»).
- El mensajero ve la OT en cuanto se envía.
- Sí queda registrado quién eligió el mensajero (`asignado_por_id`).
- Sale del plan la rama aditiva que la dejaba preparada (migración y ruta de confirmar).

**Cambio de modelo.** David: «realmente todo lo que se vaya aprobando va entrando a la logística, siempre y cuando la compañía tenga habilitada la logística».
- Ya no hay corte ni instantánea diaria. Un trámite aprobado de una compañía con la logística habilitada aparece en «Hoy» en la siguiente lectura.
- Los documentos de compañías encendidas sin proveedor quedan `bloqueado · sin_proveedor` en «Hoy», con contador y alerta, hasta que se les asigne proveedor en Parametrización: [SIN-PROVEEDOR], opción (a), decidida por David.
- La decisión sobre cómo nacen los documentos, con su tradeoff, está en ADR-0062 (a.1): **lista derivada con materialización al primer toque**. El contador (a.2) cuenta **días hábiles desde la entrada** y se calcula al leer.

**Lo que se retira de versiones anteriores:**
- el cron del corte (`flito-logistica-recogida-dia.cron.ts`), su candado y la variable `LOGISTICA_RECOGIDA_CORTE_CRON_ENABLED`, con sus entradas en `env.ts`, `.env.example` y `server.ts` del bloque 1;
- `hora_corte`, `corte_en`, `generada_por`, el estado `borrador` y el `UNIQUE(fecha)` de la recogida;
- «Armar ahora» (D5) y `POST /armar`, que se quedan sin propósito;
- el `origen` corte/arrastre, `esperado_desde` y `arrastrado_de_id` de los ítems;
- la OT `vencida`, `OtVencidaError` y la exclusión automática «por correo»;
- el documento «creado en el corte»;
- los tests `recogida-dia-corte.test.ts` y `recogida-dia-cron.test.ts`;
- las recomendaciones anteriores de P-A y P-B, que David cerró de otra forma:
  - la unión automática a la OT enviada (situación `se_suma`, «Nuevo» en la ruta y `nuevosVistos`);
  - el corte relativo por ambiente;
- **con la segunda tanda:**
  - «Quitar de hoy»: el tipo `quitar_hoy`, la columna `fecha` de las exclusiones y su único, la situación `quitado_hoy` y la regla «Quitar de hoy suma»;
  - la columna `fecha` de la recogida, y todo nombre «recogida del día» en el modelo y el código (`recogida_dia`, `recogida-dia`);
  - «Enviar todo lo pendiente»: el envío manda lo seleccionado;
  - la preasignación (`preasignado`) y la confirmación: `asignacion_confirmada_*`, `POST …/ots/confirmar-asignacion` y el aviso `recogida_enviada`;
  - `GET …/ots/:otId/mensajeros`, reemplazado por la lista por proveedor;
- **con la tercera tanda:**
  - el envío parcial: `omitidos` en la respuesta del envío, el 200 con `enviados: 0` y la regla «lo que cambió se omite uno a uno» en el envío (sigue en el lote);
  - el mensajero «por proveedor» como valor por defecto, las `excepciones` por OT y el 422 `MENSAJERO_REQUERIDO`: la petición trae una asignación explícita por OT;
  - `ultimoId`, reemplazado por `ultimo { id, usadoEn }`;
  - la constante `INCLUIR_MENSAJEROS_FLITO_EN_OT` y la pregunta [D1-FLITO];
- **con la cuarta tanda:**
  - la lectura de que «la OT enviada no cambia» también impedía sacarle documentos (supuesto 16 anterior): mientras la OT no empiece, se devuelven;
  - `motivo_liberacion` de la OT y su CHECK: el motivo vive en los ítems devueltos;
  - el estado de ítem `liberado`, que se parte en `devuelto` (lo devolvió Operaciones) y `reubicado` (lo recogió otro mensajero como extra);
  - `OtConRecogidosError`: liberar es devolver, y solo se devuelve de una OT `enviada`;
  - la rama aditiva de [CONFIRMA-LIDER] (migración con `asignacion_confirmada_*` y `POST …/ots/confirmar`).

**UI pedida por David** (§3.6 a §3.8):
- selección múltiple con acciones en lote: «Lo gestiona el cliente», «Llega por correo a FLIT» y «Volver a pendientes»;
- envío de la selección con «Mandar a recoger», eligiendo el mensajero en el mismo paso;
- en una recogida enviada, «Ver documentos» para devolver documentos a pendientes mientras su OT no empiece;
- filtros: compañía, OT, fecha de creación del trámite, organismo, tipo de documento y «Con alerta»;
- agrupar por compañía, por OT o sin agrupar.

Este documento define el contrato del lote, del envío (con su control de proveedor) y de la devolución, los filtros (en cliente o en servidor, según volumen) y el endpoint de mensajeros por proveedor.

**Decididas por David en la cuarta tanda**, todas con la recomendación del diseño. Las etiquetas siguen en el código, para encontrar cada regla con un grep:
- **[D6]** lo que llega por correo no cuenta en «Con alerta». Vive en `cuentaParaAlerta()`.
- **[CONFIRMA-LIDER]** no hay confirmación del líder. `otVisibleEnRuta()` se queda como el único punto que decide qué OT ve el mensajero: con él, una OT reasignada (D2) o liberada sale de la ruta sin otra regla.
- **[SIN-PROVEEDOR]** opción (a): los documentos de compañías con la logística encendida y sin proveedor quedan bloqueados, con contador y alerta, hasta que se les asigne proveedor en Parametrización. Vive en la rama `bloqueo = 'sin_proveedor'` de `poolHoy()`.

Las demás ([P-C], [OT-ABIERTA], Q2, Q4 y Q5) también están decididas; el detalle, en §15.

**Correcciones:**
- Las cifras eran incorrectas: son **11 tablas nuevas y 11 migraciones**.
- `flito_tramites.vehiculo_id` es NOT NULL, así que «sin vehículo» no puede ocurrir y se retira.
- La recepción por correo digita el costo **por compañía**, porque cada compañía es su propio tramo (§7.3).

**Qué cambió, sección por sección** (frente a la versión anterior de este archivo):
- **Reescritas:** §1.1, §3.1–3.8 (con §3.6.1 nueva), §3.12, §4.1, §5.1, §6, §7.1, §7.2, §8, §9.1, §11, §14 y §15.
- **Ajustadas:**
  - §5.2: novedad `recogido_excluido`.
  - §5.5: sin `recogida_enviada`; con `alerta_ot_abierta`.
  - §7.3: recepción por correo con llaves, costo por compañía y documento in-house.
  - §9.2, §9.3, §9.5, §10, §12 y §13.
- **Sin cambios:**
  - el precio, el cobro por trámite y los eventos → tramos (§3.9–3.11);
  - §4.2, §5.3, §5.4 y §7.4;
  - las letras (b)–(g) del ADR.

**Cuarta tanda (cierre de la ronda), secciones tocadas:** este encabezado y «Cambios», §1, §1.1, §2, §3.1, §3.2, §3.4–§3.8, §3.12, §4.1, §5.1, §7.1, §7.2, §8, §9.1, §9.2, §10, §11, §12, §13.2, §14 y §15 (cerrado). §6 no cambia: las columnas nuevas van en la misma migración del bloque 1, que todavía no se aplicó en ningún ambiente.

---

## 1. Contexto

| Pedido | Qué hay hoy | Brecha que cierra este diseño |
|---|---|---|
| Recogidas por OT | La LT nace al escanear (`flito-logistica.escaneo.ts:291`). «Pendiente de recogida» se deriva en consulta (`flito-logistica.consulta.ts:94-96`) | Lista derivada y continua de lo aprobado (§3.3). Cada envío de Operaciones es una recogida, con sus OT por organismo × proveedor. A una OT enviada no se le agrega nada, y hasta que empiece se le pueden devolver documentos a pendientes (§3.6) |
| Qué se recoge | `flito_logistica_documentos` ya admite `licencia_transito \| placa \| otro`, con único `(tramite_id, tipo)` y estado `generado`; solo se usa para la LT | Documentos esperados (LT, y placa cuando aplica), materializados al primer toque |
| Mensajero por OT | Mensajero por acta, al despachar | Se elige en el envío: uno para el lote, cambiable por OT, preseleccionado con el último usado. Solo puede ser del proveedor de la compañía de cada documento; si no, el servidor rechaza el envío entero |
| Mi ruta | `/mi-ruta` solo trae entregas (`consulta.ts:371-405`) | Paradas por OT con «La recogí» / «No estaba», escaneo opcional y extras |
| Días sin recoger | No existe | Días hábiles desde la entrada, con festivos; alerta desde 3 |
| Fletes | →cliente `logistica_cliente`, →FLIT `logistica_flit`, FLIT→cliente **$0** (`traslados.service.ts:207-212`) | Tramo con medio, concepto `logistica_flit_cliente`, costo digitado, cobro una vez por trámite |
| Recibir en FLIT y despachar | Firma dibujada (`ruta/LlegadaFlit.tsx`, `ModalDespacharActa.tsx`) | Botón con sesión (`acta_firmas.modo = 'sesion'`) |
| Avisos | `flito_avisos_usuario`, con un solo tipo (`solicitud_retirada`) | Tipos de logística, campana y bitácora; push al mensajero |
| Direcciones | El acta copia `clients.direccion` (`traslados.service.ts`, inserción del acta) | Libreta por compañía, copia al acta, vacío permitido |
| Histórico | ~4.499 aprobados viejos en «Pendiente de recogida» | Cierre registrado por migración, trazado y reversible, con una fecha fija igual en los tres ambientes (P-B) |

`flito_tramites.fecha_aprobacion` llega de FLIT en el sync (`flito-sync.service.ts:550`, `flit2-lectura.service.ts:381`). Ya tiene índices parciales (`idx_flito_tramites_compania_aprobacion`, `idx_flito_tramites_fecha_aprobacion`). La «fecha de creación del trámite» es `COALESCE(fecha_creacion_flit, created_at)`, la misma expresión de `idx_flito_tramites_inicio`.

### 1.1 Criterios de aceptación de la Épica → bloque → dónde se prueba

| # | AC (ADO) | Bloque | Prueba principal (P1) |
|---|---|---|---|
| AC1 | Con una recogida real (24 placas en Medellín, Envigado y Palmira), Operaciones arma, revisa y envía sin Excel | 1 | `recogida-envio.test.ts`. Los 24 trámites aprobados en 3 organismos aparecen solos, y uno se marca «Llega por correo» en lote. Se envían los 23 restantes con el mensajero del lote, y con otro de su proveedor para la OT de una compañía de otro proveedor, lo que crea 3 OT con su mensajero. Uno aprobado después queda por enviar y no se suma a la OT enviada. Un segundo envío el mismo día crea otra OT para el mismo organismo. E2E `flito-logistica-recogida.spec.ts` |
| AC2 | El mensajero completa una OT solo con «La recogí» / «No estaba» y la firma, sin escanear lo de la lista | 2 | `recogida-ruta.test.ts` (cierre sin escaneo) + E2E `flito-ruta-recogida.spec.ts` |
| AC3 | Lo no recogido aparece al día siguiente con su contador y alerta pasado el umbral | 1 + 2 (+5 aviso) | `recogida-pool.test.ts`: días hábiles, festivo y alerta desde 3. `recogida-ruta.test.ts`: «No estaba» vuelve a pendientes en el acto, con su contador |
| AC4 | LT in-house + placa gestionada: ambos destinos en la línea de tiempo y solo cobra la placa | 1 + 3 + 5 | `recogida-acciones.test.ts` (LT in-house y placa sigue esperada) + `tramos-cobro.test.ts` + `linea-tiempo-placa.test.ts` |
| AC5 | OT → FLIT → cliente por mensajero = tarifa FLIT + FLIT→cliente; en FLIT y paquetería = tarifa FLIT + costo | 3 | `tramos-precio.test.ts` (matriz origen × destino × medio, con vigencias) |
| AC6 | Enviar al cliente sin dirección no bloquea; con dirección, queda copiada en el viaje | 3 + 4 | `tramos-auto.test.ts` (dirección null) + `direcciones.test.ts` (copia inmutable) |
| AC7 | El mensajero recibe la notificación de una entrega programada sin tener FLITO abierto | 5 | `avisos-push-despacho.test.ts` (envío simulado) + evidencia real en DEV (iPhone con la PWA instalada y Android) |
| AC8 | Ningún paso interno pide dibujar firma a un usuario con sesión | 3 (+2) | `tramos-sesion.test.ts` (recepción y despacho sin imagen) + E2E |
| Ronda 2026-12-12 (sin AC en ADO) | Lote, envío con mensajero y control de proveedor, devolución a pendientes desde una recogida enviada, filtros y agrupación | 1 | `recogida-acciones.test.ts` (matriz acción × situación, omitidos) + `recogida-envio.test.ts` (asignación por OT, envío todo o nada, 422 con la lista de documentos de otro proveedor, deseleccionar, número del día) + `recogida-devolucion.test.ts` (devolver uno, devolver todos y anular, 409 con la OT iniciada) + E2E (filtrar, agrupar, seleccionar el grupo, aplicar, resolver un conflicto de proveedor, mandar a recoger, devolver un documento) |

**AC1 y AC3 de ADO quedaron desfasados con el cambio de modelo:** hablan de «arma» y de «al día siguiente». Los agentes no escriben Épicas, así que el texto lo actualiza el PO. Propuesta de redacción:
- **AC1:** «Con una recogida real (24 placas en Medellín, Envigado y Palmira), los trámites aprobados aparecen solos en "Hoy"; Operaciones revisa, filtra, ajusta en lote, elige el mensajero y envía sin Excel.»
- **AC3:** «Lo que el mensajero marca "No estaba" vuelve a "Hoy" en el acto, con su contador de días hábiles (lunes a viernes, sin festivos), y alerta desde 3 días.»

## 2. Alternativas y decisión

Las alternativas (2–4 por tema, con pros, contras, esfuerzo y riesgos) están en ADR-0062, letras (a)–(i). Resumen de lo elegido:

| Tema | Elegido |
|---|---|
| (a) Entrada, «Hoy» y recogidas | Lista derivada de un solo predicado; documento materializado al primer toque (`asegurarDocumentos`); contador de días hábiles calculado al leer; cada envío de Operaciones es una recogida con OT nuevas (organismo × proveedor), a las que no se agrega nada (P-A) y de las que se devuelven documentos hasta que empiezan (D2); mensajero elegido en el mismo paso, uno para el lote y cambiable por OT, con una asignación explícita por OT; un mensajero solo recoge documentos de compañías de su proveedor, y el envío es todo o nada (409/422 con ids opacos); lote parcial con omitidos; filtros en el cliente con respaldo en el servidor; candado transaccional del pool |
| (b) Tramos | `flito_logistica_traslados` + `medio`, transportadora, guía, costo y clave de evento. Precio por (origen, destino, medio); cobro una vez por trámite, con línea `incluido` |
| (c) In-house | Exclusión `in_house` + estado de documento `gestion_cliente` (reversible); acción en lote |
| (d) Eventos → viajes | En la transacción del servicio, con un núcleo de tramo compartido con el registro manual. Sin tarifa, la línea queda `sin_tarifa` (excepción) y el evento nunca falla |
| (e) Sesión | `acta_firmas.modo = 'sesion'` (sin imagen) + `audit()` con IP; cédula opcional para el firmante de la OT |
| (f) Push | `web-push`; envío posterior al commit con `SKIP LOCKED`; hosts de push permitidos; payload sin PII |
| (g) Direcciones | Libreta por compañía + copia al acta; vacío permitido |
| (h) Histórico | Tabla de cierres por trámite, llenada por migración con una fecha fija igual en los tres ambientes (P-B); reversible por lote o uno a uno |
| (i) Avisos | `flito_avisos_usuario` generalizado (referencias tipadas, `clave`, `push_estado`); destinatarios con `usuariosConFuncion()`; alertas desde un cron diario en días hábiles |

---

## 3. Dominio

### 3.1 Vocabulario

| Término | Qué es | Dónde vive |
|---|---|---|
| Pool de «Hoy» | Los documentos esperados que aún no se recogen: por enviar, en una OT abierta, excluidos recientes y bloqueados. Se deriva al leer | `flito-logistica-recogida.pool.ts` (consulta) |
| Documento esperado | La LT o la placa de un trámite en logística. Su llave es `(tramite_id, tipo)` hasta que se materializa | `flito_logistica_documentos` (desde el primer toque) |
| Recogida | Un envío de Operaciones, con su hora y su número del día: los documentos seleccionados, repartidos en OT, cada una con su mensajero. Puede haber varias al día. Estados `enviada` \| `anulada` (se quedó sin documentos; su número no se reutiliza) | `flito_logistica_recogidas` |
| OT (parada) | Organismo × proveedor de logística dentro de una recogida, con su mensajero. Después del envío no se le agrega nada; mientras esté `enviada`, se le pueden devolver documentos. Estados `enviada` → `iniciada` → `cerrada` \| `liberada` | `flito_logistica_recogida_ots` |
| Asignación | El mensajero de una OT en el envío: una por OT, explícita en la petición y siempre del proveedor de la OT | `asignaciones` del envío; `recogida_ots.mensajero_id` |
| Ítem | Un documento dentro de una OT. La LT y la placa de un trámite son ítems distintos. El que se devuelve a pendientes no se borra: queda `devuelto` | `flito_logistica_recogida_items` |
| Devolución | Sacar documentos de una OT `enviada` y devolverlos a pendientes. «Liberar OT» es devolverlos todos, con motivo | `flito-logistica-recogida.devolucion.ts` |
| Exclusión | «Lo gestiona el cliente» (in-house) o «Llega por correo a FLIT». Dura hasta que se revierte | `flito_logistica_recogida_exclusiones` |
| Festivo | Día no hábil que marca Operaciones | `flito_logistica_festivos` |
| Lote | Los documentos de una compañía al cerrar una OT, con su destino | `flito_logistica_recogida_lotes` (bloque 2) |
| Tramo | Un viaje: origen → destino + medio, con líneas por documento y precio congelado | `flito_logistica_traslados` + `…_traslado_lts` |
| Cierre histórico | Trámite viejo que la depuración sacó del pendiente | `flito_logistica_cierres_historicos` |

### 3.2 Estados del documento (Mermaid)

```mermaid
stateDiagram-v2
    state "Por enviar" as PorEnviar
    state "En OT (ítem esperado)" as EnOt
    state "Bloqueado (sin proveedor u organismo)" as Bloqueado
    state "Lo gestiona el cliente (gestion_cliente)" as InHouse
    state "Llega por correo" as PorCorreo
    state "Recogido" as Recogido
    state "En camino a FLIT (despachado)" as CaminoFlit
    state "En camino al cliente (despachado)" as CaminoCliente
    state "En FLIT (en_flit)" as EnFlit
    state "Entrega programada (en_acta)" as Programado
    state "Paquetería en tránsito (despachado)" as Paqueteria
    state "Entregado" as Entregado

    [*] --> PorEnviar: trámite aprobado, compañía con logística
    [*] --> Bloqueado: aprobado sin proveedor u organismo
    Bloqueado --> PorEnviar: se configura el dato
    PorEnviar --> EnOt: envío con mensajero, OT nueva
    EnOt --> Recogido: La recogí, escaneo opcional
    EnOt --> PorEnviar: No estaba, o devuelto por Operaciones, contador sigue
    PorEnviar --> InHouse: Lo gestiona el cliente con motivo
    InHouse --> PorEnviar: Volver a pendientes
    PorEnviar --> PorCorreo: Llega por correo con motivo, u organismo fuera de ruta
    PorCorreo --> PorEnviar: Volver a pendientes
    PorCorreo --> EnFlit: recepción en FLIT con costo
    Recogido --> CaminoCliente: cierre de OT, lote a cliente
    Recogido --> CaminoFlit: cierre de OT, lote a FLIT
    CaminoFlit --> EnFlit: Recibí todo, confirmación con sesión
    EnFlit --> Programado: Programar entrega con mensajero
    Programado --> CaminoCliente: despacho confirmado con sesión
    EnFlit --> Paqueteria: Enviar por paquetería
    EnFlit --> Entregado: Lo recoge el cliente o un tercero, nombre y firma
    CaminoCliente --> Entregado: firma del receptor
    Paqueteria --> Entregado: confirmación, ver Q4
    InHouse --> [*]
    Entregado --> [*]
```

Un documento que está en una OT no admite exclusiones: el lote no saca documentos de una OT (§3.7). Vuelve a pendientes si el mensajero marca «No estaba» o si Operaciones lo devuelve mientras la OT está `enviada` (también con «Liberar OT»), y sale en el siguiente envío.

Correspondencia con el enum `flito_logistica_doc_estado`. Se añade **un solo** valor: `gestion_cliente`.

| Situación | Fila en `flito_logistica_documentos` | Además |
|---|---|---|
| Por enviar · Bloqueado | Ninguna, o `generado` | Se deriva al leer. «Sin organismo» nunca tiene fila (columna NOT NULL) |
| En OT | `generado` | Ítem `esperado` en una OT `enviada` o `iniciada` |
| Llega por correo | Ninguna, o `generado` | Exclusión viva `por_correo`, u organismo con `logistica_en_ruta = false` (sin fila de exclusión) |
| Lo gestiona el cliente | **`gestion_cliente`** (nuevo) | Exclusión viva `in_house`; `acta_organismo_pendiente = false` |
| Recogido | `recogido` | Ítem `recogido` |
| En camino (a FLIT o al cliente) | `en_acta` → `despachado` (dos eventos en la misma transacción) | Tramo `en_ruta` |
| En FLIT | `en_flit` | Línea del tramo OT→FLIT `entregado` |
| Entrega programada | `en_acta` | Tramo FLIT→cliente `registrado` |
| Entregado | `entregado` | Firma del receptor o del tercero |

Transiciones nuevas en la máquina de estados (en `flito-logistica.ts` de shared-types y en `flito-logistica.base.ts`, donde viva hoy la tabla):
- `generado ↔ gestion_cliente`;
- `generado → en_flit`, solo por la recepción por correo (evento `recepcion_correo`). Un documento in-house que llega por correo hace `gestion_cliente → generado → en_flit` en la misma transacción (§7.3).

Las demás ya existen. Materializar un documento no es una transición: la fila nace en `generado`.

### 3.3 Entrada a la logística y documentos esperados

No hay corte ni cron de entrada. «Hoy» es una consulta: `poolHoy(filtros, alcance)`, en `flito-logistica-recogida.pool.ts`. Se apoya en los predicados de `flito-logistica.elegibilidad.ts`, que son la **única** definición de «entra a la logística»:

```sql
-- tramiteEnLogisticaSql: el trámite está en logística
t.compania_id IS NOT NULL
AND lower(t.flit_estado) = 'aprobado' AND NOT t.retenido          -- aprobadoSql (flito-logistica.aprobado.ts)
AND <TRAMITE_VIVO()>                                               -- shared/tramite-vigente.ts
AND c.logistica_autogestionable = false                            -- compañía con la logística habilitada
AND (c.logistica_habilitada_en IS NULL                             -- [P-C]
     OR COALESCE(t.fecha_aprobacion, t.created_at) >= c.logistica_habilitada_en)
AND NOT EXISTS (SELECT 1 FROM flito_logistica_cierres_historicos h
                WHERE h.tramite_id = t.id AND h.revertido_en IS NULL)

-- ltPendienteSql   (lt = LEFT JOIN documentos con tipo 'licencia_transito')
lt.id IS NULL OR lt.estado = 'generado'

-- placaPendienteSql (pl = LEFT JOIN documentos con tipo 'placa'; p = parámetros)
t.tipo_tramite = ANY (p.tipos_tramite_con_placa)
AND (pl.estado = 'generado'
     OR (pl.id IS NULL AND (lt.id IS NULL OR lt.estado = 'generado')))

-- fechaEntradaSql (GREATEST ignora los NULL en PostgreSQL)
GREATEST(COALESCE(t.fecha_aprobacion, t.created_at), c.logistica_habilitada_en)
```

**Reglas:**
- **Entrada.** Un documento entra en cuanto su trámite cumple `tramiteEnLogisticaSql` y el documento está pendiente. No hay evento de entrada: la siguiente lectura de «Hoy» ya lo trae.
- **[P-C]** `clients.logistica_habilitada_en` es nueva y vale NULL en las compañías existentes, lo que significa «sin restricción»: la depuración cubre su histórico. Se fija a `now()` cuando `logistica_autogestionable` pasa a `false`. La regla vive solo en `tramiteEnLogisticaSql` y en `fechaEntradaSql`.
- **Placa (Q1).** Se espera la placa si el tipo de trámite está en la lista. Hay dos casos:
  - la placa ya tiene fila en `generado`;
  - aún no tiene fila, y la LT del trámite sigue pendiente.

  Consecuencias:
  - Agregar un tipo a la lista alcanza a los trámites en curso, pero **no resucita** placas de trámites cuya licencia ya salió.
  - Quitar un tipo saca sus placas del pool sin borrar nada.
  - Una LT que se marca in-house deja su placa esperada (AC4), porque `asegurarDocumentos` materializa la placa hermana en el mismo toque.
- **Materialización al primer toque.** `asegurarDocumentos(tx, llaves)` vive en `flito-logistica.elegibilidad.ts` y es el único camino que crea documentos esperados.
  - Inserta en `generado`, con `ON CONFLICT (tramite_id, tipo) DO NOTHING`.
  - Copia del trámite y la compañía: organismo, compañía, NIT, vehículo y proveedor dueño (ADR-0039 §6.3).
  - Si se espera la placa hermana, la materializa también.
  - Devuelve el id de cada llave y las llaves que no se pueden materializar: un trámite sin organismo da `sin_datos`.
- **Quién llama a `asegurarDocumentos`:**
  - las acciones en lote;
  - el envío;
  - los extras;
  - la recepción por correo;
  - el escaneo: en el bloque 2, el escaneo adopta el `generado` en vez de chocar con el único de `escaneo.ts:298`.
- **Consola.** El filtro «Pendiente de recogida» de `flito-logistica.consulta.ts` pasa a usar `tramiteEnLogisticaSql` + `ltPendienteSql`. Así, «Hoy» y la consola cuentan lo mismo.
  - `danny` comprueba en el test de la consola que el conjunto solo pierde los cierres históricos y lo aprobado antes de `logistica_habilitada_en`.
  - Si el predicado actual difiere en algo más, entrega un `HANDOFF bloqueado` con el delta. No elige por su cuenta.

### 3.4 Contador de días hábiles

`flito-logistica.dias-habiles.ts` es un archivo nuevo, puro y sin BD, que recibe los festivos como `Set<string>`:
- `esDiaHabil(fecha)`: de lunes a viernes, y que no sea festivo.
- `diaEfectivo(fecha)`: el primer día hábil igual o posterior a la fecha de entrada, en hora de Bogotá.
- `diasHabiles(desde, hasta)`: cuántos días hábiles `d` cumplen `desde < d ≤ hasta`.
- `cuentaParaAlerta(situacion)` **[D6]**: `false` para `in_house` y para `por_correo` mientras David no diga otra cosa; `true` para el resto.

**Cálculo en `poolHoy`:**
- `dias = diasHabiles(diaEfectivo(fechaEntrada), hoy)`, donde `hoy` sale del reloj de Bogotá que ya usan los crons (`relojBogota`).
- `alerta = cuentaParaAlerta(situacion) && dias >= parametros.dias_alerta_sin_recoger`. El umbral vale 3 por defecto y es editable.
- Los festivos se leen una vez por petición: los del rango `[fecha de entrada más antigua, hoy]`, que son pocos.
- No se guarda ningún contador. Marcar o borrar un festivo corrige todos los contadores en la siguiente lectura.

**Ejemplo,** con el día de entrada en 0 y la alerta desde 3:

| Entra (hora de Bogotá) | Día efectivo | Lun | Mar | Mié | Jue | Vie |
|---|---|---|---|---|---|---|
| Lunes, 08:00 | Lunes | 0 | 1 | 2 | **3** | 4 |
| Sábado | Lunes siguiente | 0 | 1 | 2 | **3** | 4 |
| Viernes, con el lunes siguiente festivo | Viernes | 0 (festivo) | 1 | 2 | **3** | 4 |

**Reglas (D4):**
- El contador corre igual para todo lo pendiente. Las únicas excepciones de «Con alerta» son las de `cuentaParaAlerta`.
- «No estaba» y la devolución a pendientes (también con «Liberar OT») no reinician el contador: sale siempre de la entrada.
- Si un trámite está aprobado pero no trae `fecha_aprobacion`, cuenta desde `created_at`. Eso sobrecuenta: el error queda a la vista, no escondido (§14).

### 3.5 Situaciones en «Hoy»

`poolHoy` devuelve una fila por documento esperado, con su situación. Se evalúan en este orden y gana la primera que aplica:

| Orden | Situación | Cuándo | ¿Se puede enviar? |
|---|---|---|---|
| 1 | `in_house` | Documento `gestion_cliente` con exclusión `in_house` viva. Sin filtro, «Hoy» lo muestra durante los 30 días siguientes a marcarlo; después sale con el filtro de situación `in_house` (§7.1) y en la consola. Se revierte mientras siga pendiente, sin límite de tiempo (§3.7) | No |
| 2 | `en_ot` | Ítem `esperado` en una OT `enviada` o `iniciada`. Se muestran la OT, el número y la hora de su recogida, su estado y el mensajero | Ya salió. A su OT no se le agrega nada; mientras esté `enviada`, se puede devolver a pendientes (§3.6) |
| 3 | `por_correo` | Exclusión `por_correo` viva | No: lo recibe FLIT (bloque 3) |
| 4 | `bloqueado` | `bloqueo = 'sin_organismo'` (el trámite no tiene organismo) o `'sin_proveedor'` (la compañía tiene la logística encendida y no tiene proveedor de logística) | No. Con `sin_proveedor`, ningún mensajero puede recogerlo (regla de las 17:40) hasta que la compañía tenga proveedor [SIN-PROVEEDOR] |
| 5 | `por_correo` (derivado) | El organismo tiene `logistica_en_ruta = false`. No hay fila de exclusión | No |
| 6 | `por_enviar` | Todo lo demás: lo que no se seleccionó en envíos anteriores, lo aprobado después del último envío (P-A) y lo que volvió por «No estaba» o porque Operaciones lo devolvió de una recogida (también con «Liberar OT») | Sí, con un mensajero del proveedor de su compañía (§3.6) |

**«Con alerta»** cubre las filas con `alerta = true`, que son todas las situaciones salvo `in_house` y, por [D6], `por_correo`. Los bloqueados sí alertan: son trabajo pendiente que nadie puede mover.

### 3.6 Recogidas, OT y mensajero (D1, D2, P-A, segunda a cuarta tanda)

**Una recogida es un envío.** Operaciones selecciona documentos en «Hoy» y los envía. Cada envío:
- es una fila de `flito_logistica_recogidas`, con su hora (`enviada_en`), su número del día (`numero`: «Recogida 3») y quién lo hizo;
- crea sus propias OT, una por organismo × proveedor entre lo seleccionado;
- lleva el mensajero de cada OT, elegido en el mismo paso.

Puede haber N envíos al día, y un organismo puede tener varias OT el mismo día, de envíos distintos. Ningún único limita cuántas recogidas hay en un día (§5.1): cada envío toma el siguiente número del día, que nunca se reutiliza.

**Estados de la OT:**

| Estado | Cómo se llega | Qué se puede hacer |
|---|---|---|
| `enviada` | La crea el envío, ya con su mensajero | Cambiar el mensajero (D2). Devolver documentos a pendientes, sueltos o todos con «Liberar OT» (D2). **No** se le agrega nada (P-A) |
| `iniciada` | Con la primera escritura del mensajero (marcar, extra o cerrar), que fija `iniciada_en`. Llega con el bloque 2 | Marcar, extras y cerrar. **No** se cambia el mensajero ni se devuelven documentos (409) |
| `cerrada` | Cierre del mensajero, con firma y lotes (bloque 2) | Nada |
| `liberada` | Se queda sin documentos vigentes por una devolución: «Liberar OT», con motivo, o la del último documento | Nada. Sus ítems quedan `devuelto` y sus documentos, pendientes |

**Estados de la recogida.** Nace `enviada` y pasa a `anulada` cuando se queda sin documentos vigentes, es decir, cuando todas sus OT quedan `liberada`. Una OT `cerrada` conserva sus documentos, así que su recogida no se anula. La anulada se sigue viendo en el día, sin acciones, y su número no se reutiliza: el siguiente envío toma el siguiente.

**La regla de las 17:40.** David: «un mensajero solo puede recoger documentos de compañías asignadas a su proveedor, y el envío lo debe controlar».
- Para la OT, el proveedor de un documento es el proveedor **vigente** de su compañía (`clients.flito_proveedor_logistica_id`), el mismo que estampa `asegurarDocumentos` (ADR-0039 §6.3).
- Como OT = organismo × proveedor, todos los documentos de una OT comparten proveedor. Por eso basta un mensajero por OT, y la regla se cumple si ese mensajero es de ese proveedor.
- Los mensajeros propios de FLITO no tienen proveedor, así que no toman OT de recogida. R13 (despachar actas) no cambia.

**La asignación es por OT, no por documento** (ADR-0062 a.5, AS1).
- **Una OT nunca tiene dos mensajeros.** El contrato lleva una asignación por par organismo × proveedor, y responde 400 si un par se repite.
- «Elegir otro mensajero para ese registro» cambia el mensajero de su OT, es decir, de todos los registros seleccionados del mismo organismo y proveedor en este envío. La modal lo dice así.
- Para repartir un organismo entre dos mensajeros del mismo proveedor, se hacen dos envíos.
- La asignación por documento se descartó porque permitiría dos mensajeros en una OT. Impedirlo exigiría otra regla y otro error, o partir la OT.

**La modal del envío** es un solo paso. La forma es de `adiris`; el contrato es este:
1. **Mensajero del lote.** Un selector con los mensajeros de los proveedores de la selección, cada uno con su proveedor a la vista.
   - Las listas salen de `GET …/recogida/proveedores/:proveedorId/mensajeros`, con una lectura por cada proveedor de la selección (son pocos).
   - Se preselecciona el `ultimo` más reciente (el de mayor `usadoEn`) entre esos proveedores.
2. **OT a crear.** `otsDelEnvio()` arma en el cliente las OT de lo seleccionado: su par, cuántos documentos lleva y su mensajero. Por defecto, cada OT toma el mensajero del lote.
   - Como excepción, el mensajero de una OT se puede cambiar también por otro **del mismo proveedor** (decisión de David, cuarta tanda). El contrato ya lo admitía: cada OT trae su asignación.
   - **Acción de grupo** (decisión de David, cuarta tanda): elegir un mensajero de un proveedor para todas las OT marcadas de ese proveedor. Es solo UI: termina en una asignación por OT, y el contrato no cambia.
3. **Conflictos.** Si el proveedor de una OT no es el del mensajero del lote, la OT queda **en conflicto**: sus registros no pueden ir con ese mensajero. Para cada una, la modal ofrece dos salidas:
   - **elegir un mensajero de ese proveedor** para la OT, preseleccionado con el `ultimo` de ese proveedor;
   - **no enviar esos registros**, que los deselecciona.

   Deseleccionar solo parte de los registros no resuelve el conflicto: mientras a la OT le quede alguno, sigue necesitando un mensajero de su proveedor.
4. **«Mandar a recoger (N)»** se habilita solo cuando todas las OT tienen un mensajero de su proveedor. Es el texto que fijó David, para el botón de la barra que abre la modal y para el que confirma dentro de ella.
   - La UI arma `asignaciones` con una entrada por OT (`cuerpoDelEnvio()`).
   - El servidor nunca completa una asignación que falte.
5. **Proveedor sin mensajeros asignables.** Su OT queda en conflicto y sin opciones de mensajero. La única salida es deseleccionar sus registros (§13.7).

**Descartar es no seleccionar** (aclaración de David). No hay acción de quitar.
- Lo no seleccionado no viaja en el POST y sigue `por_enviar`, con su contador, como estaba.
- No lleva ruta, estado, bitácora ni `audit()` propios.
- Sale en el siguiente envío que lo incluya.

**El envío** (`flito-logistica-recogida.envio.ts`, `POST …/recogida/envios`) es **todo o nada**: crea la recogida con todo lo pedido, o no crea nada. Todo ocurre en una sola transacción, en este orden:
1. **Forma** (Zod `.strict()`).
   - Límites: 1–500 documentos y 1–100 asignaciones.
   - Los documentos duplicados se quitan.
   - Un par repetido en `asignaciones` responde 400.
2. **R14, antes de bloquear nada.** Cada mensajero distinto de `asignaciones` pasa por `proveedoresDeMensajeros()` (§3.6.1).
   - Si uno no es asignable, responde 422 `MENSAJERO_NO_ASIGNABLE`.
   - El mensaje es el mismo para todos los casos, como hoy.
3. **Candado del pool** (§3.12) y clasificación de lo seleccionado con `poolHoy({ tramiteIds })`. Si algún documento no está `por_enviar`, responde **409 `DOCUMENTOS_NO_ENVIABLES`**.
   - El cuerpo lleva `{ documentos: [{ tramiteId, tipoDocumento, motivo }] }`.
   - `motivo` es uno de `en_ot`, `ya_excluido`, `organismo_fuera_de_ruta`, `bloqueado`, `sin_datos` o `no_pendiente`.
4. **Materialización y bloqueo de documentos.**
   - `asegurarDocumentos` sobre lo pedido.
   - Bloqueo de los documentos con `ORDER BY id FOR UPDATE`.
   - Nueva verificación: sin exclusión viva y sin ítem `esperado`. Si uno cambió, responde el mismo 409.
5. **Proveedor vigente, bajo bloqueo.**
   - `bloquearCompaniasDeDocumentos` da el proveedor actual de cada compañía, en el orden de §3.12.
   - Cada documento va a su par: su organismo × el proveedor vigente de su compañía.
6. **Validación de proveedor** con `conflictosDeProveedor`, una función pura. Un documento está en conflicto en dos casos:
   - su par no tiene asignación;
   - el mensajero asignado no es de ese proveedor: su `proveedorId` es otro, o es `null` porque es de FLITO.

   Si hay alguno, responde **422 `MENSAJERO_DE_OTRO_PROVEEDOR`**.
   - El cuerpo lleva `{ documentos: [{ tramiteId, tipoDocumento, proveedorLogisticaId }] }`.
   - `proveedorLogisticaId` es el proveedor que necesita el documento.
7. **Alineación del proveedor estampado.** `pasarAlProveedorVigente(tx, documentoIds)` alinea los `generado` con el proveedor vigente (ADR-0039).
   - Así, el cierre de la OT no choca después con `LT_DE_OTRO_PROVEEDOR`.
   - La función ya salta `entregado` y los documentos con acta abierta.
8. **Recogida y OT.** Inserta la recogida, con su número del día (1 + el mayor del día, contando las anuladas) y `enviada_en = clock_timestamp()`, los dos ya bajo el candado del pool. Después, una OT por par, en `enviada`, con `mensajero_id`, `asignado_por_id` (quien envía) y `asignado_en`.
   - Las asignaciones de pares sin documentos en el envío se ignoran.
9. **Ítems.** Inserta un ítem por documento, con `origen = 'envio'`.
   - La LT y la placa de un trámite son ítems distintos de la misma OT.
   - El único parcial `(documento_id) WHERE estado = 'esperado'` impide que un documento quede en dos OT.
10. **Traza.** Deja un evento por documento en la bitácora (`enviado_a_ot`) y un solo `audit()` con conteos e ids.
11. **Respuesta.** Responde **201** con `EnvioRecogidaDto` (§7.1).
    - Bloque 5: aviso `ot_asignada` (campana + push) a cada mensajero, después del commit.

Cualquier error de los pasos 1 a 6 deja la transacción sin efecto. No se crea la recogida, ni OT, ni ítems, ni documentos materializados, y nada cambia en «Hoy».

**Códigos y precedentes del módulo** (`flito-logistica-traslados.errors.ts` y `flito-logistica.mensajeros.ts`):
- **422 = lo que la petición pide no se puede.** `MENSAJERO_DE_OTRO_PROVEEDOR` sigue a dos precedentes: `TRASLADO_COMPANIA_MIXTA` (422 con la lista de ids) y `MENSAJERO_NO_ASIGNABLE` (422). El mensajero elegido no sirve para esos documentos.
- **409 = los datos cambiaron.** `DOCUMENTOS_NO_ENVIABLES` sigue a `LT_YA_EN_TRASLADO` (409 con la lista de ids).
- **`LT_DE_OTRO_PROVEEDOR` (409) no se reutiliza.** Describe un estado: el proveedor estampado de un documento difiere del de su compañía. El conflicto del envío es de entrada: la elección del mensajero.
- **Las listas usan la llave `{ tramiteId, tipoDocumento }`**, no `documentoIds`, porque lo pedido puede no estar materializado. Son ids opacos: ni placa, ni nombres, ni NIT.
- **Si hay a la vez documentos que cambiaron y conflictos de proveedor, gana el 409.** Primero se recarga y después se corrige el mensajero.

**Nunca se confía en la validación del cliente.** La modal evita casi todos los 422, pero el servidor revalida cada documento contra el proveedor vigente, bajo bloqueo. Eso cubre dos casos:
- una compañía que cambió de proveedor entre la lectura y el envío;
- una petición armada a mano.

**Qué hace la UI con cada respuesta:**
- **409:** recarga «Hoy» y deselecciona lo que ya no está `por_enviar`. Dice en lenguaje de negocio qué pasó (por ejemplo, «3 ya salieron en otra recogida») y deja la modal abierta para reenviar.
- **422 `MENSAJERO_DE_OTRO_PROVEEDOR`:** recarga «Hoy», por si cambió un proveedor. Marca en conflicto las OT de los documentos listados y bloquea «Mandar a recoger» hasta que se resuelvan, como en el punto 3 de la modal.
- **422 `MENSAJERO_NO_ASIGNABLE`:** recarga las listas de mensajeros y pide elegir de nuevo.

**Duplicados.**
- Con `Idempotency-Key`, un doble clic devuelve la misma respuesta 201 (`flito_logistica_idempotencia`).
- Sin ella, el segundo envío encuentra los documentos ya en una OT y responde 409 (`en_ot`).

#### 3.6.1 Mensajeros por proveedor y R14

Todo vive en `flito-logistica.mensajeros.ts`, sobre las funciones privadas `candidatos` y `esAsignable` que ya usa R14. Así, la regla de «quién es mensajero» sigue siendo una sola.

| Función | Qué hace | Quién la usa |
|---|---|---|
| `mensajerosParaOt(alcance, proveedorId)` (nueva) | `mensajerosAsignables(alcance, proveedorId)` filtrado a los mensajeros de ese proveedor. Deja fuera a los de FLITO, que R13 sí admite en las actas | `GET …/proveedores/:proveedorId/mensajeros` |
| `proveedoresDeMensajeros(exec, ids, alcance)` (nueva) | R14 sin acta a la vista (`esAsignable(m, alcance, undefined)`) para cada id. Devuelve `Map<id, proveedorId \| null>`, o lanza `MensajeroNoAsignableError` | El envío (paso 2) y `exigirMensajeroDeOt` |
| `exigirMensajeroDeOt(exec, mensajeroId, alcance, proveedorId)` (nueva) | R14, como arriba, y además que el proveedor del mensajero sea el de la OT. Si no lo es, lanza `MensajeroDeOtroProveedorError` (422, sin lista: la OT va en el path) | Cambio de mensajero (D2) |

- **El envío no llama a `exigirMensajeroAsignable(…, P)`.** Con un proveedor P, ese helper responde el 422 genérico ante un mensajero de otro proveedor, y el envío no podría devolver la lista de documentos en conflicto.
- **R14 sigue corriendo en todo camino que fija un mensajero**, con la misma regla.
- **`MensajeroDeOtroProveedorError`** vive junto a `MensajeroNoAsignableError`, con una lista opcional de documentos.
- **Usuario de un proveedor:** `esAsignable` ya le limita los mensajeros a los suyos. Un mensajero de otro proveedor falla R14 con el mensaje genérico, sin revelar a quién pertenece.

**Preselección (`ultimo`):**
- Es el `mensajero_id` de la OT de ese proveedor con el `asignado_en` más reciente, por el índice `idx_flito_log_rec_ots_proveedor_reciente`. Cuenta los cambios de mensajero (D2), no solo los envíos.
- Solo se ofrece si el mensajero sigue en `mensajerosParaOt`. Si no, `ultimo` es `null`.
- `usadoEn` deja que la modal elija, entre varios proveedores, el mensajero del lote usado más recientemente.

**Cambiar el mensajero (D2).** `PUT …/recogida/ots/:otId/mensajero { mensajeroId, version }`, con `logistica.recogida.asignar`:
- bloquea la OT (`FOR UPDATE`), sin el candado del pool;
- exige la OT en `enviada` y la `version` vigente;
- valida con `exigirMensajeroDeOt` (R14 + mismo proveedor);
- registra `asignado_por_id` y `asignado_en`, sube la `version` y deja `audit()`;
- bloque 5: aviso `ot_asignada` al mensajero nuevo.

El mensajero anterior deja de ver la OT. Si tenía escrituras en cola, reciben 409 `OtReasignadaError`.

**«Cambiar mensajero» en la UI** (maqueta v2). Abre la misma modal del envío, sobre los documentos vigentes de la recogida, con «Guardar cambios»:
- lo que se desmarca ahí se devuelve a pendientes, con la devolución (abajo);
- cada OT que cambió de mensajero y sigue con documentos va con su `PUT …/mensajero`;
- primero va la devolución y después los cambios de mensajero. No es atómico: si falla un paso, la UI recarga y dice qué quedó guardado (supuesto 24).

**Sin confirmación del líder [CONFIRMA-LIDER]** (decidido por David). El mensajero ve la OT en su ruta en cuanto se envía.
- La regla vive en un solo predicado, `otVisibleEnRuta()`, en `flito-logistica-recogida.ruta.ts`: es su mensajero, y la OT está `enviada` o `iniciada`.
- Se conserva como punto único porque lo usan «Mi ruta» y las escrituras del mensajero, y con él una OT reasignada (D2) o liberada sale de la ruta sin otra regla.

**Lo no enviado y lo aprobado después (P-A, cerrada).** David: «Operaciones siempre debe mandar el listado de lo que se debe recoger, cuando esto pase, se debe encolar para mandar a la siguiente recogida».
- Lo que no se seleccionó y lo que se aprueba después de un envío quedan en «Hoy» como `por_enviar`, con su contador. Salen en el siguiente envío, que puede ser el mismo día.
- No hay unión automática a la OT enviada ni botón especial.
- **A la OT enviada no se le agrega nada.** Sacarle documentos sí se puede mientras esté `enviada`, con la devolución (abajo). Las acciones en lote no sacan documentos de una OT (§3.7).
- Un documento solo entra a una OT ya enviada por el hecho físico, y lo produce el mensajero, no Operaciones: el extra (§7.2), que además saca el documento de la OT donde se esperaba (`reubicado`).

**Devolver a pendientes y «Liberar OT»** (D2, cuarta tanda). David: «cambiar la recogida después de enviar se puede hasta que el mensajero empiece ese organismo». Vive en `flito-logistica-recogida.devolucion.ts` (`devolverDocumentos`), con `logistica.recogida.operar`, y tiene dos entradas:
- `POST …/recogida/devoluciones { documentos, motivo? }`: documentos sueltos, uno o varios y de una o varias OT, desde «Ver documentos» de una recogida enviada. El motivo es opcional.
- `POST …/recogida/ots/:otId/liberar { motivo }`: todos los documentos vigentes de esa OT. El motivo es obligatorio.

La operación es **todo o nada**, en una sola transacción:
1. **Forma** (Zod `.strict()`): 1–500 llaves, sin duplicados; motivo `trim`, 1–300.
2. **Candado del pool** (§3.12) y bloqueo de las OT de los documentos, `ORDER BY id FOR UPDATE`.
3. **Verificación.** Cada documento debe tener su ítem `esperado` en una OT `enviada`. Si no, responde **409 `DOCUMENTOS_NO_DEVOLVIBLES`** con `{ documentos: [{ tramiteId, tipoDocumento, motivo }] }`, y `motivo` es uno de:
   - `ot_iniciada`: el mensajero ya empezó esa OT (bloque 2);
   - `ot_cerrada`: el mensajero ya la cerró (bloque 2);
   - `no_en_ot`: no está esperado en ninguna OT. Cubre el segundo clic sobre un documento ya devuelto.

   «Liberar OT» responde en cambio `OtIniciadaError`, `OtCerradaError` u `OtLiberadaError` (409), porque la OT va en el path.
4. **Ítems.** Cada ítem pasa a `devuelto`, con `devuelto_en`, `devuelto_por_id` y el motivo, si lo hay. No se borra. El documento vuelve a `por_enviar` con su contador, que no se reinicia.
5. **Cascada.** Una OT que se queda sin documentos vigentes pasa a `liberada` (`liberada_en`, `liberada_por_id`). Una recogida cuyas OT quedan todas `liberada` pasa a `anulada` (`anulada_en`, `anulada_por_id`), y su número del día no se reutiliza.
6. **Traza.** Un evento `devuelto_de_ot` por documento en la bitácora y un solo `audit()` con conteos e ids.
7. **Respuesta 200** `DevolucionDto { devueltos, otsLiberadas, recogidasAnuladas }`.

- **En el bloque 1 siempre se puede:** la OT pasa a `iniciada` con la primera escritura del mensajero, que llega con el bloque 2. El 409 `ot_iniciada` se prueba con una OT de fixture.
- **El mensajero no recibe aviso.** El documento sale de su ruta, y si la OT quedó liberada, también la OT (`otVisibleEnRuta`). Una escritura suya en cola sobre un ítem devuelto recibe 409 (bloque 2, §7.2).
- **Una OT `iniciada` que nadie termina** la cierra el mensajero, o quien tenga `operar_ajenas`, desde «Mi ruta», como hoy. Ya no se libera.
- **[OT-ABIERTA]**, decidida por David: sin corte, una OT que nadie trabaja retendría sus documentos. Hay alerta desde el día hábil siguiente (bloque 5) y la liberación es manual, con motivo. No hay liberación automática.

### 3.7 Acciones en lote

`POST /api/flito/logistica/recogida/documentos/acciones` (en `flito-logistica-recogida.acciones.ts`). Lo pidió David: las acciones que hay por documento, aplicadas a una selección. «Quitar de hoy» ya no existe. Se aplica lo que se puede, y lo demás vuelve como omitido (ADR-0062 L1). El envío no sigue esta regla: es todo o nada (§3.6).

**Cuerpo** (Zod `.strict()`):

| Campo | Regla |
|---|---|
| `accion` | `'in_house' \| 'por_correo' \| 'volver_a_pendientes'` |
| `documentos` | Entre 1 y 500 de `{ tramiteId: uuid, tipoDocumento: 'licencia_transito' \| 'placa' }`. Los duplicados se quitan en el servidor |
| `motivo` | `trim`, 1–300. **Obligatorio** en `in_house` y `por_correo`; si falta, 400 `MOTIVO_REQUERIDO`. En `volver_a_pendientes` es opcional y se guarda como `motivo_reversion` |

`volver_a_pendientes` es el nombre en el contrato. La etiqueta de la UI la fija `adiris`; David la llamó «Volver a la ruta de hoy».

**Errores para toda la petición:**
- 400 por la forma;
- 403 desde las guardas (`soloSinEnlace()` + `logistica.recogida.operar`);
- 429 por el limitador.

Todo lo demás es **por documento**.

**Qué hace cada acción según la situación.** Una celda con texto en código es un motivo de omisión:

| Situación \ acción | Lo gestiona el cliente | Llega por correo | Volver a pendientes |
|---|---|---|---|
| Por enviar | Aplica | Aplica | `sin_exclusion` |
| En una OT (`enviada` o `iniciada`) | `en_ot` | `en_ot` | `en_ot` |
| Por correo (exclusión) | `ya_excluido` | `ya_excluido` | Aplica |
| Por correo (organismo fuera de ruta) | Aplica | `ya_excluido` | `organismo_fuera_de_ruta` |
| Lo gestiona el cliente | `ya_excluido` | `ya_excluido` | Aplica: `gestion_cliente` → `generado`, `acta_organismo_pendiente = true` |
| Bloqueado sin proveedor | Aplica | Aplica | `sin_exclusion` |
| Bloqueado sin organismo | `sin_datos` | `sin_datos` | `sin_exclusion` |
| Fuera del pool (recogido, trámite no vigente o desconocido) | `no_pendiente` | `no_pendiente` | `no_pendiente` |

- La fila «En una OT»: el lote no saca documentos de una OT. Eso lo hace la devolución, desde «Ver documentos» de la recogida y solo con la OT `enviada` (§3.6). Por eso «Volver a pendientes» responde `en_ot` sobre un documento en una OT, y la UI remite a «Ver documentos».
- «Volver a pendientes» revierte la exclusión viva del documento (hay una como máximo). El documento vuelve a `por_enviar` y sale en el siguiente envío.
- **Sin límite de tiempo** (David, cuarta tanda): «Lo gestiona el cliente» se deshace mientras el documento siga pendiente. La clasificación del lote no aplica la ventana de 30 días de «Hoy», que solo decide qué se ve sin filtrar (§3.5).
- Para pasar un documento de «por correo» a in-house, primero se vuelve a pendientes.
- «Lo gestiona el cliente» apaga `acta_organismo_pendiente` y pasa el documento a `gestion_cliente`.

**Transacción:**
1. Candado del pool (§3.12).
2. `poolHoy({ tramiteIds })` acotado a las llaves, para clasificar.
3. `asegurarDocumentos` sobre las aplicables.
4. Bloqueo de los documentos, `ORDER BY id FOR UPDATE`. El lote no toca OT ni ítems.
5. Nueva verificación bajo bloqueo. Un documento que el escaneo movió mientras tanto pasa a `no_pendiente`; uno que entró a una OT, a `en_ot`.
6. Aplicar.
7. Un evento por documento en la bitácora (`exclusion_creada` o `exclusion_revertida`, con tipo y motivo).
8. Un solo `audit()` con la acción, `aplicados` y `omitidos` (conteos e ids, sin placas).

**Respuesta 200:**

```
{ aplicados: number,
  omitidos: [{ tramiteId, tipoDocumento,
               motivo: 'no_pendiente' | 'ya_excluido' | 'sin_exclusion' | 'en_ot'
                     | 'sin_datos' | 'organismo_fuera_de_ruta' }] }
```

La UI dice «Se aplicó a 22. No aplica a 2:», con el motivo en lenguaje de negocio, y recarga «Hoy».

### 3.8 Filtros, agrupación y selección

- **Volumen esperado:** tras la depuración, decenas a cientos de documentos por día, más lo que no se recogió. Por eso el filtrado y la agrupación son **en el cliente**, sobre el pool completo que trae `GET …/recogida/hoy`.
  - Son funciones puras en `apps/web/src/lib/recogidaHoy.ts`:
    - `filtrarHoy`;
    - `agruparHoy`;
    - `accionesAplicables`;
    - `otsDelEnvio`, que arma la vista previa de la modal: las OT de lo seleccionado, con su proveedor, su mensajero y si están en conflicto (§3.6);
    - `cuerpoDelEnvio`, que arma `EnvioCuerpo` con una asignación por OT.
- **Tope de la lectura:** `MAX_POOL_HOY = 2000`.
  - Si se supera, la respuesta trae `truncado: true` y los 2.000 con más días.
  - Las `cifras` y las `facetas` se calculan siempre sobre el pool **completo**.
  - Con `truncado`, la UI muestra un aviso de página y aplica los filtros con `POST …/recogida/hoy/buscar`, que usa el mismo servicio con los filtros en el body (§7.1).
- **Filtros:**
  - compañía (varias);
  - OT: por par organismo × proveedor, o una OT concreta de un envío (varias);
  - fecha de creación del trámite (`COALESCE(fecha_creacion_flit, created_at)`, desde y hasta);
  - organismo (varios);
  - tipo de documento;
  - «Con alerta».
  - Opcional: situación, que la UI puede usar como atajo desde las cifras. Lo decide `adiris`.
- **Agrupar por:**
  - **compañía**;
  - **OT:**
    - lo enviado, por cada OT, con la hora de su recogida y su mensajero;
    - lo demás, por el par al que iría («<organismo> · <proveedor>»);
    - lo que no tiene par (sin organismo o sin proveedor), en «Sin OT»;
  - **ninguna**.
- **Selección:** por fila, por grupo o «todo lo filtrado», con un máximo de 500. Si se pasa, la UI lo impide con un mensaje.
  - La barra muestra «Mandar a recoger (N)», la acción primaria, que abre la modal del envío.
  - También muestra las tres acciones en lote, cada una con «aplica a N de M», calculado con `accionesAplicables(situacion)`.
  - **Deseleccionar es la forma de dejar algo para otro envío.** No hay acción de quitar (§3.6).
  - **El servidor es la fuente de verdad.**
    - En el lote, lo que cambió entre la lectura y la acción vuelve en `omitidos`.
    - En el envío, el servidor rechaza todo (409 o 422), y la UI recarga y ajusta la selección (§3.6).

### 3.9 Precio por (origen, destino, medio)

`precioTrasladoDe(companiaId, { origen, destino, medio, costo }, enFecha)`, en `flito-logistica-precios.ts`, devuelve `{ concepto, valor, vigenciaId } | null`:

| Origen → destino | Medio | Concepto de la línea | Valor |
|---|---|---|---|
| organismo → cliente | mensajero | `logistica_cliente` | Tarifa vigente (`tarifaDe`) |
| organismo → FLIT | mensajero | `logistica_flit` | Tarifa vigente |
| organismo → FLIT | correo_externo | `costo_externo` | Costo digitado al recibir, por compañía (decisión 16) |
| FLIT → cliente | mensajero | **`logistica_flit_cliente`** (nuevo) | Tarifa vigente (decisión 12; ya no $0) |
| FLIT → cliente | paqueteria | `costo_externo` | Costo digitado (decisión 14) |
| FLIT → cliente | tercero | `sin_cobro` | 0 |
| Cualquier tramo con tarifa | — | `sin_tarifa` | `null` si no hay vigencia. Solo en el camino **automático**: el manual conserva su 422 |

Las líneas existentes no se tocan: `logistica_*` y `legado` siguen igual, y los $0 FLIT→cliente ya registrados quedan como están.

### 3.10 Cobro una vez por trámite (decisión 13)

- Dentro de un tramo, las líneas se ordenan por trámite: LT antes que placa, luego `documento_id`.
- La primera línea de cada trámite lleva el precio. Las demás llevan `precio = 0`, `concepto_precio = 'incluido'` y `cobra_en_linea_id` (la línea que cobra).
- **Traslado del cobro.** Se dispara si se anula o se devuelve la línea que cobra (`anularTraslado`, `devolverTraslado`, entrega parcial) y queda viva otra del mismo trámite en ese tramo.
  - Esa otra línea recibe el mismo `precio`, `concepto_precio` y `tarifa_vigencia_id`, y deja de ser `incluido`.
  - Es un traslado del cobro, no un recálculo.
  - Queda un evento `cobro_trasladado` en la bitácora de los dos documentos.
- **AC4:** con la LT in-house, el tramo solo tiene la línea de la placa, así que cobra una sola vez: «solo la placa».

### 3.11 Eventos → tramos y actas

Todo pasa por `flito-logistica-traslados.nucleo.ts`:

`crearTramo(tx, { companiaId, origen, destino, medio, documentos, mensajeroId|null, evento: { origen, ref }, motivos, direccion, costo, transportadora, guia, estadoInicial })`

El núcleo hace, en este orden:
- congela el precio y aplica el cobro por trámite;
- estampa el proveedor;
- crea el traslado, sus líneas, el acta (punto `flit` o `cliente`) y las líneas del acta;
- mueve los documentos;
- escribe la bitácora.

Lo usan tanto `registrarTraslado` (manual) como el camino automático.

| Evento | Quién | Tramo creado | Estado inicial | Precio | Firma | Avisos (bloque 5) |
|---|---|---|---|---|---|---|
| Cerrar OT | Mensajero (PWA) | Uno por lote: organismo → `destino` del lote, medio mensajero, `evento = cierre_ot/<otId>` | `en_ruta` (documentos `en_acta` → `despachado`) | `logistica_cliente` / `logistica_flit` | Persona de la OT: nombre + firma, sin cédula (actas de organismo por compañía) | Operaciones y líder |
| Recibir en FLIT | Usuario FLIT (sesión) | Ninguno: cierra los tramos OT→FLIT `en_ruta` | Líneas `entregado`, documentos `en_flit` | — | `modo = 'sesion'`, rol `recibe` | Operaciones y proveedor |
| Recibir por correo | Usuario FLIT (sesión) | Uno **por compañía**: organismo → FLIT, medio `correo_externo`, `evento = recepcion_correo` | Nace y cierra `entregado` (documentos `generado` → `en_flit`) | `costo_externo` = costo digitado de esa compañía | `modo = 'sesion'` | Operaciones |
| Programar entrega | Operaciones | FLIT → cliente, medio mensajero, `evento = entrega_programada` | `registrado` (documentos `en_acta`) | `logistica_flit_cliente` | — | **Mensajero (campana + push)** |
| Despachar | Operaciones (sesión) | Ninguno: el tramo programado pasa a `en_ruta` | Documentos `despachado` | — | `modo = 'sesion'`, rol `entrega` | — |
| Paquetería | Operaciones | FLIT → cliente, medio `paqueteria`, `evento = salida_externa` | `en_ruta` (documentos `despachado`) | `costo_externo` | — | — |
| Lo recoge un tercero | Operaciones + tercero | FLIT → cliente, medio `tercero` | Nace y cierra `entregado` | `sin_cobro` (0) | Tercero: nombre + firma dibujada en FLIT | Operaciones |
| Entregar al cliente | Mensajero | Ninguno: tramo `en_ruta` → `entregado` | Documentos `entregado` | — | Receptor: firma + cédula cifrada (como hoy) | Operaciones |

**Reglas comunes:**
- Los bloqueos siguen el orden de §3.12.
- `exigirMensajeroAsignable` en todo camino que fije mensajero (ADR-0039 R14).
- `pasarAlProveedorVigente` al cerrar actas (ADR-0039).
- **Motivo de llegada a FLIT.** Es automático:
  - `ruta_por_flit` si la compañía va por FLIT;
  - `correo_externo` en la recepción por correo.

  Solo se pide si el mensajero **cambia** el destino del lote, y una sola vez por lote (decisión 22).
- El PDF del acta se genera después del commit y es best-effort, como hoy.

### 3.12 Concurrencia: candado del pool y orden de bloqueos

**Quién toma el candado del pool.** `pg_advisory_xact_lock(hashtext('flito_logistica_recogida_pool'))`, con la misma forma que `flito-lotes.conciliacion.ts:29`.
- Es transaccional y **bloquea** en vez de fallar. Por eso se usa en lugar de `withLock`, que devuelve null cuando está ocupado.
- Lo toman las operaciones de Operaciones que cambian el pool:
  - el envío;
  - las acciones en lote;
  - la devolución, que incluye «Liberar OT»;
  - la recepción por correo (bloque 3).
- **No** lo toman:
  - el mensajero: sus escrituras solo tocan su OT, sus ítems y sus documentos;
  - el cambio de mensajero: solo bloquea la OT y verifica la `version`.

**Orden global, sin excepciones:**
1. candado del pool;
2. OT, `ORDER BY id FOR UPDATE`;
3. ítems;
4. documentos, `ORDER BY id FOR UPDATE`;
5. compañías (`bloquearCompaniasDeDocumentos`).

Nadie toma el candado del pool después de bloquear una OT o un documento. Insertar filas nuevas (la recogida, sus OT y sus ítems) no espera bloqueos ajenos. El candado por número de licencia de `escaneo.ts:279` queda entre las OT y los documentos.

**El envío respeta ese orden:**
- La validación R14 (paso 2 de §3.6) solo lee usuarios y corre antes del candado.
- El proveedor vigente de cada compañía se lee en el paso 5, con las compañías bloqueadas, después de los documentos.
- Un cambio de proveedor concurrente espera al envío, o el envío ve el proveedor nuevo y responde 422. Nunca sale una OT con un mensajero de otro proveedor.

**La devolución también lo respeta:** candado del pool, las OT de sus documentos `ORDER BY id FOR UPDATE`, los ítems y los documentos. No bloquea compañías. Con el mensajero que hace su primera escritura se cruza en la OT, y uno de los dos espera (§13.2).

**La red de seguridad está en la BD:**
- `uq_flito_log_rec_items_doc_esperado`: un documento se espera en una sola OT;
- `uq_flito_log_rec_ots_recogida_par`: una OT por par en cada recogida, y con ella un solo mensajero;
- `uq_flito_log_rec_excl_viva`: como máximo una exclusión viva por documento;
- `uq_flito_log_doc_tramite_tipo`: materialización idempotente;
- `uq_flito_log_recogidas_dia_numero`: un número del día no se repite, aunque su recogida esté anulada.

Aunque un camino olvide el candado, no hay duplicados: solo conteos de respuesta inexactos.

La igualdad entre el proveedor del mensajero y el de la OT no tiene red en la BD: el mensajero es un usuario, y su proveedor puede cambiar. La garantizan el envío y `exigirMensajeroDeOt`, y la cubren los tests de §9.1.

---

## 4. Diagramas de secuencia

### 4.1 Entrada, envío con mensajero, devolución y siguiente recogida del mismo día

```mermaid
sequenceDiagram
    autonumber
    participant S as Sync FLIT
    actor O as Operaciones
    actor M as Mensajero (PWA)
    participant API as API recogida
    participant DB as PostgreSQL
    S->>DB: el trámite pasa a Aprobado, compañía con logística
    O->>API: GET recogida/hoy
    API->>DB: pool derivado con un solo predicado, más festivos
    API-->>O: documentos con situación, proveedor, días hábiles y alerta, recogidas y OT del día
    O->>API: POST documentos/acciones, llega por correo a 1 documento
    API->>DB: candado del pool, asegurar documentos, exclusión y bitácora
    API-->>O: aplicados 1, omitidos vacío
    O->>API: GET proveedores/ID/mensajeros, uno por proveedor de la selección
    API-->>O: mensajeros de cada proveedor y el último usado
    Note over O: mensajero del lote del proveedor P, la OT de una compañía del proveedor Q queda en conflicto
    O->>O: elige un mensajero de Q para esa OT, o deselecciona sus registros
    O->>API: POST envios con Idempotency-Key, documentos y una asignación por OT
    API->>DB: R14 de cada mensajero, candado del pool, clasificar, asegurar y bloquear documentos
    API->>DB: bloquear compañías y validar cada documento contra el proveedor vigente
    alt algún documento sin un mensajero de su proveedor
        API-->>O: 422 MENSAJERO_DE_OTRO_PROVEEDOR con la lista de ids, no se crea nada
    else todo válido
        API->>DB: recogida, una OT por organismo y proveedor con su mensajero, ítems esperado
        API-->>O: 201, recogida número 1 con 3 OT y su mensajero
        API->>DB: aviso ot_asignada a cada mensajero, bloque 5
    end
    Note over S,DB: se aprueba otro trámite del mismo organismo
    O->>API: GET recogida/hoy
    API-->>O: el nuevo y lo deseleccionado siguen por enviar, a la OT enviada no se le suma nada
    O->>API: POST devoluciones, un documento de una OT que no ha empezado
    API->>DB: candado del pool, OT FOR UPDATE en enviada, ítem devuelto, bitácora y audit
    API-->>O: 200, el documento vuelve a por enviar con su contador
    M->>API: GET mi-ruta
    API-->>M: sus OT con los ítems enviados, sin los devueltos
    M->>API: POST recogida/items/ID/marcar, primera escritura
    API->>DB: OT FOR UPDATE, iniciada, ítem recogido
    M->>API: POST recogida/items/ID/marcar, No estaba
    API->>DB: ítem no_estaba, el documento vuelve a pendientes con su contador
    O->>API: POST envios, segunda recogida del día
    API->>DB: recogida número 2, con OT nuevas para el nuevo, el devuelto y el No estaba
```

### 4.2 Eventos → tramos, actas, avisos y push

```mermaid
sequenceDiagram
    autonumber
    actor M as Mensajero (PWA)
    actor O as Operaciones (sesión)
    participant API as API flito-logistica
    participant N as Núcleo de tramo
    participant DB as PostgreSQL
    participant D as Despacho de avisos
    participant PS as Servicio push del navegador
    M->>API: POST recogida/ots/ID/cerrar con Idempotency-Key, firma de la OT y lotes
    API->>DB: BEGIN, OT FOR UPDATE, ítems y documentos ORDER BY id FOR UPDATE
    API->>DB: firmante sin cédula y actas de organismo por compañía
    API->>N: un tramo por lote, origen organismo, medio mensajero, evento cierre_ot
    N->>DB: precio congelado o línea sin_tarifa, cobro una vez por trámite
    N->>DB: traslado en_ruta, líneas, acta, documentos en_acta y despachado, bitácora
    API->>DB: avisos a Operaciones y líder, COMMIT
    API-->>M: 200 CierreOtDto, guardado para reintentos de la cola
    O->>API: POST flit/recepciones, recibí todo lo del mensajero con excepciones
    API->>DB: BEGIN, tramos FOR UPDATE, líneas entregado, documentos en_flit
    API->>DB: firma modo sesion, audit con usuario, hora e IP, avisos, COMMIT
    O->>API: POST flit/entregas-programadas con mensajero y dirección o vacío
    API->>N: tramo FLIT a cliente, medio mensajero, evento entrega_programada
    N->>DB: precio logistica_flit_cliente congelado, acta con dirección copiada
    API->>DB: aviso al mensajero con push_estado pendiente, COMMIT
    API--)D: patada posterior al commit, más barrido cada 60 s
    D->>DB: reclamar avisos pendientes FOR UPDATE SKIP LOCKED con lease
    D->>PS: web-push con VAPID, payload sin PII, TTL 12 h
    PS-->>M: notificación en el celular vía el evento push de sw.js
    D->>DB: push_estado enviado, o borrar suscripción si responde 404 o 410
```

---

## 5. Modelo de datos (Drizzle)

Convenciones:
- Toda tabla nueva va en `apps/api/src/db/schema/<dominio>.ts` y se re-exporta en el barril `schema.ts`.
- Los CHECK se declaran en Drizzle **y** en el SQL (lección 0157).
- Lo que Drizzle no expresa va solo en SQL, comentado junto a la tabla, como en `flito-logistica-traslados.ts`. Por ejemplo: un único sobre `lower()`, una FK con import circular o `NOT VALID`.
- Se usa `varchar` + CHECK, nunca un `pgEnum` nuevo (trampa 55P04). La única excepción es el valor que se añade al enum existente.

### 5.1 Bloque 1 — `apps/api/src/db/schema/flito-logistica-recogida.ts` (nuevo)

Importa de `'../schema.js'`: es un import circular a propósito, como `flito-logistica-traslados.ts`. Son siete tablas. **Ninguna asume una recogida por fecha:** no hay columna de fecha en la recogida, y ningún único limita cuántas hay en un día. El número del día (`numero`) solo las ordena, y no se reutiliza.

**`flito_logistica_recogidas`** (una fila por envío)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | `defaultRandom()` | |
| `enviada_en` | timestamptz | no | `now()` | La hora del envío. El envío la fija con `clock_timestamp()` ya bajo el candado del pool, para que la hora y el día del número coincidan. Puede haber varias recogidas al día |
| `enviada_por_id` | integer → `users` RESTRICT | no | | |
| `numero` | smallint | no | | CHECK `> 0`. Número del día en hora de Bogotá («Recogida 3»). Lo asigna el envío bajo el candado del pool: 1 + el mayor del día, contando las anuladas, así que nunca se reutiliza |
| `estado` | varchar(10) | no | `'enviada'` | CHECK `IN ('enviada','anulada')`. `anulada` = todas sus OT quedaron `liberada` por devoluciones (§3.6) |
| `anulada_en` / `anulada_por_id` | timestamptz / integer → `users` | sí | | CHECK `(estado = 'anulada') = (anulada_en IS NOT NULL)` y CHECK `(anulada_en IS NULL) = (anulada_por_id IS NULL)` |
| `documentos` | integer | no | | CHECK `> 0`. Cuántos mandó (informativo: no baja con las devoluciones); nunca se crea una recogida vacía |

Índices:
- `idx_flito_log_recogidas_enviada_en (enviada_en DESC)`, para «las recogidas de hoy»;
- `uq_flito_log_recogidas_dia_numero (((enviada_en AT TIME ZONE 'America/Bogota')::date), numero)`: red de seguridad del número del día. No limita cuántas recogidas hay en un día.

**`flito_logistica_recogida_ots`**

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `recogida_id` | uuid → recogidas RESTRICT | no | | El envío que creó la OT |
| `organismo_codigo` | varchar(5) → `organismos_transito_config` | no | | |
| `proveedor_logistica_id` | uuid → `flito_proveedores_logistica` RESTRICT | no | | OT = organismo × proveedor (ADR-0039, D1). Nunca es NULL: lo que no tiene proveedor está `bloqueado` |
| `mensajero_id` | integer → `users` RESTRICT | no | | Se elige en el envío. Toda OT tiene mensajero, y es del proveedor de la OT. Lo garantiza el servicio (la validación del envío y `exigirMensajeroDeOt`), no la BD (§3.12) |
| `asignado_por_id` | integer → `users` | no | | Quien eligió el mensajero: quien envió o quien lo cambió después (D2) |
| `asignado_en` | timestamptz | no | `now()` | |
| `estado` | varchar(10) | no | `'enviada'` | CHECK `IN ('enviada','iniciada','cerrada','liberada')` |
| `iniciada_en` / `iniciada_por_id` | timestamptz / integer | sí | | Primera escritura del mensajero. CHECK `estado NOT IN ('iniciada','cerrada') OR iniciada_en IS NOT NULL` |
| `cerrada_en` / `cerrada_por_id` | timestamptz / integer | sí | | CHECK `(estado = 'cerrada') = (cerrada_en IS NOT NULL)` |
| `liberada_en` / `liberada_por_id` | timestamptz / integer | sí | | CHECK `(estado = 'liberada') = (liberada_en IS NOT NULL)`. Se fijan cuando una devolución deja a la OT sin documentos vigentes. El motivo vive en sus ítems devueltos |
| `firmante_id` | uuid | sí | | FK **solo SQL** a `flito_logistica_recogida_firmantes` (import circular). NULL si no se recogió nada |
| `version` | integer | no | `0` | Concurrencia optimista al cambiar el mensajero |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |

Índices:
- `uq_flito_log_rec_ots_recogida_par (recogida_id, organismo_codigo, proveedor_logistica_id)`: una OT por par en cada recogida. El mismo par puede tener otras OT en otras recogidas, también el mismo día;
- `idx_flito_log_rec_ots_mensajero (mensajero_id, estado)`, para «Mi ruta»;
- `idx_flito_log_rec_ots_proveedor_reciente (proveedor_logistica_id, asignado_en DESC)`, para preseleccionar el último mensajero usado, contando los cambios D2;
- `idx_flito_log_rec_ots_abiertas (created_at) WHERE estado IN ('enviada','iniciada')`.

**`flito_logistica_recogida_items`** (un ítem por documento)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `recogida_ot_id` | uuid → ots RESTRICT | no | | |
| `documento_id` | uuid → `flito_logistica_documentos` RESTRICT | no | | |
| `tramite_id` | uuid → `flito_tramites` RESTRICT | no | | Denormalizado: lecturas de la ruta sin un JOIN extra |
| `tipo_documento` | `flito_logistica_tipo_doc` (enum existente) | no | | CHECK `IN ('licencia_transito','placa')` |
| `origen` | varchar(10) | no | | CHECK `IN ('envio','extra')`: el envío, o un extra del mensajero |
| `estado` | varchar(10) | no | `'esperado'` | CHECK `IN ('esperado','recogido','no_estaba','devuelto','reubicado')`. `devuelto` = Operaciones lo devolvió a pendientes, suelto o con «Liberar OT» (§3.6). `reubicado` = lo recogió otro mensajero como extra (bloque 2, §7.2) |
| `marcado_por_id` / `marcado_en` | integer / timestamptz | sí | | CHECK `estado NOT IN ('recogido','no_estaba') OR marcado_en IS NOT NULL` |
| `devuelto_en` / `devuelto_por_id` / `motivo_devolucion` | timestamptz / integer → `users` / varchar(300) | sí | | CHECK `(estado = 'devuelto') = (devuelto_en IS NOT NULL)` y CHECK `(devuelto_en IS NULL) = (devuelto_por_id IS NULL)`. El motivo es opcional en la devolución suelta y obligatorio en «Liberar OT» (lo exige el servicio) |
| `escaneado` | boolean | no | `false` | «La recogí» con escaneo |
| `agregado_por_id` | integer → `users` | no | | Quien lo mandó a la OT: Operaciones en el envío, o el mensajero en un extra |
| `created_at` / `updated_at` | timestamptz | no | `now()` | |

Índices:
- `uq_flito_log_rec_items_ot_doc (recogida_ot_id, documento_id) WHERE estado <> 'devuelto'`: un ítem vivo por documento y OT. El devuelto queda como traza; si el mensajero de esa OT recoge después el mismo documento como extra (bloque 2), entra como ítem nuevo;
- `uq_flito_log_rec_items_doc_esperado (documento_id) WHERE estado = 'esperado'`: un documento se espera en una sola OT a la vez;
- `idx_flito_log_rec_items_ot (recogida_ot_id, estado)`.

**`flito_logistica_recogida_exclusiones`**

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `documento_id` | uuid → documentos RESTRICT | no | | |
| `tipo` | varchar(12) | no | | CHECK `IN ('in_house','por_correo')` |
| `motivo` | varchar(300) | no | | CHECK `btrim(motivo) <> ''` |
| `creado_por_id` | integer → `users` | no | | Siempre hay una persona, también en la recepción por correo |
| `creado_en` | timestamptz | no | `now()` | |
| `revertida_en` / `revertida_por_id` / `motivo_reversion` | timestamptz / integer / varchar(300) | sí | | CHECK `(revertida_en IS NULL) = (revertida_por_id IS NULL)`. El motivo de reversión es opcional. Con «lo físico manda», revierte el mensajero o quien recibe por correo |

Índice: `uq_flito_log_rec_excl_viva (documento_id) WHERE revertida_en IS NULL`. Como máximo hay una exclusión viva por documento, porque los dos tipos son excluyentes.

**`flito_logistica_recogida_parametros`** (una fila; patrón de `flito_logistica_corte_proveedor`)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `unica` | boolean PK | no | `true` | CHECK `unica` |
| `dias_alerta_sin_recoger` | smallint | no | `3` | CHECK `>= 1` (D4) |
| `dias_alerta_en_flit` | smallint | no | `3` | CHECK `>= 1` (§14) |
| `tipos_tramite_con_placa` | `text[]` | no | `'{}'` | Q1: arranca vacía, solo LT |
| `actualizado_por_id` / `actualizado_en` | integer / timestamptz | sí / no | — / `now()` | |

**`flito_logistica_festivos`** (D4)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `fecha` | `date` (modo string) PK | no | | |
| `nombre` | varchar(80) | no | | CHECK `btrim(nombre) <> ''` |
| `creado_por_id` | integer → `users` | no | | |
| `creado_en` | timestamptz | no | `now()` | |

**`flito_logistica_cierres_historicos`**

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `tramite_id` | uuid → `flito_tramites` RESTRICT | no | | |
| `lote` | varchar(40) | no | | `depuracion-epica-15021` |
| `motivo` | varchar(300) | no | | |
| `criterio` | text | no | | Descripción literal del criterio, con la fecha fija del corte (P-B) |
| `cerrado_en` | timestamptz | no | `now()` | |
| `revertido_en` / `revertido_por_id` / `motivo_reversion` | timestamptz / integer / varchar(300) | sí | | CHECK `(revertido_en IS NULL) = (motivo_reversion IS NULL)` |

Índices: `uq_flito_log_cierres_hist_vivo (tramite_id) WHERE revertido_en IS NULL` e `idx_flito_log_cierres_hist_lote (lote)`.

**Extensiones del bloque 1:**
- `schema/flito-logistica.ts:15`: el enum `flito_logistica_doc_estado` gana `'gestion_cliente'`.
- `schema/tramites.ts`: `organismos_transito_config.logistica_en_ruta boolean NOT NULL DEFAULT true`.
- `schema/nucleo.ts`: `clients.logistica_habilitada_en timestamptz NULL` [P-C]. NULL en las compañías existentes.
- Índice para el pool. Lo decide `albert` con `EXPLAIN` sobre el volumen de DEV:

  ```sql
  CREATE INDEX IF NOT EXISTS idx_flito_tramites_aprobados_logistica
    ON flito_tramites (compania_id)
    WHERE lower(flit_estado) = 'aprobado' AND NOT retenido;
  ```

  Hoy `idx_flito_tramites_flit_estado` no sirve para `lower()`.

### 5.2 Bloque 2 — mismo archivo + extensiones

**`flito_logistica_recogida_lotes`**

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `recogida_ot_id` | uuid → ots | no | | |
| `compania_id` | integer → `clients` RESTRICT | no | | |
| `destino` | varchar(10) | no | | CHECK `IN ('cliente','flit')` |
| `destino_defecto` | varchar(10) | no | | Copia de `clients.logistica_destino` al cerrar. CHECK `destino = destino_defecto OR destino = 'flit'` (decisión 15: solo se cambia **a** FLIT) |
| `motivo_llegada_id` | uuid → `flito_logistica_motivos_llegada` RESTRICT | sí | | CHECK `destino <> 'flit' OR motivo_llegada_id IS NOT NULL` |
| `motivo_nota` | varchar(300) | sí | | |
| `traslado_id` | uuid | sí | | Bloque 3: FK solo SQL al tramo que lo materializó |
| `creado_en` | timestamptz | no | `now()` | |

Índice: `uq_flito_log_rec_lotes_ot_compania (recogida_ot_id, compania_id)`.

**`flito_logistica_recogida_novedades`** (alerta persistente de duplicados, extras y «lo físico manda»)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `recogida_ot_id` | uuid → ots | no | | |
| `tipo` | varchar(20) | no | | CHECK `IN ('duplicado','extra_sin_tramite','extra_reubicado','recogido_excluido')` |
| `documento_id` | uuid → documentos | sí | | |
| `documento_existente_id` | uuid → documentos | sí | | En un duplicado, el que ya estaba |
| `creado_por_id` / `creado_en` | integer / timestamptz | no | — / `now()` | |
| `resuelta_en` / `resuelta_por_id` / `resolucion` | timestamptz / integer / varchar(20) | sí | | CHECK `resolucion IN ('asignado_tramite','devuelto','descartado','sin_accion')`; CHECK `(resuelta_en IS NULL) = (resolucion IS NULL)` |

Índice: `idx_flito_log_rec_novedades_abiertas (creado_en) WHERE resuelta_en IS NULL`.

**Extensiones del bloque 2:**
- `schema/nucleo.ts`: `clients.logistica_destino varchar(10) NOT NULL DEFAULT 'flit'`, con CHECK `IN ('cliente','flit')` (Q2).
- `schema/flito-logistica-traslados.ts`: `flito_logistica_motivos_llegada.clave varchar(30) NULL`, con único parcial `WHERE clave IS NOT NULL`.
  - Semilla: `ruta_por_flit` («Ruta por FLIT»).
  - Un motivo con `clave` no se desactiva ni se renombra desde la UI (409).

### 5.3 Bloque 3 — extensiones (`flito-logistica-traslados.ts`, `finanzas.ts`)

**`flito_logistica_traslados`** gana:

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `medio` | varchar(15) | no | `'mensajero'` | CHECK `IN ('mensajero','correo_externo','paqueteria','tercero')`. Las filas existentes quedan en `mensajero`, que es correcto |
| `transportadora` | varchar(120) | sí | | CHECK `medio NOT IN ('correo_externo','paqueteria') OR btrim(coalesce(transportadora,'')) <> ''` |
| `guia` | varchar(80) | sí | | CHECK `medio <> 'paqueteria' OR btrim(coalesce(guia,'')) <> ''` |
| `costo` | numeric(14,2) | sí | | CHECK `costo IS NULL OR costo >= 0` y CHECK `medio NOT IN ('correo_externo','paqueteria') OR costo IS NOT NULL` |
| `evento_origen` | varchar(20) | no | `'manual'` | CHECK `IN ('manual','cierre_ot','recepcion_correo','entrega_programada','salida_externa')` |
| `evento_ref` | uuid | sí | | |

CHECK de medio por ruta (`ck_flito_log_traslados_medio_ruta`):

```
(origen = 'organismo' AND destino = 'cliente' AND medio = 'mensajero')
OR (origen = 'organismo' AND destino = 'flit' AND medio IN ('mensajero','correo_externo'))
OR (origen = 'flit' AND destino = 'cliente' AND medio IN ('mensajero','paqueteria','tercero'))
```

Índice: `uq_flito_log_traslados_evento (evento_origen, evento_ref, compania_id, destino) WHERE evento_ref IS NOT NULL`. Con él, reintentar el mismo evento no duplica el tramo.

**`flito_logistica_traslado_lts`** gana:
- `concepto_precio` pasa de **`varchar(20)` a `varchar(30)`**, porque `logistica_flit_cliente` tiene 22 caracteres. Ampliar un varchar no reescribe la tabla.
- `cobra_en_linea_id uuid NULL`: FK solo SQL a la propia tabla.
- `precio_fijado_por_id integer NULL → users` y `precio_fijado_en timestamptz NULL`, para resolver las líneas `sin_tarifa`.

Y estos CHECK:
- `ck_flito_log_traslado_lts_concepto`: `concepto_precio IS NULL OR concepto_precio IN ('logistica_cliente','logistica_flit','logistica_flit_cliente','costo_externo','incluido','sin_cobro','sin_tarifa','legado')`. Se agrega `NOT VALID` y luego se hace `VALIDATE`: si un ambiente tiene un valor inesperado, la migración falla con ruido, que es lo correcto.
- `ck_flito_log_traslado_lts_precio_legado` **se reemplaza** por `precio IS NOT NULL OR concepto_precio IN ('legado','sin_tarifa')`.
- `ck_flito_log_traslado_lts_incluido`: `concepto_precio <> 'incluido' OR (cobra_en_linea_id IS NOT NULL AND precio = 0)`.
- `ck_flito_log_traslado_lts_sin_tarifa`: `concepto_precio <> 'sin_tarifa' OR precio IS NULL`.

**`flito_logistica_acta_firmas`** gana:
- `modo varchar(10) NOT NULL DEFAULT 'dibujada'`, con CHECK `IN ('dibujada','sesion')`;
- `firma_storage_key` pasa a **admitir NULL**;
- CHECK `modo <> 'dibujada' OR firma_storage_key IS NOT NULL`;
- CHECK `modo <> 'sesion' OR usuario_id IS NOT NULL`.

**`flito_tarifas_vigencias`** (`finanzas.ts:84-85`): `flito_tarifas_vigencias_concepto_chk` y `flito_tarifas_vigencias_tipo_chk` añaden `'logistica_flit_cliente'`, con tipo de trámite NULL. La EXCLUDE de la 0182 ya separa por concepto.

**`flito_logistica_motivos_llegada`**: semilla `correo_externo` («Llega por correo / externo»).

### 5.4 Bloque 4 — `apps/api/src/db/schema/flito-logistica-direcciones.ts` (nuevo)

**`flito_cliente_direcciones`**

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `compania_id` | integer → `clients` RESTRICT | no | | |
| `alias` | varchar(80) | no | | CHECK `btrim(alias) <> ''` |
| `direccion` | varchar(300) | no | | Mismo largo que `actas.direccion_entrega`. CHECK no vacío |
| `municipio` | varchar(120) | no | | Texto; en este alcance no hay catálogo DIVIPOLA |
| `indicaciones` | varchar(300) | sí | | |
| `contacto_nombre` | varchar(150) | sí | | Dato personal (opcional) |
| `contacto_telefono` | varchar(30) | sí | | Dato personal (opcional) |
| `predeterminada` | boolean | no | `false` | CHECK `NOT predeterminada OR activa` |
| `activa` | boolean | no | `true` | Baja lógica: nunca se borra |
| `creado_por_id` / `creado_en` | integer / timestamptz | no | — / `now()` | |
| `actualizado_por_id` / `actualizado_en` | integer / timestamptz | sí / no | — / `now()` | |

Índices:
- `uq_flito_cli_dir_predeterminada (compania_id) WHERE predeterminada AND activa`;
- `uq_flito_cli_dir_alias (compania_id, lower(alias)) WHERE activa`, solo en SQL;
- `idx_flito_cli_dir_compania (compania_id, activa)`.

**`flito_logistica_actas`** (`schema/flito-logistica.ts`) gana la copia de la dirección elegida:
- `direccion_id uuid NULL`: FK solo SQL, `ON DELETE SET NULL`, informativa;
- `direccion_municipio varchar(120) NULL`;
- `direccion_indicaciones varchar(300) NULL`;
- `contacto_telefono varchar(30) NULL`.

`direccion_entrega` y `contacto_nombre` ya existen.

### 5.5 Bloque 5 — `apps/api/src/db/schema/flito-avisos.ts`

**`flito_avisos_usuario`** (cambios):
- `concepto`, `registro_id` y `motivo` pasan a **admitir NULL**.
  - Su CHECK de valores queda como `… IS NULL OR … IN (…)`.
  - Se añade `flito_avisos_usuario_solicitud_chk`: `tipo <> 'solicitud_retirada' OR (concepto IS NOT NULL AND registro_id IS NOT NULL AND motivo IS NOT NULL)`.
  - Lo existente no cambia.
- `flito_avisos_usuario_tipo_chk` pasa a `IN ('solicitud_retirada','ot_asignada','ot_cerrada','novedad_recogida','llegada_flit','entrega_programada','entregado','alerta_sin_recoger','alerta_ot_abierta','alerta_en_flit')`.
- Columnas nuevas. Todas son referencias; ninguna lleva datos del titular (ADR-0049 §7):
  - `ref_tipo varchar(20) NULL`, con CHECK `IN ('recogida','recogida_ot','traslado','novedad')`;
  - `ref_id uuid NULL`;
  - `organismo_codigo varchar(5) NULL → organismos_transito_config`;
  - `compania_id integer NULL → clients`;
  - `cantidad integer NULL`, con CHECK `>= 0`;
  - `clave varchar(160) NULL`, con único `(usuario_id, clave) WHERE clave IS NOT NULL`;
  - `push_estado varchar(16) NOT NULL DEFAULT 'no_aplica'`, con CHECK `IN ('no_aplica','pendiente','enviado','sin_suscripcion','fallido')`;
  - `push_intentos smallint NOT NULL DEFAULT 0`;
  - `push_proximo_en timestamptz NULL`.
- Índices:
  - `idx_flito_avisos_usuario_push_pendiente (push_proximo_en) WHERE push_estado = 'pendiente'`;
  - el único existente `(usuario_id, tipo, concepto, registro_id)` se queda: los NULL no chocan.

**`flito_push_suscripciones`** (nueva, en el mismo archivo)

| Columna | Tipo | Nulo | Default | Nota |
|---|---|---|---|---|
| `id` | uuid PK | no | random | |
| `usuario_id` | integer → `users` **CASCADE** | no | | |
| `endpoint` | text | no | | **UNIQUE.** Es una capacidad: nunca se loguea ni se devuelve. Si otro usuario se suscribe desde el mismo navegador, la fila cambia de dueño |
| `p256dh` | varchar(200) | no | | |
| `auth` | varchar(100) | no | | |
| `plataforma` | varchar(20) | sí | | CHECK `IN ('ios_pwa','android','escritorio','otro')`. Es gruesa: no guarda el user agent completo |
| `creada_en` | timestamptz | no | `now()` | |
| `ultimo_exito_en` | timestamptz | sí | | |
| `fallos_consecutivos` | smallint | no | `0` | |

Índice: `idx_flito_push_suscripciones_usuario (usuario_id)`.

---

## 6. Migraciones por bloque

SQL a mano (ADR-0035): **nunca** `drizzle-kit`. El hilo pone la numeración `NNNN` al integrar; hoy la última es la `0357`. Todas son idempotentes:
- `IF NOT EXISTS` en tablas, columnas e índices;
- `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT`;
- `ON CONFLICT DO NOTHING` en las semillas.

P6: cada archivo se aplica **dos veces** sobre la BD local ya migrada.

En total son **once** migraciones.

| Bloque | Archivo | Contenido |
|---|---|---|
| 1 | `NNNN_flito_logistica_doc_estado_gestion_cliente.sql` | **Solo** `ALTER TYPE flito_logistica_doc_estado ADD VALUE IF NOT EXISTS 'gestion_cliente';`. Va aparte porque un valor nuevo no se puede usar en la misma transacción (55P04). Precedente: la 0275 con `en_flit` |
| 1 | `NNNN_flito_logistica_recogida.sql` | Las siete tablas de §5.1 (recogidas, OT, ítems, exclusiones, parámetros, festivos, cierres), `organismos_transito_config.logistica_en_ruta`, `clients.logistica_habilitada_en`, la fila de parámetros y el índice del pool si `albert` lo aprueba. **Sin** columna de fecha en la recogida ni semilla de festivos |
| 1 | `NNNN_permisos_logistica_recogida.sql` | `permisos_funciones`: `logistica.recogida.ver`, `.operar` y `.asignar`, con `padre_codigo` en el nodo de logística del árbol. Se siembran a `admin`. Al rol `proveedor`, `ver` y `asignar`, solo si la 0299 / ADR-0040 ya le dan el perfil de coordinador de logística (§8). Calco de la 0281 |
| 1 | `NNNN_flito_logistica_depuracion_historico.sql` | **Datos**, con fecha fija (P-B). Ver abajo |
| 2 | `NNNN_flito_logistica_ruta_mensajero.sql` | Lotes y novedades (§5.2, con `recogido_excluido`), `clients.logistica_destino`, `motivos_llegada.clave` + semilla `ruta_por_flit` |
| 3 | `NNNN_flito_logistica_tramos_medio.sql` | Columnas y CHECK de traslados, líneas y firmas (§5.3), semilla `correo_externo` |
| 3 | `NNNN_flito_tarifas_logistica_flit_cliente.sql` | Los dos CHECK de `flito_tarifas_vigencias`. Va aparte porque es dominio de finanzas: facilita la revisión |
| 3 | `NNNN_permisos_logistica_flit_recibir.sql` | `logistica.flit.recibir`, sembrada a `admin` |
| 4 | `NNNN_flito_cliente_direcciones.sql` | Tabla de §5.4 + columnas del acta |
| 4 | `NNNN_permisos_logistica_direcciones.sql` | `logistica.direcciones.ver` y `.gestionar`: `admin` + rol del proveedor de logística (decisión 19; calco de la 0299) |
| 5 | `NNNN_flito_avisos_logistica_push.sql` | Cambios de `flito_avisos_usuario` + `flito_push_suscripciones` (§5.5) |

**La depuración del bloque 1 (P-B, cerrada: «Si, la misma fecha para todos»):**
1. **Fecha.** El archivo empieza con `WITH corte AS (SELECT TIMESTAMPTZ 'AAAA-MM-DD 00:00:00-05' AS desde) -- [P-B] despliegue en DEV del PR 1a − 15 días`.
   - Es **una sola fecha fija**, y el mismo SQL corre en DEV, QA y PDN.
   - La escribe quien integra el PR 1a, igual que el `NNNN`. F0 pone la fecha prevista, y el hilo la confirma o la corrige justo antes del merge a `develop`.
   - Mientras no se haya aplicado en ningún ambiente se puede editar (regla 6). Una vez aplicada en DEV, no se toca.
2. **Inserción.** Un `INSERT INTO flito_logistica_cierres_historicos … SELECT` sobre los trámites que hoy cuentan como «Pendiente de recogida» y cuya fecha `COALESCE(fecha_aprobacion, created_at)` es anterior a `corte.desde`, es decir, a las 00:00 de Bogotá de ese día.
   - El predicado del derivado de `consulta.ts:94-96`, `aprobadoSql` y `TRAMITE_VIVO()` se copian **literales**.
   - Lleva `WHERE NOT EXISTS` sobre los cierres vivos.
   - `criterio` guarda el texto del criterio **con la fecha**.
3. **Conteo.** Termina con `DO $$ … RAISE NOTICE 'cierres: %, corte: %', n, desde`, para que el conteo y la fecha queden en el log de `db-apply` de cada ambiente.

**Orden en cada ambiente:**
- Sin corte diario, «Hoy» muestra el pool en cuanto arrancan los pods. La depuración corre en el initContainer **antes**, en el mismo rollout, así que nunca hay ventana con los ~4.499 a la vista.
- `depuracion-historico.test.ts` falla si el literal no es una fecha válida o si es futura. Así, olvidar fijarla rompe el CI y no el ambiente.

**Reversión de la depuración:**
- uno a uno, con `POST /recogida/cierres-historicos/:tramiteId/reabrir`;
- por lote, con una migración nueva: `UPDATE … SET revertido_en = now(), motivo_reversion = … WHERE lote = …`;
- en PDN queda además el `pg_dump` previo a la promoción.

---

## 7. Contrato HTTP por bloque

- Todas las rutas llevan `authMiddleware` (en el `router.use`).
- La guarda de función va **en la misma línea** del `router.<verbo>`, para que el inventario de permisos la lea.
- Los routers nuevos se montan en `apps/api/src/app.ts` con `conAlcance('logistica', …)`, **antes** de `app.use('/api/flito/logistica', …flitoLogisticaRoutes)` (línea 352), igual que motivos (línea 351).
- **El router de la recogida** (`flito-logistica-recogida.routes.ts`) atiende los bloques 1 y 2 y se monta en `/api/flito/logistica/recogida`, en singular.
  - Express casa el montaje por segmento completo. Por eso no intercepta las rutas `/recogidas/*` que ya existen en el router principal: `/recogidas/confirmar`, `/recogidas/mias`, `/recogidas/pendientes-firma`, `/recogidas/:firmanteId` y `/recogidas/:firmanteId/documento` (`flito-logistica.routes.ts:580-625`).
  - Un solo router para los dos bloques evita que el middleware de uno corra en las peticiones del otro.
- Fuera de alcance responde 404 en lectura y 403 en escritura, antes de validar el negocio, como el resto del módulo.
- Ninguna query string lleva PII. La placa, las llaves de documentos y los filtros de «Hoy» van siempre en el body.

### 7.1 Bloque 1 — `flito-logistica-recogida.routes.ts` → `/api/flito/logistica/recogida`

| Método y ruta | Guardas | Cuerpo → respuesta | Errores |
|---|---|---|---|
| `GET /hoy` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.ver')` | → `HoyRecogidaDto` (`no-store`). Al proveedor, solo lo de su proveedor, con el mismo filtro de alcance que la consola (R17 incluido) | — |
| `POST /hoy/buscar` | igual que `GET /hoy` | `FiltrosHoyCuerpo` (body, `.strict()`) → `HoyRecogidaDto`. Mismo servicio que `GET /hoy`; la UI lo usa con `truncado` | 400 |
| `POST /documentos/acciones` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.operar')`, `recogidaLoteLimiter` | `AccionDocumentosCuerpo` → `AccionDocumentosRespuesta` (§3.7) | 400 forma o `MOTIVO_REQUERIDO` |
| `GET /proveedores/:proveedorId/mensajeros` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.ver')` | → `MensajerosProveedorDto { proveedor: { id, nombre }, mensajeros: [{ id, nombre }], ultimo: { id, usadoEn } \| null }`. Solo los de ese proveedor (D1), sin los de FLITO (regla de las 17:40). Al usuario de un proveedor, solo el suyo | 404 si no existe o está fuera de alcance |
| `POST /envios` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.operar')`, `recogidaLoteLimiter`; `Idempotency-Key` | `EnvioCuerpo` (abajo) → **201** `EnvioRecogidaDto { recogidaId, numero, enviadaEn, enviados, ots: OtRecogidaDto[] }`. Todo o nada: crea una recogida con OT nuevas y nunca toca una OT ya enviada (P-A) | 400 forma o par repetido; 422 `MENSAJERO_NO_ASIGNABLE` (R14); 409 `DOCUMENTOS_NO_ENVIABLES` con `{ documentos: [{ tramiteId, tipoDocumento, motivo }] }`; 422 `MENSAJERO_DE_OTRO_PROVEEDOR` con `{ documentos: [{ tramiteId, tipoDocumento, proveedorLogisticaId }] }`. Con cualquier error no se crea nada (§3.6) |
| `PUT /ots/:otId/mensajero` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.asignar')` | `CambiarMensajeroCuerpo { mensajeroId: number, version }` → `OtRecogidaDto` (D2) | 409 `VersionOtError` («Otra persona cambió esta OT; recargue»); 409 `OtIniciadaError` (D2); 409 `OtCerradaError` / `OtLiberadaError`; 422 `MENSAJERO_NO_ASIGNABLE`; 422 `MENSAJERO_DE_OTRO_PROVEEDOR` (sin lista) |
| `POST /devoluciones` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.operar')`, `recogidaLoteLimiter` | `DevolucionCuerpo` (abajo) → `DevolucionDto { devueltos, otsLiberadas, recogidasAnuladas }` (D2, §3.6). Todo o nada | 400 forma; 409 `DOCUMENTOS_NO_DEVOLVIBLES` con `{ documentos: [{ tramiteId, tipoDocumento, motivo }] }`, `motivo` ∈ `ot_iniciada` \| `ot_cerrada` \| `no_en_ot`. Con cualquier error no se devuelve nada |
| `POST /ots/:otId/liberar` | `soloSinEnlace()`, `…operar`, `recogidaLoteLimiter` | `LiberarOtCuerpo { motivo }` (obligatorio) → `DevolucionDto`. Devuelve todos los documentos vigentes de la OT, con la misma operación | 400 sin motivo; 409 `OtIniciadaError` / `OtCerradaError` / `OtLiberadaError` |
| `GET /parametros` | `soloSinEnlaceOProveedor()`, `…ver` | → `ParametrosRecogidaDto` | — |
| `PUT /parametros` | `soloSinEnlace()`, `…operar` | `ParametrosRecogidaCuerpo { diasAlertaSinRecoger, diasAlertaEnFlit, tiposTramiteConPlaca }` → `ParametrosRecogidaDto` | 400 |
| `GET /festivos?anio=AAAA` | `soloSinEnlaceOProveedor()`, `…ver` | → `FestivoDto[]` (el año no es PII) | 400 año |
| `POST /festivos` | `soloSinEnlace()`, `…operar` | `{ fecha: 'AAAA-MM-DD', nombre }` → 201 `FestivoDto` | 409 si ya existe |
| `DELETE /festivos/:fecha` | `soloSinEnlace()`, `…operar` | → 204 (con `audit()`) | 404 |
| `PUT /organismos/:codigo/en-ruta` | `soloSinEnlace()`, `…operar` | `{ enRuta: boolean }` → `{ codigo, enRuta }`. Sin exclusiones automáticas: el «por correo» de un organismo fuera de ruta es derivado | 404 |
| `POST /cierres-historicos/:tramiteId/reabrir` | `soloSinEnlace()`, `…operar` | `{ motivo }` → `{ reabierto: true }` | 404 |

`EnvioCuerpo` (Zod `.strict()`):

```
{ documentos: LlaveDocumento[],                 // 1..500; los duplicados se quitan en el servidor
  asignaciones: [{ organismoCodigo: string,
                   proveedorLogisticaId: uuid,
                   mensajeroId: number }] }      // 1..100; cada par organismo × proveedor una vez (si no, 400)
```

- **Una asignación por OT del envío.** La UI manda una entrada por cada par de lo seleccionado, con el mensajero del lote o el que se eligió para esa OT (§3.6). El servidor no completa asignaciones.
- **Una asignación para un par sin documentos en el envío se ignora.** Su mensajero igual pasa R14.
- **Un par con documentos y sin asignación es un conflicto** (422 `MENSAJERO_DE_OTRO_PROVEEDOR`), igual que un mensajero de otro proveedor o de FLITO.
- **Orden de los errores:** 400 → 422 `MENSAJERO_NO_ASIGNABLE` → 409 `DOCUMENTOS_NO_ENVIABLES` → 422 `MENSAJERO_DE_OTRO_PROVEEDOR`.
- **`motivo` del 409:**
  - `en_ot`;
  - `ya_excluido` (in-house o por correo);
  - `organismo_fuera_de_ruta`;
  - `bloqueado` (sin proveedor);
  - `sin_datos` (sin organismo);
  - `no_pendiente`.
- **Forma del error:** lleva `codigo` y la lista, como el resto del módulo (`LtYaEnTrasladoError`, `TrasladoCompaniaMixtaError`). Solo ids opacos.

`DevolucionCuerpo` (Zod `.strict()`): `{ documentos: LlaveDocumento[], motivo?: string }`, con 1..500 documentos (los duplicados se quitan en el servidor) y el motivo `trim`, 1–300. En «Liberar OT» el cuerpo es `{ motivo }`, obligatorio. La lista del 409 lleva solo ids opacos, como la del envío.

`FiltrosHoyCuerpo`. Todos los campos son opcionales y se combinan con AND:

```
{ companiaIds?: number[],
  pares?: [{ organismoCodigo, proveedorLogisticaId }],   // «OT» por organismo × proveedor
  otIds?: uuid[],                                        // una OT concreta de un envío
  organismos?: string[], tiposDocumento?: ('licencia_transito'|'placa')[],
  tramiteCreadoDesde?: 'AAAA-MM-DD', tramiteCreadoHasta?: 'AAAA-MM-DD',
  conAlerta?: boolean, situaciones?: SituacionHoy[] }
```

Con `situaciones` que incluye `in_house`, el servicio trae todos los in-house vivos, sin la ventana de 30 días de la lectura sin filtro (§3.5).

### 7.2 Bloque 2 — mismo router, `/api/flito/logistica/recogida`, más el `/mi-ruta` existente

| Método y ruta | Guardas | Cuerpo → respuesta | Errores |
|---|---|---|---|
| `GET /api/flito/logistica/mi-ruta` (existente) | Sin cambio (`logistica.ruta.ver`) | → `MiRutaDto { paradas: ParadaRutaDto[]; entregas: RutaEntrega[] }`. El campo `paradas` es nuevo y compatible. Trae las OT que cumplen `otVisibleEnRuta` (propias, en `enviada` o `iniciada`; `operaAjenas` ve todas), con sus ítems tal como se enviaron, menos los que Operaciones devolvió. Si el mensajero tiene dos OT del mismo organismo, de recogidas distintas, salen como paradas separadas | — |
| `POST /items/:itemId/marcar` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.confirmar')`, limitador; `Idempotency-Key` | `MarcarItemCuerpo { resultado: 'recogido' \| 'no_estaba'; escaneo?: <cuerpo de /escanear>; numeroLt?: string }` → `ItemParadaDto` | 403 ajena; 409 `OtReasignadaError` / `OtCerradaError` / `OtLiberadaError` / `ItemDevueltoError` (Operaciones lo devolvió a pendientes) |
| `POST /ots/:otId/extras` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.documento.escanear')`, `escanearLimiter`; `Idempotency-Key` | `ExtraCuerpo { escaneo } \| { placa }` (body) → `ExtraResultadoDto { resultado: 'enlazado' \| 'reubicado' \| 'pendiente_tramite' \| 'duplicado'; item?; novedadId? }` | 400 sin escaneo ni placa (el extra es obligatorio: decisión 10) |
| `POST /ots/:otId/cerrar` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.confirmar')`, `recogidaConfirmarLimiter`; `Idempotency-Key` | `CerrarOtCuerpo { firmante?: { nombre, firma }; lotes: LoteCierreCuerpo[]; pendientesComoNoEstaba: boolean; lat?; lng? }` → `CierreOtDto` | 400 firma, si hay recogidos; 409 ítems sin marcar y `pendientesComoNoEstaba = false`; 422 lote con un destino distinto del defecto que no es FLIT, o sin motivo al cambiar |
| `GET /novedades` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.recogida.ver')` | → `NovedadRecogidaDto[]` (abiertas) | — |
| `POST /novedades/:id/resolver` | `soloSinEnlace()`, `exigirFuncion('logistica.recogida.operar')` | `{ resolucion, nota? }` → `NovedadRecogidaDto` | 409 ya resuelta |
| `POST /api/flito/logistica/recogidas/confirmar` (existente) | Sin cambio | `firmante.documento` pasa a **opcional** (Zod) | — |

Marcar es por ítem: todo lo que el mensajero ve ya es un ítem de su OT.

**Primera escritura de la OT.** Aplica a marcar, extra o cerrar con la OT en `enviada`.
- Bloquea la OT (`FOR UPDATE`), verifica que sea propia, la pasa a `iniciada` (con `iniciada_en` e `iniciada_por_id`) y hace la acción pedida.
- No toma el candado del pool.
- Desde ahí, la OT ya no cambia de mensajero ni se le devuelven documentos (D2).

**«No estaba».** El ítem pasa a `no_estaba` y el documento vuelve a pendientes **en el acto**, con su contador (AC3). Sale en el siguiente envío. Mientras la OT no esté cerrada, el mensajero puede corregir a «La recogí».

**«Lo físico manda».** El mensajero puede escanear o agregar como extra un documento excluido (in-house o por correo). **Se acepta:**
- la exclusión se revierte con `revertida_por_id` = el mensajero y el motivo «Recogido por el mensajero»;
- se crea la novedad `recogido_excluido`, para que Operaciones lo vea.

**Extras** (decisión 6):

| Caso | Resultado |
|---|---|
| Documento pendiente sin ítem `esperado`: por enviar o excluido | Se asegura, se agrega a esta OT con `origen = 'extra'` y se marca `recogido`. Si estaba excluido, se aplica «lo físico manda». Resultado `enlazado` |
| Su ítem está `esperado` en otra OT | Ese ítem pasa a `reubicado` y aquí se crea uno `recogido`, con novedad informativa `extra_reubicado`. Resultado `reubicado`. Es el único caso en que una OT pierde un documento sin que lo decida Operaciones: es el hecho físico. Las dos OT se bloquean `ORDER BY id` |
| Ya fue recogido, o está más adelante en el ciclo | Novedad `duplicado`, que queda como alerta persistente en «Hoy». Resultado `duplicado`; no bloquea al mensajero |
| Sin trámite aprobado | Flujo existente de LT pendiente de trámite («Asignar trámite» / «Devolver») + novedad `extra_sin_tramite`. Resultado `pendiente_tramite` |

### 7.3 Bloque 3 — `flito-logistica-flit.routes.ts` → `/api/flito/logistica/flit` + cambios en rutas existentes

| Método y ruta | Guardas | Cuerpo → respuesta | Errores |
|---|---|---|---|
| `GET /en-camino` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.consola.ver')` | → `EnCaminoDto[]`: tramos `en_ruta` a FLIT agrupados por mensajero, más lo que se espera por correo (situación `por_correo`) | — |
| `POST /recepciones` | `soloSinEnlace()`, `exigirFuncion('logistica.flit.recibir')`, `trasladoCicloLimiter` | `RecibirEnFlitCuerpo { mensajeroId, trasladoIds: uuid[1..200], excepciones: [{ documentoId, motivo }] }` → `RecepcionDto { recibidos, excepciones }`. Firma `modo = 'sesion'`; `audit()` con usuario, hora e IP; `pasarAlProveedorVigente` | 409 tramo que no está `en_ruta` |
| `POST /recepciones/correo` | `soloSinEnlace()`, `…flit.recibir`, limitador | `RecepcionCorreoCuerpo { transportadora, guia?, porCompania: [{ companiaId, costo, documentos: LlaveDocumento[1..200] }] (1..20) }` → `RecepcionDto`. Candado del pool; `asegurarDocumentos`; un tramo por compañía. Detalle debajo | 409 `DocumentoNoPendienteError` (ya recogido o más adelante); 409 `DocumentoEnOtError` (está en una OT abierta, que no cambia: espere su cierre o libérela); 422 `ProveedorLogisticaRequeridoError` (compañía sin proveedor, como hoy); 422 documento de otra compañía en el grupo |
| `GET /en-flit` | `soloSinEnlaceOProveedor()`, `…consola.ver` | → `GrupoEnFlitDto[]`: por compañía, con días en FLIT y alerta. Al proveedor, sin precios (ADR-0039 D4) | — |
| `POST /entregas-programadas` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.traslado.registrar')`, `trasladoRegistrarLimiter` | `ProgramarEntregaCuerpo { companiaId, documentoIds, mensajeroId, direccion: DireccionEntregaCuerpo \| null }` → `TrasladoCreadoDto` | 422 mensajero no asignable; 409 documento ya en un tramo vivo, o que no está `en_flit` |
| `POST /salidas-externas` | `soloSinEnlace()`, `…traslado.registrar`, limitador | `SalidaExternaCuerpo { companiaId, documentoIds, medio: 'paqueteria' \| 'tercero'; transportadora?; guia?; costo?; direccion?; receptor?: { nombre, firma } }` → `TrasladoCreadoDto` | 400 costo, guía o transportadora en paquetería; 400 firma en tercero |
| `POST /lineas/aplicar-tarifa` | `soloSinEnlace()`, `…traslado.registrar` | `{ lineaIds: uuid[1..500] }` → `{ aplicadas, sinVigencia }` | — |
| `POST /traslados/:id/entregado-transportadora` | `soloSinEnlace()`, `exigirFuncion('logistica.actas.entregar')` | `{}` → `{ ok }`. **Solo si Q4 = sí** | 409 |
| `POST /api/flito/logistica/traslados/:id/despachar` (existente) | Sin cambio | Sin `firmaEntrega`, crea la fila de `acta_firmas` con rol `entrega` y `modo = 'sesion'`. La API ya acepta la firma como opcional | — |
| `POST /traslados/:id/entregar`, destino FLIT (existente) | Sin cambio | Se conserva solo para escrituras viejas de la cola offline; la UI deja de usarla | — |
| `POST /traslados` (existente, «Registrar viaje») | Sin cambio | `medio` opcional (por defecto `mensajero`), para corrección. Sin tarifa: 422, como hoy | — |

**Recepción por correo, documento por documento:**
- **En `generado`, con o sin exclusión.** Si no tenía exclusión `por_correo`, se crea en la misma transacción, con el motivo «Recibido por correo en FLIT».
- **In-house: lo físico manda.**
  - La exclusión `in_house` se revierte, con el motivo «Recibido por correo en FLIT», y se crea la de `por_correo`.
  - El documento hace `gestion_cliente → generado → en_flit` en la misma transacción.
  - Queda en la bitácora. No hay novedad, porque las novedades cuelgan de una OT.

### 7.4 Bloque 4 — `flito-logistica-direcciones.routes.ts` → `/api/flito/logistica/direcciones`

| Método y ruta | Guardas | Cuerpo → respuesta |
|---|---|---|
| `GET /companias/:companiaId` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.direcciones.ver')` | → `DireccionClienteDto[]` (activas; el proveedor solo ve las de sus compañías) |
| `POST /companias/:companiaId` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.direcciones.gestionar')` | `DireccionClienteCuerpo` → 201 `DireccionClienteDto` (409 si el alias se repite; máximo 50 por compañía) |
| `PATCH /:id` | `…gestionar` | Parcial → `DireccionClienteDto` |
| `POST /:id/predeterminada` | `…gestionar` | → `DireccionClienteDto` (quita la anterior en la misma transacción) |
| `POST /:id/desactivar` | `…gestionar` | → `DireccionClienteDto` (nunca se borra) |

`DireccionEntregaCuerpo` (en programar entrega y en salida externa) acepta tres formas:
- `{ direccionId }`;
- `{ libre: { direccion, municipio, indicaciones?, contactoNombre?, contactoTelefono? }, guardar: boolean }`;
- `null`.

`resolverDireccionEntrega` copia todo al acta. Con `null`, el acta queda sin dirección y **no bloquea** (AC6). Si la compañía no tiene libreta, la UI preselecciona `clients.direccion`, como hoy.

### 7.5 Bloque 5 — avisos, push, historial

| Método y ruta | Guardas | Cuerpo → respuesta |
|---|---|---|
| `GET /api/flito/avisos` (existente) | `authMiddleware` (transversal) | DTO **unión** por `tipo` (§11) |
| `POST /api/flito/avisos/visto` (existente) | Sin cambio | Sin cambio |
| `GET /api/flito/avisos/historial?antes=<uuid>` | `authMiddleware` (transversal) | → `{ avisos, siguiente }`: bitácora personal con lo visto y lo no visto de los últimos 90 días, 50 por página. El cursor es opaco |
| `GET /api/flito/avisos/push/clave-publica` | `authMiddleware` (transversal) | → `{ clave: string \| null }` (`null` = push apagado en el ambiente) |
| `POST /api/flito/avisos/push/suscripciones` | `authMiddleware` (transversal), `pushLimiter` | `{ endpoint, keys: { p256dh, auth }, plataforma? }` → 201. El `endpoint` debe ser https y de un host permitido (§13.1) |
| `POST /api/flito/avisos/push/suscripciones/baja` | `authMiddleware` (transversal) | `{ endpoint }` → `{ ok }`. Solo las propias; el endpoint va en el body, nunca en el path |
| `POST /api/flito/logistica/historial/buscar` | `soloSinEnlaceOProveedor()`, `exigirFuncion('logistica.documento.ver')`, limitador | `{ placa }` (body, regla 14) → `HistorialPlacaDto[]`: trámites con sus documentos, el destino de cada uno y su estado |
| `GET /api/flito/logistica/tramites/:tramiteId/linea-tiempo` (existente) | Sin cambio | Hitos nuevos: entrada (derivada de `fecha_aprobacion`), envío a OT (con la hora de la recogida), «No estaba», exclusiones (in-house, por correo), lote y destino, tramo con medio y guía (sin costo al proveedor), recepción con sesión y cierre histórico |

Las rutas de avisos y push se agregan a `RUTAS_TRANSVERSALES` (`shared/middleware/frontera-enlace.ts:92`): el mensajero de un proveedor tiene enlace, y también debe poder suscribirse.

---

## 8. Permisos

| Código | Tipo | Bloque | Siembra | Uso |
|---|---|---|---|---|
| `logistica.recogida.ver` | consulta | 1 | `admin` (+ `proveedor` si aplica, ver abajo) | «Hoy», mensajeros por proveedor, parámetros, festivos, novedades |
| `logistica.recogida.operar` | operación | 1 | `admin` | Envíos (con su mensajero), acciones en lote, devolver documentos y «Liberar OT», parámetros, festivos, organismos en ruta, reabrir cierre, resolver novedades. Define a «Operaciones» como destinatario de avisos |
| `logistica.recogida.asignar` | operación | 1 | `admin` (+ `proveedor` si aplica) | Cambiar el mensajero de una OT enviada (D2). Define al «líder» como destinatario de avisos |
| `logistica.flit.recibir` | operación | 3 | `admin` | Recibir en FLIT (sesión) y por correo |
| `logistica.direcciones.ver` | consulta | 4 | `admin` + rol del proveedor de logística | Libreta y selector |
| `logistica.direcciones.gestionar` | operación | 4 | `admin` + rol del proveedor de logística (decisión 19) | Crear, editar, predeterminada, desactivar |

**Siembra y árbol de permisos:**
- **Familia de códigos.** Los códigos nuevos se suman a la familia `logistica.recogida.*`. Hoy esa familia solo tiene `logistica.recogida.confirmar`, la del mensajero, según lo comprobado en las migraciones y en shared-types.
  - Descripciones propuestas para el panel: «Ver la recogida», «Enviar y operar la recogida» y «Cambiar el mensajero de una OT».
- **Proveedor.** El usuario de un proveedor no envía, porque no tiene `operar`. Con `asignar`, cambia el mensajero solo de las OT de su proveedor (alcance).
- **No hay rol «líder»** (regla 14: solo `USER_ROLES`). El líder es un usuario al que el administrador da `asignar` desde el panel.
- **Rol `proveedor`:** `danny` lee la 0299 (`permisos_rol_proveedor_logistica`) y ADR-0040.
  - Si el rol ya trae el perfil de coordinador de logística, la siembra de `ver` y `asignar` lo calca y lo declara en el PR.
  - Si no, se siembra solo a `admin`.
- **Árbol.** El `padre_codigo` cuelga del nodo de acción de logística que corresponda en `packages/shared-types/src/permisos-arbol/`. Precedente: la 0281, con `accion.logistica.ver_actas` / `accion.mi_ruta.escanear`.
- **Mensajero.** No recibe funciones nuevas: usa `logistica.ruta.ver`, `logistica.recogida.confirmar` y `logistica.documento.escanear`, que ya tiene.

---

## 9. Archivos por bloque

En cada bloque:
1. **F0 contract-first,** en serie: lo hace `danny` como único agente. Incluye esquema, migraciones, shared-types, routers con guardas reales y stubs 501, y el montaje.
2. Después, **`danny` (apps/api) ∥ `jiwoon` (apps/web)**, despachados **en el mismo mensaje**, cada uno en su worktree.

Reglas del reparto:
- Ningún archivo es compartido entre `danny` y `jiwoon`. Los tipos de `packages/shared-types` quedan cerrados en F0; si un agente necesita cambiar un tipo, se vuelve a F0, en serie.
- Los tests de API son de `danny`; los E2E, de `jiwoon`.
- Los paths de API son relativos a `apps/api/src/modules/flito-logistica/`, salvo que se diga otro. Los tests van en `apps/api/__tests__/services/flito-logistica/`; `danny` confirma la carpeta vecina.

### 9.1 Bloque 1 (PR 1a API, PR 1b UI)

**F0 (`danny`, en serie):**
- `apps/api/src/db/schema/flito-logistica-recogida.ts` (nuevo: las siete tablas de §5.1, con el número y el estado de la recogida y la devolución en los ítems)
- `apps/api/src/db/schema.ts` (barril)
- `apps/api/src/db/schema/flito-logistica.ts` (enum + `gestion_cliente`)
- `apps/api/src/db/schema/tramites.ts` (`logistica_en_ruta`)
- `apps/api/src/db/schema/nucleo.ts` (`clients.logistica_habilitada_en`)
- `apps/api/src/db/migrations/NNNN_flito_logistica_doc_estado_gestion_cliente.sql`
- `apps/api/src/db/migrations/NNNN_flito_logistica_recogida.sql`
- `apps/api/src/db/migrations/NNNN_permisos_logistica_recogida.sql`
- `apps/api/src/db/migrations/NNNN_flito_logistica_depuracion_historico.sql` (con la fecha fija prevista; el hilo la confirma al integrar, §6)
- `packages/shared-types/src/flito-logistica-recogida.ts` (nuevo, con los errores del envío y de la devolución de §11)
- `packages/shared-types/src/flito-logistica.ts` (estado, label, `simplificarEstadoLogistica`, transiciones)
- `packages/shared-types/src/index.ts`
- `flito-logistica-recogida.routes.ts` (nuevo, stubs, incluidos `POST /devoluciones` y `POST /ots/:otId/liberar`)
- `apps/api/src/app.ts` (montaje en `/api/flito/logistica/recogida`, antes de la línea 352)

No se tocan `config/env.ts`, `.env.example` ni `server.ts` en este bloque: no hay corte.

**`danny` (1a):**
- `flito-logistica.elegibilidad.ts` (nuevo): `tramiteEnLogisticaSql`, `ltPendienteSql`, `placaPendienteSql`, `fechaEntradaSql` **[P-C]** y `asegurarDocumentos`.
- `flito-logistica.dias-habiles.ts` (nuevo, puro): `esDiaHabil`, `diaEfectivo`, `diasHabiles` y `cuentaParaAlerta` **[D6]**.
- `flito-logistica-recogida.pool.ts` (nuevo): `poolHoy`, con situaciones, días, alertas, cifras, facetas, recogidas del día, tope y filtros. La rama `bloqueo = 'sin_proveedor'` lleva **[SIN-PROVEEDOR]**.
- `flito-logistica-recogida.envio.ts` (nuevo):
  - el envío todo o nada de lo seleccionado, con una asignación explícita por OT y los pasos de §3.6;
  - `conflictosDeProveedor`, pura y exportada para el test;
  - crea OT nuevas, a las que no se agrega nada (P-A);
  - asigna el número del día y `enviada_en`, bajo el candado del pool.
- `flito-logistica-recogida.devolucion.ts` (nuevo): `devolverDocumentos`, la devolución todo o nada de §3.6, con sus dos entradas: documentos sueltos y «Liberar OT» **[OT-ABIERTA]**. Hace la cascada a OT `liberada` y recogida `anulada`.

  El envío y la devolución toman el candado del pool.
- `flito-logistica-recogida.errors.ts` (nuevo, sigue a `flito-logistica-traslados.errors.ts`):
  - `DocumentosNoEnviablesError` y `DocumentosNoDevolviblesError` (409, `{ documentos }`);
  - `VersionOtError`, `OtIniciadaError`, `OtCerradaError` y `OtLiberadaError`.
- `flito-logistica-recogida.acciones.ts` (nuevo): acciones en lote (§3.7).
- `flito-logistica-recogida.asignacion.ts` (nuevo):
  - mensajeros por proveedor, con `ultimo { id, usadoEn }`;
  - cambio de mensajero (D2), con `version` y `exigirMensajeroDeOt`.
- `flito-logistica-recogida.service.ts` (nuevo): parámetros, festivos, organismos en ruta y reabrir cierre.
- `flito-logistica.mensajeros.ts` (§3.6.1):
  - `mensajerosParaOt`, `proveedoresDeMensajeros`, `exigirMensajeroDeOt` y `MensajeroDeOtroProveedorError` (422, lista opcional);
  - todo sobre `candidatos` y `esAsignable`, sin duplicar la regla de R14;
  - sin constante para los mensajeros de FLITO: la regla de las 17:40 los deja fuera.
- `flito-logistica-recogida.routes.ts` (implementación, con `recogidaLoteLimiter` en el envío, el lote y la devolución).
- `flito-logistica.consulta.ts`:
  - el filtro «Pendiente» pasa a `tramiteEnLogisticaSql` + `ltPendienteSql` (§3.3);
  - etiquetas de `gestion_cliente` y de «Cerrado sin recogida (depuración)»;
  - hito de cierre histórico en `lineaTiempoTramite`.
- `flito-logistica.base.ts`, solo si la máquina de transiciones vive aquí.
- `flito-logistica.pendientes-firma.ts`: excluir `gestion_cliente`.
- `apps/api/src/modules/flito-parametrizacion/flito-parametrizacion.routes.ts` (línea ~213, el PATCH de compañía): cuando `logisticaAutogestionable` pasa a `false`, fija `logistica_habilitada_en = now()` **[P-C]**.
  - Si `apps/api/src/modules/clients/clients.pii.ts` o `flito-parametrizacion/flito-logistica-proveedor-compania.service.ts` también escriben el flag, se hace lo mismo allí.
  - `danny` lo confirma con un `grep -n logisticaAutogestionable` sobre esos tres archivos, sin barrido.

**Tests (P1):**
- `recogida-elegibilidad.test.ts`: entrada, P-C, cierres, placa sin resucitar y materialización idempotente.
- `dias-habiles.test.ts`.
- `recogida-pool.test.ts`:
  - situaciones y su orden;
  - alerta desde 3, festivo y D6;
  - tope de 2.000;
  - compañía encendida sin proveedor → `bloqueado · sin_proveedor`, con alerta [SIN-PROVEEDOR];
  - un documento devuelto vuelve a `por_enviar` con su contador sin reiniciar, y cuenta en `porEnviar`, no en `enOt`;
  - `recogidas` trae las de hoy, también las anuladas, con su número y su estado, y `recogidasHoy` cuenta solo las enviadas;
  - un in-house de hace más de 30 días no sale sin filtro, y sí con `situaciones: ['in_house']`.
- `recogida-envio.test.ts`. **Control de proveedor (tercera tanda):**
  - lote de un solo proveedor con el mensajero del lote → 201, una OT por organismo, todas con ese mensajero;
  - **documento de una compañía de otro proveedor** con el mensajero del lote → 422 `MENSAJERO_DE_OTRO_PROVEEDOR`:
    - la lista trae exactamente los documentos de esa OT;
    - cada entrada trae solo las claves `tramiteId`, `tipoDocumento` y `proveedorLogisticaId`, sin placa ni nombres;
    - no se crea nada: los conteos de recogidas, OT, ítems y documentos no cambian, y esos documentos siguen `por_enviar`;
  - la misma petición con un mensajero de ese proveedor para esa OT → 201, con dos OT y un mensajero distinto en cada una;
  - la misma petición sin los documentos en conflicto (deseleccionados) → 201. Esos documentos siguen `por_enviar`, sin exclusión, bitácora ni `audit()` propios;
  - par con documentos y sin asignación, en una petición armada a mano sin la UI → 422;
  - mensajero de FLITO (sin proveedor) → 422 `MENSAJERO_DE_OTRO_PROVEEDOR` (regla de las 17:40);
  - compañía que cambia de proveedor entre la lectura y el envío → 422, con el proveedor nuevo en la lista;
  - `generado` con un proveedor estampado viejo → queda alineado al vigente (`pasarAlProveedorVigente`).
- `recogida-envio.test.ts`. **Estado, atomicidad y P-A:**
  - documento ya en una OT → 409 `DOCUMENTOS_NO_ENVIABLES` (`en_ot`), y no se crea nada;
  - un documento `bloqueado` → 409 (`bloqueado`);
  - con un 409 y un 422 a la vez, responde el 409;
  - R14 (mensajero inactivo) → 422 `MENSAJERO_NO_ASIGNABLE`, sin crear nada;
  - AC1;
  - lo no seleccionado y lo aprobado después del envío quedan por enviar, y no se suman a la OT enviada (P-A);
  - dos envíos el mismo día crean OT distintas del mismo organismo;
  - número del día: tres envíos el mismo día son 1, 2 y 3; si se anula la 2, el siguiente es el 4; al día siguiente vuelve a empezar en 1;
  - `Idempotency-Key` repetida → la misma respuesta 201 y una sola recogida.
- `recogida-devolucion.test.ts` (nuevo, D2):
  - devolver un documento de una OT `enviada` → 200. El ítem queda `devuelto`, con quién, cuándo y el motivo; el documento vuelve a `por_enviar` con su contador; la OT sigue `enviada` con el resto;
  - devolver el último documento de una OT → OT `liberada`. Si era la última OT con documentos, la recogida pasa a `anulada`;
  - documentos de dos OT en una sola petición;
  - todo o nada: con un documento de una OT `iniciada` o `cerrada` (fixture) → 409 `DOCUMENTOS_NO_DEVOLVIBLES` (`ot_iniciada`, `ot_cerrada`), y no se devuelve ninguno;
  - el segundo clic sobre un documento ya devuelto → 409 (`no_en_ot`);
  - «Liberar OT» devuelve todos con motivo obligatorio (400 sin él), y responde 409 con la OT `iniciada`, `cerrada` o `liberada`;
  - un evento `devuelto_de_ot` por documento y un solo `audit()`; la lista del 409 trae solo ids opacos;
  - a una OT enviada no se le agrega nada: el documento devuelto sale en el siguiente envío, en una OT nueva.
- `recogida-acciones.test.ts`: la matriz de §3.7 (con `en_ot`, también en «Volver a pendientes»), motivo obligatorio, AC4 y «Lo gestiona el cliente» deshecho después de 30 días.
- `recogida-asignacion.test.ts`:
  - D1: la lista trae solo los mensajeros de ese proveedor, sin los de FLITO;
  - `ultimo` con `usadoEn`, que cuenta un cambio D2;
  - D2: cambio hasta que empieza, y versión;
  - mensajero de otro proveedor → 422 `MENSAJERO_DE_OTRO_PROVEEDOR`;
  - R14.
- `recogida.routes.test.ts`: guardas (también las de `/devoluciones` y `/liberar`), 400/403/404, par repetido en `asignaciones` → 400, «Liberar OT» sin motivo → 400, y que no haya PII en la query.
- `depuracion-historico.test.ts` (P-B):
  - el literal es una fecha válida y no futura;
  - fixtures lejos a ambos lados de la fecha: un aprobado de 2020 se cierra, uno de hoy no;
  - NOTICE y reapertura.

**`jiwoon` (1b):**
- `apps/web/src/components/flito/logistica/hoy/EtapaHoy.tsx` (nuevo): cifras, cuatro estados, aviso de `truncado`, las recogidas del día con su número, su hora y su estado, y la sección de OT.
- `hoy/FiltrosHoy.tsx` (nuevo): compañía, OT, fecha de creación, organismo, tipo y «Con alerta», más «Agrupar por: compañía · OT · ninguna».
- `hoy/ListaHoy.tsx` (nuevo): filas por documento con días, alerta y situación; grupos; selección por fila, por grupo y «todo lo filtrado», con tope de 500.
- `hoy/BarraAccionesLote.tsx` (nuevo):
  - «Mandar a recoger (N)», la primaria;
  - las tres acciones, con «aplica a N de M»;
  - el resultado del lote, con los omitidos en lenguaje de negocio.
- `hoy/ModalEnvio.tsx` (nuevo):
  - el mensajero del lote, preseleccionado con el `ultimo` más reciente de los proveedores de la selección;
  - las OT que se van a crear, con su proveedor y su mensajero, que se puede cambiar por OT, también por otro del mismo proveedor (excepción, decisión de David);
  - la acción de grupo: un mensajero de un proveedor para todas sus OT marcadas (solo UI);
  - las OT en conflicto, con sus dos salidas: un mensajero de su proveedor, o no enviar esos registros;
  - «Mandar a recoger» bloqueado mientras quede un conflicto;
  - el 409 y los 422, resueltos en la misma modal (§3.6);
  - el modo «Cambiar mensajero», con «Guardar cambios»: devuelve lo desmarcado y cambia el mensajero de las OT que siguen con documentos (§3.6, supuesto 24).
- `hoy/ModalMotivoAccion.tsx` (nuevo): motivo obligatorio en in-house y por correo.
- `hoy/OtsRecogidas.tsx` (nuevo): las recogidas con su número, su hora y su estado, y sus OT con su proveedor y su mensajero; «Cambiar mensajero» mientras no empiece, con la lista de su proveedor; «Ver documentos»; «Liberar OT», con motivo. La recogida anulada se ve sin acciones.
- `hoy/PanelDocumentosRecogida.tsx` (nuevo): el panel «Ver documentos» de una recogida, por mensajero, con «Devolver a pendientes» por documento. El 409 de una OT que ya empezó se muestra con un toast y recarga.
- `hoy/ParametrosRecogida.tsx` (nuevo): días de alerta, tipos de trámite con placa y organismos en ruta.
- `hoy/FestivosLogistica.tsx` (nuevo).
- `apps/web/src/lib/recogidaHoy.ts` (nuevo, puro): `filtrarHoy`, `agruparHoy`, `accionesAplicables`, `otsDelEnvio` y `cuerpoDelEnvio`.
- `apps/web/src/lib/api.ts` (cliente; §10).
- `apps/web/src/pages/FlitoLogistica.tsx` (pestaña «Hoy», la primera).
- `apps/web/src/content/ayuda/flito_logistica.md` (delta, con `flit-ayuda-flito`).
- `apps/web/e2e/tests/flito-logistica-recogida.spec.ts` (nuevo):
  - filtrar, agrupar, seleccionar el grupo y aplicar una acción;
  - seleccionar registros de dos proveedores, ver el conflicto, elegir un mensajero del otro proveedor y enviar;
  - repetir deseleccionando los registros en conflicto, y comprobar que siguen por enviar;
  - desde «Ver documentos», devolver un documento y verlo de nuevo en pendientes; devolver el último y ver la recogida «Anulada».

### 9.2 Bloque 2 (un PR)

**F0:**
- `apps/api/src/db/schema/flito-logistica-recogida.ts` (lotes, novedades)
- `apps/api/src/db/schema/nucleo.ts` (`logistica_destino`)
- `apps/api/src/db/schema/flito-logistica-traslados.ts` (`motivos_llegada.clave`)
- `apps/api/src/db/migrations/NNNN_flito_logistica_ruta_mensajero.sql`
- `packages/shared-types/src/flito-logistica-recogida.ts`: paradas, `MarcarItemCuerpo`, extras, cierre, novedades con `recogido_excluido` y `MiRutaDto`. La interfaz `MiRuta`, hoy local en `consulta.ts`, se muda aquí.
- `flito-logistica-recogida.routes.ts` (stubs de las rutas del mensajero; el router ya está montado, así que `app.ts` no cambia)

**`danny`:**
- `flito-logistica-recogida.ruta.ts` (nuevo):
  - paradas en **una** consulta, con `otVisibleEnRuta` **[CONFIRMA-LIDER]**;
  - marcar por ítem;
  - la primera escritura: OT `iniciada` (D2), que cierra el cambio de mensajero y la devolución;
  - los 409 del mensajero, `OtReasignadaError` e `ItemDevueltoError`, en `flito-logistica-recogida.errors.ts`;
  - extras, cerrar OT y lotes;
  - «lo físico manda».
- `flito-logistica.recogida.ts`: extraer `registrarFirmanteYActasOrganismo(tx, …)` con la cédula opcional. Lo reusan `confirmarRecogida` y el cierre.
- `flito-logistica.escaneo.ts`:
  - si el documento existe en `generado`, el escaneo lo **adopta** (con `asegurarDocumentos`, que también asegura la placa hermana) y lo transiciona, en lugar de quedarse en el `onConflictDoNothing` de la línea 298;
  - si ya está recogido o más adelante, crea la novedad `duplicado`;
  - si está excluido, aplica «lo físico manda».
- `flito-logistica.consulta.ts`: `miRuta` compone `paradas`.
- `flito-logistica.routes.ts`: Zod de `/recogidas/confirmar` con `documento` opcional.
- `flito-logistica-motivos.service.ts`: un motivo con `clave` no se desactiva ni se renombra.
- `apps/api/src/modules/flito-parametrizacion/flito-parametrizacion.routes.ts` + `apps/api/src/modules/clients/clients.pii.ts`: `logisticaDestino` en la lectura y la escritura de la compañía.
- Tests:
  - `recogida-ruta.test.ts`: AC2; «No estaba» vuelve en el acto (AC3); y la carrera con la devolución: marcar un ítem devuelto responde 409, y con la OT ya iniciada la devolución responde 409 (`ot_iniciada`);
  - `recogida-extras.test.ts`: incluye «lo físico manda» y el reubicado;
  - `escaneo-adopta-generado.test.ts`;
  - `recogidas-confirmar-sin-cedula.test.ts`.

**`jiwoon`:**
- `apps/web/src/pages/FlitoRuta.tsx` (paradas + entregas)
- `components/flito/ruta/ListaParadas.tsx`, `ParadaOt.tsx`, `ItemParada.tsx`, `CierreOt.tsx`, `LotesPorDestino.tsx` y `ExtraParada.tsx` (nuevos; `ExtraParada` reusa `IngresoManual.tsx` y el escáner)
- `components/flito/ruta/PasoFirma.tsx` (sin cédula en el cierre de OT)
- `components/flito/ruta/recogidaTipos.ts`
- `apps/web/src/lib/offlineQueue.ts`: operaciones marcar, extra y cerrar con `Idempotency-Key`. Un conflicto 409 se muestra.
- `components/clientes/ServiciosCliente.tsx` («Destino al cerrar la OT»)
- `components/flito/logistica/TabMotivosLlegada.tsx` (motivo de sistema bloqueado)
- `components/flito/logistica/hoy/NovedadesRecogida.tsx` (nuevo)
- `apps/web/src/lib/api.ts`
- `apps/web/src/content/ayuda/flito_logistica_ruta.md`
- `apps/web/e2e/tests/flito-ruta-recogida.spec.ts`

UX del mensajero (plan): una pantalla por parada, botones de 48 px o más, texto de 16 px o más, una acción primaria, trato de usted, «licencia» en vez de «LT» y offline con cola.

### 9.3 Bloque 3 (PR 3a API, PR 3b UI)

**F0:**
- `apps/api/src/db/schema/flito-logistica-traslados.ts` (traslados, líneas, firmas; `clave` ya está)
- `apps/api/src/db/schema/finanzas.ts` (CHECK de concepto)
- `NNNN_flito_logistica_tramos_medio.sql`, `NNNN_flito_tarifas_logistica_flit_cliente.sql`, `NNNN_permisos_logistica_flit_recibir.sql`
- `packages/shared-types/src/flito-estados.ts` (`CONCEPTOS_TARIFA`, `CONCEPTO_TARIFA_LABEL`, `esConceptoLogistica`)
- `packages/shared-types/src/flito-logistica-tramos.ts` (nuevo, con `RecepcionCorreoCuerpo` por compañía y con llaves)
- `packages/shared-types/src/flito-logistica.ts` (tipos de traslado y línea: `medio`, concepto ampliado)
- `flito-logistica-flit.routes.ts` (nuevo, stubs)
- `apps/api/src/app.ts`

**`danny` (3a):**
- `flito-logistica-precios.ts` (§3.9)
- `flito-logistica-traslados.nucleo.ts` (nuevo, §3.11)
- `flito-logistica-traslados.service.ts` (usa el núcleo; sin el $0 para viajes nuevos; `medio` en la corrección)
- `flito-logistica-tramos-auto.service.ts` (nuevo: los eventos)
- `flito-logistica-recogida.ruta.ts` (`cerrarOt` → lotes → núcleo; rellena `lotes.traslado_id`)
- `flito-logistica-flit.service.ts` (nuevo): en camino, en FLIT, recepciones, programar, salidas y aplicar tarifa. La recepción por correo:
  - toma el candado del pool y usa `asegurarDocumentos`;
  - acepta documentos in-house («lo físico manda»);
  - responde 409 si el documento está en una OT abierta.
- `flito-logistica-traslados-ciclo.service.ts` (despacho y llegada con `modo = 'sesion'`; traslado del cobro de §3.10)
- `flito-logistica-traslados-liquidacion.ts` (**línea 64**: conceptos nuevos; excluir `sin_tarifa`)
- `flito-logistica.acta-pdf.ts` («Confirmado en FLITO por <usuario>, <fecha>» cuando `modo = 'sesion'`; tipo de documento por fila)
- `flito-logistica-traslados.errors.ts`
- `apps/api/src/modules/flito-parametrizacion/flito-tarifas.service.ts`, más su validación de conceptos en `flito-parametrizacion.routes.ts` si la tiene.
- Revisar los filtros `tipo = LT` en `traslados.service`, `ciclo`, `acta-pdf` y `escaneo`, para que la placa viaje (§13.6).
- Tests:
  - `tramos-precio.test.ts`;
  - `tramos-cobro.test.ts`;
  - `tramos-auto.test.ts`: incluye la recepción por correo con dos compañías, el documento in-house y el 409 de un documento en OT;
  - `tramos-sesion.test.ts`;
  - `en-flit.test.ts`;
  - `liquidacion-conceptos-nuevos.test.ts`.

**`jiwoon` (3b):**
- `components/flito/logistica/en-camino/EtapaEnCamino.tsx` (nuevo: «Recibí todo lo de <mensajero> (N)», con excepciones)
- `en-camino/ModalRecepcionCorreo.tsx` (nuevo: costo por compañía)
- `components/flito/logistica/en-flit/EtapaEnFlit.tsx` (nuevo: por compañía, con días, alerta y acciones por lote)
- `en-flit/ModalProgramarEntrega.tsx` y `en-flit/ModalSalidaExterna.tsx` (nuevos; hasta el bloque 4, la dirección es libre o vacía)
- `components/flito/ruta/LlegadaFlit.tsx` (sin firma: «Esperando confirmación de FLIT»)
- `components/flito/logistica/ModalDespacharActa.tsx` (botón de confirmación con sesión, sin lienzo)
- `components/flito/ruta/PasoEntrega.tsx` (entrega «Recoger en FLIT y entregar»)
- `apps/web/src/pages/tarifas/PanelLogistica.tsx` (tercera tarifa)
- `components/finanzas/PanelViajesLogistica.tsx` (medio, conceptos nuevos, «sin tarifa»)
- `components/flito/logistica/FilaViajeLogistica.tsx` (medio y guía)
- `apps/web/src/pages/FlitoLogistica.tsx` (pestañas «En camino» y «En FLIT»)
- `apps/web/src/lib/tramos.ts` (nuevo, puro) y `apps/web/src/lib/api.ts`
- La ayuda, en los dos `.md` de logística
- `apps/web/e2e/tests/flito-logistica-en-flit.spec.ts`

### 9.4 Bloque 4 (un PR)

**F0:**
- `apps/api/src/db/schema/flito-logistica-direcciones.ts` (nuevo)
- `apps/api/src/db/schema/flito-logistica.ts` (columnas del acta)
- `apps/api/src/db/schema.ts`
- `NNNN_flito_cliente_direcciones.sql`, `NNNN_permisos_logistica_direcciones.sql`
- `packages/shared-types/src/flito-logistica-direcciones.ts` (nuevo)
- `packages/shared-types/src/flito-logistica-tramos.ts` (`DireccionEntregaCuerpo` + `{ direccionId }`)
- `flito-logistica-direcciones.routes.ts` (nuevo, stubs)
- `apps/api/src/app.ts`

**`danny`:**
- `flito-logistica-direcciones.service.ts` (nuevo)
- `flito-logistica.direccion-entrega.ts` (nuevo: `resolverDireccionEntrega`)
- `flito-logistica-traslados.nucleo.ts` (copia desde la libreta)
- `flito-logistica.consulta.ts` (`miRuta`: municipio, indicaciones, teléfono)
- `flito-logistica.acta-pdf.ts` (dirección completa)
- Tests: `direcciones.test.ts`, `direccion-entrega-copia.test.ts`

**`jiwoon`:**
- `components/flito/logistica/direcciones/LibretaDirecciones.tsx`, `FormDireccion.tsx`, `SelectorDireccion.tsx` (nuevos)
- `en-flit/ModalProgramarEntrega.tsx` y `en-flit/ModalSalidaExterna.tsx`: usan el selector, con la predeterminada preseleccionada, «Otra dirección», «Guardar para la próxima» y vacío permitido.
- `components/clientes/ServiciosCliente.tsx` (sección de libreta en la ficha)
- `components/flito/ruta/PasoEntrega.tsx` («Abrir en mapas» con dirección y municipio)
- `apps/web/src/lib/api.ts` y la ayuda
- `apps/web/e2e/tests/flito-logistica-direcciones.spec.ts`

### 9.5 Bloque 5 (PR 5a API, PR 5b UI)

**F0:**
- `apps/api/src/db/schema/flito-avisos.ts`
- `NNNN_flito_avisos_logistica_push.sql`
- `packages/shared-types/src/flito-avisos.ts` (tipos, unión, push)
- `apps/api/package.json` + `package-lock.json` (`web-push`; pasa por `william`)
- `apps/api/src/config/env.ts` + `apps/api/.env.example` (`WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`)
- `apps/api/src/modules/flito-avisos/flito-avisos-push.routes.ts` (nuevo, stubs)
- `flito-logistica-historial.routes.ts` (nuevo, stub)
- `apps/api/src/app.ts`
- `apps/api/src/shared/middleware/frontera-enlace.ts` (`RUTAS_TRANSVERSALES`)

**`danny` (5a):**
- `flito-avisos/flito-avisos.escritura.ts`: `encolarAvisoLogistica(tx, evento)`, con destinatarios por `usuariosConFuncion` + el alcance del proveedor, `clave` y `push_estado`.
- `flito-avisos/flito-avisos.service.ts` (unión, historial)
- `flito-avisos/flito-avisos-push.service.ts` (nuevo): suscribir, baja, enviar con `web-push` y lista de hosts.
- `flito-avisos/flito-avisos-push.despacho.ts` (nuevo): patada posterior al commit + barrido de 60 s con `SKIP LOCKED`, lease de 2 min y reintentos a 1, 5 y 15 min. Al cuarto fallo, `fallido`.
- `flito-avisos/flito-avisos.cron.ts` (purga de las suscripciones con 5 o más fallos consecutivos)
- `flito-logistica-alertas.cron.ts` (nuevo):
  - latido de 5 min;
  - ventana de 07:00 a 08:00 en hora de Bogotá, solo en días hábiles (`esDiaHabil` con festivos);
  - `withLock('flito-logistica-alertas', 10 min)` y `ultimoDia` por proceso;
  - sin variable de entorno: solo crea avisos idempotentes por `clave`, como `flito-avisos.cron.ts`;
  - avisos agregados por usuario:
    - `alerta_sin_recoger` (documentos con alerta);
    - `alerta_ot_abierta` (OT `enviada` o `iniciada` desde un día hábil anterior) **[OT-ABIERTA]**;
    - `alerta_en_flit`.
- `apps/api/src/server.ts` (start y stop del cron de alertas y del despacho)
- Emisores:
  - `flito-logistica-recogida.envio.ts` (`ot_asignada` a cada mensajero del envío);
  - `flito-logistica-recogida.asignacion.ts` (`ot_asignada` al mensajero nuevo, al cambiarlo);
  - `flito-logistica-recogida.ruta.ts` (OT cerrada, novedades);
  - `flito-logistica-flit.service.ts` (llegada, entrega programada);
  - `flito-logistica-traslados-ciclo.service.ts` (entregado);
  - `flito-logistica-alertas.cron.ts` (alertas).
- `flito-logistica.linea-tiempo.ts` (nuevo): **se extraen** `lineaTiempoTramite` y `lineaTiempoDocumento` de `consulta.ts` y se añaden los hitos.
- `flito-logistica-historial.service.ts` (nuevo)
- Tests:
  - `avisos-logistica.test.ts`;
  - `avisos-push-despacho.test.ts`: envío simulado, 410 → borrado, host no permitido → 400;
  - `alertas-cron.test.ts`: día hábil, festivo, idempotencia por clave;
  - `linea-tiempo-placa.test.ts`.

**`jiwoon` (5b):**
- `apps/web/public/sw.js`: `push` siempre con `waitUntil(showNotification)`; `notificationclick` solo a rutas internas permitidas; `VERSION` pasa a `flit-sw-v2`.
- `apps/web/src/lib/push.ts` (nuevo): clave pública, suscribir y baja. Se resincroniza al iniciar sesión y da de baja al cerrarla.
- `components/flito/ruta/ActivarAvisos.tsx` (nuevo): permiso con un gesto, y guía para iPhone con FLITO instalado e iOS 16.4 o superior.
- `components/flit/AvisosUsuario.tsx` (tipos nuevos con enlace, «Ver todos»)
- `components/flit/BitacoraAvisos.tsx` (nuevo)
- `apps/web/src/pages/FlitoLogistica.tsx`: consola por etapas (Hoy, En camino, En FLIT, Entregas, Historial), y un menú «Configuración» con motivos, viajes adicionales, direcciones, parámetros y festivos.
- `components/flito/logistica/consolaLogistica.tsx` (mapa de etapas)
- `components/flito/logistica/historial/EtapaHistorial.tsx` (nuevo: búsqueda por placa en el body; actas y viajes)
- `components/flito/logistica/LineaTiempoDetalle.tsx` (destino por documento, in-house, medio y guía, cierre)
- `components/flito/logistica/TabEntregas.tsx` (pasa a ser la etapa «Entregas»)
- La ayuda, en los dos `.md`
- `apps/web/e2e/tests/flito-logistica-consola-etapas.spec.ts` y `apps/web/e2e/tests/flito-avisos-push.spec.ts` (suscripción y campana; la entrega real del push se prueba en DEV con un celular)
- `main.tsx` no cambia: ya registra el SW en producción.

---

## 10. Archivos de producto cerca del techo de 800 líneas

Conteo efectivo (sin blancos ni comentarios), medido hoy. Ninguno llega a 800 y ninguno está en la lista congelada de `eslint.config.mjs`. Estos son los que crecerían con esta Épica:

| Archivo | Efectivas / brutas | Riesgo | Cómo partir |
|---|---|---|---|
| `components/flito/logistica/ViajesACliente.tsx` | 517 / 561 | El más grande de la UI | No crece: los flujos nuevos viven en `en-flit/` y `en-camino/` |
| `flito-logistica.routes.ts` | 494 / 639 | Absorbería todas las rutas nuevas | Un router por subdominio: `recogida` (bloques 1 y 2), `flit`, `direcciones` e `historial`. Aquí solo se toca un Zod |
| `flito-logistica-recogida.routes.ts` (nuevo) | — | Junta unas 23 rutas de los bloques 1 y 2 | Si pasa de ~600 efectivas, los esquemas Zod se mudan a `flito-logistica-recogida.esquemas.ts` |
| `apps/web/src/lib/api.ts` | 493 / 876 | Recibe el cliente de los cinco bloques (~25–35 líneas por bloque; el bloque 1 trae más rutas) | Si pasa de ~650 efectivas, el cliente de logística se muda a `src/lib/api/logistica.ts`, construido sobre el helper de `api.ts` y re-exportado desde `api.ts`. Sigue siendo «solo vía `api.ts`» (regla 8), y `flit-code-review` lo valida |
| `flito-logistica.consulta.ts` | 472 / 577 | Línea de tiempo, mi ruta y pendiente | Las consultas nuevas van en archivos `flito-logistica-recogida.*`. En el bloque 5, la línea de tiempo se **extrae** a `flito-logistica.linea-tiempo.ts` |
| `flito-logistica-traslados-ciclo.service.ts` | 442 / 509 | Sesión y traslado del cobro | El traslado del cobro va en el núcleo (`traslados.nucleo.ts`), y el ciclo solo lo llama |
| `components/flito/logistica/TabMotivosLlegada.tsx` | 422 / 454 | Cambio mínimo (motivo de sistema) | Sin partir |
| `apps/web/src/pages/FlitoLogistica.tsx` | 341 / 401 | El bloque 5 lo reorganiza | Solo queda el cascarón de etapas; cada etapa va en su archivo |

El bloque 1 reparte su lógica en ocho archivos nuevos (elegibilidad, días hábiles, pool, envío, devolución, acciones, asignación y errores) para que ninguno se acerque al techo. `flito-logistica.mensajeros.ts`, que hoy no llega a 100 líneas, crece en unas 40.

---

## 11. Impacto en `packages/shared-types`

Archivos nuevos:
- `flito-logistica-recogida.ts` (bloques 1 y 2);
- `flito-logistica-tramos.ts` (bloques 3 y 4);
- `flito-logistica-direcciones.ts` (bloque 4).

Archivos que cambian y obligan al **grep de usos en `apps/web`** (regla 7) en F0:

| Tipo | Cambio | Usos conocidos a revisar |
|---|---|---|
| `EstadoDocumentoLogistica` + labels + `simplificarEstadoLogistica` | `gestion_cliente` | Mapas exhaustivos: `rotuloEvento.ts`, `LineaTiempoDetalle.tsx`, filtros de `TabTramites.tsx`, `TorreLogistica.tsx` / `flito-torre-logistica.ts`. El `tsc` los marca si son `Record<…>` exhaustivos |
| `CONCEPTOS_TARIFA` / `ConceptoTarifa` | `logistica_flit_cliente` | `PanelLogistica.tsx`, páginas de tarifas, `PanelViajesLogistica.tsx` y `flito-tarifas.service.ts` |
| `TipoAvisoUsuario` / `AvisoUsuarioDto` | Unión discriminada por `tipo` | `AvisosUsuario.tsx`, y quien consuma `GET /api/flito/avisos` |
| `MiRuta` (hoy local en `consulta.ts`) | Pasa a `MiRutaDto`, con `paradas` | `FlitoRuta.tsx`, `recogidaTipos.ts` y la cola offline |

DTO principales (nombres de contrato; el detalle lo cierra `danny` en F0). Ninguno lleva propietario.

**Bloque 1 — «Hoy», envío y OT:**
- `LlaveDocumento { tramiteId, tipoDocumento: 'licencia_transito' | 'placa' }`.
- `SituacionHoy = 'por_enviar' | 'en_ot' | 'por_correo' | 'in_house' | 'bloqueado'`.
- `HoyRecogidaDto { hoy, esDiaHabil, generadoEn, truncado, total, cifras, documentos: DocumentoHoyDto[], recogidas: RecogidaResumenDto[], ots: OtRecogidaDto[], facetas, parametros }`.
  - `cifras = { porEnviar, enOt, porCorreo, inHouse, bloqueados, conAlerta, otsAbiertas, recogidasHoy }`. Un documento devuelto cuenta en `porEnviar`, no en `enOt`. `recogidasHoy` cuenta solo las `enviada`.
  - `recogidas` trae las recogidas de hoy, también las anuladas, más las de días anteriores que siguen con una OT abierta. Con las de hoy, la modal anticipa el número de la siguiente; es una vista previa, y el número real lo asigna el servidor.
  - `ots` trae las `enviada` e `iniciada` de cualquier día, más las cerradas o liberadas hoy.
- `EstadoRecogida = 'enviada' | 'anulada'`.
- `RecogidaResumenDto { id, numero, estado, enviadaEn, enviadaPorNombre, documentos, devueltos, ots }`.
  - `documentos` son los vigentes, los que siguen en sus OT; `devueltos`, los que Operaciones devolvió; `ots`, cuántas tiene. Se calculan de los ítems: la columna `documentos` de la recogida es lo que mandó y no baja.
  - El mensajero principal de la tarjeta lo deriva la UI de `ots`: el que lleva más documentos.
- `DocumentoHoyDto { tramiteId, tipoDocumento, documentoId | null, idFlit, placa, tipoTramite, companiaId, companiaNombre, organismoCodigo | null, organismoNombre | null, proveedorLogisticaId | null, proveedorNombre | null, tramiteCreadoEn, entroEn, dias, alerta, situacion, bloqueo?, exclusion?: { tipo: 'in_house' | 'por_correo', motivo, creadaEn, creadaPorNombre }, ot?: { id, recogidaId, recogidaNumero, enviadaEn, estado, mensajeroNombre } }`.
  - `proveedorLogisticaId` es el proveedor vigente de la compañía. La modal lo usa para detectar los conflictos.
- `FacetasHoyDto { companias: [{ id, nombre, total }], pares: [{ organismoCodigo, organismoNombre, proveedorLogisticaId, proveedorNombre, total }], ots: [{ id, enviadaEn, organismoNombre, proveedorNombre, mensajeroNombre, total }], organismos: [{ codigo, nombre, total }], tiposDocumento: [{ tipo, total }] }`.
- `OtRecogidaDto { id, recogidaId, recogidaNumero, enviadaEn, organismoCodigo, organismoNombre, proveedor: { id, nombre }, mensajero: { id, nombre }, asignadoPorNombre, asignadoEn, estado, iniciadaEn | null, diasAbierta, alerta, version, cifras: { esperados, recogidos, noEstaba, devueltos } }`.
- `MensajerosProveedorDto { proveedor: { id, nombre }, mensajeros: [{ id, nombre }], ultimo: { id, usadoEn } | null }`.
- `EnvioCuerpo { documentos: LlaveDocumento[], asignaciones: AsignacionOtCuerpo[] }`, con `AsignacionOtCuerpo { organismoCodigo, proveedorLogisticaId, mensajeroId }`.
- `EnvioRecogidaDto { recogidaId, numero, enviadaEn, enviados, ots: OtRecogidaDto[] }`. No lleva `omitidos`, porque el envío es todo o nada.
- Errores del envío, con sus listas de ids opacos:
  - `DocumentoNoEnviable { tramiteId, tipoDocumento, motivo: MotivoNoEnviable }`, con `MotivoNoEnviable = 'en_ot' | 'ya_excluido' | 'organismo_fuera_de_ruta' | 'bloqueado' | 'sin_datos' | 'no_pendiente'`;
  - `DocumentoConflictoProveedor { tramiteId, tipoDocumento, proveedorLogisticaId }`;
  - `CODIGOS_ERROR_ENVIO = ['DOCUMENTOS_NO_ENVIABLES', 'MENSAJERO_DE_OTRO_PROVEEDOR', 'MENSAJERO_NO_ASIGNABLE']`, para que la UI los distinga sin comparar textos.
- `CambiarMensajeroCuerpo { mensajeroId, version }`.
- Devolución (D2): `DevolucionCuerpo { documentos: LlaveDocumento[], motivo? }`, `LiberarOtCuerpo { motivo }` y `DevolucionDto { devueltos, otsLiberadas: uuid[], recogidasAnuladas: uuid[] }`. Su error: `DocumentoNoDevolvible { tramiteId, tipoDocumento, motivo: MotivoNoDevolvible }`, con `MotivoNoDevolvible = 'ot_iniciada' | 'ot_cerrada' | 'no_en_ot'`, y el código en `CODIGOS_ERROR_DEVOLUCION = ['DOCUMENTOS_NO_DEVOLVIBLES']`.
- `AccionDocumentosCuerpo { accion: 'in_house' | 'por_correo' | 'volver_a_pendientes', documentos, motivo? }` y `AccionDocumentosRespuesta`.
- `MotivoOmision` (solo del lote) `= 'no_pendiente' | 'ya_excluido' | 'sin_exclusion' | 'en_ot' | 'sin_datos' | 'organismo_fuera_de_ruta'`.
- `FiltrosHoyCuerpo`, `ParametrosRecogidaDto` / `ParametrosRecogidaCuerpo` y `FestivoDto`.

**Bloque 2 — «Mi ruta»:**
- `ParadaRutaDto { otId, recogidaId, enviadaEn, organismoCodigo, organismoNombre, estado, version, items: ItemParadaDto[], lotes: LoteParadaDto[] }`.
- `ItemParadaDto { itemId, tramiteId, tipoDocumento, placa, companiaNombre, estado, escaneado }`.
- `MarcarItemCuerpo`, `ExtraCuerpo`, `CerrarOtCuerpo`, `LoteCierreCuerpo` y `CierreOtDto`.

**Bloques 3 a 5:**
- `GrupoEnFlitDto`, `EnCaminoDto`, `RecibirEnFlitCuerpo`, `RecepcionCorreoCuerpo` (`porCompania`, con llaves), `ProgramarEntregaCuerpo`, `SalidaExternaCuerpo` y `DireccionEntregaCuerpo`.
- `MEDIOS_TRAMO`, `MEDIO_TRAMO_LABEL`, `CONCEPTOS_LINEA_TRAMO` y `EVENTOS_ORIGEN_TRAMO`.
- `DireccionClienteDto` / `DireccionClienteCuerpo`.
- `AvisoUsuarioDto = AvisoSolicitudRetiradaDto | AvisoLogisticaDto { id, tipo, refTipo, refId, organismoNombre, companiaNombre, cantidad, creadoEn, vistoEn }`. Los nombres se resuelven con JOIN al leer.

---

## 12. Notas operativas por agente

**`danny`**
- Cada bloque empieza con F0, en serie (§9).
- `asegurarDocumentos` es el **único** camino para crear documentos esperados, y `tramiteEnLogisticaSql` la única definición de la entrada. Ninguna consulta nueva copia el predicado.
- **Una recogida es un envío.** Ningún único, índice ni consulta asume una recogida por fecha. «Las de hoy» se leen por `enviada_en` en hora de Bogotá. El número del día se asigna bajo el candado del pool, cuenta las anuladas y no se reutiliza; su único no limita cuántas recogidas hay en un día.
- **A la OT enviada no se le agrega nada (P-A).** Ningún camino de Operaciones agrega ítems a una OT existente; solo el mensajero, con el extra.
- **Solo la devolución saca documentos de una OT** (`devolverDocumentos`, D2), con la OT `enviada`, todo o nada y con la cascada en la misma transacción. El ítem queda `devuelto`: nunca se borra. «Liberar OT» es la misma función con motivo obligatorio.
- **Mensajero (regla de las 17:40).** Ninguna OT queda sin mensajero ni con uno de otro proveedor.
  - El envío valida cada documento contra el proveedor vigente de su compañía, bajo bloqueo, con `conflictosDeProveedor`. El cambio de mensajero usa `exigirMensajeroDeOt`.
  - Los dos corren R14 sobre `candidatos` y `esAsignable` (§3.6.1).
  - Nunca se confía en la validación del cliente.
- **El envío es todo o nada.** Ningún error deja una recogida, una OT o un documento materializado a medias. Los errores siguen el patrón del módulo (`LogisticaError` con `codigo` y lista de ids opacos), y ninguna lista lleva placa ni nombres.
- **Descartar es no seleccionar:** no hay ruta, estado ni `audit()` para «quitar».
- El orden de bloqueo es el de §3.12, sin excepciones. No hay SQL concatenado.
- Las decisiones del PO (todas cerradas, §15) llevan un comentario con su etiqueta, para encontrarlas con un grep:
  - `[P-C]` en `tramiteEnLogisticaSql` y `fechaEntradaSql`;
  - `[D6]` en `cuentaParaAlerta`;
  - `[SIN-PROVEEDOR]` en la rama `bloqueo = 'sin_proveedor'` de `poolHoy`;
  - `[CONFIRMA-LIDER]` en `otVisibleEnRuta`;
  - `[OT-ABIERTA]` en la entrada «Liberar OT» de `devolverDocumentos` y en el cron de alertas.
- El literal de la fecha de la depuración lleva `[P-B]`, para que quien integra lo encuentre y lo fije.
- La migración de depuración copia **literal** el predicado de `TRAMITE_VIVO()` y de `aprobadoSql`, y lo deja escrito en `criterio` junto con la fecha.
- Ningún log lleva placa, nombre, cédula, endpoint de push ni payload del PDF417: solo conteos e ids.
- Reconocimiento P8: este documento trae paths y contratos. Si algo contradice el código, `HANDOFF bloqueado` con la pregunta.

**`jiwoon`**
- Cada vista, con sus cuatro estados (regla 9). El estado vacío de «Hoy» dice «No hay documentos por recoger».
- Datos solo vía `api.ts` (§10).
- Kit `components/flit/` y una acción primaria por pantalla. En «Hoy», la primaria es «Mandar a recoger (N)» sobre la selección, que abre la modal del envío.
- **La modal del envío** (§3.6):
  - pide un mensajero para el lote, preseleccionado con el `ultimo` más reciente de los proveedores de la selección;
  - muestra las OT que se van a crear (`otsDelEnvio`) y marca en conflicto las de otro proveedor, con sus dos salidas: un mensajero de ese proveedor para la OT, o no enviar esos registros;
  - deja claro que cambiar el mensajero de un registro lo cambia para toda su OT;
  - permite otro mensajero del mismo proveedor en una OT (excepción) y la acción de grupo, un mensajero de un proveedor para todas sus OT marcadas; las dos son solo UI;
  - bloquea «Mandar a recoger» mientras quede un conflicto, y arma una asignación por OT (`cuerpoDelEnvio`);
  - resuelve en la misma modal el 409 (recarga y deselecciona) y los 422 (marca las OT o recarga los mensajeros).
- **Recogidas enviadas** (maqueta v2): la tarjeta con número, hora, estado y mensajeros; «Ver documentos» con «Devolver a pendientes» por documento; «Cambiar mensajero», la misma modal con «Guardar cambios», que primero devuelve lo desmarcado y después cambia el mensajero de las OT que siguen con documentos; y «Liberar OT», con motivo. Un 409 (la OT ya empezó, bloque 2) se muestra con un toast y recarga.
- Deseleccionar es la única forma de dejar algo para otro envío: no hay botón ni acción de «quitar».
- **Filtros, agrupación y selección:**
  - Se resuelven en el cliente con `lib/recogidaHoy.ts`. Con `truncado`, la UI pasa a `POST …/recogida/hoy/buscar`.
  - Ningún filtro va en la URL del router: los filtros de «Hoy» viven en el estado de la página (regla 14).
  - El lote muestra sus omitidos, y el envío los documentos de su 409 o 422, en lenguaje de negocio, nunca con el motivo crudo del API. Para `en_ot`: «Ya salió en la OT de <mensajero>». Los nombres salen de lo que ya está en pantalla, porque el error solo trae ids.
- **En la UI del mensajero:** 48 px, 16 px, trato de usted y «licencia».
- **Otras reglas:**
  - El selector de dirección permite el vacío.
  - El push se pide solo con un gesto del usuario.
- **Maqueta:** `adiris` rehace en paralelo la spec UX y la maqueta (`docs/ux/…`). Hace falta el «ok» humano antes de codear cada UI. Si la maqueta y este contrato difieren, manda el contrato en los datos y la maqueta en la forma; las diferencias de datos se devuelven al hilo.
- P10: un solo `vite` por worktree, y se cierra antes del HANDOFF.

**`max` (gate B por bloque)**
- Matriz AC→TC con §1.1, incluida la fila de la ronda (lote, envío con mensajero y control de proveedor, devolución a pendientes, filtros y agrupación). P1 son los tests listados en §9 para **ese** bloque, nunca el directorio del módulo.
- Mutantes: hasta 3, solo donde hay lógica condicional de negocio.
  - Bloque 1:
    - umbral de alerta (`>=` contra `>`);
    - igualdad de proveedor en `conflictosDeProveedor` (envío): si se quita o se invierte, debe caer el caso «documento de otro proveedor → 422 sin crear nada» de `recogida-envio.test.ts`;
    - celda «en OT → omitido» de la matriz del lote (P-A).
  - Bloque 2: «lo físico manda», un extra de un excluido que revierte la exclusión.
  - Bloque 3: precio por medio y cobro una vez por trámite.
  - Bloque 5: destinatarios.
- El push real y la lectura en iPhone son evidencia de `flit-evidencias-dev`, no de Vitest.

**`william`**
- Bloque 1:
  - el lote y el envío llevan las llaves en el body, y los filtros van en el body;
  - en el path solo van uuid (OT, proveedor, trámite) y la fecha del festivo;
  - el DTO de «Hoy» no lleva propietario;
  - la lista de mensajeros devuelve solo id y nombre, y al usuario de un proveedor solo los de su proveedor;
  - los errores del envío (409 y 422) listan documentos solo con `tramiteId`, `tipoDocumento` y `motivo` o `proveedorLogisticaId`, sin placa ni nombres;
  - el control de proveedor corre en el servidor, bajo bloqueo, y no depende de la UI;
  - `POST /devoluciones` lleva las llaves en el body, y su 409 lista solo `tramiteId`, `tipoDocumento` y `motivo`.
- Bloque 2: PII del escaneo (sin cambios: ahora es opcional) y firma de la OT sin cédula.
- Bloque 3: firma con sesión y auditoría con IP.
- Bloque 4: contacto opcional de la libreta (nombre y teléfono).
- Bloque 5:
  - la dependencia `web-push` (`npm audit --omit=dev`);
  - VAPID por entorno;
  - anti-SSRF del endpoint;
  - payload sin PII;
  - endpoint nunca logueado;
  - rutas transversales.
- Deuda preexistente, para una Nota (no es de esta Épica): `flito_logistica_documentos.propietario_documento` se guarda en claro.

**`albert`**
- Once migraciones. Revisar:
  - los CHECK `NOT VALID` + `VALIDATE`;
  - las FK solo SQL (import circular);
  - los únicos del bloque 1:
    - `…recogida_par`: una OT por par **por recogida**, nunca por día;
    - `…doc_esperado`;
    - `…excl_viva`;
    - `…recogidas_dia_numero`: el número del día sobre `(enviada_en AT TIME ZONE 'America/Bogota')::date`, una expresión inmutable porque la zona es fija. No limita cuántas recogidas hay en un día;
    - `…items_ot_doc`, parcial `WHERE estado <> 'devuelto'`;
  - que ninguna tabla tenga una columna o un único que asuma una recogida diaria;
  - `ADD VALUE` aparte;
  - el índice del pool, con `EXPLAIN` de `poolHoy` sobre DEV (objetivo: < 200 ms);
  - la idempotencia (P6).
- La depuración es de datos. Revisar que el criterio sea exactamente el del derivado y que la fecha sea un literal único (P-B), igual en los tres ambientes.

**`tarhos` / humano** (operación, fuera de los PR)
- **Ya no hay variable del corte que encender.**
- **Variables de push:**
  - En DEV y QA, en `flit-gitops`: `configmaps.yaml` con `WEB_PUSH_VAPID_PUBLIC_KEY` y `WEB_PUSH_SUBJECT`, y `sealed-secrets.yaml` con `WEB_PUSH_VAPID_PRIVATE_KEY`.
  - En PDN, en el `.env` del VPS.
- **Claves VAPID:** un par por ambiente (`npx web-push generate-vapid-keys`). Nunca van al repo. Rotarlas invalida todas las suscripciones.
- **Depuración:** leer el `NOTICE` en los logs del initContainer `db-apply`. Trae el conteo y la fecha, que debe ser la **misma** en DEV, QA y PDN. Si el conteo no cuadra, se revierte por lote antes de que Operaciones envíe.
- **Antes del uso real:**
  - Operaciones carga los festivos del año.
  - Operaciones asigna proveedor a las compañías encendidas que no lo tienen. Con [SIN-PROVEEDOR] (a), sus documentos quedan bloqueados hasta entonces.
  - Se piden a Financiera las tarifas `logistica_flit_cliente`, antes del uso real del bloque 3.

**`adiris`**
- Rehace en paralelo la spec y la maqueta de «Hoy». Este diseño no toca `docs/ux/`.
- El contrato que la maqueta debe poder pintar:
  - situaciones y cifras (§3.5);
  - la matriz del lote, con tres acciones y «aplica a N de M» (§3.7);
  - la modal del envío: el mensajero del lote con preselección, las OT a crear, las OT de otro proveedor en conflicto con sus dos salidas (un mensajero de ese proveedor o no enviar esos registros) y «Mandar a recoger» bloqueado hasta resolverlas (§3.6);
  - varias recogidas en el día, cada una con su hora y sus OT, y un organismo con dos OT de envíos distintos;
  - filtros y agrupación (§3.8);
  - la OT con su proveedor y su mensajero, y el cambio de mensajero mientras no empiece (§3.6);
  - lo aprobado después de un envío, que aparece «por enviar» y no se suma a la OT enviada (P-A);
  - las recogidas enviadas con número y estado («Anulada» cuando se devolvieron todos sus documentos), «Ver documentos» con «Devolver a pendientes» y «Cambiar mensajero». Ya están en la maqueta v2, que David aprobó.
- Falta en la maqueta v2 «Liberar OT», con motivo obligatorio ([OT-ABIERTA]). Su forma y su lugar los decide `adiris`, por ejemplo por OT en «Ver documentos».
- El texto del botón es «Mandar a recoger» (decisión de David); la maqueta v2 dice «Enviar a recoger».
- La etiqueta de `volver_a_pendientes` es suya. David la llamó «Volver a la ruta de hoy».
- Línea base: los `docs/ux/logistica-*.md` existentes.

**`flit-ayuda-flito`:** delta en `flito_logistica.md` y `flito_logistica_ruta.md` en cada PR de UI. Puntos que la ficha debe explicar:
- «Hoy» se llena solo con lo aprobado;
- se selecciona lo que se va a recoger y se envía con «Mandar a recoger», con el mensajero en el mismo paso; un mensajero solo recoge documentos de compañías de su proveedor, y lo que no se selecciona sigue pendiente;
- mientras el mensajero no empieza, se pueden devolver documentos de una recogida enviada a pendientes; si se devuelven todos, la recogida queda anulada y su número no se reutiliza;
- puede haber varias recogidas al día, y lo que no se envía sigue pendiente;
- el contador cuenta días hábiles y Operaciones marca los festivos;
- el push en iPhone exige FLITO instalado en la pantalla de inicio, con iOS 16.4 o superior.

---

## 13. Riesgos

### 13.1 PII (Ley 1581)

| Dato | Riesgo | Mitigación |
|---|---|---|
| Payload del PDF417 (nombre, documento, dirección y foto del propietario) | Más capturas = más tratamiento | El escaneo pasa a ser **opcional** para lo que está en la lista (minimización); es obligatorio solo en los extras, como hoy. Nunca va en logs, avisos ni push. Retención vigente |
| Foto del propietario (`foto_storage_key`) | Biométrico. Regla 16: falla cerrado | Sin cambios de política; solo nace con un escaneo |
| Firmas | Biométrico | Persona de la OT: nombre + firma, **sin cédula** (decisión 3). Receptor: como hoy (cédula cifrada). Personal con sesión: **sin firma** (minimización). Retención RN-RET1 sin cambios |
| Contacto de la libreta (nombre, teléfono) | Dato personal de un empleado del cliente | Opcional. Lo ven solo Operaciones, el proveedor de la compañía y el mensajero del acta. Nunca va en logs ni avisos. La finalidad (entrega) se declara en `docs/privacy/retencion-flito-logistica.md` (bloque 4) |
| Placa (cuasi-PII) | Enumeración | La búsqueda por placa va solo en el body, con limitador y función. La lista de «Hoy» muestra la placa a quien tiene `ver`, igual que la consola. Nunca va en el push ni en el aviso (se resuelve con JOIN al leer) |
| Filtros, llaves y envío de «Hoy» | Ids de compañía y de trámite en URLs | En el body (`hoy/buscar`, `documentos/acciones`, `envios`). Nunca en la URL del router web |
| Errores del envío (409 y 422) | Listas de documentos en una respuesta de error, que pueden terminar en un log o en un aviso | Solo `tramiteId`, `tipoDocumento` y `motivo` o `proveedorLogisticaId`: ni placa, ni nombres, ni NIT. La UI traduce a lenguaje de negocio con lo que ya tiene en pantalla. El test comprueba las claves exactas |
| Lista de mensajeros | Nombres de usuarios de otro proveedor | Solo id y nombre. El usuario de un proveedor solo ve los de su proveedor (404 para los demás) |
| Push | Pantalla bloqueada; el endpoint es una capacidad; SSRF | El payload lleva tipo, cantidad, alias del organismo o nombre comercial de la compañía y ruta interna. El endpoint debe ser https y tener host en `fcm.googleapis.com`, `*.push.services.mozilla.com`, `*.push.apple.com` o `*.notify.windows.com` (si no, 400). Nunca se loguea. Se da de baja al cerrar sesión (teléfonos compartidos) |
| Avisos | Datos del titular en una tabla de notificaciones | Solo referencias tipadas (ADR-0049 §7) |

### 13.2 Concurrencia

El orden y el candado están en §3.12. Los casos concretos:
- **Dos operadores a la vez** (envío contra lote o contra devolución, lote contra lote, o dos envíos con selecciones que se cruzan): se serializan en el candado del pool. El segundo espera milisegundos, no falla, y clasifica sobre el estado ya cambiado.
  - En el lote, sus `omitidos` lo dicen (`en_ot`, `ya_excluido`).
  - En el envío, responde 409 `DOCUMENTOS_NO_ENVIABLES` y no crea nada. La UI recarga y deselecciona lo que el otro ya envió.
  - En la devolución, lo que el otro ya devolvió responde 409 (`no_en_ot`) y no se devuelve nada.
- **Cambio de proveedor de una compañía durante un envío:** el envío bloquea las compañías de sus documentos y valida contra el proveedor que lee bajo ese bloqueo. El cambio espera, o el envío ve el proveedor nuevo y responde 422 con la lista. Nunca sale una OT con un mensajero de otro proveedor.
- **Cambiar el mensajero contra el mensajero que empieza (D2):** los dos bloquean la OT.
  - Si el mensajero gana, el cambio responde 409 `OtIniciadaError`.
  - Si gana el cambio, el mensajero anterior recibe 409 `OtReasignadaError`, y la cola offline lo muestra como conflicto.
- **Devolver contra el mensajero que empieza (D2):** los dos bloquean la OT.
  - Si gana el mensajero, la devolución ve la OT `iniciada` y responde 409 (`ot_iniciada`), sin devolver nada.
  - Si gana la devolución, la escritura del mensajero sobre el ítem devuelto responde 409 `ItemDevueltoError`, y si la OT quedó liberada, `OtLiberadaError`.
- **Dos personas que cambian el mensajero de la misma OT:** la `version` da concurrencia optimista. La segunda recibe 409 «Otra persona cambió esta OT; recargue».
- **Lo aprobado durante un envío (P-A):** no estaba en la selección, así que no entra en ese envío. Queda por enviar para el siguiente, y no se suma a la OT enviada.
- **El escaneo contra el lote o el envío:** el escaneo no toma el candado del pool, pero bloquea el documento. El lote y el envío vuelven a verificar bajo bloqueo y lo saltan.
- **Extra reubicado:** bloquea las dos OT `ORDER BY id` antes de los ítems y los documentos, y no toma el candado del pool. La devolución también bloquea sus OT `ORDER BY id`, después del candado, así que no hay ciclo.
- **Doble toque o reintento al enviar, marcar o cerrar:** `Idempotency-Key` devuelve la respuesta guardada. Además, los estados se verifican bajo `FOR UPDATE` y existen los únicos de §3.12.
- **Interbloqueos:** nadie toma el candado después de una OT o un documento, y las rutas existentes no bloquean OT. No hay ciclos.

### 13.3 Rendimiento

- **«Hoy»:** una consulta derivada sobre los aprobados de compañías con la logística habilitada.
  - JOIN a documentos por el único `(tramite_id, tipo)`, a ítems `esperado` por su único parcial y a exclusiones vivas por su único parcial.
  - `NOT EXISTS` sobre los cierres vivos.
  - Es el mismo costo que hoy tiene el filtro «Pendiente» de la consola, más el índice parcial de §5.1.
  - Lleva tope de 2.000 filas en la respuesta, con `no-store`. Los festivos se leen una vez por petición.
- **Lote y envío:** hasta 500 documentos en una transacción, con inserciones en bloque (no fila por fila) y bloqueos `ORDER BY id`. La validación de mensajeros es una lectura de los mensajeros distintos de la petición (R14) y una comparación en memoria de cada documento contra el proveedor vigente de su compañía.
- **Preselección:** una lectura por proveedor sobre `idx_flito_log_rec_ots_proveedor_reciente`.
- **Mi ruta:** `paradas` en **una** consulta. Nota preexistente: `miRuta` hace hoy una consulta por acta (N+1, `consulta.ts:394-404`). Queda fuera de alcance, salvo que se toque al componer.
- **Pendiente de la consola:** el mismo predicado que «Hoy».
- **«En FLIT»:** documentos `en_flit` más su último evento (`idx_flito_log_eventos_documento`).
- **Avisos:** `usuariosConFuncion` por evento, para decenas de usuarios.

### 13.4 Crons con varias réplicas

- **No hay cron de entrada.**
- **Cron de alertas** (bloque 5): usa `withLock` (en BD, `system_locks`), `ultimoDia` por proceso y avisos idempotentes por `clave`.
  - Si ninguna réplica corre en la ventana, ese día no hay aviso agregado. «Hoy» sigue mostrando las alertas, porque se calculan al leer.
- **Despacho de push:** no usa candado. `FOR UPDATE SKIP LOCKED` + lease permite varias réplicas en paralelo sin enviar dos veces.
  - La entrega es «al menos una vez»: un `tag` por aviso colapsa un duplicado en el sistema operativo.

### 13.5 Idempotencia

- **Escrituras de campo y envío:** `flito_logistica_idempotencia` (existente).
- **Únicos de BD:**
  - `uq_flito_log_doc_tramite_tipo` (materialización);
  - `uq_flito_log_rec_items_doc_esperado`;
  - `uq_flito_log_rec_ots_recogida_par`;
  - `uq_flito_log_rec_items_ot_doc`;
  - `uq_flito_log_rec_excl_viva`;
  - `uq_flito_log_traslados_evento`;
  - `uq_flito_log_traslado_lt_vivo` (existente);
  - `uq_flito_log_rec_lotes_ot_compania`;
  - `(usuario_id, clave)` en avisos.
- **Transiciones de estado:** bajo `FOR UPDATE`.

### 13.6 Compatibilidad con viajes, actas y precios existentes

- **Líneas viejas:** quedan intactas, con su precio congelado. Por defecto llevan `medio = 'mensajero'` y `evento_origen = 'manual'`. Los $0 FLIT→cliente ya registrados se quedan en 0.
- **Liquidación:** `flito-logistica-traslados-liquidacion.ts:64` hoy filtra solo `logistica_cliente | logistica_flit`.
  - Sin el cambio del bloque 3, los conceptos nuevos **no se liquidan** (subcobro silencioso), así que su test es **bloqueante**.
  - `sin_tarifa` se excluye y se alerta.
- **Placa en un código pensado para LT:** la constante `LT` (`base.ts:30`) y el texto «LT» aparecen en ~190 líneas de 19 archivos del módulo.
  - La consola sigue siendo «una fila por trámite» con la LT (`consulta.ts:72,159`), que es lo correcto. El estado de la placa se ve en el detalle y en la línea de tiempo.
  - Los caminos por los que la placa **viaja** (traslados, ciclo, acta-pdf, escaneo de extras) deben aceptar `tipo IN ('licencia_transito','placa')`. `danny` lista en el HANDOFF qué filtros cambió y cuáles dejó a propósito.
- **Escaneo:** hoy, un documento existente choca con el único (`escaneo.ts:298`). En el bloque 2 debe adoptar el `generado` por `asegurarDocumentos`; si no, el extra sobre un documento esperado fallaría.
- **Consola:** el filtro «Pendiente» cambia de predicado (§3.3). Su test compara el conjunto antes y después.
- **Rutas existentes:**
  - «Registrar viaje», `/recogidas/confirmar` y la llegada a FLIT con firma siguen respondiendo, para corrección y para la cola offline vieja.
  - El montaje nuevo en `/recogida` (singular) no toca las rutas `/recogidas/*`.

### 13.7 Datos y despliegue

- **Depuración con un criterio equivocado:** cerraría trabajo vivo. Mitigaciones:
  - el conteo y la fecha quedan en el log de cada ambiente (DEV → QA → PDN);
  - reversión por lote o uno a uno;
  - `pg_dump` previo a PDN.

  Sin corte que encender, la revisión del conteo de DEV y QA es el ensayo: **mirarlo antes de promover**.
- **Fecha fija (P-B) y primer día en PDN:**
  - En DEV entran los aprobados de los últimos 15 días.
  - En QA y PDN entran, además, los aprobados desde esa misma fecha hasta su propio despliegue. Si la promoción a PDN tarda semanas, el primer día de PDN trae 15 días más esas semanas, y muchos documentos llegan ya con alerta.
  - Es lo que decidió David, y Operaciones debe saberlo antes del lanzamiento.
  - Si el volumen resulta excesivo, se cierra un lote adicional con una migración **nueva**, nunca editando la aplicada.
- **Festivos sin cargar:** el contador los cuenta como hábiles, lo que sobrecuenta y adelanta alertas. Es visible y se corrige al cargarlos: no se guarda ningún contador.
- **Documentos sin organismo:** no pueden materializarse, porque la columna es NOT NULL. Quedan `bloqueado` y no se inventan.
- **Compañías encendidas sin proveedor** [SIN-PROVEEDOR]. Hoy existen: la 0279 dejó en NULL a las que ya estaban encendidas, sin proveedor por defecto (`nucleo.ts`, `flito-logistica-proveedor-compania.service.ts`). El código de hoy:
  - exige proveedor al encender la logística o editar la compañía (RN-PLOGC-1, 422 `PROVEEDOR_LOGISTICA_REQUERIDO`);
  - no deja registrar un viaje para ellas (`flito-logistica-traslados.service.ts:215-216`, el mismo 422);
  - trata un documento sin proveedor como «solo Operaciones» (ADR-0039 §6.3).

  Con la regla de las 17:40, ningún mensajero puede recoger sus documentos. El diseño no inventa una salida:
  - quedan `bloqueado · sin_proveedor` en «Hoy», con contador y alerta;
  - no se pueden enviar: si se intenta, el envío responde 409 (`bloqueado`);
  - admiten in-house y «por correo»; la recepción por correo responde 422 mientras falte el proveedor, como hoy;
  - se corrigen asignando el proveedor en Parametrización, y en la siguiente lectura pasan a `por_enviar`.

  Operativa: asignar el proveedor antes del lanzamiento.
- **Proveedor sin mensajeros asignables:** su OT queda en conflicto en la modal, sin opciones de mensajero, y la única salida es deseleccionar sus registros. Si se intenta igual, el envío responde 422 `MENSAJERO_DE_OTRO_PROVEEDOR`. Es visible, y se corrige dando de alta o habilitando un mensajero de ese proveedor.
- **Service worker:** solo se registra en producción (`main.tsx:18`), así que el push no se prueba en local, solo en DEV. Cambiar `VERSION` limpia la caché de assets; es inocuo.

---

## 14. Supuestos (no cambian el comportamiento pedido; se declaran)

1. El «líder» es una persona con la función `logistica.recogida.asignar`, no un rol nuevo. «Operaciones», como destinatario, son quienes tienen `…operar`.
2. Lo que el mensajero excluye al decir «Recibí todo, menos…» queda `en_ruta`, con aviso a Operaciones y al líder. No vuelve a «No estaba».
3. El umbral de días en FLIT arranca en 3 (editable), igual que el de días sin recoger.
4. La «bitácora» es la lista personal de avisos (vistos y no vistos, 90 días), además de la bitácora por documento que ya existe.
5. «Lo recoge el cliente / un tercero» pide nombre y firma, **sin** cédula (plan: «nombre + firma en FLIT»).
6. Sin libreta, se preselecciona `clients.direccion` (comportamiento de hoy). El vacío siempre está permitido.
7. **Toda OT sale con un mensajero de su proveedor.** El envío exige una asignación por OT y valida cada documento contra el proveedor vigente de su compañía. No hay «enviar sin mensajero».
8. Las tarifas `logistica_flit_cliente` no se siembran con ningún valor (las fija Financiera). Mientras falten, el camino automático deja líneas `sin_tarifa` visibles.
9. Los festivos no se siembran: Operaciones carga los del año.
10. Contador: el día de entrada cuenta 0 (ejemplo en §3.4). Un trámite aprobado sin `fecha_aprobacion` cuenta desde `created_at`: sobrecuenta, nunca esconde.
11. Placa: agregar un tipo a la lista alcanza a los trámites cuya licencia sigue pendiente y a las placas ya materializadas; no resucita placas de trámites cuya licencia ya salió.
12. «Lo gestiona el cliente» se ve en «Hoy», sin filtrar, durante los 30 días siguientes a marcarlo; después, con el filtro de situación y en la consola. Se puede revertir mientras el documento siga pendiente, sin límite de tiempo (David, cuarta tanda).
13. «Lo físico manda»: lo que el mensajero recoge o escanea se acepta aunque esté excluido, y la exclusión se revierte con la novedad `recogido_excluido` (bloque 2). Lo mismo al recibir por correo un documento in-house: se revierte la exclusión, sin novedad, y queda en la bitácora (bloque 3).
14. El envío manda lo seleccionado. Cada envío es una recogida con sus OT; un par organismo × proveedor tiene una sola OT por envío, y una OT tiene un solo mensajero. Para repartir un organismo entre dos mensajeros del mismo proveedor, se hacen dos envíos.
15. Si una compañía apaga la logística, lo no enviado sale del pool. Lo que ya está en una OT sigue su curso.
16. **A la OT enviada no se le agrega nada (P-A), pero sí se le sacan documentos mientras esté `enviada` (D2, cuarta tanda).** Esto corrige la lectura anterior, que aplicaba «la OT enviada no cambia» también a las bajas. Las acciones en lote no sacan documentos de una OT: lo hace la devolución, desde la recogida. Un documento solo entra a una OT ya enviada por el hecho físico: el extra del mensajero.
17. Al cambiar el mensajero (D2), el anterior no recibe aviso: la OT desaparece de su ruta y sus escrituras en cola reciben 409. El nuevo recibe `ot_asignada`. Con una devolución pasa lo mismo: el mensajero no recibe aviso, el documento (o la OT, si quedó liberada) sale de su ruta, y una escritura en cola sobre él recibe 409.
18. Preselección:
    - para el lote, el `ultimo` más reciente entre los proveedores de la selección;
    - para una OT en conflicto, el `ultimo` de su proveedor.

    «Último» es la OT de ese proveedor, de cualquier organismo, con el `asignado_en` más reciente.
19. **Descartar es no seleccionar.** Lo deseleccionado sigue `por_enviar`, sin ruta, estado ni auditoría propios.
20. **El envío es todo o nada también ante los cambios de estado.** Es la lectura del diseño de «nada de envíos parciales»:
    - un documento que otra persona movió entre la lectura y el envío rechaza el envío entero con 409;
    - la UI recarga y deselecciona lo que ya no se puede enviar;
    - el lote sí aplica lo que puede (L1).
21. **[D1-FLITO]** ya no es un supuesto: David confirmó en la cuarta tanda que los mensajeros de FLITO no toman OT de recogida (§15). R13 sigue valiendo para despachar actas.
22. **El proveedor de un documento, para la OT, es el vigente de su compañía.** El envío alinea el estampado de los `generado` con `pasarAlProveedorVigente`.
23. **Número del día.** Se cuenta en hora de Bogotá sobre `enviada_en`, que el envío fija con `clock_timestamp()` bajo el candado del pool. Cuenta las anuladas, así que nunca se reutiliza, y vuelve a 1 cada día. El número que anticipa la modal es una vista previa: si otro envío se adelanta, el servidor asigna el siguiente.
24. **«Cambiar mensajero» con «Guardar cambios»** hace hasta dos escrituras: primero la devolución de lo desmarcado y después un `PUT …/mensajero` por cada OT que cambió y sigue con documentos. No es atómico: si falla un paso (por ejemplo, porque el mensajero empezó, en el bloque 2), la UI recarga y dice qué quedó guardado.

## 15. Preguntas al PO: cerradas

David cerró la ronda el 2026-12-12 (cuarta tanda): aprobó la maqueta v2 y siguió todas las recomendaciones. No queda ninguna pregunta abierta. Las etiquetas se quedan en el código, para encontrar cada regla con un grep. P-A y P-B se cerraron antes (ver «Cambios tras la ronda»).

- **[D1-FLITO] ¿Los mensajeros propios de FLITO toman OT de recogida?** Decidida por David (2026-12-12): **no**. Un mensajero solo recoge documentos de compañías de su proveedor, y los de FLITO no tienen proveedor. R13 (despachar actas) no cambia.
  - *Dónde vive:* `mensajerosParaOt` y `conflictosDeProveedor` (§3.6.1).
- **[D6] ¿Lo que llega por correo cuenta en «Con alerta»?** Decidida por David (2026-12-12): **no cuenta**. No depende de un mensajero y ya está gestionado.
  - *Dónde vive:* `cuentaParaAlerta()` en `flito-logistica.dias-habiles.ts`.
- **[CONFIRMA-LIDER] ¿El líder de logística confirma la asignación antes de que el mensajero vea la OT?** Decidida por David (2026-12-12): **no hay confirmación**. El mensajero ve la OT en cuanto se envía, y queda registrado quién eligió el mensajero (`asignado_por_id`). Sale del plan la rama aditiva (migración con `asignacion_confirmada_*` y `POST …/ots/confirmar`).
  - *Dónde vive:* `otVisibleEnRuta()` en `flito-logistica-recogida.ruta.ts`, que se queda como el único punto que decide qué OT ve el mensajero.
- **[SIN-PROVEEDOR] ¿Qué pasa con los documentos de una compañía con la logística encendida y sin proveedor?** Decidida por David (2026-12-12): **opción (a)**. Quedan `bloqueado · sin proveedor` en «Hoy», con contador y alerta; admiten in-house y «por correo», y se corrigen asignando proveedor en Parametrización. Es coherente con RN-PLOGC-1 y con la regla de las 17:40, y no cambia el modelo. La opción (b), que los recogieran mensajeros de FLITO, queda descartada.
  - Operativa: antes del lanzamiento, Operaciones asigna proveedor a esas compañías (§12, `tarhos`).
  - *Dónde vive:* la rama `bloqueo = 'sin_proveedor'` de `poolHoy()` en `flito-logistica-recogida.pool.ts`.
- **[P-C] ¿Entra lo aprobado *antes* de que la compañía encendiera la logística?** Decidida por David (2026-12-12): **no entra**. Al encender una compañía no entra de golpe su histórico. Las compañías ya encendidas no cambian (`logistica_habilitada_en` NULL); su histórico lo cubre la depuración.
  - *Dónde vive:* `tramiteEnLogisticaSql` y `fechaEntradaSql` en `flito-logistica.elegibilidad.ts`.
- **[OT-ABIERTA] OT que nadie trabaja.** Decidida por David (2026-12-12): **alerta desde el día hábil siguiente y «Liberar OT» manual de Operaciones, con motivo, sin liberación automática**. «Liberar OT» es devolver todos los documentos de la OT (§3.6), así que solo aplica mientras esté `enviada`. Una OT ya empezada la cierra el mensajero, o quien tenga `operar_ajenas`, desde «Mi ruta».
  - *Dónde vive:* la entrada «Liberar OT» de `devolverDocumentos()` en `flito-logistica-recogida.devolucion.ts` y la regla de `alerta_ot_abierta` en `flito-logistica-alertas.cron.ts`.
- **Q2 — Destino por defecto de las compañías existentes** (`clients.logistica_destino`). Decidida por David (2026-12-12): **`flit`** («pasa por FLIT»). Preserva el flujo de hoy (OT → FLIT → cliente), y Operaciones lo ajusta por compañía.
  - *Dónde vive:* el `DEFAULT` de la migración del bloque 2.
- **Q4 — Fin de la paquetería.** Decidida por David (2026-12-12): **en tránsito, más confirmación**. El documento queda «En tránsito» al despachar con guía, hasta que Operaciones confirma con sesión que la transportadora entregó (ruta `entregado-transportadora`).
  - *Dónde vive:* esa ruta y el estado inicial del tramo de paquetería.
- **Q5 — Viaje automático sin tarifa configurada.** Decidida por David (2026-12-12): **el viaje se crea igual, con la línea «sin tarifa» marcada** como excepción visible («Aplicar tarifa»), sin bloquear al mensajero ni a Operaciones.
  - *Dónde vive:* la rama `sin_tarifa` de `precioTrasladoDe` en el camino automático.
