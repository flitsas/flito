// FLITO Logística (HTTP). Montado en /api/flito/logistica. Consola de Operaciones (trazabilidad por
// documento, actas, despacho) + endpoints de campo que la PWA del mensajero consumirá en la Fase 2.
// Lectura: Operaciones/Auditoría. Escritura de Operaciones: admin. Campo: admin/mensajero (con scoping).
//
// HU #14351 y #14352 (ADR-0039 §6.5, la matriz manda): abierto al usuario de proveedor con su filtro en el WHERE. Fuera de alcance:
// 404 en lectura y 403 en escritura, igual que lo inexistente y antes de validar negocio. `soloSinEnlaceOProveedor` mantiene cerradas a
// las compañías (P-2 de la HU #13426); `cerradaAlProveedor`, las excepciones de Operaciones que la compañía conserva.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { EstadoDocumentoLogistica, type BuscarLogisticaCuerpo } from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, tieneFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { alcanceDe, cerradaAlProveedor, soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { enAlcanceLogistica, exigirPropioLogistica, exigirPropiosLogistica } from './flito-logistica.alcance.js';
import { completarRutaFlit, conTramoDeActa, exigirDespachoDesdeFlitSinEnlace, registrarLecturaRecogerEnFlit } from './flito-logistica-flit.service.js';
import { consultarVehiculoLimiter } from '../../shared/middleware/rateLimiter.js';
import { esProyeccionCliente } from '../../shared/alcance-filas.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { confirmarRecogida } from './flito-logistica.recogida.js';
import { candidatosDe, listarPendientes, resolverTramite } from './flito-logistica.pendientes.js';
import { contarPendientesFirma, ltPendientesFirma } from './flito-logistica.pendientes-firma.js';
import { misRecogidas, recogidaDetalle, revelarDocumentoFirmante } from './flito-logistica.firmante.js';
import { escanearLimiter, recogidaConfirmarLimiter, revelarDocumentoLimiter, trasladoCicloLimiter, trasladoRegistrarLimiter, validarLtLimiter } from './flito-logistica.limitadores.js';
import { escanearSchema, manualCampos } from './flito-logistica.escaneo-cuerpo.js';
import {
  actaDetalle, anularTraslado, buscarIdempotencia, cerrarLote, despachar, despacharTraslado,
  destinoDeTraslado, devolverTraslado, entregar, entregarTraslado, firmarLlegadaFlit, consultarVehiculo, escanearLt, facetas,
  guardarIdempotencia, lineaTiempoDocumento, lineaTiempoTramite, listar, listarActas, listarEntregas, LogisticaError, mensajerosDeActa, miRuta, registrarDevolucion,
  registrarNovedad, registrarTraslado, reversar, tramiteDetalle, urlActaPdf, validarLt,
  type FiltrosLogistica, type LogisticaCtx,
} from './flito-logistica.service.js';

/** ADR-0039 §7.2: al proveedor, las líneas del viaje sin precio ni vigencia (D4). Sin `...spread` hacia él. */
const trasladoParaLector = <T extends { lts: Array<{ documentoId: string; actaOrganismoPendiente: boolean; motivoLlegadaId: string | null; motivoPorId: number | null; motivoEn: Date | null }> }>(t: T, proveedor: boolean) => (
  proveedor
    ? { ...t, lts: t.lts.map((l) => ({ documentoId: l.documentoId, actaOrganismoPendiente: l.actaOrganismoPendiente, motivoLlegadaId: l.motivoLlegadaId, motivoPorId: l.motivoPorId, motivoEn: l.motivoEn })) }
    : t
);

/** La bitácora sin el nombre del actor (HU #13426): la forma del DTO no cambia. */
const sinActor = <T extends { actorNombre: string | null }>(xs: T[]): T[] => xs.map((e) => ({ ...e, actorNombre: null }));

const router = Router();
router.use(authMiddleware);


/**
 * Contexto de las operaciones SIN regla de propiedad (escanear, novedad, lote, despacho, reversa):
 * `operaAjenas` no se consulta ahí, así que va en `false` (cerrado) sin preguntar al resolutor.
 */
async function ctxDe(req: Request): Promise<LogisticaCtx> {
  const { sub, username, role } = req.user!;
  return { userId: sub, username, role, operaAjenas: false, alcance: await alcanceDe(req), req };
}

/**
 * Contexto de las operaciones CON regla de propiedad (mi ruta, entregar, devolver; CA-11). HU #13425:
 * quién opera actas ajenas lo decide la función `logistica.actas.operar_ajenas`, no el nombre del rol.
 * Es la única guarda en línea del fichero, en un solo sitio para las tres rutas.
 */
async function ctxConPropiedad(req: Request): Promise<LogisticaCtx> {
  return { ...await ctxDe(req), operaAjenas: await tieneFuncion(req, 'logistica.actas.operar_ajenas') };
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const lista = (v: unknown): string[] | undefined => {
  const s = str(v);
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined;
};

/** Ejecuta la acción del servicio y traduce LogisticaError a su código HTTP; el resto es 500. */
async function ejecutar<T>(res: Response, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof LogisticaError) { res.status(error.status).json({ error: error.message, ...(error.codigo ? { codigo: error.codigo } : {}), ...(error.extra ? { detalle: error.extra } : {}) }); return undefined; }
    throw error;
  }
}

/**
 * Envuelve una escritura de campo con idempotencia (RN-06/CA-06). Si la petición trae `Idempotency-Key`
 * y ya se procesó, devuelve la respuesta guardada sin re-ejecutar; así un reenvío offline no duplica.
 * HU #14348 (AC8, ADR-0039 §8.7): `/escanear`, `/novedad`, `/actas/:id/entregar` y `/actas/:id/devolucion` pasan a llevar
 * `ruta`. Efecto: una clave guardada antes del despliegue no se reconoce, y su reenvío offline se ejecuta una vez más;
 * los índices de la operación y los estados del acta lo contienen.
 * `noGuardar`: la respuesta no se persiste. La usa el `sin_match` de `/escanear` (ADR-0039 §8.3): no escribió nada, así que
 * reenviarlo no duplica, y la tabla no se queda con placa, VIN y licencia de algo no gestionado.
 */
