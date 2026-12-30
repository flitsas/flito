-- 0397_flito_tickets_nucleo.sql
-- Épica #15202 (ADR-0069), PR 1 — Núcleo de los tickets de soporte (`flito-tickets`).
-- Diseño: docs/diseno/epica-15202-soporte-tickets.md §4. «Soporte» ya significa «documento» en este repo: por eso `ticket`.
--
-- Crea la secuencia del número (desde 100001), los catálogos (sistemas y destinos de los canales, credenciales, módulos,
-- tipos, áreas, prioridades, reglas de área), el directorio de asignables, el ticket, sus textos, su bitácora, sus adjuntos
-- y sus referencias. NO crea enlaces, preguntas, incidentes, correos, ajustes ni ANS por compañía: llegan en los PR 3 y 6.
--
-- Qué protege la base y no solo la API (§4.3, molde de la 0245; la aplicación es dueña de las tablas, así que protege de
-- errores de código, no de un administrador):
--   · flito_ticket_eventos: solo inserción. Sus valores son códigos o ids (CHECK), nunca nombres ni texto libre.
--   · flito_ticket_textos: el único cambio posible es vaciar `cuerpo` al anonimizar, sin vuelta.
--   · flito_tickets: no se borra; número, origen, canal, credencial y fecha no cambian; lo que escribió quien reporta solo
--     puede pasar a NULL al anonimizar.
--   · Un tipo de evento interno no se puede marcar como público (CHECK de visibilidad).
--
-- Idempotente: IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS y ON CONFLICT DO NOTHING. Sin BEGIN/COMMIT (los pone
-- el runner). Mía y Mateo (canales) no se siembran aquí: llegan en el PR 8.

CREATE SEQUENCE IF NOT EXISTS flito_ticket_numero_seq AS integer START WITH 100001 MINVALUE 100001;

-- ── Catálogos y acceso ───────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_ticket_sistemas (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo            varchar(40) NOT NULL,
  nombre            varchar(80) NOT NULL,
  es_canal          boolean     NOT NULL DEFAULT false,
  activo            boolean     NOT NULL DEFAULT true,
  limite_por_minuto smallint    NOT NULL DEFAULT 120,
  CONSTRAINT uq_flito_ticket_sistemas_codigo UNIQUE (codigo),
  CONSTRAINT ck_flito_ticket_sistemas_codigo CHECK (codigo ~ '^[a-z0-9][a-z0-9-]*$'),
  CONSTRAINT ck_flito_ticket_sistemas_limite CHECK (limite_por_minuto > 0)
);

CREATE TABLE IF NOT EXISTS flito_ticket_sistema_destinos (
  canal_id   uuid NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  sistema_id uuid NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  PRIMARY KEY (canal_id, sistema_id),
  CONSTRAINT ck_flito_ticket_destinos_distintos CHECK (canal_id <> sistema_id)
);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_destinos_sistema ON flito_ticket_sistema_destinos (sistema_id);

