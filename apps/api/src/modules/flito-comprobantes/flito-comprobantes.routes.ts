// Comprobantes universales (HTTP) — Épica #12245, Feature #12605 (HU #12611) y Feature #12606
// (HU #12629) y F3 (HU #12654). Montado en /api/flito/comprobantes. Nueve rutas, cada una con su función del motor de
// permisos (el módulo nace reconducido: ninguna guarda `requireRole`). Errores `ErrorComprobanteDto`
// (`ComprobanteError.cuerpo()`); `Cache-Control: no-store` en el detalle, el archivo, los candidatos
// y el buscador (llaves de vehículo y URL prefirmada).
//
// F2 (0201): `POST /tramites/buscar` por BODY (la llave no va en la URL ni en los logs de acceso),
// `POST /:id/aplicar` (adjuntar documentación; pagos de SOAT/impuesto/derecho vía sus dueños, HU #12630; fila documental de los honorarios, HU #12631) y
// `POST /:id/descartar`. F3 (0202, HU #12654): `POST /:id/diferencia/aceptar` (constancia con motivo;
// no toca dinero ni el sello; permitido con el trámite liquidado). HU #13903: `POST /:id/desaplicar` y
// `POST /:id/reemplazar` (flito-comprobantes.desaplicar.ts).

import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { z } from 'zod';
import {
  ASOCIACIONES_COMPROBANTE, CARGA_MASIVA_ARCHIVOS_POR_PETICION, CARGA_MASIVA_MAX_BYTES_ARCHIVO, CodigoErrorComprobante,
  CONCEPTOS_COSTO, ESTADOS_COMPROBANTE, MOTIVOS_PENDIENTE_COMPROBANTE, ORIGEN_CARGA_COMPROBANTE, type AsociacionComprobante, type ConceptoCosto,
  type EstadoComprobante, type MotivoPendienteComprobante,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion, funcionesConcedidas } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { alcanceDe, soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { comprobantesCargaLimiter, comprobantesMasivoLimiter, comprobantesReleerLimiter, comprobantesTramitesLimiter } from '../../shared/middleware/rateLimiter.js';
import { esUuid } from '../../shared/utils/uuid.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { cargarLote, type ArchivoCargado } from './flito-comprobantes.carga.js';
import { ComprobanteError, detalle, listar, normalizarLlave, urlArchivo, type ComprobanteCtx } from './flito-comprobantes.service.js';
import { releer } from './flito-comprobantes.relectura.js';
import { comprobanteDeMovimiento } from '../flito-bolsas/flito-bolsas.movimiento-extras.js';
import { buscarTramites } from './flito-comprobantes.resolucion.js';
import { aceptarDiferencia, aplicarConCausas, descartar, motivoSchema } from './flito-comprobantes.aplicar.js';
import { aplicarMasivo, aplicarMasivoSchema, descartarMasivo, descartarMasivoSchema } from './flito-comprobantes.masivo.js';
import { desaplicar, reemplazar, visibleEnAlcance } from './flito-comprobantes.desaplicar.js';
import { previewReclasificar, reclasificar, reclasificarSchema } from './flito-comprobantes.reclasificar.js';

export { aplicarSchema } from './flito-comprobantes.aplicar.js';

const router = Router();
router.use(authMiddleware);

/** Bug #15217: «qué falta» y los trámites sugeridos son para quien puede aplicar. Es una sonda: no registra intento denegado. */
const FN_APLICAR = 'comprobantes.comprobante.aplicar';
const puedeAplicar = async (req: Request): Promise<boolean> => (await funcionesConcedidas(req, [FN_APLICAR])).has(FN_APLICAR);

const ctxDe = (user: { sub: number; username: string; role: string }): ComprobanteCtx => ({ userId: user.sub, username: user.username, role: user.role });

/**
 * `:id` sin forma de uuid → 404 `no_encontrado` (AC9): antes llegaba a la base y moría en 22P02 como
 * 500. Es la misma regla que la columna `uuid` acepta (`esUuid`), no una regex propia.
 */
function exigirIdUuid(req: Request, res: Response, next: () => void): void {
  if (!esUuid(req.params.id)) { res.status(404).json({ error: 'El comprobante no existe', codigo: CodigoErrorComprobante.NO_ENCONTRADO }); return; }
  next();
}

// ── Carga: 1..5 archivos por envío, 15 MiB cada uno, sin ZIP ─────────────────────────────────────
// Sin `fileFilter` por MIME: el tipo que decide es la CABECERA real, que lee `cargarLote` archivo a
// archivo (un `.pdf` que no empieza por %PDF va a `fallidos`, no tumba el envío entero). Multer solo
// pone los topes de cantidad y peso, que sí son del envío y sí son 400.
const upload = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARGA_MASIVA_MAX_BYTES_ARCHIVO, files: CARGA_MASIVA_ARCHIVOS_POR_PETICION },
});
/** Motivos de multer traducidos, sin eco del nombre ni del MIME que mandó el cliente. */
const MOTIVO_MULTER: Record<string, string> = {
  LIMIT_FILE_SIZE: 'Un archivo supera los 15 MB',
  LIMIT_FILE_COUNT: `Máximo ${CARGA_MASIVA_ARCHIVOS_POR_PETICION} archivos por envío`,
  LIMIT_UNEXPECTED_FILE: 'Los archivos van en el campo "archivos"',
};
/** Envuelve a multer para que sus rechazos salgan como 400 con `codigo` y no como el 500 genérico. */
function recibirArchivos(req: Request, res: Response, next: (e?: unknown) => void): void {
  upload.array('archivos', CARGA_MASIVA_ARCHIVOS_POR_PETICION)(req, res, (err: unknown) => {
    if (err) {
      const motivo = err instanceof multer.MulterError ? MOTIVO_MULTER[err.code] : undefined;
      res.status(400).json({ error: motivo ?? 'Archivo inválido', codigo: CodigoErrorComprobante.ARCHIVO_INVALIDO });
      return;
    }
    next();
  });
}