async function conIdempotencia(req: Request, res: Response, run: () => Promise<{ status?: number; body: unknown; noGuardar?: boolean }>, ruta?: string): Promise<void> {
  const cabecera = req.header('Idempotency-Key') || undefined;
  // ADR-0030 §10: con `ruta`, la clave se prefija `usuarioId:ruta:` y no colisiona entre usuarios ni endpoints.
  const key = cabecera && ruta ? `${req.user!.sub}:${ruta}:${cabecera}` : cabecera;
  if (key) {
    const prev = await buscarIdempotencia(key);
    if (prev) { res.status(prev.status).json(prev.body); return; }
  }
  try {
    const { status = 200, body, noGuardar } = await run();
    if (key && !noGuardar) await guardarIdempotencia(key, status, body);
    res.status(status).json(body);
  } catch (error) {
    if (error instanceof LogisticaError) { res.status(error.status).json({ error: error.message, ...(error.codigo ? { codigo: error.codigo } : {}), ...(error.extra ? { detalle: error.extra } : {}) }); return; }
    throw error;
  }
}

// GET / — listado paginado con filtros multiselect (CA-07).
// HU #14351 (AC10): la búsqueda por placa o VIN va por `POST /buscar`, para todos: la query se rechaza sin leerla.
router.get('/', exigirFuncion('logistica.consola.ver'), async (req: Request, res: Response) => {
  const q = req.query;
  if ('buscar' in q) { res.status(400).json({ error: 'La búsqueda se envía en el cuerpo de POST /buscar', codigo: 'BUSQUEDA_EN_QUERY' }); return; }
  const filtros: FiltrosLogistica = {
    estados: lista(q.estados),
    empresas: lista(q.empresas), organismos: lista(q.organismos), actas: lista(q.actas),
    page: Number(q.page) || 1, pageSize: Number(q.pageSize) || 50,
  };
  res.json(await listar(filtros, await alcanceDe(req)));
});

// POST /buscar — el listado con placa, VIN y NIT en el cuerpo (ADR-0039 §6.5, AGENTS §14; HU #14351). Misma respuesta que `GET /`.
const BuscarSchema = z.object({
  buscar: z.string().trim().min(1).max(100).optional(),
  estados: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  empresas: z.array(z.string().trim().min(1).max(30)).max(200).optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(200).optional(),
}).strict() satisfies z.ZodType<BuscarLogisticaCuerpo>;

// Sin audit ni log con el término: la búsqueda no queda en claro en ningún registro.
router.post('/buscar', exigirFuncion('logistica.consola.ver'), async (req: Request, res: Response) => {
  const cuerpo = BuscarSchema.safeParse(req.body);
  if (!cuerpo.success) { res.status(400).json({ error: 'Filtros no válidos' }); return; }
  res.set('Cache-Control', 'no-store');
  res.json(await listar(cuerpo.data, await alcanceDe(req)));
});

// GET /facetas — valores para los dropdowns de filtro, compañías cerrables y mensajeros.
// H3 (David Chica, 2026-11-06): quien ve Viajes (`logistica.traslado.registrar`) las necesita sin `consola.filtrar`. Sin regla por rol.
// La guarda de ruta va escrita en la línea del `router.get` para que el inventario de permisos la lea; el pase por
// `traslado.registrar` es la guarda en línea `[registraTraslados]` del catálogo.
type Guarda = (req: Request, res: Response, next: NextFunction) => unknown;
const oQuienRegistraTraslados = (guarda: Guarda) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  if (await tieneFuncion(req, 'logistica.traslado.registrar')) { next(); return; }
  await guarda(req, res, next);
};
router.get('/facetas', oQuienRegistraTraslados(exigirFuncion('logistica.consola.filtrar')), async (req: Request, res: Response) => {
  res.json(await facetas(await alcanceDe(req)));
});

// GET /mi-ruta — ruta del mensajero (PWA): recogidas por organismo + entregas asignadas (CA-11).
// HU #13426 (P-2): cerrada a la compañía. HU #14351: abierta al mensajero de proveedor, con sus viajes a FLIT (R4).
// Épica #15021, bloque 2 (G1, G3): `MiRutaDto` con las paradas (OT abiertas), las entregas y los motivos elegibles.
// `no-store`: la ruta guardada en el celular es la de la última respuesta, con su hora (P8).
// Regla 16: la dirección de entrega del acta (desde B4, la de la libreta o la ficha de la compañía) es dato personal y el
// mensajero la necesita para entregar (AC6), así que se entrega y su lectura queda en `pii_access_log`: una fila por
// respuesta, solo si alguna entrega la trae, con el conteo en el motivo (sin ids ni PII). Paradas, ítems y novedades no
// proyectan columnas personales. `logPiiAccess` falla abierto.
// Épica #15021, N2 (G14): `completarRutaFlit` suma las tarjetas «Recoger en FLIT» y el `origen` de cada entrega, sin
// tocar `miRuta`. La dirección de una tarjeta cuenta en la misma fila (`recoger_en_flit=<n>` en el motivo, solo si hay);
// el nombre de su compañía (`clients.name`) va a `registrarAccesoCliente`, una fila por tarjeta, como R7.
router.get('/mi-ruta', soloSinEnlaceOProveedor(), exigirFuncion('logistica.ruta.ver'), async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await ctxConPropiedad(req);
  const ruta = await completarRutaFlit(await miRuta(ctx), ctx);
  const conDireccion = ruta.entregas.filter((e) => e.direccionEntrega !== null).length;
  const recogerConDireccion = (ruta.recogerEnFlit ?? []).filter((r) => r.direccionEntrega !== null).length;
  if (conDireccion + recogerConDireccion > 0) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['direccion_entrega'],
      motivo: `mi-ruta:entregas=${conDireccion}${recogerConDireccion ? `,recoger_en_flit=${recogerConDireccion}` : ''}`,
    });
  }
  await registrarLecturaRecogerEnFlit(req, ruta);
  res.json(ruta);
});

