// Copy del visor en modo gestión (Épica #14783). Fuente: docs/ux/flito-tramites-reemplazar-eliminar-soporte-14783-slim.md
// (copy EXACTO). La UI decide SIEMPRE por `codigo` / `efectoEliminar` / `advertenciasEliminar` del API, nunca por el texto
// de `error` ni deduciendo reglas de negocio aquí: este archivo solo traduce códigos a frases.

import {
  CodigoErrorCambioSoporte as C, TipoSoporte,
  type ContextoCambioSoporte, type EstadoCambioSoportes, type MotivoNoCambiable,
} from '@operaciones/shared-types';
import { pesos } from '../../../lib/pesos';
import type { Soporte } from '../VisorSoportes';

const ORIGEN: Record<string, string> = {
  soat: 'SOAT', impuesto: 'Impuesto', derecho: 'Derecho de tránsito', logistica: 'Logística', comprobante: 'Comprobante',
  factura_electronica: 'Factura electrónica', conciliacion: 'Conciliación',
};

/** Sufijo del impuesto: sin él no se sabe cuál de los tres comprobantes se va a cambiar. */
const TIPO_IMPUESTO: Record<string, string> = {
  [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA]: 'Liquidación',
  [TipoSoporte.RECIBO_IMPUESTO]: 'Pago',
  [TipoSoporte.RECIBO_CAJA_IMPUESTO]: 'Recibo de caja',
};

/** Rótulo del documento en modo gestión: «Impuesto · Pago» para el impuesto; los demás, como hoy. */
export function rotuloSoporte(s: Pick<Soporte, 'origen' | 'tipo'>): string {
  const base = ORIGEN[s.origen] ?? s.origen;
  const sufijo = s.origen === 'impuesto' ? TIPO_IMPUESTO[s.tipo] : undefined;
  return sufijo ? `${base} · ${sufijo}` : base;
}

/** «un pago de impuesto» para `tipo_distinto`. */
const TIPO_EN_FRASE: Record<string, string> = {
  [TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA]: 'una liquidación de impuesto',
  [TipoSoporte.RECIBO_IMPUESTO]: 'un pago de impuesto',
  [TipoSoporte.RECIBO_CAJA_IMPUESTO]: 'un recibo de caja de impuesto',
  [TipoSoporte.FACTURA_SOAT]: 'una factura de SOAT',
  derecho_tramite: 'un comprobante del derecho de tránsito',
};

export const MOTIVO_NO_CAMBIABLE: Record<MotivoNoCambiable, string> = {
  siigo: 'La factura electrónica la emite Siigo; aquí solo se consulta.',
  conciliacion: 'Este comprobante ya está aplicado en una conciliación; aquí solo se consulta.',
  logistica: 'Los documentos de logística aquí solo se consultan.',
  en_revision: 'Este documento tiene una revisión de lectura pendiente: se podrá cambiar cuando se resuelva.',
  tipo_no_admitido: 'Este tipo de documento aquí solo se consulta.',
};
export const MOTIVO_DERECHO_REGISTRADO = 'Es el único comprobante del derecho ya registrado: solo puedes reemplazarlo.';

const NOMBRE_REGISTRO: Record<'soat' | 'impuesto', string> = { soat: 'SOAT', impuesto: 'impuesto' };

// ── Franja ───────────────────────────────────────────────────────────────────

/** Texto de la franja SOAT/impuesto y si es aviso (`role="status"`) en vez de texto plano. */
export function textoFranjaRegistro(estado: EstadoCambioSoportes, contexto: 'soat' | 'impuesto'): { texto: string; aviso: boolean } {
  if (estado.motivoNoVivo === 'sin_tramites') {
    return { texto: 'Este SOAT todavía no está en ningún trámite: sus soportes solo se consultan.', aviso: true };
  }
  if (estado.motivoNoVivo === 'descartado') {
    return { texto: `Este ${NOMBRE_REGISTRO[contexto]} está descartado: sus soportes solo se consultan.`, aviso: true };
  }
  // 2-dic-2026: se puede cambiar en CUALQUIER estado del trámite; «en curso» es solo dato informativo.
  const n = estado.tramitesTotal ?? 0;
  const x = estado.tramitesEnCurso ?? 0;
  if (n === 1) return { texto: x > 0 ? 'Usado en 1 trámite, en curso.' : 'Usado en 1 trámite, que ya no está en curso.', aviso: false };
  return { texto: `Usado en ${n} trámites; ${x > 0 ? x : 'ninguno'} en curso.`, aviso: false };
}

