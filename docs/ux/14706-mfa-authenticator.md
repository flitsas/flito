# Épica #14706 — MFA (Google / Microsoft Authenticator) y correo obligatorio

Modo **full** · autora `adiris` · 2026-12-10 · estado: **borrador para «ok» de David**
Maqueta descartable: [`docs/ux/14706-mfa-authenticator/maqueta.html`](14706-mfa-authenticator/maqueta.html)
(`?tema=oscuro` para el tema oscuro). Oficio: [`_principios-flito.md`](_principios-flito.md).

Las pantallas análogas, que esta spec sigue, son:

| Superficie nueva | Análoga que manda | Voz |
|---|---|---|
| Pasos del ingreso (código, respaldo, vincular al entrar, correo) | `pages/Login.tsx` (tarjeta `ingreso__tarjeta`) | **tú** (como el login) |
| Tarjeta «MFA» y sus modales | `pages/Perfil.tsx` (`FlitCard` + `FlitModal`) | **usted** (como Perfil) |
| Estado y acciones de administrador | `pages/users/UsersTable.tsx` + `UsersGestion.tsx` | **usted** (como Usuarios) |
| Correo obligatorio | `CreateUserForm.tsx` / `EditUserForm.tsx` | **usted** |

No se mezclan las dos voces en una misma pantalla. En la interfaz el nombre es **«MFA»** (decisión
de David, 2026-12-11; revoca el «Verificación en dos pasos» original): rótulos cortos «MFA», títulos
«MFA» / «MFA de {nombre}», toasts «MFA activado / reseteado / desactivado». «TOTP» y «2FA» no
aparecen en el copy. Los chips (Activa / Por vincular / Inactiva) no cambian.

> **Addendum 2026-12-11 (David).** (1) ~~En la fila de Usuarios, «Editar», «Contraseña» y «MFA» son
> botones `secondary` `size="sm"` homogéneos; sin menú ⋮.~~ **Corregido el mismo 2026-12-11 (David,
> rediseño de las acciones de la fila, `docs/ux/usuarios-acciones-fila.md`):** la fila muestra solo
> «Editar» + un menú ⋮ (`MenuFila`). El modal A1 «MFA de {nombre}» se abre con **«Gestionar MFA»**
> dentro de ese ⋮, después de «Cambiar contraseña». No hay botón «MFA» visible en la fila. Esto
> sustituye al botón «MFA» que describen el flujo admin (§ «`/usuarios` → … botón «MFA» en la
> fila»), U-tabla, la fila de accesibilidad «Botón «MFA» de la fila» (ahora es el ítem de menú, cuyo
> nombre accesible es su texto, y el ⋮ es «Acciones de {nombre}») y la decisión D3. El modal A1 no
> cambia.
> (2) Copy «MFA» en todo el contexto MFA (ver arriba). (3) Autogestión con permiso propio «Gestionar mi
> MFA» (`perfil.mfa.gestionar`): sin él, la tarjeta de Perfil es de **solo lectura** (chip + «Su
> administrador gestiona el MFA de su cuenta.», sin Activar / Vincular / Volver a vincular /
> Desactivar). Las secciones de abajo se leen con este addendum.

---

## 0. El problema, antes de la pantalla

- **Operador (todos los roles).** Viene a entrar a FLITO y trabajar. El MFA
  le añade **un solo paso**: escribir 6 dígitos. Cualquier fricción extra (pantallas de
  explicación, auto-envíos sorpresa, «recordar equipo») sobra. Si pierde el celular, entra con un
  código de respaldo o le pide al admin un reseteo.
- **Operador que la activa.** Viene a proteger su cuenta. Tiene que escanear un QR, confirmar que
  funciona y guardar los respaldos. El riesgo real es **quedarse por fuera**, así que el flujo no
  deja cerrar los respaldos sin que confirme que los guardó.
- **Administrador.** Viene a ver quién la tiene activa y a desbloquear a alguien que perdió el
  celular (resetear). Nunca ve el QR ni la clave de otro usuario.
- **Usuario sin correo.** Tiene que registrarlo una vez, en el ingreso, sin poder saltárselo.

Reglas de negocio que limitan la interacción (las fija la Épica y no se reabren): es opt-in por
usuario; solo usa app autenticadora (ni SMS ni correo); hay 10 respaldos que se muestran una sola
vez; los fallos de código cuentan para el bloqueo del login que ya existe; el reseteo de un admin
cierra las sesiones del usuario; y un usuario de baja o inactivo se comporta igual que hoy.

---

## 1. Flujos

Estados de la verificación por usuario (los nombra el diseño técnico; aquí, cómo se ven):

| Estado | Chip (`StatusChip`) | Significado |
|---|---|---|
| `inactiva` | `neutral` «Inactiva» | Entra solo con usuario y contraseña |
| `pendiente` | `warning` «Por vincular» | El admin la activó; el usuario vinculará en su próximo ingreso |
| `activa` | `success` «Activa» | Pide código en cada ingreso |

