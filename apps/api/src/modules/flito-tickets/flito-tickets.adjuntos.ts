// Los archivos de un ticket (Épica #15202, §6.3 y §9.4), por todos los canales: consola, «Pedir soporte», API de sistemas y enlace del asignado.
//
// RN-TCK-27 · PNG, JPG o PDF comprobados por sus bytes, y el tipo declarado tiene que ser el real. Hasta 10 MB y cinco por ticket, y
//   solo en un ticket sin resolver. El tope se cuenta con el ticket bloqueado: dos cargas a la vez no pasan de cinco.
// RN-TCK-28 · Repetir un archivo devuelve el que ya estaba, también con el ticket lleno.
// RN-TCK-29 · Se sube antes de abrir la transacción, para no tener el ticket bloqueado mientras sube. Si no queda enlazado, el
//   objeto pasa a `flito_storage_borrados_pendientes`.
// RN-TCK-30 · Nacen con visibilidad `interna`, menos los que envía un asignado con su enlace: `asignado`, y solo los ve él. Quién lo envió
//   lo dice `origen`: de ahí sale qué ve el asignado (§9.2).
// RN-TCK-31 · Hasta dos subidas a la vez por quien envía. El cupo se toma antes de leer el archivo y, lleno, no hace esperar: 429.
//   Es por proceso de la api.
//
// Sin OCR, sin vista previa y sin enlaces firmados. No hay antivirus: la pantalla avisa «Archivo externo, sin analizar».
import { createHash, randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { and, count, eq, isNull, type SQL } from 'drizzle-orm';
import {
  TICKET_ADJUNTO_MAX_BYTES, TICKET_ADJUNTO_MIME, TICKET_ADJUNTO_PARTE, TICKET_ADJUNTOS_MAX,
  type TicketAdjuntoCreadoDto, type TicketAdjuntoMime, type TicketCanal,
} from '@operaciones/shared-types';
import { db } from '../../db/client.js';
import { flitoStorageBorradosPendientes, flitoTicketAdjuntos, flitoTickets } from '../../db/schema.js';
import { getEntityDocumentStream, removeEntityDocument, uploadEntityDocument } from '../../services/storage.js';
import { esObjetoInexistente, huellaClave, nombreDeError } from '../../services/storage-errores.js';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { loggerFor } from '../../shared/logger.js';
import { cerrarPendienteTrasBorrado } from '../flito-soat/flito-soat-borrados-pendientes.service.js';
import { detectMime } from '../pesv/magic-number.js';
import { registrarEventos, type ActorTicket, type Tx } from './flito-tickets.bitacora.js';
import {
  EnlaceError, TicketArchivoError, TicketConflictoError, TicketError, TicketNoEncontradoError, TicketSubidasError,
} from './flito-tickets.errors.js';

const log = loggerFor('flito-tickets-adjuntos');
const a = flitoTicketAdjuntos;
const PREFIJO = 'flito-tickets';
/** `origen` en `flito_storage_borrados_pendientes`. */
const ORIGEN_PENDIENTE = 'flito-tickets';
const SUBIDAS_A_LA_VEZ = 2;

// ── Recibir ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const enCurso = new Map<string, number>();

/** El cupo de `quien`, o NULL si está lleno. Soltarlo dos veces cuenta una. */
export function tomarCupo(quien: string): (() => void) | null {
  const n = enCurso.get(quien) ?? 0;
  if (n >= SUBIDAS_A_LA_VEZ) return null;
  enCurso.set(quien, n + 1);
  let suelto = false;
  return () => {
    if (suelto) return;
    suelto = true;
    const quedan = enCurso.get(quien)! - 1;
    if (quedan) enCurso.set(quien, quedan);
    else enCurso.delete(quien);
  };
}

const subida: RequestHandler = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { files: 1, fields: 0, parts: 1, fileSize: TICKET_ADJUNTO_MAX_BYTES },
  // Lo obvio se descarta sin leerlo; el tipo real lo decide `comprobarArchivo` por los bytes.
  fileFilter: (_req, f, cb) => ((TICKET_ADJUNTO_MIME as readonly string[]).includes(f.mimetype) ? cb(null, true) : cb(tipoNoAdmitido())),
}).single(TICKET_ADJUNTO_PARTE);

const tipoNoAdmitido = () => new TicketArchivoError(415, 'archivo_no_valido', 'Ese archivo no se puede subir. Use PDF, JPG o PNG.');

function comoErrorDeArchivo(e: unknown): Error {
  if (e instanceof TicketError) return e;
  if (e instanceof multer.MulterError && e.code === 'LIMIT_FILE_SIZE') {
    return new TicketArchivoError(413, 'archivo_muy_grande', 'El archivo pesa más de 10 MB.');
  }
  // Multer o su lector: partes de más, un cuerpo cortado o que no es multipart. El mensaje original puede llevar el nombre.
  return new TicketArchivoError(400, 'archivo_no_valido', `Envíe un solo archivo, en la parte «${TICKET_ADJUNTO_PARTE}».`);
}

