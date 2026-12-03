-- 0334_flito_reconciliaciones.sql  (número provisional: el hilo lo renumera al integrar si ya está tomado)
-- Épica #14713 — arranque por lotes de SOAT e impuesto al cambiar la modalidad de un organismo o la autogestión de
--   una compañía. El guardado encola aquí un trabajo (outbox) y el worker `reconciliar-por-modalidad.cron.ts` lo
--   procesa en lotes de 200 con `FOR UPDATE SKIP LOCKED` (patrón `flito_soat_masivo_lotes`, ADR-0032).
-- Diseño: docs/diseno/epica-14713-arranque-por-modalidad.md, «Delta de ejecución por volumen».
--
-- Reglas de este archivo:
--   - Sin BEGIN/COMMIT: el runner envuelve el archivo.
--   - Idempotente: CREATE TABLE / INDEX IF NOT EXISTS. La 2a pasada no cambia nada.
--   - Sin PII: ámbito (código de organismo o id de compañía), contadores y el NOMBRE del último error.

CREATE TABLE IF NOT EXISTS flito_reconciliaciones (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ambito             varchar(10)  NOT NULL,
  organismo_codigo   varchar(5)   REFERENCES organismos_transito_config(codigo),
  compania_id        integer      REFERENCES clients(id),
  concepto           varchar(10)  NOT NULL,
  estado             varchar(10)  NOT NULL DEFAULT 'en_curso',
  anio               smallint     NOT NULL,                        -- año gravable fijado al encolar
  cursor_tramite_id  uuid,                                         -- último flito_tramites.id procesado
  revisados          integer      NOT NULL DEFAULT 0,
  creados            integer      NOT NULL DEFAULT 0,
  bloqueados         integer      NOT NULL DEFAULT 0,
  fallidos           integer      NOT NULL DEFAULT 0,
  intentos           smallint     NOT NULL DEFAULT 0,              -- fallos de lote seguidos
  proximo_intento_en timestamptz  NOT NULL DEFAULT now(),
  ultimo_error       varchar(60),                                  -- solo el nombre del error
  creado_por_id      integer      REFERENCES users(id),
  creado_por_nombre  varchar(150) NOT NULL,
  creado_en          timestamptz  NOT NULL DEFAULT now(),
  latido_en          timestamptz  NOT NULL DEFAULT now(),
  terminado_en       timestamptz,
  CONSTRAINT flito_reconciliaciones_ambito_chk CHECK (
    (ambito = 'organismo' AND organismo_codigo IS NOT NULL AND compania_id IS NULL)
    OR (ambito = 'compania' AND compania_id IS NOT NULL AND organismo_codigo IS NULL)),
  CONSTRAINT flito_reconciliaciones_concepto_chk CHECK (concepto IN ('impuesto','soat')),
  CONSTRAINT flito_reconciliaciones_estado_chk CHECK (estado IN ('en_curso','terminado','cancelado')),
  CONSTRAINT flito_reconciliaciones_terminado_chk CHECK ((estado <> 'en_curso') = (terminado_en IS NOT NULL)),
  CONSTRAINT flito_reconciliaciones_contadores_chk CHECK (
    revisados >= 0 AND creados >= 0 AND bloqueados >= 0 AND fallidos >= 0 AND intentos >= 0)
);

-- Un solo trabajo en curso por concepto y ámbito: el segundo encolado pierde con 23505 (ON CONFLICT DO NOTHING).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_reconciliaciones_en_curso
  ON flito_reconciliaciones (concepto, COALESCE(organismo_codigo, ''), COALESCE(compania_id, 0))
  WHERE estado = 'en_curso';

-- Reclamo del worker.
CREATE INDEX IF NOT EXISTS idx_flito_reconciliaciones_pendientes
  ON flito_reconciliaciones (proximo_intento_en) WHERE estado = 'en_curso';

-- Lectura por ámbito (GET /organismos/:codigo/reconciliaciones y /companias/:id/reconciliaciones) y FK de cada ámbito.
CREATE INDEX IF NOT EXISTS idx_flito_reconciliaciones_organismo
  ON flito_reconciliaciones (organismo_codigo, concepto, creado_en DESC) WHERE organismo_codigo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_reconciliaciones_compania
  ON flito_reconciliaciones (compania_id, concepto, creado_en DESC) WHERE compania_id IS NOT NULL;

-- Índices para las FK que comprueba el DELETE del retiro (dentro del candado exclusivo `flito-arranque`). Los que
-- ya había sobre `flito_soportes.impuesto_id`/`soat_id` son parciales (`descartado = false`, por tipo) y la
-- comprobación de FK no puede usarlos: sin estos, cada fila borrada recorre `flito_soportes` (ON DELETE CASCADE) y
-- las dos tablas de SOAT con FK NO ACTION, que no tenían índice por `soat_id`.
CREATE INDEX IF NOT EXISTS idx_flito_soportes_impuesto
  ON flito_soportes (impuesto_id) WHERE impuesto_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soportes_soat
  ON flito_soportes (soat_id) WHERE soat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soat_masivo_filas_soat
  ON flito_soat_masivo_filas (soat_id) WHERE soat_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_soat_incompletas_soat
  ON flito_soat_incompletas (soat_id) WHERE soat_id IS NOT NULL;
