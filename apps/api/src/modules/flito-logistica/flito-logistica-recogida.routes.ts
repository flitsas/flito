// Épica #15021 (ADR-0062, bloque 1; diseño §7.1 y §8) — La recogida del día: `/api/flito/logistica/recogida`.
// Bloque 2 (la ruta del mensajero; delta docs/diseno/epica-15021-bloque2-ruta-delta.md, §2 y §7): marcar, extras, cierre
// de la OT, novedades y avance de la OT, al final del archivo (servicios `.ruta.ts`, `.extras.ts`, `.cierre.ts` y
// `.novedades.ts`).
// Épica #15055, B2 (ADR-0064): el muro de la cuenta (buscar, agregar y quitar), tras el bloque 2 (servicio `.muro.ts`).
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
//   · Bloque 2, escrituras del mensajero (marcar y cerrar): `soloSinEnlaceOProveedor()` + `logistica.recogida.confirmar`
//     (la de «Recoger licencias»); el extra, `logistica.documento.escanear` (la del escaneo). Las tres con
//     `Idempotency-Key`. Resolver una novedad es de Operaciones: `soloSinEnlace()` + `logistica.recogida.operar`.
//   · Muro de la cuenta: `soloSinEnlace()` también en la lectura, porque cruza compañías.
// Fuera de alcance: 404 en lectura y 403 en escritura, antes de validar el negocio (en el servicio).
// Ninguna query lleva PII (regla 14): los filtros de «Hoy», las llaves de documentos y la placa van en el body.
// `GET /hoy` responde `Cache-Control: no-store`; `POST /envios` va con `Idempotency-Key` (`conIdempotencia`). Cada
// escritura deja UN `audit()` con conteos e ids: ni placa, ni nombres, ni NIT, ni el texto libre del motivo.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ACCIONES_DOCUMENTOS_RECOGIDA, CODIGO_MOTIVO_REQUERIDO, FILTROS_MURO_CUENTA, MAX_ASIGNACIONES_POR_ENVIO, MAX_CAMBIOS_A_FLIT,
  MAX_DOCUMENTOS_POR_PETICION_RECOGIDA, MAX_MOTIVO_RECOGIDA, MAX_NOMBRE_FIRMANTE_CIERRE, MIN_NOMBRE_FIRMANTE_CIERRE,
  RE_PLACA_EXTRA, RESOLUCIONES_MANUALES_NOVEDAD, RESULTADOS_MARCA_ITEM, SITUACIONES_HOY, RE_CLAVE_DOCUMENTO,
  VENTANAS_MURO_DIAS, type DevolucionDto, type ErrorMuroDto,
} from '@operaciones/shared-types';
import { audit } from '../../shared/middleware/audit.js';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlace, soloSinEnlaceOProveedor } from '../../shared/middleware/frontera-enlace.js';
import { LogisticaError, type LogisticaCtx } from './flito-logistica.base.js';
import { escanearSchema } from './flito-logistica.escaneo-cuerpo.js';
import { buscarIdempotencia, guardarIdempotencia } from './flito-logistica.idempotencia.js';
import { escanearLimiter, recogidaConfirmarLimiter, recogidaLoteLimiter, recogidaRutaLimiter } from './flito-logistica.limitadores.js';
import { FUNCION_OPERAR_AJENAS } from './flito-logistica.mensajeros.js';
import { aplicarAccionDocumentos } from './flito-logistica-recogida.acciones.js';
import { cambiarMensajero, mensajerosDeProveedor } from './flito-logistica-recogida.asignacion.js';
import { devolverDocumentos, liberarOt } from './flito-logistica-recogida.devolucion.js';
import { enviarRecogida } from './flito-logistica-recogida.envio.js';
import { poolHoy } from './flito-logistica-recogida.pool.js';
import { cerrarOt } from './flito-logistica-recogida.cierre.js';
import { DocumentoYaRecogidoError, ErrorRutaRecogida } from './flito-logistica-recogida.errors.js';
import { agregarExtra } from './flito-logistica-recogida.extras.js';
import { agregarACuenta, muroCuenta, quitarDeCuenta } from './flito-logistica-recogida.muro.js';
import { listarNovedades, resolverNovedad } from './flito-logistica-recogida.novedades.js';
import { itemsDeOt, marcarItem, type ResultadoRuta } from './flito-logistica-recogida.ruta.js';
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
  tipoDocumento: z.string({ error: 'tipoDocumento es obligatorio' }).regex(RE_CLAVE_DOCUMENTO, 'tipoDocumento debe ser la clave de un documento del catálogo'),
}).strict();
/** Los duplicados se quitan en el servidor (PR 1a). */
const documentos = z.array(llaveDocumento, { error: 'documentos es obligatorio' })
  .min(1, 'Seleccione al menos un documento')
  .max(MAX_DOCUMENTOS_POR_PETICION_RECOGIDA, `Máximo ${MAX_DOCUMENTOS_POR_PETICION_RECOGIDA} documentos por petición`);

