// Épica #15021 (ADR-0062) — Logística administrada: la recogida del día. Contrato de `/api/flito/logistica/recogida`
// (diseño §7.1 y §11). Bloque 1: «Hoy», envíos con su mensajero, OT, devoluciones, lote, parámetros y festivos.
// Bloque 2 (la ruta del mensajero, al final del archivo): paradas de «Mi ruta», marcar, extras, cierre de la OT con sus
// lotes, novedades y avance de la OT (delta docs/diseno/epica-15021-bloque2-ruta-delta.md, G1–G9).
//
// Módulo PURO (sin zod ni side-effects): lo consumen API y web. Los esquemas Zod viven en la ruta.
//
// PII (Ley 1581, regla 14): ningún DTO lleva datos del propietario. Las listas de los errores llevan SOLO ids opacos
// (`tramiteId`, `tipoDocumento`, `proveedorLogisticaId`): la UI pone los nombres con lo que ya tiene en pantalla. Única
// excepción: `VARIOS_TRAMITES` del muro de la cuenta, cuyos candidatos llevan la placa que se acaba de buscar. La placa
// viaja en el cuerpo de la respuesta de «Hoy» (como en la consola), nunca en una URL ni en una query.
//
// Errores: la forma del módulo (`ejecutar` de la ruta) es `{ error, codigo, detalle? }`; las listas van en `detalle`.

// ── Llaves y catálogos ──────────────────────────────────────────────────────────────────────────────────────────────

// [P-B5-2] Valor (no solo tipo): `flito-logistica-historial.ts` importa de aquí solo tipos, así que no hay ciclo en ejecución.
import { RE_PLACA_LOGISTICA } from './flito-logistica-historial.js';
import type { DocumentoRecogidaCatalogoDto } from './flito-logistica-documentos-catalogo.js';

/**
 * Épica #15055, B1a (ADR-0063): el tipo de un documento de recogida es la `clave` de su entrada en el catálogo
 * (`flito_logistica_documentos_catalogo`, `/api/flito/logistica/documentos-recogida`). FK por clave en la BD (0370).
 * El nombre que se muestra viaja en cada DTO como `nombreDocumento`.
 */
export type TipoDocumentoRecogida = string;
/** Las entradas del sistema: no se renombran ni se borran. */
export const CLAVES_DOCUMENTO_SISTEMA = ['licencia_transito', 'placa'] as const;
export type ClaveDocumentoSistema = (typeof CLAVES_DOCUMENTO_SISTEMA)[number];
/** Forma de una clave (el mismo CHECK de la 0370). Que esté activa lo valida el servidor. */
export const RE_CLAVE_DOCUMENTO = /^[a-z0-9_]{1,40}$/;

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
  /** Nombre del catálogo (ADR-0063). */
  nombreDocumento: string;
  /** `orden` del catálogo: el orden de los documentos de un mismo trámite. */
  ordenDocumento: number;
  /**
   * ADR-0063 (B1b): todas las claves que el trámite ya tiene (materializadas en cualquier estado, o virtuales de `D`).
   * El selector «+ documento» de «Mandar a recoger» no ofrece ninguna de ellas. Igual en todas las filas del trámite.
   */
  clavesTramite: TipoDocumentoRecogida[];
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
  /** ADR-0064 (B2): estado del trámite en FLIT. Opcional solo en el tipo mientras el pool no lo mande. */
  estadoFlit?: EstadoFlitCuenta;
  /** ADR-0064 (B2): entró por «Agregar a la cuenta», no por la regla de su compañía. Ausente = entró por la regla. */
  agregadaACuenta?: true;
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
  /** Bloque 2 (G9) [P11]: cuándo el mensajero cerró la OT. Con `estado`, `iniciadaEn` y `cifras` arma el avance de «Hoy». */
  cerradaEn: string | null;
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
  tiposDocumento: Array<{ tipo: TipoDocumentoRecogida; nombre: string; total: number }>;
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
  /**
   * ADR-0063 (B1b): entradas **activas** del catálogo, por `orden, nombre`, para el selector «+ documento» de cada trámite
   * en «Mandar a recoger». Lo que el operador suma viaja como una `LlaveDocumento` más en `EnvioCuerpo.documentos`.
   */
  catalogoDocumentos: DocumentoRecogidaCatalogoDto[];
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
  actualizadoEn: string;
  actualizadoPorNombre: string | null;
}

