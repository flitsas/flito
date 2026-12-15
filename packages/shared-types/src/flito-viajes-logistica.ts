// FLITO — Viajes adicionales de logística por trámite (HU #12619, Feature #12617, Épica #12244).
//
// El primer viaje de un trámite está incluido en la tarifa de logística; cada viaje ADICIONAL se
// registra aquí con su precio: `inicial` copia la tarifa de logística vigente de la compañía en ese
// instante (snapshot inmutable), `manual` fija el precio a mano. La numeración arranca en 2 y no se
// renumera al quitar. Nada de esto sale en las actas ni en su PDF: es información de cobro.

import type { TipoDocumentoRecogida } from './flito-logistica-recogida.js';
import type { ConceptoLineaTramo, MedioTramo } from './flito-logistica-tramos.js';

/** Cómo se fijó el precio del viaje. */
export const MODOS_PRECIO_VIAJE = ['inicial', 'manual'] as const;
export type ModoPrecioViaje = (typeof MODOS_PRECIO_VIAJE)[number];

/** Por qué hubo que hacer otro viaje. `otro` exige `motivoDetalle`. */
export const MOTIVOS_VIAJE_LOGISTICA = ['devolucion', 'segunda_entrega', 'documento_faltante', 'otro'] as const;
export type MotivoViajeLogistica = (typeof MOTIVOS_VIAJE_LOGISTICA)[number];

export const MOTIVO_VIAJE_LOGISTICA_LABEL: Record<MotivoViajeLogistica, string> = {
  devolucion: 'Devolución',
  segunda_entrega: 'Segunda entrega',
  documento_faltante: 'Documento faltante',
  otro: 'Otro',
};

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
  motivo: MotivoViajeLogistica;
  motivoDetalle: string | null;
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
  /** true si hay fila en `flito_liquidaciones`: registrar y quitar están cerrados (409). */
  liquidado: boolean;
  /** Tarifa de logística vigente HOY para la compañía; null si no está configurada (nunca 0 por defecto). */
  tarifaVigente: number | null;
  /** ORDER BY numero ASC. Vacío si no gestiona logística. */
  items: ViajeLogistica[];
  /** 1 (el incluido) + adicionales; 0 si no gestiona logística. */
  totalViajes: number;
  /** Suma de `valor` de los adicionales. */
  totalAdicionales: number;
}

/** Códigos del cuerpo `{ error, codigo }` de las rutas de viajes. */
export const CODIGO_VIAJE_LOGISTICA = {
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
 */
export type ViajeLogisticaSellado = Omit<ViajeLogistica, 'registradoPorId'>;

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