const MAX_LISTA_FILTRO = 500;
/** Un filtro por clave del catálogo (ADR-0063): decenas de entradas como mucho. */
const MAX_TIPOS_DOCUMENTO_FILTRO = 50;
const filtrosHoySchema = z.object({
  companiaIds: z.array(z.number().int().positive()).max(MAX_LISTA_FILTRO).optional(),
  pares: z.array(z.object({ organismoCodigo, proveedorLogisticaId: z.string().uuid() }).strict()).max(MAX_LISTA_FILTRO).optional(),
  otIds: z.array(z.string().uuid()).max(MAX_LISTA_FILTRO).optional(),
  organismos: z.array(organismoCodigo).max(MAX_LISTA_FILTRO).optional(),
  tiposDocumento: z.array(z.string().regex(RE_CLAVE_DOCUMENTO, 'tiposDocumento lleva claves de documentos del catálogo')).max(MAX_TIPOS_DOCUMENTO_FILTRO).optional(),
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
  // Deprecado (ADR-0063 §Reglas 5, B1b): se ACEPTA y se IGNORA para que una web vieja no reciba 400 en la ventana de
  // despliegue. No se escribe. Se retira junto con la columna.
  tiposTramiteConPlaca: z.array(z.string().max(60)).max(100).optional(),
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
    detail: `Días de alerta sin recoger ${r.diasAlertaSinRecoger}, en FLIT ${r.diasAlertaEnFlit}`,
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

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Bloque 2 — La ruta del mensajero (delta §2 y §7). Cada ruta con sus guardas, su Zod y su limitador. Las tres escrituras
// del mensajero llevan `Idempotency-Key`: la clave (usuario, ruta e id) viaja al servicio, que toma su candado consultivo
// y solo guarda un 2xx bajo ella en la misma transacción (G8, R3). Sus errores llevan solo ids (`ErrorRutaDto`).
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** El mensajero: `operaAjenas` con la función de operar ajenas (consulta sin registrar intentos, R9). */
async function ctxRuta(req: Request): Promise<LogisticaCtx> {
  const ctx = await ctxDe(req);
  return { ...ctx, operaAjenas: (await funcionesConcedidas(req, [FUNCION_OPERAR_AJENAS])).has(FUNCION_OPERAR_AJENAS) };
}

/** La clave de idempotencia de una escritura del mensajero (ADR-0030 §10), o null sin cabecera. */
function claveRuta(req: Request, ruta: string): string | null {
  const cabecera = req.header('Idempotency-Key');
  return cabecera ? `${req.user!.sub}:${ruta}:${cabecera}` : null;
}

/** `ErrorRutaDto`: `{ error, codigo, otId, itemId? }`, solo ids en la raíz (decisión del equipo sobre el F0). */
function responderErrorRuta(res: Response, e: ErrorRutaRecogida): void {
  res.status(e.status).json({ error: e.message, codigo: e.codigo, otId: e.otId, ...(e.itemId ? { itemId: e.itemId } : {}) });
}

/** Escritura del mensajero: la réplica no vuelve a auditar; `AlcanceAjenoError` y lo demás siguen al errorHandler. */
async function escrituraRuta<T>(
  res: Response, fn: () => Promise<ResultadoRuta<T>>, auditar: (r: T) => Promise<void>,
  auditarError?: (e: ErrorRutaRecogida) => Promise<void>,
): Promise<void> {
  let r: ResultadoRuta<T>;
  try {
    r = await fn();
  } catch (e) {
    // Un error de la ruta puede llegar DESPUÉS de confirmar lo escrito (la novedad de `DOCUMENTO_YA_RECOGIDO`): se audita.
    if (e instanceof ErrorRutaRecogida) { await auditarError?.(e); responderErrorRuta(res, e); return; }
    if (e instanceof LogisticaError) { responderError(res, e); return; }
    throw e;
  }
  if (!r.replica) await auditar(r.body);
  res.status(r.status).json(r.body);
}

// ── Bloque 2: esquemas (Zod) y, tras ellos, las rutas (sin separador propio: el generador del OpenAPI toma como
// descripción de una ruta TODOS los comentarios que la preceden) ──────────────────────────────────────────────────────

/** `trim`, hasta 300; vacía cuenta como ausente (una nota en blanco no tumba un cierre que esperaba en la cola). */
const nota = (campo: string) => z.string({ error: `${campo} debe ser un texto` }).trim()
  .max(MAX_MOTIVO_RECOGIDA, `${campo} admite máximo ${MAX_MOTIVO_RECOGIDA} caracteres`)
  .optional().transform((n) => (n ? n : undefined));

/**
 * El cuerpo de `/escanear`, tal cual (`EscaneoCuerpo`), sin `dejarPendiente`: en la ruta, la LT sin trámite queda
 * pendiente sola (extra `pendiente_tramite`), y dejarla pendiente a mano exige otra función, solo de Operaciones.
 */
const escaneoEnRuta = escanearSchema.refine((e) => !e.dejarPendiente, {
  message: 'dejarPendiente no aplica en la ruta: la licencia sin trámite queda pendiente sola', path: ['dejarPendiente'],
});

const marcarItemSchema = z.object({
  resultado: z.enum(RESULTADOS_MARCA_ITEM, { error: 'resultado debe ser recogido o no_estaba' }),
  escaneo: escaneoEnRuta.optional(),
  // Mismos límites que el número de sustrato del ingreso manual de `/escanear`.
  numeroLt: z.string({ error: 'numeroLt debe ser un texto' }).trim().min(1, 'numeroLt no puede ir vacío')
    .max(40, 'numeroLt admite máximo 40 caracteres').optional(),
}).strict();

/** [P6] La placa del extra a mano: `trim` y mayúsculas antes del patrón. */
const placaExtra = z.string({ error: 'placa debe ser un texto' }).trim().toUpperCase()
  .regex(RE_PLACA_EXTRA, 'La placa debe tener de 5 a 7 letras o números, sin espacios ni guiones');

/** `ExtraCuerpo`: el escaneo o la placa, uno de los dos (400 sin ninguno o con los dos). */
const extraSchema = z.object({ escaneo: escaneoEnRuta.optional(), placa: placaExtra.optional() }).strict()
  .refine((c) => (c.escaneo === undefined) !== (c.placa === undefined), { message: 'Envíe el escaneo de la licencia o la placa, uno de los dos' });

/** [P3] Quien firma en el organismo: sin cédula; el nombre, sin dígitos (la regla de la UI, repetida aquí). */
const firmanteCierreSchema = z.object({
  nombre: z.string({ error: 'El nombre de quien firma es obligatorio' }).trim()
    .min(MIN_NOMBRE_FIRMANTE_CIERRE, `El nombre de quien firma debe tener al menos ${MIN_NOMBRE_FIRMANTE_CIERRE} caracteres`)
    .max(MAX_NOMBRE_FIRMANTE_CIERRE, `El nombre de quien firma admite máximo ${MAX_NOMBRE_FIRMANTE_CIERRE} caracteres`)
    .regex(/^\D*$/, 'El nombre de quien firma no lleva números'),
  // La validación de la imagen y su cifrado son los de hoy (`registrarFirmanteYActasOrganismo`, en el servicio).
  firma: z.string({ error: 'La firma es obligatoria' }).min(1, 'La firma es obligatoria'),
}).strict();

const cambioAFlitSchema = z.object({
  companiaId: z.number({ error: 'companiaId es obligatorio' }).int('companiaId debe ser un entero').positive('companiaId no es válido'),
  motivoLlegadaId: z.string({ error: 'motivoLlegadaId es obligatorio' }).uuid('motivoLlegadaId debe ser un identificador válido'),
  motivoNota: nota('motivoNota'),
}).strict();

const cerrarOtSchema = z.object({
  firmante: firmanteCierreSchema.optional(),
  cambiosAFlit: z.array(cambioAFlitSchema, { error: 'cambiosAFlit es obligatorio (puede ir vacío)' })
    .max(MAX_CAMBIOS_A_FLIT, `Máximo ${MAX_CAMBIOS_A_FLIT} compañías a FLIT por cierre`),
  pendientesComoNoEstaba: z.boolean({ error: 'pendientesComoNoEstaba debe ser true o false' }),
  lat: z.number({ error: 'lat debe ser un número' }).min(-90, 'lat no es válida').max(90, 'lat no es válida').optional(),
  lng: z.number({ error: 'lng debe ser un número' }).min(-180, 'lng no es válida').max(180, 'lng no es válida').optional(),
}).strict().superRefine((c, ctx) => {
  // Cada compañía una sola vez en `cambiosAFlit`.
  const vistas = new Set<number>();
  c.cambiosAFlit.forEach((cambio, i) => {
    if (vistas.has(cambio.companiaId)) {
      ctx.addIssue({ code: 'custom', message: 'Cada compañía va una sola vez en cambiosAFlit', path: ['cambiosAFlit', i, 'companiaId'] });
    }
    vistas.add(cambio.companiaId);
  });
});

/** [P4] Solo las resoluciones manuales; la matriz por tipo (`RESOLUCIONES_POR_TIPO_NOVEDAD`) la aplica el servicio (422). */
const resolverNovedadSchema = z.object({
  resolucion: z.enum(RESOLUCIONES_MANUALES_NOVEDAD, { error: 'resolucion debe ser sin_accion, descartado o devuelto' }),
  nota: nota('nota'),
}).strict();

// «La recogí» / «No estaba» de un documento de la parada (G1). Por ítem, sin lote [D-UX-1]. [P2] `esperado → recogido |
// no_estaba` y `recogido ↔ no_estaba` mientras la OT no esté cerrada; marcar lo mismo dos veces es un 200 sin cambios.
// `Idempotency-Key`: solo un 2xx queda bajo la clave (G8), así «Reintentar» con la misma clave vuelve a ejecutar.
// 409 `OT_REASIGNADA` (403 a quien no es mensajero del proveedor de la OT), `OT_CERRADA`, `OT_LIBERADA`, `ITEM_DEVUELTO`,
// `ITEM_REUBICADO` y `DOCUMENTO_YA_RECOGIDO` (deja confirmada la novedad `duplicado` para Operaciones; el ítem no cambia),
// con cuerpo `ErrorRutaDto` (solo ids). Responde `ItemParadaDto`.
router.post('/items/:itemId/marcar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), recogidaRutaLimiter, async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.itemId).success) { res.status(404).json({ error: 'El documento no está en la ruta', codigo: 'ITEM_NO_ENCONTRADO' }); return; }
  const parsed = marcarItemSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const itemId = req.params.itemId;
  await escrituraRuta(res, async () => marcarItem(itemId, parsed.data, await ctxRuta(req), claveRuta(req, `recogida-marcar:${itemId}`)),
    (r) => audit(req, { action: 'update', resource: 'flito_logistica_recogida_item', resourceId: itemId, detail: `Ítem ${itemId} marcado: ${r.estado}` }),
    async (e) => {
      if (!(e instanceof DocumentoYaRecogidoError) || !e.novedadCreadaId) return;
      await audit(req, { action: 'create', resource: 'flito_logistica_recogida_novedad', resourceId: e.novedadCreadaId, detail: `Novedad duplicado al marcar el ítem ${itemId}` });
    });
});

// Extra del mensajero (G2, decisión 6): un documento que no venía en la OT, con el escaneo de la licencia o, a mano, solo
// la placa [P6] (en el body, regla 14). Resultado `enlazado`, `reubicado`, `pendiente_tramite` o `duplicado`, con
// `previo` (de dónde venía). Limitador del escaneo. `Idempotency-Key` (solo 2xx bajo la clave, G8). 400 sin escaneo ni
// placa; 409 `OT_REASIGNADA`, `OT_CERRADA` y `OT_LIBERADA`. Responde `ExtraResultadoDto`.
router.post('/ots/:otId/extras', soloSinEnlaceOProveedor(), exigirFuncion('logistica.documento.escanear'), escanearLimiter, async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = extraSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const otId = req.params.otId;
  await escrituraRuta(res, async () => agregarExtra(otId, parsed.data, await ctxRuta(req), claveRuta(req, `recogida-extras:${otId}`)),
    (r) => audit(req, {
      action: 'create', resource: 'flito_logistica_recogida_ot', resourceId: otId,
      detail: `Extra en la OT ${otId}: ${r.resultado}${r.item ? ` (ítem ${r.item.itemId})` : ''}${r.novedadId ? ` (novedad ${r.novedadId})` : ''}`,
    }));
});

