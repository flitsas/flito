process.env.TZ = 'UTC';
// Bug #15068 (Ítem 6) — POST /aplicar-masivo y POST /descartar-masivo con el router real, `testToken` y el motor de
// permisos (patrón de flito-comprobantes.routes.test.ts); el servicio masivo va mockeado: aquí se prueba la ruta.
//   · M1 quitar `.max()` del schema → «101 ids → 400» cae.  · M2 quitar `exigirFuncion` → «auditor → 403» cae.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { testToken, fuenteDePrueba, type TestRole } from '../helpers/auth.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) }));
const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined), ventanaActual: () => new Date(), VENTANA_DEDUP_MS: 3_600_000,
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/services/storage.js', () => ({
  uploadEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn(),
}));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.ocr.js', () => ({ particionar: vi.fn(), leerSubDocumento: vi.fn() }));

const resultado = (id: string, r: string) => ({ resumen: { total: 1, [r]: 1 }, filas: [{ id, resultado: r }] });
const aplicarMasivoMock = vi.fn();
const descartarMasivoMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.masivo.js', async (orig) => ({
  ...(await orig<object>()), aplicarMasivo: aplicarMasivoMock, descartarMasivo: descartarMasivoMock,
}));

const { fijarFuenteDePermisos } = await import('../../src/shared/permisos-efectivos.js');

const BASE = '/api/flito/comprobantes';
const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const ids = (n: number) => Array.from({ length: n }, (_, i) => `71030cce-1a4c-4fb6-855d-${String(i).padStart(12, '0')}`);

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.routes.js');
  app.use(BASE, router);
  app.use((err: { message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: 'fallback', detalle: err.message });
  });
  return app;
}
const auth = async (role: TestRole) => `Bearer ${await testToken({ sub: 7, username: 'u@flitsas.io', role })}`;

beforeEach(() => {
  kdb.reset(); auditMock.mockClear(); aplicarMasivoMock.mockReset(); descartarMasivoMock.mockReset();
  aplicarMasivoMock.mockResolvedValue(resultado(ID, 'aplicado'));
  descartarMasivoMock.mockResolvedValue(resultado(ID, 'descartado'));
});
afterEach(() => { fijarFuenteDePermisos(fuenteDePrueba); });

const CASOS: [string, string, string, (cuerpo: object) => object, vi.Mock][] = [
  ['aplicar-masivo', 'comprobantes.comprobante.aplicar', 'aplicado', (c) => c, aplicarMasivoMock],
  ['descartar-masivo', 'comprobantes.comprobante.descartar', 'descartado', (c) => ({ ...c, motivo: 'No corresponde' }), descartarMasivoMock],
];

describe.each(CASOS)('POST /%s (%s)', (ruta, codigo, estado, conMotivo, servicio) => {
  const url = `${BASE}/${ruta}`;

  it('sin token → 401', async () => {
    const res = await request(await buildApp()).post(url).send(conMotivo({ ids: [ID] }));
    expect(res.status).toBe(401);
    expect(servicio).not.toHaveBeenCalled();
  });

  it('auditor (sin la función) → 403 sin tocar el servicio', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('auditor')).send(conMotivo({ ids: [ID] }));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ funcion: codigo });
    expect(servicio).not.toHaveBeenCalled();
  });

  it('lista vacía → 400', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(conMotivo({ ids: [] }));
    expect(res.status).toBe(400);
    expect(servicio).not.toHaveBeenCalled();
  });

  it('más de 100 ids → 400', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(conMotivo({ ids: ids(101) }));
    expect(res.status).toBe(400);
    expect(servicio).not.toHaveBeenCalled();
  });

  it('exactamente 100 ids → 200', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(conMotivo({ ids: ids(100) }));
    expect(res.status).toBe(200);
    expect(servicio).toHaveBeenCalledTimes(1);
  });

  it('id que no es uuid → 400', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(conMotivo({ ids: ['no-es-uuid'] }));
    expect(res.status).toBe(400);
  });

  it('camino feliz (admin): 200, no-store, resultado del servicio y auditoría', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(conMotivo({ ids: [ID] }));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.filas[0]).toEqual({ id: ID, resultado: estado });
    expect(servicio).toHaveBeenCalledTimes(1);
    expect(servicio.mock.calls[0][0]).toEqual([ID]);
    expect(auditMock).toHaveBeenCalledTimes(1);
  });
});

describe('POST /descartar-masivo — motivo', () => {
  it.each([[undefined], ['abc'], ['   ab  ']])('motivo %j (falta o < 5 caracteres) → 400', async (motivo) => {
    const res = await request(await buildApp()).post(`${BASE}/descartar-masivo`).set('Authorization', await auth('admin')).send({ ids: [ID], motivo });
    expect(res.status).toBe(400);
    expect(descartarMasivoMock).not.toHaveBeenCalled();
  });

  it('el motivo llega recortado al servicio', async () => {
    const res = await request(await buildApp()).post(`${BASE}/descartar-masivo`).set('Authorization', await auth('financiera')).send({ ids: [ID], motivo: '  Duplicado  ' });
    expect(res.status).toBe(200);
    expect(descartarMasivoMock.mock.calls[0][1]).toBe('Duplicado');
  });
});