// ── Motivo del cambio (obligatorio si el trámite está Aprobado o Entregado) ──

export const AYUDA_MOTIVO_OPCIONAL = 'No escribas datos personales.';
export const AYUDA_MOTIVO_OBLIGATORIO =
  'Este trámite ya está aprobado o entregado: indica por qué cambias el soporte. No escribas datos personales.';
export const COPY_MOTIVO_REQUERIDO = 'Indica el motivo del cambio: el trámite ya está aprobado o entregado.';

export function textoVacioGestion(contexto: ContextoCambioSoporte): string {
  const quien = contexto === 'tramite' ? 'Este trámite' : contexto === 'soat' ? 'Este SOAT' : 'Este impuesto';
  return `${quien} no tiene soportes vigentes. Si se eliminó alguno, lo encuentras abajo, en la evidencia.`;
}

// ── Texto de la acción ───────────────────────────────────────────────────────

/** «Este SOAT lo usan N trámites…» (solo SOAT/impuesto con N > 1: en contexto `tramite` la franja no trae N). */
export function fraseCompartido(estado: EstadoCambioSoportes | null, contexto: ContextoCambioSoporte): string | null {
  const n = estado?.tramitesTotal ?? 0;
  if (n <= 1) return null;
  if (contexto === 'soat') return `Este SOAT lo usan ${n} trámites: el cambio se ve en todos.`;
  if (contexto === 'impuesto') return `Este impuesto lo comparten ${n} trámites: el cambio se ve en todos.`;
  return null;
}

export const textoReemplazar = (archivo: string) =>
  `Vas a reemplazar «${archivo}». Deja de ser el soporte y queda como evidencia. El archivo nuevo ocupa su lugar. Esta acción no se deshace sola.`;

const NO_SE_DESHACE = 'Esta acción no se deshace sola.';

/** Variante del panel de eliminar, elegida por `efectoEliminar` y `advertenciasEliminar` del servidor. */
export function textoEliminar(s: Soporte): string {
  const c = s.cambio;
  const a = s.nombreArchivo;
  const efecto = c?.efectoEliminar ?? null;
  if (efecto === 'pierde_liquidacion') {
    return `Vas a eliminar «${a}», la única liquidación del impuesto. El impuesto sigue en «Solicitado», pero deja de estar marcado como liquidado y pierde el valor liquidado. La liquidación queda como evidencia. ${NO_SE_DESHACE}`;
  }
  if (efecto === 'vuelve_a_solicitado') {
    // R5: «Se devuelven $X a la bolsa.» es parte del efecto, en el mismo párrafo.
    const bolsa = c?.devolucionBolsa ? ` Se devuelven ${pesos(c.devolucionBolsa.valor)} a la bolsa.` : '';
    if (s.origen === 'soat') {
      return `Vas a eliminar «${a}». Es el comprobante que respalda el pago del SOAT: el SOAT vuelve a «Solicitado» y el comprobante queda como evidencia.${bolsa} ${NO_SE_DESHACE}`;
    }
    if (s.tipo === TipoSoporte.RECIBO_CAJA_IMPUESTO) {
      return `Vas a eliminar «${a}». Es el recibo de caja que respalda el pago del impuesto: el impuesto vuelve a «Solicitado» y el recibo queda como evidencia.${bolsa} ${NO_SE_DESHACE}`;
    }
    return `Vas a eliminar «${a}». Es el comprobante que respalda el pago del impuesto: el impuesto vuelve a «Solicitado» y el comprobante queda como evidencia.${bolsa} ${NO_SE_DESHACE}`;
  }
  if (c?.advertenciasEliminar.includes('queda_otro_vigente')) {
    const queda = c.quedaVigente?.archivo;
    return queda
      ? `Vas a eliminar «${a}». Deja de ser soporte y queda como evidencia. Queda vigente: «${queda}», así que nada más cambia. ${NO_SE_DESHACE}`
      : `Vas a eliminar «${a}». Deja de ser soporte y queda como evidencia. Queda vigente otro comprobante del mismo tipo, así que nada más cambia. ${NO_SE_DESHACE}`;
  }
  return `Vas a eliminar «${a}». Deja de ser soporte. El archivo no se borra: queda como evidencia. ${NO_SE_DESHACE}`;
}

