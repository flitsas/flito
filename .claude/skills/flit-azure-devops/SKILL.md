---
name: flit-azure-devops
description: Integración con Azure DevOps Boards para el proyecto FLIT - FLITO. Conexión: MCP (servidor `azure-devops`); ante fallo de MCP → detener, reintentar una vez a los pocos segundos y, si persiste, detener e informar el error (fallback REST/borrador SUSPENDIDOS desde 2026-08-21 salvo pedido explícito del humano). Subida de capturas/adjuntos: `az` CLI (token de la sesión `az login`) + REST `--data-binary` desde el archivo, con verificación sha256; el upload del MCP exige el base64 inline y solo sirve para archivos diminutos. Invocar antes de crear, actualizar o consultar work items en ADO desde cualquier skill (flit-crear-hu, flit-gestion-hu, flit-integration-ado, flit-evidencias-dev).
---

# Azure DevOps — MCP primero, REST después

Todas las skills que toquen Azure DevOps **deben** seguir este contrato. Entorno real: **Linux + bash**, monorepo Node/TypeScript. Hay **Azure CLI** (`az`, con la extensión `azure-devops` y sesión `az login` del humano): úsalo **solo** para subir adjuntos (ver «Adjuntos»), no como vía general de work items. No hay PowerShell.

**El servidor MCP es único y se llama `azure-devops` en todos los clientes** (lo registra la biblioteca flitAi vía agentbus: `mcp-exec` en Cursor/Antigravity, user-scope en Claude Code). Las herramientas (`wit_work_item`, `wit_work_item_write`, `wit_work_item_comment_write`, `search_workitem`, `core_list_projects`…) y sus argumentos son idénticos; solo cambia cómo se invocan:

| Runtime | Servidor | Cómo se llaman las herramientas |
|---|---|---|
| **Cursor** | `azure-devops` | `CallMcpTool` con `server: "azure-devops"` y `toolName: "<tool>"` (schema con `GetMcpTools`) |
| **Claude Code** | `azure-devops` | Herramienta directa `mcp__azure-devops__<tool>` (p. ej. `mcp__azure-devops__wit_work_item`); si está diferida, cargar el schema con `ToolSearch` (`select:mcp__azure-devops__wit_work_item,…`) |

**No** uses el antiguo servidor `ado` (duplicado configurado a mano, retirado 2026-12-10): llamar a un servidor que no existe en el runtime falla. La biblioteca expone además el dominio `search` (`search_workitem`), así que ninguna operación requiere el id viejo.
(Regla de Cursor: `.cursor/rules/mcp-github-primero.mdc`.)

## Contexto del proyecto

| Dato | Valor |
|------|-------|
| Proyecto ADO (`System.TeamProject`) | `FLIT - FLITO` |
| Area Path | `FLIT - FLITO` |
| Iteration Path | `FLIT - FLITO\<Sprint>` |
| Servidor MCP | **`azure-devops`** (todos los clientes; biblioteca flitAi vía agentbus) — ver arriba |
| Repo de código | GitHub `flitsas/flito` (`origin`) |

El nombre del proyecto lleva espacios: en URLs REST **codificarlo** (`encodeURIComponent` en Node, `--data-urlencode`/`jq -rR @uri` en bash).

## Identidad y credenciales

- **MCP `azure-devops`** es la vía de acceso — ya viene autenticado por su configuración de servidor: **no** requiere PAT ni archivos de credenciales en el repo.
- **Trazabilidad** (nombre/email en comentarios HTML y menciones `mailto:`): la identidad del **usuario autenticado en Azure DevOps** — la cuenta con la que opera el MCP `azure-devops` (la que figura como `CreatedBy` en cualquier escritura; búscala con `core_get_identity_ids` si necesitas su id). Si no está clara, pregúntala. **Nunca** uses un correo fijo por defecto.
- **REST fallback:** **SUSPENDIDO (2026-08-21)** como vía automática — ante fallo de MCP se reintenta una vez y, si persiste, se detiene e informa (ver «Estrategia de ejecución»). Solo se reactiva si el humano lo pide explícitamente en la sesión y provee un PAT (variable de entorno temporal, scope *Work Items Read & Write*). En este proyecto **no existe** archivo de credenciales local — no lo busques ni lo crees. **Nunca** imprimir ni commitear el PAT.

