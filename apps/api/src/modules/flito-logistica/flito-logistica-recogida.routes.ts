// Épica #15021 (ADR-0062, bloque 1; diseño §7.1 y §8) — La recogida del día: `/api/flito/logistica/recogida`.
//
// La ruta valida (Zod `.strict()`) y traduce a HTTP; la lógica vive en los servicios del módulo (pool, envío, devolución,
// lote, asignación y parámetros). Tipos del contrato: `@operaciones/shared-types` (`flito-logistica-recogida.ts`).
//
// Montaje (app.ts): `conAlcance('logistica', …)`, ANTES del router principal de logística (su `GET /:id` capturaría
// `/recogida`). Express casa el montaje por segmento completo, así que no intercepta las rutas `/recogidas/…` del router
// principal (`/recogidas/confirmar`, `/mias`, `/pendientes-firma`, `/:firmanteId`, `/:firmanteId/documento`).
//
// Guardas (§8). La función va EN LA MISMA LÍNEA del `router.<verbo>`: así la lee el inventario de permisos.
//   · Lectura: `soloSinEnlaceOProveedor()` + `logistica.recogida.ver`. Al proveedor, solo lo de su proveedor (alcance en
//     el servicio, con el mismo filtro que la consola).
//   · Operaciones: `soloSinEnlace()` + `logistica.recogida.operar` (envío, lote, devolución, «Liberar OT», parámetros,
//     festivos, organismos en ruta y reabrir un cierre).
//   · Cambio de mensajero (D2): `soloSinEnlaceOProveedor()` + `logistica.recogida.asignar` (el proveedor, solo sus OT).
// Fuera de alcance: 404 en lectura y 403 en escritura, antes de validar el negocio (en el servicio).
// Ninguna query lleva PII (regla 14): los filtros de «Hoy», las llaves de documentos y la placa van en el body.
// `GET /hoy` responde `Cache-Control: no-store`; `POST /envios` va con `Idempotency-Key` (`conIdempotencia`). Cada
// escritura deja UN `audit()` con conteos e ids: ni placa, ni nombres, ni NIT, ni el texto libre del motivo.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ACCIONES_DOCUMENTOS_RECOGIDA, CODIGO_MOTIVO_REQUERIDO, MAX_ASIGNACIONES_POR_ENVIO,
  MAX_DOCUMENTOS_POR_PETICION_RECOGIDA, MAX_MOTIVO_RECOGIDA, SITUACIONES_HOY, TIPOS_DOCUMENTO_RECOGIDA,
  type DevolucionDto,
} from '@operaciones/shared-types';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { LogisticaError, type LogisticaCtx } from './flito-logistica.base.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { recogidaLoteLimiter } from './flito-logistica.limitadores.js';
import { aplicarAccionDocumentos } from './flito-logistica-recogida.acciones.js';
import { cambiarMensajero, mensajerosDeProveedor } from './flito-logistica-recogida.asignacion.js';
import { devolverDocumentos, liberarOt } from './flito-logistica-recogida.devolucion.js';
import { enviarRecogida } from './flito-logistica-recogida.envio.js';
import { poolHoy } from './flito-logistica-recogida.pool.js';
import {
  borrarFestivo, cambiarOrganismoEnRuta, crearFestivo, guardarParametros, leerParametros, listarFestivos, listarOrganismosRuta,
  reabrirCierreHistorico,
} from './flito-logistica-recogida.service.js';

const router = Router();
router.use(authMiddleware);

// ── Respuestas ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Contexto de las operaciones (sin regla de propiedad de actas: `operaAjenas` no aplica a la recogida). */
async function ctxDe(req: Request): Promise<LogisticaCtx> {
  const { sub, username, role } = req.user!;
  return { userId: sub, username, role, operaAjenas: false, alcance: await alcanceDe(req), req };
}

/** `LogisticaError` → su estado con `{ error, codigo?, detalle? }`. Lo demás sigue al errorHandler (500 sin traza). */
function responderError(res: Response, e: LogisticaError): void {
  res.status(e.status).json({ error: e.message, ...(e.codigo ? { codigo: e.codigo } : {}), ...(e.extra ? { detalle: e.extra } : {}) });
}