### F1 — Ingreso sin MFA (sin cambios)

`Usuario + contraseña` → (si falta el correo, **F4**) → app.

### F2 — Ingreso con verificación activa

```
L1 Usuario + contraseña ──ok──▶ L2 Código de la app ──ok──▶ (¿sin correo? → L5) ──▶ app
        │                         │  └─ «Usar un código de respaldo» ─▶ L3 Código de respaldo ─ok─▶ …
        │                         ├─ código inválido/vencido → error en línea, campo vacío, foco al campo
        │                         ├─ N fallos → bloqueo existente → L4 Bloqueado
        │                         ├─ ticket del paso vencido → L1 con aviso
        │                         └─ «Volver al inicio de sesión» → L1 (descarta el paso)
        └─ error de credenciales: como hoy (mensaje genérico, sin decir qué falló)
```

### F3 — Ingreso con «Por vincular» (el admin la activó)

`L1` → **V1 Vincula tu app** (QR + clave + primer código) → **V2 Guarda tus códigos de respaldo**
(checkbox «Los guardé» → «Continuar») → (¿sin correo? → `L5`) → app. No hay «Omitir»: la única
salida es «Cerrar sesión», que lleva a `L1`. Si cierra sin terminar, en el próximo ingreso vuelve
a `V1`, con un QR **nuevo**.

### F4 — Ingreso sin correo

`L1` (→ `L2`/`V1–V2` si aplica) → **L5 Registra tu correo** → «Guardar y continuar» → app. La
única otra salida es «Cerrar sesión». El orden es fijo: primero la identidad (contraseña y
segundo factor) y después el dato que falta, para no pedir datos a quien no se autenticó del todo.

### F5 — Activar desde Mi perfil (self-service)

`/perfil` → tarjeta «MFA» (Inactiva) → **Activar** → modal **P1** (paso 1
de 2: QR + clave + código) → **P2** (paso 2 de 2: respaldos + «Los guardé» → «Terminar») → la
tarjeta queda en «Activa» y sale el toast «El MFA quedó activo.».

### F6 — Volver a vincular (rotar: cambio de celular o de app)

Tarjeta (Activa) → **Volver a vincular** → modal **P0** «Confirme que es usted» (código actual de
la app **o** un respaldo) → `P1` → `P2` → toast «Su app quedó vinculada de nuevo. Los códigos de
respaldo anteriores ya no sirven.».
La vinculación y los respaldos anteriores **siguen sirviendo hasta que el usuario confirma el
código nuevo en P1**. Si abandona en P0 o en P1, no pierde nada. *(Confirmar con el diseño técnico.)*

### F7 — Desactivar (self-service)

Tarjeta (Activa) → **Desactivar** → modal **P3** (consecuencias + código actual o respaldo) →
«Desactivar» → tarjeta en «Inactiva» + toast «El MFA quedó desactivado.».

### F8 — Administrador en Usuarios

`/usuarios` → columna **«MFA»** (chip) → botón **«MFA»** en la fila → modal **A1**
con el estado y las acciones que ese estado permite:

| Estado | Acciones en A1 | Confirmación (en el mismo modal, A2) |
|---|---|---|
| Inactiva | **Activar** | Sin paso extra: el texto de A1 ya dice la consecuencia |
| Por vincular | **Cancelar activación** | Sin paso extra |
| Activa | **Resetear** · **Desactivar** | A2 con las consecuencias y un botón de peligro |

El resultado es un toast y el chip de la fila actualizado. La fila propia (`isMe`) muestra el
botón, pero las acciones quedan deshabilitadas con el motivo visible «Gestione su propio
MFA desde Mi perfil.» (así un admin no se resetea por accidente ni se salta el código
actual del self-service). Las filas dadas de baja, como hoy, solo muestran «Reactivar».

### F9 — Correo obligatorio en crear y editar usuario

En Crear, «Email (opcional)» pasa a «Email» obligatorio, con error en línea. En Editar, si el
usuario no tiene correo, el campo aparece vacío con la ayuda «Este usuario no tiene correo. Es
obligatorio para guardar.», y no se puede guardar sin él (ver la pregunta **Q4**).

---

## 2. Pantallas (wireframes)

Convenciones: `[ Botón ]` es primaria (`GradientButton` / `.btn` del ingreso); `( Botón )` es
secundaria; `‹enlace›` es un botón con estilo de enlace (`.btn.ghost` / `variant="ghost"`); `{…}`
es dato real.

### L2 — Ingreso · código de la app

Vive en la misma tarjeta `ingreso__tarjeta` del login, **reemplazando** el formulario. El panel de
marca de la izquierda no cambia.

