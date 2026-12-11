-- 0339_flito_lotes_cambio_estado.sql — Épica #14782 (ADR-0057). Lote «entregado» que FLITO arma y FLIT 2 aplica.
-- Tablas nuevas, vacías: sin backfill. Idempotente (IF NOT EXISTS). Sin PII: Guid de FLIT 2, radicado, compañía.
-- R2 (decisión del humano 2026-12-09): estado terminal 'anulado' (acción «Anular lote») y anulado_por_id.
CREATE TABLE IF NOT EXISTS flito_lotes_cambio_estado (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero            integer NOT NULL GENERATED ALWAYS AS IDENTITY,
  estado_destino    varchar(20) NOT NULL DEFAULT 'entregado',
  estado            varchar(12) NOT NULL DEFAULT 'generado',
  modo_seleccion    varchar(10) NOT NULL,
  n_seleccionados   integer NOT NULL,
  n_items           integer NOT NULL,
  n_companias       smallint NOT NULL,
  n_aplicados       integer NOT NULL DEFAULT 0,
  creado_por_id     integer REFERENCES users(id),
  creado_por_nombre varchar(150) NOT NULL,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  vence_en          timestamptz NOT NULL,
  cerrado_en        timestamptz,
  anulado_por_id    integer REFERENCES users(id),
  actualizado_en    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_lotes_ce_destino CHECK (estado_destino = 'entregado'),
  CONSTRAINT ck_flito_lotes_ce_estado  CHECK (estado IN ('generado', 'parcial', 'aplicado', 'expirado', 'anulado')),
  CONSTRAINT ck_flito_lotes_ce_modo    CHECK (modo_seleccion IN ('ids', 'filtro')),
  CONSTRAINT ck_flito_lotes_ce_abierto CHECK ((cerrado_en IS NULL) = (estado IN ('generado', 'parcial'))),
  CONSTRAINT ck_flito_lotes_ce_anulado_por CHECK (anulado_por_id IS NULL OR estado = 'anulado'),
  CONSTRAINT ck_flito_lotes_ce_conteos CHECK (n_items > 0 AND n_items <= n_seleccionados
                                              AND n_aplicados BETWEEN 0 AND n_items AND n_companias >= 1),
  CONSTRAINT ck_flito_lotes_ce_vence   CHECK (vence_en > creado_en)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_numero ON flito_lotes_cambio_estado (numero);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_creado ON flito_lotes_cambio_estado (creado_en, id);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_abiertos_vence ON flito_lotes_cambio_estado (vence_en) WHERE cerrado_en IS NULL;

CREATE TABLE IF NOT EXISTS flito_lotes_cambio_estado_items (
  lote_id           uuid NOT NULL REFERENCES flito_lotes_cambio_estado(id) ON DELETE RESTRICT,
  tramite_id        uuid NOT NULL REFERENCES flito_tramites(id) ON DELETE RESTRICT,
  orden             integer NOT NULL,
  id_flit2          uuid NOT NULL,
  radicado          varchar(60) NOT NULL,
  compania_id       integer NOT NULL REFERENCES clients(id),
  resultado         varchar(10) NOT NULL DEFAULT 'pendiente',
  flit_estado_final varchar(60),
  conciliado_en     timestamptz,
  CONSTRAINT pk_flito_lotes_ce_items PRIMARY KEY (lote_id, tramite_id),
  CONSTRAINT ck_flito_lotes_ce_items_resultado CHECK (resultado IN ('pendiente', 'aplicado', 'expirado', 'retirado')),
  CONSTRAINT ck_flito_lotes_ce_items_conciliado CHECK ((resultado = 'pendiente') = (conciliado_en IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_items_orden ON flito_lotes_cambio_estado_items (lote_id, orden);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_lotes_ce_items_tramite_pendiente
  ON flito_lotes_cambio_estado_items (tramite_id) WHERE resultado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_items_lote_resultado ON flito_lotes_cambio_estado_items (lote_id, resultado, orden);
CREATE INDEX IF NOT EXISTS idx_flito_lotes_ce_items_tramite ON flito_lotes_cambio_estado_items (tramite_id);

COMMENT ON TABLE flito_lotes_cambio_estado IS 'Épica #14782 / ADR-0057: lote de trámites que FLITO propone pasar a entregado; FLIT 2 lo aplica. FLITO nunca escribe estado en FLIT 2.';
COMMENT ON COLUMN flito_lotes_cambio_estado.numero IS 'LT-NNNN (lpad 4). Clave de idempotencia del lote en FLIT 2.';
COMMENT ON COLUMN flito_lotes_cambio_estado.anulado_por_id IS 'R2: usuario que anuló el lote (acción «Anular lote»). Solo con estado anulado.';
COMMENT ON INDEX uq_flito_lotes_ce_items_tramite_pendiente IS 'Un trámite no puede estar pendiente en dos lotes (regla de entrada).';