async function ejecutar<T>(res: Response, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof LogisticaError) { responderError(res, e); return undefined; }
    throw e;
  }
}

/**
 * Idempotencia del envío (`flito_logistica_idempotencia`, mismo patrón que `flito-logistica.routes.ts`): con
 * `Idempotency-Key`, un doble clic devuelve la misma respuesta 201 sin re-ejecutar. La clave se prefija con el usuario
 * y la ruta (ADR-0030 §10). Un error no se guarda: el reintento vuelve a validar.
 */
async function conIdempotencia(req: Request, res: Response, ruta: string, run: () => Promise<{ status: number; body: unknown }>): Promise<void> {
  const cabecera = req.header('Idempotency-Key') || undefined;
  const key = cabecera ? `${req.user!.sub}:${ruta}:${cabecera}` : undefined;
  if (key) {
    const prev = await buscarIdempotencia(key);
    if (prev) { res.status(prev.status).json(prev.body); return; }
  }
  const r = await ejecutar(res, run);
  if (!r) return;
  if (key) await guardarIdempotencia(key, r.status, r.body);
  res.status(r.status).json(r.body);
}

/** 400 de forma: el primer problema, en una frase, y el campo. */
function responder400(res: Response, error: z.ZodError): void {
  const f = error.issues[0];
  res.status(400).json({ error: f?.message ?? 'Datos no válidos', codigo: 'DATOS_INVALIDOS', campo: f ? f.path.join('.') : '' });
}

function motivoRequerido(res: Response, mensaje: string): void {
  res.status(400).json({ error: mensaje, codigo: CODIGO_MOTIVO_REQUERIDO, campo: 'motivo' });
}

/** Conteos e ids de una devolución, para el `audit()`. */
function resumenDevolucion(titulo: string, r: DevolucionDto): string {
  const liberadas = r.otsLiberadas.length ? `; OT liberadas: ${r.otsLiberadas.join(', ')}` : '';
  const anuladas = r.recogidasAnuladas.length ? `; recogidas anuladas: ${r.recogidasAnuladas.join(', ')}` : '';
  return `${titulo}: ${r.devueltos} documentos${liberadas}${anuladas}`;
}

