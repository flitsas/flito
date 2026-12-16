// Épica #14596 (ADR-0055 §3-4): marca «adquirido sin soporte» derivada, en lectura.
// Cubre el helper compartido por los DTO de SOAT, impuestos y derechos (fixtures tal como llegan de Drizzle).
import { describe, expect, it } from 'vitest';
import { conceptoAdquirido, conceptoAdquiridoDerecho } from '../../src/modules/flito-adquirido.js';

const CUANDO = new Date('2026-11-20T10:15:00.000Z');

describe('conceptoAdquirido (SOAT e impuestos, ADR-0055 §3)', () => {
  it('adquirido sin comprobante (estado abierto) → sinSoporte true y adquiridoEn en ISO', () => {
    expect(conceptoAdquirido('en_proceso', CUANDO)).toEqual({
      adquiridoEn: '2026-11-20T10:15:00.000Z',
      sinSoporte: true,
    });
  });

  it('adquirido y ya pagado → sinSoporte false (el soporte es la factura pagada)', () => {
    expect(conceptoAdquirido('pagado', CUANDO)).toEqual({
      adquiridoEn: '2026-11-20T10:15:00.000Z',
      sinSoporte: false,
    });
  });

  it('adquirido y descartado → sinSoporte false', () => {
    expect(conceptoAdquirido('descartado', CUANDO)).toEqual({
      adquiridoEn: '2026-11-20T10:15:00.000Z',
      sinSoporte: false,
    });
  });

  it('sin adquirido (null) → adquiridoEn null y sinSoporte false, cualquiera sea el estado', () => {
    expect(conceptoAdquirido('en_proceso', null)).toEqual({ adquiridoEn: null, sinSoporte: false });
    expect(conceptoAdquirido('pagado', undefined)).toEqual({ adquiridoEn: null, sinSoporte: false });
  });

  it('acepta el instante ya serializado como string', () => {
    expect(conceptoAdquirido('pendiente', '2026-11-20T10:15:00.000Z').adquiridoEn).toBe('2026-11-20T10:15:00.000Z');
  });
});

describe('conceptoAdquiridoDerecho (derechos, ADR-0055 §3)', () => {
  it('adquirido y sin fila de flito_derechos_tramite (no llegó el soporte) → sinSoporte true', () => {
    expect(conceptoAdquiridoDerecho(CUANDO, false)).toEqual({
      adquiridoEn: '2026-11-20T10:15:00.000Z',
      sinSoporte: true,
    });
  });

  it('adquirido y con fila de derechos (el soporte llegó) → sinSoporte false', () => {
    expect(conceptoAdquiridoDerecho(CUANDO, true)).toEqual({
      adquiridoEn: '2026-11-20T10:15:00.000Z',
      sinSoporte: false,
    });
  });

  it('sin adquirido → adquiridoEn null y sinSoporte false, con o sin soporte', () => {
    expect(conceptoAdquiridoDerecho(null, false)).toEqual({ adquiridoEn: null, sinSoporte: false });
    expect(conceptoAdquiridoDerecho(null, true)).toEqual({ adquiridoEn: null, sinSoporte: false });
  });
});
