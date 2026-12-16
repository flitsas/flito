# ADR-0056 — Condición del impuesto calculada en cada lectura (motos ≤125 cc y servicio público), con lista blanca de clases en tabla propia

- **Estado:** Propuesto — pendiente de aprobación del Líder Técnico humano.
- **Fecha:** 2026-12-02
- **Work item:** Épica #14713 (sin Features ni HUs, por decisión del humano). Bloque 1. Rama `EPICA/14713-<dev>-<desc>`.
- **Supersedes:** ninguno.
- **Relacionado:**
  - CA-12 de la compuerta («resuelto no es pagado»).
  - HU #11906 (datos técnicos del vehículo desde FLIT) y Bug #14491 (FLIT 2 solo rellena la clase).
  - RN-21 (factura de venta).
  - Épica #14707 (`normalizarTipoServicio`).
  - Molde de permisos de la migración 0324 (ADR-0052).
- **Diseño:** `docs/diseno/epica-14713-impuestos-motos-servicio-publico.md` §1, §2.1 y §4. UX: `docs/ux/epica-14713-no-aplica-verificar.md` (requisitos R1–R5).
- **Módulos con los que habla:** solo módulos `flito-*`, ningún legacy. Lee la tabla compartida `vehicles` sin cambiar su esquema.
  - `flito-impuestos`: regla, cola, envío y lista blanca.
  - `flito-tramites`: celda de Gestión de trámites, `solicitar-impuestos` y `solicitar-ambos`.
  - `flito-sync`: clase de FLIT 1.
  - `flito-compuerta` y `flito-liquidacion`, si el humano confirma la pregunta 1.

## Contexto

El impuesto vehicular no aplica a dos casos: vehículos de servicio público, y motocicletas de 125 cc o menos.

Las decisiones del humano (diseño §4) fijan lo siguiente:

1. La fila de `flito_impuestos` se sigue creando siempre en el arranque (`resolverImpuesto`).
2. «No aplica» y «Verificar» **no se persisten**. Se calculan en cada lectura: cola, celda de Gestión de trámites, detalle y envío. Si FLIT corrige el dato, el próximo sync lo actualiza.
3. El envío se decide solo con datos de FLIT. La diferencia con la factura no bloquea el envío; se revisa en el análisis posterior.
4. Sin factura de venta no se envía, siempre. Hoy `enviarAlGestor` no lo comprueba: es un defecto.
5. La lista blanca de clases es una tabla editable desde la aplicación. Hoy solo contiene `MOTOCICLETA`.
6. FLIT 1 envía la clase en el campo `clase` del reporte, pero el adaptador (`flit-http.adapter.ts`, `aTramite`) no lo lee.

`enviarAlGestor` es el único punto por el que pasan la cola, `POST /api/flito/tramites/solicitar-impuestos` y `solicitar-ambos`.

**Hallazgo verificado en el código.** Dos módulos tratan el estado `pendiente` como «sin resolver»:

- La compuerta de entrega: `decidir()` en `flito-compuerta.service.ts`. Con registro, solo `pagado` resuelve.
- La liquidación: en `flito-liquidacion.service.ts`, un impuesto gestionado sin pagar bloquea.

Como «No aplica» no se persiste, ese impuesto queda en `pendiente` para siempre. Si esos dos módulos no aplican la regla, el trámite no se podrá entregar ni liquidar.

## Decisión

### 1. Dónde vive la regla y cómo llega a cada lectura (opción B)

- **Función pura en `packages/shared-types/src/impuesto-condicion.ts`.** Su firma es `condicionImpuesto({ tipoServicio, claseEnListaBlanca, cilindraje, tieneFacturaVenta }): { condicion, motivo }`.
  - En el mismo archivo van los tipos, las etiquetas y `parsearCilindraje`.
  - Sigue el criterio de `normalizarTipoServicio`: un solo intérprete y sin acceso a la base de datos.
  - La web no la llama: pinta lo que entrega la API.
