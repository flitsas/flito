// Épica #15021 (ADR-0062) — Logística administrada: la recogida del día. Contrato de `/api/flito/logistica/recogida`
// (diseño §7.1 y §11). Bloque 1: «Hoy», envíos con su mensajero, OT, devoluciones, lote, parámetros y festivos. El
// bloque 2 («Mi ruta») suma aquí sus DTO cuando llegue su F0.
//
// Módulo PURO (sin zod ni side-effects): lo consumen API y web. Los esquemas Zod viven en la ruta.
//
// PII (Ley 1581, regla 14): ningún DTO lleva datos del propietario. Las listas de los errores llevan SOLO ids opacos
// (`tramiteId`, `tipoDocumento`, `proveedorLogisticaId`): la UI pone los nombres con lo que ya tiene en pantalla. La placa
// viaja en el cuerpo de la respuesta de «Hoy» (como en la consola), nunca en una URL ni en una query.
//
// Errores: la forma del módulo (`ejecutar` de la ruta) es `{ error, codigo, detalle? }`; las listas van en `detalle`.

// ── Llaves y catálogos ──────────────────────────────────────────────────────────────────────────────────────────────

/** Documentos que entran en la recogida: la LT y, si el tipo de trámite lo pide (parámetros, Q1), la placa. */
export const TIPOS_DOCUMENTO_RECOGIDA = ['licencia_transito', 'placa'] as const;
export type TipoDocumentoRecogida = (typeof TIPOS_DOCUMENTO_RECOGIDA)[number];

/** Llave de un documento esperado: `(tramiteId, tipoDocumento)` vale antes y después de materializarlo. */
export interface LlaveDocumento {
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
}

/** Topes del contrato (los valida el servidor; la UI los usa para no mandar de más). */
export const MAX_DOCUMENTOS_POR_PETICION_RECOGIDA = 500;
export const MAX_ASIGNACIONES_POR_ENVIO = 100;
export const MAX_MOTIVO_RECOGIDA = 300;

/** Situación de un documento en «Hoy» (§3.5). Se evalúan en orden y gana la primera que aplica. */
export const SITUACIONES_HOY = ['por_enviar', 'en_ot', 'por_correo', 'in_house', 'bloqueado'] as const;
export type SituacionHoy = (typeof SITUACIONES_HOY)[number];

/** Por qué un documento está `bloqueado` (§3.5): sin organismo, o compañía encendida sin proveedor [SIN-PROVEEDOR]. */
export const BLOQUEOS_HOY = ['sin_organismo', 'sin_proveedor'] as const;
export type BloqueoHoy = (typeof BLOQUEOS_HOY)[number];

/** Exclusión viva de un documento: «Lo gestiona el cliente» (in-house) o «Llega por correo a FLIT». */
export const TIPOS_EXCLUSION_RECOGIDA = ['in_house', 'por_correo'] as const;
export type TipoExclusionRecogida = (typeof TIPOS_EXCLUSION_RECOGIDA)[number];

/** Una recogida es un ENVÍO. `anulada` = todas sus OT quedaron `liberada` por devoluciones; su número no se reutiliza. */
export const ESTADOS_RECOGIDA = ['enviada', 'anulada'] as const;
export type EstadoRecogida = (typeof ESTADOS_RECOGIDA)[number];

/** OT = organismo × proveedor dentro de un envío: `enviada` → `iniciada` → `cerrada` | `liberada`. */
export const ESTADOS_OT_RECOGIDA = ['enviada', 'iniciada', 'cerrada', 'liberada'] as const;
export type EstadoOtRecogida = (typeof ESTADOS_OT_RECOGIDA)[number];

/** Ítem = un documento dentro de una OT. El `devuelto` no se borra: queda como traza. */
export const ESTADOS_ITEM_RECOGIDA = ['esperado', 'recogido', 'no_estaba', 'devuelto', 'reubicado'] as const;
export type EstadoItemRecogida = (typeof ESTADOS_ITEM_RECOGIDA)[number];

