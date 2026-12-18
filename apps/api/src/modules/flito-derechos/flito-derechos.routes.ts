// FLITO Derechos de tránsito (HTTP) — HU #10950. Montado en /api/flito/derechos.
//
// Solo Operaciones (admin) carga y consulta: a diferencia de impuestos, aquí no hay un gestor
// externo con frontera por organismo — el recibo lo trae quien opera el trámite. `auditor` lee.

import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { multerUtf8 } from '../../shared/archivos/multer-utf8.js';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { alcanceDe, soloSinEnlace } from '../../shared/middleware/frontera-enlace.js';
import { audit } from '../../shared/middleware/audit.js';
import { OcrNoDisponibleError } from '../flito-ocr/flito-ocr.service.js';
import { firmarDescargaEntidad } from '../../services/storage.js';
import { storageKeySoporte } from '../flito-revisiones/flito-revisiones.service.js';
import {
  DerechoError, cargarDerechos, candidatosDePlaca, facetasDerechos, listarDerechos, soporteEnAlcance,
  type DerechoCtx,
} from './flito-derechos.service.js';
import {
  archivosDelDrive, procesarArchivoDrive, registroProcesados, ProcesadorError,
} from './flito-derechos-drive.service.js';
import {
  InvalidPdfDownloadError, SessionExpiredError, SittiConfigError,
} from '../../services/sittiDrive.js';
import type { ArchivoPlano } from '../../shared/archivos/expandir-zip.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { drFlitGestionLimiter, sittiSesionLimiter } from '../../shared/middleware/rateLimiter.js';
import { busquedaGestionSchema, motivoGestion, PAGINA_GESTION } from '../../shared/dr-flit-gestion.js';
import { exigirConsultaGestionDrFlit } from '../flito-dr-flit/dr-flit.funciones.js';
import type { ResultadoGestion, TarjetaDerechoGestion } from '@operaciones/shared-types';
import {
  iniciarSesion, estadoSesion, cancelarSesion, proxyNovncHttp, SittiSesionError,
} from './flito-derechos-sitti-sesion.service.js';

const router = Router();
router.use(authMiddleware);

// `financiera` sale de aquí (HU #10979): los derechos de tránsito los gestiona Operaciones, que es
// quien carga los recibos. Finanzas ve su valor en el reporte de costos, que es lo que necesita.

/** Archivos del Drive en curso, para no procesar el mismo dos veces a la vez. */
const procesando = new Set<string>();

const MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'application/zip', 'application/x-zip-compressed'];
const upload = multerUtf8({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 50 },
  fileFilter: (_req, file, cb) => {
    const ok = MIMES.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.zip');
    if (ok) cb(null, true); else cb(new Error(`Tipo de archivo no permitido: ${file.mimetype}`));
  },
});

const aArchivo = (f: Express.Multer.File): ArchivoPlano => ({
  originalname: f.originalname, mimetype: f.mimetype, buffer: f.buffer, size: f.size,
});

const contexto = async (req: Request): Promise<DerechoCtx> => ({
  userId: req.user!.sub, username: req.user!.username, role: req.user!.role, alcance: await alcanceDe(req),
});

function handleError(res: Response, e: unknown): void {
  if (e instanceof DerechoError) { res.status(e.status).json({ error: e.message }); return; }
  if (e instanceof OcrNoDisponibleError) { res.status(e.status).json({ error: e.message }); return; }
  throw e;
}