- **Pertenencia a la lista blanca, resuelta en SQL.** Un helper del API (`flito-impuestos.condicion.ts`) proyecta el booleano:
  `EXISTS (SELECT 1 FROM flito_impuesto_clases_bajo_cilindraje c WHERE c.clase = <clase normalizada>(vehicles.vehicle_class))`
  - Es una subconsulta en el `SELECT`, no un `JOIN`. No puede multiplicar ni descartar filas.
  - No toca `conJoinsColaImpuestos`, que la cola comparte con el export.
  - No añade consultas por petición, no provoca N+1 y no necesita caché.
- **Normalización de la clase con una sola implementación, en SQL.** La usan el `EXISTS` y también el alta en la lista blanca (`INSERT … VALUES (<normalizar>($1))`). La expresión:
  - pasa a mayúsculas y aplica `btrim`;
  - colapsa los espacios;
  - quita las tildes de las vocales con `translate`, que es inmutable. No depende de `unaccent`.
- **Cada consumidor amplía su proyección** con `cilindraje`, `claseEnListaBlanca` y la factura, y llama a la función pura al armar la fila:
  - Cola: `SELECT_COLA` y `ensamblar`. De ahí lo heredan `detalleImpuesto` y `POST /buscar`.
  - Trámites: `proyeccion()` y `aFila`. De ahí lo hereda el detalle del trámite.
  - Envío: el `SELECT … FOR UPDATE OF flito_impuestos SKIP LOCKED` de `enviarAlGestor` añade `innerJoin(flito_tramites)` e `innerJoin(vehicles)`. `OF` sigue bloqueando solo `flito_impuestos`. Lo que no esté `habilitado` queda fuera del `UPDATE` y vuelve en `excluidos[]` con su motivo.
  - Compuerta y liquidación (pregunta 1): mismo helper y misma función. `no_aplica` resuelve y no bloquea. `verificar` y `sin_factura` no resuelven.
- **La condición se calcula en todas las filas**, cualquiera que sea el estado (UX R1). Solo tiene efecto con estado `pendiente`:
  - la UI solo la pinta con `pendiente`;
  - la compuerta y la liquidación solo la consultan con `pendiente`;
  - el envío ya filtra por `pendiente`.

  Lo que ya se envió o se pagó no se reinterpreta.

### 2. Condición y precedencia (UX R5)

| # | Condición | `condicion` | `motivoCondicion` |
|---|---|---|---|
| 1 | `normalizarTipoServicio(tipoServicio) === 'publico'` (cualquier clase) | `no_aplica` | `servicio_publico` |
| 2 | `claseEnListaBlanca` y `1 ≤ parsearCilindraje(cilindraje) ≤ 125` | `no_aplica` | `bajo_cilindraje` |
| 3 | `claseEnListaBlanca` y cilindraje `null`, no numérico o `< 1` | `verificar` | `cilindraje_sin_dato` |
| 4 | Sin `factura_venta_flit_id` | `sin_factura` | `sin_factura` |
| 5 | Ninguna de las anteriores (incluida una clase de la lista con más de 125 cc) | `habilitado` | `null` |

La precedencia es la del orden de la tabla. Por ejemplo, una moto de 110 cc sin factura queda «No aplica», no «Sin factura». Esto corrige la tabla del diseño §2.1, que ya está actualizada. El orden importa además en la compuerta: un vehículo de servicio público sin factura queda resuelto.

### 3. Lectura del cilindraje (`parsearCilindraje`, en `shared-types`)

Primero se limpia el texto: se recorta, se pasa a mayúsculas, se quitan los espacios y se quita el sufijo de unidad (`CC`, `C.C.` o `CM3`). Después se aplica la primera regla que coincida:

1. `^\d+$`: es un entero.
2. `^\d{1,2}([.,]\d{3})+$`: el punto o la coma separan miles y se quitan. `"1.598"` → 1598; `"12.000"` → 12000.
3. `^\d+[.,]\d+$`: es un decimal. `"124.59"` → 124.59; `"124,59"` → 124.59; `"125.000"` → 125.
4. Cualquier otro texto: `null`.