// ── Esquemas (Zod) ──────────────────────────────────────────────────────────────────────────────────────────────────

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** `AAAA-MM-DD` que existe en el calendario (rechaza 2026-02-30). */
const esFechaValida = (s: string): boolean => {
  if (!RE_FECHA.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const fecha = (etiqueta: string) =>
  z.string({ error: `${etiqueta} es obligatoria` }).refine(esFechaValida, `${etiqueta} debe ser una fecha AAAA-MM-DD válida`);

const uuidParam = z.string().uuid();
/** `organismos_transito_config.codigo` es varchar(5). */
const organismoCodigo = z.string({ error: 'El código del organismo es obligatorio' }).trim()
  .min(1, 'El código del organismo es obligatorio').max(5, 'El código del organismo admite máximo 5 caracteres');

/** `trim`, 1–300; vacío cuenta como ausente (el que lo exige responde `MOTIVO_REQUERIDO`). */
const motivo = z.string({ error: 'El motivo debe ser un texto' }).trim()
  .max(MAX_MOTIVO_RECOGIDA, `El motivo admite máximo ${MAX_MOTIVO_RECOGIDA} caracteres`)
  .optional().transform((m) => (m ? m : undefined));

const llaveDocumento = z.object({
  tramiteId: z.string({ error: 'tramiteId es obligatorio' }).uuid('tramiteId debe ser un identificador válido'),
  tipoDocumento: z.enum(TIPOS_DOCUMENTO_RECOGIDA, { error: 'tipoDocumento debe ser licencia_transito o placa' }),
}).strict();
/** Los duplicados se quitan en el servidor (PR 1a). */
const documentos = z.array(llaveDocumento, { error: 'documentos es obligatorio' })
  .min(1, 'Seleccione al menos un documento')
  .max(MAX_DOCUMENTOS_POR_PETICION_RECOGIDA, `Máximo ${MAX_DOCUMENTOS_POR_PETICION_RECOGIDA} documentos por petición`);

const MAX_LISTA_FILTRO = 500;
const filtrosHoySchema = z.object({
  companiaIds: z.array(z.number().int().positive()).max(MAX_LISTA_FILTRO).optional(),
  pares: z.array(z.object({ organismoCodigo, proveedorLogisticaId: z.string().uuid() }).strict()).max(MAX_LISTA_FILTRO).optional(),
  otIds: z.array(z.string().uuid()).max(MAX_LISTA_FILTRO).optional(),
  organismos: z.array(organismoCodigo).max(MAX_LISTA_FILTRO).optional(),
  tiposDocumento: z.array(z.enum(TIPOS_DOCUMENTO_RECOGIDA)).max(TIPOS_DOCUMENTO_RECOGIDA.length).optional(),
  tramiteCreadoDesde: fecha('tramiteCreadoDesde').optional(),
  tramiteCreadoHasta: fecha('tramiteCreadoHasta').optional(),
  conAlerta: z.boolean().optional(),
  situaciones: z.array(z.enum(SITUACIONES_HOY)).max(SITUACIONES_HOY.length).optional(),
}).strict().refine(
  (f) => !f.tramiteCreadoDesde || !f.tramiteCreadoHasta || f.tramiteCreadoDesde <= f.tramiteCreadoHasta,
  { message: 'tramiteCreadoDesde no puede ser posterior a tramiteCreadoHasta', path: ['tramiteCreadoDesde'] },
);

const accionDocumentosSchema = z.object({
  accion: z.enum(ACCIONES_DOCUMENTOS_RECOGIDA, { error: 'accion debe ser in_house, por_correo o volver_a_pendientes' }),
  documentos,
  motivo,
}).strict();

const mensajeroId = z.number({ error: 'mensajeroId es obligatorio' }).int('mensajeroId debe ser un entero').positive('mensajeroId no es válido');

const envioSchema = z.object({
  documentos,
  asignaciones: z.array(z.object({
    organismoCodigo,
    proveedorLogisticaId: z.string({ error: 'proveedorLogisticaId es obligatorio' }).uuid('proveedorLogisticaId debe ser un identificador válido'),
    mensajeroId,
  }).strict(), { error: 'asignaciones es obligatorio' })
    .min(1, 'Elija el mensajero de cada OT')
    .max(MAX_ASIGNACIONES_POR_ENVIO, `Máximo ${MAX_ASIGNACIONES_POR_ENVIO} OT por envío`),
}).strict().superRefine((c, ctx) => {
  // Cada par organismo × proveedor (una OT del envío) va una sola vez.
  const vistos = new Set<string>();
  c.asignaciones.forEach((a, i) => {
    const par = `${a.organismoCodigo}|${a.proveedorLogisticaId}`;
    if (vistos.has(par)) {
      ctx.addIssue({ code: 'custom', message: 'Cada OT (organismo y proveedor) va una sola vez en asignaciones', path: ['asignaciones', i] });
    }
    vistos.add(par);
  });
});

const cambiarMensajeroSchema = z.object({
  mensajeroId,
  version: z.number({ error: 'version es obligatoria' }).int('version debe ser un entero').min(0, 'version no es válida'),
}).strict();

const devolucionSchema = z.object({ documentos, motivo }).strict();
const soloMotivoSchema = z.object({ motivo }).strict();

/** `smallint` en la BD; el mínimo es la regla (CHECK >= 1). */
const diasAlerta = (etiqueta: string) => z.number({ error: `${etiqueta} es obligatorio` })
  .int(`${etiqueta} debe ser un entero`).min(1, `${etiqueta} debe ser al menos 1`).max(32767, `${etiqueta} no es válido`);
const parametrosSchema = z.object({
  diasAlertaSinRecoger: diasAlerta('diasAlertaSinRecoger'),
  diasAlertaEnFlit: diasAlerta('diasAlertaEnFlit'),
  // `flito_tramites.tipo_tramite` es varchar(60).
  tiposTramiteConPlaca: z.array(z.string().trim().min(1, 'Un tipo de trámite vacío no es válido').max(60, 'Un tipo de trámite admite máximo 60 caracteres'), { error: 'tiposTramiteConPlaca es obligatorio' })
    .max(100, 'Máximo 100 tipos de trámite'),
}).strict();

const anioQuery = z.object({ anio: z.string({ error: 'El año es obligatorio (anio=AAAA)' }).regex(/^\d{4}$/, 'El año debe tener 4 dígitos (AAAA)') });
const festivoSchema = z.object({
  fecha: fecha('La fecha'),
  nombre: z.string({ error: 'El nombre es obligatorio' }).trim().min(1, 'El nombre es obligatorio').max(80, 'El nombre admite máximo 80 caracteres'),
}).strict();
const enRutaSchema = z.object({ enRuta: z.boolean({ error: 'enRuta debe ser true o false' }) }).strict();

// ── «Hoy» ───────────────────────────────────────────────────────────────────────────────────────────────────────────

router.get('/hoy', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  const hoy = await poolHoy({}, await alcanceDe(req));
  res.set('Cache-Control', 'no-store').json(hoy);
});

// Mismo servicio que `GET /hoy`, con filtros en el body: la UI lo usa con `truncado`.
router.post('/hoy/buscar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  const parsed = filtrosHoySchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const hoy = await poolHoy(parsed.data, await alcanceDe(req));
  res.set('Cache-Control', 'no-store').json(hoy);
});

