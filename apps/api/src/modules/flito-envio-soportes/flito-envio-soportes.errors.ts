// Épica #14712 — error de dominio del envío de soportes; la ruta lo traduce a HTTP con `status` y `code`.
export class FlitoEnvioSoportesError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = 'FlitoEnvioSoportesError';
  }
}
