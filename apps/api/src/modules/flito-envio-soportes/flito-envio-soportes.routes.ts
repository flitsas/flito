// Épica #14712 (ADR-0060 + delta) — HTTP `/api/flito/envio-soportes`. Cada ruta exige su función de permisos (árbol
// `pagina.flito_envios` / `pagina.flito_envios_config`, migración 0346; el literal va en la línea de la ruta porque el
// lector de guardas solo lee literales). Sin PII en la query; las respuestas con correos (config, historial, correos de
// la compañía, usuarios de prueba y envíos del trámite) registran la lectura con `logPiiAccess` (delta D7).
//
//   GET  /ajustes                       envio_soportes.ajustes.gestionar (exclusiva admin) → interruptor y remitente globales del motor
//   PUT  /ajustes                       envio_soportes.ajustes.gestionar (exclusiva admin) → guarda ambos (audit; 400 por campo)
//   POST /probar                        envio_soportes.config.probar     → al usuario de prueba GUARDADO en la config (anti-relé)
//   POST /enviar                        envio_soportes.envios.enviar     → encola manual (config activa|en_prueba); 202
//   POST /reenviar                      envio_soportes.envios.reenviar   → un trámite (tipos/Para/CC opcionales); 202
//   (/probar, /enviar y /reenviar comparten `envioSoportesLimiter`, 10/min/usuario: correo saliente, regla 18)
//   GET  /avisos                        envio_soportes.avisos.ver        → avisos derivados del outbox + globales
//   POST /avisos/:id/reconocer          envio_soportes.avisos.reconocer  → idempotente
//   POST /bandeja/buscar                envio_soportes.bandeja.ver       → bandeja paginada, filtros en el body, sin correos
//   GET  /tramites/:tramiteId/envios    envio_soportes.registro.ver      → registro del trámite con destinatarios (PII)
//   GET  /config/companias              envio_soportes.config.ver        → selector de compañías con su estado
//   GET  /config/usuarios-prueba        envio_soportes.config.editar     → opciones del usuario de prueba (PII)
//   GET  /config/:companiaId            envio_soportes.config.ver        → programaciones + correos (PII)
//   PUT  /config/:companiaId            envio_soportes.config.editar     → compat: edita la (única) abierta
//   POST /config/:companiaId/programaciones          → alta de línea (A2 en_prueba); Bug #15200
//   PUT  /config/:companiaId/programaciones/:configId → editar línea (hermanas intactas)
//   POST /config/:companiaId/estado     envio_soportes.config.editar     → pausar | en_prueba | activar
//   POST /config/:companiaId/programaciones/:configId/eliminar  envio_soportes.config.editar → cierra la línea sin
//                                       sucesora (motivo `eliminada`) y cancela su cola; 404/409 por versión (Bug #15200)
//   GET  /config/:companiaId/historial  envio_soportes.config.historial  → versiones + qué cambió (PII)
//   GET  /companias/:companiaId/correos envio_soportes.config.ver        → correos de la compañía (ficha del cliente; PII)
//   PUT  /companias/:companiaId/correos envio_soportes.compania.editar_correos → historial del cliente (`audit_logs`)
//
// El drenaje lo hace el cron (no hay ruta); /enviar y /reenviar lo disparan sin bloquear la respuesta.
import { isIP } from 'node:net';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../shared/middleware/auth.js';
import { exigirFuncion } from '../../shared/middleware/exigir-funcion.js';
import { audit } from '../../shared/middleware/audit.js';
import { envioSoportesLimiter } from '../../shared/middleware/rateLimiter.js';
import { loggerFor } from '../../shared/logger.js';
import { logPiiAccess } from '../../shared/pii-audit.js';
import { guardarAjustesMotor, leerAjustesMotor } from './flito-envio-soportes.ajustes.js';
import {
  FlitoEnvioSoportesError,
  buscarBandejaEnvioSoportes,
  cambiarEstadoConfig,
  crearProgramacionCompania,
  drenarColaEnvioSoportes,
  eliminarProgramacionCompania,
  encolarManual,
  enviosDelTramite,
  fijarCorreosEnvioSoportesCompania,
  guardarConfigCompania,
  guardarProgramacionCompania,
  historialConfigCompania,
  leerConfigCompania,
  leerCorreosCompania,
  listarAvisosEnvioSoportes,
  listarCompaniasConfig,
  listarUsuariosPrueba,
  probarEnvioSoportes,
  reconocerAvisoEnvioSoportes,
  reenviarSoportes,
} from './flito-envio-soportes.service.js';
import {
  bodyAjustesMotor, bodyBuscarBandeja, bodyCambiarEstado, bodyCorreosCompania, bodyCrearProgramacion,
  bodyEliminarProgramacion, bodyEnviar, bodyGuardarConfig, bodyProbar, bodyReenviar, companiaIdParam, configIdParam, queryHistorial, tramiteIdParam,
} from './flito-envio-soportes.esquemas.js';

