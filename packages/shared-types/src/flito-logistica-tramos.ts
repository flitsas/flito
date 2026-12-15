// FLITO Logística — tramos con medio y cobro una vez por trámite (Épica #15021, ADR-0062 (b) y (d)).
//
// Un tramo es un viaje (`flito_logistica_traslados`) con su MEDIO. Cada línea congela el concepto con que se fijó
// su precio (`concepto_precio`). Las listas de aquí son las mismas que los CHECK de la migración 0363: si cambia
// una, cambia la otra.

import type { DireccionEntregaCuerpo } from './flito-logistica-direcciones.js';
import type { LlaveDocumento, TipoDocumentoRecogida } from './flito-logistica-recogida.js';

/** Cómo viaja un tramo. Las filas viejas quedan en `mensajero`. CHECK `ck_flito_log_traslados_medio`. */
export const MEDIOS_TRAMO = ['mensajero', 'correo_externo', 'paqueteria', 'tercero'] as const;
export type MedioTramo = (typeof MEDIOS_TRAMO)[number];

export const MEDIO_TRAMO_LABEL: Record<MedioTramo, string> = {
  mensajero: 'Mensajero',
  correo_externo: 'Correo o transportadora externa',
  paqueteria: 'Paquetería',
  tercero: 'Lo recoge un tercero',
};

export const esMedioTramo = (v: unknown): v is MedioTramo =>
  typeof v === 'string' && (MEDIOS_TRAMO as readonly string[]).includes(v);

/**
 * Medio admitido por ruta (origen → destino). Mismo predicado que `ck_flito_log_traslados_medio_ruta`:
 * organismo → cliente solo con mensajero; organismo → FLIT con mensajero o correo; FLIT → cliente con mensajero,
 * paquetería o tercero.
 */
export function medioAdmitidoEnRuta(origen: 'organismo' | 'flit', destino: 'cliente' | 'flit', medio: MedioTramo): boolean {
  if (origen === 'organismo' && destino === 'cliente') return medio === 'mensajero';
  if (origen === 'organismo' && destino === 'flit') return medio === 'mensajero' || medio === 'correo_externo';
  if (origen === 'flit' && destino === 'cliente') return medio === 'mensajero' || medio === 'paqueteria' || medio === 'tercero';
  return false;
}

/** Medios que exigen transportadora y costo digitado (`costo_externo`); paquetería exige además la guía. */
export const MEDIOS_TRAMO_EXTERNOS = ['correo_externo', 'paqueteria'] as const satisfies readonly MedioTramo[];

/**
 * Concepto de una línea de tramo (`concepto_precio`). CHECK `ck_flito_log_traslado_lts_concepto`.
 *   - `logistica_cliente`, `logistica_flit`, `logistica_flit_cliente`: tarifa vigente congelada.
 *   - `costo_externo`: costo digitado de correo o paquetería.
 *   - `incluido`: otra línea del mismo trámite en el tramo ya cobra (`cobra_en_linea_id`); precio 0.
 *   - `sin_cobro`: lo recoge un tercero; precio 0.
 *   - `sin_tarifa`: tramo automático sin vigencia; precio NULL hasta «Aplicar tarifa».
 *   - `legado`: backfill sin precio.
 */
export const CONCEPTOS_LINEA_TRAMO = [
  'logistica_cliente', 'logistica_flit', 'logistica_flit_cliente', 'costo_externo', 'incluido', 'sin_cobro', 'sin_tarifa', 'legado',
] as const;
export type ConceptoLineaTramo = (typeof CONCEPTOS_LINEA_TRAMO)[number];

/**
 * Conceptos que ENTRAN a la liquidación con su precio congelado (y la misma lista en la Σ de Finanzas).
 * `sin_cobro` entra con 0: un tramo gratis también es «línea que cobra», así el trámite no cae a la tarifa base
 * del legado (mismo criterio que los $0 FLIT → cliente ya registrados). No entran `incluido` (su cobro ya está en
 * la línea que lo cubre: entrarlo duplicaría el conteo sin cambiar el total), `sin_tarifa` (sin precio: se alerta)
 * ni `legado`.
 */
