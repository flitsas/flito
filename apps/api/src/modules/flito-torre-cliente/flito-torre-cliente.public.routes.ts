// FLITO torre de control por cliente — rutas PÚBLICAS de la vista sin login (Épica #14682, ADR-0058).
//
// ENDPOINT PÚBLICO EXPLÍCITO (AGENTS §4, RN-4 de la Épica): montado en `/api/public/torre-cliente` SIN `authMiddleware`.
// La autenticación es el token del enlace (256 bits), que viaja SOLO en el body (nunca en path ni query, AGENTS §14) y se
// busca por su SHA-256 en cada petición, sin caché (`resolverEnlacePorToken`). B3 añade `/exportar` y `/detalle/exportar`.
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.2, §7 y §11.
//
//   · 404 `{ error: 'Enlace no válido' }` IDÉNTICO para token mal formado, desconocido o regenerado y cliente borrado (sin
//     oráculo). En `/detalle`, también para la torre inactiva.
//   · `/consultar` con el enlace inactivo o el cliente desactivado → 200 `{ estado: 'inactiva', cliente: { nombre } }`,
//     sin ninguna cifra (RN-2).
//   · Zod `.strict()`: el visitante no puede mandar `companiaIds`, organismos ni filtros; el alcance lo pone el servidor.
//   · Rango: por defecto el mes en curso de Bogotá; `hasta` se recorta a hoy; más de 24 meses → 400 `RANGO_EXCEDIDO`.
//   · `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` y `Referrer-Policy: no-referrer` en toda respuesta.
//   · `/detalle` proyecta placas: `logPiiAccessOrThrow` ANTES de responder; si no se puede escribir, 503 sin filas.
//   · Logs: NUNCA el body ni el token. Solo el `enlaceId` (uuid) y el nombre del error.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CORTE_VALOR_MAX_TORRE_CLIENTE, DIMENSIONES_CORTE_TORRE_CLIENTE, MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE,
  MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, ORIGENES_TORRE_CLIENTE, TOKEN_TORRE_CLIENTE_RE, type ErrorTorreClienteDto,
  type RespuestaTorreCliente,
} from '@operaciones/shared-types';
import { loggerFor } from '../../shared/logger.js';
import { torreClienteConsultaLimiter, torreClienteDetalleLimiter } from '../../shared/middleware/rateLimiter.js';
import { logPiiAccessOrThrow } from '../../shared/pii-audit.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
import { companiasDeConcesion } from '../flito-jerarquia/flito-jerarquia.concesion-sql.js';
import { RangoTorreExcedidoError, exigirTopesRango, type RangoResuelto } from '../flito-torre/flito-torre.filtro.js';
import { TorreConsultaInvalidaError } from '../flito-torre/flito-torre.service.js';
import type { AlcancePublico } from './flito-torre-cliente.bloques.js';
import { DetalleClienteInvalidoError, consultarDetalleCliente } from './flito-torre-cliente.detalle.service.js';
import { resolverEnlacePorToken, type EnlaceResuelto } from './flito-torre-cliente.enlace.service.js';
import { consultarTableroCliente } from './flito-torre-cliente.tablero.service.js';

const log = loggerFor('flito-torre-cliente');
const router = Router();

router.use((_req: Request, res: Response, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s));
const camposRango = { token: z.string(), desde: FECHA.optional(), hasta: FECHA.optional() };

const consultaSchema = z.object(camposRango).strict();
const detalleSchema = z.object({
  ...camposRango,
  origen: z.enum(ORIGENES_TORRE_CLIENTE),
  corte: z.object({
    dimension: z.enum(DIMENSIONES_CORTE_TORRE_CLIENTE),
    valor: z.string().max(CORTE_VALOR_MAX_TORRE_CLIENTE).nullable(),
  }).strict().optional(),
  hoy: z.boolean().optional(),
  pagina: z.number().int().min(1),
  tamano: z.union([z.literal(25), z.literal(50), z.literal(100)]),
  // AGENTS §14: la placa solo en el body. Prefijo de 3 a 7 [A-Z0-9] (el mismo validador que `FiltrosDetalleTorre.placa`).
  placa: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,7}$/).optional(),
}).strict();

