// Épica #14911 (ADR-0061, PR c1) — regla del corte (§4.4): tabla de casos por frecuencia, bordes de año, base de 72 h,
// `vigente_desde` (D-c12, no retroactiva), cortes omitidos y próximo corte. Bogotá = UTC−5 fijo.
import { describe, expect, it } from 'vitest';
import {
  cortesVencidos, disparosEntre, isoBogota, proximoCorte, rangoDelCorte, type ReglaCorte,
} from '../../src/modules/flito-informes/flito-informes.cortes.js';

/** Instante de Bogotá → Date. */
const bog = (s: string) => new Date(`${s}-05:00`);
const rango = (c: { desde: string; hasta: string }) => `${c.desde}…${c.hasta}`;

describe('rangoDelCorte (tabla §4.4)', () => {
  it.each([
    ['diaria', 2026, 11, 11, '2026-12-10…2026-12-10'],
    ['diaria', 2027, 0, 1, '2026-12-31…2026-12-31'],
    ['diaria', 2026, 2, 1, '2026-02-28…2026-02-28'],
    // M1: el mes calendario ANTERIOR completo, nunca el mes en curso.
    ['mensual', 2026, 11, 5, '2026-11-01…2026-11-30'],
    ['mensual', 2027, 0, 5, '2026-12-01…2026-12-31'],
    ['mensual', 2026, 2, 1, '2026-02-01…2026-02-28'],
    ['mensual', 2024, 2, 1, '2024-02-01…2024-02-29'],
    ['trimestral', 2027, 0, 5, '2026-10-01…2026-12-31'],
    ['trimestral', 2026, 3, 10, '2026-01-01…2026-03-31'],
    ['trimestral', 2026, 9, 10, '2026-07-01…2026-09-30'],
    ['semestral', 2026, 6, 5, '2026-01-01…2026-06-30'],
    ['semestral', 2027, 0, 15, '2026-07-01…2026-12-31'],
    ['anual', 2027, 0, 5, '2026-01-01…2026-12-31'],
  ] as const)('%s disparando el %i-%i-%i → %s', (frecuencia, y, m, d, esperado) => {
    expect(rango(rangoDelCorte(frecuencia, y, m, d))).toBe(esperado);
  });
});

