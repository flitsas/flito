# Ops — sesión OneDrive SITTI (derechos Medellín, Épica #15156)

La API **no** lanza Chromium. Lee cookies de un `storage_state.json` (Playwright) y llama a SharePoint REST v2.0 con `fetch`.

## Capturar / renovar sesión

### A. Desde la UI (DEV — ADR-0067)

Cuando Drive · Medellín responde **503** `code: SessionExpiredError`, el operador con `derechos.drive.listar` ve **Renovar acceso**:

1. `POST /api/flito/derechos/drive/sesion/iniciar` → el API pide un job al sidecar `flito-sitti-session` (ClusterIP) y setea cookie HttpOnly de ticket.
2. La SPA abre noVNC same-origin (`GET …/drive/sesion/vnc`, proxy HTTP/WS del API).
3. El operador inicia sesión (MFA si aplica) en el Chromium del sidecar.
4. Solo cuando la consulta de la carpeta FLIT responde 200 en ese navegador, el sidecar escribe **atómico** el JSON en el PVC compartido (`SITTI_STORAGE_STATE_PATH`); el API relee el archivo en el siguiente listado **sin redeploy**.
5. `GET …/drive/sesion/estado` → `succeeded`; cancelar con `POST …/drive/sesion/cancelar`.

Sidecar: `apps/sitti-session/` (README + Dockerfile). Manifests GitOps **solo `flito-dev`** en este incremento (tarhos). **No** Ingress público al sidecar.

Vars del API para el sidecar:

| Variable | Uso |
|---|---|
| `SITTI_SESSION_URL` | Base ClusterIP, p.ej. `http://flito-sitti-session.flito-dev.svc:8080` |
| `SITTI_SESSION_INTERNAL_TOKEN` | Bearer API→sidecar (SealedSecret) |
| `SITTI_SESSION_TICKET_SECRET` | HMAC del ticket noVNC (SealedSecret) |

### B. Manual / fuera del cluster (fallback)

1. Usar el PoC `FlitSittiDriveSync` (fuera del repo FLITO):
   ```bash
   python -m src.capture_session
   ```
   Eso abre un navegador, inicia sesión con la cuenta compartida (`contabilidad@…`) y escribe `secrets/sitti_storage_state.json`.
2. Montar ese archivo en el pod/API como secreto o volumen de solo lectura (o en el PVC que también usa el sidecar).
3. Apuntar `SITTI_STORAGE_STATE_PATH` a esa ruta (ver `apps/api/.env.example`).

## Variables (conector)

| Variable | Uso |
|---|---|
| `SITTI_BASE_SITE_URL` | Origen HTTPS del sitio personal SITTI (base de las consultas) |
| `SITTI_LOGIN_URL` | Opcional: URL que abre el navegador al renovar (la carpeta, si la cuenta es invitada y no entra a la raíz). https y mismo host que la base; si falta, la base |
| `SITTI_DRIVE_ID` | Id del drive |
| `SITTI_FLIT_FOLDER_ITEM_ID` | Id de la carpeta `FLIT` |
| `SITTI_STORAGE_STATE_PATH` | Ruta al JSON de cookies (PVC compartido con sidecar) |
| `SITTI_MESES_LISTADO` | Carpetas mensuales a aplanar (default 3) |

`GOOGLE_DRIVE_FOLDER_ID` **ya no** se usa en derechos-drive. El explorador admin `/drive` sigue en Google.

## Si falla

- HTTP **503** + `code: SessionExpiredError` → cookies inválidas, 401 o redirección. Renovar desde la UI (DEV) o con el PoC.
- HTTP **503** + `code: SittiNoAccessError` → SharePoint devolvió 403: la cuenta no tiene permiso sobre la carpeta. Dar permiso o renovar con otra cuenta. El job de renovación termina con `errorCode: NO_ACCESS`.
- HTTP **503** + `code: SittiConfigError` → vars incompletas: **no** se ofrece renovar en UI; avisar a operaciones.
- **No** loguear cookies ni el contenido del storage_state ni tickets en claro.
- Vigencia típica PoC: `FedAuth`/`rtFa` ~5 días; renovar antes o al primer 503.
- Sidecar caído / sin vars `SITTI_SESSION_*` → iniciar responde 503 genérico («avise a operaciones»).
