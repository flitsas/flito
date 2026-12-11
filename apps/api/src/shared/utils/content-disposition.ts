/**
 * Cabecera `Content-Disposition` segura para nombres de archivo arbitrarios (RFC 6266 / RFC 5987).
 *
 * Desde que multer decodifica `originalname` en UTF-8 (`multerUtf8`), un nombre con caracteres
 * > U+00FF («–», «’», «€», emojis, tildes combinantes de Safari) hacía que `res.setHeader` lanzara
 * `ERR_INVALID_CHAR` (500 en la descarga). Se emite:
 * - `filename="…"`: respaldo ASCII imprimible, sin comillas, barras ni caracteres de control.
 * - `filename*=UTF-8''…`: el nombre original codificado, que es el que usan los navegadores.
 */
export function contentDispositionArchivo(
  nombre: string | null | undefined,
  tipo: 'attachment' | 'inline' = 'attachment',
): string {
  const original = (nombre ?? '').trim() || 'documento';
  const respaldo = original
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .trim() || 'documento';
  const codificado = encodeURIComponent(original).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${tipo}; filename="${respaldo}"; filename*=UTF-8''${codificado}`;
}
