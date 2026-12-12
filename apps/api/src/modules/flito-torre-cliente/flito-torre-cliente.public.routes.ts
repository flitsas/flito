// FLITO torre de control por cliente — rutas PÚBLICAS de la vista sin login (Épica #14682, ADR-0058).
//
// ENDPOINT PÚBLICO EXPLÍCITO (AGENTS §4, RN-4 de la Épica): montado en `/api/public/torre-cliente` SIN `authMiddleware`.
// La autenticación es el token del enlace (256 bits), que viaja SOLO en el body (nunca en path ni query, AGENTS §14) y se
// busca por su SHA-256 en cada petición, sin caché (`resolverEnlacePorToken`). B3: `/exportar` y `/detalle/exportar`.
// Diseño: docs/diseno/epica-14682-torre-cliente-enlace.md §5.2, §7 y §11.
//
//   · 404 `{ error: 'Enlace no válido' }` IDÉNTICO para token mal formado, desconocido o regenerado y cliente borrado (sin
//     oráculo). En `/detalle` y `/exportar*`, también para la torre inactiva y el cliente desactivado.
//   · `/consultar` con el enlace inactivo o el cliente desactivado → 200 `{ estado: 'inactiva', cliente: { nombre } }`,
//     sin ninguna cifra (RN-2).
//   · Zod `.strict()`: el visitante no puede mandar `companiaIds`, organismos ni filtros; el alcance lo pone el servidor.
//   · Rango: por defecto el mes en curso de Bogotá; `hasta` se recorta a hoy; más de 24 meses → 400 `RANGO_EXCEDIDO`.
//   · `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` y `Referrer-Policy: no-referrer` en toda respuesta.
//   · `/detalle` proyecta placas: `logPiiAccessOrThrow` ANTES de responder; si no se puede escribir, 503 sin filas.
//   · `/exportar` (libro completo, RN-9) y `/detalle/exportar` (el corte): `torreClienteExportLimiter`, mismas reglas;
//     `logPiiAccessOrThrow` (`export`) ANTES de escribir el archivo (503 sin archivo si falla); más de
//     `FILAS_DETALLE_EXPORTAR_MAX` filas → 422; un bloque con error → 503 (el libro no se entrega a medias).
//   · Logs: NUNCA el body ni el token. Solo el `enlaceId` (uuid) y el nombre del error.
//   · Las piezas comunes (cabeceras, esquemas, respuestas, lookup y errores) viven en `.public.comun.ts`; «Mis trámites»
//     (`/tramites*`, §13) se monta como subrouter en `.tramites.routes.ts`.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CORTE_VALOR_MAX_TORRE_CLIENTE, DIMENSIONES_CORTE_TORRE_CLIENTE, ORIGENES_TORRE_CLIENTE, type RespuestaTorreCliente,
} from '@operaciones/shared-types';
import {
  torreClienteConsultaLimiter, torreClienteDetalleLimiter, torreClienteExportLimiter,
} from '../../shared/middleware/rateLimiter.js';
import { logPiiAccessOrThrow } from '../../shared/pii-audit.js';
import { hoyColombia } from '../../shared/utils/fecha-rango.js';
import { exportarDetalle } from '../flito-torre/flito-torre.detalle-export.js';
import { escribirLibro } from '../flito-torre/flito-torre.tablero-export.js';
import { consultarDetalleCliente, exportacionDetalleCliente } from './flito-torre-cliente.detalle.service.js';
import { datosExportacionPublica, libroTorreCliente } from './flito-torre-cliente.export.js';
import {
  PLACA_PREFIJO, TAMANO_PAGINA, cabecerasPublicas, camposRango, datosNoValidos, noValido, resolver, resolverActivo,
  responderError, tokenDe,
} from './flito-torre-cliente.public.comun.js';
import { consultarTableroCliente, resolverRangoCliente as resolverRangoPublico } from './flito-torre-cliente.tablero.service.js';
import tramitesRouter from './flito-torre-cliente.tramites.routes.js';

const router = Router();

router.use(cabecerasPublicas);
// «Mis trámites» (Épica #14682 addendum D9–D14, §13): DESPUÉS de las cabeceras, que hereda.
router.use('/tramites', tramitesRouter);

const consultaSchema = z.object(camposRango).strict();
const camposCorte = {
  ...camposRango,
  origen: z.enum(ORIGENES_TORRE_CLIENTE),
  corte: z.object({
    dimension: z.enum(DIMENSIONES_CORTE_TORRE_CLIENTE),
    valor: z.string().max(CORTE_VALOR_MAX_TORRE_CLIENTE).nullable(),
  }).strict().optional(),
  hoy: z.boolean().optional(),
  placa: PLACA_PREFIJO.optional(),
};
const detalleSchema = z.object({
  ...camposCorte,
  pagina: z.number().int().min(1),
  tamano: TAMANO_PAGINA,
}).strict();
/** `/detalle/exportar`: el corte sin paginar (`ExportarDetalleTorreClienteBody`). */
const exportarDetalleSchema = z.object(camposCorte).strict();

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

router.post('/exportar', torreClienteExportLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = consultaSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const hoy = hoyColombia();
    const rango = resolverRangoPublico(parsed.data, hoy);
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const libro = await libroTorreCliente({ nombre: r.nombre, alc: r.alc, rango, hoy });
    // §7: falla cerrado — sin el registro no sale el archivo (503).
    await logPiiAccessOrThrow(req, libro.registroPii);
    await escribirLibro(res, libro.nombreArchivo, libro.hojas);
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

router.post('/detalle/exportar', torreClienteExportLimiter, async (req: Request, res: Response) => {
  const token = tokenDe(req.body);
  if (!token) { noValido(res); return; }
  const parsed = exportarDetalleSchema.safeParse(req.body);
  if (!parsed.success) { datosNoValidos(res); return; }
  let enlaceId: string | null = null;
  try {
    const hoy = hoyColombia();
    const b = parsed.data;
    const rango = resolverRangoPublico(b, hoy);
    const r = await resolverActivo(token);
    if (!r) { noValido(res); return; }
    enlaceId = r.enlace.enlaceId;
    const e = await exportacionDetalleCliente(r.alc, { origen: b.origen, corte: b.corte, hoy: b.hoy, placa: b.placa, rango, hoyDia: hoy });
    await logPiiAccessOrThrow(req, e.registroPii);
    await exportarDetalle(res, datosExportacionPublica(e), { rango });
  } catch (e) {
    responderError(e, res, enlaceId);
  }
});

export default router;
