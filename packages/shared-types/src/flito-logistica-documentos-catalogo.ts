// Épica #15055, B1a (ADR-0063) — Catálogo de documentos que se recogen. Contrato de
// `/api/flito/logistica/documentos-recogida` (función `logistica.motivos.gestionar`, «Gestionar catálogos de Logística»).
//
// Módulo PURO (sin zod ni side-effects): lo consumen API y web. Los esquemas Zod viven en la ruta.
//
// La `clave` identifica al documento en todo el módulo: es el `tipoDocumento` de las llaves, de los documentos y de los
// ítems (FK por clave, 0370). La genera el servidor a partir del nombre al crear y es inmutable. LT (`licencia_transito`)
// y placa (`placa`) son del sistema: no se renombran ni se borran (no hay DELETE), pero sí se desactivan o dejan de ser
// por defecto.
//
// Invariante (ADR-0063 §Reglas 1): siempre queda al menos una entrada activa y por defecto. Desactivar una entrada por
// defecto también le quita la marca; una entrada inactiva no se marca por defecto.

/** Una entrada del catálogo. Sin PII. */
export interface DocumentoRecogidaCatalogoDto {
  id: string;
  /** Inmutable; la genera el servidor. Es el `tipoDocumento` de las llaves y DTO de la recogida. */
  clave: string;
  nombre: string;
  activo: boolean;
  /** Se espera en todo trámite en logística que aún no ha salido (ADR-0063 §Reglas 2). */
  porDefecto: boolean;
  /** LT y placa: no se renombran (409 `DOCUMENTO_RECOGIDA_DEL_SISTEMA`). */
  esSistema: boolean;
  orden: number;
  /** ISO 8601. */
  actualizadoEn: string;
}

/** `POST /` → 201 `DocumentoRecogidaCatalogoDto`. `nombre`: `trim`, 1..120. La clave NO la elige el cliente. */
export interface CrearDocumentoRecogidaCuerpo {
  nombre: string;
  orden?: number;
  porDefecto?: boolean;
}

/** `PATCH /:id` → `DocumentoRecogidaCatalogoDto`. Al menos un campo. */
export interface EditarDocumentoRecogidaCuerpo {
  nombre?: string;
  orden?: number;
  porDefecto?: boolean;
}

/** `PATCH /:id/estado`. */
export interface CambiarEstadoDocumentoRecogidaCuerpo {
  activo: boolean;
}

export interface CambiarEstadoDocumentoRecogidaRespuesta {
  documento: DocumentoRecogidaCatalogoDto;
  /**
   * Documentos físicos de esa clave cuyo ciclo sigue abierto (estado distinto de `entregado` y `devuelto`). Desactivar no
   * los toca: siguen su ciclo. La UI lo muestra como aviso de página cuando es > 0.
   */
  documentosAbiertos: number;
}

/** El documento de un hito o de una lista: la clave y su nombre del catálogo (el nombre viaja en el DTO, ADR-0063). */
export interface DocumentoRefDto {
  clave: string;
  nombre: string;
}

export const MAX_NOMBRE_DOCUMENTO_RECOGIDA = 120;

/** `codigo` de los 409 del catálogo (cuerpo `{ error, codigo }`). */
export const CODIGOS_ERROR_DOCUMENTO_RECOGIDA = [
  'DOCUMENTO_RECOGIDA_DUPLICADO',
  'DOCUMENTO_RECOGIDA_DEL_SISTEMA',
  'ULTIMO_POR_DEFECTO',
  'DOCUMENTO_RECOGIDA_INACTIVO',
] as const;
export type CodigoErrorDocumentoRecogida = (typeof CODIGOS_ERROR_DOCUMENTO_RECOGIDA)[number];
