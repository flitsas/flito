// Épica #15156: las rutas del Drive entregan `code` cuando la cuenta no tiene permiso; la UI
// depende de él para ofrecer «Renovar acceso».
import 'express-async-errors';
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';

const h = vi.hoisted(() => ({ listar: vi.fn(), procesar: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/modules/flito-derechos/flito-derechos-drive.service.js', async (orig) => ({
  ...(await orig() as object), archivosDelDrive: h.listar, procesarArchivoDrive: h.procesar,
}));
const { SittiNoAccessError } = await import('../../src/services/sittiDrive.js');
const { default: router } = await import('../../src/modules/flito-derechos/flito-derechos.routes.js');

async function llamar(funcion: string) {
  const app = express();
  app.use(express.json());
  app.use('/d', conAlcance('derechos', router));
  app.use((_e: unknown, _q: unknown, res: express.Response, _n: unknown) => { res.status(500).json({}); });
  const token = await testToken({ sub: 9100, role: 'admin' as never, funciones: [funcion] as never });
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
