// Épica #15147 (ADR-0066) — Ingesta automática de comprobantes desde Outlook (PR 1: conexión OAuth y remitentes).
// Contrato HTTP de `/api/flito/outlook`; cada ruta exige su función (`exigirFuncion`), salvo `POST /oauth/arrancar` y `GET /oauth/callback`,
// navegaciones sin JWT: el callback autentica por el `state` de `POST /oauth/iniciar` más la cookie que puso `arrancar`.
// Diseño: docs/diseno/epica-15147-ingesta-outlook-comprobantes.md.
//
// Ley 1581: ningún token (access ni refresh) sale del API ni entra en un DTO. El buzón (`mailbox`) y los remitentes son
// cuasi-PII: viajan en el cuerpo (nunca en URL ni en query) y su lectura ajena deja registro en `pii_access_log`.

// ── Funciones (operaciones del árbol de permisos; ítem `pagina.flito_comprobantes_outlook`) ───────────────────────
/** `GET /conexion` y `GET /remitentes` (lo propio). */
export const FUNCION_OUTLOOK_VER = 'outlook_ingesta.conexion.ver';
/** `POST /oauth/iniciar`. */
export const FUNCION_OUTLOOK_CONECTAR = 'outlook_ingesta.conexion.conectar';
/** `POST /desconectar`. */
export const FUNCION_OUTLOOK_DESCONECTAR = 'outlook_ingesta.conexion.desconectar';
/** `PATCH /conexion` y `PUT /remitentes` (lo propio). */
export const FUNCION_OUTLOOK_EDITAR_PROPIA = 'outlook_ingesta.conexion.editar_propia';
/** `GET /admin/conexiones` y `PUT /admin/conexiones/:id/remitentes` (de otros usuarios). */
export const FUNCION_OUTLOOK_EDITAR_AJENA = 'outlook_ingesta.conexion.editar_ajena';
/** `GET` y `PUT /config`: la configuración GLOBAL de la instalación (app de Entra e interruptor de la ingesta). */
export const FUNCION_OUTLOOK_CONFIGURAR = 'outlook_ingesta.config.configurar';

// ── Conexión ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * `activa`: el cron la lee. `pausada_auth`: Entra rechazó el refresh (revocado/vencido); hay que reconectar, la UI
 * lo avisa de forma persistente (sin correo). `desconectada`: sin tokens guardados.
 */
export const ESTADOS_CONEXION_OUTLOOK = ['activa', 'pausada_auth', 'desconectada'] as const;
export type EstadoConexionOutlook = (typeof ESTADOS_CONEXION_OUTLOOK)[number];

/** Frecuencia de lectura, en minutos: mínimo cerrado 5 (Zod + CHECK), techo un día, defecto 15. */
export const INTERVALO_OUTLOOK_MIN = 5;
export const INTERVALO_OUTLOOK_MAX = 1440;
export const INTERVALO_OUTLOOK_DEFECTO = 15;
/** Histórico que se lee al conectar; después, solo lo nuevo. */
export const HISTORICO_OUTLOOK_DIAS = 7;

/** Permisos que pide la autorización delegada. Solo lectura: no se mueve ni se borra correo. */
export const SCOPES_OUTLOOK = ['Mail.Read', 'offline_access', 'openid', 'profile'] as const;

export interface ConexionOutlookDto {
  id: string;
  estado: EstadoConexionOutlook;
  /** UPN/correo del buzón conectado; `null` si está desconectada. */
  mailbox: string | null;
  intervaloMinutos: number;
  /** Desde cuándo se lee en la primera pasada (`conectado_en − 7 días`). */
  historicoDesde: string | null;
  ultimaLecturaEn: string | null;
  /** Código corto sin PII (`invalid_grant`, …) cuando está `pausada_auth`. */
  ultimoErrorCodigo: string | null;
  conectadoEn: string | null;
  actualizadoEn: string;
}

/**
 * Estado de la configuración GLOBAL, sin valores: lo ve quien tiene `ver`, para pintar o deshabilitar «Conectar».
 * Jamás lleva el client id, el tenant ni nada de lo que vive solo en el ambiente.
 */
export interface EstadoEntornoOutlook {
  /** Hay client id y tenant guardados (los captura un administrador en la pantalla de configuración). */
  configurado: boolean;
  /** El ambiente tiene lo que NO se edita en pantalla (secreto, redirect y llave). `false` → conectar responde 503. */
  entornoCompleto: boolean;
  /** Interruptor de la ingesta automática (lo lee el latido en cada tick). */
  ingestaActiva: boolean;
  /** `configurado && entornoCompleto`: «Conectar» solo se habilita con `true`. */
  conectable: boolean;
}

/** `GET /conexion`: la conexión propia (o `conexion: null` si nunca conectó) y el estado global de la configuración. */
export interface RespuestaConexionOutlook { conexion: ConexionOutlookDto | null; entorno: EstadoEntornoOutlook }

// ── Configuración global (una por instalación/ambiente; función `outlook_ingesta.config.configurar`) ────────────────
/** Tenant «comodín» que Entra admite además del GUID o del dominio del tenant. */
export const TENANTS_COMODIN_OUTLOOK = ['common', 'organizations', 'consumers'] as const;
/** Largo máximo del tenant (dominio DNS). */
export const TENANT_OUTLOOK_MAX = 253;