// POST /cargar — carga manual: uno o varios PDF/imágenes, un ZIP, o un PDF consolidado con varios
// recibos. `organismoCodigo` es opcional y solo fija el umbral de OCR y la pista de prompt.
router.post('/cargar', exigirFuncion('derechos.recibos.cargar'), upload.array('archivos', 50), async (req: Request, res: Response) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) { res.status(400).json({ error: 'No se adjuntó ningún archivo' }); return; }
  const organismoCodigo = typeof req.body?.organismoCodigo === 'string' && req.body.organismoCodigo.trim()
    ? req.body.organismoCodigo.trim()
    : null;
  // HU #13426 (AC3/AC6): con enlace de organismos, la secretaría es OBLIGATORIA y tiene que ser una de
  // las suyas; si no, 403 antes de procesar ni subir nada a storage.
  const ctx = await contexto(req);
  if (ctx.alcance?.enlace !== 'ninguno'
    && !(ctx.alcance?.enlace === 'organismos_transito' && organismoCodigo && ctx.alcance.organismos.includes(organismoCodigo))) {
    res.status(403).json({ error: 'Sin permisos' });
    return;
  }
  try {
    const resultado = await cargarDerechos(files.map(aArchivo), { organismoCodigo, origen: 'manual' }, ctx);
    await audit(req, {
      action: 'upload', resource: 'flito_derecho_tramite',
      detail: `Carga de derechos de tránsito: ${resultado.registrados.length} registrados, ` +
        `${resultado.enRevision.length} en revisión, ${resultado.pendientes.length} pendientes, ` +
        `${resultado.duplicados.length} duplicados, ${resultado.omitidas.length} omitidas, ` +
        `${resultado.fallidos.length} fallidos`,
    });
    res.json(resultado);
  } catch (e) { handleError(res, e); }
});

// GET / — listado paginado de derechos registrados.
const listaQ = (v: unknown): string[] | undefined => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined;
};
/** Fecha de calendario, o nada: un texto suelto en un `::date` es un 500 que se puede evitar. */
const fechaQ = (v: unknown): string | undefined =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;

router.get('/', exigirFuncion('derechos.cola.ver'), async (req: Request, res: Response) => {
  const buscar = typeof req.query.buscar === 'string' ? req.query.buscar : undefined;
  const page = Number(req.query.page) || 1;
  const pageSize = Number(req.query.pageSize) || 50;
  res.json(await listarDerechos({
    buscar, page, pageSize,
    organismos: listaQ(req.query.organismos), origenes: listaQ(req.query.origenes),
    conAdvertencia: req.query.conAdvertencia === 'si',
    pagadoDesde: fechaQ(req.query.pagadoDesde), pagadoHasta: fechaQ(req.query.pagadoHasta),
  }, await alcanceDe(req)));
});

// POST /buscar — consulta de gestión de Dr. Flit (HU #13838, Feature #13834). El valor (placa o id FLIT) va
// en el BODY (AGENTS.md §14). Mismo permiso, servicio y alcance (`alcanceDe` → `porOrganismos` dentro de
// `listarDerechos`) que el GET /; primera página de `TARJETAS_POR_MODULO` filas + total real. NO reutiliza
// `GET /candidatos/:placa` (placa en la URL, sin alcance y `soloSinEnlace`). Rastro PII con 200 (también con
// 0 filas) con `filas=N` y SIN el valor; con 400/403 no hay rastro. Tarjeta = la fila de la pestaña
// «Registrados» (UX F6.6): sin empresa, VIN, radicado, archivo ni soporte.
type FilaDerecho = Awaited<ReturnType<typeof listarDerechos>>['items'][number];

const aTarjetaDerecho = (f: FilaDerecho): TarjetaDerechoGestion => ({
  id: f.id, placa: f.placa, idFlit: f.idFlit,
  conAdvertencia: (f.advertencias?.length ?? 0) > 0,
  concepto: f.tipoTramiteRecibo, valor: f.valor === null ? null : Number(f.valor), fechaPago: f.fechaPago,
});

// HU #13941 (AC4/AC6): la función «Consultar la gestión» de Dr. Flit PRIMERO; la frontera sigue siendo `conAlcance`.
router.post('/buscar', exigirConsultaGestionDrFlit, exigirFuncion('derechos.cola.ver'), drFlitGestionLimiter, async (req: Request, res: Response) => {
  const parsed = busquedaGestionSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  const { items, total } = await listarDerechos({ buscar: parsed.data.valor, ...PAGINA_GESTION }, await alcanceDe(req));
  await logPiiAccess(req, {
    resourceTipo: 'flito_derechos', accion: 'search', camposAccedidos: ['placa'], motivo: motivoGestion(items.length),
  });
  const cuerpo: ResultadoGestion<TarjetaDerechoGestion> = { total, items: items.map(aTarjetaDerecho) };
  res.set('Cache-Control', 'no-store');
  res.json(cuerpo);
});

