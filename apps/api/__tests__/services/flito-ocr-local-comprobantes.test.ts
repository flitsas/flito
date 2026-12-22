// Bug #15217 — reglas locales de comprobantes. Textos SINTÉTICOS con la estructura de los tres formatos; placas inventadas.

import { describe, it, expect } from 'vitest';
import { analizarTextoLocal, lecturaLocalComprobante, MAX_CARACTERES, valorEnLetras } from '../../src/modules/flito-ocr/flito-ocr-local-comprobantes.js';

const envigado = (over: { total?: string; letras?: string; sello?: string; placa?: string } = {}) => [
  over.sello ?? 'RECIBO DE CAJA No. 1001', `VEHÍCULO  (${over.placa ?? 'ABC123'})`,
  '1001   DERECHOS RUNT      30.000', '1002   MATRÍCULA INICIAL     60.000',
  over.total ?? 'TOTAL   $ 90.000', over.letras ?? 'SON: NOVENTA MIL PESOS M/L',
].join('\n');
const medellin = ['CUENTA DE COBRO', '(XYZ98A)', 'TRASPASO DE PROPIEDAD', 'TOTAL $ 150.300', 'CIENTO CINCUENTA MIL TRESCIENTOS PESOS', 'FACTURA CANCELADA'].join('\n');
const impuesto = (over: { sello?: string; barras?: string; total?: string } = {}) => [
  'IMPUESTO', 'SOBRE VEHÍCULOS AUTOMOTORES', 'PLACA: QWE456', 'TOTAL CARGO  $ 999.000',
  over.total ?? 'TOTAL A PAGAR  $ 412.000', over.barras ?? '(415)770(8020)1(3900)0000412000(96)20261231', over.sello ?? '',
].join('\n');

describe('formatos reconocidos', () => {
  it('derecho con RECIBO DE CAJA: placa entre paréntesis, valor por tres vías y pago', () => {
    expect(analizarTextoLocal(envigado())).toEqual({ formato: 'derecho_envigado', placa: 'ABC123', valor: '90000', valorVerificado: true, esPago: true });
  });
  it('derecho con CUENTA DE COBRO: pago solo por FACTURA CANCELADA', () => {
    expect(analizarTextoLocal(medellin)).toEqual({ formato: 'derecho_medellin', placa: 'XYZ98A', valor: '150300', valorVerificado: true, esPago: true });
    expect(analizarTextoLocal(medellin.replace('FACTURA CANCELADA', '')).esPago).toBeNull();
  });
  it('impuesto: el total es el de su renglón (no el cargo) y sin sello el pago es false', () => {
    expect(analizarTextoLocal(impuesto())).toEqual({ formato: 'impuesto_antioquia', placa: 'QWE456', valor: '412000', valorVerificado: true, esPago: false });
    expect(analizarTextoLocal(impuesto({ sello: 'PRESENTADAS Y PAGADAS' })).esPago).toBe(true);
  });
  it('un acta u otro documento → todo null; vacío como lectura', () => {
    const acta = 'ACTA DE ENTREGA\nPLACA ABC123\nTOTAL $ 90.000';
    expect(analizarTextoLocal(acta)).toEqual({ formato: null, placa: null, valor: null, valorVerificado: false, esPago: null });
    expect(lecturaLocalComprobante(acta)).toEqual({});
  });
});

describe('título del impuesto: en una línea o en dos', () => {
  const con = (titulo: string) => analizarTextoLocal(impuesto().replace('IMPUESTO\nSOBRE VEHÍCULOS AUTOMOTORES', titulo)).formato;
  it.each([
    ['IMPUESTO SOBRE VEHÍCULOS AUTOMOTORES', true],
    ['DECLARACIÓN DEL IMPUESTO ANUAL SOBRE VEHÍCULOS AUTOMOTORES 2026', true],
    ['DECLARACIÓN DEL IMPUESTO\n\n  SOBRE VEHÍCULOS AUTOMOTORES', true],
    ['IMPUESTO\nANUAL SOBRE VEHÍCULOS AUTOMOTORES', true],
    ['IMPUESTO ANUAL\nSOBRE VEHÍCULOS AUTOMOTORES', false],
    ['IMPUESTO\nANUAL\nSOBRE VEHÍCULOS AUTOMOTORES', false],
    ['SOBRE VEHÍCULOS AUTOMOTORES IMPUESTO', false],
  ])('%j → %s', (titulo, reconocido) => { expect(con(titulo)).toBe(reconocido ? 'impuesto_antioquia' : null); });
});

describe('texto hostil: tiempo acotado', () => {
  const llenar = (unidad: string) => unidad.repeat(Math.ceil(MAX_CARACTERES / unidad.length)).slice(0, MAX_CARACTERES);
  // Con el código anterior los dos primeros pasan de 2 s.
  it.each([
    ['IMPUESTO repetido en una línea', 'IMPUESTO '],
    ['diacríticos desordenados', '\u0301\u0316'],
    ['título sin IMPUESTO', 'SOBRE VEHICULOS AUTOMOTORES '],
    ['espacios que no se colapsan', 'PLACA:\u00a0\u00a0\u00a0'],
  ])('%s, justo en el tope', (_que, unidad) => {
    const inicio = performance.now();
    expect(analizarTextoLocal(llenar(unidad)).formato).toBeNull();
    expect(performance.now() - inicio).toBeLessThan(1000);
  });

  it('por encima del tope no se analiza, tampoco un recibo bueno', () => {
    const justo = envigado().padEnd(MAX_CARACTERES, ' ');
    expect(analizarTextoLocal(justo).formato).toBe('derecho_envigado');
    expect(analizarTextoLocal(`${justo} `)).toEqual({ formato: null, placa: null, valor: null, valorVerificado: false, esPago: null });
  });
});

describe('valor: dos vías verifican, una no', () => {
  const confianza = (texto: string) => lecturaLocalComprobante(texto).valorTotal;
  it('derecho: dos iguales ganan a la tercera mal leída; una sola → media', () => {
    expect(confianza(envigado({ total: 'TOTAL $ 98.000' }))).toEqual({ valor: '90000', confianza: 'alta' });
    const soloTotal = 'RECIBO DE CAJA\nMATRICULA\n(ABC123)\nTOTAL $ 98.000';
    expect(confianza(soloTotal)).toEqual({ valor: '98000', confianza: 'media' });
  });
  it('impuesto: código de barras y total distintos → sin verificar', () => {
    expect(analizarTextoLocal(impuesto({ total: 'TOTAL A PAGAR $ 413.000' }))).toMatchObject({ valor: '412000', valorVerificado: false });
    expect(confianza(impuesto({ barras: '' }))).toEqual({ valor: '412000', confianza: 'media' });
  });
});

describe('placa: con dos distintas no se elige', () => {
  it('dos placas entre paréntesis → null', () => {
    expect(analizarTextoLocal(`${envigado()}\n(DEF456)`).placa).toBeNull();
  });
});

describe('valorEnLetras', () => {
  it.each([
    ['TRESCIENTOS CUARENTA Y CINCO MIL SEISCIENTOS SETENTA Y OCHO PESOS', '345678'],
    ['UN MILLON DOS MIL PESOS', '1002000'],
    ['MIL PESOS', '1000'],
    ['SON: NOVENTA MIL PESOS M/L', '90000'],
    ['DOSCIENTOS XQZ TRESCIENTOS PESOS', null],
    ['SIN NUMEROS PESOS', null],
    ['NOVENTA MIL', null],
  ])('%s → %s', (linea, esperado) => { expect(valorEnLetras(linea)).toBe(esperado); });
});