// Cierre de la parada (G4). [P3] Firma de quien entrega en el organismo, obligatoria si hay algún recogido (400
// `FIRMA_REQUERIDA`), sin cédula. `cambiosAFlit` lleva SOLO las compañías que el mensajero pasó a FLIT: el servidor arma
// los lotes con el defecto VIGENTE de cada compañía, así el cierre en cola no falla por el destino. `Idempotency-Key`
// (solo 2xx bajo la clave, G8): con la misma clave, la réplica del 200; con otra, 409 `OT_CERRADA`. 409
// `ITEMS_SIN_MARCAR`, `OT_REASIGNADA` y `OT_LIBERADA`; 422 `MOTIVO_LLEGADA_INVALIDO`. Responde `CierreOtDto`.
router.post('/ots/:otId/cerrar', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.confirmar'), recogidaConfirmarLimiter, async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  const parsed = cerrarOtSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const otId = req.params.otId;
  // Solo ids y conteos: sin el nombre ni la firma de quien entrega en el organismo.
  await escrituraRuta(res, async () => cerrarOt(otId, parsed.data, await ctxRuta(req), claveRuta(req, `recogida-cerrar:${otId}`)),
    (r) => audit(req, {
      action: 'update', resource: 'flito_logistica_recogida_ot', resourceId: otId,
      detail: `OT ${otId} cerrada: ${r.recogidos} recogidos, ${r.noEstaba} no estaban, ${r.lotes.length} lotes (${r.lotes.map((l) => l.trasladoId ?? 'sin tramo').join(', ')})`,
    }));
});

