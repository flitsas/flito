# Diseño — Épica #14706: doble factor TOTP (Google/Microsoft Authenticator) y correo obligatorio

- **Modo:** full · **ADR:** `docs/adr/ADR-0059-mfa-totp-desafio-de-login-y-correo-obligatorio.md` (Propuesto)
- **Módulos:** legacy `auth` y `users`. Ningún `flito-*` cambia.
- **Rama:** `EPICA/14706-davidchica-mfa-authenticator` · **2 PRs en serie** (backend+esquema, luego web).

## Contexto

Las decisiones y las alternativas están en el ADR-0059 (D1–D9). Este documento fija el contrato, el modelo, el reparto por bloques y las pruebas. Partida leída: `auth.routes.ts` (login emite el JWT tras la contraseña y `clearLockout`), `loginLockout.ts` (5 fallos en 15 min, bloqueo de 3 min), `shared/middleware/auth.ts` (no se modifica), `users.routes.ts` (Zod de `email` opcional; unicidad solo en el alta), `shared/utils/crypto.ts` (patrón FLIT2), `pii-columnas.ts` (`FUERA_DE_ALCANCE`), `rateLimiter.ts` (`authLimiter`), `frontera-enlace.ts` (`RUTAS_TRANSVERSALES`), `Perfil.tsx` (ruta `/perfil`, ya existe: ahí va la autogestión).

## Alternativas

Resumen. El detalle está en el ADR.

| Tema | Opción elegida | Descartadas |
|---|---|---|
| Modelo | Tablas `user_mfa` + `user_mfa_codigos_respaldo` (M) | Columnas en `users` (S, filtra el secreto por `getTableColumns`); códigos en arreglo (S, consumo no atómico) |
| Cifrado | `MFA_ENC_KEY` dedicada (S + provisión) | `PII_ENC_KEY` (mezcla credencial y PII); `RNDC_ENC_KEY` (reserva, precedente ADR-0058) |
| Desafío | JWT con llave HKDF de `JWT_SECRET`, `aud`/`typ`, TTL 5–10 min, uso único por blacklist (S) | Opaco en Redis (M, Redis obligatorio); JWT de sesión con `scope` (falla abierto) |
| TOTP | `node:crypto` + `qrcode` ya instalado (S) | `otplib` (dependencia nueva sin necesidad) |
| Reautenticación | Vincular: contraseña. Desactivar/rotar: contraseña + código | Solo sesión (una sesión robada quita el factor) |

## Diagrama de secuencia

```mermaid
sequenceDiagram
  autonumber
  participant W as SPA (Login.tsx)
  participant L as POST /api/auth/login
  participant D as POST /api/auth/desafio/*
  participant S as mfa.service + auth-sesion.service
  participant DB as PostgreSQL
  participant R as Redis (lockout, blacklist)

  W->>L: { username, password }
  L->>R: checkLockout(username)
  L->>DB: users + user_mfa (por user_id)
  alt contraseña mala
    L->>R: registerFailed
    L-->>W: 401
  else nada pendiente (sin MFA y con correo válido)
    L->>R: clearLockout
    L-->>W: 200 { estado:'sesion', token, user }
  else MFA activo / exigido / falta correo
    Note over L,R: con MFA NO se limpia el lockout
    L-->>W: 200 { estado:'desafio', desafio, pendiente:['mfa'|'mfa_vincular'|'correo'], expiraEn }
    W->>D: verificar { desafio, codigo }
    D->>D: verificar firma, aud, typ, exp; ¿jti en la blacklist?
    D->>R: checkLockout(username)
    D->>S: verificarCodigo(userId, codigo)
    S->>DB: UPDATE user_mfa SET ultimo_paso=$p WHERE ultimo_paso < $p RETURNING<br/>o UPDATE respaldo SET usado_en=now() WHERE usado_en IS NULL RETURNING
    alt código inválido o repetido
      D->>R: registerFailed
      D-->>W: 401 { error }
    else válido
      D->>R: blacklistToken(desafio)
      alt falta correo
        D-->>W: 200 { estado:'desafio', pendiente:['correo'] } (desafío nuevo)
        W->>D: correo { desafio, email }
        D->>DB: unicidad lower(email) + UPDATE users
      end
      D->>S: compuertas de nuevo (activo, baja, compañía, proveedor, LAFT)
      D->>R: clearLockout
      D-->>W: 200 { estado:'sesion', token, user }
    end
  end
```

