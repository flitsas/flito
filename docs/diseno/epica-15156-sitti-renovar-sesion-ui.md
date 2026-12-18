# Diseño — Épica #15156 «Renovar sesión OneDrive SITTI (UI + sidecar noVNC)»

**Estado:** Propuesto (architecture-agent, 2026-12-18).  
**Work item:** [Épica ADO #15156](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15156) — Active · AssignedTo David.  
**HARD-STOP:** trabajo **solo sobre la Épica**; **sin** Features/HUs.  
**ADR:** [`docs/adr/ADR-0067-flito-sitti-sesion-sidecar-novnc.md`](../adr/ADR-0067-flito-sitti-sesion-sidecar-novnc.md) (`Propuesto`).  
**Ambiente de este incremento:** **solo DEV** (`flito-dev`). QA/PDN fuera.  
**Fuera de alcance:** OAuth Graph app-only contra tenant SITTI; Chromium en el pod API; permiso nuevo; catálogo #15149.

---

## Contexto

Drive · Medellín ya lista/descarga PDFs vía `apps/api/src/services/sittiDrive.ts` (cookies FedAuth/rtFa en `storage_state.json` + `fetch` SharePoint REST). Sin Chromium en API. Cuando la sesión caduca → `SessionExpiredError` → HTTP **503** + `code: SessionExpiredError` y copy genérico al operador.

Hoy la renovación es ops fuera del cluster (`python -m src.capture_session` del PoC). El producto pide:

1. **UI 1A:** botón «Renovar sesión» + **noVNC** (iframe o pestaña) al Chromium de un **sidecar**.
2. Quién: `admin` **o** quien tenga `derechos.drive.listar` (mismo permiso que listar; coherente con procesar). **Sin** permiso nuevo.
3. Sidecar: Deployment aparte, **mismo cluster** (`flito-dev` primero); API **sin** Chromium.
4. Botón visible **solo** si sesión expirada / no disponible (`SessionExpiredError` o equivalente).
5. Persistencia al path que ya usa `SITTI_STORAGE_STATE_PATH`, preferible **sin redeploy** del API.

**Moldes leídos:**

| Molde | Path | Qué se reutiliza |
|---|---|---|
| Conector SITTI | `apps/api/src/services/sittiDrive.ts` | `SessionExpiredError`, `loadCookieHeader` (lee archivo en cada llamada), mensajes públicos |
| Rutas Drive | `flito-derechos.routes.ts` | `exigirFuncion('derechos.drive.listar')`, 503 + `code` |
| UI TabDrive | `FlitoDerechos.tsx` | estados vacío/error; hoy no distingue `code` para CTA |
| Lock | `shared/utils/lock.ts` (`withLock`) | un job de captura a la vez (Redis) |
| Rate limit | `shared/middleware/rateLimiter.ts` | limiter dedicado a start/cancel |
| PoC captura | `FlitSittiDriveSync/src/capture_session.py` | flujo login interactivo → `storage_state` |
| Ops | `docs/ops/sitti-onedrive-sesion.md` | variables `SITTI_*`; ampliar con sidecar |

---

## Alternativas

### Opción 1 — Sidecar Deployment + PVC compartido + API como único front door (recomendada)

Chromium + Playwright + noVNC/websockify viven en Deployment `flito-sitti-session` (ClusterIP). Un **PVC RWX** monta el mismo fichero en sidecar (RW) y en API (RO) bajo `SITTI_STORAGE_STATE_PATH`. La SPA solo habla con el API FLITO; el API autentica, limita, arranca/cancela jobs en el sidecar y **proxea** noVNC (HTTP+WS) tras ticket de corta vida. Al persistir, el sidecar hace write atómico al PVC; el API relee el archivo en el siguiente `listSittiPdfs` **sin redeploy**.

| | |
|---|---|
| **Pros** | Cumple el pedido 1:1; API sin Chromium; noVNC no público; hot-reload del state (ya `readFile` por request); permiso existente; un solo job + rate limit naturales en API |
| **Contras** | Proxy WS en Express (cuidado con timeouts/buffers); PVC RWX en k3s (Longhorn/NFS) a validar en DEV; imagen sidecar nueva en GHCR + manifests gitops |
| **Esfuerzo** | **L** (sidecar + gitops + API proxy + UI) |
| **Riesgos** | MFA/SharePoint cambia UI → captura falla (mitigar copy + cancel + timeout); proxy WS mal configurado → iframe roto; dos réplicas API OK (RO); dos sidecars → forzar `replicas: 1` |

### Opción 2 — Sidecar + actualización de Secret K8s (sin PVC compartido)

Sidecar escribe `storage_state` y un controlador/SA hace patch del Secret montado en el API. El kubelet refresca projected secrets (~60–90 s) sin restart completo.

| | |
|---|---|
| **Pros** | Sin PVC RWX; state versionado como Secret (backup etcd) |
| **Contras** | Retardo de propagación; tamaño Secret ≤1 MiB (OK para JSON cookies, frágil si crece); RBAC amplio del sidecar (patch secrets = superficie sensible); no es “inmediato” post-login |
| **Esfuerzo** | **L** (+ RBAC/ops) |
| **Riesgos** | Operador cree que “ya renovó” y el API sigue con state viejo 1–2 min; william exige auditoría del SA |

### Opción 3 — Sidecar con Ingress propio + ticket; API solo orquesta (sin proxy WS)

API inicia job y emite URL `https://sitti-session.dev…/?ticket=…`. Ingress del sidecar valida ticket (shared HMAC) o `auth_request` al API.

| | |
|---|---|
| **Pros** | Express no proxea WS; sidecar escala su propio Ingress |
| **Contras** | Segundo host público a endurecer; ticket en query más expuesto en logs de edge; NetworkPolicy/DNS extra; más fácil filtrar mal y dejar noVNC semi-público |
| **Esfuerzo** | **M–L** |
| **Riesgos** | Regresión de seguridad en Ingress; desalineación con “no público sin auth” |

---

## Decisión y justificación

**Recomendada: Opción 1.**

Motivos anclados al repo y al pedido cerrado:

1. Producto exige noVNC desde la UI de Derechos y sidecar **aparte** sin Chromium en API → Opción 1/3; Opción 1 mantiene **un solo perímetro autenticado** (mismo host API / misma cookie de sesión SPA vía ticket same-origin).
2. `loadCookieHeader` ya hace `readFile` en cada uso → PVC compartido = renovación **sin redeploy** ni espera de sync de Secret.
3. Reutiliza `derechos.drive.listar` + `soloSinEnlace()` + patrones `withLock` / `makeStore` existentes.
4. Opción 2 añade RBAC peligroso y latencia; Opción 3 abre superficie de Ingress innecesaria en DEV.

**Fallback documentado:** si el PVC RWX no está disponible en el k3s de la 177, degradar a Opción 2 solo para el canal de escritura del state (mantener proxy noVNC de la Opción 1). Declararlo en el ADR al aceptar.

---

## Diagrama de secuencia (Mermaid)

```mermaid
sequenceDiagram
  autonumber
  actor Op as Operador (admin o derechos.drive.listar)
  participant Web as apps/web TabDrive
  participant API as apps/api flito-derechos
  participant Lock as Redis withLock
  participant SC as flito-sitti-session
  participant IdP as login.microsoftonline.com / SharePoint
  participant PVC as PVC storage_state

  Op->>Web: Abre Drive · Medellín
  Web->>API: GET /flito/derechos/drive/archivos
  API->>PVC: readFile(SITTI_STORAGE_STATE_PATH)
  API-->>Web: 503 code=SessionExpiredError
  Note over Web: Muestra CTA «Renovar sesión» solo aquí

  Op->>Web: Clic Renovar
  Web->>API: POST /flito/derechos/drive/sesion/iniciar
  API->>API: auth + exigirFuncion(listar) + rateLimit
  API->>Lock: withLock(sitti-session-capture)
  alt lock ocupado
    API-->>Web: 409 captura en curso
  else ok
    API->>SC: POST /v1/jobs (Bearer interno)
    SC-->>API: { jobId, status: starting }
    API-->>Web: { jobId, novncPath, expiresAt }
  end

  Web->>API: GET …/sesion/vnc?ticket=… (iframe/pestaña)
  API->>API: valida ticket HMAC + job activo
  API->>SC: proxy HTTP/WS → noVNC/websockify
  SC->>IdP: Chromium visible (Playwright headed + DISPLAY)
  Op->>IdP: Login contabilidad@… (+ MFA si aplica)
  IdP-->>SC: Sesión SharePoint OK
  SC->>SC: Detecta cookies FedAuth/rtFa válidas
  SC->>PVC: write atómico storage_state.json
  SC-->>API: job status=succeeded (poll)
  Web->>API: GET …/sesion/estado
  API-->>Web: { status: succeeded }
  Web->>API: GET …/drive/archivos
  API->>PVC: readFile (cookies nuevas)
  API-->>Web: 200 lista PDFs
  Note over Web: Oculta CTA; vuelve listado normal
```

---

## Contrato de endpoints

### A. Público (SPA → API FLITO)

Prefijo existente: `/api/flito/derechos`. Auth JWT + `soloSinEnlace()` + `exigirFuncion('derechos.drive.listar')` en **todas** las rutas de sesión. Rate limit estricto en `iniciar` / `cancelar`.

| Método | Path | Body / query | Respuesta | Notas |
|---|---|---|---|---|
| `GET` | `/drive/archivos` | — | `200` lista **o** `503` `{ error, code: 'SessionExpiredError' \| 'SittiConfigError' }` | Ya existe; UI usa `code` para CTA |
| `POST` | `/drive/sesion/iniciar` | `{}` | `202` `{ jobId, status, novncPath, expiresAt }` · `409` job activo · `503` sidecar caído | Crea ticket HMAC (TTL ≤ 15 min); no loguear ticket |
| `GET` | `/drive/sesion/estado` | — | `200` `{ status: 'idle'\|'starting'\|'awaiting_login'\|'succeeded'\|'failed'\|'cancelled', jobId?, message? }` | `message` genérico (sin paths/cookies) |
| `GET` | `/drive/sesion/vnc` | `ticket` (query) **o** cookie HttpOnly set al iniciar | Proxy a noVNC del sidecar | Misma auth de función **más** ticket válido; sin ticket → 401 |
| `POST` | `/drive/sesion/cancelar` | `{ jobId? }` | `200` `{ status: 'cancelled' }` · `404` | Mata Chromium del job |

**Visibilidad del botón (UI):**

- Tras `GET /drive/archivos` (o procesar) con `code === 'SessionExpiredError'` **o** estado de sesión reportado como no usable → mostrar CTA.
- Si `SittiConfigError` (vars incompletas) → **no** ofrecer renovar (no arregla config); copy ya existente «avise a operaciones».
- Si lista OK → ocultar CTA.

### B. Interno (API → sidecar) — ClusterIP only

Base: `http://flito-sitti-session.flito-dev.svc:8080` (env `SITTI_SESSION_URL`). Auth: `Authorization: Bearer ${SITTI_SESSION_INTERNAL_TOKEN}` (sealed-secret compartido). NetworkPolicy: solo pods API → sidecar:8080; **deny** Ingress externo al Service del sidecar.

| Método | Path | Body | Respuesta |
|---|---|---|---|
| `POST` | `/v1/jobs` | `{ loginUrl, storageStatePath, timeoutSec? }` | `201` `{ jobId, status }` · `409` si ya hay job |
| `GET` | `/v1/jobs/:id` | — | `{ status, updatedAt, errorCode? }` |
| `POST` | `/v1/jobs/:id/cancel` | — | `{ status: 'cancelled' }` |
| `GET` | `/v1/health` | — | `{ ok: true, busy: boolean }` |
| `GET` | `/novnc/` … + WS websockify | — | UI noVNC; **solo** alcanzable vía proxy API |

Sidecar: **replicas: 1**; rechazo 409 si llega un segundo `POST /v1/jobs`.

### C. Ticket noVNC

- Emisor: API, HMAC-SHA256 con `SITTI_SESSION_TICKET_SECRET` (sealed).
- Claims mínimas: `jobId`, `sub` (userId), `exp` (≤ 15 min), `nonce`.
- Entrega preferente: `Set-Cookie` HttpOnly `Secure` `SameSite=Strict` path=`/api/flito/derechos/drive/sesion/vnc` al responder `iniciar`; query `ticket` solo como fallback documentado (ADR + william).
- Nunca en logs de access en claro (redactar query/`Authorization`).

---

## Persistencia de `storage_state` (sin redeploy)

1. **PVC** `flito-sitti-session-data` (RWX si el storage class lo permite; si solo RWO, colocalizar no aplica → entonces sidecar y API no comparten nodo: usar fallback Secret o un **volume NFS**).
2. Mount:
   - Sidecar: `/data/sitti_storage_state.json` (RW).
   - API: mismo claim en path = `SITTI_STORAGE_STATE_PATH` (RO), p.ej. `./secrets/…` o `/run/secrets/sitti_storage_state.json` alineado al ConfigMap ya previsto.
3. Escritura atómica en sidecar: `*.tmp` + `rename` (POSIX) para que `readFile` no vea JSON a medias.
4. API **no cachea** el header Cookie entre requests (hoy `loadCookieHeader` lee disco cada vez) → tras `succeeded`, el siguiente listado ya usa cookies nuevas.
5. Opcional: tras `succeeded`, API hace un probe interno `HEAD`/list mínimo y audita `action: update` resource `sitti_session` **sin** volcar cookies.

**No** meter el JSON en env vars ni en ConfigMap (tamaño + filtración en `kubectl describe`).

---

## Modelo de datos (Drizzle)

**Ninguno.** No hay tabla nueva. Estado del job vive en memoria del sidecar (+ Redis lock en API). El secreto de sesión sigue siendo fichero montado.

---

## Archivos a crear/modificar

### Monorepo FLITO (`flito-epica-15156` / rama EPICA)

| Acción | Path |
|---|---|
| **Crear** | `apps/sitti-session/` — servicio Node o Python: Playwright headed, noVNC+websockify, HTTP control `/v1/*`, Dockerfile, README |
| **Crear** | `apps/sitti-session/Dockerfile` + `.dockerignore` |
| **Crear** | `apps/api/src/modules/flito-derechos/flito-derechos-sitti-sesion.service.ts` — cliente HTTP al sidecar, tickets, proxy helper |
| **Modificar** | `apps/api/src/modules/flito-derechos/flito-derechos.routes.ts` — rutas `sesion/*` + wire limiter |
| **Modificar** | `apps/api/src/shared/middleware/rateLimiter.ts` — `sittiSesionLimiter` |
| **Modificar** | `apps/api/src/config/env.ts` + `.env.example` — `SITTI_SESSION_URL`, `SITTI_SESSION_INTERNAL_TOKEN`, `SITTI_SESSION_TICKET_SECRET` |
| **Crear** | `apps/api/__tests__/services/flito-derechos-sitti-sesion*.test.ts` (o bajo `__tests__/modules/…`) — P1 |
| **Modificar** | `apps/web/src/pages/FlitoDerechos.tsx` — CTA condicional + modal/iframe noVNC + poll estado |
| **Modificar** | `docs/ops/sitti-onedrive-sesion.md` — flujo UI + sidecar DEV |
| **Crear** | `docs/adr/ADR-0067-…` (este diseño) |
| **Crear** | `docs/diseno/epica-15156-sitti-renovar-sesion-ui.md` (este archivo) |
| **Modificar** | `packages/shared-types` — **solo si** se tipa DTO de sesión compartido; preferible tipos locales en web/api para no ensanchar contrato |
| **Modificar** | root `package.json` / CI — build/push imagen `ghcr.io/flitsas/flito/sitti-session` (job CD o Dockerfile path); declarar en PR |
| **Modificar** | ayuda `flito_derechos` — delta breve «renovar sesión» si el CTA es visible al operador (`flit-ayuda-flito`) |

### flit-gitops (solo `services/flito-dev/` en este incremento)

| Acción | Path (repo `flit-gitops`) |
|---|---|
| **Crear/editar** | `deployments.yaml` — Deployment `flito-sitti-session` replicas=1, resources CPU/RAM Chromium, probes |
| **Crear/editar** | `services.yaml` — ClusterIP `:8080` |
| **Crear** | PVC `flito-sitti-session-data` |
| **Editar** | Deployment `api` — volumeMount RO del PVC en `SITTI_STORAGE_STATE_PATH` |
| **Editar** | `configmaps.yaml` — `SITTI_SESSION_URL`; path state si aún no |
| **Editar** | `sealed-secrets.yaml` — `SITTI_SESSION_INTERNAL_TOKEN`, `SITTI_SESSION_TICKET_SECRET` (+ state inicial opcional si se siembra) |
| **Editar** | `netpol.yaml` — allow API→sidecar; deny Ingress→sidecar |
| **Editar** | `kustomization.yaml` — resources nuevos + digest imagen sidecar cuando CD lo escriba |

**No tocar** `flito-qa` / PDN en este incremento.

---

## Impacto en shared-types

**Mínimo / preferible N/A.** DTOs de sesión pueden vivir en el módulo API y tiparse en la página web de forma local. Si el contrato se reutiliza en E2E, añadir tipos en `packages/shared-types` en el mismo PR y `grep` de usos.

OpenAPI: regenerar con `npm run contrato:generar` al añadir rutas Express.

---

## Seguridad (checklist de diseño)

| Requisito | Cómo |
|---|---|
| noVNC no público sin auth | Service ClusterIP + NetworkPolicy; acceso solo vía proxy API con JWT de usuario **y** ticket de job |
| No loguear cookies | Logger sidecar/API: nunca body del state; redactar `ticket` en access logs |
| Rate limit | `sittiSesionLimiter` en `iniciar`/`cancelar` (p.ej. 5/15 min por user) |
| Un solo job | Sidecar `replicas: 1` + 409 interno + `withLock('sitti-session-capture')` en API |
| Permiso | Solo `derechos.drive.listar` (admin ya lo tiene vía matriz); sin slug nuevo |
| Secretos | Tokens en SealedSecret DEV; no en ConfigMap; no en repo |
| Auditoría | `audit()` en iniciar / succeeded / cancelar (sin PII de cookies) |

---

## Notas operativas por agente

### adiris (UX, paralelo)

- CTA secundaria «Renovar sesión» **solo** en estado sesión caída (error 503 con code); no en listado sano ni en `SittiConfigError`.
- Flujo: clic → panel/modal con iframe noVNC (o «Abrir en pestaña») + estados: iniciando / esperando login / listo / error / cancelar.
- Copy operador: genérico («Inicie sesión en la ventana…»); **sin** FedAuth, paths, nombres `SITTI_*`.
- 4 estados del TabDrive siguen aplicando; el CTA es parte del estado error de sesión.
- Mockup kit `flit/` → ok humano antes de `jiwoon` si la UI es nueva significativa.

### danny (API + sidecar)

- Implementar `apps/sitti-session` portando lógica del PoC `capture_session.py` (Playwright headed + DISPLAY para noVNC).
- Servicio + rutas en `flito-derechos`; proxy WS; tests P1 sin cookies reales (fixtures redactados).
- Env nuevas + docs ops.
- **No** añadir Playwright/Chromium a `apps/api`.

### jiwoon (web)

- Detectar `code === 'SessionExpiredError'` en error de listar/procesar.
- Cablear iniciar → iframe `novncPath` → poll estado → refrescar listado.
- Token: preferir cookie de ticket set por API; no guardar storage_state en el browser.

### tarhos / gitops

- Manifests solo `flito-dev`; PVC + netpol; verificar que API lee el fichero tras escritura sidecar (M1 extendido opcional con autorización).

### william

- Diff-scoped: rutas nuevas, proxy, secretos, ticket en query → **sí aplica**.

### albert

- Sin schema/migraciones → **N/A**.

---

## Riesgos abiertos y qué falta decidir

1. **Storage class RWX en k3s 177** — ¿existe? Si no → activar fallback Opción 2 (Secret) o NFS. **Pendiente humano/infra.**
2. **Imagen base noVNC** — ¿`theasp/novnc` + Playwright, o stack propio mínimo? Decisión de implementación en sidecar (danny); no bloquea el ADR de perímetro.
3. **Iframe vs pestaña** — producto admite ambos; UX (adiris) elige default (recomendación: modal+iframe same-origin; enlace «abrir en pestaña» secundario).
4. **TTL del job** — propuesta 10–15 min; cancelar al expirar ticket.
5. **Siembra inicial del PVC** — primer deploy DEV puede necesitar un state vacío → 503 hasta primera renovación UI (aceptable) o seed ops one-shot.

---

## Verificación local sugerida (P1, post-impl)

```bash
npm test -w apps/api -- <tests sitti-sesion de este WI>
# (+ typecheck web / E2E del flujo si entorno)
```

No glob del módulo derechos entero.
