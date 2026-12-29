# Guía — App Entra ID para Comprobantes desde Outlook (Épica #15147)

Para quien **registra y mantiene** la aplicación en Microsoft Entra (Azure AD). No es la guía del operador en FLITO: esa va en la ficha de ayuda (borrador en [`docs/ux/borrador-ayuda-flito-comprobantes-outlook.md`](../ux/borrador-ayuda-flito-comprobantes-outlook.md)).

**ADR:** [ADR-0066](../adr/ADR-0066-flito-ingesta-outlook-comprobantes.md) (Aceptado).  
**Diseño:** [`docs/diseno/epica-15147-ingesta-outlook-comprobantes.md`](../diseno/epica-15147-ingesta-outlook-comprobantes.md).

---

## Qué se registra y para qué

FLITO no usa una cuenta de servicio ni un buzón compartido. Cada usuario autoriza **su** Outlook con OAuth delegado. En Entra hace falta **una app registration** (cliente confidencial Web) con permiso `Mail.Read`. FLITO guarda el refresh token cifrado con `OUTLOOK_ENC_KEY` y consulta el Inbox; **no** mueve ni borra correos.

> **Cambio 2026-12-17 ([ADR-0066 D10](../adr/ADR-0066-flito-ingesta-outlook-comprobantes.md)):** el **Client ID**, el **Tenant ID** y el interruptor de la ingesta ya **no** son variables de entorno: se capturan en FLITO (configuración global, editable por admin). `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID` y `OUTLOOK_INGESTA_CRON` ya no se leen; si el ambiente aún las trae, se ignoran.

| Pieza | Quién la pone | Dónde vive |
|---|---|---|
| `OUTLOOK_CLIENT_SECRET` | Ops / David (viene de Entra) | `flit-gitops` sealed-secrets (DEV/QA); `.env` del VPS en PDN; `apps/api/.env` local |
| `OUTLOOK_REDIRECT_URI` | Debe coincidir **exacto** con Entra | Misma fuente |
| `OUTLOOK_ENC_KEY` | Ops (no es de Entra) | `openssl rand -hex 32` → sealed-secret |
| Client ID y Tenant ID (de Entra) | Admin de FLITO | **UI de FLITO** (BD, tabla `flito_outlook_config`), uno por ambiente |
| Ingesta automática encendida/apagada | Admin de FLITO | **UI de FLITO** (misma configuración global) |
| Consentimiento de cada buzón | El usuario, al pulsar **Conectar Outlook** en FLITO | Microsoft |

---

## 1. Crear la aplicación en Entra

