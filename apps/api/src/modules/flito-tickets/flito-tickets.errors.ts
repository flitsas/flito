// Errores de dominio de los tickets de soporte (Épica #15202). La ruta los traduce a HTTP; ningún mensaje repite lo recibido.
import type { TicketErrorCodigo, TicketEstado } from '@operaciones/shared-types';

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

/** 409: alguien cambió el ticket. Lleva el estado y la versión actuales para que la pantalla conserve lo escrito. */
export class TicketCambioError extends TicketConflictoError {
  constructor(public readonly estado: TicketEstado, public readonly version: number) {
    super('ticket_cambio', 'Alguien cambió este ticket mientras lo tenía abierto. Revise cómo quedó y vuelva a intentarlo.');
  }
}
