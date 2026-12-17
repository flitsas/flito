// Épica #14713 (ADR-0056 §1, §5; decisión 3) — la condición del impuesto en el envío y en la cola.
//
// `enviarAlGestor` es el ÚNICO punto por el que pasan la cola, `solicitar-impuestos` y `solicitar-ambos`: solo los
// `habilitado` pasan al UPDATE/auditoría/historial/análisis; «No aplica», «Verificar» y «Sin factura» vuelven en
// `excluidos` con su motivo, y `yaEnviados` deja de contarlos. Incluye el defecto corregido: sin factura de venta no
// se envía (antes `pendiente` se daba por «con factura»).
//
// La cola (`condicionesColaImpuestos`) excluye SIEMPRE en el servidor los `pendiente` no habilitados; la paridad del
// CASE SQL con la función pura la mide `__tests__/db/flito-impuestos.condicion-paridad.pg.test.ts`.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';
import { and } from 'drizzle-orm';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';

const transactionMock = vi.fn();
const encolarMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), update: vi.fn(), insert: vi.fn(), delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.analisis.service.js', () => ({
  encolarAnalisis: encolarMock,
  marcarEnCursoEnTx: vi.fn(async (_tx: unknown, filas: { id: string }[]) => filas.map((f) => f.id)),
  reanalizarImpuesto: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { enviarAlGestor, condicionesColaImpuestos } = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');

const CTX = { userId: 5, username: 'u@x.io', role: 'admin', organismos: [], alcance: { enlace: 'ninguno' as const } };
const ID = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;

/** Fila bloqueada por el `FOR UPDATE`: id + estado FLIT del trámite + los campos de la condición. Por defecto, habilitada y en Asignado. */
const fila = (n: number, over: Record<string, unknown> = {}) => ({
  id: ID(n), analizadoEn: null, flitEstado: 'Asignado', tipoServicio: 'Particular', cilindraje: '1600', claseEnListaBlanca: false,
  facturaVentaFlitId: 'FV-1', ...over,
});

function montarTx(bloqueadas: unknown[]) {
  const sets: Record<string, unknown>[] = [];
  const inserts: unknown[] = [];
  const txUpdate = vi.fn(() => {
    const c = chain([]) as unknown as Record<string, unknown>;
    c.set = (v: Record<string, unknown>) => { sets.push(v); return c; };
    return c;
  });
  const txInsert = vi.fn(() => {
    const c = chain([]) as unknown as Record<string, unknown>;
    c.values = (v: unknown) => { inserts.push(v); return c; };
    return c;
  });
  transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({ select: vi.fn().mockReturnValue(chain(bloqueadas)), update: txUpdate, insert: txInsert }));
  return { sets, inserts, txUpdate };
}

beforeEach(() => { transactionMock.mockReset(); encolarMock.mockClear(); });

