# flito-sitti-session (sidecar)

Renovación interactiva de la sesión OneDrive SITTI (Épica **#15156**, [ADR-0067](../../docs/adr/ADR-0067-flito-sitti-sesion-sidecar-novnc.md)).

**No es workspace npm del monorepo** (Chromium/Playwright viven solo aquí; el root `package.json` lista `apps/api` y `apps/web`). Build/push de imagen aparte → `ghcr.io/flitsas/flito/sitti-session`.

- **Chromium + Playwright headed** + **noVNC/websockify** (Xvfb).
- Control HTTP `/v1/jobs`, `/v1/jobs/:id`, cancel, `/v1/health`.
- Estáticos `/novnc/` (en imagen: `/usr/share/novnc`).
- Write **atómico** a `storageStatePath` (PVC compartido con el API en `SITTI_STORAGE_STATE_PATH`).
- **`replicas: 1`**; segundo `POST /v1/jobs` → **409**.
- Auth: `Authorization: Bearer ${SITTI_SESSION_INTERNAL_TOKEN}` (ClusterIP only).

El pod **API no instala Chromium**. La SPA solo habla con el API FLITO; el API proxea noVNC tras ticket.

## Local (sin Docker)

```bash
cd apps/sitti-session
cp .env.example .env   # rellenar SITTI_SESSION_INTERNAL_TOKEN
npm install
npx playwright install chromium
# DISPLAY real o Xvfb; websockify/noVNC opcionales en local
SITTI_SESSION_INTERNAL_TOKEN=dev-token SITTI_SESSION_ALLOWED_PATHS=/tmp/sitti-session \
  SITTI_STORAGE_STATE_PATH=/tmp/sitti-session/state.json npm start
```

## Imagen

```bash
docker build -t ghcr.io/flitsas/flito/sitti-session:local -f apps/sitti-session/Dockerfile apps/sitti-session
```

## Contrato interno (API → sidecar)

| Método | Path | Notas |
|---|---|---|
| `POST` | `/v1/jobs` | body `{ loginUrl, verifyUrl?, storageStatePath, timeoutSec? }` → 201 / 400 / 409 |
| `GET` | `/v1/jobs/:id` | status |
| `POST` | `/v1/jobs/:id/cancel` | mata Chromium; `:id` = `current` cancela el job en curso |
| `GET` | `/v1/health` | `{ ok, busy }` (sin auth para probes) |
| `GET` | `/novnc/…` + WS | solo vía proxy del API |

## Cuándo un job termina bien

- Con `verifyUrl` (https y mismo host que `loginUrl`; si no, **400**): solo si esa consulta responde **200** con las cookies del navegador. Sin 200 no se escribe el `storage_state` (se conserva el anterior) y el job sigue esperando.
- Si además la página se queda en `AccessDenied.aspx` varias vueltas con 401/403/404 en la consulta: `failed` con `errorCode: NO_ACCESS`.
- Sin `verifyUrl` (API anterior): comportamiento previo, bastan host `sharepoint.com` y alguna cookie de sesión; no hay `NO_ACCESS`.
- Tests: `npm test` (`node --test`, navegador falso). CI no los ejecuta.

## GitOps (DEV) — pendiente tarhos

Manifests solo en `flit-gitops` → `services/flito-dev/` (no QA/PDN en este incremento):

1. Deployment `flito-sitti-session` **replicas=1**, resources CPU/RAM Chromium, probes a `/v1/health`.
2. Service **ClusterIP** `:8080`.
3. PVC `flito-sitti-session-data` (RWX si hay storage class; si no → fallback Secret, ADR-0067).
4. Mount RW en sidecar `/data/…` y **RO** en Deployment `api` = `SITTI_STORAGE_STATE_PATH`.
5. ConfigMap: `SITTI_SESSION_URL=http://flito-sitti-session.flito-dev.svc:8080`.
6. SealedSecret: `SITTI_SESSION_INTERNAL_TOKEN`, `SITTI_SESSION_TICKET_SECRET`.
7. NetworkPolicy: allow API→sidecar:8080; **deny** Ingress→sidecar.
8. CD: build/push `ghcr.io/flitsas/flito/sitti-session` y escribir digest en `kustomization.yaml`.

## Seguridad

- El operador maneja el Chromium por noVNC, así que la imagen trae una política administrada (`docker/policies/flito-sitti.json`, en `/etc/chromium/policies/managed/`, la ruta del Chromium de Playwright): navegación solo a Microsoft y `*.sharepoint.com` por https; sin `file://`, `chrome://`, DevTools, descargas ni selector de archivos. **Si el inicio de sesión pasa por otro dominio (IdP federado), sale «bloqueado por tu organización»: se añade a `URLAllowlist`.**
- Sin gestor de ventanas (el menú de fluxbox ejecutaba comandos), navegador con entorno explícito (sin el token interno), VNC y websockify solo en loopback.
- Al cambiar de versión de Playwright, repetir la prueba en el contenedor: otras compilaciones (Chrome for Testing) leen las políticas de otra ruta. La versión va igual en `package.json`, `package-lock.json` y la imagen base.
- No loguear cookies, FedAuth/rtFa ni el JSON de `storage_state`.
- Token solo en env / SealedSecret — nunca en repo.
- Paths de escritura acotados a `SITTI_SESSION_ALLOWED_PATHS` (default `/data`).