```
┌──────────────────────────────────────┐
│ [logo]                               │
│ MFA        (h2)                      │
│ Abre Google Authenticator o          │
│ Microsoft Authenticator y escribe el │
│ código de 6 dígitos de FLITO.        │
│                                      │
│ Código de 6 dígitos          (label) │
│ ┌──────────────────────────────────┐ │
│ │ 123456                           │ │  inputmode=numeric, one-time-code
│ └──────────────────────────────────┘ │
│ ⚠ El código no es válido o ya venció.│  ← solo en error (role=alert)
│   Escribe el código que muestra la   │
│   app ahora.                         │
│                                      │
│ [           Verificar              ] │
│ ‹Usar un código de respaldo›         │
│ ‹Volver al inicio de sesión›         │
│ Conexión cifrada · … · 2026          │
└──────────────────────────────────────┘
```

| Estado | Qué se ve |
|---|---|
| Inicial | Campo vacío **con el foco**; «Verificar» deshabilitado hasta tener 6 dígitos |
| Enviando | El botón dice «Verificando…» con `aria-busy` (igual que «Ingresar»); el campo queda `readOnly` |
| Código inválido o vencido | Error en línea bajo el campo (`.ingreso__error`, `role="alert"`), el campo se **vacía** y vuelve el foco. No se dice cuántos intentos quedan |
| Bloqueo | Pasa a **L4** |
| Paso vencido (ticket expirado) | Vuelve a `L1` con el aviso `kit-alerta` `info`: «Pasó demasiado tiempo. Vuelve a ingresar tu usuario y contraseña.» |
| Red o 5xx | Error en línea: «No pudimos verificar el código. Revisa tu conexión e intenta de nuevo.». **Conserva** el valor |

Reglas del campo: acepta pegado con espacios o guion («123 456» → «123456»), filtra lo que no es
dígito y tiene `maxLength` efectivo de 6. **No se envía solo al completar los 6** (decisión D6):
se envía con Enter o con «Verificar».

### L3 — Ingreso · código de respaldo

Es la misma tarjeta; cambian el texto y el campo.

```
│ Usa un código de respaldo        (h2)│
│ Escribe uno de los 10 códigos que    │
│ guardaste al activar el MFA.         │
│ Cada código sirve una sola vez.      │
│ Código de respaldo           (label) │
│ ┌ ABCD-1234 ───────────────────────┐ │  text, autocomplete=off, autocapitalize=characters
│ [           Verificar              ] │
│ ‹Usar el código de la app›           │
│ ‹Volver al inicio de sesión›         │
│ ¿Sin celular ni códigos? Pide a tu   │
│ administrador que restablezca tu     │
│ MFA.                                 │
```

- Error: «El código de respaldo no es válido o ya se usó.». Se trata igual que en L2 y suma al bloqueo.
- Éxito: entra y sale un toast cerrable «Entraste con un código de respaldo. Te quedan {n}.». Con
  `n ≤ 3`, la tarjeta de Perfil muestra el aviso persistente (ver P-card).
- El formato del código (`XXXX-XXXX`) es un supuesto; lo fija el diseño técnico. El campo acepta
  el código con guion o sin él, y en mayúsculas o minúsculas.

### L4 — Ingreso · bloqueado

```
│ MFA        (h2)                      │
│ ┌ kit-alerta danger (role=alert) ──┐ │
│ │ {mensaje de bloqueo existente}   │ │  ← el mismo copy que hoy da el login
│ └──────────────────────────────────┘ │
│ (      Volver al inicio de sesión  ) │
```

El formulario no se pinta (no hay nada que intentar). El foco va al aviso.

### L5 — Ingreso · registra tu correo

```
│ Registra tu correo               (h2)│
│ Tu cuenta aún no tiene un correo     │
│ registrado. Escríbelo para continuar.│
│ Correo electrónico           (label) │
│ ┌ nombre@empresa.com ──────────────┐ │  type=email, autocomplete=email
│ ⚠ Escribe un correo válido, por      │
│   ejemplo nombre@empresa.com.        │
│ [        Guardar y continuar       ] │
│ ‹Cerrar sesión›                      │
```

| Caso | Copy |
|---|---|
| Vacío al enviar | «Escribe tu correo para continuar.» |
| Formato | «Escribe un correo válido, por ejemplo nombre@empresa.com.» |
| Ya usado por otra cuenta (si es único: **Q3**) | «Ese correo ya está registrado en otra cuenta. Usa otro o pide ayuda a tu administrador.» |
| Red o 5xx | «No pudimos guardar tu correo. Intenta de nuevo en un momento.» (conserva el valor) |
| Guardando | «Guardando…» con `aria-busy` |

No hay campo de confirmación del correo: lo puede corregir después un admin. El texto del «para
qué» queda pendiente de **Q3** (no se promete un uso que el producto no tiene).

### V1 / P1 — Vincular la app (paso 1 de 2)

Es un **mismo componente** (`VincularAutenticador`) con dos envolturas: en el ingreso (F3) va
dentro de la tarjeta y en voz **tú**; en Perfil (F5/F6) va dentro de un `FlitModal` y en voz
**usted**. Abajo, el copy del ingreso; el de Perfil cambia solo la persona.

