// Comprobantes universales — HU #12611 (AC9) y Bug #15217: volver a leer un comprobante PENDIENTE, sea cual sea su motivo.
//
// `leerDeNuevo` no escribe: descarga el soporte, relee con el mismo OCR de la carga y cruza. `guardarRelectura` reescribe
// la fila (nunca inserta). `releer` encadena las dos y, si nadie corrigió nada a mano, intenta auto-aplicar.
//
// Lo que una persona confirmó manda sobre la lectura nueva. Una lectura peor no pisa una buena: si Claude no respondió y
// el respaldo local no reconoce el formato, 503 y la fila no cambia. Ningún log lleva contenido leído (Habeas Data).

import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  CodigoErrorComprobante, CruceComprobante, EstadoComprobante, TipoSoporte,
  type CampoExtraido, type ComprobanteDetalleDto, type ExtraccionComprobante,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoComprobantes, flitoSoportes } from '../../db/schema.js';
import { loggerFor } from '../../shared/logger.js';
import { recortarPaginas } from '../../shared/pdf/separar-paginas.js';
import { getEntityDocumentStream } from '../../services/storage.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { autoAplicar, resumenFallo } from './flito-comprobantes.auto.js';
import { cruzarLectura, type ResultadoCruce } from './flito-comprobantes.cruce.js';
import { leerSubDocumento, type ExtraccionDestino, type LecturaSubDocumento, type SubDocumentoApi } from './flito-comprobantes.ocr.js';
import { columnasDeLectura, ComprobanteError, detalle, type ComprobanteCtx } from './flito-comprobantes.service.js';

const log = loggerFor('flito-comprobantes-relectura');

type Campos = Record<string, CampoExtraido | undefined>;

/** Lo que la fila tenía antes de releer: decide qué se conserva y si se puede auto-aplicar. */
interface FilaPrevia {
  id: string;
  tramiteId: string | null;
  cruce: string | null;
  autoEstado: 'habilitado' | 'bloqueado' | null;
  detallePendiente: string | null;
  conConfirmados: boolean;
  createdAt: Date;
}

export interface Relectura {
  fila: FilaPrevia;
  /** Ya con los campos que una persona confirmó. */
  lectura: LecturaSubDocumento;
  cruce: ResultadoCruce | null;
}

async function aBuffer(stream: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const trozos: Buffer[] = [];
  for await (const t of stream) trozos.push(Buffer.from(t));
  return Buffer.concat(trozos);
}

const confirmadosDe = (campos: Campos): Campos => Object.fromEntries(Object.entries(campos).filter(([, c]) => c?.confirmadoPor));
const ocrCaido = () => new ComprobanteError(503, CodigoErrorComprobante.OCR_NO_DISPONIBLE, 'El OCR sigue sin estar disponible; inténtalo más tarde');
const yaResuelto = () => new ComprobanteError(409, CodigoErrorComprobante.YA_RESUELTO, 'El comprobante ya no está pendiente');