// ── Acciones en lote (§3.7) ─────────────────────────────────────────────────────────────────────────────────────────

router.post('/documentos/acciones', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  const parsed = accionDocumentosSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  if (parsed.data.accion !== 'volver_a_pendientes' && !parsed.data.motivo) {
    motivoRequerido(res, 'Escriba el motivo: es obligatorio para «Lo gestiona el cliente» y «Llega por correo a FLIT».');
    return;
  }
  const r = await ejecutar(res, async () => aplicarAccionDocumentos(parsed.data, await ctxDe(req)));
  if (!r) return;
  await audit(req, {
    action: 'update', resource: 'flito_logistica_recogida',
    detail: `Lote ${parsed.data.accion}: ${r.aplicados} aplicados, ${r.omitidos.length} omitidos de ${parsed.data.documentos.length} pedidos`,
  });
  res.json(r);
});

// ── Mensajeros, envío y cambio de mensajero (§3.6, D1, D2) ──────────────────────────────────────────────────────────

router.get('/proveedores/:proveedorId/mensajeros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.proveedorId).success) {
    res.status(404).json({ error: 'El proveedor de logística no existe', codigo: 'PROVEEDOR_NO_ENCONTRADO' });
    return;
  }
  const r = await ejecutar(res, async () => mensajerosDeProveedor(req.params.proveedorId, await alcanceDe(req)));
  if (r) res.json(r);
});

router.post('/envios', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  const parsed = envioSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  await conIdempotencia(req, res, 'recogida-envios', async () => {
    const r = await enviarRecogida(parsed.data, await ctxDe(req));
    await audit(req, {
      action: 'create', resource: 'flito_logistica_recogida', resourceId: r.recogidaId,
      detail: `Recogida ${r.numero} enviada: ${r.enviados} documentos en ${r.ots.length} OT (${r.ots.map((o) => o.id).join(', ')})`,
    });
    return { status: 201, body: r };
  });
});

router.put('/ots/:otId/mensajero', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.asignar'), async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = cambiarMensajeroSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => cambiarMensajero(req.params.otId, parsed.data, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'update', resource: 'flito_logistica_recogida_ot', resourceId: r.id, detail: `Cambio de mensajero a ${parsed.data.mensajeroId} (versión ${r.version})` });
  res.json(r);
});

// ── Devolución (D2) ─────────────────────────────────────────────────────────────────────────────────────────────────

router.post('/devoluciones', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  const parsed = devolucionSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => devolverDocumentos(parsed.data, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'update', resource: 'flito_logistica_recogida', detail: resumenDevolucion('Devolución a pendientes', r) });
  res.json(r);
});