No hay redondeo: 125.4 queda `habilitado`. El bloque 3 debe reutilizar esta misma función.

### 4. Lista blanca: tabla propia (modelo b1)

La tabla es `flito_impuesto_clases_bajo_cilindraje`, en `src/db/schema/flito-impuesto-clases-bajo-cilindraje.ts`.

| Columna | Definición |
|---|---|
| `id` | `uuid`, clave primaria |
| `clase` | `varchar(50)`, `UNIQUE`, normalizada al escribir, con `CHECK (clase <> '' AND clase = upper(clase))` |
| `creado_por_id` | clave foránea a `users`, `ON DELETE SET NULL` |
| `created_at` | fecha de creación |

- La migración es SQL escrito a mano, con el siguiente `NNNN` libre **al integrar** (hoy, `0329`).
- Es idempotente y siembra `MOTOCICLETA` con `ON CONFLICT DO NOTHING`.
- No hay caché.
- La lista puede quedar vacía. Eso apaga la regla de motos, no la de servicio público (pregunta 7).

### 5. Contrato

**`shared-types` (`impuesto-condicion.ts`)**

- `CONDICIONES_IMPUESTO = ['habilitado','no_aplica','verificar','sin_factura'] as const` y su tipo `CondicionImpuesto`.
- `MOTIVOS_CONDICION_IMPUESTO = ['servicio_publico','bajo_cilindraje','cilindraje_sin_dato','sin_factura'] as const` y su tipo `MotivoCondicionImpuesto`.
- `CONDICION_IMPUESTO_LABEL`:

  | Clave | Etiqueta |
  |---|---|
  | `habilitado` | Habilitado |
  | `no_aplica` | No aplica |
  | `verificar` | Verificar |
  | `sin_factura` | Sin factura |

- `MOTIVO_CONDICION_IMPUESTO_TEXTO`, de tipo `Record`.
- `CILINDRAJE_MAXIMO_NO_APLICA = 125`.
- `interface ImpuestoExcluido { id: string; condicion: Exclude<CondicionImpuesto,'habilitado'>; motivo: MotivoCondicionImpuesto }`.
- `interface ClaseBajoCilindraje { id; clase; creadoEn }`.

**DTO de lectura (UX R1).** Estos tres campos se añaden a:

- el ítem de la cola de Impuestos (`ImpuestoColaItem`; en la web, `ImpuestoItem`);
- el detalle del impuesto (hereda del ítem);
- `TramiteFila.impuesto` (`FilaImpuesto`).

```ts
condicion: CondicionImpuesto;
motivoCondicion: MotivoCondicionImpuesto | null;
cilindraje: string | null;   // crudo de vehicles.cilindraje, para el copy de «Verificar»
```

**Respuestas de envío (UX R2 y R3).** El cambio es aditivo; la web actual solo lee `enviados`.

- `POST /api/flito/impuestos/enviar` devuelve `{ enviados: string[]; yaEnviados: string[]; excluidos: ImpuestoExcluido[] }`.
  - `id` es el id del impuesto, el mismo que recibió la petición.
  - `yaEnviados` deja de incluir los excluidos.
- `POST /api/flito/tramites/solicitar-impuestos` devuelve `ResultadoSolicitudImpuestos`, que en la web es `ResImpuestos`:
  `{ enviados; yaEnviados; noEnviables; noVigentes; noAplica: number; verificar: number; sinFactura: number; excluidos: ImpuestoExcluido[] }`
  - En este endpoint, `id` es el id del **trámite**, el mismo que recibió la petición.
  - `noEnviables` conserva su significado: sin registro, estado distinto de `pendiente`, o trámite muerto. No incluye los tres contadores nuevos.
- `solicitar-ambos` devuelve la misma forma en su clave `impuestos`.

