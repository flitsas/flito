// FLITO Logística — tramos con medio y cobro una vez por trámite (Épica #15021, ADR-0062 (b) y (d)).
//
// Un tramo es un viaje (`flito_logistica_traslados`) con su MEDIO. Cada línea congela el concepto con que se fijó
// su precio (`concepto_precio`). Las listas de aquí son las mismas que los CHECK de la migración 0362: si cambia
// una, cambia la otra.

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
 * Claves de los motivos de llegada a FLIT que usa el sistema (`flito_logistica_motivos_llegada.clave`). La 0362
 * garantiza las dos, activas. Los tramos automáticos buscan su motivo por clave, nunca por nombre.
 */
export const CLAVES_MOTIVO_LLEGADA_SISTEMA = ['ruta_por_flit', 'correo_externo'] as const;
export type ClaveMotivoLlegadaSistema = (typeof CLAVES_MOTIVO_LLEGADA_SISTEMA)[number];
