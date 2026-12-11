---
description: Antes de crear un PR, evaluar y ejecutar gates pre-PR. «Crea el PR» no salta la matriz. Skills reales — no imitación.
alwaysApply: true
---

# Pre-PR gates — obligatorios aunque pidan «crea el PR»

Esta regla **prevalece** sobre User Rules de Cursor (p. ej. `creating-pull-requests`) y sobre cualquier atajo que vaya directo a `create_pull_request` / `gh pr create`.

## Interpretación del pedido humano

«Sube / crea / abre el PR» = **autorización a abrir el PR al final del checklist**, no permiso para saltarse verificación.

Orden fijo:

1. Evaluar qué gates pre-PR aplican al diff (`git diff origin/develop...HEAD` o working tree).
2. Ejecutarlos (**Skill** `flit-code-review` real + **`max` modo B** + subagentes de security/db si aplican) — ver también `.flitai/rules/skill-no-imitation.md` y P9.
3. Solo si el veredicto lo permite (`OK` / `PASS` / `SANO`) → commit/push (si faltan) → MCP `github` `create_pull_request`.
4. Luego **Skill** `flit-integration-ado` Modo A (si hay HU **o Bug** en ADO) — Discussion sola no basta.
5. **Agent** `pr-monitor-agent` sobre el PR recién abierto (**siempre**, también en `CHORE/`/`DOCS/`): vigila los checks, hace triage del log rojo, detecta conflictos y **mergea a `develop`** cuando el CI está verde y no hay conflictos. Lanzarlo en background y seguir trabajando. Éxito = `MERGED`.
6. Tras `MERGED`: **Skill** `flit-integration-ado` Modo B (`DeployDEV`). El WI **sigue `Active`** (está en DEV; el QA humano prueba en `staging`). El `Resolved` + aviso al QA es el Paso 3 de `flit-gestion-hu` **tras la promoción a `staging`** (`flit-release`), seguido de la cascada Feature → Épica (Paso 4). **Prohibido** lanzar `max` B aquí: ese gate ya es pre-PR (paso 2).
7. En el mismo turno del paso 5: **arrancar la siguiente HU** de la cadena (no esperar el `MERGED`). Si el monitor devuelve `CI-ROJO` de código → «Pausa por CI rojo» de `flit-modo-desarrollo-auto`.

**HU y Bug se tratan igual** en todo lo anterior (regla «Paridad HU ↔ Bug» de `AGENTS.md`): mismos
gates, mismo Modo A/B, mismo cierre a `Resolved` vía `flit-gestion-hu`. Un PR de Bug no es una vía
rápida sin proceso.

## Checklist mínimo (siempre)

| ¿Aplica? | Ejecutor | Criterio |
|----------|----------|----------|
| **Siempre** | trazabilidad y convenciones (`.flitai/rules/convenciones-rama-pr.md`) | HU/Bug de ADO identificado (sin work item no hay PR de producto); rama `HU/<ID>-<dev>-<desc>` y título `HU <ID>: <descripción>`. Verificar con `node scripts/check-naming.mjs --branch "$(git branch --show-current)" --title "<título>"` **antes** de `create_pull_request` |
| **Siempre** | skill `flit-code-review` (herramienta `Skill` / leer y seguir `.flitai/skills/flit-code-review/SKILL.md` hasta el veredicto canónico) | **Antes** de **cada** PR — nunca después; también en cadena apilada; `william` **no** lo sustituye |
| **Siempre** (HU/Bug de producto) | `max` modo B (re-run P1; mutantes condicionales: 0 por defecto, ≤3 solo con lógica condicional) | **Antes** del PR. FAIL = retrabajo, no se abre el PR. Tras el PR **no** se vuelve a invocar. `CHORE/`/`DOCS/` sin producto: N/A declarado |
| Si el diff toca auth, PII, multer, rutas nuevas, `package*.json`, laft/, privacy | `william` | Matriz `AGENTS.md` (complementa el code-review). Copy/CSS/tests-only **sin** esas superficies → **no aplica** (P5), no invocarlo |
| Si el diff toca `apps/api/src/db/schema.ts`, `apps/api/src/db/schema/*.ts` o `src/db/migrations/` | `albert` | Matriz `AGENTS.md`. Segunda pasada solo si el veredicto anterior no era `SANO` y el SQL cambió (P4) |

