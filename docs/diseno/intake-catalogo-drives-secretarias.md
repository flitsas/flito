# Intake — Catálogo de Drives por secretaría (Google + OneDrive)

**Origen:** pedido informal (David Chica, 2026-12-17): varias secretarías exponen un Drive compartido con soportes de pago; Medellín pasa de Google Drive a OneDrive; se necesita un catálogo intuitivo para conectar nuevas sin redespliegue.

**Estado:** intake cerrado. Épica ADO [#15149](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15149) creada. Diseño: [`epica-15149-catalogo-drives-secretarias.md`](./epica-15149-catalogo-drives-secretarias.md). ADR-0067 Propuesto: [`../adr/ADR-0067-flito-catalogo-drives-secretarias.md`](../adr/ADR-0067-flito-catalogo-drives-secretarias.md). **Sin Features/HUs** (PR colgará de la Épica).

**Módulos tocados (hipótesis):** `apps/api` (adapters Drive, generalización de `flito-derechos-drive`, nuevo camino impuestos←Drive), `apps/web` (pantalla catálogo / listar-procesar), `packages/shared-types` (permisos/PageSlug).

**Glosario:** organismo/secretaría · derechos de tránsito · impuestos · bolsa · comprobante/soporte · cuenta de servicio (Google) · app Entra app-only (OneDrive).

**Distinción:** no es la Épica #15147 (Outlook / correo). Canal de **carpeta compartida**, no de buzón.

---

## Problema / valor

Hoy solo Medellín tiene Drive, hardcodeado (`ORGANISMO_DRIVE = '05001'` + `GOOGLE_DRIVE_FOLDER_ID` en env). Al aparecer más secretarías (y OneDrive), hace falta un **catálogo** donde Operaciones dé de alta conexiones y, desde una cuenta compartida en FLITO, liste PDFs y dispare el mismo efecto que el Drive de Medellín: asociar a trámite y descontar bolsa si aplica (derechos e impuestos).

---

## Decisiones cerradas

| # | Decisión |
|---|---|
| D1 | **Modelo A:** admin configura en FLITO; la secretaría **comparte** la carpeta con la identidad de FLITO. Sin OAuth por usuario final. |
| D2 | Efecto = asociar a trámite + bolsa (derechos e impuestos). **Sin** selector de conceptos en la conexión: el OCR clasifica el PDF (enmienda 2026-12-17). |
| D3 | **Sin variable de entorno por Drive** en gitops. Acceso **híbrido** (D12 ADR): identidad FLITO **o** credenciales propias por conexión (cifradas en BD). |
| D4 | Solo PDF en v1. Procesamiento **manual y automático** (ver D8). |
| D5 | Una carpeta por conexión en v1. |
| D6 | Mix real: **2 OneDrive + 1 Google** (nombres/códigos DIVIPOLA al dar de alta; Medellín = OneDrive). |
| D7 | Impuestos: el sistema debe aceptar **ambos** formatos — un PDF por recibo **o** consolidado multi-placa/recibo. |
| D8 | UX: **una pantalla «Drives y secretarías»** (catálogo + listado de archivos + lo que se procesa / historial en la misma vista). |
| D9 | **Procesamiento automático** (además del manual): frecuencia **configurable por conexión** (hora fija **o** intervalo); **switch por conexión** en el catálogo; primer encendido = marcar visto lo existente y procesar solo lo nuevo (molde `barrerDrive`). Kill-switch global de env sigue siendo recomendable en diseño (ops), sin sustituir el switch por fila. |

### Configuración: env vs catálogo (respuesta al riesgo de redespliegue)

| Qué | Dónde vive | ¿Redeploy al añadir secretaría? |
|---|---|---|
| Identidad Google (JSON cuenta de servicio) | **Una** vez: `GOOGLE_DRIVE_KEY_PATH` (gitops / secret) | No |
| Identidad OneDrive (app Entra: client_id, secret, tenant) | **Una** vez: sealed-secrets / `.env` | No |
| Organismo, proveedor, ID de carpeta/sitio, conceptos, etiqueta, estado | **Catálogo en BD**, editable desde la UI de FLITO | **No** — solo alta/edición en pantalla |

Alta de un Drive nuevo mañana = fila en el catálogo + «Probar acceso». **Prohibido** `GOOGLE_DRIVE_FOLDER_ID_MEDELLIN`, `ONEDRIVE_FOLDER_PALMIRA`, etc.

El `GOOGLE_DRIVE_FOLDER_ID` actual es deuda del caso único Medellín; el catálogo lo sustituye (migración: sembrar la fila Medellín desde ese valor y dejar de leerlo en código de producto).

---

## Alcance propuesto

**In**

- Pantalla única **Drives y secretarías**: CRUD de conexiones + listar PDFs + procesar (manual) + ver cola/historial de lo procesado.
- Catálogo: organismo, proveedor `google` \| `onedrive`, IDs de carpeta, conceptos, estado, flag/intervalo de automático si aplica.
- Procesamiento **manual** y **automático** de PDFs nuevos.
- Generalizar el pipeline de derechos desde Drive (hoy hardcode Medellín).
- Adaptador impuestos desde Drive: PDF suelto **y** consolidado (hoy no existe) → conciliación + `cobrarPagoImpuesto`.
- Adapter Google (folderId por conexión) + adapter OneDrive (Graph Files, app-only).
- Mix objetivo: 2 conexiones OneDrive + 1 Google.

**Out (hasta «sí»)**

- Crear work items en ADO.
- Implementación / PRs.
- OAuth delegado por usuario para Drives.
- Mezclar con Outlook (#15147).
- JPEG/PNG, multi-carpeta anidada.

---

## Criterios funcionales verificables (borrador)

- Operaciones da de alta una conexión Google con organismo + folder ID y, tras compartir la carpeta con la SA de FLITO, «Probar acceso» lista archivos sin tocar env ni redeploy.
- Idem OneDrive tras consent de la app Entra y IDs de sitio/carpeta en el catálogo.
- Desde **Drives y secretarías** se ve el catálogo, los archivos de una conexión y el historial/resultado de lo procesado.
- Procesar un PDF de derechos (manual o automático) asocia a trámite y descuenta bolsa como hoy.
- Procesar impuestos acepta PDF suelto y consolidado, con el mismo efecto de pago/bolsa que la conciliación manual.
- Una secretaría nueva no exige commit de variables de entorno.
- Con automático activo, un PDF **nuevo** en la carpeta se procesa sin pulsación manual (según reglas D9).

---

## Riesgos / dependencias

- **PII:** sí (PDFs de recibos); lectura vía identidad de servicio; auditoría alineada a derechos/impuestos.
- **OneDrive multi-tenant:** admin consent en el tenant que hospeda el Drive (o el Drive vive en tenant FLIT).
- **OCR / coste:** el cron actual de derechos está **apagado por defecto** (`DRIVE_DERECHOS_CRON_ENABLED`) precisamente porque un barrido come OCR; el automático del catálogo necesita kill-switch y “primer barrido = marcar visto sin procesar” (ya existe en `barrerDrive`).
- **Contraste código:** [`flito-derechos-drive.service.ts`](../../apps/api/src/modules/flito-derechos/flito-derechos-drive.service.ts) + [`flito-derechos-drive.cron.ts`](../../apps/api/src/modules/flito-derechos/flito-derechos-drive.cron.ts).

---

## Ambigüedades abiertas

Ninguna que bloquee abrir Épica/diseño. Nombres/códigos DIVIPOLA de las 3 secretarías: opcionales hasta el alta en DEV.

---

## Handoff

- **Ops:** [`docs/ops/guia-drives-secretarias.md`](../ops/guia-drives-secretarias.md).
- **Épica:** [#15149](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15149) — sin Features/HUs.
- **Diseño FULL:** [`epica-15149-catalogo-drives-secretarias.md`](./epica-15149-catalogo-drives-secretarias.md).
- **ADR-0067 (Propuesto):** [`../adr/ADR-0067-flito-catalogo-drives-secretarias.md`](../adr/ADR-0067-flito-catalogo-drives-secretarias.md).
- **Siguiente:** aceptación humana del ADR (H1–H7) → adiris (pantalla única) → impl (sin Features/HUs; PR de la Épica).
- **Corte natural:** (1) pantalla + catálogo + ambos adapters; (2) derechos generalizados; (3) impuestos suelto+consolidado; (4) automático por conexión (hora fija | intervalo).