// GET /actas — panel de despacho/entrega (todas las actas con su estado y mensajero). Épica #15021, N2 (G11): cada fila
// con su tramo (`tramo`, una consulta; `null` sin traslado o del legado), sin contacto ni teléfono. La dirección de
// entrega del tramo es dato personal (AGENTS.md §16): si alguna fila la trae, la lectura queda en `pii_access_log`
// para todo alcance (falla abierto, con el fallo en el log).
router.get('/actas', exigirFuncion('logistica.actas.listar'), async (req: Request, res: Response) => {
  const filas = await conTramoDeActa(await listarActas(await alcanceDe(req)));
  const conDireccion = filas.filter((f) => f.tramo?.direccionEntrega).length;
  if (conDireccion) {
    await logPiiAccess(req, {
      resourceTipo: 'flito_logistica_acta', accion: 'search', camposAccedidos: ['direccion_entrega'], motivo: `filas=${conDireccion}`,
    });
  }
  res.json(filas);
});

// GET /actas/:id — detalle del acta: documentos + bitácora del despacho (CA-13).
router.get('/actas/:id', exigirFuncion('logistica.actas.ver'), async (req: Request, res: Response) => {
  // HU #13426 (AC2): un acta de otra compañía responde 404, igual que una inexistente.
  const alcance = await alcanceDe(req);
  if (!await enAlcanceLogistica('acta', req.params.id, alcance)) { res.status(404).json({ error: 'El acta no existe' }); return; }
  const r = await ejecutar(res, () => actaDetalle(req.params.id, alcance));
  if (r === undefined) return;
  // HU #14351 (R15, §7.2): el tercero lee el nombre del receptor; queda registrado.
  if (alcance.enlace === 'proveedor') await logPiiAccess(req, { resourceTipo: 'flito_logistica_acta', accion: 'read', camposAccedidos: ['receptor_nombre'], motivo: `acta:${req.params.id}` });
  // Habeas Data (HU #13426): la compañía no recibe quién de FLIT movió cada documento de la bitácora.
  res.json(esProyeccionCliente(alcance) ? { ...r, bitacora: sinActor(r.bitacora) } : r);
});

// GET /actas/:id/mensajeros — a quién se puede despachar ESTA acta (HU #14353, R1): `MensajeroDeActa[]`.
const MensajerosDeActaParams = z.object({ id: z.string().uuid() }).strict();
router.get('/actas/:id/mensajeros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.actas.despachar'), async (req: Request, res: Response) => {
  const params = MensajerosDeActaParams.safeParse(req.params);
  if (!params.success) { res.status(404).json({ error: 'El acta no existe' }); return; }
  const alcance = await alcanceDe(req);
  if (!await enAlcanceLogistica('acta', params.data.id, alcance)) { res.status(404).json({ error: 'El acta no existe' }); return; }
  const r = await ejecutar(res, () => mensajerosDeActa(params.data.id, alcance));
  if (r === undefined) return;
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// GET /actas/:id/pdf — URL prefirmada (AC4). `logPiiAccess` en generación (acta-pdf) y en esta descarga (NQ4).
router.get('/actas/:id/pdf', exigirFuncion('logistica.actas.descargar'), async (req: Request, res: Response) => {
  if (!await enAlcanceLogistica('acta', req.params.id, await alcanceDe(req))) { res.status(404).json({ error: 'El acta no existe' }); return; }
  const url = await ejecutar(res, () => urlActaPdf(req.params.id, req));
  if (url === undefined) return;
  await logPiiAccess(req, {
    resourceTipo: 'flito_logistica_acta_pdf', accion: 'read', camposAccedidos: ['documento'],
    motivo: `descargar:${req.params.id}`,
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ url });
});

// ── LT pendientes de trámite (HU #14143, ADR-0030 §17.3) ─────────────────────
// Función propia (`logistica.documento.resolver_tramite`); cliente y enlace no ven nada (`soloSinEnlace`).
// Antes de `GET /:id` para que `pendientes-tramite` no se tome por un id.
router.get('/pendientes-tramite', soloSinEnlace(), exigirFuncion('logistica.documento.resolver_tramite'), async (_req: Request, res: Response) => {
  res.json({ pendientes: await listarPendientes() });
});
router.get('/documentos/:id/candidatos-tramite', soloSinEnlace(), exigirFuncion('logistica.documento.resolver_tramite'), async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'La LT no existe', codigo: 'LT_NO_ENCONTRADA' }); return; }
  const r = await ejecutar(res, () => candidatosDe(id.data));
  if (r !== undefined) res.json({ candidatos: r });
});
const resolverSchema = z.object({ tramiteId: z.string().uuid() });
router.post('/documentos/:id/resolver-tramite', soloSinEnlace(), exigirFuncion('logistica.documento.resolver_tramite'), async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'La LT no existe', codigo: 'LT_NO_ENCONTRADA' }); return; }
  const parsed = resolverSchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: 'Indica el trámite que corresponde a la LT', codigo: 'DATOS_INVALIDOS' }); return; }
  await conIdempotencia(req, res, async () => {
    const r = await resolverTramite(id.data, parsed.data.tramiteId, await ctxDe(req));
    await audit(req, { action: 'update', resource: 'flito_logistica', resourceId: id.data, detail: `Trámite de LT pendiente resuelto: trámite ${r.tramiteId}, compañía ${r.companiaId}` });
    return { body: r };
  }, 'documentos/resolver-tramite');
});