## Contrato de endpoints

Todas con Zod. Los códigos se normalizan (sin espacios ni guiones, mayúsculas). `codigo` = `^\d{6}$` (TOTP) o `^[A-Z2-7]{10}$` (respaldo, se muestra como `XXXXX-XXXXX`).

### Flujo de login (sin `authMiddleware`: las autentica el desafío; comentario de excepción a la regla 4)

| Método y ruta | Cuerpo | Respuesta | Errores | Limitador |
|---|---|---|---|---|
| `POST /api/auth/login` (existe) | `{ username, password }` | `RespuestaLogin` (ramificada) | 400, 401, 403 (compañía, proveedor, LAFT), 429 | `authLimiter` (existe) |
| `POST /api/auth/desafio/verificar` | `{ desafio, codigo }` | `RespuestaLogin` (+ `avisoMfa.codigosRespaldoRestantes` si usó uno de respaldo) | 400, 401 (desafío o código inválido), 409 (no queda `mfa` pendiente), 429 | `desafioLimiter` |
| `POST /api/auth/desafio/vincular` | `{ desafio }` (con `mfa_vincular` pendiente) | `VinculacionMfa` | 401, 409, 503 (`MfaEncKeyError`) | `desafioLimiter` |
| `POST /api/auth/desafio/vincular/confirmar` | `{ desafio, codigo }` | `RespuestaLogin & { codigosRespaldo: string[] }` | 401, 409, 429 | `desafioLimiter` |
| `POST /api/auth/desafio/correo` | `{ desafio, email }` (`correo` como único pendiente) | `RespuestaLogin` | 400 (formato), 401, 409 (correo ya registrado) | `desafioLimiter` |

En `api.ts`, el 401 de `/auth/desafio/*` **no** es fin de sesión (igual que la excepción de `/auth/login`).

### Autogestión (`authMiddleware` + `exigirFuncion`; se añaden a `RUTAS_TRANSVERSALES`)

| Método y ruta | Función | Cuerpo | Respuesta | Errores |
|---|---|---|---|---|
| `GET /api/auth/mfa` | `perfil.datos.ver` | — | `EstadoMfaPropio { estado, exigido, activadoEn, codigosRespaldoRestantes }` | — |
| `POST /api/auth/mfa/vincular` | `perfil.contrasena.cambiar` | `{ password }` | `VinculacionMfa` | 401 (contraseña), 409 (ya activo: usar rotar), 503 |
| `POST /api/auth/mfa/vincular/confirmar` | `perfil.contrasena.cambiar` | `{ codigo }` (6 dígitos del secreto pendiente) | `{ codigosRespaldo: string[] }` | 400, 401, 409 (sin pendiente o pendiente vencido: 15 min) |
| `POST /api/auth/mfa/rotar` | `perfil.contrasena.cambiar` | `{ password, codigo }` | `VinculacionMfa` (el vigente sigue hasta confirmar con `vincular/confirmar`) | 401, 409 (inactivo) |
| `POST /api/auth/mfa/desactivar` | `perfil.contrasena.cambiar` | `{ password, codigo }` | `204` | 401, 409 (inactivo o `exigido`) |

`passwordChangeLimiter` (existe) en las cuatro mutaciones. Un código inválido aquí suma al lockout del propio usuario.

### Administración (montaje en `users.routes.ts`, handlers en `users-mfa.ts`)