/** `PUT /parametros`. */
export interface ParametrosRecogidaCuerpo {
  diasAlertaSinRecoger: number;
  diasAlertaEnFlit: number;
  /**
   * @deprecated ADR-0063 (B1b): la placa ya no se agrega por tipo de trámite. El PUT lo **acepta e ignora** durante la
   * Épica #15055 para que una web vieja no reciba 422 en la ventana de despliegue; no lo envíe.
   */
  tiposTramiteConPlaca?: string[];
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

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Bloque 2 — La ruta del mensajero (delta docs/diseno/epica-15021-bloque2-ruta-delta.md, G1–G9).
//
// Rutas relativas a `/api/flito/logistica/recogida`, salvo `GET /api/flito/logistica/mi-ruta`. Ningún DTO de este bloque
// lleva propietario, cédula ni contacto del titular (no registran `logPiiAccess`, mismo criterio que «Hoy»); la placa
// viaja en el cuerpo, nunca en una URL. Las etiquetas `[Pn]` marcan la decisión cerrada de la que depende cada regla
// (delta §0), para ajustarlas con un grep.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

// ── Catálogos del bloque 2 ──────────────────────────────────────────────────────────────────────────────────────────

/** Estados VIVOS de un ítem en la parada: fuera `devuelto` (lo devolvió Operaciones) y `reubicado` (otro mensajero). */
export const ESTADOS_ITEM_PARADA = ['esperado', 'recogido', 'no_estaba'] as const;
export type EstadoItemParada = (typeof ESTADOS_ITEM_PARADA)[number];

/** Destino de un lote al cerrar la OT (G7). El defecto de cada compañía es `clients.logistica_destino` ('flit' al nacer). */
export const DESTINOS_LOGISTICA = ['cliente', 'flit'] as const;
export type DestinoLogistica = (typeof DESTINOS_LOGISTICA)[number];

/** De dónde salió el ítem: el envío de Operaciones o un extra del mensajero (G2). */
export const ORIGENES_ITEM_RECOGIDA = ['envio', 'extra'] as const;
export type OrigenItemRecogida = (typeof ORIGENES_ITEM_RECOGIDA)[number];

// ── G1 + G3: «Mi ruta» con paradas ──────────────────────────────────────────────────────────────────────────────────

/** La compañía de un documento de la parada, con su destino por defecto VIGENTE (G7). */
export interface CompaniaParadaDto {
  id: number;
  nombre: string;
  logisticaDestino: DestinoLogistica;
}

/** Un documento de la parada. Es también la respuesta de `POST /items/:itemId/marcar`. */
export interface ItemParadaDto {
  itemId: string;
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
  nombreDocumento: string;
  placa: string;
  compania: CompaniaParadaDto;
  estado: EstadoItemParada;
  origen: OrigenItemRecogida;
  marcadoEn: string | null;
}

/**
 * Una parada = una OT `enviada` o `iniciada` que el usuario ve (`otVisibleEnRuta`: las suyas; todas las del alcance si
 * opera ajenas). Dos OT del mismo organismo, de recogidas distintas, son dos paradas.
 */
export interface ParadaRutaDto {
  otId: string;
  recogida: { id: string; numero: number; enviadaEn: string };
  organismo: { codigo: string; nombre: string };
  /** Solo lo que deja ver `otVisibleEnRuta`. */
  estado: Extract<EstadoOtRecogida, 'enviada' | 'iniciada'>;
  iniciadaEn: string | null;
  /** La UI lo pinta solo a quien opera ajenas (S9). */
  mensajero: MensajeroRefDto;
  /** Ítems vivos, del envío y extras. */
  documentos: ItemParadaDto[];
  /** G2: los resultados de los extras de esta OT. */
  extras: ExtraParadaDto[];
}

/** Motivo elegible para «Pasar por FLIT» (G3): activo y sin `clave`. El del sistema no se elige a mano [P7]. */
export interface MotivoLlegadaRefDto {
  id: string;
  nombre: string;
}

/** Documento de una entrega de «Mi ruta». Sin cambios: mudado de `flito-logistica.consulta.ts` (que lo re-exporta). */
export interface RutaDocumento { id: string; placa: string | null; idFlit: string | null; numeroLt: string | null }

/**
 * Entrega de «Mi ruta» (G10; mudada de `flito-logistica.consulta.ts`, que la re-exporta): un acta `despachada` cuyo punto
 * no es el organismo. Épica #15021, B4-UI («Dónde entregar», UX B4 §7): dirección, municipio, indicaciones, nombre y
 * teléfono del contacto son la COPIA DEL ACTA (desde B4, la de la libreta o la ficha de la compañía al despachar), nunca la
 * libreta viva; ni el alias ni la cédula del contacto viajan. Son datos personales: `GET /mi-ruta` registra su lectura en
 * UNA fila de `pii_access_log` (las columnas que vinieron con valor, en `camposAccedidos`). El API los manda siempre
 * (`null` = el acta no lo tiene). La ruta guardada en el celular NO incluye las entregas, así que estos campos no quedan
 * en el almacenamiento del navegador (P8).
 */
export interface RutaEntrega {
  actaId: string; companiaNombre: string | null; direccionEntrega: string | null;
  direccionMunicipio: string | null; direccionIndicaciones: string | null;
  contactoNombre: string | null; contactoTelefono: string | null;
  documentos: RutaDocumento[];
  /** El `punto` del acta, expuesto como destino. El WHERE ya excluye `organismo`. */
  destino: 'cliente' | 'flit';
  trasladoId: string | null;
  /**
   * Épica #15021, N2 (G14): de dónde sale el tramo de la entrega («Desde FLIT» = `'flit'`); `null` = acta sin traslado.
   * Opcional solo en el tipo (el código de S1 compila sin él): `GET /mi-ruta` lo manda siempre (`completarRutaFlit`).
   */
  origen?: 'organismo' | 'flit' | null;
}

/**
 * Forma de `GET /mi-ruta` antes del bloque 2 (solo entregas), mudada de `flito-logistica.consulta.ts`. B2a quitó
 * `contactoNombre`; desde B4-UI vuelve en `RutaEntrega` con el resto de la copia del acta.
 */
export interface MiRuta { entregas: RutaEntrega[] }

/** `GET /api/flito/logistica/mi-ruta` (`no-store`) con el bloque 2: paradas, entregas y motivos elegibles. */
export interface MiRutaDto {
  /** [P8] «Su ruta de las …»: la hora que muestra la ruta guardada en el celular. */
  generadoEn: string;
  paradas: ParadaRutaDto[];
  /** Sin cambios (G10). */
  entregas: RutaEntrega[];
  /** G3. */
  motivosLlegada: MotivoLlegadaRefDto[];
  /**
   * Épica #15021, N2 (G14): «Recoger en FLIT y entregar», lista aparte (`entregas` sigue saliendo de actas `despachada`).
   * Opcional solo en el tipo: `GET /mi-ruta` la manda siempre. La caché offline de B2b no la guarda (lista explícita).
   */
  recogerEnFlit?: RecogerEnFlitDto[];
}

/**
 * Épica #15021, N2 (G14): una tarjeta «Recoger en FLIT y entregar». Un tramo `registrado` de FLIT al cliente programado
 * desde FLIT (`evento_origen = 'entrega_programada'`) cuya acta `generada` tiene al mensajero. Sin contacto ni teléfono.
 * `companiaNombre` sale de `clients.name`; la dirección y el municipio (B4-UI, UX B4 §2) son la copia del acta:
 * `GET /mi-ruta` registra las dos lecturas (AGENTS.md §16; dirección y municipio, en la misma fila que `entregas`). El
 * API los manda siempre (`null` = el acta no lo tiene). `programadaEn`: ISO 8601, el registro del tramo.
 */
export interface RecogerEnFlitDto {
  trasladoId: string; actaId: string; companiaNombre: string | null;
  direccionEntrega: string | null; direccionMunicipio: string | null; programadaEn: string;
  documentos: RutaDocumento[];
}

// ── G1: marcar un documento ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Cuerpo de `POST /api/flito/logistica/escanear` (HU #14142, ADR-0039 §8), sin cambios: el código PDF417 (`rawValue`) o
 * el ingreso manual (`placa` + `numeroLicencia` + `numeroLt`), excluyentes. El Zod es `escanearSchema`
 * (`flito-logistica.escaneo-cuerpo.ts` en la API). La ruta del mensajero lo reusa en `MarcarItemCuerpo` y `ExtraCuerpo`.
 */
export interface EscaneoCuerpo {
  rawValue?: string;
  numeroLt?: string;
  lat?: string;
  lng?: string;
  placa?: string;
  numeroLicencia?: string;
  /** Elige entre candidatos; excluyente con `dejarPendiente`. */
  tramiteId?: string;
  dejarPendiente?: boolean;
  /** Solo aplica a la LT que se deja pendiente de trámite. */
  organismoCodigo?: string;
}

/** Lo que el mensajero marca en un documento de su parada. */
export const RESULTADOS_MARCA_ITEM = ['recogido', 'no_estaba'] as const;
export type ResultadoMarcaItem = (typeof RESULTADOS_MARCA_ITEM)[number];

/**
 * `POST /items/:itemId/marcar` (body `.strict()`, `Idempotency-Key`) → `ItemParadaDto`. Por ítem: no hay lote [D-UX-1].
 * [P2] `esperado → recogido | no_estaba` y `recogido ↔ no_estaba` mientras la OT no esté cerrada; marcar lo mismo dos
 * veces es un 200 sin cambios. Marcar solo toca el ítem (y la primera escritura pasa la OT a `iniciada`).
 */
export interface MarcarItemCuerpo {
  resultado: ResultadoMarcaItem;
  escaneo?: EscaneoCuerpo;
  numeroLt?: string;
}

// ── Catálogo de errores de las rutas del bloque 2 (N7): cada `codigo` que emiten, con la forma de su cuerpo ──────────
// Tres cuerpos: `ErrorRutaDto` (escrituras del mensajero, con los ids en la raíz), `ErrorModuloRecogidaDto` (el cuerpo
// del módulo, sin ids de la ruta) y `ErrorLecturaEscaneoDto` (la lectura del escaneo del extra, sin `codigo`). Fuera de
// catálogo, como en todo el módulo: el 403 `{ error: 'Sin permisos' }` de la frontera y el 429 del limitador.

/**
 * Escrituras del mensajero (marcar, extra, cierre), cuerpo `ErrorRutaDto`. 409: `OT_REASIGNADA` (solo a un mensajero del
 * proveedor de la OT; a cualquier otro, 403), `ITEM_DEVUELTO`, `ITEM_REUBICADO`, `ITEMS_SIN_MARCAR` y
 * `DOCUMENTO_YA_RECOGIDO`. 400: `FIRMA_REQUERIDA`. 422: `MOTIVO_LLEGADA_INVALIDO` y `LICENCIA_NO_ENCONTRADA` (el extra
 * no da con la licencia ni con el vehículo en su alcance). Más los del bloque 1 de `CODIGOS_ERROR_OT_EN_RUTA`.
 */
export const CODIGOS_ERROR_RUTA = [
  'OT_REASIGNADA', 'ITEM_DEVUELTO', 'ITEM_REUBICADO', 'ITEMS_SIN_MARCAR', 'DOCUMENTO_YA_RECOGIDO', 'FIRMA_REQUERIDA',
  'MOTIVO_LLEGADA_INVALIDO', 'LICENCIA_NO_ENCONTRADA',
] as const;
export type CodigoErrorRuta = (typeof CODIGOS_ERROR_RUTA)[number];

/**
 * Los del bloque 1 que las escrituras del mensajero responden con `ErrorRutaDto` (409): la OT cerrada o liberada, y
 * `VERSION_OT` cuando la licencia cambió de parada dos veces mientras se marcaba o se agregaba (recargar la ruta).
 */
export const CODIGOS_ERROR_OT_EN_RUTA = ['OT_CERRADA', 'OT_LIBERADA', 'VERSION_OT'] as const satisfies readonly CodigoErrorOtRecogida[];
export type CodigoErrorOtEnRuta = (typeof CODIGOS_ERROR_OT_EN_RUTA)[number];

/** Error de la ruta: solo ids, ni placa ni nombres. El copy sale de lo que la UI ya tiene (o del contexto de la cola). */
export interface ErrorRutaDto {
  error: string;
  codigo: CodigoErrorRuta | CodigoErrorOtEnRuta;
  otId: string;
  itemId?: string;
}

/**
 * Las mismas rutas con el cuerpo del módulo, `ErrorModuloRecogidaDto`. 400 `DATOS_INVALIDOS` (con `campo`: el primero
 * que no pasa). 404 `OT_NO_ENCONTRADA`, `ITEM_NO_ENCONTRADO` y `NOVEDAD_NO_ENCONTRADA`. 409 `NOVEDAD_RESUELTA` y
 * `MOTIVO_LLEGADA_DEL_SISTEMA` (catálogo de motivos, G6). 422 `FIRMA_INVALIDA` (la imagen de la firma del cierre),
 * `RESOLUCION_NO_PERMITIDA` (resolver una novedad, Operaciones) y `MOTIVO_SIN_USO` (catálogo de motivos, ADR-0065 R23).
 */
export const CODIGOS_ERROR_MODULO_RECOGIDA = [
  'DATOS_INVALIDOS', 'OT_NO_ENCONTRADA', 'ITEM_NO_ENCONTRADO', 'NOVEDAD_NO_ENCONTRADA', 'NOVEDAD_RESUELTA',
  'MOTIVO_LLEGADA_DEL_SISTEMA', 'MOTIVO_SIN_USO', 'FIRMA_INVALIDA', 'RESOLUCION_NO_PERMITIDA',
] as const;
export type CodigoErrorModuloRecogida = (typeof CODIGOS_ERROR_MODULO_RECOGIDA)[number];

export interface ErrorModuloRecogidaDto {
  error: string;
  codigo: CodigoErrorModuloRecogida;
  campo?: string;
}

/**
 * El extra por escaneo reusa la lectura de «Recoger licencias»: el 422 de un ingreso manual mal formado trae
 * `detalle.code` y ningún `codigo`; el código ilegible, 400 con solo `error`.
 */
export const CODIGOS_LECTURA_ESCANEO = ['NUMERO_LT_SIN_PREFIJO', 'NUMERO_LICENCIA_REQUERIDO'] as const;
export type CodigoLecturaEscaneo = (typeof CODIGOS_LECTURA_ESCANEO)[number];

export interface ErrorLecturaEscaneoDto {
  error: string;
  detalle?: { code: CodigoLecturaEscaneo };
}

// ── G2: extras ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Resultado de un extra (decisión 6). */
export const RESULTADOS_EXTRA = ['enlazado', 'reubicado', 'pendiente_tramite', 'duplicado'] as const;
export type ResultadoExtra = (typeof RESULTADOS_EXTRA)[number];

/** De dónde venía el documento: una exclusión revertida por «lo físico manda» o un ítem esperado en otra parada. */
export const PREVIOS_EXTRA = ['in_house', 'por_correo', 'otra_parada'] as const;
export type PrevioExtra = (typeof PREVIOS_EXTRA)[number];

/**
 * [P6] Placa del extra a mano, ya con `trim` y en mayúsculas: 5 a 7 letras o números. Va en el body (regla 14).
 * [P-B5-2] Una sola regla de placa en logística: es un ALIAS de `RE_PLACA_LOGISTICA` (historial por placa).
 */
export const RE_PLACA_EXTRA = RE_PLACA_LOGISTICA;

/** `POST /ots/:otId/extras` (body `.strict()`, `Idempotency-Key`): el escaneo de la licencia o, a mano, solo la placa [P6]. */
export type ExtraCuerpo = { escaneo: EscaneoCuerpo } | { placa: string };

/** 200 del extra. */
export interface ExtraResultadoDto {
  resultado: ResultadoExtra;
  /** `null` = el texto genérico de «enlazado». */
  previo: PrevioExtra | null;
  /** Con `enlazado` y `reubicado`. */
  item: ItemParadaDto | null;
  novedadId: string | null;
}

/** Un extra tal como lo relee la parada tras recargar (ítems `origen = 'extra'` + novedades del mensajero en la OT). */
export interface ExtraParadaDto {
  resultado: ResultadoExtra;
  previo: PrevioExtra | null;
  placa: string;
  itemId: string | null;
  novedadId: string | null;
  creadoEn: string;
}

// ── G4: cierre de la OT ─────────────────────────────────────────────────────────────────────────────────────────────

/** Tope de compañías que el mensajero pasa a FLIT en un cierre. */
export const MAX_CAMBIOS_A_FLIT = 20;
/** Nombre de quien firma en el organismo: `trim`, 3–120, sin dígitos (la UI repite la regla). */
export const MIN_NOMBRE_FIRMANTE_CIERRE = 3;
export const MAX_NOMBRE_FIRMANTE_CIERRE = 120;

/** Una compañía que el mensajero pasó a FLIT. `motivoNota`: `trim`, hasta 300. */
export interface CambioAFlitCuerpo {
  companiaId: number;
  motivoLlegadaId: string;
  motivoNota?: string;
}

/**
 * `POST /ots/:otId/cerrar` (body `.strict()`, `Idempotency-Key`) → `CierreOtDto`. El cliente manda SOLO las compañías que
 * pasó a FLIT; el servidor arma todos los lotes con el defecto VIGENTE al cerrar, así el cierre en cola no falla por el
 * destino. Una compañía de `cambiosAFlit` sin recogidos en la OT se ignora.
 */
export interface CerrarOtCuerpo {
  /**
   * [P3] [N1/B3/N10] Obligatoria si al cerrar queda algo que firmar (si no, 400 `FIRMA_REQUERIDA`): los recogidos que
   * siguen en el pool sin acta de organismo ni firmante previos, más las LT pendientes de los extras de la OT que aún no
   * tienen firma. Si no queda nada que firmar, se ignora y no se guarda. Sin cédula.
   */
  firmante?: { nombre: string; firma: string };
  /** 0–20, sin `companiaId` repetido. */
  cambiosAFlit: CambioAFlitCuerpo[];
  /** `false` con algún `esperado` → 409 `ITEMS_SIN_MARCAR`. La UI manda `true` si el mensajero confirmó los faltantes. */
  pendientesComoNoEstaba: boolean;
  /** S10: opcionales, como en «Recoger licencias». */
  lat?: number;
  lng?: number;
}

/** Un lote del cierre: una compañía con documentos recogidos y a dónde van. */
export interface LoteCerradoDto {
  companiaId: number;
  companiaNombre: string;
  destino: DestinoLogistica;
  destinoDefecto: DestinoLogistica;
  documentos: number;
  /** El tramo que lo materializó (N1, evento `cierre_ot`); `null` si no se creó. */
  trasladoId: string | null;
}

export interface CierreOtDto {
  otId: string;
  cerradaEn: string;
  recogidos: number;
  noEstaba: number;
  lotes: LoteCerradoDto[];
}

// ── G5: novedades de la ruta ────────────────────────────────────────────────────────────────────────────────────────

export const TIPOS_NOVEDAD_RECOGIDA = ['duplicado', 'extra_sin_tramite', 'extra_reubicado', 'recogido_excluido'] as const;
export type TipoNovedadRecogida = (typeof TIPOS_NOVEDAD_RECOGIDA)[number];

export const RESOLUCIONES_NOVEDAD = ['asignado_tramite', 'devuelto', 'descartado', 'sin_accion'] as const;
export type ResolucionNovedad = (typeof RESOLUCIONES_NOVEDAD)[number];

/** Las que Operaciones elige a mano en «Resolver». `asignado_tramite` solo la pone «Asignar trámite» de «LT pendientes». */
export const RESOLUCIONES_MANUALES_NOVEDAD = ['sin_accion', 'descartado', 'devuelto'] as const satisfies readonly ResolucionNovedad[];
export type ResolucionManualNovedad = (typeof RESOLUCIONES_MANUALES_NOVEDAD)[number];

/**
 * [P4] Resoluciones manuales permitidas por tipo; fuera de ellas, 422 `RESOLUCION_NO_PERMITIDA`. `extra_sin_tramite` no
 * se resuelve a mano: se cierra solo, en la misma transacción de «Asignar trámite» de «LT pendientes».
 */
export const RESOLUCIONES_POR_TIPO_NOVEDAD: Readonly<Record<TipoNovedadRecogida, readonly ResolucionManualNovedad[]>> = {
  duplicado: ['sin_accion', 'descartado', 'devuelto'],
  recogido_excluido: ['sin_accion'],
  extra_reubicado: ['sin_accion'],
  extra_sin_tramite: [],
};

/** Contexto de la novedad para la tarjeta de Operaciones; `null` en `extra_sin_tramite`. */
export type ContextoNovedadDto =
  /** `duplicado`: la recogida anterior. Por el flujo viejo («Recoger licencias», sin ítem), número y mensajero en `null`. */
  | { tipo: 'recogida_anterior'; fecha: string | null; recogidaNumero: number | null; mensajeroNombre: string | null }
  /** `recogido_excluido`: la exclusión que «lo físico manda» revirtió. */
  | { tipo: 'exclusion_revertida'; exclusion: TipoExclusionRecogida; creadaPorNombre: string; creadaEn: string }
  /** `extra_reubicado`: la OT de la que salió el documento. */
  | { tipo: 'ot_origen'; recogidaNumero: number; mensajeroNombre: string };

/** `GET /novedades` → `NovedadRecogidaDto[]` (`no-store`): todas las abiertas, la más vieja primero, sin filtro de fecha [P10]. */
export interface NovedadRecogidaDto {
  id: string;
  tipo: TipoNovedadRecogida;
  creadaEn: string;
  placa: string | null;
  tipoDocumento: TipoDocumentoRecogida | null;
  /** Nombre del catálogo; `null` si no hay `tipoDocumento`. */
  nombreDocumento: string | null;
  /** `null` en «sin trámite». */
  tramite: { id: string; numero: string; tipo: string } | null;
  compania: { id: number; nombre: string } | null;
  organismo: { codigo: string; nombre: string };
  recogida: { id: string; numero: number; enviadaEn: string };
  /** Quien la generó. */
  mensajero: MensajeroRefDto;
  contexto: ContextoNovedadDto | null;
}

/** `POST /novedades/:id/resolver` (body `.strict()`) → `NovedadRecogidaDto`. 409 si ya está resuelta. `nota`: `trim`, hasta 300. */
export interface ResolverNovedadCuerpo {
  resolucion: ResolucionManualNovedad;
  nota?: string;
}

// ── G6: motivos de llegada del sistema ──────────────────────────────────────────────────────────────────────────────

/**
 * Un motivo del catálogo «Motivos de viaje» (`/api/flito/logistica/motivos-llegada`: conserva la ruta de cuando solo era de
 * llegada a FLIT). `esSistema` = tiene `clave` (N1, 0363): no cambia de nombre, de estado ni de uso (409
 * `MOTIVO_LLEGADA_DEL_SISTEMA`) y se lista al final. La `clave` no viaja.
 *
 * Épica #15055, B3 (ADR-0065): cada motivo marca dónde se usa, al menos en un sitio (422 `MOTIVO_SIN_USO`).
 */
export interface MotivoLlegadaDto {
  id: string;
  nombre: string;
  activo: boolean;
  orden: number;
  esSistema: boolean;
  /** Se ofrece al pasar un documento por FLIT. */
  usaEnLlegada: boolean;
  /** Se ofrece como causal de un viaje adicional. */
  usaEnViajeAdicional: boolean;
  /** Como causal de un viaje adicional pide texto («Otro»). No se edita desde la pantalla (R27). */
  exigeDetalle: boolean;
}

// ── G9: avance de la OT en «Hoy» [P11] ──────────────────────────────────────────────────────────────────────────────

/** `GET /ots/:otId/items` → `ItemOtDto[]` (`no-store`): el estado de cada documento vivo de la OT («Ver documentos»). */
export interface ItemOtDto {
  itemId: string;
  tramiteId: string;
  tipoDocumento: TipoDocumentoRecogida;
  nombreDocumento: string;
  placa: string;
  companiaNombre: string;
  /** Vivos: esperado | recogido | no_estaba. */
  estado: EstadoItemParada;
  origen: OrigenItemRecogida;
  marcadoEn: string | null;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Épica #15055, B2 (ADR-0064) — El muro de la cuenta: `POST /muro/buscar`, `/muro/agregar` y `/muro/quitar`.
//
// Solo usuarios sin enlace: el muro cruza compañías. La placa va en el cuerpo y en la respuesta, nunca en una URL ni en
// un log. Sin propietario, cédula ni NIT.
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Los estados de FLIT que entran al pool de «Hoy» y al muro. El escaneo sigue solo con `aprobado`. */
export const ESTADOS_FLIT_CUENTA = ['entregado', 'aprobado'] as const;
export type EstadoFlitCuenta = (typeof ESTADOS_FLIT_CUENTA)[number];

/** Pastillas del muro, una a la vez. */
export const FILTROS_MURO_CUENTA = ['todos', 'entregados', 'aprobados', 'no_entran', 'ya_entran'] as const;
export type FiltroMuroCuenta = (typeof FILTROS_MURO_CUENTA)[number];

/** Ventana del muro en días, sobre `fechaEstado`. El defecto es la primera. */
export const VENTANAS_MURO_DIAS = [30, 60, 90] as const;
export type VentanaMuroDias = (typeof VENTANAS_MURO_DIAS)[number];

export const POR_PAGINA_MURO = 50;

/** Por qué un trámite no entra a la cuenta. Se evalúan en este orden y gana el primero que aplica. */
export const MOTIVOS_NO_ENTRA = ['sin_compania', 'cerrado_por_depuracion', 'logistica_apagada', 'aprobado_antes_de_habilitar'] as const;
export type MotivoNoEntra = (typeof MOTIVOS_NO_ENTRA)[number];

/** Los motivos que «Agregar a la cuenta» no puede saltar (422 `NO_AGREGABLE`). Los demás sí se pueden agregar. */
export const MOTIVOS_NO_AGREGABLE = ['sin_compania', 'cerrado_por_depuracion'] as const satisfies readonly MotivoNoEntra[];
export type MotivoNoAgregable = (typeof MOTIVOS_NO_AGREGABLE)[number];

/**
 * «En la cuenta», calculado. `via: 'agregada'` solo cuando la regla de la compañía NO se cumple: si la compañía se prende
 * después, la fila pasa a `'regla'`. «Quitar de la cuenta» se ofrece solo con `'agregada'`.
 */
export type EnCuentaDto =
  | { entra: true; via: 'regla' }
  | { entra: true; via: 'agregada'; agregadaEn: string; agregadaPorNombre: string }
  | { entra: false; motivo: MotivoNoEntra };

/** Una fila por trámite (no por documento): una placa con varios trámites son varias filas. */
export interface FilaMuroCuentaDto {
  tramiteId: string;
  idFlit: string;
  placa: string | null;
  tipoTramite: string | null;
  estadoFlit: EstadoFlitCuenta;
  /** Fecha de aprobación o, si FLIT no la trae, la de creación. */
  fechaEstado: string;
  companiaId: number | null;
  companiaNombre: string | null;
  /** La logística de la compañía; `null` sin compañía. */
  logistica: 'prendida' | 'apagada' | null;
  enCuenta: EnCuentaDto;
  /**
   * Viajes adicionales del trámite (ADR-0065 PR 2). `null` si quien lee no tiene `logistica.viajes.ver`
   * o si FLITO no gestiona la logística del trámite. La forma de `ultimo` calca `Pick<ViajeLogistica, …>`
   * del ADR; no se importa para no ciclar con `flito-viajes-logistica.ts`.
   */
  viajesAdicionales: {
    cantidad: number;
    total: number;
    ultimo: {
      valor: number;
      motivoNombre: string;
      motivoDetalle: string | null;
      gestor: 'proveedor' | 'tercero' | null;
      proveedorNombre: string | null;
      transportadora: string | null;
    } | null;
  } | null;
  /** Por qué no se ofrece «Registrar viaje adicional». `null` = se puede ofrecer (R39). */
  viajeBloqueado: 'liquidado' | 'facturado' | 'no_entra' | null;
}

/** `POST /muro/buscar` (body `.strict()`) → `MuroCuentaDto` (`no-store`). */
export interface BuscarMuroCuentaCuerpo {
  /** Por defecto, `todos`. */
  filtro?: FiltroMuroCuenta;
  /** Por defecto, 30. Con `placa` se ignora. */
  ventanaDias?: VentanaMuroDias;
  /** `RE_PLACA_EXTRA`, tras `trim` y mayúsculas. Sin búsqueda se omite: vacía es un 400. */
  placa?: string;
  /** Desde 1 (el defecto). */
  pagina?: number;
}

export interface MuroCuentaDto {
  generadoEn: string;
  /** `null` al buscar por placa. */
  ventana: { desde: string; hasta: string } | null;
  /** Sobre la ventana o la placa, SIN el filtro de pastilla: cada pastilla muestra su total. */
  cifras: { todos: number; entregados: number; aprobados: number; noEntran: number; yaEntran: number };
  /** Del estado más reciente al más antiguo. */
  filas: FilaMuroCuentaDto[];
  /** Filas con el filtro aplicado, en todas las páginas. */
  total: number;
  pagina: number;
  porPagina: number;
}

/** `POST /muro/agregar` (body `.strict()`). `tramiteId`: el que el operador eligió tras un `VARIOS_TRAMITES`. */
export interface AgregarACuentaCuerpo {
  placa: string;
  tramiteId?: string;
}

/** 201 `agregada`; 200 `ya_entra` (no se duplica: un doble clic cae aquí). */
export type AgregarACuentaDto =
  /** `avisoSinProveedor`: la compañía no tiene proveedor de logística, así que en «Hoy» queda bloqueado. */
  /** `avisoLiquidado`: ya estaba liquidado sin la logística, y no se cobra hasta reversar y volver a liquidar. */
  | { resultado: 'agregada'; fila: FilaMuroCuentaDto; avisoSinProveedor?: true; avisoLiquidado?: true }
  | { resultado: 'ya_entra'; fila: FilaMuroCuentaDto };

/** `POST /muro/quitar` (body `.strict()`). */
export interface QuitarDeCuentaCuerpo {
  tramiteId: string;
}

/** 200 de quitar: la fila tal como queda en el muro. */
export interface QuitarDeCuentaDto {
  fila: FilaMuroCuentaDto;
  /** Ya estaba liquidado con la logística, y se sigue cobrando hasta reversar y volver a liquidar. */
  avisoLiquidado?: true;
}

/**
 * Códigos del muro. Agregar: 400 `PLACA_REQUERIDA`, 404 `SIN_TRAMITE`, 409 `VARIOS_TRAMITES`, 422 `NO_AGREGABLE`. Quitar:
 * 404 `NO_AGREGADA` (sin agregado vivo), 409 `EN_RECOGIDA` y, después, `CON_VIAJES_ADICIONALES` (ADR-0065, R22: primero se
 * quitan sus viajes). Un cuerpo mal formado es el 400 `DATOS_INVALIDOS` del módulo.
 */
export const CODIGOS_ERROR_MURO = [
  'PLACA_REQUERIDA', 'SIN_TRAMITE', 'VARIOS_TRAMITES', 'NO_AGREGABLE', 'NO_AGREGADA', 'EN_RECOGIDA', 'CON_VIAJES_ADICIONALES',
] as const;
export type CodigoErrorMuro = (typeof CODIGOS_ERROR_MURO)[number];

/** Cuerpo de los errores del muro, con la forma del módulo: lo propio de cada código va en `detalle`. */
export type ErrorMuroDto =
  | { error: string; codigo: 'PLACA_REQUERIDA'; campo: 'placa' }
  | { error: string; codigo: 'SIN_TRAMITE' | 'NO_AGREGADA' | 'EN_RECOGIDA' | 'CON_VIAJES_ADICIONALES' }
  /** Solo los trámites que se pueden agregar: el operador elige uno y repite con su `tramiteId`. */
  | { error: string; codigo: 'VARIOS_TRAMITES'; detalle: { candidatos: FilaMuroCuentaDto[] } }
  | { error: string; codigo: 'NO_AGREGABLE'; detalle: { motivo: MotivoNoAgregable } };