Variables de entorno para el fallback REST (las provee el usuario en la sesión):

| Variable | Uso |
|----------|-----|
| `AZURE_ORG_URL` | Base, ej. `https://dev.azure.com/<org>` |
| `AZURE_PROJECT_NAME` | `FLIT - FLITO` (exacto, con espacios) |
| `AZURE_PAT` | Personal Access Token (Work Items R/W) — solo en sesión, nunca en el repo |

## Estrategia de ejecución (obligatoria)

```
1. MCP (azure-devops)   ← SIEMPRE primero — verificar conexión antes de usar
2. Fallo de MCP         ← DETENER la ejecución; reintentar UNA vez a los pocos segundos (~10-30 s)
3. Fallo persistente    ← DETENER la ejecución e INFORMAR el error al humano (servidor, tool, mensaje)
```

**Política de fallo MCP (2026-08-21, decisión del usuario):** el fallback REST con PAT y el
borrador `.md` quedan **SUSPENDIDOS** como vía automática — no usar `az`, curl/REST ni borrador
salvo pedido explícito del humano en la sesión actual. Una llamada MCP que no responde en ~2-3 min
**cuenta como fallo**: no dejarla colgada; aplicar los pasos 2-3.

## Verificación de conexión MCP (paso obligatorio)

Antes de operar:

1. Descubrir schema: en Cursor, `GetMcpTools` con `server: "azure-devops"`; en Claude Code, `ToolSearch` con `select:mcp__azure-devops__core_list_projects,…` (si no está diferida, ya es invocable).
2. Llamada de bajo impacto: `core_list_projects` (Cursor: `CallMcpTool` → `server: "azure-devops"`; Claude Code: `mcp__azure-devops__core_list_projects`).

- **Devuelve la lista de proyectos** → MCP disponible; usar MCP en todos los pasos.
- **Error / timeout / llamada colgada (>2-3 min)** → detener, reintentar UNA vez a los pocos segundos; si persiste → detener e informar el error al humano. No pasar a REST ni a borrador salvo pedido explícito (política 2026-08-21).
- Si `GetMcpTools` lista el servidor como `needsAuth` → pedir al humano autenticar el MCP de Azure DevOps en su runtime; no inventar PAT.

### Cookbook MCP `azure-devops` (nombres reales)

Las tools son **action-based** (un tool + `action`), no un tool por verbo. Antes de cada llamada, confirma el schema con `GetMcpTools`.

| Operación | MCP `azure-devops` | Args típicos | Equivalente REST |
|-----------|-----------|--------------|------------------|
| Listar proyectos | `core_list_projects` | (opcional `projectNameFilter`) | `GET /_apis/projects` |
| Identidad | `core_get_identity_ids` | `searchFilter` | Identity API |
| Leer WI | `wit_work_item` | `action: "get"`, `id`, `project` | `GET .../workitems/{id}` |
| Leer lote | `wit_work_item` | `action: "get_batch"`, `ids` | `POST .../workitemsbatch` |
| Comentarios (leer) | `wit_work_item` | `action: "list_comments"`, `workItemId` | Comments API |
| WIQL / query | `wit_query` | `action: "wiql"`, `wiql`, `project` | `POST .../wiql` |
| Buscar WI (texto) | `search_workitem` | `searchText`, `project` | Search API |
| Crear WI | `wit_work_item_write` | `action: "create"`, `workItemType`, `fields[]` | `POST .../$Type` |
| Actualizar WI | `wit_work_item_write` | `action: "update"`, `id`, `updates[]` (`path`/`value`) | `PATCH .../workitems/{id}` |
| Batch update | `wit_work_item_write` | `action: "update_batch"`, `batchUpdates[]` | batch PATCH |
| Hijo bajo padre | `wit_work_item_write` | `action: "add_child"`, `parentId`, `items[]` | create + link |
| Comentario | `wit_work_item_comment_write` | `action: "add"`, `workItemId`, `text`, `format` | Comments API |
| Descargar adjunto | `wit_work_item_attachment` | `attachmentId` | GET attachment |
| Subir adjunto (capturas) | `wit_work_item_attachment_upload` | `fileName`, `content` (**base64**) | `POST …/wit/attachments` |
| Vincular adjunto al WI | `wit_work_item_attachment_link` | `workItemId`, `attachmentUrl` (la que devuelve el upload), `comment` opcional | PATCH relación `AttachedFile` |

