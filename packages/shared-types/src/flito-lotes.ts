// Épica #14782 (ADR-0057) — Lote «entregado» para FLIT 2: FLITO arma el lote y muestra un texto copiable;
// FLIT 2 lo aplica (asignado → entregado) y la lectura incremental trae el estado de vuelta. FLITO concilia.
// FLITO nunca escribe estado en FLIT 2.

/**
 * Estados del lote. `generado`/`parcial` son abiertos; `aplicado`/`expirado`/`anulado` son terminales.
 * `anulado` (R2) no lo deriva `estadoLote()`: solo lo pone la acción «Anular lote».
 */
export const ESTADOS_LOTE = ['generado', 'parcial', 'aplicado', 'expirado', 'anulado'] as const;
export type EstadoLote = (typeof ESTADOS_LOTE)[number];
export const ESTADOS_LOTE_ABIERTO: readonly EstadoLote[] = ['generado', 'parcial'];

export const RESULTADOS_ITEM_LOTE = ['pendiente', 'aplicado', 'expirado', 'retirado'] as const;
export type ResultadoItemLote = (typeof RESULTADOS_ITEM_LOTE)[number];

export type ModoSeleccionLote = 'ids' | 'filtro';
export const ESTADO_DESTINO_LOTE = 'entregado' as const;
/** Días de vigencia del lote: vencido con pendientes → `expirado`. */
export const VIGENCIA_LOTE_DIAS = 7;

/**
 * Motivo por el que un trámite entra (`elegible`) o no al lote. Precedencia fija (la del `CASE` SQL
 * `MOTIVO_LOTE` y la de `elegibleParaLote()`): no_flit2 → no_asignado → flit2_no_asignado →
 * en_lote_abierto → sin_concepto_flito → soat_pendiente → impuesto_pendiente.
 * `flit2_no_asignado` (R1): estado FLITO `asignado` pero FLIT 2 lo tiene en otro estado (Preparado…).
 */
export const MOTIVOS_LOTE = [
  'elegible', 'no_flit2', 'no_asignado', 'flit2_no_asignado', 'en_lote_abierto',
  'sin_concepto_flito', 'soat_pendiente', 'impuesto_pendiente',
] as const;
export type MotivoLote = (typeof MOTIVOS_LOTE)[number];
export type MotivoDescarteLote = Exclude<MotivoLote, 'elegible'>;

export const MOTIVO_LOTE_LABEL: Record<MotivoDescarteLote, string> = {
  no_flit2: 'No viene de FLIT 2',
  no_asignado: 'No está en Asignado o está retenido',
  flit2_no_asignado: 'En FLIT 2 no está en Asignado',
  en_lote_abierto: 'Ya está en otro lote abierto',
  sin_concepto_flito: 'Sin SOAT ni impuesto gestionado por FLITO',
  // Bug #15143: las claves se conservan (contrato y filas históricas); significan «falta solicitar».
  soat_pendiente: 'SOAT sin solicitar',
  impuesto_pendiente: 'Impuesto sin solicitar',
};

export const ESTADO_LOTE_LABEL: Record<EstadoLote, string> = {
  generado: 'Generado',
  parcial: 'Parcial',
  aplicado: 'Aplicado',
  expirado: 'Expirado',
  anulado: 'Anulado',
};

export const RESULTADO_ITEM_LOTE_LABEL: Record<ResultadoItemLote, string> = {
  pendiente: 'Pendiente',
  aplicado: 'Aplicado',
  expirado: 'Expirado',
  retirado: 'Retirado',
};

/** LT-NNNN: código visible del lote y clave de idempotencia en FLIT 2. */
export function codigoLote(numero: number): string {
  return `LT-${String(numero).padStart(4, '0')}`;
}

/**
 * Estado derivado de un lote abierto a partir de sus conteos. Espejo del `CASE` SQL de la conciliación.
 * `pendientes` cuenta los ítems sin cerrar al momento de vencer (pendiente o expirado en este barrido).
 * - con pendientes y sin vencer: `generado` (0 aplicados) o `parcial` (≥ 1);
 * - con pendientes y vencido: `expirado` (los conteos muestran k de n);
 * - sin pendientes: `aplicado` si ≥ 1 aplicado; `expirado` si todos fueron retirados.
 * Nunca devuelve `anulado`: es terminal y lo pone solo la acción «Anular lote».
 */
export function estadoLote(c: { nItems: number; aplicados: number; pendientes: number; vencido: boolean }): {
  estado: EstadoLote;
  abierto: boolean;
} {
  let estado: EstadoLote;
  if (c.pendientes > 0) estado = c.vencido ? 'expirado' : c.aplicados > 0 ? 'parcial' : 'generado';
  else estado = c.aplicados > 0 ? 'aplicado' : 'expirado';
  return { estado, abierto: ESTADOS_LOTE_ABIERTO.includes(estado) };
}

export type SeleccionLote =
  | { tipo: 'ids'; tramiteIds: string[] }
  | { tipo: 'filtro'; filtros: Record<string, string> };

export interface PrevisualizacionLote {
  /** Trámites del universo (selección o filtro). */
  n: number;
  /** Los que entran al lote. */
  k: number;
  nCompanias: number;
  descartes: Partial<Record<MotivoDescarteLote, number>>;
}

export interface LoteResumen {
  id: string;
  numero: number;
  codigo: string;
  estado: EstadoLote;
  abierto: boolean;
  destino: typeof ESTADO_DESTINO_LOTE;
  modoSeleccion: ModoSeleccionLote;
  nSeleccionados: number;
  nItems: number;
  nAplicados: number;
  nPendientes: number;
  nCompanias: number;
  creadoPor: string;
  creadoEn: string;
  venceEn: string;
  cerradoEn: string | null;
  /** R2: nombre de quien anuló el lote; null salvo estado `anulado`. */
  anuladoPor: string | null;
}

export interface LoteDetalle extends LoteResumen {
  /** Texto copiable para FLIT 2: cabecera + una línea `idFlit2\tradicado` por ítem. Sin PII. */
  texto: string;
}

export interface ListadoLotes {
  items: LoteResumen[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ItemLote {
  tramiteId: string;
  orden: number;
  idFlit2: string;
  radicado: string;
  companiaNombre: string;
  /** Concesión (cabeza de red) de la compañía, o null. Solo nombre. */
  concesion: string | null;
  /** Tránsito del trámite (nombre de FLIT). */
  transito: string | null;
  placa?: string | null;
  resultado: ResultadoItemLote;
  asignadoDesde: string | null;
  flitEstadoActual: string | null;
  flitEstadoFinal: string | null;
  /** Hora en que FLITO detectó el cambio (no la de FLIT 2). */
  conciliadoEn: string | null;
}

export interface ListadoItemsLote {
  items: ItemLote[];
  total: number;
  page: number;
  pageSize: number;
}

/** Campo `lote` de la fila de la bandeja de trámites. */
export interface EstadoLoteDeFila {
  elegible: boolean;
  abierto: { id: string; codigo: string } | null;
}