```
│ Paso 1 de 2                (caption) │
│ Vincula tu app de autenticación  (h2)│
│ 1. Abre Google Authenticator o       │
│    Microsoft Authenticator.          │
│ 2. Agrega una cuenta y escanea este  │
│    código QR.                        │
│        ┌──────────────┐              │
│        │   ▓▓ QR ▓▓   │  176×176     │  <img alt=…>
│        └──────────────┘              │
│ ¿No puedes escanearlo? Escribe esta  │
│ clave de configuración en la app:    │
│ ┌──────────────────────────┐(Copiar  │
│ │ JBSW Y3DP EHPK 3PXP      │  clave) │  mono, agrupada de 4 en 4
│ └──────────────────────────┘         │
│ 3. Escribe el código de 6 dígitos    │
│    que muestra la app.               │
│ Código de 6 dígitos          (label) │
│ ┌──────────────────────────────────┐ │
│ [           Confirmar              ] │
│ ‹Cerrar sesión›  (ingreso) │ (Cancelar) (Perfil)
```

| Estado | Qué se ve |
|---|---|
| Cargando QR | Esqueleto cuadrado 176×176 (`kit-esqueleto`) + `role="status"` «Generando el código…»; la clave y el campo aún no aparecen |
| Error al generar | «No pudimos generar el código QR.» + `( Reintentar )`; el resto no se pinta |
| Código no coincide | «El código no coincide. Revisa que escaneaste el código de esta pantalla y escribe el código que muestra la app ahora.». Vacía el campo y le devuelve el foco |
| Copiar clave | El botón pasa 2 s a «Copiada»; región `aria-live="polite"` dice «Clave copiada». Si el portapapeles falla: «No se pudo copiar. Selecciona la clave y cópiala a mano.» |
| Confirmando | «Confirmando…» con `aria-busy` |

En la app, la cuenta aparece como **FLITO** (emisor) + `{usuario}`. Lo fija el diseño técnico.

### V2 / P2 — Códigos de respaldo (paso 2 de 2)

```
│ Paso 2 de 2                (caption) │
│ Guarda tus códigos de respaldo   (h2)│
│ ┌ kit-alerta warn ─────────────────┐ │
│ │ Solo los verás esta vez. Sirven  │ │
│ │ para entrar si pierdes el celular│ │
│ │ Cada uno se usa una sola vez.    │ │
│ └──────────────────────────────────┘ │
│ ┌ ol (2 columnas, mono) ───────────┐ │
│ │ 1 ABCD-1234     6 QRST-5678      │ │
│ │ …               …                │ │
│ └──────────────────────────────────┘ │
│ (Copiar códigos) (Descargar .txt)    │
│ ☐ Guardé mis códigos de respaldo en  │
│   un lugar seguro.                   │
│ [   Continuar   ]  (ingreso)         │  deshabilitado hasta marcar
│ [   Terminar    ]  (Perfil)          │
```

- **No se puede cerrar sin marcar** la casilla: en Perfil el modal oculta la ✕ y no cierra con Esc
  ni con clic fuera en este paso. En el ingreso no hay «Cerrar sesión» en V2 (la verificación ya
  quedó activa; salir ahora es perder los códigos). La primaria deshabilitada lleva el motivo
  visible debajo: «Marca la casilla cuando hayas guardado los códigos.».
- Descargar: archivo `flito-codigos-respaldo.txt` (sin usuario ni fecha en el nombre), con una
  cabecera de una línea («Códigos de respaldo de FLITO. Cada uno sirve una sola vez.») y un código
  por línea.
- Copiar: copia los 10 códigos separados por salto de línea; el feedback es igual que en «Copiar clave».

### L-ok — Llegada a la app

Sin pantalla nueva. Tras L2 o L3 se va a `consumeRedirectPath()`, como hoy.

### P-card — Mi perfil · tarjeta «MFA»

Va en `/perfil`, debajo de «Su cuenta», en la misma columna `max-w-2xl` y con el mismo
`TituloTarjeta`. La primaria de la página sigue siendo «Cambiar contraseña» (cabecera): aquí todo
es secundario (`GradientButton variant="secondary"` / `ghost` / `alerta`).

```
Inactiva
┌ FlitCard ─────────────────────────────────────────────┐
│ MFA                 [Inactiva]                         │
│ Además de su contraseña, FLITO le pedirá un código de  │
│ Google Authenticator o Microsoft Authenticator al      │
│ iniciar sesión.                                        │
│ ( Activar )                                            │
└────────────────────────────────────────────────────────┘

Activa
┌───────────────────────────────────────────────────────┐
│ MFA                   [Activa]                         │
│ Vinculada el 3 dic 2026 · Le quedan 8 códigos de       │
│ respaldo.                                              │
│ ( Volver a vincular )   ‹Desactivar›                   │
│ Use «Volver a vincular» si cambió de celular o de app. │
└────────────────────────────────────────────────────────┘

Activa con respaldos bajos (n ≤ 3)
│ ┌ kit-alerta warn ─────────────────────────────────┐ │
│ │ Le quedan 2 códigos de respaldo. Vuelva a        │ │
│ │ vincular su app para obtener 10 nuevos.          │ │
│ └──────────────────────────────────────────────────┘ │

Por vincular (el admin la activó y la sesión sigue abierta)
│ MFA            [Por vincular]                        │
│ Su administrador la activó. Vincule su app ahora o   │
│ se le pedirá en su próximo ingreso.                  │
│ ( Vincular ahora )                                   │
```

