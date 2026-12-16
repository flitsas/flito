# ADR-0060 — Envío de soportes por correo: módulo propio, outbox de referencias, registro append-only y extensión de `sendEmail`

- **Estado:** Propuesto — 2026-12-10 (architecture-agent). Pendiente de aceptación del Líder Técnico humano.
- **Fecha:** 2026-12-10
- **Work item:** Épica ADO #14712 «Envío automático de soportes por correo». Sin Features/HUs por defecto (trabajo sobre la Épica en 5 PRs). Rama `EPICA/14712-davidchica-envio-soportes-correo`.
- **Supersedes:** ninguno.
- **Relacionado:**
  - ADR-0020 / ADR-0021 — outbox hacia FLIT 1/2 (molde de cola; **no** se reutiliza la tabla).
  - ADR-0023 / ADR-0025 — permisos por página/acción (PageSlug granulares).
  - ADR-0052 — reemplazo de soportes (gancho de reenvío automático).
  - Plan P9 cerrado: `pica-14712-env-o-soportes.plan.md`.
  - Diseño: [`docs/diseno/epica-14712-envio-soportes-correo.md`](../diseno/epica-14712-envio-soportes-correo.md).
- **Módulos:** nuevo `flito-envio-soportes`; toca `services/email.ts`, `clients` (columna multi-email), avisos, gancho de reemplazo de soportes, web (bandeja/config/`ModalDetalleTramite`). No mezcla con legacy `soat` / `tramites` / `liquidacion`.

## Contexto

Hay que mandar 1–3 PDFs de soportes por correo (SMTP institucional) cuando el trámite cumple la config del cliente, en automático (N horas/día Bogotá) o manual, con Para/CC desde comprador + correos de compañía + texto libre. El `sendEmail` actual no admite `cc` ni `attachments`. `notification_outbox` no guarda adjuntos. El outbox de impuestos es para FLIT 1/2, no para SMTP.

## Decisión

