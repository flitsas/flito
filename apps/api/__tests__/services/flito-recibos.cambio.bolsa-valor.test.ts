process.env.TZ = 'UTC';
// Épica #14783 (D8) — el adaptador del PAGO pasa a la bolsa el valor nuevo leído con confianza y lo hace ANTES de escribir
// el valor; liquidación y recibo de caja no tocan la bolsa (P-32). El cálculo de la diferencia está en
// `flito-bolsas.recobro-valor.test.ts`; el flujo con PostgreSQL en `flito-soportes-cambio.eliminar-bolsa.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampoImpuesto, TipoSoporte } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
const registrados = vi.hoisted(() => [] as Array<{ tipos: string[]; aplicar: (tx: unknown, e: unknown) => Promise<unknown>; preparar: (e: unknown) => Promise<unknown> }>);
vi.mock('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.js', () => ({
  registrarAdaptador: (a: never) => { registrados.push(a); },
  CambioSoporteError: class CambioSoporteError extends Error {},
}));
const orden = vi.hoisted(() => [] as string[]);
const bolsas = vi.hoisted(() => ({
  descuentoVivoDeItem: vi.fn(), exigirDescuentoDeItemReversible: vi.fn(), itemDeRegistro: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn(),
}));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', () => bolsas);
const valor = vi.hoisted(() => ({ aplicarValorAlReemplazar: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.valor-cambio.js', async (orig) => ({ ...(await orig() as object), ...valor }));
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', () => ({ extraerReciboCaja: vi.fn(), OcrNoDisponibleError: class extends Error {} }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-cancelacion.js', () => ({ bloquearEnvioEnTx: vi.fn(), cancelarEnvioPendienteEnTx: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-comun.js', () => ({ elegirComprobante: vi.fn().mockResolvedValue('sop-nuevo'), envioDesdeFila: vi.fn().mockReturnValue(null) }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-flit2.service.js', () => ({ reprogramarEnvioComprobante: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.soporte-retiro.js', () => ({ devolverImpuestoASolicitadoEnTx: vi.fn(), limpiarLiquidacionEnTx: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-recibos.service.js', () => ({
  insertarSoporte: vi.fn().mockResolvedValue('sop-nuevo'), abrirLote: vi.fn(), archivar: vi.fn(), candidatoPorImpuestoId: vi.fn(),
  DETALLE_CARGA_POR_FASE: {}, docDe: vi.fn(), hashReciboYaCargado: vi.fn(), normalizarLlave: vi.fn(), remarcarConfiable: vi.fn(),
  umbralDelCandidato: vi.fn(), validarComprobantePorId: vi.fn(), auditEnTx: vi.fn(), evaluarDiferencia: vi.fn(),
}));

await import('../../src/modules/flito-impuestos/flito-recibos.cambio.js');
const recibos = await import('../../src/modules/flito-impuestos/flito-recibos.service.js');
const aplicarDe = (tipo: string) => registrados.find((a) => a.tipos.includes(tipo))!.aplicar;

const ext = (v: string | null, confiable: boolean) => ({ [CampoImpuesto.VALOR_TOTAL]: { valor: v, confiable, confianza: 0.9 } });
const sel = () => { const c: Record<string, unknown> = {}; c.from = () => c; c.where = () => c; c.limit = async () => [{ estado: 'pagado', id: 'sop-nuevo' }]; c.innerJoin = () => c; c.leftJoin = () => c; return c; };
const TX = { select: () => sel() } as never;
const evento = (extraccion: unknown) => ({
  registro: { id: 'imp-1' }, actor: { userId: 7, username: 'op@flitsas.io', role: 'admin' },
  preparado: { hash: 'h', datos: { archivo: { originalname: 'x.pdf', mimetype: 'application/pdf', buffer: Buffer.from('x'), size: 1 }, guardado: {}, extraccion } },
});

beforeEach(() => {
  vi.clearAllMocks(); orden.length = 0;
  bolsas.recobrarAlReemplazarImpuesto.mockImplementation(async () => { orden.push('bolsa'); });
  valor.aplicarValorAlReemplazar.mockImplementation(async () => { orden.push('valor'); return null; });
});

describe('adaptador del pago', () => {
  it('(A1/A2) con valor confiable lo pasa a la bolsa, y la bolsa va ANTES de escribir el valor', async () => {
    await aplicarDe(TipoSoporte.RECIBO_IMPUESTO)(TX, evento(ext('120000', true)));
    expect(bolsas.recobrarAlReemplazarImpuesto).toHaveBeenCalledWith(TX, 'imp-1', expect.anything(), '120000');
    expect(orden).toEqual(['bolsa', 'valor']);
  });

  it('(A4) valor no confiable: la bolsa recibe null (cobra el vigente) y el valor no se escribe aquí', async () => {
    await aplicarDe(TipoSoporte.RECIBO_IMPUESTO)(TX, evento(ext('120000', false)));
    expect(bolsas.recobrarAlReemplazarImpuesto).toHaveBeenCalledWith(TX, 'imp-1', expect.anything(), null);
  });

  it('(A6) periodo cerrado: lanza y no se escribe el valor', async () => {
    bolsas.recobrarAlReemplazarImpuesto.mockRejectedValue(new Error('periodo_cerrado'));
    await expect(aplicarDe(TipoSoporte.RECIBO_IMPUESTO)(TX, evento(ext('120000', true)))).rejects.toThrow('periodo_cerrado');
    expect(valor.aplicarValorAlReemplazar).not.toHaveBeenCalled();
  });
});

describe('(A5) liquidación y recibo de caja no mueven la bolsa', () => {
  it.each([TipoSoporte.RECIBO_IMPUESTO_SIN_MARCA_AGUA, TipoSoporte.RECIBO_CAJA_IMPUESTO])('%s', async (tipo) => {
    await aplicarDe(tipo)(TX, evento(ext('120000', true)));
    expect(bolsas.recobrarAlReemplazarImpuesto).not.toHaveBeenCalled();
    expect(valor.aplicarValorAlReemplazar).toHaveBeenCalled();
  });
});

describe('Bug #14908 — reemplazar el PAGO con un valor que no cuadra con la liquidación', () => {
  const DETALLE = 'El valor del pago ($1.250.000) no coincide con el de la liquidación ($1.300.000). Carga un pago por el valor liquidado o reemplaza primero la liquidación.';
  const entrada = { registro: { id: 'imp-1' }, actor: { userId: 7, username: 'op@flitsas.io', role: 'admin' },
    archivo: { originalname: 'pago.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-pago'), size: 9 } };

  it.each(['valor_no_coincide', 'valor_no_legible'] as const)('%s de la validación → rechazo del núcleo con el mismo código y detalle; nada archivado', async (codigo) => {
    vi.mocked(recibos.hashReciboYaCargado).mockResolvedValue(false);
    vi.mocked(recibos.candidatoPorImpuestoId).mockResolvedValue({ impuestoId: 'imp-1' } as never);
    vi.mocked(recibos.validarComprobantePorId).mockResolvedValue({ rechazo: { resultado: codigo, detalle: DETALLE } } as never);
    const r = await registrados.find((a) => a.tipos.includes(TipoSoporte.RECIBO_IMPUESTO))!.preparar(entrada);
    expect(r).toEqual({ ok: false, codigo, detalle: DETALLE });
    expect(recibos.archivar).not.toHaveBeenCalled();
    expect(vi.mocked(recibos.validarComprobantePorId).mock.calls[0]![1]).toBe('pago');
  });
});