| Estado de la vista | Qué se ve |
|---|---|
| Cargando | Esqueleto de la tarjeta (título + 2 líneas + un botón), como el `Cargando` de Perfil |
| Error | Dentro de la tarjeta: «No pudimos cargar el estado de su MFA.» + `( Reintentar )`; la tarjeta «Su cuenta» no se ve afectada |
| Lleno | Una de las variantes de arriba |
| Vacío | No aplica: siempre hay un estado (Inactiva es el «vacío» y trae su acción) |

Sin permiso (ver D1): la tarjeta no se pinta.

### P0 — Modal «Confirme que es usted» (antes de volver a vincular)

```
FlitModal «Volver a vincular su app»
│ Escriba el código que muestra su app ahora.         │
│ Código de 6 dígitos                                 │
│ ┌─────────────────────────────────────────────────┐ │
│ ‹Usar un código de respaldo›                        │
│ Su app actual y sus códigos de respaldo siguen      │
│ sirviendo hasta que termine la nueva vinculación.   │
│                          ( Cancelar ) [ Continuar ] │
```

Si confirma, el modal pasa a P1 → P2 sin cerrarse, y el título pasa a «Paso 1 de 2» / «Paso 2 de 2».

### P3 — Modal «Desactivar MFA»

```
│ Al desactivarla:                                    │
│ • FLITO le pedirá solo usuario y contraseña.        │
│ • Sus códigos de respaldo dejarán de servir.        │
│ Para confirmar, escriba el código que muestra su    │
│ app ahora.                                          │
│ Código de 6 dígitos                                 │
│ ┌─────────────────────────────────────────────────┐ │
│ ‹Usar un código de respaldo›                        │
│                       ( Cancelar ) [ Desactivar ]   │  ← variant="alerta"
```

Los errores van en línea, igual que en L2/L3. Si el admin la activó, lo que se ve depende de **Q1**.

### U-tabla — Usuarios · columna y botón

```
Usuario | Nombre | Email | Rol | Ámbito | Estado | MFA            | Acciones
jperez  | Juan P.| j@…   | …   | …      | Activo | [Activa]       | Editar Contraseña MFA Desactivar Dar de baja
mruiz   | …      | —     | …   | …      | Activo | [Inactiva]     | …
lgomez  | …      | …     | …   | …      | Activo | [Por vincular] | …
```

- Columna **«MFA»**: solo el chip. Va a la derecha de «Estado» porque se lee en pareja con
  él (cuenta / acceso). Por debajo de 900 px `DataTable` pasa a tarjetas y el chip queda como un
  par rótulo-valor más.
- Botón **«MFA»** (`GradientButton size="sm" variant="secondary"`, addendum 2026-12-11), junto a «Contraseña», porque
  es de la misma familia (credenciales) y abre modal. No se añaden dos botones nuevos por fila.
- Fila dada de baja: el chip se ve; el botón no (como hoy, solo «Reactivar»).

### A1 — Modal admin «MFA de {nombre}»

```
Activa
│ [Activa]  Vinculada el 3 dic 2026.                  │
│ Si {nombre} perdió el celular o cambió de app,      │
│ resetee su MFA.                                     │
│                  ( Desactivar )  [ Resetear… ]      │   Resetear = variant="alerta"
│                                     ( Cerrar )      │

Inactiva
│ [Inactiva]                                          │
│ Al activarla, {nombre} tendrá que vincular su app   │
│ de autenticación la próxima vez que inicie sesión.  │
│ Usted no verá su código QR.                         │
│                          ( Cerrar ) [ Activar ]     │

Por vincular
│ [Por vincular]                                      │
│ {nombre} vinculará su app en su próximo ingreso.    │
│                ( Cerrar ) ( Cancelar activación )   │
```

### A2 — Confirmación dentro de A1 (reemplaza el contenido; no abre un segundo modal)

```
Resetear
│ ¿Resetear el MFA de {nombre}?                       │
│ • Se borra la vinculación con su app.               │
│ • Sus 10 códigos de respaldo dejan de servir.       │
│ • Se cierran todas sus sesiones abiertas.           │
│ • En su próximo ingreso tendrá que vincular su app  │
│   de nuevo.                                         │
│                ( Volver ) [ Resetear MFA ]          │  ← alerta; foco inicial en «Volver»

Desactivar
│ ¿Desactivar el MFA de {nombre}?                     │
│ • Entrará solo con usuario y contraseña.            │
│ • Su vinculación y sus códigos de respaldo dejan de │
│   servir.                                           │
│               ( Volver ) [ Desactivar MFA ]         │
```