**Adjuntos (verificado 2026-10-26):** el MCP `wit_work_item_attachment_upload` existe, pero recibe el
archivo como **base64 dentro del parámetro `content`**: el modelo tiene que copiar la cadena, y con
capturas reales (10–60 KB → 15–80 K caracteres) la copia se corrompe sin aviso (probado: 10.353 B
subidos como 8.352 B, sha distinto). **Vía canónica para capturas:** `az` CLI + REST, que envía el
archivo intacto desde disco:

```bash
TOKEN=$(az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --query accessToken -o tsv)  # nunca imprimirlo
url=$(curl -sS -X POST "$ORG/$PROJ/_apis/wit/attachments?fileName=$n&api-version=7.1" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" --data-binary @"$f" | jq -r .url)
curl -sS -L "$url" -H "Authorization: Bearer $TOKEN" -o verif.jpg   # verificar sha256 contra el local ANTES de vincular
# PATCH al WI: [{"op":"add","path":"/relations/-","value":{"rel":"AttachedFile","url":"<url>","attributes":{"comment":"…"}}}]
```

Sin `az login` en la sesión → el humano las sube en la UI (Feature → Attachments). El upload por MCP
solo para archivos diminutos, y siempre verificando con `wit_work_item_attachment` (`savePath`) + sha256
antes del `link`.
| Vincular WIs | `wit_work_item_link_write` | `action: "link"`, `updates[]` | relations PATCH |
| Link a PR | `wit_work_item_link_write` | `action: "link_to_pull_request"` | artifact link |

### Tipos de work item — HU y Bug

Por encima de ellos: **Epic** (la escribe el PO; los agentes solo la leen y le mueven el estado) → **Feature** (hijo de la Epic). `Resolved` en cualquier nivel significa «en QA = `staging`»; la cascada de estados está en `AGENTS.md` «Jerarquía Épica → Feature → HU/Bug» y la ejecuta `flit-gestion-hu`.

Ambos son work items de desarrollo con el **mismo ciclo** (`New → Active → Resolved → Closed`) y las
mismas skills (`flit-crear-hu`, `flit-gestion-hu`, `flit-integration-ado`). Diferencias de campos:
la HU usa `System.Description` + `Microsoft.VSTS.Common.AcceptanceCriteria` + Story Points; el Bug
usa `Microsoft.VSTS.TCM.ReproSteps` + `Microsoft.VSTS.Common.Severity` y **no tiene** campo
Acceptance Criteria.

**Gotcha verificado (2026-08-22):** `wit_work_item` `action: "get_type"` con `workItemType: "Bug"`
**no lista** los campos `Custom.*` (los sí lista para `User Story`). Eso **no** significa que no
existan en el Bug: `Custom.Commits` y `Custom.DeployDEV` están poblados en los Bugs #11518, #11599,
#11604, #11622, #11649, #11694, #11711 y #11720. Fiarse del comportamiento real del PATCH, no de esa
lista; si un `Custom.*` concreto sí lo rechaza, registrar el contenido en Discussion y **declarar**
la limitación en el reporte — nunca descartarlo en silencio.

