// Épica #14712 (bloques 3–5) — rutas de configuración, bandeja, registro y reenvío: 401 sin token, 403 sin su
// función (`exigirFuncion` real), 400 de Zod, camino feliz, `logPiiAccess` donde la respuesta lleva correos (y en la
// bandeja), reenvío con el limitador y drenaje. Servicio mockeado.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken } from '../helpers/auth.js';
import type { PermisosResueltos } from '../../src/shared/permisos-efectivos.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const resolverMock = vi.fn<(userId: number) => Promise<PermisosResueltos>>();
vi.mock('../../src/shared/permisos-efectivos.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/permisos-efectivos.js')>()),
  resolverPermisos: (id: number) => resolverMock(id),
}));
const m = vi.hoisted(() => ({
  listarCompanias: vi.fn(), usuariosPrueba: vi.fn(), leerConfig: vi.fn(), guardarConfig: vi.fn(), cambiarEstado: vi.fn(),
  historial: vi.fn(), leerCorreos: vi.fn(), fijarCorreos: vi.fn(), bandeja: vi.fn(), envios: vi.fn(), reenviar: vi.fn(),
  drenar: vi.fn(), audit: vi.fn(), pii: vi.fn(),
  limiter: vi.fn((_q: unknown, _s: unknown, next: () => void) => next()),
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.service.js')>()),
  listarCompaniasConfig: m.listarCompanias, listarUsuariosPrueba: m.usuariosPrueba, leerConfigCompania: m.leerConfig,
  guardarConfigCompania: m.guardarConfig, cambiarEstadoConfig: m.cambiarEstado, historialConfigCompania: m.historial,
  leerCorreosCompania: m.leerCorreos, fijarCorreosEnvioSoportesCompania: m.fijarCorreos,
  buscarBandejaEnvioSoportes: m.bandeja, enviosDelTramite: m.envios, reenviarSoportes: m.reenviar,
  drenarColaEnvioSoportes: m.drenar,
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: m.pii }));
vi.mock('../../src/shared/middleware/rateLimiter.js', async (orig) => ({
  ...(await orig<typeof import('../../src/shared/middleware/rateLimiter.js')>()),
  envioSoportesLimiter: m.limiter,
}));

const { default: rutas } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.routes.js');
const { FlitoEnvioSoportesError } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.errors.js');
const app = express();
app.use(express.json());
app.use('/api/flito/envio-soportes', rutas);

const BASE = '/api/flito/envio-soportes';
const UUID = '11111111-1111-4111-8111-111111111111';
const UUID2 = '22222222-2222-4222-8222-222222222222';
const TODAS = [
  'envio_soportes.config.ver', 'envio_soportes.config.editar', 'envio_soportes.config.historial',
  'envio_soportes.compania.editar_correos', 'envio_soportes.bandeja.ver', 'envio_soportes.registro.ver',
  'envio_soportes.envios.reenviar',
];
const permisos = (userId: number, funciones: string[]): PermisosResueltos => ({
  ok: true, userId, rol: 'admin', tipoEnlace: 'ninguno', proveedor: null, funciones: new Set(funciones), version: `v${userId}`, resueltoEn: new Date(),
});
const auth = async () => `Bearer ${await testToken({ sub: 9, role: 'admin' })}`;

const configValida = {
  versionBaseId: null, tiposSoporte: ['soat', 'impuesto'], horas: [14, 8], paraOrigenes: ['comprador'],
  ccOrigenes: ['compania', 'libre'], paraLibres: [], ccLibres: ['otro@example.com'], asuntoPlantilla: 'Soportes {placa} - {tramite} - {compania} - {tipoTramite}',
  usuarioPruebaId: 5,
};
const respuestaConfig = {
  compania: { id: 7, nombre: 'Demo' }, correosCompania: ['ops@example.com'],
  vigente: null, programaciones: [], proximoEnvio: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  resolverMock.mockImplementation(async (id) => permisos(id, TODAS));
  m.drenar.mockResolvedValue({ tomadas: 0 });
  m.limiter.mockImplementation((_q: unknown, _s: unknown, next: () => void) => next());
});