**Filtro opcional (UX R4, pendiente de decisión del PO).** Si se aprueba, se añade a `FiltrosColaImpuestos` el campo `condiciones?: CondicionImpuesto[]`:

- en el `GET` de la cola, como query `condicion=habilitado,verificar`. No es dato personal; Zod valida contra `CONDICIONES_IMPUESTO`;
- en el body de `POST /buscar` y de `POST /export`.

El campo vacío significa «sin acotar». Ver «Coste de R4».

**Lista blanca.** Es un sub-router de `flito-impuestos.routes.ts`, montado antes de `GET /:id`, con `authMiddleware`.

| Método y ruta | Guarda | Notas |
|---|---|---|
| `GET /api/flito/impuestos/clases-bajo-cilindraje` | `exigirFuncion('impuestos.cola.ver')` | Catálogo sin datos personales |
| `POST /api/flito/impuestos/clases-bajo-cilindraje` | `soloSinEnlace()` + `exigirFuncion('impuestos.clases_bajo_cilindraje.editar')` | Body `{ clase }`, Zod con `trim`, 1–50 caracteres. Responde 201; 409 si está duplicada; 400 si queda vacía al normalizar. `audit()` |
| `DELETE /api/flito/impuestos/clases-bajo-cilindraje/:id` | `soloSinEnlace()` + la misma función | Responde 204 o 404. `audit()` |

**Permiso.** Sigue el molde exacto de la migración 0324, en una migración propia (`0330`):

- La operación `impuestos.clases_bajo_cilindraje.editar` nace absorbida por la acción `accion.impuestos.editar_clases_bajo_cilindraje`.
- La acción cuelga de `pagina.flito_impuestos`.
- Solo se reparte a `admin` (rol de `USER_ROLES`).

### 6. Clase de FLIT 1

- `TramiteFlit` gana `clase: string | null`.
- El adaptador la lee con `acotado(it.clase, 'clase', it.Id)` y ancho 50.
- `setVehiculoDesdeFlit` escribe `vehicleClass` cuando trae valor, y `COLUMNAS_VEHICULO_FLIT` la incluye.
- FLIT 1 sobrescribe la clase, con la misma política que el cilindraje.
- FLIT 2 conserva el `coalesce` del Bug #14491 sin código nuevo: en su rama, `{ ...set, ...rellenoVehiculoDesdeFlit(tf) }` deja que el relleno pise `set`.

### 7. Flujo

```mermaid
sequenceDiagram
  participant FLIT as FLIT 1/2
  participant Sync as flito-sync
  participant PG as Postgres
  participant Web as apps/web
  participant API as flito-impuestos / flito-tramites
  participant Fn as condicionImpuesto() (shared-types)
  FLIT->>Sync: reporte (clase, cilindraje, tipoServicio, factura)
  Sync->>PG: upsertVehiculo → vehicles.vehicle_class/cilindraje/tipo_servicio
  Sync->>PG: arranque (Asignado) → INSERT flito_impuestos estado=pendiente (siempre)
  Web->>API: GET cola / listado de trámites / detalle
  API->>PG: SELECT … + EXISTS(lista blanca, clase normalizada)
  PG-->>API: tipoServicio, cilindraje, claseEnListaBlanca, facturaVentaFlitId
  API->>Fn: por fila
  Fn-->>API: {condicion, motivo}
  API-->>Web: condicion, motivoCondicion, cilindraje (la UI pinta solo con pendiente)
  Web->>API: POST /impuestos/enviar · /tramites/solicitar-impuestos · solicitar-ambos
  API->>PG: BEGIN; SELECT … FOR UPDATE OF flito_impuestos SKIP LOCKED (+tramites, vehicles, EXISTS)
  API->>Fn: por fila bloqueada
  API->>PG: UPDATE solo habilitados → solicitado; audit + historial; COMMIT
  API-->>Web: {enviados, yaEnviados, excluidos[{id, condicion, motivo}]} (+ contadores en solicitar-*)
```

## Alternativas

### (a) Dónde vive la regla y cómo llega a las lecturas