export const FLIT_ELIMINAR = {
  fuerte: 'Este comprobante ya se envió a FLIT.',
  resto: 'Eliminarlo aquí no lo retira de FLIT y no tiene reversa.',
  casilla: 'Entiendo que eliminarlo aquí no lo retira de FLIT y que no tiene reversa.',
};
export const FLIT_REVERSA = {
  fuerte: 'El comprobante de pago ya se envió a FLIT.',
  resto: 'Reversar aquí no lo retira de FLIT y no se puede deshacer.',
  casilla: 'Entiendo que este cambio no lo retira de FLIT y no se puede deshacer.',
};

// ── Toasts de éxito ──────────────────────────────────────────────────────────

export function toastEliminado(s: Soporte, efectoAplicado: string | null): string {
  const a = s.nombreArchivo;
  if (efectoAplicado === 'vuelve_a_solicitado') {
    return `Eliminaste «${a}»; quedó como evidencia y el ${s.origen === 'soat' ? 'SOAT' : 'impuesto'} volvió a «Solicitado».`;
  }
  if (efectoAplicado === 'pierde_liquidacion') {
    return `Eliminaste «${a}»; quedó como evidencia y el impuesto ya no está marcado como liquidado.`;
  }
  const queda = s.cambio?.advertenciasEliminar.includes('queda_otro_vigente') ? s.cambio.quedaVigente?.archivo : undefined;
  return queda
    ? `Eliminaste «${a}»; quedó como evidencia y sigue vigente «${queda}».`
    : `Eliminaste «${a}»; quedó como evidencia.`;
}
export const toastReemplazado = (anterior: string) => `Reemplazaste «${anterior}»; el anterior quedó como evidencia.`;

// ── Errores en línea ─────────────────────────────────────────────────────────

/** Qué hace la acción del error: reintentar la misma primaria, cerrar el panel y recargar, solo cerrar, o nada. */
export type AccionError = 'reintentar' | 'cerrar-recargar' | 'cerrar' | 'ninguna';
export interface ErrorPanel { texto: string; accion: AccionError; codigo?: string }

const ARCHIVO_INVALIDO = 'El archivo debe ser PDF, JPG o PNG de máximo 15 MB. Elige otro.';
export const COPY_ARCHIVO_INVALIDO = ARCHIVO_INVALIDO;
export const COPY_SIN_ARCHIVO = 'Indica el archivo nuevo.';
export const COPY_CONTRASENA_VACIA = 'Escribe la contraseña del PDF.';
export const COPY_CONTRASENA_INCORRECTA = 'La contraseña no abre este PDF.';
const NO_CAMBIO = 'El documento vigente no cambió.';

/**
 * Rechazo del ARCHIVO nuevo (Reemplazar): el panel sigue abierto y el archivo elegido se limpia.
 * `detalle` = `error` del cuerpo; solo se usa en los rechazos por valor (Bug #14908), cuyo texto lo redacta el
 * servidor con los dos valores en pesos. Sin él, copy propio equivalente.
 */
export function rechazoArchivo(codigo: string | undefined, tipo: string, esSoat: boolean, detalle?: string): string | null {
  const conValores = typeof detalle === 'string' && detalle.trim() !== '' ? detalle.trim() : null;
  switch (codigo) {
    case C.VALOR_NO_COINCIDE:
      return `${conValores ?? 'El valor del pago no coincide con el de la liquidación. Carga un pago por el valor liquidado o reemplaza primero la liquidación.'} ${NO_CAMBIO}`;
    case C.VALOR_NO_LEGIBLE:
      return `${conValores ?? 'No se pudo leer el valor del pago para compararlo con la liquidación; carga una copia legible.'} ${NO_CAMBIO}`;
    case C.PLACA_NO_COINCIDE: return `El archivo no corresponde a la placa. ${NO_CAMBIO}`;
    case C.DUPLICADO: return `Ese archivo ya está cargado. ${NO_CAMBIO}`;
    case C.ILEGIBLE: return `No pudimos leer el documento. Prueba con el original del portal o una copia más nítida. ${NO_CAMBIO}`;
    case C.TIPO_DISTINTO: return `El archivo no es ${TIPO_EN_FRASE[tipo] ?? 'el documento esperado'}. Elige el documento correcto. ${NO_CAMBIO}`;
    case C.ARCHIVO_INVALIDO: return `${ARCHIVO_INVALIDO} ${NO_CAMBIO}`;
    case C.ARCHIVO_PROTEGIDO: return esSoat ? null : `El PDF tiene contraseña. Súbelo sin contraseña. ${NO_CAMBIO}`;
    default: return null;
  }
}