const aArchivo = (f: Express.Multer.File): ArchivoCargado => ({ originalname: f.originalname, mimetype: f.mimetype, buffer: f.buffer, size: f.size });

export const cargaSchema = z.object({ loteId: z.string().guid() });

// El limitador va DELANTE de multer (AC9): un exceso se frena antes de leer 75 MB de cuerpo.
// HU #13426 (P-2): toda escritura de Comprobantes (conciliación interna de FLIT) → cerrada a enlaces.
router.post('/', soloSinEnlace(), exigirFuncion('comprobantes.lote.cargar'), comprobantesCargaLimiter, recibirArchivos, async (req: Request, res: Response) => {
  const parsed = cargaSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'loteId inválido', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) { res.status(400).json({ error: 'No se adjuntó ningún archivo', codigo: CodigoErrorComprobante.ARCHIVO_INVALIDO }); return; }
  try {
    const resultado = await cargarLote(files.map(aArchivo), parsed.data.loteId, ctxDe(req.user!));
    await audit(req, { action: 'upload', resource: 'flito_comprobante_lote', resourceId: parsed.data.loteId,
      detail: `Envío de ${files.length} archivo(s): ${resultado.documentos} documento(s), ${resultado.pendientes.length} pendiente(s), ${resultado.duplicados.length} duplicado(s), ${resultado.fallidos.length} fallido(s).` });
    res.json(resultado);
  } catch (e) { handleError(res, e); }
});

