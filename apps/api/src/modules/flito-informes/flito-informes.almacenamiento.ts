// Épica #14911 (ADR-0061, PR b) — PDF del informe en S3/MinIO con `services/storage.ts` (diseño §3.8, ajuste a §3.6).
// Clave opaca por informe: `<INFORMES_S3_PREFIX>/<informeId>/<timestamp>_<uuid>.pdf`; la versión, la clave y el
// `sha256` viven en la fila. `storage.ts` (compartido) no se toca. Las versiones anteriores del PDF se conservan.
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import { deleteEntityDocument, getEntityDocumentStream, uploadEntityDocument } from '../../services/storage.js';

export interface PdfSubido { key: string; sha256: string }

export async function subirPdf(informeId: string, pdf: Buffer): Promise<PdfSubido> {
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  const key = await uploadEntityDocument(env.INFORMES_S3_PREFIX, informeId, `informe-${informeId}.pdf`, pdf, 'application/pdf');
  return { key, sha256 };
}

export async function leerPdf(key: string): Promise<Readable> {
  return getEntityDocumentStream(key);
}

/** Mejor esfuerzo (nunca lanza): limpia el objeto si la fila no llegó a guardarse. */
export async function borrarPdfHuerfano(key: string): Promise<boolean> {
  return deleteEntityDocument(key);
}