const casos: Array<[string, 'get' | 'put' | 'post', string]> = [
  ['/config/companias', 'get', 'envio_soportes.config.ver'],
  ['/config/usuarios-prueba', 'get', 'envio_soportes.config.editar'],
  ['/config/7', 'get', 'envio_soportes.config.ver'],
  ['/config/7', 'put', 'envio_soportes.config.editar'],
  ['/config/7/estado', 'post', 'envio_soportes.config.editar'],
  ['/config/7/historial', 'get', 'envio_soportes.config.historial'],
  ['/companias/7/correos', 'get', 'envio_soportes.config.ver'],
  ['/companias/7/correos', 'put', 'envio_soportes.compania.editar_correos'],
  ['/bandeja/buscar', 'post', 'envio_soportes.bandeja.ver'],
  [`/tramites/${UUID}/envios`, 'get', 'envio_soportes.registro.ver'],
  ['/reenviar', 'post', 'envio_soportes.envios.reenviar'],
];

describe('autorización explícita por ruta (bloques 3–5)', () => {
  it.each(casos)('sin token %s (%s) responde 401', async (ruta, metodo) => {
    expect((await request(app)[metodo](`${BASE}${ruta}`)).status).toBe(401);
  });
  it.each(casos)('%s (%s) sin su función %s responde 403 y no toca el servicio', async (ruta, metodo, funcion) => {
    resolverMock.mockImplementation(async (id) => permisos(id, TODAS.filter((f) => f !== funcion)));
    const res = await request(app)[metodo](`${BASE}${ruta}`).set('Authorization', await auth()).send({});
    expect(res.status).toBe(403);
    for (const fn of [m.leerConfig, m.guardarConfig, m.bandeja, m.envios, m.reenviar, m.fijarCorreos]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

describe('configuración (bloque 3)', () => {
  it('GET /config/:companiaId — 200 y registra la lectura de correos en pii_access_log', async () => {
    m.leerConfig.mockResolvedValue(respuestaConfig);
    const res = await request(app).get(`${BASE}/config/7`).set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual(respuestaConfig);
    expect(m.leerConfig).toHaveBeenCalledWith(7);
    expect(m.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_envio_soportes_config', resourceId: 7, accion: 'read',
    }));
  });
  it('GET /config/:companiaId con id no numérico — 400', async () => {
    const res = await request(app).get(`${BASE}/config/abc`).set('Authorization', await auth());
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DATOS_INVALIDOS');
  });
  it('GET /config/companias — 200 sin registrar PII (solo nombres de compañía y estado)', async () => {
    m.listarCompanias.mockResolvedValue({ companias: [], conteos: { todas: 0, configuradas: 0, sinConfigurar: 0 } });
    const res = await request(app).get(`${BASE}/config/companias`).set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(m.leerConfig).not.toHaveBeenCalled();
    expect(m.pii).not.toHaveBeenCalled();
  });
  it('PUT /config/:companiaId — 200, pasa el body validado y deja auditoría', async () => {
    m.guardarConfig.mockResolvedValue({ ...respuestaConfig, vigente: { id: UUID, estado: 'en_prueba' } });
    const res = await request(app).put(`${BASE}/config/7`).set('Authorization', await auth()).send(configValida);
    expect(res.status).toBe(200);
    expect(m.guardarConfig).toHaveBeenCalledWith(expect.objectContaining({
      companiaId: 7, userId: 9, body: expect.objectContaining({ paraOrigenes: ['comprador'], ccLibres: ['otro@example.com'] }),
    }));
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ resource: 'flito_envio_soportes_config', resourceId: '7' }));
  });
  it.each([
    ['Para vacío', { paraOrigenes: [] }],
    ['asunto vacío', { asuntoPlantilla: '   ' }],
    ['sin horas', { horas: [] }],
    ['hora fuera de rango', { horas: [24] }],
    ['ningún soporte', { tiposSoporte: [] }],
    ['tipo desconocido', { tiposSoporte: ['factura_venta'] }],
    ['correo libre mal escrito', { ccLibres: ['juan@ejemplo'] }],
    ['campo extra (strict)', { correoDestino: 'x@example.com' }],
  ])('PUT /config/:companiaId — 400 por %s', async (_n, cambio) => {
    const res = await request(app).put(`${BASE}/config/7`).set('Authorization', await auth()).send({ ...configValida, ...cambio });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DATOS_INVALIDOS');
    expect(m.guardarConfig).not.toHaveBeenCalled();
  });
  it('PUT /config/:companiaId — 400 con una variable del asunto que no es de las cuatro, nombrando las válidas', async () => {
    for (const asuntoPlantilla of ['Soportes {cliente}', 'Soportes {{placa}}']) {
      const res = await request(app).put(`${BASE}/config/7`).set('Authorization', await auth()).send({ ...configValida, asuntoPlantilla });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('asuntoPlantilla: ');
      expect(res.body.error).toContain('no es una variable válida del asunto. Usa {placa}, {tramite}, {compania} o {tipoTramite}.');
    }
    expect(m.guardarConfig).not.toHaveBeenCalled();
  });
  it('PUT /config/:companiaId — 409 si otro guardó antes (error de dominio traducido)', async () => {
    m.guardarConfig.mockRejectedValue(new FlitoEnvioSoportesError('Alguien guardó otra versión', 'conflicto', 409));
    const res = await request(app).put(`${BASE}/config/7`).set('Authorization', await auth()).send(configValida);
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'Alguien guardó otra versión', code: 'conflicto' });
  });
  it('PUT /config/:companiaId — un error interno es 500 genérico, sin detalle', async () => {
    m.guardarConfig.mockRejectedValue(new Error('duplicate key value violates … usuario@example.com'));
    const res = await request(app).put(`${BASE}/config/7`).set('Authorization', await auth()).send(configValida);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('example.com');
  });
  it('POST /config/:companiaId/estado — 200 y llama al servicio con el estado pedido', async () => {
    m.cambiarEstado.mockResolvedValue({ ...respuestaConfig, vigente: { id: UUID2, estado: 'pausada' } });
    const res = await request(app).post(`${BASE}/config/7/estado`).set('Authorization', await auth())
      .send({ versionBaseId: UUID, estado: 'pausada' });
    expect(res.status).toBe(200);
    expect(m.cambiarEstado).toHaveBeenCalledWith({ companiaId: 7, versionBaseId: UUID, estado: 'pausada', userId: 9 });
  });
  it('POST /config/:companiaId/estado — 400 con un estado desconocido o sin versión base', async () => {
    for (const body of [{ versionBaseId: UUID, estado: 'borrada' }, { estado: 'activa' }]) {
      const res = await request(app).post(`${BASE}/config/7/estado`).set('Authorization', await auth()).send(body);
      expect(res.status).toBe(400);
    }
    expect(m.cambiarEstado).not.toHaveBeenCalled();
  });
  it('GET /config/:companiaId/historial — 200 con límite y lectura PII registrada; límite > 100 es 400', async () => {
    m.historial.mockResolvedValue({ versiones: [] });
    const ok = await request(app).get(`${BASE}/config/7/historial?limite=20`).set('Authorization', await auth());
    expect(ok.status).toBe(200);
    expect(m.historial).toHaveBeenCalledWith(7, 20, undefined);
    expect(m.pii).toHaveBeenCalledTimes(1);
    const mal = await request(app).get(`${BASE}/config/7/historial?limite=500`).set('Authorization', await auth());
    expect(mal.status).toBe(400);
  });
});

