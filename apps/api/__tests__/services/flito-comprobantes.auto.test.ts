// Bug #15217 — `decidirAutoAplicar` con la evidencia de la lectura. Los evaluadores de los dueños corren reales.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CampoComprobante, CampoImpuesto } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() }, getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { decidirAutoAplicar } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.auto.js');
const { env } = await import('../../src/config/env.js');

const UMBRAL = 0.85;
const TRAMITE = '5a3c4c2e-0f9b-4e6e-9a1d-2c3b4a5d6e7f';
const campo = (valor: string | null, confianza = 0.95) => ({ valor, confianza, confiable: confianza >= UMBRAL });
const cruce = {
  tramiteId: TRAMITE, cruce: 'placa', motivo: null,
  candidatos: [{ tramiteId: TRAMITE, idFlit: 'FLIT-1', placa: 'ABC123', vin: null, admite: { soat: 'admite', impuesto: 'admite', derecho: 'admite', logistica: 'admite' } }],
};
const evidencia = (over: { placas?: object; local?: object; claudeInconsistente?: boolean } = {}) => ({
  v: 1, placas: { claude: 'ABC123', local: 'ABC123', nombre: null, ...over.placas }, claudeInconsistente: over.claudeInconsistente ?? false,
  local: { estado: 'corrida', formato: null, valor: '90000', valorVerificado: true, esPago: true, ...over.local },
});
const DESTINO = {
  derecho: { placa: campo('ABC123'), valorTotal: campo('90000') },
  impuesto: { placa: campo('ABC123'), valorTotal: campo('90000') },
  soat: { placa: campo('ABC123'), vin: campo(null, 0), numeroPoliza: campo('P-1'), valorTotal: campo('90000'), aseguradora: campo('Aseguradora') },
  logistica: null,
};
const TIPO = { derecho: 'recibo_derecho', impuesto: 'recibo_impuesto', soat: 'factura_soat', logistica: 'cuenta_cobro' };
const decidir = (concepto: keyof typeof TIPO, e: unknown, destino: object = {}, c: object = cruce) => decidirAutoAplicar({
  extraccion: {
    [CampoComprobante.TIPO_DOCUMENTO]: campo(TIPO[concepto]), [CampoComprobante.ES_COMPROBANTE_PAGO]: campo('true'), [CampoComprobante.CONCEPTO]: campo(concepto),
    [CampoComprobante.PLACA]: campo('ABC123'), [CampoComprobante.VALOR_TOTAL]: campo('90000'),
  },
  tipoDestino: null, extraccionDestino: DESTINO[concepto] && { ...DESTINO[concepto], ...destino }, evidencia: e, claudeFallo: false,
} as never, c as never, UMBRAL);

beforeEach(() => { env.COMPROBANTES_AUTO_APLICAR = '1'; });

describe.each(['derecho', 'impuesto'] as const)('%s exige dos fuentes', (concepto) => {
  it('con dos fuentes se aplica', () => { expect(decidir(concepto, evidencia())).toMatchObject({ body: { tramiteId: TRAMITE, concepto, esPago: true } }); });
  it.each([
    ['sin evidencia (fila anterior)', null, 'sin_evidencia'],
    ['una sola fuente', evidencia({ placas: { local: null } }), 'placa_insuficiente'],
    ['fuentes distintas', evidencia({ placas: { nombre: 'XYZ987' } }), 'placa_contradicen'],
    ['Claude inconsistente', evidencia({ claudeInconsistente: true }), 'placa_contradicen'],
    ['placa acordada que no es la del trámite', evidencia({ placas: { claude: 'XYZ987', local: 'XYZ987' } }), 'placa_contradicen'],
    ['valor local verificado distinto', evidencia({ local: { valor: '98000' } }), 'valor_contradicho'],
  ])('%s → %s', (_caso, e, razon) => { expect(decidir(concepto, e)).toEqual({ razon }); });
  it('un valor local distinto con una sola vía no lo frena', () => {
    expect(decidir(concepto, evidencia({ local: { valor: '98000', valorVerificado: false } }))).toHaveProperty('body');
  });
});

it.each(['no_gestionado', 'sin_registro'])('Bug #15217 — impuesto %s con todo lo demás en regla: no se aplica solo', (impuesto) => {
  const [candidato] = cruce.candidatos;
  const sinRegistro = { ...cruce, candidatos: [{ ...candidato, admite: { ...candidato!.admite, impuesto } }] };
  expect(decidir('impuesto', evidencia(), {}, sinRegistro)).toEqual({ razon: 'destino_no_admite' });
});

describe('constancia de pago del impuesto', () => {
  it('liquidación: `esComprobantePago = true` de la universal no basta sin sello', () => {
    expect(decidir('impuesto', evidencia({ local: { esPago: false } }))).toEqual({ razon: 'impuesto_sin_constancia_de_pago' });
    expect(decidir('impuesto', evidencia({ local: { esPago: null } }))).toEqual({ razon: 'impuesto_sin_constancia_de_pago' });
  });
  it('el sello leído por Claude basta si el local no lo niega', () => {
    expect(decidir('impuesto', evidencia({ local: { esPago: null } }), { [CampoImpuesto.SELLO_PAGADO]: campo('true') })).toHaveProperty('body');
  });
  it('al derecho no se le pide', () => { expect(decidir('derecho', evidencia({ local: { esPago: null } }))).toHaveProperty('body'); });
});

it.each(['soat', 'logistica'] as const)('%s se aplica sin evidencia, como antes', (concepto) => {
  expect(decidir(concepto, null)).toMatchObject({ body: { concepto } });
});
