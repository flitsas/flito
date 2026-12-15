// HU #14104 (Feature #14089) — proveedor de logística por compañía: la regla «encendida exige proveedor» en
// `PATCH /api/flito/parametrizacion/companias/:id`, el resolvedor `proveedorDeCompania` y el bloqueo de inactivar un
// proveedor asignado (se mide en `db/proveedores-gestion.test.ts`, HU #14334 AC1). La migración 0279 se valida en la BD (HANDOFF).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { testToken } from '../helpers/auth.js';

const kdb = createKeyedDb();
const espia = crearEspia(kdb);
const auditMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const COMPANIA = 1;
const PROV = '14104000-0000-4000-8000-000000000001';
const OTRO = '14104000-0000-4000-8000-000000000002';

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

const filaCompania = (over: Record<string, unknown> = {}) => ({
  id: COMPANIA, name: 'Acme', document: '900', active: true,
  soatAutogestionable: false, soatSinTramite: false, impuestosAutogestionable: false,
  logisticaAutogestionable: false, flitoProveedorLogisticaId: PROV, logisticaPermiteParcial: false,
  flitoCarpetaStorage: null, flitoToleranciaValorImpuesto: '0', flitoProveedorSoatSinTramiteId: null, ...over,
});

function escenario(previa: { logisticaAutogestionable: boolean; proveedorLogisticaId: string | null },
  proveedores: { id: string; nombre: string; activo: boolean }[] = [{ id: PROV, nombre: 'Andina', activo: true }],
  devuelve: Record<string, unknown> = filaCompania()) {
  // Épica #14713: el PATCH relee las banderas de autogestión con la fila bloqueada (`FOR NO KEY UPDATE`); son las
  // mismas que devuelve el UPDATE (`filaCompania`), así que la reconciliación por modalidad no actúa.
  kdb.when.scenario({ clients: [{ id: COMPANIA, proveedorSinTramiteId: null, soatAutogestionable: false, impuestosAutogestionable: false, ...previa }], flito_proveedores: proveedores, flito_proveedores_logistica: proveedores });
  kdb.when.update('clients', [devuelve]);
}
const patch = async (cuerpo: Record<string, unknown>) =>
  request(await buildApp()).patch(`/api/flito/parametrizacion/companias/${COMPANIA}`).set('Authorization', await auth()).send(cuerpo);
const setEscrito = () => espia.updatesEn('clients').at(-1)?.datos;

beforeEach(() => { kdb.reset(); espia.reiniciar(); auditMock.mockClear(); });

describe('AC1 — encender sin proveedor → 422', () => {
  it('apagada→encendida sin proveedor: 422, campo y CERO escrituras', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: null });
    const r = await patch({ logisticaAutogestionable: false });
    expect(r.status).toBe(422);
    expect(r.body.campo).toBe('proveedorLogisticaId');
    expect(espia.updatesEn('clients')).toHaveLength(0);
  });

  it('encendida con proveedor y se lo quitan (null) → 422', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: PROV });
    const r = await patch({ proveedorLogisticaId: null });
    expect(r.status).toBe(422);
    expect(espia.updatesEn('clients')).toHaveLength(0);
  });

  it('encender enviando el proveedor activo → 200 y se escriben ambos', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: null });
    const r = await patch({ logisticaAutogestionable: false, proveedorLogisticaId: PROV });
    expect(r.status).toBe(200);
    // Épica #15021 [P-C]: al encender la logística (autogestionada → administrada) se fija `logistica_habilitada_en = now()`.
    expect(setEscrito()).toEqual({ logisticaAutogestionable: false, flitoProveedorLogisticaId: PROV, logisticaHabilitadaEn: expect.anything() });
    expect(r.body.proveedorLogisticaId).toBe(PROV);
  });

  it('proveedor inexistente o inactivo → 422 y CERO escrituras', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: null }, []);
    expect((await patch({ logisticaAutogestionable: false, proveedorLogisticaId: OTRO })).status).toBe(422);
    kdb.reset(); espia.reiniciar();
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: null }, [{ id: PROV, nombre: 'Andina', activo: false }]);
    const r = await patch({ logisticaAutogestionable: false, proveedorLogisticaId: PROV });
    expect(r.status).toBe(422);
    expect(String(r.body.error)).toMatch(/inactivo/i);
    expect(espia.updatesEn('clients')).toHaveLength(0);
  });

  it('un PATCH que NO toca la logística no falla por una encendida sin proveedor (las existentes al migrar)', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: null });
    const r = await patch({ logisticaPermiteParcial: true });
    expect(r.status).toBe(200);
    expect(setEscrito()).toEqual({ logisticaPermiteParcial: true });
  });
});

