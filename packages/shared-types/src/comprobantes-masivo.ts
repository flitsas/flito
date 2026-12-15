// Comprobantes — aplicar / descartar en MASIVO (Bug #15068, Ítem 6). Contrato de los dos endpoints
//   POST /api/flito/comprobantes/aplicar-masivo   { ids }
//   POST /api/flito/comprobantes/descartar-masivo { ids, motivo }
// Solo comprobantes PENDIENTES; tope por operación; resultado PARCIAL (cada uno en su propia transacción).

/** Tope de comprobantes por operación masiva (400 si se excede). */
export const TOPE_COMPROBANTES_MASIVO = 100;

export const ResultadoFilaMasivo = {
  APLICADO: 'aplicado',
  DESCARTADO: 'descartado',
  OMITIDO: 'omitido',
  FALLIDO: 'fallido',
} as const;

export type ResultadoFilaMasivo = (typeof ResultadoFilaMasivo)[keyof typeof ResultadoFilaMasivo];

export interface FilaMasivoComprobanteDto {
  id: string;
  resultado: ResultadoFilaMasivo;
  /** Copy claro para la persona: por qué se omitió o falló (null si se aplicó/descartó). */
  motivo: string | null;
}

export interface ResumenMasivoComprobantesDto {
  solicitados: number;
  aplicados: number;
  descartados: number;
  omitidos: number;
  fallidos: number;
}

export interface ResultadoMasivoComprobantesDto {
  resumen: ResumenMasivoComprobantesDto;
  filas: FilaMasivoComprobanteDto[];
}