// «Novedades de la ruta» en «Hoy» (G5): TODAS las abiertas, la más vieja primero, sin filtro de fecha [P10]. Al
// proveedor, solo las de OT de su proveedor. Sin datos del titular (sin `logPiiAccess`). `no-store`. Responde
// `NovedadRecogidaDto[]`.
router.get('/novedades', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  res.json(await listarNovedades(await alcanceDe(req)));
});

// Operaciones resuelve una novedad (G5): solo registra; no mueve documentos ni crea tramos. [P4] Resoluciones por tipo;
// fuera de ellas, 422 `RESOLUCION_NO_PERMITIDA`. 409 si ya está resuelta. La `nota` queda en `nota_resolucion`.
// Responde `NovedadRecogidaDto`.
router.post('/novedades/:id/resolver', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.id).success) { res.status(404).json({ error: 'La novedad no existe', codigo: 'NOVEDAD_NO_ENCONTRADA' }); return; }
  const parsed = resolverNovedadSchema.safeParse(req.body);
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => resolverNovedad(req.params.id, parsed.data, await ctxDe(req)));
  if (!r) return;
  // Sin el texto libre de la nota (puede llevar datos personales): solo el id y la resolución.
  await audit(req, { action: 'update', resource: 'flito_logistica_recogida_novedad', resourceId: r.id, detail: `Novedad ${r.id} resuelta: ${parsed.data.resolucion}` });
  res.json(r);
});

