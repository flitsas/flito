/**
 * Épica #15149 (ADR-0067, bloque 2) — procesar a mano un archivo de una conexión (`POST /conexiones/:id/procesar`). Va aparte del
 * servicio del catálogo porque arrastra el pipeline completo (OCR, derechos, impuestos); el CRUD no necesita cargar todo eso.
 */
import type { Request } from 'express';
import type { DriveClasificacion, DriveProcesarResultadoDto, ProcesarArchivoDriveBody } from '@operaciones/shared-types';
import { and, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flitoDriveArchivosProcesados } from '../../db/schema.js';
import { audit } from '../../shared/middleware/audit.js';
import { crearAdaptador } from './flito-drives-secretarias.adapters.js';
import { contextoDeRequest } from './flito-drives-secretarias.contexto.js';
import { buscarMeta, esErrorDeAcceso, procesarArchivoDeConexion } from './flito-drives-secretarias.procesar.js';
import { cargarFilaActiva } from './flito-drives-secretarias.service.js';

/**
 * `POST /conexiones/:id/procesar` → `DriveProcesarResultadoDto`. Manual; reproceso permitido aunque ya esté `completado` (el
 * negocio se protege por hash). Un fallo DEL ARCHIVO (OCR caído, PDF ilegible) queda en el ledger y se devuelve como `estado:
 * 'error'`; los de acceso/identidad, un no-PDF, el tope de tamaño y el archivo ya en proceso se propagan (502/503/400/413/409).
 * `audit()` sin nombres de archivo.
 */
export async function procesarArchivoManual(id: string, body: ProcesarArchivoDriveBody, req: Request): Promise<DriveProcesarResultadoDto> {
  const fila = await cargarFilaActiva(id);
  const adaptador = await crearAdaptador(fila);
  const ctx = await contextoDeRequest(req);
  try {
    const { derechos: _derechos, ...r } = await procesarArchivoDeConexion(fila, adaptador, body.fileId, { ctx, concepto: body.concepto, meta: await buscarMeta(adaptador, body.fileId) });
    await audit(req, {
      action: 'update', resource: 'flito_drive_archivos_procesados', resourceId: r.archivoId,
      detail: `Procesamiento manual de archivo de Drive (${r.clasificacion}, ${r.numTramites} trámite(s))`,
    });
    return r;
  } catch (e) {
    if (e instanceof Error && (e.name.startsWith('Drive') || esErrorDeAcceso(e))) throw e;
    const [asiento] = await db.select({ id: flitoDriveArchivosProcesados.id, clasificacion: flitoDriveArchivosProcesados.clasificacion })
      .from(flitoDriveArchivosProcesados)
      .where(and(eq(flitoDriveArchivosProcesados.conexionId, id), eq(flitoDriveArchivosProcesados.proveedorFileId, body.fileId))).limit(1);
    if (!asiento) throw e;
    return { archivoId: asiento.id, estado: 'error', clasificacion: (asiento.clasificacion as DriveClasificacion | null), numTramites: 0 };
  }
}
