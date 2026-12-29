# ADR-0068 — Prenda FLIT 2: contrato v3.6, columnas en flito_tramites y presentación en las tres vistas de cola

- **Estado:** Propuesto
- **Fecha:** 2026-12-23
- **Épica:** ADO #15142 — La prenda de FLIT 2 se ve en trámites, impuestos y SOAT
- **Módulos:** `flito-sync` (backend), `flito-tramites` (backend), `FlitoTramites` / `FlitoSoat` / `FlitoImpuestos` (frontend)
- **Supersedes:** ninguno. **Relacionados:** ADR-0045 (vistas de columnas), ADR-0054 (jerarquía de gestora)
- **Alcance:** diseño. No es código de producción.

---

## Contexto

FLIT 2 registra la decisión de prenda de un trámite (campo `tienePrenda` boolean y bloque
`OtClientProcedurePrenda` con `acreedorNombre` / `acreedorDocumento` en su dominio interno).
FLITO muestra tres vistas de cola de trámites (Gestión Trámites, SOAT, Impuestos) y necesita:

- Pill «$» verde con tooltip «Con prenda» en la fila.
- Filtro Todos / Sí / No en las tres vistas.
- Columna «Prenda Sí/No» en el Excel de las tres vistas.
- Sección de detalle (Referencia y «A favor de») en el modal de detalle de Trámites.

**Fuente exclusiva:** FLIT 2. Quedan fuera: Hacienda, OT, tarjeta, RUNT, FLIT 1.

**Bloqueante central:** el contrato externo `GET /api/v1/external/tramites/sync` está en v3.5 y no
expone prenda. La cadena de valor completa depende de que FLIT 2 implemente la v3.6.

---

## Decisión

### 1. Contrato externo v3.6 (trabajo en FLIT repo)

Cambio **aditivo** al §4 del contrato. Dos campos nuevos, siempre presentes:

```json
"tienePrenda": false,
"prenda": null
```

| Caso | `tienePrenda` | `prenda` |
|---|---|---|
| Sin prenda | `false` | `null` |
| Con prenda, sin detalle | `true` | `null` |
| Con prenda, con detalle | `true` | `{ "referencia": "NIT 900123456-7"\|null, "acreedor": "BANCO EJEMPLO SA"\|null }` |
| Tombstone | `false` | `null` |

**Mapping FLIT 2 → contrato:**
- `OtClientProcedurePrenda.acreedorNombre` → `prenda.acreedor` (campo «A favor de» en UI)
- `OtClientProcedurePrenda.acreedorDocumento` → `prenda.referencia` (campo «Referencia» en UI)

Mueve `syncVersion` cualquier cambio en `tienePrenda`, `prenda.referencia` o `prenda.acreedor`.

### 2. Columnas en `flito_tramites` (Opción A — columnas planas)

```sql
-- NNNN_flito_tramites_prenda.sql (número al integrar)
ALTER TABLE flito_tramites
  ADD COLUMN IF NOT EXISTS tiene_prenda boolean,
  ADD COLUMN IF NOT EXISTS prenda_referencia varchar(200),
  ADD COLUMN IF NOT EXISTS prenda_acreedor varchar(200);

CREATE INDEX IF NOT EXISTS idx_flito_tramites_prenda
  ON flito_tramites(compania_id, tiene_prenda)
  WHERE tiene_prenda IS NOT NULL;
```

**Semántica de `tiene_prenda`:**
- `NULL` → FLIT 1, o dato previo a v3.6 (no se conoce).
- `false` → FLIT 2 confirmó que no hay prenda.
- `true` → FLIT 2 confirmó que hay prenda.

Los trámites FLIT 1 (`fuente = 'flit'`) **nunca** reciben escritura en estas columnas.

### 3. Tres estados del sync

| Estado | JSON v3.6 | `tiene_prenda` | `prenda_referencia/acreedor` |
|---|---|---|---|
| FLIT 1 (fuente `flit`) | campo ausente del feed FLIT 1 | `NULL` | `NULL` |
| FLIT 2 sin prenda | `tienePrenda: false` | `false` | `NULL` |
| FLIT 2 con prenda | `tienePrenda: true` | `true` | texto o `NULL` |

La regla de upsert por `syncVersion` del sync ya garantiza que las actualizaciones de prenda
(cuando FLIT 2 emite una nueva versión) se aplican sin lógica adicional.

**Retrocompatibilidad pre-v3.6:** si el adaptador recibe un ítem FLIT 2 sin `tienePrenda` (FLIT 2
aún no implementó v3.6), tratar como `tienePrenda = false`. Una vez que v3.6 está en producción,
la próxima syncVersion con el campo pisa el valor correcto.

### 4. Índice y filtro

El filtro del `POST /buscar`:

```
prenda: 'si'  → WHERE tiene_prenda = true
prenda: 'no'  → WHERE (tiene_prenda = false OR tiene_prenda IS NULL)
prenda: omitido → sin cláusula adicional
```

