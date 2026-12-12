// Épica #14911 (ADR-0061) — errores de dominio de «Cliente 360». La ruta los traduce a HTTP; ninguno lleva datos del
// cliente ni del body en el mensaje.
//
//   404 `CLIENTE_NO_ENCONTRADO` → `ClienteNoEncontradoError` (el MISMO de la jerarquía y de la torre del cliente: no existe
//       o está borrado).
//   503 `no_disponible`         → `Clientes360NoDisponibleError` (falló la lectura de clientes), `TorreClienteNoDisponibleError`
//       (fallaron todos los bloques del tablero) y `PiiAccessLogError` (el registro PII del detalle falla cerrado).
//   400                          → `RangoClienteInvalidoError`, `RangoTorreExcedidoError` (`RANGO_EXCEDIDO`) y
//       `DetalleClienteInvalidoError` (corte u «hoy» que no aplican a esa cifra).
//   404 `FILA_RUTINA_NO_ENCONTRADA` → `FilaRutinaNoEncontradaError` · 422 `RUTINA_LLENA` → `RutinaLlenaError` («Su día»).
export { ClienteNoEncontradoError } from '../flito-jerarquia/flito-jerarquia.service.js';
export { RangoTorreExcedidoError } from '../flito-torre/flito-torre.filtro.js';
export { DetalleClienteInvalidoError } from '../flito-torre-cliente/flito-torre-cliente.detalle.service.js';
export { RangoClienteInvalidoError, TorreClienteNoDisponibleError } from '../flito-torre-cliente/flito-torre-cliente.tablero.service.js';
export { PiiAccessLogError } from '../../shared/pii-audit.js';

/** 503: no se pudo leer la lista de clientes (sin ella no hay selector). */
export class Clientes360NoDisponibleError extends Error {
  readonly status = 503;
  constructor(options?: { cause?: unknown }) {
    super('Cliente 360 no disponible', options);
    this.name = 'Clientes360NoDisponibleError';
  }
}

/** 422 `RUTINA_LLENA`: la compañía ya tiene `FILAS_RUTINA_MAX` filas manuales vivas (D-b12). */
export class RutinaLlenaError extends Error {
  readonly status = 422;
  constructor() {
    super('rutina llena');
    this.name = 'RutinaLlenaError';
  }
}

/** 404 `FILA_RUTINA_NO_ENCONTRADA`: la fila no existe, está borrada o es de otra compañía. */
export class FilaRutinaNoEncontradaError extends Error {
  readonly status = 404;
  constructor() {
    super('fila de rutina no encontrada');
    this.name = 'FilaRutinaNoEncontradaError';
  }
}
