# ADR-0067 — Catálogo de Drives de secretarías: Modelo A, módulo propio, adapters Google + OneDrive, sin env por carpeta

- **Estado:** Aceptado — David Chica, Líder Técnico, 2026-12-17 («Acepto el ADR»; H1–H7 sin cambios).
  Enmienda **D14 (subcarpetas) en estado `Propuesto`** (2026-12-21), pendiente de aprobación del Líder Técnico; ver § Aceptación.
- **Fecha:** 2026-12-17
- **Work item:** Épica ADO #15149 «[ Operaciones ] Catálogo de Drives de secretarías (Google Drive y OneDrive)». **Sin Features/HUs** (pedido explícito: trabajo solo sobre la Épica).
- **Supersedes:** ninguno (sustituye de facto el hardcode Medellín / `GOOGLE_DRIVE_FOLDER_ID` en producto; no hay ADR previo de ese cableado).
- **Relacionado:**
  - Intake D1–D9: [`docs/diseno/intake-catalogo-drives-secretarias.md`](../diseno/intake-catalogo-drives-secretarias.md).
  - Diseño: [`docs/diseno/epica-15149-catalogo-drives-secretarias.md`](../diseno/epica-15149-catalogo-drives-secretarias.md).
  - Ops: [`docs/ops/guia-drives-secretarias.md`](../ops/guia-drives-secretarias.md).
  - ADR-0066 — Outlook: **anti-molde de auth** (OAuth usuario ≠ este caso); útil como molde de cron/`withLock`/PageSlug.
  - ADR-0023 / ADR-0025 — PageSlug y acciones granulares.
- **Módulos:** nuevo `flito-drives-secretarias`; generaliza `flito-derechos-drive`; engancha `flito-impuestos` (`cargarRecibos` / `conciliar`). **No** mezcla con `flito-outlook-ingesta` ni `flito-envio-soportes`.

## Contexto

Operaciones necesita conectar varias secretarías (mix **2 OneDrive + 1 Google**) que publican PDFs de derechos e impuestos en carpetas compartidas. Hoy Medellín está hardcodeado (`ORGANISMO_DRIVE = '05001'`, `GOOGLE_DRIVE_FOLDER_ID` en env, solo derechos). Cada Drive nuevo no puede exigir redeploy ni secreto por carpeta. Medellín migra a OneDrive. Impuestos no tienen canal Drive.

## Decisiones

### D1. Modelo A — catálogo + carpeta compartida (sin OAuth por usuario)

Admin configura en FLITO; la secretaría comparte la carpeta con la **identidad de servicio** de FLITO (Google: cuenta de servicio; OneDrive: app Entra **app-only**). Sin refresh tokens por conexión, sin «Conectar Drive» delegado.

**Descartado:** Modelo B (OAuth por conexión, estilo ADR-0066) y híbrido Google-share / OneDrive-OAuth.

### D2. Módulo nuevo `flito-drives-secretarias`

Montaje `/api/flito/drives-secretarias`. Responsable del catálogo, adapters, listar/procesar, historial y cron multi-conexión. Los efectos de negocio se delegan a:

- Derechos: `registrarDesdeExtraccion` / pipeline actual de Drive (parametrizado por organismo de la fila).
- Impuestos: `cargarRecibos` / `conciliar` → `cobrarPagoImpuesto`.

No ensanchar el explorador legacy `drive` ni Outlook.

### D3. Sin variable de entorno por Drive

| Qué | Dónde |
|---|---|
| Identidad Google | `GOOGLE_DRIVE_KEY_PATH` (ya existe) |
| Identidad OneDrive | `ONEDRIVE_CLIENT_ID`, `ONEDRIVE_CLIENT_SECRET`, `ONEDRIVE_TENANT_ID` |
| Kill-switch cron | `DRIVES_SECRETARIAS_CRON` (+ `DRIVES_SECRETARIAS_TICK_MS`) |
| Organismo, proveedor, IDs carpeta, automático | Tabla `flito_drive_conexiones` + UI |

