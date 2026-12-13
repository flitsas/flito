-- 0364_flito_avisos_logistica_push.sql
-- Épica #15021 «Logística: la recogida del día», bloque 5 (avisos de logística y web push) — ADR-0062 (f) W1 e (i) AV1,
-- diseño docs/diseno/epica-15021-logistica-recogida-del-dia.md §5.5. Autor: equipo FLITO.
--
-- En este orden:
--   1. `flito_avisos_usuario`: `concepto`, `registro_id` y `motivo` admiten NULL (los avisos de logística no los llevan).
--   2. Columnas nuevas, todas REFERENCIAS (ADR-0049 §7: ningún dato del titular; los nombres se resuelven al leer):
--      `ref_tipo` + `ref_id`, `organismo_codigo` (→ organismos_transito_config), `compania_id` (→ clients), `cantidad`,
--      `clave` (idempotencia por usuario) y la cola del push (`push_estado`, `push_intentos`, `push_proximo_en`).
--      Las dos FK son informativas: `ON DELETE SET NULL` (un aviso nunca impide borrar su organismo o su compañía).
--   3. CHECK: los de `concepto` y `motivo` pasan a `… IS NULL OR … IN (…)`; `flito_avisos_usuario_solicitud_chk` los
--      sigue exigiendo en `solicitud_retirada` (lo existente no cambia); `tipo` admite los diez tipos. Todos con
--      `NOT VALID` + `VALIDATE`: las filas existentes (solo `solicitud_retirada`, completas) cumplen.
--   4. Índices: único parcial `(usuario_id, clave)` (los NULL no chocan: el único viejo
--      `(usuario_id, tipo, concepto, registro_id)` se queda) e índice parcial de la cola del push.
--      Historial RN-AV6: paginación por cursor, `(usuario_id, creado_en DESC, id DESC)` (el orden de la página y la
--      comparación fila contra fila del cursor).
--   5. Tabla `flito_push_suscripciones`: el `endpoint` es una capacidad (único; nunca se loguea ni se devuelve).
-- Sin BEGIN/COMMIT propio: el runner envuelve el archivo en una transacción (README de migraciones). Idempotente:
-- IF NOT EXISTS, DROP CONSTRAINT IF EXISTS + ADD; la 2.ª corrida no cambia nada.

-- 1. NULL en los campos propios de `solicitud_retirada` ───────────────────────────────────────────────────────
ALTER TABLE flito_avisos_usuario ALTER COLUMN concepto DROP NOT NULL;
ALTER TABLE flito_avisos_usuario ALTER COLUMN registro_id DROP NOT NULL;
ALTER TABLE flito_avisos_usuario ALTER COLUMN motivo DROP NOT NULL;

-- 2. Columnas nuevas (referencias y cola del push) ──────────────────────────────────────────────────────────────
ALTER TABLE flito_avisos_usuario
  ADD COLUMN IF NOT EXISTS ref_tipo varchar(20),
  ADD COLUMN IF NOT EXISTS ref_id uuid,
  ADD COLUMN IF NOT EXISTS organismo_codigo varchar(5) REFERENCES organismos_transito_config(codigo) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS compania_id integer REFERENCES clients(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cantidad integer,
  ADD COLUMN IF NOT EXISTS clave varchar(160),
  ADD COLUMN IF NOT EXISTS push_estado varchar(16) NOT NULL DEFAULT 'no_aplica',
  ADD COLUMN IF NOT EXISTS push_intentos smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS push_proximo_en timestamptz;

-- 3. CHECK (DROP IF EXISTS + ADD NOT VALID + VALIDATE) ───────────────────────────────────────────────────────────
ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_tipo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_tipo_chk
  CHECK (tipo IN ('solicitud_retirada', 'ot_asignada', 'ot_cerrada', 'novedad_recogida', 'llegada_flit',
                  'entrega_programada', 'entregado', 'alerta_sin_recoger', 'alerta_ot_abierta', 'alerta_en_flit')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_tipo_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_concepto_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_concepto_chk
  CHECK (concepto IS NULL OR concepto IN ('soat', 'impuesto')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_concepto_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_motivo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_motivo_chk
  CHECK (motivo IS NULL OR motivo IN ('anulado', 'abortado', 'revocado')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_motivo_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_solicitud_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_solicitud_chk
  CHECK (tipo <> 'solicitud_retirada' OR (concepto IS NOT NULL AND registro_id IS NOT NULL AND motivo IS NOT NULL)) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_solicitud_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_ref_tipo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_ref_tipo_chk
  CHECK (ref_tipo IS NULL OR ref_tipo IN ('recogida', 'recogida_ot', 'traslado', 'novedad')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_ref_tipo_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_cantidad_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_cantidad_chk
  CHECK (cantidad IS NULL OR cantidad >= 0) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_cantidad_chk;

ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_push_estado_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_push_estado_chk
  CHECK (push_estado IN ('no_aplica', 'pendiente', 'enviado', 'sin_suscripcion', 'fallido')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_push_estado_chk;

-- 4. Índices ─────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_avisos_usuario_clave
  ON flito_avisos_usuario (usuario_id, clave) WHERE clave IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_avisos_usuario_push_pendiente
  ON flito_avisos_usuario (push_proximo_en) WHERE push_estado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_avisos_usuario_historial
  ON flito_avisos_usuario (usuario_id, creado_en DESC, id DESC);

-- 5. Suscripciones de web push ───────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_push_suscripciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  p256dh varchar(200) NOT NULL,
  auth varchar(100) NOT NULL,
  plataforma varchar(20),
  creada_en timestamptz NOT NULL DEFAULT now(),
  ultimo_exito_en timestamptz,
  fallos_consecutivos smallint NOT NULL DEFAULT 0,
  CONSTRAINT flito_push_suscripciones_plataforma_chk
    CHECK (plataforma IS NULL OR plataforma IN ('ios_pwa', 'android', 'escritorio', 'otro'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_push_suscripciones_endpoint ON flito_push_suscripciones (endpoint);
CREATE INDEX IF NOT EXISTS idx_flito_push_suscripciones_usuario ON flito_push_suscripciones (usuario_id);
