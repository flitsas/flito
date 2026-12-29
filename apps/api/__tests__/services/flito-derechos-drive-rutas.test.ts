// Épica #15156: las rutas del Drive entregan `code` cuando la cuenta no tiene permiso; la UI
// depende de él para ofrecer «Renovar acceso».
import 'express-async-errors';
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { registrarUsuarioDePrueba, soloEstas, testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';

const h = vi.hoisted(() => ({ listar: vi.fn(), procesar: vi.fn(), leer: vi.fn() }));
vi.mock('../../src/modules/flito-derechos/flito-derechos-drive.automatico.service.js', () => ({
  leerAutomatico: h.leer, guardarAutomatico: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/modules/flito-derechos/flito-derechos-drive.service.js', async (orig) => ({
  ...(await orig() as object), archivosDelDrive: h.listar, procesarArchivoDrive: h.procesar,
}));
const { SittiNoAccessError } = await import('../../src/services/sittiDrive.js');
const { default: router } = await import('../../src/modules/flito-derechos/flito-derechos.routes.js');

async function llamar(funcion: string, solo = false) {
  const app = express();
  app.use(express.json());
  app.use('/d', conAlcance('derechos', router));
  app.use((_e: unknown, _q: unknown, res: express.Response, _n: unknown) => { res.status(500).json({}); });
  const token = await testToken({ sub: 9100, role: 'admin' as never, funciones: [funcion] as never });
  // La acción del árbol trae listar, procesar y ver_registro juntas: `solo` revoca las hermanas.
  if (solo) await registrarUsuarioDePrueba(9100, { rol: 'admin', tipoEnlace: 'ninguno', ...soloEstas([funcion]) });
  return { agente: request(app), auth: `Bearer ${token}` };
}

describe('rutas del Drive sin permiso sobre la carpeta', () => {
  it('GET /drive/archivos responde 503 con code SittiNoAccessError', async () => {
    h.listar.mockRejectedValueOnce(new SittiNoAccessError());
    const { agente, auth } = await llamar('derechos.drive.listar');
    const r = await agente.get('/d/drive/archivos').set('Authorization', auth);
    expect([r.status, r.body.code]).toEqual([503, 'SittiNoAccessError']);
  });

  it('POST /drive/procesar responde 503 con code SittiNoAccessError', async () => {
    h.procesar.mockRejectedValueOnce(new SittiNoAccessError());
    const { agente, auth } = await llamar('derechos.drive.procesar');
    const r = await agente.post('/d/drive/procesar').set('Authorization', auth)
      .send({ fileId: 'archivo-1' });
    expect([r.status, r.body.code]).toEqual([503, 'SittiNoAccessError']);
  });
});

describe('corrida automática y «Procesar todo»', () => {
  it('sin la función de procesar no se cambia ni se lanza nada (403)', async () => {
    const { agente, auth } = await llamar('derechos.drive.listar', true);
    for (const [m, ruta] of [['put', '/d/drive/automatico'], ['get', '/d/drive/lote'],
      ['get', '/d/drive/lote/previa'], ['post', '/d/drive/lote'], ['post', '/d/drive/lote/detener']] as const) {
      expect((await agente[m](ruta).set('Authorization', auth)).status, `${m} ${ruta}`).toBe(403);
    }
  });

  it('quien solo lista puede ver si está encendida', async () => {
    h.leer.mockResolvedValueOnce({ activo: true, hora: 9 });
    const { agente, auth } = await llamar('derechos.drive.listar', true);
    const r = await agente.get('/d/drive/automatico').set('Authorization', auth);
    expect([r.status, r.body.activo]).toEqual([200, true]);
  });

  it.each([{}, { activo: true }, { activo: true, hora: 24 }, { activo: true, hora: 8.5 }, { activo: 'si', hora: 8 }])(
    'PUT /drive/automatico rechaza %o', async (cuerpo) => {
      const { agente, auth } = await llamar('derechos.drive.procesar');
      expect((await agente.put('/d/drive/automatico').set('Authorization', auth).send(cuerpo)).status).toBe(400);
    });

  it('detener sin lote en curso responde 409', async () => {
    const { agente, auth } = await llamar('derechos.drive.procesar');
    expect((await agente.post('/d/drive/lote/detener').set('Authorization', auth)).status).toBe(409);
  });

  it('«desde» inválida es 400 en la previa y en el lote', async () => {
    const { agente, auth } = await llamar('derechos.drive.procesar');
    expect((await agente.get('/d/drive/lote/previa?desde=2026-02-31').set('Authorization', auth)).status).toBe(400);
    expect((await agente.post('/d/drive/lote').set('Authorization', auth).send({ desde: '05-07-2026' })).status).toBe(400);
  });

  it('previa cuenta los pendientes, el lote responde 202 y su estado se puede consultar', async () => {
    h.listar.mockResolvedValue([]);
    const { agente, auth } = await llamar('derechos.drive.procesar');
    expect((await agente.get('/d/drive/lote/previa').set('Authorization', auth)).body).toEqual({ total: 0 });
    const r = await agente.post('/d/drive/lote').set('Authorization', auth).send({});
    expect([r.status, r.body.total]).toEqual([202, 0]);
    expect((await agente.get('/d/drive/lote').set('Authorization', auth)).body.iniciadoEn).toBeTruthy();
  });
});