const leerArchivo = (req: Request, res: Response) => new Promise<Express.Multer.File>((resolve, reject) => {
  // Si la conexión se corta mientras sube, multer puede no avisar nunca.
  const cortada = () => { reject(comoErrorDeArchivo(undefined)); };
  res.once('close', cortada);
  subida(req, res, (e?: unknown) => {
    res.off('close', cortada);
    if (!e && req.file) resolve(req.file); else reject(comoErrorDeArchivo(e));
  });
});

/** Lee el archivo y lo entrega a `guardar`, todo con el cupo de `quien` tomado (RN-TCK-31). */
export async function conArchivo<T>(req: Request, res: Response, quien: string, guardar: (f: Express.Multer.File) => Promise<T>): Promise<T> {
  // Se cortó antes de llegar aquí: 'close' ya pasó y nada devolvería el cupo.
  if (req.destroyed || res.destroyed) throw comoErrorDeArchivo(undefined);
  const soltar = tomarCupo(quien);
  if (!soltar) throw new TicketSubidasError();
  try {
    return await guardar(await leerArchivo(req, res));
  } finally {
    soltar();
  }
}

// ── Guardar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface TicketParaAdjuntar { id: string; numero: number }

const RESUELTO = 'El ticket ya está resuelto: no admite archivos.';

/** El ticket que cumple `cual`, antes de leer el archivo. Uno ajeno y uno inexistente dan el mismo 404: `cual` lleva de quién es. */
export async function ticketParaAdjuntar(cual: SQL): Promise<TicketParaAdjuntar> {
  const [t] = await db.select({ id: flitoTickets.id, numero: flitoTickets.numero, estado: flitoTickets.estado }).from(flitoTickets).where(cual);
  if (!t) throw new TicketNoEncontradoError();
  if (t.estado === 'resuelto') throw new TicketConflictoError('ticket_resuelto', RESUELTO);
  return { id: t.id, numero: t.numero };
}

/** El de la consola: cualquiera. Quien la usa ya tiene la función. */
export const ticketDeConsola = (id: string): Promise<TicketParaAdjuntar> => ticketParaAdjuntar(eq(flitoTickets.id, id));

async function comprobarArchivo(f: Express.Multer.File): Promise<TicketAdjuntoMime> {
  const real = f.buffer.length ? await detectMime(f.buffer) : undefined;
  if (real !== f.mimetype || !(TICKET_ADJUNTO_MIME as readonly string[]).includes(real)) throw tipoNoAdmitido();
  return real as TicketAdjuntoMime;
}

/** Una sola línea, sin rutas, comillas, controles ni marcas de dirección (esconden la extensión). */
export function nombreSeguro(original: string): string {
  return original.normalize('NFC')
    // eslint-disable-next-line no-control-regex -- se quitan precisamente los caracteres de control
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff"\\/:*?<>|;]+/g, '_')
    .replace(/^[.\s]+/, '').trim().slice(-200) || 'archivo';
}

/** Lo que hay en el ticket: el mismo archivo, o el error si no cabe otro. Con `tx`, el ticket ya está bloqueado. */
async function buscarOContar(en: Tx | typeof db, ticketId: string, sha256: string): Promise<string | null> {
  const [igual] = await en.select({ id: a.id }).from(a).where(and(eq(a.ticketId, ticketId), eq(a.sha256, sha256), isNull(a.retiradoEn)));
  if (igual) return igual.id;
  const [{ n }] = await en.select({ n: count() }).from(a).where(and(eq(a.ticketId, ticketId), isNull(a.retiradoEn))) as [{ n: number }];
  if (n >= TICKET_ADJUNTOS_MAX) throw new TicketConflictoError('adjuntos_completos', `El ticket ya tiene ${TICKET_ADJUNTOS_MAX} archivos.`);
  return null;
}

export interface OrigenAdjunto {
  origen: TicketCanal | 'asignado';
  actor: ActorTicket;
  /** Lo que lleva de más la fila de un archivo enviado con enlace. */
  fila?: { visibilidad: 'asignado'; asignableId: string; eventoId: string };
  /** Lo que debe seguir siendo cierto, con el ticket ya bloqueado. */
  comprobar?: (tx: Tx, sha256: string) => Promise<void>;
}