// ── Cola ─────────────────────────────────────────────────────────────────────────────────────────
export const listarSchema = z.object({
  estado: z.enum(ESTADOS_COMPROBANTE as [EstadoComprobante, ...EstadoComprobante[]]).optional(),
  concepto: z.enum(CONCEPTOS_COSTO as [ConceptoCosto, ...ConceptoCosto[]]).optional(),
  motivo: z.enum(MOTIVOS_PENDIENTE_COMPROBANTE as [MotivoPendienteComprobante, ...MotivoPendienteComprobante[]]).optional(),
  loteId: z.string().guid().optional(),
  tramiteId: z.string().guid().optional(),
  // Épica #15147: 'manual' incluye las filas históricas con origen NULL. No es PII (el GET puede llevarlo en la query).
  origenCarga: z.enum(ORIGEN_CARGA_COMPROBANTE).optional(),
  asociacion: z.enum(ASOCIACIONES_COMPROBANTE as unknown as [AsociacionComprobante, ...AsociacionComprobante[]]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

// Bug #15068: el mismo listado con los filtros nuevos por BODY (la placa es PII: no va en la URL ni en los logs de
// acceso). `idFlit` y `placa` son texto (exacto o prefijo); `sinDescuentoBolsa` = aplicados sin movimiento de bolsa vivo.
export const buscarSchema = listarSchema.extend({
  idFlit: z.string().trim().min(2).max(30).optional(),
  placa: z.string().trim().min(3).max(12).optional(),
  sinDescuentoBolsa: z.boolean().optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(200).default(50),
});

/**
 * Épica #15147 (Ley 1581): remitente y asunto del correo son cuasi-PII. Si la respuesta de LECTURA los proyecta, queda
 * en `pii_access_log` (solo campos y conteo; nunca los valores). Vía abierta: un fallo del registro no tumba la lectura.
 */
async function registrarLecturaCorreo(req: Request, items: Array<{ origenCarga: string; correoRemitente: string | null; correoAsunto: string | null }>, motivo: string): Promise<void> {
  const conPii = items.filter((i) => i.origenCarga === 'correo' && (i.correoRemitente !== null || i.correoAsunto !== null)).length;
  if (conPii === 0) return;
  await logPiiAccess(req, { resourceTipo: 'flito_comprobantes', accion: 'read', camposAccedidos: ['correo_remitente', 'correo_asunto'], motivo: `${motivo} (${conPii})` });
}

router.post('/buscar', exigirFuncion('comprobantes.cola.ver'), async (req: Request, res: Response) => {
  const parsed = buscarSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'Filtros inválidos', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  const { idFlit, placa, ...resto } = parsed.data;
  const placaN = placa ? normalizarLlave(placa) : undefined;
  if (placa && (placaN?.length ?? 0) < 3) { res.status(400).json({ error: 'La placa lleva al menos 3 letras o números', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  try {
    const lista = await listar({ ...resto, ...(idFlit ? { idFlit: idFlit.toUpperCase().replace(/\s+/g, '') } : {}), ...(placaN ? { placa: placaN } : {}) }, await alcanceDe(req), await puedeAplicar(req));
    await registrarLecturaCorreo(req, lista.items, 'cola de comprobantes');
    res.setHeader('Cache-Control', 'no-store');
    res.json(lista);
  } catch (e) { handleError(res, e); }
});

router.get('/', exigirFuncion('comprobantes.cola.ver'), async (req: Request, res: Response) => {
  const parsed = listarSchema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: 'Filtros inválidos', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  try {
    const lista = await listar(parsed.data, await alcanceDe(req), await puedeAplicar(req));
    await registrarLecturaCorreo(req, lista.items, 'cola de comprobantes');
    res.setHeader('Cache-Control', 'no-store');
    res.json(lista);
  } catch (e) { handleError(res, e); }
});

// ── Buscador de trámites: por BODY, para que la llave no quede en la URL ni en los logs de acceso ──
export const buscarTramitesSchema = z.object({
  buscar: z.string().trim().min(3).max(60),
  concepto: z.enum(CONCEPTOS_COSTO as [ConceptoCosto, ...ConceptoCosto[]]).optional(),
});

// HU #13426 (P-2, riesgo §7.3): busca entre TODOS los trámites y solo sirve a `aplicar` → cerrado a enlaces.
router.post('/tramites/buscar', soloSinEnlace(), exigirFuncion('comprobantes.tramites.buscar'), comprobantesTramitesLimiter, async (req: Request, res: Response) => {
  const parsed = buscarTramitesSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.path[0] === 'concepto' ? 'Concepto inválido' : 'Escribe entre 3 y 60 caracteres', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  try {
    const encontrados = await buscarTramites(parsed.data.buscar, parsed.data.concepto ?? null);
    res.setHeader('Cache-Control', 'no-store');
    res.json(encontrados);
  } catch (e) { handleError(res, e); }
});

// ── Detalle ──────────────────────────────────────────────────────────────────────────────────────
router.get('/:id', exigirFuncion('comprobantes.comprobante.ver'), exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const dto = await detalle(req.params.id, await alcanceDe(req), await puedeAplicar(req));
    await registrarLecturaCorreo(req, [dto], 'detalle de comprobante');
    res.setHeader('Cache-Control', 'no-store');
    res.json(dto);
  } catch (e) { handleError(res, e); }
});

// ── Archivo: URL prefirmada de corta vida (calco de flito-revisiones) ────────────────────────────
router.get('/:id/archivo', exigirFuncion('comprobantes.archivo.descargar'), exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const url = await urlArchivo(req.params.id, req.query.aplicado === '1', await alcanceDe(req));
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
  } catch (e) { handleError(res, e); }
});

// Bug #15068: el archivo del comprobante que originó un movimiento de bolsa. Mismo permiso y misma frontera de
// enlace que `/:id/archivo` (`urlArchivo` acota por compañía); el id es el del MOVIMIENTO, no el del comprobante.
router.get('/movimientos-bolsa/:movimientoId/archivo', exigirFuncion('comprobantes.archivo.descargar'), async (req: Request, res: Response) => {
  if (!esUuid(req.params.movimientoId)) { res.status(404).json({ error: 'El movimiento no existe', codigo: CodigoErrorComprobante.NO_ENCONTRADO }); return; }
  try {
    const comprobanteId = await comprobanteDeMovimiento(req.params.movimientoId);
    if (!comprobanteId) throw new ComprobanteError(404, CodigoErrorComprobante.NO_ENCONTRADO, 'El movimiento no tiene comprobante');
    const url = await urlArchivo(comprobanteId, req.query.aplicado === '1', await alcanceDe(req));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url });
  } catch (e) { handleError(res, e); }
});

