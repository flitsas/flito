// Bug #15126 — Compuerta del «Enviar» del SOAT: un SOAT de trámite (`origen = 'tramite'`) solo se envía mientras algún
// trámite VIVO que lo enlaza esté en «Asignado». `soatFueraDeAsignado` devuelve los ids que no cumplen.
//
// Se prueba la decisión (qué ids quedan fuera) sobre las filas que devuelve la consulta, y que la consulta restrinja
// por `origen = 'tramite'` y por los ids pedidos (el SQL se renderiza con `PgDialect`: el chain de drizzle mockeado no
// ejecuta filtros, así que sin esa aserción quitar el `WHERE origen` pasaría en verde).
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));

const { soatFueraDeAsignado, separarSoatPorAsignado } = await import('../../src/modules/flito-soat/flito-soat-fuera-de-asignado.js');

const S1 = '00000000-0000-0000-0000-000000000001';
const S2 = '00000000-0000-0000-0000-000000000002';
const S3 = '00000000-0000-0000-0000-000000000003';

/** Ejecutor falso: `select().from().leftJoin().where()` resuelve a `filas`; captura el `where` y el `on` del join. */
function ejecutorCon(filas: Array<{ id: string; flitEstado: string | null }>) {
  const cap: { where?: SQL; on?: SQL; selects: number } = { selects: 0 };
  const t: Record<string, unknown> = {
    from: () => t,
    leftJoin: (_tabla: unknown, on: SQL) => { cap.on = on; return t; },
    where: (w: SQL) => { cap.where = w; return t; },
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(filas).then(ok, ko),
  };
  const ejecutor = { select: () => { cap.selects += 1; return t; } };
  return { ejecutor: ejecutor as never, cap };
}
const sql = (c: SQL) => new PgDialect().sqlToQuery(c);

describe('soatFueraDeAsignado — Bug #15126', () => {
  it('SOAT cuyo único trámite vivo está Entregado o Aprobado → fuera', async () => {
    const { ejecutor } = ejecutorCon([{ id: S1, flitEstado: 'Entregado' }, { id: S2, flitEstado: ' aprobado ' }]);
    expect(await soatFueraDeAsignado(ejecutor, [S1, S2])).toEqual(new Set([S1, S2]));
  });

  it('SOAT con al menos un trámite vivo en Asignado → NO queda fuera (el SOAT es por VIN y puede estar compartido)', async () => {
    const { ejecutor } = ejecutorCon([
      { id: S1, flitEstado: 'Entregado' }, { id: S1, flitEstado: 'Asignado' }, // compartido: uno Asignado basta
      { id: S2, flitEstado: '  ASIGNADO ' },
      { id: S3, flitEstado: 'Aprobado' }, { id: S3, flitEstado: 'Entregado' }, // ninguno Asignado
    ]);
    expect(await soatFueraDeAsignado(ejecutor, [S1, S2, S3])).toEqual(new Set([S3]));
  });

  it('SOAT de trámite sin ningún trámite vivo enlazado (el LEFT JOIN trae null) → fuera: nada lo pide', async () => {
    const { ejecutor } = ejecutorCon([{ id: S1, flitEstado: null }]);
    expect(await soatFueraDeAsignado(ejecutor, [S1])).toEqual(new Set([S1]));
  });

  it('un SOAT que la consulta no devuelve (otro origen: solicitud sin trámite, carga masiva…) nunca queda fuera', async () => {
    const { ejecutor } = ejecutorCon([{ id: S1, flitEstado: 'Aprobado' }]); // S2 no vuelve: origen distinto de 'tramite'
    expect(await soatFueraDeAsignado(ejecutor, [S1, S2])).toEqual(new Set([S1]));
  });

  it('la consulta restringe por los ids pedidos y por `origen = tramite`, y une SOLO los trámites vivos', async () => {
    const { ejecutor, cap } = ejecutorCon([]);
    await soatFueraDeAsignado(ejecutor, [S1, S2]);
    const where = sql(cap.where!);
    expect(where.sql).toMatch(/"flito_soat"\."id" in \(\$\d+, \$\d+\)/i);
    expect(where.sql).toMatch(/"flito_soat"\."origen" = \$\d+/);
    expect(where.params).toEqual(expect.arrayContaining([S1, S2, 'tramite']));
    const on = sql(cap.on!);
    expect(on.sql).toMatch(/"flito_tramites"\."soat_id" = "flito_soat"\."id"/);
    expect(on.sql).toMatch(/"flito_tramites"\."estado" IS DISTINCT FROM 'anulado'/);
  });

  it('separarSoatPorAsignado conserva el orden de los ids aptos y devuelve aparte los omitidos', async () => {
    const { ejecutor } = ejecutorCon([{ id: S1, flitEstado: 'Aprobado' }, { id: S3, flitEstado: 'Asignado' }]);
    expect(await separarSoatPorAsignado(ejecutor, [S3, S2, S1])).toEqual({ aptos: [S3, S2], fuera: new Set([S1]) });
  });

  it('sin ids no consulta', async () => {
    const { ejecutor, cap } = ejecutorCon([]);
    expect(await soatFueraDeAsignado(ejecutor, [])).toEqual(new Set());
    expect(cap.selects).toBe(0);
  });
});