/** Lote de la depuración del histórico (P-B, migración 0361). «Hoy» y la consola excluyen los cierres vivos. */
export const LOTE_DEPURACION_RECOGIDA = 'depuracion-epica-15021';

// ── «Hoy» ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ExclusionHoyDto {
  tipo: TipoExclusionRecogida;
  motivo: string;
  creadaEn: string;
  creadaPorNombre: string;
}

/** La OT en la que está el documento (situación `en_ot`). */
export interface OtDeDocumentoHoyDto {
  id: string;
  recogidaId: string;
  recogidaNumero: number;
  enviadaEn: string;
  estado: EstadoOtRecogida;
  mensajeroNombre: string;
}

/** Una fila por documento esperado. Sin propietario. */
export interface DocumentoHoyDto {
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
  /** NULL mientras el documento no se ha materializado (se materializa al primer toque). */
  documentoId: string | null;
  idFlit: string;
  placa: string | null;
  tipoTramite: string | null;
  companiaId: number;
  companiaNombre: string;
  organismoCodigo: string | null;
  organismoNombre: string | null;
  /** Proveedor VIGENTE de la compañía: la modal del envío lo usa para detectar los conflictos. */
  proveedorLogisticaId: string | null;
  proveedorNombre: string | null;
  tramiteCreadoEn: string;
  /** Entrada a la logística [P-C]. */
  entroEn: string;
  /** Días hábiles desde la entrada (D4). No se reinicia con «No estaba» ni con una devolución. */
  dias: number;
  alerta: boolean;
  situacion: SituacionHoy;
  bloqueo?: BloqueoHoy;
  exclusion?: ExclusionHoyDto;
  ot?: OtDeDocumentoHoyDto;
}

/**
 * Cifras de «Hoy». Un documento devuelto cuenta en `porEnviar`, no en `enOt`. `recogidasHoy` cuenta solo las `enviada`.
 */
export interface CifrasHoyDto {
  porEnviar: number;
  enOt: number;
  porCorreo: number;
  inHouse: number;
  bloqueados: number;
  conAlerta: number;
  otsAbiertas: number;
  recogidasHoy: number;
}

/**
 * Tarjeta de una recogida. `documentos` = los vigentes (siguen en sus OT); `devueltos` = los que Operaciones devolvió;
 * `ots` = cuántas tiene. Se calculan de los ítems (la columna `documentos` de la recogida es lo que mandó y no baja).
 */
export interface RecogidaResumenDto {
  id: string;
  numero: number;
  estado: EstadoRecogida;
  enviadaEn: string;
  enviadaPorNombre: string;
  documentos: number;
  devueltos: number;
  ots: number;
}

export interface ProveedorRefDto {
  id: string;
  nombre: string;
}

export interface MensajeroRefDto {
  id: number;
  nombre: string;
}

export interface CifrasOtDto {
  esperados: number;
  recogidos: number;
  noEstaba: number;
  devueltos: number;
}

export interface OtRecogidaDto {
  id: string;
  recogidaId: string;
  recogidaNumero: number;
  enviadaEn: string;
  organismoCodigo: string;
  organismoNombre: string;
  proveedor: ProveedorRefDto;
  mensajero: MensajeroRefDto;
  asignadoPorNombre: string;
  asignadoEn: string;
  estado: EstadoOtRecogida;
  iniciadaEn: string | null;
  diasAbierta: number;
  alerta: boolean;
  /** Concurrencia optimista: se manda en `CambiarMensajeroCuerpo`. */
  version: number;
  cifras: CifrasOtDto;
}

export interface FacetasHoyDto {
  companias: Array<{ id: number; nombre: string; total: number }>;
  pares: Array<{ organismoCodigo: string; organismoNombre: string; proveedorLogisticaId: string; proveedorNombre: string; total: number }>;
  ots: Array<{ id: string; enviadaEn: string; organismoNombre: string; proveedorNombre: string; mensajeroNombre: string; total: number }>;
  organismos: Array<{ codigo: string; nombre: string; total: number }>;
  tiposDocumento: Array<{ tipo: TipoDocumentoRecogida; total: number }>;
}

