# ADR-0066 — Ingesta de comprobantes desde Outlook: módulo propio, OAuth delegado, columnas de origen y llave dedicada

- **Estado:** Aceptado — David Chica, Líder Técnico, 2026-12-17 («Acepto el adr»). D1–D9 sin cambios en su texto original; **D10** (misma fecha) enmienda D7 y la parte de configuración de D5/D6: ver abajo.
- **Fecha:** 2026-12-17
- **Work item:** Épica ADO #15147 «[ Operaciones ] Ingesta automática de comprobantes desde Outlook». **Sin Features/HUs** en este paso (pedido explícito del humano).
- **Supersedes:** ninguno.
- **Relacionado:**
  - ADR-0018 — comprobantes universales / `cargarLote`.
  - ADR-0002 / ADR-0059 D2 — keyspaces dedicados para credenciales (no mezclar con PII ni con RNDC).
  - ADR-0023 / ADR-0025 — PageSlug y acciones granulares.
  - ADR-0060 — envío de soportes por SMTP (**salida**); este ADR es **entrada** por Graph; módulos separados.
  - Diseño: [`docs/diseno/epica-15147-ingesta-outlook-comprobantes.md`](../diseno/epica-15147-ingesta-outlook-comprobantes.md).
- **Módulos:** nuevo `flito-outlook-ingesta`; toca `flito-comprobantes` (firma opcional de `cargarLote` + 3 columnas), `crypto`/`env`, permisos, web (página nueva + columna en cola). **No** mezcla con `flito-envio-soportes` ni con Drive/Google.

## Contexto

Operaciones descarga PDF de Outlook y los vuelve a subir a Comprobantes. La Épica pide que cada usuario conecte **su** buzón (OAuth delegado, `Mail.Read`), FLITO lea Inbox filtrando remitentes, tome solo PDF y los entregue a `cargarLote`, con idempotencia en FLITO (sin mover correos). Distinto de #14712 (SMTP de salida).

## Decisiones

### D1. Módulo nuevo `flito-outlook-ingesta` (no ensanchar envío ni Drive)

Montaje `/api/flito/outlook`. Habla con Graph (HTTP nativo), `cargarLote` y el keyring. No reutiliza `flito-envio-soportes` (SMTP), ni la cuenta de servicio de Google Drive (`GOOGLE_DRIVE_KEY_PATH`).

### D2. Origen en cola: tres columnas en `flito_comprobantes` (no hija, no jsonb)

| Columna | Tipo | Semántica |
|---|---|---|
| `origen_carga` | `varchar(20)` NULL | `'manual'` \| `'correo'`; NULL = filas pre-migración (tratar como manual en UI) |
| `correo_remitente` | `varchar(320)` NULL | Solo si `origen_carga = 'correo'` |
| `correo_asunto` | `varchar(500)` NULL | Solo si `origen_carga = 'correo'` |

CHECK: si origen ≠ `'correo'` entonces remitente/asunto NULL. Índice parcial opcional `(origen_carga)` where correo. PII: lectura que proyecte remitente/asunto → `logPiiAccess`; nunca en URL/logs en claro.

**Descartadas:** tabla hija 1:1 (JOIN en cada listado sin ganancia); `jsonb` metadata (filtro/índice peores, contrato opaco).

### D3. Extensión de `cargarLote`: metadata opcional en la firma

```ts
cargarLote(archivos, loteId, ctx, meta?: { origenCarga: 'correo'; correoRemitente: string; correoAsunto: string })
```

Sin `meta` → comportamiento idéntico a hoy (imágenes admitidas; `origen_carga` queda NULL o se escribe `'manual'` en la ruta HTTP de carga). Con `meta` desde el motor de ingesta → INSERT con las tres columnas. La capa de ingesta filtra PDF **antes** de llamar; `contentTypePorCabecera` no se endurece a solo-PDF.

### D4. Idempotencia: tabla `flito_outlook_mensajes_procesados`

