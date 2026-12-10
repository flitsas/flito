-- Épica #14682 (ADR-0058) — Torre de control por cliente con enlace sin login. Bloque B1, contract-first.
--
-- 1. Tabla `flito_torre_cliente_enlaces`: un enlace público por cliente (RN-1, índice único por `cliente_id`). El token
--    se guarda cifrado (`encryptSecret`, AES-256-GCM) para que el admin lo vuelva a ver, y su SHA-256 en hex para el
--    lookup de la vista pública (índice único + CHECK de formato). No guarda datos del titular (Ley 1581). Sin backfill:
--    el enlace nace al primer «Activar». FKs sin cascada a `clients`; `creado_por` / `actualizado_por` en SET NULL.
--
-- 2. Siembra del permiso, molde de la 0261: la ACCIÓN `accion.clientes.torre_cliente` (nivel 3, bajo el ítem «Clientes y
--    proveedores») marcada `exclusiva_admin = true` (copia de `FUNCIONES_EXCLUSIVAS_ADMIN`). La operación que exige la
--    guarda (`clients.torre_cliente.gestionar`, en `/api/flito/torre-cliente/companias/:clienteId/enlace…`) nace absorbida
--    por ella y no se siembra (`OPERACIONES_NACIDAS_EN_EL_ARBOL_ADMINISTRACION` / `ACCIONES_NACIDAS_TRAS_LA_SIEMBRA_…`).
--    Después repite la limpieza de la 0253 (como la 0255, 0258 y 0261): ningún rol distinto de `admin` conserva una
--    exclusiva, ningún usuario tiene excepción sobre ella, y `admin` las tiene todas.
--    Filas que se espera BORRAR: 0 (la acción es nueva; nadie la tenía). La segunda pasada no cambia nada.
--
-- Idempotente: CREATE … IF NOT EXISTS; INSERT … ON CONFLICT DO UPDATE solo si algo difiere; los DELETE no encuentran nada
-- la segunda vez; los INSERT de reparto con ON CONFLICT DO NOTHING.

CREATE TABLE IF NOT EXISTS flito_torre_cliente_enlaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id integer NOT NULL REFERENCES clients(id),
  activa boolean NOT NULL DEFAULT false,
  token_hash char(64) NOT NULL,
  token_cipher bytea NOT NULL,
  token_iv bytea NOT NULL,
  token_auth_tag bytea NOT NULL,
  aad_nonce uuid NOT NULL,
  key_version smallint NOT NULL DEFAULT 1,
  creado_por integer REFERENCES users(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por integer REFERENCES users(id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  regenerado_en timestamptz,
  CONSTRAINT ck_flito_torre_cliente_enlaces_hash CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_torre_cliente_enlaces_cliente ON flito_torre_cliente_enlaces (cliente_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_flito_torre_cliente_enlaces_hash ON flito_torre_cliente_enlaces (token_hash);
COMMENT ON TABLE flito_torre_cliente_enlaces IS 'Épica #14682 (ADR-0058): enlace público de la torre por cliente. Token cifrado (encryptSecret) + hash SHA-256 para el lookup. Nunca se loguea.';

-- 2. La acción, marcada como exclusiva del Administrador.
INSERT INTO permisos_funciones (codigo, modulo, nombre_negocio, descripcion, tipo, padre_codigo, nivel, orden, exclusiva_admin) VALUES
  ('accion.clientes.torre_cliente', 'clientes', 'Enlace de la torre de control del cliente',
   'Activar, inactivar o regenerar el enlace sin login con el que un cliente consulta su torre de control.',
   'accion', 'pagina.clients', '3', '110', true)
ON CONFLICT (codigo) DO UPDATE SET modulo = EXCLUDED.modulo, nombre_negocio = EXCLUDED.nombre_negocio,
  descripcion = EXCLUDED.descripcion, tipo = EXCLUDED.tipo, padre_codigo = EXCLUDED.padre_codigo,
  nivel = EXCLUDED.nivel, orden = EXCLUDED.orden, exclusiva_admin = EXCLUDED.exclusiva_admin
  WHERE (permisos_funciones.modulo, permisos_funciones.nombre_negocio, permisos_funciones.descripcion,
         permisos_funciones.tipo, permisos_funciones.padre_codigo, permisos_funciones.nivel, permisos_funciones.orden,
         permisos_funciones.exclusiva_admin)
    IS DISTINCT FROM (EXCLUDED.modulo, EXCLUDED.nombre_negocio, EXCLUDED.descripcion,
         EXCLUDED.tipo, EXCLUDED.padre_codigo, EXCLUDED.nivel, EXCLUDED.orden, EXCLUDED.exclusiva_admin);

-- 2b. `admin` recibe la acción (HU #13424: toda siembra se le marca a `admin`, con el literal). Ningún otro rol.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT v.rol, v.fn FROM (VALUES ('admin', 'accion.clientes.torre_cliente')) AS v(rol, fn)
JOIN permisos_roles r ON r.codigo = v.rol
ON CONFLICT (rol_codigo, funcion_codigo) DO NOTHING;

-- 2c. (= 0253 paso 2) Ningún rol distinto de `admin` conserva una exclusiva, y ningún usuario tiene excepción sobre ella.
DELETE FROM permisos_rol_funcion rf
 USING permisos_funciones f
 WHERE rf.funcion_codigo = f.codigo
   AND f.exclusiva_admin
   AND rf.rol_codigo <> 'admin';

DELETE FROM permisos_usuario_funcion uf
 USING permisos_funciones f
 WHERE uf.funcion_codigo = f.codigo
   AND f.exclusiva_admin;

-- 2d. (= 0253 paso 3) `admin` tiene todas las exclusivas.
INSERT INTO permisos_rol_funcion (rol_codigo, funcion_codigo)
SELECT 'admin', f.codigo
  FROM permisos_funciones f
 WHERE f.exclusiva_admin
   AND EXISTS (SELECT 1 FROM permisos_roles r WHERE r.codigo = 'admin')
ON CONFLICT DO NOTHING;