/** `GET /hoy` (no-store) y `POST /hoy/buscar`. */
export interface HoyRecogidaDto {
  /** Hoy en hora de Bogotá, `AAAA-MM-DD`. */
  hoy: string;
  esDiaHabil: boolean;
  generadoEn: string;
  /** El pool superó el tope: la UI pasa a `POST …/recogida/hoy/buscar` con filtros. */
  truncado: boolean;
  total: number;
  cifras: CifrasHoyDto;
  documentos: DocumentoHoyDto[];
  /** Las de hoy (también las anuladas) y las de días anteriores que siguen con una OT abierta. */
  recogidas: RecogidaResumenDto[];
  /** Las `enviada` e `iniciada` de cualquier día, y las cerradas o liberadas hoy. */
  ots: OtRecogidaDto[];
  facetas: FacetasHoyDto;
  parametros: ParametrosRecogidaDto;
}

/** `POST /hoy/buscar` (body `.strict()`). Todos opcionales; se combinan con AND. Nada de esto viaja en la URL. */
export interface FiltrosHoyCuerpo {
  companiaIds?: number[];
  /** «OT» por organismo × proveedor. */
  pares?: Array<{ organismoCodigo: string; proveedorLogisticaId: string }>;
  /** Una OT concreta de un envío. */
  otIds?: string[];
  organismos?: string[];
  tiposDocumento?: TipoDocumentoRecogida[];
  /** `AAAA-MM-DD`. */
  tramiteCreadoDesde?: string;
  /** `AAAA-MM-DD`. */
  tramiteCreadoHasta?: string;
  conAlerta?: boolean;
  /** Con `in_house`, trae todos los in-house vivos, sin la ventana de 30 días de la lectura sin filtro. */
  situaciones?: SituacionHoy[];
}

// ── Mensajeros, envío y cambio de mensajero ─────────────────────────────────────────────────────────────────────────

/** `GET /proveedores/:proveedorId/mensajeros`: solo los de ese proveedor (D1), sin los de FLITO (regla de las 17:40). */
export interface MensajerosProveedorDto {
  proveedor: ProveedorRefDto;
  mensajeros: MensajeroRefDto[];
  /** El último mensajero usado con ese proveedor (cuenta los cambios D2), para preseleccionarlo. */
  ultimo: { id: number; usadoEn: string } | null;
}

/** Una asignación por OT del envío (organismo × proveedor), explícita. El servidor no completa asignaciones. */
export interface AsignacionOtCuerpo {
  organismoCodigo: string;
  proveedorLogisticaId: string;
  mensajeroId: number;
}

/** `POST /envios` (body `.strict()`, `Idempotency-Key`). Todo o nada. */
export interface EnvioCuerpo {
  /** 1..500; los duplicados se quitan en el servidor. */
  documentos: LlaveDocumento[];
  /** 1..100; cada par organismo × proveedor una sola vez (si no, 400). */
  asignaciones: AsignacionOtCuerpo[];
}

/** 201 del envío. No lleva `omitidos`: el envío es todo o nada. */
export interface EnvioRecogidaDto {
  recogidaId: string;
  numero: number;
  enviadaEn: string;
  enviados: number;
  ots: OtRecogidaDto[];
}

/** Motivo del 409 `DOCUMENTOS_NO_ENVIABLES`. */
export const MOTIVOS_NO_ENVIABLE = ['en_ot', 'ya_excluido', 'organismo_fuera_de_ruta', 'bloqueado', 'sin_datos', 'no_pendiente'] as const;
export type MotivoNoEnviable = (typeof MOTIVOS_NO_ENVIABLE)[number];

export interface DocumentoNoEnviable extends LlaveDocumento {
  motivo: MotivoNoEnviable;
}

/** Documento cuya OT lleva un mensajero que no es del proveedor vigente de su compañía (o sin asignación). */
export interface DocumentoConflictoProveedor extends LlaveDocumento {
  proveedorLogisticaId: string;
}

