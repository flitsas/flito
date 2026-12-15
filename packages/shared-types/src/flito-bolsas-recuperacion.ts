// FLITO — Bug #15068: recuperación de movimientos de bolsa y soportes de los movimientos.
//
// Contrato (backend → UI):
//   POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/preview   body RecuperacionPreviewRequest → RecuperacionPreviewDto
//   POST /api/flito/bolsas/bolsa/:bolsaId/recuperar/aplicar   body RecuperacionAplicarRequest → RecuperacionAplicarDto
// Sirven para bolsas de tránsito y de compañía (el servidor decide por la bolsa).

/** Soporte del comprobante que originó un movimiento. */
export interface SoporteMovimientoDto {
  /** `original` = el archivo tal como entró; `aplicado` = el que ve el destino (SOAT/impuesto/derecho). */
  tipo: 'original' | 'aplicado';
  soporteId: string;
  nombreArchivo: string;
  contentType: string;
}

/** Respuesta de `GET /api/flito/bolsas/movimientos/:movimientoId/movimientos-bolsa/:movimientoId/archivo?aplicado=0|1`. */
export interface ArchivoMovimientoDto { url: string }

export interface RecuperacionPreviewRequest {
  /** Base 1. Por defecto 1. */
  pagina?: number;
  /** 1–100. Por defecto 50. */
  limite?: number;
}

export interface RecuperacionAplicarRequest {
  /** Máximo de comprobantes a procesar en esta llamada (1–200, por defecto 100). Reintentar hasta `pendientes = 0`. */
  limite?: number;
}

export type ResultadoRecuperacionFila = 'aplicable' | 'omitido';

export interface RecuperacionFilaDto {
  comprobanteId: string;
  tramiteId: string;
  idFlit: string | null;
  placa: string | null;
  concepto: string;
  valor: number;
  /** ISO 8601. */
  aplicadoEn: string;
  resultado: ResultadoRecuperacionFila;
  /** Motivo de omisión (`MotivoOmisionDescuento` u otro: `otra_bolsa`, `sin_movimiento`); null si es aplicable. */
  motivo: string | null;
}

export interface RecuperacionPreviewDto {
  bolsaId: string;
  alcance: 'compania' | 'transito';
  /** Mes calendario en curso (hora Colombia), 'YYYY-MM'. */
  periodo: string;
  bolsaActiva: boolean;
  /** Comprobantes candidatos revisados (sin movimiento vivo en la bolsa). */
  candidatos: number;
  aplicables: number;
  valorAplicable: number;
  omitidos: number;
  /** true si había más de `TOPE_CANDIDATOS` y el conteo es parcial. */
  truncado: boolean;
  pagina: number;
  limite: number;
  /** Aplicables primero, luego omitidos; paginada. */
  filas: RecuperacionFilaDto[];
}

export type ResultadoRecuperacionAplicar = 'aplicado' | 'omitido' | 'error';

export interface RecuperacionAplicarFilaDto {
  comprobanteId: string;
  tramiteId: string;
  concepto: string;
  valor: number;
  resultado: ResultadoRecuperacionAplicar;
  motivo: string | null;
  movimientoId: string | null;
}

export interface RecuperacionAplicarDto {
  bolsaId: string;
  alcance: 'compania' | 'transito';
  procesados: number;
  aplicados: number;
  omitidos: number;
  errores: number;
  valorAplicado: number;
  /** Candidatos que quedaron sin procesar por `limite`: volver a llamar. */
  pendientes: number;
  filas: RecuperacionAplicarFilaDto[];
}

export const TOPE_CANDIDATOS_RECUPERACION = 2000;
