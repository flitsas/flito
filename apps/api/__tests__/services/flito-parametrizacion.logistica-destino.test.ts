// Épica #15021, bloque 2 (G7) — `logisticaDestino` de la compañía en parametrización:
// `GET /api/flito/parametrizacion/companias` lo lee y `PATCH …/companias/:id` lo escribe.
//
// Es el destino POR DEFECTO de lo que el mensajero recoge al cerrar la OT (`flit` = oficina, `cliente` = entrega directa).
// El cierre lo lee vigente (`FOR SHARE`), así que el cambio rige para las OT que se cierren desde ese momento (S8).
//
// Como en `flito-parametrizacion.companias-gestor.test.ts`: se mide el `set` del UPDATE (espía), no el eco del mock,
// y cada 400 comprueba además que NO hubo UPDATE.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { testToken } from '../helpers/auth.js';

const kdb = createKeyedDb();
const espia = crearEspia(kdb);

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const COMPANIA = 1;

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');
  const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');
  app.use('/api/flito/parametrizacion', router);
  app.use(errorHandler);
  return app;
}

const auth = async () => `Bearer ${await testToken({ sub: 1, username: 'ops@flito.co', role: 'admin' })}`;

/** La fila de `clients` proyectada al DTO (sin datos personales: nombre y NIT de una compañía ficticia). */
const filaCompania = (over: Record<string, unknown> = {}) => ({
  id: COMPANIA, name: 'Acme', document: '900', active: true,
  soatAutogestionable: false, soatSinTramite: false, flitoProveedorSoatSinTramiteId: null,
  impuestosAutogestionable: false, logisticaAutogestionable: false, flitoProveedorLogisticaId: null,
  logisticaPermiteParcial: false, logisticaDestino: 'flit',
  flitoCarpetaStorage: null, flitoToleranciaValorImpuesto: '0', ...over,
});

const patch = async (cuerpo: Record<string, unknown>) =>
  request(await buildApp())
    .patch(`/api/flito/parametrizacion/companias/${COMPANIA}`)
    .set('Authorization', await auth())
    .send(cuerpo);

beforeEach(() => {
  kdb.reset();
  espia.reiniciar();
});

describe('Épica #15021 (G7) — destino por defecto de la compañía al cerrar la OT', () => {
  it('GET /companias lee el defecto `flit` (Q2: las existentes quedan en `flit`)', async () => {
    kdb.when.scenario({ clients: [filaCompania()] });
    const res = await request(await buildApp())
      .get('/api/flito/parametrizacion/companias')
      .set('Authorization', await auth());
    expect(res.status).toBe(200);
    expect(res.body).toEqual([expect.objectContaining({ id: COMPANIA, logisticaDestino: 'flit' })]);
  });

  it('PATCH escribe `cliente` y la respuesta lo devuelve', async () => {
    kdb.when.scenario({ clients: [{ id: COMPANIA, soatAutogestionable: false, impuestosAutogestionable: false, logisticaAutogestionable: false }] });
    kdb.when.update('clients', [filaCompania({ logisticaDestino: 'cliente' })]);
    const res = await patch({ logisticaDestino: 'cliente' });
    expect(res.status).toBe(200);
    expect(espia.updatesEn('clients').at(-1)?.datos).toEqual({ logisticaDestino: 'cliente' });
    expect(res.body).toMatchObject({ id: COMPANIA, logisticaDestino: 'cliente' });
  });

  it('PATCH con un valor fuera del enum → 400 y no escribe', async () => {
    kdb.when.scenario({ clients: [{ id: COMPANIA }] });
    const res = await patch({ logisticaDestino: 'bodega' });
    expect(res.status).toBe(400);
    expect(espia.updatesEn('clients')).toHaveLength(0);
  });

  it('`logisticaDestino` viaja con los campos generales: sin `parametrizacion.companias.editar` → 403 y no escribe', async () => {
    kdb.when.scenario({ clients: [{ id: COMPANIA }] });
    const res = await request(await buildApp())
      .patch(`/api/flito/parametrizacion/companias/${COMPANIA}`)
      .set('Authorization', `Bearer ${await testToken({ sub: 2, username: 'aud@flito.co', role: 'auditor' })}`)
      .send({ logisticaDestino: 'cliente' });
    expect(res.status).toBe(403);
    expect(espia.updatesEn('clients')).toHaveLength(0);
  });
});
