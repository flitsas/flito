// Bug #14908 — nombres de archivo con tildes corruptos («LiquidaciÃ³n», «VehÃ­culos»).
//
// multer 2.x (busboy) decodifica el parámetro `filename` del multipart como latin1 cuando la cabecera no declara charset
// (`defParamCharset = 'latin1'` por defecto). Los navegadores mandan el nombre en UTF-8 sin declararlo, así que
// `file.originalname` llegaba con mojibake y se persistía así (`flito_soportes.nombre_archivo`, historial, SOAT…).
// Toda instancia de multer del API se crea por aquí para fijar `defParamCharset: 'utf8'`; el resto de opciones
// (storage, limits, fileFilter) pasa intacto. Los datos ya guardados los corrige la migración 0338.
import multer from 'multer';

export function multerUtf8(opciones: multer.Options = {}): multer.Multer {
  return multer({ ...opciones, defParamCharset: 'utf8' });
}