// GET /facetas — organismos y orígenes presentes, para no ofrecer filtros vacíos.
router.get('/facetas', exigirFuncion('derechos.cola.filtrar'), async (req: Request, res: Response) => {
  res.json(await facetasDerechos(await alcanceDe(req)));
});



// ─────────────────────────── Drive de la secretaría ─────────────────────────
//
// Sustituyen al barrido genérico por organismo de la HU #10952: solo Medellín tiene Drive
// compartido, ninguna otra secretaría tenía carpeta y no había forma de ponérsela desde la
// aplicación. El resto cargan sus recibos a mano, que es lo que hacen hoy.

// GET /drive/archivos — los PDF consolidados de la carpeta, para elegir el día.
// HU #13426: la integración Drive de FLIT es operación interna → cerrada a todo enlace.
router.get('/drive/archivos', soloSinEnlace(), exigirFuncion('derechos.drive.listar'), async (_req: Request, res: Response) => {
  try {
    res.json(await archivosDelDrive());
  } catch (e) {
    // OneDrive SITTI caído, sin config o sesión expirada: mensaje de usuario (sin env/paths).
    if (e instanceof SessionExpiredError || e instanceof SittiConfigError) {
      res.status(503).json({ error: e.message, code: e.name });
      return;
    }
    res.status(503).json({
      error: e instanceof Error ? e.message : 'OneDrive SITTI no está disponible. Avise a operaciones.',
    });
  }
});

// GET /drive/registro — historial de lo procesado, INCLUIDO lo que ya no está en el Drive.
//
// Es el motivo de que el registro exista: la carpeta la manejan personas del organismo y un
// consolidado puede desaparecer. Consultar el Drive en vivo no serviría justo cuando importa.
router.get('/drive/registro', soloSinEnlace(), exigirFuncion('derechos.drive.ver_registro'), async (_req: Request, res: Response) => {
  res.json(await registroProcesados());
});

// POST /drive/procesar — lee un consolidado y asocia sus recibos a los trámites. Bajo demanda:
// quien opera elige el día. Un barrido automático se comería el OCR de la carpeta entera.
const procesarSchema = z.object({ fileId: z.string().min(5) });
router.post('/drive/procesar', soloSinEnlace(), exigirFuncion('derechos.drive.procesar'), async (req: Request, res: Response) => {
  const parsed = procesarSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: 'Falta el archivo a procesar' }); return; }

  const fileId = parsed.data.fileId;
  // Dos procesamientos del mismo archivo a la vez duplicarían el gasto de OCR para llegar al mismo
  // resultado; el segundo espera a que termine el primero.
  if (procesando.has(fileId)) { res.status(409).json({ error: 'Ese archivo ya se está procesando' }); return; }
  procesando.add(fileId);
  try {
    const r = await procesarArchivoDrive(fileId, await contexto(req));
    await audit(req, {
      action: 'update', resource: 'flito_derecho_tramite',
      detail: `Drive «${r.archivo}»: ${r.placasUnicas} placa(s), ${r.registrados.length} registrado(s), `
        + `${r.enRevision.length} en revisión, ${r.pendientes.length} pendiente(s), ${r.duplicados.length} duplicado(s)`,
    });
    res.json(r);
  } catch (e) {
    if (e instanceof ProcesadorError) { res.status(e.status).json({ error: e.message }); return; }
    if (e instanceof SessionExpiredError || e instanceof SittiConfigError) {
      res.status(503).json({ error: e.message, code: e.name });
      return;
    }
    if (e instanceof InvalidPdfDownloadError) {
      res.status(422).json({ error: e.message, code: e.name });
      return;
    }
    handleError(res, e);
  } finally {
    procesando.delete(fileId);
  }
});

// ── Sesión OneDrive SITTI (Épica #15156, ADR-0067) ───────────────────────────
// Renovar cookies FedAuth vía sidecar noVNC. Auth + derechos.drive.procesar
// (admin-only; AC6 auditor observa, no ejecuta); sin Chromium en API.
const cancelarSesionSchema = z.object({ jobId: z.string().uuid().optional() });

