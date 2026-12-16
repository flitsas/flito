// FLITO avisos (HTTP) — Épica #14707 (ADR-0049 §7, diseño §3.3). Montado en `/api/flito/avisos`.
//
// Bandeja PERSONAL: `authMiddleware` en todo el router y SIN `requireRole` ni función de permiso, porque cada usuario
// solo lee y marca lo suyo (el `usuario_id` sale del token, nunca de la petición — RN-AV1). Sin PII en la URL: la
// lectura solo admite un enum opcional (`?tipo=`, [R6]), sin PII; el historial solo lleva un cursor opaco (uuid) y el
// «visto» lleva los ids (opacos) en el BODY. Las rutas están en `RUTAS_TRANSVERSALES` (frontera por enlace): un
// usuario con enlace (compañía, proveedor, organismo) también ve los SUYOS (decisión del humano, 2026-11-26; el
// mensajero de un proveedor tiene enlace, Épica #15021).
//
//   GET  /?tipo=<TipoAvisoUsuario> → `AvisosUsuarioRespuesta` (no vistos, máx. 50, + conteo total). `Cache-Control: no-store`.
//                                   [R6] `tipo` opcional (Épica #15021, bloque 5): con él, la lista y el total son de ese
//                                   tipo. 400 si es desconocido o viene repetido, sin repetir lo que llegó.
//   GET  /conteo                  → [X1] `ConteoAvisosRespuesta` (`{ noVistos }`): lo que sondea la campana. Sin
//                                   `pii_access_log` (no proyecta nada del aviso) ni limitador. `Cache-Control: no-store`.
//   GET  /historial?antes=<uuid>  → `HistorialAvisosRespuesta` (Épica #15021, RN-AV6): 90 días, 50 por página, cursor
//                                   opaco. 400 si `antes` no es un uuid. `Cache-Control: no-store`.
//   POST /visto                   → body `{ ids: uuid[] }` (1..200) → 200 `{ marcados }`. Ajenos/inexistentes: ignorados (RN-AV3).
// El web push (`/push/*`) es otro router (`flito-avisos-push.routes.ts`), montado ANTES que este en `app.ts`.
//
// `pii_access_log` (regla 16 de AGENTS.md):
//   · `solicitud_retirada` proyecta la placa (cuasi-PII, la misma que el usuario ya veía en su cola) y el radicado, y
//     sigue EXENTA (ADR-0049 §8).
//   · Los avisos de logística proyectan `companiaNombre` (`clients.name`), que con un cliente persona natural es su
//     nombre: GET / y GET /historial registran la lectura, UNA fila por petición y solo si la página trae al menos un
//     aviso con compañía. Falla abierto (es una bandeja): si el registro no se escribe, la campana responde igual.
// Logs y auditoría: solo conteos.
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MAX_IDS_AVISOS_VISTOS, TIPOS_AVISO_USUARIO, type AvisoUsuarioDto, type MarcarAvisosVistosRespuesta,
} from '@operaciones/shared-types';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { audit } from '../../shared/middleware/audit.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { contarAvisosNoVistos, listarAvisosNoVistos, listarHistorialAvisos, marcarAvisosVistos } from './flito-avisos.service.js';

const router = Router();
router.use(authMiddleware);

const log = loggerFor('flito-avisos');
const nombreDeError = (e: unknown): string => (e instanceof Error && e.name ? e.name : 'error');

/**
 * Regla 16: una fila en `pii_access_log` por petición si la página proyecta al menos un `companiaNombre`. Va como
 * última instrucción antes de responder; falla abierto (`logPiiAccess` ya atrapa su error; esto cubre lo que escape).
 */
async function registrarLecturaCompania(req: Request, avisos: readonly AvisoUsuarioDto[], vista: string): Promise<void> {
  const conCompania = avisos.filter((a) => a.companiaNombre !== null).length;
  if (conCompania === 0) return;
  try {
    await logPiiAccess(req, {
      resourceTipo: 'flito_avisos_usuario', accion: 'read', camposAccedidos: ['compania_nombre'],
      motivo: `Avisos de logística (${vista}): ${conCompania} con compañía`,
    });
  } catch (e) {
    log.error({ err: nombreDeError(e), vista }, 'avisos: no se pudo registrar la lectura en pii_access_log');
  }
}

// [R6] Un enum opcional, sin PII. Un `tipo` repetido llega como arreglo y no pasa `z.enum`: 400.
const listaSchema = z.object({ tipo: z.enum(TIPOS_AVISO_USUARIO).optional() });

router.get('/', async (req: Request, res: Response) => {
  const parsed = listaSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Tipo de aviso inválido.' });
    return;
  }
  const r = await listarAvisosNoVistos(req.user!.sub, parsed.data.tipo);
  await registrarLecturaCompania(req, r.avisos, 'campana');
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// [X1] El sondeo de la campana: solo el conteo de los propios no vistos. Sin `pii_access_log`, porque no proyecta
// nada del aviso (la lectura real la registra `GET /` cuando la persona abre el panel).
router.get('/conteo', async (req: Request, res: Response) => {
  const r = await contarAvisosNoVistos(req.user!.sub);
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

// Un `antes` repetido llega como arreglo y no pasa `z.string()`: 400.
const historialSchema = z.object({ antes: z.string().guid().optional() });

router.get('/historial', async (req: Request, res: Response) => {
  const parsed = historialSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Cursor de historial inválido.' });
    return;
  }
  const r = await listarHistorialAvisos(req.user!.sub, parsed.data.antes);
  await registrarLecturaCompania(req, r.avisos, 'historial');
  res.set('Cache-Control', 'no-store');
  res.json(r);
});

const vistoSchema = z.object({ ids: z.array(z.string().guid()).min(1).max(MAX_IDS_AVISOS_VISTOS) }).strict();

router.post('/visto', async (req: Request, res: Response) => {
  const parsed = vistoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Lista de avisos inválida.' });
    return;
  }
  const marcados = await marcarAvisosVistos(req.user!.sub, parsed.data.ids);
  if (marcados > 0) {
    await audit(req, { action: 'update', resource: 'flito_aviso_usuario', detail: `avisos marcados como vistos: ${marcados}` });
  }
  const cuerpo: MarcarAvisosVistosRespuesta = { marcados };
  res.json(cuerpo);
});

export default router;
