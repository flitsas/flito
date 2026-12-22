// Comprobantes universales — Bug #15217: cuándo aplicar exige un motivo escrito. La regla es de shared-types
// (`causasDeMotivo`), la misma que usa la pantalla; aquí se arma lo leído con lo GUARDADO, nunca con lo que mande el cliente.

import {
  CampoComprobante, CodigoErrorComprobante, TipoDocumentoComprobante,
  type CampoExtraido, type CausaMotivo, type ExtraccionComprobante, type ExtraccionImpuesto, type LecturaSegura,
} from '@operaciones/shared-types';
import { umbralPara } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { conceptoConfiableDe } from './flito-comprobantes.cruce.js';
import { placasDe, selloDe, veredictoPlaca, type EvidenciaLectura } from './flito-comprobantes.evidencia.js';
import { ComprobanteError, sugerenciaDe } from './flito-comprobantes.service.js';

/** Lo guardado de un comprobante que hace falta para saber qué se leyó con seguridad. */
export interface FilaLeida {
  estado: string | null;
  tipoDocumento: string | null;
  concepto: string | null;
  esPago: boolean | null;
  extraccion: ExtraccionComprobante | null;
  extraccionDestino: unknown;
  evidencia: EvidenciaLectura | null;
}

const esPagoLeido = (c: CampoExtraido | undefined): boolean | null => (c?.confiable && (c.valor === 'true' || c.valor === 'false') ? c.valor === 'true' : null);

export function lecturaSeguraDe(f: FilaLeida): LecturaSegura {
  const e: ExtraccionComprobante = f.extraccion ?? {};
  const leido = conceptoConfiableDe(e);
  // El concepto de la fila puede haberlo cambiado una persona, o discutirlo el tipo de documento: ya no es seguro.
  const discutido = leido !== f.concepto || sugerenciaDe({ ...f, ocrConcepto: leido }) !== null;
  const sello = selloDe(f.evidencia, f.extraccionDestino as ExtraccionImpuesto | null, umbralPara(null));
  const sinSello = f.tipoDocumento !== TipoDocumentoComprobante.RECIBO_CAJA_IMPUESTO && sello !== 'afirmado';
  return {
    placa: f.evidencia && veredictoPlaca(f.evidencia) === 'coinciden' ? placasDe(f.evidencia)[0]! : null,
    concepto: discutido ? null : leido,
    esPago: esPagoLeido(e[CampoComprobante.ES_COMPROBANTE_PAGO]),
    sinSello,
    selloNegado: sinSello && sello === 'negado',
  };
}

/**
 * 400 `motivo_requerido` con las causas. Automático (nadie puede explicarlo): un impuesto sin sello no se aplica NUNCA, ni
 * con motivo; el resto ya lo exige `decidirAutoAplicar`.
 */
export function exigirMotivo(causas: readonly CausaMotivo[], motivo: string | undefined, automatico: boolean): void {
  const exigidas = automatico ? causas.filter((c) => c === 'sin_sello') : [...causas];
  if (exigidas.length === 0 || (motivo && !automatico)) return;
  throw new ComprobanteError(400, CodigoErrorComprobante.MOTIVO_REQUERIDO, 'Escribe el motivo, entre 5 y 500 caracteres', { causas: exigidas });
}
