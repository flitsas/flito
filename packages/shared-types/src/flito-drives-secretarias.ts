// Épica #15149 (ADR-0067) — Catálogo de Drives de secretarías (Google Drive y OneDrive). Contrato HTTP de
// `/api/flito/drives-secretarias`; cada ruta exige su función (`exigirFuncion`, ítem `pagina.flito_drives_secretarias`).
// Diseño: docs/diseno/epica-15149-catalogo-drives-secretarias.md.
//
// Ley 1581 / secretos: NINGÚN DTO de salida lleva credenciales. La conexión solo expone `tieneCredenciales`. Los cuerpos de
// alta con `credenciales_propias` llevan el secreto EN EL CUERPO (nunca en URL ni query) y el servidor lo cifra. Los
// DTOs de historial/detalle no llevan payload OCR ni PII cruda: la UI arma el enlace «Ver trámite» (`/flito/tramites?placa=…`).

// ── Funciones (operaciones del árbol de permisos; ítem `pagina.flito_drives_secretarias`) ─────────────────────────────
/** `GET /conexiones`. */
export const FUNCION_DRIVES_SECRETARIAS_VER = 'drives_secretarias.conexion.ver';
/** `POST /conexiones`, `PATCH /conexiones/:id`, `POST …/probar`, `POST …/resolver-enlace`, `POST …/desactivar`, `POST …/reactivar`, `PATCH …/automatico`. */
export const FUNCION_DRIVES_SECRETARIAS_GESTIONAR = 'drives_secretarias.conexion.gestionar';
/** `GET /conexiones/:id/archivos`. */
export const FUNCION_DRIVES_SECRETARIAS_LISTAR_ARCHIVOS = 'drives_secretarias.conexion.listar_archivos';
/** `GET /conexiones/:id/historial` y `GET /conexiones/:id/historial/:archivoId`. */
export const FUNCION_DRIVES_SECRETARIAS_VER_HISTORIAL = 'drives_secretarias.conexion.ver_historial';
/** `POST /conexiones/:id/procesar`. */
export const FUNCION_DRIVES_SECRETARIAS_PROCESAR = 'drives_secretarias.conexion.procesar';

// ── Constantes de dominio ─────────────────────────────────────────────────────────────────────────────────────────────
export const DRIVE_PROVEEDOR = ['google', 'onedrive'] as const;
export type DriveProveedor = (typeof DRIVE_PROVEEDOR)[number];

/** `identidad_flito`: identidad global de FLITO (SA Google / app Entra). `credenciales_propias`: las entrega la secretaría (ADR D12). */
export const DRIVE_MODO_ACCESO = ['identidad_flito', 'credenciales_propias'] as const;
export type DriveModoAcceso = (typeof DRIVE_MODO_ACCESO)[number];

export const DRIVE_ESTADO_CONEXION = ['activa', 'pausada', 'error_acceso', 'desactivada'] as const;
export type DriveEstadoConexion = (typeof DRIVE_ESTADO_CONEXION)[number];

export const DRIVE_ARCHIVO_ESTADO = ['procesando', 'completado', 'error', 'omitido'] as const;
export type DriveArchivoEstado = (typeof DRIVE_ARCHIVO_ESTADO)[number];

/** Lo que el OCR/clasificador decide de un PDF (ADR D10): no lo elige quien da de alta la conexión. */
export const DRIVE_CLASIFICACION = ['derechos', 'impuestos_suelto', 'impuestos_consolidado', 'desconocido'] as const;
export type DriveClasificacion = (typeof DRIVE_CLASIFICACION)[number];

/** Concepto de negocio al que se enruta un PDF ya clasificado. */
export const DRIVE_CONCEPTO = ['derechos', 'impuestos'] as const;
export type DriveConcepto = (typeof DRIVE_CONCEPTO)[number];

export const DRIVE_AUTO_MODO = ['hora_fija', 'intervalo'] as const;
export type DriveAutoModo = (typeof DRIVE_AUTO_MODO)[number];