describe('enviarAlGestor — solo los habilitados se envían; el resto vuelve en `excluidos`', () => {
  it('lote mixto: envía el habilitado y excluye no aplica (moto y público), verificar y sin factura, con su motivo', async () => {
    const { sets, inserts } = montarTx([
      fila(1),
      fila(2, { claseEnListaBlanca: true, cilindraje: '110' }),
      fila(3, { tipoServicio: 'Servicio Público', facturaVentaFlitId: null }),
      fila(4, { claseEnListaBlanca: true, cilindraje: '0' }),
      fila(5, { facturaVentaFlitId: null }),
    ]);
    const r = await enviarAlGestor([ID(1), ID(2), ID(3), ID(4), ID(5), ID(6)], CTX);

    expect(r.enviados).toEqual([ID(1)]);
    expect(r.excluidos).toEqual([
      { id: ID(2), condicion: 'no_aplica', motivo: 'bajo_cilindraje' },
      { id: ID(3), condicion: 'no_aplica', motivo: 'servicio_publico' },
      { id: ID(4), condicion: 'verificar', motivo: 'cilindraje_sin_dato' },
      { id: ID(5), condicion: 'sin_factura', motivo: 'sin_factura' },
    ]);
    // `yaEnviados` = lo que el FOR UPDATE no devolvió (otro estado o bloqueado por otro): ya NO incluye excluidos.
    expect(r.yaEnviados).toEqual([ID(6)]);
    // Un solo UPDATE de estado, auditoría + historial solo del enviado, y el análisis solo para él.
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ estado: 'solicitado' });
    const auditados = inserts.flat().filter((v) => (v as Record<string, unknown>).resource === 'flito_impuesto');
    expect(auditados.map((v) => (v as Record<string, unknown>).resourceId)).toEqual([ID(1)]);
    expect(encolarMock).toHaveBeenCalledWith([ID(1)]);
  });

  it('sin factura de venta NO se envía (defecto corregido): ni UPDATE ni auditoría', async () => {
    const { txUpdate, inserts } = montarTx([fila(1, { facturaVentaFlitId: null })]);
    const r = await enviarAlGestor([ID(1)], CTX);
    expect(r).toEqual({ enviados: [], yaEnviados: [], excluidos: [{ id: ID(1), condicion: 'sin_factura', motivo: 'sin_factura' }], fueraDeAsignado: [] });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(0);
  });

  it('moto de más de 125 cc con factura → habilitada, se envía', async () => {
    montarTx([fila(1, { claseEnListaBlanca: true, cilindraje: '125,4' })]);
    const r = await enviarAlGestor([ID(1)], CTX);
    expect(r.enviados).toEqual([ID(1)]);
    expect(r.excluidos).toEqual([]);
  });

  // Bug #15126: el impuesto solo se pide con el trámite en Asignado; el resto se omite y se cuenta aparte.
  it('Bug #15126: lote con trámites Entregado y Aprobado → se omiten y salen en `fueraDeAsignado`, no en enviados, excluidos ni yaEnviados', async () => {
    const { sets, inserts } = montarTx([
      fila(1),
      fila(2, { flitEstado: 'Entregado' }),
      fila(3, { flitEstado: ' aprobado ' }),
      fila(4, { flitEstado: 'Entregado', facturaVentaFlitId: null }), // fuera de Asignado gana sobre la condición (sin factura)
    ]);
    const r = await enviarAlGestor([ID(1), ID(2), ID(3), ID(4), ID(5)], CTX);

    expect(r.enviados).toEqual([ID(1)]);
    expect(r.fueraDeAsignado).toEqual([ID(2), ID(3), ID(4)]);
    expect(r.excluidos).toEqual([]);
    expect(r.yaEnviados).toEqual([ID(5)]); // solo lo que el FOR UPDATE no devolvió
    expect(sets).toHaveLength(1);
    const auditados = inserts.flat().filter((v) => (v as Record<string, unknown>).resource === 'flito_impuesto');
    expect(auditados.map((v) => (v as Record<string, unknown>).resourceId)).toEqual([ID(1)]);
    expect(encolarMock).toHaveBeenCalledWith([ID(1)]);
  });

  it('Bug #15126: si TODO el lote está fuera de Asignado → no hay UPDATE ni auditoría y todo va a `fueraDeAsignado`', async () => {
    const { txUpdate, inserts } = montarTx([fila(1, { flitEstado: 'Aprobado' }), fila(2, { flitEstado: null })]);
    const r = await enviarAlGestor([ID(1), ID(2)], CTX);
    expect(r).toEqual({ enviados: [], yaEnviados: [], excluidos: [], fueraDeAsignado: [ID(1), ID(2)] });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(0);
  });

  it('lote vacío → forma completa sin abrir transacción', async () => {
    expect(await enviarAlGestor([], CTX)).toEqual({ enviados: [], yaEnviados: [], excluidos: [], fueraDeAsignado: [] });
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/flito/impuestos/enviar — responde `excluidos` (id del impuesto)', () => {
  it('200 con { enviados, yaEnviados, excluidos }', async () => {
    montarTx([fila(1), fila(2, { claseEnListaBlanca: true, cilindraje: '100cc' })]);
    const app = express();
    app.use(express.json());
    const { default: router } = await import('../../src/modules/flito-impuestos/flito-impuestos.routes.js');
    const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
    app.use('/api/flito/impuestos', conAlcance('impuestos', router));
    const token = await testToken({ sub: 5, username: 'u@x.io', role: 'admin' as never });
    const r = await request(app).post('/api/flito/impuestos/enviar').set('Authorization', `Bearer ${token}`).send({ ids: [ID(1), ID(2)] });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      enviados: [ID(1)], yaEnviados: [], excluidos: [{ id: ID(2), condicion: 'no_aplica', motivo: 'bajo_cilindraje' }], fueraDeAsignado: [],
    });
  });
});

describe('condicionesColaImpuestos — la cola excluye siempre los `pendiente` no habilitados (decisión 3)', () => {
  const render = (conds: ReturnType<typeof condicionesColaImpuestos>) => new PgDialect().sqlToQuery(and(...conds!)!);

  it('sin filtro alguno, el predicado compartido lleva la exclusión (conteo, facetas, export y ZIP la heredan)', () => {
    const q = render(condicionesColaImpuestos(CTX, {}));
    expect(q.sql).toMatch(/"flito_impuestos"\."estado" <> \$\d+ OR \(CASE/);
    expect(q.sql).toContain("= 'habilitado'");
    expect(q.sql).toContain('flito_impuesto_clases_bajo_cilindraje');
    expect(q.params).toContain('pendiente');
  });

  it('también con filtro de estados (no es un filtro opcional: es la frontera de la cola)', () => {
    const q = render(condicionesColaImpuestos(CTX, { estados: ['pendiente' as never] }));
    expect(q.sql).toContain("= 'habilitado'");
  });
});
