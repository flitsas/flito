// FLITO — Bug #15068: datos de apoyo de las tablas de movimientos de bolsas (placa para enlazar al trámite y
// soportes del comprobante que originó cada movimiento). Solo lectura; los permisos de descarga son los del
// módulo de comprobantes (`GET /api/flito/comprobantes/movimientos-bolsa/:movimientoId/archivo?aplicado=0|1`, responde `{ url }`).
import { and, eq, inArray } from 'drizzle-orm';
import type { SoporteMovimientoDto } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoBolsasUnicasMovimientos, flitoComprobantes, flitoSoportes, flitoTramites, vehicles } from '../../db/schema.js';

export interface ExtrasMovimiento {
  placa: string | null;
  soportesComprobante: SoporteMovimientoDto[];
}

/** Placa y soportes por movimiento. Dos consultas por lote, sin N+1. */
export async function extrasDeMovimientos(
  movs: ReadonlyArray<{ id: string; tramiteId: string | null; comprobanteId: string | null }>,
): Promise<Map<string, ExtrasMovimiento>> {
  const tramiteIds = [...new Set(movs.map((m) => m.tramiteId).filter((x): x is string => x !== null))];
  const comprobanteIds = [...new Set(movs.map((m) => m.comprobanteId).filter((x): x is string => x !== null))];

  const placas = new Map<string, string | null>();
  if (tramiteIds.length > 0) {
    const filas = await db.select({ id: flitoTramites.id, placa: vehicles.plate }).from(flitoTramites)
      .leftJoin(vehicles, eq(flitoTramites.vehiculoId, vehicles.id)).where(inArray(flitoTramites.id, tramiteIds));
    for (const f of filas) placas.set(f.id, f.placa ?? null);
  }

  const soportesPorComprobante = new Map<string, SoporteMovimientoDto[]>();
  if (comprobanteIds.length > 0) {
    const cs = await db.select({ id: flitoComprobantes.id, original: flitoComprobantes.soporteId, aplicado: flitoComprobantes.soporteAplicadoId })
      .from(flitoComprobantes).where(inArray(flitoComprobantes.id, comprobanteIds));
    const soporteIds = [...new Set(cs.flatMap((c) => [c.original, c.aplicado]).filter((x): x is string => x !== null))];
    const archivos = new Map<string, { nombreArchivo: string; contentType: string }>();
    if (soporteIds.length > 0) {
      for (const s of await db.select({ id: flitoSoportes.id, nombreArchivo: flitoSoportes.nombreArchivo, contentType: flitoSoportes.contentType })
        .from(flitoSoportes).where(inArray(flitoSoportes.id, soporteIds))) archivos.set(s.id, s);
    }
    for (const c of cs) {
      const lista: SoporteMovimientoDto[] = [];
      if (c.original && archivos.has(c.original)) lista.push({ tipo: 'original', soporteId: c.original, ...archivos.get(c.original)! });
      // El aplicado puede ser el mismo archivo que el original: no se repite.
      if (c.aplicado && c.aplicado !== c.original && archivos.has(c.aplicado)) lista.push({ tipo: 'aplicado', soporteId: c.aplicado, ...archivos.get(c.aplicado)! });
      soportesPorComprobante.set(c.id, lista);
    }
  }

  return new Map(movs.map((m) => [m.id, {
    placa: m.tramiteId ? placas.get(m.tramiteId) ?? null : null,
    soportesComprobante: m.comprobanteId ? soportesPorComprobante.get(m.comprobanteId) ?? [] : [],
  }]));
}

/** Enriquece una lista de movimientos del libro (compañía o tránsito) con placa y soportes. */
export async function conExtras<T extends { id: string; tramiteId: string | null; comprobanteId?: string | null }>(
  movs: T[],
): Promise<Array<T & ExtrasMovimiento>> {
  const extras = await extrasDeMovimientos(movs.map((m) => ({ id: m.id, tramiteId: m.tramiteId, comprobanteId: m.comprobanteId ?? null })));
  return movs.map((m) => ({ ...m, ...extras.get(m.id)! }));
}

/** El comprobante de un movimiento (para descargar su archivo con los permisos de comprobantes). */
export async function comprobanteDeMovimiento(movimientoId: string): Promise<string | null> {
  const [f] = await db.select({ comprobanteId: flitoBolsasUnicasMovimientos.comprobanteId }).from(flitoBolsasUnicasMovimientos)
    .where(and(eq(flitoBolsasUnicasMovimientos.id, movimientoId))).limit(1);
  return f?.comprobanteId ?? null;
}