| Resultado | Patrón |
|---|---|
| Éxito | El modal se cierra y sale un toast: «MFA reseteado.» / «MFA desactivado.» / «MFA activado. {nombre} vinculará su app en su próximo ingreso.» / «Activación cancelada.». El chip de la fila se actualiza |
| Error | `role="alert"` dentro del modal: «No pudimos aplicar el cambio. Intente de nuevo.»; el modal sigue abierto. Nunca el texto crudo del API |
| 403 | «No tiene permiso para gestionar el MFA de otros usuarios.» |
| Enviando | El botón de la acción queda con `ocupado` y los demás deshabilitados |

### C-form — Crear / Editar usuario · Email

```
Email                                   (sin «(opcional)»)
┌────────────────────────────────────┐
⚠ Escriba un correo válido, por ejemplo nombre@empresa.com.
```

- Vacío: «Escriba el correo del usuario.». Formato: el mismo de arriba. Duplicado (si aplica
  **Q3**): «Ese correo ya está registrado en otro usuario.».
- Se valida al salir del campo y al guardar. Al guardar con error, el foco va al campo. Error en
  línea con `aria-invalid` y `aria-describedby`, en `--kit-naranja-texto` (precedente de Perfil).
- Editar, usuario sin correo: el campo vacío con la ayuda «Este usuario no tiene correo. Es
  obligatorio para guardar.» (`aria-describedby`).

---

## 3. Componentes

### Reutilizados (nombres reales)

| Pieza | Dónde |
|---|---|
| `FlitModal` | P0–P3 (Perfil), A1/A2 (Usuarios) |
| `GradientButton` (`variant` `secondary` / `ghost` / `alerta`, `size="sm"`, `ocupado`) | Todas las acciones fuera del ingreso |
| `.btn` + `data-variante="primario"` + `.ingreso__boton`, `.btn.ghost` | Acciones dentro de la tarjeta del ingreso (como «Ingresar») |
| `.campo`, `.control`, `.ingreso__error`, `.kit-alerta[data-tono]` | Pasos del ingreso |
| `StatusChip` (`neutral` / `warning` / `success`) | Estado de la verificación (Perfil, tabla, A1) |
| `FlitCard`, `FlitField`, `flitInp` (`flitPageKit`) | Tarjeta de Perfil y campos en modales |
| `DataTable` | Columna «MFA» |
| `toastOk` (`ToastFlito`) / `react-hot-toast` como hoy en Usuarios | Resultados puntuales |
| `kit-esqueleto` | QR cargando, tarjeta cargando |
| `Icono` (`candado`, `reintento`, `nube-alerta`) | Iconografía existente; ningún icono nuevo es obligatorio |
| `Field`/`Footer` de `UserFormShared` | Correo en los formularios de usuario |

### Nuevos (mínimos, de dominio: **no** van a `components/flit/`)

Ubicación propuesta: `apps/web/src/components/dos-pasos/` (los consumen Login y Perfil).

| Componente | Responsabilidad | Estados |
|---|---|---|
| `CampoCodigo` | **Un solo** `<input>` con `<label>`. Modo `app`: `inputmode="numeric"`, `autocomplete="one-time-code"`, `pattern="[0-9]*"`, normaliza el pegado y deja 6 dígitos. Modo `respaldo`: texto, `autocomplete="off"`, `autocapitalize="characters"`, `spellcheck=false`. Error en línea con `role="alert"`, `aria-invalid` y `aria-describedby`. Fuente tabular, `letter-spacing` amplio, una sola altura de control | default · foco · error · `readOnly` enviando · deshabilitado |
| `ClaveCopiable` | Clave en `<code>` agrupada de 4 en 4 (`break-all`), botón «Copiar clave» y región `aria-live` | default · copiada · fallo de copia |
| `CodigosRespaldo` | `<ol>` de 10 códigos en 2 columnas, «Copiar códigos», «Descargar .txt», casilla «Los guardé» que controla la primaria del contenedor | sin marcar · marcada · copiado |
| `VincularAutenticador` | Orquesta paso 1 (QR + clave + `CampoCodigo`) y paso 2 (`CodigosRespaldo`). Prop `voz: 'tu' \| 'usted'`, slot para la acción de salida | cargando · error de generación · listo · confirmando · código no coincide · respaldos |
| `TarjetaDosPasos` | La tarjeta de Perfil (vive en `pages/perfil/` o junto a `Perfil.tsx`; ojo: `Perfil.tsx` tiene 325 líneas) | cargando · error · inactiva · activa · activa con respaldos bajos · por vincular |
| `ModalDosPasosAdmin` | A1/A2 (vive en `pages/users/`) | según el estado + confirmación + error + enviando |