describe('correos de la compañía (ficha del cliente)', () => {
  it('GET — 200 y registra la lectura sobre el cliente', async () => {
    m.leerCorreos.mockResolvedValue({ companiaId: 7, correos: ['ops@example.com'] });
    const res = await request(app).get(`${BASE}/companias/7/correos`).set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(m.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ resourceTipo: 'client', resourceId: 7 }));
  });
  it('PUT — 200: delega en el servicio (que deja el historial del cliente) con el actor de la petición', async () => {
    m.fijarCorreos.mockResolvedValue({ correos: ['ops@example.com'], cambio: true });
    const res = await request(app).put(`${BASE}/companias/7/correos`).set('Authorization', await auth())
      .send({ correos: [' OPS@example.com '] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ companiaId: 7, correos: ['ops@example.com'] });
    expect(m.fijarCorreos).toHaveBeenCalledWith(expect.objectContaining({
      companiaId: 7, correos: ['ops@example.com'], actor: expect.objectContaining({ userId: 9 }),
    }));
  });
  it('PUT — la IP del historial es `req.ip`, no el `X-Forwarded-For` que manda el cliente', async () => {
    m.fijarCorreos.mockResolvedValue({ correos: ['ops@example.com'], cambio: true });
    const res = await request(app).put(`${BASE}/companias/7/correos`).set('Authorization', await auth())
      .set('X-Forwarded-For', '8.8.8.8, 203.0.113.7').send({ correos: ['ops@example.com'] });
    expect(res.status).toBe(200);
    const { actor } = m.fijarCorreos.mock.calls[0][0] as { actor: { ip: string | null } };
    expect(actor.ip).not.toBe('8.8.8.8');
    expect(actor.ip).toMatch(/127\.0\.0\.1|::1/); // la del socket de supertest (la app de test no confía en proxies)
  });
  it('PUT — 400 con más de 10 correos o uno inválido', async () => {
    const once = Array.from({ length: 11 }, (_, i) => `c${i}@example.com`);
    for (const correos of [once, ['no-es-correo']]) {
      const res = await request(app).put(`${BASE}/companias/7/correos`).set('Authorization', await auth()).send({ correos });
      expect(res.status).toBe(400);
    }
    expect(m.fijarCorreos).not.toHaveBeenCalled();
  });
});

