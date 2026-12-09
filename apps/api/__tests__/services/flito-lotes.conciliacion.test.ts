// Épica #14782 (ADR-0057 §4) — Conciliación del lote «entregado» para FLIT 2.
//   · `estadoLote()` (shared-types, puro) en todas sus transiciones; nunca deriva `anulado`.
//   · El barrido `conciliarLotes()` contra Postgres real (TEST_DATABASE_URL; transacción que se revierte):
//     entregado/aprobado → aplicado; anulado/rechazado → retirado; retroceso en FLIT 2 (estado FLITO sigue asignado)
//     → sigue pendiente (R1); vencido → expirado; cierre del lote; idempotencia (2 corridas); lotes cerrados no se tocan.
//   · `conciliarLotesSeguro()` nunca lanza.
import { describe, it, expect, vi } from 'vitest';
import { estadoLote } from '@operaciones/shared-types';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { actual, compania, drizzleSobre, loteManual, organismo, SQL_0339, tramiteListo, type Tx } from '../helpers/lotes-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => ({ db: (await import('../helpers/lotes-fixtures.js')).dbProxy, getPoolStats: vi.fn() }));

const { conciliarLotes, conciliarLotesSeguro } = await import('../../src/modules/flito-lotes/flito-lotes.conciliacion.js');

describe('estadoLote() — RN-LOT-06', () => {
  it.each([
    [{ nItems: 3, aplicados: 0, pendientes: 3, vencido: false }, 'generado', true],
    [{ nItems: 3, aplicados: 1, pendientes: 2, vencido: false }, 'parcial', true],
    [{ nItems: 3, aplicados: 3, pendientes: 0, vencido: false }, 'aplicado', false],
    [{ nItems: 3, aplicados: 2, pendientes: 0, vencido: false }, 'aplicado', false], // 2 aplicados + 1 retirado
    [{ nItems: 3, aplicados: 0, pendientes: 0, vencido: false }, 'expirado', false], // todos retirados
    [{ nItems: 3, aplicados: 1, pendientes: 2, vencido: true }, 'expirado', false], // vence con pendientes: k de n
    [{ nItems: 3, aplicados: 0, pendientes: 3, vencido: true }, 'expirado', false],
    [{ nItems: 3, aplicados: 3, pendientes: 0, vencido: true }, 'aplicado', false], // aplicado en el mismo barrido que venció
  ])('%j → %s', (c, estado, abierto) => {
    expect(estadoLote(c)).toEqual({ estado, abierto });
  });

  it('nunca devuelve `anulado` (terminal, solo lo pone «Anular lote»)', () => {
    for (const vencido of [true, false]) for (const ap of [0, 1, 2]) for (const pe of [0, 1, 2]) {
      expect(estadoLote({ nItems: 4, aplicados: ap, pendientes: pe, vencido }).estado).not.toBe('anulado');
    }
  });
});

async function conBase(fn: (tx: Tx) => Promise<void>): Promise<void> {
  const sqlBase = abrirBase();
  try {
    await enTx(sqlBase, async (tx) => {
      await tx.unsafe(SQL_0339);
      actual.db = drizzleSobre(tx, sqlBase.options);
      await fn(tx);
    });
  } finally {
    actual.db = null;
    await sqlBase.end();
  }
}

const itemsDe = async (tx: Tx, lote: string) =>
  (await tx`SELECT t.id_flit AS r, i.resultado, i.flit_estado_final AS fin, (i.conciliado_en IS NOT NULL) AS conciliado
    FROM flito_lotes_cambio_estado_items i JOIN flito_tramites t ON t.id = i.tramite_id WHERE i.lote_id = ${lote} ORDER BY i.orden`);
const loteDe = async (tx: Tx, lote: string) =>
  (await tx`SELECT estado, n_aplicados, (cerrado_en IS NOT NULL) AS cerrado, actualizado_en FROM flito_lotes_cambio_estado WHERE id = ${lote}`)[0]!;

