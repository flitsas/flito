/**
 * Épica #14783 (ADR-0052) — evidencia de soportes retirados y «Ver anterior», contra PostgreSQL de verdad (ROLLBACK; se
 * salta sin `TEST_DATABASE_URL`). La evidencia se lista por registro padre del contexto; el impuesto compartido solo se
 * ve desde un trámite de la MISMA compañía (con `heredadoDe` del dueño) y desde otra compañía es 404 / ausente.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, impuesto, soporte, tramite, vehiculo, type DTx,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/services/storage.js', () => ({ firmarDescargaEntidad: (k: string) => `/api/files?k=${k}` }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { retirarSoporteEnTx } = await import('../../src/shared/soportes/soporte-retiro.js');
const { listarEvidencia, documentoAnterior } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.evidencia.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => abrirDrizzle());
afterAll(async () => cerrarDrizzle());

async function retirar(tx: DTx, b: { usuarioId: number; usuario: string }, soporteId: string, impuestoId: string, tramiteId: string): Promise<string> {
  return retirarSoporteEnTx(tx as never, {
    soporte: { id: soporteId, tipo: 'recibo_impuesto', nombreArchivo: 'pago-viejo.pdf', soatId: null, impuestoId, derechoId: null },
    accion: 'eliminado', via: 'cambio', contexto: 'impuesto', tramiteId, vigente: null, yaEnviadoAFlit: true,
    actor: { userId: b.usuarioId, username: b.usuario }, tramitesHistorial: [tramiteId],
  });
}

describeDb('Épica #14783 — evidencia (PostgreSQL real, ROLLBACK)', () => {
  it('lista la evidencia del impuesto en su contexto y en el del hermano de la misma compañía (heredadoDe); otra compañía no la ve', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const dueno = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const i = await impuesto(tx, { tramiteId: dueno, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
      const misma = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const otra = await tramite(tx, { vehiculoId: v, companiaId: b.companiaB, org: b.org });
      const p = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i, nombre: 'pago-viejo.pdf' });
      const evId = await retirar(tx, b, p, i, dueno);

      const desdeImpuesto = await listarEvidencia({ contexto: 'impuesto', id: i }, tx as never);
      expect(desdeImpuesto).toEqual([expect.objectContaining({
        id: evId, accion: 'eliminado', via: 'cambio', registro: 'impuesto', nombreAnterior: 'pago-viejo.pdf', nombreVigente: null,
        yaEnviadoAFlit: true, heredadoDe: null,
      })]);
      const desdeHermano = await listarEvidencia({ contexto: 'tramite', id: misma }, tx as never);
      expect(desdeHermano![0]!.heredadoDe).toEqual({ tramiteId: dueno, idFlit: expect.stringMatching(/^R14783-/) });
      expect(await listarEvidencia({ contexto: 'tramite', id: dueno }, tx as never)).toEqual([expect.objectContaining({ heredadoDe: null })]);
      expect(await listarEvidencia({ contexto: 'tramite', id: otra }, tx as never)).toEqual([]);

      expect(await documentoAnterior({ contexto: 'tramite', id: misma }, evId, tx as never)).toEqual({
        url: expect.stringContaining('/api/files?k=t14783/'), nombreArchivo: 'pago-viejo.pdf', contentType: 'application/pdf',
      });
      expect(await documentoAnterior({ contexto: 'tramite', id: otra }, evId, tx as never)).toBeNull();
      expect(await listarEvidencia({ contexto: 'soat', id: '00000000-0000-4000-8000-000000000000' }, tx as never)).toBeNull();
    });
  });

  it('el mismo soporte no se retira dos veces (409 de dominio, no 500)', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
      const p = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await retirar(tx, b, p, i, t);
      await expect(retirar(tx, b, p, i, t)).rejects.toMatchObject({ name: 'SoporteYaRetiradoError' });
    });
  });
});