**Prohibido:** `GOOGLE_DRIVE_FOLDER_ID_MEDELLIN`, `ONEDRIVE_FOLDER_*`, etc.  
`GOOGLE_DRIVE_FOLDER_ID` y `DRIVE_DERECHOS_CRON_*` quedan **deuda**: seed Medellín → dejar de leerlos en producto; cron viejo no-op.

### D4. Ambos adapters en la misma entrega

Google (SA + Drive API readonly) y OneDrive (Graph Files, client credentials) son **críticos** juntos. Mix objetivo DEV: 2 OneDrive + 1 Google.

Cliente Graph: **HTTP `fetch` nativo** en v1 (misma barra de deps que ADR-0066 D9); sin `@azure/*` / MSAL salvo justificación posterior.

### D5. App Entra OneDrive **separada** de Outlook

Registration distinta de `#15147` (`OUTLOOK_*` / `Mail.Read` delegado). Esta app solo permisos de **aplicación** Files/Sites. Nombres de env `ONEDRIVE_*`. No reutilizar OAuth Mail ni `OUTLOOK_ENC_KEY` (aquí no hay tokens de usuario que cifrar).

Permiso Graph mínimo: **pendiente H3** en aceptación (propuesta: preferir `Sites.Selected` si el modelo de share lo permite; si no, `Files.Read.All` y/o `Sites.Read.All` con admin consent documentado).

### D6. Tablas: catálogo + ledger de archivos

1. `flito_drive_conexiones` — fila por carpeta (proveedor, organismo, IDs, `modo_acceso` identidad_flito|credenciales_propias, blob cifrado de secretos si aplica, switch automático, modo hora_fija|intervalo, `auto_arrancado_en`). **Sin** columna de conceptos (D10).
2. `flito_drive_archivos_procesados` — idempotencia/historial por `(conexion_id, proveedor_file_id)`; estados `omitido|procesando|completado|error`; traza de trámites/resultados asociados para la UI (D11).
3. Delta opcional: `procesamiento_cuentas.drive_conexion_id` para traza derechos.

Arranque automático **por conexión** (no `system_kv` global único).

### D7. Automático (intake D9) + kill-switch global

- Switch `automatico` por fila; frecuencia `hora_fija` (hora Bogotá) **o** `intervalo` (mínimo propuesto 15 min).
- Primer encendido: marcar PDF existentes como `omitido` sin OCR; solo lo nuevo después.
- Cron: puerta positiva `DRIVES_SECRETARIAS_CRON` + `withLock('flito-drives-secretarias')` (corrige falta de lock del cron de derechos actual).
- El kill-switch **no** sustituye el switch por fila.

### D8. Solo PDF; derechos e impuestos; impuestos suelto y consolidado

Filtro PDF en capa de listar/procesar. Impuestos: PDF de un recibo vía `cargarRecibos`; consolidado multi-placa vía separación (molde derechos) + mismo camino de conciliación/bolsa.

### D9. PageSlug `flito_drives_secretarias`

Pantalla única «Drives y secretarías». Grupo propuesto: FLITO (SOAT e Impuestos). Acciones: ver, gestionar, listar_archivos, ver_historial, procesar. Migración de grants desde `derechos.drive.*` / `accion.derechos.procesar_drive` para no dejar a operadores sin acceso. Legacy PageSlug `drive` (explorador admin) **no** se reutiliza.

Fachada temporal de rutas `/api/flito/derechos/drive/*` hacia la conexión sembrada (H4).

### D10. Sin selector de conceptos en la conexión (enmienda 2026-12-17)

La UI **no** pide Derechos/Impuestos al dar de alta. El OCR / clasificador del pipeline identifica si el PDF es derecho de tránsito o impuesto (suelto o consolidado) y enruta al servicio correspondiente. La conexión solo declara organismo + proveedor + carpeta + automático.

### D11. Trámites asociados visibles desde Archivos / Historial (enmienda 2026-12-17)

