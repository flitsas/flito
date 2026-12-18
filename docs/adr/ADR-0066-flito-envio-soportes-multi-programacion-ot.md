# ADR-0066 — Envío de soportes: multi-programación por compañía y destinatario organismo de tránsito (OT)

- **Estado:** Propuesto — 2026-12-18 (architecture-agent). Pendiente de aceptación del Líder Técnico humano.
- **Fecha:** 2026-12-18
- **Work item:** Bug ADO #15200 «[Envío de soportes] – Multi-programación, destinatario OT y correo en organismos». Padre: Épica #14712 (sin Feature).
- **Supersedes (parcial):** el punto de ADR-0060 / delta D2 que fija **una** configuración abierta por compañía (`uq_flito_envio_soportes_config_abierta`) y el unique de corrida/outbox a grano compañía. El resto de ADR-0060 (módulo, outbox de referencias, registro append-only, A2 `en_prueba`, plantilla fija, remitente en ajustes) **sigue vigente**.
- **Relacionado:** diseño [`docs/diseno/bug-15200-multi-programacion-ot-envio-soportes.md`](../diseno/bug-15200-multi-programacion-ot-envio-soportes.md); Bug #15151 (manual libre); ADR-0060.
- **Módulos:** `flito-envio-soportes`; `tramites/transito-config` (`organismos_transito_config`); web `TransitoOrganismos` + config envíos. No mezcla con legacy.

## Contexto

La Épica #14712 y el residual #15151 dejaron el motor con una sola config abierta por compañía y orígenes `comprador | compania | libre`. Producto pide (intake P9 cerrado): varias programaciones abiertas, envío también a organismo(s) de tránsito con correo en ficha OT, y que dos programaciones aplicables generen dos correos. El unique de outbox pendiente `(tramite_id, compania_id)` y el de corridas `(compania_id, dia, hora)` lo impiden.

## Decisión

1. **Línea de programación (`linea_id`)** en `flito_envio_soportes_config`: N filas abiertas por compañía; una abierta por `linea_id`. Editar cierra solo esa línea y abre sucesora. Nueva programación = nuevo `linea_id` + A2 `en_prueba`.
2. **DROP** `uq_flito_envio_soportes_config_abierta`; **CREATE** unique parcial por `linea_id` WHERE `vigente_hasta IS NULL`.
3. **Origen `organismo`** + columna `organismos_codigos text[]` (lista fija al guardar). Correo del OT en `organismos_transito_config.correo_envio_soportes` (nullable), editable en `/transito/organismos` → Editar.
4. **Outbox** lleva `config_id`; uniques parciales pendientes: `(tramite_id, config_id)` con config, y `(tramite_id, compania_id)` sin config (manual libre).
5. **Corridas** UNIQUE `(config_id, dia, hora)` — a la hora X, un slot por programación aplicable.
6. **Idempotencia automático** del registro: `(tramite_id, config_id, firma)` en modo real enviado — no solo compañía.
7. OT sin correo: se omite en resolución; no bloquea config ni envío manual (Para libre).
8. Migración a mano **`0381_flito_envio_soportes_multi_programacion_ot.sql`** (siguiente libre tras 0380).

## Alternativas consideradas

- Solo dropear el unique abierto sin `linea_id`: no da N programaciones reales con historial. Descartada.
- Tabla N:M de organismos por config: over-design frente a `text[]` del módulo. Descartada.

## Consecuencias

- (+) Cumple repro Bug #15200 y realinea con «una o más configs» de la Épica.
- (+) Outbox/cron coherentes con «ambos correos».
- (−) API/UI de config pasan a lista de programaciones; `configAbierta` singular deja de ser el default del automático.
- (−) PII adicional (correo OT): `logPiiAccess` en lecturas; audit sin correo en claro.
- Obliga: `albert` + `william` en el PR; gates `max` B sobre multi-config y destinos OT.
