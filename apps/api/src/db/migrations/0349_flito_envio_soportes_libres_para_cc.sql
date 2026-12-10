-- Épica #14712 — «Otros correos» (origen `libre`) puede ir en Para y en CC a la vez. Decisión de David (2026-12-10).
--
-- La 0345 creó `ck_flito_envio_soportes_config_origenes` con `NOT (para_origenes && cc_origenes)`: ningún origen podía
-- estar en los dos roles. Ahora la regla solo aplica a `comprador` y `compania`; `libre` puede repetirse en ambos.
-- Va en migración nueva porque la 0345 ya está aplicada en DEV (AGENTS.md regla 6: una migración aplicada no se edita).
--
-- `ck_flito_envio_soportes_config_libres` NO cambia: sigue prohibiendo el mismo correo en Para y en CC
-- (`NOT (para_libres && cc_libres)`) y exige libres ⇔ origen `libre` en cada rol.
-- La tabla no tiene disparadores WORM (el append-only es `flito_envio_soportes_registro`); el CHECK nuevo es más laxo
-- que el anterior, así que toda fila existente lo cumple.
-- Idempotente: DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT. Sin BEGIN/COMMIT: el runner aplica cada fichero en una tx.

ALTER TABLE flito_envio_soportes_config DROP CONSTRAINT IF EXISTS ck_flito_envio_soportes_config_origenes;
ALTER TABLE flito_envio_soportes_config ADD CONSTRAINT ck_flito_envio_soportes_config_origenes CHECK (
  cardinality(para_origenes) >= 1
  AND para_origenes <@ ARRAY['comprador','compania','libre']::text[]
  AND cc_origenes <@ ARRAY['comprador','compania','libre']::text[]
  AND NOT (array_remove(para_origenes, 'libre') && cc_origenes)
);
