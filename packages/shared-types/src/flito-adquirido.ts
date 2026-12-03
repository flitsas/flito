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

// ── Épica #14596, bloque 6 (D7): permisos de «Administración › Procesos automáticos» ─────────────
// Las guardas del API de los interruptores del detector y de la vigencia SOAT (`/api/flito/sync/detector-adquirido…`
// y `/api/flito/sync/vigencia-soat…`), y lo que la web consulta con `hasFuncion`. Las concede el ítem
// `pagina.procesos_automaticos` por sus acciones `accion.procesos_automaticos.ver` / `.configurar` (0336).

/** Ver el estado, la hora y la última corrida de los dos procesos (las dos GET). */
export const FUNCION_PROCESOS_AUTOMATICOS_VER = 'procesos_automaticos.corridas.ver';
/** Encender/apagar, cambiar la hora y relanzar el detector (los PUT y el POST de reintento). */
export const FUNCION_PROCESOS_AUTOMATICOS_CONFIGURAR = 'procesos_automaticos.corridas.configurar';

// ── Épica #14596, bloque 3: interruptor del detector nocturno de adquirido ──────────────────────
// `GET /api/flito/sync/detector-adquirido` y `PUT /api/flito/sync/detector-adquirido/interruptor`.

/** El interruptor de sistema del detector y su hora (tabla `flito_adquirido_detector_interruptor`, 0332). */
export interface InterruptorDetectorAdquirido {
  encendido: boolean;
  /** Hora de arranque de la corrida diaria en Bogotá, `HH:MM` (00:00–19:00; sembrada 00:10). */
  hora: string;
  /** ISO del último cambio (interruptor u hora); `null` = nadie lo ha cambiado (sembrado apagado a las 00:10). */
  actualizadoEn: string | null;
  /** Nombre visible de quien lo cambió (no el correo); `null` si nadie lo ha cambiado. */
  actualizadoPor: string | null;
}

// ── Épica #14596, bloque 5: estado visible de la corrida (diseño slim b5, D6) ─────────────────────────

/** Tipo de un intento del día. No se persiste: se deriva de `manual` e `intento` de la fila. */
export const TIPOS_INTENTO_DETECTOR = ['corrida', 'reintento_automatico', 'reintento_manual'] as const;
export type TipoIntentoDetector = (typeof TIPOS_INTENTO_DETECTOR)[number];

/** Consolidado del día: cada vehículo una vez, con su último resultado. Solo conteos. */
export interface ConteosCorridaDetector {
  /** `adquiridos + sinRegistro + sinRespuesta`. */
  procesados: number;
  /** «Marcados como adquiridos»: marcas NUEVAS del día (SOAT + derechos). */
  adquiridos: number;
  /** «Sin registro en el RUNT»: el RUNT respondió y no hubo marca nueva. */
  sinRegistro: number;
  /** «El RUNT no respondió». */
  sinRespuesta: number;
}

/** El intento que está corriendo ahora mismo (`ejecutando = true`). */
export interface IntentoEnEjecucionDetector {
  tipo: TipoIntentoDetector;
  /** ISO de `iniciada_en` del intento. */
  inicio: string;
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
  /** Suma de verificados de todos los intentos del día. Se mantiene; la web deja de usarlo (bloque 5). */
  verificados: number;
  /** Vehículos que quedaron sin verificar en el último intento. Se mantiene; la web deja de usarlo (bloque 5). */
  sinVerificar: number;
  /**
   * ISO del próximo reintento automático si hay uno programado; `null` si no, si el detector está apagado
   * y si la corrida no es de hoy en Bogotá (bloque 6, D4: el cron nunca lanza el reintento de un día
   * anterior). Si es de hoy, la hora PUEDE estar en el pasado: significa «vencido, lo lanza el próximo
   * latido del cron» (≤ 5 min). La web no debe mostrarla como una hora futura.
   */
  proximoIntentoEn: string | null;
  /** `true` si el último intento sigue abierto y con latido reciente. */
  ejecutando: boolean;
  /** El intento en curso; `null` si `ejecutando` es `false`. */
  intentoEnEjecucion: IntentoEnEjecucionDetector | null;
  /** Consolidado del día; `null` si el día tiene filas anteriores a la migración de avance (sin desglose). */
  conteos: ConteosCorridaDetector | null;
  /** Vehículos del universo de la corrida; solo con `ejecutando` y tipo `corrida`, si no `null`. */
  universo: number | null;
  /** El último intento cerró por una falla de FLITO o el proceso murió sin cerrarlo (latido caducado). */
  falloInterno: boolean;
  /** Regla única del servidor: `true` si el POST de reintento manual está disponible ahora. */
  reintentoManualDisponible: boolean;
  /**
   * Bloque 6b: cuántos SOAT solicitados y cuántos derechos aprobados revisa el ÚLTIMO intento del día (la
   * fila de mayor `intento`). `null` = desconocido (intento anterior a la migración 0337).
   */
  desglose: DesgloseCorridaDetector | null;
}

