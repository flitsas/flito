-- Épica #14821 (ADR-0054) — jerarquía de compañías de concesión (espejo de solo lectura de los tenants de FLIT 2).
-- NUMERACIÓN PROVISIONAL (0327): el hilo asigna el NNNN libre al integrar (las ramas de la Épica #14783 reservan 0323-0326).
--
-- Solo `flito-sync` escribe estas tablas (RN-JER-1). No hay datos que sembrar: el espejo se llena solo cuando el feed
-- de FLIT 2 trae las claves de la v3.5. Idempotente: CREATE TABLE/INDEX IF NOT EXISTS, ADD COLUMN IF NOT EXISTS y
-- restricciones nuevas sobre tabla existente guardadas por pg_constraint.
--
-- FK solo hacia `clients` (ON DELETE SET NULL: caché re-resoluble por NIT; el borrado de clientes es lógico). Sin FK
-- entre filas del mismo tipo (no hay FK circular ni auto-referencial).

CREATE TABLE IF NOT EXISTS flito_compania_flit2 (
  tenant_id             uuid         PRIMARY KEY,
  nit                   varchar(30)  NULL,
  nombre                varchar(200) NULL,
  tipo                  varchar(30)  NULL,   -- tenant_type tal cual llega (RN-JER-14): sin CHECK de valores
  parent_tenant_id      uuid         NULL,   -- sin FK: el padre puede no haber llegado aún
  parent_nit            varchar(30)  NULL,
  jerarquia_informada   boolean      NOT NULL DEFAULT false,
  cliente_id            integer      NULL REFERENCES clients(id) ON DELETE SET NULL,
  padre_cliente_id      integer      NULL REFERENCES clients(id) ON DELETE SET NULL,
  estado_vinculo        varchar(24)  NOT NULL DEFAULT 'sin_informar',
  observado_en          timestamptz  NOT NULL DEFAULT now(),
  actualizado_en        timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_compania_flit2_padre_distinto
    CHECK (parent_tenant_id IS NULL OR parent_tenant_id <> tenant_id),
  CONSTRAINT ck_flito_compania_flit2_padre_cliente_distinto
    CHECK (padre_cliente_id IS NULL OR padre_cliente_id <> cliente_id),
  CONSTRAINT ck_flito_compania_flit2_estado_vinculo
    CHECK (estado_vinculo IN ('sin_informar', 'sin_padre', 'vinculado', 'hijo_sin_cliente',
                              'padre_sin_cliente', 'profundidad_invalida', 'nit_duplicado'))
);

-- Sin CHECK «padre ⇒ cliente»: contradiría ON DELETE SET NULL de cliente_id. Se retira en BDs que ya lo tenían.
ALTER TABLE flito_compania_flit2 DROP CONSTRAINT IF EXISTS ck_flito_compania_flit2_padre_cliente_exige_cliente;

-- Un cliente ↔ un tenant (si dos tenants comparten NIT, el segundo queda `nit_duplicado`).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_compania_flit2_cliente
  ON flito_compania_flit2 (cliente_id) WHERE cliente_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_compania_flit2_padre_cliente ON flito_compania_flit2 (padre_cliente_id);
CREATE INDEX IF NOT EXISTS idx_flito_compania_flit2_parent_tenant ON flito_compania_flit2 (parent_tenant_id);
CREATE INDEX IF NOT EXISTS idx_flito_compania_flit2_nit           ON flito_compania_flit2 (nit);

-- Bitácora append-only de cambios de padre o de tipo (RN-JER-12). Sin PII y sin FK al espejo.
CREATE TABLE IF NOT EXISTS flito_compania_flit2_cambios (
  id           bigserial    PRIMARY KEY,
  tenant_id    uuid         NOT NULL,
  campo        varchar(10)  NOT NULL,
  anterior     varchar(64)  NULL,
  nuevo        varchar(64)  NULL,
  observado_en timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_compania_flit2_cambios_campo CHECK (campo IN ('padre', 'tipo'))
);
CREATE INDEX IF NOT EXISTS idx_flito_compania_flit2_cambios_tenant
  ON flito_compania_flit2_cambios (tenant_id, observado_en);

-- Columnas de relectura de jerarquía en la fila única del cursor de FLIT 2.
ALTER TABLE flito_sync_flit2_lectura ADD COLUMN IF NOT EXISTS jerarquia_observada_en    timestamptz NULL;
ALTER TABLE flito_sync_flit2_lectura ADD COLUMN IF NOT EXISTS jerarquia_pendiente_desde timestamptz NULL;
ALTER TABLE flito_sync_flit2_lectura ADD COLUMN IF NOT EXISTS cursor_relectura_jerarquia text       NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'flito_sync_flit2_lectura'::regclass
                    AND conname = 'ck_flito_sync_flit2_lectura_cursor_relectura_jerarquia_len') THEN
    ALTER TABLE flito_sync_flit2_lectura ADD CONSTRAINT ck_flito_sync_flit2_lectura_cursor_relectura_jerarquia_len
      CHECK (cursor_relectura_jerarquia IS NULL OR length(cursor_relectura_jerarquia) BETWEEN 1 AND 2000);
  END IF;
END $$;

COMMENT ON TABLE flito_compania_flit2 IS
  'Épica #14821: espejo de los tenants de FLIT 2 (gestoras y padres mencionados) y su vínculo resuelto por NIT con clients. Solo flito-sync escribe.';
COMMENT ON COLUMN flito_sync_flit2_lectura.jerarquia_observada_en IS
  'Primera vez que el feed trajo la clave parentTenantId (apaga el sondeo de jerarquía).';
COMMENT ON COLUMN flito_sync_flit2_lectura.jerarquia_pendiente_desde IS
  'Desde cuándo hay jerarquía por releer (null = nada pendiente).';
COMMENT ON COLUMN flito_sync_flit2_lectura.cursor_relectura_jerarquia IS
  'Cursor propio de la relectura de jerarquía, aparte de cursor y cursor_relectura.';
