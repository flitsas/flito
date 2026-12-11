# Ambientes y despliegue FLITO

Para `tarhos` (post-deploy, triage, rollback). Fuente de verdad: `.github/workflows/cd.yml`; si cambia allí, cambia aquí.

## Mapa

| Rama | Ambiente | Front | API | Plataforma |
|---|---|---|---|---|
| `develop` | dev | dev.operaciones.flitsas.online | api.dev.operaciones.flitsas.online | k3s de la 177 (ns `flito-dev`), Argo CD |
| `staging` | qa | qa.operaciones.flitsas.online | api.qa.operaciones.flitsas.online | k3s de la 177 (ns `flito-qa`), Argo CD |
| `release` | pdn | operaciones.flitsas.com | api.operaciones.flitsas.com | k3s de la 145, Argo CD (Application en `clusters/vps-145` de `flit-gitops`) |

## Cómo se despliega

- Los tres ambientes van por **GitOps**: el job `deploy-gitops` de `cd.yml` escribe los digests de imagen en `flit-gitops` (`services/flito-<env>/kustomization.yaml`) y Argo CD los aplica (sondea cada ~3 min). En PDN la imagen lleva tag `sha-<commit>` inmutable.
- La configuración por ambiente vive en `flit-gitops` (`configmaps.yaml` + `sealed-secrets.yaml`) en dev/qa; en PDN, en el `.env` del VPS. Cambiarla es un commit, no un SSH.
- Migraciones: las corre el initContainer `db-apply` en cada rollout; si falla, el rollout queda sin Ready (se ve en los logs del initContainer, no en el health).
- **No hay deploy por SSH ni `docker compose` en ningún ambiente remoto.** Levantar `docker-compose.prod.yml` arrancaría el stack viejo con crons duplicados (SIIGO, RNDC, sync) contra la misma base.
- El CD solo hace health básico (`/` y `/api/health`). La verificación profunda es la M1.
- No hay rollback automático: rollback = **revertir el commit de despliegue en `flit-gitops`** (los tres ambientes). En PDN hay `pg_dump` previo a la promoción.

## M1 — verificación post-deploy

Tras `flit-integration-ado` Modo B con `Deploy*=true`, **una** M1 al tip de la ráfaga (nunca una por PR intermedio, nunca cero). Un `curl` del hilo no es M1. El prompt trae el SHA esperado; si falta, se pide.

1. `curl -fsS https://<dominio>/api/health` (y front, 200). Sin 200 → `ROJO` o `SIN-ACCESO`.
2. Correlación de SHA (basta una): (a) DEV/QA: `kustomization.yaml` en `flit-gitops` / commit de `flit-ci` con el SHA corto, o estado Synced/Healthy de la app `flito-<env>` en Argo CD; (b) PDN: tag `sha-*` vs SHA esperado; (c) sin acceso: MCP `github` `actions_list`/`actions_get` sobre `cd.yml` y comparar `head_sha`.
3. Smoke profundo (`smoke:prod`, `synthetic:check`) solo con autorización humana explícita; en `staging`/PDN no se corren pruebas funcionales sin autorización.
4. Sin acceso: `SIN-ACCESO` en ≤3 comandos; no inventar VERDE.

Veredictos: **VERDE** (health 200 + correlación de SHA) · **VERDE-PARCIAL** (health 200 con CD en curso, `DESFASE` por otro SHA, o `SIN-CORRELACION-SHA`) · **ROJO** (health no 200 o CD del tip en `failure`) · **SIN-ACCESO**.

`/api/health` devuelve `{ status, db, timestamp }`: **no lleva SHA**. No usar `Last-Modified`/`ETag` del SPA como prueba de SHA. **Nunca** decir «ambiente caído/roto» con health 200: un SHA distinto se llama `DESFASE`.

## Reglas operativas

- Read-mostly: ninguna acción que mute estado (restart, rollback real, escritura a BD) sin «sí» textual del humano, anunciando comando y efecto.
- Nunca imprimir secretos ni valores de `.env`/`docker compose config`: se verifica existencia, no contenido.
- Rollback: ensayo antes (`npm run rollback:dist:dry-run` o leer el diff del revert), luego revert en `flit-gitops` con autorización, luego M1 completo. No declarar «rollback exitoso» sin ese M1.
- Triage de caída: DNS/edge → front → `/api/health` → pods/contenedores (estado, restarts) → logs → BD/Redis → causa probable con evidencia. Causa de código/datos → `danny`/`jiwoon`; certificado/DNS/infra → humano.
- Crons reales: `privacy/retention.cron.ts`, `rum/purge.cron.ts`, `ai/anthropic-health.cron.ts`, `laft/review.cron.ts` (revisar última corrida exitosa en logs).
- Toda shell en background se cierra antes del HANDOFF (P10).
- Tras M1 en DEV el hilo encadena `flit-evidencias-dev`; `tarhos` no sube capturas ni escribe `Custom.Evidences`.

## HANDOFF

`Modo (M1|M2|M3|M4) · Ambiente · Veredicto · Tip/SHA + evidencia (CD run id / tag / commit gitops) · Relato · Siguiente`.