**Opción A — `Set` de la lista blanca leído en cada petición, con normalización en JS.**

- Pros: toda la regla queda en un solo lenguaje.
- Contras:
  - añade una consulta más por petición;
  - cambia las firmas de `aFila`, `decidir()` y la liquidación;
  - rompe las secuencias de los mocks de `db` en muchos tests.
- Esfuerzo: M. Riesgo: medio.

**Opción B — `EXISTS` proyectado más función pura (elegida).**

- Pros:
  - ni consultas, ni firmas, ni joins nuevos;
  - una sola normalización de la clase.
- Contras:
  - la regla queda partida: la pertenencia a la lista en SQL, la decisión en JS;
  - sin R4 no permite filtrar en el servidor.
- Esfuerzo: S–M. Riesgo: bajo.

**Opción C — Condición completa en SQL, espejo de la función JS, con test de paridad.**

- Precedente: `EXPR_ESTANCADO_IMP` / `estaEstancado`.
- Pros: permite filtrar, contar, hacer facetas y exportar por condición.
- Contras: dos implementaciones que pueden divergir.
- Esfuerzo: L para todo.
- Si se aprueba R4, solo hace falta la parte del filtro, encima de B (ver «Coste de R4»).

**Descartada por la decisión 1: persistir la condición.** Propagaría la regla sola, pero exige recalcular en cada sync y en cada edición de la lista blanca.

### (b) Modelo de la lista blanca

- **b1 — Tabla dedicada (elegida).** Unicidad e integridad en la base, auditoría por fila y un índice único que sirve al `EXISTS`. Esfuerzo S.
- **b2 — Array `jsonb` en una tabla genérica de parámetros.** No he verificado que exista una genérica en `flito-*`, así que sería un patrón nuevo. Sin `UNIQUE`, y dos ediciones simultáneas se pisan. Esfuerzo S. Riesgo: medio.
- **b3 — Catálogo completo de clases con una bandera.** `vehicle_class` es texto libre: es sobre-diseño. Esfuerzo L.

### Coste de R4 (filtro de servidor por condición, opcional)

**Implementación**

- `EXPR_CONDICION_IMPUESTO` en `flito-impuestos.condicion.ts`: un `CASE` SQL de unas 40 líneas que reproduce la tabla de §2:
  - servicio normalizado con `translate` y `lower`, quitando el prefijo `servicio `;
  - el mismo `EXISTS`;
  - el cilindraje convertido con las tres regex de §3 y un cast a `numeric`;
  - `factura_venta_flit_id IS NULL`.
- Se añade a `condicionesColaImpuestos`. Así, el conteo, las facetas, el export y el ZIP quedan coherentes solos, porque ya comparten esas condiciones.
- Se acepta en el GET de la cola, en `/buscar` y en `/export`.
- Test de paridad: una tabla de casos que se evalúa con la función JS y con la expresión SQL. El SQL tiene que correr contra Postgres real, así que el test va en `__tests__/db`, porque los tests de servicio simulan `db`.
- En la web, el preset «Listos para enviar» añade `condiciones: ['habilitado']`.

**Coste estimado**

- Backend: M, alrededor de 1 a 1,5 días con el test de paridad.
- Frontend: S, unas horas.
- Rendimiento: la expresión no es indexable. Con el filtro, el conteo recorre los `pendiente` de la frontera del usuario; con unos 28 000 trámites en DEV se considera aceptable.

**Riesgo.** La expresión SQL y la función JS pueden divergir. El test de paridad lo mitiga y es obligatorio si se aprueba R4.

**Cómo dejarlo previsto sin coste.** El tipo `condiciones?: CondicionImpuesto[]` puede quedar declarado en el contrato. Hasta que R4 se apruebe, el API **no** lo acepta: Zod lo rechaza o lo ignora, sin que parezca que filtra.

## Consecuencias