// HU #14124 — línea de tiempo. Misma función que GET /:id. La guarda antes de la función:
// el enlace compañía recibe 403 sin mirar si el id existe. HU #14351: el proveedor, solo lo suyo (404 igual que inexistente) y el nombre del actor solo si es de P.
async function responderLinea(res: Response, fn: () => Promise<unknown>): Promise<void> {
  res.set('Cache-Control', 'no-store');
  const r = await ejecutar(res, fn);
  if (r !== undefined) res.json(r);
}
router.get('/documentos/:id/linea-tiempo', soloSinEnlaceOProveedor(), exigirFuncion('logistica.documento.ver'), async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const alcance = await alcanceDe(req);
  if (!id.success || !await enAlcanceLogistica('documento', id.data, alcance)) { res.set('Cache-Control', 'no-store').status(404).json({ error: 'La LT no existe' }); return; }
  await responderLinea(res, () => lineaTiempoDocumento(id.data, alcance));
});
router.get('/tramites/:tramiteId/linea-tiempo', soloSinEnlaceOProveedor(), exigirFuncion('logistica.documento.ver'), async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.tramiteId);
  const alcance = await alcanceDe(req);
  if (!id.success || !await enAlcanceLogistica('tramite', id.data, alcance)) { res.set('Cache-Control', 'no-store').status(404).json({ error: 'El trámite no existe' }); return; }
  await responderLinea(res, () => lineaTiempoTramite(id.data, alcance));
});

// GET /:id — detalle del trámite aprobado + su LT + bitácora (CA-07).
router.get('/:id', exigirFuncion('logistica.documento.ver'), async (req: Request, res: Response) => {
  const alcance = await alcanceDe(req);
  if (!await enAlcanceLogistica('tramite', req.params.id, alcance)) { res.status(404).json({ error: 'El trámite no existe' }); return; }
  const r = await ejecutar(res, () => tramiteDetalle(req.params.id, alcance));
  if (r === undefined) return;
  if (alcance.enlace === 'proveedor') await logPiiAccess(req, { resourceTipo: 'flito_tramite', accion: 'read', camposAccedidos: ['propietario'], motivo: `tramite:${req.params.id}` }); // §7.2: solo el nombre
  res.json(esProyeccionCliente(alcance) ? { ...r, eventos: sinActor(r.eventos) } : r); // ídem acta
});

// Entrada de la LT (XOR: el código PDF417 o el ingreso manual; la placa SIEMPRE en el body). `manualCampos` y el esquema
// de `/escanear` viven en `flito-logistica.escaneo-cuerpo.ts`: la ruta del mensajero los reusa (Épica #15021, bloque 2).
const xorEntrada = (b: { rawValue?: string; placa?: string; numeroLicencia?: string; numeroLt?: string }) => {
  const manual = b.placa !== undefined || b.numeroLicencia !== undefined;
  return b.rawValue !== undefined ? !manual : (b.placa !== undefined && b.numeroLicencia !== undefined && b.numeroLt !== undefined);
};
const entradaDe = (b: { rawValue?: string; placa?: string; numeroLicencia?: string; numeroLt?: string }) =>
  b.rawValue !== undefined ? b.rawValue : { placa: b.placa!, numeroLicencia: b.numeroLicencia!, numeroLt: b.numeroLt! };

// POST /validar-lt — valida el match de una LT SIN persistir (el mensajero escanea en lote; solo al
// confirmar se llama a /escanear por cada LT relacionada). Solo lectura → sin idempotencia ni auditoría.
const validarSchema = z.object({ rawValue: z.string().min(1).optional(), placa: manualCampos.placa.optional(), numeroLicencia: manualCampos.numeroLicencia.optional(), numeroLt: manualCampos.numeroLt.optional() }).strict().refine(xorEntrada);
// HU #13426 (P-2): buscan por placa/VIN entre TODOS los trámites → oráculo para una compañía: cerradas. HU #14352: el proveedor, con §8.
router.post('/validar-lt', soloSinEnlaceOProveedor(), exigirFuncion('logistica.lt.validar'), validarLtLimiter, async (req: Request, res: Response) => {
  const parsed = validarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const alcance = await alcanceDe(req);
  const r = await ejecutar(res, () => validarLt(entradaDe(parsed.data as never), alcance));
  if (r !== undefined) res.json(r);
});

// POST /consultar-vehiculo — HU #14142: trámites aprobados sin LT de una placa (ingreso manual). Placa en body;
// mismas guardas que /escanear + tope de consultas por usuario (no enumerar placas). Sin auditoría con la placa.
const consultarSchema = z.object({ placa: manualCampos.placa }).strict();
router.post('/consultar-vehiculo', soloSinEnlaceOProveedor(), exigirFuncion('logistica.documento.escanear'), consultarVehiculoLimiter, async (req: Request, res: Response) => {
  const parsed = consultarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const alcance = await alcanceDe(req);
  const r = await ejecutar(res, () => consultarVehiculo(parsed.data.placa, alcance));
  if (r !== undefined) res.json(r);
});

router.post('/escanear', soloSinEnlaceOProveedor(), exigirFuncion('logistica.documento.escanear'), escanearLimiter, async (req: Request, res: Response) => {
  const parsed = escanearSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  // HU #14348 (AC4): dejar pendiente tiene función propia y se exige antes de consultar datos. HU #14352 (AC7, R20): solo Operaciones, aunque el proveedor tenga la función.
  if (parsed.data.dejarPendiente && (req.frontera?.enlace !== 'ninguno' || !await tieneFuncion(req, 'logistica.documento.dejar_pendiente'))) { res.status(403).json({ error: 'Sin permisos' }); return; }
  await conIdempotencia(req, res, async () => {
    const d = parsed.data;
    let motivoInterno = '';
    let fueraDeAlcance = '';
    const r = await escanearLt(entradaDe(d as never), d.rawValue !== undefined ? (d.numeroLt ?? null) : null, { lat: d.lat, lng: d.lng }, await ctxDe(req),
      { tramiteId: d.tramiteId, dejarPendiente: d.dejarPendiente, organismoCodigo: d.organismoCodigo, alNoEncontrar: (m) => { motivoInterno = ` (${m})`; }, alContarFueraDeAlcance: (n) => { if (n > 0) fueraDeAlcance = ` [candidatos fuera de alcance: ${n}]`; } });
    await audit(req, { action: 'update', resource: 'flito_logistica', detail: `Escaneo LT: ${r.resultado}${motivoInterno}${fueraDeAlcance}${d.rawValue === undefined ? ' (manual)' : ''}` }); // sin placa (PII)
    return { body: r, noGuardar: r.resultado === 'sin_match' };
  }, 'escanear');
});