| Método y ruta | Función (existente) | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /api/users/:id/mfa/restablecer` | `usuarios.sesiones.invalidar` | — | `{ ok: true }` (404 si no existe o está de baja) |
| `PUT /api/users/:id/mfa/exigencia` | `usuarios.usuario.editar` | `{ exigido: boolean }` | `{ ok: true, exigido }` — **sujeta a confirmación humana (ADR D7)** |
| `GET /api/users` (existe) | `usuarios.usuario.listar` | — | cada fila añade `mfa: { estado, exigido }` |
| `POST /api/users` (existe) | — | `email` **obligatorio** | 400 si falta, 409 si está duplicado (sin cambios) |
| `PATCH /api/users/:id` (existe) | — | `email` opcional, si viene válido; `''`/`null` → 400 | 409 si otro usuario ya lo tiene |

`:id` es el serial interno (como el resto de `/api/users/:id`), no PII.

## Modelo de datos (Drizzle)

Archivo nuevo `apps/api/src/db/schema/auth-mfa.ts`, re-exportado desde `schema.ts`. `bytea` de `./_comunes.js`, `users` de `./nucleo.js`. `nucleo.ts` no se toca.

**`user_mfa`**
| Columna | Tipo | Nota |
|---|---|---|
| `user_id` | `integer` PK, FK `users(id)` `ON DELETE CASCADE` | 1:1 |
| `exigido` | `boolean NOT NULL DEFAULT false` | D7 |
| `secreto_cipher`, `secreto_iv`, `secreto_auth_tag` | `bytea` NULL | secreto vigente |
| `secreto_aad_nonce` | `uuid` NULL | AAD |
| `secreto_key_version` | `smallint` NULL | |
| `pendiente_cipher`, `pendiente_iv`, `pendiente_auth_tag`, `pendiente_aad_nonce`, `pendiente_key_version` | ídem, NULL | vinculación o rotación sin confirmar |
| `pendiente_creado_en` | `timestamptz` NULL | vence a los 15 min |
| `ultimo_paso` | `bigint` NULL | anti-replay (último time-step aceptado) |
| `activado_en` | `timestamptz` NULL | |
| `actualizado_en` | `timestamptz NOT NULL DEFAULT now()` | |

CHECKs: `(activado_en IS NULL) = (secreto_cipher IS NULL)`; el paquete vigente es todo nulo o todo no nulo; ídem el pendiente (con `pendiente_creado_en`).

**`user_mfa_codigos_respaldo`**
| Columna | Tipo |
|---|---|
| `id` | `bigserial` PK |
| `user_id` | `integer NOT NULL` FK `users(id)` `ON DELETE CASCADE` |
| `codigo_hash` | `bytea NOT NULL` (32 bytes, HMAC) |
| `usado_en` | `timestamptz` NULL |
| `creado_en` | `timestamptz NOT NULL DEFAULT now()` |

Índices: `UNIQUE (user_id, codigo_hash)`; índice parcial `(user_id) WHERE usado_en IS NULL`.

**Migración** `apps/api/src/db/migrations/0344_mfa_totp_usuarios.sql` (siguiente libre; renumerar al integrar si otra rama toma la 0344). Idempotente: `CREATE TABLE IF NOT EXISTS`, CHECKs y FKs dentro de la tabla, `CREATE [UNIQUE] INDEX IF NOT EXISTS`. Sin backfill (no hay filas: la ausencia de fila = inactivo y no exigido). No toca `users`.

Estado derivado (servicio): `activo` si `activado_en`; si no, `pendiente` si hay pendiente vigente; si no, `inactivo`.

## Impacto en shared-types

Archivo nuevo `packages/shared-types/src/auth-mfa.ts` (+ `export *` en `index.ts`):

```ts
export type PendienteDesafio = 'mfa' | 'mfa_vincular' | 'correo';
export type EstadoMfa = 'inactivo' | 'pendiente' | 'activo';
export interface RespuestaSesion<U = unknown> { estado: 'sesion'; token: string; user: U; avisoMfa?: { codigosRespaldoRestantes: number } }
export interface RespuestaDesafio { estado: 'desafio'; desafio: string; pendiente: PendienteDesafio[]; expiraEn: string }
export type RespuestaLogin<U = unknown> = RespuestaSesion<U> | RespuestaDesafio;
export interface VinculacionMfa { otpauthUri: string; qrDataUrl: string; clave: string }
export interface CodigosRespaldoMfa { codigosRespaldo: string[] }
export interface EstadoMfaPropio { estado: EstadoMfa; exigido: boolean; activadoEn: string | null; codigosRespaldoRestantes: number }
export interface MfaResumenUsuario { estado: EstadoMfa; exigido: boolean }
export const MFA_CODIGOS_RESPALDO = 10;
```

`grep` obligatorio en `apps/web` antes de cerrar F0: son tipos nuevos, sin usos previos.

## Archivos a crear o modificar, por bloque

Los bloques paralelos (F1 ∥ F2) no comparten archivos. `contracts/openapi/flito-api.v1.yaml` lo regenera solo F1 (`npm run contrato:generar`).

### F0 — contract-first (serial, `danny`, antes de F1 ∥ F2) · ~170 líneas de producto
| Acción | Archivo |
|---|---|
| crear | `apps/api/src/db/migrations/0344_mfa_totp_usuarios.sql` |
| crear | `apps/api/src/db/schema/auth-mfa.ts` |
| modificar | `apps/api/src/db/schema.ts` (re-export) |
| crear | `packages/shared-types/src/auth-mfa.ts` |
| modificar | `packages/shared-types/src/index.ts` |
| modificar | `apps/api/src/config/env.ts` (`MFA_ENC_KEY` opcional, `^[0-9a-fA-F]{64}$`, con `vacioComoAusente` como FLIT2) |
| modificar | `apps/api/.env.example` (`MFA_ENC_KEY=` vacío, comentado) |

### F1 — backend (`danny`, PR 1 junto con F0) · ~1.250 líneas de producto
| Acción | Archivo | Contenido |
|---|---|---|
| crear | `apps/api/src/modules/auth/mfa/totp.ts` | Base32, `generarSecreto()`, `codigoEn(secreto, paso)`, `verificarTotp(secreto, codigo, ahora) → paso \| null` (±1, `timingSafeEqual`), `otpauthUri(username, secretoB32)` (emisor `FLITO`) |
| crear | `apps/api/src/modules/auth/mfa/mfa-cifrado.ts` | `encryptMfaSecret` / `decryptMfaSecret` (AES-256-GCM, patrón FLIT2), `MfaEncKeyError`, `hashCodigoRespaldo(userId, codigo)` (HKDF + HMAC). Archivo propio, no en `crypto.ts`, para no pasar ese barril compartido por el diff |
| crear | `apps/api/src/modules/auth/mfa/desafio.ts` | `firmarDesafio({ sub, pendiente })`, `verificarDesafio(token)` (llave HKDF, `aud`, `typ`, `jti`, blacklist), `DesafioInvalidoError` |
| crear | `apps/api/src/modules/auth/mfa/mfa.service.ts` | `estadoMfa`, `estadoMfaDeVarios(ids)`, `iniciarVinculacion`, `confirmarVinculacion` (activa, `ultimo_paso`, 10 códigos), `verificarCodigo` (TOTP con `UPDATE … ultimo_paso < $p RETURNING`; respaldo con `UPDATE … usado_en IS NULL RETURNING`), `desactivar`, `restablecer`, `fijarExigencia`; errores `Mfa*Error` |
| crear | `apps/api/src/modules/auth/auth-sesion.service.ts` | Extrae de `auth.routes.ts`: `compuertasDeAcceso(req, user)` (compañía, proveedor, LAFT), `emitirSesion(req, user)` (JWT, `sobreDePermisos`, `transitoCodigoDesdePuente`, audit `login`), `pendientesDe(user, mfa)`, `correoValido` |
| modificar | `apps/api/src/modules/auth/auth.routes.ts` | Login ramificado: con MFA activo o exigido no llama a `clearLockout`; responde con el desafío. Monta los dos routers nuevos |
| crear | `apps/api/src/modules/auth/auth-desafio.routes.ts` | `/desafio/verificar`, `/desafio/vincular`, `/desafio/vincular/confirmar`, `/desafio/correo` |
| crear | `apps/api/src/modules/auth/auth-mfa.routes.ts` | `GET /mfa` y las cuatro mutaciones de autogestión |
| crear | `apps/api/src/modules/users/users-mfa.ts` | Handlers `restablecer` y `exigencia` (patrón `users-baja.ts`) |
| modificar | `apps/api/src/modules/users/users.routes.ts` | `email` obligatorio en `createSchema`; en `updateSchema` sin `''`/`null`; unicidad en PATCH (excluye `id`); dos montajes con literal `exigirFuncion('…')`; `mfa` en el listado |
| modificar | `apps/api/src/modules/users/users.service.ts` | Componer `mfa` por fila con `estadoMfaDeVarios` (patrón `organismosDeVarios`); `email: string` en `CrearUsuarioInput` |
| modificar | `apps/api/src/shared/middleware/rateLimiter.ts` | `desafioLimiter` (`rl:desafio:`, 10 fallos / 3 min, `skipSuccessfulRequests`, llave IP + huella del `sub`) |
| modificar | `apps/api/src/app.ts` | `app.use('/api/auth/desafio', desafioLimiter)` antes del montaje de `/api/auth` |
| modificar | `apps/api/src/shared/middleware/frontera-enlace.ts` | 5 entradas de `/api/auth/mfa*` en `RUTAS_TRANSVERSALES` con `porque` |
| modificar | `apps/api/src/shared/logger.ts` (o donde viva `REDACT_PATHS`) | `codigo`, `clave`, `desafio`, `otpauthUri`, `qrDataUrl`, `codigosRespaldo` |
| modificar | `apps/api/src/shared/utils/pii-columnas.ts` | `FUERA_DE_ALCANCE`: `user_mfa.secreto_*` y `user_mfa.pendiente_*` → credencial (`MFA_ENC_KEY`); `user_mfa_codigos_respaldo.codigo_hash` → HMAC, no cifrado |
| regenerar | `contracts/openapi/flito-api.v1.yaml` | `npm run contrato:generar` |

`shared/middleware/auth.ts` **no se modifica**: el desafío no verifica con `JWT_SECRET`. La prueba lo fija.

### F2 — frontend (`jiwoon`, PR 2 apilado sobre PR 1) · ~1.000 líneas de producto · UX de `adiris` en paralelo
| Acción | Archivo | Contenido |
|---|---|---|
| modificar | `apps/web/src/lib/api.ts` | La excepción del 401 de `/auth/login` cubre `/auth/desafio/`; el resto, sin cambios |
| modificar | `apps/web/src/lib/auth.tsx` | `login()` devuelve `RespuestaLogin`; `aplicarSesion(res)` compartida; `completarDesafio(ruta, cuerpo)`. **El desafío nunca va a `localStorage`/`sessionStorage`**: vive en el estado de `Login.tsx` y se pierde al recargar (vuelve a la contraseña) |
| modificar | `apps/web/src/pages/Login.tsx` | Máquina de pasos: credenciales → `mfa` / `mfa_vincular` → `correo` → sesión |
| crear | `apps/web/src/pages/login/PasoCodigoMfa.tsx` | TOTP y alternativa «usar código de respaldo» |
| crear | `apps/web/src/pages/login/PasoCorreo.tsx` | Captura de correo (label, validación, 409 con copy propio) |
| crear | `apps/web/src/components/mfa/VinculacionMfa.tsx` | QR (`<img alt>` del `data:` URL), clave copiable, confirmación del primer código. Lo usan Login y Perfil |
| crear | `apps/web/src/components/mfa/CodigosRespaldoMfa.tsx` | Muestra los 10 una sola vez, con copiar y descargar `.txt` local; confirmación explícita antes de cerrar |
| crear | `apps/web/src/pages/perfil/SeguridadMfa.tsx` | Sección «Verificación en dos pasos» con sus 4 estados; activar, rotar y desactivar con reautenticación |
| modificar | `apps/web/src/pages/Perfil.tsx` | Monta `SeguridadMfa` |
| modificar | `apps/web/src/pages/users/CreateUserForm.tsx` | Correo obligatorio |
| modificar | `apps/web/src/pages/users/EditUserForm.tsx` | Correo obligatorio; estado MFA; «Restablecer doble factor» (confirmación); interruptor «Exigir» (si se confirma D7) |
| modificar | tipo de fila y listado de usuarios (`apps/web/src/pages/users/…`, ubicar en ≤2 lecturas) | Campo `mfa` e indicador en la tabla |

Sin ruta ni `PageSlug` nuevos: la autogestión vive en `/perfil` (ya protegida por `perfil.datos.ver`) y la administración en Usuarios.

### Tamaño y PRs
~2.400 líneas de producto, y mezcla auth de riesgo con UI. Por la regla del Modo Feature se parte en **2 PRs**: PR 1 = F0 + F1, PR 2 = F2 apilado. **Ventana en DEV:** entre los dos merges, un usuario sin correo (o con MFA, aunque nadie lo tendrá aún) no entra por la web vieja, porque el login le responde con un desafío. `pr-monitor-agent` mergea PR 1 y PR 2 en orden y seguidos; se declara en el cuerpo de PR 1. Una sola M1 al tip.

## Pruebas P1

### `danny` (Vitest + supertest), archivos nuevos
- `apps/api/__tests__/services/auth-totp.test.ts`: vectores del RFC 6238 Apéndice B (SHA1, truncados a 6 dígitos), ventana ±1 y ±2 (rechaza), Base32 y `otpauth://`.
- `apps/api/__tests__/services/auth-desafio.test.ts`: el desafío no pasa `authMiddleware` (`GET /api/auth/me` → 401); `aud` o `typ` ajenos → 401; vencido → 401; reutilizado tras un paso exitoso → 401; un JWT de sesión no sirve como desafío.
- `apps/api/__tests__/services/auth-mfa-login.test.ts`: sin MFA y con correo → `estado: 'sesion'` con `token`; con MFA → desafío sin `token`; código válido → sesión; inválido → 401 + `registerFailed`; 5 inválidos → 429; contraseña correcta con MFA **no** limpia el lockout; mismo paso dos veces → 401 (anti-replay); código de respaldo de un solo uso y `codigosRespaldoRestantes`; usuario desactivado entre el login y la verificación → 401/403; exigido sin vincular → `mfa_vincular` → vincular → confirmar → sesión con 10 códigos.
- `apps/api/__tests__/services/auth-mfa-autoservicio.test.ts`: vincular exige contraseña; confirmar con el primer código activa y devuelve 10 códigos; pendiente vencido → 409; desactivar y rotar exigen contraseña + código; rotar conserva el vigente hasta confirmar; con `exigido` desactivar → 409; ninguna respuesta ni `audit` contiene el secreto o los códigos.
- `apps/api/__tests__/services/auth-correo-pendiente.test.ts`: sin correo o con correo inválido → `pendiente: ['correo']` (después de `mfa` si aplica); formato inválido → 400; duplicado (sin distinguir mayúsculas) → 409; correcto → sesión + `audit`.
- `apps/api/__tests__/services/users.mfa-admin.test.ts`: restablecer borra secretos y códigos, pone `session_invalidated_at` y audita; sin la función → 403; exigencia (si se confirma D7); `mfa` en el listado.
- `apps/api/__tests__/db/user-mfa-esquema.test.ts` (contra PostgreSQL): CHECKs del paquete, cascada al borrar el usuario, consumo concurrente de un código de respaldo (solo uno gana).

