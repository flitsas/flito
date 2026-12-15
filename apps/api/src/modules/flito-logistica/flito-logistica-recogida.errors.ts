// Épica #15021 (ADR-0062, bloque 1; diseño §3.6, §7.1 y §11) — errores de dominio de la recogida del día. Siguen a
// `flito-logistica-traslados.errors.ts`: extienden `LogisticaError`, que la ruta traduce a `{ error, codigo, detalle? }`.
//
// PII (regla 14): las listas llevan SOLO ids opacos (`tramiteId`, `tipoDocumento`, `proveedorLogisticaId`). Ni placa,
// ni nombres, ni NIT: la UI pone los nombres con lo que ya tiene en pantalla. Única excepción: los candidatos de
// `VariosTramitesError` (muro de la cuenta), que el operador necesita ver para elegir.
//
// Códigos: 409 = los datos cambiaron (recargar); 422 = lo pedido no se puede (`MENSAJERO_*`, en `flito-logistica.mensajeros.ts`).
import type {
  CodigoErrorMuro, DocumentoNoDevolvible, DocumentoNoEnviable, ErrorRutaDto, FilaMuroCuentaDto, MotivoNoAgregable,
} from '@operaciones/shared-types';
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

// ── Bloque 2: la ruta del mensajero (delta §2, G1–G6) ───────────────────────────────────────────────────────────────

/**
 * Error de una escritura del mensajero (marcar, extra, cierre). Su cuerpo es `ErrorRutaDto`: `{ error, codigo, otId,
 * itemId? }` con los ids EN LA RAÍZ (decisión 1 del equipo: manda el contrato de shared-types). Lo traduce el responder
 * propio de esas rutas, no `responderError`. Solo ids opacos: la UI pone placa y nombres desde su contexto local (§9).
 */
export class ErrorRutaRecogida extends LogisticaError {
  // N7: el código sale del catálogo de `ErrorRutaDto` (shared-types): uno fuera de él no compila.
  constructor(mensaje: string, status: number, codigo: ErrorRutaDto['codigo'], readonly otId: string, readonly itemId?: string) {
    super(mensaje, status, undefined, codigo);
  }
}

/** R9/PT5: quien escribe es mensajero del proveedor de la OT, pero la OT ya no es suya (409; a cualquier otro, 403). */
export class OtReasignadaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('Esta OT ahora la tiene otro mensajero.', 409, 'OT_REASIGNADA', otId); }
}
/** El bloque 1 con los ids de la ruta: la OT ya se cerró. */
export class OtCerradaEnRutaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('La OT ya está cerrada: no admite cambios.', 409, 'OT_CERRADA', otId); }
}
/** El bloque 1 con los ids de la ruta: Operaciones liberó la OT. */
export class OtLiberadaEnRutaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('Operaciones liberó esta OT: no admite cambios.', 409, 'OT_LIBERADA', otId); }
}
/** Operaciones devolvió el documento a pendientes. */
export class ItemDevueltoError extends ErrorRutaRecogida {
  constructor(otId: string, itemId: string) { super('Operaciones devolvió esta licencia a pendientes.', 409, 'ITEM_DEVUELTO', otId, itemId); }
}
/** Otro mensajero se llevó el documento como extra en otra parada. */
export class ItemReubicadoError extends ErrorRutaRecogida {
  constructor(otId: string, itemId: string) { super('Otro mensajero registró esta licencia en otra parada.', 409, 'ITEM_REUBICADO', otId, itemId); }
}
/** `no_estaba → recogido` de un documento que ya se recogió en otra OT. */
/**
 * PT7: la licencia ya salió en otra recogida. `novedadCreadaId`: la novedad `duplicado` que ESTE intento dejó confirmada
 * (no la de un reintento deduplicado); solo para `audit()`, nunca viaja en la respuesta (`ErrorRutaDto`, solo ids de ruta).
 */
export class DocumentoYaRecogidoError extends ErrorRutaRecogida {
  constructor(otId: string, itemId?: string, readonly novedadCreadaId?: string) {
    super('Esta licencia ya salió en otra recogida.', 409, 'DOCUMENTO_YA_RECOGIDO', otId, itemId);
  }
}
/** Cierre con `pendientesComoNoEstaba = false` y algún ítem `esperado`. */
export class ItemsSinMarcarError extends ErrorRutaRecogida {
  constructor(otId: string) { super('Quedan licencias sin marcar en esta parada.', 409, 'ITEMS_SIN_MARCAR', otId); }
}
/** [P3] Hay recogidos y el cierre no trae firma. */
export class FirmaRequeridaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('Para cerrar con licencias recogidas hace falta la firma de quien las entrega.', 400, 'FIRMA_REQUERIDA', otId); }
}
/** G4/[P7]: el motivo de un cambio a FLIT no existe o es del sistema (solo lo produce una petición armada a mano). */
export class MotivoLlegadaInvalidoError extends ErrorRutaRecogida {
  constructor(otId: string) { super('El motivo para llevar a FLIT no es válido.', 422, 'MOTIVO_LLEGADA_INVALIDO', otId); }
}
/** G2: el extra no da con la licencia (por escaneo o placa) ni con el vehículo, en el alcance de quien la recoge. */
export class LicenciaNoEncontradaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('No encontramos esa licencia ni el vehículo. Revise la placa o vuelva a escanear.', 422, 'LICENCIA_NO_ENCONTRADA', otId); }
}
/**
 * N2: la licencia volvió a cambiar de parada en el reintento (otro mensajero u Operaciones la movía a la vez). Es el 409
 * `VERSION_OT` del bloque 1 («los datos cambiaron: recargue»), con los ids de la ruta.
 */