export const CONCEPTOS_LINEA_LIQUIDABLES = [
  'logistica_cliente', 'logistica_flit', 'logistica_flit_cliente', 'costo_externo', 'sin_cobro',
] as const satisfies readonly ConceptoLineaTramo[];
export type ConceptoLineaLiquidable = (typeof CONCEPTOS_LINEA_LIQUIDABLES)[number];

export const esConceptoLineaLiquidable = (v: unknown): v is ConceptoLineaLiquidable =>
  typeof v === 'string' && (CONCEPTOS_LINEA_LIQUIDABLES as readonly string[]).includes(v);

/** Evento que creó el tramo. CHECK `ck_flito_log_traslados_evento_origen`. `manual` = «Registrar viaje». */
export const EVENTOS_ORIGEN_TRAMO = ['manual', 'cierre_ot', 'recepcion_correo', 'entrega_programada', 'salida_externa'] as const;
export type EventoOrigenTramo = (typeof EVENTOS_ORIGEN_TRAMO)[number];

/**
 * Claves de los motivos de llegada a FLIT que usa el sistema (`flito_logistica_motivos_llegada.clave`). La 0363
 * garantiza las dos, activas. Los tramos automáticos buscan su motivo por clave, nunca por nombre.
 */
export const CLAVES_MOTIVO_LLEGADA_SISTEMA = ['ruta_por_flit', 'correo_externo'] as const;
export type ClaveMotivoLlegadaSistema = (typeof CLAVES_MOTIVO_LLEGADA_SISTEMA)[number];

// ── N2: la API de FLIT (Épica #15021; delta `docs/diseno/epica-15021-n2-b3u-delta.md`, G1–G9 y G15) ────────────────
//
// Router `/api/flito/logistica/flit` (`flito-logistica-flit.routes.ts`). En la URL solo van uuid o el id entero interno
// de la compañía: ni placa, ni cédula, ni nombres (AGENTS §14). Las llaves y los ids viajan en el body.
//   GET  /en-camino                              → `EnCaminoDto` (`no-store`). Operaciones y el proveedor (lo suyo).
//   POST /recepciones                            → `RecibirEnFlitCuerpo` → `RecepcionDto`. Solo sin enlace.
//   POST /recepciones/correo                     → `RecepcionCorreoCuerpo` → `RecepcionDto`. Solo sin enlace.
//   GET  /en-flit                                → `EnFlitDto` (`no-store`). Al proveedor, sin `tarifaFlitCliente`.
//   GET  /companias/:companiaId/mensajeros       → `MensajerosEntregaDto`. 404 fuera del alcance del proveedor.
//   POST /entregas-programadas                   → `ProgramarEntregaCuerpo` → `TrasladoCreadoDto`.
//   POST /salidas-externas                       → `SalidaExternaCuerpo` → `TrasladoCreadoDto`. Solo sin enlace.
//   POST /lineas/aplicar-tarifa                  → `AplicarTarifaCuerpo` → `AplicarTarifaDto`. Solo sin enlace.
//   POST /traslados/:id/entregado-transportadora → `{}` → `EntregadoTransportadoraDto`. Solo sin enlace.
// Todos los POST admiten `Idempotency-Key` (la réplica devuelve la misma respuesta). Errores: `ErrorFlitDto`, la forma de
// hoy del módulo (`{ error, codigo, detalle? }`: los ids del error van en `detalle`, como en la recogida). La UI elige
// el copy por `codigo` (`CODIGOS_ERROR_FLIT`), nunca por el texto. El 400 de validación trae `campo` (la ruta del
// primer campo inválido, p. ej. `porCompania.0.costo`). El 403 de las guardas es `{ error }`, sin `codigo`.