### `danny`, archivos existentes que se modifican
- `apps/api/__tests__/services/users.routes.test.ts`: correo obligatorio en el alta; `''`/`null` → 400 en la edición; duplicado en la edición → 409.
- `apps/api/__tests__/services/auth.routes.test.ts` y `auth-bloqueo-login.test.ts`: `estado: 'sesion'` en la rama actual; los mocks de usuario llevan correo (si no, entran al desafío de correo).
- `apps/api/__tests__/services/pii-columnas-cobertura.test.ts` y `frontera-enlace.centinela.test.ts`: solo si fallan por las entradas nuevas (catálogo, lista congelada).

### `jiwoon` (Playwright)
- `apps/web/e2e/tests/auth-mfa.spec.ts`: vincular desde Perfil (genera el TOTP en la prueba desde la clave mostrada, con un helper de prueba en `e2e/` sobre `node:crypto`) → códigos de respaldo → logout → login con TOTP → login con código de respaldo → desactivar. Usuario sin correo → paso de correo → sesión. El desafío no aparece en `localStorage`.
- `apps/web/e2e/tests/users.spec.ts` (existente): correo obligatorio en el alta; «Restablecer doble factor».
- `typecheck -w apps/web`.

Mutantes (para `max`, P2, ≤3): (1) ventana ±1 → ±2 en `verificarTotp`; (2) quitar `ultimo_paso < $p` (anti-replay); (3) volver a llamar a `clearLockout` tras la contraseña con MFA activo.