Único `(conexion_id, graph_message_id, attachment_id)`. Guarda `content_hash` (sha256) y `comprobante_id`/`lote_id` opcionales. El dedup de `flito_soportes.hash` sigue como red de seguridad. **No** se mueven ni marcan mensajes en Outlook (`Mail.Read`).

### D5. Tokens OAuth: keyspace `OUTLOOK_ENC_KEY` (patrón MFA/FLIT2)

AES-256-GCM, `CipherBundle`, AAD `flito_outlook_conexiones|refresh_token|<userId>|<aadNonce>|<v>`. Fail closed si falta la llave (503 en conectar; cron no toca esa conexión). **No** `encryptSecret`/`RNDC_ENC_KEY` (amplía radio de una llave de integración). Credencial → `FUERA_DE_ALCANCE` en `pii-columnas.ts`.

### D6. OAuth: Authorization Code + redirect en el API (cliente confidencial)

1. `POST …/oauth/iniciar` (auth + permiso) → `{ url }` con `state` opaco en Redis (TTL corto, ata `userId`).
2. Browser → Entra → `GET …/oauth/callback?code&state` (**sin** JWT de sesión; valida `state`).
3. API intercambia `code` + `client_secret`, cifra refresh, upsert conexión, redirect 302 a SPA (`/flito/comprobantes/outlook?conectado=1`).

**Descartado:** popup SPA que recibe el code (expone el intercambio al front o fuerza cliente público). PKCE opcional como endurecimiento futuro; v1 con state + confidential client basta.

### D7. Cron: kill-switch env + `withLock` + intervalo por conexión

- `OUTLOOK_INGESTA_CRON` (apagado si falta) + `OUTLOOK_INGESTA_TICK_MS` (default 60 s).
- Latido bajo `withLock('flito-outlook-ingesta', …)`.
- Por conexión `activa`: si `now - last_poll_at >= intervalo_minutos` → poll; default **15** min, mínimo **5** (Zod + CHECK).
- Auth 401/invalid_grant → `estado = 'pausada_auth'`; no reconsultar hasta reconectar. 429/5xx → reintento sin pausar.
- Histórico: al conectar, watermark = `now - 7 días`; luego solo `receivedDateTime` / delta posteriores a `last_poll_at` (o cursor delta si se adopta).

### D8. PageSlug `flito_comprobantes_outlook`

Grupo Finanzas, junto a `flito_comprobantes`. Acciones: `conectar`, `desconectar`, `editar_propia`, `ver`. Admin (`requireRole('admin')` o acción `editar_ajena`): editar remitentes de cualquier conexión. Quien no tiene el slug no ve la ruta ni puede autorizar.

### D9. Dependencia Graph: HTTP nativo (`fetch`), sin `@azure/*` / MSAL en v1

Barra alta de deps nuevas (`AGENTS.md`). Token endpoint + Graph REST con `fetch`. Revisar si el volumen lo exige más adelante.

### D10. Enmienda 2026-12-17: Client ID, Tenant ID y kill-switch pasan de env a configuración global en BD

**Contexto.** D7 dejó el kill-switch en env (`OUTLOOK_INGESTA_CRON`) y D5/D6 asumieron `OUTLOOK_CLIENT_ID` y `OUTLOOK_TENANT_ID` en sealed-secrets junto al secreto. Cambiar cualquiera de los tres exigía un commit en `flit-gitops` y un rollout, y el admin de Operaciones, que es quien conoce la app de Entra y decide cuándo encender la ingesta, no podía hacerlo. Client ID y Tenant ID **no son secretos** (aparecen en la URL de autorización que ve el navegador); el secreto real es `OUTLOOK_CLIENT_SECRET`.

**Decisión** (David Chica, 2026-12-17).

