# ADR-0059 — Doble factor TOTP opt-in, desafío de login de corta vida y correo obligatorio

- **Estado:** Propuesto. Decisiones abiertas resueltas por David el 2026-12-10 (ver «Decisiones humanas»).
- **Fecha:** 2026-12-10
- **Work item:** Épica #14706 «Doble factor con Google o Microsoft Authenticator» (sin Features ni HUs; rama `EPICA/14706-davidchica-mfa-authenticator`, 2 PRs en serie).
- **Supersedes:** ninguno.
- **Relacionado:** ADR-0002 (llaves de cifrado propias para credenciales), ADR-0034 (catálogo y rotación de la llave PII), ADR-0058 (precedente de un secreto de acceso fuera de `PII_ENC_KEY`), Bug #12953 (`authLimiter` por IP + usuario), VUL-07/VUL-09 (blacklist y lockout).
- **Diseño:** `docs/diseno/epica-14706-mfa-authenticator.md`
- **Módulos con los que habla:** legacy `auth` y `users` (sin prefijo `flito-`). Ningún módulo `flito-*` cambia.

## Contexto

Hoy `POST /api/auth/login` emite un JWT de sesión de 24 h (HS256, `JWT_SECRET`) en cuanto la contraseña es válida. `authMiddleware` acepta cualquier JWT firmado con ese secreto, revisa la blacklist y `users.session_invalidated_at`. `loginLockout.ts` bloquea la cuenta 3 min tras 5 fallos y **se limpia en cuanto la contraseña es correcta**. `users.email` es nullable y su unicidad es solo de aplicación: el alta la comprueba sin distinguir mayúsculas (incluidas las bajas); la edición no la comprueba.

La Épica pide un segundo factor TOTP (RFC 6238), opt-in por usuario, autogestionado y administrable, con 10 códigos de respaldo, y que todo usuario tenga correo antes de usar la sesión, sin un `NOT NULL` en la base.

## Decisiones

### D1. Modelo: tablas propias, no columnas en `users`

`user_mfa` (1:1 con `users`, PK = `user_id`, `ON DELETE CASCADE`) y `user_mfa_codigos_respaldo` (N por usuario). El estado se **deriva** (no hay columna de estado): `activo` ⇔ `activado_en IS NOT NULL` ⇔ secreto vigente presente (CHECK); `pendiente` ⇔ hay secreto pendiente de confirmar. `ultimo_paso` (bigint) es el anti-replay. `exigido` (boolean) guarda la exigencia del administrador.

Alternativas descartadas:
- **Columnas en `users`.** El login hace `getTableColumns(users)` y varias rutas devuelven filas completas con `.returning()`: el secreto cifrado viajaría en memoria en cada login y quedaría a un `select *` de salir en una respuesta. Además `users` es la tabla más leída del sistema.
- **Una sola tabla con los códigos en `text[]`/`jsonb`.** El consumo de un solo uso exige reescribir el arreglo; una fila por código permite `UPDATE … WHERE usado_en IS NULL RETURNING` (atómico, sin carreras) y auditar cuándo se usó cada uno.

### D2. Cifrado del secreto: llave dedicada `MFA_ENC_KEY` (patrón FLIT2/Comparendos)

AES-256-GCM con la forma `CipherBundle` (cipher/iv/tag/key_version + `aad_nonce`), AAD `user_mfa|secreto|<userId>|<nonce>|<v>`, sin derivación de respaldo en desarrollo, error de configuración propio (`MfaEncKeyError`). Es una **credencial**, no PII del titular: va a `FUERA_DE_ALCANCE` del catálogo de `pii-columnas.ts`, como las demás credenciales.

Los códigos de respaldo se guardan como `HMAC-SHA256(k_respaldo, "<userId>:<código normalizado>")`, con `k_respaldo = HKDF(MFA_ENC_KEY, "flito:mfa:respaldo:v1")`. Con 50 bits de entropía por código, un hash sin llave sería atacable fuera de línea si se filtra la base; el pepper lo impide y la búsqueda es por igualdad (sin 10 verificaciones argon2 por intento).

Alternativas:
- **Llave PII (`encryptPiiText`).** Tiene rotación ya resuelta (ADR-0034), pero mezcla credenciales de acceso con datos del titular: un compromiso de `PII_ENC_KEY` regalaría el segundo factor de todos. Contradice ADR-0002.
- **`encryptSecret` (`RNDC_ENC_KEY`), como ADR-0058.** No exige provisionar un secreto nuevo, pero amplía otra vez el radio de una llave de integración. Es la **opción de reserva** si el humano no quiere provisionar `MFA_ENC_KEY`: el cambio es solo la función de cifrado y la entrada de `FUERA_DE_ALCANCE`.

