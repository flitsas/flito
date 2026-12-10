// Bug #14921 — rutas del descarte masivo: solo admin, validación Zod, auditoría y PII. Servicio mockeado.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken } from '../helpers/auth.js';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const previsualizarMock = vi.fn();
const ejecutarMock = vi.fn();
vi.mock('../../src/modules/flito-descarte/flito-descarte.service.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-descarte/flito-descarte.service.js')>()),
  previsualizar: previsualizarMock, ejecutar: ejecutarMock,
}));
const auditMock = vi.fn();
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
const piiMock = vi.fn();
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: piiMock }));

const { default: rutas } = await import('../../src/modules/flito-descarte/flito-descarte.routes.js');
const app = express();
app.use(express.json());
app.use('/api/flito/descarte', rutas);

const UUID = '11111111-1111-4111-8111-111111111111';
const admin = async () => `Bearer ${await testToken({ role: 'admin' })}`;
beforeEach(() => { vi.clearAllMocks(); });

describe('autorización', () => {
  it.each(['/previsualizar', '/ejecutar'])('sin token %s responde 401', async (ruta) => {
    expect((await request(app).post(`/api/flito/descarte${ruta}`).send({})).status).toBe(401);
  });
  it.each(['/previsualizar', '/ejecutar'])('un rol que no es admin recibe 403 en %s', async (ruta) => {
    const t = await testToken({ role: 'gestor_impuestos' });
    const res = await request(app).post(`/api/flito/descarte${ruta}`).set('Authorization', `Bearer ${t}`)
      .send({ tipo: 'soat', enviadoHasta: '2026-01-01', ids: [UUID] });
    expect(res.status).toBe(403);
    expect(previsualizarMock).not.toHaveBeenCalled();
    expect(ejecutarMock).not.toHaveBeenCalled();
  });
});

describe('POST /previsualizar — validación', () => {
  const post = async (body: unknown) => request(app).post('/api/flito/descarte/previsualizar').set('Authorization', await admin()).send(body as object);
  it('desde posterior a hasta responde 400 RANGO_INVALIDO', async () => {
    const res = await post({ tipo: 'soat', enviadoDesde: '2026-02-01', enviadoHasta: '2026-01-01' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('RANGO_INVALIDO');
  });
  it('sin enviadoHasta responde 400', async () => { expect((await post({ tipo: 'soat' })).status).toBe(400); });
  it('un tipo inválido responde 400', async () => { expect((await post({ tipo: 'otro', enviadoHasta: '2026-01-01' })).status).toBe(400); });
  it('una fecha inexistente responde 400', async () => { expect((await post({ tipo: 'soat', enviadoHasta: '2026-02-30' })).status).toBe(400); });
  it('camino feliz: devuelve la vista previa y registra logPiiAccess search sin placas', async () => {
    previsualizarMock.mockResolvedValue({ total: 1, candidatos: [{ id: UUID, placa: 'ABC123', companiaId: 1, companiaNombre: 'X', enviadoEn: null, dias: 90 }] });
    const res = await post({ tipo: 'soat', enviadoHasta: '2026-01-01', companiaId: 5 });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(previsualizarMock).toHaveBeenCalledWith({ tipo: 'soat', enviadoHasta: '2026-01-01', companiaId: 5 });
    expect(piiMock).toHaveBeenCalledTimes(1);
    expect(piiMock.mock.calls[0][1].accion).toBe('search');
    expect(JSON.stringify(piiMock.mock.calls[0][1])).not.toContain('ABC123');
  });
});

describe('POST /ejecutar — validación y auditoría', () => {
  const post = async (body: unknown) => request(app).post('/api/flito/descarte/ejecutar').set('Authorization', await admin()).send(body as object);
  it('ids vacío responde 400', async () => { expect((await post({ tipo: 'soat', ids: [] })).status).toBe(400); });
  it('más de 500 ids responde 400', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect((await post({ tipo: 'soat', ids })).status).toBe(400);
  });
  it('un tipo inválido responde 400', async () => { expect((await post({ tipo: 'x', ids: [UUID] })).status).toBe(400); });
  it('no admite «descartar todo» ni campos extra', async () => { expect((await post({ tipo: 'soat', ids: [UUID], todos: true })).status).toBe(400); });
  it('camino feliz: audita UNA vez, sin logPiiAccess', async () => {
    ejecutarMock.mockResolvedValue({ descartados: 1, omitidos: [{ id: 'z', razon: 'no_solicitado' }] });
    const res = await post({ tipo: 'impuestos', ids: [UUID, UUID] });
    expect(res.status).toBe(200);
    expect(res.body.descartados).toBe(1);
    expect(auditMock).toHaveBeenCalledTimes(1);
    const entry = auditMock.mock.calls[0][1];
    expect(entry).toMatchObject({ action: 'update', resource: 'flito_impuestos', resourceId: 'masivo' });
    expect(entry.detail).toContain('motivo=anulado descartados=1 omitidos=1');
    expect(piiMock).not.toHaveBeenCalled();
  });
});
