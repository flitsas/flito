-- 0322_flito_bolsas_multibolsa_compania.sql
-- Bug #14815 (Épica #13412), PR 2 — varias bolsas de COMPAÑÍA por compañía (ADR-0053 + Adenda 2026-12-01;
-- diseño `docs/diseno/bug-14815-bolsas-descuento-y-multibolsa.md` Parte D; UX
-- `docs/ux/flito-bolsas-multibolsa-compania-14815-slim.md`, «Decisiones del humano tras ver la maqueta»).
-- Autor: davidchica (rama BUG/14815-davidchica-multibolsa-compania), implementado con backend-agent. Ola: Épica #13412.
--
-- Qué cambia:
--   a) `nombre` pasa a ser OBLIGATORIO en toda bolsa (tránsito ya lo exigía por `forma_chk`). Las de
--      compañía que no lo tenían reciben el nombre de su compañía (`clients.name`): es lo que la pantalla
--      muestra hoy, así que ningún cliente 1:1 ve cambio.
--   b) El nombre es ÚNICO por compañía entre TODAS sus bolsas (activas e inactivas), sin distinguir
--      mayúsculas ni espacios de los extremos. Tránsito conserva su `uq_…_nombre_transito` global.
--   c) Invariante «(compañía, concepto) → a lo sumo una bolsa ACTIVA» EN LA BASE, sin triggers: se copian
--      `compania_id` y `activa` de la bolsa a `flito_bolsas_unicas_conceptos`; una FK compuesta
--      `(bolsa_id, compania_id, activa) → flito_bolsas_unicas (id, compania_id, activa) ON UPDATE CASCADE`
--      impide que la copia diverja (inactivar/reactivar la propaga sola) y un índice único parcial
--      `(compania_id, concepto) WHERE activa` hace el resto. Mismo patrón que `cobertura.activa`.
--   d) Se retira el 1:1 (`uq_flito_bolsas_unicas_compania`) AL FINAL, cuando los invariantes nuevos ya existen.
--
-- `compania_id` de conceptos es NOT NULL (más estricto que el borrador de D.2, que lo dejaba nullable por
-- un [SUPUESTO]): los conceptos son solo de bolsas de compañía (tránsito los expresa en la cobertura), y con
-- NOT NULL la FK compuesta se evalúa SIEMPRE (MATCH SIMPLE se la saltaría con un NULL) y además impide colgar
-- conceptos de una bolsa de tránsito (su `compania_id` es NULL: no hay fila referenciada).
--
-- Idempotente (P6): cada paso lleva guarda; correrla dos veces no cambia nada la segunda.
-- Datos que violarían un invariante NO se arreglan en silencio: la migración aborta con un mensaje claro.