describe('AC2 / AC5 — apagar la logística', () => {
  it('con proveedor asignado se guarda (200) y el proveedor se conserva', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: PROV }, undefined, filaCompania({ logisticaAutogestionable: true }));
    const r = await patch({ logisticaAutogestionable: true });
    expect(r.status).toBe(200);
    expect(setEscrito()).toEqual({ logisticaAutogestionable: true });
    expect(r.body.logisticaAutogestionable).toBe(true);
  });

  it('apagada y sin proveedor es válido (autogestionable nunca exige proveedor)', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: null }, undefined, filaCompania({ logisticaAutogestionable: true, flitoProveedorLogisticaId: null }));
    const r = await patch({ logisticaAutogestionable: true });
    expect(r.status).toBe(200);
  });
});

describe('AC4 — resolvedor único proveedorDeCompania', () => {
  it('devuelve el id del proveedor, o null si no tiene o la compañía no existe', async () => {
    const { proveedorDeCompania } = await import('../../src/modules/flito-parametrizacion/flito-logistica-proveedor-compania.service.js');
    kdb.when.scenario({ clients: [{ id: COMPANIA, proveedorId: PROV }] });
    expect(await proveedorDeCompania(kdb.db as never, COMPANIA)).toBe(PROV);
    kdb.reset();
    kdb.when.scenario({ clients: [{ id: COMPANIA, proveedorId: null }] });
    expect(await proveedorDeCompania(kdb.db as never, COMPANIA)).toBeNull();
    kdb.reset();
    kdb.when.scenario({ clients: [] });
    expect(await proveedorDeCompania(kdb.db as never, 999)).toBeNull();
  });
});

describe('AC3 — migración 0279 (forma del SQL; la ejecución real se valida en la BD)', () => {
  const sql = readFileSync(resolve(__dirname, '../../src/db/migrations/0279_flito_clients_proveedor_logistica.sql'), 'utf8');
  it('idempotente, FK RESTRICT, índice y SIN backfill de proveedor', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS flito_proveedor_logistica_id uuid/);
    expect(sql).toMatch(/pg_constraint WHERE conname = 'clients_flito_proveedor_logistica_id_fkey'/);
    expect(sql).toMatch(/ON DELETE RESTRICT/);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_clients_flito_proveedor_logistica/);
    expect(sql).not.toMatch(/^\s*(UPDATE|INSERT)\b/im);
  });
});

describe('HU #14346 y Épica #15055 — el PATCH reasigna los documentos en su transacción', () => {
  const NUEVO = OTRO;
  const conNuevo = () => [{ id: NUEVO, nombre: 'Nuevo', activo: true }];
  const previa = (proveedorId: string | null) => ({ logisticaAutogestionable: false, proveedorLogisticaId: proveedorId });

  it('AC5: cambiar de proveedor actualiza los documentos, con la compañía bloqueada, antes del UPDATE de la compañía; la auditoría cuenta los reasignados', async () => {
    escenario(previa(PROV), conNuevo());
    kdb.when.update('flito_logistica_documentos', [{ id: 'd1' }, { id: 'd2' }]);
    const r = await patch({ proveedorLogisticaId: NUEVO });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos').at(-1)?.datos).toMatchObject({ proveedorLogisticaId: NUEVO });
    expect(auditMock.mock.calls[0]![1].detail).toContain('Documentos reasignados: 2');
    expect(JSON.stringify(auditMock.mock.calls[0]![1])).not.toMatch(/d1|d2/);
  });

  it('reenviar el mismo proveedor llega al UPDATE de documentos y la auditoría cuenta los reasignados', async () => {
    escenario(previa(PROV));
    kdb.when.update('flito_logistica_documentos', [{ id: 'd1' }]);
    const r = await patch({ proveedorLogisticaId: PROV });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos').at(-1)?.datos).toMatchObject({ proveedorLogisticaId: PROV });
    expect(auditMock.mock.calls[0]![1].detail).toContain('Documentos reasignados: 1');
  });

  it('reenviar el mismo proveedor sin nada que reasignar: la auditoría no menciona documentos', async () => {
    escenario(previa(PROV));
    kdb.when.update('flito_logistica_documentos', []);
    const r = await patch({ proveedorLogisticaId: PROV });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(1);
    expect(auditMock.mock.calls[0]![1].detail).not.toContain('Documentos reasignados');
  });

  it('AC7: quitar el proveedor no toca los documentos', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: PROV });
    const r = await patch({ proveedorLogisticaId: null });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(0);
  });

  it('un PATCH que no trae el proveedor no toca los documentos', async () => {
    escenario(previa(PROV));
    const r = await patch({ logisticaPermiteParcial: true });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(0);
  });

  it('si el proveedor nuevo no es usable, no se reasigna nada', async () => {
    escenario(previa(PROV), [{ id: NUEVO, nombre: 'Nuevo', activo: false }]);
    const r = await patch({ proveedorLogisticaId: NUEVO });
    expect(r.status).toBe(422);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(0);
  });
});

