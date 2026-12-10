# Diseño — Épica 14712 «Envío automático de soportes por correo»

**Estado:** Propuesto (architecture-agent, 2026-12-10).  
**Work item:** Épica ADO #14712. Sin Features/HUs salvo pedido explícito del humano.  
**Rama / worktree:** `EPICA/14712-davidchica-envio-soportes-correo` · `/home/david/proyectosFlit/flito-epica-14712`.  
**Paso 0:** Directo a DEV.  
**Plan P9 (cerrado, no reabrir):** `~/.cursor/plans/pica-14712-env-o-soportes.plan.md`.  
**ADR:** [`docs/adr/ADR-0060-flito-envio-soportes-correo.md`](../adr/ADR-0060-flito-envio-soportes-correo.md) (`Propuesto`).

---

## Contexto

FLITO debe enviar por correo los PDFs de soportes (SOAT / impuestos / derechos) cuando un trámite está «listo» según la **config del cliente**, en automático (cron multi-hora Bogotá) o manual (bandeja), con Para/CC flexibles y registro/reenvío en el detalle del trámite.

**Moldes reutilizados (leídos en el árbol):**

| Molde | Path | Qué se copia |
|---|---|---|
| SMTP compartido | `apps/api/src/services/email.ts` | Transport Office 365; **gap:** sin `cc` ni `attachments` |
| Outbox + retries | `flito_impuesto_envios_flit2` + `flito-impuestos.envio-flit2.*` + ADR-0020 | Fila por unidad de envío, `SKIP LOCKED`, max retries, `version` al reemplazar |
| Config por cliente | `flito_tarifas_vigencias` + `FlitoTarifas` (`/flito/tarifas/:companiaId`) | Ruta propia por compañía; entrada desde Clientes |
| Registro append-only | `siigo_factura_envios` | Hecho de envío + destinatarios + origen + actor |
| Cron horario Bogotá | `relojBogota` + `withLock` (`flito-soat-retencion.cron`, `flito-avisos.cron`) | Latido + ventana por hora Colombia |
| Correo en trámites | `FilaTramite` / `tiposTramites` | Destinatario dueño = `compradorPrincipal.correo` (**no** `correoGestor`) |
| Detalle trámite | `ModalDetalleTramite` + `SeccionSoportes` | Sección hermana `SeccionEnvios` |
| Avisos in-app | `flito_avisos_usuario` | Solo referencias; ampliar CHECK de `tipo` |
| PDFs | `flito_soportes` + `soporteVigente()` | Resolver vigentes al **enviar**, no al encolar |

