// Descarga de la factura de venta de FLIT (S3 de FLIT 1 o puerto de FLIT 2), sin `res` (Épica #14713).
//
// Vivía dentro de `flito-impuestos.routes.ts` (`facturaFlit1` / `facturaFlit2`) y escribía la
// respuesta de error ella misma. Ahora la sirven DOS rutas —la del impuesto y la del trámite— y cada
// una pone su propio texto, así que aquí solo se decide el desenlace: los bytes con su tipo, o un
// motivo que la ruta traduce a HTTP. Nunca el error crudo ni la URL firmada.
//
// FLIT 1 (Bug #13230): `getFlitAdapter().obtenerUrlFactura` → sin URL, 404; descarga fallida, 502.
// FLIT 2 (Bug #13230): la MISMA vía que la extracción (allowlist de hosts, sin `Authorization`,
// `redirect: 'error'`, tope y un reintento). Sin URL (404 del puerto, sin `idFlit2`) → 404; cualquier
// otro desenlace (host no permitido, descarga, tope, pase) → 502.

import { getFlitAdapter } from '../flito-sync/flit.adapter.js';
import { tipoPorBytes } from '../../shared/soportes/soportes-zip.js';
import { descargarFacturaVentaFlit2, FacturaNoDisponibleError } from './flito-impuestos.extraccion.js';

/** Lo que hace falta para ir a buscar la factura. Se lee de `flito_tramites` EN CADA petición (RN-21). */
export interface ReferenciaFacturaVenta {
  /** `flito_tramites.factura_venta_flit_id` (en FLIT 2, el id del adjunto). */
  facturaId: string;
  fuente: string | null;
  idFlit2: string | null;
  /**
   * Solo para el log de la vía de FLIT 2 (no viaja a FLIT ni a la respuesta): el id del impuesto si
   * la pide la ruta de impuestos, el del trámite si la pide la de trámites.
   */
  refLog: string;
}

export type DescargaFacturaVenta =
  | { ok: true; bytes: Buffer; contentType: string; extension: string }
  /** `no_disponible` → 404 (FLIT ya no la sirve); `descarga` → 502. */
  | { ok: false; motivo: 'no_disponible' | 'descarga' };

export async function descargarFacturaVenta(ref: ReferenciaFacturaVenta): Promise<DescargaFacturaVenta> {
  const r = ref.fuente === 'flit2' ? await bytesFlit2(ref) : await bytesFlit1(ref.facturaId);
  if (!r.ok) return r;
  // El tipo se decide por los bytes, no por lo que diga el origen (S3 rotula todo `binary/octet-stream`).
  const { contentType, extension } = tipoPorBytes(r.bytes);
  return { ok: true, bytes: r.bytes, contentType, extension };
}

type Bytes = { ok: true; bytes: Buffer } | { ok: false; motivo: 'no_disponible' | 'descarga' };

async function bytesFlit1(facturaId: string): Promise<Bytes> {
  const url = await getFlitAdapter().obtenerUrlFactura(facturaId);
  if (!url) return { ok: false, motivo: 'no_disponible' };
  const upstream = await fetch(url).catch(() => null);
  if (!upstream || !upstream.ok) return { ok: false, motivo: 'descarga' };
  return { ok: true, bytes: Buffer.from(await upstream.arrayBuffer()) };
}

async function bytesFlit2(ref: ReferenciaFacturaVenta): Promise<Bytes> {
  try {
    return { ok: true, bytes: (await descargarFacturaVentaFlit2(ref.refLog, ref.idFlit2, ref.facturaId)).bytes };
  } catch (e) {
    if (e instanceof FacturaNoDisponibleError && e.motivo === 'url_nula') return { ok: false, motivo: 'no_disponible' };
    return { ok: false, motivo: 'descarga' };
  }
}