describe('ADR-0064 — si la compañía queda autogestionada, el proveedor enviado solo recibe los documentos de los trámites agregados a la cuenta', () => {
  /** El WHERE real del único UPDATE de documentos: la selección es SQL y el doble no la ejecuta (la prueba con base, sí). */
  const whereDocumentos = () => {
    const updates = espia.updatesEn('flito_logistica_documentos');
    expect(updates).toHaveLength(1);
    return new PgDialect().sqlToQuery(updates[0]!.condiciones[0] as SQL).sql;
  };
  const autogestionada = (proveedorLogisticaId: string | null) => ({ logisticaAutogestionable: true, proveedorLogisticaId });
  const dosActivos = [{ id: OTRO, nombre: 'Nuevo', activo: true }];
  const quedaAutogestionada = filaCompania({ logisticaAutogestionable: true, flitoProveedorLogisticaId: OTRO });

  it('autogestionada que cambia de proveedor: reasigna con la condición de excepción viva, y la auditoría cuenta los reasignados', async () => {
    escenario(autogestionada(PROV), dosActivos, quedaAutogestionada);
    kdb.when.update('flito_logistica_documentos', [{ id: 'd1' }]);
    const r = await patch({ proveedorLogisticaId: OTRO });
    expect(r.status).toBe(200);
    expect(setEscrito()).toEqual({ flitoProveedorLogisticaId: OTRO });
    expect(whereDocumentos()).toContain('flito_excepciones_autogestion');
    expect(espia.updatesEn('flito_logistica_documentos')[0]!.datos).toMatchObject({ proveedorLogisticaId: OTRO });
    expect(auditMock.mock.calls[0]![1].detail).toContain('Documentos reasignados: 1');
  });

  it('el mismo PATCH apaga la logística y cambia de proveedor: la misma condición, sin mirar la bandera que aún no se escribe', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: PROV }, dosActivos, quedaAutogestionada);
    expect((await patch({ logisticaAutogestionable: true, proveedorLogisticaId: OTRO })).status).toBe(200);
    expect(whereDocumentos()).toContain('flito_excepciones_autogestion');
    expect(whereDocumentos()).not.toContain('logistica_autogestionable');
  });

  it('encendida, o encendida en el mismo PATCH: pasan todos, sin la condición de excepción; ni se filtra por tipo ni pasan los de una OT viva', async () => {
    for (const [antes, cuerpo] of [
      [{ logisticaAutogestionable: false, proveedorLogisticaId: PROV }, { proveedorLogisticaId: OTRO }],
      [autogestionada(PROV), { logisticaAutogestionable: false, proveedorLogisticaId: OTRO }],
    ] as const) {
      kdb.reset(); espia.reiniciar();
      escenario(antes, dosActivos);
      expect((await patch(cuerpo)).status).toBe(200);
      expect(whereDocumentos()).not.toContain('flito_excepciones_autogestion');
      expect(whereDocumentos()).not.toContain('"tipo"');
      expect(whereDocumentos()).toContain('flito_logistica_recogida_items');
    }
  });

  it('apagarla sin enviar proveedor no reasigna ninguno', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: PROV }, undefined, filaCompania({ logisticaAutogestionable: true }));
    expect((await patch({ logisticaAutogestionable: true })).status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(0);
  });

  it('al encender la logística conservando su proveedor, sus documentos pasan a él y la auditoría los cuenta', async () => {
    escenario({ logisticaAutogestionable: true, proveedorLogisticaId: PROV });
    kdb.when.update('flito_logistica_documentos', [{ id: 'd1' }, { id: 'd2' }, { id: 'd3' }]);
    const r = await patch({ logisticaAutogestionable: false });
    expect(r.status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(1);
    expect(auditMock.mock.calls[0]![1].detail).toContain('Documentos reasignados: 3');
    expect(auditMock.mock.calls[0]![1].detail).not.toContain('Proveedor de logística');
  });

  it('un PATCH que no toca la logística de una compañía encendida no reasigna', async () => {
    escenario({ logisticaAutogestionable: false, proveedorLogisticaId: PROV });
    expect((await patch({ logisticaPermiteParcial: true })).status).toBe(200);
    expect(espia.updatesEn('flito_logistica_documentos')).toHaveLength(0);
  });
});
