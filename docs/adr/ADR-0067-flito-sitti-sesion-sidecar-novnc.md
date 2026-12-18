# ADR-0067 — Renovación interactiva de sesión OneDrive SITTI: sidecar Chromium/noVNC + PVC compartido

- **Estado:** Aceptado
- **Fecha:** 2026-12-18
- **Aceptado por:** David Alejandro Chica Hernández (2026-12-18, sesión Cursor — «Sí» a ADR-0067 Opción 1 + UX slim)
- **Work item:** Épica ADO #15156 «[ Operaciones ] Contingencia OneDrive SITTI para derechos Medellín». **Sin Features/HUs** (pedido explícito: solo Épica).
- **Supersedes:** ninguno.
- **Relacionado:**
  - Conector productivo sin Chromium: `apps/api/src/services/sittiDrive.ts` + `docs/ops/sitti-onedrive-sesion.md`.
  - PoC captura: `FlitSittiDriveSync` (`capture_session`).
  - Diseño: [`docs/diseno/epica-15156-sitti-renovar-sesion-ui.md`](../diseno/epica-15156-sitti-renovar-sesion-ui.md).
  - Permisos Drive Medellín: `derechos.drive.listar` / `procesar` (ADR-0023 / árbol finanzas); **no** permiso nuevo.
- **Módulos:** delta `flito-derechos` (rutas sesión) + app nueva `apps/sitti-session` + manifests `flit-gitops` **solo DEV**. **No** Chromium en `apps/api`. **Fuera:** OAuth Graph app-only SITTI; QA/PDN en este incremento.

## Contexto

Las cookies FedAuth/rtFa del `storage_state.json` caducan (~5 días) o se invalidan con MFA. El API responde 503 `SessionExpiredError` y hoy la renovación es un script ops fuera del cluster. Operaciones pide renovar **desde la UI** de Drive · Medellín viendo un Chromium vía **noVNC**, sin meter browser en el pod API y sin abrir un segundo producto de permisos.

## Decisiones

### D1. Sidecar Deployment aparte (`flito-sitti-session`), no sidecar-container del pod API

Un Deployment en el mismo namespace (`flito-dev` primero) con Chromium + Playwright headed + noVNC/websockify + API de control `/v1/jobs`. El pod API **no** instala ni lanza Chromium (se mantiene el contrato de `sittiDrive.ts`).

**Descartado:** Chromium en `apps/api` (viola el pedido y el diseño ya mergeado); Job K8s one-shot sin noVNC (no cumple UI 1A).

### D2. Perímetro: la SPA solo habla con el API FLITO; noVNC no es público

- Service del sidecar: **ClusterIP**.
- NetworkPolicy: ingress al sidecar solo desde pods API.
- Rutas SPA: `POST/GET …/flito/derechos/drive/sesion/*` con `authMiddleware` + `soloSinEnlace()` + `exigirFuncion('derechos.drive.listar')`.
- noVNC se sirve como **proxy** HTTP/WS del API tras ticket de corta vida (HMAC), preferible cookie HttpOnly al path del proxy; query `ticket` solo como fallback documentado.
- Rate limit dedicado en `iniciar`/`cancelar`; **un** job a la vez (`replicas: 1` + 409 del sidecar + `withLock('sitti-session-capture')`).

**Descartado:** Ingress público al noVNC con “security by obscurity”; permiso/PageSlug nuevo.

### D3. Persistencia: PVC compartido en `SITTI_STORAGE_STATE_PATH` (hot reload)

Sidecar escribe el JSON de forma atómica en un volumen persistente montado también (RO) en el API en la ruta de `SITTI_STORAGE_STATE_PATH`. Como `loadCookieHeader` ya hace `readFile` por request, **no hace falta redeploy** del API tras una renovación exitosa.

**Fallback** (si el cluster no ofrece RWX/NFS usable): actualizar un Secret montado como fichero (propagación kubelet ~60–90 s) — documentar en ops; no es el camino preferido.

**Descartado:** cookies en variables de entorno; ConfigMap con el JSON; OAuth Graph app-only (bloqueado por Admin Consent SITTI; fuera de esta Épica).

### D4. CTA UI solo con sesión expirada / no disponible

El botón «Renovar sesión» aparece únicamente cuando el listado/procesar (o el estado de sesión) indica `SessionExpiredError` (u equivalente operativo de «sesión no usable»). No se muestra en listado sano ni como sustituto de `SittiConfigError` (config incompleta ≠ renovar cookies).

### D5. Alcance de ambiente: solo DEV en este incremento

Manifests y digests en `flit-gitops` → `services/flito-dev/` únicamente. QA/PDN quedan para un incremento posterior tras validar PVC, proxy WS y el flujo MFA real.

### D6. Observabilidad y secretos

- No loguear valores de cookies, contenido de `storage_state`, ni tickets en claro.
- Tokens `SITTI_SESSION_INTERNAL_TOKEN` y `SITTI_SESSION_TICKET_SECRET` en SealedSecret DEV.
- Auditoría de negocio (`audit`) en iniciar / éxito / cancelar, sin payloads de sesión.

## Consecuencias

- Nueva imagen `ghcr.io/flitsas/flito/sitti-session` y cableado CD/gitops DEV.
- Dependencia operativa de display/noVNC y de la estabilidad del login Microsoft (MFA).
- Operadores con `derechos.drive.listar` pueden renovar (no solo rol `admin`); el perímetro sigue siendo autenticado y rate-limited.
- El conector de lectura (`sittiDrive`) no cambia de modelo: sigue siendo fichero + fetch.

## Alternativas consideradas

| Opción | Resumen | Por qué no (o cuándo) |
|---|---|---|
| 1 — PVC + proxy API (esta) | Cumple UI + seguridad + hot reload | **Elegida** |
| 2 — Patch Secret K8s | Sin PVC RWX | Fallback infra; más RBAC y latencia |
| 3 — Ingress propio sidecar | Sin proxy WS en Express | Más superficie pública; peor encaje con auth SPA |

## Estado de aceptación

**Aceptado** 2026-12-18 por el Líder Técnico humano (David Chica): Opción 1 (sidecar + PVC + proxy API), UX «Renovar acceso» solo con `SessionExpiredError`, solo DEV.
