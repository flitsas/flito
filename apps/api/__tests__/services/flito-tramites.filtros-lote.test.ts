// Épica #14782 (ADR-0057 §5) — Bandeja de trámites: filtros del lote para FLIT 2 y campos de fila `lote`/`asignadoDesde`.
//   · Puro (siempre): el parseo de la query (`filtrosDesdeQuery`): valores fuera de forma se ignoran; `loteDeFila`.
//   · Postgres real (TEST_DATABASE_URL; transacción que se revierte): `listar()` con asignadoDesde/Hasta, antigüedad en
//     Asignado, lote=sin|abierto|<uuid>, listosLote, y los campos de fila. El conteo (`conteoBase`) cuadra con la página.
import { describe, it, expect, vi } from 'vitest';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import { actual, compania, drizzleSobre, loteManual, organismo, soat, SQL_0339, tramite, tramiteListo, type Tx } from '../helpers/lotes-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => ({ db: (await import('../helpers/lotes-fixtures.js')).dbProxy, getPoolStats: vi.fn() }));

const { filtrosDesdeQuery } = await import('../../src/modules/flito-tramites/flito-tramites.filtros.js');
const { loteDeFila } = await import('../../src/modules/flito-tramites/flito-tramites.filtros-lote.js');
const { listar } = await import('../../src/modules/flito-tramites/flito-tramites.service.js');

const LOTE = '11111111-1111-4111-8111-111111111111';

describe('filtrosDesdeQuery — filtros del lote (un valor fuera de forma se ignora, no falla)', () => {
  it('acepta los válidos', () => {
    expect(filtrosDesdeQuery({
      asignadoDesde: '2026-12-01', asignadoHasta: '2026-12-09', asignadoDiasMin: '3', asignadoDiasMax: '0', lote: LOTE, listosLote: '1',
    })).toMatchObject({ asignadoDesde: '2026-12-01', asignadoHasta: '2026-12-09', asignadoDiasMin: 3, asignadoDiasMax: 0, lote: LOTE, listosLote: true });
    expect(filtrosDesdeQuery({ lote: 'sin' }).lote).toBe('sin');
    expect(filtrosDesdeQuery({ lote: 'abierto' }).lote).toBe('abierto');
  });

  it('ignora los inválidos', () => {
    expect(filtrosDesdeQuery({
      asignadoDesde: '09/12/2026', asignadoDiasMin: '-1', asignadoDiasMax: '2.5', lote: 'LT-0007', listosLote: 'si',
    })).toMatchObject({ asignadoDesde: undefined, asignadoDiasMin: undefined, asignadoDiasMax: undefined, lote: undefined, listosLote: undefined });
  });

  it('loteDeFila: chip «En LT-NNNN» solo con lote vigente', () => {
    expect(loteDeFila({ loteElegible: true, loteAbiertoId: null, loteAbiertoNumero: null, loteAsignadoDesde: '2026-12-01T00:00:00.000Z' }))
      .toEqual({ lote: { elegible: true, abierto: null }, asignadoDesde: '2026-12-01T00:00:00.000Z' });
    expect(loteDeFila({ loteElegible: false, loteAbiertoId: LOTE, loteAbiertoNumero: 7, loteAsignadoDesde: null }))
      .toEqual({ lote: { elegible: false, abierto: { id: LOTE, codigo: 'LT-0007' } }, asignadoDesde: null });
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

describe.skipIf(!URL_BASE)('listar() con los filtros del lote — Postgres real', () => {
  it('lote, listosLote, fecha y antigüedad en Asignado; campos de fila; el total cuadra', async () => {
    await conBase(async (tx) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const listo = await tramiteListo(tx, cia, org);
      const enLote = await tramiteListo(tx, cia, org);
      const pend = await tramite(tx, { companiaId: cia, organismo: org }); await soat(tx, pend, 'pendiente');
      const prep = await tramiteListo(tx, cia, org, { flitEstado: 'Preparado' });
      const lote = await loteManual(tx, [enLote]);
      const numero = (await tx`SELECT numero FROM flito_lotes_cambio_estado WHERE id = ${lote}`)[0]!.numero as number;
      // Entrada a Asignado: el último cambio de flit_estado en el historial (hace 5 días para `listo`).
      await tx`INSERT INTO flito_tramite_historial (tramite_id, campo, valor_anterior, valor_nuevo, origen, created_at)
        VALUES (${listo.id}, 'flit_estado', 'Preparado', 'Asignado', 'sync', now() - interval '5 days')`;
      const buscar = listo.idFlit.split('-').slice(0, 2).join('-');
      const ids = async (extra: Record<string, unknown>) => {
        const r = await listar({ buscar, pageSize: 200, ...extra });
        expect(r.total).toBe(r.items.length);
        return r.items.map((i) => i.tramiteId).sort();
      };
      const orden = (...xs: { id: string }[]) => xs.map((x) => x.id).sort();

      expect(await ids({})).toEqual(orden(listo, enLote, pend, prep));
      expect(await ids({ listosLote: true })).toEqual(orden(listo));
      expect(await ids({ lote: 'abierto' })).toEqual(orden(enLote));
      expect(await ids({ lote: 'sin' })).toEqual(orden(listo, pend, prep));
      expect(await ids({ lote })).toEqual(orden(enLote));
      expect(await ids({ asignadoDiasMin: 5 })).toEqual(orden(listo));
      expect(await ids({ asignadoDiasMin: 4, asignadoDiasMax: 5 })).toEqual(orden(listo));
      expect(await ids({ asignadoDiasMax: 4 })).toEqual(orden(enLote, pend)); // prep no está en Asignado en FLIT 2
      // La fecha del día de entrada, en la zona de la sesión (la misma con la que el filtro castea `::date`).
      const hace5 = (await tx`SELECT to_char((now() - interval '5 days')::date, 'YYYY-MM-DD') AS d`)[0]!.d as string;
      expect(await ids({ asignadoDesde: hace5, asignadoHasta: hace5 })).toEqual(orden(listo));

      const filas = new Map((await listar({ buscar, pageSize: 200 })).items.map((i) => [i.tramiteId, i]));
      expect(filas.get(listo.id)!.lote).toEqual({ elegible: true, abierto: null });
      expect(new Date(filas.get(listo.id)!.asignadoDesde!).getTime()).toBeLessThan(Date.now() - 4 * 86_400_000);
      expect(filas.get(enLote.id)!.lote).toEqual({ elegible: false, abierto: { id: lote, codigo: `LT-${String(numero).padStart(4, '0')}` } });
      expect(filas.get(pend.id)!.lote.elegible).toBe(false);
      expect(filas.get(prep.id)!.asignadoDesde).toBeNull();
    });
  });
});