/** Resultado de un trámite dentro de un archivo (D11). */
export const DRIVE_TRAMITE_RESULTADO = ['aplicado', 'duplicado', 'sin_coincidencia', 'omitido', 'error'] as const;
export type DriveTramiteResultado = (typeof DRIVE_TRAMITE_RESULTADO)[number];

export const DRIVE_AUTO_HORA_MIN = 0;
export const DRIVE_AUTO_HORA_MAX = 23;
/** Hora fija por defecto (Bogotá) al encender el automático. */
export const DRIVE_AUTO_HORA_DEFECTO = 9;
export const DRIVE_AUTO_INTERVALO_MIN = 15;
export const DRIVE_AUTO_INTERVALO_MAX = 1440;

export const DRIVE_ETIQUETA_MAX = 120;
export const DRIVE_HISTORIAL_LIMITE_DEFECTO = 50;
export const DRIVE_HISTORIAL_LIMITE_MAX = 200;
export const DRIVE_ARCHIVOS_LIMITE_DEFECTO = 100;
export const DRIVE_ARCHIVOS_LIMITE_MAX = 500;
/** Tope de PDFs que lista `probar`. */
export const DRIVE_PROBAR_MAX_ARCHIVOS = 20;

// ── Salida ────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface DriveConexionDto {
  id: string;
  etiqueta: string;
  organismoCodigo: string;
  proveedor: DriveProveedor;
  modoAcceso: DriveModoAcceso;
  /** `true` si hay credenciales propias guardadas (cifradas). El secreto NUNCA sale del API. */
  tieneCredenciales: boolean;
  estado: DriveEstadoConexion;
  googleFolderId: string | null;
  onedriveSiteId: string | null;
  onedriveDriveId: string | null;
  onedriveItemId: string | null;
  onedriveWebUrl: string | null;
  automatico: boolean;
  autoModo: DriveAutoModo | null;
  autoHora: number | null;
  autoIntervaloMinutos: number | null;
  /** `true` si el primer encendido ya marcó como vistos los PDF existentes. */
  autoArrancado: boolean;
  lastPollAt: string | null;
  lastErrorCode: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

export interface RespuestaConexionesDrive { conexiones: DriveConexionDto[] }

/** Un PDF de la carpeta, con sus marcas del ledger. */
export interface DriveArchivoDto {
  /** Id del proveedor (Google fileId / Graph itemId). */
  fileId: string;
  /** Id del asiento en el ledger (`DriveHistorialItemDto.id`), para abrir el detalle sin buscar en el historial; `null` si nunca se procesó ni se marcó visto. */
  archivoId: string | null;
  nombre: string;
  tamanoBytes: number | null;
  modificadoEn: string | null;
  modificadoPor: string | null;
  procesado: boolean;
  omitido: boolean;
  estado: DriveArchivoEstado | null;
}

export interface RespuestaArchivosDrive { archivos: DriveArchivoDto[]; total: number }

/** Un trámite asociado a un archivo (D11). Sin PII cruda ni payload OCR. */
export interface DriveTramiteArchivoDto {
  placa: string | null;
  flitId: string | null;
  concepto: DriveConcepto;
  resultado: DriveTramiteResultado;
}

/** Fila del historial (ledger). */
export interface DriveHistorialItemDto {
  id: string;
  fileId: string;
  nombreArchivo: string | null;
  estado: DriveArchivoEstado;
  concepto: DriveConcepto | null;
  clasificacion: DriveClasificacion | null;
  tamanoBytes: number | null;
  numTramites: number;
  modificadoPor: string | null;
  driveModificadoEn: string | null;
  creadoEn: string;
}

export interface RespuestaHistorialDrive { items: DriveHistorialItemDto[]; total: number }

/** Detalle de un archivo con sus trámites (modal D11). */
export interface DriveArchivoDetalleDto extends DriveHistorialItemDto {
  /** Resumen de conteos sin PII (`resultado_resumen`). */
  resumen: Record<string, number> | null;
  /** Mensaje de error ya saneado (nunca el cuerpo crudo del proveedor). */
  error: string | null;
  tramites: DriveTramiteArchivoDto[];
}

