// HU #14114 (Feature C2 #14092, Épica #13758, ADR-0030 §6) — adaptador de precio de traslado.
// Épica #15021 (ADR-0062 (b), diseño §3.9): el precio sale de (origen, destino, medio).
//
// Solo habla con `tarifaDe`. Un precio `0` configurado es válido (B ya exige confirmación del cero).
// `null` = la ruta cobra por tarifa y no hay vigencia: el llamador decide (manual → 422; evento → `sin_tarifa`).
//
// | Ruta                | Medio          | Concepto                 | Valor                     |
// |---------------------|----------------|--------------------------|---------------------------|
// | organismo → cliente | mensajero      | `logistica_cliente`      | tarifa vigente            |
// | organismo → FLIT    | mensajero      | `logistica_flit`         | tarifa vigente            |
// | organismo → FLIT    | correo_externo | `costo_externo`          | costo digitado            |
// | FLIT → cliente      | mensajero      | `logistica_flit_cliente` | tarifa vigente (ya no $0) |
// | FLIT → cliente      | paqueteria     | `costo_externo`          | costo digitado            |
// | FLIT → cliente      | tercero        | `sin_cobro`              | 0                         |
import { medioAdmitidoEnRuta, type MedioTramo } from '@operaciones/shared-types';
import { tarifaDe } from '../flito-parametrizacion/flito-tarifas.service.js';
import { DatosMedioTramoIncompletosError, MedioTramoNoAdmitidoError } from './flito-logistica-traslados.errors.js';

export type DestinoTraslado = 'cliente' | 'flit';

export type PrecioTraslado = { valor: number; vigenciaId: string | null };

/** Concepto de tarifa de un tramo con mensajero. */
export type ConceptoTarifaTramo = 'logistica_cliente' | 'logistica_flit' | 'logistica_flit_cliente';

/** Lo que se congela en la línea que cobra. `vigenciaId` null en `costo_externo` y `sin_cobro`. */
export interface PrecioTramo {
  concepto: ConceptoTarifaTramo | 'costo_externo' | 'sin_cobro';
  valor: number;
  vigenciaId: string | null;
}

/** La ruta y el medio de un tramo. `costo` solo cuenta en correo y paquetería. */
export interface RutaPrecioTramo {
  origen: 'organismo' | 'flit';
  destino: DestinoTraslado;
  medio: MedioTramo;
  costo?: number | null;
}

const CONCEPTO_POR_DESTINO: Record<DestinoTraslado, 'logistica_cliente' | 'logistica_flit'> = {
  cliente: 'logistica_cliente',
  flit: 'logistica_flit',
};

export function conceptoPrecioDe(destino: DestinoTraslado): 'logistica_cliente' | 'logistica_flit' {
  return CONCEPTO_POR_DESTINO[destino];
}

/** Tarifa que cobra un tramo con mensajero: FLIT → cliente tiene la suya (decisión 12). */
export function conceptoTarifaDeRuta(origen: 'organismo' | 'flit', destino: DestinoTraslado): ConceptoTarifaTramo {
  return origen === 'flit' && destino === 'cliente' ? 'logistica_flit_cliente' : CONCEPTO_POR_DESTINO[destino];
}

/**
 * Precio de un tramo (§3.9). Lanza `MedioTramoNoAdmitidoError` si la ruta no admite el medio y
 * `DatosMedioTramoIncompletosError` si un medio externo llega sin costo. `null` = sin vigencia de la tarifa.
 */
export async function precioTramoDe(
  companiaId: number,
  ruta: RutaPrecioTramo,
  enFecha: Date | null,
): Promise<PrecioTramo | null> {
  if (!medioAdmitidoEnRuta(ruta.origen, ruta.destino, ruta.medio)) {
    throw new MedioTramoNoAdmitidoError(ruta.medio, ruta.origen, ruta.destino);
  }
  if (ruta.medio === 'tercero') return { concepto: 'sin_cobro', valor: 0, vigenciaId: null };
  if (ruta.medio === 'correo_externo' || ruta.medio === 'paqueteria') {
    if (ruta.costo == null) throw new DatosMedioTramoIncompletosError(['costo']);
    return { concepto: 'costo_externo', valor: ruta.costo, vigenciaId: null };
  }
  const concepto = conceptoTarifaDeRuta(ruta.origen, ruta.destino);
  const tarifa = await tarifaDe(companiaId, concepto, null, enFecha);
  if (tarifa.valor == null) return null;
  return { concepto, valor: tarifa.valor, vigenciaId: tarifa.vigenciaId };
}

/**
 * Firma intacta (la llama `consulta.ts` para el precio de entrega a cliente y a FLIT): el tramo desde el organismo
 * con mensajero. Delega en `precioTramoDe`.
 */
export async function precioTrasladoDe(
  companiaId: number,
  destino: DestinoTraslado,
  enFecha: Date | null,
): Promise<PrecioTraslado | null> {
  const p = await precioTramoDe(companiaId, { origen: 'organismo', destino, medio: 'mensajero' }, enFecha);
  return p ? { valor: p.valor, vigenciaId: p.vigenciaId } : null;
}