/**
 * Códigos del envío, para que la UI los distinga sin comparar textos. Orden de evaluación: 400 →
 * 422 `MENSAJERO_NO_ASIGNABLE` → 409 `DOCUMENTOS_NO_ENVIABLES` → 422 `MENSAJERO_DE_OTRO_PROVEEDOR`.
 */
export const CODIGOS_ERROR_ENVIO = ['DOCUMENTOS_NO_ENVIABLES', 'MENSAJERO_DE_OTRO_PROVEEDOR', 'MENSAJERO_NO_ASIGNABLE'] as const;
export type CodigoErrorEnvio = (typeof CODIGOS_ERROR_ENVIO)[number];

/** 409 del envío. */
export interface ErrorDocumentosNoEnviablesDto {
  error: string;
  codigo: 'DOCUMENTOS_NO_ENVIABLES';
  detalle: { documentos: DocumentoNoEnviable[] };
}

/** 422 del envío (con lista) y del cambio de mensajero (sin lista). */
export interface ErrorMensajeroDeOtroProveedorDto {
  error: string;
  codigo: 'MENSAJERO_DE_OTRO_PROVEEDOR';
  detalle?: { documentos: DocumentoConflictoProveedor[] };
}

/** `PUT /ots/:otId/mensajero` (D2): cambia el mensajero mientras la OT siga `enviada`. */
export interface CambiarMensajeroCuerpo {
  mensajeroId: number;
  version: number;
}

/**
 * Los 409 de una OT (cambio de mensajero y «Liberar OT»): `VERSION_OT` = otra persona la cambió (recargar);
 * `OT_INICIADA` = el mensajero ya la empezó; `OT_CERRADA` / `OT_LIBERADA` = ya no admite cambios.
 */
export const CODIGOS_ERROR_OT_RECOGIDA = ['VERSION_OT', 'OT_INICIADA', 'OT_CERRADA', 'OT_LIBERADA'] as const;
export type CodigoErrorOtRecogida = (typeof CODIGOS_ERROR_OT_RECOGIDA)[number];

// ── Devolución (D2) ─────────────────────────────────────────────────────────────────────────────────────────────────

/** `POST /devoluciones` (body `.strict()`): saca documentos de OT `enviada` y los devuelve a pendientes. Todo o nada. */
export interface DevolucionCuerpo {
  /** 1..500; los duplicados se quitan en el servidor. */
  documentos: LlaveDocumento[];
  /** `trim`, 1..300. Opcional en la devolución suelta. */
  motivo?: string;
}

/** `POST /ots/:otId/liberar`: devuelve todos los documentos vigentes de la OT. El motivo es obligatorio. */
export interface LiberarOtCuerpo {
  motivo: string;
}

/** Respuesta de la devolución y de «Liberar OT». Las OT que quedaron sin documentos y las recogidas anuladas. */
export interface DevolucionDto {
  devueltos: number;
  otsLiberadas: string[];
  recogidasAnuladas: string[];
}

export const MOTIVOS_NO_DEVOLVIBLE = ['ot_iniciada', 'ot_cerrada', 'no_en_ot'] as const;
export type MotivoNoDevolvible = (typeof MOTIVOS_NO_DEVOLVIBLE)[number];

export interface DocumentoNoDevolvible extends LlaveDocumento {
  motivo: MotivoNoDevolvible;
}

export const CODIGOS_ERROR_DEVOLUCION = ['DOCUMENTOS_NO_DEVOLVIBLES'] as const;
export type CodigoErrorDevolucion = (typeof CODIGOS_ERROR_DEVOLUCION)[number];

/** 409 de la devolución. */
export interface ErrorDocumentosNoDevolviblesDto {
  error: string;
  codigo: 'DOCUMENTOS_NO_DEVOLVIBLES';
  detalle: { documentos: DocumentoNoDevolvible[] };
}

// ── Acciones en lote (§3.7) ─────────────────────────────────────────────────────────────────────────────────────────