// ── Bug #15068: reclasificar (preview y ejecución), concepto forzado del masivo y listado por body ───────────────
const reclasificarMock = vi.fn();
const previewMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.reclasificar.js', async (orig) => ({
  ...(await orig<object>()), reclasificar: reclasificarMock, previewReclasificar: previewMock,
}));
const listarMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.service.js', async (orig) => ({
  ...(await orig<object>()), listar: listarMock,
}));

describe.each([['reclasificar-preview', previewMock], ['reclasificar', reclasificarMock]] as const)('POST /%s', (ruta, servicio) => {
  const url = `${BASE}/${ruta}`;
  const cuerpo = { ids: [ID], concepto: 'derecho' };
  beforeEach(() => {
    servicio.mockReset().mockResolvedValue({ resumen: {}, filas: [{ id: ID }] });
  });
  it('auditor → 403 (comprobantes.comprobante.reclasificar); sin token → 401', async () => {
    const r1 = await request(await buildApp()).post(url).set('Authorization', await auth('auditor')).send(cuerpo);
    expect(r1.status).toBe(403);
    expect(r1.body).toMatchObject({ funcion: 'comprobantes.comprobante.reclasificar' });
    expect((await request(await buildApp()).post(url).send(cuerpo)).status).toBe(401);
    expect(servicio).not.toHaveBeenCalled();
  });
  it('validación: sin concepto, concepto inválido, 0 y 101 ids → 400', async () => {
    for (const b of [{ ids: [ID] }, { ids: [ID], concepto: 'x' }, { ids: [], concepto: 'derecho' }, { ids: ids(101), concepto: 'derecho' }]) {
      const res = await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(b);
      expect(res.status).toBe(400);
    }
    expect(servicio).not.toHaveBeenCalled();
  });
  it('financiera: 200, no-store y el servicio recibe ids y concepto', async () => {
    const res = await request(await buildApp()).post(url).set('Authorization', await auth('financiera')).send(cuerpo);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(servicio.mock.calls[0]!.slice(0, 2)).toEqual([[ID], 'derecho']);
  });
  it('un solo rastro de auditoría solo al ejecutar (el preview no audita)', async () => {
    await request(await buildApp()).post(url).set('Authorization', await auth('admin')).send(cuerpo);
    expect(auditMock).toHaveBeenCalledTimes(ruta === 'reclasificar' ? 1 : 0);
  });
});

describe('POST /aplicar-masivo con concepto', () => {
  it('lo pasa al servicio; uno inválido → 400', async () => {
    const ok = await request(await buildApp()).post(`${BASE}/aplicar-masivo`).set('Authorization', await auth('admin')).send({ ids: [ID], concepto: 'soat' });
    expect(ok.status).toBe(200);
    expect(aplicarMasivoMock.mock.calls[0]![2]).toBe('soat');
    const mal = await request(await buildApp()).post(`${BASE}/aplicar-masivo`).set('Authorization', await auth('admin')).send({ ids: [ID], concepto: 'zzz' });
    expect(mal.status).toBe(400);
  });
});

describe('POST /buscar (listado por body)', () => {
  beforeEach(() => { listarMock.mockReset().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 }); });
  it('normaliza placa e id FLIT, combina filtros y no pone la placa en la URL', async () => {
    const res = await request(await buildApp()).post(`${BASE}/buscar`).set('Authorization', await auth('financiera'))
      .send({ placa: ' ab-c 12 ', idFlit: 'f 1', estado: 'aplicado', sinDescuentoBolsa: true, pageSize: 20 });
    expect(res.status).toBe(200);
    expect(listarMock.mock.calls[0]![0]).toMatchObject({ placa: 'ABC12', idFlit: 'F1', estado: 'aplicado', sinDescuentoBolsa: true, page: 1, pageSize: 20 });
  });
  it('placa con menos de 3 caracteres útiles, pageSize > 200 o estado inválido → 400; auditor → 403', async () => {
    for (const b of [{ placa: 'A-' }, { placa: 'AB' }, { pageSize: 500 }, { estado: 'x' }]) {
      expect((await request(await buildApp()).post(`${BASE}/buscar`).set('Authorization', await auth('admin')).send(b)).status).toBe(400);
    }
    expect((await request(await buildApp()).post(`${BASE}/buscar`).set('Authorization', await auth('auditor')).send({})).status).toBe(403);
    expect(listarMock).not.toHaveBeenCalled();
  });
});
