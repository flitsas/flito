process.env.TZ = 'UTC';
/** Bug #15068 — reclasificar el concepto de comprobantes aplicados: orquestación por comprobante (tx propia, parcial, preview). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const h = vi.hoisted(() => ({
  fila: null as Record<string, unknown> | null, filas: new Map<string, Record<string, unknown>>(), cola: [] as unknown[][],
  actual: '', desaplicar: vi.fn(), preparar: vi.fn(), bloquear: vi.fn(),
}));
/** Cadena thenable: cualquier método devuelve la cadena; `await` toma la siguiente respuesta de la cola (db) o la fila (tx). */
const cadena = (resolver: () => unknown) => {
  const c: Record<string, unknown> = {};
  for (const m of ['from', 'leftJoin', 'where', 'for', 'limit']) c[m] = () => c;
  c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko);
  return c;
};
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: () => cadena(() => h.cola.shift() ?? []),
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({ select: () => cadena(() => (h.fila ? [h.fila] : [])) }),
  },
}));
vi.mock('../../src/modules/finanzas-servicios-adicionales/finanzas-servicios-adicionales.service.js', () => ({
  bloquearTramiteVivo: h.bloquear, TramiteNoEncontradoError: class extends Error {},
}));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento.js', () => ({
  diaColombia: (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }),
}));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.desaplicar.js', () => ({
  desaplicarEnTx: h.desaplicar, traducirChoqueLlaveBolsa: (e: unknown) => e,
}));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js', () => ({ prepararAplicacion: h.preparar }));

const { reclasificar, previewReclasificar, reclasificarSchema } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.reclasificar.js');
const { ComprobanteError } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');

const ctx = { userId: 1, username: 'u', role: 'admin' };
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const aplicado = (extra: Record<string, unknown> = {}) => ({
  estado: 'aplicado', concepto: 'tramite_digital', esPago: true, tramiteId: U(900), aplicadoEn: new Date(), valor: '150000.00',
  soporteId: U(800), soporteAplicadoId: U(801), servicioTipoId: null, ...extra,
});
const MOV = { bolsaId: U(500), alcance: 'transito', movimientoId: U(600), valor: 150000, saldoResultante: 1000 };
const plan = (over: Record<string, unknown> = {}) => ({
  enTx: vi.fn().mockResolvedValue(undefined), trasCommit: vi.fn().mockResolvedValue(undefined),
  traducirError: vi.fn(async (e: unknown) => e), respuesta: vi.fn(),
  descuentoBolsa: () => ({ movimientos: [MOV], omitidos: [{ alcance: 'compania', motivo: 'autogestionado' }], alertas: [] }), ...over,
});

beforeEach(() => {
  h.fila = aplicado(); h.cola = [];
  h.desaplicar.mockReset().mockResolvedValue(undefined);
  h.bloquear.mockReset().mockResolvedValue({ id: U(900), idFlit: 'F1' });
  h.preparar.mockReset().mockImplementation(async () => plan());
});

describe('reclasificar — esquema', () => {
  it('ids 1..100 y concepto del catálogo', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => U(i + 1));
    expect(reclasificarSchema.safeParse({ ids: ids(100), concepto: 'derecho' }).success).toBe(true);
    expect(reclasificarSchema.safeParse({ ids: ids(101), concepto: 'derecho' }).success).toBe(false);
    expect(reclasificarSchema.safeParse({ ids: [], concepto: 'derecho' }).success).toBe(false);
    expect(reclasificarSchema.safeParse({ ids: ids(1), concepto: 'otro' }).success).toBe(false);
  });
});

