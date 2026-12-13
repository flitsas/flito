-- 0367_flito_logistica_ruta_mensajero.sql
-- Épica #15021 (ADR-0062, bloque 2, B2a) — La ruta del mensajero. Contract-first (F0).
-- Diseño: docs/diseno/epica-15021-logistica-recogida-del-dia.md §5.2, con el delta
-- docs/diseno/epica-15021-bloque2-ruta-delta.md §6 (manda el delta para el bloque 2). Esquema Drizzle:
-- `schema/flito-logistica-recogida.ts` (lotes y novedades) y `schema/nucleo.ts` (`clients.logistica_destino`).
--
-- 1. `clients.logistica_destino` (G7) — 'flit' en las compañías existentes (Q2). CHECK `NOT VALID` + `VALIDATE`. Va
--    primero a propósito (ver el `lock_timeout`).
-- 2. `flito_logistica_recogida_lotes` — un lote por compañía con documentos recogidos al cerrar la OT (G4). El servidor
--    lo arma con el defecto VIGENTE de la compañía y los `cambiosAFlit` del mensajero. `traslado_id` = el tramo que lo
--    materializó (N1, `crearTramo` con evento `cierre_ot`), FK solo SQL y único parcial.
-- 3. `flito_logistica_recogida_novedades` — alerta persistente de duplicados, extras y «lo físico manda» (G2, G5). El
--    delta suma `exclusion_id`, `item_relacionado_id` (con un CHECK por tipo cada una) y `nota_resolucion`, y los índices
--    de abiertas (P10) y por OT.
--
-- NO toca la `clave` de `flito_logistica_motivos_llegada`, su único parcial ni las semillas `ruta_por_flit` y
-- `correo_externo`: las creó N1 en la 0363 (G6).
-- Idempotente: CREATE … IF NOT EXISTS (los CHECK y las FK van dentro del CREATE TABLE, precedente 0352 / 0359), ADD
-- COLUMN IF NOT EXISTS y el CHECK de `clients` en un bloque DO que consulta `pg_constraint`. El runner aplica el fichero
-- en una transacción: no abre ninguna propia. Número provisional: lo asigna quien integra, en el orden de merge a develop.
--
-- El runner no fija `lock_timeout` (0165): el ADD COLUMN sobre `clients` espera su ACCESS EXCLUSIVE detrás de cualquier
-- transacción larga y encola detrás todas las consultas de compañías. Con el límite falla a los 30 s y queda visible en
-- el initContainer, como en la 0298 y la 0306.
-- `clients` va primero para tomar ese ACCESS EXCLUSIVE de entrada: después de los CREATE TABLE, la FK de los lotes ya
-- tendría `clients` en SHARE ROW EXCLUSIVE y subirlo abriría una ventana de deadlock con una transacción de la app que
-- lea `clients` y escriba en una tabla que las FK nuevas referencian (p. ej. `flito_logistica_recogida_ots`).
SET LOCAL lock_timeout = '30s';

-- 1. Destino por defecto del lote de la compañía (G7, Q2). Default constante: en PostgreSQL ≥ 11 es un cambio de
--    catálogo, sin reescribir `clients`.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS logistica_destino varchar(10) NOT NULL DEFAULT 'flit';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ck_clients_logistica_destino' AND conrelid = 'clients'::regclass
  ) THEN
    ALTER TABLE clients ADD CONSTRAINT ck_clients_logistica_destino CHECK (logistica_destino IN ('cliente','flit')) NOT VALID;
  END IF;
END $$;
-- El patrón NOT VALID + VALIDATE es el del §6, pero aquí no reduce el bloqueo: dentro de la transacción del runner el
-- ADD COLUMN ya tiene `clients` en ACCESS EXCLUSIVE hasta el COMMIT. VALIDATE no hace nada si ya está validada.
ALTER TABLE clients VALIDATE CONSTRAINT ck_clients_logistica_destino;

-- 2. Lotes del cierre de la OT (G4).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_lotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recogida_ot_id uuid NOT NULL REFERENCES flito_logistica_recogida_ots(id) ON DELETE RESTRICT,
  compania_id integer NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  destino varchar(10) NOT NULL,
  -- Copia de `clients.logistica_destino` vigente al cerrar: el cierre en cola no falla por el destino (G4).
  destino_defecto varchar(10) NOT NULL,
  motivo_llegada_id uuid REFERENCES flito_logistica_motivos_llegada(id) ON DELETE RESTRICT,
  motivo_nota varchar(300),
  -- FK solo SQL (en Drizzle no se declara por el import circular, como `flito_logistica_recogida_ots.firmante_id`).
  traslado_id uuid REFERENCES flito_logistica_traslados(id) ON DELETE RESTRICT,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_log_rec_lotes_destino CHECK (destino IN ('cliente','flit')),
  CONSTRAINT ck_flito_log_rec_lotes_destino_defecto CHECK (destino_defecto IN ('cliente','flit')),
  -- Decisión 15: el destino solo se cambia A FLIT.
  CONSTRAINT ck_flito_log_rec_lotes_solo_a_flit CHECK (destino = destino_defecto OR destino = 'flit'),
  CONSTRAINT ck_flito_log_rec_lotes_motivo_flit CHECK (destino <> 'flit' OR motivo_llegada_id IS NOT NULL),
  -- G4: el lote que va al cliente no lleva motivo ni nota (solo «Pasar por FLIT» los pide).
  CONSTRAINT ck_flito_log_rec_lotes_cliente_sin_motivo
    CHECK (destino = 'flit' OR (motivo_llegada_id IS NULL AND motivo_nota IS NULL))
);
-- Un lote por compañía en cada OT.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_lotes_ot_compania
  ON flito_logistica_recogida_lotes (recogida_ot_id, compania_id);
