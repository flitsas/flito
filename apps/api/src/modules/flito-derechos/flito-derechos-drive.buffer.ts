// FLITO Derechos de tránsito — procesar UN consolidado de derechos ya descargado, venga del Drive que venga.
//
// Épica #15149 (ADR-0067): antes `procesarArchivoDrive` bajaba el PDF de Google y atribuía todo a Medellín (`ORGANISMO_DRIVE`).
// Con el catálogo de Drives de secretarías el archivo llega YA descargado por el adaptador de su proveedor (Google u OneDrive) y
// el organismo y la conexión son los de la fila. Aquí queda lo que era común y delicado (HU #11010): leer el consolidado, separarlo
// por placa y reusar `registrarDesdeExtraccion`, de modo que el cruce por placa, la desambiguación, la bandeja de pendientes y la
// cola de revisión se comportan EXACTAMENTE igual que en la carga manual; solo cambia el origen (`drive`).
//
// Este archivo NO conoce el catálogo (lo importa el pipeline del catálogo: sin ciclos). La fachada de derechos Medellín (SITTI,
// Épica #15156) NO pasa por aquí: conserva su propio flujo (`flito-derechos-drive.service.ts`).

import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { ESTADO_PROCESAMIENTO, procesamientoCuentas } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import {
  analizarPdfDeBuffer, extraccionDeCuenta, separarPorPlaca, type CuentaCobro,
} from '../drive/procesador.service.js';
import { registrarDesdeExtraccion, type DerechoCtx, type ResultadoDerechos } from './flito-derechos.service.js';

const log = loggerFor('flito-derechos-drive');

export interface ResultadoProcesoDrive extends ResultadoDerechos {
  archivo: string;
  totalPaginas: number;
  cuentasDetectadas: number;
  placasUnicas: number;
}

export interface EntradaProcesoDrive {
  buffer: Buffer;
  nombre: string;
  /** Id del archivo en el proveedor (Google fileId / Graph itemId). */
  fileId: string;
  /** DIVIPOLA de la secretaría dueña de la carpeta (de la fila del catálogo). */
  organismoCodigo: string;
  /** Conexión del catálogo de la que vino; `null` en procesos heredados. */
  conexionId: string | null;
  modificadoPor: string | null;
  modificadoEn: string | null;
}

/**
 * Procesa un consolidado: lo lee, lo separa por placa y asocia cada recibo a su trámite.
 *
 * Escribe la traza heredada `procesamiento_cuentas` (con `drive_conexion_id`) y devuelve su id junto al resultado, para que el
 * ledger del catálogo la enlace. Si algo falla, la traza queda en `error` y el error ORIGINAL se propaga.
 */
export async function procesarBufferDeDrive(
  entrada: EntradaProcesoDrive, ctx: DerechoCtx,
): Promise<{ resultado: ResultadoProcesoDrive; procesamientoId: number }> {
  const { fileId, organismoCodigo } = entrada;
  const [registro] = await db.insert(procesamientoCuentas).values({
    usuarioId: ctx.userId, driveFileId: fileId, estado: ESTADO_PROCESAMIENTO.PROCESANDO,
    organismoCodigo, driveConexionId: entrada.conexionId,
    modificadoPor: entrada.modificadoPor,
    driveModifiedTime: entrada.modificadoEn ? new Date(entrada.modificadoEn) : null,
  }).returning({ id: procesamientoCuentas.id });

  try {
    const { name, srcDoc, totalPaginas, cuentas, paginasPorPlaca } = await analizarPdfDeBuffer(entrada.buffer, entrada.nombre, fileId);
    const pdfsPorPlaca = await separarPorPlaca(srcDoc, paginasPorPlaca);

    // Una cuenta por placa: si el consolidado trae varias páginas de la misma, la primera manda —
    // son el desglose de un mismo pago, no pagos distintos.
    const cuentaPorPlaca = new Map<string, CuentaCobro>();
    for (const c of cuentas) if (!cuentaPorPlaca.has(c.placa)) cuentaPorPlaca.set(c.placa, c);

    const total: ResultadoProcesoDrive = {
      archivo: name, totalPaginas, cuentasDetectadas: cuentas.length, placasUnicas: pdfsPorPlaca.size,
      registrados: [], enRevision: [], duplicados: [], pendientes: [], omitidas: [], fallidos: [],
    };

    for (const [placa, buffer] of pdfsPorPlaca) {
      const cuenta = cuentaPorPlaca.get(placa);
      if (!cuenta) continue;
      try {
        const r = await registrarDesdeExtraccion(
          { originalname: `${placa}.pdf`, mimetype: 'application/pdf', buffer, size: buffer.length },
          extraccionDeCuenta(cuenta),
          // El organismo SÍ se declara: de él salen el umbral de OCR y la pista de prompt, y sin él
          // el derecho quedaría sin secretaría.
          {
            origen: 'drive', organismoCodigo,
            // El consolidado del día, el barrido que lo leyó y las páginas de esta placa. Sin esto
            // el derecho solo diría «drive», y volver al papel exigiría abrir los cien ficheros de
            // la carpeta a mano.
            archivoOrigen: name,
            procesamientoId: registro.id,
            // `paginasPorPlaca` trae índices base 0, que es lo que pdf-lib necesita para extraer.
            // Aquí se guardan como números de página tal y como los cuenta una persona: la columna
            // es una traza que alguien puede leer en SQL, y un «página 0» ahí es una trampa.
            paginas: paginasPorPlaca.get(placa)?.map((i) => i + 1) ?? null,
          },
          ctx,
        );
        total.registrados.push(...r.registrados);
        total.enRevision.push(...r.enRevision);
        total.duplicados.push(...r.duplicados);
        total.pendientes.push(...r.pendientes);
        total.omitidas.push(...r.omitidas);
        total.fallidos.push(...r.fallidos);
      } catch (e) {
        // Una placa que falla no tumba el consolidado: el resto del día sí se registra.
        total.fallidos.push({
          archivo: `${placa}.pdf`, placa, idFlit: null, registroId: null, valor: null,
          detalle: e instanceof Error ? e.message : 'Error procesando la cuenta.',
        });
      }
    }

    await db.update(procesamientoCuentas).set({
      estado: ESTADO_PROCESAMIENTO.COMPLETADO, nombreArchivo: name, totalPaginas,
      cuentasDetectadas: cuentas.length, placasUnicas: pdfsPorPlaca.size,
      valorTotal: String(cuentas.reduce((s, c) => s + c.valorTotal, 0)),
      organismoCodigo,
    }).where(eq(procesamientoCuentas.id, registro.id));

    log.info({
      fileId, placas: pdfsPorPlaca.size,
      registrados: total.registrados.length, pendientes: total.pendientes.length,
    }, 'Consolidado del Drive procesado');

    return { resultado: total, procesamientoId: registro.id };
  } catch (e) {
    // `.catch()` solo cubriría un rechazo; si el `update` lanza en síncrono el error original se
    // perdería y quien llamó se quedaría esperando.
    try {
      await db.update(procesamientoCuentas)
        .set({ estado: ESTADO_PROCESAMIENTO.ERROR, error: e instanceof Error ? e.message : 'Error desconocido' })
        .where(eq(procesamientoCuentas.id, registro.id));
    } catch { /* el registro de auditoría no puede tapar el error real */ }
    throw e;
  }
}