| Dato | Antes | Ahora |
|---|---|---|
| `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID` | env / sealed-secrets | Tabla singleton `flito_outlook_config` (migración 0381), editable en la UI |
| `OUTLOOK_INGESTA_CRON` (kill-switch) | env | Columna de activación de la misma tabla; el cron la lee **en cada tick** |
| `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_ENC_KEY`, `OUTLOOK_REDIRECT_URI` | env / sealed-secrets | **Sin cambio**: siguen solo en env/sealed-secrets |
| `OUTLOOK_INGESTA_TICK_MS` | env | **Sin cambio** |

- **Un solo juego global por ambiente**, no por compañía.
- API: `GET/PUT /api/flito/outlook/config`; `GET /api/flito/outlook/conexion` devuelve además `entorno { configurado, entornoCompleto, ingestaActiva, conectable }`.
- UI: bloque «Configuración global de la ingesta» en `/flito/comprobantes/outlook`, bajo el permiso `accion.comprobantes_outlook.configurar` (hoy solo `admin`).
- Efecto del kill-switch: el cron consulta la BD en cada tick (≈60 s con `OUTLOOK_INGESTA_TICK_MS` por defecto), así que apagar o encender no requiere redeploy y tarda como máximo un tick.
- Fail cerrado: si falta Client ID, Tenant ID, `OUTLOOK_CLIENT_SECRET`, `OUTLOOK_ENC_KEY` o `OUTLOOK_REDIRECT_URI`, conectar responde 503 y el cron no consulta. `entornoCompleto` y `conectable` reflejan ese estado para la UI.
- Las variables `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID` y `OUTLOOK_INGESTA_CRON` **ya no se leen**: si un ambiente las trae se ignoran. Quitarlas de `flit-gitops` es opcional pero recomendable para no sugerir que mandan.
- Primera vez tras el despliegue: la tabla arranca vacía y con la ingesta **apagada**; el admin captura Client ID y Tenant ID y enciende la ingesta en la UI.

**Descartado:** mantener las tres en env (mismo cuello de botella operativo); configuración por compañía (la app de Entra y el tenant son de la organización, no de cada compañía; multiplicaría el estado sin caso de uso); guardar también el secret en BD (ampliaría el radio de `OUTLOOK_ENC_KEY` y de la tabla; el secreto sigue en sealed-secrets).

**Consecuencias.**

- (+) Operaciones enciende, apaga y corrige la app sin tocar `flit-gitops`.
- (−) **Cambiar Client ID o Tenant ID con conexiones activas invalida sus refresh tokens** (emitidos para otra app/tenant): esas conexiones pasan a `pausada_auth` y cada persona debe reconectar su Outlook. La UI debe avisarlo antes de guardar.
- (−) El estado de la ingesta deja de verse en el manifiesto de gitops; la fuente de verdad es la BD de cada ambiente (DEV, QA y PDN tienen su propio registro).
- (−) Una tabla más y una acción de permiso nueva; el cambio de config debe auditarse como el resto de mutaciones administrativas.

## Alternativas consideradas (resumen)

| Tema | Elegida | Descartada |
|---|---|---|
| Origen | Columnas | Hija / jsonb |
| Tokens | `OUTLOOK_ENC_KEY` | `encryptSecret` / PII |
| OAuth | Redirect API | Popup SPA |
| Graph SDK | `fetch` | `@microsoft/microsoft-graph-client` |
| Aviso auth | `estado` en conexión + banner UI | Email; tipificar `flito_avisos_usuario` en v1 (opcional post) |

## Consecuencias

- (+) Separación clara entrada (15147) vs salida (14712).
- (+) `cargarLote` sigue admitiendo imágenes en carga manual.
- (+) Mínimo privilegio en cifrado de refresh tokens.
- (−) Provisionar `OUTLOOK_ENC_KEY` + app Entra + sealed-secrets en DEV antes del smoke.
- (−) Tres columnas + 3 tablas nuevas + PageSlug + cron; gates `william` + `albert` obligatorios.
- Obliga: migraciones SQL a mano (siguiente `NNNN` al integrar; hoy tip ~0377+); **nunca** `drizzle-kit generate`.
