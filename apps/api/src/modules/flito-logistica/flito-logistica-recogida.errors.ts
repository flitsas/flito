// Épica #15021 (ADR-0062, bloque 1; diseño §3.6, §7.1 y §11) — errores de dominio de la recogida del día. Siguen a
// `flito-logistica-traslados.errors.ts`: extienden `LogisticaError`, que la ruta traduce a `{ error, codigo, detalle? }`.
//
// PII (regla 14): las listas llevan SOLO ids opacos (`tramiteId`, `tipoDocumento`, `proveedorLogisticaId`). Ni placa,
// ni nombres, ni NIT: la UI pone los nombres con lo que ya tiene en pantalla.
//
// Códigos: 409 = los datos cambiaron (recargar); 422 = lo pedido no se puede (`MENSAJERO_*`, en `flito-logistica.mensajeros.ts`).
import type { DocumentoNoDevolvible, DocumentoNoEnviable } from '@operaciones/shared-types';
import { LogisticaError } from './flito-logistica.base.js';

/** 409 del envío: algún documento ya no está `por_enviar` (todo o nada: no se crea nada). */
export class DocumentosNoEnviablesError extends LogisticaError {
  constructor(documentos: DocumentoNoEnviable[]) {
    super('Uno o más documentos ya no se pueden mandar a recoger. Recargue «Hoy» y vuelva a intentarlo.', 409, { documentos }, 'DOCUMENTOS_NO_ENVIABLES');
  }
}

/** 409 de la devolución: algún documento no está esperado en una OT `enviada` (todo o nada: no se devuelve ninguno). */
export class DocumentosNoDevolviblesError extends LogisticaError {
  constructor(documentos: DocumentoNoDevolvible[]) {
    super('Uno o más documentos ya no se pueden devolver a pendientes. Recargue la recogida y vuelva a intentarlo.', 409, { documentos }, 'DOCUMENTOS_NO_DEVOLVIBLES');
  }
}

/** D2: la `version` del cuerpo no es la vigente. */
export class VersionOtError extends LogisticaError {
  constructor() { super('Otra persona cambió esta OT; recargue.', 409, undefined, 'VERSION_OT'); }
}

/** D2: el mensajero ya empezó la OT (bloque 2): no se cambia su mensajero ni se devuelven sus documentos. */
export class OtIniciadaError extends LogisticaError {
  constructor() { super('El mensajero ya empezó esta OT: ya no se puede cambiar.', 409, undefined, 'OT_INICIADA'); }
}

export class OtCerradaError extends LogisticaError {
  constructor() { super('La OT ya está cerrada: no admite cambios.', 409, undefined, 'OT_CERRADA'); }
}

export class OtLiberadaError extends LogisticaError {
  constructor() { super('La OT ya se liberó: no admite cambios.', 409, undefined, 'OT_LIBERADA'); }
}

export class OtNoEncontradaError extends LogisticaError {
  constructor() { super('La OT no existe', 404, undefined, 'OT_NO_ENCONTRADA'); }
}

export class ProveedorNoEncontradoError extends LogisticaError {
  constructor() { super('El proveedor de logística no existe', 404, undefined, 'PROVEEDOR_NO_ENCONTRADO'); }
}

export class FestivoDuplicadoError extends LogisticaError {
  constructor() { super('Ese día ya está marcado como festivo', 409, undefined, 'FESTIVO_DUPLICADO'); }
}

export class FestivoNoEncontradoError extends LogisticaError {
  constructor() { super('El festivo no existe', 404, undefined, 'FESTIVO_NO_ENCONTRADO'); }
}

export class OrganismoNoEncontradoError extends LogisticaError {
  constructor() { super('El organismo no existe', 404, undefined, 'ORGANISMO_NO_ENCONTRADO'); }
}

export class CierreHistoricoNoEncontradoError extends LogisticaError {
  constructor() { super('El trámite no tiene un cierre histórico vigente', 404, undefined, 'CIERRE_HISTORICO_NO_ENCONTRADO'); }
}

/**
 * Decisión A del hilo (RN-08): `gestion_cliente` no es origen ni destino de la reversa. A ese estado se entra y se sale
 * solo por las acciones de la recogida (el lote y «Volver a pendientes»), que llevan la exclusión y su traza.
 */
export class ReversaGestionClienteError extends LogisticaError {
  constructor() {
    super(
      '«Lo gestiona el cliente» no se pone ni se quita con la reversa: use «Volver a pendientes» en la recogida.',
      409, undefined, 'REVERSA_GESTION_CLIENTE',
    );
  }
}
