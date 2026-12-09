// FLITO — Reemplazar o eliminar un soporte vigente y conservar el anterior como evidencia (Épica #14783, ADR-0052).
//
// Contrato entre el API (`apps/api/src/modules/flito-soportes-cambio/`, montado bajo /api/flito/{tramites|soat|impuestos})
// y la web (`VisorSoportes` con `gestion`). La UI decide SIEMPRE por `codigo` (nunca por el texto de `error`).
// Vigente = `descartado = false AND retirado_en IS NULL` (helper `soporteVigente()` del API).
// Diseño: docs/diseno/epica-14783-reemplazar-eliminar-soportes.md §«Impacto en shared-types».

import type { EnvioComprobante } from './flito-envio-comprobante.js';
import { TipoSoporte } from './flito-estados.js';

/** Tipos que admiten Reemplazar/Eliminar. `derecho_tramite` no está en `TipoSoporte` (vive en flito_soportes igual). */
export const TIPOS_SOPORTE_CAMBIABLES = [
  TipoSoporte.FACTURA_SOAT, 'derecho_tramite', TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA,
  TipoSoporte.RECIBO_IMPUESTO, TipoSoporte.RECIBO_CAJA_IMPUESTO,
] as const;
export type TipoSoporteCambiable = (typeof TIPOS_SOPORTE_CAMBIABLES)[number];

export type AccionCambioSoporte = 'reemplazado' | 'eliminado';
export type ContextoCambioSoporte = 'tramite' | 'soat' | 'impuesto';
export type ViaRetiroSoporte = 'cambio' | 'reversa';
export type MotivoNoCambiable = 'siigo' | 'conciliacion' | 'logistica' | 'en_revision' | 'tipo_no_admitido';
/** D3: único comprobante vigente de un derecho registrado. `ya_enviado_a_flit` ya no es motivo (D2). */
export type MotivoNoEliminable = 'derecho_registrado';
/** D2/D4: avisos de la confirmación de Eliminar (y de la reversa). `ya_enviado_a_flit` exige `confirmarIrreversible: true`. */
export type AdvertenciaEliminar = 'ya_enviado_a_flit' | 'queda_otro_vigente';

/** Límites de la entrada (Zod del API y validación de la web: una sola verdad). */
export const MOTIVO_CAMBIO_SOPORTE_MAX = 500;
export const CONTRASENA_SOPORTE_MAX = 128;

export const CodigoErrorCambioSoporte = {
  NO_ENCONTRADO: 'no_encontrado',
  /** Desde el 2-dic-2026 ya NO depende del estado del trámite: solo registro padre `descartado` o SOAT `sin_tramites`. */
  TRAMITE_NO_VIVO: 'TRAMITE_NO_VIVO',
  /** 2-dic-2026: 422 al Eliminar/Reemplazar sin motivo cuando algún trámite del contexto está Aprobado o Entregado. */
  MOTIVO_REQUERIDO: 'motivo_requerido',
  SOPORTE_YA_CAMBIADO: 'soporte_ya_cambiado',
  ENVIO_EN_CURSO: 'envio_en_curso',
  CONFIRMACION_REQUERIDA: 'confirmacion_requerida',
  DERECHO_REGISTRADO: 'derecho_registrado',
  SOAT_OTRO_ABIERTO: 'soat_otro_abierto',
  // R5 (Bug #14815): mismo literal que `CodigoErrorBolsa.PERIODO_CERRADO` de flito-bolsas. Declarado aquí, sin importar:
  // el código de 14815 aún no está en develop. Eliminar que devuelve a «Solicitado» con el descuento en un periodo cerrado.
  PERIODO_CERRADO: 'periodo_cerrado',
  TIPO_NO_CAMBIABLE: 'tipo_no_cambiable',
  ARCHIVO_INVALIDO: 'archivo_invalido',
  PLACA_NO_COINCIDE: 'placa_no_coincide',
  /** Bug #14908: 422 al Reemplazar el PAGO con un valor distinto del liquidado (más que la tolerancia de la compañía). */
  VALOR_NO_COINCIDE: 'valor_no_coincide',
  /** Bug #14908: 422 al Reemplazar el PAGO cuyo valor no se leyó con confianza habiendo valor liquidado. */
  VALOR_NO_LEGIBLE: 'valor_no_legible',
  TIPO_DISTINTO: 'tipo_distinto',
  DUPLICADO: 'duplicado',
  ILEGIBLE: 'ilegible',
  ARCHIVO_PROTEGIDO: 'archivo_protegido',
  CONTRASENA_INCORRECTA: 'contrasena_incorrecta',
  OCR_NO_DISPONIBLE: 'ocr_no_disponible',
} as const;
export type CodigoErrorCambioSoporte = (typeof CodigoErrorCambioSoporte)[keyof typeof CodigoErrorCambioSoporte];

