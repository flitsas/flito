// HU #14114 (Feature C2 #14092, Épica #13758, ADR-0030 §5) — errores de dominio del registro de traslado.
// Extienden `LogisticaError` para que `ejecutar` / `conIdempotencia` de la ruta los traduzcan.
// Épica #15021, N2 (G15): al final, los de la API de FLIT. Su `codigo` sale de `CODIGOS_ERROR_FLIT` (shared-types), y el
// `extra` (solo ids y llaves) viaja en `detalle`.
import { CODIGOS_ERROR_FLIT, type LlaveDocumento } from '@operaciones/shared-types';
import { LogisticaError } from './flito-logistica.base.js';

export class TrasladoLogisticaError extends LogisticaError {
  constructor(message: string, status: number, codigo: string, extra?: unknown) {
    super(message, status, extra, codigo);
  }
}

/** AC2: la compañía no tiene precio vigente para el destino. */
export class PrecioTrasladoNoConfiguradoError extends TrasladoLogisticaError {
  /**
   * `paraProveedor` (HU #14351, AC6, D4): el mismo código, con el mensaje genérico. Ni precio ni Tarifas.
   * `concepto` (Épica #15021): el tramo FLIT → cliente ya no es $0; su tarifa es `logistica_flit_cliente`.
   */
  constructor(destino: 'cliente' | 'flit', paraProveedor = false, concepto?: string) {
    const ruta = concepto === 'logistica_flit_cliente' ? 'de FLIT a cliente' : `a ${destino === 'flit' ? 'FLIT' : 'cliente'}`;
    super(
      paraProveedor
        ? 'Este viaje aún no se puede registrar. Avísele a Operaciones de FLITO para que complete la configuración de la compañía.'
        : `La compañía no tiene precio vigente de entrega ${ruta}; configúralo en Tarifas antes de registrar el viaje`,
      422,
      'PRECIO_TRASLADO_NO_CONFIGURADO',
    );
  }
}

const RUTA_LABEL = { organismo: 'el organismo', flit: 'FLIT', cliente: 'el cliente' } as const;

/** Épica #15021 (§5.3): el medio no aplica a la ruta. Mismo predicado que `ck_flito_log_traslados_medio_ruta`. */
export class MedioTramoNoAdmitidoError extends TrasladoLogisticaError {
  constructor(medio: string, origen: 'organismo' | 'flit', destino: 'cliente' | 'flit') {
    super(
      `Ese medio no aplica a un viaje de ${RUTA_LABEL[origen]} a ${RUTA_LABEL[destino]}`,
      422,
      'MEDIO_TRAMO_NO_ADMITIDO',
      { medio, origen, destino },
    );
  }
}

const CAMPO_MEDIO_LABEL: Record<string, string> = { transportadora: 'la transportadora', guia: 'la guía', costo: 'el costo' };

/** Épica #15021 (§5.3): correo y paquetería exigen transportadora y costo; paquetería, también la guía. */
export class DatosMedioTramoIncompletosError extends TrasladoLogisticaError {
  constructor(campos: string[]) {
    super(
      `Para ese medio falta ${campos.map((c) => CAMPO_MEDIO_LABEL[c] ?? c).join(', ')}`,
      422,
      'DATOS_MEDIO_TRAMO_INCOMPLETOS',
      { campos },
    );
  }
}

/**
 * AC3: logística encendida sin proveedor. El ADR nombra `PROVEEDOR_LOGISTICA_NO_ASIGNADO`;
 * el AC manda `PROVEEDOR_LOGISTICA_REQUERIDO` — ese es el código público. Ambos nombres de clase
 * apuntan aquí.
 */
export class ProveedorLogisticaRequeridoError extends TrasladoLogisticaError {
  constructor() {
    super(
      'Una compañía con la logística encendida necesita un proveedor de logística.',
      422,
      'PROVEEDOR_LOGISTICA_REQUERIDO',
    );
  }
}
export { ProveedorLogisticaRequeridoError as ProveedorLogisticaNoAsignadoError };

/** AC4: las LT no son todas de la compañía del cuerpo. */
export class TrasladoCompaniaMixtaError extends TrasladoLogisticaError {
  /** `documentos`: las llaves, cuando el documento puede no estar materializado (G3, recepción por correo). */
  constructor(documentoIds: string[], documentos?: LlaveDocumento[]) {
    super('Las LT de un viaje deben ser de una sola compañía', 422, 'TRASLADO_COMPANIA_MIXTA',
      documentos ? { documentoIds, documentos } : { documentoIds });
  }
}