// POST /documentos/:id/novedad — motivo obligatorio; bloquea el avance (RN-04).
const motivoSchema = z.object({ motivo: z.string().trim().min(1) });
router.post('/documentos/:id/novedad', exigirFuncion('logistica.documento.reportar_novedad'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  await exigirPropioLogistica('documento', req.params.id, await alcanceDe(req)); // HU #13426 (AC3)
  await conIdempotencia(req, res, async () => {
    await registrarNovedad(req.params.id, parsed.data.motivo, await ctxDe(req));
    await audit(req, { action: 'update', resource: 'flito_logistica', resourceId: req.params.id, detail: `Novedad: ${parsed.data.motivo}` });
    return { body: { ok: true } };
  }, 'documentos-novedad');
});

// POST /traslados — HU #14114 / #14122. `origen` solo se honra si destino = cliente.
const MEDIO_TRASLADO_MANUAL_NO_ADMITIDO =
  'El traslado manual solo admite mensajero: el correo y la paquetería se registran por la recepción por correo y las salidas externas';
const trasladoLtSchema = z.object({
  documentoId: z.string().uuid(),
  motivoLlegadaId: z.string().uuid().optional(),
  nota: z.string().trim().max(300).optional(),
});
const trasladoSchema = z.object({
  companiaId: z.number().int().positive(),
  destino: z.enum(['cliente', 'flit']),
  origen: z.enum(['organismo', 'flit']).optional(),
  lts: z.array(trasladoLtSchema).min(1).max(200),
  motivoLlegadaId: z.string().uuid().optional(),
  mensajeroId: z.number().int().positive().optional(),
  // Épica #15021 (§7.3, decisión S1): el viaje manual solo va con mensajero. El servicio y el núcleo siguen
  // admitiendo todos los medios para los tramos automáticos (recepción por correo, salidas externas).
  medio: z.literal('mensajero', { error: MEDIO_TRASLADO_MANUAL_NO_ADMITIDO }).default('mensajero'),
});
router.post('/traslados', soloSinEnlaceOProveedor(), exigirFuncion('logistica.traslado.registrar'), trasladoRegistrarLimiter, async (req: Request, res: Response) => {
  const parsed = trasladoSchema.safeParse(req.body);
  if (!parsed.success) {
    // Otro medio es 400 con su propio mensaje; el resto de datos inválidos sigue en 422, como siempre.
    if (parsed.error.issues.some((i) => i.path[0] === 'medio')) { res.status(400).json({ error: MEDIO_TRASLADO_MANUAL_NO_ADMITIDO, codigo: 'DATOS_INVALIDOS' }); return; }
    res.status(422).json({ error: 'Datos inválidos: la compañía, el destino y al menos una LT son obligatorios', codigo: 'DATOS_INVALIDOS' }); return;
  }
  // §6.4: 403 por lote antes de `LT_NO_ENCONTRADA`, `TRASLADO_COMPANIA_MIXTA` y demás: serían oráculos.
  const alcance = await alcanceDe(req);
  await exigirPropiosLogistica('documento', parsed.data.lts.map((l) => l.documentoId), alcance);
  await conIdempotencia(req, res, async () => {
    const r = await registrarTraslado(parsed.data, await ctxConPropiedad(req));
    await audit(req, { action: 'create', resource: 'flito_logistica_traslado', detail: `Traslado ${r.id} destino ${parsed.data.destino} compañía ${parsed.data.companiaId}: ${r.documentos} LT` });
    return { body: trasladoParaLector(r, alcance.enlace === 'proveedor') };
  }, 'traslados');
});

// POST /traslados/buscar — HU #14125. Pestaña Entregas. Placa en el body (nunca en query).
// La guarda antes de la función. Sin audit (el motivo no puede llevar la placa), sin logPiiAccess
// (el DTO no lleva PII) y sin limitador nuevo (no devuelve la placa). HU #14351: al proveedor, sus viajes, vía acta.
const buscarEntregasSchema = z.object({
  placa: z.string().trim().max(10).optional(),
  estado: z.enum(['registrado', 'en_ruta', 'entregado', 'devuelto', 'anulado']).optional(),
  destino: z.enum(['flit', 'cliente']).optional(),
  companiaId: z.number().int().positive().optional(),
}).strict();
router.post('/traslados/buscar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.consola.ver'), async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const parsed = buscarEntregasSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  res.json(await listarEntregas(parsed.data, await alcanceDe(req)));
});

const uuidParam = (v: string | undefined) => z.string().uuid().safeParse(v);
const despacharTrasladoSchema = z.object({
  mensajeroId: z.number().int().positive(),
  firmaEntrega: z.string().min(1).optional(),
  entregaNombre: z.string().optional(),
});
const entregarTrasladoSchema = z.object({
  receptorNombre: z.string().trim().min(1), receptorDocumento: z.string().trim().min(1),
  firma: z.string().min(1), foto: z.string().optional(), lat: z.string().optional(), lng: z.string().optional(),
  ltsDevueltas: z.array(z.string().uuid()).optional(), ltsEntregadas: z.array(z.string().uuid()).optional(),
});

async function auditarCedulaReceptor(req: Request, firmaId: string | undefined): Promise<void> {
  if (!firmaId) return;
  await logPiiAccess(req, {
    resourceTipo: 'flito_logistica_acta_firmas', accion: 'read', camposAccedidos: ['documento_cifrado'],
    motivo: `firma:${firmaId}`,
  });
}

