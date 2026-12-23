// FLITO Impuestos — las TRES celdas de la factura de venta en el Excel de la cola (HU #14294).
//
// Salen de `flito_impuestos.extraccion_factura_venta`, que lleva también la dirección del comprador y
// el VIN: por eso se proyectan `valor` y `confiable` de cada clave, una a una, y nunca el jsonb entero
// (RN-E1). Cero joins y cero consultas nuevas. Número y fecha solo se llenan si su lectura es fiable;
// el avalúo se llena siempre que haya un importe, fiable o no (Bug #15236: la advertencia y la
// corrección viven en la UI). Ausente, o sin esa clave por ser una lectura anterior, va vacía y la fila
// sale igual.

import { sql } from 'drizzle-orm';
import { CampoDocumentoFacturaImpuesto } from '@operaciones/shared-types';
import { flitoImpuestos } from '../../db/schema.js';
import { importeFacturaN } from '../flito-ocr/flito-ocr-factura-flit.js';
import {
  celdaFecha, celdaNumero, celdaTexto, type CeldasFacturaImpuestos,
} from '../../shared/export/cola-flito-excel.js';

const valorDe = (clave: string) => sql<string | null>`${flitoImpuestos.extraccionFacturaVenta} -> ${clave} ->> 'valor'`;
const confiableDe = (clave: string) => sql<string | null>`${flitoImpuestos.extraccionFacturaVenta} -> ${clave} ->> 'confiable'`;

/** Lo que la proyección del export suma por estas celdas, en las dos variantes del archivo. */
export const COLUMNAS_FACTURA_IMPUESTOS = {
  numeroFacturaValor: valorDe(CampoDocumentoFacturaImpuesto.NUMERO_FACTURA),
  numeroFacturaConfiable: confiableDe(CampoDocumentoFacturaImpuesto.NUMERO_FACTURA),
  fechaFacturaValor: valorDe(CampoDocumentoFacturaImpuesto.FECHA_FACTURA),
  fechaFacturaConfiable: confiableDe(CampoDocumentoFacturaImpuesto.FECHA_FACTURA),
  avaluoComercialValor: valorDe(CampoDocumentoFacturaImpuesto.AVALUO_COMERCIAL),
  avaluoComercialConfiable: confiableDe(CampoDocumentoFacturaImpuesto.AVALUO_COMERCIAL),
} as const;

/** Lo que devuelve esa proyección: `->>` entrega texto, y `confiable` llega como `'true'`/`'false'`. */
export type FilaConsultaFacturaImpuestos = Record<keyof typeof COLUMNAS_FACTURA_IMPUESTOS, string | null>;

const siFiable = (valor: string | null, confiable: string | null): string | null => (confiable === 'true' ? valor : null);

/**
 * Un avalúo dudoso puede ser el texto crudo de la factura: pasa por el normalizador de importes para
 * que un formato ambiguo (`1.234`) quede vacío y no salga como otro número.
 */
const avaluoExportable = (valor: string | null, confiable: string | null): string | null =>
  confiable === 'true' || valor === null ? valor : importeFacturaN(valor);

/** Las tres celdas de UNA fila. Un avalúo de 0 es 0: el vacío significa «sin dato» (número y fecha: «sin dato fiable»). */
export function celdasFacturaImpuestos(f: FilaConsultaFacturaImpuestos): CeldasFacturaImpuestos {
  return {
    numeroFactura: celdaTexto(siFiable(f.numeroFacturaValor, f.numeroFacturaConfiable)),
    fechaFactura: celdaFecha(siFiable(f.fechaFacturaValor, f.fechaFacturaConfiable)),
    avaluoComercial: celdaNumero(avaluoExportable(f.avaluoComercialValor, f.avaluoComercialConfiable)),
  };
}