describe('disparosEntre', () => {
  it('mensual D=5 7:00 → disparo 2026-12-05 07:00 Bogotá con el corte de noviembre (M1)', () => {
    const r: ReglaCorte = { frecuencia: 'mensual', diaDelMes: 5, hora: 7 };
    const [c, ...resto] = disparosEntre(r, bog('2026-12-01T00:00:00'), bog('2026-12-31T23:00:00'));
    expect(resto).toEqual([]);
    expect(c.disparo.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(rango(c)).toBe('2026-11-01…2026-11-30');
  });
  it('diaria: el intervalo es (desde, hasta] — el disparo exacto en `hasta` entra, en `desde` no', () => {
    const r: ReglaCorte = { frecuencia: 'diaria', diaDelMes: null, hora: 7 };
    const cs = disparosEntre(r, bog('2026-12-10T07:00:00'), bog('2026-12-12T07:00:00'));
    expect(cs.map((c) => rango(c))).toEqual(['2026-12-10…2026-12-10', '2026-12-11…2026-12-11']);
  });
  it('trimestral solo dispara en ene/abr/jul/oct; semestral en ene/jul; anual en enero', () => {
    const anio = [bog('2026-01-01T00:00:00'), bog('2026-12-31T23:59:00')] as const;
    const meses = (f: ReglaCorte['frecuencia']) => disparosEntre({ frecuencia: f, diaDelMes: 10, hora: 8 }, ...anio)
      .map((c) => isoBogota(c.disparo).slice(5, 7));
    expect(meses('trimestral')).toEqual(['01', '04', '07', '10']);
    expect(meses('semestral')).toEqual(['01', '07']);
    expect(meses('anual')).toEqual(['01']);
    expect(meses('mensual')).toHaveLength(12);
  });
  it('borde de año: anual del 2027-01-05 cubre 2026 completo', () => {
    const [c] = disparosEntre({ frecuencia: 'anual', diaDelMes: 5, hora: 0 }, bog('2026-12-31T00:00:00'), bog('2027-01-06T00:00:00'));
    expect(isoBogota(c.disparo)).toBe('2027-01-05T00:00:00-05:00');
    expect(rango(c)).toBe('2026-01-01…2026-12-31');
  });
  it('hora 23 de Bogotá cae al día siguiente en UTC y sigue siendo el disparo de ese día civil', () => {
    const [c] = disparosEntre({ frecuencia: 'diaria', diaDelMes: null, hora: 23 }, bog('2026-12-11T00:00:00'), bog('2026-12-11T23:30:00'));
    expect(c.disparo.toISOString()).toBe('2026-12-12T04:00:00.000Z');
    expect(rango(c)).toBe('2026-12-10…2026-12-10');
  });
  it('respeta el límite', () => {
    expect(disparosEntre({ frecuencia: 'diaria', diaDelMes: null, hora: 1 }, bog('2026-01-01T00:00:00'), bog('2026-12-31T00:00:00'), 3)).toHaveLength(3);
  });
});

describe('cortesVencidos (base = max(vigente_desde, ultimo_corte_en, ahora − 72 h))', () => {
  const diaria: ReglaCorte = { frecuencia: 'diaria', diaDelMes: null, hora: 7 };

  it('D-c12: no retroactiva — creada hoy 08:00 no genera el disparo de hoy 07:00', () => {
    const r = cortesVencidos(diaria, { vigenteDesde: bog('2026-12-11T08:00:00'), ultimoCorteEn: null }, bog('2026-12-11T09:00:00'));
    expect(r).toEqual({ vencidos: [], ultimoOmitido: null });
  });
  it('el disparo siguiente a `vigente_desde` sí vence', () => {
    const r = cortesVencidos(diaria, { vigenteDesde: bog('2026-12-11T08:00:00'), ultimoCorteEn: null }, bog('2026-12-12T07:00:00'));
    expect(r.vencidos.map(rango)).toEqual(['2026-12-11…2026-12-11']);
  });
  it('`ultimo_corte_en` ya procesado no se repite', () => {
    const r = cortesVencidos(diaria, { vigenteDesde: bog('2026-12-01T00:00:00'), ultimoCorteEn: bog('2026-12-11T07:00:00') }, bog('2026-12-11T10:00:00'));
    expect(r.vencidos).toEqual([]);
  });
  it('recupera los perdidos dentro de 72 h, del más viejo al más nuevo', () => {
    const r = cortesVencidos(diaria, { vigenteDesde: bog('2026-12-01T00:00:00'), ultimoCorteEn: bog('2026-12-08T07:00:00') }, bog('2026-12-11T08:00:00'));
    expect(r.vencidos.map(rango)).toEqual(['2026-12-08…2026-12-08', '2026-12-09…2026-12-09', '2026-12-10…2026-12-10']);
    expect(r.ultimoOmitido).toBeNull();
  });
  it('lo anterior a ahora − 72 h queda omitido (solo se devuelve el último, para avanzar el corte)', () => {
    const r = cortesVencidos(diaria, { vigenteDesde: bog('2026-12-01T00:00:00'), ultimoCorteEn: bog('2026-12-02T07:00:00') }, bog('2026-12-11T08:00:00'));
    expect(r.vencidos.map(rango)).toEqual(['2026-12-08…2026-12-08', '2026-12-09…2026-12-09', '2026-12-10…2026-12-10']);
    expect(isoBogota(r.ultimoOmitido!.disparo)).toBe('2026-12-08T07:00:00-05:00');
  });
  it('mensual: el corte de diciembre (noviembre completo) vence el 5 a la hora y no antes', () => {
    const regla: ReglaCorte = { frecuencia: 'mensual', diaDelMes: 5, hora: 7 };
    const marcas = { vigenteDesde: bog('2026-11-20T00:00:00'), ultimoCorteEn: null };
    expect(cortesVencidos(regla, marcas, bog('2026-12-05T06:59:00')).vencidos).toEqual([]);
    expect(cortesVencidos(regla, marcas, bog('2026-12-05T07:00:00')).vencidos.map(rango)).toEqual(['2026-11-01…2026-11-30']);
  });
});

describe('proximoCorte', () => {
  it('siguiente disparo estrictamente posterior, con su rango', () => {
    const c = proximoCorte({ frecuencia: 'trimestral', diaDelMes: 10, hora: 8 }, bog('2026-12-11T09:00:00'))!;
    expect(isoBogota(c.disparo)).toBe('2027-01-10T08:00:00-05:00');
    expect(rango(c)).toBe('2026-10-01…2026-12-31');
  });
  it('anual a un año vista también se encuentra', () => {
    const c = proximoCorte({ frecuencia: 'anual', diaDelMes: 5, hora: 7 }, bog('2026-01-05T07:00:00'))!;
    expect(isoBogota(c.disparo)).toBe('2027-01-05T07:00:00-05:00');
  });
});