// POST /traslados/:id/despachar — HU #14115. Reusa `logistica.actas.despachar`. Firma de Operaciones opcional.
// Épica #15021, N2 (G12): P14, lo que sale de FLIT lo despacha solo personal de FLIT (403 `DESPACHO_SOLO_FLIT`); P15, con
// sesión (sin `firmaEntrega`) el `entregaNombre` del cuerpo se descarta y el servicio pone el nombre de la sesión.
router.post('/traslados/:id/despachar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.actas.despachar'), trasladoCicloLimiter, async (req: Request, res: Response) => {
  const id = uuidParam(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'Viaje no encontrado', codigo: 'TRASLADO_NO_ENCONTRADO' }); return; }
  await exigirPropioLogistica('traslado', id.data, await alcanceDe(req));
  const parsed = despacharTrasladoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: 'Datos inválidos: el mensajero es obligatorio', codigo: 'DATOS_INVALIDOS' }); return; }
  const { entregaNombre, ...conSesion } = parsed.data;
  const datos = parsed.data.firmaEntrega ? { ...conSesion, entregaNombre } : conSesion;
  await conIdempotencia(req, res, async () => {
    await exigirDespachoDesdeFlitSinEnlace({ trasladoId: id.data }, await alcanceDe(req));
    const r = await despacharTraslado(id.data, datos, await ctxDe(req));
    await audit(req, { action: 'update', resource: 'flito_logistica_traslado', resourceId: id.data, detail: `Despacho a mensajero ${parsed.data.mensajeroId}` });
    return { body: r };
  }, 'traslados-despachar');
});

const llegadaFlitSchema = z.object({
  firma: z.string().min(1),
  lat: z.string().optional(),
  lng: z.string().optional(),
  ltsDevueltas: z.array(z.string().uuid()).optional(),
  ltsEntregadas: z.array(z.string().uuid()).optional(),
});
const CAMPOS_PROHIBIDOS_LLEGADA = ['receptorNombre', 'receptorDocumento', 'firmante'] as const;

function sinPermiso(res: Response): void {
  res.status(403).json({ error: 'Sin permisos' });
}

// POST /traslados/:id/entregar — guarda en línea según destino (HU #14122).
// Cliente: cédula + `logistica.actas.entregar`. FLIT: `{ firma, lat?, lng? }` + `logistica.actas.firmar_flit`.
// 404 si el viaje no está, antes del 403 de función. Sin `exigirFuncion` de ruta: quien solo firma FLIT
// no puede quedar fuera, y el mensajero (solo `entregar`) no puede entrar a un viaje a FLIT.
// HU #14351 (§6.5): `destinoDeTraslado` va DESPUÉS del alcance. Al proveedor, lo ajeno y lo inexistente son el mismo 403, y la firma de FLIT sigue cerrada (N4).
router.post('/traslados/:id/entregar', soloSinEnlaceOProveedor(), trasladoCicloLimiter, async (req: Request, res: Response) => {
  const id = uuidParam(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'Viaje no encontrado', codigo: 'TRASLADO_NO_ENCONTRADO' }); return; }
  const alcance = await alcanceDe(req);
  await exigirPropioLogistica('traslado', id.data, alcance);
  const destino = await destinoDeTraslado(id.data);
  if (!destino) { res.status(404).json({ error: 'Viaje no encontrado', codigo: 'TRASLADO_NO_ENCONTRADO' }); return; }
  if (destino === 'flit') {
    if (alcance.enlace === 'proveedor' || !(await tieneFuncion(req, 'logistica.actas.firmar_flit'))) { sinPermiso(res); return; }
    const cuerpo = req.body;
    if (cuerpo && typeof cuerpo === 'object' && CAMPOS_PROHIBIDOS_LLEGADA.some((k) => k in cuerpo)) {
      res.status(422).json({ error: 'La llegada a FLIT no admite cédula ni nombre de receptor', codigo: 'DATOS_INVALIDOS' });
      return;
    }
    const parsed = llegadaFlitSchema.safeParse(cuerpo);
    if (!parsed.success) {
      const soloFirma = parsed.error.issues.every((i) => i.path[0] === 'firma');
      if (soloFirma) {
        res.status(422).json({ error: 'La llegada a FLIT requiere la firma de quien recibe', codigo: 'FIRMA_LLEGADA_REQUERIDA' });
        return;
      }
      res.status(422).json({ error: 'Datos inválidos', codigo: 'DATOS_INVALIDOS' });
      return;
    }
    await conIdempotencia(req, res, async () => {
      const r = await firmarLlegadaFlit(id.data, parsed.data, await ctxConPropiedad(req));
      await audit(req, {
        action: 'update', resource: 'flito_logistica_traslado', resourceId: id.data,
        detail: `Llegada a FLIT del viaje ${id.data}`,
      });
      return { body: r };
    }, 'traslados-entregar');
    return;
  }
  if (!(await tieneFuncion(req, 'logistica.actas.entregar'))) { sinPermiso(res); return; }
  const parsed = entregarTrasladoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: 'Datos inválidos: nombre, cédula y firma del receptor son obligatorios', codigo: 'DATOS_INVALIDOS' }); return; }
  await conIdempotencia(req, res, async () => {
    const r = await entregarTraslado(id.data, parsed.data, await ctxConPropiedad(req));
    await auditarCedulaReceptor(req, r.firmaId);
    await audit(req, { action: 'update', resource: 'flito_logistica_traslado', resourceId: id.data, detail: 'Entrega de viaje' });
    return { body: r };
  }, 'traslados-entregar');
});

// POST /traslados/:id/devolucion — todo el viaje. Reusa `logistica.actas.devolver`.
router.post('/traslados/:id/devolucion', soloSinEnlaceOProveedor(), exigirFuncion('logistica.actas.devolver'), trasladoCicloLimiter, async (req: Request, res: Response) => {
  const id = uuidParam(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'Viaje no encontrado', codigo: 'TRASLADO_NO_ENCONTRADO' }); return; }
  await exigirPropioLogistica('traslado', id.data, await alcanceDe(req));
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  await conIdempotencia(req, res, async () => {
    const r = await devolverTraslado(id.data, parsed.data.motivo, await ctxConPropiedad(req));
    await audit(req, { action: 'update', resource: 'flito_logistica_traslado', resourceId: id.data, detail: `Devolución: ${parsed.data.motivo}` });
    return { body: r };
  }, 'traslados-devolucion');
});