/** Desglose del universo de un intento del detector. Solo conteos. */
export interface DesgloseCorridaDetector {
  soat: number;
  derechos: number;
}

/** Respuesta del GET y de los dos PUT: el interruptor más la última corrida (`null` = nunca corrió aquí). */
export interface EstadoDetectorAdquirido extends InterruptorDetectorAdquirido {
  ultimaCorrida: UltimaCorridaDetectorAdquirido | null;
}

/**
 * Rango admitido de la hora de arranque (CHECK de la 0332). Con la ventana de arranque de 60 min, tres
 * reintentos horarios y el latido de 5 min, el tope 19:00 deja el último reintento antes de la medianoche.
 */
export const HORA_DETECTOR_ADQUIRIDO = { min: '00:00', max: '19:00' } as const;

/**
 * Por qué el reintento manual no está disponible (orden de evaluación de la regla del servidor).
 * `runt_ocupado` (bloque 6, D3) solo lo produce el POST: el candado del RUNT lo tiene la verificación de
 * vigencia SOAT y el detector no tiene un intento en ejecución. La regla del GET no lo emite.
 */
export const CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE =
  ['apagado', 'ya_en_ejecucion', 'sin_corrida_hoy', 'fallo_interno', 'sin_pendientes', 'runt_ocupado'] as const;
export type CodigoReintentoDetectorNoDisponible = (typeof CODIGOS_REINTENTO_DETECTOR_NO_DISPONIBLE)[number];

/**
 * Cuerpo del 409 de `POST /api/flito/sync/detector-adquirido/reintento`: el motivo y el estado vigente,
 * para que la UI lo aplique sin otro GET. El 200 responde `EstadoDetectorAdquirido`.
 */
export interface RespuestaReintentoDetectorNoDisponible {
  error: string;
  codigo: CodigoReintentoDetectorNoDisponible;
  estado: EstadoDetectorAdquirido;
}

// ── Épica #14596, bloque 6: verificación diaria de vigencia SOAT, proceso aparte con su interruptor ──
// `GET /api/flito/sync/vigencia-soat` y `PUT …/vigencia-soat/interruptor` y `…/hora`.

/**
 * La última corrida de la verificación de vigencia RUNT de los SOAT con comprobante
 * (`flito_soat_vigencia_corridas`, 0335). Solo conteos, sin identificadores de vehículo.
 */
export interface UltimaCorridaVigenciaSoat {
  /** Día de la corrida en Bogotá, `YYYY-MM-DD`. */
  dia: string;
  /** Estado del último intento del día (mismo vocabulario de la tabla). */
  estado: 'en_curso' | 'completa' | 'parcial';
  /** Suma de verificados de todos los intentos del día. */
  verificados: number;
  /** `fallidos` del último intento: los que quedaron pendientes porque el RUNT no respondió. */
  sinRespuesta: number;
  /**
   * ISO del próximo reintento automático; `null` si no hay, si la vigencia está apagada o si la corrida no
   * es de hoy en Bogotá. Si es de hoy puede estar en el pasado («vencido, lo lanza el próximo latido»).
   */
  proximoIntentoEn: string | null;
}

/**
 * Respuesta del GET y de los dos PUT de la vigencia: el interruptor (misma forma que el del detector) más
 * la última corrida (`null` = nunca corrió aquí). No se llama `EstadoVigenciaSoat`: ese nombre ya existe
 * con otro sentido (`vigente | sin_registro | no_verificado`).
 */
export interface EstadoVigenciaSoatSync extends InterruptorDetectorAdquirido {
  ultimaCorrida: UltimaCorridaVigenciaSoat | null;
}
