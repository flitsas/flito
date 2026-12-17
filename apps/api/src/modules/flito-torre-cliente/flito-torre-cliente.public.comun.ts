// FLITO torre de control por cliente — piezas COMUNES de las rutas públicas (Épica #14682, ADR-0058, diseño §13.4).
// Extraídas sin cambio de comportamiento de `flito-torre-cliente.public.routes.ts` para que «Mis trámites»
// (`flito-torre-cliente.tramites.routes.ts`) use LAS MISMAS: cabeceras, esquemas de fecha/rango/placa, respuestas
// genéricas, lookup del enlace y mapeo de errores. Logs: NUNCA el body, el token ni la placa.
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE, MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, TOKEN_TORRE_CLIENTE_RE,
  type ErrorTorreClienteDto,
} from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { companiasDeConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { RangoTorreExcedidoError } from '../flito-torre/flito-torre.filtro.js';
import { TorreConsultaInvalidaError } from '../flito-torre/flito-torre.service.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';
import { DetalleClienteExcedeTopeError, DetalleClienteInvalidoError } from './flito-torre-cliente.detalle.service.js';
import { resolverEnlacePorToken, type EnlaceResuelto } from './flito-torre-cliente.enlace.service.js';
import { RangoClienteInvalidoError } from './flito-torre-cliente.tablero.service.js';

const log = loggerFor('flito-torre-cliente');

/** `no-store`, `noindex` y `no-referrer` en toda respuesta pública. */
export function cabecerasPublicas(_req: Request, res: Response, next: NextFunction): void {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('Referrer-Policy', 'no-referrer');
  next();
}

export const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));
export const camposRango = { token: z.string(), desde: FECHA.optional(), hasta: FECHA.optional() };
/** AGENTS §14: la placa solo en el body. Prefijo de 3 a 7 [A-Z0-9] (el mismo validador que `FiltrosDetalleTorre.placa`). */
export const PLACA_PREFIJO = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,7}$/);
export const TAMANO_PAGINA = z.union([z.literal(25), z.literal(50), z.literal(100)]);

/**
 * RN-TC-T10/T12: el nombre de un soporte sin separadores de ruta, comillas, `;` ni caracteres de control, ≤ 150. Es el
 * MISMO para el `Content-Disposition` de la descarga individual y para la entrada del ZIP (así el archivo se llama igual).
 */
export function sanearNombreArchivo(nombreArchivo: string): string {
  return nombreArchivo.normalize('NFC')
    // eslint-disable-next-line no-control-regex -- se quitan precisamente los caracteres de control
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|;]+/g, '_')
    .replace(/^[.\s]+/, '').trim().slice(0, 150) || 'soporte';
}

export const responder = (res: Response, status: number, cuerpo: ErrorTorreClienteDto) => { res.status(status).json(cuerpo); };
export const noValido = (res: Response) => responder(res, 404, { error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
export const noDisponible = (res: Response) => responder(res, 503, { error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
export const datosNoValidos = (res: Response) => responder(res, 400, { error: 'Datos no válidos.' });

/** Token con formato válido o `null` (el 404 genérico se responde igual que si no existiera). */
export function tokenDe(body: unknown): string | null {
  const token = (body as { token?: unknown } | null)?.token;
  return typeof token === 'string' && TOKEN_TORRE_CLIENTE_RE.test(token) ? token : null;
}

export interface EnlaceConAlcance { enlace: EnlaceResuelto; nombre: string; alc: AlcancePublico }

/** Lookup del enlace + la concesión. `null` = 404 genérico (desconocido, regenerado o cliente borrado). */
export async function resolver(token: string): Promise<EnlaceConAlcance | null> {
  const enlace = await resolverEnlacePorToken(token);
  if (!enlace) return null;
  const concesion = await companiasDeConcesion(enlace.clienteId);
  const propia = concesion.companias[0];
  if (!propia) return null;
  return {
    enlace, nombre: propia.nombre,
    alc: { clienteId: enlace.clienteId, esCabeza: concesion.esCabeza, companias: concesion.companias },
  };
}

/** Enlace resuelto, activo y con el cliente activo; `null` = 404 genérico (fuera de `/consultar` no se distingue). */
export async function resolverActivo(token: string): Promise<EnlaceConAlcance | null> {
  const r = await resolver(token);
  return r && r.enlace.activa && r.enlace.clienteActivo ? r : null;
}

/** Errores comunes; nunca loguea el body, el token ni la placa. */
export function responderError(e: unknown, res: Response, enlaceId: string | null): void {
  if (res.headersSent) {
    // El archivo ya empezó a salir: no hay JSON posible, se corta la conexión (el cliente ve la descarga fallida).
    log.error({ enlaceId, err: e instanceof Error ? e.name : undefined }, 'exportación de la torre del cliente interrumpida');
    res.destroy();
    return;
  }
  if (e instanceof RangoTorreExcedidoError) { responder(res, 400, { error: e.message, motivo: 'RANGO_EXCEDIDO' }); return; }
  if (e instanceof RangoClienteInvalidoError) { responder(res, 400, { error: e.message }); return; }
  if (e instanceof DetalleClienteExcedeTopeError) { responder(res, 422, { error: e.message, motivo: 'FILAS_EXCEDIDAS' }); return; }
  if (e instanceof DetalleClienteInvalidoError || e instanceof TorreConsultaInvalidaError) { datosNoValidos(res); return; }
  log.error({ enlaceId, err: e instanceof Error ? e.name : undefined }, 'torre del cliente no disponible');
  noDisponible(res);
}
