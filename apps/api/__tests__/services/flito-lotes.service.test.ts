// Épica #14782 (ADR-0057) — Servicio de lotes «entregado» para FLIT 2.
//   · Puro (siempre): `textoLote()` (cabecera, U+00B7, tabulador, sin PII) y el detalle del audit.
//   · Postgres real (TEST_DATABASE_URL; transacción que se revierte): generación por ids y por filtro (k de n, descartes,
//     texto en orden, LT-NNNN correlativo, nCompanias), lo que está en un lote abierto no entra y lo vencido sí vuelve,
//     422 si está vacío, listado/detalle/ítems y «Anular lote» (R2: libera pendientes, conserva lo aplicado, 409, 404).
import { randomUUID } from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { abrirBase, enTx, sembrarAdminActivo, URL_BASE } from '../helpers/base-en-tx.js';
import {
  actual, compania, drizzleSobre, loteManual, organismo, soat, SQL_0339, tramite, tramiteListo, type Tx,
} from '../helpers/lotes-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => ({ db: (await import('../helpers/lotes-fixtures.js')).dbProxy, getPoolStats: vi.fn() }));

const svc = await import('../../src/modules/flito-lotes/flito-lotes.service.js');
const { textoLote, detalleAuditGenerado, generarLote, previsualizarLote, anularLote, listarLotes, detalleLote, itemsLote,
  LoteVacioError, LoteCerradoError, LoteNoEncontradoError } = svc;

const G1 = '3f1c0000-0000-4000-8000-000000000001';
const G2 = '3f1c0000-0000-4000-8000-000000000002';

describe('textoLote() — RN-LOT-11', () => {
  it('cabecera con U+00B7, una línea `idFlit2<TAB>radicado` por ítem, en el orden dado', () => {
    expect(textoLote(7, [{ idFlit2: G1, radicado: '2026-000123' }, { idFlit2: G2, radicado: '2026-000124' }])).toBe(
      `LOTE LT-0007 · destino=entregado · n=2\n${G1}\t2026-000123\n${G2}\t2026-000124`,
    );
    expect(textoLote(12345, [])).toBe('LOTE LT-12345 · destino=entregado · n=0');
  });

  it('el detalle del audit lleva código y conteos, nunca placa ni nombre', () => {
    const d = detalleAuditGenerado({ codigo: 'LT-0007', nItems: 42, nSeleccionados: 50, nCompanias: 3, destino: 'entregado', modoSeleccion: 'filtro' } as never);
    expect(d).toBe('LT-0007 generado: 42 de 50 trámites, 3 compañías, destino entregado, selección filtro');
  });
});

async function conBase(fn: (tx: Tx, userId: number) => Promise<void>): Promise<void> {
  const sqlBase = abrirBase();
  try {
    await enTx(sqlBase, async (tx) => {
      await tx.unsafe(SQL_0339);
      actual.db = drizzleSobre(tx, sqlBase.options);
      await fn(tx, await sembrarAdminActivo(tx));
    });
  } finally {
    actual.db = null;
    await sqlBase.end();
  }
}
const ctx = (userId: number) => ({ userId, username: 'admin_de_prueba', alcance: { enlace: 'ninguno' } as const });

