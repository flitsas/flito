-- 0400_flito_tickets_correos_enlaces.sql
-- Épica #15202 (ADR-0069), PR 3 — cola de correos, enlaces del asignado y ajustes de los tickets de soporte.
-- Diseño: docs/diseno/epica-15202-soporte-tickets.md §4.2, §8.5 y §9.2.
--
--   · flito_ticket_enlaces: el acceso sin cuenta de quien tiene asignado el ticket. Nace con la asignación y sin token: el token se
--     genera al enviar el correo y aquí solo queda su SHA-256, junto con el de la dirección a la que salió: solo sirve mientras sea el
--     correo de esa persona. Un enlace sin revocar por ticket, como mucho.
--   · flito_ticket_correos: la cola. Solo referencias: ni la dirección ni el texto se guardan; se resuelven al enviar.
--     `clave` única por suceso: repetir la acción no repite el correo.
--   · flito_ticket_ajustes: una sola fila. Hoy lleva el remitente; sin él no sale ningún correo.
--
-- Las preguntas al cliente, los correos agrupados por incidente y los ajustes del ANS llegan en el PR 6 con sus columnas.
-- Idempotente: IF NOT EXISTS y ON CONFLICT DO NOTHING. Sin BEGIN/COMMIT (los pone el runner).

CREATE TABLE IF NOT EXISTS flito_ticket_enlaces (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id         uuid        NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  asignable_id      uuid        NOT NULL REFERENCES flito_ticket_asignables(id) ON DELETE RESTRICT,
  token_hash        char(64),
  correo_hash       char(64),
  emitido_en        timestamptz,
  vence_en          timestamptz,
  revocado_en       timestamptz,
  motivo_revocacion varchar(20),
  ultimo_uso_en     timestamptz,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_ticket_enlaces_hash UNIQUE (token_hash),
  CONSTRAINT ck_flito_ticket_enlaces_hash CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_ticket_enlaces_correo CHECK (correo_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_ticket_enlaces_emitido CHECK (num_nulls(token_hash, correo_hash, emitido_en, vence_en) IN (0, 4)),
  CONSTRAINT ck_flito_ticket_enlaces_revocado CHECK ((revocado_en IS NULL) = (motivo_revocacion IS NULL)),
  CONSTRAINT ck_flito_ticket_enlaces_motivo CHECK (motivo_revocacion IN
    ('reasignado','reemplazado','resuelto','desactivado','con_acceso','manual'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_enlaces_vivo ON flito_ticket_enlaces (ticket_id) WHERE revocado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_ticket_enlaces_asignable ON flito_ticket_enlaces (asignable_id) WHERE revocado_en IS NULL;

CREATE TABLE IF NOT EXISTS flito_ticket_correos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clave              varchar(80)  NOT NULL,
  plantilla          varchar(20)  NOT NULL,
  destinatario       varchar(10)  NOT NULL,
  ticket_id          uuid         NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  evento_id          uuid         REFERENCES flito_ticket_eventos(id) ON DELETE RESTRICT,
  asignable_id       uuid         REFERENCES flito_ticket_asignables(id) ON DELETE RESTRICT,
  enlace_id          uuid         REFERENCES flito_ticket_enlaces(id) ON DELETE RESTRICT,
  estado             varchar(10)  NOT NULL DEFAULT 'pendiente',
  intentos           smallint     NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz  NOT NULL DEFAULT now(),
  tomado_por         varchar(120),
  tomado_en          timestamptz,
  ultimo_codigo      varchar(40),
  message_id         varchar(255),
  creado_en          timestamptz  NOT NULL DEFAULT now(),
  enviado_en         timestamptz,
  CONSTRAINT uq_flito_ticket_correos_clave UNIQUE (clave),
  CONSTRAINT ck_flito_ticket_correos_plantilla CHECK (plantilla IN ('creado','avance','resuelto','asignado','cambio','renovacion')),
  CONSTRAINT ck_flito_ticket_correos_destinatario CHECK (destinatario IN ('cliente','asignado','equipo')
    AND (destinatario = 'asignado') = (asignable_id IS NOT NULL)),
  CONSTRAINT ck_flito_ticket_correos_estado CHECK (estado IN ('pendiente','enviado','error','omitido')),
  CONSTRAINT ck_flito_ticket_correos_enviado CHECK ((estado = 'enviado') = (enviado_en IS NOT NULL)),
  CONSTRAINT ck_flito_ticket_correos_intentos CHECK (intentos >= 0)
);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_correos_pendientes ON flito_ticket_correos (proximo_intento_en) WHERE estado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_flito_ticket_correos_tomados ON flito_ticket_correos (tomado_en);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_correos_ticket ON flito_ticket_correos (ticket_id, creado_en);

CREATE TABLE IF NOT EXISTS flito_ticket_ajustes (
  id             smallint PRIMARY KEY DEFAULT 1,
  remitente      varchar(254),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_flito_ticket_ajustes_unico CHECK (id = 1)
);
INSERT INTO flito_ticket_ajustes (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