1. **Módulo nuevo** `flito-envio-soportes` con tres tablas: `flito_envio_soportes_config`, `flito_envio_soportes_outbox` (solo referencias a trámites/soportes), `flito_envio_soportes_registro` (append-only, molde `siigo_factura_envios`).
2. **Extender** `sendEmail` con `cc?` y `attachments?` opcionales; From = `SMTP_FROM` (diferido). Sin From válido no se envía.
   > **Nota (2026-12-15, decisión de David, Épicas #14712 y #14911):** el From sale **solo** del ajuste editable en el sistema (`flito_envio_soportes_ajustes.remitente`, Envío de soportes › Configuración de envíos). La variable `SMTP_FROM` queda **retirada**. Sin remitente guardado no se envía; el resto de correos sigue saliendo desde `SMTP_USER`.
3. **Campo** `clients.correos_envio_soportes text[]` para multi-email de compañía.
4. **Cron** multi-hora con `relojBogota` + `withLock`; fallos SMTP reencolan al próximo slot; máx. 5 intentos; tope 25 MB (Q4). Además, disparo al asociar en el latido (Q2) y adjuntos PDF/JPEG/PNG (Q3).
5. **Reemplazo de soporte** → solo reencola automático (`version++`); reenvío manual usa Para/CC actuales de la config.
6. **PageSlugs** `flito_envio_soportes` y `flito_envio_soportes_config` con acciones granulares.
7. **RN-14:** consumir descarte masivo de PR #927; no reimplementar.
8. **Orden PR:** contract → motor → config → bandeja → detalle (motor antes que bandeja).
9. **Histórico (decisión A de David).** El envío **automático** solo toma los trámites que **quedan listos en o después de** la referencia `flito_envio_soportes_config.elegible_desde`. Instante de referencia: se fija cuando la compañía **estrena config** (la primera versión, que siempre arranca `en_prueba`, ver 10) y **se mueve al instante de la primera transición a `activa`** de la config vigente (decisión P-2 de David): al cliente solo le llega lo que quede listo **después de activar**. «Primera transición» = la versión previa no pausada más reciente es `en_prueba` (cubre `en_prueba → activa` y `en_prueba → pausada → activa`; `resolverVersionConfig` + una lectura del historial dentro de la transacción de guardado). El resto de versiones la **heredan**: editar Para/CC/horas/asunto, pausar o reanudar (`activa ↔ pausada`) y pasar de `activa` a `en_prueba` **no** la mueven; volver a `en_prueba` y activar otra vez **sí** la mueve de nuevo. Se reinicia también (a `now()`) si la compañía se queda **sin config abierta** y vuelve a crear una. Criterio de «quedó listo después»: `GREATEST(COALESCE(vinculo_cambiado_en, subido_en))` de los soportes elegidos para los tipos pedidos `>= elegible_desde` (`vinculo_cambiado_en` lo mantiene solo el disparador de 0345; ningún código lo asigna). El barrido del slot ya no recorre el histórico de la compañía: parte de los soportes tocados desde `max(desde, elegible_desde)` (índice parcial `idx_flito_soportes_vinculo_cambiado`). El envío **manual** no mira la referencia: puede mandar trámites listos desde antes. CHECK `elegible_desde <= vigente_desde`. Consecuencias: (a) lo que queda listo durante `en_prueba` **no** se manda al cliente por el automático al pasar a `activa` (es anterior a la referencia movida); si hace falta, se manda con el envío manual; (b) un trámite listo antes de la referencia al que luego se le reemplaza o asocia un soporte pedido vuelve a ser elegible (su «listo» pasa a ser posterior); (c) si el trámite se liga a su SOAT/impuesto/derecho de tránsito **después** de que el soporte ya estaba asociado al padre, ese cambio no mueve `vinculo_cambiado_en` y el trámite no entra al automático (el manual sí).
10. **Config nueva en prueba (A2).** Toda config nueva (compañía sin config abierta) arranca `estado = 'en_prueba'`: default de la columna y regla de `resolverVersionConfig`/`fijarConfigEnvioSoportes` (pedir otro estado → 422 `config_nueva_en_prueba`; `en_prueba` sin usuario de prueba → 422 `sin_usuario_prueba`).
11. **Mapeo tipo → dominio (B, confirmado por David).** `TIPOS_BD_POR_TIPO_ENVIO_SOPORTES` (shared-types), alcanzado siempre por el padre ligado al trámite (RN-14), uno por tipo (el vigente más reciente). Tipos del envío: `soat`, `impuesto`, `derecho_transito`. SOAT = **solo** `factura_soat` (`documento_adicional_soat`, anexo del alta, no cuenta ni se adjunta — DESV-1). Impuesto = **solo el pago** `recibo_caja_impuesto` (P-1: la liquidación `recibo_impuesto_sin_marca_agua` y el recibo con marca de agua `recibo_impuesto` no cuentan como «impuesto presente» ni se adjuntan). Derecho de tránsito = `derecho_transito` en el envío (clave de `tipos_soporte` de la config y su CHECK, etiqueta «Derecho de tránsito», adjunto `<PLACA>-derecho-transito.<ext>`), que mapea al valor almacenado `flito_soportes.tipo = 'derecho_tramite'` (DESV-2: es derecho de **tránsito**, no de trámite; renombrar el valor almacenado y el módulo `flito-derechos` queda **fuera** de esta Épica). `carga_organismo` no cuenta: es el soporte de la recarga de la bolsa de tránsito y nunca cuelga de un derecho. Tampoco cuentan `factura_venta`, `comprobante_pago`, `documento_tramite` ni `consolidado_comprobantes`.
12. **Cuerpo fijo (D3).** El cuerpo del correo es una plantilla fija de FLITO (`renderCuerpo` en `flito-envio-soportes.correo.ts`): español, placa escapada y la lista de adjuntos (tipo + nombre `<PLACA>-<tipo>.<ext>`, tipo en kebab-case: `derecho-transito`), aviso de prueba en `en_prueba`/«Probar». Se elimina `cuerpo_plantilla_html` de la config. El asunto sigue siendo la plantilla de la fila (`{{placa}}`) + « - DD/MM/AAAA» con la fecha Bogotá del envío.
13. **Correos de la compañía (D4).** `fijarCorreosEnvioSoportesCompania` fija `clients.correos_envio_soportes` (≤ 10, minúsculas, sin repetidos; vacío deshabilita el origen) y deja la entrada en el historial del cliente (`audit_logs`, `resource = 'client'`, el mismo que usa `PATCH /api/clients/:id`) en la misma transacción, con un detalle **sin correos** (solo cuántos se agregaron/quitaron). Idempotente. La ruta HTTP y la UI (config y ficha del cliente) son del bloque 3.

## Alternativas consideradas

- Reusar `notification_outbox`: sin adjuntos; descartada.
- Ensachar `flito_impuesto_envios_flit2`: destino y cardinalidad distintos; descartada.
- Lista global de destinatarios «en prueba»: derogada en P9; «probar envío» va al usuario autenticado.

## Consecuencias

- (+) Contrato SMTP compartido mejora sin romper callers (params opcionales).
- (+) Habeas: outbox sin PII; registro con destinatarios y purge futuro.
- (−) Tres tablas + cron + dos páginas; From pendiente para smoke real.
- Obliga: migración SQL a mano (~0345 al integrar), `albert` + `william`, maqueta `adiris` antes de UI.