describe.skipIf(!URL_BASE)('conciliarLotes() — barrido en Postgres real', () => {
  it('entregado/aprobado → aplicado, anulado/rechazado → retirado, retroceso en FLIT 2 → pendiente; lote parcial', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(() => tramiteListo(tx, cia, org)));
      const lote = await loteManual(tx, [a!, b!, c!, d!, e!]);
      await tx`UPDATE flito_tramites SET estado = 'entregado', flit_estado = 'Entregado' WHERE id = ${a!.id}`;
      await tx`UPDATE flito_tramites SET estado = 'aprobado', flit_estado = 'Aprobado' WHERE id = ${b!.id}`;
      await tx`UPDATE flito_tramites SET estado = 'anulado', flit_estado = 'Anulado' WHERE id = ${c!.id}`;
      await tx`UPDATE flito_tramites SET flit_estado = 'Preparado' WHERE id = ${d!.id}`; // R1: el sync conserva `asignado`
      const r = await conciliarLotes();
      expect(r).toEqual({ aplicados: 2, retirados: 1, expirados: 0, lotesActualizados: 1 });
      const items = await itemsDe(tx, lote);
      expect(items.map((i) => [i.resultado, i.fin, i.conciliado])).toEqual([
        ['aplicado', 'Entregado', true], ['aplicado', 'Aprobado', true], ['retirado', 'Anulado', true],
        ['pendiente', null, false], ['pendiente', null, false],
      ]);
      expect(await loteDe(tx, lote)).toMatchObject({ estado: 'parcial', n_aplicados: 2, cerrado: false });
    });
  });

  it('todos aplicados → `aplicado` y cerrado; la 2.ª corrida no cambia nada (idempotente)', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const b = await tramiteListo(tx, cia, org);
      const lote = await loteManual(tx, [a, b]);
      await tx`UPDATE flito_tramites SET estado = 'entregado' WHERE id IN (${a.id}, ${b.id})`;
      await conciliarLotes();
      const tras1 = await loteDe(tx, lote);
      expect(tras1).toMatchObject({ estado: 'aplicado', n_aplicados: 2, cerrado: true });
      expect(await conciliarLotes()).toEqual({ aplicados: 0, retirados: 0, expirados: 0, lotesActualizados: 0 });
      expect(await loteDe(tx, lote)).toEqual(tras1);
    });
  });

  it('todos retirados antes de vencer → `expirado` y cerrado (0 de n)', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const lote = await loteManual(tx, [a]);
      await tx`UPDATE flito_tramites SET estado = 'rechazado' WHERE id = ${a.id}`;
      await conciliarLotes();
      expect(await loteDe(tx, lote)).toMatchObject({ estado: 'expirado', n_aplicados: 0, cerrado: true });
    });
  });

  it('vencido → ítems pendientes `expirado`, lo aplicado se conserva y el lote cierra `expirado` (k de n)', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const b = await tramiteListo(tx, cia, org);
      const lote = await loteManual(tx, [a, b], { vencido: true });
      await tx`UPDATE flito_tramites SET estado = 'entregado', flit_estado = 'Entregado' WHERE id = ${a.id}`;
      const r = await conciliarLotes();
      expect(r).toMatchObject({ aplicados: 1, expirados: 1 });
      expect((await itemsDe(tx, lote)).map((i) => i.resultado)).toEqual(['aplicado', 'expirado']);
      expect(await loteDe(tx, lote)).toMatchObject({ estado: 'expirado', n_aplicados: 1, cerrado: true });
      // El trámite liberado ya no está pendiente en ningún lote: el índice único parcial lo deja entrar a otro.
      expect((await tx`SELECT count(*)::int AS n FROM flito_lotes_cambio_estado_items WHERE tramite_id = ${b.id} AND resultado = 'pendiente'`)[0]!.n).toBe(0);
    });
  });

  it('un lote cerrado (anulado) no se toca aunque su trámite cambie', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const lote = await loteManual(tx, [a]);
      await tx`UPDATE flito_lotes_cambio_estado_items SET resultado = 'retirado', conciliado_en = now() WHERE lote_id = ${lote}`;
      await tx`UPDATE flito_lotes_cambio_estado SET estado = 'anulado', cerrado_en = now() WHERE id = ${lote}`;
      await tx`UPDATE flito_tramites SET estado = 'entregado' WHERE id = ${a.id}`;
      expect(await conciliarLotes()).toEqual({ aplicados: 0, retirados: 0, expirados: 0, lotesActualizados: 0 });
      expect(await loteDe(tx, lote)).toMatchObject({ estado: 'anulado', cerrado: true });
    });
  });
});

describe('conciliarLotesSeguro() — nunca lanza', () => {
  it('si la conciliación falla, devuelve null (el tick de FLIT 2 sigue)', async () => {
    actual.db = { transaction: () => Promise.reject(new Error('caída')) } as never;
    try {
      await expect(conciliarLotesSeguro()).resolves.toBeNull();
    } finally {
      actual.db = null;
    }
  });
});