- Se corrige el defecto de la factura en el único punto de control.
- Los impuestos con condición «No aplica» quedan en `pendiente` para siempre:
  - se muestran con el chip, sin acción;
  - siguen apareciendo en «Listos para enviar» hasta que se decida R4.
- Las respuestas de envío cambian de forma aditiva.
- Datos personales:
  - la regla no lee columnas personales: lee `vehicles.vehicle_class`, `cilindraje` y `tipo_servicio`, y la presencia de `factura_venta_flit_id`, un id opaco;
  - `vehicles` sí tiene `owner_name` y `owner_document`, pero no se proyectan;
  - no hace falta un `logPiiAccess` nuevo;
  - la lista blanca no contiene datos personales.
- Hay que regenerar el contrato OpenAPI (`npm run contrato:generar`).

## Decisiones de la ronda de cierre (2026-12-03)

Las preguntas 1, 3, 4 y 8 las respondió el humano en el chat. Las 2, 5, 6 y 7 las resolvió el hilo con decisiones ya tomadas; se declaran como tales.

| # | Pregunta | Decisión | Quién |
|---|---|---|---|
| 1 | ¿«No aplica» resuelve el impuesto en la compuerta y en la liquidación? | **Sí.** `no_aplica` cuenta como resuelto en `decidir()` (`flito-compuerta`) y no bloquea en `flito-liquidacion` (valor nulo, origen «No aplica: …»). `verificar` y `sin_factura` siguen sin resolver. Mismo helper en los dos. | Humano |
| 2 | Precedencia | Servicio público → moto 1–125 cc → `verificar` → `sin_factura` → `habilitado` (UX R5). | Hilo (UX) |
| 3 | R4: ¿la cola de Impuestos muestra los no habilitados? | **No, nunca** (ajuste del humano tras ver la maqueta: la regla va **antes** de solicitar; el trámite que no aplica «no llega a impuesto»). La cola excluye **siempre**, en el servidor, los `pendiente` con condición distinta de `habilitado`: `EXPR_CONDICION_IMPUESTO` (CASE SQL) entra en `condicionesColaImpuestos` sin parámetro de filtro, así que conteo, facetas, export y ZIP quedan coherentes. Test de paridad SQL↔JS obligatorio en `__tests__/db`. «No aplica», «Verificar» y «Sin factura» se ven **solo** en Gestión de trámites. `enviarAlGestor` mantiene la exclusión como guarda (carrera entre lectura y envío). | Humano |
| 4 | Clase del vehículo | **FLIT manda en ambos**: FLIT 1 y FLIT 2 sobrescriben `vehicle_class` en cada sincronización cuando traen valor (para la clase deja de aplicar el `coalesce` del Bug #14491; el resto de campos de ese relleno no cambia). | Humano |
| 5 | Valores reales de `clase` en FLIT 1 | No se pueden medir antes: FLITO todavía no la guarda. Se siembra `MOTOCICLETA`; la lista es editable y la normalización (mayúsculas, sin tildes, espacios colapsados) absorbe variantes de escritura. Se mide en DEV después del despliegue, en la sesión de evidencias. | Hilo |
| 6 | 125,4 cc | `habilitado`. La decisión 4 de la Épica dice «igual o menor a 125»; sin redondeo. | Hilo (literal de la decisión del humano) |
| 7 | ¿Vaciar la lista blanca? | Se permite (lo edita solo `admin`). Con la lista vacía ninguna moto es «No aplica»; servicio público sigue igual. | Hilo |
| 8 | Backfill de la clase en FLIT 1 | **Solo para trámites con impuesto `pendiente`.** Va en el bloque 5 (backfill), no en este. | Humano |
| UX-2 | ¿La barra de Gestión de trámites descuenta los no habilitados? | No: el conteo es por trámite y lo comparten cuatro botones; el resultado se reporta en `ModalResultado`. | Hilo (UX) |
| 9 | ¿Qué servicio no solicita impuesto? | **Servicio público** (confirmado por el humano). Particular sí lo solicita, salvo moto ≤125 cc. | Humano |