> **Pendiente de producto (Riesgo 1):** confirmar si el filtro «No» debe incluir los trámites
> FLIT 1 (`tiene_prenda IS NULL`) o solo los FLIT 2 con confirmación `false`.

El índice parcial `WHERE tiene_prenda IS NOT NULL` cubre el caso `'si'` (selectivo).

### 5. Presentación UI

| Elemento | Comportamiento |
|---|---|
| Pill en fila | `$` verde con tooltip «Con prenda» cuando `tienePrenda === true`. Sin pill cuando `false` o `null`. |
| Filtro | Selector Todos / Sí / No en las tres vistas (Trámites, SOAT, Impuestos). |
| Modal de detalle (Trámites) | Sección «Prenda» visible cuando `tienePrenda === true`. Muestra Referencia y «A favor de»; valor `—` si el campo es `null`. |
| Excel | Columna «Prenda»: `Sí` si `tienePrenda === true`, `No` en cualquier otro caso (incluye FLIT 1). |

---

## Archivos a crear/modificar

### FLIT repo (bloqueante)

| Archivo | Acción |
|---|---|
| `docs/integraciones/external-api-tramites-sync.md` | Actualizar a v3.6 |

### Backend FLITO — danny

| Archivo | Acción |
|---|---|
| `apps/api/src/db/schema/tramites.ts` | +3 columnas a `flitoTramites` |
| `apps/api/src/db/migrations/NNNN_flito_tramites_prenda.sql` | Crear (número al integrar) |
| `apps/api/src/modules/flito-sync/flit2-sync.port.ts` | +`tienePrenda`, +`prenda` a `ItemFlit2` |
| `apps/api/src/modules/flito-sync/flit2-sync-http.adapter.ts` | Parsear nuevos campos del JSON |
| `apps/api/src/modules/flito-sync/flit2-lectura.service.ts` | Escribir 3 columnas en el UPSERT |
| `apps/api/src/modules/flito-tramites/flito-tramites.service.ts` | Proyectar + filtro prenda |
| `apps/api/src/modules/flito-tramites/flito-tramites.routes.ts` | Schema Zod: `prenda` enum |
| `apps/api/__tests__/flito-sync/flit2-prenda.test.ts` | Crear (P1) |
| `apps/api/__tests__/flito-tramites/filtro-prenda.test.ts` | Crear (P1) |

### Shared-types — danny

| Archivo | Acción |
|---|---|
| `packages/shared-types/src/` | +`tienePrenda?: boolean \| null`, +`prenda?: { referencia: string \| null; acreedor: string \| null } \| null` al tipo de fila |

Grep obligatorio tras el cambio: `grep -r "TramiteFila" apps/web/src`.

### Frontend FLITO — jiwoon

| Archivo | Acción | Módulo |
|---|---|---|
| `apps/web/src/components/flito/tramites/tiposTramites.ts` | +`tienePrenda`, +`prenda` a `TramiteFila` | Trámites |
| `apps/web/src/components/flito/tramites/CeldasTramite.tsx` | Pill `$` verde + tooltip | Trámites |
| `apps/web/src/components/flito/tramites/FiltrosTramites.tsx` | Selector Todos/Sí/No | Trámites |
| `apps/web/src/components/flito/tramites/detalle/ModalDetalleTramite.tsx` | Sección Referencia / A favor de | Trámites |
| `apps/web/src/components/flito/soat/BarraFiltrosSoat.tsx` | Selector Todos/Sí/No | SOAT |
| `apps/web/src/components/flito/soat/TablaColaSoat.tsx` | Pill prenda | SOAT |
| `apps/web/src/components/flito/impuestos/ImpuestosFiltros.tsx` | Selector Todos/Sí/No | Impuestos |
| `apps/web/src/components/flito/impuestos/ImpuestosColumnas.tsx` | Pill prenda | Impuestos |
| `apps/web/src/components/flito/ExportarCola.tsx` | Columna «Prenda» en Excel (compartido) | Todos |
| `apps/web/e2e/tests/flito-prenda.spec.ts` | Crear (P1) | E2E |

> **Verificar antes de codear SOAT/Impuestos UI:** `components/flito/soat/tipos.ts` y
> `ImpuestoCola.tsx` pueden tener sus propios tipos de fila; confirmar que proyectan los nuevos
> campos antes de que jiwoon los consuma. danny los alinea primero.

---

## Riesgos abiertos

1. **Semántica del filtro «No»** — pendiente de producto.
2. **HU en FLIT 2 (Evolution)** — sin work item en ADO de FLIT 2, el contrato v3.6 no tiene plazo.
3. **Nombre `referencia`** — confirmar que `acreedorDocumento` de FLIT 2 es lo que el producto llama «Referencia» (podría ser un número de registro distinto).
4. **Tipos de SOAT/Impuestos** — ver nota en archivos frontend.
5. **FLIT 1 con prenda** — fuera de alcance (declarado). No se reabre sin nueva Épica.