**Aliases legacy (NO usar como toolName):** `wit_create_work_item`, `wit_update_work_item`, `wit_get_work_item`, `wit_query_by_wiql`, `wit_add_work_item_comment`, `wit_work_items_link`. (Los nombres `mcp__azure-devops__<tool>` **no** son legado: son la forma correcta en Claude Code.)

> Con MCP activo, usar **siempre** la herramienta MCP de tu runtime (`CallMcpTool` con `server: "azure-devops"` en Cursor; `mcp__azure-devops__<tool>` en Claude Code); no mezclar MCP y REST en la misma operación.

### Ejemplo — leer HU

```
CallMcpTool
  server: azure-devops
  toolName: wit_work_item
  arguments: { "action": "get", "project": "FLIT - FLITO", "id": 11499, "expand": "Relations" }
```

### Ejemplo — actualizar estado / Custom.Commits

```
CallMcpTool
  server: azure-devops
  toolName: wit_work_item_write
  arguments: {
    "action": "update",
    "project": "FLIT - FLITO",
    "id": 11499,
    "updates": [
      { "op": "add", "path": "/fields/System.State", "value": "Active" }
    ]
  }
```

Para campos HTML largos (`Custom.Commits`, Description, AC): preferir `updates` con el HTML completo. Si el schema tipa `value` como string, enviar el HTML como string (no como objeto).

### Ejemplo — comentario Discussion

```
CallMcpTool
  server: azure-devops
  toolName: wit_work_item_comment_write
  arguments: {
    "action": "add",
    "project": "FLIT - FLITO",
    "workItemId": 11499,
    "text": "<div>…</div>",
    "format": "Html"
  }
```

## Idempotencia al crear work items (obligatorio)

**Regla:** nunca repetir la creación sin verificar si el ítem ya existe. Un fallo en pasos posteriores (historial, asignación, vínculo padre) **no** autoriza una segunda creación.

### Flujo en 3 fases (separar try/catch)

```
Fase A — crear          → guardar workItemId de la respuesta
Fase B — campos         → descripción, tags, AssignedTo (reintentar solo esto)
Fase C — History        → comentario de trazabilidad (reintentar solo esto)
```

- **Prohibido:** un solo `try/catch` que envuelva A+B+C y, al fallar, vuelva a crear.
- Si B o C fallan: consultar el ítem por `id` y continuar desde la fase que faltó; **no** crear otro.

### Antes de crear — anti-duplicado (WIQL, recomendado)

Buscar duplicado reciente por título exacto (evita doble clic humano + reintentos ciegos):

```sql
SELECT [System.Id] FROM WorkItems
WHERE [System.TeamProject] = 'FLIT - FLITO'
  AND [System.WorkItemType] = 'User Story'   -- o 'Bug' según el tipo que se va a crear
  AND [System.Title] = @title
  AND [System.State] <> 'Removed'
ORDER BY [System.CreatedDate] DESC
```

Invocar con `wit_query` + `action: "wiql"`.

- **Exactamente 1** resultado → usar ese `id` (Fase B/C); **no** crear.
- **0** → crear.
- **>1** → detener e informar al usuario con la lista de IDs.

### Si la creación falla o es ambigua

1. **Tienes `id`** (aunque el script crashee después) → tratar como creado; ir a Fase B/C.
2. **Error de red sin `id`** → WIQL por título (últimas 24 h).
3. **WIQL encuentra candidato** → consultar y confirmar título; reutilizar `id`.
4. **WIQL no encuentra nada** → un solo reintento de creación (máximo **1** por sesión).

### Node — persistir id en cuanto exista