-- Un tramo materializa a lo sumo un lote (el reintento de `crearTramo` devuelve el mismo tramo, `creado: false`).
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_lotes_traslado
  ON flito_logistica_recogida_lotes (traslado_id) WHERE traslado_id IS NOT NULL;

-- 3. Novedades de la ruta (G2, G5).
CREATE TABLE IF NOT EXISTS flito_logistica_recogida_novedades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recogida_ot_id uuid NOT NULL REFERENCES flito_logistica_recogida_ots(id) ON DELETE RESTRICT,
  tipo varchar(20) NOT NULL,
  documento_id uuid REFERENCES flito_logistica_documentos(id) ON DELETE RESTRICT,
  -- En un duplicado, el documento que ya estaba.
  documento_existente_id uuid REFERENCES flito_logistica_documentos(id) ON DELETE RESTRICT,
  -- `recogido_excluido`: la exclusión que «lo físico manda» revirtió (de ahí salen `previo` y el contexto).
  exclusion_id uuid REFERENCES flito_logistica_recogida_exclusiones(id) ON DELETE RESTRICT,
  -- `extra_reubicado`: el ítem que quedó `reubicado` en la otra OT. `duplicado`: el ítem `recogido` anterior, si hay.
  item_relacionado_id uuid REFERENCES flito_logistica_recogida_items(id) ON DELETE RESTRICT,
  creado_por_id integer NOT NULL REFERENCES users(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  resuelta_en timestamptz,
  resuelta_por_id integer REFERENCES users(id),
  resolucion varchar(20),
  -- La nota de «Resolver» (G5): el §5.2 la omitió y el §7.2 la pide.
  nota_resolucion varchar(300),
  CONSTRAINT ck_flito_log_rec_novedades_tipo
    CHECK (tipo IN ('duplicado','extra_sin_tramite','extra_reubicado','recogido_excluido')),
  CONSTRAINT ck_flito_log_rec_novedades_resolucion
    CHECK (resolucion IS NULL OR resolucion IN ('asignado_tramite','devuelto','descartado','sin_accion')),
  CONSTRAINT ck_flito_log_rec_novedades_resuelta CHECK ((resuelta_en IS NULL) = (resolucion IS NULL)),
  -- Toda resolución tiene persona: la manual y la automática de «Asignar trámite» / «Devolver» (molde de la 0359).
  CONSTRAINT ck_flito_log_rec_novedades_resuelta_por CHECK ((resuelta_en IS NULL) = (resuelta_por_id IS NULL)),
  CONSTRAINT ck_flito_log_rec_novedades_nota CHECK (nota_resolucion IS NULL OR resuelta_en IS NOT NULL),
  CONSTRAINT ck_flito_log_rec_novedades_exclusion CHECK (tipo <> 'recogido_excluido' OR exclusion_id IS NOT NULL),
  CONSTRAINT ck_flito_log_rec_novedades_item_relacionado CHECK (tipo <> 'extra_reubicado' OR item_relacionado_id IS NOT NULL),
  -- Un duplicado nace de encontrar el documento que ya estaba: el servicio siempre lo conoce.
  CONSTRAINT ck_flito_log_rec_novedades_duplicado CHECK (tipo <> 'duplicado' OR documento_existente_id IS NOT NULL)
);
-- P10: «Novedades de la ruta» lista TODAS las abiertas, la más vieja primero (`creado_en, id`: desempata las que nacen
-- en una misma transacción), sin filtro de fecha.
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_novedades_abiertas
  ON flito_logistica_recogida_novedades (creado_en, id) WHERE resuelta_en IS NULL;
-- Una sola novedad abierta por documento y tipo: un reescaneo no repite la alerta ni el aviso (el servicio inserta con
-- ON CONFLICT DO NOTHING sobre este objetivo). También sirve al cierre automático de `extra_sin_tramite`.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_log_rec_novedades_documento_abierta
  ON flito_logistica_recogida_novedades (documento_id, tipo) WHERE resuelta_en IS NULL AND documento_id IS NOT NULL;
-- Los extras de la parada (`ExtraParadaDto`) y el alcance del proveedor parten de la OT.
CREATE INDEX IF NOT EXISTS idx_flito_log_rec_novedades_ot ON flito_logistica_recogida_novedades (recogida_ot_id);
-- Sin índice propio, a propósito: las FK `documento_id`, `documento_existente_id`, `exclusion_id`, `item_relacionado_id`,
-- `creado_por_id` y `resuelta_por_id` de las novedades, y `compania_id` y `motivo_llegada_id` de los lotes. Son tablas de
-- excepciones de poco volumen, sus padres no se borran y el acceso por documento lo sirve
-- `uq_flito_log_rec_novedades_documento_abierta`.
