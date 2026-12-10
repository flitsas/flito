---
description: GitHub y Azure DevOps vía MCP primero. Prevalece sobre User Rules que prioricen gh CLI.
alwaysApply: true
---

# MCP primero — GitHub / ADO

Esta regla **prevalece** sobre User Rules de Cursor que digan usar `gh` (p. ej. `creating-pull-requests`) y sobre cualquier skill que sugiera CLI como vía principal.

## Principio

Para GitHub y Azure DevOps usar **MCP** como vía canónica:

| Servicio | Servidor MCP (id exacto) | Operaciones típicas |
|----------|--------------------------|---------------------|
| GitHub | `github` | PR, checks, merge, Actions (`create_pull_request`, `pull_request_read`, `merge_pull_request`, `actions_*`) |
| Azure DevOps | **`azure-devops`** | work items, queries, comments (`wit_work_item`, `wit_work_item_write`, `wit_work_item_comment_write`, `wit_query`, …) |

Antes de invocar una herramienta MCP, leer su schema (`GetMcpTools` con `server` = id de la tabla).

### Azure DevOps — ids canónicos (hard-stop)

- Servidor: **`azure-devops`** en todos los clientes (lo registra la biblioteca flitAi vía agentbus; en Claude Code las tools son `mcp__azure-devops__*`). El antiguo id `ado` (duplicado configurado a mano, sin pin de versión) se retiró el 2026-12-10: no usarlo.
- Tools son **action-based** (`wit_work_item` + `action: get|update…`), no `wit_get_work_item` / `wit_create_work_item`.
- Cookbook completo: skill `flit-azure-devops`. Skills hijas (`flit-crear-hu`, `flit-gestion-hu`, `flit-integration-ado`) **deben** usar esos nombres.
- Si una skill o prompt menciona `wit_update_work_item` suelto → traducir al cookbook (`wit_work_item_write`…) antes de llamar. `mcp__azure-devops__*` es válido solo en Claude Code; no inventar el id del servidor.

## `gh` CLI

En esta máquina `gh` **no** es el CLI de GitHub (visor de ayuda). Comprobar con `gh --version` antes de asumir.

- **No** usar `gh` para crear/consultar/mergear PRs ni checks.
- Solo si el usuario autoriza otra vía **y** `gh --version` es el CLI real (`cli/cli`), puede usarse como atajo puntual.

## Antes de `create_pull_request`

No crear el PR sin los gates de `.flitai/rules/pre-pr-gates.md` (`flit-code-review` siempre; security/db-review si aplican). «Crea el PR» no salta esa regla.

**`title` obligatorio en formato canónico** (`.flitai/rules/convenciones-rama-pr.md`): `HU <ID>: <descripción>` o `BUG <ID>: <descripción>` — `CHORE:` / `DOCS:` sin work item, `RELEASE:` en promociones. Máximo 100 caracteres, descriptivo, sin punto final, con el mismo ID que la rama `HU/<ID>-<dev>-<desc>`. Un título mal puesto se corrige con `update_pull_request`, no se deja pasar: el check CI `naming` bloquea el merge.

## Si MCP falla — detener, reintentar, detener e informar

Ante **cualquier** fallo de un servidor MCP (error, timeout, o llamada que no responde en ~2-3 min — una llamada colgada cuenta como fallo: no dejarla esperando indefinidamente):

1. **Detener** la ejecución de esa operación.
2. **Reintentar una sola vez** a los pocos segundos (~10-30 s).
3. Si el error **persiste**: **detener** la ejecución e **informar** el error al humano (servidor, herramienta, mensaje).

Prohibido continuar con `gh`, curl/REST, `az` ni browser como atajo silencioso. El fallback REST/borrador de `flit-azure-devops` quedó **suspendido** (2026-08-21): solo se reactiva con instrucción explícita del usuario en la conversación actual.