CREATE TABLE IF NOT EXISTS flito_ticket_credenciales (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema_id      uuid        NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  etiqueta        varchar(80) NOT NULL,
  pista           varchar(12) NOT NULL,
  secreto_hash    char(64)    NOT NULL,
  alcances        text[]      NOT NULL,
  vence_en        timestamptz NOT NULL,
  revocada_en     timestamptz,
  revocada_por_id integer     REFERENCES users(id) ON DELETE RESTRICT,
  ultimo_uso_en   timestamptz,
  creada_por_id   integer     NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  creada_en       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_ticket_credenciales_hash UNIQUE (secreto_hash),
  -- Destino de la FK compuesta del ticket: la credencial de un ticket es siempre de su sistema de origen.
  CONSTRAINT uq_flito_ticket_credenciales_sistema UNIQUE (id, sistema_id),
  CONSTRAINT ck_flito_ticket_credenciales_hash CHECK (secreto_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_ticket_credenciales_alcances CHECK (
    cardinality(alcances) > 0 AND alcances <@ ARRAY['tickets:crear','tickets:consultar','adjuntos:subir']::text[]),
  CONSTRAINT ck_flito_ticket_credenciales_revocada CHECK ((revocada_en IS NULL) = (revocada_por_id IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_credenciales_vigentes
  ON flito_ticket_credenciales (sistema_id) WHERE revocada_en IS NULL;

CREATE TABLE IF NOT EXISTS flito_ticket_modulos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema_id      uuid        NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  padre_id        uuid,
  nombre          varchar(80) NOT NULL,
  clave           varchar(80) NOT NULL,
  estado          varchar(12) NOT NULL DEFAULT 'por_revisar',
  fusionado_en_id uuid,
  CONSTRAINT uq_flito_ticket_modulos_sistema UNIQUE (id, sistema_id),
  CONSTRAINT fk_flito_ticket_modulos_padre FOREIGN KEY (padre_id, sistema_id)
    REFERENCES flito_ticket_modulos (id, sistema_id) ON DELETE RESTRICT,
  CONSTRAINT fk_flito_ticket_modulos_fusion FOREIGN KEY (fusionado_en_id, sistema_id)
    REFERENCES flito_ticket_modulos (id, sistema_id) ON DELETE RESTRICT,
  CONSTRAINT ck_flito_ticket_modulos_estado CHECK (estado IN ('por_revisar','aprobado','oculto')),
  CONSTRAINT ck_flito_ticket_modulos_clave CHECK (clave <> ''),
  CONSTRAINT ck_flito_ticket_modulos_no_propio CHECK (padre_id IS DISTINCT FROM id AND fusionado_en_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_modulos_raiz
  ON flito_ticket_modulos (sistema_id, clave) WHERE padre_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_modulos_hijo
  ON flito_ticket_modulos (padre_id, clave) WHERE padre_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_ticket_modulos_fusion
  ON flito_ticket_modulos (fusionado_en_id) WHERE fusionado_en_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS flito_ticket_tipos (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(40) NOT NULL,
  nombre varchar(80) NOT NULL,
  orden  smallint    NOT NULL DEFAULT 0,
  activo boolean     NOT NULL DEFAULT true,
  CONSTRAINT uq_flito_ticket_tipos_codigo UNIQUE (codigo),
  CONSTRAINT ck_flito_ticket_tipos_codigo CHECK (codigo ~ '^[a-z0-9][a-z0-9_]*$')
);

CREATE TABLE IF NOT EXISTS flito_ticket_areas (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo varchar(40) NOT NULL,
  nombre varchar(80) NOT NULL,
  orden  smallint    NOT NULL DEFAULT 0,
  activo boolean     NOT NULL DEFAULT true,
  CONSTRAINT uq_flito_ticket_areas_codigo UNIQUE (codigo),
  CONSTRAINT ck_flito_ticket_areas_codigo CHECK (codigo ~ '^[a-z0-9][a-z0-9_]*$')
);

CREATE TABLE IF NOT EXISTS flito_ticket_prioridades (
  codigo      varchar(20) PRIMARY KEY,
  nombre      varchar(80) NOT NULL,
  orden       smallint    NOT NULL DEFAULT 0,
  horas_ans   smallint    NOT NULL,
  por_defecto boolean     NOT NULL DEFAULT false,
  activa      boolean     NOT NULL DEFAULT true,
  CONSTRAINT ck_flito_ticket_prioridades_codigo CHECK (codigo ~ '^[a-z0-9][a-z0-9_]*$'),
  CONSTRAINT ck_flito_ticket_prioridades_horas CHECK (horas_ans > 0),
  CONSTRAINT ck_flito_ticket_prioridades_defecto CHECK (activa OR NOT por_defecto)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_prioridades_defecto
  ON flito_ticket_prioridades (por_defecto) WHERE por_defecto;

CREATE TABLE IF NOT EXISTS flito_ticket_reglas_area (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sistema_id uuid NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  modulo_id  uuid,
  area_id    uuid NOT NULL REFERENCES flito_ticket_areas(id) ON DELETE RESTRICT,
  CONSTRAINT fk_flito_ticket_reglas_modulo FOREIGN KEY (modulo_id, sistema_id)
    REFERENCES flito_ticket_modulos (id, sistema_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_reglas_area_modulo
  ON flito_ticket_reglas_area (sistema_id, modulo_id) WHERE modulo_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_reglas_area_sistema
  ON flito_ticket_reglas_area (sistema_id) WHERE modulo_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_ticket_reglas_area_area ON flito_ticket_reglas_area (area_id);

-- ── Directorio de asignables ─────────────────────────────────────────────────────────────────────────────────────────
-- Una fila por persona, con cuenta o sin ella. Tickets y eventos apuntan aquí y no a `users`: vincular la cuenta después no
-- altera el historial. Con cuenta, el correo vive en `users` (no es único ni verificado allí: no se copia).
CREATE TABLE IF NOT EXISTS flito_ticket_asignables (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre           varchar(120),
  correo           varchar(254),
  sector           varchar(80),
  usuario_id       integer     REFERENCES users(id) ON DELETE RESTRICT,
  vinculado_en     timestamptz,
  vinculado_por_id integer     REFERENCES users(id) ON DELETE RESTRICT,
  activo           boolean     NOT NULL DEFAULT true,
  anonimizado_en   timestamptz,
  CONSTRAINT ck_flito_ticket_asignables_datos CHECK (
    anonimizado_en IS NOT NULL OR (nombre IS NOT NULL AND (usuario_id IS NOT NULL OR correo IS NOT NULL))),
  CONSTRAINT ck_flito_ticket_asignables_vinculo CHECK (
    (usuario_id IS NULL) = (vinculado_en IS NULL) AND (usuario_id IS NULL) = (vinculado_por_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_asignables_correo
  ON flito_ticket_asignables (lower(correo)) WHERE correo IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_asignables_usuario
  ON flito_ticket_asignables (usuario_id) WHERE usuario_id IS NOT NULL;

-- ── Ticket ───────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flito_tickets (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero              integer      NOT NULL DEFAULT nextval('flito_ticket_numero_seq'),
  origen_id           uuid         NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  sistema_id          uuid         NOT NULL REFERENCES flito_ticket_sistemas(id) ON DELETE RESTRICT,
  canal               varchar(10)  NOT NULL,
  credencial_id       uuid,
  creado_por_id       integer      REFERENCES users(id) ON DELETE RESTRICT,
  clave_idempotencia  varchar(120) NOT NULL,
  huella_solicitud    char(64),
  titulo              varchar(160),
  detalle             text,
  reportante_nombre   varchar(120),
  reportante_correo   varchar(254),
  reportante_telefono varchar(20),
  compania_id         integer      REFERENCES clients(id) ON DELETE RESTRICT,
  modulo_id           uuid,
  submodulo_id        uuid,
  modulo_recibido     varchar(80),
  submodulo_recibido  varchar(80),
  tipo_id             uuid         REFERENCES flito_ticket_tipos(id) ON DELETE RESTRICT,
  area_id             uuid         REFERENCES flito_ticket_areas(id) ON DELETE RESTRICT,
  prioridad           varchar(20)  NOT NULL REFERENCES flito_ticket_prioridades(codigo) ON DELETE RESTRICT,
  estado              varchar(12)  NOT NULL DEFAULT 'nuevo',
  motivo_espera       varchar(12),
  asignable_id        uuid         REFERENCES flito_ticket_asignables(id) ON DELETE RESTRICT,
  version             integer      NOT NULL DEFAULT 1,
  ciclo               smallint     NOT NULL DEFAULT 1,
  agrupacion_auto     boolean      NOT NULL DEFAULT true,
  resuelto_en         timestamptz,
  anonimizado_en      timestamptz,
  creado_en           timestamptz  NOT NULL DEFAULT now(),
  actualizado_en      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_tickets_numero UNIQUE (numero),
  CONSTRAINT uq_flito_tickets_idempotencia UNIQUE (origen_id, clave_idempotencia),
  CONSTRAINT fk_flito_tickets_credencial FOREIGN KEY (credencial_id, origen_id)
    REFERENCES flito_ticket_credenciales (id, sistema_id) ON DELETE RESTRICT,
  CONSTRAINT fk_flito_tickets_modulo FOREIGN KEY (modulo_id, sistema_id)
    REFERENCES flito_ticket_modulos (id, sistema_id) ON DELETE RESTRICT,
  CONSTRAINT fk_flito_tickets_submodulo FOREIGN KEY (submodulo_id, sistema_id)
    REFERENCES flito_ticket_modulos (id, sistema_id) ON DELETE RESTRICT,
  CONSTRAINT ck_flito_tickets_canal CHECK (canal IN ('api','flito','consola')),
  CONSTRAINT ck_flito_tickets_credencial CHECK ((canal = 'api') = (credencial_id IS NOT NULL)),
  CONSTRAINT ck_flito_tickets_creador CHECK (canal = 'api' OR creado_por_id IS NOT NULL),
  CONSTRAINT ck_flito_tickets_estado CHECK (estado IN ('nuevo','en_gestion','en_espera','resuelto')),
  CONSTRAINT ck_flito_tickets_resuelto CHECK ((estado = 'resuelto') = (resuelto_en IS NOT NULL)),
  CONSTRAINT ck_flito_tickets_espera CHECK ((estado = 'en_espera') = (motivo_espera IS NOT NULL)),
  CONSTRAINT ck_flito_tickets_motivo CHECK (motivo_espera IS NULL OR motivo_espera IN ('cliente','tercero','tecnologia','otro')),
  CONSTRAINT ck_flito_tickets_submodulo CHECK (submodulo_id IS NULL OR modulo_id IS NOT NULL),
  CONSTRAINT ck_flito_tickets_datos CHECK (anonimizado_en IS NOT NULL OR (titulo IS NOT NULL AND detalle IS NOT NULL
    AND reportante_nombre IS NOT NULL AND reportante_correo IS NOT NULL)),
  CONSTRAINT ck_flito_tickets_version CHECK (version > 0 AND ciclo > 0)
);
CREATE INDEX IF NOT EXISTS idx_flito_tickets_estado ON flito_tickets (estado, creado_en);
CREATE INDEX IF NOT EXISTS idx_flito_tickets_asignable ON flito_tickets (asignable_id, estado);
CREATE INDEX IF NOT EXISTS idx_flito_tickets_agrupacion
  ON flito_tickets (sistema_id, modulo_id, tipo_id, creado_en) WHERE estado <> 'resuelto';
CREATE INDEX IF NOT EXISTS idx_flito_tickets_reportante ON flito_tickets (lower(reportante_correo));
-- Fusionar módulos mueve TODOS sus tickets, también los resueltos.
CREATE INDEX IF NOT EXISTS idx_flito_tickets_modulo ON flito_tickets (modulo_id) WHERE modulo_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_tickets_submodulo ON flito_tickets (submodulo_id) WHERE submodulo_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_flito_tickets_compania ON flito_tickets (compania_id) WHERE compania_id IS NOT NULL;

-- Todo el texto libre de la bitácora: vive aparte del evento para poder anonimizarlo sin tocar la bitácora.
CREATE TABLE IF NOT EXISTS flito_ticket_textos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id      uuid        NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  cuerpo         text,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  anonimizado_en timestamptz,
  CONSTRAINT uq_flito_ticket_textos_ticket UNIQUE (id, ticket_id),
  CONSTRAINT ck_flito_ticket_textos_cuerpo CHECK ((cuerpo IS NULL) = (anonimizado_en IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_textos_ticket ON flito_ticket_textos (ticket_id);

CREATE TABLE IF NOT EXISTS flito_ticket_eventos (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orden               bigserial   NOT NULL,
  ticket_id           uuid        NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  operacion_id        uuid        NOT NULL,
  tipo                varchar(30) NOT NULL,
  visibilidad         varchar(8)  NOT NULL DEFAULT 'interna',
  actor_tipo          varchar(10) NOT NULL,
  actor_usuario_id    integer     REFERENCES users(id) ON DELETE RESTRICT,
  actor_asignable_id  uuid        REFERENCES flito_ticket_asignables(id) ON DELETE RESTRICT,
  actor_credencial_id uuid        REFERENCES flito_ticket_credenciales(id) ON DELETE RESTRICT,
  campo               varchar(30),
  valor_anterior      varchar(60),
  valor_nuevo         varchar(60),
  texto_id            uuid,
  creado_en           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_flito_ticket_eventos_orden UNIQUE (orden),
  CONSTRAINT uq_flito_ticket_eventos_texto UNIQUE (texto_id),
  -- Compuesta: el texto de un evento es siempre del mismo ticket.
  CONSTRAINT fk_flito_ticket_eventos_texto FOREIGN KEY (texto_id, ticket_id)
    REFERENCES flito_ticket_textos (id, ticket_id) ON DELETE RESTRICT,
  -- `adjunto` lo usa el PR 2 y `pregunta_cliente` el PR 6. Un tipo nuevo exige rehacer este CHECK.
  CONSTRAINT ck_flito_ticket_eventos_tipo CHECK (tipo IN ('creado','estado','clasificacion','asignacion','nota_interna',
    'respuesta_publica','pregunta_cliente','resuelto','reabierto','adjunto')),
  CONSTRAINT ck_flito_ticket_eventos_visibilidad CHECK (visibilidad = 'interna' OR (visibilidad = 'publica'
    AND tipo IN ('creado','respuesta_publica','pregunta_cliente','resuelto','reabierto'))),
  CONSTRAINT ck_flito_ticket_eventos_actor CHECK (
    actor_tipo IN ('usuario','asignable','sistema','cliente','flito')
    AND (actor_tipo = 'usuario') = (actor_usuario_id IS NOT NULL)
    AND (actor_tipo = 'asignable') = (actor_asignable_id IS NOT NULL)
    AND (actor_tipo = 'sistema') = (actor_credencial_id IS NOT NULL)),
  CONSTRAINT ck_flito_ticket_eventos_valores CHECK (
    (campo IS NULL OR campo ~ '^[a-z_]+$')
    AND (valor_anterior IS NULL OR valor_anterior ~ '^[a-z0-9_-]+$')
    AND (valor_nuevo IS NULL OR valor_nuevo ~ '^[a-z0-9_-]+$')),
  CONSTRAINT ck_flito_ticket_eventos_con_texto CHECK (tipo NOT IN ('nota_interna','respuesta_publica') OR texto_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_flito_ticket_eventos_ticket ON flito_ticket_eventos (ticket_id, orden);

-- La carga y la descarga llegan en el PR 2. `visibilidad = 'asignado'`: lo puede ver el asignado con enlace, y solo ese.
CREATE TABLE IF NOT EXISTS flito_ticket_adjuntos (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id    uuid         NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  evento_id    uuid         REFERENCES flito_ticket_eventos(id) ON DELETE RESTRICT,
  origen       varchar(10)  NOT NULL,
  nombre       varchar(200),
  storage_key  varchar(300),
  mime         varchar(60)  NOT NULL,
  bytes        integer      NOT NULL,
  sha256       char(64)     NOT NULL,
  visibilidad  varchar(8)   NOT NULL DEFAULT 'interna',
  asignable_id uuid         REFERENCES flito_ticket_asignables(id) ON DELETE RESTRICT,
  creado_en    timestamptz  NOT NULL DEFAULT now(),
  retirado_en  timestamptz,
  CONSTRAINT ck_flito_ticket_adjuntos_origen CHECK (origen IN ('api','flito','consola','asignado','cliente')),
  CONSTRAINT ck_flito_ticket_adjuntos_mime CHECK (mime IN ('image/png','image/jpeg','application/pdf')),
  CONSTRAINT ck_flito_ticket_adjuntos_bytes CHECK (bytes > 0),
  CONSTRAINT ck_flito_ticket_adjuntos_sha CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT ck_flito_ticket_adjuntos_visibilidad CHECK (visibilidad IN ('interna','asignado')),
  CONSTRAINT ck_flito_ticket_adjuntos_vivo CHECK (retirado_en IS NOT NULL OR (nombre IS NOT NULL AND storage_key IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_ticket_adjuntos_vivo
  ON flito_ticket_adjuntos (ticket_id, sha256) WHERE retirado_en IS NULL;
CREATE INDEX IF NOT EXISTS idx_flito_ticket_adjuntos_ticket ON flito_ticket_adjuntos (ticket_id);

-- Sin FK al trámite: se resuelve al leer.
CREATE TABLE IF NOT EXISTS flito_ticket_referencias (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid        NOT NULL REFERENCES flito_tickets(id) ON DELETE RESTRICT,
  tipo      varchar(10) NOT NULL,
  valor     varchar(60) NOT NULL,
  CONSTRAINT uq_flito_ticket_referencias UNIQUE (ticket_id, tipo, valor),
  CONSTRAINT ck_flito_ticket_referencias_tipo CHECK (tipo IN ('tramite','otro')),
  CONSTRAINT ck_flito_ticket_referencias_valor CHECK (valor <> '')
);

-- ── Inmutabilidad (§4.3) ─────────────────────────────────────────────────────────────────────────────────────────────
-- Sirve a DELETE, UPDATE y TRUNCATE de las tablas que no los admiten.
CREATE OR REPLACE FUNCTION flito_ticket_rechazar_cambio() RETURNS trigger AS $flito_ticket_0397$
BEGIN
  RAISE EXCEPTION '% no admite %', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001';
END;
$flito_ticket_0397$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION flito_ticket_textos_solo_anonimizar() RETURNS trigger AS $flito_ticket_0397$
BEGIN
  IF OLD.cuerpo IS NULL OR NEW.cuerpo IS NOT NULL OR NEW.anonimizado_en IS NULL
     OR (NEW.id, NEW.ticket_id, NEW.creado_en) IS DISTINCT FROM (OLD.id, OLD.ticket_id, OLD.creado_en) THEN
    RAISE EXCEPTION 'flito_ticket_textos solo admite vaciarse al anonimizar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$flito_ticket_0397$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION flito_tickets_campos_fijos() RETURNS trigger AS $flito_ticket_0397$
BEGIN
  IF (NEW.id, NEW.numero, NEW.origen_id, NEW.canal, NEW.credencial_id, NEW.creado_en)
     IS DISTINCT FROM (OLD.id, OLD.numero, OLD.origen_id, OLD.canal, OLD.credencial_id, OLD.creado_en) THEN
    RAISE EXCEPTION 'flito_tickets: número, origen, canal, credencial y fecha de creación no cambian' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.anonimizado_en IS NOT NULL AND NEW.anonimizado_en IS NULL THEN
    RAISE EXCEPTION 'flito_tickets: la anonimización no tiene vuelta' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.titulo IS DISTINCT FROM OLD.titulo AND (NEW.titulo IS NOT NULL OR NEW.anonimizado_en IS NULL))
     OR (NEW.detalle IS DISTINCT FROM OLD.detalle AND (NEW.detalle IS NOT NULL OR NEW.anonimizado_en IS NULL))
     OR (NEW.reportante_nombre IS DISTINCT FROM OLD.reportante_nombre
         AND (NEW.reportante_nombre IS NOT NULL OR NEW.anonimizado_en IS NULL))
     OR (NEW.reportante_correo IS DISTINCT FROM OLD.reportante_correo
         AND (NEW.reportante_correo IS NOT NULL OR NEW.anonimizado_en IS NULL))
     OR (NEW.reportante_telefono IS DISTINCT FROM OLD.reportante_telefono
         AND (NEW.reportante_telefono IS NOT NULL OR NEW.anonimizado_en IS NULL)) THEN
    RAISE EXCEPTION 'flito_tickets: lo que escribió quien reporta solo puede vaciarse al anonimizar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$flito_ticket_0397$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tr_flito_ticket_eventos_solo_insercion ON flito_ticket_eventos;
CREATE TRIGGER tr_flito_ticket_eventos_solo_insercion BEFORE UPDATE OR DELETE ON flito_ticket_eventos
  FOR EACH ROW EXECUTE FUNCTION flito_ticket_rechazar_cambio();
DROP TRIGGER IF EXISTS tr_flito_ticket_eventos_sin_truncate ON flito_ticket_eventos;
CREATE TRIGGER tr_flito_ticket_eventos_sin_truncate BEFORE TRUNCATE ON flito_ticket_eventos
  FOR EACH STATEMENT EXECUTE FUNCTION flito_ticket_rechazar_cambio();

DROP TRIGGER IF EXISTS tr_flito_ticket_textos_anonimizar ON flito_ticket_textos;
CREATE TRIGGER tr_flito_ticket_textos_anonimizar BEFORE UPDATE ON flito_ticket_textos
  FOR EACH ROW EXECUTE FUNCTION flito_ticket_textos_solo_anonimizar();
DROP TRIGGER IF EXISTS tr_flito_ticket_textos_sin_borrar ON flito_ticket_textos;
CREATE TRIGGER tr_flito_ticket_textos_sin_borrar BEFORE DELETE ON flito_ticket_textos
  FOR EACH ROW EXECUTE FUNCTION flito_ticket_rechazar_cambio();
DROP TRIGGER IF EXISTS tr_flito_ticket_textos_sin_truncate ON flito_ticket_textos;
CREATE TRIGGER tr_flito_ticket_textos_sin_truncate BEFORE TRUNCATE ON flito_ticket_textos
  FOR EACH STATEMENT EXECUTE FUNCTION flito_ticket_rechazar_cambio();

DROP TRIGGER IF EXISTS tr_flito_tickets_campos_fijos ON flito_tickets;
CREATE TRIGGER tr_flito_tickets_campos_fijos BEFORE UPDATE ON flito_tickets
  FOR EACH ROW EXECUTE FUNCTION flito_tickets_campos_fijos();
DROP TRIGGER IF EXISTS tr_flito_tickets_sin_borrar ON flito_tickets;
CREATE TRIGGER tr_flito_tickets_sin_borrar BEFORE DELETE ON flito_tickets
  FOR EACH ROW EXECUTE FUNCTION flito_ticket_rechazar_cambio();
DROP TRIGGER IF EXISTS tr_flito_tickets_sin_truncate ON flito_tickets;
CREATE TRIGGER tr_flito_tickets_sin_truncate BEFORE TRUNCATE ON flito_tickets
  FOR EACH STATEMENT EXECUTE FUNCTION flito_ticket_rechazar_cambio();

-- ── Semillas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
-- DO NOTHING: si alguien ya cambió un nombre o las horas, volver a aplicar no lo pisa.
INSERT INTO flito_ticket_sistemas (codigo, nombre) VALUES
  ('flito', 'FLITO'),
  ('flit-2', 'FLIT 2.0')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO flito_ticket_tipos (codigo, nombre, orden) VALUES
  ('falla', 'Falla', 10),
  ('consulta', 'Consulta', 20),
  ('solicitud', 'Solicitud', 30),
  ('mejora', 'Mejora', 40)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO flito_ticket_areas (codigo, nombre, orden) VALUES
  ('soporte', 'Soporte', 10),
  ('tecnologia', 'Tecnología', 20),
  ('operaciones', 'Operaciones', 30),
  ('financiera', 'Financiera', 40)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO flito_ticket_prioridades (codigo, nombre, orden, horas_ans, por_defecto) VALUES
  ('alta', 'Alta', 10, 4, false),
  ('media', 'Media', 20, 8, true),
  ('baja', 'Baja', 30, 24, false)
ON CONFLICT (codigo) DO NOTHING;
