// Épica #14596 (ADR-0055): predicado puro de la marca «adquirido sin soporte».
import { describe, it, expect } from 'vitest';
import { adquiridoSinSoporte, FUENTES_ADQUIRIDO } from '../src/flito-adquirido.js';

const CUANDO = '2026-11-15T14:00:00.000Z';

describe('adquiridoSinSoporte (ADR-0055)', () => {
  it('marca un concepto adquirido por el RUNT que aún no tiene soporte (solicitado)', () => {
    expect(adquiridoSinSoporte('solicitado', CUANDO)).toBe(true);
  });

  it('marca también los estados previos a la factura (pendiente, enviado, en curso)', () => {
    expect(adquiridoSinSoporte('pendiente', CUANDO)).toBe(true);
    expect(adquiridoSinSoporte('enviado', CUANDO)).toBe(true);
  });

  it('no marca un concepto pagado: ya tiene soporte (RN-03)', () => {
    expect(adquiridoSinSoporte('pagado', CUANDO)).toBe(false);
  });

  it('no marca un concepto descartado', () => {
    expect(adquiridoSinSoporte('descartado', CUANDO)).toBe(false);
  });

  it('no marca si el RUNT aún no confirmó la compra (adquiridoEn nulo)', () => {
    expect(adquiridoSinSoporte('solicitado', null)).toBe(false);
    expect(adquiridoSinSoporte('solicitado', undefined)).toBe(false);
  });

  it('sin estado (derechos no tiene estado) se trata como fuera de pagado/descartado', () => {
    expect(adquiridoSinSoporte(null, CUANDO)).toBe(true);
    expect(adquiridoSinSoporte(undefined, null)).toBe(false);
  });
});

describe('FUENTES_ADQUIRIDO (ADR-0055)', () => {
  it('es el vocabulario cerrado de tres fuentes RUNT', () => {
    expect([...FUENTES_ADQUIRIDO]).toEqual(['runt_vigencia', 'runt_impuesto', 'runt_derecho']);
  });
});
