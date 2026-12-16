// Épica #14713, bloque 2 — la factura de venta de FLIT vista DESDE EL TRÁMITE, con o sin impuesto.
//
// Hasta ahora la única forma de verla era la ruta del impuesto (`/flito/impuestos/:id/factura-venta`),
// así que un trámite sin registro de impuesto —una moto de bajo cilindraje, un «No aplica»— tenía la
// factura en FLIT y nadie en FLITO podía abrirla. La referencia es del trámite
// (`flito_tramites.factura_venta_flit_id`), no del impuesto, y aquí se lee de ahí.
//
// RN-21: el id de la factura CAMBIA en cada reemplazo en FLIT, así que se lee en cada petición; nada
// de caché. La descarga (FLIT 1 / FLIT 2) es la misma que usa la ruta del impuesto.

import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoTramites, vehicles } from '../../db/schema.js';
import {
  descargarFacturaVenta, type DescargaFacturaVenta,
} from '../flito-impuestos/flito-factura-venta-descarga.service.js';

export type FacturaVentaTramite =
  | { encontrada: false }
  | { encontrada: true; placa: string | null; descarga: DescargaFacturaVenta };

/**
 * La factura del trámite `id`. **No comprueba la frontera**: la ruta lo hace antes con
 * `tramiteEnAlcance`, igual que `GET /:id/soportes`. `encontrada: false` = el trámite no existe o no
 * trae referencia (sin distinguir: la ruta ya respondió 404 si no existía).
 */
export async function facturaVentaDeTramite(id: string): Promise<FacturaVentaTramite> {
  const [t] = await db.select({
    facturaVentaFlitId: flitoTramites.facturaVentaFlitId,
    fuente: flitoTramites.fuente,
    idFlit2: flitoTramites.idFlit2,
    placa: vehicles.plate,
  }).from(flitoTramites)
    // `leftJoin`: sin vehículo la factura se sirve igual, con `SIN-PLACA` por nombre.
    .leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id))
    .where(eq(flitoTramites.id, id)).limit(1);
  if (!t?.facturaVentaFlitId) return { encontrada: false };
  const descarga = await descargarFacturaVenta({
    facturaId: t.facturaVentaFlitId, fuente: t.fuente ?? null, idFlit2: t.idFlit2 ?? null, refLog: id,
  });
  return { encontrada: true, placa: t.placa ?? null, descarga };
}