Desde la tabla de archivos (y el historial), un PDF con trámites abre una **modal** (no acordeón en fila) con el **detalle del archivo** (nombre, tamaño, fecha, clasificación OCR, estado/resultado) y los trámites asociados (placa / id FLIT / concepto / resultado). Cada trámite con placa ofrece **Ver trámite** → `/flito/tramites?placa=…` (mismo patrón que comprobantes; otra pestaña). Sin placa: sin enlace. Un consolidado lista N filas en la modal.

### D12. Modo de acceso por conexión (híbrido; enmienda 2026-12-17)

No todas las secretarías compartirán con la identidad FLITO. Cada proveedor puede exigir **sus propios datos** para autenticarse. Por conexión se elige:

| Modo | Credenciales | Qué guarda el catálogo |
|---|---|---|
| `identidad_flito` (preferido) | Globales en gitops (SA Google / app Entra) | Organismo, proveedor, IDs carpeta, tenant si aplica |
| `credenciales_propias` | Las que entrega la secretaría/proveedor | Lo anterior + secreto **cifrado en BD** (keyspace dedicado, p. ej. `DRIVES_ENC_KEY`) |

- **Sigue sin** variable de entorno por Drive en gitops: el alta de una secretaría nueva con credenciales propias es UI + BD, no redeploy.
- La modal **sí** pide campos cuando el modo es `credenciales_propias`. **No son los mismos datos por proveedor** (consulta APIs oficiales; no unificar el formulario):

  | Proveedor | Qué pide la UI (credenciales propias) | Qué se cifra en el blob de la fila |
  |---|---|---|
  | **OneDrive / SharePoint** | `tenant_id` (inquilino Entra) + `client_id` + `client_secret` de la app app-only de la secretaría | Esos tres + metadatos mínimos de validación |
  | **Google Drive** | JSON completo de cuenta de servicio (pegar textarea); UI no pide tenant/client_secret estilo Entra | Contenido del JSON (como mínimo `client_email` + `private_key`; validar `type=service_account`) |

- Nunca loguear ni volver a mostrar el secreto/JSON en claro tras guardar (solo indicador «credencial configurada» + rotar/reemplazar).
- `Probar acceso` usa la identidad del modo elegido.
- OAuth delegado por usuario de Operaciones (estilo Outlook) sigue **fuera** de alcance; esto es credencial de **servicio/aplicación** por conexión.

## Alternativas consideradas (resumen)

| Tema | Elegida | Descartada |
|---|---|---|
| Auth | Modelo A share + SA/app-only | OAuth por conexión (Outlook) |
| Módulo | `flito-drives-secretarias` | Solo ensanchar derechos-drive; unificar con Outlook |
| Config carpeta | BD + UI | Env por secretaría |
| OneDrive app | Registration dedicada `ONEDRIVE_*` | Reusar app Mail.Read |
| Graph SDK | `fetch` | `@microsoft/microsoft-graph-client` en v1 |
| Cron lock | `withLock` | Latido sin candado (estado actual derechos) |
| Arranque | Flag por conexión | Un solo `system_kv` global |

## Consecuencias

- (+) Alta de secretaría sin redeploy ni secreto nuevo.
- (+) Un solo lugar operativo (pantalla) para Google y OneDrive, derechos e impuestos.
- (+) Reutiliza OCR/bolsa existentes; idempotencia de negocio intacta.
- (−) Provisionar app Entra + sealed-secrets `ONEDRIVE_*` en DEV antes del smoke OneDrive.
- (−) Migrar Medellín y retirar dependencia de `GOOGLE_DRIVE_FOLDER_ID` / cron derechos.
- (−) Riesgo OCR si automático se enciende mal — mitigado por D7.
- Obliga: migraciones SQL a mano (siguiente `NNNN` al integrar; tip ~0380+); **nunca** `drizzle-kit generate`. Gates `william` + `albert` en el PR de producto.