Consecuencia operativa: `MFA_ENC_KEY` (64 hex) debe existir en `flit-gitops` (`sealed-secrets.yaml` de `flito-dev` y `flito-qa`) y en el `.env` de PDN **antes** de que el producto la use. Sin ella, solo fallan (503 con mensaje de configuración) la vinculación y la verificación; el login de usuarios sin MFA sigue igual, y no puede haber usuarios con MFA mientras falte.

### D3. Desafío de login: JWT con llave derivada, `aud`/`typ` propios, TTL corto y uso único

Tras una contraseña válida y las compuertas existentes (compañía, proveedor, LAFT), si al usuario le falta algo (`mfa`, `mfa_vincular` o `correo`), el login responde `200 { estado: 'desafio', desafio, pendiente, expiraEn }` **sin** token de sesión. El desafío es un JWT HS256 firmado con `HKDF(JWT_SECRET, "flito:auth:desafio:v1")` —no con `JWT_SECRET`—, `typ: 'flito-desafio'`, `aud: 'flito:desafio-login'`, `jti`, TTL 5 min (10 min si `pendiente` incluye `mfa_vincular`). Como la llave es distinta, `jwtVerify` de `authMiddleware` lo rechaza sin tocar el middleware. Cada paso exitoso pone el desafío en la blacklist existente (`blacklistToken`) y emite uno nuevo con lo que falte, o la sesión.

Alternativas:
- **Token opaco en Redis.** Uso único trivial y contador por desafío, pero Redis pasa a ser requisito de login; hoy todo lo de auth tiene fallback en memoria, que con varias réplicas rompe un estado opaco. Con el JWT, la validez depende de la firma y el anti-replay del código vive en PostgreSQL (`ultimo_paso`, `usado_en`); Redis solo optimiza el uso único.
- **JWT de sesión con claim `scope: 'mfa_pendiente'`.** Firmado con `JWT_SECRET`: cualquier verificador que olvide mirar el claim lo trata como sesión completa. Falla abierto. Descartada.

El estado «falta correo» usa **el mismo desafío** (`pendiente: ['correo']`), no un token de sesión restringido: la sesión solo existe cuando no queda nada pendiente, y el servidor lo garantiza sin depender de que la SPA bloquee la navegación.

### D4. Lockout acoplado

- Con MFA activo (o exigido), una contraseña correcta **ya no limpia** el lockout: sin esto, contraseña buena + 4 códigos malos + volver a entrar reinicia el contador indefinidamente.
- Cada código TOTP o de respaldo inválido llama a `registerFailed(username)` y audita `login_failed`. `checkLockout` corre antes de verificar: bloqueada → 429.
- `clearLockout` solo al emitir la sesión completa.
- Limitador propio `desafioLimiter` (`rl:desafio:`) por IP + huella del `sub` del desafío (decodificado sin verificar, solo para la llave), mismo criterio que el Bug #12953.

### D5. TOTP con `node:crypto`; QR con `qrcode` (ya dependencia de `apps/api`)

TOTP es HMAC-SHA1 de 30 s, 6 dígitos, ventana ±1 paso, comparación en tiempo constante: ~60 líneas más un Base32 de ~20, verificables con los vectores del RFC 6238 (Apéndice B). Secreto de 20 bytes aleatorios. `otplib` añadiría superficie (`package*.json` = gate de `william`) para algo que cabe en un archivo; `qrcode` ya está en `apps/api/package.json` y produce el `data:` URL (CSP del API ya permite `img-src data:`). **Sin dependencias nuevas** en API ni en web.

### D6. Reautenticación en autogestión

- Vincular (MFA inactivo): exige **contraseña**. Sin ella, quien roba una sesión (24 h) vincula su propio autenticador y deja al titular fuera.
- Desactivar y rotar: exigen **contraseña + código** (TOTP actual o de respaldo). Ni la sesión robada ni solo el teléfono bastan para quitar o reemplazar el factor.
- Rotar no toca el secreto vigente hasta confirmar el nuevo; al confirmar se reemplazan secreto y los 10 códigos.
- Con `exigido = true` el usuario puede rotar pero no desactivar (409).

### D7. Administración sin rol ni función nueva