/** Efecto de Eliminar sobre el registro padre (aviso antes de confirmar; nombres de la spec UX). */
export type EfectoEliminar = 'vuelve_a_solicitado' | 'pierde_liquidacion';

/** Bloque opcional de cada `SoporteVista` (solo en las 3 rutas de entrada, solo sin enlace). */
export interface CambioSoporteVista {
  cambiable: boolean;
  motivoNoCambiable: MotivoNoCambiable | null;
  eliminable: boolean;
  motivoNoEliminable: MotivoNoEliminable | null;
  /** `vuelve_a_solicitado`: sostiene un SOAT/impuesto pagado. `pierde_liquidacion`: única liquidación de un solicitado.
   *  null si no sostiene nada (siempre que haya `queda_otro_vigente`). */
  efectoEliminar: EfectoEliminar | null;
  /** D2/D4. Vacía = sin aviso adicional. */
  advertenciasEliminar: AdvertenciaEliminar[];
  /** D4: el que queda vigente con el mismo papel (solo con `queda_otro_vigente`). */
  quedaVigente: { id: string; tipo: string; archivo: string } | null;
  /** P-29: el reemplazo reenviará a FLIT un comprobante que ya salió. Informativo. */
  avisoReemplazo: 'se_reenvia_a_flit' | null;
  /** R5: lo que Eliminar devolverá a la bolsa (salidas vivas del ítem, compañía + tránsito). Solo con
   *  `efectoEliminar = 'vuelve_a_solicitado'`; null sin descuento o con otro efecto. */
  devolucionBolsa: { valor: number } | null;
  /** Retirados del mismo registro padre y tipo (el contador «N anteriores»). */
  anteriores: number;
}

/** Una fila por destino de reversa admitido desde el estado actual. */
export interface RetiroAlReversar {
  destino: string;
  /** Soportes vigentes que se retirarían (vacío = la reversa no retira nada: sin aviso). */
  soportes: { id: string; tipo: string; nombreArchivo: string }[];
  /** D2: true = impuesto `pagado` cuyo comprobante vigente ya salió a FLIT (`ENVIO_SALIO`); la reversa a este destino
   *  exige `confirmarIrreversible: true`. Siempre false en SOAT. Sustituye a `bloqueadaPor` (ya no hay destino bloqueado). */
  comprobanteEnviadoAFlit: boolean;
}

/** `GET {base}/:id/soportes/cambio`. */
export interface EstadoCambioSoportes {
  contexto: ContextoCambioSoporte;
  /** Decisión 2-dic-2026 (sustituye la «guardia en curso» de la Decisión 2): se puede cambiar en CUALQUIER estado del
   *  trámite. Vivo = registro padre no `descartado` y, en SOAT, con ≥ 1 trámite (código TRAMITE_NO_VIVO si no). */
  vivo: boolean;
  /** `descartado`: registro padre descartado (ADR-0049). `sin_tramites`: SOAT (p. ej. del canal Cliente) sin ningún
   *  trámite ligado → solo consulta (P-23). */
  motivoNoVivo: 'descartado' | 'sin_tramites' | null;
  /** 2-dic-2026: true si ALGÚN trámite del contexto está Aprobado o Entregado → el motivo es obligatorio al Eliminar y
   *  al Reemplazar (422 `motivo_requerido`). En los demás estados sigue opcional. */
  motivoObligatorio: boolean;
  /** Franja: solo en contexto `tramite` (o `impuesto`, el de su trámite). */
  tramite: { idFlit: string | null; estado: string | null; flitEstado: string | null } | null;
  /** SOAT e impuesto: franja «Usado en N trámites; X en curso». Impuesto: su trámite + hermanos (todas las compañías).
   *  null en `tramite`. */
  tramitesTotal: number | null;
  tramitesEnCurso: number | null;
  /** Solo contextos `soat`/`impuesto`: qué retiraría la reversa a cada destino (aviso del modal de reversa). */
  reversa: RetiroAlReversar[] | null;
}

