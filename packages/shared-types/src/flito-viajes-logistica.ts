// FLITO — Viajes adicionales de logística por trámite (HU #12619, Feature #12617, Épica #12244).
//
// El primer viaje de un trámite está incluido en la tarifa de logística; cada viaje ADICIONAL se
// registra aquí con su precio: `inicial` copia la tarifa de logística vigente de la compañía en ese
// instante (snapshot inmutable), `manual` fija el precio a mano. La numeración arranca en 2 y no se
// renumera al quitar. Nada de esto sale en las actas ni en su PDF: es información de cobro.
//
// Épica #15055, B3 (ADR-0065): la causal sale del catálogo «Motivos de viaje» y cada viaje dice quién lo hace (el
// proveedor o un tercero). Las filas y los sellos de antes conservan su causal de siempre y quedan sin gestor.

import type { TipoDocumentoRecogida } from './flito-logistica-recogida.js';
import type { ConceptoLineaTramo, MedioTramo } from './flito-logistica-tramos.js';

/** Cómo se fijó el precio del viaje. */
export const MODOS_PRECIO_VIAJE = ['inicial', 'manual'] as const;
export type ModoPrecioViaje = (typeof MODOS_PRECIO_VIAJE)[number];

/** Quién hace el viaje: el proveedor de logística o un tercero (una transportadora). FLITO no tiene mensajeros propios. */
export const GESTORES_VIAJE = ['proveedor', 'tercero'] as const;
export type GestorViaje = (typeof GESTORES_VIAJE)[number];

/** Las claves de antes de B3: solo para leer filas y sellos viejos. Lo nuevo lleva `motivoId`, del catálogo. */
export type MotivoViajeLegado = 'devolucion' | 'segunda_entrega' | 'documento_faltante' | 'otro';

export const MOTIVO_VIAJE_LOGISTICA_LABEL: Record<MotivoViajeLegado, string> = {
  devolucion: 'Devolución',
  segunda_entrega: 'Segunda entrega',
  documento_faltante: 'Documento faltante',
  otro: 'Otro',
};

/**
 * TRANSITORIO (B3, PR 1): el cuerpo de registro de hoy, con la causal por clave. Se retiran los dos cuando el API y la web
 * pasen a `RegistrarViajeCuerpo`.
 */
export const MOTIVOS_VIAJE_LOGISTICA = ['devolucion', 'segunda_entrega', 'documento_faltante', 'otro'] as const;
export type MotivoViajeLogistica = MotivoViajeLegado;

/** Un viaje adicional registrado (fila de `flito_tramite_viajes_logistica`). */
export interface ViajeLogistica {
  id: string;
  /** Ordinal del viaje en el trámite; el 1 es el incluido en la tarifa, así que aquí siempre >= 2. */
  numero: number;
  modo: ModoPrecioViaje;
  /** Lo que se cobra por este viaje. En `inicial` es igual a `tarifaVigente`. */
  valor: number;
  /** Tarifa de logística vigente al registrar; null solo en `manual` sin tarifa configurada. */
  tarifaVigente: number | null;
  /** Causal del catálogo «Motivos de viaje». null = registrado antes de B3. */
  motivoId: string | null;
  /** Viene siempre: la etiqueta de siempre en un viaje de antes de B3, el nombre del catálogo en los demás (R28). */
  motivoNombre: string;
  motivoDetalle: string | null;
  /** null = «Sin registrar» (viaje de antes de B3). */
  gestor: GestorViaje | null;
  /** Solo con gestor `proveedor`. */
  proveedorId: string | null;
  proveedorNombre: string | null;
  /** Solo con gestor `tercero`. */
  transportadora: string | null;
  registradoPorId: number | null;
  registradoPorNombre: string | null;
  /** ISO 8601. */
  registradoEn: string;
}