```typescript
const created = await createWorkItem(patch);
const workItemId = created.id;                 // guardar ANTES de History / AssignedTo
await patchWorkItem(workItemId, historyPatch); // fallo aquí → reintentar solo esto
```

## Encoding — regla obligatoria (tildes y caracteres especiales)

Todos los cuerpos JSON enviados a ADO **deben** preservar UTF-8 sin escaparlo a `\uXXXX`; si no, ADO renderiza mal las tildes.

| Lenguaje | MAL | BIEN |
|----------|-----|------|
| **Node** | — (no escapa UTF-8 por defecto) | `JSON.stringify(patch)` + header `charset=utf-8` |
| **Python** | `json.dumps(patch)` | `json.dumps(patch, ensure_ascii=False)` |
| **bash/curl** | `--data "$json"` con locale ASCII | `--data-binary @body.json` (archivo UTF-8) |

El header debe incluir el charset:

```
Content-Type: application/json-patch+json; charset=utf-8
```

### HTML dentro de campos

ADO ignora/escapa HTML con comillas dobles `"` no escapadas dentro del string JSON. Usa `&quot;` o comillas simples para atributos HTML en la descripción.

### Tags (`System.Tags`)

Un tag **nuevo** en `System.Tags` va en **petición aparte** — mezclarlo con otros campos puede fallar con `TF401289` y tumbar el patch completo (`AGENTS.md`).

---

## Fallback nivel 2 — REST API (solo con PAT) — **SUSPENDIDO 2026-08-21 salvo pedido explícito del humano**

### Autenticación

- Header: `Authorization: Basic <base64(:PAT)>`
- `Content-Type: application/json-patch+json; charset=utf-8`
- `api-version=7.1`

### URLs

- Codificar el proyecto (`FLIT - FLITO` → `FLIT%20-%20FLITO`).
- Crear: `POST {AZURE_ORG_URL}/{projectEncoded}/_apis/wit/workitems/$User%20Story?api-version=7.1` (cambiar `$User%20Story` por `$Feature`, `$Bug`, etc.)
- Actualizar: `PATCH {AZURE_ORG_URL}/{projectEncoded}/_apis/wit/workitems/{id}?api-version=7.1`
- Consultar: `GET` misma URL sin tipo.

### JSON Patch (ejemplos)

**Crear User Story:**

```json
[
  { "op": "add", "path": "/fields/System.Title", "value": "[BACKEND] – Módulo – Verbo sustantivo" },
  { "op": "add", "path": "/fields/System.Description", "value": "<p>...</p>" },
  { "op": "add", "path": "/fields/System.AreaPath", "value": "FLIT - FLITO" },
  { "op": "add", "path": "/fields/System.AssignedTo", "value": "usuario@flitsas.io" }
]
```

**Comentario de trazabilidad** (`System.History` → módulo **Discussion**):

```json
[{ "op": "add", "path": "/fields/System.History", "value": "<div>🤖 Acción registrada por @Agente ...</div>" }]
```

**Evidencias de tests** (`Custom.Evidences` → módulo **Evidences**): las tablas deben llevar `style` inline con `border:1px solid #cccccc` en **cada** `<th>` y `<td>` (ADO elimina `border="1"` del `<table>`). No intercambiar destinos: Discussion ≠ Evidences.

**Vínculo padre–hijo:**

```json
[{
  "op": "add",
  "path": "/relations/-",
  "value": {
    "rel": "System.LinkTypes.Hierarchy-Reverse",
    "url": "{AZURE_ORG_URL}/{projectEncoded}/_apis/wit/workitems/{parentId}"
  }
}]
```

### bash / curl (referencia)