// «Ver documentos» de una OT en «Hoy» (G9) [P11]: el estado de cada documento vivo (recogido, no estaba, por marcar o
// agregado por el mensajero). Solo un uuid en el path; al proveedor, solo OT de su proveedor (404 si no es suya).
// `no-store`. Responde `ItemOtDto[]`.
router.get('/ots/:otId/items', soloSinEnlaceOProveedor(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  if (!uuidParam.safeParse(req.params.otId).success) { res.status(404).json({ error: 'La OT no existe', codigo: 'OT_NO_ENCONTRADA' }); return; }
  res.set('Cache-Control', 'no-store');
  const r = await ejecutar(res, async () => itemsDeOt(req.params.otId, await alcanceDe(req)));
  if (r) res.json(r);
});

// ── Épica #15055, B2 (ADR-0064): el muro de la cuenta. Esquemas (Zod) y, tras ellos, las rutas ──────────────────────────

const buscarMuroSchema = z.object({
  filtro: z.enum(FILTROS_MURO_CUENTA, { error: `filtro debe ser uno de: ${FILTROS_MURO_CUENTA.join(', ')}` }).default('todos'),
  ventanaDias: z.literal(VENTANAS_MURO_DIAS, { error: `ventanaDias debe ser uno de: ${VENTANAS_MURO_DIAS.join(', ')}` }).default(30),
  placa: placaExtra.optional(),
  pagina: z.number({ error: 'pagina debe ser un número' }).int('pagina debe ser un entero').min(1, 'pagina empieza en 1').default(1),
}).strict();