const log = loggerFor('flito-envio-soportes.routes');
const router = Router();
router.use(authMiddleware);

const uuid = z.string().uuid();

const queryAvisos = z.object({
  companiaId: z.coerce.number().int().positive().optional(),
  limite: z.coerce.number().int().min(1).max(100).optional(),
}).strict();

function invalido(res: Response, e: z.ZodError): void {
  const detalle = e.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
  res.status(400).json({ error: `Datos inválidos: ${detalle}`, code: 'DATOS_INVALIDOS' });
}

function manejarError(e: unknown, res: Response, operacion: string, ctx: Record<string, unknown>): void {
  if (e instanceof FlitoEnvioSoportesError) {
    res.status(e.status).json({ error: e.message, code: e.code });
    return;
  }
  log.error({ ...ctx, operacion, err: (e as Error)?.name }, 'error no controlado en envío de soportes');
  res.status(500).json({ error: 'No se pudo completar la operación de envío de soportes', code: 'ERROR_INTERNO' });
}

/** Drenaje tras encolar a mano: no bloquea la respuesta (adjuntos de hasta 25 MB); un drenaje a la vez por proceso. */
function drenarSinEsperar(userId: number, limite: number, ctx: Record<string, unknown>): void {
  void drenarColaEnvioSoportes({ tomadoPor: `manual-${userId}`, limite }).catch((e) => {
    log.error({ err: (e as Error)?.name, ...ctx }, 'drenaje tras envío manual falló');
  });
}

/** Lectura de la config de una compañía (correos de la compañía, libres y del usuario de prueba). */
const leerConfigPii = (req: Request, companiaId: number, motivo: string) => logPiiAccess(req, {
  resourceTipo: 'flito_envio_soportes_config', resourceId: companiaId, accion: 'read',
  camposAccedidos: ['correos_envio_soportes', 'para_libres', 'cc_libres', 'usuario_prueba.email'], motivo,
});

// IP del historial: `req.ip` (con `trust proxy` es la que puso nginx), nunca `X-Forwarded-For[0]`, que el cliente
// falsifica. Misma regla que `shared/pii-audit.ts`; se valida porque Express lo deriva del XFF sin comprobar que sea IP.
const actor = (req: Request) => ({
  userId: req.user?.sub ?? null,
  userEmail: req.user?.username ?? null,
  ip: req.ip && isIP(req.ip) !== 0 ? req.ip : null,
});

router.post('/probar', exigirFuncion('envio_soportes.config.probar'), envioSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = bodyProbar.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await probarEnvioSoportes({ ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_prueba', resourceId: parsed.data.tramiteId,
      detail: `compania=${parsed.data.companiaId} codigo=${r.codigo}`,
    });
    res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    manejarError(e, res, 'probar', { companiaId: parsed.data.companiaId, tramiteId: parsed.data.tramiteId });
  }
});

router.post('/enviar', exigirFuncion('envio_soportes.envios.enviar'), envioSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = bodyEnviar.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await encolarManual({ ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_manual', resourceId: String(parsed.data.companiaId),
      detail: `encolados=${r.encolados} omitidos=${r.omitidos.length}`,
    });
    if (r.encolados > 0) drenarSinEsperar(req.user!.sub, r.encolados, { companiaId: parsed.data.companiaId });
    res.status(202).json(r);
  } catch (e) {
    manejarError(e, res, 'enviar', { companiaId: parsed.data.companiaId });
  }
});

router.get('/avisos', exigirFuncion('envio_soportes.avisos.ver'), async (req: Request, res: Response) => {
  const parsed = queryAvisos.safeParse(req.query);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    res.json(await listarAvisosEnvioSoportes(parsed.data));
  } catch (e) {
    manejarError(e, res, 'avisos', { companiaId: parsed.data.companiaId });
  }
});

router.post('/avisos/:id/reconocer', exigirFuncion('envio_soportes.avisos.reconocer'), async (req: Request, res: Response) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return invalido(res, id.error);
  try {
    await reconocerAvisoEnvioSoportes(id.data, req.user!.sub);
    await audit(req, { action: 'update', resource: 'flito_envio_soportes_aviso', resourceId: id.data });
    res.status(204).end();
  } catch (e) {
    manejarError(e, res, 'reconocer', { outboxId: id.data });
  }
});

// ─────────────────────────────── Bloque 5 — reenvío y registro del trámite ───────────────────────────────