export async function guardarAdjunto(
  ticket: TicketParaAdjuntar, archivo: Express.Multer.File, { origen, actor, fila, comprobar }: OrigenAdjunto,
): Promise<TicketAdjuntoCreadoDto> {
  const mime = await comprobarArchivo(archivo);
  const sha256 = createHash('sha256').update(archivo.buffer).digest('hex');
  const yaEstaba = await buscarOContar(db, ticket.id, sha256); // Evita subir lo que no va a quedar.
  if (yaEstaba) return { id: yaEstaba, repetido: true };

  const nombre = nombreSeguro(archivo.originalname);
  const storageKey = await subir(ticket, nombre, archivo.buffer, mime);
  let enlazado: TicketAdjuntoCreadoDto;
  try {
    enlazado = await db.transaction(async (tx) => {
      const [t] = await tx.select({ estado: flitoTickets.estado }).from(flitoTickets).where(eq(flitoTickets.id, ticket.id)).for('no key update');
      await comprobar?.(tx, sha256);
      if (t!.estado === 'resuelto') throw new TicketConflictoError('ticket_resuelto', RESUELTO);
      const otro = await buscarOContar(tx, ticket.id, sha256);
      if (otro) return { id: otro, repetido: true };
      const id = randomUUID();
      await registrarEventos(tx, ticket.id, actor, [{ tipo: 'adjunto', nuevo: id }]);
      await tx.insert(a).values({ id, ticketId: ticket.id, origen, nombre, storageKey, mime, bytes: archivo.buffer.length, sha256, ...fila });
      return { id, repetido: false };
    });
  } catch (e) {
    // Un error de dominio deshizo la transacción. Con otro no se sabe si alcanzó a confirmar: lo decide el cron, que no borra un
    // objeto que una fila todavía nombra.
    await descartarSubido(storageKey, e instanceof TicketError || e instanceof EnlaceError);
    throw e;
  }
  if (enlazado.repetido) await descartarSubido(storageKey, true);
  return enlazado;
}

async function subir(ticket: TicketParaAdjuntar, nombre: string, buffer: Buffer, mime: string): Promise<string> {
  const clave = await uploadEntityDocument(PREFIJO, ticket.id, nombre, buffer, mime).catch((e: unknown) => {
    log.error({ ticket: ticket.numero, err: nombreDeError(e) }, 'no se pudo guardar el adjunto en el almacenamiento');
    return null;
  });
  if (clave === null) throw new Error('almacenamiento no disponible'); // Sin el error original: trae su propio estado HTTP.
  return clave;
}

/** Nunca lanza: quien llama ya tiene la respuesta que va a dar. */
async function descartarSubido(storageKey: string, borrarYa: boolean): Promise<void> {
  const claveHash = huellaClave(storageKey);
  let pendienteId: string | null = null;
  try {
    const p = flitoStorageBorradosPendientes;
    const [fila] = await db.insert(p).values({ storageKey, claveHash, origen: ORIGEN_PENDIENTE }).returning({ id: p.id });
    pendienteId = fila!.id;
  } catch (e) {
    log.error({ claveHash, err: nombreDeError(e) }, 'no se pudo encolar el borrado de un adjunto que no quedó enlazado');
  }
  if (!borrarYa) return;
  try {
    await removeEntityDocument(storageKey);
    await cerrarPendienteTrasBorrado(pendienteId, { borrado: true, motivo: 'borrado', intentos: 1, error: null });
  } catch (e) {
    log.warn({ claveHash, err: nombreDeError(e) }, 'no se pudo borrar un adjunto que no quedó enlazado');
    await cerrarPendienteTrasBorrado(pendienteId, { borrado: false, motivo: null, intentos: 1, error: nombreDeError(e) });
  }
}

// ── Descargar ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface AdjuntoAbierto { numero: number; nombre: string; mime: string; bytes: number; stream: Readable }

/** Por el ticket y el adjunto: uno de otro ticket, retirado o que ya no está en el almacenamiento es el mismo 404. `visible`: qué puede
 *  ver quien lo pide, si no es el equipo. */
export async function abrirAdjunto(ticketId: string, adjuntoId: string, visible?: SQL): Promise<AdjuntoAbierto> {
  const [f] = await db.select({ numero: flitoTickets.numero, nombre: a.nombre, mime: a.mime, bytes: a.bytes, storageKey: a.storageKey })
    .from(a).innerJoin(flitoTickets, eq(flitoTickets.id, a.ticketId))
    .where(and(eq(a.id, adjuntoId), eq(a.ticketId, ticketId), isNull(a.retiradoEn), visible));
  if (!f) throw new TicketNoEncontradoError('El archivo no existe.');
  try {
    return { numero: f.numero, nombre: f.nombre!, mime: f.mime, bytes: f.bytes, stream: await getEntityDocumentStream(f.storageKey!) };
  } catch (e) {
    log.error({ ticket: f.numero, adjuntoId, err: nombreDeError(e) }, 'no se pudo abrir un adjunto del almacenamiento');
    throw esObjetoInexistente(e) ? new TicketNoEncontradoError('El archivo no existe.') : new Error('almacenamiento no disponible');
  }
}
