import { z } from 'zod';
import { mensajesDeTipo } from '../shared/utils/zod-mensajes.js';
import { validarLlavesPii } from '../shared/utils/pii-keyring.js';
import dotenv from 'dotenv';
import {
  COMPARENDOS_EXPORT_MAX_FILAS, CONCILIACION_MAX_FILAS, FLITO_COLA_EXPORT_MAX_FILAS,
  FLITO_TRAMITES_EXPORT_MAX_FILAS,
} from '@operaciones/shared-types';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/**
 * Trata `VAR=` (en blanco) como ausente.
 *
 * `.optional()` de Zod tolera `undefined`, no `''`: dotenv convierte una línea en blanco en cadena
 * vacía, que sí está definida, así que la validación corre igual y falla. Sin esto, copiar
 * `.env.example` a `.env` deja la API sin arrancar por un error que no menciona que la causa fue
 * dejar la variable en blanco — y empuja a rellenar una llave a las apuradas para desatascar el
 * boot, que es justo lo contrario del defecto seguro.
 */
const vacioComoAusente = (v: unknown) => (v === '' ? undefined : v);
/** HU #13804: nombre de campo de ADO (`Microsoft.VSTS.TCM.ReproSteps`, `Custom.Environment`). */
const RE_CAMPO_ADO = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)+$/;
/** HU #13803: origen permitido para la organización de Azure DevOps de Dr. Flit (https y host de ADO). */
export function esOrigenAdoPermitido(valor: string): boolean {
  try {
    const u = new URL(valor);
    const host = u.hostname.toLowerCase();
    return u.protocol === 'https:' && u.username === '' && u.password === ''
      && (host === 'dev.azure.com' || /^[a-z0-9-]+\.visualstudio\.com$/.test(host));
  } catch {
    return false;
  }
}
const MSG_FLIT2_RESPALDO_MIN = 'FLIT2_RESPALDO_MIN debe ser un entero de 1 a 120 (minutos)';

