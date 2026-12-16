-- Épica #14706 (ADR-0059) — doble factor TOTP opt-in por usuario. Bloque F0, contract-first.
--
-- 1. `user_mfa` (1:1 con `users`): el secreto TOTP vigente y, aparte, el pendiente de una vinculación o rotación sin
--    confirmar (vence a los 15 min, lo decide el servicio). Ambos cifrados con AES-256-GCM y la llave dedicada
--    `MFA_ENC_KEY` (ADR-0059 D2). `exigido` = el admin obliga a vincular en el próximo login (D7). `ultimo_paso` es el
--    anti-replay: último time-step TOTP aceptado. La ausencia de fila = inactivo y no exigido.
--    CHECKs de paquete: el vigente es todo nulo o todo no nulo (y va a la par de `activado_en`); ídem el pendiente,
--    incluido `pendiente_creado_en`.
--
-- 2. `user_mfa_codigos_respaldo`: 10 códigos de un solo uso por vinculación, guardados como HMAC (32 bytes), nunca en
--    claro. `usado_en` lo marca el consumo atómico (`UPDATE … WHERE usado_en IS NULL RETURNING`).
--
-- Ambas con FK a `users(id)` ON DELETE CASCADE. No toca `users` (el correo obligatorio es regla de aplicación, sin
-- NOT NULL ni índice único: puede haber históricos sin correo o duplicados, ADR-0059 D8). Sin backfill.
--
-- Idempotente: CREATE TABLE / INDEX IF NOT EXISTS, constraints dentro de la tabla.

CREATE TABLE IF NOT EXISTS user_mfa (
  user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  exigido boolean NOT NULL DEFAULT false,
  secreto_cipher bytea,
  secreto_iv bytea,
  secreto_auth_tag bytea,
  secreto_aad_nonce uuid,
  secreto_key_version smallint,
  pendiente_cipher bytea,
  pendiente_iv bytea,
  pendiente_auth_tag bytea,
  pendiente_aad_nonce uuid,
  pendiente_key_version smallint,
  pendiente_creado_en timestamptz,
  ultimo_paso bigint,
  activado_en timestamptz,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_user_mfa_activo_con_secreto CHECK ((activado_en IS NULL) = (secreto_cipher IS NULL)),
  CONSTRAINT ck_user_mfa_secreto_paquete CHECK (
    num_nulls(secreto_cipher, secreto_iv, secreto_auth_tag, secreto_aad_nonce, secreto_key_version) IN (0, 5)
  ),
  CONSTRAINT ck_user_mfa_pendiente_paquete CHECK (
    num_nulls(pendiente_cipher, pendiente_iv, pendiente_auth_tag, pendiente_aad_nonce, pendiente_key_version,
              pendiente_creado_en) IN (0, 6)
  )
);
COMMENT ON TABLE user_mfa IS 'Épica #14706 (ADR-0059): doble factor TOTP por usuario. Secretos cifrados con MFA_ENC_KEY (AES-256-GCM). Nunca se loguean ni se devuelven.';

CREATE TABLE IF NOT EXISTS user_mfa_codigos_respaldo (
  id bigserial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  codigo_hash bytea NOT NULL,
  usado_en timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_user_mfa_codigos_respaldo_hash CHECK (octet_length(codigo_hash) = 32)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_mfa_codigos_respaldo_usuario_hash
  ON user_mfa_codigos_respaldo (user_id, codigo_hash);
CREATE INDEX IF NOT EXISTS ix_user_mfa_codigos_respaldo_vigentes
  ON user_mfa_codigos_respaldo (user_id) WHERE usado_en IS NULL;
COMMENT ON TABLE user_mfa_codigos_respaldo IS 'Épica #14706 (ADR-0059): códigos de respaldo de un solo uso, como HMAC-SHA256 (32 bytes). Nunca en claro.';