const responder = (res: Response, status: number, cuerpo: ErrorTorreClienteDto) => { res.status(status).json(cuerpo); };
const noValido = (res: Response) => responder(res, 404, { error: MENSAJE_ENLACE_NO_VALIDO_TORRE_CLIENTE });
const noDisponible = (res: Response) => responder(res, 503, { error: MENSAJE_NO_DISPONIBLE_TORRE_CLIENTE, motivo: 'no_disponible' });
const datosNoValidos = (res: Response) => responder(res, 400, { error: 'Datos no válidos.' });

class RangoInvalidoError extends Error {}

/** Mes en curso de Bogotá por defecto; `hasta` se recorta a hoy; `desde ≤ hasta`; tope de 24 meses (RN-TOR-F3). */
function resolverRangoPublico(b: { desde?: string; hasta?: string }, hoy: string): RangoResuelto {
  const desde = b.desde ?? `${hoy.slice(0, 7)}-01`;
  const hasta = b.hasta && b.hasta < hoy ? b.hasta : hoy;
  if (desde > hasta) throw new RangoInvalidoError();
  const r = { desde, hasta };
  exigirTopesRango(r);
  return r;
}

/** Token con formato válido o `null` (el 404 genérico se responde igual que si no existiera). */
function tokenDe(body: unknown): string | null {
  const token = (body as { token?: unknown } | null)?.token;
  return typeof token === 'string' && TOKEN_TORRE_CLIENTE_RE.test(token) ? token : null;
}

interface EnlaceConAlcance { enlace: EnlaceResuelto; nombre: string; alc: AlcancePublico }

/** Lookup del enlace + la concesión. `null` = 404 genérico (desconocido, regenerado o cliente borrado). */
async function resolver(token: string): Promise<EnlaceConAlcance | null> {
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

/** Errores comunes; nunca loguea el body, el token ni la placa. */
function responderError(e: unknown, res: Response, enlaceId: string | null): void {
  if (e instanceof RangoTorreExcedidoError) { responder(res, 400, { error: e.message, motivo: 'RANGO_EXCEDIDO' }); return; }
  if (e instanceof RangoInvalidoError) { responder(res, 400, { error: 'La fecha inicial no puede ser posterior a la final.' }); return; }
  if (e instanceof DetalleClienteInvalidoError || e instanceof TorreConsultaInvalidaError) { datosNoValidos(res); return; }
  log.error({ enlaceId, err: e instanceof Error ? e.name : undefined }, 'torre del cliente no disponible');
  noDisponible(res);
}

router.post('/consultar', torreClienteConsultaLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = consultaSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const hoy = hoyColombia();
    const rango = resolverRangoPublico(parsed.data, hoy);
    const r = await resolver(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    if (!r.enlace.activa || !r.enlace.clienteActivo) {
      // RN-2: solo el nombre del cliente, ninguna cifra.
      const inactiva: RespuestaTorreCliente = { estado: 'inactiva', cliente: { nombre: r.nombre } };
      res.json(inactiva);
      return;
    }
    res.json(await consultarTableroCliente({ nombre: r.nombre, alc: r.alc, rango, hoy }));
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

router.post('/detalle', torreClienteDetalleLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = detalleSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const hoy = hoyColombia();
    const b = parsed.data;
    const rango = resolverRangoPublico(b, hoy);
    const r = await resolver(token);
    // Fuera de `/consultar` la torre inactiva no se distingue de un enlace inexistente.
    if (!r || !r.enlace.activa || !r.enlace.clienteActivo) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const { resultado, registroPii } = await consultarDetalleCliente(r.alc, {
      origen: b.origen, corte: b.corte, hoy: b.hoy, pagina: b.pagina, tamano: b.tamano, placa: b.placa, rango, hoyDia: hoy,
    });
    // §7: sin identidad de usuario esta fila es el único rastro del acceso → falla cerrado (503 sin las filas).
    await logPiiAccessOrThrow(req, registroPii);
    res.json(resultado);
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

export default router;