router.post(
  '/drive/sesion/iniciar',
  soloSinEnlace(),
  exigirFuncion('derechos.drive.procesar'),
  sittiSesionLimiter,
  async (req: Request, res: Response) => {
    try {
      const r = await iniciarSesion(Number(req.user!.sub));
      await audit(req, {
        action: 'update',
        resource: 'sitti_session',
        resourceId: r.jobId.slice(0, 36),
        detail: 'iniciar renovación acceso Drive Medellín',
      });
      res.setHeader('Set-Cookie', r.cookieHeader);
      res.status(202).json({
        jobId: r.jobId,
        status: r.status,
        novncPath: r.novncPath,
        expiresAt: r.expiresAt,
      });
    } catch (e) {
      if (e instanceof SittiSesionError) {
        res.status(e.status).json({ error: e.message, code: e.code });
        return;
      }
      handleError(res, e);
    }
  },
);

router.get(
  '/drive/sesion/estado',
  soloSinEnlace(),
  exigirFuncion('derechos.drive.procesar'),
  async (_req: Request, res: Response) => {
    try {
      res.json(await estadoSesion());
    } catch (e) {
      if (e instanceof SittiSesionError) {
        res.status(e.status).json({ error: e.message, code: e.code });
        return;
      }
      handleError(res, e);
    }
  },
);

// Proxy noVNC (HTTP). Ticket en cookie HttpOnly (preferido) o query `ticket`.
router.get(
  '/drive/sesion/vnc',
  soloSinEnlace(),
  exigirFuncion('derechos.drive.procesar'),
  (req: Request, res: Response) => {
    try {
      proxyNovncHttp(req, res);
    } catch (e) {
      if (e instanceof SittiSesionError) {
        res.status(e.status).json({ error: e.message, code: e.code });
        return;
      }
      handleError(res, e);
    }
  },
);

// Express 4: el splat queda en `req.params[0]` (assets noVNC bajo el mismo path).
router.get(
  '/drive/sesion/vnc/*',
  soloSinEnlace(),
  exigirFuncion('derechos.drive.procesar'),
  (req: Request, res: Response) => {
    try {
      proxyNovncHttp(req, res);
    } catch (e) {
      if (e instanceof SittiSesionError) {
        res.status(e.status).json({ error: e.message, code: e.code });
        return;
      }
      handleError(res, e);
    }
  },
);

router.post(
  '/drive/sesion/cancelar',
  soloSinEnlace(),
  exigirFuncion('derechos.drive.procesar'),
  sittiSesionLimiter,
  async (req: Request, res: Response) => {
    const parsed = cancelarSesionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Cuerpo inválido' });
      return;
    }
    try {
      const r = await cancelarSesion(parsed.data.jobId);
      await audit(req, {
        action: 'update',
        resource: 'sitti_session',
        detail: 'cancelar renovación acceso Drive Medellín',
      });
      res.json(r);
    } catch (e) {
      if (e instanceof SittiSesionError) {
        res.status(e.status).json({ error: e.message, code: e.code });
        return;
      }
      handleError(res, e);
    }
  },
);

// GET /candidatos/:placa — trámites vivos de una placa, para elegir en la cola de revisión.
const placaSchema = z.string().min(4).max(10);
// HU #13426 (P-2): búsqueda por placa entre todos los trámites → cerrada a todo enlace (sin oráculo).
router.get('/candidatos/:placa', soloSinEnlace(), exigirFuncion('derechos.candidatos.ver'), async (req: Request, res: Response) => {
  const parsed = placaSchema.safeParse(req.params.placa);
  if (!parsed.success) { res.status(400).json({ error: 'Placa inválida' }); return; }
  res.json(await candidatosDePlaca(parsed.data));
});

// GET /soporte/:id — URL firmada para ver el PDF del recibo sin exponer el storage.
router.get('/soporte/:id', exigirFuncion('derechos.soporte.descargar'), async (req: Request, res: Response) => {
  if (!await soporteEnAlcance(req.params.id, await alcanceDe(req))) { res.status(404).json({ error: 'El soporte no existe' }); return; }
  const s = await storageKeySoporte(req.params.id);
  if (!s) { res.status(404).json({ error: 'El soporte no existe' }); return; }
  res.json({ url: firmarDescargaEntidad(s.storageKey), nombreArchivo: s.nombreArchivo, contentType: s.contentType });
});

export default router;
