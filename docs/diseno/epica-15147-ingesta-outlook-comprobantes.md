# Diseño — Épica #15147 «Ingesta automática de comprobantes desde Outlook»

**Estado:** Aceptado con ADR-0066 (David, 2026-12-17).  
**Work item:** [Épica ADO #15147](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15147) — New · AssignedTo David · Backlog.  
**HARD-STOP humano:** **no** crear Features / User Stories / Bugs; solo diseño sobre la Épica.  
**ADR:** [`docs/adr/ADR-0066-flito-ingesta-outlook-comprobantes.md`](../adr/ADR-0066-flito-ingesta-outlook-comprobantes.md) (`Aceptado` 2026-12-17).  
**Enmienda 2026-12-17 (ADR-0066 D10):** `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID` y el kill-switch `OUTLOOK_INGESTA_CRON` **ya no son env**: viven en la tabla singleton `flito_outlook_config` y se editan en la UI (ver «Configuración global» más abajo). Donde este documento, escrito antes, los nombra como env, manda esta nota.  
**Módulos:** nuevo `flito-outlook-ingesta` + delta en `flito-comprobantes`. **No** toca `flito-envio-soportes` (#14712, SMTP salida).  
**Primera entrega:** DEV. App Entra la registra David.

---

## Contexto

Hoy Operaciones descarga PDF de Outlook y los vuelve a subir a Comprobantes (`POST /api/flito/comprobantes` → `cargarLote`). Esta Épica elimina ese cuello de botella: el usuario conecta **su** buzón (OAuth delegado, Graph `Mail.Read`), FLITO lee Inbox, filtra remitentes, toma solo PDF y los entrega al flujo actual de OCR/cola.

**Alcance cerrado (intake + tech-lead, 2026-12-17):**

| # | Decisión |
|---|---|
| 1 | OAuth por usuario; **no** buzón compartido |
| 2 | Solo `Mail.Read`; **no** mover correos |
| 3 | Remitentes permitidos por conexión (dueño o admin) |
| 4 | Solo PDF; sin adjunto → no procesar |
| 5 | Idempotencia FLITO (`messageId` + hash); no carpetas Procesados |
| 6 | Frecuencia ≥ 5 min + kill-switch del cron (env en el diseño original; **en BD desde 2026-12-17**, ADR-0066 D10) |
| 7 | Histórico al conectar: **7 días**; luego solo nuevos |
| 8 | Reutilizar `cargarLote`; auditoría = dueño del buzón (`ComprobanteCtx`) |
| 9 | Cola: origen «correo» + remitente + asunto; no asocia → `motivoPendiente = leido` (ya existe) |
| 10 | Auth vencida → pausa + aviso persistente UI (**sin** email) |
| 11 | PageSlug/permiso nuevo; admin edita remitentes ajenos |
| 12 | PDF filter en capa de ingesta; carga manual sigue admitiendo imágenes |
| 13 | Distinto de #14712 |

**Moldes leídos en el árbol:**

| Molde | Path | Qué se copia |
|---|---|---|
| Carga lote | `flito-comprobantes.carga.ts` (`cargarLote`, `contentTypePorCabecera`, dedup sha256) | Punto de enganche; meta opcional |
| Ctx auditoría | `ComprobanteCtx` en `.service.ts` | `userId`/`username` del dueño del buzón |
| Cron + lock | `flito-informes.cron.ts` / `flito-envio-soportes.cron.ts` + `withLock` | Latido + candado (kill-switch en BD, no env: D10) |
| Keyspace credencial | `crypto.ts` MFA/FLIT2/Comparendos (`MFA_ENC_KEY`) | `OUTLOOK_ENC_KEY` dedicada |
| Token enlace | `flito-torre-cliente.enlace.service.ts` (`encryptSecret` + AAD) | Forma CipherBundle; **llave distinta** |
| Permisos | `permisos-arbol/finanzas.ts` (`flito_comprobantes`) | PageSlug hermano |
| Motivo pendiente | `MotivoPendienteComprobante.LEIDO` | «Leído, pendiente de asociar» |
| Drive (anti-molde) | `GOOGLE_DRIVE_KEY_PATH` + cuenta de servicio | **No** reutilizar: es servicio, no OAuth usuario |

---

## Alternativas

### Opción 1 — Módulo `flito-outlook-ingesta` + columnas origen + `OUTLOOK_ENC_KEY` + redirect API (**recomendada**)

Tablas propias de conexión/remitentes/idempotencia; delta mínimo en `flito_comprobantes` y `cargarLote`; cron propio; Graph vía `fetch`.

| | |
|---|---|
| **Pros** | Aislado de #14712 y Drive; Habeas (PII tipada, no jsonb opaco); calca moldes MFA/cron; carga manual intacta |
| **Contras** | 3 tablas + 3 columnas + PageSlug + provisionar Entra + llave |
| **Esfuerzo** | L (varios PRs cuando haya Features; hoy solo diseño) |
| **Riesgos** | Consentimiento admin Entra; refresh revocado; rate limits Graph |

### Opción 2 — Ensachar `flito-envio-soportes` / SMTP

| | |
|---|---|
| **Pros** | Un solo «módulo correo» |
| **Contras** | Dirección opuesta (salida vs entrada); ADR-0060 SMTP; sin Graph |
| **Esfuerzo** | L con deuda semántica |
| **Riesgos** | Contaminar outbox de envío |

**Descartada** (alcance cerrado: módulos separados).

### Opción 3 — Buzón compartido / app-only Graph

| | |
|---|---|
| **Pros** | Una sola autorización institucional |
| **Contras** | Fuera de alcance explícito; permisos Application más amplios |
| **Esfuerzo** | M distinto |
| **Riesgos** | Consentimiento tenant; no es el pedido |

**Descartada** (salvo «sí» humano futuro).

---

## Decisión y justificación

**Opción 1**, anclada en ADR-0066 (D1–D9). Habla solo con `flito-comprobantes` + Graph + keyring. No mezcla legacy `soat`/`tramites`/`liquidacion` ni `flito-envio-soportes`.

### Hallazgos tech-lead — resolución

| # | Hallazgo | Decisión de diseño | ¿«sí» humano? |
|---|---|---|---|
| 1 | Schema origen/remitente/asunto | **Columnas** en `flito_comprobantes` (D2) | Confirmar vs hija/jsonb |
| 2 | Default frecuencia | **15 min** (mín. 5 cerrado) | Confirmar 15 |
| 3 | PageSlug + funciones | `flito_comprobantes_outlook` + acciones abajo | Confirmar nombre |
| 4 | Flujo OAuth | **Redirect backend** + state Redis (D6) | Confirmar vs popup |
| 5 | Keyspace tokens | **`OUTLOOK_ENC_KEY`** (D5) | Confirmar (provisionar gitops) |
| 6 | Extender `cargarLote` | **4.º arg `meta?`** (D3); PDF solo en ingesta | Confirmar |
| 7 | Tabla idempotencia | `flito_outlook_mensajes_procesados` (D4) | OK por defecto |
| 8 | Cron | `withLock` + intervalo por conexión (D7) | OK por defecto |

---

## Diagrama de secuencia (Mermaid)

### Conectar buzón (OAuth)

```mermaid
sequenceDiagram
  autonumber
  participant U as SPA (Outlook)
  participant A as API /flito/outlook
  participant R as Redis (state)
  participant E as Entra ID
  participant G as Graph
  participant DB as PostgreSQL

  U->>A: POST /oauth/iniciar (JWT + permiso)
  A->>R: SET state→userId (TTL ~10 min)
  A-->>U: { url: authorize?...&state }
  U->>E: redirect authorize (Mail.Read offline_access)
  E-->>A: GET /oauth/callback?code&state
  A->>R: GET state; validar userId; DEL
  A->>E: token (code + client_secret)
  E-->>A: access_token + refresh_token
  A->>G: GET /me (mailbox)
  A->>DB: upsert conexion (refresh cifrado, estado=activa,<br/>watermark=now-7d, intervalo=15)
  A-->>U: 302 /flito/comprobantes/outlook?conectado=1
```

### Cron de ingesta

```mermaid
sequenceDiagram
  autonumber
  participant C as Cron (tick 60s)
  participant L as withLock
  participant DB as conexiones + idempotencia
  participant G as Graph Mail.Read
  participant CL as cargarLote
  participant Q as flito_comprobantes

  C->>L: acquire flito-outlook-ingesta
  C->>DB: leer flito_outlook_config (ingesta activa + entorno completo)
  alt ingesta apagada, entorno incompleto o lock perdido
    C-->>C: noop
  else
    C->>DB: conexiones estado=activa AND due
    loop por conexión
      C->>G: list Inbox (from: remitentes, since watermark)
      alt 401 / invalid_grant
        C->>DB: estado=pausada_auth
      else 429 / 5xx
        C-->>C: log; no pausar; reintento próximo tick eligible
      else OK
        loop mensaje con PDF
          C->>DB: ¿ya (messageId, attachmentId)?
          alt nuevo
            C->>G: download attachment
            C->>CL: cargarLote([pdf], loteId, ctxDueño, meta correo)
            CL->>Q: INSERT origen_carga=correo + remitente/asunto
            C->>DB: INSERT mensajes_procesados
          end
        end
        C->>DB: last_poll_at = now
      end
    end
  end
```

---

## Modelo de datos (Drizzle / SQL)

Numeración de migraciones: **siguiente libre al integrar** (hoy tip ~`0377+`). SQL plano a mano; **nunca** `drizzle-kit generate`. Schema en `apps/api/src/db/schema/flito-outlook-ingesta.ts` + ALTER de `flito-comprobantes.ts`; re-export en `schema.ts`.

### 1) `flito_outlook_conexiones`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `usuario_id` | int FK `users` UNIQUE | Una conexión por usuario |
| `estado` | varchar(20) | `activa` \| `pausada_auth` \| `desconectada` |
| `mailbox_upn` | varchar(320) | UPN/correo del buzón (cuasi-PII) |
| `refresh_cipher` / `refresh_iv` / `refresh_tag` | bytea | CipherBundle |
| `refresh_key_version` | int | |
| `aad_nonce` | uuid | AAD |
| `intervalo_minutos` | int NOT NULL DEFAULT 15 | CHECK `>= 5` AND `<= 1440` |
| `historico_desde` | timestamptz | `connected_at - 7 days` |
| `last_poll_at` | timestamptz NULL | |
| `last_error_code` | varchar(40) NULL | Sin PII; p.ej. `invalid_grant` |
| `conectado_en` / `actualizado_en` | timestamptz | |

### 2) `flito_outlook_remitentes`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `conexion_id` | uuid FK CASCADE | |
| `patron` | varchar(320) NOT NULL | Email exacto **o** `@dominio.com` |
| `creado_por_id` | int FK users | |
| `creado_en` | timestamptz | |

Único `(conexion_id, lower(patron))`. Validación Zod: email o `@` + dominio DNS-like.

### 3) `flito_outlook_mensajes_procesados`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `conexion_id` | uuid FK CASCADE | |
| `graph_message_id` | varchar(128) NOT NULL | |
| `attachment_id` | varchar(128) NOT NULL | |
| `content_hash` | char(64) NOT NULL | sha256 hex |
| `lote_id` | uuid NULL | |
| `comprobante_ids` | jsonb NULL | array uuid (1 PDF → N sub-docs) |
| `procesado_en` | timestamptz | |

Único `(conexion_id, graph_message_id, attachment_id)`.

### 4) Delta `flito_comprobantes`

```sql
ALTER TABLE flito_comprobantes
  ADD COLUMN IF NOT EXISTS origen_carga varchar(20),
  ADD COLUMN IF NOT EXISTS correo_remitente varchar(320),
  ADD COLUMN IF NOT EXISTS correo_asunto varchar(500);

-- CHECK: origen_carga IS NULL OR IN ('manual','correo')
-- CHECK: (origen_carga = 'correo') OR (correo_remitente IS NULL AND correo_asunto IS NULL)
```

Filas históricas: `origen_carga` NULL → UI las trata como «Carga manual».

### Alternativa descartada (schema origen)

- **Hija `flito_comprobantes_correo`:** JOIN obligatorio en cola; 1:1 sin lifecycle propio.
- **`jsonb metadata`:** filtro «solo correo» y proyección tipada peores; PII menos auditable.

---

## Contrato de endpoints

Base: `/api/flito/outlook`. Todas con `authMiddleware` + `exigirFuncion` salvo el **callback** OAuth (comentado como excepción: autentica por `state`).

| Método | Ruta | Permiso | Cuerpo / query | Respuesta |
|---|---|---|---|---|
| `GET` | `/conexion` | `…ver` | — | Conexión propia o `null` (sin tokens) + `entorno { configurado, entornoCompleto, ingestaActiva, conectable }` (D10) |
| `GET` | `/config` | `…configurar` | — | Configuración global (Client ID, Tenant ID, ingesta activa); sin secretos (D10) |
| `PUT` | `/config` | `…configurar` | Client ID, Tenant ID, ingesta activa | Configuración global actualizada; cambiar Client ID/Tenant ID pausa las conexiones activas (D10) |
| `POST` | `/oauth/iniciar` | `…conectar` | — | `{ url }` |
| `GET` | `/oauth/callback` | state Redis | `code`, `state` | 302 SPA |
| `POST` | `/desconectar` | `…desconectar` | — | 204; borra tokens; `desconectada` |
| `PATCH` | `/conexion` | `…editar_propia` | `{ intervaloMinutos? }` | Conexión |
| `GET` | `/remitentes` | `…ver` | — | Lista propia |
| `PUT` | `/remitentes` | `…editar_propia` | `{ patrones: string[] }` | Lista |
| `GET` | `/admin/conexiones` | admin + ver | — | Lista sin tokens (PII mailbox con `logPiiAccess`) |
| `PUT` | `/admin/conexiones/:id/remitentes` | admin (`editar_ajena`) | `{ patrones }` | Lista |

**Filtros cola Comprobantes (delta):** `POST /api/flito/comprobantes/buscar` body opcional `origenCarga?: 'manual'|'correo'`. Remitente/asunto en DTO de lista/detalle; proyección → `logPiiAccess`.

**Errores propios (clases `*Error` del módulo):** `OutlookNoConfiguradoError` (503, falta Client ID/Tenant ID en la config global, o `OUTLOOK_CLIENT_SECRET` / `OUTLOOK_ENC_KEY` / `OUTLOOK_REDIRECT_URI` en env: fail cerrado), `OutlookStateInvalidoError` (400), `OutlookAuthRevocadaError` (409 al forzar poll), validación Zod 400.

---

## OAuth / Entra

### App registration (checklist para David — ver sección final)

- Tipo: **Web** (confidential client) — single-tenant FLIT o multi si aplica.
- Permisos **delegados:** `Mail.Read`, `openid`, `profile`, `offline_access` (refresh).
- **No** Application permissions de Mail en v1.
- Redirect URIs (exactos):
  - DEV API: `https://api.dev.operaciones.flitsas.online/api/flito/outlook/oauth/callback`
  - Local (si smoke): `http://localhost:<API_PORT>/api/flito/outlook/oauth/callback`
- Secrets (env): `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_ENC_KEY` (64 hex), `OUTLOOK_REDIRECT_URI` — en **flit-gitops** sealed-secrets (DEV/QA); nunca en repo.
- Client ID y Tenant ID **no son secretos**: se capturan en la UI (config global, ADR-0066 D10), no en env.
- SPA no lleva secret; solo recibe el 302 final.

### Flujo elegido vs popup

| | Redirect API (elegido) | Popup SPA |
|---|---|---|
| Secret | Solo servidor | Riesgo si se intercambia en front |
| UX | Navegación completa | Menos disruptivo |
| CSRF | `state` Redis | `state` + postMessage frágil |
| Esfuerzo | S–M (molde claro) | M (popup blockers, orígenes) |

---

## Cron / ingesta

```
OUTLOOK_INGESTA_TICK_MS=60000   # env; default 60s; min 10s max 1h
```

El kill-switch **no es env** (enmienda 2026-12-17, ADR-0066 D10): es la columna de ingesta activa de `flito_outlook_config`, que el cron lee en cada tick. `OUTLOOK_INGESTA_CRON` ya no se lee. Apagada por defecto (la BD arranca vacía).

1. `startOutlookIngestaCron()` en `server.ts` (junto a informes/envio-soportes).
2. Latido: leer la config global; si la ingesta está apagada o el entorno incompleto (falta Client ID/Tenant ID, `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_ENC_KEY` o `OUTLOOK_REDIRECT_URI`) → noop; si no → `withLock('flito-outlook-ingesta', TTL)`.
3. Selección: `estado = 'activa'` y (`last_poll_at IS NULL` OR `last_poll_at + intervalo_minutos * interval '1 minute' <= now()`).
4. Query Graph (concepto): Inbox, `$filter` por `from/emailAddress/address` ∈ permitidos **o** filtro en memoria tras listar (si Graph no expresa dominio `@x` bien); `receivedDateTime ge historico_desde` la primera vez / `ge last_poll_at` después; `$select` mínimo; `$expand=attachments` o segunda llamada.
5. Por mensaje: sin PDF con cabecera `%PDF-` → skip (sin fila cola). Tope 5 PDF por lote (`cargarLote`); si hay más → varios `loteId` (mismo `messageId`, distintos attachments en idempotencia).
6. Ctx: `{ userId: conexion.usuario_id, username, role }` del dueño (lectura users).
7. Tras éxito: marcar procesados **antes** o en la misma tx lógica que el INSERT de comprobantes (si `cargarLote` falla a mitad, no marcar attachments no persistidos).
8. Auth rota: `pausada_auth` + `last_error_code`; UI banner. Sin email. Sin fila nueva en `flito_avisos_usuario` en v1 (CHECK de tipos cerrado; el `estado` de la conexión **es** el aviso persistente). Campanita tipificada = mejora futura con migración de CHECK.

### Default de frecuencia

- **Mínimo cerrado:** 5 minutos (Zod + CHECK).
- **Default propuesto:** **15 minutos** (equilibrio Graph throttling vs frescura operativa).
- UI: input numérico ≥ 5; copy «Mínimo 5 minutos».

---

## Extensión de `cargarLote` (sin romper manual)

Firma actual:

```ts
cargarLote(archivos: ArchivoCargado[], loteId: string, ctx: ComprobanteCtx)
```

Propuesta:

```ts
export type MetaCargaComprobante = {
  origenCarga: 'correo';
  correoRemitente: string;
  correoAsunto: string;
};

cargarLote(
  archivos: ArchivoCargado[],
  loteId: string,
  ctx: ComprobanteCtx,
  meta?: MetaCargaComprobante,
)
```

- Ruta HTTP `POST /comprobantes`: sin `meta` (o `origenCarga: 'manual'` explícito si se prefiere rellenar columna). Sigue admitiendo JPEG/PNG/WebP.
- Motor Outlook: solo buffers PDF; pasa `meta` completo.
- `persistir()` escribe las tres columnas cuando hay `meta`.
- **No** post-update por IDs: evita carrera y comprobantes «huérfanos» de origen si el proceso cae entre INSERT y UPDATE.

---

## Seguridad / PII (Ley 1581)

| Dato | Tratamiento |
|---|---|
| Refresh/access token | Cifrado `OUTLOOK_ENC_KEY`; nunca logs; disconnect = delete |
| `mailbox_upn`, remitente, asunto | Cuasi-PII / PII: body/DTO, no URL; `logPiiAccess` al proyectar; redact en logs |
| `graph_message_id` | Opaco; OK en logs internos sin cuerpo del mail |
| Contenido PDF | Igual que carga manual (S3 + OCR); sin loguear extracción |
| Rate limit | `rateLimiter` en `/oauth/iniciar` y callback |
| multer | N/A en Outlook (buffers Graph); validación cabecera `%PDF-` + tope 15 MiB igual que carga |

Roles: solo `USER_ROLES`; **no** inventar rol `operaciones`.

---

## Permisos

### PageSlug

```ts
flito_comprobantes_outlook: 'Finanzas — Comprobantes desde Outlook'
```

Grupo Finanzas (junto a `flito_comprobantes`). Ruta SPA: `/flito/comprobantes/outlook` (o `/flito/outlook`), `lazy()` + `hasPage` en `App.tsx`.

### Acciones (árbol)

| Clave | Nombre | Quién |
|---|---|---|
| `conectar` | Conectar Outlook | Dueño |
| `desconectar` | Desconectar | Dueño |
| `editar_propia` | Editar frecuencia y remitentes propios | Dueño |
| `ver` | Ver estado de la conexión | Dueño (+ admin lista) |
| `editar_ajena` | Editar remitentes de otra conexión | Solo admin (o repartible) |
| `configurar` | Configuración global de la ingesta (Client ID, Tenant ID, encendido) | Hoy solo admin; clave completa `accion.comprobantes_outlook.configurar` (ADR-0066 D10) |

Migración de permisos: seed del ítem + acciones (molde `0372_permisos_envio_soportes_ajustes.sql` / `0375_permiso_registrar_soportes_manual.sql`). Fixture tests API al añadir `exigirFuncion`.

Default de rol: **no** en `financiera` por defecto hasta que Operaciones lo pida; admin lo reparte. (Pendiente «sí» si se quiere default en algún rol.)

---

## UX superficies (alto nivel — detalle `adiris`)

1. **Página «Comprobantes desde Outlook»** (kit `flit/`): estado conexión (activa / pausada — reconectar / desconectada), botón Conectar/Reconectar/Desconectar, intervalo (min), lista remitentes (chips + agregar email o `@dominio`), aviso persistente si `pausada_auth`.
2. **Cola Comprobantes:** columna/chip «Origen: Correo» | «Manual»; tooltip o celdas remitente/asunto (PII); filtro origen en buscar.
3. **Admin:** listado de conexiones ajenas + editar remitentes (sin ver tokens).
4. **4 estados** en la página nueva: cargando / error+reintento / vacío (sin conexión) / lleno.
5. **Sin** email de aviso; el banner en esta página (y opcionalmente un aviso compacto al entrar a Comprobantes si la propia conexión está pausada) cumple el AC.

Wireframes + maqueta HTML: **adiris full** cuando se abran Features (no ahora).

---

## Plan de migraciones

Orden lógico (archivos al integrar; nombres tip):

1. `NNNN_flito_outlook_conexiones.sql` — tablas conexión + remitentes + idempotencia + CHECKs/índices.
2. `NNNN_flito_comprobantes_origen_correo.sql` — 3 columnas + CHECKs (idempotente `IF NOT EXISTS`).
3. `NNNN_permisos_outlook_ingesta.sql` — PageSlug + funciones + (opcional) grant admin.

Aplicar **el SQL nuevo dos veces** en BD local ya migrada (P6). Schema Drizzle alineado en el mismo PR contract-first.

Env / gitops (no migración): `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_REDIRECT_URI`, `OUTLOOK_ENC_KEY`, `OUTLOOK_INGESTA_TICK_MS`. Client ID, Tenant ID y kill-switch van en la tabla singleton `flito_outlook_config` (migración 0381, enmienda ADR-0066 D10), no en env.

---

## Impacto en shared-types

- `PageSlug` + `PAGES` + grupo Finanzas.
- Árbol `permisos-arbol/finanzas.ts`.
- `ComprobanteListaDto` / detalle: `origenCarga`, `correoRemitente?`, `correoAsunto?`.
- `BuscarComprobantesBodyDto`: filtro `origenCarga?`.
- Tipos DTOs conexión/remitentes Outlook (paquete o módulo types).
- Constantes: `ORIGEN_CARGA_COMPROBANTE`, labels.
- Grep obligatorio de usos en `apps/web` al tocar tipos de comprobantes.

---

## Archivos a crear/modificar (lista exacta)

### Crear

| Path |
|---|
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.routes.ts` |
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.ts` |
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.ts` |
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.graph.ts` |
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cron.ts` |
| `apps/api/src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cifrado.ts` |
| `apps/api/src/db/schema/flito-outlook-ingesta.ts` |
| `apps/api/src/db/migrations/NNNN_flito_outlook_*.sql` (3 archivos) |
| `apps/api/__tests__/…` (tests P1 por WI futuro) |
| `apps/web/src/pages/FlitoComprobantesOutlook.tsx` (nombre final con adiris) |
| `packages/shared-types/src/flito-outlook-ingesta.ts` (o sección en comprobantes) |
| `docs/adr/ADR-0066-…` · este diseño |

### Modificar

| Path | Delta |
|---|---|
| `apps/api/src/db/schema/flito-comprobantes.ts` | 3 columnas |
| `apps/api/src/db/schema.ts` | re-export |
| `apps/api/src/modules/flito-comprobantes/flito-comprobantes.carga.ts` | `meta?` |
| `apps/api/src/modules/flito-comprobantes/flito-comprobantes.service.ts` | listar/detalle/buscar origen |
| `apps/api/src/modules/flito-comprobantes/flito-comprobantes.routes.ts` | filtro body |
| `apps/api/src/shared/utils/crypto.ts` | `encryptOutlookSecret` / load key |
| `apps/api/src/config/env.ts` | vars Outlook (secret, enc key, redirect, tick); Client ID/Tenant ID/kill-switch en `flito_outlook_config` (D10) |
| `apps/api/src/server.ts` | montaje rutas + start/stop cron |
| `apps/api/src/shared/utils/pii-columnas.ts` | FUERA_DE_ALCANCE tokens; catálogo remitente/asunto si aplica |
| `packages/shared-types/src/permissions.ts` | PageSlug |
| `packages/shared-types/src/permisos-arbol/finanzas.ts` | ítem + acciones |
| `packages/shared-types/src/flito-comprobantes.ts` | DTO origen |
| `apps/web/src/App.tsx` | lazy route |
| `apps/web/src/pages/FlitoComprobantes.tsx` | columna/filtro origen |
| `apps/web/src/lib/api.ts` | helpers Outlook |
| `apps/api/.env.example` | vars documentadas |
| `contracts/openapi/…` | vía `contrato:generar` tras rutas |

**No tocar:** `flito-envio-soportes/**`, Drive/Google, módulos legacy sin prefijo.

---

## Notas operativas por agente

| Agente | Nota |
|---|---|
| **adiris** | **full** cuando existan Features: página conexión + delta cola. Hoy **omit** (solo diseño). Mockup kit `flit/` + captura Playwright MCP; «ok» humano antes de jiwoon. |
| **danny** | Contract-first: schema + migración + shared-types + stubs rutas; luego oauth/graph/cron/`cargarLote` meta. Tests P1 del WI. ESM `.js` imports. |
| **jiwoon** | Tras adiris: página + columna origen; 4 estados; sin `fetch` suelto. |
| **william** | Diff: OAuth, tokens, PII remitente/asunto, rate limit, env secrets. |
| **albert** | Diff schema/migraciones; P6 idempotencia SQL. |
| **max** | Matriz AC→TC cuando haya HUs; mutantes solo si lógica condicional (filtro remitente, idempotencia). |
| **tech-lead** | Features/HUs **solo** cuando David lo autorice (HARD-STOP vigente). |

### Reparto sugerido de Features (borrador; no crear aún)

1. Contract + OAuth + conexión/remitentes (sin cron).
2. Cron + Graph + `cargarLote` meta + idempotencia.
3. UI conexión + columna/filtro cola + admin remitentes ajenos.

---

## Riesgos abiertos

| Riesgo | Mitigación |
|---|---|
| Consentimiento admin Entra bloquea DEV | Checklist David; cuenta de prueba |
| Graph `$filter` de dominio `@x` limitado | Filtro en memoria + documentar |
| Throttling 429 | Backoff; intervalo default 15; no pausar |
| Refresh revocado sin que el usuario lo sepa | `pausada_auth` + banner |
| Duplicados si falla entre persistir y marcar idempotencia | Orden: persistir → marcar; dedup hash soporte como red |
| Secret Entra en chat/logs | Solo gitops; william gate |
| Scope creep buzón compartido / JPEG | Fuera de alcance; preguntar |

---

## Fuera de alcance

- Buzón compartido / Application Mail.Read.
- `Mail.ReadWrite`, carpetas Procesados/Con error, carpeta ≠ Inbox.
- JPEG/PNG por correo; enlaces; cuerpo sin adjunto.
- Aviso por email al vencer auth.
- PDN (solo tras evidencias DEV).
- Unificar con #14712 / Drive.
- Features/HUs/Bugs (hasta «sí» de David).
- Dependencia `@azure/msal-node` en v1.

---

## Checklist Entra ID (David)

**Guía paso a paso (portal Entra + variables):** [`docs/ops/guia-entra-outlook-comprobantes.md`](../ops/guia-entra-outlook-comprobantes.md).  
**Guía del usuario en FLITO (borrador ficha Dr. Flit):** [`docs/ux/borrador-ayuda-flito-comprobantes-outlook.md`](../ux/borrador-ayuda-flito-comprobantes-outlook.md).

Copiar/pegar operativo; no escribe secretos en el repo.

- [ ] App registration en tenant FLIT (anotar **Application/Client ID** y **Tenant ID**).
- [ ] Plataforma **Web**; redirect URI DEV API (ver arriba); local si aplica.
- [ ] Permisos delegados: `Mail.Read`, `openid`, `profile`, `offline_access`.
- [ ] Grant admin consent si el tenant lo exige.
- [ ] Client secret (o certificado) → solo sealed-secrets / `.env` local; rotación anotada.
- [ ] Cuenta de prueba Outlook (buzón real) para smoke DEV.
- [ ] Confirmar single-tenant vs multi-tenant.
- [ ] Provisionar en flit-gitops DEV solo: `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_REDIRECT_URI`, `OUTLOOK_ENC_KEY` (64 hex).
- [ ] Capturar Client ID y Tenant ID y encender la ingesta en la UI (bloque «Configuración global de la ingesta», como admin), cuando toque. Ver la guía de ops.
- [ ] Validar redirect exacto (trailing slash / http vs https) antes del primer `oauth/iniciar`.

---

## Decisiones tomadas vs pendientes de «sí» humano

### Tomadas en este diseño (propuestas ADR; no «Aceptado»)

1. Módulo `flito-outlook-ingesta` separado de #14712.
2. Columnas origen en `flito_comprobantes`.
3. `meta?` en `cargarLote`.
4. Tabla idempotencia message+attachment.
5. `OUTLOOK_ENC_KEY`.
6. OAuth redirect API + state Redis.
7. Cron kill-switch + withLock + intervalo por conexión (kill-switch en BD desde la enmienda D10, 2026-12-17).
8. PageSlug `flito_comprobantes_outlook`.
9. Default frecuencia **15** min.
10. Graph vía `fetch` (sin SDK Azure v1).
11. Aviso auth = `estado` + UI (sin `flito_avisos_usuario` v1).

### Confirmaciones humanas (cerradas 2026-12-17)

| Tema | Decisión |
|---|---|
| ADR-0066 D1–D9 | **Aceptado** (David) |
| Default frecuencia | **15 min** (D7) |
| PageSlug | `flito_comprobantes_outlook` (D8) |
| OAuth | Redirect API, no popup (D6) |
| Cifrado tokens | `OUTLOOK_ENC_KEY` dedicada (D5) — confirmada 2026-12-17 (no reusar RNDC/PII); provisionar en gitops DEV |
| UX §8 | Cerrado (maqueta kit vivo) |
| Features/HUs | **No** — se trabaja sobre la Épica #15147 |
| Implementación | Handoff a **Claude** cuando David lo pida |

### Pendiente operativo (no bloquea aceptación del ADR)

1. Checklist Entra ID (David): app, `Mail.Read`, redirect URI DEV.
2. Provisionar `OUTLOOK_ENC_KEY` (+ `OUTLOOK_CLIENT_SECRET` y `OUTLOOK_REDIRECT_URI`) en `flit-gitops` DEV. Client ID y Tenant ID se capturan en la UI (D10).
3. Default del PageSlug en roles: reparación manual salvo que se decida en impl.

---

## HANDOFF

```
HANDOFF
  Modo: full
  Resultado: OK — ADR-0066 Aceptado (David, 2026-12-17)
  Decisión: Opción 1 — flito-outlook-ingesta + columnas origen + OUTLOOK_ENC_KEY + OAuth redirect API
  ADR: docs/adr/ADR-0066-flito-ingesta-outlook-comprobantes.md (Aceptado)
  Diseño: docs/diseno/epica-15147-ingesta-outlook-comprobantes.md
  UX: docs/ux/epica-15147-comprobantes-outlook.md (§8 OK)
  Siguiente: Entra (David) · al codear → handoff Claude sobre Épica #15147 (sin Features/HUs)
  Pendiente operativo: Entra + OUTLOOK_ENC_KEY en gitops DEV
```