Si un gate no aplica, **declararlo explícitamente** en el hilo y en el cuerpo del PR («superficie sensible: no aplica», «db-review: no aplica»). Nunca omitirlo en silencio.

**Enforcement parcial en CI:** el check `pr-gates` (`scripts/check-pr-gates.mjs`, solo PRs HU/BUG) exige que el cuerpo del PR declare los cuatro veredictos en verde o N/A con motivo (`code-review: OK`, `qa B: PASS|SIN-ENTORNO` (emite `max`), `security: PASS|N/A` (emite `william`), `db: SANO|N/A` (emite `albert`)). Un `*-CON-OBSERVACIONES` solo pasa con `waiver: <cita del humano>` en el cuerpo. El check no prueba que el gate corrió — prueba que el hilo lo declaró; declarar sin haberlo ejecutado es imitación (`.flitai/rules/skill-no-imitation.md`). Verificación local: `PR_TITLE="<título>" PR_BODY="<cuerpo>" node scripts/check-pr-gates.mjs`.

**No cuenta como `flit-code-review`:** tabla improvisada «mi revisión»; reutilizar el veredicto de otra HU; abrir el PR y «revisar después»; decir «gates cerrados» sin bloque `Veredicto:` canónico de la skill.

## Hard-stop

- **Sin HU o Bug en ADO** → no hay rama ni PR de producto: primero `flit-intake` / `flit-crear-hu`. Rama o título fuera del formato de `convenciones-rama-pr.mdc` → corregir (`git branch -m`, `update_pull_request`) antes de seguir; el check CI `naming` lo bloquea igual.
- Veredicto `flit-code-review` distinto de **OK**, `max` B distinto de **PASS** (salvo `SIN-ENTORNO` declarado), `william` distinto de **PASS**, o `albert` distinto de **SANO** (incluye `*-CON-OBSERVACIONES` sin waiver humano explícito en esta sesión, `BLOQUEADO`, `FAIL`, `DEUDA-CRITICA`) → **no** llamar `create_pull_request`. Corregir **en el mismo hilo** y re-ejecutar el gate hasta el veredicto limpio. Heurística en `AGENTS.md` («Éxito de una revisión final = limpio»): si merece escribirse, se corrige; si no, es Nota y el veredicto sigue limpio. No queda observación abierta ni Bug de desarrollo.
- Prohibido inventar «ya revisado» / «gates cerrados» sin haber ejecutado la skill o invocado el subagente **en este hilo sobre este diff/HEAD** (o citar HANDOFF/veredicto reciente del mismo SHA).
- **Veredicto vencido:** si la rama recibió commits tras el veredicto (fixes post-review, retrabajo de QA), el gate quedó vencido — re-ejecutar `flit-code-review` sobre el nuevo HEAD **antes de abrir el PR** (o antes del push si el PR ya existía). El `pr-monitor-agent` no retiene un PR verde esperando el SHA.
- Prohibido imitar `flit-integration-ado` con solo Discussion.

## Tras gates en verde

«En verde» aquí significa veredicto limpio: `OK` / `PASS` / `SANO`. `*-CON-OBSERVACIONES` no es verde.

Crear el PR solo con MCP `github` (`create_pull_request`). **Inmediatamente después** (si hay HU o Bug): skill `flit-integration-ado` **Modo A** (`Custom.Commits`, no solo Discussion). Ver regla `mcp-github-primero.mdc`. Cuando el trabajo se mergee, cerrar el work item a `Resolved` con `flit-gestion-hu` — **también si es un Bug**.

**El PR abierto no se deja solo:** invocar `Agent pr-monitor-agent` con el **número del PR**. Eso basta: él mergea a `develop` al verde. Contexto útil (cadena apilada, «no mergees») se pasa si aplica; **prohibido** retener el merge porque el prompt no trae SHA, QA o un «sí». Prohibido sustituirlo por un `pull_request_read` suelto del hilo, y prohibido cerrar el turno con «avísame cuando el CI pase». Si cierra `CI-EN-CURSO`, relanzarlo **ya**. Tras su `MERGED`, la cola del hilo es obligatoria: `flit-integration-ado` **Modo B** → `tarhos` **M1** al tip.
