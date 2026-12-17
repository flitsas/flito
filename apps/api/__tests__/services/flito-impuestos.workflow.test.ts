// FLITO Impuestos — workflow (cola, envío, estados). Fase 4 P2. Verifica fronteras (CA-05/CA-10),
// RBAC, envío atómico (CA-04) y 404-no-403, con drizzle mockeado. Invariantes de BD además con smoke.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken, neutralizarEnlaceDe } from '../helpers/auth.js';

// HU #12875: este fichero mide la regla del MÓDULO con roles de fábrica que la frontera por enlace
// cierra hasta la #13426 (decisión (b) del PO); su enlace se neutraliza aquí, a la vista. El cierre lo
// prueban `frontera-por-enlace.test.ts` y `frontera-enlace.centinela.test.ts`.
neutralizarEnlaceDe('proveedor'); // HU #13426: gestor y tránsito llevan su enlace real (organismos_transito)

const selectMock = vi.fn();
const updateMock = vi.fn();
const insertMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, update: updateMock, insert: insertMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
// HU #12825: el análisis post-envío se aísla; su tx.update extra y su cola tienen spec propio
// (flito-impuestos.enviar-analisis.test.ts) y aquí descuadrarían los conteos del mock.
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.analisis.service.js', () => ({
  encolarAnalisis: vi.fn(), marcarEnCursoEnTx: vi.fn().mockResolvedValue([]), reanalizarImpuesto: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

beforeEach(() => { selectMock.mockReset(); updateMock.mockReset(); insertMock.mockReset(); transactionMock.mockReset(); });

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-impuestos/flito-impuestos.routes.js');
  const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
  app.use('/api/flito/impuestos', conAlcance('impuestos', router)); // HU #13426: como en app.ts
  return app;
}
const auth = async (role: string) => `Bearer ${await testToken({ sub: 5, username: 'u@x.io', role: role as never })}`;
const UUID = '00000000-0000-0000-0000-0000000000cc';

describe('flito-impuestos — RBAC', () => {
  it('gestor_impuestos → GET / (cola) 200', async () => {
    // La cola pagina desde la HU #10984: son dos consultas, el conteo y la página.
    // `contextoImpuesto` lee `flito_gestor_organismos` desde la HU #12053: una fila por organismo.
    selectMock.mockReturnValueOnce(chain([{ c: '05001' }]));
    selectMock.mockReturnValueOnce(chain([{ total: 0 }]));   // conteo
    selectMock.mockReturnValueOnce(chain([]));               // página vacía
    const r = await request(await buildApp()).get('/api/flito/impuestos').set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
  });
  it('gestor_impuestos → POST /enviar 403 (solo operaciones)', async () => {
    const r = await request(await buildApp()).post('/api/flito/impuestos/enviar').set('Authorization', await auth('gestor_impuestos')).send({ ids: [UUID] });
    expect(r.status).toBe(403);
  });
  it('auditor → POST /:id/rechazar 403', async () => {
    const r = await request(await buildApp()).post(`/api/flito/impuestos/${UUID}/rechazar`).set('Authorization', await auth('auditor')).send({ motivo: 'x' });
    expect(r.status).toBe(403);
  });
});

describe('flito-impuestos — fronteras (CA-05/CA-10)', () => {
  it('gestor sin NINGÚN organismo → cola vacía', async () => {
    selectMock.mockReturnValueOnce(chain([])); // contexto: la tabla puente no tiene filas suyas
    selectMock.mockReturnValueOnce(chain([{ t: null }])); // HU #13426 (P-4): fallback a users.transito_codigo, vacío
    const r = await request(await buildApp()).get('/api/flito/impuestos').set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
    expect(selectMock).toHaveBeenCalledTimes(2); // puente + fallback (P-4); la cola no: ni el conteo
  });

  it('gestor consulta un impuesto de OTRO organismo → 404 (no 403)', async () => {
    selectMock.mockReturnValueOnce(chain([{ c: '05001' }])); // contexto gestor: organismo 05001
    selectMock.mockReturnValueOnce(chain([{ imp: { id: UUID, organismoCodigo: '08001', estado: 'solicitado' }, dentroDeFrontera: true }]));
    const r = await request(await buildApp()).get(`/api/flito/impuestos/${UUID}`).set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(404);
  });
});

describe('flito-impuestos — envío atómico y estados', () => {
  it('enviar con ids vacío → 400', async () => {
    const r = await request(await buildApp()).post('/api/flito/impuestos/enviar').set('Authorization', await auth('admin')).send({ ids: [] });
    expect(r.status).toBe(400);
  });

  it('enviar (operaciones) → pendiente→en_gestion atómico, responde enviados', async () => {
    // Épica #14713: la fila bloqueada trae la condición; con factura y sin moto/servicio público → habilitado.
    // Bug #15126: y solo se envía el trámite en «Asignado» (`flitEstado`).
    const txSelect = vi.fn().mockReturnValue(chain([{ id: UUID, facturaVentaFlitId: 'FV-1', flitEstado: 'Asignado' }])); // FOR UPDATE SKIP LOCKED
    const txUpdate = vi.fn().mockReturnValue(chain([]));
    const txInsert = vi.fn().mockReturnValue(chain([])); // audit
    transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) => cb({ select: txSelect, update: txUpdate, insert: txInsert }));

    const r = await request(await buildApp()).post('/api/flito/impuestos/enviar').set('Authorization', await auth('admin')).send({ ids: [UUID] });
    expect(r.status).toBe(200);
    expect(r.body.enviados).toEqual([UUID]);
    expect(r.body.excluidos).toEqual([]);
    expect(txUpdate).toHaveBeenCalledTimes(1);
  });

  it('rechazar un impuesto que no está En gestión → 400', async () => {
    selectMock.mockReturnValueOnce(chain([{ imp: { id: UUID, organismoCodigo: '08001', estado: 'pendiente' }, dentroDeFrontera: true }])); // buscarConAcceso
    const r = await request(await buildApp()).post(`/api/flito/impuestos/${UUID}/rechazar`).set('Authorization', await auth('admin')).send({ motivo: 'no procede' });
    expect(r.status).toBe(400);
  });

  // Épica #14783 (decisión 2): el motivo es opcional; lo que se rechaza es el que pasa del tope (500) o un campo ajeno.
  it('reversar con motivo de más de 500 caracteres → 400', async () => {
    const r = await request(await buildApp()).post(`/api/flito/impuestos/${UUID}/reversar`).set('Authorization', await auth('admin')).send({ estadoDestino: 'pendiente', motivo: 'x'.repeat(501) });
    expect(r.status).toBe(400);
  });

  it('reversar con confirmarIrreversible no booleano → 400', async () => {
    const r = await request(await buildApp()).post(`/api/flito/impuestos/${UUID}/reversar`).set('Authorization', await auth('admin')).send({ estadoDestino: 'pendiente', confirmarIrreversible: 'si' });
    expect(r.status).toBe(400);
  });
});