describe('bandeja (bloque 4)', () => {
  const vacia = { filas: [], total: 0, pagina: 1, tamano: 25, conteos: {}, hayConfiguradas: true };
  it('POST /bandeja/buscar — 200 con defaults de paginación y la lectura registrada en pii_access_log', async () => {
    m.bandeja.mockResolvedValue(vacia);
    const res = await request(app).post(`${BASE}/bandeja/buscar`).set('Authorization', await auth()).send({});
    expect(res.status).toBe(200);
    expect(m.bandeja).toHaveBeenCalledWith({ pagina: 1, tamano: 25 });
    expect(m.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_envio_soportes_bandeja', accion: 'read', camposAccedidos: expect.arrayContaining(['placa']),
    }));
  });
  it('con texto (placa) en el BODY: búsqueda registrada como search; la placa no va en el motivo', async () => {
    m.bandeja.mockResolvedValue(vacia);
    const res = await request(app).post(`${BASE}/bandeja/buscar`).set('Authorization', await auth())
      .send({ companiaId: 7, segmento: 'faltan', tipoFalta: 'impuesto', texto: 'ZZA101', pagina: 2, tamano: 50 });
    expect(res.status).toBe(200);
    expect(m.bandeja).toHaveBeenCalledWith({ companiaId: 7, segmento: 'faltan', tipoFalta: 'impuesto', texto: 'ZZA101', pagina: 2, tamano: 50 });
    const opts = m.pii.mock.calls[0][1] as { accion: string; motivo: string };
    expect(opts.accion).toBe('search');
    expect(opts.motivo).not.toContain('ZZA101');
  });
  it.each([
    ['segmento desconocido', { segmento: 'borrados' }],
    ['tamaño > 100', { tamano: 101 }],
    ['página 0', { pagina: 0 }],
    ['texto > 40', { texto: 'x'.repeat(41) }],
    ['fecha inválida', { ultimoEnvioDesde: 'ayer' }],
    ['campo extra (strict)', { correo: 'x@example.com' }],
  ])('400 por %s', async (_n, body) => {
    const res = await request(app).post(`${BASE}/bandeja/buscar`).set('Authorization', await auth()).send(body);
    expect(res.status).toBe(400);
    expect(m.bandeja).not.toHaveBeenCalled();
  });
});

