-- 0329_flito_impuesto_clases_bajo_cilindraje.sql
-- Épica #14713 «Impuestos: motos ≤125 cc y servicio público», bloque 1 — ADR-0056 §4 (modelo b1), diseño
-- docs/diseno/epica-14713-impuestos-motos-servicio-publico.md §2.1. Autor: equipo FLITO.
--
-- Lista blanca de clases de vehículo a las que aplica la regla de cilindraje (≤125 cc → «No aplica»; sin cilindraje
-- válido → «Verificar»). Editable desde la aplicación (solo `admin`, permiso en la 0330). La condición del impuesto NO
-- se persiste: se calcula en cada lectura con `EXISTS (… WHERE c.clase = <clase normalizada>(vehicles.vehicle_class))`;
-- el índice único de `clase` sirve a ese EXISTS.
-- `clase` se guarda NORMALIZADA al escribir (mayúsculas, sin tildes, espacios colapsados; la misma expresión SQL del
-- helper del API): el CHECK solo garantiza lo verificable aquí (no vacía y en mayúsculas).
-- La lista puede quedar vacía (apaga la regla de motos, no la de servicio público). Sin PII.
-- Reglas: sin BEGIN/COMMIT (lo envuelve el runner); idempotente (IF NOT EXISTS / ON CONFLICT DO NOTHING).

CREATE TABLE IF NOT EXISTS flito_impuesto_clases_bajo_cilindraje (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  clase         varchar(50) NOT NULL
                CONSTRAINT flito_impuesto_clases_bc_clase_uq UNIQUE
                CONSTRAINT flito_impuesto_clases_bc_clase_chk CHECK (clase <> '' AND clase = upper(clase)),
  creado_por_id integer     REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Semilla: hoy solo MOTOCICLETA (decisión 5 de la Épica). Una 2.ª corrida no duplica ni pisa un alta posterior.
INSERT INTO flito_impuesto_clases_bajo_cilindraje (clase) VALUES ('MOTOCICLETA')
ON CONFLICT (clase) DO NOTHING;
