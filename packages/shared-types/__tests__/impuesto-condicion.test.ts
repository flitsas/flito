// Épica #14713 (ADR-0056 §2 y §3): condición del impuesto y lectura del cilindraje.
import { describe, it, expect } from 'vitest';
import {
  CILINDRAJE_MAXIMO_NO_APLICA,
  CONDICIONES_IMPUESTO,
  CONDICION_IMPUESTO_LABEL,
  MOTIVOS_CONDICION_IMPUESTO,
  MOTIVO_CONDICION_IMPUESTO_TEXTO,
  condicionImpuesto,
  parsearCilindraje,
  parsearCilindrada,
  type DatosCondicionImpuesto,
} from '../src/impuesto-condicion.js';

const MOTO: DatosCondicionImpuesto = { tipoServicio: 'Particular', claseEnListaBlanca: true, cilindraje: '110', tieneFacturaVenta: true };
const CARRO: DatosCondicionImpuesto = { tipoServicio: 'Particular', claseEnListaBlanca: false, cilindraje: '1598', tieneFacturaVenta: true };

describe('condicionImpuesto — desenlaces en orden de precedencia (ADR-0056 §2)', () => {
  it.each<[string, DatosCondicionImpuesto, string, string | null]>([
    ['moto 110 cc con factura → no aplica', MOTO, 'no_aplica', 'bajo_cilindraje'],
    ['moto 110 cc SIN factura → no aplica (gana a sin factura)', { ...MOTO, tieneFacturaVenta: false }, 'no_aplica', 'bajo_cilindraje'],
    ['servicio público sin factura → no aplica', { ...CARRO, tipoServicio: 'Público', tieneFacturaVenta: false }, 'no_aplica', 'servicio_publico'],
    ['«Servicio publico» en mayúsculas → no aplica', { ...CARRO, tipoServicio: 'SERVICIO PUBLICO' }, 'no_aplica', 'servicio_publico'],
    ['moto de servicio público con cilindraje inválido → servicio público (gana a verificar)', { ...MOTO, tipoServicio: 'Publico', cilindraje: 'abc' }, 'no_aplica', 'servicio_publico'],
    ['moto «abc» → verificar', { ...MOTO, cilindraje: 'abc' }, 'verificar', 'cilindraje_sin_dato'],
    ['moto 0 → verificar', { ...MOTO, cilindraje: '0' }, 'verificar', 'cilindraje_sin_dato'],
    ['moto sin cilindraje → verificar', { ...MOTO, cilindraje: null }, 'verificar', 'cilindraje_sin_dato'],
    ['moto sin cilindraje y sin factura → verificar (gana a sin factura)', { ...MOTO, cilindraje: '', tieneFacturaVenta: false }, 'verificar', 'cilindraje_sin_dato'],
    ['moto 1 cc → no aplica (borde inferior)', { ...MOTO, cilindraje: '1' }, 'no_aplica', 'bajo_cilindraje'],
    ['moto 125 → no aplica (borde superior inclusivo)', { ...MOTO, cilindraje: '125' }, 'no_aplica', 'bajo_cilindraje'],
    ['moto «125 CC» → no aplica', { ...MOTO, cilindraje: '125 CC' }, 'no_aplica', 'bajo_cilindraje'],
    ['moto 125,4 → habilitado (sin redondeo)', { ...MOTO, cilindraje: '125,4' }, 'habilitado', null],
    ['moto 150 sin factura → sin factura', { ...MOTO, cilindraje: '150', tieneFacturaVenta: false }, 'sin_factura', 'sin_factura'],
    ['moto 150 con factura → habilitado', { ...MOTO, cilindraje: '150' }, 'habilitado', null],
    ['carro sin factura → sin factura', { ...CARRO, tieneFacturaVenta: false }, 'sin_factura', 'sin_factura'],
    ['carro con factura → habilitado', CARRO, 'habilitado', null],
    ['carro de 110 cc (clase fuera de la lista) → habilitado', { ...CARRO, cilindraje: '110' }, 'habilitado', null],
    ['tipo de servicio ausente no es público', { ...CARRO, tipoServicio: null }, 'habilitado', null],
  ])('%s', (_caso, datos, condicion, motivo) => {
    expect(condicionImpuesto(datos)).toEqual({ condicion, motivo });
  });
});

describe('parsearCilindraje — lectura del texto libre (ADR-0056 §3)', () => {
  it.each<[string | number | null | undefined, number | null]>([
    ['110', 110],
    ['  110 ', 110],
    [110, 110],
    ['110 CC', 110],
    ['110cc', 110],
    ['110 c.c.', 110],
    ['110 CM3', 110],
    ['1.598', 1598],
    ['1,598', 1598],
    ['12.000', 12000],
    ['1.234.567', 1234567],
    ['124.59', 124.59],
    ['124,59', 124.59],
    ['125.000', 125],
    ['125,4', 125.4],
    ['0', 0],
    ['abc', null],
    ['', null],
    ['   ', null],
    ['CC', null],
    ['-110', null],
    ['1.2.3', null],
    ['110 cc aprox', null],
    [null, null],
    [undefined, null],
  ])('%j → %j', (texto, esperado) => {
    expect(parsearCilindraje(texto)).toBe(esperado);
  });
});

describe('parsearCilindrada — factura y RUNT conservan el decimal (Épica #14713, decisión 10)', () => {
  it.each<[string | number | null | undefined, number | null]>([
    // decimal: un separador con 1–2 dígitos detrás, o 3+ con parte entera de ≥ 3 dígitos
    ['144.8', 144.8],
    ['124.59', 124.59],
    ['124,59', 124.59],
    ['124.590', 124.59],
    ['144,8 cc', 144.8],
    // miles: un separador con exactamente 3 dígitos detrás y parte entera de 1–2 dígitos
    ['1.598', 1598],
    ['2,000', 2000],
    ['1.598 C.C', 1598],
    // dos separadores distintos: el último es decimal
    ['1.598,5', 1598.5],
    ['1,598.5', 1598.5],
    ['1.598,50 cc', 1598.5],
    // dos separadores iguales: ambiguo
    ['1.598.5', null],
    // unidades
    ['125 CC', 125],
    ['125cc.', 125],
    ['125 CM3', 125],
    ['125 cm³', 125],
    [125, 125],
    ['0', 0],
    // ausente
    ['', null],
    ['   ', null],
    ['cc', null],
    ['abc', null],
    ['-125', null],
    ['-1.598,5', null],
    [null, null],
    [undefined, null],
  ])('%j → %j', (texto, esperado) => {
    expect(parsearCilindrada(texto)).toBe(esperado);
  });
});

describe('contrato de etiquetas y textos', () => {
  it('hay etiqueta para cada condición y texto para cada motivo', () => {
    expect(Object.keys(CONDICION_IMPUESTO_LABEL).sort()).toEqual([...CONDICIONES_IMPUESTO].sort());
    expect(Object.keys(MOTIVO_CONDICION_IMPUESTO_TEXTO).sort()).toEqual([...MOTIVOS_CONDICION_IMPUESTO].sort());
    expect(CONDICION_IMPUESTO_LABEL).toEqual({ habilitado: 'Habilitado', no_aplica: 'No aplica', verificar: 'Verificar', sin_factura: 'Sin factura' });
    expect(MOTIVO_CONDICION_IMPUESTO_TEXTO.bajo_cilindraje).toBe('Moto ≤125 cc: no se solicita impuesto');
    expect(CILINDRAJE_MAXIMO_NO_APLICA).toBe(125);
  });
});
