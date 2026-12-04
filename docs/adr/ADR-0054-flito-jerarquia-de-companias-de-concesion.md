# ADR-0054 — Jerarquía de compañías de concesión (padre-hijo) en FLITO: espejo de solo lectura, tabla aparte, cruce por NIT, visible en la ficha del cliente

- **Estado:** Aceptado — aprobado por el Líder Técnico humano el 2026-12-02.
- **Fecha:** 2026-12-02 (revisado con el alcance decidido por el humano y las respuestas de FLIT 2; FLIT 2 aún no despliega v3.5: PR `flitsas/flit` #1139, HU #14836, sin fecha)
- **Work item:** Épica #14821 (sin Features ni HUs; todo cuelga de la épica). Rama futura `EPICA/14821-<dev>-jerarquia-concesiones`, PR `EPICA 14821: …` (un solo PR).
- **Supersedes:** ninguno.
- **Relacionado:** ADR-0057 de FLIT 2 (jerarquía de tenants, estado Propuesto en el repo de FLIT 2); HU #14836 de FLIT 2 (contrato v3.5, sin sprint ni fecha); RN-CLI-9 (cliente eliminado); ADR-0053 (bolsas por compañía, no se toca).
- **Diseño:** `docs/diseno/epica-14821-jerarquia-concesiones.md`
- **Módulos con los que habla:** `flito-sync` (escribe) y un módulo nuevo `flito-jerarquia` (solo lectura), ambos `flito-*`. **Lee** la tabla legacy `clients` (y el helper `clienteVigente()` de `modules/clients/cliente-operable.ts`, que no importa nada) sin modificarla. En web toca el módulo legacy «Clientes y proveedores» (`apps/web/src/pages/Clients.tsx`, `components/clientes/*`). `finanzas` no se toca.

## Contexto

FLIT 2 organiza sus compañías en una cabeza (`CONCESION`; `MARCA_BLANCA` también existe en FLIT 2 pero **no es concesión** y se ignora, ver enmienda 2026-12-02 en la decisión 7) con hijos (`RENTING` / `CONCESIONARIO` / `FLIT`): un solo padre, profundidad máxima 2. La jerarquía **vive en FLIT 2**; en FLITO los hijos son clientes propios (`clients`, con su NIT) que siguen su flujo individual sin cambios. FLITO necesita **conocerla** (de un padre, sus hijos; de un hijo, su padre) y **mostrarla en la ficha del cliente**, avisando de lo que FLIT 2 informa y aún no existe como cliente. No crea ni edita jerarquía.

El feed `GET /api/v1/external/tramites/sync` v3.4 trae `companiaGestora {tenantId, nit, nombre}` y FLITO solo lee `nit`. El contrato **v3.5** propuesto (HU #14836, aún inexistente) suma `tipo`, `parentTenantId`, `parentNit` (aditivo; un cambio de padre/tipo mueve `syncVersion` de los trámites afectados).

**Confirmado por FLIT 2:** (i) v3.5 **no re-versiona al desplegar** (la migración `209-HU14836`, función `identity.trg_tenant_sync_hierarchy_touch`, no hace UPDATE ni backfill): `syncVersion` se mueve solo al cambiar padre, tipo o NIT (los trámites del hijo; un cambio de NIT del padre mueve los de sus hijos); (ii) el feed lee `identity.tenants` al consultar, así que releer desde cursor vacío entrega todos los trámites con tipo y padre vigentes, mientras el cursor normal **no** re-entrega los existentes; (iii) `syncVersion` es un contador global (`tramites.procedure_sync_seq`, trigger `tr_procedure_instances_sync_stamp`) pero **no estrictamente creciente en el orden del feed** (el cursor ordena por `(sync_xact, sync_version)`) y no se compara entre trámites distintos; (iv) el PO validó «padre = vigente»; (v) con v3.5 las claves siempre vienen (null si no hay padre).

Restricciones del repo que condicionan: `clients` es la tabla más ancha y compartida con módulos legacy (la editan `PATCH /api/clients/:id`, Siigo, parametrización); el cruce compañía↔trámite es **por NIT** (`companiaPorNit`, solo vigentes, RN-CLI-9); los NIT **no son únicos por cliente** (único `(NIT, sucursal)`); el sync de FLIT 2 es página atómica bajo candado y un ítem que lanza **frena** la lectura (RN-13).

## Alcance decidido por el humano

- **Entra:** tabla espejo + sync + relectura/backfill; módulo `flito-jerarquia` de solo lectura con **un** endpoint; **una sola pantalla**: el módulo «Clientes y proveedores» (`/clients`): un bloque «Concesión» en la ficha del cliente (`ModalCliente`, pestaña «Datos y servicios»). **Sin aviso de pendientes** en la lista (enmienda 2026-12-02).
- **Fuera de alcance / decisión futura:** etiqueta «padre / hijo» en otras pantallas (Tarifas, Trámites, Reporte de costos, Gastos diarios, Bolsas, colas, selectores), consolidado/filtro/agrupación por concesión en finanzas, mapa de etiquetas y listado de concesiones, Torre, bolsas, y servicios o facturación por hijo.

## Decisión

1. **Tabla aparte `flito_compania_flit2`**, una fila por **tenant de FLIT 2** (clave `tenant_id uuid`), con lo que el feed dice (`nit`, `nombre`, `tipo`, `parent_tenant_id`, `parent_nit`) más el **vínculo resuelto contra `clients`** (`cliente_id`, `padre_cliente_id`, `estado_vinculo`) como columnas derivadas. **`clients` no se toca.** Más una tabla append-only de cambios (`flito_compania_flit2_cambios`).
2. **Espejo + resolución por NIT, no FK maestra:** lo observado se guarda **siempre**, exista o no el cliente en FLITO (el orden de llegada hijo/padre/cliente deja de importar, y lo que falta como cliente queda visible como pendiente); el vínculo se **resuelve** por NIT contra clientes vigentes, con las mismas reglas de `companiaPorNit`, al final de cada corrida del sync. Las FK a `clients` son `ON DELETE SET NULL` porque son **caché derivada re-resoluble**, no dato maestro (excepción razonada a la preferencia `RESTRICT` de ADR-0005; a revisar por `db-review-agent`).
3. **Un solo escritor:** solo `flito-sync` (bajo el candado de lectura, RN-09) escribe estas tablas. Las rutas nuevas son **solo lectura**: `GET /api/flito/jerarquia/companias/:id` (padre + hijos de un cliente; la ruta `GET /pendientes` se retiró en la enmienda del 2026-12-02), con `authMiddleware` + `exigirFuncion('clients.clientes.ver')` (el repo autoriza por función, no por `requireRole` literal; no se crea función nueva), id opaco en path y **ningún NIT en URL ni query**. Se **eliminan** `GET /concesiones` y `GET /companias` (mapa de etiquetas): sin consumidor tras reducir el alcance a la ficha.
4. **Tolerancia a v3.4/v3.5 por presencia de clave:** `parentTenantId` **ausente** = el feed no informa (no se toca nada); **presente y `null`** = sin padre (desvincula). Los campos nuevos nunca invalidan un ítem (un valor mal formado se normaliza a `null`).
5. **La jerarquía falla abierta:** un error aplicando jerarquía corre en un savepoint, se loguea y marca «relectura de jerarquía pendiente»; **nunca** frena la página ni toca SOAT/impuestos/logística. Sin v3.5 el sistema se comporta exactamente como hoy y la ficha muestra «independiente».
6. **Backfill imprescindible, armado por un sondeo automático, sin tocar trámites.** Como v3.5 no re-versiona, las jerarquías ya vigentes solo llegan releyendo el feed. Se copia el patrón RN-18/RN-20 (`pii_enmascarada_desde` + `cursor_relectura`): columnas nuevas en `flito_sync_flit2_lectura` (`jerarquia_observada_en`, `jerarquia_pendiente_desde`, `cursor_relectura_jerarquia`). **Sondeo:** en cada corrida, mientras `jerarquia_observada_en IS NULL`, se lee **1 página corta** desde `since_arranque` (sin escribir nada, sin cursor propio, sin tocar el estado de la conexión); si algún ítem trae las claves de v3.5, se fijan `jerarquia_observada_en` + `jerarquia_pendiente_desde` y el sondeo se apaga. Es **fail-open** (feed vacío, 429, error o timeout → reintenta la corrida siguiente), corre **dentro** de `leerConCandado` (con el interruptor RN-24 apagado no corre) y solo con tiempo restante. La **relectura de jerarquía** (cursor propio) aplica **solo** jerarquía, **sin** la guarda `syncVersion <= guardado` (acepta el mismo `syncVersion`) y sin escribir trámites; la guarda por trámite sigue vigente para los trámites. También se arma tras un fallo de jerarquía y cuando la lectura normal ve las claves por primera vez.
7. **«Padre / hijo» se calcula en el backend** (una función, con desempate por NIT cuando dos hijos comparten nombre) y se entrega **solo** en la ficha del cliente; no se propaga a otras pantallas. **El tipo no se muestra** en la ficha (enmienda del 2026-12-02, aprobada por el humano tras confirmar FLIT 2 los valores reales de `tenant_type`: `RENTING`=Radicadora, `CONCESIONARIO`=Cliente concesión, `FLIT`, `CONCESION`=Concesión, `MARCA_BLANCA`=Marca Blanca). FLITO no mantiene tabla de traducción. El tipo se guarda tal como llega y sirve solo para reconocer una cabeza de red sin hijos (`CONCESION`, constante `TIPOS_CABEZA_RED`) y para excluir la red de Marca Blanca (`TIPOS_SIN_CONCESION`). **Enmienda 2026-12-02 (decisión del PO): **Marca Blanca no es concesión; su red se ignora**.** Una compañía de tipo `MARCA_BLANCA` es `independiente` siempre (aunque FLIT 2 le informe hijos, que no se listan), y una compañía cuyo padre es `MARCA_BLANCA` (vinculado o `padre_sin_cliente`) también es `independiente`: ni la Marca Blanca ni sus hijas muestran el bloque «Concesión». El espejo sigue guardándolo todo (RN-JER-13); solo cambia la proyección de la ficha. Solo las redes encabezadas por `CONCESION` (y sus hijas, p. ej. `CONCESIONARIO`) entran en la jerarquía; en ellas la relación la define `parentTenantId`, no el tipo de la hija. (Esto revoca el texto previo de esta misma enmienda, que hacía entrar a Marca Blanca igual que a Concesión.)
8. **Padre vigente (validado por el PO) y «último leído gana», sin guarda global de versión.** Como `syncVersion` no es comparable entre trámites, la jerarquía no usa versiones: se aplica el último ítem leído. Es correcto porque cada ítem lleva el estado vigente **en el instante de su GET**, y las páginas de una corrida se piden y aplican secuencialmente bajo el candado; un orden raro se autorrepara porque un cambio de padre/tipo/NIT re-versiona los trámites del hijo (y la relectura lo corrige). Un hijo desvinculado pasa a «independiente» en su ficha; los trámites ya registrados conservan su cliente (la jerarquía no toca `flito_tramites`). Sin consolidados en esta épica, no hay efecto retroactivo en reportes.
9. **UI:** bloque «Concesión» dentro de la pestaña «Datos y servicios» del modal de ficha, con los 4 estados (cargando, error con reintento, vacío = cliente independiente, lleno) en piezas compactas del kit; **sin aviso de pendientes en la lista** (enmienda del 2026-12-02, decisión del humano: una compañía de concesión o una hija puede no gestionarse en FLITO, así que FLITO no invita a crearlas; la ficha solo dice, en un hijo cuyo padre aún no es cliente, «Esta compañía es hija de … que aún no es cliente en FLITO»; sin rótulo «Cabeza de concesión»). Accesibilidad y responsive según AGENTS.md reglas 9, 12 y 13 (detalle en el diseño §5.3).

## Alternativas descartadas

- **A. Columnas en `clients`** (`parent_client_id` auto-referencial, `flit2_tenant_id`, tipo): más simple de consultar, pero (i) mezcla un dato de integración de solo lectura en una tabla editable por otros módulos y por `PATCH /clients`, (ii) no hay dónde guardar lo observado si el padre o el hijo aún no existen como cliente (se pierde información del feed, no habría pendientes que avisar y haría falta un re-barrido), (iii) FK auto-referencial con borrado lógico (`deleted_at`) deja padres huérfanos «vigentes», (iv) amplía el blast radius sobre la tabla central. Esfuerzo S–M; riesgo medio-alto de regresión legacy.
- **B. Tabla keyed por `client_id`:** aísla `clients`, pero sin cliente no hay fila, así que el orden de llegada sigue importando y los pendientes no tienen dónde vivir.
- **C. Sin persistir (derivar del `flit_raw` / columnas del trámite):** el padre y el hijo sin trámites son invisibles, «de un padre saber sus hijos» exige barrer trámites y no hay fuente para los pendientes. Descartada.
- **D. Mapa global de etiquetas `clienteId → «padre / hijo»` consumido por un hook web en todas las tablas:** descartada **por alcance** (decisión del humano), no por técnica; queda como decisión futura y el espejo ya lo habilita sin cambios de esquema.

## Consecuencias

- (+) `clients` y sus módulos legacy no cambian; reversible borrando dos tablas y las columnas de lectura.
- (+) Orden de llegada irrelevante: padre pendiente, hijo sin cliente y cliente creado después se resuelven solos en la corrida siguiente, y Operaciones **ve** qué cliente falta crear.
- (+) El diseño queda inerte hasta que salga v3.5 (sin campos → sin escrituras) y se activa solo al llegar.
- (+) Superficie pequeña: dos endpoints, una pantalla, ningún reporte ni DTO existente cambia de forma; ~990 líneas de producto en un solo PR.
- (−) Una tabla más a mantener y un paso de resolución por corrida (sobre decenas/cientos de filas).
- (−) La ficha y el aviso dependen de la cadencia del cron (≈ `FLIT2_RESPALDO_MIN`): un cliente recién creado queda vinculado en la corrida siguiente, no al instante.
- (−) El sondeo cuesta **1 GET extra por corrida** hasta que FLIT 2 despliegue v3.5 (#1139 sin fecha); aceptado por el humano. Es de solo lectura y fail-open.
- (−) Las demás pantallas siguen mostrando el cliente por su nombre plano hasta que se decida ampliar (decisión futura).
- Obliga a: migración nueva (SQL plano, idempotente; numeración provisional `0327`, se renumera al integrar porque las ramas de la Épica #14783 reservan `0323–0326`), tipos en `shared-types`, `npm run contrato:generar`, delta de la ficha de ayuda `clients.md` (`flit-ayuda-flito`), y gates `db-review-agent` y `security-agent` (ruta nueva) en el PR.

## Preguntas abiertas

Ninguna bloqueante: el arranque del backfill, la re-versión, el alcance de `syncVersion`, «padre vigente», el tipo en la ficha y la visibilidad del aviso están cerrados (humano y FLIT 2). Queda solo una **verificación** al implementar: contrastar los nombres exactos de las claves y el `null` explícito contra el PR #1139 de FLIT 2 cuando esté a la vista (cambiaría solo el esquema zod del adaptador).

---

## Enmienda (Épica 14821)

- **Fecha:** 2026-12-03
- **Estado de la enmienda:** Propuesta. Pendiente de aprobación del Líder Técnico humano. El estado del ADR (Aceptado el 2026-12-02) no cambia por esta sección.
- **Motivo:** el humano decidió llevar la jerarquía a cuatro listados de trabajo diario (SOAT, Impuestos, Gestión de trámites y Reporte de costos). Spec UX aprobada: `docs/ux/flito-concesion-listados-14821-slim.md`. Diseño técnico: sección «Diseño técnico» de ese mismo documento.

### Qué cambia respecto al cuerpo del ADR

1. **Alcance.** Lo que el cuerpo marca como «fuera de alcance» (la etiqueta «padre / hijo» en Trámites y Reporte de costos, y el «consolidado/filtro/agrupación por concesión en finanzas») pasa a dentro, en esta forma: columna «Concesión» y filtro «Concesión» en SOAT, Impuestos, Gestión de trámites y Reporte de costos (detalle y consolidado). **No** hay agrupación por concesión: el consolidado sigue agrupando por cliente.
2. **Decisión 7.** La proyección «padre / hijo» deja de limitarse a la ficha del cliente. Se sigue calculando en el backend, con una única función compartida en `flito-jerarquia`, y se entrega también en esos listados.
3. **Consecuencias.** «Las demás pantallas siguen mostrando el cliente plano» queda cerrado solo para estos cuatro listados. Tarifas, Gastos diarios, Bolsas, colas y selectores siguen fuera.

### Reglas que se mantienen

- Columna «Concesión»: hija → nombre de su cabeza; cabeza → sin valor (una concesión no es su propia concesión; ajuste del 2026-12-03); independiente, Marca Blanca (RN-JER-14) o sin vínculo → sin valor (la UI pinta «—»). Solo nombre; nunca NIT (RN-JER-11).
- Los filtros «Compañía», «Empresa gestora» y «Empresa» listan todas las compañías y no se acotan por concesión.
- Filtro «Concesión»: solo cabezas con hijas vinculadas, más «Sin concesión (independientes)». Filtra las filas (cabeza e hijas) y no acota la lista de compañías.
- Visibilidad: con alcance por enlace `alcance.enlace === 'compania'` el backend devuelve facetas de concesión vacías y la UI no pinta el filtro. La decisión se toma por alcance, nunca por nombre de rol.
- La concesión es un dato **derivado en lectura**: no se sella ni se guarda en trámites ni en costos. Un cambio de padre cambia el listado, igual que en la decisión 8.
- Sin cambios en `clients`, en el espejo `flito_compania_flit2` ni en el esquema: no hay migración.

### Riesgo declarado

El Excel detallado de costos pasa de tener esas columnas a tener una más (38 columnas desplazadas al insertar «Concesión» junto a «Cliente»). Financiero debe confirmarlo antes del despliegue (spec §5).

### Nota de proceso

AGENTS.md, regla 8, exige un ADR nuevo con `Supersedes` cuando se contradice un ADR aceptado. Esta enmienda se redacta dentro del ADR-0054, como pidió el encargo, y cambia su alcance. Si el Líder Técnico considera que eso es una contradicción, la forma correcta es un ADR nuevo, con el siguiente número libre de `docs/adr/`, que declare `Supersedes: ADR-0054 (solo §Alcance y decisión 7)`. Esa elección queda como decisión humana.
