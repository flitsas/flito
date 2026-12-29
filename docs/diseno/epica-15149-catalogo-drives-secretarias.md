# Diseño — Épica #15149 «Catálogo de Drives de secretarías (Google Drive y OneDrive)»

**Estado:** ADR-0067 **Aceptado** (2026-12-17). UX §8 pendiente de «ok» humano a la maqueta.  
**Work item:** [Épica ADO #15149](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15149) — New · AssignedTo David · Backlog.  
**HARD-STOP humano:** **no** crear Features / User Stories / Bugs; diseño e implementación cuelgan **solo de la Épica**.  
**ADR:** [`docs/adr/ADR-0067-flito-catalogo-drives-secretarias.md`](../adr/ADR-0067-flito-catalogo-drives-secretarias.md) (`Aceptado`).  
**Intake:** [`docs/diseno/intake-catalogo-drives-secretarias.md`](./intake-catalogo-drives-secretarias.md) (D1–D9).  
**Ops:** [`docs/ops/guia-drives-secretarias.md`](../ops/guia-drives-secretarias.md).  
**Módulos:** nuevo `flito-drives-secretarias` + generalización de `flito-derechos-drive` + enganche a `flito-impuestos` (`cargarRecibos` / `conciliar` → `cobrarPagoImpuesto`). **No** mezcla con Outlook (#15147) ni con `flito-envio-soportes`.  
**Superada en parte (ADR-0067 D13, 2026-12-18):** Derechos Medellín conserva su lectura de OneDrive SITTI por sesión (Épica #15156); el catálogo no siembra Medellín ni sustituye la fachada de derechos. H4, H7 y «Migración Medellín» ya no aplican.  
**Primera entrega:** DEV. Mix objetivo: **2 OneDrive + 1 Google**; **ambos adapters en la misma entrega**.

---

## Contexto

Varias secretarías publican PDFs de soportes (derechos e impuestos) en una carpeta compartida. Hoy solo Medellín está cableado:

| Hoy | Problema |
|---|---|
| `ORGANISMO_DRIVE = '05001'` hardcode | No hay segunda secretaría sin tocar código |
| `GOOGLE_DRIVE_FOLDER_ID` en env | Alta de carpeta = redeploy / gitops |
| Solo Google; solo derechos | Medellín pasa a OneDrive; impuestos sin canal Drive |
| Cron `DRIVE_DERECHOS_CRON_*` | Una sola carpeta; sin switch por conexión |

El pedido (Modelo A): **catálogo en FLITO**; la secretaría **comparte** la carpeta con la identidad de servicio de FLITO; Operaciones da de alta filas sin OAuth por usuario ni env por Drive.

**Distinto de Épica #15147 (Outlook):** canal carpeta compartida + identidad de servicio / app-only; **no** OAuth delegado `Mail.Read`; **no** reutilizar `OUTLOOK_*` ni el flujo «Conectar Outlook». ADR-0066 es **anti-molde** de auth (sí útil como molde de cron/`withLock`/PageSlug).

### Decisiones cerradas (intake — no reabrir)

| # | Decisión |
|---|---|
| D1 | Modelo A: catálogo + share; sin OAuth usuario |
| D2 | Asociar trámite + bolsa; OCR clasifica derecho/impuesto (sin selector en conexión; ADR D10) |
| D3 | Sin env por Drive; identidades globales una vez |
| D4 | Solo PDF v1; manual + automático |
| D5 | Una carpeta por conexión |
| D6 | Mix 2 OneDrive + 1 Google; Medellín → OneDrive |
| D7 | Impuestos: PDF suelto **y** consolidado |
| D8 | Pantalla única «Drives y secretarías» |
| D9 | Automático: switch + hora fija **o** intervalo; primer encendido = marcar visto |

### Moldes leídos en el árbol

| Molde | Path | Qué se copia / qué no |
|---|---|---|
| Drive derechos | `flito-derechos-drive.service.ts` | Listar PDF, `procesarArchivoDrive` → `registrarDesdeExtraccion`, `barrerDrive` (primer barrido = OMITIDO), `procesamiento_cuentas` |
| Cron derechos | `flito-derechos-drive.cron.ts` | Kill-switch positivo; latido; **falta** `withLock` (deuda: el nuevo cron sí lo usa) |
| Google SA | `services/googleDrive.ts` | `listFiles` / `downloadFile` + `GOOGLE_DRIVE_KEY_PATH`; **folderId por argumento** (ya no solo env) |
| Impuestos | `flito-recibos.service.ts` | `cargarRecibos` / `conciliar` → `cobrarPagoImpuesto` |
| Procesador PDF | `modules/drive/procesador.service.ts` | `analizarPdfDeDrive` + `separarPorPlaca` (consolidados derechos) |
| Cron + lock | Outlook / informes / envío-soportes | `withLock` + kill-switch env |
| Outlook ADR-0066 | anti-molde | **No** OAuth usuario, **no** refresh cifrado por conexión, **no** `Mail.Read` |
| Permisos derechos Drive | `derechos.drive.*` | Se migran / reconducen al PageSlug nuevo (ver §Permisos) |

---

## Alternativas

### Opción 1 — Módulo `flito-drives-secretarias` + catálogo BD + adapters Google/OneDrive (**recomendada**)

Módulo nuevo montado en `/api/flito/drives-secretarias`: CRUD catálogo, listar/procesar, cron multi-conexión, adapters detrás de una interfaz común. Derechos e impuestos se invocan como **pipelines** reutilizando servicios existentes (`registrarDesdeExtraccion`, `cargarRecibos`/`conciliar`). La UI de derechos «pestaña Drive» queda delgada (redirect o proxy) hacia la pantalla única.

| | |
|---|---|
| **Pros** | Cumple D1–D9; ambos proveedores en una entrega; alta sin redeploy; OCR/bolsa sin duplicar lógica de negocio; aislamiento claro vs Outlook |
| **Contras** | Módulo + tablas + PageSlug + Entra OneDrive + migración Medellín; deprecar env `GOOGLE_DRIVE_FOLDER_ID` |
| **Esfuerzo** | L (Épica sin Features: un PR o 2 bloques contract→backend→UI) |
| **Riesgos** | Consent multi-tenant OneDrive; coste OCR si automático mal configurado; consolidado impuestos |

### Opción 2 — Solo generalizar `flito-derechos-drive` (tabla mínima + Google)

Ampliar el servicio actual con `organismo`/`folderId` en BD; OneDrive e impuestos «después».

| | |
|---|---|
| **Pros** | Diff más chico al inicio |
| **Contras** | Viola D6 (ambos adapters críticos) y D2/D7 (impuestos); Medellín OneDrive queda fuera |
| **Esfuerzo** | M falso (retrabajo inmediato) |
| **Riesgos** | Segunda Épica casi idéntica |

**Descartada** (alcance cerrado: ambos adapters + impuestos en la misma entrega).

### Opción 3 — OAuth por conexión (Modelo B, estilo Outlook)

Cada secretaría «Conectar Drive» con tokens en BD.

| | |
|---|---|
| **Pros** | Cubre Drives que no pueden share a SA |
| **Contras** | Contradice D1; tokens/PII; ops más compleja; no es el pedido |
| **Esfuerzo** | L distinto |
| **Riesgos** | Mezclar con #15147 |

**Descartada** (salvo «sí» humano futuro si Option A no cubre un tenant).

---

## Decisión y justificación

**Opción 1.** Habla con:

- Identidades globales (Google SA ya existente; app Entra **Files** app-only, **distinta** de Outlook recomendada).
- Catálogo en BD (IDs de carpeta, organismo, conceptos, automático).
- Pipelines de negocio ya existentes en `flito-derechos` y `flito-impuestos` (bolsa vía `cobrarPagoDerecho` / `cobrarPagoImpuesto`).
- Legacy `drive` (Administración → explorador genérico) **no** se unifica: canal distinto.

### Hallazgos a confirmar en aceptación del ADR

| # | Tema | Propuesta de diseño | ¿«sí» humano? |
|---|---|---|---|
| H1 | PageSlug | `flito_drives_secretarias` en grupo **FLITO (SOAT e Impuestos)** | Confirmar nombre/grupo |
| H2 | App Entra OneDrive | Registration **separada** de Outlook (`ONEDRIVE_*`) | Confirmar vs reusar app |
| H3 | Permisos Graph app-only | Mínimo: `Sites.Selected` si viable; fallback `Files.Read.All` + `Sites.Read.All` | Confirmar mínimo |
| H4 (**superada, D13**) | UI derechos `/drive` | Mantener rutas API como **fachada** → catálogo (Medellín) + deep-link UI a pantalla nueva; no dos crons | Confirmar |
| H5 | Impuestos consolidado | Split por placa (molde derechos) + `cargarRecibos`/`conciliar` por fragmento; suelto = un PDF → `cargarRecibos` | Confirmar |
| H6 | Default automático | Modo `hora_fija` default **09** Bogotá; intervalo mín. **15** min si eligen intervalo | Confirmar números |
| H7 (**superada, D13**) | Seed Medellín | Migración: fila Google desde `GOOGLE_DRIVE_FOLDER_ID` + organismo `05001` + concepto derechos; ops cambia a OneDrive en UI | OK por defecto |

---

## Diagrama de secuencia (Mermaid)

### Alta + Probar acceso

```mermaid
sequenceDiagram
  autonumber
  participant U as SPA Drives y secretarías
  participant A as API /flito/drives-secretarias
  participant DB as PostgreSQL
  participant G as Adapter Google SA
  participant O as Adapter OneDrive Graph

  U->>A: POST /conexiones (organismo, proveedor, ids, conceptos)
  A->>A: Zod + resolver enlace→IDs (OneDrive)
  A->>DB: INSERT flito_drive_conexiones
  A-->>U: conexión

  U->>A: POST /conexiones/:id/probar
  alt proveedor=google
    A->>G: listFiles(folderId) con GOOGLE_DRIVE_KEY_PATH
  else onedrive
    A->>O: client_credentials → list children(itemId)
  end
  A-->>U: { ok, archivosPdf, error? }
```

### Procesar PDF (manual o cron)

```mermaid
sequenceDiagram
  autonumber
  participant C as Cron o SPA
  participant A as flito-drives-secretarias
  participant Ad as Adapter (G|O)
  participant Reg as flito_drive_archivos (idempotencia)
  participant Der as registrarDesdeExtraccion
  participant Imp as cargarRecibos / conciliar
  participant Bol as cobrarPago*

  C->>A: procesar(conexionId, fileId) | barrer(conexion)
  A->>Ad: download PDF
  A->>Reg: ¿ya completado/omitido para (conexion, fileId)?
  alt primer arranque automático
    A->>Reg: INSERT estado=omitido (sin OCR)
  else derechos en conceptos
    A->>Der: buffer + organismoCodigo conexión + origen drive
    Der->>Bol: cobrarPagoDerecho (si aplica)
  else impuestos
    alt consolidado detectado
      A->>A: separarPorPlaca / fragmentos
    end
    A->>Imp: cargarRecibos / conciliar
    Imp->>Bol: cobrarPagoImpuesto
  end
  A->>Reg: completado | error
```

### Cron multi-conexión

```mermaid
sequenceDiagram
  autonumber
  participant T as Tick (p.ej. 60s)
  participant L as withLock
  participant DB as conexiones
  participant A as barrerConexion

  T->>L: acquire flito-drives-secretarias
  alt DRIVES_SECRETARIAS_CRON off o lock perdido
    T-->>T: noop
  else
    T->>DB: automatico=true AND activa AND due (hora|intervalo)
    loop por conexión
      T->>A: barrer (primer encendido = omitir histórico)
      T->>DB: last_poll_at / last_run_day
    end
  end
```

---

## Modelo de datos (Drizzle / SQL)

Numeración: **siguiente libre al integrar** (hoy tip ~`0380+` tras Outlook `0377–0379`). SQL plano a mano; **nunca** `drizzle-kit generate`. Schema nuevo `apps/api/src/db/schema/flito-drives-secretarias.ts` + re-export en `schema.ts`.

### 1) `flito_drive_conexiones` (catálogo)

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `etiqueta` | varchar(120) NOT NULL | Nombre operativo (p.ej. «Medellín derechos») |
| `organismo_codigo` | varchar(5) NOT NULL | DIVIPOLA; FK lógica a organismos |
| `proveedor` | varchar(20) NOT NULL | `'google'` \| `'onedrive'` |
| `modo_acceso` | varchar(32) NOT NULL DEFAULT `'identidad_flito'` | `'identidad_flito'` \| `'credenciales_propias'` (ADR D12) |
| `credenciales_cifradas` | bytea NULL | Blob cifrado (`DRIVES_ENC_KEY`) si propias; **forma distinta por proveedor** |
| `estado` | varchar(20) NOT NULL | `'activa'` \| `'pausada'` \| `'error_acceso'` |
| `google_folder_id` | varchar(128) NULL | Obligatorio si google |
| `onedrive_site_id` | varchar(256) NULL | |
| `onedrive_drive_id` | varchar(128) NULL | |
| `onedrive_item_id` | varchar(128) NULL | Carpeta; obligatorio si onedrive |
| `onedrive_web_url` | text NULL | Enlace pegado (auditoría); no usado para listar |
| `automatico` | boolean NOT NULL DEFAULT false | Switch D9 |
| `auto_modo` | varchar(20) NULL | `'hora_fija'` \| `'intervalo'` si automatico |
| `auto_hora` | smallint NULL | 0–23 Bogotá si hora_fija |
| `auto_intervalo_minutos` | int NULL | ≥ 15, ≤ 1440 si intervalo |
| `auto_arrancado_en` | timestamptz NULL | Primer encendido ya hizo «marcar visto» |
| `last_poll_at` | timestamptz NULL | |
| `last_error_code` | varchar(40) NULL | Sin PII |
| `creado_por_id` / `actualizado_por_id` | int FK users | |
| `creado_en` / `actualizado_en` | timestamptz | |

**CHECKs:**

- `proveedor IN ('google','onedrive')`; `modo_acceso IN ('identidad_flito','credenciales_propias')`.
- Google ⇒ `google_folder_id IS NOT NULL`; OneDrive ⇒ `onedrive_drive_id` + `onedrive_item_id` NOT NULL (`site_id` recomendado).
- `credenciales_propias` ⇒ `credenciales_cifradas IS NOT NULL`; `identidad_flito` ⇒ blob NULL.
- Si `automatico`: `auto_modo` NOT NULL y campos del modo coherentes.
- Único opcional `(organismo_codigo, proveedor, coalesce(google_folder_id,''), coalesce(onedrive_item_id,''))` para evitar duplicar la misma carpeta.

**Sin** columna `conceptos` (ADR D10: OCR clasifica). **Secretos globales** FLITO siguen en env/gitops. **Credenciales propias** (D12) van en `credenciales_cifradas`, payload por proveedor:

| `proveedor` | Payload al cifrar (JSON interno) |
|---|---|
| `onedrive` | `{ tenant_id, client_id, client_secret }` |
| `google` | JSON SA completo (mín. `client_email`, `private_key`; validar `type=service_account`) |

Nunca devolver el payload en listados/GET; solo flag `tiene_credenciales` / «configurada».

### 2) `flito_drive_archivos_procesados` (idempotencia / historial)

Sustituye el uso exclusivo de `procesamiento_cuentas` como índice de «ya visto» multi-conexión. Se **reutiliza** `procesamiento_cuentas` cuando el pipeline de derechos escribe su traza actual; esta tabla es el ledger del catálogo (ambos conceptos).

| Columna | Tipo | Notas |
|---|---|---|
| `id` | bigserial / uuid PK | |
| `conexion_id` | uuid FK CASCADE | |
| `proveedor_file_id` | varchar(128) NOT NULL | Google fileId o Graph itemId |
| `nombre_archivo` | varchar(255) | |
| `concepto` | varchar(20) | `'derechos'` \| `'impuestos'` \| NULL si omitido genérico |
| `estado` | varchar(20) | `procesando` \| `completado` \| `error` \| `omitido` |
| `content_hash` | char(64) NULL | sha256 del PDF (red de seguridad) |
| `procesamiento_cuentas_id` | int NULL FK | Solo derechos si aplica |
| `resultado_resumen` | jsonb NULL | Conteos sin PII cruda |
| `error` | text NULL | |
| `modificado_por` | varchar(255) NULL | Display name Drive |
| `drive_modified_time` | timestamptz NULL | |
| `creado_en` | timestamptz | |

Único `(conexion_id, proveedor_file_id)` para la marca «visto» (completado u omitido). Reproceso manual permitido: nuevo intento actualiza fila o inserta revisión — **recomendación:** UPDATE de la fila + permitir `POST …/procesar` aunque `completado` (como hoy derechos: el hash del recibo evita duplicar negocio).

Índices: `(conexion_id, creado_en DESC)`, `(estado)`.

### 3) Delta `procesamiento_cuentas` (opcional, derechos)

```sql
ALTER TABLE procesamiento_cuentas
  ADD COLUMN IF NOT EXISTS drive_conexion_id uuid NULL
    REFERENCES flito_drive_conexiones(id) ON DELETE SET NULL;
```

Permite trazar el consolidado de derechos al catálogo sin romper filas históricas.

### 4) Arranque automático (D9)

- **Por conexión:** columna `auto_arrancado_en` (no `system_kv` global `flito:drive:barrido:arrancado`).
- Al pasar `automatico` de false→true (o primer tick con automatico y `auto_arrancado_en` NULL): listar PDFs → INSERT `omitido` por cada uno → set `auto_arrancado_en = now()`. **Sin OCR.**
- Apagar y volver a encender: **no** re-omite (ya arrancado); solo procesa fileIds sin fila completado/omitido. Si ops necesita «reset watermark», acción admin explícita (fuera de v1 salvo «sí»).

### Alternativas de schema descartadas

| Idea | Por qué no |
|---|---|
| Env `GOOGLE_DRIVE_FOLDER_ID_*` por municipio | Viola D3 |
| Tokens OAuth por fila | Viola D1 |
| Solo ampliar `procesamiento_cuentas` sin catálogo | No cubre multi-proveedor ni impuestos |
| `jsonb` config opaca en una sola columna | Peor tipado, CHECKs y permisos Graph |

---

## Contrato de endpoints

Base: `/api/flito/drives-secretarias`. Todas con `authMiddleware` + `exigirFuncion` (PageSlug nuevo). Sin endpoints públicos.

| Método | Ruta | Permiso | Notas |
|---|---|---|---|
| `GET` | `/conexiones` | `…ver` | Lista catálogo (sin secretos) |
| `POST` | `/conexiones` | `…gestionar` | Alta; body con organismo, proveedor, ids/enlace, conceptos |
| `PATCH` | `/conexiones/:id` | `…gestionar` | Editar etiqueta, conceptos, IDs, estado pausada |
| `POST` | `/conexiones/:id/probar` | `…gestionar` | Lista hasta N PDF; actualiza `error_acceso` si falla |
| `POST` | `/conexiones/:id/resolver-enlace` | `…gestionar` | OneDrive: URL → site/drive/item (antes de guardar) |
| `GET` | `/conexiones/:id/archivos` | `…listar_archivos` | PDFs + flags procesado/omitido |
| `GET` | `/conexiones/:id/historial` | `…ver_historial` | Ledger `flito_drive_archivos_procesados` |
| `POST` | `/conexiones/:id/procesar` | `…procesar` | Body `{ fileId, concepto? }`; manual |
| `PATCH` | `/conexiones/:id/automatico` | `…gestionar` | Switch + modo hora/intervalo |

**Filtros con cuasi-PII:** no hay cédula en query. Organismo/código en path o body OK. Nombres de archivo pueden ser cuasi-identificadores → no loguear en claro en access logs; DTO de historial sin payloads OCR.

**Fachada derechos (compat) — SUPERADA (D13): las rutas `/api/flito/derechos/drive/*` siguen leyendo SITTI y no delegan al catálogo.**

| Método | Ruta actual | Comportamiento post-catálogo |
|---|---|---|
| `GET /api/flito/derechos/drive/archivos` | Proxy a conexión Medellín sembrada (o 404 si no hay fila) |
| `POST …/drive/procesar` | Proxy `procesar` derechos |
| `GET …/drive/registro` | Historial filtrado concepto derechos / conexión Medellín |

Permisos `derechos.drive.*` siguen válidos en la fachada **o** se reconducen al árbol nuevo en la misma migración de permisos (preferible: nuevas funciones + grants equivalentes; ver §Permisos).

**Errores propios:** `DriveSecretariasNoConfiguradoError` (503 sin SA/Entra), `DriveAccesoDenegadoError` (403/502 al proveedor), `DriveConexionNoEncontradaError` (404), `DriveArchivoNoPdfError` (400), validación Zod 400.

---

## Adapters

### Interfaz común (conceptual)

```ts
interface DriveAdapter {
  listarPdfs(ref: CarpetaRef): Promise<ArchivoDriveMeta[]>;
  descargar(fileId: string): Promise<{ buffer: Buffer; nombre: string }>;
  probar(ref: CarpetaRef): Promise<{ ok: boolean; detalle?: string }>;
}
```

- **Google:** envuelve `services/googleDrive.ts` con `folderId` de la fila (deja de leer `env.GOOGLE_DRIVE_FOLDER_ID` en producto). Scope existente `drive.readonly`.
- **OneDrive:** HTTP nativo `fetch` (mismo criterio ADR-0066 D9: sin `@azure/*` en v1). Token: client credentials (`ONEDRIVE_CLIENT_ID` / `SECRET` / `TENANT_ID`). Endpoints Graph: `GET /drives/{driveId}/items/{itemId}/children`, download `@microsoft.graph.downloadUrl` o `/content`.

### Env / sealed-secrets (globales — D3)

| Variable | Rol |
|---|---|
| `GOOGLE_DRIVE_KEY_PATH` | Ya existe; SA JSON montado |
| `ONEDRIVE_CLIENT_ID` | App Entra Files (nueva) |
| `ONEDRIVE_CLIENT_SECRET` | |
| `ONEDRIVE_TENANT_ID` | Tenant donde se concede consent (FLIT o multi) |
| `DRIVES_SECRETARIAS_CRON` | Kill-switch positivo (`true`/`1`); apagado si falta |
| `DRIVES_SECRETARIAS_TICK_MS` | Default 60_000 |

**Deprecar en producto tras seed:**

- `GOOGLE_DRIVE_FOLDER_ID` — solo lectura en migración one-shot / fallback temporal documentado; luego warning si se usa.
- `DRIVE_DERECHOS_CRON_ENABLED` / `DRIVE_DERECHOS_CRON_HORA` — sustituidos por cron del catálogo + switch por fila.

**No** `ONEDRIVE_ENC_KEY`: no hay refresh tokens por conexión.

### Entra (ops — checklist)

1. App registration dedicada (nombre sugerido `FLITO Drives Secretarías` / `… DEV`).
2. Permisos **aplicación** (no delegados): ver H3.
3. Admin consent en el tenant que hospeda los archivos.
4. Secretos en flit-gitops sealed-secrets (DEV primero).
5. Distinto de `OUTLOOK_*` (#15147).

Detalle operativo ya en `docs/ops/guia-drives-secretarias.md`; el ADR fija nombres de env y permiso Graph mínimo.

---

## Pipelines de negocio

### Derechos

1. Descargar PDF.
2. Reutilizar flujo de `procesarArchivoDrive` **parametrizado** por `organismoCodigo` + `conexionId` (eliminar constante `ORGANISMO_DRIVE` como única fuente).
3. `analizarPdfDeDrive` hoy descarga por Google fileId — generalizar a «buffer ya bajado» o adapter download + análisis local (evitar acoplar procesador a Google).
4. `registrarDesdeExtraccion(…, { origen: 'drive', organismoCodigo, archivoOrigen, procesamientoId })` → bolsa `cobrarPagoDerecho` intacta.

### Impuestos (D7)

| Formato | Estrategia propuesta |
|---|---|
| PDF suelto (un recibo) | `cargarRecibos([archivo], faseDefault, ctx)` — mismo efecto que masiva manual |
| Consolidado multi-placa | Detectar / separar (molde `separarPorPlaca` o OCR multi-cuenta) → un buffer por placa → `cargarRecibos` o `conciliar` por candidato |

- `fase` default de la conexión o del body manual (p.ej. `pago`); detalle fino en impl con RN de impuestos.
- Ctx cron: usuario sistema `cron:drives-secretarias` (como `cron:drive-derechos`); auditoría con `origen` drive.
- Idempotencia de negocio: hashes / números de recibo ya en impuestos; ledger catálogo evita re-OCR.

---

## Cron

1. `startDrivesSecretariasCron()` en `server.ts`.
2. Si `DRIVES_SECRETARIAS_CRON` off → log y return (puerta positiva, molde derechos/Outlook).
3. Latido cada `TICK_MS` bajo `withLock('flito-drives-secretarias', TTL)` (**corrige** la deuda del cron actual sin lock).
4. Selección: `estado = 'activa' AND automatico AND` due:
   - `hora_fija`: hora Bogotá == `auto_hora` y no corrido ese día (`last_poll_at` día ≠ hoy).
   - `intervalo`: `now - last_poll_at >= auto_intervalo_minutos`.
5. Por conexión: `barrerConexion` (omitir histórico si `auto_arrancado_en` NULL).
6. Fallo de acceso proveedor → `estado = 'error_acceso'` + `last_error_code`; no tumba otras conexiones.
7. Retirar o no-op `startDerechosDriveCron` cuando el catálogo esté sembrado (evitar doble OCR).

---

## Permisos / PageSlug

### PageSlug propuesto

```ts
flito_drives_secretarias: 'FLITO — Drives y secretarías'
```

- Grupo: **FLITO (SOAT e Impuestos)** (junto a `flito_derechos` / `flito_impuestos`). Alternativa Finanzas/Operaciones = H1.
- Ruta SPA: `/flito/drives-secretarias`, `lazy()` + `hasPage` en `App.tsx`.
- **No** reutilizar PageSlug legacy `drive` (explorador admin genérico).

### Acciones (árbol)

| Clave función | Uso |
|---|---|
| `drives_secretarias.conexion.ver` | Ver catálogo |
| `drives_secretarias.conexion.gestionar` | CRUD + probar + automático |
| `drives_secretarias.conexion.listar_archivos` | Listar PDFs |
| `drives_secretarias.conexion.ver_historial` | Historial |
| `drives_secretarias.conexion.procesar` | Procesar manual |

Acción de página agregada p.ej. `accion.drives_secretarias.operar` → listar+historial+procesar; `accion.drives_secretarias.administrar` → +gestionar.

Defaults de rol: **admin** con grant en migración; resto por reparto (como Outlook). Quien opera derechos hoy con `derechos.drive.*` debe recibir grant equivalente en la migración (mapear usuarios/roles que ya tenían `accion.derechos.procesar_drive`).

---

## Migración Medellín

> **SUPERADA (ADR-0067 D13, 2026-12-18).** No se siembra ni se migra Medellín: Derechos Medellín sigue en OneDrive SITTI por sesión (Épica #15156, `sittiDrive.ts`). Lo que sigue es el diseño original, conservado como registro.

1. SQL seed (idempotente): si no existe fila con `organismo_codigo = '05001'` y proveedor google, INSERT con `google_folder_id` = valor actual de env / constante documentada de DEV, `conceptos = {derechos}`, `etiqueta = 'Medellín'`, `automatico = false`.
2. Código deja de usar `ORGANISMO_DRIVE` / `GOOGLE_DRIVE_FOLDER_ID` en listar/procesar; lee la fila.
3. Ops: cuando OneDrive de Medellín esté compartido, PATCH a `onedrive` + IDs (o nueva fila y pausar la Google).
4. Cron viejo: deshabilitado por defecto; tras cutover, no arrancar `startDerechosDriveCron` o hacerlo no-op con log «delegado a flito-drives-secretarias».

---

## UX (alto nivel — detalle `adiris`)

Pantalla única **Drives y secretarías** (D8):

1. Lista/catálogo de conexiones (proveedor, organismo, conceptos, switch automático, estado).
2. Al seleccionar: archivos PDF + acciones Probar / Procesar.
3. Panel historial/resultado (mismo viewport o pestañas internas — adiris).
4. Alta: wizard corto (proveedor → IDs/enlace → organismo → conceptos → Probar).
5. 4 estados bloqueantes; copy sin errores crudos del proveedor.
6. Deep-link desde derechos (si se mantiene entrada) a esta pantalla.

**No** implementar UI en este paso de architecture; siguiente = `adiris` full con «ok» humano al mockup antes de `jiwoon`.

---

## Seguridad / PII (Ley 1581)

| Dato | Tratamiento |
|---|---|
| SA Google / secret Entra | Solo env/sealed-secrets; nunca BD/UI/logs |
| IDs carpeta/site | No secretos; OK en BD |
| PDFs / placas / valores OCR | Igual que derechos/impuestos; sin loguear extracción |
| `modificado_por` (nombre Drive) | Cuasi-PII: DTO OK; `logPiiAccess` si se proyecta en listados amplios |
| Roles | Solo `USER_ROLES`; **no** rol `operaciones` |

Gates pre-PR: `william` (rutas nuevas, Graph, secretos) + `albert` (schema/migraciones) obligatorios.

---

## Plan de migraciones

Orden lógico (nombres tip al integrar):

1. `NNNN_flito_drive_conexiones.sql` — catálogo + CHECKs/índices.
2. `NNNN_flito_drive_archivos_procesados.sql` — ledger.
3. `NNNN_flito_drive_procesamiento_cuentas_conexion.sql` — columna opcional FK.
4. `NNNN_seed_drive_medellin.sql` — fila desde folder env (o bloque en 1).
5. `NNNN_permisos_drives_secretarias.sql` — PageSlug + funciones + grants + map desde `derechos.drive.*`.

P6: cada SQL nuevo **dos veces** en BD local ya migrada.

---

## Impacto en shared-types

- `PageSlug` + `PAGES` + `PAGE_GROUPS`.
- Árbol permisos (nuevo ítem + acciones).
- DTOs: conexión, archivo, historial, body alta/edición/automático.
- Constantes: `DRIVE_PROVEEDOR`, `DRIVE_CONCEPTO`, estados.
- Grep en `apps/web` al tocar permisos/DTOs compartidos.

---

## Archivos a crear/modificar (lista exacta)

### Crear

| Path |
|---|
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.routes.ts` |
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.service.ts` |
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.ts` (o `.google.ts` + `.onedrive.ts`) |
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.procesar.ts` |
| `apps/api/src/modules/flito-drives-secretarias/flito-drives-secretarias.cron.ts` |
| `apps/api/src/db/schema/flito-drives-secretarias.ts` |
| `apps/api/src/db/migrations/NNNN_flito_drive_*.sql` |
| `apps/api/__tests__/modules/flito-drives-secretarias/*.test.ts` (P1 al implementar) |
| `apps/web/src/pages/FlitoDrivesSecretarias.tsx` (nombre final con adiris) |
| `packages/shared-types/src/flito-drives-secretarias.ts` |
| `docs/adr/ADR-0067-…` · este diseño · UX `docs/ux/…` (adiris) |

### Modificar

| Path | Delta |
|---|---|
| `apps/api/src/modules/flito-derechos/flito-derechos-drive.service.ts` | Parametrizar organismo/folder; delegar listar/procesar al catálogo o adapters |
| `apps/api/src/modules/flito-derechos/flito-derechos-drive.cron.ts` | No-op / retirar arranque |
| `apps/api/src/modules/flito-derechos/flito-derechos.routes.ts` | Fachada o redirect permisos |
| `apps/api/src/modules/drive/procesador.service.ts` | Análisis desde buffer (no solo Google fileId) |
| `apps/api/src/services/googleDrive.ts` | Sin cambio mayor (ya recibe folderId) |
| `apps/api/src/config/env.ts` | `ONEDRIVE_*` + `DRIVES_SECRETARIAS_CRON*`; deprecar folder |
| `apps/api/src/server.ts` | Montaje + cron nuevo |
| `apps/api/src/db/schema.ts` | Re-export |
| `apps/api/src/modules/permisos/catalogo-operaciones.ts` | Funciones nuevas |
| `packages/shared-types/src/permissions.ts` | PageSlug + grupo |
| `packages/shared-types/src/permisos-arbol/…` | Acciones |
| `apps/web/src/App.tsx` | Ruta lazy |
| `apps/web` derechos UI | Enlace a pantalla única |
| `docs/ops/guia-drives-secretarias.md` | Nombres env definitivos tras ADR aceptado |
| `docs/diseno/intake-catalogo-drives-secretarias.md` | Enlace a este diseño |

**No** tocar `flito-outlook-ingesta` ni `OUTLOOK_*`.

---

## Notas operativas por agente

| Agente | Notas |
|---|---|
| **adiris** | Full: pantalla única catálogo+archivos+historial; análogo derechos Drive / comprobantes; «ok» mockup antes de jiwoon |
| **danny** | Contract-first: migraciones + schema + shared-types + stubs rutas; luego adapters + pipelines + cron `withLock`; generalizar derechos-drive; enganche impuestos; P1 tests de este WI |
| **jiwoon** | Página + 4 estados + permisos; no inventar layout fuera del mockup |
| **william** | Diff: rutas nuevas, Graph app-only, secretos env, PII nombres Drive |
| **albert** | Tablas + CHECKs + FKs + seed Medellín + drift |
| **max** | Matriz AC Épica → TCs cuando haya criterios cerrados; mutantes solo lógica condicional (auto arranque, due hora/intervalo) |
| **tarhos** | Tras DeployDEV: health + sealed `ONEDRIVE_*` presentes; no smoke Graph sin «sí» |

---

## Riesgos abiertos y qué falta decidir

1. **OneDrive cross-tenant:** si el Drive vive fuera del tenant FLIT, hace falta multi-tenant + admin consent en la secretaría — ops/ADR H2–H3.
2. **Coste OCR:** automático mal puesto en carpeta con histórico = gasto; mitigado por D9 + kill-switch + switch por fila.
3. **Consolidado impuestos:** calidad del splitter vs OCR nativo — H5.
4. **Doble UI** derechos Drive vs catálogo — H4.
5. **DIVIPOLA** de las 3 secretarías del mix: opcionales hasta alta DEV (intake).
6. Aceptación humana del **ADR-0067** (estado Propuesto) y de H1–H7.

---

## Comentario propuesto para pegar en ADO #15149

```html
<p><b>Diseño técnico (architecture full)</b> — 2026-12-17</p>
<ul>
  <li>Diseño: <code>docs/diseno/epica-15149-catalogo-drives-secretarias.md</code></li>
  <li>ADR-0067 (Propuesto): <code>docs/adr/ADR-0067-flito-catalogo-drives-secretarias.md</code></li>
  <li>Intake D1–D9 respetado; sin Features/HUs; PR colgará de esta Épica.</li>
  <li>Módulo propuesto <code>flito-drives-secretarias</code>: catálogo BD + adapters Google y OneDrive (ambos en la misma entrega) + cron con switch/frecuencia por conexión + pipelines derechos/impuestos existentes.</li>
  <li>Pendiente: aceptación del ADR (H1–H7 del diseño) y UX (adiris) antes de implementar.</li>
</ul>
```

*(No escrito en ADO desde este paso — pegar con «sí» humano vía skill si aplica.)*
