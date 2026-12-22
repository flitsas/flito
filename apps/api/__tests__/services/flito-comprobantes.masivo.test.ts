/** Bug #15068 (Ítem 6) — aplicar / descartar comprobantes en masivo: orquestador sobre las funciones unitarias. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const h = vi.hoisted(() => ({ filas: [] as unknown[], aplicar: vi.fn(), descartar: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({
  db: { select: () => { const q = { from: () => q, leftJoin: () => q, where: () => Promise.resolve(h.filas) }; return q; } },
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

describe('aplicarMasivo — lo que exige explicación se omite (Bug #15217)', () => {
  const campo = (valor: string) => ({ valor, confianza: 0.95, confiable: true });
  const evidencia = (esPago: boolean | null = true) => ({
    v: 1, placas: { claude: 'QZX481', local: 'QZX481', nombre: null }, claudeInconsistente: false,
    local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago },
  });
  const impuesto = (n: number, extra: Record<string, unknown> = {}) => fila(n, {
    concepto: 'impuesto', tipoDocumento: 'recibo_impuesto', extraccion: { concepto: campo('impuesto'), esComprobantePago: campo('true') }, evidencia: evidencia(), placaTramite: 'QZX481', ...extra,
  });

  it('impuesto sin sello, placa que contradice al trámite y leído como «no es un pago»: omitidos con su razón; el resto se aplica', async () => {
    h.filas = [
      impuesto(1), impuesto(2, { evidencia: evidencia(false) }), impuesto(3, { evidencia: evidencia(null) }), impuesto(4, { evidencia: null }),
      impuesto(5, { placaTramite: 'ABC123' }), impuesto(6, { extraccion: { concepto: campo('impuesto'), esComprobantePago: campo('false') } }),
      impuesto(7, { evidencia: evidencia(null), tipoDocumento: 'recibo_caja_impuesto' }), impuesto(8, { placaTramite: null }),
    ];
    const r = await aplicarMasivo([1, 2, 3, 4, 5, 6, 7, 8].map(U), ctx);
    const noVimos = 'No vimos el sello de pago: aplícalo uno a uno y escribe el motivo.';
    expect(r.filas.map((f) => [f.resultado, f.motivo])).toEqual([
      ['aplicado', null], ['omitido', 'No tiene sello de pago: aplícalo uno a uno y escribe el motivo.'], ['omitido', noVimos], ['omitido', noVimos],
      ['omitido', 'La placa leída no es la del trámite: aplícalo uno a uno y escribe el motivo.'],
      ['omitido', 'Se leyó como un documento que no es un pago: aplícalo uno a uno y escribe el motivo.'],
      ['aplicado', null], ['aplicado', null],
    ]);
    expect(h.aplicar.mock.calls.map((c) => c[0])).toEqual([1, 7, 8].map(U));
    expect(h.aplicar.mock.calls.every((c) => c[1].motivo === undefined)).toBe(true);
  });

  it('guardado como «no es un pago» y con el sello negado: no se omite, se adjunta como documentación y sin motivo', async () => {
    h.filas = [impuesto(1, { esPago: false, extraccion: { concepto: campo('impuesto'), esComprobantePago: campo('false') }, evidencia: evidencia(false) })];
    const r = await aplicarMasivo([U(1)], ctx);
    expect(r.filas).toEqual([{ id: U(1), resultado: 'aplicado', motivo: null }]);
    expect(h.aplicar).toHaveBeenCalledTimes(1);
    expect(h.aplicar.mock.calls[0]![1]).toEqual({ tramiteId: U(901), concepto: 'impuesto', esPago: false, campos: {} });
  });

  it('un concepto forzado distinto del leído se aplica con el motivo del sistema; forzado a impuesto, exige el sello', async () => {
    h.filas = [impuesto(1)];
    await aplicarMasivo([U(1)], ctx, 'derecho' as never);
    expect(h.aplicar.mock.calls[0]![1]).toMatchObject({ concepto: 'derecho', motivo: 'Concepto cambiado en masa a derecho' });
    h.filas = [impuesto(2, { concepto: 'derecho', evidencia: evidencia(null) })];
    expect((await aplicarMasivo([U(2)], ctx, 'impuesto' as never)).resumen).toMatchObject({ aplicados: 0, omitidos: 1 });
  });

  it('si la fila cambió mientras corría el lote, el `motivo_requerido` de `aplicar` es omitido, no fallo', async () => {
    h.filas = [impuesto(1)];
    h.aplicar.mockRejectedValueOnce(new ComprobanteError(400, 'motivo_requerido' as never, 'Escribe el motivo'));
    expect((await aplicarMasivo([U(1)], ctx)).resumen).toMatchObject({ omitidos: 1, fallidos: 0 });
  });
});