// ── Releer: cualquier pendiente (Bug #15217); nunca crea filas ─────────────────────────────────────
router.post('/:id/releer', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.releer'), comprobantesReleerLimiter, exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const dto = await releer(req.params.id, ctxDe(req.user!), await puedeAplicar(req));
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: req.params.id, detail: `Comprobante releído: ${dto.motivoPendiente}.` });
    res.setHeader('Cache-Control', 'no-store');
    res.json(dto);
  } catch (e) { handleError(res, e); }
});

// ── Masivo (Bug #15068, Ítem 6): solo pendientes, tope 100, resultado parcial. Mismos permisos que el unitario.
// Path de UN segmento a propósito: `/:id/aplicar` capturaría `/masivo/aplicar` como id inválido.
router.post('/aplicar-masivo', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.aplicar'), comprobantesMasivoLimiter, async (req: Request, res: Response) => {
  const parsed = aplicarMasivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  const r = await aplicarMasivo(parsed.data.ids, ctxDe(req.user!), parsed.data.concepto);
  await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: 'masivo', detail: `Aplicación masiva de comprobantes${parsed.data.concepto ? ` (concepto forzado: ${parsed.data.concepto})` : ''}: ${JSON.stringify(r.resumen)}. Aplicados: ${r.filas.filter((f) => f.resultado === 'aplicado').map((f) => f.id).join(',') || 'ninguno'}` });
  res.setHeader('Cache-Control', 'no-store');
  res.json(r);
});