/** Respuesta de `GET /api/flito/logistica/tramites/:tramiteId/viajes`. */
export interface ViajesLogisticaDeTramite {
  tramiteId: string;
  idFlit: string;
  /** false cuando la compañía autogestiona la logística y el trámite no tiene excepción viva. */
  gestionaLogistica: boolean;
  /** true si hay fila en `flito_liquidaciones`: registrar y quitar están cerrados (409). Equivale a `bloqueo !== null`. */
  liquidado: boolean;
  /** Por qué están cerrados (ADR-0065, P5): un trámite `liquidado` se puede reversar; uno `facturado`, no. null = abiertos. */
  bloqueo: 'liquidado' | 'facturado' | null;
  /** Tarifa de logística vigente HOY para la compañía; null si no está configurada (nunca 0 por defecto). */
  tarifaVigente: number | null;
  /** ORDER BY numero ASC. Vacío si no gestiona logística. */
  items: ViajeLogistica[];
  /** 1 (el incluido) + adicionales; 0 si no gestiona logística. */
  totalViajes: number;
  /** Suma de `valor` de los adicionales. */
  totalAdicionales: number;
  /** El proveedor de logística de la compañía (R7). null si no tiene, si está inactivo o si quien lee es una compañía. */
  proveedorSugerido: { id: string; nombre: string } | null;
  /**
   * El trámite ya tiene un envío cobrado por paquetería o correo: se avisa antes de confirmar y no se impide (R12). null si
   * no lo tiene o si quien lee es una compañía.
   */
  envioExterno: { medio: 'paqueteria' | 'correo_externo'; transportadora: string | null; valor: number } | null;
}

/** Una causal del selector de «Registrar viaje adicional». */
export interface CausalViajeDto {
  id: string;
  nombre: string;
  /** Pide texto («Otro», R6). */
  exigeDetalle: boolean;
}

/** `GET /api/flito/logistica/viajes/opciones`: las causales activas de viaje adicional y los proveedores activos. */
export interface OpcionesViajeDto {
  causales: CausalViajeDto[];
  proveedores: { id: string; nombre: string }[];
}

/** Quién hace el viaje, en los cuerpos. `transportadora`: 1 a 120, con `trim`. */
export type GestorViajeCuerpo =
  | { gestor: 'proveedor'; proveedorId: string }
  | { gestor: 'tercero'; transportadora: string };

/** Cómo se fija el valor. `valor` mayor que cero, hasta 2 decimales. */
export type PrecioViajeCuerpo = { modo: 'inicial' } | { modo: 'manual'; valor: number };

/** `POST /tramites/:tramiteId/viajes` (body `.strict()`, con `Idempotency-Key`). `motivoDetalle`: 1 a 300, con `trim`. */
export type RegistrarViajeCuerpo = PrecioViajeCuerpo & GestorViajeCuerpo & { motivoId: string; motivoDetalle?: string };

/**
 * `POST /viajes/masivo` (body `.strict()`): causal y gestor comunes a la tanda. `proveedor_de_la_compania` = cada placa toma
 * el de su compañía (R17).
 */
export type ViajesMasivoCuerpo =
  & { items: { placa: string; valor: number }[]; motivoId: string; motivoDetalle?: string }
  & ({ gestor: 'proveedor_de_la_compania' } | GestorViajeCuerpo);

/**
 * `POST /viajes/mes/buscar` (body `.strict()`, ADR-0065 PR 2). `mes` en YYYY-MM (por defecto, el actual en
 * America/Bogota). La pantalla hace dos llamadas: el proveedor elegido y los terceros.
 */
export type BuscarMesProveedorCuerpo =
  & { mes?: string; pagina?: number }
  & ({ gestor: 'proveedor'; proveedorId: string } | { gestor: 'tercero' });

/** Una línea del mes del proveedor (cobrado a clientes). `noSeCobra` presente = no suma en `totalCobrado` (R33). */
export interface LineaMesProveedorDto {
  viajeId: string;
  tramiteId: string;
  idFlit: string;
  placa: string | null;
  companiaNombre: string | null;
  motivoNombre: string;
  motivoDetalle: string | null;
  transportadora: string | null;
  valor: number;
  /** ISO 8601. */
  registradoEn: string;
  /** Presente = «No se cobra»: no suma en `totalCobrado`. */
  noSeCobra?: 'cliente_gestiona' | 'tramite_anulado' | 'fuera_de_liquidacion';
}

/** Respuesta de `POST /api/flito/logistica/viajes/mes/buscar` (`no-store`). */
export interface MesProveedorDto {
  generadoEn: string;
  mes: string;
  gestor: GestorViaje;
  proveedor: { id: string; nombre: string } | null;
  /** Solo líneas cobrables (sin `noSeCobra`). */
  totalCobrado: number;
  /** Todas las líneas de la respuesta, también las que no se cobran. */
  cantidad: number;
  lineas: LineaMesProveedorDto[];
  pagina: number;
  /** Fijo en 50. */
  porPagina: number;
  /** Activos y los que tienen líneas en ese mes. */
  proveedores: { id: string; nombre: string; activo: boolean }[];
}

