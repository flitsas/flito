---
description: Las skills FLITO se cargan y ejecutan; no se imitan con comentarios ADO ni wit_* sueltos. QA y orquestación no son opcionales.
alwaysApply: true
---

# Skills reales — prohibida la imitación

Esta regla **prevalece** sobre atajos del hilo que «parecen» cumplir el proceso sin cargar la skill.

## Principio

Las skills (`flit-gestion-hu`, `flit-code-review`, `flit-integration-ado`, `flit-evidencias-dev`, `flit-modo-desarrollo-auto`, …) existen para **ejecutarse**. Un comentario HTML en Azure DevOps del tipo «usando @flit-…», un `wit_*` suelto, o un checklist inventado en el chat **no** sustituyen la skill.

**Aplican igual a HU y a Bug.** `flit-gestion-hu` gobierna el ciclo `Active → Resolved` de **ambos**
tipos (regla «Paridad HU ↔ Bug» de `AGENTS.md`). Decir «ninguna skill mueve el State de un Bug» y
dejarlo en `Active` con su corrección **ya en `staging`** es **Bug huérfano**: fallo de proceso, no prudencia.
(Mergeado solo a `develop` y en `Active` es el estado correcto: `Resolved` = en QA = `staging`.)
Lo que se le pregunta al humano es la autorización para escribir en ADO, no si existe el proceso.

## Qué cuenta

| Tipo | Prueba mínima |
|------|----------------|
| Skill | Herramienta `Skill` con el nombre exacto, **o** `Read` de `.flitai/skills/<nombre>/SKILL.md` en el mismo turno **y** seguir sus pasos/plantillas/veredicto |
| Agent | `Agent`/`Task` con `subagent_type` exacto **y** `HANDOFF` del subagente |

## Vigencia de la carga

Una carga de Skill (herramienta o `Read`) tiene vigencia de **una operación**: una activación o
cierre de HU, un code-review, un Modo A, un Modo B. En cadena apilada, **cada eslabón recarga la
skill en su turno**. Una carga de la HU anterior o de hace horas en la misma sesión **no cuenta** —
es la imitación más frecuente (veredicto o plantilla «de memoria»). El ledger de
`flit-modo-desarrollo-auto` exige la hora de carga de cada Skill precisamente para auditar esto.

## Qué no cuenta (hard-stop)

- Branded Discussion + PATCH ADO «como si» fuera `flit-gestion-hu` / `flit-integration-ado`
- «Gates cerrados» / «ya revisado» sin veredicto canónico de `flit-code-review` sobre **este** diff/HEAD
- Abrir el PR y revisar después
- Vigilar los checks del PR a mano (`pull_request_read` suelto), relanzar jobs «por si acaso» o mergear sin invocar `pr-monitor-agent` — y peor: cerrar el turno con «avísame cuando el CI pase», o devolver `LISTO-PARA-MERGE` porque el prompt no traía QA/SHA/«sí»
- Comentario «listo para QA» **sin** haber lanzado `max` B **antes del PR**
- Lanzar `max` B **después** de `create_pull_request`, en paralelo al `pr-monitor-agent`
- Reusar salida de Vitest/Playwright del `danny` / hilo como certificación QA
- Feature «modo auto» improvisado sin cargar `flit-modo-desarrollo-auto` (salvo pedido explícito de no usarla)
- Cerrar el ciclo de un **Bug** sin `flit-gestion-hu` (dejarlo en `Active`, o moverlo con `wit_*` suelto)
- Tratar el Bug como work item de segunda: sin comentario de inicio/cierre, sin `Custom.Commits`, sin gate `max`

## Orquestación

Pedido multi-fase / Feature completo → cargar `flit-modo-desarrollo-auto` y/o invocar `michael`. El plan debe nombrar **Skill/Agent reales** por fase; prohibido proponer que el hilo «haga de paso» roles de la matriz `AGENTS.md`.

## QA (participación mínima)

Tras **cada** HU **o Bug** implementada y **antes del PR** (AC Gherkin, UI, BACKEND-only, o repro corregido) → `max` modo B como gate de desarrollo (A si faltan TCs). FAIL del gate → corregir **sin abrir el PR**; **sin** Bug/modo C. Modo C solo con pedido explícito del QA humano. Ideal: modo A en paralelo cuando la HU está `Active` con AC listos. Sin `HANDOFF` del agente (o `SIN-ENTORNO` explícito) → **no** abrir el PR. Tras el PR **no** se relanza QA B: eso es el `pr-monitor-agent`.

Tras DeployDEV + M1 (y **siempre** antes de `flit-release`): skill `flit-evidencias-dev` — sesión conjunta en DEV, capturas en el Feature. Vitest / gate B / M1 **no** cuentan. Sin `COMPLETO` → **no** promover a QA. Al llegar a `staging`: Paso 3 con tag `QA` + mención a Daniel Amado.
