import { describe, expect, it } from 'vitest';
import {
  condicionFiltroPrenda,
  esFiltroPrenda,
  prendaDeColumnas,
  textoExcelPrenda,
  tienePrendaDeLista,
} from '../../src/modules/flito-tramites/flito-prenda.js';

describe('Épica #15142 — filtro y proyección de prenda', () => {
  it('reconoce si|no y rechaza el resto', () => {
    expect(esFiltroPrenda('si')).toBe(true);
    expect(esFiltroPrenda('no')).toBe(true);
    expect(esFiltroPrenda('')).toBe(false);
    expect(esFiltroPrenda('todos')).toBe(false);
  });

  it('Sí filtra solo true; No cubre false y NULL', () => {
    expect(condicionFiltroPrenda()).toBeUndefined();
    expect(condicionFiltroPrenda('si')).toBeDefined();
    expect(condicionFiltroPrenda('no')).toBeDefined();
  });

  it('detalle de prenda solo con tienePrenda true', () => {
    expect(prendaDeColumnas(true, 'NIT', 'BANCO')).toEqual({
      tienePrenda: true, prenda: { referencia: 'NIT', acreedor: 'BANCO' },
    });
    expect(prendaDeColumnas(false, 'NIT', 'BANCO')).toEqual({ tienePrenda: false, prenda: null });
    expect(prendaDeColumnas(null, 'NIT', 'BANCO')).toEqual({ tienePrenda: null, prenda: null });
  });

  it('Excel escribe Sí/No, nunca el dibujo', () => {
    expect(textoExcelPrenda(true)).toBe('Sí');
    expect(textoExcelPrenda(false)).toBe('No');
    expect(textoExcelPrenda(null)).toBe('No');
    expect(textoExcelPrenda(undefined)).toBe('No');
  });

  it('SOAT: Sí si algún trámite confirma; null si nadie informa', () => {
    expect(tienePrendaDeLista([false, true, null])).toBe(true);
    expect(tienePrendaDeLista([false, false])).toBe(false);
    expect(tienePrendaDeLista([null, undefined])).toBe(null);
    expect(tienePrendaDeLista([])).toBe(null);
  });
});