/** HU #14132: regla del worker masivo de SOAT. Defecto encendido; solo '0' lo apaga. */
export function workerMasivoEncendido(v: string | undefined): boolean {
  return v !== '0';
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production']).default('development'),
  PORT: z.coerce.number().default(3005),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGIN: z.string().default('https://operaciones.flitsas.com'),
  ANTHROPIC_API_KEY: z.string().optional(),
  // FLOTA-03 (post INC-OCR-2026-05-12): modelos OCR configurables por entorno para
  // poder migrar sin redeploy cuando Anthropic deprecate un modelo (causa raíz del
  // incidente: sonnet 20250929 deprecado → not_found_error oculto).
  ANTHROPIC_MODEL_HAIKU: z.string().default('claude-haiku-4-5-20251001'),
  ANTHROPIC_MODEL_SONNET: z.string().default('claude-sonnet-4-6'),
  // Bug #15217: primera pasada y partición de Comprobantes universales; la segunda pasada sigue en Sonnet. En blanco = default.
  ANTHROPIC_MODEL_COMPROBANTES: z.preprocess(vacioComoAusente, z.string().min(1).max(100).default('claude-haiku-5-5')),
  RUNT_INTERNAL_KEY: z.string().min(20),
  // ADR-OPS-001: direct = integraciones locales; cea-proxy = legacy cea.kyverum.com; auto = direct si FASECOLDA_* presentes
  INTEGRACIONES_MODE: z.enum(['direct', 'cea-proxy', 'auto']).default('auto'),
  FASECOLDA_USER: z.string().optional(),
  FASECOLDA_PASS: z.string().optional(),
  // Versión 1 de la llave PII, para siempre. Sin default. Opcional solo para poder retirarla tras una
  // rotación (ADR-0034 D1): el superRefine exige la llave de la versión vigente, que por defecto es esta.
  // Las versiones n ≥ 2 son `PII_ENC_KEY_V<n>` y se leen por patrón en `shared/utils/pii-keyring.ts`.
  PII_ENC_KEY: z.preprocess(vacioComoAusente, z.string().min(32, 'PII_ENC_KEY es requerido (mín 32 chars)').optional()),
  // Versión con la que se escribe. Variable y no constante para que agregar una llave y empezar a
  // escribir con ella sean dos rollouts: ninguna réplica escribe con una llave que otra aún no lee.
  PII_ENC_KEY_CURRENT_VERSION: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(32767).default(1)),
  // Clave HMAC dedicada para búsqueda determinística de cédula (32 bytes hex = 64 chars).
  // Separada de PII_ENC_KEY por principio de mínimo privilegio (ISO A.9.4):
  // si HMAC_KEY se compromete, no compromete la confidencialidad del cifrado.
  PII_HMAC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'PII_HMAC_KEY debe ser 64 hex chars (32 bytes)'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM_NAME: z.string().default('FLIT Operaciones'),
  // Épica #14712 (delta D7): valor POR DEFECTO del interruptor del envío de soportes cuando no hay ajuste en el sistema
  // (si hay registro, manda el registro). Apagado si falta. Transform explícito: z.coerce.boolean vería "false" como true.
  ENVIO_SOPORTES_CRON: z.string().optional().transform((v) => v === 'true' || v === '1'),
  ENVIO_SOPORTES_TICK_MS: z.coerce.number().int().min(10_000).max(3_600_000).default(60_000),
  // Épica #15202: latido de los tickets de soporte (cola de correos y aviso agrupado de tickets nuevos). Apagado si falta.
  TICKETS_CRON: z.string().optional().transform((v) => v === 'true' || v === '1'),
  // A qué dominios pueden escribir los correos de tickets, separados por comas. Sin valor, a nadie; `*` solo, a todos (PDN). Los
  // ambientes comparten servidor SMTP: así una prueba no le escribe a un cliente real.
  TICKETS_CORREO_DOMINIOS_PRUEBA: z.string().optional().transform((v): '*' | string[] => {
    const dominios = (v ?? '').split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
    return dominios.length === 1 && dominios[0] === '*' ? '*' : dominios.filter((d) => d !== '*');
  }),
  // Épica #15021 (ADR-0062 (f) W1): web push con VAPID. Las tres son OPCIONALES y no se validan aquí a propósito:
  // sin las tres, o con una mal escrita, el push queda APAGADO (clave pública `null`, el log de arranque lo dice) y
  // la campana sigue igual; nunca tumban el arranque. `WEB_PUSH_SUBJECT`: `mailto:` o URL https. Nunca se loguean.
  WEB_PUSH_VAPID_PUBLIC_KEY: z.preprocess(vacioComoAusente, z.string().optional()),
  WEB_PUSH_VAPID_PRIVATE_KEY: z.preprocess(vacioComoAusente, z.string().optional()),
  WEB_PUSH_SUBJECT: z.preprocess(vacioComoAusente, z.string().optional()),
  // Si el envío de email de validación falla (o SMTP sin configurar), NO bloquear
  // el trámite: devolver el enlace al admin para envío manual. Default true.
  // (z.coerce.boolean trataría "false" como true → usamos transform explícito.)
  TRAMITES_EMAIL_FALLBACK: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // TRAM-INNOV A5: bloquear "Enviar a tránsito" si faltan ítems obligatorios del
  // checklist de la tipología elegida. Default true (prod). Solo aplica cuando el
  // trámite tiene `tipologia_codigo` — trámites sin tipología no se ven afectados.
  TRAMITE_STRICT_CHECKLIST: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // ADR-OPS-001 F2: motor PDF local vs proxy CEA. `auto` = local si CEA_DOCS_PROXY desactivado.
  PDF_MODE: z.enum(['local', 'cea-proxy', 'auto']).default('auto'),
  // TRAM-TRASPASO-F2 legacy: false/'0' fuerza PDF_MODE=local.
  CEA_DOCS_PROXY_ENABLED: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // TRAM-INNOV A4: notificaciones de estado por WhatsApp (Meta Cloud API).
  // Opcionales: si faltan, el canal WhatsApp se desactiva (degradación elegante,
  // se usa email/enlace manual). No romper el boot si no están.
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_ID: z.string().optional(),
  PUBLIC_URL: z.string().default('https://operaciones.flitsas.com'),
  S3_ENDPOINT: z.string().default('s3.kyverum.com'),
  S3_PORT: z.string().default('443'),
  // TLS del cliente S3/MinIO. Default true (S3 HTTPS externo). Poner "false" para un MinIO local
  // por HTTP (contenedor en el VPS o dev). Transform explícito: z.coerce.boolean vería "false" como true.
  S3_USE_SSL: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // Credenciales MinIO sin default — deben venir del .env (no usar valores hardcoded en repo).
  S3_ACCESS_KEY: z.string().min(3, 'S3_ACCESS_KEY es requerido'),
  S3_SECRET_KEY: z.string().min(8, 'S3_SECRET_KEY es requerido'),
  GOOGLE_DRIVE_KEY_PATH: z.string().optional(),
  GOOGLE_DRIVE_FOLDER_ID: z.string().default('1cWFfPFpesQbHS6lLikumbDKYHO88G8DC'),
  // OneDrive/SharePoint SITTI — pestaña Drive · Medellín de derechos (Épica #15156).
  // Sustituye GOOGLE_DRIVE_FOLDER_ID en ese flujo. Sesión = cookies en storage_state (ops);
  // la API solo hace fetch REST v2.0, sin Chromium en el pod.
  SITTI_BASE_SITE_URL: z.string().url().optional(),
  SITTI_DRIVE_ID: z.string().min(1).optional(),
  SITTI_FLIT_FOLDER_ITEM_ID: z.string().min(1).optional(),
  SITTI_STORAGE_STATE_PATH: z.string().min(1).optional(),
  // URL que abre el navegador remoto al renovar (p. ej. la carpeta compartida, para cuentas
  // invitadas sin acceso a la raíz). Sin ella, SITTI_BASE_SITE_URL. https y mismo host que la base.
  SITTI_LOGIN_URL: z.preprocess(vacioComoAusente, z.string().url().optional()),
  // Cuántas carpetas mensuales aplanar al listar (más recientes primero). Default 3.
  SITTI_MESES_LISTADO: z.coerce.number().int().min(1).max(24).default(3),
  // Sidecar renovación sesión UI (Épica #15156, ADR-0067). Opcionales: sin ellas el Drive
  // sigue listando; POST …/sesion/iniciar responde 503 genérico. Solo DEV en este incremento.
  SITTI_SESSION_URL: z.preprocess(vacioComoAusente, z.string().url().optional()),
  SITTI_SESSION_INTERNAL_TOKEN: z.preprocess(vacioComoAusente, z.string().min(16).optional()),
  SITTI_SESSION_TICKET_SECRET: z.preprocess(vacioComoAusente, z.string().min(16).optional()),
  // RNDC (Sprint 4 Fase 4.2): clave maestra AES-256-GCM (32 bytes hex = 64 chars).
  // En desarrollo se genera al boot si falta; en producción es obligatoria.
  RNDC_ENC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'RNDC_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  RNDC_MODE: z.enum(['mock', 'real']).default('mock'),
  // Siigo API (Feature #11239): clave maestra AES-256-GCM propia (32 bytes hex = 64 chars).
  // Opcional en el esquema para no romper entornos que aún no usan la integración, pero SIN
  // derivación de respaldo: el servicio de credenciales falla explícitamente si falta (HU #11247).
  SIIGO_ENC_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'SIIGO_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  SIIGO_BASE_URL: z.string().url().default('https://api.siigo.com'),
  // Nombre de la aplicación integradora. Siigo lo exige en TODA petición y bloquea a quien envíe
  // información falsa. Opcional aquí y validado al resolver la configuración: así el arranque no
  // depende de una integración que puede no estar en uso todavía (HU #11248).
  SIIGO_PARTNER_ID: z.string().optional(),
  SIIGO_AMBIENTE: z.enum(['pruebas', 'produccion']).default('pruebas'),
  // `mock` por defecto (HU #11252): mientras no haya credenciales del ambiente real, el valor
  // seguro es NO salir a la red. Pasar a `real` es una decisión explícita de despliegue.
  SIIGO_MODE: z.enum(['mock', 'real']).default('mock'),
  // Interruptor ÚNICO de los tres crons de Siigo —archivo de soportes, sondeo DIAN y vaciado de la
  // cola de emisión— (Bug #11649). Sustituye a `SIIGO_DIAN_CRON_ENABLED`,
  // `SIIGO_ARCHIVO_CRON_ENABLED` y `SIIGO_COLA_CRON_ENABLED`, que se leían crudas de `process.env`
  // con la guarda `=== '0'`: cualquier valor que no fuera exactamente esa cadena —incluida la
  // variable ausente o con el nombre mal escrito— dejaba el cron ENCENDIDO.
  //
  // **El defecto es `off` y esa es la corrección del Bug.** Estos tres ciclos emiten documentos
  // ante la DIAN, y una emisión es irreversible hacia un tercero: arrancarla exige un acto
  // deliberado del despliegue, no la ausencia de una variable. La asimetría es la que decide:
  // NO arrancar se nota —la cola crece y se ve en la bandeja—, arrancar de más no se nota hasta
  // que el documento ya está ante la DIAN. Es además el mismo criterio que ya usan los crons de
  // portal y de purga de comparendos en `server.ts` (apagados salvo `=1`); estaba invertido justo
  // en los tres que más caro cuestan.
  SIIGO_CRONS: z.enum(['on', 'off']).default('off'),
  RNDC_MOCK_ERROR_RATE: z.coerce.number().min(0).max(1).default(0),
  RNDC_MOCK_TIMEOUT_RATE: z.coerce.number().min(0).max(1).default(0.02),
  // ── Monitoreo de comparendos (Feature #11492, 17a) ─────────────────────────
  //
  // Hosts SIEMPRE por env, nunca en el código: es decisión cerrada del Feature. Los proveedores
  // cambian de dominio y cada ambiente apunta a uno distinto. Sin default para no fingir que hay
  // un valor bueno; los adapters fallan explícito si falta y `MODE=real`.
  VERIFIK_SIMIT_BASE_URL: z.preprocess(vacioComoAusente, z.string().url().optional()),
  UTS_MUNICIPAL_BASE_URL: z.preprocess(vacioComoAusente, z.string().url().optional()),
  // Llave maestra del token SIMIT (ADR-0002). Dedicada y no derivada de SIIGO_ENC_KEY / RNDC_ENC_KEY
  // por mínimo privilegio: si se compromete una, las otras integraciones siguen protegidas. Opcional
  // aquí para que el boot no exija provisionarla antes de que el módulo se use; el servicio del
  // token falla explícito cuando falta (no cifra ni descifra a medias).
  COMPARENDOS_ENC_KEY: z.preprocess(
    vacioComoAusente,
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'COMPARENDOS_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  ),
  // Bootstrap SOLO de desarrollo del token SIMIT (HU #11498). La fuente de verdad operativa es la
  // fila cifrada de `flito_comparendos_token_simit`: esto existe para que un entorno recién clonado
  // pueda probar el sync sin pasar antes por el PUT, y el servicio lo usa únicamente cuando NO hay
  // fila activa. Nunca se loguea ni se devuelve por el API. En PDN no sustituye al cifrado en
  // reposo — un token en env no tiene trazabilidad de quién lo puso ni cuándo (CF-03).
  VERIFIK_SIMIT_TOKEN: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  // ── Acceso de FLITO a FLIT 2 (Feature #13057, HU #13061) ──────────────────────────────────────
  // Llave maestra propia de la contraseña del usuario de servicio de FLIT 2 (mismo criterio que
  // ADR-0002: una llave comprometida no abre otra integración). Opcional para que el boot no la
  // exija: sin ella el GET del acceso responde y el PUT falla con 503 `llave_maestra`.
  FLIT2_ENC_KEY: z.preprocess(
    vacioComoAusente,
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'FLIT2_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  ),
  // ── Doble factor TOTP (Épica #14706, ADR-0059 D2) ─────────────────────────────────────────────
  // Llave maestra dedicada (AES-256-GCM) de los secretos TOTP de `user_mfa`; de ella se derivan por HKDF
  // las del HMAC de los códigos de respaldo. No se reutiliza ninguna otra (RNDC/FLIT2/PII). Opcional para
  // que el boot no la exija: sin ella el login sin MFA sigue igual y las operaciones MFA responden 503.
  MFA_ENC_KEY: z.preprocess(
    vacioComoAusente,
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'MFA_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  ),
  // Origen de la API de FLIT 2. Solo por env: el repo es público y el host no va en él. Lo usa el
  // pase (HU #13063); ausente → «FLIT 2 no está configurado en este ambiente».
  FLIT2_BASE_URL: z.preprocess(vacioComoAusente, z.string().url().optional()),
  // Adaptador del feed de trámites de FLIT 2 (HU #13091). `fake` sirve páginas ficticias en memoria
  // para dev/demo y está PROHIBIDO en producción (ver el superRefine de abajo).
  FLIT2_SYNC_ADAPTER: z.enum(['http', 'fake']).default('http'),
  // HU #13095: hosts EXACTOS (sin esquema; con puerto si no es 443) del almacenamiento de adjuntos de
  // FLIT 2, separados por coma. Ningún host en el repo (es público). Vacía o ausente = fail-closed:
  // ninguna factura de FLIT 2 se descarga (motivo `host`). No bloquea el arranque.
  FLIT2_ADJUNTOS_HOSTS: z.preprocess(vacioComoAusente, z.string().optional()).transform((v): string[] =>
    (v ?? '').split(',').map((h) => h.trim().toLowerCase()).filter((h) => h !== '')),
  // Lectura programada de FLIT 2 cada 5 min (HU #13092). Encendida por defecto (en blanco = true);
  // 'false'/'0' la apaga. Aun encendida, sin acceso vigente la corrida no llama a FLIT 2.
  // Transform explícito: z.coerce.boolean vería "false" como true.
  FLIT2_SYNC_CRON: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // HU #13633 (AC1–AC3): cada cuántos minutos corre el respaldo de FLIT 2 (lectura programada). Entero de 1 a
  // 120; ausente o vacía = 5 (QA y PDN). DEV usa 60 porque allí los avisos firmados traen los cambios. El
  // umbral de la alerta del estado se deriva de este valor (2·R + 5 min, RN-08 de flit2-estado.service.ts).
  FLIT2_RESPALDO_MIN: z.preprocess(
    vacioComoAusente,
    z.coerce.number({ error: mensajesDeTipo({ tipo: MSG_FLIT2_RESPALDO_MIN }) })
      .int(MSG_FLIT2_RESPALDO_MIN).min(1, MSG_FLIT2_RESPALDO_MIN).max(120, MSG_FLIT2_RESPALDO_MIN).default(5),
  ),
  // HU #13268 (ADR-0020): envío del comprobante de pago a FLIT 2. APAGADA por defecto en todos los
  // ambientes: se enciende cuando FLIT 2 tenga la ruta de adjuntos desplegada allí (D-9). Apagada, el
  // pago sigue programando la fila del outbox y el cron no toma nada ni gasta intentos.
  FLIT2_ADJUNTOS_ENVIO_HABILITADO: z.string().optional().transform((v) => v === 'true' || v === '1'),
  // HU #13632: avisos firmados de FLIT 2 (`POST /api/flito/sync/flit2/avisos`). APAGADOS por defecto; solo
  // el literal 'true' los enciende (AC3: a diferencia de los flags vecinos, '1' no vale).
  FLIT2_AVISOS_HABILITADO: z.string().optional().transform((v) => v === 'true'),
  // Clave HMAC compartida con FLIT 2 (una por ambiente, fuera de banda). NUNCA se loguea. Sin trim: FLIT 2
  // firma con los bytes UTF-8 del string tal cual. Con menos de 32 caracteres se trata como ausente (404 y
  // un warn al arrancar), sin tumbar el arranque. No lleva validación de Zod para que el valor no
  // aparezca en un error de arranque.
  FLIT2_AVISOS_SECRETO: z.preprocess(vacioComoAusente, z.string().optional()),
  // Limitador de avisos en dos niveles por IP real, ambos antes del HMAC (HU #13632, AC9; decisión de David).
  // General (todas las peticiones, anti-saturación): FLIT 2 manda hasta ~3000 avisos/min desde una IP.
  FLIT2_AVISOS_LIMITE_MIN: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).default(3000)),
  // Fallidos: solo cuentan las respuestas 401 (firma) y 400 (cuerpo). Las 200 no consumen este cupo.
  FLIT2_AVISOS_LIMITE_FALLIDOS_MIN: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).default(120)),
  // HU #13310 (ADR-0021): envío del comprobante de pago a FLIT 1 en tres pasos. Bases solo por env (el
  // repo es público; sin host por defecto). Se validan en `baseFlit1Valida` (https, sin credenciales,
  // sin query/hash): ausente o inválida = envío FLIT 1 apagado, sin tumbar el arranque. La URL de subida
  // (paso 2) NO es variable: sale de la respuesta del paso 1 y se valida en código (ajuste A-1).
  FLIT1_ARCHIVOS_BASE_URL: z.preprocess(vacioComoAusente, z.string().optional()),
  FLIT1_TRAMITES_BASE_URL: z.preprocess(vacioComoAusente, z.string().optional()),
  // APAGADA por defecto: se enciende tras probar un envío real en el ambiente.
  FLIT1_ADJUNTOS_ENVIO_HABILITADO: z.string().optional().transform((v) => v === 'true' || v === '1'),
  // `mock` por defecto: sin credenciales reales, un test o un dev no deben salir a la red.
  COMPARENDOS_SIMIT_MODE: z.enum(['mock', 'real']).default('mock'),
  // Retención del histórico de registros/timeline (CF Habeas Data, Ley 1581). 24 meses por defecto,
  // parametrizable — decisión humana del 2026-08-13. Desde la HU #11511 la CONSUME de verdad
  // `flito-comparendos-purga.cron.ts`: los comparendos que nadie ha vuelto a ver desde el corte y las
  // corridas de sync anteriores a él se borran (con su timeline y sus pasos, por CASCADE).
  COMPARENDOS_RETENTION_MONTHS: z.coerce.number().int().min(1).max(120).default(24),
  // Puerta positiva del cron de purga (RN-28), mismo criterio que PRIVACY_RETENTION_CRON_ENABLED: un
  // job que BORRA no se enciende por desplegarse, sino cuando alguien decide que puede empezar. Con
  // la puerta cerrada, `runComparendosPurgaOnce()` sigue siendo invocable a mano (y en seco).
  COMPARENDOS_PURGA_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // Freno de la purga (RN-30), el análogo irreversible del freno de inactivación. `LOTE × MAX_LOTES`
  // limita el RITMO del borrado (10 000 filas/día), no el daño: una purga equivocada vacía la tabla
  // igual, solo que despacio. Una pasada se aborta entera si los candidatos superan MAX_RATIO de la
  // tabla, o si no hay ninguna corrida de sync terminada en SYNC_MAX_DIAS — el reloj de la retención
  // es `ultimo_visto_en` y solo lo mueve el sync: con el sync parado, la tabla envejece ENTERA y la
  // purga acabaría borrando datos vigentes en silencio. Subir MAX_RATIO es la salida deliberada para
  // la primera pasada de una base con años de histórico, después de mirar el `dryRun`.
  COMPARENDOS_PURGA_MAX_RATIO: z.coerce.number().min(0.01).max(1).default(0.25),
  COMPARENDOS_PURGA_SYNC_MAX_DIAS: z.coerce.number().int().min(1).max(365).default(7),
  // Timeout por llamada al proveedor y cuántas municipales van en paralelo por NIT (ADR-0001 §7).
  // No son ajustes de gusto: el sync es síncrono y el nginx del web corta a los ~120 s, así que la
  // matriz NIT × municipios en serie con los 15 s por defecto de `httpsGetJson` se pasa de largo.
  COMPARENDOS_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  COMPARENDOS_SYNC_CONCURRENCIA: z.coerce.number().int().min(1).max(12).default(5),
  // Freno de inactivación masiva del sync (RN-24). Una corrida cuyo barrido apagaría más de estos
  // topes no apaga nada y se cierra como `partial`. El escenario que cubre no necesita atacante: un
  // token vencido cuyo proveedor conteste 200 con lista vacía pasa todos los filtros sin ruido, y el
  // histórico apagado es reversible en los registros pero NO en el timeline. Los defaults son la
  // escala de un catálogo normal; súbelos si la operación real los roza.
  COMPARENDOS_INACTIVACION_MAX_FILAS: z.coerce.number().int().min(1).max(1_000_000).default(200),
  COMPARENDOS_INACTIVACION_MAX_RATIO: z.coerce.number().min(0.01).max(1).default(0.5),
  // Tope de filas de un export a Excel del consolidado (HU #11558, ADR-0004 §2). Un filtro que
  // devuelva más responde 422 y no genera archivo. El default es la constante de
  // `packages/shared-types` —una sola fuente para el número que la pantalla usa al explicar el 422—
  // y esta variable existe para poder BAJARLO con datos reales del `pii_access_log` sin desplegar.
  //
  // El techo de 20 000 no es holgura: es el punto en el que el propio ADR dice que el debate deja de
  // ser el tope y pasa a ser la arquitectura (export asíncrono), así que subirlo más allá exige un
  // ADR sucesor y no una variable de entorno. Súbelo aquí y el boot falla, que es la conversación
  // que se quiere tener. Ojo: esta perilla es una decisión de PRIVACIDAD disfrazada de configuración
  // —multiplica por 5/min el techo de extracción del módulo— y ADR-0004 es dónde está escrito.
  COMPARENDOS_EXPORT_MAX_FILAS: z.coerce.number().int().min(1).max(20_000)
    .default(COMPARENDOS_EXPORT_MAX_FILAS),
  // HU #11909 — tope de filas de un export a Excel de la cola de SOAT **o** de la de Impuestos. Una
  // sola perilla para las dos, y no una por módulo: el presupuesto que se reparte es el del PROCESO
  // (`sendExcel` arma el workbook entero en el heap de una única instancia fork con
  // `max_memory_restart: '512M'`) y el proceso es uno. Dos variables independientes darían la
  // ilusión de dos presupuestos que después se suman en el mismo heap.
  //
  // Mismo default, mismo techo y mismo razonamiento que la de comparendos —la medición de memoria
  // vale igual porque el mecanismo es idéntico—, así que aplica su misma advertencia: subirla es una
  // decisión de PRIVACIDAD disfrazada de configuración. Lo que sale de estas dos colas lleva cédula,
  // correo y dirección del propietario del vehículo.
  FLITO_COLA_EXPORT_MAX_FILAS: z.coerce.number().int().min(1).max(20_000)
    .default(FLITO_COLA_EXPORT_MAX_FILAS),
  // Bug #15272 — tope del export de trámites (información base). Lleva datos personales: subirlo es decisión de
  // privacidad, y el libro se arma entero en el heap.
  FLITO_TRAMITES_EXPORT_MAX_FILAS: z.coerce.number().int().min(1).max(20_000)
    .default(FLITO_TRAMITES_EXPORT_MAX_FILAS),
  // HU #11910 — presupuesto del ZIP de soportes, EN BYTES y no en número de ids.
  //
  // Por qué en bytes: el ZIP mixto de Trámites (AC4) admite 100 ids × 3 tipos = 300 entradas, y lo
  // que cuesta no es el id sino el archivo que hay detrás. Heredar el «100 ids» del zip anterior de
  // facturas habría sido estimar por analogía sobre un caso que ya no es el mismo. La suma de
  // `flito_soportes.tamano_bytes` del lote se comprueba ANTES de abrir el archivo: por encima de
  // esto la ruta responde 422 y no escribe un solo byte.
  //
  // El default (1 GiB) sale de la MEDICIÓN de `flito-soportes-zip-coste.test.ts` y no de una
  // analogía con ADR-0004: el `.xlsx` son objetos JS vivos en el heap y esto es I/O en streaming
  // (store, zlib level 0: PDF/JPG no comprimen). Lo medido en un lote de 300 entradas (~900 MB de
  // contenido) fue un delta de RSS que no escala con el contenido —archiver no retiene los
  // archivos— y un lag del event loop acotado; el recurso que este tope raciona es el TIEMPO de
  // transferencia y el ancho de banda de salida, no el heap. Ver el reporte del test para la cifra.
  //
  // El techo duro de 2 GiB es el punto en el que la conversación deja de ser esta variable y pasa a
  // ser «esto tiene que ser un trabajo asíncrono con enlace de descarga».
  FLITO_ZIP_SOPORTES_MAX_BYTES: z.coerce.number().int().min(1_048_576).max(2_147_483_648)
    .default(1_073_741_824),
  // HU #11910 — lo que se le PRESUPUESTA a una factura de venta de FLIT, en bytes.
  //
  // Es un cupo declarado y no una medida, porque no hay ninguna: la factura no está en
  // `flito_soportes` —vive en el S3 de FLIT y se alcanza por una URL prefirmada—, así que su tamaño
  // real no se conoce hasta que la respuesta llega, y para entonces el 422 ya no se puede emitir sin
  // haber abierto el archivo. Preguntarlo con un HEAD por factura serían 100 viajes de red antes de
  // decidir, que es peor que el problema.
  //
  // 5 MiB es holgado para el PDF de una factura (el tope de subida de un soporte del módulo son 15
  // MB) y sirve para lo único que tiene que servir: que un lote de 100 facturas no pase por delante
  // del presupuesto declarando cero.
  FLITO_ZIP_FACTURA_CUPO_BYTES: z.coerce.number().int().min(1).max(52_428_800)
    .default(5 * 1024 * 1024),
  // Feature #11623 — tope de líneas de una boleta de conciliación. Perilla y no constante porque el
  // coste real no es leer el Excel: es que la HU siguiente asienta UNA salida de bolsa por línea, en
  // serie y dentro de una sola transacción, porque el saldo se encadena. El techo de 2 000 es el
  // punto en el que esa transacción deja de ser reintentable a mano: pasarlo pide otro diseño (lote
  // asíncrono), no otra variable. El valor por defecto es CONCILIACION_MAX_FILAS de shared-types,
  // que es el número que la pantalla anuncia antes de subir el archivo.
  CONCILIACION_MAX_FILAS: z.coerce.number().int().min(1).max(2_000)
    .default(CONCILIACION_MAX_FILAS),
  // HU #13409 — purga por retención de los archivos de las solicitudes de SOAT por validar
  // DESCARTADAS (30 días tras el descarte, Ley 1581). Puerta POSITIVA como las de arriba: un job que
  // BORRA no se enciende por desplegarse; sin el '1' explícito no arranca y lo dice en el log.
  SOAT_RETENCION_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // HU #14113 — purga por retención de la cédula de las firmas de logística (10 años desde
  // `firmado_en`, Ley 1581). Puerta POSITIVA como las de arriba: un job que BORRA no se enciende
  // por desplegarse; sin el '1' explícito no arranca y lo dice en el log.
  LOGISTICA_RETENCION_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // HU #14132 (ADR-0032, enmienda 2026-10-28): worker de la carga masiva de SOAT. Puerta NEGATIVA: defecto
  // ENCENDIDO (ausente o cualquier valor != '0'); solo '0' lo apaga. Apagado explícito no corre ni el worker ni el
  // vigilante, y el alta del lote responde 503 `carga_masiva_no_disponible`.
  SOAT_MASIVO_WORKER_ENABLED: z.string().optional().transform(workerMasivoEncendido),
  // HU #13891 (ADR-0028 §9): purga de versiones REEMPLAZADAS del expediente de la compañía. Puerta
  // POSITIVA (un job que borra no se enciende por desplegarse) y N en años, 5 por defecto (§14).
  BOLSAS_DOCUMENTOS_PURGA_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  BOLSAS_DOCUMENTOS_RETENCION_ANIOS: z.coerce.number().int().min(1).max(20).default(5),
  // HU #13410 — reintento horario de los borrados pendientes del almacenamiento (documentos
  // adicionales del SOAT eliminados cuyo objeto no se pudo borrar). Puerta POSITIVA: borra objetos.
  SOAT_BORRADOS_PENDIENTES_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // HU #12096 — cuántos vehículos se consultan al RUNT A LA VEZ dentro de la corrida de vigencia.
  //
  // **Default 2 y no 5, al revés que COMPARENDOS_SYNC_CONCURRENCIA de arriba**, y la diferencia no
  // es de gusto: `consultarVehiculoRunt` sale por `withCircuitBreaker('runt-vehicle', …)`, y ese
  // breaker es DE PROCESO y COMPARTIDO con el alta del canal Cliente, la certificación de impuestos,
  // la preconsulta del canal y el pre-vuelo de trámites — es decir, con el camino de USUARIO. Su
  // umbral son 5 fallos consecutivos (`services/circuitBreaker.ts`). Una corrida de madrugada que
  // empuje 5 consultas en vuelo contra un RUNT lento abre el circuito ella sola y, mientras dure el
  // minuto de reset, CUALQUIER persona recibe 503: eso es literalmente «degradar las consultas de
  // usuarios», que es lo que el AC6 prohíbe. El sync de comparendos no comparte breaker con nadie y
  // va a demanda, por eso allí 5 es barato.
  //
  // El techo de 8 es deliberadamente bajo por lo mismo: subirlo es una decisión sobre el camino de
  // usuario, no sobre la velocidad del cron.
  SOAT_VIGENCIA_CONCURRENCIA: z.coerce.number().int().min(1).max(8).default(2),
  // OPS-08 (drift-check 2026-06-01): vars antes leídas con process.env directo.
  // NIT de la empresa emisora en RNDC. FUTURO multi-tenant: tabla `empresa`.
  EMPRESA_NIT: z.string().regex(/^\d{6,12}$/, 'EMPRESA_NIT debe ser 6-12 dígitos').default('900000001'),
  // Ambiente RNDC del envío SOAP (independiente de RNDC_MODE mock/real).
  RNDC_AMBIENTE: z.enum(['sandbox', 'produccion']).default('sandbox'),
  // Cron de retención PII: deshabilitado salvo valor '1' explícito (transform → boolean).
  PRIVACY_RETENTION_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // TRAM-INNOV-B3: firma electrónica. `mock` por defecto (CI/dev/demo); `zapsign`
  // requiere ZAPSIGN_API_TOKEN. El webhook se valida con HMAC (FIRMA_WEBHOOK_SECRET).
  FIRMA_PROVIDER: z.enum(['mock', 'zapsign']).default('mock'),
  FIRMA_WEBHOOK_SECRET: z.string().optional(),
  ZAPSIGN_API_TOKEN: z.string().optional(),
  ZAPSIGN_SANDBOX: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // Clave dedicada para HMAC de tokens de descarga (independiente de JWT_SECRET).
  // Si no se define, se deriva de JWT_SECRET en runtime para compatibilidad con tokens
  // ya distribuidos. Para rotación: definir esta var, regenerar tokens, distribuir nuevas URLs.
  DOWNLOAD_TOKEN_SECRET: z.string().min(32).optional(),
  // Bug #11599: token del scrape de GET /metrics (`Authorization: Bearer`). Opcional en el
  // esquema pero NO permisivo: sin definir, la ruta responde 404 en vez de abrirse. El
  // endpoint quedaba público en los tres ambientes porque su única defensa era una
  // suposición sobre nginx. Mín 32 chars: si se define corto, el boot falla en vez de
  // dejar el registro detrás de un token adivinable. Generar con `openssl rand -hex 32`.
  //
  // Se evaluó exigir hex de 64 (`/^[0-9a-f]{64}$/`) para cerrar el caso «32 letras a», y se
  // descartó: un regex valida FORMATO, no entropía —`'0'.repeat(64)` lo pasaría igual—, y el
  // modo de fallo sería el peor posible: el boot de TODA la API abortando por una variable
  // que solo gobierna el scrape. Sumado a eso, sería incompatible con cualquier ambiente que
  // ya tuviera un token no-hex; en condicional, porque desde el repo no se comprueba lo que
  // hay en el `.env` de cada ambiente. Queda igual que JWT_SECRET y DOWNLOAD_TOKEN_SECRET: la
  // calidad del token la da el `openssl rand` de arriba y de .env.example, no el schema.
  METRICS_TOKEN: z.string().min(32).optional(),
  // Destinatarios alertas PESV (alcoholimetría positiva, etc.). Coma-separados.
  // Si vacío, fallback a admins activos del tenant. NUNCA debe quedar en kyverum.com.
  PESV_ALERT_RECIPIENTS: z.string().optional(),
  // Destinatarios alertas SLA LAFT/ROS (warn_12h, warn_4h, breach). Coma-separados.
  // Opt-in deliberado: si está vacío, el cron registra la alarma sin destinatarios y
  // emite log warn — NO falla el flujo. Política PO: no setear emails por defecto.
  LAFT_COMPLIANCE_RECIPIENTS: z.string().optional(),
  // ── FLITO (migración packages/ → Operaciones) ──────────────────────────────
  // Umbral de confianza OCR por defecto (0..1). Sobrescribible por proveedor/organismo.
  // Un campo bajo este umbral cae en la cola de revisión (RN-04/CA-06).
  OCR_UMBRAL_DEFECTO: z.coerce.number().min(0).max(1).default(0.85),
  // Comprobantes universales (HU #12632, D5): auto-aplicar el comprobante que cruza con UN trámite y
  // trae tipo, concepto, es-pago y valor confiables. Encendida por defecto; '0' deja todo en pendiente
  // con la sugerencia escrita. Interruptor de emergencia, no parámetro de negocio.
  COMPROBANTES_AUTO_APLICAR: z.enum(['0', '1']).default('1'),
  // Bug #15217: reintento de los pendientes que esperan a su trámite. Puerta POSITIVA (solo '1'): mueve dinero sin nadie delante.
  COMPROBANTES_REINTENTO_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // Cron de sincronización desde FLIT (formato de 6 campos, con segundos). Default: cada 5 min.
  SYNC_CRON: z.string().default('0 */5 * * * *'),
  // Habilita el job de sincronización FLITO. Default true; 'false'/'0' lo apaga.
  SYNC_HABILITADO: z.string().optional().transform((v) => v !== 'false' && v !== '0'),
  // ── Dr. Flit soporte (Feature #13695, HU #13803) ─────────────────────────────────────────────
  // Ambiente del despliegue. NUNCA se deriva de NODE_ENV (salvo el fallback DEV de `development` en
  // `dr-flit.config.ts`). Ausente en producción → soporte no disponible (fallo cerrado).
  DEPLOY_ENVIRONMENT: z.preprocess(vacioComoAusente, z.enum(['DEV', 'QA', 'PDN']).optional()),
  // Adaptador del cliente de FLIT - SOPORTE. `simulado` no hace red y está PROHIBIDO en PDN (superRefine).
  DRFLIT_ADO_MODO: z.preprocess(vacioComoAusente, z.enum(['real', 'simulado']).default('real')),
  // SECRETO: PAT con alcance «Work Items (Read & Write)». Nunca en logs ni en `.env.example` con valor.
  DRFLIT_ADO_PAT: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  // Organización de ADO. Solo `https://dev.azure.com/...` o `https://<org>.visualstudio.com` (cierra SSRF
  // por configuración).
  DRFLIT_ADO_ORG_URL: z.preprocess(
    vacioComoAusente,
    z.string().url().refine(esOrigenAdoPermitido, {
      message: 'DRFLIT_ADO_ORG_URL debe ser https://dev.azure.com/<org> o https://<org>.visualstudio.com',
    }).optional(),
  ),
  DRFLIT_ADO_PROJECT: z.preprocess(vacioComoAusente, z.string().min(1).max(64).default('FLIT - SOPORTE')),
  // ── HU #13804: radicación en FLIT - SOPORTE ─────────────────────────────────────────────────
  // Tiempo de espera POR LLAMADA a ADO (AbortSignal.timeout).
  DRFLIT_ADO_TIMEOUT_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1000).max(30_000).default(15_000)),
  // Un intento `pendiente` más viejo que esto (s) se puede reclamar (la petición que lo tomó murió).
  DRFLIT_ADO_PENDIENTE_VENCE_S: z.preprocess(vacioComoAusente, z.coerce.number().int().min(60).max(86_400).default(120)),
  // Tipo de work item y nombres de campo del mapeo (P9-2). Validados con regex: la configuración no
  // puede inyectar rutas en el json-patch ni en la URL.
  DRFLIT_ADO_TIPO: z.preprocess(vacioComoAusente, z.string().regex(/^[A-Za-z][\w ]*$/).max(64).default('Bug')),
  DRFLIT_ADO_CAMPO_DETALLE: z.preprocess(vacioComoAusente,
    z.string().regex(RE_CAMPO_ADO).max(128).default('Microsoft.VSTS.TCM.ReproSteps')),
  DRFLIT_ADO_CAMPO_PRIORIDAD: z.preprocess(vacioComoAusente,
    z.string().regex(RE_CAMPO_ADO).max(128).default('Microsoft.VSTS.Common.Priority')),
  // Vacío = no se envía. Ausente = `Custom.Environment` (verificado en el Bug #13713 de FLIT - SOPORTE).
  DRFLIT_ADO_CAMPO_AMBIENTE: z.string().max(128).default('Custom.Environment')
    .refine((v) => v === '' || RE_CAMPO_ADO.test(v), { message: 'DRFLIT_ADO_CAMPO_AMBIENTE no es un nombre de campo' }),
  // Vacío (default) = no se envía `System.AreaPath` (queda la raíz del proyecto).
  DRFLIT_ADO_AREA_PATH: z.preprocess(vacioComoAusente, z.string().max(256).regex(/^[^<>;]*$/).optional()),
  DRFLIT_ADO_TAGS: z.preprocess(vacioComoAusente, z.string().max(128).regex(/^[\w ;.-]+$/).default('FLITO')),
  // Tag extra en DEV y QA, para no ensuciar la bandeja de soporte con casos de prueba.
  DRFLIT_ADO_TAGS_PRUEBAS: z.preprocess(vacioComoAusente, z.string().max(128).regex(/^[\w ;.-]+$/).default('FLITO-PRUEBAS')),
  // `drflitCasosLimiter`: radicaciones por hora por usuario (cuenta 2xx y 5xx, no los 4xx).
  // HU #13805 — adjuntos del caso: cuántos archivos (0 = sin adjuntos) y cuántos MB por archivo. Los
  // TIPOS no son configurables (PNG, JPG, PDF; P9-4). Viajan en memoria a ADO; FLITO no los guarda.
  DRFLIT_ADJUNTOS_MAX: z.preprocess(vacioComoAusente, z.coerce.number().int().min(0).max(10).default(3)),
  DRFLIT_ADJUNTO_MAX_MB: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(25).default(5)),
  DRFLIT_RADICACIONES_POR_HORA: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(60).default(5)),
  // ── HU #13853 (Feature #13696, IA-1): presupuesto del contexto de fichas para la IA ──────────────
  // Caracteres de secciones por mensaje (el índice va aparte, siempre) y tope por sección (recorte).
  DRFLIT_IA_CONTEXTO_MAX_CHARS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(4000).max(120_000).default(32_000)),
  DRFLIT_IA_SECCION_MAX_CHARS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(500).max(20_000).default(6000)),
  // ── HU #13854 (Feature #13696, IA-2): interruptor y cupo diario de la IA ────────────────────────
  // Puerta POSITIVA: la IA solo se enciende con =1 (y además exige ANTHROPIC_API_KEY, `iaDisponible`).
  DRFLIT_IA_HABILITADA: z.string().optional().transform((v) => v === '1'),
  // Mensajes a la IA por usuario y día America/Bogota. 0 = IA sin cupo (ninguna reserva se concede).
  DRFLIT_IA_TOPE_DIARIO: z.preprocess(vacioComoAusente, z.coerce.number({
    error: mensajesDeTipo({ tipo: 'DRFLIT_IA_TOPE_DIARIO debe ser un entero entre 0 y 500' }),
  }).int('DRFLIT_IA_TOPE_DIARIO debe ser un entero entre 0 y 500')
    .min(0, 'DRFLIT_IA_TOPE_DIARIO debe ser un entero entre 0 y 500')
    .max(500, 'DRFLIT_IA_TOPE_DIARIO debe ser un entero entre 0 y 500').default(30)),
  // ── HU #13856 (Feature #13696, IA-4): modelo y límites de la llamada del chat ──────────────────
  // Modelo de Dr. Flit IA (lo revisa también el probe diario de `modules/ai`). En blanco = default.
  ANTHROPIC_MODEL_DRFLIT: z.preprocess(vacioComoAusente, z.string().min(1).max(100).default('claude-haiku-5-5')),
  // Timeout de UNA llamada (sin reintentos) y tope de tokens de salida.
  DRFLIT_IA_TIMEOUT_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(2000).max(30_000).default(12_000)),
  DRFLIT_IA_MAX_TOKENS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(100).max(2000).default(600)),
  // Puerta POSITIVA de la purga de intentos a 12 meses (RN-DRF3): solo con =1.
  DRFLIT_PURGA_CRON_ENABLED: z.string().optional().transform((v) => v === '1'),
  // HU #13989 (ADR-0033): conteo de uso de rutas legacy. Defecto encendido (una puerta positiva olvidada
  // perdería la ventana de 4 semanas); solo '0' no monta las capas.
  USO_LEGACY_CONTEO_ENABLED: z.string().optional().transform((v) => v !== '0'),
  // Contrato `ia-consumo` v1 (ADR-0047): registro de consumo de IA. Maestra encendida por defecto (solo
  // 'false'/'0' la apagan). El detalle (prompt + respuesta) también encendido por defecto y sin purga
  // (decisión del 2026-11-19): nada de este registro se borra solo.
  IA_CONSUMO_LOG: z.string().optional().transform((v) => !['false', '0'].includes((v ?? '').trim().toLowerCase())),
  IA_CONSUMO_DETALLE: z.string().optional().transform((v) => !['false', '0'].includes((v ?? '').trim().toLowerCase())),
  // Columna `ambiente` del registro (misma variable que FLIT). La imagen trae NODE_ENV=production en los tres
  // ambientes, así que sin esta variable (ni DEPLOY_ENVIRONMENT) DEV y QA se registrarían como PDN.
  IA_CONSUMO_AMBIENTE: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim().toLowerCase() : undefined),
    z.enum(['dev', 'qa', 'pdn', 'local']).optional(),
  ),
  // Épica #14548 (ADR-0051, D8): ventana del visor de consumo de IA, en meses (entero 1..24; vacío = 3). Fuera de la
  // ventana no hay lectura: el detalle responde 404 y la búsqueda 400 `fuera_de_ventana`.
  IA_CONSUMO_VISOR_VENTANA_MESES: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(24).default(3)),
  // Épica #14548 (ADR-0051, bloque B): filas máximas de una exportación CSV del visor (entero 1..20 000; vacío = 2 000,
  // `TOPE_EXPORT_POR_DEFECTO` de shared-types). Por encima, 422 `export_demasiado_grande` y no se escribe el fichero.
  IA_CONSUMO_EXPORT_MAX_FILAS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(20000).default(2000)),
  // Épica #14911 (ADR-0061, PR b): informes a clientes. Prefijo de los PDF en el bucket de `services/storage.ts` (sin
  // barra final: la pone `uploadEntityDocument`) y tope de un render HTML → PDF con Chromium. El tope de la IA es fijo
  // (25 s, N2): IA + render caben en los 90 s del cliente web.
  INFORMES_S3_PREFIX: z.preprocess(vacioComoAusente, z.string().regex(/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/).default('informes')),
  INFORMES_RENDER_TIMEOUT_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(2000).max(60_000).default(20_000)),
  // Épica #14911 (PR c1, §4.4): cron de Informes (cortes programados, reintentos del outbox y retención de 12 meses).
  // Apagado por defecto: solo `true`/`1` lo enciende. El drenaje inmediato tras «Enviar» no depende de la puerta.
  INFORMES_CRON: z.string().optional().transform((v) => v === 'true' || v === '1'),
  INFORMES_CRON_TICK_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(10_000).max(3_600_000).default(60_000)),
  // ── Ingesta de comprobantes desde Outlook (Épica #15147, ADR-0066) ───────────────────────────────────────────────
  // Todas OPCIONALES: sin ellas el módulo responde 503 al conectar y nada más cae (el boot no las exige). El secreto de
  // la app de Entra y la llave viven en el gestor de secretos del ambiente (flit-gitops), nunca en el repo.
  // El id de aplicación, el tenant y el interruptor de la ingesta YA NO son del ambiente: los captura un administrador en
  // pantalla y viven en `flito_outlook_config` (0381). Si el ambiente aún trae OUTLOOK_CLIENT_ID / OUTLOOK_TENANT_ID /
  // OUTLOOK_INGESTA_CRON, se IGNORAN (este esquema no los declara).
  OUTLOOK_CLIENT_SECRET: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  /** URL exacta registrada en Entra: `https://<api>/api/flito/outlook/oauth/callback`. */
  OUTLOOK_REDIRECT_URI: z.preprocess(vacioComoAusente, z.string().url().optional()),
  /** Llave AES-256-GCM dedicada del refresh token (64 hex). Sin derivación de respaldo en desarrollo. */
  OUTLOOK_ENC_KEY: z.preprocess(
    vacioComoAusente,
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'OUTLOOK_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  ),
  // Latido del cron de la ingesta (el interruptor vive en BD, `flito_outlook_config.ingesta_activa`).
  OUTLOOK_INGESTA_TICK_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(10_000).max(3_600_000).default(60_000)),
  // ── Catálogo de Drives de secretarías (Épica #15149, ADR-0067) ─────────────────────────────────────────────────────
  // Todas OPCIONALES y SIN valores por defecto sensibles: sin ellas OneDrive con identidad FLITO responde 503 al probar o procesar
  // y nada más cae. Los secretos viven en el gestor de secretos del ambiente (flit-gitops), nunca en el repo ni por carpeta.
  /** App Entra «Files» (permisos de APLICACIÓN), distinta de la de Outlook. */
  ONEDRIVE_CLIENT_ID: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  ONEDRIVE_CLIENT_SECRET: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  ONEDRIVE_TENANT_ID: z.preprocess(vacioComoAusente, z.string().min(1).optional()),
  /** Llave AES-256-GCM dedicada de las credenciales propias por conexión (64 hex). Sin derivación de respaldo en desarrollo. */
  DRIVES_ENC_KEY: z.preprocess(
    vacioComoAusente,
    z.string().regex(/^[0-9a-fA-F]{64}$/, 'DRIVES_ENC_KEY debe ser 64 hex chars (32 bytes)').optional(),
  ),
  // Kill-switch positivo del cron multi-conexión (bloque 2): apagado salvo `true`/`1`. No sustituye el switch por fila.
  DRIVES_SECRETARIAS_CRON: z.string().optional().transform((v) => v === 'true' || v === '1'),
  DRIVES_SECRETARIAS_TICK_MS: z.preprocess(vacioComoAusente, z.coerce.number().int().min(10_000).max(3_600_000).default(60_000)),
}).superRefine((data, ctx) => {
  // Feature #13978 (ADR-0034 D2): etapa estática de las llaves PII. La de arranque, con BD, está en
  // `modules/privacy/rotacion/comprobar-llaves.ts`. `process.env` porque el esquema descarta `PII_ENC_KEY_V<n>`.
  for (const problema of validarLlavesPii(data.PII_ENC_KEY, data.PII_ENC_KEY_CURRENT_VERSION)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [problema.variable], message: problema.mensaje });
  }
  // HU #13803 (P9-1): el cliente simulado de FLIT - SOPORTE no puede arrancar en PDN. Desde HU #13913
  // una producción sin DEPLOY_ENVIRONMENT se asume PDN, así que tampoco admite el simulado.
  if (data.DRFLIT_ADO_MODO === 'simulado' && data.DEPLOY_ENVIRONMENT === 'PDN') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DRFLIT_ADO_MODO'],
      message: 'DRFLIT_ADO_MODO=simulado no está permitido con DEPLOY_ENVIRONMENT=PDN',
    });
  }
  if (data.DRFLIT_ADO_MODO === 'simulado' && data.NODE_ENV === 'production' && !data.DEPLOY_ENVIRONMENT) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DRFLIT_ADO_MODO'],
      message: 'DRFLIT_ADO_MODO=simulado no está permitido en producción sin DEPLOY_ENVIRONMENT: ausente se asume PDN; declare DEV o QA',
    });
  }
  // Bloquea CORS_ORIGIN='*' en producción (XSS cross-origin).
  if (data.NODE_ENV === 'production' && data.FLIT2_SYNC_ADAPTER === 'fake') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['FLIT2_SYNC_ADAPTER'],
      message: 'FLIT2_SYNC_ADAPTER=fake no está permitido en producción',
    });
  }
  if (data.NODE_ENV === 'production') {
    const origins = data.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    if (origins.includes('*')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGIN'],
        message: 'CORS_ORIGIN no puede ser "*" en producción',
      });
    }
    for (const o of origins) {
      if (o !== '*' && !/^https?:\/\//.test(o)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGIN'],
          message: `CORS_ORIGIN inválido en producción: "${o}" (debe ser URL https://...)`,
        });
      }
    }
  }
});

export const env = envSchema.parse(process.env);

// Lista parseada de orígenes permitidos (consumida por app.ts CORS).
export const corsOrigins: string[] = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);

// Destinatarios PESV parseados. Vacío → consumidor cae a admins de BD.
export const pesvAlertRecipients: string[] = (env.PESV_ALERT_RECIPIENTS ?? '')
  .split(',').map((e) => e.trim()).filter((e) => e && e.includes('@'));

// Destinatarios LAFT/Compliance parseados. Compartido entre F3 (RTE breach) y F4
// (ROS SLA cron). Mismo contrato que PESV: si está vacío, los consumidores loguean
// y siguen — no es un email transaccional crítico. La obligación legal queda cubierta
// por el reporte WORM. Política PO: NO setear emails por defecto.
export const laftComplianceRecipients: string[] = (env.LAFT_COMPLIANCE_RECIPIENTS ?? '')
  .split(',').map((e) => e.trim()).filter((e) => e && e.includes('@'));