/** `GET /config` y respuesta de `PUT /config`. Nunca lleva secreto, redirect ni llave. */
export interface ConfigGlobalOutlookDto {
  /** Id de aplicación (GUID) o `null` si aún no se captura. */
  clientId: string | null;
  /** GUID o dominio del tenant, o `common` / `organizations` / `consumers`; `null` si aún no se captura. */
  tenantId: string | null;
  ingestaActiva: boolean;
  /** Ver {@link EstadoEntornoOutlook.entornoCompleto}. */
  entornoCompleto: boolean;
  /** Conexiones con autorización guardada (`activa` o `pausada_auth`): cambiar client id o tenant las deja inservibles. */
  conexionesConAutorizacion: number;
  actualizadoEn: string | null;
  actualizadoPorId: number | null;
}

/** `PUT /config` (`.strict()`: rechaza cualquier otra clave, secretos incluidos). Reemplaza la configuración; idempotente. */
export interface GuardarConfigOutlookBody {
  clientId: string;
  tenantId: string;
  ingestaActiva: boolean;
}

/**
 * `POST /oauth/iniciar`: el navegador debe enviar un formulario `POST` a `url` (host del API, `…/oauth/arrancar`) con el
 * campo `boleto`. Ese salto pone la cookie que exige el callback y redirige a Microsoft.
 */
export interface RespuestaIniciarOauthOutlook { url: string; boleto: string }

/** `PATCH /conexion` (`.strict()`). */
export interface EditarConexionOutlookBody { intervaloMinutos?: number }

// ── Remitentes ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un remitente permitido: un correo exacto (`ana@proveedor.com`) o un dominio (`@proveedor.com`). Siempre en minúsculas. */
export interface RemitenteOutlookDto {
  id: string;
  patron: string;
  creadoEn: string;
}

export interface RespuestaRemitentesOutlook { remitentes: RemitenteOutlookDto[] }

/** Tope de patrones por conexión. */
export const REMITENTES_OUTLOOK_MAX = 100;
/** Largo máximo de un patrón (el de un correo, RFC 5321). */
export const PATRON_REMITENTE_OUTLOOK_MAX = 254;

/** `PUT /remitentes` y `PUT /admin/conexiones/:id/remitentes`: reemplaza la lista entera (`.strict()`). */
export interface GuardarRemitentesOutlookBody { patrones: string[] }

// ── Admin ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface ConexionAdminOutlookDto extends ConexionOutlookDto {
  usuarioId: number;
  usuarioNombre: string;
  remitentes: RemitenteOutlookDto[];
}

export const ADMIN_CONEXIONES_OUTLOOK_LIMITE_DEFECTO = 50;
export const ADMIN_CONEXIONES_OUTLOOK_LIMITE_MAX = 100;

/** `GET /admin/conexiones?limite=&desde=`. Sin tokens. */
export interface RespuestaAdminConexionesOutlook {
  conexiones: ConexionAdminOutlookDto[];
  total: number;
  limite: number;
  desde: number;
}

// ── Historial de correos procesados (`GET /historial`; función `ver`) ─────────────────────────────────────────────
/** Resultado de UN adjunto en el ledger de la ingesta (0392): el rechazo por el documento es definitivo (RN-OUT-9). */
export type ResultadoAdjuntoOutlook = 'cargado' | 'rechazado';
/** Resultado de un CORREO del historial: todos sus PDF cargados / todos rechazados / mezcla. */
export type ResultadoCorreoOutlook = 'cargado' | 'rechazado' | 'parcial';

/** Una fila = un correo (varios PDF del mismo mensaje se agrupan). Remitente y asunto son cuasi-PII. */
export interface HistorialCorreoOutlookDto {
  /** Id opaco del mensaje en Graph (agrupación). */
  mensajeId: string;
  /** ISO 8601 de la primera marca de proceso del mensaje. */
  fecha: string;
  /** Dirección del remitente; puede venir vacía en filas antiguas sin backfill. */
  remitente: string;
  asunto: string;
  /** Total de PDF del correo registrados (cargados + rechazados). */
  pdfs: number;
  /** `cargado` si todos entraron a la cola, `rechazado` si ninguno, `parcial` si hay de ambos. */
  resultado: ResultadoCorreoOutlook;
  /**
   * Motivos DISTINTOS de los PDF rechazados, ordenados (copy fijo sin PII, p. ej. «El archivo está dañado o cifrado»,
   * «No es un PDF válido»). Vacío si no hubo rechazos.
   */
  motivos: string[];
}

export const HISTORIAL_OUTLOOK_LIMITE_DEFECTO = 25;
export const HISTORIAL_OUTLOOK_LIMITE_MAX = 100;

/** `GET /historial?limite=&desde=`. Proyecta PII → `pii_access_log`. */
export interface RespuestaHistorialOutlook {
  items: HistorialCorreoOutlookDto[];
  total: number;
  limite: number;
  desde: number;
}

// ── Origen de la carga de un comprobante (columna `flito_comprobantes.origen_carga`; la escribe el PR 2) ────────────
export const ORIGEN_CARGA_COMPROBANTE = ['manual', 'correo'] as const;
export type OrigenCargaComprobante = (typeof ORIGEN_CARGA_COMPROBANTE)[number];
export const ORIGEN_CARGA_COMPROBANTE_LABEL: Readonly<Record<OrigenCargaComprobante, string>> = {
  manual: 'Carga manual',
  correo: 'Correo',
};

// ── Códigos de la redirección final del callback (`/flito/comprobantes/outlook?error=<código>`) ────────────────────
export const ERRORES_CALLBACK_OUTLOOK = [
  'no_configurado', 'state_invalido', 'acceso_denegado', 'intercambio_fallido', 'sin_refresh', 'buzon_ilegible',
] as const;
export type ErrorCallbackOutlook = (typeof ERRORES_CALLBACK_OUTLOOK)[number];