router.post('/reenviar', exigirFuncion('envio_soportes.envios.reenviar'), envioSoportesLimiter, async (req: Request, res: Response) => {
  const parsed = bodyReenviar.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await reenviarSoportes({ ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_reenvio', resourceId: parsed.data.tramiteId,
      detail: `compania=${r.companiaId} outbox=${r.outboxId}`,
    });
    drenarSinEsperar(req.user!.sub, 1, { tramiteId: parsed.data.tramiteId });
    res.status(202).json(r);
  } catch (e) {
    manejarError(e, res, 'reenviar', { tramiteId: parsed.data.tramiteId });
  }
});

router.get('/tramites/:tramiteId/envios', exigirFuncion('envio_soportes.registro.ver'), async (req: Request, res: Response) => {
  const id = tramiteIdParam.safeParse(req.params.tramiteId);
  if (!id.success) return invalido(res, id.error);
  try {
    const r = await enviosDelTramite(id.data);
    await logPiiAccess(req, {
      resourceTipo: 'flito_envio_soportes_registro', accion: 'read', camposAccedidos: ['destinatarios.correo'],
      motivo: `Registro de envíos de soportes — tramite=${id.data}`,
    });
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'envios.tramite', { tramiteId: id.data });
  }
});

// ─────────────────────────────── Bloque 4 — bandeja ───────────────────────────────

router.post('/bandeja/buscar', exigirFuncion('envio_soportes.bandeja.ver'), async (req: Request, res: Response) => {
  const parsed = bodyBuscarBandeja.safeParse(req.body ?? {});
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await buscarBandejaEnvioSoportes(parsed.data);
    // Proyecta la placa y lee el correo del comprador (solo para el booleano «sin correo»): lectura registrada.
    await logPiiAccess(req, {
      resourceTipo: 'flito_envio_soportes_bandeja', resourceId: parsed.data.companiaId ?? null,
      accion: parsed.data.texto ? 'search' : 'read', camposAccedidos: ['placa', 'comprador.correo(existencia)'],
      motivo: `Bandeja de envío de soportes — filas=${r.filas.length}`,
    });
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'bandeja', { companiaId: parsed.data.companiaId });
  }
});

// ─────────────────────────────── Bloque 3 — configuración ───────────────────────────────
// Las rutas fijas (/config/companias, /config/usuarios-prueba) van antes de /config/:companiaId.

router.get('/ajustes', exigirFuncion('envio_soportes.ajustes.gestionar'), async (_req: Request, res: Response) => {
  try {
    res.json(await leerAjustesMotor());
  } catch (e) {
    manejarError(e, res, 'ajustes.leer', {});
  }
});

router.put('/ajustes', exigirFuncion('envio_soportes.ajustes.gestionar'), async (req: Request, res: Response) => {
  const parsed = bodyAjustesMotor.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await guardarAjustesMotor(parsed.data, req.user!.sub);
    // Sin el correo en claro en la bitácora: solo si queda remitente guardado.
    await audit(req, {
      action: 'update', resource: 'flito_envio_soportes_ajustes', resourceId: '1',
      detail: `habilitado=${r.habilitado} remitente=${parsed.data.remitente ? 'propio' : 'sin_propio'}`,
    });
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'ajustes.guardar', { userId: req.user!.sub });
  }
});

router.get('/config/companias', exigirFuncion('envio_soportes.config.ver'), async (_req: Request, res: Response) => {
  try {
    res.json(await listarCompaniasConfig());
  } catch (e) {
    manejarError(e, res, 'config.companias', {});
  }
});

router.get('/config/usuarios-prueba', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  try {
    const r = await listarUsuariosPrueba();
    await logPiiAccess(req, {
      resourceTipo: 'users', accion: 'read', camposAccedidos: ['email'],
      motivo: `Usuarios de prueba del envío de soportes — filas=${r.usuarios.length}`,
    });
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.usuarios_prueba', {});
  }
});

router.get('/config/:companiaId', exigirFuncion('envio_soportes.config.ver'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  try {
    const r = await leerConfigCompania(id.data);
    await leerConfigPii(req, id.data, 'Configuración del envío de soportes');
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.ver', { companiaId: id.data });
  }
});

router.post('/config/:companiaId/programaciones', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const parsed = bodyCrearProgramacion.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await crearProgramacionCompania({
      companiaId: id.data, body: parsed.data, userId: req.user!.sub,
    });
    const creada = r.programaciones[0];
    await audit(req, {
      action: 'create', resource: 'flito_envio_soportes_config', resourceId: String(id.data),
      detail: `programacion=${creada?.id} linea=${creada?.lineaId} estado=${creada?.estado}`,
    });
    await leerConfigPii(req, id.data, 'Nueva programación de envío de soportes');
    res.set('Cache-Control', 'no-store');
    res.status(200).json(r);
  } catch (e) {
    manejarError(e, res, 'config.programacion.crear', { companiaId: id.data });
  }
});

