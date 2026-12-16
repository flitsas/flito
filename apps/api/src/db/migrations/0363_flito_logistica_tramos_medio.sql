-- 0363_flito_logistica_tramos_medio.sql
-- Épica #15021 (pieza N1) — ADR-0062 (b), (d) y (e); diseño docs/diseno/epica-15021-logistica-recogida-del-dia.md
--   §5.2 (clave de motivos) y §5.3 (tramos, líneas y firmas).
-- Autor: equipo FLITO.
--
-- Qué hace:
--   1. Traslados (tramos): `medio`, `transportadora`, `guia`, `costo`, `evento_origen` y `evento_ref`, con sus CHECK
--      (medio válido por ruta incluido) y el único `uq_flito_log_traslados_evento`, que hace idempotente el tramo de
--      un evento. Las filas viejas quedan en `medio = 'mensajero'` y `evento_origen = 'manual'`, que es lo correcto.
--   2. Líneas: `concepto_precio` pasa a varchar(30) (`logistica_flit_cliente` tiene 22 caracteres; ampliar un varchar
--      no reescribe la tabla), `cobra_en_linea_id` (FK a la propia tabla), `precio_fijado_por_id/en`, y los CHECK de
--      concepto, precio (reemplaza `precio_legado`), `incluido`, puntero de cobro (`cobra_en`) y `sin_tarifa`.
--   3. Firmas: `modo` ('dibujada' | 'sesion'); `firma_storage_key` admite NULL; CHECK dibujada ⇒ imagen y
--      sesión ⇒ usuario.
--   4. Motivos de llegada: `clave` con único parcial y las semillas del sistema `ruta_por_flit` y `correo_externo`.
--      Si ya existe un motivo con ese nombre y sin clave (lo creó Operaciones), se le pone la clave en vez de duplicarlo.
--      Los dos quedan activos: un motivo del sistema no se puede desactivar desde la UI (409).
--
-- Reglas:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: IF NOT EXISTS en columnas e índices; DROP CONSTRAINT IF EXISTS + ADD en los CHECK y la FK;
--     ON CONFLICT DO NOTHING en las semillas.
--   - Los CHECK nuevos entran NOT VALID y luego VALIDATE: si un ambiente tiene un valor inesperado, la migración falla
--     con ruido, que es lo correcto (el lock lo sostiene la transacción del runner hasta el COMMIT).

-- ---------------------------------------------------------------------------
-- 1. Traslados: medio, datos externos y evento de origen
-- ---------------------------------------------------------------------------
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS medio varchar(15) NOT NULL DEFAULT 'mensajero';
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS transportadora varchar(120);
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS guia varchar(80);
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS costo numeric(14,2);
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS evento_origen varchar(20) NOT NULL DEFAULT 'manual';
ALTER TABLE flito_logistica_traslados ADD COLUMN IF NOT EXISTS evento_ref uuid;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_medio;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_medio
  CHECK (medio IN ('mensajero','correo_externo','paqueteria','tercero')) NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_medio;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_medio_ruta;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_medio_ruta CHECK (
  (origen = 'organismo' AND destino = 'cliente' AND medio = 'mensajero')
  OR (origen = 'organismo' AND destino = 'flit' AND medio IN ('mensajero','correo_externo'))
  OR (origen = 'flit' AND destino = 'cliente' AND medio IN ('mensajero','paqueteria','tercero'))) NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_medio_ruta;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_transportadora;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_transportadora
  CHECK (medio NOT IN ('correo_externo','paqueteria') OR btrim(coalesce(transportadora,'')) <> '') NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_transportadora;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_guia;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_guia
  CHECK (medio <> 'paqueteria' OR btrim(coalesce(guia,'')) <> '') NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_guia;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_costo;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_costo
  CHECK (costo IS NULL OR costo >= 0) NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_costo;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_costo_externo;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_costo_externo
  CHECK (medio NOT IN ('correo_externo','paqueteria') OR costo IS NOT NULL) NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_costo_externo;