1. Entre al [centro de administración de Microsoft Entra](https://entra.microsoft.com/) (o portal Azure → **Microsoft Entra ID**).
2. **Aplicaciones** → **Registros de aplicaciones** → **Nuevo registro**.
3. Nombre sugerido: `FLITO Comprobantes Outlook` (o `FLITO Outlook DEV` si separa por ambiente).
4. **Tipos de cuenta admitidos:**
   - **Solo cuentas de este directorio** (inquilino único FLIT) — recomendado en v1.
5. **URI de redirección:** plataforma **Web**. Deje vacío aquí si prefiere añadirlos en el paso 2; o ponga ya el de DEV (tabla abajo).
6. **Registrar**.

Anote (se capturan después en la UI de FLITO, §5; no van en env):

- **Id. de aplicación (cliente)** → campo **Client ID** de la configuración global
- **Id. de directorio (inquilino)** → campo **Tenant ID** de la configuración global

---

## 2. URI de redirección (Web)

**Autenticación** → **Agregar una plataforma** → **Web** (si no la creó al registrar).

Añada **exactamente** (sin barra final de más, sin `http` donde va `https`):

| Ambiente | URI |
|---|---|
| DEV | `https://api.dev.operaciones.flitsas.online/api/flito/outlook/oauth/callback` |
| QA | `https://api.qa.operaciones.flitsas.online/api/flito/outlook/oauth/callback` |
| Local (smoke) | `http://localhost:<API_PORT>/api/flito/outlook/oauth/callback` |
| PDN | Solo cuando se autorice producción; misma forma sobre el host de API PDN |

Marque **Tokens de acceso** e **Tokens de identificación** si el portal lo pide para el flujo de código de autorización. Guarde.

> Un carácter de diferencia (http vs https, puerto, slash final) hace fallar el callback con error de redirect en Microsoft.

El valor que ponga en gitops como `OUTLOOK_REDIRECT_URI` debe ser **el mismo string** que en Entra para ese ambiente.

---

## 3. Certificados y secretos

1. **Certificados y secretos** → **Nuevo secreto de cliente**.
2. Descripción: p. ej. `flito-outlook-dev-2026-12`.
3. Vencimiento: elija uno operable (anote la fecha de rotación en el calendario del equipo).
4. **Copie el valor del secreto de inmediato** (solo se muestra una vez) → `OUTLOOK_CLIENT_SECRET`.

No pegue el secreto en chats, tickets ni el repo. Solo sealed-secret / gestor de secretos.

---

## 4. Permisos de la API (delegados)

1. **Permisos de API** → **Agregar un permiso** → **Microsoft Graph** → **Permisos delegados**.
2. Agregue:
   - `Mail.Read` — leer correo del usuario que consiente (Inbox).
   - `openid`
   - `profile`
   - `offline_access` — refresh token (sin esto FLITO no puede seguir consultando tras caducar el access token).
3. **No** agregue permisos de **aplicación** de Mail (`Mail.Read` application, etc.) en v1.
4. **No** pida `Mail.ReadWrite` ni acceso a carpetas para mover mensajes.

### Consentimiento del administrador (recomendado una vez)

Si el inquilino exige consentimiento de admin para `Mail.Read`:

1. En **Permisos de API**, pulse **Conceder consentimiento de administrador para \<organización\>**.
2. Confirme. Queda el permiso aprobado a nivel tenant; **cada usuario sigue autorizando su propio buzón** al conectar desde FLITO.

Sin consentimiento de admin, el primer usuario puede ver un error de admin approval required al llegar a Microsoft.

---

## 5. Qué va en el servidor y qué se captura en FLITO

Tras Entra, genere la llave de cifrado (no sale de Microsoft):

```bash
openssl rand -hex 32
```

### 5.1 Servidor (env / sealed-secrets) — solo tres

| Variable | Origen |
|---|---|
| `OUTLOOK_CLIENT_SECRET` | Secreto de cliente (§3) |
| `OUTLOOK_REDIRECT_URI` | URI Web del ambiente (tabla §2) |
| `OUTLOOK_ENC_KEY` | `openssl rand -hex 32` (64 hex) |

Opcional: `OUTLOOK_INGESTA_TICK_MS` (cada cuánto despierta el cron; por defecto 60000 ms). Sigue en env.

**Dónde escribirlas**

- Local: `apps/api/.env` (nunca commit).
- DEV/QA: repo `flit-gitops` → `services/flito-<env>/sealed-secrets.yaml` (y ConfigMap solo para no secretos si aplica). Argo CD aplica; no SSH al nodo.
- PDN: `.env` del VPS (misma regla que el resto de la API). Solo cuando se autorice producción.

No ponga aquí `OUTLOOK_CLIENT_ID`, `OUTLOOK_TENANT_ID` ni `OUTLOOK_INGESTA_CRON`: **ya no se leen**. Si un ambiente los trae de antes, se ignoran; quitarlos de `flit-gitops` es opcional pero recomendable para que nadie crea que mandan.

### 5.2 FLITO (UI, configuración global)

Un solo juego **por ambiente** (DEV, QA y PDN tienen cada uno el suyo; no es por compañía). Se edita en `/flito/comprobantes/outlook`, bloque **«Configuración global de la ingesta»**. Requiere el permiso `accion.comprobantes_outlook.configurar` (hoy solo admin).

| Campo | Origen |
|---|---|
| Client ID | Id. de aplicación (cliente), §1 |
| Tenant ID | Id. de directorio (inquilino), §1 |
| Ingesta automática (encendida/apagada) | Interruptor global; reemplaza a `OUTLOOK_INGESTA_CRON` |

El cron lee el interruptor de la BD en cada tick (≈60 s): encender o apagar no requiere redeploy y tarda como máximo un tick.

### 5.3 Primera puesta en marcha por ambiente

1. Provisione en el servidor las tres variables de §5.1 y despliegue (Argo CD en DEV/QA). La migración `0381` crea la tabla de configuración **vacía y con la ingesta apagada**.
2. Inicie sesión en FLITO como admin → **Financiera** → **Desde Outlook**.
3. En **Configuración global de la ingesta** capture **Client ID** y **Tenant ID** y guarde.
4. Compruebe que la pantalla ya permite conectar (si no, falta algo en el servidor: la API responde 503 en «Conectar Outlook» y el cron no consulta; revise §5.1).
5. Cada persona conecta su buzón (§6).
6. Cuando quiera ingesta automática, **encienda la ingesta** en el mismo bloque.

> **Aviso: cambiar la app invalida las conexiones.** Cambiar el Client ID o el Tenant ID con conexiones activas invalida sus refresh tokens (se emitieron para la otra app/directorio). Esas conexiones pasan a **Pausada** y **cada persona debe reconectar** su Outlook. Hágalo en una ventana acordada con Operaciones y avise antes. Cambiar solo el interruptor de ingesta no afecta a las conexiones.

---

## 6. Comprobar antes del primer «Conectar Outlook»

Checklist corto:

- [ ] Client ID y Tenant ID capturados en la configuración global de FLITO (§5.2).
- [ ] Redirect en Entra = `OUTLOOK_REDIRECT_URI` carácter a carácter.
- [ ] Permisos delegados: `Mail.Read`, `openid`, `profile`, `offline_access`.
- [ ] Consentimiento de admin concedido (si el tenant lo exige).
- [ ] Secreto no vencido; valor en sealed-secret, no en el chat.
- [ ] `OUTLOOK_ENC_KEY` presente (64 hex); distinta de PII/RNDC/MFA.
- [ ] Usuario de prueba tiene el PageSlug `flito_comprobantes_outlook` (o el permiso que se configure en la impl).
- [ ] Ingesta: encendida en la configuración global solo cuando quiera ingesta automática (apagada, la conexión puede existir pero no consulta sola).

Prueba manual (cuando la API ya tenga el módulo):

1. En FLITO: **Financiera** → **Desde Outlook** → **Conectar Outlook**.
2. Debe abrir login/consentimiento Microsoft y volver a FLITO en estado **Activa**.
3. Si falla: mirar query `?error=oauth` / logs de API **sin** imprimir el secret ni el código de autorización.

---

## 7. Rotación y operación

| Evento | Qué hacer |
|---|---|
| Secreto Entra por vencer | Nuevo secreto en Entra → actualizar sealed-secret → redeploy; luego **eliminar** el secreto viejo en Entra |
| Compromiso de secret | Rotar secret Entra **y** valorar rotar `OUTLOOK_ENC_KEY` (implica reconectar buzones: los tokens cifrados con la llave vieja no se leen) |
| Cambiar Client ID o Tenant ID (otra app o directorio) | Se hace en la UI (§5.2). Las conexiones activas pasan a **Pausada** y cada persona debe reconectar; avisar antes |
| Apagar la ingesta de urgencia | Interruptor en la configuración global (UI), sin redeploy; efecto en ≈1 tick |
| Usuario revoca en Microsoft | FLITO pasa a **Pausada**; el usuario usa **Reconectar Outlook** |
| Quitar la app del tenant | Todas las conexiones dejan de renovar; avisar a Operaciones |

---

## 8. Qué no configurar en Entra (v1)

- Buzón compartido / permisos de aplicación de Mail.
- `Mail.ReadWrite` o reglas para mover a carpetas.
- Redirect al front (SPA) con el client secret.
- Multi-tenant abierto al público sin decisión de producto.

---

## Relacionado

- Guía del **usuario en FLITO** (conectar buzón, remitentes, cola): [`docs/ux/borrador-ayuda-flito-comprobantes-outlook.md`](../ux/borrador-ayuda-flito-comprobantes-outlook.md) → en implementación se publica como ficha `apps/web/src/content/ayuda/flito_comprobantes_outlook.md`.
- Generar llave: `openssl rand -hex 32` (ver §5).