router.put('/config/:companiaId/programaciones/:configId', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const cfg = configIdParam.safeParse(req.params.configId);
  if (!cfg.success) return invalido(res, cfg.error);
  const parsed = bodyGuardarConfig.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await guardarProgramacionCompania({
      companiaId: id.data, configId: cfg.data, body: parsed.data, userId: req.user!.sub,
    });
    await audit(req, {
      action: 'update', resource: 'flito_envio_soportes_config', resourceId: String(id.data),
      detail: `programacion=${cfg.data} versiones=${r.programaciones.length}`,
    });
    await leerConfigPii(req, id.data, 'Programación de envío de soportes (guardada)');
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.programacion.guardar', { companiaId: id.data, configId: cfg.data });
  }
});

router.post('/config/:companiaId/programaciones/:configId/eliminar', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const cfg = configIdParam.safeParse(req.params.configId);
  if (!cfg.success) return invalido(res, cfg.error);
  const parsed = bodyEliminarProgramacion.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const { lineaId, cerradaId, ...r } = await eliminarProgramacionCompania({
      companiaId: id.data, configId: cfg.data, versionBaseId: parsed.data.versionBaseId, userId: req.user!.sub,
    });
    await audit(req, {
      action: 'delete', resource: 'flito_envio_soportes_config', resourceId: String(id.data),
      detail: `programacion=${cerradaId} linea=${lineaId} motivo=eliminada correos_cancelados=${r.correosCancelados}`,
    });
    await leerConfigPii(req, id.data, 'Programación de envío de soportes (eliminada)');
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.programacion.eliminar', { companiaId: id.data, configId: cfg.data });
  }
});

router.put('/config/:companiaId', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const parsed = bodyGuardarConfig.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await guardarConfigCompania({ companiaId: id.data, body: parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'update', resource: 'flito_envio_soportes_config', resourceId: String(id.data),
      detail: `version=${r.vigente?.id} estado=${r.vigente?.estado}`,
    });
    await leerConfigPii(req, id.data, 'Configuración del envío de soportes (guardada)');
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.guardar', { companiaId: id.data });
  }
});

router.post('/config/:companiaId/estado', exigirFuncion('envio_soportes.config.editar'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const parsed = bodyCambiarEstado.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    const r = await cambiarEstadoConfig({ companiaId: id.data, ...parsed.data, userId: req.user!.sub });
    await audit(req, {
      action: 'update', resource: 'flito_envio_soportes_config', resourceId: String(id.data),
      detail: `estado=${parsed.data.estado} version=${r.vigente?.id}`,
    });
    await leerConfigPii(req, id.data, 'Configuración del envío de soportes (cambio de estado)');
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.estado', { companiaId: id.data, estado: parsed.data.estado });
  }
});

router.get('/config/:companiaId/historial', exigirFuncion('envio_soportes.config.historial'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const q = queryHistorial.safeParse(req.query);
  if (!q.success) return invalido(res, q.error);
  try {
    const r = await historialConfigCompania(id.data, q.data.limite, q.data.lineaId);
    await leerConfigPii(req, id.data, `Historial de la configuración del envío de soportes — versiones=${r.versiones.length}`);
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'config.historial', { companiaId: id.data });
  }
});

router.get('/companias/:companiaId/correos', exigirFuncion('envio_soportes.config.ver'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  try {
    const r = await leerCorreosCompania(id.data);
    await logPiiAccess(req, {
      resourceTipo: 'client', resourceId: id.data, accion: 'read', camposAccedidos: ['correos_envio_soportes'],
      motivo: 'Correos de la compañía para el envío de soportes',
    });
    res.set('Cache-Control', 'no-store');
    res.json(r);
  } catch (e) {
    manejarError(e, res, 'compania.correos.ver', { companiaId: id.data });
  }
});

router.put('/companias/:companiaId/correos', exigirFuncion('envio_soportes.compania.editar_correos'), async (req: Request, res: Response) => {
  const id = companiaIdParam.safeParse(req.params.companiaId);
  if (!id.success) return invalido(res, id.error);
  const parsed = bodyCorreosCompania.safeParse(req.body);
  if (!parsed.success) return invalido(res, parsed.error);
  try {
    // El historial del cliente (`audit_logs`, resource='client') lo escribe el servicio en la misma transacción.
    const r = await fijarCorreosEnvioSoportesCompania({ companiaId: id.data, correos: parsed.data.correos, actor: actor(req) });
    res.set('Cache-Control', 'no-store');
    res.json({ companiaId: id.data, correos: r.correos });
  } catch (e) {
    manejarError(e, res, 'compania.correos.guardar', { companiaId: id.data });
  }
});

export default router;
