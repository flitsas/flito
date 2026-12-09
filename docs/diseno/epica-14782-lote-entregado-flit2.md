# Diseño — Épica #14782 · Lote «entregado» para FLIT 2 (FLITO arma, FLIT 2 aplica)

**Modo:** full · **ADR:** [ADR-0057](../adr/ADR-0057-flito-lote-entregado-flito-propone-flit2-aplica.md) (Aceptado el 2026-12-09; supersede en parte ADR-0046)

**Entrega:** sin Features ni HUs. Se trabaja sobre la épica en 2 PR en serie:
- **PR1:** backend, esquema y retiro del backend.
- **PR2:** UI y retiro de la UI.

**Módulos:** solo módulos `flito-*`, ningún legacy.

**Fuentes de las decisiones:**
- Plan aprobado: `~/.claude/plans/revisa-esta-pica-14782-…md`.
- **Decisiones cerradas 1–10**, posteriores al plan. Mandan sobre él.

## Decisiones del humano sobre los riesgos (2026-12-09) — mandan sobre el resto del documento

- **R1 · Estado real de FLIT 2.** Para entrar al lote se exige **además** `flit_estado = 'Asignado'` (el `ES_ASIGNADO_FLIT2` que ya existe), no solo `estado = 'asignado'`. Motivo: si FLIT 2 retrocede un trámite a Preparado/Borrador/Preasignación, el sync conserva el último estado FLITO (`ESTADOS_SIN_ESTADO_FLITO`, RN-06) y FLIT 2 rechazaría el ítem. Va en `ELEGIBLE_LOTE`/`MOTIVO_LOTE` (motivo nuevo, p. ej. `flit2_no_asignado`), en `elegibleParaLote()` y en el test de paridad. El sync **no** se toca. Un ítem ya pendiente cuyo trámite retrocede en FLIT 2 sigue `pendiente` (no es `retirado`): queda hasta que vuelva a Asignado y se aplique, venza o se anule el lote.
- **R2 · «Anular lote» entra en esta épica.**
  - Estado de lote nuevo **`anulado`** (cerrado: `cerrado_en` no nulo; el CHECK de abierto sigue siendo `generado | parcial`). Columna `anulado_por uuid NULL` (FK a usuarios, como `creado_por`).
  - `POST /api/flito/lotes/:loteId/anular`, guarda `tramites.lotes.generar`, body vacío (`z.object({}).strict()`). Solo lotes abiertos: cerrado → `409 LoteCerradoError`; inexistente → 404. En una transacción bajo el mismo candado: `conciliarLotes(tx)` primero (lo ya aplicado queda `aplicado`), luego los ítems `pendiente` → `retirado` con `conciliado_en = now()`, y el lote → `anulado`, `cerrado_en = now()`, `anulado_por`. `audit(req, {action:'update', resource:'flito_lote_entrega', resourceId, detail:'LT-0007 anulado: 4 pendientes liberados'})`, sin PII.
  - Los trámites liberados pueden entrar a otro lote de inmediato (el índice único parcial es sobre `resultado='pendiente'`).
  - `estadoLote()` y el `CASE` SQL no derivan `anulado`: es un estado terminal que solo pone la acción; la conciliación ignora lotes cerrados.
  - UI (PR2): botón secundario «Anular lote» en el detalle de un lote abierto, con confirmación dentro de la propia pantalla (nunca `confirm()`): «Los trámites pendientes quedan libres para otro lote. Si ya pegaste el lote en FLIT 2, anularlo aquí no lo detiene allá.» Chip de estado «Anulado» en tono neutro.
- **R3 · Cierre confirmado:** «Aplicado» cuando todos los ítems llegan a Entregado/Aprobado; «Expirado» si vence con pendientes, con «k de n»; «Anulado» por la acción de R2.
- **R7 · Confirmado:** `admin` y quien hoy tiene el permiso de Entregar generan y anulan; `auditor` solo ve.
- **R8 · Confirmado:** los usuarios con enlace de compañía no ven ni generan lotes (montaje cerrado).
- **UI de las tablas del lote (mockup aprobado):** «Lotes enviados» y los ítems del lote llevan selector **Columnas** como `components/flito/vistas-columnas/PanelColumnas.tsx`. Columnas de lotes: Lote (fija), Creado, Creado por, Trámites, Compañías, Avance, Vence, Estado (visibles por defecto: Lote, Creado, Avance, Estado). Columnas de ítems: Trámite (fija), Vehículo, Empresa gestora, Concesión, Tránsito, Estado en FLIT 2, Detectado (visibles por defecto: Trámite, Empresa gestora, Estado en FLIT 2). Reutilizar el mecanismo de vistas de ADR-0045 si admite tablas nuevas sin migración; si exige una, basta la selección en memoria de la página y se declara.

## Contexto

FLITO decide qué trámites están listos con `decidir()` (`flito-compuerta.service.ts`): asignado, SOAT resuelto e impuestos resueltos.

Hoy hay un «Entregar» que:
- marca `entregado` solo en local;
- llama a `FlitPort.marcarEntregado`, que ya es un no-op.

El nuevo flujo:

