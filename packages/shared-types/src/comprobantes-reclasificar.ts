// Comprobantes — RECLASIFICAR el concepto de uno o varios comprobantes YA APLICADOS (Bug #15068).
//   POST /api/flito/comprobantes/reclasificar-preview { ids, concepto }   → no escribe
//   POST /api/flito/comprobantes/reclasificar         { ids, concepto }   → desaplica y reaplica con el concepto nuevo
//   POST /api/flito/comprobantes/buscar               { ...filtros }      → el listado con filtros por BODY (placa = PII)
// Solo comprobantes `aplicado` + `es_pago` cuyo `aplicado_en` cae en el MES CALENDARIO ACTUAL (hora Colombia).
// Una operación individual es la misma con `ids` de un elemento. Tope: `TOPE_COMPROBANTES_MASIVO`.

import type { AlcanceBolsa, DescuentoBolsaDto } from './flito-bolsas.js';
import type { ConceptoCosto } from './flito-conceptos.js';
import type { OrigenCargaComprobante } from './flito-outlook-ingesta.js';

export const ResultadoFilaReclasificar = {
  RECLASIFICADO: 'reclasificado',
  OMITIDO: 'omitido',
  FALLIDO: 'fallido',
} as const;
export type ResultadoFilaReclasificar = (typeof ResultadoFilaReclasificar)[keyof typeof ResultadoFilaReclasificar];

/** Una bolsa que descontaría (preview) o descontó (ejecución) por el comprobante reclasificado. */
export interface BolsaDestinoReclasificarDto {
  bolsaId: string;
  nombre: string;
  alcance: AlcanceBolsa;
  valor: number;
}

export interface FilaReclasificarPreviewDto {
  id: string;
  tramiteId: string | null;
  idFlit: string | null;
  placa: string | null;
  conceptoActual: ConceptoCosto | null;
  conceptoNuevo: ConceptoCosto;
  valor: number | null;
  /** `reclasificable` = la simulación (que se deshace) terminó bien. */
  resultado: 'reclasificable' | 'omitido';
  motivo: string | null;
  /** Vacío si omitido o si ninguna bolsa descuenta (autogestionado, sin bolsa, etc.). */
  bolsaDestino: BolsaDestinoReclasificarDto[];
}

export interface ResumenReclasificarPreviewDto {
  solicitados: number;
  reclasificables: number;
  omitidos: number;
  /** Suma de lo que las bolsas descontarían (compañía + tránsito). */
  valorADescontar: number;
}

export interface ReclasificarPreviewDto {
  resumen: ResumenReclasificarPreviewDto;
  filas: FilaReclasificarPreviewDto[];
}

export interface FilaReclasificarDto {
  id: string;
  resultado: ResultadoFilaReclasificar;
  /** Por qué se omitió o falló (null si se reclasificó). */
  motivo: string | null;
  conceptoAnterior: ConceptoCosto | null;
  /** Movimientos de bolsa que dejó el nuevo concepto (vacío si omitido/fallido o sin bolsa). */
  descuentos: DescuentoBolsaDto['movimientos'];
  /** Por qué una bolsa NO descontó (autogestionado, sin bolsa, ya cubierto…). */
  descuentosOmitidos: DescuentoBolsaDto['omitidos'];
}

export interface ResumenReclasificarDto {
  solicitados: number;
  reclasificados: number;
  omitidos: number;
  fallidos: number;
}

export interface ResultadoReclasificarDto {
  resumen: ResumenReclasificarDto;
  filas: FilaReclasificarDto[];
}

/**
 * Cuerpo de `POST /api/flito/comprobantes/buscar`: los mismos filtros del `GET /` (todos combinables) más los
 * tres nuevos. `idFlit` y `placa` van por body porque la placa es PII (no va en la URL).
 */
export interface BuscarComprobantesBodyDto {
  estado?: string;
  concepto?: ConceptoCosto;
  motivo?: string;
  loteId?: string;
  tramiteId?: string;
  asociacion?: string;
  /** Texto: id FLIT del trámite (coincidencia exacta o por prefijo, normalizado a mayúsculas, sin espacios). 2..30 caracteres. */
  idFlit?: string;
  /** Texto: placa del trámite (exacta o prefijo de al menos 3 caracteres; mayúsculas, sin espacios ni guiones). */
  placa?: string;
  /** Aplicados con pago y valor > 0 que NO tienen un movimiento de bolsa vivo (ni compañía ni tránsito). */
  sinDescuentoBolsa?: boolean;
  /**
   * Épica #15147: cómo llegó el comprobante. `'correo'` = ingesta de Outlook; `'manual'` = carga manual, e INCLUYE las
   * filas históricas con `origen_carga` NULL. Fuera del enum → 400. Ausente = todos. No es PII (puede ir en query del GET).
   */
  origenCarga?: OrigenCargaComprobante;
  page?: number;
  pageSize?: number;
}
