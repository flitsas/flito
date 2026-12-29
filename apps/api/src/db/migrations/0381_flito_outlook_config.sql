-- Épica #15147 (ADR-0066) — Configuración GLOBAL de la ingesta de Outlook, editable por API (antes, variables de entorno).
--
-- `flito_outlook_config`: UNA fila por instalación/ambiente (singleton: `id = 1`, CHECK). Guarda el id de aplicación y el
-- tenant de Entra y el interruptor de la ingesta (`ingesta_activa`, que el latido del cron lee en CADA tick). El secreto del
-- cliente, el redirect y la llave de cifrado NO viven aquí: solo en el ambiente. La fila nace APAGADA y sin client/tenant a
-- propósito: ambientes que hoy tienen OUTLOOK_CLIENT_ID / OUTLOOK_TENANT_ID / OUTLOOK_INGESTA_CRON en su configuración los
-- ignoran desde este cambio; un administrador los captura en la pantalla.
--
-- Permiso: la acción `accion.comprobantes_outlook.configurar` (bajo el ítem sembrado por la 0379) y su reparto a `admin`
-- (ningún otro rol por defecto; el resto lo concede el panel de permisos). La operación `outlook_ingesta.config.configurar`
-- nace absorbida por la acción y no se siembra. Valores = los de `catalogoCompleto()` para el nodo. Idempotente.

-- 1. La tabla y su fila única.
CREATE TABLE IF NOT EXISTS flito_outlook_config (
  id             smallint    PRIMARY KEY DEFAULT 1,
  client_id      varchar(64),
  tenant_id      varchar(253),
  ingesta_activa boolean     NOT NULL DEFAULT false,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     integer     REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT ck_flito_outlook_config_singleton CHECK (id = 1),
  CONSTRAINT ck_flito_outlook_config_par CHECK ((client_id IS NULL) = (tenant_id IS NULL)),
  CONSTRAINT ck_flito_outlook_config_activa_completa CHECK (NOT ingesta_activa OR (client_id IS NOT NULL AND tenant_id IS NOT NULL))
);

INSERT INTO flito_outlook_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 2. La acción.
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden) VALUES
  ('accion.comprobantes_outlook.configurar', 'finanzas', 'Configurar Outlook para toda la instalación',
   'Fijar la aplicación de Entra (id de aplicación y tenant) y encender o apagar la lectura automática del correo para todos los usuarios.',
   'accion', 'pagina.flito_comprobantes_outlook', '3', '60')
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden);

-- 3. `admin` recibe la acción (su cadena ya la tiene por la 0379). JOIN a permisos_roles: un ambiente sin el rol recibe 0 filas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES
  ('admin', 'accion.comprobantes_outlook.configurar'),
  ('admin', 'pagina.flito_comprobantes_outlook'),
  ('admin', 'menu.financiera')
) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;