/** Topes del contrato de FLIT: los aplica el Zod del router y los puede usar la UI para limitar la selección. */
export const LIMITES_TRAMOS_FLIT = {
  /** Tramos por recepción de un mensajero (G2). */
  trasladosPorRecepcion: 200,
  /** «No llegó» por recepción (G2). */
  excepcionesPorRecepcion: 200,
  /** Largo del motivo de «No llegó», tras `trim` (G2). */
  motivoNoLlego: { min: 3, max: 300 },
  /** Documentos por tramo: programar (G6), salida externa (G7) y cada compañía de la recepción por correo (G3). */
  documentosPorTramo: 200,
  /** Compañías por recepción por correo (G3). */
  companiasPorCorreo: 20,
  /** Llaves en total por recepción por correo (G3). */
  llavesPorCorreo: 200,
  /** Largos de la transportadora y de la guía, tras `trim` (G3, G7). */
  transportadora: { min: 2, max: 120 },
  guia: { min: 1, max: 80 },
  /** Nombre de quien recoge cuando es un tercero, tras `trim` (G7). */
  receptorNombre: { min: 3, max: 120 },
  /** Líneas por «Aplicar tarifa» (G9). */
  lineasPorAplicarTarifa: 500,
} as const;

/** Referencias de lectura: solo id y nombre (sin datos del titular). */
export interface RefCompaniaDto { id: number; nombre: string }
export interface RefOrganismoDto { codigo: string; nombre: string }
export interface RefProveedorDto { id: string; nombre: string }

// ── G1: «En camino» (`GET /en-camino`) ──

/** `[DECIDIDO-EQUIPO P4]`: marca de «No llegó» de una recepción anterior. El documento sigue `en_ruta` en su grupo. */
export interface NoLlegoDto {
  motivo: string;
  porNombre: string;
  /** ISO 8601. */
  en: string;
}

export interface DocumentoEnCaminoDto {
  documentoId: string;
  trasladoId: string;
  tramiteId: string;
  idFlit: string;
  tipoTramite: string;
  tipoDocumento: TipoDocumentoRecogida;
  nombreDocumento: string;
  placa: string;
  compania: RefCompaniaDto;
  organismo: RefOrganismoDto | null;
  /** ISO 8601: el cierre de su OT (tramo de `cierre_ot`) o el despacho del viaje (manual). */
  salioEn: string;
  noLlego: NoLlegoDto | null;
}

/** Lo que trae un mensajero: líneas pendientes de tramos `en_ruta` con destino FLIT, por el mensajero del acta. */
export interface GrupoEnCaminoDto {
  mensajero: { id: number; nombre: string };
  /** `null` = mensajero de FLITO. */
  proveedor: RefProveedorDto | null;
  /** ISO 8601. Los grupos van por este campo, ascendente (el que salió antes llega antes). */
  ultimoSalioEn: string;
  organismos: number;
  /** Por compañía y placa. */
  documentos: DocumentoEnCaminoDto[];
}

/** Por qué un documento llega por correo: el organismo está fuera de ruta, o una exclusión `por_correo`. */
export type PorqueCorreoDto =
  | { tipo: 'organismo_fuera_de_ruta'; desde: string }
  | { tipo: 'exclusion'; motivo: string | null; porNombre: string; en: string };

export interface DocumentoPorCorreoDto {
  llave: LlaveDocumento;
  /** `null`: aún sin materializar (ADR-0062 a.1). */
  documentoId: string | null;
  /** Nombre del catálogo de la clave de `llave.tipoDocumento` (ADR-0063). */
  nombreDocumento: string;
  idFlit: string;
  tipoTramite: string;
  placa: string;
  compania: RefCompaniaDto & { proveedorLogisticaId: string | null };
  organismo: RefOrganismoDto | null;
  porque: PorqueCorreoDto;
}

/** Cambia §7.3 del diseño: un objeto con dos listas, no `EnCaminoDto[]`. Sin propietario, cédula ni contacto. */
export interface EnCaminoDto {
  /** ISO 8601. */
  generadoEn: string;
  grupos: GrupoEnCaminoDto[];
  porCorreo: DocumentoPorCorreoDto[];
}

// ── G2: recepción con sesión y «No llegó» (`POST /recepciones`) ──

