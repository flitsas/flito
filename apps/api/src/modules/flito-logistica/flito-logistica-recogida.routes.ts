// Épica #15021 (ADR-0062, bloque 1; diseño §7.1 y §8) — La recogida del día: `/api/flito/logistica/recogida`.
//
// F0 contract-first: cada ruta nace con sus guardas REALES, su Zod y su limitador, y responde 501
// `RECOGIDA_NO_IMPLEMENTADA` hasta que el PR 1a cablee los servicios (pool, envío, devolución, lote, asignación y
// parámetros). Tipos del contrato: `@operaciones/shared-types` (`flito-logistica-recogida.ts`).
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
// Fuera de alcance: 404 en lectura y 403 en escritura, antes de validar el negocio (en el servicio, PR 1a).
// Ninguna query lleva PII (regla 14): los filtros de «Hoy», las llaves de documentos y la placa van en el body.
// PR 1a: `GET /hoy` responde `Cache-Control: no-store`; `POST /envios` va con `Idempotency-Key` (`conIdempotencia`);
// `DELETE /festivos/:fecha` deja `audit()`.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ACCIONES_DOCUMENTOS_RECOGIDA, CODIGO_MOTIVO_REQUERIDO, MAX_ASIGNACIONES_POR_ENVIO,
  MAX_DOCUMENTOS_POR_PETICION_RECOGIDA, MAX_MOTIVO_RECOGIDA, SITUACIONES_HOY, TIPOS_DOCUMENTO_RECOGIDA,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { recogidaLoteLimiter } from './flito-logistica.limitadores.js';

const router = Router();
router.use(authMiddleware);

// ── Respuestas ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Hasta el PR 1a: la ruta existe con su contrato, pero no hace nada. */
export const CODIGO_RECOGIDA_NO_IMPLEMENTADA = 'RECOGIDA_NO_IMPLEMENTADA';

function noImplementada(res: Response): void {
  res.status(501).json({ error: 'La recogida del día aún no está disponible.', codigo: CODIGO_RECOGIDA_NO_IMPLEMENTADA });
}

/** 400 de forma: el primer problema, en una frase, y el campo. */
function responder400(res: Response, error: z.ZodError): void {
  const f = error.issues[0];
  res.status(400).json({ error: f?.message ?? 'Datos no válidos', codigo: 'DATOS_INVALIDOS', campo: f ? f.path.join('.') : '' });
}

function motivoRequerido(res: Response, mensaje: string): void {
  res.status(400).json({ error: mensaje, codigo: CODIGO_MOTIVO_REQUERIDO, campo: 'motivo' });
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

router.get('/hoy', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), (_req: Request, res: Response) => {
  noImplementada(res);
});

// Mismo servicio que `GET /hoy`, con filtros en el body: la UI lo usa con `truncado`.
router.post('/hoy/buscar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), (req: Request, res: Response) => {
  const parsed = filtrosHoySchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

// ── Acciones en lote (§3.7) ─────────────────────────────────────────────────────────────────────────────────────────

router.post('/documentos/acciones', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, (req: Request, res: Response) => {
  const parsed = accionDocumentosSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  if (parsed.data.accion !== 'volver_a_pendientes' && !parsed.data.motivo) {
    motivoRequerido(res, 'Escriba el motivo: es obligatorio para «Lo gestiona el cliente» y «Llega por correo a FLIT».');
    return;
  }
  noImplementada(res);
});

// ── Mensajeros, envío y cambio de mensajero (§3.6, D1, D2) ──────────────────────────────────────────────────────────

router.get('/proveedores/:proveedorId/mensajeros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.proveedorId).success) {
    res.status(404).json({ error: 'El proveedor de logística no existe', codigo: 'PROVEEDOR_NO_ENCONTRADO' });
    return;
  }
  noImplementada(res);
});

router.post('/envios', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, (req: Request, res: Response) => {
  const parsed = envioSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

router.put('/ots/:otId/mensajero', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.asignar'), (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = cambiarMensajeroSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

// ── Devolución (D2) ─────────────────────────────────────────────────────────────────────────────────────────────────

router.post('/devoluciones', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, (req: Request, res: Response) => {
  const parsed = devolucionSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

// «Liberar OT» [OT-ABIERTA]: la misma devolución, con todos los documentos vigentes de la OT y motivo obligatorio.
router.post('/ots/:otId/liberar', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = soloMotivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  if (!parsed.data.motivo) { motivoRequerido(res, 'Escriba el motivo para liberar la OT.'); return; }
  noImplementada(res);
});

// ── Parámetros, festivos, organismos en ruta y cierres históricos ───────────────────────────────────────────────────

router.get('/parametros', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), (_req: Request, res: Response) => {
  noImplementada(res);
});

router.put('/parametros', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), (req: Request, res: Response) => {
  const parsed = parametrosSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

// El año no es PII: puede ir en la query.
router.get('/festivos', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), (req: Request, res: Response) => {
  const parsed = anioQuery.safeParse(req.query);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

router.post('/festivos', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), (req: Request, res: Response) => {
  const parsed = festivoSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

router.delete('/festivos/:fecha', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), (req: Request, res: Response) => {
  if (!esFechaValida(String(req.params.fecha))) { res.status(404).json({ error: 'El festivo no existe', codigo: 'FESTIVO_NO_ENCONTRADO' }); return; }
  noImplementada(res);
});

router.put('/organismos/:codigo/en-ruta', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), (req: Request, res: Response) => {
  if (!organismoCodigo.safeParse(req.params.codigo).success) {
    res.status(404).json({ error: 'El organismo no existe', codigo: 'ORGANISMO_NO_ENCONTRADO' });
    return;
  }
  const parsed = enRutaSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  noImplementada(res);
});

router.post('/cierres-historicos/:tramiteId/reabrir', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.tramiteId).success) {
    res.status(404).json({ error: 'El trámite no tiene un cierre histórico vigente', codigo: 'CIERRE_HISTORICO_NO_ENCONTRADO' });
    return;
  }
  const parsed = soloMotivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  if (!parsed.data.motivo) { motivoRequerido(res, 'Escriba el motivo para reabrir el trámite.'); return; }
  noImplementada(res);
});

export default router;