export interface DriveProbarResultadoDto {
  ok: boolean;
  /** PDFs vistos (hasta {@link DRIVE_PROBAR_MAX_ARCHIVOS}). */
  archivosPdf: number;
  /** Nombres de ejemplo (cuasi-identificadores: no se loguean). */
  muestra: string[];
  /** Código corto de fallo, sin PII ni cuerpo del proveedor. */
  errorCodigo: string | null;
  /** Mensaje apto para el usuario. */
  detalle: string | null;
}

export interface DriveResolverEnlaceResultadoDto {
  siteId: string | null;
  driveId: string;
  itemId: string;
  nombre: string | null;
  webUrl: string;
}

export interface DriveProcesarResultadoDto {
  archivoId: string;
  estado: DriveArchivoEstado;
  clasificacion: DriveClasificacion | null;
  numTramites: number;
}

// ── Entrada ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Credenciales propias de OneDrive/SharePoint (app-only de la secretaría). */
export interface DriveCredencialesOnedriveBody {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

/** Campos comunes del alta. `organismoCodigo` es DIVIPOLA (5 dígitos). */
interface DriveAltaBase {
  etiqueta: string;
  organismoCodigo: string;
}

export interface DriveAltaGoogleIdentidadBody extends DriveAltaBase {
  proveedor: 'google';
  modoAcceso: 'identidad_flito';
  googleFolderId: string;
}
export interface DriveAltaGooglePropiasBody extends DriveAltaBase {
  proveedor: 'google';
  modoAcceso: 'credenciales_propias';
  googleFolderId: string;
  /** JSON COMPLETO de la cuenta de servicio, como string (`type=service_account`, `client_email`, `private_key`). */
  credencialesJson: string;
}
export interface DriveAltaOnedriveIdentidadBody extends DriveAltaBase {
  proveedor: 'onedrive';
  modoAcceso: 'identidad_flito';
  onedriveSiteId?: string | null;
  onedriveDriveId: string;
  onedriveItemId: string;
  onedriveWebUrl?: string | null;
}
export interface DriveAltaOnedrivePropiasBody extends DriveAltaBase {
  proveedor: 'onedrive';
  modoAcceso: 'credenciales_propias';
  onedriveSiteId?: string | null;
  onedriveDriveId: string;
  onedriveItemId: string;
  onedriveWebUrl?: string | null;
  credenciales: DriveCredencialesOnedriveBody;
}

export type CrearConexionDriveBody =
  | DriveAltaGoogleIdentidadBody
  | DriveAltaGooglePropiasBody
  | DriveAltaOnedriveIdentidadBody
  | DriveAltaOnedrivePropiasBody;

/**
 * Edición parcial. El proveedor y el modo de acceso NO cambian (se crea otra fila). `credenciales*` reemplaza (rota)
 * el secreto guardado; omitirlo lo conserva.
 */
export interface EditarConexionDriveBody {
  etiqueta?: string;
  organismoCodigo?: string;
  /** Solo `activa` | `pausada`; `error_acceso` lo pone el sistema; `desactivada` va por `POST …/desactivar`. */
  estado?: 'activa' | 'pausada';
  googleFolderId?: string;
  onedriveSiteId?: string | null;
  onedriveDriveId?: string;
  onedriveItemId?: string;
  onedriveWebUrl?: string | null;
  credencialesJson?: string;
  credenciales?: DriveCredencialesOnedriveBody;
}

export interface ResolverEnlaceDriveBody {
  url: string;
  /** Opcional: app-only de la secretaría para resolver ANTES de guardar. Si falta → identidad FLITO global. */
  credenciales?: DriveCredencialesOnedriveBody;
}

export interface AutomaticoDriveBody {
  automatico: boolean;
  /** Obligatorios si `automatico` es `true`. */
  modo?: DriveAutoModo;
  /** 0–23 (Bogotá), si `modo = hora_fija`. */
  hora?: number;
  /** 15–1440, si `modo = intervalo`. */
  intervaloMinutos?: number;
}

export interface ProcesarArchivoDriveBody {
  fileId: string;
  /** Fuerza el enrutamiento; omitido = lo decide el clasificador. */
  concepto?: DriveConcepto;
}