// POST /traslados/:id/anular — solo `registrado`. Permiso propio; siembra admin (0284).
router.post('/traslados/:id/anular', soloSinEnlaceOProveedor(), exigirFuncion('logistica.traslado.anular'), trasladoCicloLimiter, async (req: Request, res: Response) => {
  const id = uuidParam(req.params.id);
  if (!id.success) { res.status(404).json({ error: 'Viaje no encontrado', codigo: 'TRASLADO_NO_ENCONTRADO' }); return; }
  await exigirPropioLogistica('traslado', id.data, await alcanceDe(req));
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  await conIdempotencia(req, res, async () => {
    const r = await anularTraslado(id.data, parsed.data.motivo, await ctxDe(req));
    await audit(req, { action: 'update', resource: 'flito_logistica_traslado', resourceId: id.data, detail: `Anulación: ${parsed.data.motivo}` });
    return { body: r };
  }, 'traslados-anular');
});

// POST /cerrar-lote — adaptador (HU #14114): viaje a cliente de las LT clasificadas de la compañía.
const cerrarLoteSchema = z.object({ companiaId: z.number().int().positive() });
router.post('/cerrar-lote', cerradaAlProveedor(), exigirFuncion('logistica.lote.cerrar'), async (req: Request, res: Response) => {
  const parsed = cerrarLoteSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  // HU #13426 (AC3): una compañía solo cierra SU lote; otro id → 403 sin comprobar si existe.
  const a = await alcanceDe(req);
  if (a.enlace !== 'ninguno' && !(a.enlace === 'compania' && a.companiaId === parsed.data.companiaId)) {
    res.status(403).json({ error: 'Sin permisos' });
    return;
  }
  await conIdempotencia(req, res, async () => {
    const r = await cerrarLote(parsed.data.companiaId, await ctxConPropiedad(req));
    await audit(req, { action: 'create', resource: 'flito_logistica_acta', detail: `Acta generada para compañía ${parsed.data.companiaId}: ${r.documentos} documentos` });
    return { body: r };
  }, 'cerrar-lote');
});

// POST /actas/:id/despachar — Operaciones firma la ENTREGA en consola, asigna mensajero y pone las
// LT en 'despachado' (CA-05). La firma de quien entrega es la primera de las dos firmas del acta.
const despacharSchema = z.object({
  mensajeroId: z.number().int().positive(), firmaEntrega: z.string().min(1), entregaNombre: z.string().optional(),
});
// D7 (David Chica, 2026-11-06): el enlace `compania` recibe 403, antes de la función y sin consultar el acta.
router.post('/actas/:id/despachar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.actas.despachar'), async (req: Request, res: Response) => {
  const parsed = despacharSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'La firma de quien entrega es obligatoria' }); return; }
  await exigirPropioLogistica('acta', req.params.id, await alcanceDe(req));
  const r = await ejecutar(res, async () => {
    await exigirDespachoDesdeFlitSinEnlace({ actaId: req.params.id }, await alcanceDe(req)); // N2 (G12, P14)
    return despachar(req.params.id, parsed.data, await ctxDe(req));
  });
  if (r === undefined) return;
  await audit(req, { action: 'update', resource: 'flito_logistica_acta', resourceId: req.params.id, detail: `Despacho a mensajero ${parsed.data.mensajeroId}` });
  res.json(r);
});

// POST /actas/:id/entregar — recepción del acta (RN-03: identidad del receptor). CA-11: mensajero solo la suya.
const entregarSchema = z.object({
  receptorNombre: z.string().trim().min(1), receptorDocumento: z.string().trim().min(1),
  firma: z.string().min(1), foto: z.string().optional(), lat: z.string().optional(), lng: z.string().optional(),
  ltsDevueltas: z.array(z.string().uuid()).optional(), ltsEntregadas: z.array(z.string().uuid()).optional(),
});
router.post('/actas/:id/entregar', exigirFuncion('logistica.actas.entregar'), async (req: Request, res: Response) => {
  const parsed = entregarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  await exigirPropioLogistica('acta', req.params.id, await alcanceDe(req));
  await conIdempotencia(req, res, async () => {
    const r = await entregar(req.params.id, parsed.data, await ctxConPropiedad(req));
    await auditarCedulaReceptor(req, r.firmaId);
    await audit(req, { action: 'update', resource: 'flito_logistica_acta', resourceId: req.params.id, detail: 'Entrega de acta' }); // AC10: sin el nombre del receptor
    return { body: r };
  }, 'actas-entregar');
});

// POST /actas/:id/devolucion — receptor ausente/rechazo; motivo obligatorio (CA-10).
router.post('/actas/:id/devolucion', exigirFuncion('logistica.actas.devolver'), async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'El motivo es obligatorio' }); return; }
  await exigirPropioLogistica('acta', req.params.id, await alcanceDe(req));
  await conIdempotencia(req, res, async () => {
    const r = await registrarDevolucion(req.params.id, parsed.data.motivo, await ctxConPropiedad(req));
    await audit(req, { action: 'update', resource: 'flito_logistica_acta', resourceId: req.params.id, detail: `Devolución: ${parsed.data.motivo}` });
    return { body: r };
  }, 'actas-devolucion');
});

// POST /documentos/:id/reversar — reversa con justificación (RN-08). Solo Operaciones.
const reversarSchema = z.object({ estadoDestino: z.nativeEnum(EstadoDocumentoLogistica), motivo: z.string().trim().min(1) });
router.post('/documentos/:id/reversar', cerradaAlProveedor(), exigirFuncion('logistica.documento.reversar'), async (req: Request, res: Response) => {
  const parsed = reversarSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  await exigirPropioLogistica('documento', req.params.id, await alcanceDe(req));
  const r = await ejecutar(res, async () => reversar(req.params.id, parsed.data.estadoDestino, parsed.data.motivo, await ctxDe(req)));
  if (r === undefined && res.headersSent) return;
  await audit(req, { action: 'update', resource: 'flito_logistica', resourceId: req.params.id, detail: `Reversa a "${parsed.data.estadoDestino}": ${parsed.data.motivo}` });
  res.json({ ok: true });
});