/** AC4: la LT ya tiene un viaje vivo al mismo destino (también ante 23505). */
export class LtYaEnTrasladoError extends TrasladoLogisticaError {
  constructor(documentoIds: string[] = []) {
    super('Una o más LT ya están en un viaje vivo a ese destino', 409, 'LT_YA_EN_TRASLADO', { documentoIds });
  }
}

/** AC5: la compañía autogestiona su logística. */
export class LogisticaAutogestionadaTrasladoError extends TrasladoLogisticaError {
  constructor() {
    super(
      'La logística de esta compañía es autogestionada por el cliente; FLITO no la gestiona',
      409,
      'LOGISTICA_AUTOGESTIONADA',
    );
  }
}

/** AC6: mensajero sobre LT que no recogió, sin `operar_ajenas`. */
export class LtAjenaTrasladoError extends TrasladoLogisticaError {
  constructor() {
    super('Solo puedes registrar el viaje de las LT que recogiste tú', 403, 'LT_AJENA');
  }
}

/** AC2 HU #14122: falta el motivo, no existe o está inactivo. Un solo código. */
export class MotivoLlegadaRequeridoError extends TrasladoLogisticaError {
  constructor() {
    super(
      'Cada LT que viaja a FLIT necesita un motivo de llegada activo',
      422,
      'MOTIVO_LLEGADA_REQUERIDO',
    );
  }
}

/** AC6 HU #14122: se pidió salir de FLIT y alguna LT no está en_flit. */
export class LtNoEnFlitError extends TrasladoLogisticaError {
  constructor(documentoIds: string[] = []) {
    super(
      'Para salir de FLIT todas las LT tienen que estar en FLIT',
      409,
      'LT_NO_EN_FLIT',
      { documentoIds },
    );
  }
}

/** AC4 HU #14122: la llegada a FLIT exige el trazo de la sesión. */
export class FirmaLlegadaRequeridaError extends TrasladoLogisticaError {
  constructor() {
    super('La llegada a FLIT requiere la firma de quien recibe', 422, 'FIRMA_LLEGADA_REQUERIDA');
  }
}

/** Cuerpo de llegada con cédula, nombre de receptor o firmante: no se descarta en silencio. */
export class DatosInvalidosTrasladoError extends TrasladoLogisticaError {
  constructor() {
    super('El cuerpo no corresponde a esta operación', 422, 'DATOS_INVALIDOS');
  }
}

export class LtNoEncontradaTrasladoError extends TrasladoLogisticaError {
  constructor(documentoIds: string[]) {
    super('Una o más LT no existen', 422, 'LT_NO_ENCONTRADA', { documentoIds });
  }
}

export class LtEstadoNoAdmisibleError extends TrasladoLogisticaError {
  constructor(documentoIds: string[]) {
    super('Una o más LT no están en un estado en el que se pueda registrar el viaje', 409, 'LT_ESTADO_NO_ADMISIBLE', { documentoIds });
  }
}

export class TrasladoOrigenMixtoError extends TrasladoLogisticaError {
  constructor() {
    super('Las LT de un viaje deben tener el mismo origen (organismo o FLIT)', 422, 'TRASLADO_ORIGEN_MIXTO');
  }
}

export class CompaniaNoEncontradaTrasladoError extends TrasladoLogisticaError {
  constructor() {
    super('Compañía no encontrada', 404, 'COMPANIA_NO_ENCONTRADA');
  }
}

export class SinLtClasificadasError extends TrasladoLogisticaError {
  constructor() {
    super('No hay LT clasificadas para esta empresa', 400, 'SIN_LT_CLASIFICADAS');
  }
}

export class TrasladoNoEncontradoError extends TrasladoLogisticaError {
  constructor() {
    super('Viaje no encontrado', 404, 'TRASLADO_NO_ENCONTRADO');
  }
}

/** Despachar/entregar/devolver/anular sobre un estado que no lo admite (p. ej. anular ya en ruta). */
export class TrasladoEstadoNoAdmisibleError extends TrasladoLogisticaError {
  constructor(estado: string, accion: string) {
    super(`El viaje no se puede ${accion} en estado "${estado}"`, 409, 'TRASLADO_ESTADO_NO_ADMISIBLE', { estado });
  }
}