describe.skipIf(!URL_BASE)('generarLote() — Postgres real', () => {
  it('por ids: k de n, descartes, texto en orden (sin placa) y LT correlativo; lo ya en lote abierto no entra', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia1 = await compania(tx);
      const cia2 = await compania(tx);
      const a = await tramiteListo(tx, cia1, org, { placa: 'PLA001' });
      const b = await tramiteListo(tx, cia2, org, { placa: 'PLA002' });
      const pend = await tramite(tx, { companiaId: cia1, organismo: org }); await soat(tx, pend, 'pendiente');
      const flit1 = await tramiteListo(tx, cia1, org, { flit2: false });
      const ids = [a.id, b.id, pend.id, flit1.id];

      expect(await previsualizarLote({ tipo: 'ids', tramiteIds: ids }, ctx(userId))).toEqual({
        n: 4, k: 2, nCompanias: 2, descartes: { soat_pendiente: 1, no_flit2: 1 },
      });
      const l1 = await generarLote({ tipo: 'ids', tramiteIds: ids }, ctx(userId));
      expect(l1).toMatchObject({
        estado: 'generado', abierto: true, nSeleccionados: 4, nItems: 2, nCompanias: 2, nAplicados: 0, nPendientes: 2,
        modoSeleccion: 'ids', destino: 'entregado', creadoPor: 'Admin de prueba', anuladoPor: null,
      });
      expect(l1.codigo).toBe(`LT-${String(l1.numero).padStart(4, '0')}`);
      expect(new Date(l1.venceEn).getTime() - new Date(l1.creadoEn).getTime()).toBe(7 * 86_400_000);
      const orden = [a, b].sort((x, y) => (x.id < y.id ? -1 : 1));
      expect(l1.texto).toBe([`LOTE ${l1.codigo} · destino=entregado · n=2`, ...orden.map((t) => `${t.idFlit2}\t${t.idFlit}`)].join('\n'));
      expect(l1.texto).not.toMatch(/PLA00/);

      // Lo que ya está pendiente en un lote abierto no entra a otro: con solo esos, 422 con el desglose.
      const e = await generarLote({ tipo: 'ids', tramiteIds: [a.id, b.id] }, ctx(userId)).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(LoteVacioError);
      expect((e as InstanceType<typeof LoteVacioError>).previsualizacion).toEqual({ n: 2, k: 0, nCompanias: 0, descartes: { en_lote_abierto: 2 } });

      const c = await tramiteListo(tx, cia1, org);
      const l2 = await generarLote({ tipo: 'ids', tramiteIds: [c.id] }, ctx(userId));
      expect(l2.numero).toBe(l1.numero + 1);
    });
  });

  it('por ids, más de 65 535 (límite de binds de Postgres): un solo parámetro array, responde k de n sin 500', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const b = await tramiteListo(tx, cia, org);
      const pend = await tramite(tx, { companiaId: cia, organismo: org }); await soat(tx, pend, 'pendiente');
      // 70 000 ids que no existen (y un repetido) + los 3 reales: `inArray` emitiría 70 004 `$n` y Postgres lo rechaza.
      const fantasmas = Array.from({ length: 70_000 }, () => randomUUID());
      const ids = [...fantasmas, a.id, b.id, pend.id, a.id];
      expect(ids.length).toBeGreaterThan(65_535);
      expect(await previsualizarLote({ tipo: 'ids', tramiteIds: ids }, ctx(userId))).toEqual({
        n: 3, k: 2, nCompanias: 1, descartes: { soat_pendiente: 1 },
      });
      const l = await generarLote({ tipo: 'ids', tramiteIds: ids }, ctx(userId));
      expect(l).toMatchObject({ nSeleccionados: 3, nItems: 2, nCompanias: 1, estado: 'generado' });
    });
  }, 60_000);

  it('lo de un lote VENCIDO vuelve a entrar (la generación concilia antes y expira el viejo)', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const viejo = await loteManual(tx, [a], { vencido: true });
      const l = await generarLote({ tipo: 'ids', tramiteIds: [a.id] }, ctx(userId));
      expect(l.nItems).toBe(1);
      expect((await tx`SELECT estado FROM flito_lotes_cambio_estado WHERE id = ${viejo}`)[0]!.estado).toBe('expirado');
    });
  });

  it('por filtro: el universo es todo el filtro de la bandeja (listosLote + búsqueda), sin tope de página', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const listos = [await tramiteListo(tx, cia, org), await tramiteListo(tx, cia, org), await tramiteListo(tx, cia, org)];
      const prep = await tramiteListo(tx, cia, org, { flitEstado: 'Preparado' });
      const prefijo = prep.idFlit.split('-').slice(0, 2).join('-');
      const base = { buscar: prefijo, page: 1, pageSize: 1 };
      expect(await previsualizarLote({ tipo: 'filtro', filtros: base }, ctx(userId))).toEqual({
        n: 4, k: 3, nCompanias: 1, descartes: { flit2_no_asignado: 1 },
      });
      const l = await generarLote({ tipo: 'filtro', filtros: { ...base, listosLote: true } }, ctx(userId));
      expect(l).toMatchObject({ modoSeleccion: 'filtro', nSeleccionados: 3, nItems: 3 });
      expect(l.texto.split('\n')).toHaveLength(1 + listos.length);
    });
  });

  it('nada elegible → LoteVacioError (422) y no crea el lote', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const flit1 = await tramiteListo(tx, cia, org, { flit2: false });
      await expect(generarLote({ tipo: 'ids', tramiteIds: [flit1.id] }, ctx(userId))).rejects.toBeInstanceOf(LoteVacioError);
      expect((await tx`SELECT count(*)::int AS n FROM flito_lotes_cambio_estado`)[0]!.n).toBe(0);
    });
  });
});