No se usan **6 cajas** de un dígito: no tienen label propio, rompen el pegado y el autocompletado
del sistema, y el lector de pantalla anuncia 6 campos.

### Notas para `jiwoon` y el diseño técnico

- **Presupuesto de bundle de `/login`** (`npm run check:bundle`): L2/L3/L5 son pequeños y pueden ir
  en el chunk del login. `VincularAutenticador` (V1/V2) va en **`lazy()`**, porque solo lo
  necesita quien tiene «Por vincular».
- **El QR lo genera el servidor** (SVG o data URI en la respuesta del inicio de vinculación): así
  no entra una librería de QR en `apps/web` (dependencia nueva = superficie de `william`) ni en el
  chunk de entrada. El `img` lo pinta tal cual.
- La clave y los códigos de respaldo **nunca** van a `localStorage`, a la URL ni a la consola, y
  se descartan del estado al cerrar el paso.
- Paso del ingreso «a medio autenticar»: el estado de L2/L3/V/L5 vive en memoria del componente
  `Login` (o en `useAuth`), **no** en la URL. Recargar la página vuelve a `L1`.
- Datos por `src/lib/api.ts`, sin `fetch` suelto.

---

## 4. Accesibilidad

| Pieza | Regla |
|---|---|
| Cambio de paso en el ingreso (L1→L2, L2↔L3, →V1, →V2, →L5) | El foco va al **campo** del paso cuando lo hay (L2, L3, L5, y V1 cuando el QR terminó de cargar). Su `<label>` y el `aria-describedby` hacia las instrucciones anuncian el contexto. En V2 y L4 el foco va al `<h2>` (`tabIndex={-1}`) |
| Pasos en modal (P0→P1→P2, A1→A2) | El foco va al `<h2>` del paso. En A2 el foco inicial va a «Volver», no a la acción destructiva. Al cerrar, el foco vuelve al disparador (ya lo hace `FlitModal`) |
| Errores de campo | `<p role="alert" id=…>` bajo el campo + `aria-invalid` + `aria-describedby` |
| Avisos de bloqueo y de ticket vencido | `kit-alerta` con `role="alert"` (bloqueo) o `role="status"` (ticket vencido, como el aviso de fin de sesión actual) |
| QR | `<img alt="Código QR para vincular FLITO en su app de autenticación. Si no puede escanearlo, use la clave de configuración que aparece debajo.">`. La clave **es** la alternativa textual y siempre está visible (no detrás de un «mostrar») |
| Copiar | Región `aria-live="polite"` única por componente: «Clave copiada», «Códigos copiados» |
| Lista de respaldos | `<ol aria-label="Códigos de respaldo">` con cada código en `<code>`. Fuente monoespaciada, sin ambigüedad visual entre 0 y O ni entre 1 e I (que el diseño técnico excluya esos caracteres del alfabeto) |
| Casilla «Los guardé» | `<input type="checkbox">` con `<label>`. La primaria deshabilitada lleva el motivo visible asociado por `aria-describedby` |
| Primaria deshabilitada en L2 | `disabled` nativo hasta tener 6 dígitos. Es el mismo patrón que «Ingresar», que se deshabilita sin usuario o contraseña |
| Chips | Texto siempre («Activa», «Inactiva», «Por vincular»), nunca solo color |
| Botón «MFA» de la fila | `aria-label="MFA de {nombre}"` |
| Contraste | Solo tokens: `--color-text-*`, `--kit-naranja-texto` / `.ingreso__error` para errores, tonos de `StatusChip` y `kit-alerta`. Sin HEX nuevos y sin token nuevo. Verificar ambos temas |
| Táctil | Controles de ≥ 44 px de alto por debajo de `lg` (los botones del ingreso ya lo cumplen) |

---

## 5. Responsive (< `lg`)

- **Ingreso:** el login ya compacta el panel de marca. En V1 el QR queda centrado (176 px), la
  clave hace `break-all` y «Copiar clave» pasa **debajo** de la clave por debajo de `sm`. Los
  botones ocupan el ancho completo.
- **Respaldos:** 2 columnas también a 360 px (un código de 9 caracteres en mono cabe de sobra).
  «Copiar» y «Descargar» envuelven (`flex-wrap`) y van a ancho completo por debajo de `sm`.
- **Perfil:** la tarjeta ya está en la columna `max-w-2xl`. Los botones envuelven, y el chip pasa
  bajo el título si no cabe al lado.
- **Modales:** `FlitModal` a pantalla completa en móvil. El pie usa `flex-col-reverse` con la
  primaria arriba y a ancho completo.
- **Usuarios:** `DataTable` pasa a tarjetas en ≤ 900 px. «MFA» es un par rótulo-valor más y
  el botón entra en la fila de acciones, que ya envuelve.

---

## 6. Decisiones que requieren «ok» de David