export class TrasladoActaNoEncontradaError extends TrasladoLogisticaError {
  constructor() {
    super('El viaje no tiene un acta de cliente asociada', 409, 'TRASLADO_SIN_ACTA');
  }
}

export class EntregaSinEntregadasError extends TrasladoLogisticaError {
  constructor() {
    super(
      'La entrega requiere al menos una LT entregada; para devolver el viaje completo usa la devolución',
      422,
      'ENTREGA_SIN_ENTREGADAS',
    );
  }
}

export class TrasladoLtsNoCoincidenError extends TrasladoLogisticaError {
  constructor() {
    super('Las LT indicadas no coinciden con las líneas en ruta de este viaje', 422, 'TRASLADO_LTS_NO_COINCIDEN');
  }
}

/** HU #14346 (AC3): la LT no es del proveedor actual de su compañía. Sin nombres de proveedor en la respuesta. */
export class LtDeOtroProveedorError extends LogisticaError {
  constructor(documentoIds: string[]) {
    super('Una o más LT no son del proveedor actual de la compañía', 409, { documentoIds }, 'LT_DE_OTRO_PROVEEDOR');
  }
}

// ── Épica #15021, N2 (G15): la API de FLIT (`flito-logistica-flit.routes.ts`) ──────────────────────────────────────────

/** G3: el documento ya se recogió o va más adelante; no entra a la recepción por correo. */
export class DocumentoNoPendienteError extends TrasladoLogisticaError {
  constructor(documentos: LlaveDocumento[]) {
    super(
      'Uno o más documentos ya no están pendientes de recoger',
      409,
      CODIGOS_ERROR_FLIT.DOCUMENTO_NO_PENDIENTE,
      { documentos },
    );
  }
}

/** G3: el documento está en una OT abierta; se recibe cuando su OT cierre. */
export class DocumentoEnOtError extends TrasladoLogisticaError {
  constructor(documentos: LlaveDocumento[]) {
    super('Uno o más documentos están en una OT abierta', 409, CODIGOS_ERROR_FLIT.DOCUMENTO_EN_OT, { documentos });
  }
}

/** G2: un tramo de la recepción ya no está en ruta a FLIT con ese mensajero (ajeno, ya recibido o cambió). */
export class TrasladoNoEnRutaError extends TrasladoLogisticaError {
  constructor(trasladoIds: string[]) {
    super(
      'Lo que trae este mensajero cambió; recargue y vuelva a intentarlo',
      409,
      CODIGOS_ERROR_FLIT.TRASLADO_NO_EN_RUTA,
      { trasladoIds },
    );
  }
}

/** G2: con las excepciones no queda nada por recibir (no hay recepciones con 0 recibidos, P4). */
export class RecepcionVaciaError extends TrasladoLogisticaError {
  constructor() {
    super('No hay documentos por recibir: todos quedaron como «No llegó»', 422, CODIGOS_ERROR_FLIT.RECEPCION_VACIA);
  }
}

/** G2: un «No llegó» de un documento que no es línea pendiente de esos tramos. */
export class ExcepcionFueraDeRecepcionError extends TrasladoLogisticaError {
  constructor(documentoIds: string[]) {
    super(
      'Uno o más documentos marcados como «No llegó» no son de esta recepción',
      422,
      CODIGOS_ERROR_FLIT.EXCEPCION_FUERA_DE_RECEPCION,
      { documentoIds },
    );
  }
}

/** G8: «La transportadora entregó» solo aplica a un tramo de paquetería en tránsito. */
export class TrasladoNoEnTransitoError extends TrasladoLogisticaError {
  constructor() {
    super('Este envío no está en tránsito con una transportadora', 409, CODIGOS_ERROR_FLIT.TRASLADO_NO_EN_TRANSITO);
  }
}

/** G12 `[DECIDIDO-EQUIPO P14]`: lo que sale de FLIT lo despacha solo personal de FLIT (sin enlace). */
export class DespachoSoloFlitError extends TrasladoLogisticaError {
  constructor() {
    super('Lo que sale de FLIT lo despacha el personal de FLIT', 403, CODIGOS_ERROR_FLIT.DESPACHO_SOLO_FLIT);
  }
}
