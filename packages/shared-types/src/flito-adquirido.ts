// Épica #14596 (ADR-0055): «adquirido» separado de «valor pagado».
// «Adquirido» = el RUNT confirma que el concepto (SOAT, impuesto o derecho) se compró. No exige soporte.
// «Valor pagado» / `pagado` sigue naciendo solo de la factura (RN-03). Son hechos ortogonales: el adquirido
// no es un estado nuevo y no toca `estado`.

/** Fuente que confirma la compra. Vocabulario cerrado: cada concepto tiene la suya. */
export const FUENTES_ADQUIRIDO = ['runt_vigencia', 'runt_impuesto', 'runt_derecho'] as const;
export type FuenteAdquirido = (typeof FUENTES_ADQUIRIDO)[number];

/** Lo que la API expone de un concepto respecto de su compra. */
export interface ConceptoAdquirido {
  /** Instante ISO en que el RUNT confirmó la compra; `null` si no consta. */
  adquiridoEn: string | null;
  /** `true` cuando está adquirido y todavía no tiene soporte (ver `adquiridoSinSoporte`). */
  sinSoporte: boolean;
}

/** Estados en los que el concepto ya no está «adquirido sin soporte»: o ya se pagó, o se descartó. */
const ESTADOS_FUERA_DE_MARCA_ADQUIRIDO: readonly string[] = ['pagado', 'descartado'];

/**
 * Predicado puro de la marca «adquirido sin soporte» (ADR-0055, derivado, nunca persistido).
 * Aplica a SOAT e impuestos: `adquirido_en` poblado y el estado no es `pagado` ni `descartado`.
 * Derechos no usa este predicado: su marca depende de la cola `flito_derechos_por_verificar`
 * y de la ausencia de `flito_derechos_tramite`.
 */
export function adquiridoSinSoporte(
  estado: string | null | undefined,
  adquiridoEn: string | null | undefined,
): boolean {
  return adquiridoEn != null && !ESTADOS_FUERA_DE_MARCA_ADQUIRIDO.includes(estado ?? '');
}

// ── Épica #14596, bloque 3: interruptor del detector nocturno de adquirido ──────────────────────
// `GET /api/flito/sync/detector-adquirido` y `PUT /api/flito/sync/detector-adquirido/interruptor`.

/** El interruptor de sistema del detector y su hora (tabla `flito_adquirido_detector_interruptor`, 0331). */
export interface InterruptorDetectorAdquirido {
  encendido: boolean;
  /** Hora de arranque de la corrida diaria en Bogotá, `HH:MM` (00:00–19:00; sembrada 00:10). */
  hora: string;
  /** ISO del último cambio (interruptor u hora); `null` = nadie lo ha cambiado (sembrado apagado a las 00:10). */
  actualizadoEn: string | null;
  /** Nombre visible de quien lo cambió (no el correo); `null` si nadie lo ha cambiado. */
  actualizadoPor: string | null;
}

/**
 * La corrida más reciente del detector (`flito_soat_verificacion_corridas`, 0177): solo conteos, sin
 * ningún identificador de vehículo. Misma semántica que el estado del día que usa el cron.
 */
export interface UltimaCorridaDetectorAdquirido {
  /** Día de la corrida en Bogotá, `YYYY-MM-DD`. */
  dia: string;
  /** Estado del último intento del día. */
  estado: 'en_curso' | 'completa' | 'parcial';
  /** Suma de verificados de todos los intentos del día. */
  verificados: number;
  /** Vehículos que quedaron sin verificar en el último intento. */
  sinVerificar: number;
  /** ISO del próximo reintento si hay uno programado; `null` si no. */
  proximoIntentoEn: string | null;
}

/** Respuesta del GET y de los dos PUT: el interruptor más la última corrida (`null` = nunca corrió aquí). */
export interface EstadoDetectorAdquirido extends InterruptorDetectorAdquirido {
  ultimaCorrida: UltimaCorridaDetectorAdquirido | null;
}

/**
 * Rango admitido de la hora de arranque (CHECK de la 0331). Con la ventana de arranque de 60 min, tres
 * reintentos horarios y el latido de 5 min, el tope 19:00 deja el último reintento antes de la medianoche.
 */
export const HORA_DETECTOR_ADQUIRIDO = { min: '00:00', max: '19:00' } as const;