ALTER TABLE flito_logistica_traslados DROP CONSTRAINT IF EXISTS ck_flito_log_traslados_evento_origen;
ALTER TABLE flito_logistica_traslados ADD CONSTRAINT ck_flito_log_traslados_evento_origen
  CHECK (evento_origen IN ('manual','cierre_ot','recepcion_correo','entrega_programada','salida_externa')) NOT VALID;
ALTER TABLE flito_logistica_traslados VALIDATE CONSTRAINT ck_flito_log_traslados_evento_origen;

-- Reintentar el mismo evento no duplica el tramo (un tramo por evento, compañía y destino).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_traslados_evento
  ON flito_logistica_traslados (evento_origen, evento_ref, compania_id, destino) WHERE evento_ref IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Líneas: concepto ampliado, cobro una vez por trámite y resolución de `sin_tarifa`
-- ---------------------------------------------------------------------------
DO $concepto_0363$
BEGIN
  IF (SELECT character_maximum_length FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'flito_logistica_traslado_lts'
         AND column_name = 'concepto_precio') < 30 THEN
    ALTER TABLE flito_logistica_traslado_lts ALTER COLUMN concepto_precio TYPE varchar(30);
  END IF;
END $concepto_0363$;

ALTER TABLE flito_logistica_traslado_lts ADD COLUMN IF NOT EXISTS cobra_en_linea_id uuid;
ALTER TABLE flito_logistica_traslado_lts ADD COLUMN IF NOT EXISTS precio_fijado_por_id integer REFERENCES users(id);
ALTER TABLE flito_logistica_traslado_lts ADD COLUMN IF NOT EXISTS precio_fijado_en timestamptz;

ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS fk_flito_log_traslado_lts_cobra_en_linea;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT fk_flito_log_traslado_lts_cobra_en_linea
  FOREIGN KEY (cobra_en_linea_id) REFERENCES flito_logistica_traslado_lts(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT fk_flito_log_traslado_lts_cobra_en_linea;

CREATE INDEX IF NOT EXISTS idx_flito_log_traslado_lts_cobra_en
  ON flito_logistica_traslado_lts (cobra_en_linea_id) WHERE cobra_en_linea_id IS NOT NULL;

ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_concepto;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_concepto CHECK (
  concepto_precio IS NULL OR concepto_precio IN
    ('logistica_cliente','logistica_flit','logistica_flit_cliente','costo_externo','incluido','sin_cobro','sin_tarifa','legado')) NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT ck_flito_log_traslado_lts_concepto;

-- Reemplaza `precio IS NOT NULL OR concepto_precio = 'legado'` (0276): un evento sin tarifa vigente no falla.
ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_precio_legado;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_precio_legado
  CHECK (precio IS NOT NULL OR concepto_precio IN ('legado','sin_tarifa')) NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT ck_flito_log_traslado_lts_precio_legado;

ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_incluido;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_incluido
  CHECK (concepto_precio <> 'incluido' OR (cobra_en_linea_id IS NOT NULL AND precio = 0)) NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT ck_flito_log_traslado_lts_incluido;

-- El par de `incluido`: el puntero de cobro solo en una línea `incluido`, y nunca a sí misma. El traslado del cobro
-- cambia `concepto_precio` y pone el puntero en NULL en la MISMA sentencia (el CHECK se evalúa por fila, al escribirla).
-- coalesce: con `concepto_precio` NULL la comparación daría NULL, y un CHECK que da NULL deja pasar la fila.
ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_cobra_en;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_cobra_en
  CHECK (cobra_en_linea_id IS NULL OR (coalesce(concepto_precio, '') = 'incluido' AND cobra_en_linea_id <> id)) NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT ck_flito_log_traslado_lts_cobra_en;

ALTER TABLE flito_logistica_traslado_lts DROP CONSTRAINT IF EXISTS ck_flito_log_traslado_lts_sin_tarifa;
ALTER TABLE flito_logistica_traslado_lts ADD CONSTRAINT ck_flito_log_traslado_lts_sin_tarifa
  CHECK (concepto_precio <> 'sin_tarifa' OR precio IS NULL) NOT VALID;
ALTER TABLE flito_logistica_traslado_lts VALIDATE CONSTRAINT ck_flito_log_traslado_lts_sin_tarifa;

-- ---------------------------------------------------------------------------
-- 3. Firmas: confirmación con sesión (sin imagen)
-- ---------------------------------------------------------------------------
ALTER TABLE flito_logistica_acta_firmas ADD COLUMN IF NOT EXISTS modo varchar(10) NOT NULL DEFAULT 'dibujada';
ALTER TABLE flito_logistica_acta_firmas ALTER COLUMN firma_storage_key DROP NOT NULL;

ALTER TABLE flito_logistica_acta_firmas DROP CONSTRAINT IF EXISTS ck_flito_log_acta_firmas_modo;
ALTER TABLE flito_logistica_acta_firmas ADD CONSTRAINT ck_flito_log_acta_firmas_modo
  CHECK (modo IN ('dibujada','sesion')) NOT VALID;
ALTER TABLE flito_logistica_acta_firmas VALIDATE CONSTRAINT ck_flito_log_acta_firmas_modo;

ALTER TABLE flito_logistica_acta_firmas DROP CONSTRAINT IF EXISTS ck_flito_log_acta_firmas_dibujada;
ALTER TABLE flito_logistica_acta_firmas ADD CONSTRAINT ck_flito_log_acta_firmas_dibujada
  CHECK (modo <> 'dibujada' OR firma_storage_key IS NOT NULL) NOT VALID;
ALTER TABLE flito_logistica_acta_firmas VALIDATE CONSTRAINT ck_flito_log_acta_firmas_dibujada;

ALTER TABLE flito_logistica_acta_firmas DROP CONSTRAINT IF EXISTS ck_flito_log_acta_firmas_sesion;
ALTER TABLE flito_logistica_acta_firmas ADD CONSTRAINT ck_flito_log_acta_firmas_sesion
  CHECK (modo <> 'sesion' OR usuario_id IS NOT NULL) NOT VALID;
ALTER TABLE flito_logistica_acta_firmas VALIDATE CONSTRAINT ck_flito_log_acta_firmas_sesion;

-- ---------------------------------------------------------------------------
-- 4. Motivos de llegada: clave del sistema y semillas
-- ---------------------------------------------------------------------------
ALTER TABLE flito_logistica_motivos_llegada ADD COLUMN IF NOT EXISTS clave varchar(30);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_motivos_llegada_clave
  ON flito_logistica_motivos_llegada (clave) WHERE clave IS NOT NULL;

INSERT INTO flito_logistica_motivos_llegada (nombre, clave, orden) VALUES
  ('Ruta por FLIT', 'ruta_por_flit', 40),
  ('Llega por correo / externo', 'correo_externo', 50)
ON CONFLICT DO NOTHING;

DO $motivos_0363$
DECLARE
  adoptados int;
  faltan int;
BEGIN
  -- El nombre ya existía sin clave (único por lower(nombre)): ese motivo pasa a ser el del sistema.
  UPDATE flito_logistica_motivos_llegada m
     SET clave = s.clave, updated_at = now()
    FROM (VALUES ('ruta_por_flit', 'Ruta por FLIT'), ('correo_externo', 'Llega por correo / externo')) AS s(clave, nombre)
   WHERE lower(m.nombre) = lower(s.nombre)
     AND m.clave IS NULL
     AND NOT EXISTS (SELECT 1 FROM flito_logistica_motivos_llegada x WHERE x.clave = s.clave);
  GET DIAGNOSTICS adoptados = ROW_COUNT;
  -- El adoptado pudo estar inactivo. Un motivo del sistema no se desactiva desde la UI (409): nunca queda inactivo.
  UPDATE flito_logistica_motivos_llegada
     SET activo = true, updated_at = now()
   WHERE clave IN ('ruta_por_flit', 'correo_externo') AND activo = false;
  SELECT 2 - count(*) INTO faltan FROM flito_logistica_motivos_llegada WHERE clave IN ('ruta_por_flit', 'correo_externo');
  IF faltan > 0 THEN
    RAISE EXCEPTION '0363: faltan % motivo(s) del sistema (ruta_por_flit / correo_externo)', faltan;
  END IF;
  RAISE NOTICE '0363: motivos del sistema listos; % adoptado(s) por nombre', adoptados;
END $motivos_0363$;
