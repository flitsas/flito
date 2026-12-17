# Guía ops — Drives de secretarías (Google + OneDrive)

Para quien **provisiona identidades** y da de alta conexiones. No es la ficha de ayuda del operador en FLITO (esa se redacta en diseño UX).

**Intake:** [`docs/diseno/intake-catalogo-drives-secretarias.md`](../diseno/intake-catalogo-drives-secretarias.md).

**Anti-patrón (decisión D3):** no se añade una variable de entorno por cada Drive/secretaría. Las carpetas viven en el **catálogo (BD + UI)**. Solo las identidades globales van en secretos/env.

---

## Qué vive en env / sealed-secrets vs en el catálogo

| Pieza | Dónde | Cuántas |
|---|---|---|
| JSON cuenta de servicio Google | `GOOGLE_DRIVE_KEY_PATH` (secret montado) | **Una** para todo FLITO |
| App Entra OneDrive (`client_id`, `client_secret`, `tenant_id`) | sealed-secrets / `.env` (nombres a fijar en ADR) | **Una** app (o una por ambiente) |
| Organismo, proveedor, folder/drive/site IDs, conceptos, etiqueta, activa/pausada | Tabla catálogo + pantalla FLITO | **Una fila por conexión** |

Añadir Palmira, La Calera u otra = configurar en FLITO + pedir que compartan la carpeta. **Sin** redespliegue por variables nuevas.

---

## 1. Google Drive — identidad FLITO (una vez)

1. En Google Cloud: proyecto con API **Google Drive API** habilitada.
2. Cuenta de servicio con clave JSON; scope efectivo en código: `drive.readonly` (ver [`apps/api/src/services/googleDrive.ts`](../../apps/api/src/services/googleDrive.ts)).
3. Montar el JSON en el pod/API (`GOOGLE_DRIVE_KEY_PATH`). Nunca commitear el JSON.
4. Anotar el **email de la cuenta de servicio** (`client_email` dentro del JSON). Ese string es lo que se entrega a cada secretaría para compartir.

### Qué pide Operaciones a la secretaría (Google)

1. Crear/elegir la carpeta de soportes.
2. **Compartir** con el email de la SA de FLITO → rol **Lector**.
3. Enviar el **enlace** o el **ID de carpeta** + código de organismo.
4. Seguir subiendo solo PDFs a esa carpeta.

### Qué hace Operaciones en FLITO (Google)

1. Catálogo → Nueva conexión → proveedor Google → pegar folder ID → organismo → conceptos (derechos / impuestos).
2. **Probar acceso**. Si falla: la carpeta no está compartida con la SA, o el ID es incorrecto.
3. Listar / procesar bajo demanda. No hace falta tocar gitops.

> Hoy, mientras no exista el catálogo, Medellín sigue en `GOOGLE_DRIVE_FOLDER_ID`. Tras el catálogo, esa env se migra a una fila y deja de usarse en producto.

---

## 2. Microsoft OneDrive / SharePoint — identidad FLITO (una vez)

Modelo **app-only** (opción A del intake): no hay «Conectar» OAuth por usuario de Operaciones. Distinto de Outlook (#15147, permisos **delegados** `Mail.Read`).

### App registration (Entra)

1. [Entra admin](https://entra.microsoft.com/) → **Registros de aplicaciones** → **Nuevo registro**.
2. Nombre sugerido: `FLITO Drives Secretarías` (o `… DEV` / `… QA` si separa ambientes).
3. Tipos de cuenta: según dónde vivan los Drives:
   - Drives en **tenant FLIT** → inquilino único FLIT.
   - Drives en **tenant de la secretaría** → hará falta multi-tenant y/o admin consent en ese tenant (detalle en ADR).
4. **Certificados y secretos** → nuevo secreto de cliente. Anotar valor (solo una vez) + `client_id` + `tenant_id`.
5. **Permisos de API** → Microsoft Graph → **Permisos de aplicación** (no delegados), p. ej.:
   - `Files.Read.All` y/o `Sites.Read.All` (el ADR fija el mínimo).
6. **Conceder consentimiento de administrador** en el tenant que hospeda los archivos.

Guardar en gitops sealed-secrets / `.env` local. **No** hace falta `*_ENC_KEY` por conexión: no hay refresh tokens por secretaría.

### Identificador de carpeta (por conexión, en catálogo)

No guardar solo un enlace humano frágil. Preferir IDs estables Graph, p. ej.:

- `siteId` + `driveId` + `itemId` (carpeta), o
- `driveId` + `itemId`.

Operaciones puede pegar el enlace en la UI; el backend (cuando exista) debería resolverlo a IDs y persistir esos IDs.

### Qué pide Operaciones a la secretaría (OneDrive)

1. Carpeta o biblioteca en OneDrive/SharePoint donde suben los soportes.
2. Acceso de lectura para la identidad de la app FLITO (según el modelo Graph del ADR: sitio compartido con la app, o archivos en un drive al que la app ya llega con el consent).
3. Enviar enlace o IDs + código de organismo.
4. Subir PDFs; **no** inician sesión OAuth en FLITO.

### Qué hace Operaciones en FLITO (OneDrive)

1. Confirmar que la app Entra tiene consent en el tenant correcto (si falla el alta, no culpar primero a la secretaría).
2. Catálogo → Nueva conexión → OneDrive → IDs/enlace → organismo → conceptos.
3. **Probar acceso**.

---

## 3. Checklist de alta (cualquier proveedor)

1. [ ] Organismo (DIVIPOLA) conocido en FLITO.
2. [ ] Proveedor elegido (`google` / `onedrive`).
3. [ ] Carpeta compartida / consent OK.
4. [ ] Fila creada **solo en el catálogo** (sin variable de entorno nueva).
5. [ ] «Probar acceso» lista al menos un archivo o carpeta vacía legítima.
6. [ ] Conceptos marcados (derechos y/o impuestos).
7. [ ] Humo: un PDF de prueba procesado asocia / descuenta bolsa según el concepto.

---

## 4. Rotación y incidentes

| Síntoma | Mirar primero |
|---|---|
| Todas las conexiones Google fallan | Secret `GOOGLE_DRIVE_KEY_PATH` / JSON caducado o no montado |
| Una sola conexión Google falla | Carpeta no compartida con el `client_email` o folder ID mal |
| Todas las OneDrive fallan | Secret Entra, secret caducado, o consent revocado |
| Una sola OneDrive falla | IDs de sitio/carpeta, o Drive en otro tenant sin consent |
| «Hay que redeployar para un Drive nuevo» | **Bug de proceso:** esa carpeta debió ir al catálogo, no a env |

Rotación del secreto Entra o del JSON Google: actualizar sealed-secret / montaje; **las filas del catálogo no cambian**.

---

## 5. Relación con Outlook (#15147)

| | Outlook comprobantes | Drives secretarías |
|---|---|---|
| Canal | Buzón (correo) | Carpeta compartida |
| Auth | OAuth **delegado** por usuario | Identidad **de servicio** / app-only |
| Permisos Graph | `Mail.Read` | `Files.Read.All` / `Sites.Read.All` |
| App Entra | Puede ser otra registration | Otra (recomendado) o la misma con permisos distintos — lo decide el ADR |

No reutilizar el flujo «Conectar Outlook» para Drives.
