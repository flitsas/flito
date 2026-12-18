# Diseño — Bug #15200: multi-programación, destinatario OT y correo en organismos

## Contexto

- **WI:** Bug ADO [#15200](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/15200) bajo Épica [#14712](https://dev.azure.com/FlitDevOps/FLIT%20-%20FLITO/_workitems/edit/14712) (sin Feature; mismo estilo que #15151).
- **Módulo:** `flito-envio-soportes` (no legacy). OT = **organismo de tránsito** (`organismos_transito_config` / `/transito/organismos`), no orden de trabajo.
- **Hoy (código):**
  - `uq_flito_envio_soportes_config_abierta` → **1** fila con `vigente_hasta IS NULL` por compañía; `fijarConfigEnvioSoportes` cierra la abierta y abre otra.
  - Orígenes `comprador | compania | libre` (CHECK + `ORIGENES_DESTINATARIO_ENVIO`).
  - Outbox pendiente UNIQUE `(tramite_id, compania_id)` — una cola viva por trámite/compañía.
  - Corridas UNIQUE `(compania_id, dia, hora)` — un slot por compañía, aunque `config_id` ya exista en la fila.
  - `organismos_transito_config` **sin** correo; modal Editar en `TransitoOrganismos.tsx` no lo pide.
- **Pedido (P9 cerrado David 2026-12-18 / ReproSteps):** N programaciones abiertas; destinos combinables cliente/compañía/organismo(s) de lista fija; automático y manual; dos programaciones → dos correos; cron hora X = un envío **por programación**; OT sin correo no bloquea (manual escribe).
- **Migración libre:** `0381` (última aplicada en repo: `0380_flito_envio_soportes_manual_pills.sql`; huecos 0377–0379 no se rellenan).
- **ADR:** `docs/adr/ADR-0066-flito-envio-soportes-multi-programacion-ot.md` (**Propuesto**; enmienda ADR-0060 en el punto «una abierta por compañía»).

## Alternativas

### Opción 1 — Línea de programación (`linea_id`) + N abiertas + origen `organismo` + outbox/corrida por `config_id` (recomendada)

Cada programación es una **línea** estable (`linea_id`). Editar una línea cierra solo su versión abierta y abre sucesora con el mismo `linea_id`. Varias líneas abiertas por compañía. Organismos = `organismos_codigos text[]` fijados al guardar + origen `organismo` en Para/CC.

| | |
|---|---|
| **Pros** | Conserva historial tipo vigencias por programación; cron/outbox/idempotencia alineados a `config_id`; backfill trivial (`linea_id = id`); arrays coherentes con `tipos`/`horas`. |
| **Contras** | API config deja de ser «una vigente»; `configAbierta()` singular → listas; motor/cola/ON CONFLICT cambian. |
| **Esfuerzo** | **L** |
| **Riesgos** | Idempotencia registro hoy `(tramite, compañía, firma)` bloquearía el 2.º correo → hay que acotar por `config_id` en automático. |

### Opción 2 — Solo DROP del unique abierto; seguir cerrando «la» abierta al guardar

| | |
|---|---|
| **Pros** | Migración mínima. |
| **Contras** | `fijarConfig` sigue cerrando una sola fila al azar / la primera; no hay N programaciones reales; historial se mezcla. |
| **Esfuerzo** | **S** (engañoso) |
| **Riesgos** | No cumple el repro. **Descartada.** |

### Opción 3 — Tabla hija `flito_envio_soportes_config_organismos` (N:M)

| | |
|---|---|
| **Pros** | Normalizado; FK por fila. |
| **Contras** | Más joins/migración; el repo ya modela conjuntos pequeños con `text[]` + CHECK; UI «lista fija al guardar» no gana. |
| **Esfuerzo** | **M–L** |
| **Riesgos** | Over-design frente a patrón `tipos_soporte`/`horas`. **No preferida.** |

## Decisión y justificación

**Opción 1.** Ancla en el molde de vigencias ya usado, cumple «ambos correos» y «cron por programación», y añade OT sin inventar un segundo módulo.

### Decisiones de schema (contrato)

1. **`organismos_transito_config.correo_envio_soportes`** `varchar(254)` nullable. Un correo por OT (no array). Validación Zod email; vacío/null = sin correo.
2. **`flito_envio_soportes_config`:**
   - `linea_id uuid NOT NULL` — identidad de la programación; backfill `linea_id = id` en abiertas y cerradas existentes.
   - `nombre varchar(120)` nullable — etiqueta UI («Derechos a OT», etc.).
   - `organismos_codigos text[] NOT NULL DEFAULT '{}'` — códigos OT fijados al guardar (FK lógica a `organismos_transito_config.codigo`; validar en servicio que existan).
   - **DROP** `uq_flito_envio_soportes_config_abierta`.
   - **CREATE** `uq_flito_envio_soportes_config_linea_abierta` UNIQUE `(linea_id) WHERE vigente_hasta IS NULL`.
   - Índice lista: `idx_flito_envio_soportes_config_abiertas (compania_id) WHERE vigente_hasta IS NULL`.
   - Ampliar CHECK orígenes: `… <@ ARRAY['comprador','compania','libre','organismo']`.
   - CHECK organismos: `('organismo' = ANY(para∪cc)) = (cardinality(organismos_codigos) > 0)`; tope p.ej. ≤ 50; sin duplicados.
3. **Outbox:**
   - Columna `config_id uuid NULL REFERENCES flito_envio_soportes_config(id) ON DELETE RESTRICT`.
   - Automático / reencola de slot: **siempre** `config_id` de la programación.
   - Manual libre (#15151): `config_id` nullable; si hay override Para/CC no exige config.
   - **DROP** `uq_flito_envio_soportes_outbox_pendiente`.
   - **CREATE** `uq_flito_envio_soportes_outbox_pendiente_config` UNIQUE `(tramite_id, config_id) WHERE estado = 'pendiente' AND config_id IS NOT NULL`.
   - **CREATE** `uq_flito_envio_soportes_outbox_pendiente_manual` UNIQUE `(tramite_id, compania_id) WHERE estado = 'pendiente' AND config_id IS NULL`.
   - `ON CONFLICT` en `sentenciaEncolar` alineado a esos índices (rama con/sin `config_id`).
4. **Corridas:**
   - **DROP** `uq_flito_envio_soportes_corridas_slot` `(compania_id, dia, hora)`.
   - **CREATE** `uq_flito_envio_soportes_corridas_slot` UNIQUE `(config_id, dia, hora)`.
   - `encolarSlot`: `ON CONFLICT (config_id, dia, hora) DO NOTHING`.
5. **Registro / idempotencia automático:**
   - Envío automático «ya enviado» = mismo `tramite_id` + **`config_id`** + `firma_soportes` + `modo = 'real'` + `resultado = 'enviado'` (no solo compañía).
   - Índice parcial sugerido: `(tramite_id, config_id, firma_soportes) WHERE resultado = 'enviado' AND modo = 'real' AND config_id IS NOT NULL` (el índice actual por compañía puede quedar para manual o ampliarse).
6. **Destinatarios:** origen `'organismo'` → para cada código en `organismos_codigos`, leer `correo_envio_soportes`; inválidos/null se **omiten** (no fallan). Si tras resolver `para.length === 0` → omitido/`sin_destinatarios` como hoy. OT sin correo **no bloquea** guardar la programación ni el path manual (usuario escribe Para).
7. **`fijarConfig`:** opera sobre una **línea** (`lineaId` o `configId` de la abierta de esa línea). Cierra solo esa abierta; no toca hermanas. Alta de programación = `INSERT` con `linea_id` nuevo + `en_prueba` (A2). Cerrar/archivar línea = `vigente_hasta = now()` sin sucesora (opcional en este Bug si la UI solo pausa; mínimo: pausar deja la fila abierta en `pausada`).

### Compatibilidad datos existentes

- Compañías con **1** config abierta: backfill `linea_id = id`, `organismos_codigos = '{}'`, orígenes sin cambio → comportamiento idéntico hasta que creen una 2.ª línea o añadan OT.
- Outbox pendiente actuales: `config_id NULL` → caen en unique manual; al drenar, el motor sigue resolviendo con «alguna» abierta de la compañía **solo si** no hay override; preferencia: al migrar, backfill `config_id` con la abierta vigente de esa `compania_id` si existe exactamente una (hoy siempre ≤1).
- Corridas históricas: no se reescriben; el unique nuevo solo afecta inserts futuros. Si hay filas con mismo `(config_id, dia, hora)` imposible hoy (config_id distinto por compañía/slot). Unique viejo se dropea; no hace falta backfill.

## Diagrama de secuencia (Mermaid)

```mermaid
sequenceDiagram
  participant Cron
  participant Config as configsAbiertasEnMarcha
  participant Slot as encolarSlot
  participant Outbox
  participant Motor as drenarCola
  participant Dest as resolverDestinatarios
  participant OT as organismos_transito_config
  participant SMTP

  Cron->>Config: listar N abiertas (activa|en_prueba)
  loop cada programación c
    alt hora Bogotá ∈ c.horas
      Cron->>Slot: INSERT corridas (config_id, dia, hora) ON CONFLICT DO NOTHING
      Slot->>Outbox: INSERT pendiente (tramite_id, config_id) por candidato
    else
      Cron->>Outbox: incremental Q2 misma config_id
    end
  end
  Cron->>Motor: tomar SKIP LOCKED
  Motor->>Dest: orígenes + organismos_codigos
  Dest->>OT: correo_envio_soportes por código
  Dest-->>Motor: para/cc (omite OT sin correo)
  Motor->>SMTP: sendEmail
  Note over Outbox: Dos configs → dos filas pendiente → dos correos
```

## Contrato de endpoints (delta)

### Organismos (`/api/transito/organismos-config`)

| Método | Cambio |
|---|---|
| GET list / GET `:codigo` | DTO + `correoEnvioSoportes: string \| null`. Lectura que proyecta correo → `logPiiAccess` (Habeas). |
| PUT `:codigo` | Body opcional `correoEnvioSoportes` (email o `null`/vacío para borrar). Audit sin loguear el correo en claro (solo «correo actualizado» / presente|ausente). |

### Config envíos (`/api/flito/envio-soportes/config/…`)

| Antes | Después |
|---|---|
| `GET /config/:companiaId` → una `vigente` | `programaciones: ConfigEnvioSoportesDto[]` (todas abiertas) + correos compañía; opcional `historial` sigue por línea o compañía. |
| `PUT /config/:companiaId` | **`PUT /config/:companiaId/programaciones/:configId`** (editar línea) y **`POST /config/:companiaId/programaciones`** (nueva línea, A2 `en_prueba`). Body + `nombre?`, `organismosCodigos: string[]`, origen `organismo` en Para/CC. |
| `POST …/estado` | Anclar a `configId` de la programación. |
| `GET …/historial` | Filtrar por `lineaId` (query) o devolver todas las versiones de la compañía etiquetadas por línea. |

Compat UI: el front deja de asumir un solo editor «la vigente»; lista de programaciones + «Nueva programación».

### Manual / bandeja

- Sin cambio de contrato libre (#15151): `para`/`cc`/`tiposSoporte` siguen.
- Sugerencias UI: incluir correos OT de la lista de organismos (y/o de programaciones abiertas) como chips; OT sin correo no deshabilita Enviar.
- `hayPendiente` / omitido `ya_en_cola`: con `config_id` si el encolado es por programación; manual sin config → unique manual.

### Shared-types

- `ORIGENES_DESTINATARIO_ENVIO` += `'organismo'`.
- `ConfigEnvioSoportesDto` += `lineaId`, `nombre`, `organismosCodigos`.
- `OrganismoConfig` / DTO tránsito += `correoEnvioSoportes`.
- Bodies guardar config / nueva programación.

## Modelo de datos (Drizzle — intención)

```ts
// organismos_transito_config
correoEnvioSoportes: varchar('correo_envio_soportes', { length: 254 }), // nullable

// flito_envio_soportes_config
lineaId: uuid('linea_id').notNull(),
nombre: varchar('nombre', { length: 120 }),
organismosCodigos: text('organismos_codigos').array().notNull().default(sql`'{}'::text[]`),
// abiertaUq → uq por linea_id WHERE vigente_hasta IS NULL
// origenesCk incluye 'organismo' + ck con organismos_codigos

// flito_envio_soportes_outbox
configId: uuid('config_id').references(() => flitoEnvioSoportesConfig.id, { onDelete: 'restrict' }),
// dos uniques parciales (con/sin config_id)

// flito_envio_soportes_corridas
// slotUq: (config_id, dia, hora)

// OrigenDestinatarioEnvioSoportes = 'comprador' | 'compania' | 'libre' | 'organismo'
```

Migración SQL a mano: `0381_flito_envio_soportes_multi_programacion_ot.sql` (idempotente: `ADD COLUMN IF NOT EXISTS`, drop/create índices por nombre).

## Archivos a crear/modificar

### Bloque C — contract-first (serial; un agente)

| Archivo | Acción |
|---|---|
| `apps/api/src/db/migrations/0381_flito_envio_soportes_multi_programacion_ot.sql` | crear |
| `apps/api/src/db/schema/flito-envio-soportes.ts` | modificar |
| `apps/api/src/db/schema/tramites.ts` (`organismosTransitoConfig`) | modificar |
| `packages/shared-types/src/flito-envio-soportes.ts` | modificar |
| tipos DTO organismos (shared-types o módulo tránsito según patrón actual) | modificar |
| stubs Zod/rutas config (firmas nuevas) | modificar |
| `docs/adr/ADR-0066-…` | ya propuesto; no marcar Aceptado |
| `npm run contrato:generar` tras rutas | post-impl |

### Bloque B — backend (`danny`)

| Archivo | Acción |
|---|---|
| `flito-envio-soportes.config.ts` | `configsAbiertas(companiaId)`, fijar por línea, A2 por línea |
| `flito-envio-soportes.config-api.ts` + `esquemas.ts` + `routes.ts` | CRUD programaciones |
| `flito-envio-soportes.destinatarios.ts` | origen `organismo` + fuentes `correosOrganismos` |
| `flito-envio-soportes.cola.ts` | `config_id` + ON CONFLICT dual |
| `flito-envio-soportes.motor.ts` | encolarSlot/incremental/idempotencia por config; `destinatariosPara` carga OT |
| `flito-envio-soportes.cron.ts` | ya itera configs; ajustar logs; corrida por config |
| `flito-envio-soportes.elegibilidad.ts` | candidatos/idempotencia por `config_id` |
| `flito-envio-soportes.detalle.ts` / manual | pendientes por config; pausada no bloquea manual libre |
| `tramites/transito-config.ts` + `transito-config.routes.ts` | correo + Zod + PII audit |
| Tests P1: `*.destinatarios|config|motor|cola|schema|routes` (+ tránsito config si hay test) | crear/modificar |

### Bloque F — frontend (`jiwoon`) — tras contract; ∥ backend si no toca mismos archivos

| Archivo | Acción |
|---|---|
| `apps/web/src/pages/TransitoOrganismos.tsx` | campo Correo en tab General del Editar |
| `apps/web/src/pages/envios/EditorConfigEnvios.tsx` | multi-programación; chips OT; origen organismo |
| `apps/web/src/pages/envios/LecturaConfigEnvios.tsx` / `FlitoEnviosConfig.tsx` | lista N programaciones + «Nueva» |
| `apps/web/src/pages/envios/ModalesBandeja.tsx` / `FormularioOpcionesEnvio.tsx` | sugerir correos OT; no bloquear si faltan |
| `apps/web/src/lib/api.ts` (cliente envío/organismos) | tipar nuevos bodies |
| typecheck web | gate |

**Paralelismo:** tras Bloque C mergeado en la rama, `danny` (B) ∥ `jiwoon` (F) — no comparten archivos de producto si el contract ya tipó shared-types; `App.tsx` no se toca.

## Impacto en shared-types

- Ampliar orígenes y DTOs de config/programación.
- Campo correo en DTO de organismo config (o tipo web local si hoy no vive en shared-types: entonces solo web + API DTO; grep usos).
- Regenerar OpenAPI.

## Notas operativas por agente

- **danny:** no usar `drizzle-kit generate`; SQL 0381 a mano; aplicar dos veces en local (P6); sustituir todo `configAbierta(` singular en paths automáticos; manual libre de #15151 no debe exigir programación.
- **jiwoon:** copy «programación» (no «orden de trabajo»); lista OT desde catálogo/config ya cargada; 4 estados en lista de programaciones.
- **albert:** índices parciales, backfill `linea_id`/`config_id`, CHECK orígenes, FKs.
- **william:** PII correo OT en GET/PUT organismos + registro destinatarios origen `organismo`; no loguear correos; `logPiiAccess` en lecturas que proyectan.
- **max B:** repro → verde (N abiertas, OT en organismos, dos outbox, cron por config); mutantes ≤3 en resolución destinos / unique encolar.
- **adiris:** omit salvo que la lista multi-programación satura la pantalla (extiende patrón Tarifas/config actual → slim UX si hace falta; default **omit** declarado en PR).

## Riesgos abiertos y qué falta decidir

| Riesgo | Mitigación / decisión pendiente |
|---|---|
| ¿Tope de programaciones abiertas por compañía? | Propuesta diseño: ≤ 20 (CHECK o validación servicio). Confirmar con David si molesta. |
| ¿Historial UI por línea o global compañía? | Recomendado: historial filtrable por `lineaId`; default lista global etiquetada. |
| ¿Cerrar línea sin sucesora (archivar)? | Mínimo del Bug: pausar basta; archivar = nice-to-have si cabe. |
| Idempotencia registro multi-config | **Cerrada en diseño:** automático incluye `config_id`. |
| List GET organismos con correo (PII en listado) | Incluir campo + `logPiiAccess` en list/get; no poner correo en query URLs. |
| ADR-0060 texto «UNA fila abierta» | Enmendado por ADR-0066 (`Supersedes` parcial / nota de enmienda). |

## Veredicto

**Listo para impl** tras aceptación humana del ADR-0066 (estado Propuesto) y confirmación opcional del tope N programaciones. No codear ni crear la migración en este paso de arquitectura.