/** Un documento que no llegó: su línea queda pendiente y marcada. `motivo`: `trim`, de 3 a 300. */
export interface ExcepcionRecepcionCuerpo {
  documentoId: string;
  motivo: string;
}

export interface RecibirEnFlitCuerpo {
  mensajeroId: number;
  /** uuid, de 1 a 200, sin repetidos. Cada tramo `en_ruta`, destino FLIT y de ese mensajero (si no, 409). */
  trasladoIds: string[];
  /** De 0 a 200, sin `documentoId` repetido. */
  excepciones: ExcepcionRecepcionCuerpo[];
}

/** Respuesta de las dos recepciones. Por correo, `excepciones = 0` y un tramo por compañía. */
export interface RecepcionDto {
  recibidos: number;
  excepciones: number;
  trasladoIds: string[];
}

// ── G3: recepción por correo (`POST /recepciones/correo`) ──

export interface RecepcionCorreoCompaniaCuerpo {
  companiaId: number;
  /** COP, ≥ 0, hasta 2 decimales. */
  costo: number;
  /** De 1 a 200. */
  documentos: LlaveDocumento[];
}

/** Todo o nada. Los 409 traen `documentos: LlaveDocumento[]` para desmarcar sin comparar textos. */
export interface RecepcionCorreoCuerpo {
  /** `trim`, de 2 a 120. */
  transportadora: string;
  /** `trim`, de 1 a 80. */
  guia?: string;
  /** De 1 a 20, sin `companiaId` repetido; hasta 200 llaves en total, sin repetidas. */
  porCompania: RecepcionCorreoCompaniaCuerpo[];
}

// ── G4: «En FLIT» (`GET /en-flit`) ──

/** Cómo llegó a FLIT. `null` en `DocumentoEnFlitDto.llegada`: llegó antes de los tramos. */
export type LlegadaEnFlitDto =
  | { medio: 'mensajero'; mensajeroNombre: string; organismo: RefOrganismoDto | null }
  | { medio: 'correo_externo'; transportadora: string; organismo: RefOrganismoDto | null };

export interface DocumentoEnFlitDto {
  documentoId: string;
  tramiteId: string;
  idFlit: string;
  tipoTramite: string;
  tipoDocumento: TipoDocumentoRecogida;
  nombreDocumento: string;
  placa: string;
  /** ISO 8601: el cierre de la línea que lo trajo a FLIT. */
  llegoEn: string;
  llegada: LlegadaEnFlitDto | null;
  /**
   * Días hábiles en FLIT, con la regla de «Hoy» (`diasDesdeEntrada`): 0 = llegó hoy, 1 = un día hábil después (lo que
   * llega un día no hábil cuenta desde el siguiente hábil). `alerta` = `dias >= umbralAlerta`.
   */
  dias: number;
  alerta: boolean;
}

/** La dirección de la ficha de la compañía (`clients.address` y `clients.city`). */
export interface DireccionFichaDto {
  direccion: string | null;
  municipio: string | null;
}

export interface GrupoEnFlitDto {
  compania: RefCompaniaDto;
  proveedor: RefProveedorDto | null;
  direccionFicha: DireccionFichaDto;
  /**
   * Tarifa «Entrega de FLIT a cliente» vigente hoy. AUSENTE al proveedor (ADR-0039 D4: la clave no viaja, ni siquiera
   * `null`); `null` = sin vigencia.
   */
  tarifaFlitCliente?: number | null;
  diasMax: number;
  conAlerta: number;
  /** Por `dias` descendente. */
  documentos: DocumentoEnFlitDto[];
}

/** Documentos `en_flit` sin línea viva en un tramo `registrado` o `en_ruta`. Grupos por `diasMax` descendente. */
export interface EnFlitDto {
  /** ISO 8601. */
  generadoEn: string;
  umbralAlerta: number;
  grupos: GrupoEnFlitDto[];
}

// ── G5: mensajeros para programar (`GET /companias/:companiaId/mensajeros`) ──