/** Lee otra vez un pendiente y lo cruza, SIN escribir en la fila. */
export async function leerDeNuevo(id: string): Promise<Relectura> {
  const [c] = await db.select({
    id: flitoComprobantes.id, estado: flitoComprobantes.estado, soporteId: flitoComprobantes.soporteId, paginas: flitoComprobantes.paginas,
    tramiteId: flitoComprobantes.tramiteId, cruce: flitoComprobantes.cruce, autoEstado: flitoComprobantes.autoEstado,
    detallePendiente: flitoComprobantes.detallePendiente, createdAt: flitoComprobantes.createdAt,
    extraccion: flitoComprobantes.extraccion, extraccionDestino: flitoComprobantes.extraccionDestino,
  }).from(flitoComprobantes).where(eq(flitoComprobantes.id, id)).limit(1);
  if (!c) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El comprobante no existe');
  if (c.estado !== EstadoComprobante.PENDIENTE) throw yaResuelto();
  const [s] = await db.select({
    tipo: flitoSoportes.tipo, storageKey: flitoSoportes.storageKey, nombreArchivo: flitoSoportes.nombreArchivo, contentType: flitoSoportes.contentType,
  }).from(flitoSoportes).where(eq(flitoSoportes.id, c.soporteId)).limit(1);
  if (!s) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El archivo del comprobante no existe');

  const entero = await aBuffer(await getEntityDocumentStream(s.storageKey) as AsyncIterable<Uint8Array>);
  const paginas = c.paginas ?? null;
  const sub: SubDocumentoApi = {
    buffer: paginas ? await recortarPaginas(entero, paginas) : entero,
    contentType: s.contentType, paginas, nombre: s.nombreArchivo,
  };

  let nueva: LecturaSubDocumento;
  try {
    nueva = await leerSubDocumento(sub, undefined, { nombreEsFuente: s.tipo !== TipoSoporte.CONSOLIDADO_COMPROBANTES });
  } catch (e) {
    if (!(e instanceof OcrNoDisponibleError)) throw e;
    log.warn({ comprobanteId: id, paginas: paginas?.length ?? null }, 'Relectura: OCR sigue no disponible');
    throw ocrCaido();
  }

  const previa = (c.extraccion ?? {}) as Campos;
  const teniaLectura = Object.values(previa).some((campo) => campo?.valor);
  if (teniaLectura && nueva.claudeFallo && !nueva.evidencia?.local.formato) {
    log.warn({ comprobanteId: id }, 'Relectura degradada: se conserva la lectura anterior');
    throw ocrCaido();
  }

  const confirmados = confirmadosDe(previa);
  const confirmadosDestino = confirmadosDe((c.extraccionDestino ?? {}) as Campos);
  const hayDestino = Object.keys(confirmadosDestino).length > 0;
  const lectura: LecturaSubDocumento = {
    ...nueva,
    extraccion: { ...nueva.extraccion, ...confirmados } as ExtraccionComprobante,
    extraccionDestino: hayDestino ? { ...nueva.extraccionDestino, ...confirmadosDestino } as ExtraccionDestino : nueva.extraccionDestino,
  };
  return {
    fila: {
      id: c.id, tramiteId: c.tramiteId ?? null, cruce: c.cruce ?? null, autoEstado: c.autoEstado ?? null, detallePendiente: c.detallePendiente ?? null,
      conConfirmados: hayDestino || Object.keys(confirmados).length > 0, createdAt: c.createdAt,
    },
    lectura,
    cruce: await cruzarLectura(lectura.extraccion),
  };
}

/**
 * Reescribe la fila con la relectura; 409 si mientras se leía dejó de estar pendiente o
 * cambió su `auto_estado` (alguien lo aplicó y lo desaplicó: ya decidió una persona). No toca `auto_estado`: releer una
 * fila anterior al Bug #15217 no la mete en el reintento. La excepción es `habilitar`, para el script que mete el
 * acumulado: solo sobre una fila que siga sin marca.
 */
export async function guardarRelectura({ fila, lectura, cruce }: Relectura, { habilitar = false } = {}): Promise<void> {
  // Un trámite elegido a mano no se cambia, y lo que diga el cruce por llave ya no es motivo.
  const columnas = fila.cruce === CruceComprobante.MANUAL
    ? { ...columnasDeLectura(lectura), tramiteId: fila.tramiteId, cruce: fila.cruce }
    : columnasDeLectura(lectura, cruce);
  // El motivo con que una persona lo desaplicó explica por qué está bloqueado: no se borra.
  const detallePendiente = fila.autoEstado === 'bloqueado' ? fila.detallePendiente : null;
  const escritas = await db.update(flitoComprobantes)
    .set({ ...columnas, evidencia: lectura.evidencia, detallePendiente, updatedAt: new Date(), ...(habilitar ? { autoEstado: 'habilitado' as const } : {}) })
    .where(and(
      eq(flitoComprobantes.id, fila.id), eq(flitoComprobantes.estado, EstadoComprobante.PENDIENTE),
      sql`${flitoComprobantes.autoEstado} is not distinct from ${fila.autoEstado}`,
      habilitar ? isNull(flitoComprobantes.autoEstado) : undefined,
    ))
    .returning({ id: flitoComprobantes.id });
  if (escritas.length === 0) throw yaResuelto();
  log.info({ comprobanteId: fila.id, motivo: columnas.motivoPendiente, cruce: columnas.cruce }, 'Comprobante releído');
}

/** Con algo decidido a mano (un campo, el trámite o haberlo desaplicado), aplicar también le toca a una persona. */
export const admiteAutomatico = (f: FilaPrevia): boolean => !f.conConfirmados && f.cruce !== CruceComprobante.MANUAL && f.autoEstado !== 'bloqueado';

export async function releer(id: string, ctx: ComprobanteCtx, puedeAplicar = false): Promise<ComprobanteDetalleDto> {
  const relectura = await leerDeNuevo(id);
  await guardarRelectura(relectura);
  if (admiteAutomatico(relectura.fila)) {
    try {
      const auto = await autoAplicar(id, relectura.lectura, relectura.cruce, ctx);
      if (auto) return auto.detalle;
    } catch (e) {
      log.warn({ comprobanteId: id, ...resumenFallo(e) }, 'Auto-aplicación tras releer fallida: el comprobante queda pendiente');
    }
  }
  return detalle(id, undefined, puedeAplicar);
}
