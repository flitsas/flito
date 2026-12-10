// FLITO torre de control por cliente — catálogo de ORÍGENES PÚBLICOS en el servidor (Épica #14682, ADR-0058).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.3; copy: docs/ux/flito-torre-cliente-publica.md §10.
//
// La cara pública de la lista blanca (entidad, modo, cortes y copy) vive en shared-types
// (`CATALOGO_ORIGENES_TORRE_CLIENTE`). Aquí vive SOLO lo que no sale del servidor:
//   · RN-TC-O1  Cada origen público apunta a UN conjunto interno de la Torre (`ConjuntoTorreId`). El tablero cuenta y el
//               detalle lista con el MISMO fragmento (`fragmentoConjunto`, ADR-0047): no hay SQL de cifra aquí.
//   · RN-TC-O2  Los cortes admitidos de cada origen (los del catálogo público) mandan sobre los `segmentosAdmitidos` del
//               catálogo interno (`opcionesDe`). Un origen de modo `foto` se cuenta SIN rango (`ignorarRango`), aunque
//               su conjunto interno se ancle a una fecha (p. ej. «aprobados sin soporte de pago» es la situación de hoy).
//   · RN-TC-O3  El orden de cada lista es fijo (UX R2: el body no trae `orden`). Puede usar una columna que no se proyecta
//               (p. ej. `solicitado_en`): ordena, no se muestra.
//   · RN-TC-O4  Las frases de las 7 alertas son copy del canal cliente (usted, sin «OT» ni «secretaría»), singular con 1.
import {
  ALERTAS_TORRE_CLIENTE, CATALOGO_ORIGENES_TORRE_CLIENTE, DIMENSIONES_CORTE_TORRE_CLIENTE,
  type ClaveAlertaTorreCliente, type ClaveUmbralTorre, type ColumnaDetalleId, type ConjuntoTorreId,
  type CorteTorreCliente, type DimensionSegmentoTorre, type OrigenTorreCliente, type PedidoDetalleTorreCliente,
  type SegmentoDetalle,
} from '@operaciones/shared-types';
import type { OpcionesFragmento, Umbrales } from '../flito-torre/flito-torre.conjuntos.js';

export interface OrigenInterno {
  readonly conjunto: ConjuntoTorreId;
  /** RN-TC-O3. */
  readonly orden: { readonly columna: ColumnaDetalleId; readonly dir: 'asc' | 'desc' };
  /** Umbral que resuelve `{umbral}` en la definición (y en la frase de la alerta). */
  readonly umbral?: { readonly clave: ClaveUmbralTorre; readonly unidad: 'dias' | 'horas' };
}

const DIAS_EN_ESTADO_DESC = { columna: 'dias_en_estado', dir: 'desc' } as const;
const CREADO_DESC = { columna: 'creado_en', dir: 'desc' } as const;
const VENCE_ASC = { columna: 'vence_el', dir: 'asc' } as const;
const PAGO_DESC = { columna: 'fecha_pago', dir: 'desc' } as const;

/** RN-TC-O1: origen público → conjunto interno (+ orden fijo y umbral). */
export const ORIGENES_INTERNOS: Readonly<Record<OrigenTorreCliente, OrigenInterno>> = {
  alerta_borrador_abandonado: {
    conjunto: 'borrador_abandonado', orden: DIAS_EN_ESTADO_DESC, umbral: { clave: 'dias_borrador_abandonado', unidad: 'dias' },
  },
  alerta_sin_respuesta_organismo: {
    conjunto: 'estancado_ot', orden: DIAS_EN_ESTADO_DESC, umbral: { clave: 'dias_respuesta_ot', unidad: 'dias' },
  },
  alerta_soat_por_vencer: { conjunto: 'soat_por_vencer', orden: VENCE_ASC, umbral: { clave: 'dias_soat_por_vencer', unidad: 'dias' } },
  alerta_soat_sin_gestion: {
    conjunto: 'soat_sin_gestion', orden: { columna: 'solicitado_en', dir: 'asc' },
    umbral: { clave: 'horas_soat_impuesto_sin_soporte', unidad: 'horas' },
  },
  alerta_impuesto_sin_gestion: {
    conjunto: 'impuesto_sin_gestion', orden: { columna: 'solicitado_en', dir: 'asc' },
    umbral: { clave: 'horas_soat_impuesto_sin_soporte', unidad: 'horas' },
  },
  alerta_aprobado_sin_soporte: { conjunto: 'soportes_faltantes', orden: { columna: 'aprobado_en', dir: 'desc' } },
  alerta_retenido: { conjunto: 'retenidos', orden: DIAS_EN_ESTADO_DESC },
  creados: { conjunto: 'tramites_creados', orden: CREADO_DESC },
  aprobados: { conjunto: 'aprobados_periodo', orden: { columna: 'aprobado_en', dir: 'desc' } },
  aprobados_de_creados: { conjunto: 'aprobados_cohorte', orden: CREADO_DESC },
  rechazados_de_creados: { conjunto: 'rechazados_cohorte', orden: CREADO_DESC },
  radicados_de_creados: { conjunto: 'radicados_cohorte', orden: CREADO_DESC },
  en_curso: { conjunto: 'en_curso', orden: DIAS_EN_ESTADO_DESC },
  soat_pagados: { conjunto: 'soat_pagados_periodo', orden: { columna: 'pagado_en', dir: 'desc' } },
  soat_vigencia: { conjunto: 'soat_vigencia_runt', orden: VENCE_ASC },
  soat_por_vencer: { conjunto: 'soat_por_vencer', orden: VENCE_ASC },
  impuestos_por_estado: { conjunto: 'impuestos_por_estado', orden: CREADO_DESC },
  impuestos_con_diferencia: { conjunto: 'impuestos_con_diferencia', orden: CREADO_DESC },
  impuestos_direccion_pendiente: { conjunto: 'impuestos_direccion_pendiente', orden: { columna: 'creado_en', dir: 'asc' } },
  derechos_pagados: { conjunto: 'derechos_pagados_periodo', orden: PAGO_DESC },
  derechos_sin_soporte: { conjunto: 'derechos_sin_soporte_periodo', orden: PAGO_DESC },
  derechos_con_soporte: { conjunto: 'derechos_con_soporte', orden: PAGO_DESC },
};

