// Épica #14548 (ADR-0051, bloque B, B-14) — la utilidad CSV compartida (`shared/utils/csv.ts`) y el formato de las
// celdas del visor de IA. Puro: sin base ni red. El fixture de celdas fija cada regla por separado, para que ninguna se
// apoye en otra: la guarda anti-fórmula solo en textos, las comillas RFC 4180, `null` vacío y el costo con coma.
import { describe, expect, it } from 'vitest';
import { CSV_BOM, CSV_EOL, CSV_SEP, celdaCsv, csvDesdeFilas, type ValorCsv } from '../../../src/shared/utils/csv.js';
import { costoCsv } from '../../../src/modules/ia-consumo/ia-consumo.export.service.js';

/** Fixture de celdas: [descripción, valor, celda esperada]. */
const CELDAS: [string, ValorCsv, string][] = [
  ['texto llano', 'hola', 'hola'],
  ['fórmula con `=` (lleva comillas internas, así que además va entre comillas)', '=HYPERLINK("http://x.co","clic")', `"'=HYPERLINK(""http://x.co"",""clic"")"`],
  ['fórmula con `+`', '+57 300', "'+57 300"],
  ['fórmula con `-`', '-2+3', "'-2+3"],
  ['fórmula con `@`', '@SUMA(A1)', "'@SUMA(A1)"],
  ['tabulador al inicio', '\tcmd', "'\tcmd"],
  ['retorno de carro al inicio (y entre comillas por el CR)', '\rcmd', `"'\rcmd"`],
  ['separador `;` dentro', 'a;b', '"a;b"'],
  ['comillas dentro, dobladas', 'di "hola"', '"di ""hola"""'],
  ['salto de línea dentro', 'línea 1\nlínea 2', '"línea 1\nlínea 2"'],
  ['CR LF dentro', 'a\r\nb', '"a\r\nb"'],
  ['un `=` en medio no es fórmula', 'a=b', 'a=b'],
  ['null es celda vacía', null, ''],
  ['undefined es celda vacía', undefined, ''],
  ['número negativo: la guarda es solo para textos', -5, '-5'],
  ['cero', 0, '0'],
  ['booleano', true, 'true'],
  ['texto vacío', '', ''],
];

describe('celdaCsv (B-14)', () => {
  it.each(CELDAS)('%s', (_descripcion, valor, esperada) => {
    expect(celdaCsv(valor)).toBe(esperada);
  });
});

describe('csvDesdeFilas (B-14)', () => {
  it('BOM U+FEFF, separador `;`, CRLF al final de cada línea (también la última)', () => {
    const csv = csvDesdeFilas(['id', 'nota'], [['1', 'a;b'], ['2', null]]);
    expect([...CSV_BOM].map((c) => c.codePointAt(0))).toEqual([0xfeff]);
    expect(CSV_SEP).toBe(';');
    expect(CSV_EOL).toBe('\r\n');
    expect(csv).toBe('\uFEFFid;nota\r\n1;"a;b"\r\n2;\r\n');
  });

  it('la cabecera pasa por la misma celda: un nombre peligroso tampoco entra crudo', () => {
    expect(csvDesdeFilas(['=x'], [])).toBe("\uFEFF'=x\r\n");
  });

  it('sin filas, solo la cabecera', () => {
    expect(csvDesdeFilas(['a', 'b'], [])).toBe('\uFEFFa;b\r\n');
  });
});

describe('costo en el CSV (B-14)', () => {
  it.each([
    ['0.000100', '0,000100'],
    ['12.345678', '12,345678'],
    ['12.5', '12,500000'],
    ['7', '7,000000'],
  ])('%s → %s (coma decimal, seis decimales, sin pasar por el double de JS)', (valor, esperado) => {
    expect(costoCsv(valor)).toBe(esperado);
  });

  it('sin costo, celda vacía', () => {
    expect(costoCsv(null)).toBeNull();
    expect(celdaCsv(costoCsv(null))).toBe('');
  });
});