## Notas operativas por agente

- **`danny`:** F0 primero y solo. Imports con `.js`. Cero `drizzle-kit`. La 0344 se aplica dos veces sobre la BD local (P6). El HKDF con `crypto.hkdfSync('sha256', …)`. Mensajes de error al usuario sin detalle («Código incorrecto o vencido»). Comentar las rutas del desafío como excepción a la regla 4. `NODE_OPTIONS=--max-old-space-size=8192 npm run build:api` en frío.
- **`jiwoon`:** espera la maqueta de `adiris` y el «ok» humano. 4 estados en `SeguridadMfa` y en el estado MFA de `EditUserForm`. `autocomplete="one-time-code"` e `inputMode="numeric"` en el TOTP. Toasts sin el error crudo. Nada del desafío, la clave ni los códigos en `console`, URL ni almacenamiento.
- **`adiris` (en paralelo):** pasos del login, sección de Perfil, códigos de respaldo (una sola vez), acciones de admin. Copy del 409 de correo duplicado y del 429.
- **`william`:** dispara (auth, rutas nuevas, PII: correo). Puntos: llave del desafío distinta de `JWT_SECRET`, lockout sin reinicio, redacción en logs, uso único del desafío, reautenticación.
- **`albert`:** dispara (0344). CHECKs de paquete, cascadas, índice parcial.
- **`flit-ayuda-flito`:** Perfil y Usuarios tienen ficha → delta de ayuda en PR 2.
- **Ops humana:** `MFA_ENC_KEY` en `flit-gitops` (`services/flito-dev`, `services/flito-qa`, `sealed-secrets.yaml`) y en el `.env` de PDN antes de promover. Generar con `openssl rand -hex 32`, nunca en el repo.

## Decisiones humanas (David, 2026-12-10)

Resueltas todas las del ADR-0059 («Decisiones humanas»): `MFA_ENC_KEY` dedicada; exigir = vincular en el próximo login; correo único en alta/edición/login; correo obligatorio también en la edición (no se guarda sin él); desactivar por admin no cierra sesiones; autogestión en `/perfil` sin función nueva; 2 PRs.

## Riesgos abiertos y qué falta decidir

1. Provisión de `MFA_ENC_KEY` o la reserva `RNDC_ENC_KEY` (ADR D2).
2. Interpretación de «activar por admin» = exigir (ADR D7).
3. Unicidad del correo en la edición y al completar (ADR D8). Puede haber duplicados históricos: el chequeo es de aplicación, no hay índice único.
4. Pérdida del teléfono y de los códigos: la única vía es el restablecimiento del admin (es lo pedido). El soporte necesita un procedimiento de verificación de identidad fuera del sistema.
5. La rotación de `MFA_ENC_KEY` no está resuelta (solo `v1`, como FLIT2). Rotarla obliga a re-vincular. Si se quiere rotación, va en un ADR aparte con el patrón de ADR-0034.
6. Reloj del servidor: TOTP depende del NTP de los nodos k3s (±30 s tolerados).
