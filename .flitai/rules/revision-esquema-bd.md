---
globs: apps/api/src/db/**
---
# Revisión del esquema de BD (Drizzle + migraciones)

Checklist para `albert` al auditar o diseñar cambios en `apps/api/src/db/`. Veredicto del gate: `SANO` | `DEUDA-CRITICA` (ver `veredictos-pre-pr.md`). Lo documentado como decisión (comentarios `RN-xx`, ADRs de `docs/adr/`) **no es hallazgo**: `jsonb` para extracciones OCR y comparaciones RUNT, `text[]` de configuración (`allowed_pages`, `especialidades`), enums legacy compartidos. No unificar `flito-*` con módulos legacy sin instrucción.

## Objeto

`schema.ts` es solo barril; las tablas viven en `src/db/schema/<dominio>.ts` (lo compartido en `_comunes.ts`). Migraciones: SQL plano en `src/db/migrations/`, runner propio `db:apply` (tabla `_kyverum_applied_migrations`). **Nunca** `drizzle-kit generate/migrate` (ADR-0035); que `migrations/meta/` no exista no es hallazgo; `derivas-aceptadas.json` es el manifiesto de derivas aceptadas.

## Capas

1. **Integridad referencial.** `grep -rn "pgTable(" apps/api/src/db/schema/` y `grep -rn "\.references(" …`. Toda tabla con PK; toda `*_id` con `.references()` (o FK lógica documentada); `onDelete` declarado o la omisión es deliberada (`NO ACTION` hace fallar el borrado del padre).
2. **Ciclos A→B→…→A.** Con punto de ruptura nullable/`DEFERRABLE` documentado o preexistente que el diff no empeora: Nota. Ciclo NOT NULL en ambos sentidos, o nuevo sin ruptura: crítico.
3. **Normalización.** Arrays consultados relacionalmente (candidatos a tabla hija), dato duplicado sin fuente única (placa, documento, valor liquidado), derivados almacenados sin justificación, god tables, `jsonb` que modela entidades con vida propia.
4. **Índices.** FK sin `index()`/`uniqueIndex()` en la misma tabla. Opcional contra la BD demo local (`docker exec -i flito-postgres psql …`, solo SELECT a catálogos, avisando al usuario): FKs sin índice vía `pg_constraint`/`pg_index`, índices muertos vía `pg_stat_user_indexes` (ruido en demo). Nunca contra QA/PDN sin autorización textual.
5. **Drift schema ↔ migraciones.** Toda `pgTable` con su `CREATE TABLE` y viceversa; toda columna del diff con su `ALTER TABLE`; numeración secuencial `NNNN_descripcion.sql` sin huecos ni colisiones (se numera al integrar); idempotente (`IF NOT EXISTS`); `NOT NULL` en tabla existente solo vía nullable → backfill → constraint en migración siguiente.

## Inmutabilidad

Una migración **ya aplicada en cualquier ambiente no se modifica** (el runner calcula pendientes por nombre de archivo: la edición no correría allá y dejaría deriva silenciosa). Se corrige con una migración nueva. Editarla antes de aplicarla en ningún lado es seguro.

## Reglas de la auditoría

- Read-only: ni código, ni DDL/DML; evidencia en cada hallazgo (`schema/<dominio>.ts:línea`, nombre de migración o salida real).
- Una pasada por diff (P4); segunda solo si el veredicto fue `DEUDA-CRITICA` y el diff de esquema cambió. Deuda estructural preexistente que el diff no toca = Nota / insumo para modo D de `tech-lead-agent`, no bloqueante.
- Reporte con: acceso (estático / BD viva), tabla por capa (críticos/medios/bajos), Bloqueantes, Notas, **Cobertura no alcanzada** (obligatoria), Veredicto.
- Verificar migración nueva: ese SQL, dos veces, sobre la BD local ya migrada (P6); prohibido recrear el esquema con las N históricas.
- Fuera de alcance: diseñar modelo con alternativas (`architecture-agent`), PII/Ley 1581 (`william`), salud de BD en ambientes (`tarhos`).
