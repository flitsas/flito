-- 0368_flito_logistica_flit.sql
-- Épica #15021, N2 (delta `docs/diseno/epica-15021-n2-b3u-delta.md` §5) — la API de FLIT (`flito-logistica-flit.routes.ts`).
-- Una sola migración para N2, en tres partes idempotentes. Solo datos de permisos y dos cambios de esquema que no
-- reescriben filas: sin BEGIN/COMMIT (el runner la aplica en su transacción, `migrations/README.md`). Reservada como
-- 0366, numerada 0368 al integrar: la siguiente libre tras la 0365 y la 0366 de B4 y la 0367 de B2a.

-- Las partes 2 y 3 piden ACCESS EXCLUSIVE sobre `flito_logistica_traslado_lts` y `flito_avisos_usuario` (forma de la
-- 0313/0314/0331): sin un límite, un lock ajeno las dejaría esperando sin ningún error en el log, con las lecturas de
-- esas tablas encoladas detrás. Así falla a los 5 s y queda visible en el initContainer.
SET LOCAL lock_timeout = '5s';

-- ── Parte 1: la función «Recibir en FLIT»─────────────────────────────────────────────────────────────────────────
-- `logistica.flit.recibir`: confirmar con su usuario lo que llega a FLIT con un mensajero (con «No llegó» por
-- documento) o por correo (`POST /recepciones` y `POST /recepciones/correo`). Las demás rutas de N2 reusan funciones
-- que ya existen (`logistica.consola.ver`, `logistica.traslado.registrar`, `logistica.actas.entregar`).
--
-- Árbol: OPCIONAL de `accion.logistica.despachar_entregar_devolver`, como su hermana `logistica.actas.despachar` y como
-- `logistica.actas.firmar_flit` (0286): nace con su `padre_codigo` y se concede aparte. `modulo`, `tipo` y
-- `padre_codigo` son los de la hermana; `nivel` (NULL) y `orden` (0) también, por el valor por defecto de la columna
-- (así la tupla queda en la forma que pliegan los tests de migraciones).
-- Siembra con la forma de la 0357: `ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM` (repetirla no reescribe nada).
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo) VALUES
  ('logistica.flit.recibir', 'logistica', 'Recibir en FLIT', 'Confirmar con su usuario lo que llega a FLIT con un mensajero o por correo, y marcar lo que no llegó.', 'operacion', 'accion.logistica.despachar_entregar_devolver')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion, EXCLUDED.tipo, EXCLUDED.padre_codigo);

-- Reparto: solo `admin` (ADR-0022 AC2, diseño §8), y solo la operación, como la 0366: la cadena de su padre
-- (`accion.logistica.despachar_entregar_devolver` → `pagina.flito_logistica` → `menu.operaciones`) ya la tiene
-- sembrada. Ni `proveedor` (las dos rutas son `soloSinEnlace()`) ni `operaciones` (no existe). El resto lo concede el
-- panel. JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'logistica.flit.recibir')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- ── Parte 2: «No llegó» por documento (`[DECIDIDO-EQUIPO P4]`) ────────────────────────────────────────────────────
-- La recepción con excepciones deja la LÍNEA pendiente (`en_ruta`) y marcada: el documento sigue en el grupo de su
-- mensajero hasta otra recepción que lo incluya (la marca queda como historia) o hasta que Operaciones devuelva el
-- viaje. Las tres columnas van juntas o ninguna (CHECK todo o nada). El motivo es texto del usuario: no va a logs ni a
-- `audit()`.
ALTER TABLE flito_logistica_traslado_lts
  ADD COLUMN IF NOT EXISTS no_llego_motivo VARCHAR(300),
  -- Sin ON DELETE a propósito (NO ACTION): un SET NULL rompería el CHECK todo o nada de abajo.
  ADD COLUMN IF NOT EXISTS no_llego_por_id INTEGER REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS no_llego_en TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ck_flito_log_traslado_lts_no_llego'
       AND conrelid = 'flito_logistica_traslado_lts'::regclass
  ) THEN
    ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_no_llego CHECK (
      (no_llego_motivo IS NULL AND no_llego_por_id IS NULL AND no_llego_en IS NULL)
      OR (btrim(coalesce(no_llego_motivo, '')) <> '' AND no_llego_por_id IS NOT NULL AND no_llego_en IS NOT NULL)
    );
  END IF;
END $$;

-- ── Parte 3: el aviso `entrega_anulada` (`[DECIDIDO-EQUIPO P13]`) ─────────────────────────────────────────────────
-- «Anular programación» (antes del despacho) avisa al mensajero del acta (campana + push). Sin el tipo en el CHECK,
-- `encolarAvisoLogistica` fallaría dentro de la transacción y tumbaría la anulación (R11). Misma forma de la 0362.
ALTER TABLE flito_avisos_usuario DROP CONSTRAINT IF EXISTS flito_avisos_usuario_tipo_chk;
ALTER TABLE flito_avisos_usuario ADD CONSTRAINT flito_avisos_usuario_tipo_chk
  CHECK (tipo IN ('solicitud_retirada', 'ot_asignada', 'ot_cerrada', 'novedad_recogida', 'llegada_flit',
                  'entrega_programada', 'entregado', 'alerta_sin_recoger', 'alerta_ot_abierta', 'alerta_en_flit',
                  'entrega_anulada')) NOT VALID;
ALTER TABLE flito_avisos_usuario VALIDATE CONSTRAINT flito_avisos_usuario_tipo_chk;