export interface MensajeroEntregaDto {
  id: number;
  nombre: string;
  /** `null` = mensajero de FLITO. */
  proveedor: RefProveedorDto | null;
}

/** Los de FLITO y los del proveedor de la compañía; al proveedor, solo los suyos. Mismo orden que el de las actas. */
export interface MensajerosEntregaDto {
  companiaId: number;
  proveedor: RefProveedorDto | null;
  mensajeros: MensajeroEntregaDto[];
}

// ── G6: programar entrega (`POST /entregas-programadas`) ──

/**
 * `direccion`: la `DireccionEntregaCuerpo` de la libreta (bloque 4): `{ direccionId }`, `{ libre, guardar }` o `null`.
 * El contacto y el teléfono viajan en `libre` y el servidor los copia al acta, nunca dentro del texto de la dirección.
 */
export interface ProgramarEntregaCuerpo {
  companiaId: number;
  /** uuid, de 1 a 200, sin repetidos. Todos `en_flit`, sin línea viva y de `companiaId`. */
  documentoIds: string[];
  mensajeroId: number;
  direccion: DireccionEntregaCuerpo;
  /**
   * Si `true`, el tramo nace `en_ruta` (acta despachada; aparece en Entregas › En ruta).
   * Si se omite o es `false` (default), nace `registrado` (Por despachar) y se despacha después en Actas.
   */
  despacharAhora?: boolean;
}

/** Respuesta de programar y de la salida externa. */
export interface TrasladoCreadoDto {
  trasladoId: string;
  actaId: string;
  documentos: number;
  /** `true` si la línea quedó `sin_tarifa` (P12: 200, sin 422). Solo sin enlace: al proveedor, la clave no viaja. */
  sinTarifa?: boolean;
}

// ── G7: salida externa (`POST /salidas-externas`) ──

/**
 * Unión discriminada por `medio` (cambia §7.3). Paquetería: transportadora (`trim`, 2–120), guía (`trim`, 1–80), costo
 * (COP, ≥ 0, hasta 2 decimales) y la dirección de la libreta. Tercero `[DECIDIDO-EQUIPO D8]`: sin dirección y sin
 * cédula; `receptor.nombre` (`trim`, 3–120) y la firma dibujada (biométrico: nunca a logs ni a `audit()`).
 */
export type SalidaExternaCuerpo =
  | {
    medio: 'paqueteria';
    companiaId: number;
    documentoIds: string[];
    transportadora: string;
    guia: string;
    costo: number;
    direccion: DireccionEntregaCuerpo;
  }
  | {
    medio: 'tercero';
    companiaId: number;
    documentoIds: string[];
    receptor: { nombre: string; firma: string };
  };

// ── G8: «La transportadora entregó» (`POST /traslados/:id/entregado-transportadora`) ──

export interface EntregadoTransportadoraDto {
  trasladoId: string;
  /** ISO 8601. */
  entregadoEn: string;
  documentos: number;
}

// ── G9: aplicar tarifa (`POST /lineas/aplicar-tarifa`) ──

export interface AplicarTarifaCuerpo {
  /** uuid, de 1 a 500, sin repetidos. */
  lineaIds: string[];
}

/** `[DECIDIDO-EQUIPO C2]`: la tarifa vigente AL APLICAR. */
export interface AplicarTarifaDto {
  aplicadas: number;
  /** Ids sin vigencia: siguen `sin_tarifa`. */
  sinVigencia: string[];
  /** Ids no tocados: ya no estaban `sin_tarifa`, son de un trámite liquidado o no existen. */
  omitidas: string[];
}

// ── G15: códigos de error del router de FLIT ──

/**
 * Los `codigo` que puede responder el router de FLIT: los nuevos de N2 y los de las clases que reusa, tal cual. La UI
 * elige el copy por `codigo`, nunca por el texto del `error`.
 */
