# Diseño — Jerarquía de compañías de concesión (padre-hijo) en FLITO

- **Épica:** #14821 (sin Features ni HUs). Rama futura `EPICA/14821-<dev>-jerarquia-concesiones`; PR `EPICA 14821: …` (**un solo PR**, ver §9).
- **Modo:** full. **ADR:** `docs/adr/ADR-0054-flito-jerarquia-de-companias-de-concesion.md` (Propuesto).
- **Fecha:** 2026-12-02 (revisado con el alcance y las decisiones del humano y las respuestas de FLIT 2). Autor: architecture-agent. Sin código de producción.
- **Estado del contrato:** FLIT 2 **aún no despliega v3.5** (PR `flitsas/flit` #1139 contra `develop`, HU #14836, sin fecha). Este diseño tolera v3.4 indefinidamente y se activa solo cuando el feed trae las claves.
- **Con qué módulos habla:** `flito-sync` (escribe) y un módulo **nuevo `flito-jerarquia`** (solo lectura), ambos `flito-*`. **Lee** la tabla legacy `clients` sin modificarla (y reutiliza el helper `clienteVigente()` de `modules/clients/cliente-operable.ts`, archivo sin imports). En web toca el módulo **Clientes y proveedores** (legacy, ruta `/clients`). **No** se unifica ni se mezcla con nada legacy; **`finanzas` no se toca.**
- **Autorización:** el repo autoriza por **función** (`exigirFuncion('<función>')`), no con `requireRole` literal. Se reutiliza `clients.clientes.ver`; no se crea función ni rol nuevo (`operaciones` no existe).

> **Fuera de alcance / decisión futura (una línea):** etiqueta «padre / hijo» en otras pantallas (Tarifas, Trámites filtro y fila, Reporte de costos, Gastos diarios, Bolsas, colas SOAT/impuestos/conciliación/logística, selectores), consolidado/filtro/agrupación por concesión en finanzas (`concesionId`), mapa de etiquetas (`/companias`) con su hook web, listado de concesiones (`/concesiones`), Torre, bolsas, y servicios o facturación por hijo (cada hijo es un cliente independiente).

---

## 1. Contexto

- FLIT 2: cabeza `CONCESION`/`MARCA_BLANCA` → hijos `RENTING`/`CONCESIONARIO`/`FLIT`; un padre, profundidad ≤ 2. Los hijos son clientes propios en FLITO (`clients`, NIT propio) con su flujo individual **sin cambios**.
- Alcance de esta épica: FLITO **conoce** la jerarquía (de un padre, sus hijos; de un hijo, su padre), la **muestra en la ficha del cliente** y avisa de lo que FLIT 2 informa y aún no existe como cliente. Solo lectura: la jerarquía se edita en FLIT 2.
- Hoy en FLITO: una compañía padre y una concesión hija, como `clients` ya existentes.

### Lo que dice el código hoy (verificado)

| Hecho | Dónde |
|---|---|
| El schema zod del ítem solo declara `companiaGestora: z.object({ nit })` + `.passthrough()`; el adaptador mapea solo `companiaNit: s(it.companiaGestora?.nit)` | `apps/api/src/modules/flito-sync/flit2-sync-http.adapter.ts:88,193` |
| El port expone `companiaNit: string \| null` en `ItemFlit2` | `flit2-sync.port.ts:60` |
| El cruce es por NIT exacto contra `clients.document`, solo vigentes (RN-CLI-9); sin orden → con varias sucursales del mismo NIT, `limit(1)` es indeterminado (**preexistente**) | `flito-parametrizacion.service.ts:127` |
| `aplicarItem` resuelve compañía, cuenta `companiasFaltantes`, y **antes** corta por versión (`sinCambios`) | `flit2-lectura.service.ts:290-315` |
| Existe un mecanismo de **relectura** (RN-18/RN-20): `pii_enmascarada_desde` + `cursor_relectura` en la fila única `flito_sync_flit2_lectura`; corre al final de la corrida normal, bajo el mismo candado, desde `since_arranque`, con modo `{relectura:true}` en `aplicarPagina` | `flit2-lectura.service.ts` (cabecera RN-18/RN-20; `releerEnmascarados`) y `db/schema/flito-sync.ts:59` |
| Un ítem que lanza dentro de la página **frena la lectura** (RN-13): la jerarquía no puede lanzar | cabecera de `flit2-lectura.service.ts` |
| `clients`: único `(upper(btrim(document)), branch_office)` entre vigentes; borrado lógico `deleted_at` | `db/schema/nucleo.ts:113-205` |
| `raw` (`flit_raw`) conserva `companiaGestora` completo (passthrough), solo de las entregas futuras | `flit2-mapeo.ts:80` (`rawSinPii`) |

### Confirmado por FLIT 2 (respuestas del equipo de FLIT 2; el diseño se apoya en esto)

| Hecho | Fuente (repo de FLIT 2) | Consecuencia en este diseño |
|---|---|---|
| v3.5 **no re-versiona al desplegar**: la migración no hace UPDATE ni backfill. `syncVersion` se mueve solo al cambiar padre, tipo o NIT (los trámites del hijo; un cambio de NIT del padre mueve los de sus hijos) | DDL `209-HU14836`; función `identity.trg_tenant_sync_hierarchy_touch`, trigger AFTER UPDATE OF `parent_tenant_id`, `tenant_type`, `tax_id` | El cursor normal **no** re-entrega los trámites existentes: el backfill es **imprescindible**, no un respaldo (§4.1). |
| El feed lee `identity.tenants` **al consultar**: cada ítem trae tipo y padre **vigentes en ese instante**; releer desde cursor vacío entrega **todos** los trámites con ellos | contrato del feed v3.5 (HU #14836) | La relectura de jerarquía debe aceptar el **mismo** `syncVersion` (la jerarquía se aplica sin la guarda `syncVersion <= guardado`; esa guarda sigue valiendo para los trámites). |
| `syncVersion` es un contador **global** (secuencia `tramites.procedure_sync_seq`, trigger `tr_procedure_instances_sync_stamp`, columna `sync_version`), pero **no estrictamente creciente en el orden del feed**: el cursor ordena por `(sync_xact, sync_version)`. Regla del contrato: upsert por id y descartar si el recibido ≤ el guardado **de ese trámite**; no se comparan versiones entre trámites | ídem | **No hay guarda global de versión** para la jerarquía; regla de «último leído» justificada en §4.2. |
| Padre = **vigente**: validado por el PO | — | RN-JER-4 cerrada. |
| Con v3.5 las claves `tipo`/`parentTenantId`/`parentNit` **siempre** vienen (null si no hay padre) | PR #1139 | «Clave presente» es un detector fiable de v3.5 para el sondeo (§4.1). |

### El módulo de clientes en el web (verificado)
- Página **«Clientes y proveedores»** (HU #10979): `apps/web/src/pages/Clients.tsx` (397 líneas), ruta `/clients` (`App.tsx:238`), `PageSlug` `clients`, con dos pestañas (`Clientes`, `Proveedores`). La que importa es la pestaña **Clientes** (`TabClientes`: tabla con Empresa, Documento, Servicios, Facturación y «Editar»; avisos `kit-alerta` como el de «sin proveedor de logística»).
- La **ficha/detalle del cliente** es `ModalCliente` en `apps/web/src/components/clientes/ServiciosCliente.tsx` (326 líneas): modal «Editar · {nombre}» con tres pills —**Datos y servicios** (por defecto), **Datos fiscales** (`FichaFiscal`) y **Tarifas** (solo si `veTarifas`)—. Ya existe un patrón de datos de solo lectura (`<dl>` Documento/Ciudad/Teléfono/Email) y de carga por hook (`proveedoresDatos.ts`).
- Ya existe ficha de ayuda: `apps/web/src/content/ayuda/clients.md` (gate `flit-ayuda-flito` aplica: es cambio visible en un módulo con ficha).

---

## 2. Alternativas (modelo de datos)

### Opción 1 — Columnas en `clients`
`parent_client_id` (FK auto-referencial), `flit2_tipo`, `flit2_tenant_id`, `parent_flit2_tenant_id`.
- **Pros:** consulta trivial (`clients.parent_client_id`), sin tabla nueva.
- **Contras:** (a) no hay dónde guardar lo observado si **el padre o el hijo aún no existen como cliente** (se pierde y exige re-barrido; y el aviso de pendientes quedaría sin fuente); (b) FK auto-referencial con borrado lógico: un padre eliminado deja hijos con `parent_client_id` «vigente» apuntando a una fila baja; (c) `clients` es compartida con Siigo, parametrización y `PATCH /clients`: un dato de solo lectura de integración en una tabla editable invita a ediciones accidentales y amplía el radio de regresión; (d) «un hijo no es padre» solo se garantiza con trigger.
- **Esfuerzo:** S–M. **Riesgos:** regresión legacy, huérfanos silenciosos, datos del feed perdidos por orden de llegada.

### Opción 2 — Tabla aparte keyed por `client_id` (extensión 1:1 de `clients`)
- **Pros:** aísla de `clients`; un padre por PK.
- **Contras:** sin cliente no hay fila, así que **el orden de llegada sigue importando** y los pendientes no tienen dónde vivir.
- **Esfuerzo:** M. **Riesgos:** huérfanos y re-barridos.

### Opción 3 (recomendada) — Espejo de tenants de FLIT 2 + vínculo resuelto por NIT
Tabla `flito_compania_flit2` keyed por `tenant_id` (clave natural y estable de FLIT 2), que guarda **lo que el feed dice** siempre, y columnas derivadas `cliente_id` / `padre_cliente_id` resueltas contra `clients` por NIT al final de cada corrida.
- **Pros:** el orden de llegada es irrelevante; `clients` intacta; «un solo padre» por construcción; desvincular = `parent_tenant_id` null; el estado «pendiente» es de primera clase y es justamente lo que el aviso de la pantalla de clientes necesita; mismo criterio de cruce que el sync ya usa.
- **Contras:** una tabla y un paso de resolución más; el vínculo se materializa con latencia de una corrida; depende del NIT (sucursales múltiples, ver §7).
- **Esfuerzo:** M. **Riesgos:** ambigüedad de NIT con sucursales.

**Recomendación: Opción 3**, anclada en el patrón existente (cruce por NIT de `companiaPorNit`; relectura RN-18/RN-20; tabla de dominio sync en `db/schema/flito-sync.ts`). El alcance reducido no cambia esta decisión: la tabla espejo es lo que hace posibles los pendientes y la ficha.

---

## 3. Decisión: modelo de datos

### 3.1 Reglas de negocio (RN-JER-n; van en la cabecera del módulo nuevo)

| RN | Regla |
|---|---|
| RN-JER-1 | La jerarquía **vive en FLIT 2**. Solo `flito-sync` escribe estas tablas, bajo el candado de lectura (RN-09). No hay ruta de escritura. |
| RN-JER-2 | Un tenant tiene a lo sumo **un** `parent_tenant_id`. **Profundidad ≤ 2:** un tenant con padre no puede ser padre de otro. Violación → `estado_vinculo = 'profundidad_invalida'`, no se vincula, se loguea (sin PII) y **no frena** el feed. |
| RN-JER-3 | **v3.4/v3.5:** clave `parentTenantId` **ausente** del ítem = el feed no informa → no se toca nada; **presente con `null`** = sin padre → se desvincula (con v3.5 las claves `tipo`/`parentTenantId`/`parentNit` **siempre** vienen, en null si no hay padre). Un valor mal formado (no uuid) se normaliza a `null`, pero cuenta como «informa» solo si la clave llegó. Un campo nuevo **nunca** vuelve inválido un ítem. |
| RN-JER-4 | Padre = el **vigente** (validado por el PO). Gana **el último estado leído**, sin guarda de versión entre trámites (FLIT 2: `syncVersion` no es comparable entre trámites; justificación en §4.2). La jerarquía se aplica **sin** la guarda `syncVersion <= guardado` (que sigue gobernando los trámites). Aplicar el mismo estado dos veces no cambia nada ni escribe cambios (idempotente). |
| RN-JER-5 | El vínculo se resuelve por **NIT exacto contra clientes vigentes** (mismo criterio de RN-CLI-9 / `companiaPorNit`). Tenant sin cliente → `hijo_sin_cliente`; padre sin cliente → `padre_sin_cliente`. **FLITO nunca crea clientes por el feed.** |
| RN-JER-6 | Un cliente eliminado sale del vínculo en la corrida siguiente (`cliente_id`/`padre_cliente_id` → null, estado pendiente). Los trámites conservan su `compania_id` (no se tocan). |
| RN-JER-7 | La ficha del cliente muestra la etiqueta `«<padre> / <hijo>»` para un hijo vinculado, calculada **en el backend**; si otro cliente vinculado comparte la misma etiqueta (mismo nombre de padre y de hijo) se añade ` (NIT <nit>)`. La etiqueta **no se propaga** a otras pantallas. |
| RN-JER-8 | La ficha muestra **solo la concesión propia** del cliente: su padre (si es hijo) o sus hijos (si es cabeza). Un cliente tiene a lo sumo un padre, así que nunca se mezclan concesiones. |
| RN-JER-9 | **Falla abierta:** un error aplicando jerarquía corre en savepoint, se loguea y marca la relectura de jerarquía pendiente; no frena la página ni toca SOAT/impuestos/logística. |
| RN-JER-10 | **Backfill con sondeo automático:** mientras `jerarquia_observada_en IS NULL`, **cada corrida** lee 1 página corta del feed desde `since_arranque` (sin cursor propio, sin escribir nada) y, si algún ítem trae las claves de v3.5, fija `jerarquia_observada_en` + `jerarquia_pendiente_desde` y deja de sondear. Con `jerarquia_pendiente_desde` armada, una relectura propia (cursor `cursor_relectura_jerarquia`) recorre el feed desde `since_arranque` aplicando **solo** jerarquía: no escribe trámites y acepta el mismo `syncVersion`. También se arma tras cualquier fallo de jerarquía (RN-JER-9) y cuando una página normal trae las claves por primera vez. |
| RN-JER-11 | Tipo y NIT de compañía **no son PII**. Los DTO proyectan solo `id`, `nombre`, `nit`, `tipo`, nunca contacto/dirección del cliente. Si `clients.person_type` es persona natural, `nit` se omite (null): un «NIT» ahí puede ser una cédula. |
| RN-JER-12 | Cada cambio de padre o de tipo deja una fila en `flito_compania_flit2_cambios` (antes/después, instante). Sin PII. |
| RN-JER-13 | **Pendientes visibles:** lo que FLIT 2 informa y aún no existe como cliente vigente (`hijo_sin_cliente`, `padre_sin_cliente`) y las anomalías (`profundidad_invalida`, `nit_duplicado`) se listan en `GET /pendientes` y se avisan en la pantalla de Clientes. Un fallo al cargarlos **nunca** bloquea la pantalla. Decisión cerrada: lo ve todo el que entra a Clientes (`clients.clientes.ver`); la invitación a crear el cliente solo con `clients.clientes.crear`. |
| RN-JER-14 | **El tipo no se muestra** (decisión del humano 2026-12-02, tras confirmar FLIT 2 los valores reales de `tenant_type`: `RENTING`=Radicadora, `CONCESIONARIO`=Cliente concesión, `FLIT`, `CONCESION`=Concesión, `MARCA_BLANCA`=Marca Blanca). La ficha dice «Cabeza de concesión» o «Pertenece a la concesión de …» sin código de tipo, así que FLITO **no mantiene tabla de traducción** de etiquetas. El tipo se guarda tal como llega (sin CHECK) y se usa para **una sola cosa**: reconocer una **cabeza de red** sin hijos (`CONCESION` y `MARCA_BLANCA`, constante `TIPOS_CABEZA_RED`). Un tipo desconocido nunca rompe la lectura. Las redes de **Marca Blanca entran** en la jerarquía igual que las de Concesión. La etiqueta «Padre / Hijo» se calcula en el backend, con los nombres. |

### 3.2 Esquema (archivo nuevo `apps/api/src/db/schema/flito-companias-jerarquia.ts`; el barril `schema.ts` solo suma el `export *`)

> Boceto de diseño, no código final. Nombres a confirmar con `db-review-agent`.

`flito_compania_flit2` — una fila por tenant de FLIT 2:

| Columna | Tipo | Nota |
|---|---|---|
| `tenant_id` | uuid PK | `companiaGestora.tenantId` (o `parentTenantId` para un padre solo mencionado) |
| `nit` | varchar(30) null | NIT crudo trimmed. Null solo en un padre mencionado sin `parentNit` |
| `nombre` | varchar(200) null | informativo |
| `tipo` | varchar(30) null | `tenant_type` tal cual llega; **sin CHECK de valores** (un tipo nuevo de FLIT 2 no debe romper la lectura) |
| `parent_tenant_id` | uuid null | **sin FK** (el padre puede no haber llegado aún). CHECK `parent_tenant_id <> tenant_id` |
| `parent_nit` | varchar(30) null | |
| `jerarquia_informada` | boolean not null default false | true si el feed alguna vez trajo la clave para este tenant (distingue «sin padre» de «no sé») |
| `cliente_id` | int null FK `clients(id)` **ON DELETE SET NULL** | derivada |
| `padre_cliente_id` | int null FK `clients(id)` **ON DELETE SET NULL** | derivada |
| `estado_vinculo` | varchar(24) not null default `'sin_informar'` | CHECK en: `sin_informar`, `sin_padre`, `vinculado`, `hijo_sin_cliente`, `padre_sin_cliente`, `profundidad_invalida`, `nit_duplicado` |
| `observado_en` / `actualizado_en` | timestamptz | |

Restricciones/índices: CHECK `padre_cliente_id IS NULL OR cliente_id IS NOT NULL`; CHECK `padre_cliente_id <> cliente_id`; **único parcial** `(cliente_id) WHERE cliente_id IS NOT NULL` (un cliente ↔ un tenant; si dos tenants comparten NIT, el segundo queda `nit_duplicado`); índices en `padre_cliente_id`, `parent_tenant_id`, `nit`.

- **FKs:** solo hacia `clients` (sin FK entre filas del mismo tipo) → **no hay FK circular ni auto-referencial**. `SET NULL` porque son caché re-resoluble (excepción razonada a la preferencia `RESTRICT` de ADR-0005; el borrado de clientes en el repo es lógico, así que el caso real es `deleted_at`, que la resolución maneja).
- `flito_compania_flit2_cambios` (append-only): `id bigserial`, `tenant_id uuid`, `campo` (`padre`|`tipo`), `anterior`, `nuevo`, `observado_en`. Sin FK al espejo.
- `flito_sync_flit2_lectura` suma: `jerarquia_pendiente_desde timestamptz`, `cursor_relectura_jerarquia text` (CHECK de longitud 1–2000 como las otras), `jerarquia_observada_en timestamptz` (primera vez que se vio `parentTenantId`).
- **Rol derivado** (no se guarda): *cabeza* = existe al menos una fila con `parent_tenant_id = tenant_id` **o** su `tipo` ∈ {`CONCESION`, `MARCA_BLANCA`} (una cabeza sin hijos sigue siendo cabeza; RN-JER-14); *hijo* = `padre_cliente_id` no nulo (o `parent_tenant_id` informado sin cliente del padre); resto *independiente* (un `RENTING`, `CONCESIONARIO` o `FLIT` sin padre ni hijos no es de ninguna red: la relación es `parentTenantId`, no el tipo de la hija). El tipo de un padre solo se conoce si ese padre ha sido gestor de algún trámite; como la ficha no muestra tipo, eso ya no afecta la pantalla.

### 3.3 Migración (SQL plano a mano, idempotente: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, índices `IF NOT EXISTS`)
Numeración: **siguiente `NNNN` libre al integrar.** Hoy el último en `develop` es `0322`, pero las ramas `EPICA/14783-*` ya reservan `0323–0326` (sin mergear): provisional **`0327_flito_companias_jerarquia.sql`**; se renumera al integrar. Verificación P6: aplicar **ese** archivo dos veces sobre la BD local ya migrada. No hay datos que sembrar: el espejo se llena solo cuando el feed trae v3.5.

---

## 4. Sync

### 4.1 Archivos y cambios

- `flit2-sync-http.adapter.ts` — `companiaGestora` pasa de `z.object({ nit: texto })` a un objeto con `nit, tenantId, nombre, tipo, parentTenantId, parentNit`, todos `texto` (string nullish), con `.passthrough()`; **ningún campo nuevo con `.guid()`/`.uuid()`** (un valor feo invalidaría el ítem entero): la normalización a uuid se hace en la función de mapeo (si no es uuid → null). `aItem` emite `companiaGestora: JerarquiaFlit2 | null` donde `null` = la compañía no trae la clave `parentTenantId` (v3.4) y `{ tenantId, nit, nombre, tipo, parentTenantId|null, parentNit|null }` si la clave llegó (aunque sea con null). Para distinguir «clave ausente» de «null» se mira `'parentTenantId' in companiaGestora` sobre el objeto **parseado** (el `.passthrough()` la conserva).
- `flit2-sync.port.ts` — `ItemFlit2` suma `companiaGestora: JerarquiaFlit2 | null` (campo aparte; `companiaNit` no cambia).
- `flit2-sync-fake.adapter.ts` — acepta los campos nuevos (para tests).
- **`flit2-jerarquia.ts` (archivo nuevo en `flito-sync`)** — todo lo de jerarquía fuera de `flit2-lectura.service.ts` (~709 líneas; el límite es 800):
  - `registrarJerarquia(tx, item, memo)`: si `item.companiaGestora` y tiene `tenantId`: `INSERT … ON CONFLICT (tenant_id) DO UPDATE … WHERE (columnas) IS DISTINCT FROM (excluidas)` → si cambió `parent_tenant_id` o `tipo`, escribe `cambios`; si trae `parentTenantId`, hace además un upsert de la fila «stub» del padre (`tenant_id = parentTenantId`, `nit = parentNit`): no pisa nada si el padre ya se observó como gestora (`nombre`/`tipo` presentes o `jerarquia_informada`), pero **actualiza `nit`** mientras siga siendo un stub, para que un cambio de NIT del padre (que mueve los trámites de sus hijos) se refleje aunque el padre no tenga trámites propios. `memo` (Map por página) evita repetir el upsert del mismo tenant. Todo en **savepoint**; un error → log + contador `jerarquiaFallos` + marca `jerarquia_pendiente_desde` (RN-JER-9).
  - `resolverVinculos(tx)`: SQL **por conjuntos** sobre toda la tabla (decenas/cientos de filas): (1) `cliente_id` = cliente vigente por NIT exacto, desempate `ORDER BY branch_office, id`, respetando el único parcial (si ya lo tiene otro tenant → `nit_duplicado`); (2) `padre_cliente_id` = `cliente_id` de la fila padre (por `parent_tenant_id`, respaldo por `parent_nit`); (3) `estado_vinculo`; (4) profundidad: si el padre tiene a su vez padre → ambos extremos `profundidad_invalida` y sin vínculo. Idempotente.
  - `releerJerarquia(port, op)`: como `releerEnmascarados`: mismo candado, desde `since_arranque` (lo que RN-20 llama «cursor vacío»), cursor propio (`cursor_relectura_jerarquia`), `aplicarPagina` en modo `{ soloJerarquia: true }`: por cada ítem no eliminado **solo** `registrarJerarquia`, **sin** la guarda `syncVersion <= guardado` (FLIT 2 confirma que releer entrega los mismos trámites con las claves nuevas) y **sin escribir** trámites, vehículos, compradores ni arranques. Al terminar limpia `jerarquia_pendiente_desde` y `cursor_relectura_jerarquia`; `jerarquia_observada_en` queda para siempre (se acaba el sondeo).
  - `sondearJerarquia(port, op)` — **sondeo automático** (decisión del humano): solo si `jerarquia_observada_en IS NULL`. Pide **1 página corta** (p. ej. 25 ítems, un solo GET) con `{ since: since_arranque }`, la inspecciona **sin aplicar nada** y, si algún ítem no eliminado trae un `companiaGestora` con la clave `parentTenantId` (o `tipo`), ejecuta `UPDATE flito_sync_flit2_lectura SET jerarquia_observada_en = now(), jerarquia_pendiente_desde = now() WHERE id = 1 AND jerarquia_observada_en IS NULL` y deja de sondear. Reglas:
    - **No escribe trámites**: es una lectura de detección, no pasa por `aplicarPagina`. Tampoco toca `cursor`, `cursor_relectura`, `since_arranque`, `ultima_exitosa_en`, `ultimo_error_codigo` ni `atrasada` (no puede ocultar ni provocar alertas del estado de conexión).
    - **Cursores separados:** el sondeo no tiene cursor propio (siempre mira la primera página desde `since_arranque`), la relectura de jerarquía usa `cursor_relectura_jerarquia`, la de enmascarados `cursor_relectura` y la lectura normal `cursor`. Ninguno se mueve por el sondeo.
    - **Fail-open:** feed vacío, página sin ítems con `companiaGestora`, 429, 4xx/5xx, timeout o error de red → se loguea (solo código y contadores), no se detecta y **se reintenta en la corrida siguiente**; nunca lanza ni cambia el resultado de la corrida. No espera el `Retry-After` (no vale la pena gastar tope de tiempo en un sondeo).
    - **Interruptor RN-24:** vive **dentro** de `leerConCandado`, así que con el interruptor de FLIT 2 apagado no corre (la guarda lanza `FuenteApagadaError` antes del candado). Con la corrida cortada por RN-25 (`detenidaPor = 'fuente_apagada'`) o por el tope de 4 min (RN-10) no se lanza. Va **después** de la lectura normal y **solo con tiempo restante**.
    - **Costo:** 1 GET extra por corrida (≈ cada `FLIT2_RESPALDO_MIN`) hasta detectar v3.5. Como #1139 no tiene fecha, puede ser un periodo largo; es el costo aceptado por el humano.
    - Un segundo detector gratuito: la lectura normal fija las mismas columnas la primera vez que una página trae las claves (mismo `UPDATE … WHERE jerarquia_observada_en IS NULL`).
- `flit2-lectura.service.ts` (delta mínimo, ~55 líneas): en `aplicarItem`, **antes** del corte por versión y solo para ítems no eliminados, llamar `registrarJerarquia` (se aplica aunque el trámite resulte `sinCambios`); en la transacción de página, si algún ítem trajo las claves y `jerarquia_observada_en IS NULL` → fijar `jerarquia_observada_en` y `jerarquia_pendiente_desde`; el modo `{ soloJerarquia: true }` de `aplicarPagina` salta todo salvo `registrarJerarquia`. Al final de la corrida, en este orden y siempre bajo el mismo candado: lectura normal → `releerEnmascarados` (existente) → `sondearJerarquia` (si procede) → `releerJerarquia` (si hay pendiente y tiempo) → `resolverVinculos`. Contadores nuevos en el resumen (`jerarquiaAplicada`, `jerarquiaFallos`), fuera de la identidad RN-08.
- `flit2-estado.service.ts` (opcional): publicar `jerarquiaPendientes` (conteo).

### 4.2 Idempotencia y orden («último leído gana», sin guarda global de versión)
- **Idempotencia:** mismo estado dos veces → `IS DISTINCT FROM` evita escribir y evita `cambios` duplicados; la relectura puede repetirse sin efecto.
- **No hay guarda de versión para la jerarquía.** FLIT 2 confirma que `syncVersion` es global pero **no estrictamente creciente en el orden del feed** (el cursor ordena por `(sync_xact, sync_version)`) y que la regla es comparar solo contra el guardado **del mismo trámite**. Una guarda tipo «versión máxima observada» sería incorrecta y podría descartar un padre vigente.
- **Regla adoptada: se aplica siempre el último ítem leído.** Se justifica porque (1) cada ítem se renderiza desde `identity.tenants` **al consultar**: lleva el padre y el tipo vigentes en el instante de *ese* GET, no un snapshot histórico; (2) las páginas de una corrida se piden y se aplican **secuencialmente bajo el candado** (RN-09) —la normal, la de enmascarados, el sondeo y la relectura de jerarquía nunca corren a la vez—, así que el orden de aplicación coincide con el orden de lectura y el último leído es el más reciente; (3) el fetch está fuera de la transacción pero su aplicación va inmediatamente después, sin otra escritura de jerarquía intercalada.
- **Si aun así llega un orden raro** (un estado viejo aplicado tras uno nuevo, p. ej. un cambio de padre en FLIT 2 entre dos páginas de la misma corrida): se **autorrepara solo**, porque ese cambio mueve el `syncVersion` de los trámites del hijo y vuelven a llegar por el cursor normal con el estado vigente; y si no se quiere esperar, la relectura de jerarquía (que se rearma tras un fallo) lo corrige. El caso es transitorio, de solo visualización (no mueve dinero ni arranca procesos) y por eso no justifica un mecanismo de versiones adicional.

### 4.3 Qué pasa en cada caso
| Caso | Comportamiento |
|---|---|
| Feed v3.4 (sin la clave; hoy, hasta que despliegue #1139) | No se escribe nada. Todo sigue igual que hoy; la ficha muestra «independiente». Solo corre el sondeo: 1 GET por corrida, sin escrituras. |
| Primera vez que llega `parentTenantId` (lo detecta el sondeo, o la página normal) | Se fijan `jerarquia_observada_en` + `jerarquia_pendiente_desde`, el sondeo se apaga y la corrida lanza la relectura de jerarquía hasta agotar el feed (retoma por cursor si se corta). Como v3.5 **no re-versiona** lo existente, esta relectura es la única vía por la que llegan las jerarquías ya vigentes. |
| Hijo se desvincula (`parentTenantId: null`) | `parent_*` a null, fila en `cambios`, `resolverVinculos` limpia `padre_cliente_id`, estado `sin_padre`. Los trámites conservan su cliente. La ficha pasa a «independiente». |
| Cambia de padre | Se actualiza `parent_*`; `cambios`; la ficha muestra el padre nuevo en la siguiente corrida. |
| Cambia `tipo` | Se actualiza `tipo`; `cambios`; el rol se recalcula (la ficha no muestra el tipo). |
| Cambia el NIT de un tenant | Se actualiza `nit` (de la fila propia en sus trámites, o del stub por `parentNit`); `resolverVinculos` lo re-cruza: si ya no coincide con ningún cliente vigente, queda `hijo_sin_cliente`/`padre_sin_cliente` y sale en el aviso hasta que el cliente tenga el NIT nuevo. Los trámites conservan su cliente. |
| Hijo llega antes que su cliente exista | Fila `hijo_sin_cliente`; aparece en pendientes (aviso); cuando alguien crea el cliente con ese NIT, la próxima corrida lo vincula. Sin relectura. |
| Padre mencionado, sin cliente en FLITO | Fila stub del padre (`nit = parentNit`); `padre_sin_cliente`; el hijo, en su ficha, ve «su concesión informada por FLIT 2 aún no existe como cliente». |
| Padre eliminado (`deleted_at`) | `cliente_id` del padre → null; el hijo queda `padre_sin_cliente`. Si se recrea/restaura el cliente con ese NIT, se re-vincula solo. |
| Padre inactivo (`active = false`, no eliminado) | Sigue vinculado (RN-CLI-9 mira `deleted_at`, no `active`). |
| `parentTenantId` presente y `parentNit` null | Fila stub con `nit` null → `padre_sin_cliente`. |
| Hijo cuyo padre ya tiene padre (no debería pasar) | `profundidad_invalida`, log warn, sin vínculo; sale en pendientes como anomalía. |
| Falla del apply de jerarquía | Fail-open (RN-JER-9). |

---

## 5. Lectura (módulo nuevo `flito-jerarquia`, montado en `/api/flito/jerarquia`)

Solo dos `GET`, ambos con `authMiddleware` + `exigirFuncion('clients.clientes.ver')`, solo ids opacos en path (`clients.id`), **ningún NIT en URL ni query**, sin escrituras. Registrar `app.use('/api/flito/jerarquia', …)` en `app.ts`.

| Endpoint | Respuesta |
|---|---|
| `GET /api/flito/jerarquia/companias/:id` | `FichaConcesionDto`: `{ rol: 'cabeza'\|'hijo'\|'independiente', compania: CompaniaJerarquiaDto, etiqueta: string, padre: CompaniaJerarquiaDto\|null, padrePendiente: { nombre: string\|null, nit: string\|null } \| null, hijos: CompaniaJerarquiaDto[], hijosPendientes: number }`. Para un cliente sin vínculo: `rol: 'independiente'`, listas vacías. 404 si el cliente no existe o está eliminado. |
| `GET /api/flito/jerarquia/pendientes` | `{ items: { tenantId, nombre, nit, tipo, motivo }[] }` con `motivo ∈ hijo_sin_cliente \| padre_sin_cliente \| profundidad_invalida \| nit_duplicado`. |

`CompaniaJerarquiaDto` (en `packages/shared-types/src/flito-jerarquia.ts`, exportado desde `index.ts`): `{ clienteId: number; nombre: string; nit: string|null; tipoFlit2: string|null; etiqueta: string }`. El contrato OpenAPI sale de `npm run contrato:generar` (no se edita a mano; el CI falla si falta una ruta).

### Decisión sobre los endpoints que se quitan
- **`GET /concesiones` (árbol de todas las concesiones): eliminado.** Su único consumidor previsto era el listado/consolidado de reportes; la ficha solo necesita el árbol del cliente abierto, que ya cubre `/companias/:id`. Sin consumidor no se construye.
- **`GET /companias` (mapa clienteId → etiqueta): eliminado.** Existía para propagar «padre / hijo» a otras pantallas y para el hook web `useJerarquiaCompanias`; ambos salen del alcance. `hijosPendientes` (antes en `/concesiones`) pasa a la ficha.

### 5.1 PII / Habeas Data
- **Tipo y NIT de compañía no son PII** (FLIT 2 no los enmascara; RN-JER-11). El DTO no proyecta teléfono, correo, dirección ni nada del titular de `clients`: por AGENTS.md §16 **no aplica `logPiiAccess`** (solo se registra la lectura que proyecta columnas personales). Salvaguarda: `nit = null` cuando `clients.person_type` es persona natural.
- Regla 14: ningún filtro con NIT en query ni en path. La ficha se pide por `clients.id`.
- Logs: nunca el feed, ni NIT, ni nombre; solo `tenantId`, contadores y códigos.
- Nota: la ficha ya muestra Teléfono/Email del cliente desde la lista (`GET /clients`, que ya registra su acceso); el bloque nuevo no añade datos personales.

### 5.2 «Padre / hijo» en un solo campo
La etiqueta se **calcula en el backend** (función pura `etiquetaCompania` en `flito-jerarquia`) y se entrega en la ficha del cliente. El web no la recalcula ni la propaga. Para un hijo vinculado: `«Padre / Hijo»`; para cabeza o independiente: el nombre. Desempate: si otro cliente vinculado comparte la etiqueta (consulta puntual por nombre de padre + nombre de hijo), se añade ` (NIT …)`.

### 5.3 La pantalla: bloque «Concesión» en la ficha del cliente

**Dónde:** pestaña «Datos y servicios» de `ModalCliente` (`components/clientes/ServiciosCliente.tsx`), justo **después** del `<dl>` de datos (Documento/Ciudad/Teléfono/Email) y antes de «Servicios». Componente nuevo `BloqueConcesion` (archivo propio; `ServiciosCliente.tsx` solo suma su import y una línea). Decisión: bloque dentro de la pestaña existente, **no** una pestaña nueva (no es un flujo; es un dato del cliente que debe verse sin un clic más).

**Qué muestra (estado lleno):**
- Encabezado `<h3>` «Concesión» (misma tipografía que «Servicios»).
- *Cliente hijo vinculado:* texto «Pertenece a la concesión de **{padre}**» + `<dl>` con «Nombre en la concesión» (la etiqueta «Padre / Hijo»), y «Padre» (nombre + NIT). **Sin fila de tipo** (RN-JER-14).
- *Cliente cabeza:* «Cabeza de concesión» + lista de hijos (una fila por hijo: etiqueta «Padre / Hijo» y NIT). Sin hijos: la línea «Todavía no tiene hijos creados como cliente.» Si `hijosPendientes > 0`: línea «N hijo(s) informado(s) por FLIT 2 aún no existen como cliente» (el detalle va en el aviso de la pantalla).
- *Hijo cuyo padre aún no existe como cliente (`padrePendiente`):* aviso `kit-alerta data-tono="warn"` «FLIT 2 informa que pertenece a la concesión de {nombre} (NIT {nit}), que aún no existe como cliente en FLITO.»
- Solo lectura: sin botones de edición ni navegación (la ficha del otro cliente no se abre desde aquí).

**Los 4 estados (regla 9, bloqueante).** Son piezas **compactas** del kit, no `EstadoVista` a tamaño completo: el `Cargador` de 132 px y el `Vacio` de 72 px son desproporcionados dentro de un bloque de un modal. Cada estado lleva `data-testid`:

| Estado | Render | `data-testid` |
|---|---|---|
| Cargando | `Girador` + «Cargando concesión…» en `role="status"` `aria-live="polite"` | `concesion-cargando` |
| Error | `kit-alerta` con `role="alert"`: «No se pudo cargar la concesión.» + botón secundario «Reintentar» (`GradientButton`, `type="button"`, para no enviar el `<form>` de la pestaña) | `concesion-error` |
| Vacío (= cliente independiente) | Una línea en texto secundario: «Este cliente no pertenece a una concesión.» (sin ilustración) | `concesion-vacio` |
| Lleno | Lo descrito arriba | `concesion-lleno` |

El error de la carga **no** impide editar el resto de la ficha. Un 404 se trata como error (el cliente ya salió de la lista vigente).

**Accesibilidad (regla 12, bloqueante):** `<section aria-labelledby>` con su `<h3>`; los datos en `<dl>/<dt>/<dd>` y los hijos en `<ul>`; el rol «Cabeza» / «Hijo» va en **texto**, no solo en color; botón «Reintentar» con texto visible y foco visible (el de `GradientButton`); contraste ≥ 4.5:1 con los tokens `--color-text-*` ya usados (el aviso usa `kit-alerta`, ya cubierto); lista de hijos con `max-h` y scroll → contenedor con `tabIndex={0}` y `aria-label="Hijos de la concesión"` para que el scroll sea alcanzable con teclado; el anuncio de carga/error lo dan `role=status` / `role=alert`.

**Responsive (regla 13):** `<dl>` con `grid-cols-1 sm:grid-cols-2` (como el `<dl>` de datos), textos `break-words` (nombres largos), filas de hijos con `flex-wrap`; usable a 375 px sin scroll horizontal; el modal ya es `wide` y responde por el kit.

**Aviso de pendientes en la pantalla de Clientes:** componente nuevo `AvisoConcesionesPendientes`, renderizado en `TabClientes` junto a los avisos `kit-alerta` existentes (el de «sin proveedor de logística»). Texto: «N compañía(s) de concesión informada(s) por FLIT 2 aún no existen como cliente. Cree el cliente con el mismo NIT para vincularlas.» (la segunda frase solo si el usuario tiene `clients.clientes.crear`), con un botón «Ver cuáles» (`aria-expanded`) que despliega una lista: nombre · NIT · motivo en lenguaje claro (`hijo_sin_cliente` → «Hijo sin cliente en FLITO»; `padre_sin_cliente` → «Padre sin cliente en FLITO»). Las anomalías (`profundidad_invalida`, `nit_duplicado`) van como una segunda línea («N con inconsistencias; revíselas en FLIT 2») sin acción en FLITO. Es un aviso persistente de página (no toast, regla 13). **Estados:** el aviso es un enriquecimiento, no una vista de datos: mientras carga o si falla, **no se muestra** (degradación silenciosa; el fallo queda en consola sin PII) y la tabla de clientes conserva sus 4 estados; sin pendientes, no hay aviso; con pendientes, aviso. Se refresca al montar la pestaña y tras crear un cliente (`recargar`).

### 5.4 Pantallas que se tocan (solo estas)
`apps/web/src/pages/Clients.tsx` (+ ~3 líneas: montar el aviso), `apps/web/src/components/clientes/ServiciosCliente.tsx` (+ ~3 líneas: montar el bloque), y archivos nuevos en `components/clientes/`. Ninguna otra pantalla.

---

## 6. Diagrama de secuencia

```mermaid
sequenceDiagram
  autonumber
  participant Cron as Cron / acceso (flito-sync)
  participant Lec as flit2-lectura.service
  participant Ad as flit2-sync-http.adapter
  participant F2 as FLIT 2 (feed v3.4/v3.5)
  participant Jer as flit2-jerarquia
  participant DB as Postgres (espejo + clients)
  participant API as flito-jerarquia (GET)
  participant Web as Clientes (Clients.tsx / ModalCliente)

  Cron->>Lec: leerConCandado()
  Lec->>Ad: leerPagina(pos)
  Ad->>F2: GET /tramites/sync
  F2-->>Ad: items (companiaGestora ± tipo, parent*)
  Ad-->>Lec: items (companiaGestora | null si v3.4)
  loop cada ítem no eliminado (en la tx de página)
    Lec->>Jer: registrarJerarquia(tx, item)  [savepoint, fail-open]
    Jer->>DB: upsert espejo + stub del padre + cambios
    Lec->>Lec: corte por versión / trámite (sin cambios de fondo)
  end
  Lec->>DB: avanzar cursor (misma tx)
  opt aún no se detectó v3.5 (jerarquia_observada_en IS NULL) y hay tiempo
    Lec->>Jer: sondearJerarquia (1 página corta, solo lectura, fail-open)
    Jer->>Ad: leerPagina(since_arranque, 25)
    Ad->>F2: GET /tramites/sync
    F2-->>Jer: items
    Jer->>DB: si algún ítem trae las claves: fija jerarquia_observada_en + jerarquia_pendiente_desde
  end
  opt jerarquía pendiente y con tiempo
    Lec->>Jer: releerJerarquia (cursor propio, sin guarda de versión, solo jerarquía)
  end
  Lec->>Jer: resolverVinculos(tx)
  Jer->>DB: cliente_id / padre_cliente_id por NIT vigente + estado
  Web->>API: GET /api/flito/jerarquia/pendientes  (al montar la pestaña Clientes)
  API->>DB: filas del espejo sin cliente / con anomalía
  API-->>Web: pendientes → AvisoConcesionesPendientes
  Web->>API: GET /api/flito/jerarquia/companias/:id  (al abrir la ficha)
  API->>DB: espejo + clients vigentes
  API-->>Web: FichaConcesionDto → BloqueConcesion
```

---

## 7. Riesgos y casos borde

| Riesgo | Mitigación / decisión |
|---|---|
| **v3.5 no llega o llega parcial** | Sin la clave no se escribe nada (RN-JER-3); producto como hoy; la ficha muestra «independiente». Con v3.5 a medias (`tipo` sí, `parent*` no) se guarda `tipo` y no se desvincula nada. |
| **Fallo del apply bloquea el feed** | Savepoint + fail-open (RN-JER-9); la relectura repara. |
| **v3.5 no re-versiona al desplegar** (confirmado por FLIT 2) | El backfill por relectura es **imprescindible** (RN-JER-10) y debe aceptar el mismo `syncVersion`; lo arma el sondeo sin intervención humana. |
| **Sondeo: costo y fallos** | 1 GET extra por corrida hasta detectar v3.5 (#1139 sin fecha: puede ser largo). Fail-open: feed vacío, 429, error o timeout → reintenta la siguiente corrida; no escribe trámites, no toca cursores ni el estado de la conexión; respeta RN-24/RN-25. Si la primera página no trae ningún ítem con `companiaGestora`, el detector gratuito de la lectura normal lo cubre en cuanto llegue uno. |
| **Orden de llegada raro** (`syncVersion` no creciente en el feed) | Sin guarda global de versión; «último leído gana» bajo el candado + autorreparación por re-versión de los trámites del hijo (§4.2). Efecto solo visual y transitorio. |
| **NIT con varias sucursales** (único `(NIT, sucursal)`) | Desempate determinista `branch_office, id` en `resolverVinculos`; `companiaPorNit` ya tiene la ambigüedad (preexistente, se anota, no se resuelve aquí). Dos tenants al mismo cliente → `nit_duplicado` (sale en el aviso como anomalía). |
| **Ciclo** | Imposible por profundidad 2 + una fila por tenant + CHECK `parent<>tenant`; el caso hijo→padre→abuelo se detecta y marca `profundidad_invalida`. |
| **Cambio de tipo con hijos** (una cabeza pasa a RENTING con hijos) | FLIT 2 no debería permitirlo; si llega, se aplica el tipo y el rol sigue siendo *cabeza* mientras tenga hijos (la estructura manda; el tipo solo añade las cabezas sin hijos). |
| **Padre sin hijos** | Rol «independiente» en la ficha (vacío). |
| **Latencia de vínculo** al crear el cliente | Hasta una corrida (~`FLIT2_RESPALDO_MIN`); el aviso la hace visible. No se toca `clients.service` (legacy). |
| **Interruptor de FLIT 2 apagado (RN-24)** | No corre la resolución; se retoma al encender. |
| **Aviso «ruidoso»** | Solo cuenta lo no resuelto; se apaga solo al crear el cliente y correr la resolución. |
| **Techo de 800 líneas** | Todo lo nuevo en archivos nuevos; `flit2-lectura.service.ts` recibe ~45 líneas; `Clients.tsx` (397) y `ServiciosCliente.tsx` (326) quedan holgados. |

---

## 8. Impacto en `shared-types`
Archivo nuevo `packages/shared-types/src/flito-jerarquia.ts` (`CompaniaJerarquiaDto`, `FichaConcesionDto`, `PendienteJerarquiaDto`, `EstadoVinculoJerarquia`, `MotivoPendienteJerarquia`) + una línea en `index.ts`. No se cambia ningún tipo existente (`Flit2LecturaResultado` solo **suma** contadores opcionales) → el `grep` obligatorio de usos en `apps/web` se limita a confirmar que nadie hace `Object.keys` exhaustivo sobre ese resultado. `npm run build -w packages/shared-types` + `npm run test:shared-types`. `contrato:generar` tras añadir las rutas.

---

## 9. Archivos por bloque y reparto

Líneas de producto estimadas (sin tests): esquema 70 + migración 90 + shared-types 40 + adaptador/puerto/fake 60 + `flit2-jerarquia.ts` (registro, resolución, relectura **y sondeo**) 275 + delta de lectura 55 + módulo `flito-jerarquia` (routes + service + etiqueta; 2 endpoints) 170 + web (`BloqueConcesion` 110 + `AvisoConcesionesPendientes` 70 + datos/hook 40 + cableado 10) 230 ≈ **990 líneas** (backend ≈ 760, web ≈ 230). Bajo el umbral de ~1.500 → **un solo PR de la épica**, así decidido por el humano. Se declara en el cuerpo del PR que, aunque el sync es backend de riesgo, el diff es chico y la UI es un bloque de solo lectura; si durante la implementación el diff supera ~1.500 líneas, se parte en 2 PRs (PR 1: B0+B1; PR 2: B3).

Se numera la migración al integrar.

| Bloque | Agente | Archivos (exclusivos del bloque) | Orden |
|---|---|---|---|
| **B0 contract-first** (serial, un agente) | backend-agent | `apps/api/src/db/schema/flito-companias-jerarquia.ts` (nuevo); `apps/api/src/db/schema.ts` (+1 `export *`); `apps/api/src/db/schema/flito-sync.ts` (3 columnas); `apps/api/src/db/migrations/<NNNN>_flito_companias_jerarquia.sql` (nuevo); `packages/shared-types/src/flito-jerarquia.ts` (nuevo) + `index.ts` (+1 export); `apps/api/src/modules/flito-jerarquia/flito-jerarquia.routes.ts` (stubs que devuelven `rol: 'independiente'` / `items: []`); `apps/api/src/app.ts` (+1 `app.use`) | 1.º |
| **B1 backend sync + lectura** | backend-agent | `flito-sync/flit2-sync.port.ts`, `flit2-sync-http.adapter.ts`, `flit2-sync-fake.adapter.ts`, `flit2-jerarquia.ts` (nuevo), `flit2-lectura.service.ts`, `flit2-estado.service.ts` (opc.); `flito-jerarquia/flito-jerarquia.service.ts` (nuevo), `flito-jerarquia.etiqueta.ts` (nuevo), `flito-jerarquia.routes.ts` (reemplaza stubs); tests en `__tests__/` de ambos módulos; `contracts/openapi/flito-api.v1.yaml` (regenerado); `docs/integraciones/flit2-api.md` (v3.5 cuando exista) | 2.º, **∥ B3** |
| **B3 frontend (ficha + aviso)** | frontend-agent | `apps/web/src/components/clientes/BloqueConcesion.tsx` (nuevo); `components/clientes/AvisoConcesionesPendientes.tsx` (nuevo); `components/clientes/concesionDatos.ts` (nuevo; hook de carga, patrón de `proveedoresDatos.ts`); `components/clientes/ServiciosCliente.tsx` (+import y una línea); `pages/Clients.tsx` (+import y una línea); `apps/web/e2e/tests/clientes-concesion.spec.ts` (nuevo); `apps/web/src/content/ayuda/clients.md` (+ artefacto generado de Dr. Flit si `flit-ayuda-flito` lo exige) | 2.º, **∥ B1** |

**Sin archivos compartidos entre B1 y B3** (B1 no toca `apps/web`; B3 no toca `apps/api` ni `packages/`). B3 se desarrolla contra los **stubs y tipos de B0**; su E2E usa respuestas simuladas de las dos rutas (Playwright) hasta que B1 integre. B0→B1 comparten `routes.ts`/`app.ts`: van en serie. El hilo integra en orden contract → backend → frontend y corre P1 sobre el conjunto. **Los dos agentes de código van en el mismo mensaje** (un turno, dos `Agent`), con `free -g` antes y un solo proceso pesado a la vez.

**Gates pre-PR (una vez, sobre el diff):** `qa-agent` B (matriz AC→TC de las RN-JER; mutantes ≤ 3 sobre RN-JER-3 y RN-JER-2), `flit-code-review`, **`db-review-agent`** (esquema + migración + `SET NULL`), **`security-agent`** diff-scoped (ruta nueva autenticada; sin multer ni `package*.json`), `flit-ayuda-flito` (delta en `clients.md`). **`ux-agent` slim** para el bloque «Concesión» y el aviso (extensión de una pantalla y un modal existentes; no hay ruta nueva ni `PageSlug` nuevo; maqueta descartable con el kit `flit` solo si el slim lo pide).

### Notas operativas
- **backend-agent:** imports con `.js`; Drizzle/`sql` parametrizado; cabecera del módulo con RN-JER-1…13; el apply de jerarquía **no puede lanzar** hacia `aplicarItem`; migración idempotente (dos corridas); no usar `drizzle-kit`. P1: tests de este WI solamente (`flit2-jerarquia.test.ts`, el del adaptador, los de `flito-jerarquia`).
- **frontend-agent:** datos solo por `lib/api.ts`; sin `fetch` suelto; los 4 estados con los `data-testid` de §5.3; `type="button"` en «Reintentar» (está dentro del `<form>` de la pestaña); caída del aviso = sin aviso, sin toast; E2E del spec propio (P1), no el smoke.
- **db-review-agent:** FK `SET NULL` (caché derivada), único parcial por `cliente_id`, CHECKs.

---

## 10. Preguntas abiertas

**Ninguna bloqueante.** Quedaron cerradas por el humano y por FLIT 2: el arranque del backfill (sondeo automático), la re-versión de `syncVersion` (no re-versiona; backfill imprescindible), global vs por trámite (global pero no comparable entre trámites; sin guarda), «padre = vigente» (validado por el PO), el tipo en la ficha (como llega, sin traducción) y la visibilidad del aviso (todo el que entra a Clientes; invitación a crear solo con `clients.clientes.crear`).

Pendiente de **verificación, no de decisión** (al implementar B1, cuando #1139 esté mergeado o con su borrador a la vista): contrastar los nombres exactos de las claves (`tipo`, `parentTenantId`, `parentNit`) y que el `null` explícito sin padre sea como se describe. Si no coincide, solo cambia el esquema zod del adaptador. Deseable, no necesario: que FLIT 2 pudiera entregar también el tipo del padre (hoy solo se conoce si el padre ha sido gestor de algún trámite; si no, la ficha muestra «—»).
