// Errores de dominio de los tickets de soporte (Épica #15202). La ruta los traduce a HTTP; ningún mensaje repite lo recibido.
import type { TicketEnlaceErrorCodigo, TicketErrorCodigo, TicketEstado } from '@operaciones/shared-types';

export class TicketError extends Error {
  constructor(public readonly codigo: TicketErrorCodigo, mensaje: string) {
    super(mensaje);
    this.name = new.target.name;
  }
}

/** 404: el recurso de la ruta no existe. */
export class TicketNoEncontradoError extends TicketError {
  constructor(mensaje = 'El ticket no existe.') { super('no_encontrado', mensaje); }
}

/** 400: un id del cuerpo no existe, está inactivo o no corresponde. */
export class TicketReferenciaError extends TicketError {
  constructor(public readonly campo: string, mensaje: string) { super('referencia_invalida', mensaje); }
}

/** 409: la acción choca con el estado actual de los datos. */
export class TicketConflictoError extends TicketError {}

/** El archivo no se puede guardar. 415: el contenido no es PNG, JPG ni PDF, o no es lo que se declaró. */
export class TicketArchivoError extends TicketError {
  constructor(public readonly status: 400 | 413 | 415, codigo: 'archivo_no_valido' | 'archivo_muy_grande', mensaje: string) {
    super(codigo, mensaje);
  }
}

/** 429: quien envía ya tiene en curso todas las subidas que se le permiten. */
export class TicketSubidasError extends TicketError {
  constructor() { super('subidas_en_curso', 'Ya hay archivos subiendo. Espere a que terminen e intente de nuevo.'); }
}

/** 409: alguien cambió el ticket. Lleva el estado y la versión actuales para que la pantalla conserve lo escrito. */
export class TicketCambioError extends TicketConflictoError {
  constructor(public readonly estado: TicketEstado, public readonly version: number) {
    super('ticket_cambio', 'Alguien cambió este ticket mientras lo tenía abierto. Revise cómo quedó y vuelva a intentarlo.');
  }
}

/** Los del enlace del asignado. `enlaceNoValido`: el mismo 404 para inexistente, revocado y ajeno. */
export class EnlaceError extends Error {
  constructor(readonly status: 404 | 409 | 410 | 429, readonly codigo: TicketEnlaceErrorCodigo, mensaje: string) { super(mensaje); }
}
export const enlaceNoValido = () => new EnlaceError(404, 'enlace_no_valido', 'Este enlace no sirve.');
