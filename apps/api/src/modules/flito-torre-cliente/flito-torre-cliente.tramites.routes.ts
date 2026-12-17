// FLITO torre de control por cliente — rutas PÚBLICAS de «Mis trámites» (Épica #14682, ADR-0058 addendum D9–D14).
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §13.1.
//
// ENDPOINT PÚBLICO EXPLÍCITO (AGENTS §4): subrouter de `flito-torre-cliente.public.routes.ts`, montado en
// `/api/public/torre-cliente/tramites` SIN `authMiddleware`, DESPUÉS del middleware de cabeceras (que hereda). La
// autenticación es el token del enlace, SOLO en el body; orden fijo: `tokenDe` → Zod → rango → `resolverActivo` →
// servicio → PII → respuesta.
//
//   RN-TC-T7  404 `{ error: 'Enlace no válido' }` IDÉNTICO para token mal formado, desconocido o regenerado, torre
//             inactiva y cliente inactivo (aquí no existe la variante `inactiva` de `/consultar`). En `/soporte`, también
//             para un trámite fuera de la concesión o un soporte que no está en su lista pública (sin oráculo).
//   RN-TC-T8  Zod `.strict()`: el visitante no manda `companiaIds` ni filtros fuera del contrato.
//   RN-TC-T9  `POST /` (`torreClienteDetalleLimiter`): `logPiiAccessOrThrow` ANTES de `res.json`; si falla, 503 sin filas.
//   RN-TC-T10 `POST /soporte` (`torreClienteSoporteLimiter`): abrir el archivo → `logPiiAccessOrThrow` (si falla, se
//             destruye el stream y 503) → cabeceras (`Content-Type` por los BYTES, `nosniff`, `Content-Disposition`
//             saneado) → `pipe`. Storage antes del primer byte → 503; después → `res.destroy()`.
//   RN-TC-T11 `POST /soportes/zip` (`torreClienteExportLimiter`, 15/15 min): `entradasZipCliente` (misma fuente que la lista,
//             un archivo por soporte en una carpeta por trámite, cada documento verificado) → PII fail-closed →
//             `emitirZipSoportes` con cabeceras `X-Soportes-*` ciertas (RN-TC-T12); `ZipError` → `{ error, codigo }`.
//   RN-TC-T13 `POST /seleccion` (`torreClienteDetalleLimiter`): «seleccionar todos los del periodo»: filas completas de los
//             primeros 300 trámites con soportes + `{ total, truncado }`; PII `logPiiAccessOrThrow` antes de `res.json`.
//   Logs      NUNCA el body, el token, la placa, el `soporteId` ni el `storageKey`: solo el `enlaceId` y el nombre del error.
import { Router, type Request, type Response } from 'express';
import type { Readable } from 'node:stream';
import { z } from 'zod';
import { TIPOS_ZIP_TORRE_CLIENTE } from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import {
  torreClienteDetalleLimiter, torreClienteExportLimiter, torreClienteSoporteLimiter,
} from '../../shared/middleware/rateLimiter.js';
import { logPiiAccessOrThrow } from '../../shared/pii-audit.js';
import {
  ZipError, asomarse, clasificarBytes, comprobarTopeRegistrosZip, emitirZipSoportes,
} from '../../shared/soportes/soportes-zip.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
import {
  PLACA_PREFIJO, TAMANO_PAGINA, camposRango, datosNoValidos, noValido, resolverActivo, responderError, sanearNombreArchivo,
  tokenDe,
} from './flito-torre-cliente.public.comun.js';
import { resolverRangoCliente } from './flito-torre-cliente.tablero.service.js';
import {
  abrirSoporteCliente, listarTramitesCliente, registroPiiSoporte, registroPiiZip, seleccionarTramitesCliente,
  soporteDescargableCliente,
} from './flito-torre-cliente.tramites.service.js';
import { entradasZipCliente } from './flito-torre-cliente.tramites.zip.js';

const log = loggerFor('flito-torre-cliente');
const router = Router();