/**
 * Códigos del cuerpo `{ error, codigo }` de las rutas de viajes. B3 (ADR-0065): 400 `DATOS_INVALIDOS`, `VALOR_REQUERIDO`,
 * `CAUSAL_REQUERIDA` y `TRANSPORTADORA_REQUERIDA`; 422 `TARIFA_EN_CERO`, `CAUSAL_NO_DISPONIBLE` y `PROVEEDOR_NO_DISPONIBLE`.
 */
export const CODIGO_VIAJE_LOGISTICA = {
  DATOS_INVALIDOS: 'DATOS_INVALIDOS',
  VALOR_REQUERIDO: 'VALOR_REQUERIDO',
  CAUSAL_REQUERIDA: 'CAUSAL_REQUERIDA',
  TRANSPORTADORA_REQUERIDA: 'TRANSPORTADORA_REQUERIDA',
  TARIFA_EN_CERO: 'TARIFA_EN_CERO',
  CAUSAL_NO_DISPONIBLE: 'CAUSAL_NO_DISPONIBLE',
  PROVEEDOR_NO_DISPONIBLE: 'PROVEEDOR_NO_DISPONIBLE',
  TRAMITE_LIQUIDADO: 'TRAMITE_LIQUIDADO',
  LOGISTICA_AUTOGESTIONADA: 'LOGISTICA_AUTOGESTIONADA',
  TARIFA_LOGISTICA_NO_CONFIGURADA: 'TARIFA_LOGISTICA_NO_CONFIGURADA',
  VIAJE_NO_ENCONTRADO: 'VIAJE_NO_ENCONTRADO',
} as const;
export type CodigoViajeLogistica = (typeof CODIGO_VIAJE_LOGISTICA)[keyof typeof CODIGO_VIAJE_LOGISTICA];

/**
 * Un viaje adicional tal como queda CONGELADO en el detalle de la liquidación (HU #12626): la
 * misma fila que `ViajeLogistica`, sin el id del actor (el nombre basta para auditar y el id es
 * dato interno). Lo sellado no se reconsulta: si el viaje se quita después de reversar, el sello
 * anterior sigue enseñando lo que se cobró.
 *
 * Un sello de antes de B3 trae `motivo` y no los campos nuevos; uno nuevo, al revés. Los dos se leen con
 * `nombreMotivoViaje`.
 */
export interface ViajeLogisticaSellado
  extends Omit<ViajeLogistica, 'registradoPorId' | CampoViajeB3>, Partial<Pick<ViajeLogistica, CampoViajeB3>> {
  motivo?: MotivoViajeLegado;
}
type CampoViajeB3 = 'motivoId' | 'motivoNombre' | 'gestor' | 'proveedorId' | 'proveedorNombre' | 'transportadora';

/**
 * El nombre de la causal (R28): un viaje de antes de B3 conserva su etiqueta de siempre aunque el catálogo cambie; los
 * demás, el nombre del catálogo. Sirve para la fila viva y para el sello, viejo o nuevo.
 */
export function nombreMotivoViaje(v: { motivo?: MotivoViajeLegado | null; motivoNombre?: string | null }): string {
  return v.motivo ? MOTIVO_VIAJE_LOGISTICA_LABEL[v.motivo] : v.motivoNombre ?? '';
}

/**
 * Épica #15021, N2 (G10): los conceptos que el desglose `vigente` puede mostrar (todos menos `legado`): los liquidables
 * más `incluido` y `sin_tarifa`. La Σ de Finanzas (`totalTraslados`) suma solo los liquidables.
 */
export type ConceptoLineaVisible = Exclude<ConceptoLineaTramo, 'legado'>;

/**
 * Línea de traslado cobrada en la liquidación (HU #14118). El precio es el congelado al
 * registrar la línea; no se recalcula. Sin PII: ni cédula, ni nombre, ni placa.
 *
 * R1 (Épica #15021): es también el tipo del SELLO de la liquidación. Los campos de N2 (P10) son OPCIONALES porque los
 * sellos anteriores no los traen, y un sello viejo se lee igual.
 */