const agregarMuroSchema = z.object({
  // Ausente, vacía o solo espacios pasa el esquema: la ruta responde `PLACA_REQUERIDA`.
  placa: z.string({ error: 'placa debe ser un texto' }).trim().toUpperCase()
    .refine((p) => p === '' || RE_PLACA_EXTRA.test(p), 'La placa debe tener de 5 a 7 letras o números, sin espacios ni guiones').optional(),
  tramiteId: z.string({ error: 'tramiteId debe ser un texto' }).uuid('tramiteId debe ser un identificador válido').optional(),
}).strict();

const quitarMuroSchema = z.object({
  tramiteId: z.string({ error: 'tramiteId es obligatorio' }).uuid('tramiteId debe ser un identificador válido'),
}).strict();

// El muro de la cuenta: trámites Entregado y Aprobado, con «En la cuenta» calculado y el motivo de los que no entran. Con
// `placa` (en el body, regla 14) se ignora la ventana de días. Páginas de 50. Sin datos del titular (sin `logPiiAccess`).
// `no-store`. Responde `MuroCuentaDto`.
router.post('/muro/buscar', soloSinEnlace(), exigirFuncion('logistica.recogida.ver'), async (req: Request, res: Response) => {
  const parsed = buscarMuroSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  res.set('Cache-Control', 'no-store');
  // ADR-0065 R38: `viajesAdicionales` solo con `logistica.viajes.ver` (batch en `.muro.ts`).
  const puedeVerViajes = (await funcionesConcedidas(req, ['logistica.viajes.ver'])).has('logistica.viajes.ver');
  const r = await ejecutar(res, async () => muroCuenta(parsed.data, { puedeVerViajes }));
  if (r) res.json(r);
});

// «Agregar a la cuenta» por placa (en el body, regla 14). 201 `agregada` o 200 `ya_entra`, sin duplicar. 400
// `PLACA_REQUERIDA`; 404 `SIN_TRAMITE`; 409 `VARIOS_TRAMITES` con los candidatos en `detalle` (se repite con el
// `tramiteId` elegido); 422 `NO_AGREGABLE` con el motivo. Responde `AgregarACuentaDto`.
router.post('/muro/agregar', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  const parsed = agregarMuroSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const { placa, tramiteId } = parsed.data;
  if (!placa) {
    res.status(400).json({ error: 'Escriba la placa.', codigo: 'PLACA_REQUERIDA', campo: 'placa' } satisfies ErrorMuroDto);
    return;
  }
  const r = await ejecutar(res, async () => agregarACuenta(placa, tramiteId, await ctxDe(req)));
  if (!r) return;
  if (r.resultado === 'ya_entra') { res.json(r); return; }
  await audit(req, { action: 'create', resource: 'flito_logistica_cuenta', resourceId: r.fila.tramiteId, detail: 'Agregado a la cuenta de logística: 1 trámite' });
  res.status(201).json(r);
});

// «Quitar de la cuenta»: el trámite vuelve a la regla de su compañía. 404 `NO_AGREGADA` sin un agregado vivo; 409
// `EN_RECOGIDA` si sus documentos ya salieron a recogida y, si no, 409 `CON_VIAJES_ADICIONALES` si tiene viajes adicionales
// (ADR-0065, R22). Responde `QuitarDeCuentaDto`.
router.post('/muro/quitar', soloSinEnlace(), exigirFuncion('logistica.recogida.operar'), recogidaLoteLimiter, async (req: Request, res: Response) => {
  const parsed = quitarMuroSchema.safeParse(req.body ?? {});
  if (!parsed.success) { responder400(res, parsed.error); return; }
  const r = await ejecutar(res, async () => quitarDeCuenta(parsed.data.tramiteId, await ctxDe(req)));
  if (!r) return;
  await audit(req, { action: 'delete', resource: 'flito_logistica_cuenta', resourceId: parsed.data.tramiteId, detail: 'Quitado de la cuenta de logística: 1 trámite' });
  res.json(r);
});

export default router;
