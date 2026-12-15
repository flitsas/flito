/** Bug #15068 (Ítem 6) — aplicar / descartar comprobantes en masivo: orquestador sobre las funciones unitarias. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const h = vi.hoisted(() => ({ filas: [] as unknown[], aplicar: vi.fn(), descartar: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: { select: () => ({ from: () => ({ where: () => Promise.resolve(h.filas) }) }) },
}));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js', async () => ({
  aplicar: h.aplicar, descartar: h.descartar, motivoSchema: { shape: { motivo: (await import('zod')).z.string().trim().min(5).max(500) } },
}));

const { aplicarMasivo, descartarMasivo, aplicarMasivoSchema, descartarMasivoSchema } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.masivo.js');
const { ComprobanteError } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');

const ctx = { userId: 1, username: 'u', role: 'admin' };
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const fila = (n: number, extra: Record<string, unknown> = {}) =>
  ({ id: U(n), estado: 'pendiente', tramiteId: U(900 + n), concepto: 'derecho', esPago: true, ...extra });

beforeEach(() => { h.aplicar.mockReset().mockResolvedValue({}); h.descartar.mockReset().mockResolvedValue(undefined); h.filas = []; });

describe('masivo — esquemas', () => {
  it('tope 100: 101 ids → inválido; 100 ok; vacío inválido; motivo ≥5', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => U(i + 1));
    expect(aplicarMasivoSchema.safeParse({ ids: ids(100) }).success).toBe(true);
    expect(aplicarMasivoSchema.safeParse({ ids: ids(101) }).success).toBe(false);
    expect(aplicarMasivoSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(descartarMasivoSchema.safeParse({ ids: ids(2), motivo: 'abc' }).success).toBe(false);
    expect(descartarMasivoSchema.safeParse({ ids: ids(2), motivo: 'Duplicados del lote' }).success).toBe(true);
  });
});

describe('aplicarMasivo', () => {
  it('parcial: aplica, omite (aplicado / sin trámite / servicios adicionales) y reporta el fallo sin tumbar el resto', async () => {
    h.filas = [
      fila(1), fila(2),
      fila(3, { estado: 'aplicado' }),
      fila(4, { tramiteId: null }),
      fila(5, { concepto: 'servicios_adicionales' }),
      fila(6),
    ];
    h.aplicar.mockImplementation(async (id: string) => {
      if (id === U(2)) throw new ComprobanteError(409, 'ya_pagado' as never, 'Ese derecho ya está pagado');
      return {};
    });
    const r = await aplicarMasivo([1, 2, 3, 4, 5, 6, 7, 1].map(U), ctx);
    expect(r.resumen).toEqual({ solicitados: 7, aplicados: 2, descartados: 0, omitidos: 4, fallidos: 1 });
    expect(r.filas.find((f) => f.id === U(2))).toMatchObject({ resultado: 'fallido', motivo: 'Ese derecho ya está pagado' });
    expect(r.filas.find((f) => f.id === U(3))?.motivo).toMatch(/aplicado/);
    expect(r.filas.find((f) => f.id === U(7))?.motivo).toMatch(/no existe/);
    // Secuencial y con el cuerpo que ya trae la fila (cruce resuelto por el sistema).
    expect(h.aplicar).toHaveBeenCalledTimes(3);
    expect(h.aplicar.mock.calls[0][1]).toEqual({ tramiteId: U(901), concepto: 'derecho', esPago: true, campos: {} });
  });

  it('un error inesperado no se filtra al cliente y no detiene el lote', async () => {
    h.filas = [fila(1), fila(2)];
    h.aplicar.mockRejectedValueOnce(new Error('select * from secreto')).mockResolvedValueOnce({});
    const r = await aplicarMasivo([U(1), U(2)], ctx);
    expect(r.resumen).toMatchObject({ aplicados: 1, fallidos: 1 });
    expect(JSON.stringify(r)).not.toContain('secreto');
  });
});

describe('descartarMasivo', () => {
  it('solo pendientes: aplicados y descartados se omiten sin tocarse; los pendientes se descartan con el motivo común', async () => {
    h.filas = [fila(1), fila(2, { estado: 'aplicado' }), fila(3, { estado: 'descartado' }), fila(4)];
    const r = await descartarMasivo([1, 2, 3, 4].map(U), 'Duplicados del lote', ctx);
    expect(r.resumen).toEqual({ solicitados: 4, aplicados: 0, descartados: 2, omitidos: 2, fallidos: 0 });
    expect(h.descartar).toHaveBeenCalledTimes(2);
    expect(h.descartar).toHaveBeenCalledWith(U(1), 'Duplicados del lote', ctx);
    expect(h.descartar).not.toHaveBeenCalledWith(U(2), expect.anything(), expect.anything());
  });

  it('una carrera (ya_resuelto) se cuenta como omitido, no como fallo', async () => {
    h.filas = [fila(1)];
    h.descartar.mockRejectedValueOnce(new ComprobanteError(409, 'ya_resuelto' as never, 'Ya fue resuelto'));
    const r = await descartarMasivo([U(1)], 'Motivo común', ctx);
    expect(r.resumen).toMatchObject({ omitidos: 1, fallidos: 0 });
  });
});

describe('aplicarMasivo — concepto forzado (Bug #15068)', () => {
  it('sobreescribe el concepto de TODOS los lotes, incluso el de filas sin concepto; sin él usa el de la fila', async () => {
    h.filas = [fila(1), fila(2, { concepto: null })];
    const r = await aplicarMasivo([1, 2].map(U), ctx, 'derecho' as never);
    expect(r.resumen.aplicados).toBe(2);
    expect(h.aplicar.mock.calls.map((c) => c[1].concepto)).toEqual(['derecho', 'derecho']);
    expect(aplicarMasivoSchema.safeParse({ ids: [U(1)], concepto: 'inventado' }).success).toBe(false);
    expect(aplicarMasivoSchema.safeParse({ ids: [U(1)], concepto: 'soat' }).success).toBe(true);
  });
  it('forzar servicios adicionales en un pago se omite (exige elegir el servicio)', async () => {
    h.filas = [fila(1)];
    const r = await aplicarMasivo([U(1)], ctx, 'servicios_adicionales' as never);
    expect(r.resumen.omitidos).toBe(1);
    expect(h.aplicar).not.toHaveBeenCalled();
  });
});