describe.skipIf(!URL_BASE)('lectura y «Anular lote» (R2) — Postgres real', () => {
  it('listar/detalle/ítems; anular concilia primero, libera los pendientes y cierra como `anulado`; luego 409', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org, { placa: 'PLA010' });
      const b = await tramiteListo(tx, cia, org);
      const c = await tramiteListo(tx, cia, org);
      const l = await generarLote({ tipo: 'ids', tramiteIds: [a.id, b.id, c.id] }, ctx(userId));
      await tx`UPDATE flito_tramites SET estado = 'entregado', flit_estado = 'Entregado' WHERE id = ${a.id}`;

      const listado = await listarLotes({ estados: ['parcial'], page: 1, pageSize: 10 });
      expect(listado.items.map((x) => x.id)).toEqual([l.id]); // la lectura concilia antes: ya es parcial
      expect((await detalleLote(l.id))!).toMatchObject({ estado: 'parcial', nAplicados: 1, nPendientes: 2 });
      expect(await detalleLote('00000000-0000-4000-8000-000000000000')).toBeNull();
      const items = (await itemsLote(l.id, { resultado: ['aplicado'], page: 1, pageSize: 50 }))!;
      expect(items.items).toHaveLength(1);
      expect(items.items[0]).toMatchObject({ tramiteId: a.id, placa: 'PLA010', resultado: 'aplicado', flitEstadoActual: 'Entregado', flitEstadoFinal: 'Entregado' });

      const { lote, liberados } = await anularLote(l.id, { userId });
      expect(liberados).toBe(2);
      expect(lote).toMatchObject({ estado: 'anulado', abierto: false, nAplicados: 1, nPendientes: 0, anuladoPor: 'Admin de prueba' });
      expect(lote.cerradoEn).not.toBeNull();
      const res = await tx`SELECT t.id, i.resultado, (i.conciliado_en IS NOT NULL) AS c FROM flito_lotes_cambio_estado_items i
        JOIN flito_tramites t ON t.id = i.tramite_id WHERE i.lote_id = ${l.id}`;
      expect(Object.fromEntries(res.map((r) => [r.id, [r.resultado, r.c]]))).toEqual({
        [a.id]: ['aplicado', true], [b.id]: ['retirado', true], [c.id]: ['retirado', true],
      });
      // Los liberados pueden entrar a otro lote de inmediato.
      expect((await generarLote({ tipo: 'ids', tramiteIds: [b.id, c.id] }, ctx(userId))).nItems).toBe(2);

      await expect(anularLote(l.id, { userId })).rejects.toBeInstanceOf(LoteCerradoError);
      await expect(anularLote('00000000-0000-4000-8000-000000000000', { userId })).rejects.toBeInstanceOf(LoteNoEncontradoError);
    });
  });

  it('RN-LOT-11: el texto copiable solo existe con el lote abierto; anulado (también la respuesta de anular) → texto vacío', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const a = await tramiteListo(tx, cia, org);
      const l = await generarLote({ tipo: 'ids', tramiteIds: [a.id] }, ctx(userId));
      const abierto = (await detalleLote(l.id))!;
      expect(abierto).toMatchObject({ estado: 'generado', abierto: true });
      expect(abierto.texto.startsWith(`LOTE ${l.codigo} · destino=entregado · n=1`)).toBe(true);

      const { lote } = await anularLote(l.id, { userId });
      expect(lote).toMatchObject({ estado: 'anulado', abierto: false, texto: '' });
      expect((await detalleLote(l.id))!).toMatchObject({ estado: 'anulado', abierto: false, texto: '' });
    });
  });

  it('RN-LOT-11: lote expirado o aplicado → detalle sin texto copiable', async () => {
    await conBase(async (tx, userId) => {
      const org = await organismo(tx);
      const cia = await compania(tx);
      const v = await tramiteListo(tx, cia, org);
      const vencido = await loteManual(tx, [v], { vencido: true });
      expect((await detalleLote(vencido))!).toMatchObject({ estado: 'expirado', abierto: false, texto: '' });

      const a = await tramiteListo(tx, cia, org);
      const l = await generarLote({ tipo: 'ids', tramiteIds: [a.id] }, ctx(userId));
      await tx`UPDATE flito_tramites SET estado = 'entregado', flit_estado = 'Entregado' WHERE id = ${a.id}`;
      expect((await detalleLote(l.id))!).toMatchObject({ estado: 'aplicado', abierto: false, texto: '' });
    });
  });
});