describe('registro del trámite y reenvío (bloque 5)', () => {
  it('GET /tramites/:tramiteId/envios — 200 y registra la lectura de destinatarios', async () => {
    m.envios.mockResolvedValue({ tramiteId: UUID, envios: [] });
    const res = await request(app).get(`${BASE}/tramites/${UUID}/envios`).set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(m.envios).toHaveBeenCalledWith(UUID);
    expect(m.pii).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_envio_soportes_registro', accion: 'read', camposAccedidos: ['destinatarios.correo'],
    }));
  });
  it('GET /tramites/:tramiteId/envios — 400 con un id que no es uuid; 404 traducido', async () => {
    expect((await request(app).get(`${BASE}/tramites/123/envios`).set('Authorization', await auth())).status).toBe(400);
    m.envios.mockRejectedValue(new FlitoEnvioSoportesError('Trámite no encontrado', 'no_encontrado', 404));
    const res = await request(app).get(`${BASE}/tramites/${UUID}/envios`).set('Authorization', await auth());
    expect(res.status).toBe(404);
    expect(m.pii).not.toHaveBeenCalled();
  });
  it('POST /reenviar — 202, pasa por el limitador, audita y dispara el drenaje', async () => {
    m.reenviar.mockResolvedValue({ encolado: true, outboxId: UUID2, companiaId: 7 });
    const res = await request(app).post(`${BASE}/reenviar`).set('Authorization', await auth()).send({ tramiteId: UUID });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ encolado: true, outboxId: UUID2, companiaId: 7 });
    expect(m.limiter).toHaveBeenCalledTimes(1);
    expect(m.reenviar).toHaveBeenCalledWith({ tramiteId: UUID, userId: 9 });
    expect(m.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ resource: 'flito_envio_soportes_reenvio' }));
    expect(m.drenar).toHaveBeenCalledWith({ tomadoPor: 'manual-9', limite: 1 });
  });
  it('POST /reenviar — acepta Para/CC en el body (override manual, Bug #15151)', async () => {
    m.reenviar.mockResolvedValue({ encolado: true, outboxId: UUID2, companiaId: 7 });
    const res = await request(app).post(`${BASE}/reenviar`).set('Authorization', await auth())
      .send({ tramiteId: UUID, para: ['cli@example.com'] });
    expect(res.status).toBe(202);
    expect(m.reenviar).toHaveBeenCalledWith({
      tramiteId: UUID, userId: 9, para: ['cli@example.com'],
    });
  });
  it.each([
    ['config_pausada', 422], ['soportes_incompletos', 422], ['ya_en_cola', 409], ['no_encontrado', 404],
  ])('POST /reenviar — %s se traduce a %i sin drenar', async (code, status) => {
    m.reenviar.mockRejectedValue(new FlitoEnvioSoportesError('x', code, status));
    const res = await request(app).post(`${BASE}/reenviar`).set('Authorization', await auth()).send({ tramiteId: UUID });
    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(m.drenar).not.toHaveBeenCalled();
  });
  it('POST /reenviar — el limitador puede cortar (429) antes del servicio', async () => {
    m.limiter.mockImplementation((_q: unknown, s: unknown) => { (s as express.Response).status(429).json({ error: 'lento' }); });
    const res = await request(app).post(`${BASE}/reenviar`).set('Authorization', await auth()).send({ tramiteId: UUID });
    expect(res.status).toBe(429);
    expect(m.reenviar).not.toHaveBeenCalled();
  });
});