- **Restablecer** (`POST /api/users/:id/mfa/restablecer`, `usuarios.sesiones.invalidar`): borra secreto vigente y pendiente, `ultimo_paso` y todos los códigos; pone `session_invalidated_at`; conserva `exigido`. Si después se exige o el usuario lo reactiva, vincula de nuevo: no hay bypass permanente.
- **Exigir** (`PUT /api/users/:id/mfa/exigencia`, `usuarios.usuario.editar`): «activar por admin» = obligar a vincular en el siguiente login (`pendiente: ['mfa_vincular']`). Un administrador no puede vincular el autenticador de otra persona sin tener su teléfono. **Requiere confirmación humana (ver pendientes).**

### D8. Correo obligatorio sin `NOT NULL`

- Zod: `email` obligatorio y válido en el alta **y en la edición**: editar un usuario sin correo no se guarda hasta ponerle uno (decisión de David, 2026-12-10).
- Unicidad: la regla vigente del alta (`lower(email)`, incluidas las bajas, 409) se aplica también a la edición (excluyendo al propio usuario) y al completar en el login. Sin índice único: puede haber duplicados históricos.
- Login: correo nulo o con formato inválido ⇒ `pendiente: ['correo']` después del MFA.
- Las sesiones ya emitidas a usuarios sin correo siguen hasta su expiración (24 h); la exigencia se aplica en el siguiente login.

### D9. Auditoría y PII

`audit()` con las acciones existentes (no se amplía `AuditAction`): `update`/`user_mfa` para vincular, confirmar, rotar, desactivar, restablecer, exigir y uso de código de respaldo; `login_failed`/`auth` para un código inválido (`detail: 'mfa_codigo_invalido'`); `login` para la sesión emitida con MFA; `update`/`user` para el correo completado. Nunca secreto, clave, URI, código ni correo en `detail`. `codigo`, `clave`, `desafio`, `otpauthUri`, `qrDataUrl` y `codigosRespaldo` se añaden a `REDACT_PATHS` del logger. Escribir el correo es una mutación: va por `audit()`, no por `pii_access_log`. Ninguna ruta nueva proyecta PII del titular para leerla.

## Consecuencias

- **Contrato de `POST /api/auth/login`:** la rama sin MFA y con correo sigue devolviendo `{ token, user }` y añade `estado: 'sesion'`; un cliente viejo funciona para esos usuarios. Los que no tienen correo dejan de recibir `token` hasta que la web nueva maneje el desafío: el PR del backend y el de la web se mergean seguidos y la ventana se declara en DEV.
- Las rutas del desafío no llevan `authMiddleware` (se autentican con el desafío) y quedan comentadas como excepción a la regla 4 de `AGENTS.md`, con limitador.
- Las rutas `/api/auth/mfa*` se añaden a `RUTAS_TRANSVERSALES` (las alcanza todo enlace: es la cuenta propia).
- Superficie para `william` (auth, rutas nuevas, PII: correo) y para `albert` (migración nueva).

## Decisiones humanas (David, 2026-12-10)

- D2: llave dedicada `MFA_ENC_KEY` (no `RNDC_ENC_KEY`). Provisionarla en `flit-gitops` (dev, qa) y en el `.env` de PDN antes de las evidencias en DEV.
- D7: «activar por admin» = exigir la vinculación en el siguiente login (`exigido`); el usuario con `exigido` puede rotar pero no desactivar.
- D8: la unicidad del correo se extiende a la edición y al completado en el login.
- Desactivar MFA por admin **no** cierra sesiones; restablecer sí.
- Edición de usuario: el correo es obligatorio también al editar (no se guarda ningún cambio sin correo válido).
- Autogestión en `/perfil` con las funciones de perfil existentes (`perfil.datos.ver` / `perfil.contrasena.cambiar`); **sin** función nueva.
- Entrega en 2 PRs (F0+F1 backend, luego F2 web) mergeados seguidos.
- Maqueta UX (`docs/ux/14706-mfa-authenticator/`) aprobada.

## Pendiente de decisión humana (histórico, resuelto arriba)

1. Aprobar este ADR.
2. Provisionar `MFA_ENC_KEY` en `flit-gitops` (dev, qa) y en el `.env` de PDN; o elegir la reserva de D2 (`RNDC_ENC_KEY`).
3. Confirmar que «activar por admin» = exigir la vinculación en el siguiente login (D7). Si no, se retiran `exigido`, la ruta de exigencia y el paso `mfa_vincular` del login.
4. Confirmar que la unicidad del correo se extiende a la edición y al completado en el login (D8).

