// Épica #14548 (ADR-0051) — Contrato del visor de solo lectura de los registros de consumo de IA (`/api/ia-consumo`).
// Bloque A: catálogos, búsqueda y detalle. Bloque B: el contenido de una llamada (con motivo), la exportación a CSV y
// lo que `GET /catalogos` añade para ellas (`exportacion` y `capacidades`).
// Sin totales ni costos agregados: el visor muestra registros. Las fechas de la respuesta son instantes ISO 8601; las
// del rango de consulta son `YYYY-MM-DD` (día civil de Colombia).

/** Filas por página de la búsqueda. Sin total: la página siguiente se pide con `siguienteCursor`. */
export const IA_PAGINA = 50;
/** Máximo de días naturales por consulta, ambos extremos incluidos. */
export const IA_RANGO_MAX_DIAS = 31;
/** Meses de ventana por defecto (`IA_CONSUMO_VISOR_VENTANA_MESES`, entero 1..24). */
export const IA_VENTANA_MESES_DEFECTO = 3;
/** El mismo defecto con el nombre del diseño del bloque B (§14). Un solo valor: no se escribe dos veces. */
export const VENTANA_MESES_POR_DEFECTO = IA_VENTANA_MESES_DEFECTO;

/**
 * Procesos cuyo contenido no se muestra desde el visor, por política de datos personales: la llamada lleva la imagen
 * o los datos del documento de identidad. Con uno de ellos, `POST /registros/:id/contenido` responde 403
 * `contenido_restringido` sin auditar y sin leer el texto. Cada valor es una clave del catálogo de procesos del API.
 */
export const PROCESOS_CONTENIDO_RESTRINGIDO = ['validar_identidad', 'recortar_cedula'] as const;
export type IaProcesoContenidoRestringido = (typeof PROCESOS_CONTENIDO_RESTRINGIDO)[number];

/**
 * Largo del motivo de lectura del contenido, en caracteres. Con prefijo `IA_` porque `apps/web/src/lib/comprobantes.ts`
 * ya exporta `MOTIVO_MIN` y `MOTIVO_MAX` con otros valores (5 y 500).
 */
export const IA_MOTIVO_MIN = 10;
export const IA_MOTIVO_MAX = 150;

/** Filas máximas de una exportación cuando `IA_CONSUMO_EXPORT_MAX_FILAS` no viene (entero 1..20 000). */
export const TOPE_EXPORT_POR_DEFECTO = 2000;

/** Ventana vigente en el servidor: solo se consulta dentro de `[desde, hasta]` (días de Colombia). */
export interface IaVentana {
  desde: string;
  hasta: string;
  meses: number;
}

export interface IaProcesoCatalogo {
  proceso: string;
  modulo: string;
}

/** Tope vigente de la exportación (`IA_CONSUMO_EXPORT_MAX_FILAS`), para que la pantalla lo diga antes de pedirla. */
export interface IaExportacionInfo {
  maxFilas: number;
}

/**
 * Lo que la persona puede hacer en el visor, calculado en el servidor con el mismo motor que las guardas. La pantalla
 * decide por esto, no por el nombre del rol. Preguntarlo no registra intentos denegados.
 */
export interface IaCapacidades {
  verContenido: boolean;
  exportar: boolean;
}

/** `GET /api/ia-consumo/catalogos`: listas cerradas para los selects, la ventana vigente, el tope y las capacidades. */
export interface IaCatalogos {
  origenes: string[];
  resultados: string[];
  tiposTarea: string[];
  proveedores: string[];
  procesos: IaProcesoCatalogo[];
  modulos: string[];
  ventana: IaVentana;
  exportacion: IaExportacionInfo;
  capacidades: IaCapacidades;
}

/** Filtros de la búsqueda. Van en el cuerpo (AGENTS §14): ningún dato personal viaja en la URL. */
export interface IaFiltros {
  usuario?: string;
  placa?: string;
  entidad?: string;
  origen?: string;
  modulo?: string;
  proceso?: string;
  tipoTarea?: string;
  proveedor?: string;
  modelo?: string;
  resultado?: string;
}