/** D5: trámite origen del registro compartido/heredado (misma compañía). `idFlit` = `flito_tramites.id_flit`. */
export interface HeredadoDe { tramiteId: string; idFlit: string }

/** `GET {base}/:id/soportes/evidencia` (desc, tope 200). */
export interface EvidenciaSoporte {
  id: string;
  accion: AccionCambioSoporte;
  via: ViaRetiroSoporte;
  tipo: string;
  registro: 'soat' | 'impuesto' | 'derecho';
  nombreAnterior: string;
  nombreVigente: string | null;
  usuarioNombre: string;
  creadoEn: string;
  contexto: ContextoCambioSoporte;
  /** D5: trámite origen cuando el registro es compartido/heredado (misma compañía); null si es propio. */
  heredadoDe: HeredadoDe | null;
  /** D2: el pago/caja retirado ya estaba en FLIT (FLIT lo conserva; sin reversa). */
  yaEnviadoAFlit: boolean;
}

/** `GET {base}/:id/soportes/evidencia/:evidenciaId/anterior`. */
export interface DocumentoAnterior { url: string; nombreArchivo: string; contentType: string }

/**
 * Decisión 2-dic-2026 (sustituye RN-R4 en lo de valores): al REEMPLAZAR liquidación / pago / recibo de caja de un impuesto,
 * el valor del documento nuevo actualiza `valor_liquidado` / `valor_pagado` (si el OCR lo lee con confianza) y se re-evalúa
 * la coincidencia liquidación↔pago con la regla de la carga normal. NUNCA bloquea: es solo el aviso para la UI.
 *  - `actualizado`: el valor se escribió y no hay diferencia que revisar.
 *  - `diferencia`: se escribió y el impuesto queda marcado por diferencia con la contraparte.
 *  - `valor_no_leido`: el OCR no leyó el valor con confianza; no se sobrescribió nada ni se marcó diferencia.
 */
export type TipoAvisoValorCambio = 'actualizado' | 'diferencia' | 'valor_no_leido';
export type DocumentoValorCambio = 'liquidacion' | 'pago' | 'recibo_caja';
export interface AvisoValorCambio {
  tipo: TipoAvisoValorCambio;
  /** El documento que se reemplazó. */
  documento: DocumentoValorCambio;
  /** Valor leído del documento nuevo (null si no se leyó con confianza). */
  valorNuevo: number | null;
  /** Valor de la contraparte (liquidación si se reemplazó pago/caja; pago si se reemplazó la liquidación); null si no hay. */
  valorContraparte: number | null;
  contraparte: 'liquidacion' | 'pago';
}

/** 200 de `POST …/soportes/:soporteId/{reemplazar|eliminar}`. */
export interface RespuestaCambioSoporte {
  accion: AccionCambioSoporte;
  evidenciaId: string;
  soporteAnteriorId: string;
  /** El nuevo, ya firmado, para activarlo en la vista (null al eliminar). */
  soporteVigente: { id: string; tipo: string; nombreArchivo: string; url: string; subidoEn: string } | null;
  /** Efecto que produjo Eliminar sobre el padre (null si no hubo). */
  efectoAplicado: EfectoEliminar | null;
  /** Solo pago o recibo de caja de un impuesto pagado. */
  envio?: EnvioComprobante | null;
  /** Solo al reemplazar liquidación/pago/recibo de caja de un impuesto (ver `AvisoValorCambio`). */
  avisoValor?: AvisoValorCambio;
}

/** Cuerpo de error de las rutas de cambio (4xx/503 de negocio). */
export interface ErrorCambioSoporte {
  error: string;
  codigo: CodigoErrorCambioSoporte;
  motivo?: MotivoNoCambiable;
  /** Solo con `confirmacion_requerida`: las advertencias vigentes al ejecutar (la UI repregunta). */
  advertencias?: AdvertenciaEliminar[];
  /** Solo con `periodo_cerrado` (R5): el cuerpo de `cuerpoPeriodoCerrado` de 14815. */
  bolsaId?: string;
  bolsaNombre?: string;
  periodo?: string;
}

/** Body de `POST …/soportes/:soporteId/eliminar`. La reversa del impuesto acepta los mismos dos campos junto a su destino. */
export interface CuerpoEliminarSoporte { motivo?: string; confirmarIrreversible?: boolean }