export const CODIGOS_ERROR_FLIT = {
  // Nuevos (N2).
  DOCUMENTO_NO_PENDIENTE: 'DOCUMENTO_NO_PENDIENTE',             // 409 · detalle: { documentos: LlaveDocumento[] }
  DOCUMENTO_EN_OT: 'DOCUMENTO_EN_OT',                           // 409 · detalle: { documentos: LlaveDocumento[] }
  TRASLADO_NO_EN_RUTA: 'TRASLADO_NO_EN_RUTA',                   // 409 · detalle: { trasladoIds }
  RECEPCION_VACIA: 'RECEPCION_VACIA',                           // 422
  EXCEPCION_FUERA_DE_RECEPCION: 'EXCEPCION_FUERA_DE_RECEPCION', // 422 · detalle: { documentoIds }
  TRASLADO_NO_EN_TRANSITO: 'TRASLADO_NO_EN_TRANSITO',           // 409
  DESPACHO_SOLO_FLIT: 'DESPACHO_SOLO_FLIT',                     // 403 (en los dos despachar del router general)
  // Reusados, con el código de su clase.
  PROVEEDOR_LOGISTICA_REQUERIDO: 'PROVEEDOR_LOGISTICA_REQUERIDO', // 422
  TRASLADO_COMPANIA_MIXTA: 'TRASLADO_COMPANIA_MIXTA',             // 422 · detalle: { documentoIds } (G3: + documentos: LlaveDocumento[])
  LT_YA_EN_TRASLADO: 'LT_YA_EN_TRASLADO',                         // 409 · detalle: { documentoIds }
  LT_NO_EN_FLIT: 'LT_NO_EN_FLIT',                                 // 409 · detalle: { documentoIds }
  LT_NO_ENCONTRADA: 'LT_NO_ENCONTRADA',                           // 422 · detalle: { documentoIds }
  MENSAJERO_NO_ASIGNABLE: 'MENSAJERO_NO_ASIGNABLE',               // 422
  TRASLADO_NO_ENCONTRADO: 'TRASLADO_NO_ENCONTRADO',               // 404
  TRASLADO_ESTADO_NO_ADMISIBLE: 'TRASLADO_ESTADO_NO_ADMISIBLE',   // 409 · detalle: { estado }
  COMPANIA_NO_ENCONTRADA: 'COMPANIA_NO_ENCONTRADA',               // 404
  FIRMA_INVALIDA: 'FIRMA_INVALIDA',                               // 422 (G7, tercero: la firma no es una imagen válida)
  // La dirección de la libreta (bloque 4), al programar o en la paquetería.
  DIRECCION_ENTREGA_NO_DISPONIBLE: 'DIRECCION_ENTREGA_NO_DISPONIBLE', // 422
  DIRECCION_ENTREGA_INCOMPLETA: 'DIRECCION_ENTREGA_INCOMPLETA',       // 422
  DIRECCION_ALIAS_REPETIDO: 'DIRECCION_ALIAS_REPETIDO',               // 409 (`libre` con `guardar: true`)
  DIRECCIONES_TOPE: 'DIRECCIONES_TOPE',                               // 409 (`libre` con `guardar: true`)
  // Validación del cuerpo (Zod): trae `campo`.
  DATOS_INVALIDOS: 'DATOS_INVALIDOS',                             // 400
} as const;
export type CodigoErrorFlit = (typeof CODIGOS_ERROR_FLIT)[keyof typeof CODIGOS_ERROR_FLIT];

/**
 * Cuerpo de error del router de FLIT. `detalle` solo lleva ids y llaves (nunca placa ni nombres): `documentos` en
 * `DOCUMENTO_NO_PENDIENTE` y `DOCUMENTO_EN_OT`; `documentoIds` en los de LT y en `EXCEPCION_FUERA_DE_RECEPCION`;
 * `trasladoIds` en `TRASLADO_NO_EN_RUTA`. `campo` solo en el 400.
 */
export interface ErrorFlitDto {
  error: string;
  codigo?: CodigoErrorFlit;
  campo?: string;
  detalle?: {
    documentos?: LlaveDocumento[];
    documentoIds?: string[];
    trasladoIds?: string[];
    estado?: string;
  };
}