/** Cuerpo de `POST /api/ia-consumo/registros/buscar`. */
export interface IaBusquedaCuerpo {
  desde: string;
  hasta: string;
  cursor?: string;
  filtros?: IaFiltros;
}

/** Una fila de `ia_consumo_log` en la lista. Sin `error_mensaje` ni `metadatos` (van en el detalle). */
export interface IaRegistroLista {
  id: string;
  correlacionId: string;
  intento: number;
  pasada: number;
  fechaInicio: string;
  fechaFin: string;
  latenciaMs: number;
  aplicativo: string;
  servicio: string;
  ambiente: string;
  tenantId: string | null;
  usuarioId: string | null;
  usuarioLogin: string | null;
  origen: string;
  modulo: string;
  proceso: string;
  tipoTarea: string;
  placa: string | null;
  entidadTipo: string | null;
  entidadId: string | null;
  archivoMime: string | null;
  archivoBytes: number | null;
  archivoPaginas: number | null;
  archivoSha256: string | null;
  proveedor: string;
  modeloSolicitado: string | null;
  modeloRespondido: string | null;
  idRespuestaProveedor: string | null;
  maxTokens: number | null;
  promptCodigo: string | null;
  promptVersion: string | null;
  promptHash: string | null;
  httpStatus: number;
  resultado: string;
  stopReason: string | null;
  errorCodigo: string | null;
  tokensEntrada: number;
  tokensSalida: number;
  tokensCacheLectura: number;
  tokensCacheEscritura: number;
  costoUsdEstimado: string | null;
}

/**
 * `GET /api/ia-consumo/registros/:id`: la fila completa, salvo `metadatos` si pesa más de 4 096 bytes (entonces va
 * `null` y `metadatosBytes` dice cuánto pesa). Dice si hay contenido guardado y cuánto mide, sin traerlo.
 */
export interface IaRegistroDetalle extends IaRegistroLista {
  errorMensaje: string | null;
  metadatos: Record<string, unknown> | null;
  metadatosBytes: number | null;
  tieneContenido: boolean;
  bytesPrompt: number | null;
  bytesRespuesta: number | null;
  /** Aproximado: el texto mide 65 533 bytes o más. Un texto de esa medida puede no estar recortado. */
  posiblementeRecortado: boolean;
  /** Hasta 20 registros de la misma correlación dentro de la ventana, sin el propio. */
  relacionados: IaRegistroLista[];
}

export interface IaBusquedaRespuesta {
  items: IaRegistroLista[];
  siguienteCursor: string | null;
}

/** Cuerpo de error del visor: `codigo` es estable para ramificar; `error` es el texto para la persona usuaria. */
export interface IaErrorRespuesta {
  error: string;
  codigo: string;
}

/**
 * Cuerpo de `POST /api/ia-consumo/registros/:id/contenido`. El motivo tiene de `IA_MOTIVO_MIN` a `IA_MOTIVO_MAX`
 * caracteres, sin caracteres de control, sin seis o más dígitos seguidos y sin correos; queda en la auditoría.
 */
export interface IaContenidoCuerpo {
  motivo: string;
}

/** Respuesta del contenido: el texto guardado de la llamada. Cualquiera de los dos puede no haberse guardado. */
export interface IaContenidoRespuesta {
  promptTexto: string | null;
  respuestaTexto: string | null;
}

/**
 * Cuerpo de `POST /api/ia-consumo/registros/exportar`: el de la búsqueda sin cursor, con la misma ventana y el mismo
 * rango. La respuesta es `text/csv` (UTF-8 con BOM, `;`, CRLF) con las columnas de `ia_consumo_log`, sin contenido.
 */
export type IaExportacionCuerpo = Omit<IaBusquedaCuerpo, 'cursor'>;

/** 422 de la exportación: el filtro supera el tope y no se escribe ningún fichero. */
export interface IaExportacionDemasiadoGrande extends IaErrorRespuesta {
  codigo: 'export_demasiado_grande';
  tope: number;
}