1. El operador marca trámites en Gestión Trámites (o usa el filtro actual).
2. FLITO arma un **lote** y muestra un texto copiable.
3. El operador lo pega en FLIT 2 (HU #14910 de ese tablero).
4. FLIT 2 aplica `asignado → entregado` por ítem.
5. La lectura incremental de FLIT 2, que ya existe, trae el estado nuevo.
6. FLITO **concilia** el lote.

**Regla de entrada al lote, por trámite.** No hay interruptor por compañía. El trámite entra si cumple todo esto:

| Condición | Columna o regla |
|---|---|
| Viene de FLIT 2 | `id_flit2 IS NOT NULL`. Por el CHECK `ck_flito_tramites_fuente_id_flit2`, equivale a `fuente = 'flit2'`. |
| Estado FLITO `asignado` | `estado = 'asignado'`. **Refinamiento propuesto:** exigir también `flit_estado` = «Asignado». Ver la sección de riesgos, R1. |
| No está retenido | `NOT retenido`. La bandeja ya los excluye. |
| No está en otro lote abierto | Ítem `pendiente` en un lote vigente. |
| Tiene al menos un concepto FLITO | Ver la sección 1. |
| Todos sus conceptos FLITO resueltos | `decidir().habilitado`. Desbloquear solo la logística no cuenta. |

## Alternativas

### A. Conciliación

| | A1 — Barrido del estado (recomendada) | A2 — Gancho por evento en `escribirTramite` | A3 — Cron propio |
|---|---|---|---|
| Qué es | `conciliarLotes()` idempotente: tres `UPDATE` sobre los ítems `pendiente` unidos a `flito_tramites`, más el recálculo del lote | Al cambiar `estado`, se actualizan los ítems del trámite dentro de la misma transacción del sync | `setInterval` nuevo |
| Pros | Se cura solo. No le importa cuántas veces ni en qué orden pase el sync. Sin carrera con la generación. No toca el camino caliente. | Inmediato | Desacoplado |
| Contras | Retraso de hasta un tick de FLIT 2. Lo mitiga la conciliación perezosa en las lecturas. | `escribirTramite` es común a FLIT 1 y FLIT 2. Hay carrera si la generación inserta el ítem después del `UPDATE` del sync: queda `pendiente` para siempre, hasta expirar, y se reporta mal. | La regla pide no crear crons si se puede. Otro proceso que monitorear. |
| Esfuerzo | S | S | M |
| Riesgos | Bajo | Medio (carrera, regresión del sync) | Bajo |

### B. Cómo se garantiza «no está en otro lote abierto»

| | B1 — Índice único parcial `WHERE resultado='pendiente'` + barrido (recomendada) | B2 — Derivarlo en lectura (`vence_en > now()`) | B3 — Columna `lote_abierto_id` en `flito_tramites` |
|---|---|---|---|
| Pros | La base lo garantiza. Es barato de consultar. | No hay estado que mantener | Lectura O(1) |
| Contras | Hay que expirar los ítems antes de generar. La generación llama a `conciliarLotes` dentro de la misma transacción. | Sin índice posible: `now()` no es inmutable. La unicidad queda solo en el candado. | Toca la tabla más caliente y acopla el sync al lote |
| Esfuerzo | S | S | M |

### C. Dónde vive

| | C1 — Módulo nuevo `flito-lotes` (recomendada) | C2 — Dentro de `flito-tramites` |
|---|---|---|
| Pros | Frontera propia (cerrada a enlaces), archivos chicos, permisos propios | Menos archivos |
| Contras | Un montaje más en `app.ts` | `flito-tramites.service.ts` ya está en ~786/800 líneas efectivas. La frontera de `tramites` está abierta a compañías y un lote mezcla compañías. |

### D. Qué trámites entran (decisión cerrada 4)

| | D1 — Selección de la bandeja + «todo el filtro actual» (recomendada) | D2 — Solo la selección |
|---|---|---|
| Coste | Bajo: `construirCondiciones()` ya está exportada. El filtro viaja en el body (`buscar` puede tener PII). | Ninguno |
| Por qué | Sin tope. La selección está limitada a la página (`pageSize ≤ 200`). Con el filtro no hace falta pegar miles de IDs, y FLIT 2 lo pidió (riesgo 1 del plan). | Lotes grandes exigirían paginar la selección |

## Decisión y justificación

A1 + B1 + C1 + D1. Las razones están en las tablas. El precedente es el de los moldes que ya existen en el repo:

| Molde | De dónde sale |
|---|---|
| Espejo SQL + función pura con test de paridad | `EXPR_CONDICION_IMPUESTO`, ADR-0056 |
| Fragmentos SQL que otro módulo importa | `ENTRADA_ESTADO_ACTUAL` en `flito-tramites.borrador.ts`, que importa la Torre |
| Migración de permisos con calco | Migración 0336 (calco de roles y usuarios) |
| Borrado de funciones del catálogo | Migraciones 0240 y 0237 |
| Varchar + CHECK + `$type<>` | `flito-impuesto-envios-flit2.ts` |

## 1. Elegibilidad: «tiene al menos un concepto FLITO» en SQL y Drizzle

Archivo nuevo: `apps/api/src/modules/flito-lotes/flito-lotes.elegibilidad.ts`. Es dueño de los fragmentos y los importan `flito-tramites` y `flito-lotes`.

Usa los joins que ya tienen la proyección del listado y `conteoBase`:
- `clients` con left join;
- `vehicles` con inner join;
- `flitoSoat` con `flitoTramites.soatId`;
- `flitoImpuestos` con `flitoImpuestos.tramiteId`.

```ts
const T = flitoTramites, S = flitoSoat, I = flitoImpuestos, C = clients;
const L = flitoLotesCambioEstado, IT = flitoLotesCambioEstadoItems;

// Concepto SOAT de FLITO: hay registro y, o la compañía NO autogestiona, o el registro nació por
// desbloqueo excepcional (HU #11021). Un registro con compañía autogestionada y sin excepción no es de FLITO,
// igual que en decidir(), que lo ignora.
export const SOAT_CONCEPTO_FLITO = sql<boolean>`(${S.id} IS NOT NULL AND (NOT COALESCE(${C.soatAutogestionable}, false) OR ${S.excepcionAutogestion}))`;
// Concepto impuesto de FLITO: existe la fila (uno por trámite, tramite_id UNIQUE). El sync la crea solo si FLITO
// gestiona, o por excepcionAutogestion (HU #10980). Un `pendiente` «No aplica» también es concepto, y resuelto.
export const IMPUESTO_CONCEPTO_FLITO = sql<boolean>`(${I.id} IS NOT NULL)`;
export const TIENE_CONCEPTO_FLITO = sql<boolean>`(${SOAT_CONCEPTO_FLITO} OR ${IMPUESTO_CONCEPTO_FLITO})`;

// Espejo de decidir() (ramas SOAT e impuesto). Mismo orden y mismos null que la función pura.
export const SOAT_RESUELTO = sql<boolean>`((COALESCE(${C.soatAutogestionable}, false) AND NOT COALESCE(${S.excepcionAutogestion}, false)) OR ${S.estado} = 'pagado')`;
export const IMPUESTO_RESUELTO = sql<boolean>`(${I.estado} IS NULL OR ${I.estado} = 'pagado'
  OR (${I.estado} = 'pendiente' AND ${EXPR_CONDICION_IMPUESTO} = 'no_aplica'))`;

export const EN_LOTE_ABIERTO = sql<boolean>`EXISTS (SELECT 1 FROM ${IT} JOIN ${L} ON ${L.id} = ${IT.loteId}
  WHERE ${IT.tramiteId} = ${T.id} AND ${IT.resultado} = 'pendiente' AND ${L.venceEn} > now())`;

export const ES_ASIGNADO_FLIT2 = sql<boolean>`(${T.idFlit2} IS NOT NULL AND ${T.estado} = 'asignado'
  AND LOWER(TRIM(COALESCE(${T.flitEstado}, ''))) = 'asignado' AND NOT ${T.retenido})`;   // R1

/** Motivo único, con precedencia fija. 'elegible' = entra. Lo usan la previsualización (GROUP BY) y la generación. */
export const MOTIVO_LOTE = sql<MotivoLote>`(CASE
  WHEN ${T.idFlit2} IS NULL THEN 'no_flit2'
  WHEN NOT ${ES_ASIGNADO_FLIT2} THEN 'no_asignado'
  WHEN ${EN_LOTE_ABIERTO} THEN 'en_lote_abierto'
  WHEN ${C.id} IS NULL OR NOT ${TIENE_CONCEPTO_FLITO} THEN 'sin_concepto_flito'
  WHEN NOT ${SOAT_RESUELTO} THEN 'soat_pendiente'
  WHEN NOT ${IMPUESTO_RESUELTO} THEN 'impuesto_pendiente'
  ELSE 'elegible' END)`;
export const ELEGIBLE_LOTE = sql<boolean>`(${MOTIVO_LOTE} = 'elegible')`;
```

**Contraparte en TypeScript.** Va en `flito-compuerta.service.ts`, junto a `decidir()`, porque la regla vive con su dueño.

```ts
export function tieneConceptoFlito(f): boolean   // (f.soatRegistroId && (!f.soatAutogestionable || f.soatExcepcion)) || !!f.impuestoRegistroId
export function elegibleParaLote(f): boolean      // f.idFlit2 && estado/flitEstado asignado && !retenido && tieneConceptoFlito(f) && decidir(f).habilitado
```

**Cambios en la proyección.** `proyeccion()` de la compuerta se exporta como `proyeccionCompuerta()` y suma estos campos:
- `soatRegistroId: S.id`
- `impuestoRegistroId: I.id`
- `idFlit2`
- `flitEstado`
- `retenido`
- `companiaId`

**Paridad.** Un test enumera las ramas y compara `MOTIVO_LOTE = 'elegible'` contra `elegibleParaLote()`. Las ramas son:
- autogestión pura sin conceptos;
- SOAT con excepción, pagado o pendiente;
- impuesto `pendiente` «No aplica», `verificar` o `pagado`;
- trámite de FLIT 1;
- `flit_estado` Preparado;
- en lote abierto;
- en lote vencido sin barrer;
- sin compañía.

## 2. Diagrama de secuencia

```mermaid
sequenceDiagram
  actor Op as Operador FLITO
  participant Web as apps/web · Gestión Trámites / Lotes
  participant API as /api/flito/lotes (flito-lotes)
  participant DB as PostgreSQL
  actor F2op as Operador FLIT 2
  participant F2 as FLIT 2 (HU #14910)
  participant Cron as flito-sync · tick FLIT 2

  Op->>Web: marca filas (o «todo el filtro»)
  Web->>API: POST /previsualizar {seleccion}
  API->>DB: SELECT MOTIVO_LOTE, count(*) … GROUP BY (sin escribir)
  API-->>Web: {n, k, nCompanias, descartes}
  Op->>Web: «Generar lote para FLIT 2 (k de n)»
  Web->>API: POST / {seleccion}
  API->>DB: BEGIN · pg_advisory_xact_lock · conciliarLotes(tx)
  API->>DB: SELECT proyeccionCompuerta + MOTIVO_LOTE WHERE universo FOR SHARE OF flito_tramites
  API->>API: elegibleParaLote(f) (revalida en TS)
  API->>DB: INSERT lote (numero identity) + items · COMMIT
  API->>DB: audit(flito_lote_entrega)
  API-->>Web: 201 LoteDetalle {codigo LT-NNNN, texto}
  Op->>F2op: copia y pega el texto
  F2op->>F2: aplica asignado→entregado por ítem
  Cron->>F2: lectura incremental (ya existe)
  Cron->>DB: escribirTramite (estado=entregado)
  Cron->>DB: conciliarLotes() → ítems aplicado/retirado/expirado, lote recalculado
  Op->>Web: Lotes enviados / Pendientes de LT-NNNN
  Web->>API: GET /, GET /:id, POST /:id/items/buscar
  API->>DB: conciliarLotes() perezoso + lectura
```

## 3. Modelo de datos (Drizzle)

**Archivo nuevo:** `apps/api/src/db/schema/flito-lotes-cambio-estado.ts`. Se re-exporta desde `apps/api/src/db/schema.ts` con una línea:

```ts
export * from './schema/flito-lotes-cambio-estado.js'; // Épica #14782 (ADR-0057)
```

```ts
// Épica #14782 (ADR-0057) — Lote de cambio de estado para FLIT 2: FLITO arma, FLIT 2 aplica. Migración 0338.
// Import circular a propósito (patrón de schema/permisos.ts): las FK de Drizzle son callbacks perezosos.
import { pgTable, uuid, integer, smallint, varchar, timestamp, index, uniqueIndex, check, primaryKey } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { EstadoLote, ModoSeleccionLote, ResultadoItemLote } from '@operaciones/shared-types';
import { clients, flitoTramites, users } from '../schema.js';

export const flitoLotesCambioEstado = pgTable('flito_lotes_cambio_estado', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** LT-NNNN = codigoLote(numero). Global, único, clave de idempotencia en FLIT 2. Huecos por rollback: inocuos. */
  numero: integer('numero').notNull().generatedAlwaysAsIdentity(),
  /** Cerrado a 'entregado' (CHECK). Columna y no constante: FLIT 2 la lee del texto y un destino futuro no cambia el esquema. */
  estadoDestino: varchar('estado_destino', { length: 20 }).notNull().default('entregado'),
  estado: varchar('estado', { length: 12 }).$type<EstadoLote>().notNull().default('generado'),
  modoSeleccion: varchar('modo_seleccion', { length: 10 }).$type<ModoSeleccionLote>().notNull(),
  /** n: trámites del universo (selección o filtro). k = nItems. */
  nSeleccionados: integer('n_seleccionados').notNull(),
  nItems: integer('n_items').notNull(),
  nCompanias: smallint('n_companias').notNull(),
  /** Desnormalizado para el listado. Lo mantiene conciliarLotes(). */
  nAplicados: integer('n_aplicados').notNull().default(0),
  creadoPorId: integer('creado_por_id').references(() => users.id),
  creadoPorNombre: varchar('creado_por_nombre', { length: 150 }).notNull(),
  creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  venceEn: timestamp('vence_en', { withTimezone: true }).notNull(),
  cerradoEn: timestamp('cerrado_en', { withTimezone: true }),
  actualizadoEn: timestamp('actualizado_en', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  numeroUq: uniqueIndex('uq_flito_lotes_ce_numero').on(t.numero),
  creadoIdx: index('idx_flito_lotes_ce_creado').on(t.creadoEn, t.id),
  abiertosIdx: index('idx_flito_lotes_ce_abiertos_vence').on(t.venceEn).where(sql`${t.cerradoEn} IS NULL`),
  destinoCk: check('ck_flito_lotes_ce_destino', sql`${t.estadoDestino} = 'entregado'`),
  estadoCk: check('ck_flito_lotes_ce_estado', sql`${t.estado} IN ('generado', 'parcial', 'aplicado', 'expirado')`),
  modoCk: check('ck_flito_lotes_ce_modo', sql`${t.modoSeleccion} IN ('ids', 'filtro')`),
  abiertoCk: check('ck_flito_lotes_ce_abierto', sql`(${t.cerradoEn} IS NULL) = (${t.estado} IN ('generado', 'parcial'))`),
  conteosCk: check('ck_flito_lotes_ce_conteos', sql`${t.nItems} > 0 AND ${t.nItems} <= ${t.nSeleccionados}
    AND ${t.nAplicados} BETWEEN 0 AND ${t.nItems} AND ${t.nCompanias} >= 1`),
  venceCk: check('ck_flito_lotes_ce_vence', sql`${t.venceEn} > ${t.creadoEn}`),
}));

export const flitoLotesCambioEstadoItems = pgTable('flito_lotes_cambio_estado_items', {
  loteId: uuid('lote_id').notNull().references(() => flitoLotesCambioEstado.id, { onDelete: 'restrict' }),
  tramiteId: uuid('tramite_id').notNull().references(() => flitoTramites.id, { onDelete: 'restrict' }),
  /** Orden de la línea en el texto copiable (1..n). */
  orden: integer('orden').notNull(),
  /** Foto de lo enviado: no cambia aunque el trámite cambie. */
  idFlit2: uuid('id_flit2').notNull(),
  radicado: varchar('radicado', { length: 60 }).notNull(),
  companiaId: integer('compania_id').notNull().references(() => clients.id),
  resultado: varchar('resultado', { length: 10 }).$type<ResultadoItemLote>().notNull().default('pendiente'),
  /** flit_estado del trámite al cerrar el ítem (Entregado, Aprobado, Anulado…). Null mientras está pendiente o expiró. */
  flitEstadoFinal: varchar('flit_estado_final', { length: 60 }),
  conciliadoEn: timestamp('conciliado_en', { withTimezone: true }),
}, (t) => ({
  pk: primaryKey({ columns: [t.loteId, t.tramiteId], name: 'pk_flito_lotes_ce_items' }),
  ordenUq: uniqueIndex('uq_flito_lotes_ce_items_orden').on(t.loteId, t.orden),
  // «No está en otro lote abierto»: a lo sumo UN ítem pendiente por trámite. Garantía de la base, no del código.
  pendienteUq: uniqueIndex('uq_flito_lotes_ce_items_tramite_pendiente').on(t.tramiteId).where(sql`${t.resultado} = 'pendiente'`),
  loteResultadoIdx: index('idx_flito_lotes_ce_items_lote_resultado').on(t.loteId, t.resultado, t.orden),
  tramiteIdx: index('idx_flito_lotes_ce_items_tramite').on(t.tramiteId), // FK + filtro «LT concreto»
  resultadoCk: check('ck_flito_lotes_ce_items_resultado', sql`${t.resultado} IN ('pendiente', 'aplicado', 'expirado', 'retirado')`),
  conciliadoCk: check('ck_flito_lotes_ce_items_conciliado', sql`(${t.resultado} = 'pendiente') = (${t.conciliadoEn} IS NULL)`),
}));
```

**Notas para `db-review-agent`:**
- `pendienteUq` es la garantía de la regla. `EN_LOTE_ABIERTO` añade `vence_en > now()` para que la bandeja no muestre como «en lote» lo que ya venció y el barrido aún no expiró.
- `onDelete: 'restrict'` en ambos FK: el lote es un registro de lo enviado.

### SQL de migración (propuesta; el número se fija al integrar)

Archivo `apps/api/src/db/migrations/0338_flito_lotes_cambio_estado.sql`. Es idempotente con `IF NOT EXISTS` y no lleva BEGIN ni COMMIT, porque los pone el runner.

```sql
-- 0338_flito_lotes_cambio_estado.sql — Épica #14782 (ADR-0057). Lote «entregado» que FLITO arma y FLIT 2 aplica.
-- Tablas nuevas, vacías: sin backfill. Idempotente (IF NOT EXISTS). Sin PII: Guid de FLIT 2, radicado, compañía.
CREATE TABLE IF NOT EXISTS flito_lotes_cambio_estado (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero            integer NOT NULL GENERATED ALWAYS AS IDENTITY,
  estado_destino    varchar(20) NOT NULL DEFAULT 'entregado',
  estado            varchar(12) NOT NULL DEFAULT 'generado',
  modo_seleccion    varchar(10) NOT NULL,
  n_seleccionados   integer NOT NULL,
  n_items           integer NOT NULL,
  n_companias       smallint NOT NULL,
  n_aplicados       integer NOT NULL DEFAULT 0,
  creado_por_id     integer REFERENCES users(id),
  creado_por_nombre varchar(150) NOT NULL,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  vence_en          timestamptz NOT NULL,
  cerrado_en        timestamptz,
  actualizado_en    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_lotes_ce_destino CHECK (estado_destino = 'entregado'),
  CONSTRAINT ck_flito_lotes_ce_estado  CHECK (estado IN ('generado', 'parcial', 'aplicado', 'expirado')),
  CONSTRAINT ck_flito_lotes_ce_modo    CHECK (modo_seleccion IN ('ids', 'filtro')),
  CONSTRAINT ck_flito_lotes_ce_abierto CHECK ((cerrado_en IS NULL) = (estado IN ('generado', 'parcial'))),
  CONSTRAINT ck_flito_lotes_ce_conteos CHECK (n_items > 0 AND n_items <= n_seleccionados
                                              AND n_aplicados BETWEEN 0 AND n_items AND n_companias >= 1),
  CONSTRAINT ck_flito_lotes_ce_vence   CHECK (vence_en > creado_en)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_numero ON flito_lotes_cambio_estado (numero);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_creado ON flito_lotes_cambio_estado (creado_en, id);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_abiertos_vence ON flito_lotes_cambio_estado (vence_en) WHERE cerrado_en IS NULL;

CREATE TABLE IF NOT EXISTS flito_lotes_cambio_estado_items (
  lote_id           uuid NOT NULL REFERENCES flito_lotes_cambio_estado(id) ON DELETE RESTRICT,
  tramite_id        uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT,
  orden             integer NOT NULL,
  id_flit2          uuid NOT NULL,
  radicado          varchar(60) NOT NULL,
  compania_id       integer NOT NULL REFERENCES clients(id),
  resultado         varchar(10) NOT NULL DEFAULT 'pendiente',
  flit_estado_final varchar(60),
  conciliado_en     timestamptz,
  CONSTRAINT pk_flito_lotes_ce_items PRIMARY KEY (lote_id, tramite_id),
  CONSTRAINT ck_flito_lotes_ce_items_resultado CHECK (resultado IN ('pendiente', 'aplicado', 'expirado', 'retirado')),
  CONSTRAINT ck_flito_lotes_ce_items_conciliado CHECK ((resultado = 'pendiente') = (conciliado_en IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_items_orden ON flito_lotes_cambio_estado_items (lote_id, orden);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_items_tramite_pendiente
  ON flito_lotes_cambio_estado_items (tramite_id) WHERE resultado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_items_lote_resultado ON flito_lotes_cambio_estado_items (lote_id, resultado, orden);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_items_tramite ON flito_lotes_cambio_estado_items (tramite_id);

COMMENT ON TABLE flito_lotes_cambio_estado IS 'Épica #14782 / ADR-0057: lote de trámites que FLITO propone pasar a entregado; FLIT 2 lo aplica. FLITO nunca escribe estado en FLIT 2.';
COMMENT ON COLUMN flito_lotes_cambio_estado.numero IS 'LT-NNNN (lpad 4). Clave de idempotencia del lote en FLIT 2.';
COMMENT ON INDEX uq_flito_lotes_ce_items_tramite_pendiente IS 'Un trámite no puede estar pendiente en dos lotes (regla de entrada).';
```

### Migración de permisos y retiro (propuesta: `0339_permisos_lotes_entrega_retiro_entregar.sql`)

El molde es la 0336 (siembra + calco) y la 0240 (borrado). Pasos, en este orden:

1. **Sembrar** las dos acciones bajo `pagina.flito_tramites`. El SQL tiene la misma forma que la 0324 / 0336:

   | Acción | Nombre | Tipo | Nivel | Orden |
   |---|---|---|---|---|
   | `accion.tramites.generar_lote_entrega` | «Generar lotes para FLIT 2» | `accion` | 3 | 80 |
   | `accion.tramites.ver_lotes_entrega` | «Ver lotes para FLIT 2» | `accion` | 3 | 81 |

   El orden 80 es el que deja `entregar`. Las operaciones `tramites.lotes.generar` y `tramites.lotes.ver` nacen absorbidas (`OPERACIONES_NACIDAS_EN_EL_ARBOL`) y no se siembran.
2. **Reparto** con `JOIN permisos_roles`, para que un ambiente sin el rol reciba 0 filas:
   - `admin` recibe las dos;
   - `auditor` recibe `ver_lotes_entrega` (es de lectura).
3. **Calco a roles.** Todo rol con `accion.tramites.entregar` recibe las dos acciones.
4. **Calco a usuarios**, con la forma de la 0336:
   - **4a:** quien tiene `conceder` sobre `accion.tramites.entregar` recibe `conceder` de las dos, si su rol no se las da;
   - **4b:** quien tiene `revocar` y su rol ya recibe las nuevas recibe `revocar` de las nuevas.
5. **Retiro**, siguiendo la 0240:
   - `DELETE FROM permisos_usuario_funcion` y `DELETE FROM permisos_rol_funcion` donde `funcion_codigo = 'accion.tramites.entregar'`;
   - después, `DELETE FROM permisos_funciones WHERE codigo = 'accion.tramites.entregar'`.
   
   Defensivo, por si algún ambiente conservara una fila que la 0233 no borró: también borrar `'tramites.tramite.entregar', 'compuerta.cola.ver', 'compuerta.tramite.ver', 'compuerta.tramite.entregar', 'pagina.flito_compuerta'`. Donde ya no están, es un no-op.
6. **`DO $resumen_0339$`.** Lanza una excepción si:
   - falta alguna acción nueva;
   - `admin` no las tiene;
   - sobrevive `accion.tramites.entregar`.

**Por qué es idempotente.** En la 2.ª pasada el calco sale de filas ya borradas (0 filas), los INSERT van con `ON CONFLICT DO NOTHING` y los DELETE no encuentran nada.

**Arranque.** `verificarCatalogoAlArrancar()` exige igualdad exacta entre base y código. Esta migración y el cambio de catálogo van **en el mismo PR (PR1)**. El initContainer `db-apply` corre antes que el pod nuevo.

## 4. Contrato de endpoints

**Módulo `flito-lotes`, montado `app.use('/api/flito/lotes', flitoLotesRoutes)` sin `conAlcance`.**
- Por ADR-0024 queda cerrado a cualquier enlace (compañía, proveedor, organismo).
- `authMiddleware` está en el router. Los guards son `exigirFuncion`.

| Método y ruta | Operación (guarda) | Body / query | Respuesta | Notas |
|---|---|---|---|---|
| `POST /previsualizar` | `tramites.lotes.generar` | `{ seleccion }` | `PrevisualizacionLote` | No escribe. `lotesEntregaLimiter`. Sin `logPiiAccess`: no proyecta datos del titular. |
| `POST /` | `tramites.lotes.generar` | `{ seleccion }` | `201 LoteDetalle` · `422 {error, previsualizacion}` si k = 0 · `409` por conflicto de unicidad (no debería ocurrir bajo el candado) | `audit(req, {action:'create', resource:'flito_lote_entrega', resourceId, detail:'LT-0007 generado: 42 de 50 trámites, 3 compañías, destino entregado, selección filtro'})`. Sin PII en `detail`. `lotesEntregaLimiter`. |
| `GET /` | `tramites.lotes.ver` | query `estado=generado,parcial`, `page`, `pageSize` (sin PII) | `ListadoLotes` | Llama antes a `conciliarLotes()`. |
| `GET /:loteId` | `tramites.lotes.ver` | `loteId` uuid (opaco) | `LoteDetalle` (con `texto`) | 404 si no existe o el uuid es inválido. |
| `POST /:loteId/items/buscar` | `tramites.lotes.ver` | `{ resultado?: ResultadoItemLote[], page, pageSize }` | `ListadoItemsLote` | POST porque la tabla puede proyectar `placa` (cuasi-PII). Con `placa` en la respuesta → `logPiiAccess({resourceTipo:'flito_lotes_items', accion:'read', camposAccedidos:['placa']})`. Falla abierto. |

**Zod (en `flito-lotes.routes.ts`):**

```ts
const filtrosBody = z.record(z.string(), z.string().max(200)).default({});      // mismo contrato que novedades/buscar
const seleccionSchema = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('ids'), tramiteIds: z.array(z.string().guid()).min(1) }).strict(), // sin .max: «sin tope» (lo acota express.json 5mb)
  z.object({ tipo: z.literal('filtro'), filtros: filtrosBody }).strict(),
]);
const generarSchema = z.object({ seleccion: seleccionSchema }).strict();
const itemsSchema = z.object({
  resultado: z.array(z.enum(['pendiente', 'aplicado', 'expirado', 'retirado'])).min(1).default(['pendiente']),
  page: z.number().int().min(1).default(1), pageSize: z.number().int().min(1).max(200).default(50),
}).strict();
```

En el modo `filtro`, `filtros` pasa por **`filtrosDesdeQuery`**, el mismo parser del GET de la bandeja, que se mueve a `flito-tramites.filtros.ts`. También pasa por `concesionValida`. `page` y `pageSize` se ignoran: el universo es el filtro completo.

**Generación** (`flito-lotes.service.ts`, `generarLote(seleccion, ctx)`):
1. Si la selección es por ids, se aplica `exigirTramitesPropios(ids, alcance)` como defensa en profundidad. Con el montaje cerrado, el alcance es `ninguno`.
2. Se abre una transacción:
   1. `pg_advisory_xact_lock(hashtext('flito_lotes_cambio_estado'))`;
   2. `conciliarLotes(tx)`;
   3. se calcula el universo:
      - por ids: `inArray(T.id, ids)`;
      - por filtro: `inArray(T.id, baseListado({id}).where(and(...construirCondiciones(f), alcance)))`.
   4. `n` = el tamaño del universo;
   5. se seleccionan las filas: `proyeccionCompuerta()` + `motivo: MOTIVO_LOTE`, donde el universo cumple `MOTIVO_LOTE = 'elegible'`, con `.for('share', { of: flitoTramites })` y orden por `ENTRADA_ESTADO_ACTUAL`, luego `id`;
   6. se filtra con `elegibleParaLote(f)`. Si una fila no pasa, se descarta y se registra un `log.warn` de paridad, sin PII;
   7. si `k = 0`, se lanza `LoteVacioError` (422);
   8. INSERT del lote con `vence_en = now() + VIGENCIA_LOTE_DIAS`;
   9. INSERT de los ítems en tandas de 1000.

**Texto copiable** (`textoLote()`, puro). El separador es U+00B7 y entre Guid y radicado va un tabulador:

```text
LOTE LT-0007 · destino=entregado · n=42
3f1c…-…\t2026-000123
…
```

El orden de las líneas es `orden`. No lleva placa, cédula ni nombre.

**Conciliación** (`flito-lotes.conciliacion.ts`, `conciliarLotes(exec = db)`). Corre en una transacción bajo el mismo candado xact. Los pasos:

1. **Aplicados:**
   ```sql
   UPDATE items SET resultado='aplicado', conciliado_en=now(), flit_estado_final=t.flit_estado
   FROM flito_tramites t
   WHERE i.tramite_id=t.id AND i.resultado='pendiente' AND t.estado IN ('entregado','aprobado')
   ```
2. **Retirados:** igual, con `t.estado IS DISTINCT FROM 'asignado' AND t.estado NOT IN ('entregado','aprobado')`. Cubre anulado, rechazado y null.
3. **Expirados:** `resultado='expirado', conciliado_en=now()` para los ítems pendientes de lotes con `vence_en <= now()`.
4. **Recálculo de los lotes abiertos** con un CTE de conteos. El estado lo da `estadoLote({ n, aplicados, pendientes, vencido })`, función pura que va en shared-types porque la usa la web para el copy. El SQL la replica con un `CASE` y la cubre un test:
   - si hay pendientes y no venció: `generado` (0 aplicados) o `parcial` (≥ 1);
   - si no hay pendientes y no venció: `aplicado` (≥ 1 aplicado) o `expirado` (todos retirados);
   - si venció: `expirado`. Los conteos muestran k aplicados de n.
   
   Si el lote queda cerrado, se fija `cerrado_en = now()`.

**Dónde se engancha:** `flito-sync.cron.ts › correrLecturaFlit2Programada()`. Va después del `try/catch` de `leerConCandado('cron')`, dentro del `finally` o justo antes de `enCurso = false`:

```ts
await conciliarLotesSeguro(); // nunca lanza: log.warn sin PII
```

Corre aunque la lectura falle o la fuente esté apagada, porque vencer no depende de FLIT 2.

Además se llama de forma perezosa:
- en `generarLote`, dentro de su transacción;
- en `GET /` y `GET /:loteId`.

No hay cron nuevo y `escribirTramite` no se toca.

## 5. Bandeja (flito-tramites): filtros y campos de fila

**`FiltrosListado` suma estos campos.** Todos van por la query del GET existente, porque ninguno es PII:

| Campo | Tipo | Notas |
|---|---|---|
| `asignadoDesde`, `asignadoHasta` | `yyyy-mm-dd` | Sobre `ENTRADA_ESTADO_ACTUAL` con `flit_estado` = Asignado |
| `asignadoDiasMin`, `asignadoDiasMax` | `int ≥ 0` | Antigüedad en Asignado: `now() - ENTRADA_ESTADO_ACTUAL` |
| `lote` | `'sin' \| 'abierto' \| <uuid>` | `<uuid>` = todos los ítems de ese lote, con cualquier resultado |
| `listosLote` | `'1'` | Vista rápida «Listos para entregar» = `ELEGIBLE_LOTE` |

**Fecha de entrada a Asignado.** `flito_tramites` no la guarda. Se obtiene con `ENTRADA_ESTADO_ACTUAL` (`flito-tramites.borrador.ts`, RN-TRA-B1): el último cambio de `flit_estado` en `flito_tramite_historial`, o la creación si nunca cambió. Vale solo cuando `flit_estado` es hoy Asignado. Lo soporta el índice `idx_flito_tramite_historial_campo (tramite_id, campo, created_at)`.

No hace falta columna nueva ni backfill. Si la Torre lo pidiera por periodo, ya existe `idx_flito_tramite_historial_campo_fecha`.

**Dónde va el código.** Para respetar el techo de líneas de `flito-tramites.service.ts`, todo esto va en el archivo nuevo `flito-tramites.filtros-lote.ts`:
- `condicionesLote(f): SQL[]`;
- `CAMPOS_LOTE_FILA`.

`construirCondiciones` añade una sola línea: `conds.push(...condicionesLote(f))`. `proyeccion()` añade `...CAMPOS_LOTE_FILA`.

**Campos nuevos de `TramiteFila`.** `aFila` los mapea:

```ts
lote: EstadoLoteDeFila;          // { elegible: boolean; abierto: { id: string; codigo: string } | null }
asignadoDesde: string | null;    // ISO; null si flit_estado ≠ Asignado
```

`CAMPOS_LOTE_FILA` son cuatro expresiones:
- `loteElegible: ELEGIBLE_LOTE`;
- `loteAbiertoId` y `loteAbiertoNumero`, dos subconsultas escalares sobre el índice único parcial más `L.vence_en > now()`;
- `asignadoDesde: CASE WHEN … THEN ENTRADA_ESTADO_ACTUAL END`.

**Refactor mínimo.** `conteoBase()` pasa a `baseListado(campos)`, con `conteoBase = () => baseListado({ total, marca })`. Así la generación por filtro reutiliza exactamente los joins del listado, incluido `conJoinsConcesion`. El efecto neto es de unas +2 líneas.

## 6. Impacto en shared-types

**Archivo nuevo `packages/shared-types/src/flito-lotes.ts`**, re-exportado en `index.ts`:

```ts
export const ESTADOS_LOTE = ['generado', 'parcial', 'aplicado', 'expirado'] as const;           export type EstadoLote = …;
export const ESTADOS_LOTE_ABIERTO: readonly EstadoLote[] = ['generado', 'parcial'];
export const RESULTADOS_ITEM_LOTE = ['pendiente', 'aplicado', 'expirado', 'retirado'] as const; export type ResultadoItemLote = …;
export type ModoSeleccionLote = 'ids' | 'filtro';
export const ESTADO_DESTINO_LOTE = 'entregado' as const;
export const VIGENCIA_LOTE_DIAS = 7;
export const MOTIVOS_LOTE = ['elegible', 'no_flit2', 'no_asignado', 'en_lote_abierto', 'sin_concepto_flito', 'soat_pendiente', 'impuesto_pendiente'] as const;
export type MotivoLote = …;  export const MOTIVO_LOTE_LABEL: Record<Exclude<MotivoLote,'elegible'>, string>;
export const ESTADO_LOTE_LABEL: Record<EstadoLote, string>; export const RESULTADO_ITEM_LOTE_LABEL: Record<ResultadoItemLote, string>;
export function codigoLote(numero: number): string;            // `LT-${String(n).padStart(4,'0')}`
export function estadoLote(c: { nItems; aplicados; pendientes; vencido: boolean }): { estado: EstadoLote; abierto: boolean };
export type SeleccionLote = { tipo: 'ids'; tramiteIds: string[] } | { tipo: 'filtro'; filtros: Record<string, string> };
export interface PrevisualizacionLote { n: number; k: number; nCompanias: number; descartes: Partial<Record<Exclude<MotivoLote,'elegible'>, number>> }
export interface LoteResumen { id; numero; codigo; estado: EstadoLote; abierto: boolean; destino: 'entregado'; modoSeleccion;
  nSeleccionados; nItems; nAplicados; nPendientes; nCompanias; creadoPor: string; creadoEn; venceEn; cerradoEn: string | null }
export interface LoteDetalle extends LoteResumen { texto: string }
export interface ListadoLotes { items: LoteResumen[]; total; page; pageSize }
export interface ItemLote { tramiteId; orden; idFlit2; radicado; companiaNombre; placa?: string | null;
  resultado: ResultadoItemLote; asignadoDesde: string | null; flitEstadoActual: string | null; flitEstadoFinal: string | null; conciliadoEn: string | null }
export interface ListadoItemsLote { items: ItemLote[]; total; page; pageSize }
export interface EstadoLoteDeFila { elegible: boolean; abierto: { id: string; codigo: string } | null }
```

**Otros cambios en shared-types:**
- **`flito-vistas-columnas.ts`:** `TABLAS_VISTAS_IDS` suma `'flito-lotes'` y `'flito-lotes-pendientes'`. No hay CHECK en `tabla_id`, así que no hace falta migración.
- **`permissions.ts` en PR1:**
  - se quita `'flito_compuerta'` de `PAGE_GROUPS` y de `ROLE_DEFAULT_PAGES.auditor`, con lo que el catálogo deja de emitir `pagina.flito_compuerta`;
  - **se conserva la clave `PAGES.flito_compuerta`**, para que `apps/web` compile entre los dos PR.
- **`permissions.ts` en PR2:** se borra `PAGES.flito_compuerta` y con ello el `PageSlug`. Antes hay que hacer `grep` en `apps/web` (regla 7).

`TramiteFila` no vive en shared-types: está duplicada en `flito-tramites.service.ts` y en `apps/web/.../tiposTramites.ts`. Las dos copias añaden `lote: EstadoLoteDeFila` y `asignadoDesde`.

El contrato OpenAPI se regenera con `npm run contrato:generar` en PR1.

## 7. Archivos por bloque

### Bloque 0 — contract-first (serial, `backend-agent`; primer commit de PR1)

| Acción | Archivo |
|---|---|
| crear | `packages/shared-types/src/flito-lotes.ts` |
| modificar | `packages/shared-types/src/index.ts` (export) |
| modificar | `packages/shared-types/src/flito-vistas-columnas.ts` (2 ids) |
| crear | `apps/api/src/db/schema/flito-lotes-cambio-estado.ts` |
| modificar | `apps/api/src/db/schema.ts` (barril, una línea) |
| crear | `apps/api/src/db/migrations/0338_flito_lotes_cambio_estado.sql` |

Después del bloque 0, `frontend-agent` puede arrancar PR2 en su propio worktree, en paralelo con el bloque 1. Lo único que comparte con PR1 es shared-types. El PR2 se abre cuando PR1 esté mergeado.

### Bloque 1 — PR1 backend (`backend-agent`)

**Lotes (nuevo)**

| Acción | Archivo |
|---|---|
| crear | `apps/api/src/modules/flito-lotes/flito-lotes.routes.ts` |
| crear | `apps/api/src/modules/flito-lotes/flito-lotes.service.ts` (generar, previsualizar, listar, detalle, items, `textoLote`, `*Error`) |
| crear | `apps/api/src/modules/flito-lotes/flito-lotes.elegibilidad.ts` (fragmentos SQL §1) |
| crear | `apps/api/src/modules/flito-lotes/flito-lotes.conciliacion.ts` (`conciliarLotes`, `conciliarLotesSeguro`) |
| modificar | `apps/api/src/app.ts` (montar `/api/flito/lotes`; quitar el import y el montaje de `/api/flito/compuerta`) |
| modificar | `apps/api/src/shared/middleware/rateLimiter.ts` (`lotesEntregaLimiter`) |

**Bandeja**

| Acción | Archivo |
|---|---|
| crear | `apps/api/src/modules/flito-tramites/flito-tramites.filtros.ts` (se mudan `filtrosDesdeQuery`, `concesionDeQuery`, `concesionValida`, `str`, `lista`, `fecha` y se suman los campos nuevos) |
| crear | `apps/api/src/modules/flito-tramites/flito-tramites.filtros-lote.ts` (`condicionesLote`, `CAMPOS_LOTE_FILA`) |
| modificar | `apps/api/src/modules/flito-tramites/flito-tramites.routes.ts` (importar los filtros; quitar `POST /entregar` y su import) |
| modificar | `apps/api/src/modules/flito-tramites/flito-tramites.service.ts` (quitar `entregar()` / `ResultadoEntrega`; `baseListado`; `...condicionesLote`; `...CAMPOS_LOTE_FILA`; `lote` y `asignadoDesde` en `TramiteFila` / `aFila`) |

**Compuerta: se conserva la regla, se retira la ejecución**

| Acción | Archivo |
|---|---|
| eliminar | `apps/api/src/modules/flito-compuerta/flito-compuerta.routes.ts` |
| modificar | `apps/api/src/modules/flito-compuerta/flito-compuerta.service.ts` (quitar `entregar`, `evaluar`, `listar` y `CompuertaCtx` si quedan sin uso; exportar `proyeccionCompuerta` con los campos nuevos; `tieneConceptoFlito` / `elegibleParaLote`; texto de `registrarHabilitaciones` → «entra al lote para FLIT 2») |

**Sync**

| Acción | Archivo |
|---|---|
| modificar | `apps/api/src/modules/flito-sync/flit.port.ts` (quitar `marcarEntregado`) |
| modificar | `apps/api/src/modules/flito-sync/flit-http.adapter.ts` (quitar `marcarEntregado`) |
| modificar | cualquier otro adaptador que implemente `FlitPort` (`flit.adapter.ts` / fake), si lo declara |
| modificar | `apps/api/src/modules/flito-sync/flito-sync.cron.ts` (llamar a `conciliarLotesSeguro()`) |

**Tablero**

| Acción | Archivo |
|---|---|
| modificar | `apps/api/src/modules/flito-tablero/flito-tablero.service.ts` (quitar `compuertaHabilitados` y `listarCompuerta`) |

**Vistas de columnas**

| Acción | Archivo |
|---|---|
| modificar | `apps/api/src/modules/flito-vistas-columnas/flito-vistas-columnas.catalogo.ts` (tablas `flito-lotes` y `flito-lotes-pendientes`, `funcionAcceso: 'tramites.lotes.ver'`; `placa` con `pii: true, visiblePorDefecto: false`) |

**Permisos**

| Acción | Archivo |
|---|---|
| modificar | `apps/api/src/modules/permisos/arbol/acciones-gestion.ts` (quitar `accion.tramites.entregar`; sumar las dos acciones con `predecesores: []` y `apoyo`) |
| modificar | `apps/api/src/modules/permisos/arbol/acciones-finanzas.ts`, donde viven `OPERACIONES_NACIDAS_EN_EL_ARBOL` y `ACCIONES_NACIDAS_TRAS_LA_SIEMBRA`, o el archivo de su agregado (sumar `tramites.lotes.*` y las dos acciones) |
| modificar | `apps/api/src/modules/permisos/catalogo-operaciones.ts` (quitar las 3 operaciones `COMP` y `TRA POST /entregar`; sumar 5 operaciones `flito-lotes`) |
| modificar | `apps/api/src/modules/permisos/catalogo-agrupacion.ts` (quitar `flito_compuerta`) |
| modificar | `apps/api/src/modules/permisos/inventario-guardas.ts` |
| regenerar | `apps/api/src/modules/permisos/inventario.generado.ts` (con su script; no a mano) |
| crear | `apps/api/src/db/migrations/0339_permisos_lotes_entrega_retiro_entregar.sql` |

**shared-types y contrato**

| Acción | Archivo |
|---|---|
| modificar | `packages/shared-types/src/permissions.ts` (solo `PAGE_GROUPS` y `ROLE_DEFAULT_PAGES.auditor`; `PAGES.flito_compuerta` se queda hasta PR2) |
| regenerar | `contracts/openapi/flito-api.v1.yaml` (`npm run contrato:generar`) |

### Bloque 2 — PR2 frontend (`frontend-agent`)

**Página nueva de lotes**

| Acción | Archivo |
|---|---|
| crear | `apps/web/src/pages/FlitoLotesEntrega.tsx` (ruta `/flito/tramites/lotes` y `/flito/tramites/lotes/:loteId`; texto copiable + «Lotes enviados» + «Pendientes de LT-NNNN»; 4 estados por bloque) |
| crear | `apps/web/src/components/flito/lotes/TextoLote.tsx` (bloque `<pre>` + Copiar, con `aria-label` y toast cerrable) |
| crear | `apps/web/src/components/flito/lotes/TablaLotesEnviados.tsx` (`useVistasColumnas('flito-lotes')` + `PanelColumnas`) |
| crear | `apps/web/src/components/flito/lotes/TablaPendientesLote.tsx` (`useVistasColumnas('flito-lotes-pendientes')` + `PanelColumnas`) |
| crear | `apps/web/src/components/flito/lotes/ModalGenerarLote.tsx` (confirmación con `k de n` y desglose de descartes; modo filtro llama a `/previsualizar`) |
| modificar | `apps/web/src/App.tsx` (lazy route nueva con `ProtectedRoute page="flito_tramites"` + `hasFuncion('tramites.lotes.ver')`; quitar la ruta `/flito/compuerta` y su import) |

**Bandeja**

| Acción | Archivo |
|---|---|
| modificar | `apps/web/src/pages/FlitoTramites.tsx` (quitar `entregar` / `AccionBandeja 'entregar'`; botón «Generar lote para FLIT 2 (k de n)», con k = filas marcadas con `lote.elegible`) |
| modificar | `apps/web/src/components/flito/tramites/BarraTablaTramites.tsx` (la primaria pasa a ser el lote; se quita Entregar) |
| modificar | `apps/web/src/components/flito/tramites/detalle/ModalDetalleTramite.tsx` (quitar la acción `entregar`) |
| modificar | `apps/web/src/components/flito/tramites/ModalResultadoTramites.tsx` (quitar la rama `entrega`) |
| modificar | `apps/web/src/components/flito/tramites/tiposTramites.ts` (quitar `ResEntrega`; `lote` y `asignadoDesde`) |
| modificar | `apps/web/src/components/flito/tramites/FiltrosTramites.tsx` y `useFiltrosTramites.ts` (Asignado, Antigüedad en Asignado, Lote, vista rápida «Listos para entregar») |
| modificar | `apps/web/src/components/flito/tramites/FilaTramite.tsx` (chip «En LT-NNNN») |

**Tablero, kit, permisos y ayuda**

| Acción | Archivo |
|---|---|
| modificar | `apps/web/src/pages/FlitoTablero.tsx` (quitar el KPI «Habilitados para entrega») |
| eliminar | `apps/web/src/pages/FlitoCompuerta.tsx` |
| modificar | `apps/web/src/components/flit/kit/iconos-mapas.ts` (quitar `flito-compuerta`) |
| modificar | `packages/shared-types/src/permissions.ts` (borrar `PAGES.flito_compuerta`; antes, `grep` en `apps/web`) |
| modificar | `apps/web/src/content/ayuda/flito_tramites.md`, `flito_tablero.md`, `catalogo.ts` (vía `flit-ayuda-flito`) |

**E2E**

| Acción | Archivo |
|---|---|
| crear | `apps/web/e2e/tests/flito-lotes-entrega.spec.ts` |
| eliminar | `apps/web/e2e/tests/flito-compuerta.spec.ts` |
| modificar | `flito-tramites.spec.ts`, `flito-tramite-muerto.spec.ts`, `flito-soportes-zip.spec.ts`, `dashboard.spec.ts`, `flito-tablero.spec.ts` |
| modificar | `command-palette-claro.spec.ts`, `command-palette-oscuro.spec.ts`, `shell-menu-por-areas.spec.ts`, `shell-menu-responsive.spec.ts`, `shell-navbar.spec.ts`, `kit-flit-tema-oscuro.spec.ts`, `enlace-frontera-web.spec.ts`, en lo que nombren la compuerta |
| modificar | `helpers/datos-demo.ts` |

**Fuera de PR1/PR2:** `docs/adr/ADR-0057-…` y este diseño, que viajan en PR1.

**Archivos compartidos.** PR1 y PR2 solo comparten `packages/shared-types/src/permissions.ts`, y en momentos distintos: PR1 toca los grupos y PR2 la clave `PAGES`. No hay ningún archivo de `apps/api` en PR2 ni de `apps/web` en PR1.

## 8. Tests P1

### PR1 · crear

| Archivo | Qué cubre |
|---|---|
| `apps/api/__tests__/services/flito-lotes.elegibilidad.test.ts` | Paridad entre `MOTIVO_LOTE` y `elegibleParaLote()` en todas las ramas de §1. Precedencia del motivo. |
| `apps/api/__tests__/services/flito-lotes.service.test.ts` | Generación por ids y por filtro. k de n y descartes. 422 si está vacío. Texto exacto (cabecera, tabulador, orden, sin PII). `LT-NNNN` correlativo. `nCompanias` en multicompañía. Lo que ya está en un lote abierto no entra. Lo vencido sí vuelve a entrar. `audit` sin PII. |
| `apps/api/__tests__/services/flito-lotes.conciliacion.test.ts` | `estadoLote()` puro en todas las transiciones. Barrido: entregado o aprobado → aplicado; anulado → retirado; vencido → expirado; cierre; idempotencia (2 corridas). |
| `apps/api/__tests__/services/flito-lotes.routes.test.ts` | 401/403 sin función. 403 para un enlace de compañía (montaje cerrado). 400 de Zod. `/previsualizar` no escribe. `items/buscar` con placa → `logPiiAccess`. 404 con un uuid ajeno. |
| `apps/api/__tests__/services/flito-tramites.filtros-lote.test.ts` | `asignadoDesde`/`Hasta`, antigüedad, `lote=sin\|abierto\|uuid`, `listosLote`. Campos de fila `lote` y `asignadoDesde`. |
| `apps/api/__tests__/services/migracion-0339.test.ts` | Calco de rol y usuario, retiro, idempotencia, `admin` y `auditor`. Molde: `migracion-0336.test.ts`. |

### PR1 · modificar

| Archivo | Cambio |
|---|---|
| `flito-compuerta.test.ts` | Quitar `entregar`/`listar`/`evaluar`. Se conservan los tests de `decidir()` y se suman los de `tieneConceptoFlito`. |
| `flito-tramites.test.ts` | Quitar `entregar`. |
| `flito-sync.flit2-cron.test.ts` | El tick llama a `conciliarLotesSeguro` también cuando la fuente está apagada. |
| `flito-tablero.test.ts`, `flito-tablero.alcance-enlace.test.ts` | Sin el KPI. |
| `permisos-arbol-gestion.test.ts`, `permisos.reconduccion-cierre.test.ts`, `fixtures/permisos-rutas-reconducidas.ts`, `frontera-enlace.centinela.test.ts` | Montaje nuevo cerrado y retiro. |
| El test del catálogo de `flito-vistas-columnas` (en `__tests__/flito-vistas-columnas/`) | Tablas nuevas. |
| Tests con mocks de `marcarEntregado` | Solo se borra la línea del mock: `flito-factura-venta-flit2`, `flito-factura-venta`, `flito-soportes-zip`, `flito-sync.anulado-vehiculo-bug13585`, `flito-sync.bitacora-fallos-flit1`, `flito-sync.bitacora-flit1`, `flito-sync.flit1-solo-si-cambia`, `flito-sync.fuente`, `flito-sync.impuesto-vehiculo`, `flito-sync.motor-serie-bug12643`, `flito-sync.soportes-entregado-aprobado`, `flito-sync`, `flito-tramites-factura-venta`. |

### PR2

- Crear `apps/web/e2e/tests/flito-lotes-entrega.spec.ts`:
  - generar desde la selección (k de n);
  - copiar;
  - los 4 estados de las dos tablas;
  - el selector Columnas;
  - el filtro Lote;
  - la vista rápida.
- Modificar los specs listados en el bloque 2.
- Correr `typecheck -w apps/web`.

**Migración (P6):** aplicar `0338` y `0339` dos veces sobre la BD local ya migrada.

## 9. Notas operativas por agente

**`backend-agent` (PR1)**
- **Orden de los commits:**
  1. bloque 0;
  2. `flito-lotes` (elegibilidad, conciliación, servicio, rutas);
  3. bandeja;
  4. retiro (compuerta, port, tablero) + permisos + 0339;
  5. `contrato:generar`.
- **Contraprueba del retiro:** `grep -rn "marcarEntregado\|tramite\.entregar\|compuerta\.\(cola\|tramite\)\|accion\.tramites\.entregar\|/tramites/entregar" apps/api/src packages/shared-types/src` debe quedar sin referencias vivas. Las migraciones históricas no cuentan.
- **`FOR SHARE OF flito_tramites`** con `proyeccionCompuerta()`: comprobar que la proyección no tenga `DISTINCT` ni agregados. Si los tiene, bloquear antes con un `SELECT id … FOR SHARE` liviano sobre el universo.
- **`conciliarLotes` y la generación** comparten la clave `hashtext('flito_lotes_cambio_estado')` con `pg_advisory_xact_lock`. Es la forma de una clave, que no choca con los candados `[k1, k2]` de `candado-advisory.ts`.
- **Línea de `flito-sync.cron.ts`:** la llamada no debe hacer que el tick lance. Envolverla en `conciliarLotesSeguro`.
- **Catálogo de permisos.**
  - Primero hay que leer el precedente de retiro en código: HU #13588 / 0240, con `reparto-sueltos.ts` y `catalogo-operaciones.legado.ts`, y la absorción de la 0233.
  - `catalogoPlano()` es histórico (≤ 0231). Si se deriva de `PAGE_GROUPS`, quitar `flito_compuerta` puede romper su test de fidelidad. En ese caso hay que seguir el mecanismo de retirados que ya exista, no editar el test. **Si no existe, parar y avisar con HANDOFF bloqueado.**
- **Gates:**
  - `security-agent` aplica: rutas nuevas, permisos, PII en body, montaje cerrado.
  - `db-review-agent` aplica: 0338, 0339 y el esquema.

**`frontend-agent` (PR2)**
- El botón de la barra es la **única primaria**. Texto: «Generar lote para FLIT 2 (k de n)».
  - Con k = 0 queda deshabilitado, con un texto de ayuda visible: «Ninguna fila marcada cumple: SOAT e impuestos resueltos, en Asignado y de FLIT 2».
  - «Con todo el filtro actual» es una acción secundaria que abre `ModalGenerarLote`, el cual llama a `/previsualizar`.
- **Al generar:** navegar a `/flito/tramites/lotes/:loteId`. El texto se muestra en un `<pre>` con el botón «Copiar».
- **Copy de la pantalla de lote, que debe decirse:**
  - FLIT 2 aplica el lote;
  - los ítems con firmas pendientes se quedan pendientes;
  - el lote vence a los 7 días.
- **Estado persistente:** usar un aviso de página, no un toast.
- **Rutas web:** sin PII en ninguna ruta ni query. Los filtros de la bandeja siguen su mecanismo actual. `loteId` es un uuid opaco.
- **Guardas:** `hasFuncion` para el botón (`tramites.lotes.generar`) y para la ruta (`tramites.lotes.ver`).

## 10. Riesgos abiertos y qué falta decidir

| # | Riesgo / pregunta | Propuesta | Quién decide |
|---|---|---|---|
| R1 | Con FLIT 2 en `preparado`, `borrador` o `preasignacion`, el estado FLITO **no** retrocede (`ESTADOS_SIN_ESTADO_FLITO`): `estado` sigue `asignado` con `flit_estado` = Preparado. La decisión 2 dice «estado FLITO asignado». FLIT 2 rechazaría esos ítems. | Exigir **también** `flit_estado` = Asignado (ya está en `ES_ASIGNADO_FLIT2`). | Humano (confirmar) |
| R2 | Un lote con ítems que FLIT 2 nunca aplicará (firma pendiente) bloquea esos trámites 7 días: no pueden entrar a otro lote. | Fuera de alcance según las decisiones. Proponer después una acción «Anular lote» o «Liberar ítem» (`resultado='retirado'`). | Humano |
| R3 | Semántica de cierre: todo retirado antes de vencer → `expirado`; vencido con algunos aplicados → `expirado`, con conteos k de n. | Como en §4. | Humano (confirmar copy) |
| R4 | Ventana de transición en DEV entre PR1 y PR2: Compuerta sin permiso, KPI vacío, botón «Entregar» con 404. | No promover a `staging` entre los dos PR. Declararlo en el cuerpo de PR1. | Hilo |
| R5 | Retiro de permisos: hay excepciones de usuario sobre `accion.tramites.entregar` en PDN. | El calco 4a/4b las traslada. Antes de promover, ejecutar en seco `SELECT … FROM permisos_usuario_funcion WHERE funcion_codigo='accion.tramites.entregar'` en cada ambiente. | Hilo / devops |
| R6 | La paridad SQL/TS es deuda viva. | Test de paridad obligatorio y comentario cruzado en `decidir()`. | — |
| R7 | El auditor ve los lotes (lectura). | `ver_lotes_entrega` lleva `lectura: true`. | Humano (confirmar) |
| R8 | Los usuarios con enlace de compañía no ven ni generan lotes (montaje cerrado). | Por diseño: un lote mezcla compañías. | Humano (confirmar) |
| R9 | `ids` sin `.max()`: el límite real es `express.json` de 5 MB (~120 k uuids). | Aceptable, porque para lotes grandes existe el modo filtro. | — |
| R10 | `conciliado_en` es la hora en que FLITO detectó el cambio, no la de FLIT 2. | Rotular la columna «Detectado» en la UI. | — |
| R11 | Canal de vuelta con los motivos de FLIT 2 (`firma_pendiente`, `soat_no_vigente`). | Fuera de alcance (plan, riesgo 4). | Humano / FLIT 2 |