// POST /recogidas/confirmar — confirma la recogida: UN firmante (firma y, si viene, cédula cifrada [P3]) y UNA acta
// de organismo por compañía (HU #14110, ADR-0030 §17.1). Las LT sin trámite llevan la firma y no acta.
// Ni logs ni auditoría llevan nombre, cédula ni firma. Función propia; las LT ajenas exigen `operar_ajenas`.
const recogidaSchema = z.object({
  organismoCodigo: z.string().trim().min(1).max(5),
  documentoIds: z.array(z.string().uuid()).min(1).max(200),
  // [P3] Épica #15021, bloque 2: la cédula es opcional; si viene, el servicio exige 4 dígitos útiles (422).
  firmante: z.object({ nombre: z.string().trim().min(1).max(150), documento: z.string().trim().max(30).optional(), firma: z.string().min(1) }),
  lat: z.string().max(20).optional(), lng: z.string().max(20).optional(),
});
router.post('/recogidas/confirmar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), recogidaConfirmarLimiter, async (req: Request, res: Response) => {
  const parsed = recogidaSchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: 'Datos inválidos: el organismo, las LT, el nombre y la firma del funcionario son obligatorios', codigo: 'DATOS_INVALIDOS' }); return; }
  await exigirPropiosLogistica('documento', parsed.data.documentoIds, await alcanceDe(req)); // §6.4: antes de `LT_NO_ENCONTRADA` y `LT_DE_OTRO_ORGANISMO`
  await conIdempotencia(req, res, async () => {
    const r = await confirmarRecogida(parsed.data, await ctxConPropiedad(req));
    // Solo ids y conteos: sin nombre, cédula ni firma del funcionario.
    await audit(req, { action: 'create', resource: 'flito_logistica_recogida_firmante', detail: `Recogida confirmada ${r.firmanteId}: ${r.actas.length} actas de organismo, ${r.pendientesTramite} LT pendientes de trámite` });
    return { body: r };
  }, 'recogidas/confirmar');
});

// GET /recogidas/mias y /recogidas/:firmanteId — la recogida se consulta aparte de las actas (sin filtros con PII;
// cédula enmascarada ••••1234). Antes de `/:firmanteId` para que `mias` no se tome por un id.
router.get('/recogidas/mias', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), async (req: Request, res: Response) => {
  const r = await ejecutar(res, async () => { const ctx = await ctxConPropiedad(req); return { recogidas: await misRecogidas(ctx), pendientesFirma: await contarPendientesFirma(ctx) }; });
  if (r === undefined) return;
  // Regla 16 (security H-B2): con `operaAjenas` el tercero lee el nombre de los firmantes de su proveedor. Una entrada por
  // lectura, solo si trae filas; `motivo` es varchar(200): el conteo siempre, los ids hasta donde quepan. Falla abierto (bandeja).
  if (req.frontera?.enlace === 'proveedor' && r.recogidas.length > 0) {
    await logPiiAccess(req, { resourceTipo: 'flito_logistica_recogida_firmante', accion: 'read', camposAccedidos: ['nombre', 'documento_ultimos'],
      motivo: `firmantes:${r.recogidas.length}:${r.recogidas.map((x) => x.firmanteId).join(',')}`.slice(0, 200) });
  }
  res.json(r);
});
// GET /recogidas/pendientes-firma — HU #14147: mis LT escaneadas cuya acta de organismo sigue pendiente (se firman con
// POST /recogidas/confirmar). Sin filtros ni placa en la URL; la placa solo sale en la respuesta, nunca en audit/logs.
router.get('/recogidas/pendientes-firma', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), async (req: Request, res: Response) => {
  const r = await ejecutar(res, async () => ltPendientesFirma(await ctxConPropiedad(req)));
  if (r !== undefined) res.json({ pendientes: r });
});
router.get('/recogidas/:firmanteId', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.firmanteId);
  if (!id.success) { res.status(404).json({ error: 'La recogida no existe', codigo: 'RECOGIDA_NO_ENCONTRADA' }); return; }
  const r = await ejecutar(res, async () => recogidaDetalle(id.data, await ctxConPropiedad(req)));
  if (r === undefined) return;
  // HU #14351 (§9): el tercero lee el nombre y los últimos dígitos del funcionario; queda registrado.
  if (req.frontera?.enlace === 'proveedor') await logPiiAccess(req, { resourceTipo: 'flito_logistica_recogida_firmante', accion: 'read', camposAccedidos: ['nombre', 'documento_ultimos'], motivo: `firmante:${id.data}` });
  res.json(r);
});

// POST /recogidas/:firmanteId/documento — cédula COMPLETA del firmante (PII). Función propia, rateLimiter y
// registro de acceso (`logPiiAccess`); el uuid va en `motivo` porque resource_id es integer.
// HU #14351 (§9.5, H5): CERRADA a cualquier enlace, también al proveedor aunque tenga la función — decisión de `security-agent`
// por minimización (Ley 1581): el proveedor ya ve la cédula enmascarada en GET /recogidas/:id. Lo ajeno es 404 igual que lo purgado.
router.post('/recogidas/:firmanteId/documento', soloSinEnlace(), exigirFuncion('logistica.actas.ver_documento_firmante'), revelarDocumentoLimiter, async (req: Request, res: Response) => {
  const id = z.string().uuid().safeParse(req.params.firmanteId);
  if (!id.success) { res.status(404).json({ error: 'El documento del firmante no está disponible' }); return; }
  const alcance = await alcanceDe(req);
  const documento = await ejecutar(res, () => revelarDocumentoFirmante(id.data, alcance));
  if (documento === undefined) return;
  await logPiiAccess(req, {
    resourceTipo: 'flito_logistica_recogida_firmante', accion: 'read', camposAccedidos: ['documento'],
    motivo: `firmante:${id.data}`,
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ documento });
});

export default router;
