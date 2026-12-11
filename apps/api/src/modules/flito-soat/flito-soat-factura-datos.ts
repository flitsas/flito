// FLITO SOAT — datos para leer y archivar la factura de un SOAT puntual. Salieron de `flito-soat.service.ts` (techo
// congelado de líneas en `eslint.config.mjs`) en la Épica #14783 (ADR-0052): los comparten la carga de siempre
// (individual y masiva, en el servicio) y el reemplazo de la factura (`flito-soat.soporte-cambio.ts`).
//
//   · `facturaDuplicada` mira solo soportes VIGENTES (`soporteVigente()`): una factura retirada por Reemplazar/Eliminar
//     o por la reversa ya no ocupa su hash (diseño §«Sub-decisión: cómo se expresa vigente»).

//   · Este archivo NO importa `flito-soat.service.ts` en tiempo de ejecución (solo tipos): sin ciclos.
import { and, eq } from 'drizzle-orm';
import type { EstadoSoat } from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { clients, flitoProveedoresSoat, flitoSoat, flitoSoportes, vehicles } from '../../db/schema.js';
import { uploadEntityDocument } from '../../services/storage.js';
import { soporteVigente } from '../../shared/soportes/soporte-vigente.js';
import type { DocumentoAAnalizar } from '../flito-ocr/flito-ocr.service.js';
import { carpetaDe } from '../flito-parametrizacion/flito-parametrizacion.service.js';
import { TIPO_FACTURA_SOAT } from './flito-soat-censo.js';
import type { ArchivoSubido } from './flito-soat.service.js';

/** Datos de un SOAT necesarios para leer y archivar su factura: llave, compañía (carpeta S3) y umbral. */
export interface DatosCarga {
  soatId: string; vin: string; placa: string | null; estado: EstadoSoat;
  // `document` NO se trae (HU #11770): la carpeta se nombra con el id de la compañía, no con su NIT.
  companiaId: number; carpeta: string | null; umbralOcr: string | null;
}

export async function datosCargaPorId(id: string): Promise<DatosCarga | null> {
  const [r] = await db.select({
    soatId: flitoSoat.id, vin: flitoSoat.vin, estado: flitoSoat.estado, placa: vehicles.plate,
    companiaId: clients.id, carpeta: clients.flitoCarpetaStorage,
    umbralOcr: flitoProveedoresSoat.umbralOcr,
  }).from(flitoSoat)
    .innerJoin(vehicles, eq(flitoSoat.vehiculoId, vehicles.id))
    .innerJoin(clients, eq(flitoSoat.companiaId, clients.id))
    .leftJoin(flitoProveedoresSoat, eq(flitoSoat.proveedorSoatId, flitoProveedoresSoat.id))
    .where(eq(flitoSoat.id, id)).limit(1);
  return r ? { ...r, estado: r.estado as EstadoSoat } : null;
}

/** Duplicado por hash (CA-08): un mismo archivo no se concilia dos veces (entre las facturas VIGENTES). */
export async function facturaDuplicada(hash: string): Promise<boolean> {
  const [dup] = await db.select({ id: flitoSoportes.id }).from(flitoSoportes)
    .where(and(eq(flitoSoportes.hash, hash), eq(flitoSoportes.tipo, TIPO_FACTURA_SOAT), soporteVigente())).limit(1);
  return !!dup;
}

/** Sube la factura a S3 y devuelve su storage_key. Va ANTES de tocar la BD (CA-11). */
export async function archivarFactura(datos: DatosCarga, archivo: ArchivoSubido): Promise<string> {
  const carpeta = carpetaDe({ id: datos.companiaId, flitoCarpetaStorage: datos.carpeta }, 'soat/facturas');
  return uploadEntityDocument(carpeta, datos.soatId, archivo.originalname, archivo.buffer, archivo.mimetype);
}

export const docDe = (archivo: ArchivoSubido, umbral: number): DocumentoAAnalizar => ({
  nombreArchivo: archivo.originalname, contentType: archivo.mimetype, contenido: archivo.buffer, umbral,
});