// «Liberar OT» [OT-ABIERTA]: la misma devolución, con todos los documentos vigentes de la OT y motivo obligatorio.
router.post('/ots/:otId/liberar', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = soloMotivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const motivoLiberar = parsed.data.motivo;
  if (!motivoLiberar) { motivoRequerido(res, 'Escriba el motivo para liberar la OT.'); return; }
  const r = await ejecutar(res, async () => liberarOt(req.params.otId, motivoLiberar, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'update', resource: 'flito_logistica_recogida_ot', resourceId: req.params.otId, detail: resumenDevolucion('Liberar OT', r) });
  res.json(r);
});

// ── Parámetros, festivos, organismos en ruta y cierres históricos ───────────────────────────────────────────────────

router.get('/parametros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  res.json(await leerParametros(undefined, await alcanceDe(req)));
});

router.put('/parametros', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  const parsed = parametrosSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await guardarParametros(parsed.data, await ctxDe(req));
  await audit(req, {
    action: 'update', resource: 'flito_logistica_recogida_parametros',
    detail: `Días de alerta sin recoger ${r.diasAlertaSinRecoger}, en FLIT ${r.diasAlertaEnFlit}; tipos con placa: ${r.tiposTramiteConPlaca.join(', ') || 'ninguno'}`,
  });
  res.json(r);
});

// El año no es PII: puede ir en la query.
router.get('/festivos', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  const parsed = anioQuery.safeParse(req.query);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  res.json(await listarFestivos(Number(parsed.data.anio), await alcanceDe(req)));
});

router.post('/festivos', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  const parsed = festivoSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => crearFestivo(parsed.data, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'create', resource: 'flito_logistica_festivo', resourceId: r.fecha, detail: `Festivo ${r.fecha}` });
  res.status(201).json(r);
});

router.delete('/festivos/:fecha', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  if (!esFechaValida(String(req.params.fecha))) { res.status(404).json({ error: 'El festivo no existe', codigo: 'FESTIVO_NO_ENCONTRADO' }); return; }
  const r = await ejecutar(res, async () => borrarFestivo(String(req.params.fecha)));
  if (!r) return;
  await audit(req, { action: 'delete', resource: 'flito_logistica_festivo', resourceId: r.fecha, detail: `Festivo ${r.fecha} eliminado` });
  res.status(204).end();
});

// La lectura de la pantalla de parámetros (§7.1): organismos activos con su bandera de ruta. Sin PII: códigos y nombres.
router.get('/organismos', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (_req: Request, res: Response) => {
  res.json(await listarOrganismosRuta());
});

router.put('/organismos/:codigo/en-ruta', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  if (!organismoCodigo.safeParse(req.params.codigo).success) {
    res.status(404).json({ error: 'El organismo no existe', codigo: 'ORGANISMO_NO_ENCONTRADO' });
    return;
  }
  const parsed = enRutaSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => cambiarOrganismoEnRuta(String(req.params.codigo).trim(), parsed.data.enRuta));
  if (!r) return;
  await audit(req, { action: 'update', resource: 'organismos_transito_config', resourceId: r.codigo, detail: `En ruta de recogida: ${r.enRuta ? 'sí' : 'no'}` });
  res.json(r);
});

router.post('/cierres-historicos/:tramiteId/reabrir', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.tramiteId).success) {
    res.status(404).json({ error: 'El trámite no tiene un cierre histórico vigente', codigo: 'CIERRE_HISTORICO_NO_ENCONTRADO' });
    return;
  }
  const parsed = soloMotivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const motivoReabrir = parsed.data.motivo;
  if (!motivoReabrir) { motivoRequerido(res, 'Escriba el motivo para reabrir el trámite.'); return; }
  const r = await ejecutar(res, async () => reabrirCierreHistorico(req.params.tramiteId, motivoReabrir, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'update', resource: 'flito_logistica_cierre_historico', resourceId: req.params.tramiteId, detail: 'Cierre histórico reabierto' });
  res.json(r);
});

export default router;