## Aceptación

Aceptado 2026-12-17 por David Chica («Acepto el ADR»). H1–H7 del diseño cerrados con los valores propuestos.

**Enmiendas post-aceptación (mismo día, revisión David):** D10 (OCR clasifica), D11 (trámites asociados), D12 **híbrido** (identidad FLITO **o** credenciales propias por conexión cifradas en catálogo; no env por Drive).

**Enmienda D13 (2026-12-18, decisión de David) — Medellín queda fuera del catálogo.** Mientras se construía este ADR, la Épica #15156 llegó a `develop`: Derechos Medellín lee **OneDrive SITTI por sesión** (cookies FedAuth/rtFa + SharePoint REST, `apps/api/src/services/sittiDrive.ts`) porque Graph app-only está bloqueado en ese tenant. Por tanto: (1) la pestaña Drive de Derechos Medellín y su cron siguen **exactamente** como en `develop`; (2) el catálogo **no siembra** ninguna conexión de Medellín (`sembrarConexionMedellin` retirado) ni sustituye esa fachada; (3) **H4 y H7** del diseño y su sección «Migración Medellín» quedan **superadas**; (4) el catálogo atiende a las demás secretarías (derechos con organismo de la fila + `registrarDesdeExtraccion`; `procesamiento_cuentas.drive_conexion_id` se mantiene); (5) Medellín podría entrar al catálogo en el futuro solo con un adapter de sesión SITTI (fuera de alcance). `GOOGLE_DRIVE_FOLDER_ID` sigue siendo del explorador admin `/drive`; esta Épica no lo retira.

**Enmienda D14 (Propuesta, 2026-12-21) — Subcarpetas.** (1) Se leen subcarpetas en Google y OneDrive: el automático, raíz + 2 niveles; a mano, sin límite (una llamada por clic). (2) Registro `flito_drive_carpetas` por conexión: el cliente navega con el uuid del registro, nunca con ids del proveedor; una fila solo nace de un listado del servidor bajo una carpeta ya conocida. Invariante: un archivo se descarga solo si el proveedor confirma que cuelga de una carpeta del registro de esa conexión (OneDrive, además, por ruta dentro de la raíz). Atajos de Google y `remoteItem` de Graph no se siguen. (3) Exclusión por subcarpeta (nunca la raíz) solo para el automático, heredada por su subárbol. (4) Línea base por carpeta + sello `subcarpetas_arrancado_en`: primer encendido, transición de conexiones ya arrancadas y reinclusión marcan vistos sin OCR; un barrido de una conexión sin sellar no procesa nada. (5) Lista: paginación en servidor sobre la carpeta listada con tope (2000), filtro por estado y búsqueda por nombre en el cuerpo de `POST …/archivos/buscar` (§14). (6) El ledger guarda la carpeta (`carpeta_id`, `carpeta_ruta`); un PDF movido no se reprocesa. (7) El listado viejo `GET /conexiones/:id/archivos` (solo la raíz, `RespuestaArchivosDrive`) se retiró en el PR-b de la Épica, junto con la UI de subcarpetas: lo sustituye `POST …/archivos/buscar`, con la misma función `drives_secretarias.conexion.listar_archivos`.

Detalle (topes, orden de ronda, RN-DRVC-8, contrato, migración `0390_flito_drive_subcarpetas.sql`) y decisiones cerradas por el humano el 2026-12-21 (excluir hereda, reincluir marca visto, carpeta > 10 000 elementos falla cerrada, búsqueda solo en la carpeta actual, unidades compartidas de Google fuera de alcance): [`docs/ux/epica-15149-subcarpetas-diseno-tecnico.md`](../ux/epica-15149-subcarpetas-diseno-tecnico.md). Reglas en código: cabeceras de `flito-drives-secretarias.carpetas.ts` (RN-DRVK), `.recorrido.ts` (RN-DRVR), `.cron.ts` (RN-DRVC-8) y `.service.ts` (RN-DRV-4).
