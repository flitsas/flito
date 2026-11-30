// Épica #14548 (ADR-0051) — Errores de dominio del visor de consumo de IA. El servicio no conoce HTTP: lanza
// `IaConsumoError` y la ruta traduce `status` y `codigo` (diseño §8.5). El `codigo` es el contrato; el mensaje es para la
// persona usuaria y nunca lleva el valor de un filtro ni un dato personal.
import { IA_MOTIVO_MAX, IA_MOTIVO_MIN, IA_RANGO_MAX_DIAS } from '@operaciones/shared-types';

export type CodigoErrorIa =
  | 'datos_invalidos'
  | 'rango_invalido'
  | 'rango_demasiado_amplio'
  | 'fuera_de_ventana'
  | 'cursor_invalido'
  | 'contenido_restringido'
  | 'no_encontrado'
  | 'sin_contenido'
  | 'export_demasiado_grande'
  | 'consulta_demasiado_lenta'
  | 'consulta_fallida'
  | 'auditoria_no_disponible';

const ESTADO: Record<CodigoErrorIa, number> = {
  datos_invalidos: 400,
  rango_invalido: 400,
  rango_demasiado_amplio: 400,
  fuera_de_ventana: 400,
  cursor_invalido: 400,
  contenido_restringido: 403,
  no_encontrado: 404,
  sin_contenido: 404,
  export_demasiado_grande: 422,
  consulta_demasiado_lenta: 503,
  consulta_fallida: 500,
  auditoria_no_disponible: 503,
};

/**
 * Textos para la persona usuaria, uno por código fijo. Dos llevan un dato y tienen su función: `fuera_de_ventana`
 * (`mensajeFueraDeVentana`) y `export_demasiado_grande` (`mensajeExportDemasiadoGrande`).
 */
export const MENSAJES_IA = {
  datos_invalidos: 'Revisa los filtros: hay un valor que no es válido.',
  rango_invalido: 'El rango de fechas no es válido. La fecha de inicio debe ser anterior o igual a la de fin, y no puede ser futura.',
  rango_demasiado_amplio: `Una consulta admite hasta ${IA_RANGO_MAX_DIAS} días. Acota el rango.`,
  cursor_invalido: 'La página ya no es válida. Vuelve a buscar desde el principio.',
  contenido_restringido: 'El contenido de este tipo de consulta no se muestra desde aquí, por política de datos personales.',
  no_encontrado: 'No encontramos ese registro.',
  sin_contenido: 'Este registro no tiene contenido guardado.',
  consulta_demasiado_lenta: 'La consulta tardó demasiado. Reduce el rango de fechas y vuelve a intentarlo.',
  consulta_fallida: 'No se pudo consultar el registro. Inténtalo de nuevo.',
  auditoria_no_disponible: 'No pudimos registrar el acceso a datos personales, así que no mostramos la información. Intenta de nuevo en un momento.',
} as const satisfies Record<Exclude<CodigoErrorIa, 'fuera_de_ventana' | 'export_demasiado_grande'>, string>;

/** El 400 `datos_invalidos` del motivo de contenido: dice la regla, nunca repite lo que se escribió. */
export const MENSAJE_MOTIVO_INVALIDO =
  `El motivo debe tener entre ${IA_MOTIVO_MIN} y ${IA_MOTIVO_MAX} caracteres y no puede incluir números de 6 o más cifras ni correos.`;

/** Mensaje de `fuera_de_ventana`: la fecha mínima y cuántos meses cubre la ventana. */
export function mensajeFueraDeVentana(desde: string, meses: number): string {
  const periodo = meses === 1 ? 'el último mes' : `los últimos ${meses} meses`;
  return `Solo se puede consultar desde el ${desde}, ${periodo}.`;
}

/** Mensaje de `export_demasiado_grande`: el tope vigente, que es lo único accionable (no el conteo, que no se calcula). */
export function mensajeExportDemasiadoGrande(tope: number): string {
  return `El filtro supera las ${tope} filas que admite una exportación. Acota el rango o los filtros y vuelve a intentarlo.`;
}

export class IaConsumoError extends Error {
  readonly status: number;
  readonly codigo: CodigoErrorIa;

  constructor(codigo: CodigoErrorIa, mensaje: string) {
    super(mensaje);
    this.name = 'IaConsumoError';
    this.codigo = codigo;
    this.status = ESTADO[codigo];
  }
}

/** 422 de la exportación: el cuerpo lleva además el `tope`, para que la pantalla lo diga sin parsear el mensaje. */
export class IaExportDemasiadoGrandeError extends IaConsumoError {
  readonly tope: number;

  constructor(tope: number) {
    super('export_demasiado_grande', mensajeExportDemasiadoGrande(tope));
    this.name = 'IaExportDemasiadoGrandeError';
    this.tope = tope;
  }
}