router.post('/descartar-masivo', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.descartar'), comprobantesMasivoLimiter, async (req: Request, res: Response) => {
  const parsed = descartarMasivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  const r = await descartarMasivo(parsed.data.ids, parsed.data.motivo, ctxDe(req.user!));
  await audit(req, { action: 'delete', resource: 'flito_comprobante', resourceId: 'masivo', detail: `Descarte masivo de comprobantes (${parsed.data.motivo}): ${JSON.stringify(r.resumen)}. Descartados: ${r.filas.filter((f) => f.resultado === 'descartado').map((f) => f.id).join(',') || 'ninguno'}` });
  res.setHeader('Cache-Control', 'no-store');
  res.json(r);
});

// ── Reclasificar el concepto de comprobantes YA aplicados (Bug #15068): mismo permiso que desaplicar/reemplazar (la
// concede «Asociar»). `soloSinEnlace`: escritura interna de FLIT (P-2 de #13426). Path de UN segmento, antes de las rutas con `:id`.
function leerReclasificar(req: Request, res: Response): z.infer<typeof reclasificarSchema> | null {
  const parsed = reclasificarSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return null; }
  return parsed.data;
}

router.post('/reclasificar-preview', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.reclasificar'), comprobantesMasivoLimiter, async (req: Request, res: Response) => {
  const body = leerReclasificar(req, res);
  if (!body) return;
  const r = await previewReclasificar(body.ids, body.concepto, ctxDe(req.user!));
  res.setHeader('Cache-Control', 'no-store');
  res.json(r);
});

router.post('/reclasificar', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.reclasificar'), comprobantesMasivoLimiter, async (req: Request, res: Response) => {
  const body = leerReclasificar(req, res);
  if (!body) return;
  const r = await reclasificar(body.ids, body.concepto, ctxDe(req.user!));
  const hechos = r.filas.filter((f) => f.resultado === 'reclasificado').map((f) => `${f.id}(${f.conceptoAnterior ?? '—'}→${body.concepto})`).join(',') || 'ninguno';
  // UN rastro por operación: ids, concepto anterior → nuevo y conteos (nunca placa/VIN/NIT).
  await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: 'reclasificar',
    detail: `Reclasificación de comprobantes a ${body.concepto}: ${JSON.stringify(r.resumen)}. Reclasificados: ${hechos}` });
  res.setHeader('Cache-Control', 'no-store');
  res.json(r);
});

// ── Aplicar: 404 → 409 ya_resuelto → 400 → (pago: guarda del dueño 409 ya_pagado/destino_no_admite) → tx con FOR UPDATE ─
router.post('/:id/aplicar', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.aplicar'), exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const { comprobante, causas } = await aplicarConCausas(req.params.id, req.body, ctxDe(req.user!));
    const escrito = typeof req.body?.motivo === 'string' && req.body.motivo.trim() ? ` Motivo: ${req.body.motivo.trim()}` : '';
    const motivo = `${causas.length > 0 ? ` Causas: ${causas.join(', ')}.` : ''}${escrito}`;
    const detail = comprobante.esPago
      ? `Comprobante aplicado como pago de ${comprobante.concepto} al trámite ${comprobante.tramite?.idFlit ?? '—'} (cruce ${comprobante.cruce}).${motivo}`
      : `Comprobante adjuntado como documentación del trámite ${comprobante.tramite?.idFlit ?? '—'} (${comprobante.concepto}, cruce ${comprobante.cruce}).${motivo}`;
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: req.params.id, detail });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ resultado: 'aplicado', comprobante });
  } catch (e) { handleError(res, e); }
});

// ── Descartar: libera el archivo solo si ningún otro comprobante vivo lo comparte ─────────────────
router.post('/:id/descartar', soloSinEnlace(), exigirFuncion('comprobantes.comprobante.descartar'), exigirIdUuid, async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'El motivo va entre 5 y 500 caracteres', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  try {
    await descartar(req.params.id, parsed.data.motivo, ctxDe(req.user!));
    await audit(req, { action: 'delete', resource: 'flito_comprobante', resourceId: req.params.id, detail: `Comprobante descartado: ${parsed.data.motivo}` });
    res.json({ ok: true });
  } catch (e) { handleError(res, e); }
});