export interface LineaTrasladoLogistica {
  /** Id de la línea (`flito_logistica_traslado_lts`). */
  id: string;
  documentoId: string;
  trasladoId: string;
  /** 'flit' | 'cliente'. Las dos de un mismo documento, si están entregadas, entran las dos. */
  destino: 'flit' | 'cliente';
  /**
   * Épica #15021, N2 (G10): en el sello solo los conceptos que entran a la liquidación (`CONCEPTOS_LINEA_LIQUIDABLES`;
   * un sello anterior solo trae `logistica_cliente` o `logistica_flit`). En el desglose `vigente` llegan además
   * `incluido` (su trámite cobra en `cobraEnLineaId`) y `sin_tarifa` (no cobra: falta la tarifa).
   */
  conceptoPrecio: ConceptoLineaVisible;
  /** Precio congelado. 0 cuenta y suma 0. null SOLO con `sin_tarifa`: nunca un 0 falso. */
  precio: number | null;
  tarifaVigenciaId: string | null;
  // Épica #15021, N2 (P10): opcionales, los sellos anteriores no los traen.
  /** Origen del tramo de la línea. */
  origen?: 'organismo' | 'flit';
  medio?: MedioTramo;
  /** Solo correo y paquetería. */
  transportadora?: string | null;
  guia?: string | null;
  /** ISO 8601: el registro del tramo. */
  fecha?: string;
  tipoDocumento?: TipoDocumentoRecogida;
  /** Nombre del catálogo, junto a `tipoDocumento` (ADR-0063). */
  nombreDocumento?: string;
  /** La línea del mismo trámite que cobra por esta (solo `incluido`). */
  cobraEnLineaId?: string | null;
}

/**
 * Respuesta de `GET /api/finanzas/tramites/:id/viajes-logistica` (HU #12627): el desglose de solo
 * lectura de la logística que el reporte de costos enseña por trámite.
 *
 * `origen` dice de dónde sale lo que se muestra:
 *   - `vigente`      — sin liquidar: la tarifa de hoy (en la fecha de aprobación) y las filas vivas.
 *   - `sellado`      — liquidado por la HU #12626 o después: el snapshot congelado en el detalle;
 *                      la tabla viva NO se reconsulta (tras un reverso cambia, lo sellado no).
 *   - `sin_desglose` — liquidado ANTES de la HU #12626: solo se sabe el total (`valor_logistica`);
 *                      `items`, `totalViajes` y `tarifa` van en null («no se sabe», nunca `[]`/1).
 */
export interface DesgloseViajesLogistica {
  tramiteId: string;
  idFlit: string;
  placa: string | null;
  /** false = la compañía autogestiona y no hay excepción viva (o el sello no cobró logística). */
  gestionaLogistica: boolean;
  liquidado: boolean;
  /** ISO 8601; null sin liquidar. */
  liquidadoEn: string | null;
  origen: 'vigente' | 'sellado' | 'sin_desglose';
  /** El viaje 1 (la tarifa de logística). null si no gestiona, no está configurada o no se sabe. */
  tarifa: number | null;
  /** 1 (el incluido) + adicionales; 0 si no gestiona; null si no se sabe (`sin_desglose`). */
  totalViajes: number | null;
  /**
   * Lo que el reporte enseña en «Logística»: `logistica.valor` tal cual.
   * null si no gestiona o falta la tarifa. No se vuelve a sumar tarifa, viajes ni traslados.
   */
  totalLogistica: number | null;
  /** ORDER BY numero. `[]` si no gestiona o no hay adicionales; null si no se sabe (`sin_desglose`). */
  items: ViajeLogisticaSellado[] | null;
  /**
   * Líneas de traslado entregadas (HU #14118), en el orden del sello (`created_at`, `id`): en `sellado`, las que
   * cobraron; en `vigente` (Épica #15021, N2), también las `incluido` y `sin_tarifa` del trámite.
   * `[]` si no hay o no se cobra logística; `null` si el sello es anterior y no trae la clave
   * (no se sabe: nunca `[]` inventado ni relleno desde la tabla viva).
   */
  traslados: LineaTrasladoLogistica[] | null;
  /**
   * Σ `precio` de las líneas LIQUIDABLES de `traslados` (`esConceptoLineaLiquidable`): `incluido` y `sin_tarifa` no
   * suman. null cuando `traslados` es null. No es un conteo de líneas.
   */
  totalTraslados: number | null;
}