> **Resuelto (David, 2026-12-10):** maqueta aprobada (D2–D7 tal cual). **D1:** tarjeta en `/perfil` **sin** función nueva: se reusan `perfil.datos.ver` / `perfil.contrasena.cambiar` (ADR-0059). **Q1:** con exigencia del admin el usuario puede volver a vincular pero no desactivar. **Q2:** desactivar por admin **no** cierra sesiones (resetear sí). **Q3:** correo único (sin distinguir mayúsculas) en alta, edición y completado en el login. **Q4:** editar un usuario sin correo no se guarda hasta ponerle uno. **Q5:** lo fija ADR-0059.


| # | Decisión | Recomendación | Alternativa (pros / contras) |
|---|---|---|---|
| **D1** | Dónde vive el self-service | **Tarjeta en `/perfil`** (página existente, entrada «Perfil» del menú de usuario), con función nueva propuesta `perfil.dos_pasos.gestionar` sembrada a **todos** los roles | Ruta nueva `/seguridad`. Pro: crece sola. Contra: otra `PageSlug`, otra guarda y otra entrada de menú para una sola tarjeta. **Ojo:** Perfil exige `perfil.datos.ver`; si algún rol no la tiene, no podrá activarla. Que el diseño técnico confirme que todos los roles la tienen o que la siembre |
| **D2** | Cómo se ve el estado en Usuarios | **Columna nueva «MFA»** (chip) | Segundo chip dentro de «Estado». Pro: la tabla sigue en 7 columnas. Contra: mezcla el estado de la cuenta con el del acceso, y se lee peor de un vistazo |
| **D3** | Acciones del admin | **Un botón «MFA»** por fila que abre el modal A1 con las acciones según el estado | Menú ⋮ (`MenuFila`) con «Desactivar» y «Resetear». Pro: menos ancho. Contra: mezcla botones y ⋮ en la misma celda, y esconde el estado |
| **D4** | Vincular | **2 pasos** (QR + clave + código juntos; luego respaldos) | 3 pasos (QR / código / respaldos). Pro: menos texto por paso. Contra: un paso más y separa el escaneo del código que lo comprueba |
| **D5** | Respaldos | No se puede cerrar el paso 2 sin marcar «Los guardé» (sin ✕ ni Esc en ese paso) | Permitir cerrar con una advertencia. Contra: un usuario que cierra sin guardar queda a un celular de quedarse por fuera |
| **D6** | Envío del código | Con Enter o con «Verificar», **sin auto-envío** a los 6 dígitos | Auto-envío. Pro: un toque menos. Contra: sorprende al lector de pantalla y al que corrige un dígito, y un pegado erróneo suma un fallo al bloqueo |
| **D7** | Fila propia del admin en Usuarios | Botón visible, acciones deshabilitadas con el motivo «Gestione su propio MFA desde Mi perfil.» | Permitirlas. Contra: el admin podría resetearse sin el código actual |

### Preguntas abiertas (cambian el comportamiento: P9)

- **Q1 — ¿Puede el usuario desactivar la verificación si la activó un admin?** La Épica dice
  opt-in, pero si el usuario la puede apagar enseguida, la activación del admin no sirve de mucho.
  Propuesta: **sí puede volver a vincular, pero no desactivar** («Su administrador la activó;
  pídale que la desactive.»). Eso exige que el servidor guarde *quién* la activó.
- **Q2 — ¿Desactivar desde el admin cierra las sesiones del usuario** (como el reseteo)?
  Propuesta: no, porque desactivar relaja la seguridad y no la endurece.
- **Q3 — Correo:** ¿es único entre usuarios? ¿Para qué se usa hoy o se usará (recuperar la
  contraseña, avisos)? El copy de L5 no promete un uso hasta saberlo.
- **Q4 — Editar un usuario sin correo:** ¿se bloquea guardar *cualquier* cambio (p. ej. su rol)
  hasta completar el correo? Propuesta: **sí** (es lo que significa «obligatorio»). La
  alternativa es exigirlo solo en el alta y en el ingreso.
- **Q5 — Formato de los respaldos** (`XXXX-XXXX` sin 0/O/1/I) y **ventana del ticket** del paso de
  código (propuesta: 5 min). Los fija el diseño técnico; esta spec se adapta.

### Fuera de alcance (declarado)

«Recordar este equipo», llaves de seguridad o passkeys, SMS o correo como segundo factor, la
política global obligatoria, un filtro por estado de verificación en Usuarios, la auditoría
visible de eventos de verificación y la recuperación de contraseña por correo.

---

## 7. Brief de la maqueta

`docs/ux/14706-mfa-authenticator/maqueta.html`. Usa las hojas reales del kit y es autocontenida;
el JS solo pinta (no hay red ni lógica). Vistas con `?vista=`: `l2`, `l2-error`, `l3`, `l4`,
`l5`, `v1`, `v2`, `perfil`, `p1` (QR cargando), `p3`, `usuarios`, `a1`, `a2`, `crear`. Sin `?vista=`, se muestran
todas. Tema: `&tema=oscuro`. Capturar en 1280 px y 375 px, en los dos temas.