// ── Aceptar diferencia (F3, HU #12654): 404 → 409 sin_diferencia → tx con FOR UPDATE del comprobante ──
// Constancia, no dinero: no cambia valor ni tarifa, no toca flito_liquidaciones, se permite con el trámite sellado.
router.post('/:id/diferencia/aceptar', soloSinEnlace(), exigirFuncion('comprobantes.diferencia.aceptar'), exigirIdUuid, async (req: Request, res: Response) => {
  const parsed = motivoSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'El motivo va entre 5 y 500 caracteres', codigo: CodigoErrorComprobante.DATOS_INVALIDOS }); return; }
  try {
    await aceptarDiferencia(req.params.id, parsed.data.motivo, ctxDe(req.user!));
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: req.params.id, detail: `Diferencia aceptada: ${parsed.data.motivo}` });
    res.json({ ok: true });
  } catch (e) { handleError(res, e); }
});

// ── Desaplicar / reemplazar (HU #13903): tx única con la reversa del dueño y de la bolsa ─────────────
/**
 * AC10 (ADR-0024): cerrada a todo enlace como el resto de escrituras (P-2 de #13426), pero un comprobante
 * FUERA del alcance del enlace responde 404 (igual que el detalle: lo ajeno no se distingue de lo inexistente).
 */
function sinEnlaceONoExiste(): (req: Request, res: Response, next: (e?: unknown) => void) => void {
  const guarda = (req: Request, res: Response, next: (e?: unknown) => void): void => {
    if (req.frontera?.enlace === 'ninguno') { next(); return; }
    alcanceDe(req)
      .then((alcance) => (esUuid(req.params.id) ? visibleEnAlcance(req.params.id, alcance) : false))
      .then((visible) => {
        if (visible) res.status(403).json({ error: 'Sin permisos' });
        else res.status(404).json({ error: 'El comprobante no existe', codigo: CodigoErrorComprobante.NO_ENCONTRADO });
      })
      .catch(next);
  };
  // Misma marca que `soloSinEnlace`: el centinela de #13426 la cuenta como ruta cerrada a enlaces.
  Object.defineProperty(guarda, 'fronteraSoloSinEnlace', { value: true, enumerable: true });
  return guarda;
}

router.post('/:id/desaplicar', exigirFuncion('comprobantes.comprobante.desaplicar'), sinEnlaceONoExiste(), exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const { comprobante, destino, motivo } = await desaplicar(req.params.id, req.body, ctxDe(req.user!), await puedeAplicar(req));
    // El rastro de la desaplicación (quién/cuándo/motivo, AC1-AC2).
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: req.params.id, detail: `Comprobante desaplicado a ${destino}: ${motivo}` });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ resultado: 'desaplicado', comprobante });
  } catch (e) { handleError(res, e); }
});

router.post('/:id/reemplazar', exigirFuncion('comprobantes.comprobante.reemplazar'), sinEnlaceONoExiste(), exigirIdUuid, async (req: Request, res: Response) => {
  try {
    const { original, comprobante, reemplazoId, motivo } = await reemplazar(req.params.id, req.body, ctxDe(req.user!));
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: req.params.id, detail: `Comprobante reemplazado por ${reemplazoId}: ${motivo}` });
    await audit(req, { action: 'update', resource: 'flito_comprobante', resourceId: reemplazoId, detail: `Comprobante aplicado en reemplazo de ${req.params.id}: ${motivo}` });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ resultado: 'reemplazado', original, comprobante });
  } catch (e) { handleError(res, e); }
});

function handleError(res: Response, e: unknown): void {
  if (e instanceof ComprobanteError) { res.status(e.status).json(e.cuerpo()); return; }
  throw e;
}

export default router;
