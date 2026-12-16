// FLITO — Registro MANUAL de contingencia de SOAT o impuesto desde un trámite (Bug #15126).
//
// Contexto: desde el Bug #15126 el arranque y la solicitud de SOAT e impuestos ocurren SOLO con el trámite en
// «Asignado». Para los trámites vigentes en Asignado, Entregado o Aprobado que se quedaron sin comprobante, existe esta
// vía de EXCEPCIÓN: crea el registro ya CON su comprobante y en estado `pagado`, sin pasar por pendiente ni por la
// solicitud al gestor (descuenta la bolsa de la compañía como el pago normal). Es una contingencia, no un modo de pedir.
//
// Contrato entre el API (`POST /api/flito/tramites/:id/soat-manual` y `/:id/impuesto-manual`, multipart, campo
// `archivo`) y la web. La UI decide SIEMPRE por `codigo` (nunca por el texto de `error`).

/** Qué se registra manualmente desde el trámite. */
export type ConceptoRegistroManual = 'soat' | 'impuesto';

/** Respuesta 200 de `POST /:id/soat-manual` y `POST /:id/impuesto-manual`. Sin columnas personales (Habeas Data). */
export interface ResultadoRegistroManual {
  concepto: ConceptoRegistroManual;
  tramiteId: string;
  /** Id del SOAT o del impuesto que quedó `pagado`. */
  registroId: string;
  estado: 'pagado';
  /** Id del soporte (factura del SOAT o recibo del impuesto) cargado. */
  soporteId: string;
}

export const CodigoErrorRegistroManual = {
  /** 400: archivo ausente, vacío, de tipo no admitido o ilegible. */
  ARCHIVO_INVALIDO: 'archivo_invalido',
  /** 404: el trámite no existe o está fuera del alcance del usuario (sin oráculo). */
  NO_ENCONTRADO: 'no_encontrado',
  /** 409: trámite muerto (anulado) o `flitEstado` fuera de Asignado/Entregado/Aprobado. */
  ESTADO_NO_PERMITIDO: 'estado_no_permitido',
  /** 409: el trámite no tiene empresa o su secretaría/organismo no está emparejado. */
  NO_EMPAREJADO: 'no_emparejado',
  /** 409: la compañía u organismo autogestiona el concepto: no se registra desde FLITO. */
  AUTOGESTIONADO: 'autogestionado',
  /** 409: el registro ya existe y no está en `pendiente`. */
  YA_REGISTRADO: 'ya_registrado',
  /** 409: el mismo comprobante ya se cargó (hash). */
  DUPLICADO: 'duplicado',
  /** 409: otro trámite del mismo vehículo y año ya tiene impuesto (impuesto es 1 por vehículo y año gravable). */
  IMPUESTO_VEHICULO_ANIO: 'impuesto_vehiculo_anio',
  /** 422: la lectura del comprobante contradice la llave del trámite (placa o VIN). */
  COMPROBANTE_OTRO_VEHICULO: 'comprobante_otro_vehiculo',
  /** 422: el OCR no leyó un valor total mayor que 0 (sin él no se descontaría la bolsa); no se escribió nada. */
  COMPROBANTE_SIN_VALOR: 'comprobante_sin_valor',
  /** 503: el OCR no respondió; no se escribió nada. */
  OCR_NO_DISPONIBLE: 'ocr_no_disponible',
} as const;
export type CodigoErrorRegistroManual = (typeof CodigoErrorRegistroManual)[keyof typeof CodigoErrorRegistroManual];