```bash
# El PAT lo provee el usuario en la sesión (AZURE_PAT en el entorno) — no hay
# archivo de credenciales en el repo. Nunca imprimirlo.
auth=$(printf ':%s' "$AZURE_PAT" | base64 -w0)
projectEncoded=$(jq -rn --arg p "$AZURE_PROJECT_NAME" '$p|@uri')

curl -sS -X POST \
  "$AZURE_ORG_URL/$projectEncoded/_apis/wit/workitems/\$User%20Story?api-version=7.1" \
  -H "Authorization: Basic $auth" \
  -H "Content-Type: application/json-patch+json; charset=utf-8" \
  --data-binary @patch-create.json          # archivo UTF-8, preserva tildes
```

### Node / fetch (referencia)

```typescript
const auth = Buffer.from(`:${pat}`).toString("base64");
const projectEncoded = encodeURIComponent(project); // "FLIT - FLITO"
await fetch(`${org}/${projectEncoded}/_apis/wit/workitems/$User%20Story?api-version=7.1`, {
  method: "POST",
  headers: {
    Authorization: `Basic ${auth}`,
    "Content-Type": "application/json-patch+json; charset=utf-8",
  },
  body: JSON.stringify(patch), // Node no escapa UTF-8; el charset garantiza el render
});
```

## Fallback nivel 3 — borrador local `.md` — **SUSPENDIDO 2026-08-21 salvo pedido explícito del humano**

Si MCP falla y no hay PAT: la política vigente es detener e informar (ver «Estrategia de ejecución»). Solo si el humano lo pide explícitamente: entregar un `.md` con el work item redactado (título, campos, HTML) para que un humano lo cargue. **No** usar Azure CLI para esto (`az` solo para adjuntos).

## Tags del proyecto — catálogo real (verificado 2026-10-26 vía API `_apis/wit/tags`)

**Ningún tag por defecto al crear** — Feature, HU y Bug se crean **sin** `System.Tags`.
El catálogo del proyecto `FLIT - FLITO` tiene **exactamente** estos 7 tags:

| Tag | Uso del flujo |
|---|---|
| `QA` | Lo pone `flit-gestion-hu` Paso 3 al promover a `staging` (petición **aparte**, en cada HU/Bug **y** en el Feature) |
| `QA_PDN` | Ciclo de QA en producción |
| `PDN` | Marca de producción |
| `QA_NOVEDAD` | Reservado al **QA humano** (hallazgos) — los agentes no lo ponen |
| `QA_MEJORA` | Mejora detectada en QA |
| `NO_QA` | Ítem que no requiere validación de QA |
| `APROBADO PDN PO` | Aprobación de producción por el PO |

**La identidad del MCP no puede crear tags nuevos** (`TF401289` «sin permiso para crear tags»):
se usan **únicamente** los de esta tabla, cuando el flujo lo defina. Los antiguos
`DOR` / `adopcion-ia` / `fase-1-diseño` **no existen** en el proyecto — no se escriben nunca
(era la causa del fallo repetido al crear Features/HUs). Tag en **petición aparte** — mezclarlo
con otros campos también tumba el patch (`TF401289`).

## QA canónico

| Campo | Valor |
|---|---|
| Nombre | Daniel Amado |
| Correo (mailto) | `daniel.amado@flitsas.com` |

Mención solo en el Paso 3 (`staging`). Las evidencias de flujo en DEV van al Feature
(`flit-evidencias-dev`), no se menciona a Daniel ahí.

## Skills que dependen de este contrato

- `flit-crear-hu` — crear User Stories y Bugs
- `flit-gestion-hu` — ciclo Active → Resolved de HU **y de Bug** (mismo ciclo; ver «Paridad HU ↔ Bug» en `AGENTS.md`)
- `flit-integration-ado` — Commits / Deploy tras PR (HU y Bug)
- `flit-evidencias-dev` — capturas de flujo en DEV → `Custom.Evidences` del Feature

Al implementar o modificar cualquiera de ellas, **enlazar** `flit-azure-devops` y no duplicar la lógica de autenticación/encoding. Si el schema MCP cambia, actualizar **este** archivo primero; las skills hijas solo nombran operaciones, no inventan toolNames.
