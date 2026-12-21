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
import { asegurarRaiz, cadenaDeCarpeta, filaDeCarpeta, rutaDeCadena } from './flito-drives-secretarias.carpetas.js';
import { contextoDeRequest } from './flito-drives-secretarias.contexto.js';
import { esErrorDeAcceso, procesarArchivoDeConexion, type CarpetaProceso } from './flito-drives-secretarias.procesar.js';
import { cargarFilaActiva } from './flito-drives-secretarias.service.js';

/**
 * `POST /conexiones/:id/procesar` → `DriveProcesarResultadoDto`. Manual; reproceso permitido aunque ya esté `completado` (el
 * negocio se protege por hash). Un fallo DEL ARCHIVO (OCR caído, PDF ilegible) queda en el ledger y se devuelve como `estado:
 * 'error'`; los de acceso/identidad, un no-PDF, el tope de tamaño y el archivo ya en proceso se propagan (502/503/400/413/409).
 * `audit()` sin nombres de archivo.
 *
 * D14: `carpetaId` (uuid del registro, de ESTA conexión; si no, 404 `CARPETA_NO_ENCONTRADA`) dice desde qué carpeta se procesa;
 * omitido = raíz. La guarda del adaptador exige que el archivo cuelgue de esa carpeta y trae nombre/autor/fecha (sin listar).
 */
export async function procesarArchivoManual(id: string, body: ProcesarArchivoDriveBody, req: Request): Promise<DriveProcesarResultadoDto> {
  const fila = await cargarFilaActiva(id);
  const raiz = await asegurarRaiz(fila);
  const desde = body.carpetaId ? await filaDeCarpeta(id, body.carpetaId) : raiz;
  const carpeta: CarpetaProceso = {
    proveedorId: desde.proveedorCarpetaId, id: desde.id,
    ruta: desde.profundidad === 0 ? null : rutaDeCadena(await cadenaDeCarpeta(id, desde.id)),
  };
  const adaptador = await crearAdaptador(fila, { rutaRaiz: raiz.rutaProveedor });
  const ctx = await contextoDeRequest(req);
  try {
    const { derechos: _derechos, ...r } = await procesarArchivoDeConexion(fila, adaptador, body.fileId, { ctx, concepto: body.concepto, carpeta });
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