export class ParadaCambiadaError extends ErrorRutaRecogida {
  constructor(otId: string) { super('Otra persona cambió esta licencia de parada mientras la registraba. Recargue la ruta.', 409, 'VERSION_OT', otId); }
}
/**
 * N2, interno (nunca llega al cliente): ya con las OT bloqueadas, la licencia resultó esperada en una OT que la lectura
 * previa no vio y que por eso no se bloqueó. Aborta la transacción; `conOtraParadaBloqueada` repite la operación una vez.
 */
export class OtraParadaSinBloquearError extends Error {
  constructor() { super('La licencia cambió de parada entre la lectura y el bloqueo'); this.name = 'OtraParadaSinBloquearError'; }
}
export class ItemNoEncontradoError extends LogisticaError {
  constructor() { super('El documento no está en la ruta', 404, undefined, 'ITEM_NO_ENCONTRADO'); }
}

// ── Bloque 2: novedades de la ruta (G5), de Operaciones: cuerpo `{ error, codigo }` del módulo ─────────────────────
export class NovedadNoEncontradaError extends LogisticaError {
  constructor() { super('La novedad no existe', 404, undefined, 'NOVEDAD_NO_ENCONTRADA'); }
}
export class NovedadResueltaError extends LogisticaError {
  constructor() { super('Otra persona ya resolvió esta novedad; recargue.', 409, undefined, 'NOVEDAD_RESUELTA'); }
}
/** [P4] La resolución no es de las permitidas para ese tipo de novedad. */
export class ResolucionNoPermitidaError extends LogisticaError {
  constructor() { super('Esa resolución no aplica a este tipo de novedad.', 422, undefined, 'RESOLUCION_NO_PERMITIDA'); }
}

// ── Épica #15055, B2 (ADR-0064): el muro de la cuenta. Cuerpo `ErrorMuroDto`; `PLACA_REQUERIDA` (400) lo arma la ruta. ──
class ErrorMuroCuenta extends LogisticaError {
  // El código sale del catálogo de shared-types: uno fuera de él no compila.
  constructor(mensaje: string, status: number, codigo: CodigoErrorMuro, detalle?: unknown) { super(mensaje, status, detalle, codigo); }
}
/** La placa no tiene un trámite Entregado o Aprobado vivo, o el `tramiteId` pedido no es de esa placa. */
export class SinTramiteError extends ErrorMuroCuenta {
  constructor() { super('No hay un trámite con esa placa.', 404, 'SIN_TRAMITE'); }
}
/** Varios trámites de la placa se pueden agregar y la petición no trae `tramiteId`. `candidatos`: solo los agregables. */
export class VariosTramitesError extends ErrorMuroCuenta {
  constructor(candidatos: FilaMuroCuentaDto[]) {
    super('Esa placa tiene varios trámites. Elija cuál agregar.', 409, 'VARIOS_TRAMITES', { candidatos });
  }
}
const TEXTO_NO_AGREGABLE: Readonly<Record<MotivoNoAgregable, string>> = {
  sin_compania: 'No se puede agregar: el trámite no tiene compañía.',
  cerrado_por_depuracion: 'No se puede agregar: el trámite se cerró en la depuración del histórico.',
};
export class NoAgregableError extends ErrorMuroCuenta {
  constructor(motivo: MotivoNoAgregable) { super(TEXTO_NO_AGREGABLE[motivo], 422, 'NO_AGREGABLE', { motivo }); }
}
/** Quitar: el trámite no tiene un agregado vivo (o no existe). */
export class NoAgregadaError extends ErrorMuroCuenta {
  constructor() { super('Este trámite no está agregado a la cuenta.', 404, 'NO_AGREGADA'); }
}
export class EnRecogidaError extends ErrorMuroCuenta {
  constructor() { super('No se puede quitar: sus documentos ya salieron a recogida.', 409, 'EN_RECOGIDA'); }
}
/** ADR-0065 (R22): el texto es el de `LogisticaConViajesError`, el mismo que sale en Trámites. */
export class ConViajesAdicionalesError extends ErrorMuroCuenta {
  constructor(mensaje: string) { super(mensaje, 409, 'CON_VIAJES_ADICIONALES'); }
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