/**
 * Error que no es del archivo (tabla «Errores en línea del panel»). Nunca el texto crudo del API: un código
 * desconocido cae a un copy genérico.
 */
export function errorEnLinea(
  e: { status: number; codigo?: string; bolsaNombre?: string; periodo?: string } | null,
  contexto: ContextoCambioSoporte,
): ErrorPanel {
  if (!e || e.status === 0) return { texto: 'No se pudo completar el cambio. Revisa tu conexión y reintenta.', accion: 'reintentar' };
  if (e.status === 429) return { texto: 'Hiciste muchos cambios seguidos. Espera unos minutos y reintenta.', accion: 'reintentar' };
  if (e.status === 403) {
    return { texto: 'Tu usuario ya no tiene la función para cambiar soportes. Pídela al administrador.', accion: 'cerrar-recargar' };
  }
  const codigo = e.codigo;
  switch (codigo) {
    case C.OCR_NO_DISPONIBLE:
      return { texto: 'El lector de documentos no respondió. No se cambió nada; reintenta en unos minutos.', accion: 'reintentar', codigo };
    case C.ENVIO_EN_CURSO:
      return { texto: 'Se está enviando a FLIT en este momento. No se cambió nada; intenta de nuevo en unos minutos.', accion: 'reintentar', codigo };
    case C.CONFIRMACION_REQUERIDA:
      return {
        texto: 'Este comprobante se envió a FLIT mientras hacías el cambio. No se cambió nada: lee el aviso, marca la casilla y confirma de nuevo.',
        accion: 'ninguna', codigo,
      };
    case C.TRAMITE_NO_VIVO:
      // Solo registro descartado o SOAT sin trámites (ya no hay «trámite cerrado»).
      return {
        texto: contexto === 'tramite'
          ? 'Este trámite ya no admite cambios en sus soportes. No se cambió nada.'
          : `Este ${contexto === 'soat' ? 'SOAT' : 'impuesto'} se descartó o ya no está en ningún trámite, así que no admite cambios. No se cambió nada.`,
        accion: 'cerrar-recargar', codigo,
      };
    case C.MOTIVO_REQUERIDO:
      return { texto: COPY_MOTIVO_REQUERIDO, accion: 'ninguna', codigo };
    case C.SOPORTE_YA_CAMBIADO:
      return { texto: 'Este documento ya lo cambió otra persona. No se aplicó tu cambio.', accion: 'cerrar-recargar', codigo };
    case C.TIPO_NO_CAMBIABLE:
      return { texto: 'Este documento ya no se puede cambiar. No se cambió nada.', accion: 'cerrar-recargar', codigo };
    case C.DERECHO_REGISTRADO:
      return {
        texto: 'Ahora este es el único comprobante del derecho ya registrado: no se eliminó nada. Si está mal, reemplázalo.',
        accion: 'cerrar-recargar', codigo,
      };
    case C.SOAT_OTRO_ABIERTO:
      return {
        texto: 'El vehículo ya tiene otro SOAT abierto, así que este no puede volver a «Solicitado». No se eliminó nada; si la factura está mal, reemplázala.',
        accion: 'cerrar', codigo,
      };
    case C.PERIODO_CERRADO:
      return {
        texto: `No se puede: el periodo ${e.periodo ?? ''} de la bolsa «${e.bolsaNombre ?? ''}» ya está cerrado. Pide a Contabilidad que lo reabra o espera al siguiente periodo.`
          .replace('periodo  de', 'periodo de'),
        accion: 'ninguna', codigo,
      };
    default:
      return { texto: 'No se pudo completar el cambio. Reintenta en unos minutos.', accion: 'reintentar', codigo };
  }
}

/** Errores de la reversa que comparten copy con el panel (✱ de la spec). `null` = que el detalle use el suyo. */
export function errorReversa(e: { status: number; codigo?: string } | null): string | null {
  if (!e) return null;
  if (e.status === 0) return 'No se pudo completar el cambio. Revisa tu conexión y reintenta.';
  // La reversa tiene su propia función (no la de cambiar soportes): copy genérico de permiso.
  if (e.status === 403) return 'Tu usuario no tiene permiso para reversar. Pídelo al administrador.';
  if (e.codigo === C.ENVIO_EN_CURSO || e.codigo === C.CONFIRMACION_REQUERIDA) return errorEnLinea(e, 'impuesto').texto;
  return null;
}