**RN-14 / Bug 14921:** PR [#927](https://github.com/flitsas/flito/pull/927) **mergeado** a `develop` (2026-12-10). Cubre descarte masivo admin de SOAT/impuestos viejos en `solicitado`. Esta Épica **no duplica** ese flujo: el motor solo **consume** estados (`descartado` / no listo) y excluye esos registros de la bandeja/outbox.

**From SMTP:** diferido (`SMTP_FROM` opcional en env). Sin From válido (ni fallback documentado) el runtime **no envía** (incluido «probar envío»).

---

## Alternativas

### Opción 1 — Módulo nuevo `flito-envio-soportes` + outbox propio + registro append-only (recomendada)

Tres tablas (`config`, `outbox`, `registro`) + extensión `sendEmail` + cron multi-slot + PageSlugs propios.

| | |
|---|---|
| **Pros** | Aislado de FLIT2/Siigo; Habeas (outbox sin PII); calca moldes ya aceptados; PR contract-first limpio |
| **Contras** | Tres tablas + cron + permisos nuevos |
| **Esfuerzo** | L (5 PRs seriales ya acordados) |
| **Riesgos** | From pendiente; tamaño PDF 50 MB; PII en registro (como Siigo) |

### Opción 2 — Reusar `notification_outbox` / cola genérica

| | |
|---|---|
| **Pros** | Menos tablas |
| **Contras** | Hoy **no** persiste adjuntos ni cc; semántica distinta (notificaciones internas vs correo con PDFs a terceros) |
| **Esfuerzo** | M–L (habría que ensanchar un contrato ajeno) |
| **Riesgos** | Contaminar consumidores actuales; Habeas peor si se meten blobs |

**Descartada.**

### Opción 3 — Piggyback en `flito_impuesto_envios_flit2`

| | |
|---|---|
| **Pros** | Outbox maduro |
| **Contras** | Destino FLIT1/2 ≠ SMTP; una fila por impuesto, no por trámite+config; no cubre SOAT/derechos |
| **Esfuerzo** | L con deuda semántica alta |
| **Riesgos** | Romper ADR-0020/0021 |

**Descartada.**

---

## Decisión y justificación

**Opción 1.** Habla solo con módulos `flito-*` + `services/email.ts` + `clients` (campo multi-email). No toca legacy `soat`/`tramites`/`liquidacion`. El outbox guarda **solo referencias** (TL-14); el registro append-only (molde Siigo) es la auditoría visible en `ModalDetalleTramite`.

---

## Diagrama de secuencia (Mermaid)

```mermaid
sequenceDiagram
  participant Cron as Cron multi-hora<br/>(relojBogota + withLock)
  participant Cfg as flito_envio_soportes_config
  participant Motor as Motor outbox
  participant S3 as flito_soportes / S3
  participant SMTP as sendEmail (cc+attachments)
  participant Reg as flito_envio_soportes_registro
  participant Aviso as flito_avisos_usuario
  participant UI as Bandeja / ModalDetalle

  Cron->>Cfg: filas activa cuyo slot HH ∈ horas[]
  Cron->>Motor: encolar 1 fila outbox por (config, trámite) listo
  Note over Motor: listo = tipos pedida por config<br/>con soporte vigente; excluye descartado
  Motor->>Motor: SKIP LOCKED lote pendiente
  Motor->>S3: resolver PDF vigentes al enviar (1–3)
  alt From inválido o SMTP off
    Motor-->>Motor: no envía; deja pendiente / avisa módulo
  else tamaño > 50 MB o sin destinatarios
    Motor->>Reg: origen=automatico resultado=error
    Motor->>Aviso: tipo envio_soportes_fallo (refs)
  else OK
    Motor->>SMTP: to + cc + attachments
    SMTP-->>Motor: messageId / error
    alt SMTP ok
      Motor->>Reg: resultado=enviado + destinatarios
    else SMTP fail e intentos < 5
      Motor->>Motor: intentos++; próximo slot cron
    else intentos ≥ 5
      Motor->>Reg: resultado=error
      Motor->>Aviso: fallo definitivo
    end
  end
  UI->>Motor: manual / probar / reenviar (Para/CC actuales de la fila)
  UI->>Reg: historial visible en SeccionEnvios
```

**Reemplazo de soporte (TL-11):** en la tx del reemplazo (misma uña que `reprogramarEnvioComprobante`), si existe outbox/registro previo automático para ese trámite+config → reencolar automático (`version++`, `intentos=0`, estado `pendiente`). **Sin** botón de reenvío manual por reemplazo.

---

## Modelo de datos (Drizzle)

Migración sugerida al integrar: **`0345_flito_envio_soportes.sql`** (última conocida en el worktree: `0343_permisos_descarte_masivo.sql`; **renumerar al integrar** si `develop` avanzó). Schema nuevo: `apps/api/src/db/schema/flito-envio-soportes.ts` + re-export en barril.

### 1. `clients.correos_envio_soportes` (campo nuevo, TL-4)

| Columna | Tipo | Notas |
|---|---|---|
| `correos_envio_soportes` | `text[]` NOT NULL DEFAULT `'{}'` | Multi-email de la compañía; vacío = deshabilita origen «compañía» en UI/motor (no bloquea otros orígenes) |

Índice: no hace falta (lectura por PK de compañía). Validación Zod: cada elemento `isValidEmail`, tope razonable (p. ej. 20).

`clients.email` (varchar 150) **no se reutiliza** como lista: semántica distinta (Siigo/ficha).

### 2. `flito_envio_soportes_config` — fila de configuración

Filtro de la fila = **compañía** (`compania_id` → `clients.id`). En dominio FLITO «cliente» ≡ «compañía» (`docs/dominio.md`); el filtro UI «cliente + compañía» es el selector de `clients` (y, si aplica jerarquía visible, el mismo id). Una compañía puede tener **varias** filas (p. ej. plantillas distintas); todas aplicables al mismo soporte se respetan (decisión P9).

| Columna | Tipo | FK / check |
|---|---|---|
| `id` | uuid PK | |
| `compania_id` | int NOT NULL | → `clients.id` **RESTRICT** |
| `estado` | varchar(12) NOT NULL | CHECK ∈ `activa`,`pausada` |
| `tipos_soporte` | text[] NOT NULL | subset de `{soat,impuesto,derecho}`; length 1–3 |
| `horas` | smallint[] NOT NULL | horas 0–23 Bogotá; length ≥ 1; CHECK elementos |
| `usar_correo_comprador` | boolean NOT NULL DEFAULT true | origen (a) |
| `rol_correo_comprador` | varchar(4) NOT NULL DEFAULT `'para'` | `para`\|`cc` |
| `usar_correos_compania` | boolean NOT NULL DEFAULT false | origen (b); si compañía sin emails → UI deshabilita |
| `rol_correos_compania` | varchar(4) NOT NULL DEFAULT `'cc'` | |
| `correos_libres` | jsonb NOT NULL DEFAULT `'[]'` | `[{email, rol:'para'\|'cc'}]` origen (c) |
| `asunto_plantilla` | varchar(200) NOT NULL | |
| `cuerpo_plantilla_html` | text NOT NULL | escape al render |
| `ultimo_slot_dia` | date | idempotencia cron (día Bogotá ya corrido para un HH) |
| `ultimo_slot_hora` | smallint | |
| `creado_por_id` / `actualizado_por_id` | int | → `users` |
| `created_at` / `updated_at` | timestamptz | |

Índices:
- `idx_flito_envio_soportes_config_compania` (`compania_id`)
- `idx_flito_envio_soportes_config_activa` (`estado`) WHERE `estado = 'activa'`

**No** hay estado persistente `prueba`: «probar envío» es **acción** (TL-5), no modo de fila. Lista global de prueba = **derogada**.

### 3. `flito_envio_soportes_outbox` — cola (solo referencias, TL-14)

Una fila por `(config_id, tramite_id)` **pendiente de drenar** (o terminal de cola). Agrupación = **cliente/config + trámite** (TL-10): un correo por trámite.

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `config_id` | uuid NOT NULL | → config **CASCADE** |
| `tramite_id` | uuid NOT NULL | → `flito_tramites.id` **CASCADE** |
| `estado` | varchar(16) NOT NULL | `pendiente`,`enviado`,`error` |
| `origen_cola` | varchar(12) NOT NULL | `automatico`,`manual`,`probar`,`reenvio` |
| `intentos` | smallint NOT NULL DEFAULT 0 | CHECK 0–5 |
| `proximo_intento_en` | timestamptz | |
| `ultimo_intento_en` | timestamptz | |
| `ultimo_resultado` | varchar(40) | códigos sin PII (`smtp_error`,`sin_from`,`sobrepeso`,…) |
| `soporte_ids` | uuid[] NOT NULL | refs a `flito_soportes` al encolar (pista); **se re-resuelven al enviar** |
| `version` | int NOT NULL DEFAULT 1 | ++ al reprogramar por reemplazo |
| `tomado_por` / `tomado_en` | | arrendamiento SKIP LOCKED |
| `solicitado_por_id` | int NULL | actor si manual/probar/reenvío |
| `created_at` / `updated_at` | | |

Índices:
- `uq_flito_envio_soportes_outbox_config_tramite` UNIQUE (`config_id`,`tramite_id`) WHERE `estado = 'pendiente'` (una pendiente viva)
- `idx_flito_envio_soportes_outbox_cola` (`estado`,`proximo_intento_en`) WHERE `estado = 'pendiente'`

Sin columnas de correo ni blobs.

### 4. `flito_envio_soportes_registro` — historial append-only (molde Siigo)

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `tramite_id` | uuid NOT NULL | → trámites CASCADE |
| `config_id` | uuid | SET NULL si borran config |
| `outbox_id` | uuid | ref blanda |
| `origen` | varchar(12) | `automatico`,`manual`,`probar`,`reenvio` |
| `resultado` | varchar(16) | `enviado`,`error`,`omitido` |
| `destinatarios` | jsonb NOT NULL | `[{correo, origen, rol}]` — PII; purge diferido (TL-14) |
| `soporte_ids` | uuid[] NOT NULL | los que realmente salieron |
| `message_id` | varchar(200) | SMTP |
| `codigo` / `motivo` | | error legible sin PII en logs |
| `solicitado_por` | int | → users |
| `created_at` | timestamptz | |

Índice: `idx_flito_envio_soportes_reg_tramite` (`tramite_id`, `created_at` DESC).  
Trigger anti-UPDATE/DELETE (como Siigo) opcional en la misma migración o follow-up; mínimo: disciplina de servicio append-only.

### 5. Avisos — ampliar `flito_avisos_usuario`

Migración: CHECK `tipo` añade `'envio_soportes_fallo'`; `concepto` puede reutilizar `'soat'|'impuesto'` **o** ampliar con `'tramite'` + `registro_id` = `tramite_id` / id de registro. Recomendación: `concepto = 'tramite'`, `registro_id` = uuid del registro de envío fallido, `tramite_id` poblado. Sin PII en la fila del aviso.

---

## Extensión concreta de `sendEmail`

Archivo: `apps/api/src/services/email.ts`.

```ts
interface SendAttachment {
  filename: string;
  content: Buffer;
  contentType?: string; // default application/pdf
}

interface SendArgs {
  to: string | string[];
  cc?: string | string[];          // NUEVO opcional
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  replyTo?: string;
  attachments?: SendAttachment[];  // NUEVO opcional
}

// from efectivo:
//   address = env.SMTP_FROM ?? (ninguno) → si falta/ inválido: { ok:false, error:'sin_from' }
//   name    = env.SMTP_FROM_NAME
// Hoy usa SMTP_USER como address: se cambia a SMTP_FROM cuando exista;
// sin SMTP_FROM válido NO se envía (decisión Épica). Compat: si SMTP_FROM ausente,
// isSmtpReady()=false para ESTE módulo; otros callers legacy pueden seguir con
// SMTP_USER solo si se documenta waiver — recomendación: gate único
// `fromAddress(): string | null` y sendEmail falla cerrado sin From.
```

Helpers nuevos (mismo archivo o contiguo):
- `isSmtpReady(): boolean` — HOST+USER+PASS **y** From válido.
- Filtro `isValidEmail` ya existe; aplicar a `to` y `cc`.

`env.ts`: añadir `SMTP_FROM: z.string().email().optional()`.

---

## Contrato de endpoints

Montaje: `/api/flito/envio-soportes` · módulo `apps/api/src/modules/flito-envio-soportes/`.  
Auth: `authMiddleware` + `exigirFuncion(...)` (ADR-0023; **no** `requireRole`).  
Filtros con correo/placa → **POST body** (AGENTS.md §14).

| Método | Ruta | Función | Notas |
|---|---|---|---|
| GET | `/config?companiaId=` | `envio_soportes.configurar` / ver | lista filas de la compañía |
| POST | `/config` | configurar | alta |
| PATCH | `/config/:id` | configurar | estado, horas, destinatarios, plantilla, tipos |
| DELETE | `/config/:id` | configurar | soft o hard según RN; preferible pausar |
| POST | `/bandeja/buscar` | `envio_soportes.ver_bandeja` | body: filtros compañía/cliente, estado tiene/falta |
| POST | `/enviar` | `envio_soportes.enviar_manual` | `{tramiteIds, configId}` — usa Para/CC de la fila; **pausada → 422** |
| POST | `/probar` | `envio_soportes.probar` | envía plantilla+PDF al **correo del usuario autenticado** (usuario de prueba); no redirige destinatarios de la fila |
| POST | `/reenviar` | `envio_soportes.reenviar` | `{registroId}` o `{tramiteId,configId}` — Para/CC **actuales** de la fila (TL-6) |
| GET | `/tramites/:tramiteId/envios` | ver (detalle) | historial registro; id opaco en path |

Rate limit en `/enviar`, `/probar`, `/reenviar` (cargas sensibles).

---

## Módulo API y PageSlugs

### PageSlugs (`packages/shared-types/src/permissions.ts`)

| Slug | Etiqueta | Menú |
|---|---|---|
| `flito_envio_soportes` | Envío de soportes | Operaciones (junto a Gestión Trámites) |
| `flito_envio_soportes_config` | Config. envío de soportes | Operaciones / entrada desde Clientes como Tarifas |

Dos slugs = permisos granulares (TL-15): quien ve bandeja no necesariamente edita config.

### Árbol de acciones (`permisos-arbol/gestion.ts` o `operaciones`)

```
pagina.flito_envio_soportes
  accion.envio_soportes.ver_bandeja
  accion.envio_soportes.enviar_manual
  accion.envio_soportes.probar
  accion.envio_soportes.reenviar

pagina.flito_envio_soportes_config
  accion.envio_soportes_config.ver
  accion.envio_soportes_config.editar
```

Migración de siembra de permisos (idempotente) en el bloque que toque UI/API de config o bandeja (3 o 4); admin recibe todo marcado.

### Archivos de módulo API

```
apps/api/src/modules/flito-envio-soportes/
  flito-envio-soportes.routes.ts
  flito-envio-soportes.service.ts          # config CRUD + bandeja
  flito-envio-soportes.destinatarios.ts    # resolución Para/CC
  flito-envio-soportes.outbox.ts           # encolar / tomar / liberar
  flito-envio-soportes.motor.ts            # drenado SMTP + PDF
  flito-envio-soportes.cron.ts             # multi-hora Bogotá
  flito-envio-soportes.reprogramar.ts      # gancho reemplazo soporte
```

Montaje en `server.ts` + start/stop del cron.

---

## Flujo outbox + cron multi-hora + estados

### Estados de la **fila de config**

| Estado | Cron | Manual | Probar |
|---|---|---|---|
| `activa` | encola y drena | sí | sí (si From ok) |
| `pausada` | no encola | **no** (422) | sí (smoke de plantilla/SMTP; no usa destinatarios de fila) |

### Estados de la **outbox**

`pendiente` → (éxito) `enviado` · (fallo <5) sigue `pendiente` con `proximo_intento_en` = próximo slot · (fallo ≥5) `error`.

### Cron

1. Latido cada ~5–10 min (`setInterval`), patrón retención.
2. `relojBogota(ahora)` → `{dia, hora}`.
3. Seleccionar configs `activa` con `hora = ANY(horas)` y slot `(dia,hora)` ≠ `(ultimo_slot_dia, ultimo_slot_hora)`.
4. `withLock('flito-envio-soportes-cron', …)`.
5. Por cada config: hallar trámites de `compania_id` «listos» = todos los `tipos_soporte` de la fila tienen soporte **vigente** ligado al trámite (vía soat/impuesto/derecho del trámite); excluir `descartado` / RN-14.
6. Insertar outbox `pendiente` origen `automatico` (skip si ya hay pendiente viva).
7. Marcar slot corrido en la config.
8. Drenar cola: `FOR UPDATE SKIP LOCKED`, lote acotado; por fila: re-resolver PDFs, validar 1–3 y ≤50 MB, resolver destinatarios, `sendEmail`, escribir registro, avisos si fallo.

Fallidos SMTP: **no** backoff exponencial largo; `proximo_intento_en` = siguiente hora configurada de esa fila (o ahora+latido si aún hay slot). Max **5** intentos.

### Bandeja «tiene / falta»

Vista calculada (no tabla): trámites de compañías con config, proyectando por tipo pedido si hay soporte vigente. Enviados = join a `registro` con `resultado=enviado` (visibles, TL-1).

### Probar envío

POST `/probar`: arma el mismo HTML/PDF que un envío real de un trámite de ejemplo o el seleccionado; `to` = email del usuario de sesión; no escribe destinatarios de la fila en el SMTP; sí puede dejar registro `origen=probar`.

---

## Archivos a crear/modificar por bloque PR

### PR1 — Contract-first

- `apps/api/src/db/migrations/0345_flito_envio_soportes.sql` *(nº al integrar)*
- `apps/api/src/db/schema/flito-envio-soportes.ts` + re-export `schema.ts` / `schema/nucleo.ts` (`correos_envio_soportes`)
- `packages/shared-types/src/flito-envio-soportes.ts` + `index.ts`
- `packages/shared-types/src/permissions.ts` (slugs; siembra puede ir en PR3)
- `apps/api/src/config/env.ts` (`SMTP_FROM`)
- `apps/api/src/services/email.ts` (`cc`, `attachments`, From gate)
- Tests: `email` + schema types
- `npm run contrato:generar` si hay rutas stub

### PR2 — Motor (antes de bandeja)

- `modules/flito-envio-soportes/*.{outbox,motor,destinatarios,cron,reprogramar}.ts`
- Gancho en reemplazo de soportes (`soportes-cambiabilidad` / recibos SOAT-imp-derecho) → `reprogramarEnvioSoportes`
- `server.ts` start/stop cron
- Ampliar CHECK avisos + writer
- Tests motor/cola/reintentos/From cerrado
- **Gate:** verificar HEAD incluye merge de PR #927 (RN-14); si no está en la base, **bloquear** y avisar — no reimplementar

### PR3 — Config API + UI

- routes/service config + PATCH `clients.correos_envio_soportes`
- Web: página `FlitoEnvioSoportesConfig` patrón `/flito/envio-soportes/config/:companiaId` (calco Tarifas)
- Entrada desde `Clients.tsx` / `ServiciosCliente`
- `App.tsx` lazy + `navEntradas` + ayuda
- Migración siembra permisos config
- **adiris** maqueta + ok humano **antes** de `jiwoon`

### PR4 — Bandeja + manual + probar

- routes bandeja/enviar/probar
- Web: `FlitoEnvioSoportes` bandeja (tiene/falta, enviados visibles)
- Permisos bandeja/manual/probar
- E2E del spec de la Épica

### PR5 — Registro / reenvío en `ModalDetalleTramite`

- `GET …/tramites/:id/envios` + `POST /reenviar`
- `SeccionEnvios.tsx` hermana de `SeccionSoportes`
- Wire en `ModalDetalleTramite.tsx`
- adiris slim

---

## Impacto en shared-types

- Nuevo `flito-envio-soportes.ts`: estados, DTO config, bandeja, registro, tipados destinatario.
- `PageSlug` + defaults de rol (`admin`, y quién opere envíos — **no** inventar rol `operaciones`).
- Árbol `permisos-arbol`.
- Grep obligatorio de usos al tocar `PAGES` / nav.

---

## Notas operativas por agente

| Agente | Notas |
|---|---|
| **danny** | PR1–2 y API de 3–5; imports `.js`; SQL a mano; no `drizzle-kit`; P1 = tests del WI |
| **jiwoon** | Tras ok adiris; 4 estados; datos solo `api.ts`; PageSlug + lazy |
| **adiris** | Full bandeja+config antes UI; slim sección detalle |
| **albert** | PR1 (y PR2 si toca avisos CHECK) |
| **william** | Siempre: correo = PII; body no query; outbox sin PII; registro con destinatarios |
| **max B** | Matriz por bloque; mutantes en resolución destinatarios / retries / pausada |
| **pr-monitor** | Tras cada PR; merge a develop |

---

## Riesgos abiertos y qué falta decidir

| Riesgo | Mitigación |
|---|---|
| `SMTP_FROM` aún no lo entrega David | Código completo; runtime no envía sin From; no bloquea merge de contract/motor |
| PDFs > 50 MB | Fallo con aviso módulo + registro `sobrepeso`; no partial send |
| Varias configs misma compañía | N correos por trámite (uno por config); documentar en UI |
| PII en `registro.destinatarios` | Molde Siigo; purge futuro; no loguear correos |
| Race reemplazo vs drenado | `version` en outbox (molde FLIT2) |
| RN-14 | Consumir `descartado`; PR #927 ya en develop |
| `clients` ancho | Solo columna `text[]` nueva; no reabrir ficha entera |
| Memoria desactualizada | Ignorar «cron 1×/día» y «lista prueba» del topic viejo — manda el plan P9 |

**No bloqueante de producto** para arrancar PR1–2. Bloqueante de **envío real en DEV**: From válido en `flit-gitops` cuando David lo pase.

---

## Orden de implementación (cerrado)

1. Contract → 2. Motor → 3. Config API+UI → 4. Bandeja+manual+probar → 5. ModalDetalle  
Motor **antes** de bandeja (TL-17).
