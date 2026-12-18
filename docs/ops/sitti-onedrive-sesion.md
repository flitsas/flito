# Ops — sesión OneDrive SITTI (derechos Medellín, Épica #15156)

La API **no** lanza Chromium. Lee cookies de un `storage_state.json` (Playwright) y llama a SharePoint REST v2.0 con `fetch`.

## Capturar / renovar sesión

1. Usar el PoC `FlitSittiDriveSync` (fuera del repo FLITO):
   ```bash
   python -m src.capture_session
   ```
   Eso abre un navegador, inicia sesión con la cuenta compartida (`contabilidad@…`) y escribe `secrets/sitti_storage_state.json`.
2. Montar ese archivo en el pod/API como secreto o volumen de solo lectura.
3. Apuntar `SITTI_STORAGE_STATE_PATH` a esa ruta (ver `apps/api/.env.example`).

## Variables

| Variable | Uso |
|---|---|
| `SITTI_BASE_SITE_URL` | Origen HTTPS del sitio personal SITTI |
| `SITTI_DRIVE_ID` | Id del drive |
| `SITTI_FLIT_FOLDER_ITEM_ID` | Id de la carpeta `FLIT` |
| `SITTI_STORAGE_STATE_PATH` | Ruta al JSON de cookies |
| `SITTI_MESES_LISTADO` | Carpetas mensuales a aplanar (default 3) |

`GOOGLE_DRIVE_FOLDER_ID` **ya no** se usa en derechos-drive. El explorador admin `/drive` sigue en Google.

## Si falla

- HTTP **503** + `code: SessionExpiredError` → cookies inválidas/401/403. Renovar `storage_state` (MFA puede exigir captura interactiva).
- **No** loguear cookies ni el contenido del storage_state.
- Vigencia típica PoC: `FedAuth`/`rtFa` ~5 días; renovar antes o al primer 503.