describe('reclasificar', () => {
  it('camino feliz: desaplica con el dueño a pendiente, reaplica el MISMO soporte sin S3 y devuelve los descuentos', async () => {
    const r = await reclasificar([U(1)], 'derecho', ctx);
    expect(r.resumen).toEqual({ solicitados: 1, reclasificados: 1, omitidos: 0, fallidos: 0 });
    expect(r.filas[0]).toMatchObject({ resultado: 'reclasificado', conceptoAnterior: 'tramite_digital', descuentos: [MOV] });
    expect(r.filas[0]!.descuentosOmitidos).toEqual([{ alcance: 'compania', motivo: 'autogestionado' }]);
    expect(h.desaplicar.mock.calls[0]![2]).toMatchObject({ destino: 'pendiente', duenoA: 'pendiente' });
    const [, cuerpo, , op] = h.preparar.mock.calls[0]!;
    expect(cuerpo).toMatchObject({ tramiteId: U(900), concepto: 'derecho', esPago: true });
    expect(op).toMatchObject({ sinGuardaPrevia: true, reutilizarSoporteAplicadoId: U(801) });
    const p = await h.preparar.mock.results[0]!.value;
    expect(p.trasCommit).toHaveBeenCalledTimes(1);
  });

  it('re-aplica con el `valor` guardado del comprobante (aunque la extracción venga vacía)', async () => {
    h.fila = aplicado({ valor: '80000.00', extraccion: {}, extraccionDestino: null });
    const r = await reclasificar([U(1)], 'derecho', ctx);
    expect(r.filas[0]!.resultado).toBe('reclasificado');
    expect(h.preparar.mock.calls[0]![3]).toMatchObject({ valor: '80000.00' });
  });

  it('sin valor en la columna ni en la extracción → omitido con el motivo claro, sin desaplicar (preview y ejecución)', async () => {
    h.fila = aplicado({ valor: null, extraccion: {}, extraccionDestino: null });
    const motivo = 'Este comprobante no tiene un valor registrado; aplíquelo de nuevo desde el detalle.';
    const r = await reclasificar([U(1)], 'derecho', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo });
    h.cola = [[]];
    const p = await previewReclasificar([U(1)], 'derecho', ctx);
    expect(p.filas[0]).toMatchObject({ resultado: 'omitido', motivo });
    expect(h.desaplicar).not.toHaveBeenCalled();
    expect(h.preparar).not.toHaveBeenCalled();
  });

  it('idempotente: ya tiene ese concepto → omitido y no toca nada', async () => {
    h.fila = aplicado({ concepto: 'derecho' });
    const r = await reclasificar([U(1)], 'derecho', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Ya tiene ese concepto.' });
    expect(h.desaplicar).not.toHaveBeenCalled();
  });

  it('periodo anterior → omitido; mes en curso (hora Colombia) sí', async () => {
    const antes = new Date(); antes.setUTCMonth(antes.getUTCMonth() - 2);
    h.fila = aplicado({ aplicadoEn: antes });
    const r = await reclasificar([U(1)], 'derecho', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Periodo anterior: no se reclasifica.' });
    expect(h.desaplicar).not.toHaveBeenCalled();
  });

  it('pendiente / documentación / servicios adicionales como destino → omitidos', async () => {
    h.fila = aplicado({ estado: 'pendiente' });
    expect((await reclasificar([U(1)], 'derecho', ctx)).filas[0]!.resultado).toBe('omitido');
    h.fila = aplicado({ esPago: false });
    expect((await reclasificar([U(1)], 'derecho', ctx)).filas[0]!.motivo).toMatch(/Solo se reclasifican pagos/);
    h.fila = aplicado();
    expect((await reclasificar([U(1)], 'servicios_adicionales', ctx)).filas[0]!.motivo).toMatch(/servicios adicionales/);
    expect(h.desaplicar).not.toHaveBeenCalled();
  });

  it('derecho ya pagado en su módulo (dueno_no_reversible) → omitido con el motivo', async () => {
    h.fila = aplicado({ concepto: 'derecho' });
    h.desaplicar.mockRejectedValue(new ComprobanteError(409, 'dueno_no_reversible' as never, 'El pago no se puede deshacer desde Comprobantes', { detalle: 'Corrige el pago en su módulo' }));
    const r = await reclasificar([U(1)], 'tramite_digital', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', conceptoAnterior: 'derecho' });
    expect(r.filas[0]!.motivo).toMatch(/Corrige el pago en su módulo/);
  });

  it('periodo_cerrado de la bolsa → omitido', async () => {
    h.desaplicar.mockRejectedValue(new ComprobanteError(409, 'periodo_cerrado' as never, 'El periodo 2026-12 está cerrado'));
    expect((await reclasificar([U(1)], 'derecho', ctx)).filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'El periodo 2026-12 está cerrado' });
  });

  it('índice único trámite × concepto (23505) → omitido «Ese trámite ya tiene un comprobante de …»', async () => {
    const dup = Object.assign(new Error('dup'), { code: '23505' });
    h.preparar.mockImplementation(async () => plan({
      enTx: vi.fn().mockRejectedValue(dup),
      traducirError: vi.fn(async () => new ComprobanteError(409, 'valor_ya_documentado' as never, 'ya documentado')),
    }));
    const r = await reclasificar([U(1)], 'logistica', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Ese trámite ya tiene un comprobante de logistica.' });
  });

  it('un fallo no tumba a los demás: el interno sale fallido sin filtrar detalle y el resto se reclasifica', async () => {
    h.desaplicar.mockRejectedValueOnce(new Error('boom con datos internos'));
    const r = await reclasificar([U(1), U(2), U(1)], 'derecho', ctx);
    expect(r.resumen).toEqual({ solicitados: 2, reclasificados: 1, omitidos: 0, fallidos: 1 });
    expect(r.filas[0]!.motivo).not.toMatch(/boom/);
    expect(r.filas[1]!.resultado).toBe('reclasificado');
  });

  it('el dueño (SOAT/derecho) rechaza TRAS el commit → fallido diciendo que quedó pendiente', async () => {
    h.preparar.mockImplementation(async () => plan({
      trasCommit: vi.fn().mockRejectedValue(new ComprobanteError(409, 'destino_no_admite' as never, 'El SOAT no está solicitado')),
    }));
    const r = await reclasificar([U(1)], 'soat', ctx);
    expect(r.filas[0]).toMatchObject({ resultado: 'fallido' });
    expect(r.filas[0]!.motivo).toMatch(/quedó pendiente/);
  });
});

describe('previewReclasificar', () => {
  it('no escribe: simula, deshace, NO paga al dueño y devuelve las bolsas destino con su nombre y el total', async () => {
    h.cola = [
      [{ id: U(1), tramiteId: U(900), concepto: 'tramite_digital', valor: '150000.00', idFlit: 'F-1', placa: 'ABC123' }],
      [{ id: U(500), nombre: 'Bolsa Tránsito Bogotá' }],
    ];
    const r = await previewReclasificar([U(1)], 'derecho', ctx);
    expect(r.resumen).toEqual({ solicitados: 1, reclasificables: 1, omitidos: 0, valorADescontar: 150000 });
    expect(r.filas[0]).toMatchObject({
      id: U(1), idFlit: 'F-1', placa: 'ABC123', conceptoActual: 'tramite_digital', conceptoNuevo: 'derecho', valor: 150000, resultado: 'reclasificable',
      bolsaDestino: [{ bolsaId: U(500), nombre: 'Bolsa Tránsito Bogotá', alcance: 'transito', valor: 150000 }],
    });
    const p = await h.preparar.mock.results[0]!.value;
    expect(p.enTx).toHaveBeenCalledTimes(1);
    expect(p.trasCommit).not.toHaveBeenCalled();
  });

  it('un omitido sale con su motivo y sin bolsas', async () => {
    h.fila = aplicado({ concepto: 'derecho' });
    h.cola = [[{ id: U(1), tramiteId: U(900), concepto: 'derecho', valor: '1.00', idFlit: 'F-1', placa: null }]];
    const r = await previewReclasificar([U(1)], 'derecho', ctx);
    expect(r.resumen).toMatchObject({ reclasificables: 0, omitidos: 1, valorADescontar: 0 });
    expect(r.filas[0]).toMatchObject({ resultado: 'omitido', motivo: 'Ya tiene ese concepto.', bolsaDestino: [] });
  });
});