// Cada dimensión pública es una dimensión de segmento del motor (el compilador lo exige).
const DIMENSIONES_PUBLICAS: readonly DimensionSegmentoTorre[] = DIMENSIONES_CORTE_TORRE_CLIENTE;

/** RN-TC-O2: opciones del fragmento para un origen (sus cortes y, si es foto, sin rango). */
export function opcionesDe(origen: OrigenTorreCliente): OpcionesFragmento {
  const def = CATALOGO_ORIGENES_TORRE_CLIENTE[origen];
  return { segmentosPermitidos: def.cortes, ignorarRango: def.modo === 'foto' };
}

/**
 * Opciones del tablero por modo: el tablero arma sus cortes en el servidor (nunca del body), así que admite todas las
 * dimensiones públicas. Genera el MISMO SQL que `opcionesDe(origen)`: los cortes solo cambian la validación.
 */
export const OPCIONES_TABLERO: Readonly<Record<'foto' | 'rango', OpcionesFragmento>> = {
  foto: { segmentosPermitidos: DIMENSIONES_PUBLICAS, ignorarRango: true },
  rango: { segmentosPermitidos: DIMENSIONES_PUBLICAS, ignorarRango: false },
};

/** El segmento del motor que corresponde a un corte público. */
export const segmentosDe = (corte?: CorteTorreCliente): SegmentoDetalle[] => (corte ? [{ dimension: corte.dimension, valores: [corte.valor] }] : []);

const numero = (n: number): string => n.toLocaleString('es-CO');

/** Valor del umbral del origen (o `undefined` si no tiene). */
export function umbralDe(origen: OrigenTorreCliente, u: Umbrales): number | undefined {
  const umbral = ORIGENES_INTERNOS[origen].umbral;
  return umbral ? u[umbral.clave] : undefined;
}

/** «¿Cómo se calcula?» del catálogo público con `{umbral}` resuelto. */
export function definicionDe(origen: OrigenTorreCliente, u: Umbrales): string {
  const valor = umbralDe(origen, u);
  return CATALOGO_ORIGENES_TORRE_CLIENTE[origen].definicion.replaceAll('{umbral}', valor == null ? '' : numero(valor));
}

/** RN-TC-O4: las 7 alertas (orden de `ALERTAS_TORRE_CLIENTE`), con su origen y su frase singular / plural. */
export const ALERTAS_DEF: Readonly<Record<ClaveAlertaTorreCliente, { origen: OrigenTorreCliente; uno: string; varios: string }>> = {
  borrador_abandonado: {
    origen: 'alerta_borrador_abandonado',
    uno: '{n} trámite lleva más de {u} días en borrador.', varios: '{n} trámites llevan más de {u} días en borrador.',
  },
  sin_respuesta_organismo: {
    origen: 'alerta_sin_respuesta_organismo',
    uno: '{n} trámite radicado lleva más de {u} días sin respuesta del organismo de tránsito.',
    varios: '{n} trámites radicados llevan más de {u} días sin respuesta del organismo de tránsito.',
  },
  soat_por_vencer: {
    origen: 'alerta_soat_por_vencer', uno: '{n} SOAT vence en los próximos {u} días.', varios: '{n} SOAT vencen en los próximos {u} días.',
  },
  soat_sin_gestion: {
    origen: 'alerta_soat_sin_gestion', uno: '{n} SOAT lleva más de {u} horas sin soporte.', varios: '{n} SOAT llevan más de {u} horas sin soporte.',
  },
  impuesto_sin_gestion: {
    origen: 'alerta_impuesto_sin_gestion',
    uno: '{n} impuesto vehicular lleva más de {u} horas sin soporte.', varios: '{n} impuestos vehiculares llevan más de {u} horas sin soporte.',
  },
  aprobado_sin_soporte: {
    origen: 'alerta_aprobado_sin_soporte',
    uno: '{n} trámite aprobado no tiene todos sus soportes de pago.', varios: '{n} trámites aprobados no tienen todos sus soportes de pago.',
  },
  retenido: { origen: 'alerta_retenido', uno: '{n} trámite está retenido.', varios: '{n} trámites están retenidos.' },
};

// Las 7 claves del contrato tienen su definición (el compilador lo exige vía `Record`); el orden lo da el contrato.
export const ORDEN_ALERTAS: readonly ClaveAlertaTorreCliente[] = ALERTAS_TORRE_CLIENTE;

/** Frase de la tarjeta de una alerta con `{n}` y el umbral resueltos. */
export function fraseAlerta(clave: ClaveAlertaTorreCliente, n: number, u: Umbrales): string {
  const def = ALERTAS_DEF[clave];
  const valor = umbralDe(def.origen, u);
  return (n === 1 ? def.uno : def.varios).replaceAll('{n}', numero(n)).replaceAll('{u}', valor == null ? '' : numero(valor));
}

/** El pedido de detalle de una cifra, o `null` si vale 0 (no es botón). */
export function pedidoDe(valor: number, origen: OrigenTorreCliente, corte?: CorteTorreCliente, hoy?: boolean): PedidoDetalleTorreCliente | null {
  if (valor <= 0) return null;
  return { origen, ...(corte ? { corte } : {}), ...(hoy ? { hoy: true } : {}) };
}