/** `volver_a_pendientes` es el nombre del contrato; la etiqueta de la UI la fija la maqueta. */
export const ACCIONES_DOCUMENTOS_RECOGIDA = ['in_house', 'por_correo', 'volver_a_pendientes'] as const;
export type AccionDocumentosRecogida = (typeof ACCIONES_DOCUMENTOS_RECOGIDA)[number];

/** `POST /documentos/acciones` (body `.strict()`). */
export interface AccionDocumentosCuerpo {
  accion: AccionDocumentosRecogida;
  /** 1..500; los duplicados se quitan en el servidor. */
  documentos: LlaveDocumento[];
  /** `trim`, 1..300. Obligatorio en `in_house` y `por_correo` (si falta, 400 `MOTIVO_REQUERIDO`). */
  motivo?: string;
}

/** Por qué el lote no aplicó a un documento (solo del lote). */
export const MOTIVOS_OMISION_RECOGIDA = ['no_pendiente', 'ya_excluido', 'sin_exclusion', 'en_ot', 'sin_datos', 'organismo_fuera_de_ruta'] as const;
export type MotivoOmision = (typeof MOTIVOS_OMISION_RECOGIDA)[number];

export interface DocumentoOmitido extends LlaveDocumento {
  motivo: MotivoOmision;
}

/** 200 del lote: se aplica lo que se puede y lo demás vuelve como omitido (ADR-0062 L1). */
export interface AccionDocumentosRespuesta {
  aplicados: number;
  omitidos: DocumentoOmitido[];
}

/** 400 del lote sin motivo en `in_house` / `por_correo`, de «Liberar OT» y de reabrir un cierre histórico. */
export const CODIGO_MOTIVO_REQUERIDO = 'MOTIVO_REQUERIDO' as const;

// ── Parámetros, festivos, organismos en ruta y cierres históricos ───────────────────────────────────────────────────

export interface ParametrosRecogidaDto {
  /** D4: días hábiles sin recoger para la alerta. */
  diasAlertaSinRecoger: number;
  /** §14: días hábiles en FLIT para la alerta. */
  diasAlertaEnFlit: number;
  /** Q1: tipos de trámite que también llevan placa. Vacío = solo LT. */
  tiposTramiteConPlaca: string[];
  actualizadoEn: string;
  actualizadoPorNombre: string | null;
}

/** `PUT /parametros`. */
export interface ParametrosRecogidaCuerpo {
  diasAlertaSinRecoger: number;
  diasAlertaEnFlit: number;
  tiposTramiteConPlaca: string[];
}

/** Festivo (D4): no cuenta como día hábil. */
export interface FestivoDto {
  /** `AAAA-MM-DD`. */
  fecha: string;
  nombre: string;
  creadoEn: string;
  creadoPorNombre: string;
}

/** `POST /festivos`. */
export interface FestivoCuerpo {
  /** `AAAA-MM-DD`. */
  fecha: string;
  nombre: string;
}

/** `PUT /organismos/:codigo/en-ruta`. Sin exclusiones automáticas: el «por correo» de un organismo fuera de ruta es derivado. */
export interface OrganismoEnRutaCuerpo {
  enRuta: boolean;
}

export interface OrganismoEnRutaDto {
  codigo: string;
  enRuta: boolean;
}

/**
 * `GET /organismos`: los organismos ACTIVOS de `organismos_transito_config` con su bandera «en ruta de recogida», por
 * nombre (los que no tienen, al final, por código). Es la lectura de la pantalla de parámetros que cambia la bandera
 * con `PUT /organismos/:codigo/en-ruta`. Sin PII: códigos y nombres de organismos.
 */
export interface OrganismoRutaDto {
  codigo: string;
  /** El alias del organismo (`null` si no lo tiene: la UI muestra el código). */
  nombre: string | null;
  enRuta: boolean;
}

/** `POST /cierres-historicos/:tramiteId/reabrir`: el motivo es obligatorio (queda en `motivo_reversion`). */
export interface ReabrirCierreHistoricoCuerpo {
  motivo: string;
}

export interface ReabrirCierreHistoricoDto {
  reabierto: true;
}
