// Épica #15147 (ADR-0066) — Errores propios del módulo de ingesta de Outlook. Los mensajes son fijos y SIN valores:
// ni el token, ni el buzón, ni el remitente, ni el cuerpo de la respuesta de Entra/Graph entran aquí (Ley 1581).

/** Falta configuración del ambiente (app de Entra, redirect o llave). 503: conectar no funciona, el resto del API sí. */
export class OutlookNoConfiguradoError extends Error {
  constructor() {
    super('La conexión con Outlook no está configurada en este ambiente. Comunícate con el administrador.');
    this.name = 'OutlookNoConfiguradoError';
  }
}

/** Redis (donde vive el `state`) no responde. 503: no se puede iniciar ni completar la conexión ahora. */
export class OutlookNoDisponibleError extends Error {
  constructor() {
    super('La conexión con Outlook no está disponible en este momento. Intenta de nuevo en unos minutos.');
    this.name = 'OutlookNoDisponibleError';
  }
}

/** `state` ausente, mal formado, vencido, ya usado o desconocido. 400. */
export class OutlookStateInvalidoError extends Error {
  constructor() {
    super('La autorización de Outlook venció o no es válida. Vuelve a iniciar la conexión.');
    this.name = 'OutlookStateInvalidoError';
  }
}

/** Entra rechazó el intercambio del `code`, o no devolvió refresh token, o Graph no dejó leer el buzón. */
export class OutlookIntercambioError extends Error {
  /** Código corto para la redirección final (`?error=<codigo>`); nunca el cuerpo de la respuesta. */
  readonly codigo: 'intercambio_fallido' | 'sin_refresh' | 'buzon_ilegible';
  /** Código de error de Entra (`invalid_grant`, …) si venía y tiene forma de código. */
  readonly codigoEntra: string | null;
  constructor(codigo: 'intercambio_fallido' | 'sin_refresh' | 'buzon_ilegible', codigoEntra: string | null = null) {
    super('No se pudo completar la conexión con Outlook.');
    this.name = 'OutlookIntercambioError';
    this.codigo = codigo;
    this.codigoEntra = codigoEntra;
  }
}

/** El usuario no tiene conexión (la edición de frecuencia y remitentes exige que exista). 404. */
export class OutlookConexionNoEncontradaError extends Error {
  constructor() {
    super('No hay una conexión de Outlook para este usuario.');
    this.name = 'OutlookConexionNoEncontradaError';
  }
}

/** Patrones de remitente inválidos; `indices` apunta a los del cuerpo, sin repetir su valor. 400. */
export class OutlookRemitenteInvalidoError extends Error {
  readonly indices: number[];
  constructor(indices: number[]) {
    super('Hay remitentes con un formato no válido. Usa un correo completo (ana@empresa.com) o un dominio (@empresa.com).');
    this.name = 'OutlookRemitenteInvalidoError';
    this.indices = indices;
  }
}