const listarSchema = z.object({
  ...camposRango,
  placa: PLACA_PREFIJO.optional(),
  pagina: z.number().int().min(1),
  tamano: TAMANO_PAGINA,
}).strict();
// RN-TC-T13: el mismo rango y placa que el listado, sin paginar (la selección se acota por `ZIP_SOPORTES_MAX_REGISTROS`).
const seleccionSchema = z.object({ ...camposRango, placa: PLACA_PREFIJO.optional() }).strict();
// `.guid()` (8-4-4-4-12 hex), el mismo formato que el ZIP de Gestión.
const soporteSchema = z.object({ token: z.string(), tramiteId: z.string().guid(), soporteId: z.string().guid() }).strict();
const zipSchema = z.object({
  token: z.string(),
  // Sin `.max()`: el tope lo pone `comprobarTopeRegistrosZip`, que responde con `codigo` propio (molde de Gestión).
  tramiteIds: z.array(z.string().guid()).min(1),
  tipos: z.array(z.enum(TIPOS_ZIP_TORRE_CLIENTE)).min(1).max(TIPOS_ZIP_TORRE_CLIENTE.length),
}).strict();

const CONTENT_TYPE: Record<'pdf' | 'jpg' | 'png', string> = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' };

/** RN-TC-T10: el tipo sale de los bytes; lo no reconocido, `application/octet-stream`. */
export function contentTypeDescarga(cabeza: Buffer | null): string {
  const c = cabeza ? clasificarBytes(cabeza) : null;
  return c ? CONTENT_TYPE[c] : 'application/octet-stream';
}

/** RN-TC-T10: `Content-Disposition` sin separadores, comillas ni caracteres de control (RFC 6266 / 5987). */
export function contentDispositionDescarga(nombreArchivo: string): string {
  const limpio = sanearNombreArchivo(nombreArchivo);
  const ascii = limpio.replace(/[^A-Za-z0-9._ -]/g, '_');
  const codificado = encodeURIComponent(limpio).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${codificado}`;
}

router.post('/', torreClienteDetalleLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = listarSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const b = parsed.data;
    const rango = resolverRangoCliente(b, hoyColombia());
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const { resultado, registroPii } = await listarTramitesCliente(r.alc, {
      rango, placa: b.placa, pagina: b.pagina, tamano: b.tamano,
    });
    // D13: sin identidad de usuario esta fila es el único rastro → falla cerrado (503 sin las filas).
    await logPiiAccessOrThrow(req, registroPii);
    res.json(resultado);
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

router.post('/soporte', torreClienteSoporteLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = soporteSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  let stream: Readable | null = null;
  try {
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const s = await soporteDescargableCliente(r.alc, parsed.data.tramiteId, parsed.data.soporteId);
    if (!s) { noValido(res); return; }
    stream = await abrirSoporteCliente(s);
    const cabeza = await asomarse(stream);
    await logPiiAccessOrThrow(req, registroPiiSoporte(r.alc, s));
    res.setHeader('Content-Type', contentTypeDescarga(cabeza));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', contentDispositionDescarga(s.nombreArchivo));
    const abierto = stream;
    abierto.once('error', (e) => {
      log.error({ enlaceId, err: e instanceof Error ? e.name : undefined }, 'descarga de soporte de la torre del cliente interrumpida');
      res.destroy();
    });
    res.once('close', () => { abierto.destroy(); });
    abierto.pipe(res);
  } catch (e) {
    stream?.destroy();
    responderError(e, res, enlaceId);
  }
});

router.post('/seleccion', torreClienteDetalleLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = seleccionSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const b = parsed.data;
    const rango = resolverRangoCliente(b, hoyColombia());
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const { resultado, registroPii } = await seleccionarTramitesCliente(r.alc, { rango, placa: b.placa });
    // D13: falla cerrado (503 sin filas), como el listado.
    await logPiiAccessOrThrow(req, registroPii);
    res.json(resultado);
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

router.post('/soportes/zip', torreClienteExportLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = zipSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const b = parsed.data;
    // Antes de tocar la base (molde de Gestión): un lote sin cota no llega al `IN (…)`.
    comprobarTopeRegistrosZip(b.tramiteIds);
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    // Los ids fuera de la concesión se descartan en silencio: todos ajenos → 409, igual que «sin soportes» (RN-TC-T7).
    const zip = await entradasZipCliente(r.alc, b.tramiteIds, b.tipos);
    // D13: falla cerrado ANTES de las cabeceras (503 sin archivo).
    await logPiiAccessOrThrow(req, registroPiiZip(r.alc, b.tipos, zip.autorizados, zip.entradas.length, zip.omitidos));
    await emitirZipSoportes(res, zip.entradas, new Date(), { incluidos: zip.entradas.length, omitidos: zip.omitidos });
  } catch (e) {
    if (!res.headersSent && e instanceof ZipError) { res.status(e.status).json({ error: e.message, codigo: e.codigo }); return; }
    responderError(e, res, enlaceId);
  }
});

export default router;