-- ── a) nombre obligatorio ────────────────────────────────────────────────────────────────────────────────
-- Determinista: si una compañía tuviera varias bolsas sin nombre (hoy imposible por el 1:1), la más antigua
-- se queda con el nombre de la compañía y las demás llevan « (2)», « (3)»… para no chocar con el índice b).
WITH sin_nombre AS (
  SELECT b.id,
         left(btrim(c.name), 112) AS base,
         row_number() OVER (PARTITION BY b.compania_id ORDER BY b.created_at, b.id) AS n
    FROM flito_bolsas_unicas b
    JOIN clients c ON c.id = b.compania_id
   WHERE b.alcance = 'compania' AND (b.nombre IS NULL OR btrim(b.nombre) = '')
)
UPDATE flito_bolsas_unicas b
   SET nombre = CASE WHEN s.n = 1 THEN s.base ELSE s.base || ' (' || s.n || ')' END,
       updated_at = now()
  FROM sin_nombre s
 WHERE b.id = s.id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM flito_bolsas_unicas WHERE nombre IS NULL OR btrim(nombre) = '') THEN
    RAISE EXCEPTION '0322: hay bolsas sin nombre que no se pudieron rellenar (¿compañía sin nombre en clients?). '
      'Revisa: SELECT id, alcance, compania_id FROM flito_bolsas_unicas WHERE nombre IS NULL OR btrim(nombre) = '''';';
  END IF;
END $$;

ALTER TABLE flito_bolsas_unicas ALTER COLUMN nombre SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'flito_bolsas_unicas_nombre_chk') THEN
    ALTER TABLE flito_bolsas_unicas
      ADD CONSTRAINT flito_bolsas_unicas_nombre_chk CHECK (btrim(nombre) <> '');
  END IF;
END $$;

-- ── b) nombre único por compañía (activas e inactivas; sin mayúsculas ni espacios extremos) ────────────
DO $$
DECLARE r record;
BEGIN
  SELECT compania_id, lower(btrim(nombre)) AS nombre_norm, count(*) AS n INTO r
    FROM flito_bolsas_unicas
   WHERE alcance = 'compania'
   GROUP BY 1, 2
  HAVING count(*) > 1
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0322: la compañía % tiene % bolsas con el mismo nombre («%»). Renómbralas antes de migrar.',
      r.compania_id, r.n, r.nombre_norm;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_bolsas_unicas_nombre_compania
  ON flito_bolsas_unicas (compania_id, lower(btrim(nombre)))
  WHERE alcance = 'compania';

-- ── c) conceptos: copia de compania_id/activa + FK compuesta + índice de concepto activo ────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM flito_bolsas_unicas_conceptos c
      JOIN flito_bolsas_unicas b ON b.id = c.bolsa_id
     WHERE b.alcance <> 'compania'
  ) THEN
    RAISE EXCEPTION '0322: hay conceptos colgados de bolsas de tránsito (tránsito los expresa en la cobertura). '
      'Revisa: SELECT c.* FROM flito_bolsas_unicas_conceptos c JOIN flito_bolsas_unicas b ON b.id = c.bolsa_id WHERE b.alcance <> ''compania'';';
  END IF;
END $$;

ALTER TABLE flito_bolsas_unicas_conceptos
  ADD COLUMN IF NOT EXISTS compania_id integer,
  ADD COLUMN IF NOT EXISTS activa boolean;

UPDATE flito_bolsas_unicas_conceptos c
   SET compania_id = b.compania_id,
       activa = b.activa
  FROM flito_bolsas_unicas b
 WHERE b.id = c.bolsa_id
   AND (c.compania_id IS DISTINCT FROM b.compania_id OR c.activa IS DISTINCT FROM b.activa);

ALTER TABLE flito_bolsas_unicas_conceptos ALTER COLUMN compania_id SET NOT NULL;
ALTER TABLE flito_bolsas_unicas_conceptos ALTER COLUMN activa SET NOT NULL;

-- Destino de la FK compuesta: `id` ya es PK, así que este índice es único por construcción; existe solo
-- porque Postgres exige un índice único (no parcial) sobre exactamente las columnas referenciadas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_bolsas_unicas_id_compania_activa
  ON flito_bolsas_unicas (id, compania_id, activa);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_flito_bolsas_unicas_conceptos_bolsa_compania') THEN
    -- ON UPDATE CASCADE: inactivar/reactivar la bolsa propaga `activa` a sus conceptos. Postgres solo
    -- dispara la acción cuando cambian las columnas referenciadas (no con cada UPDATE de `saldo`).
    ALTER TABLE flito_bolsas_unicas_conceptos
      ADD CONSTRAINT fk_flito_bolsas_unicas_conceptos_bolsa_compania
      FOREIGN KEY (bolsa_id, compania_id, activa)
      REFERENCES flito_bolsas_unicas (id, compania_id, activa)
      ON UPDATE CASCADE ON DELETE RESTRICT;
  END IF;
END $$;

DO $$
DECLARE r record;
BEGIN
  SELECT compania_id, concepto, count(*) AS n INTO r
    FROM flito_bolsas_unicas_conceptos
   WHERE activa
   GROUP BY 1, 2
  HAVING count(*) > 1
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '0322: la compañía % tiene el concepto % en % bolsas activas. Quítalo de una o inactívala antes de migrar.',
      r.compania_id, r.concepto, r.n;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_bolsas_unicas_conceptos_activo
  ON flito_bolsas_unicas_conceptos (compania_id, concepto)
  WHERE activa;

-- ── d) se retira el 1:1 ──────────────────────────────────────────────────────────────────────────────
-- Las lecturas por compañía quedan servidas por `uq_flito_bolsas_unicas_nombre_compania`, que empieza por
-- `compania_id` con el mismo predicado `alcance = 'compania'`: un índice no único aparte sería redundante.
DROP INDEX IF EXISTS uq_flito_bolsas_unicas_compania;