## Addendum 2026-12-11 — Permiso propio para la autogestión del MFA (revoca D7 en lo que toca a la autogestión)

Decisión de David (2026-12-11). Se revoca «autogestión en `/perfil` con las funciones de perfil existentes (`perfil.datos.ver` / `perfil.contrasena.cambiar`); **sin** función nueva» (decisiones humanas, bajo D7): hace falta poder quitarle a un rol o a un usuario la capacidad de gestionar su propio MFA sin quitarle la de cambiar su contraseña.

- **Operación nueva** `perfil.mfa.gestionar`, exigida por las cuatro mutaciones de autogestión: `POST /api/auth/mfa/vincular`, `POST /api/auth/mfa/vincular/confirmar`, `POST /api/auth/mfa/rotar` y `POST /api/auth/mfa/desactivar`. `GET /api/auth/mfa` (el estado) sigue con `perfil.datos.ver`. Las cinco siguen en `RUTAS_TRANSVERSALES` (cuenta propia, sin `:id`).
- **Acción nueva** «Gestionar mi MFA» (`accion.perfil.gestionar_mfa`) bajo el ítem Perfil (`pagina.perfil`). **No** es de reparto universal: el cuadro de permisos puede quitarla a un rol, y una excepción por usuario puede revocarla.
- **Default = comportamiento de hoy:** la migración `0350_permisos_perfil_mfa_gestionar.sql` la reparte a todo rol que tiene `pagina.perfil` y calca las excepciones por usuario (un `conceder` de Perfil concede la acción; un `revocar` de Perfil o de «Cambiar mi contraseña» la revoca, porque ese usuario tampoco podía gestionar su MFA antes).
- **Sin la acción**, Perfil muestra el estado del MFA en solo lectura (la UI no ofrece vincular, rotar ni desactivar) y el API responde 403 a las mutaciones.
- **El desafío de login no depende de este permiso:** `POST /api/auth/login` y los pasos `/api/auth/desafio/*` (verificar TOTP o respaldo, y vincular cuando el administrador lo exigió) funcionan con o sin `perfil.mfa.gestionar`. Un usuario sin la acción y con `exigido` sigue obligado a vincular en el login.
- **Administración sin cambios:** `restablecer` (`usuarios.sesiones.invalidar`), `exigencia` y `desactivar` de otro usuario (`usuarios.usuario.editar`) conservan sus guardas.

## Addendum 2026-12-11 (b) — Reseteo exige revincular; la desactivación propia la decide el permiso

Decisión de David (2026-12-11), tomada en la sesión de evidencias en DEV de la Épica #14706: el modal de administración «Resetear MFA» promete «En su próximo ingreso tendrá que vincular su app de nuevo», pero `restablecer` conservaba `exigido`; con un MFA autogestionado (`exigido=false`) el usuario quedaba inactivo y entraba solo con contraseña. Revoca, en lo que toca, la D7 («el usuario con `exigido` puede rotar pero no desactivar») y la descripción de `restablecer` («conserva `exigido`»).

1. **El reseteo del administrador exige SIEMPRE revincular.** `POST /api/users/:id/mfa/restablecer` (`usuarios.sesiones.invalidar`) borra secreto vigente y pendiente, `ultimo_paso` y todos los códigos de respaldo, cierra las sesiones (como antes) y además deja `exigido=true` (upsert en la misma transacción: también si el usuario no tenía fila de MFA). El siguiente login responde el desafío con `mfa_vincular`.
2. **La desactivación propia la decide el permiso `perfil.mfa.gestionar`, no `exigido`.** `POST /api/auth/mfa/desactivar` sigue exigiendo la función, la contraseña y un código del factor vigente; con ellos el usuario desactiva aunque el administrador lo haya exigido, y al desactivar se retira la exigencia (`exigido=false`), igual que `desactivarPorAdmin`, para que el siguiente login no vuelva a pedir vincular. Sin el permiso → 403 (sin cambios). Desaparece el 409 «el administrador exige el doble factor» (`MfaExigidoError`); el 409 por no tener un factor activo se mantiene. Quien deba quedar obligado al MFA sin poder quitárselo es un usuario o rol sin `perfil.mfa.gestionar`.

Sin migración: no hay cambio de esquema. Los usuarios restablecidos antes de este cambio quedan como estén (si su `exigido` era `false`, siguen sin MFA hasta que el administrador lo exija o lo restablezca de nuevo).
