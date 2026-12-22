// Bug #15217 — cuándo aplicar un comprobante exige motivo. Una prueba por fila de la tabla del diseño (§ a). Placas inventadas.
import { describe, it, expect } from 'vitest';
import { cambiaDatoSeguro, CAUSAS_MOTIVO, causasDeMotivo, type DecisionAplicar, type LecturaSegura } from '../src/flito-comprobantes-motivo';

/** Un derecho leído con seguridad y lo que se aplicaría sin contradecirlo. */
const leido = (over: Partial<LecturaSegura> = {}): LecturaSegura => ({ placa: 'ABC123', concepto: 'derecho', esPago: true, sinSello: false, selloNegado: false, ...over });
const decide = (over: Partial<DecisionAplicar> = {}): DecisionAplicar => ({ placa: 'ABC123', concepto: 'derecho', esPago: true, cambiaDato: false, ...over });
const impuesto = (over: Partial<LecturaSegura> = {}) => leido({ concepto: 'impuesto', sinSello: true, ...over });

describe('causasDeMotivo', () => {
  it('trámite sin sugerencia o distinto del sugerido, sin dos lecturas iguales que lo contradigan → no', () => {
    expect(causasDeMotivo(leido({ placa: null }), decide({ placa: 'XYZ789' }))).toEqual([]);
    expect(causasDeMotivo(leido(), decide())).toEqual([]);
  });

  it('la placa del trámite contradice dos lecturas iguales → placa_contradice; un guion o las minúsculas no contradicen', () => {
    expect(causasDeMotivo(leido(), decide({ placa: 'ABC128' }))).toEqual(['placa_contradice']);
    expect(causasDeMotivo(leido(), decide({ placa: 'abc-123' }))).toEqual([]);
  });

  it('el trámite no tiene placa en FLITO → no', () => {
    expect(causasDeMotivo(leido(), decide({ placa: null }))).toEqual([]);
  });

  it('impuesto como pago sin sello → sin_sello, se haya negado o no se pudiera saber', () => {
    for (const selloNegado of [true, false]) expect(causasDeMotivo(impuesto({ selloNegado }), decide({ concepto: 'impuesto' }))).toEqual(['sin_sello']);
    expect(causasDeMotivo(impuesto({ sinSello: false }), decide({ concepto: 'impuesto' }))).toEqual([]);
  });

  it('sin sello solo cuenta al aplicarlo como PAGO de IMPUESTO', () => {
    expect(causasDeMotivo(impuesto(), decide({ concepto: 'impuesto', esPago: false }))).toEqual([]);
    expect(causasDeMotivo(leido({ sinSello: true }), decide())).toEqual([]);
  });

  it('leído como «no es un pago» y se aplica como pago → cambia_tipo; con sin_sello, solo esa', () => {
    expect(causasDeMotivo(leido({ esPago: false }), decide())).toEqual(['cambia_tipo']);
    expect(causasDeMotivo(impuesto({ esPago: false }), decide({ concepto: 'impuesto' }))).toEqual(['sin_sello']);
    expect(causasDeMotivo(leido({ esPago: null }), decide())).toEqual([]);
  });

  it('leído como pago y se adjunta como documentación → no', () => {
    expect(causasDeMotivo(leido(), decide({ esPago: false }))).toEqual([]);
  });

  it('concepto leído con seguridad y cambiado → cambia_concepto; sin leer o discutido por el documento (null) → no', () => {
    expect(causasDeMotivo(leido(), decide({ concepto: 'soat' }))).toEqual(['cambia_concepto']);
    expect(causasDeMotivo(leido({ concepto: null }), decide({ concepto: 'soat' }))).toEqual([]);
  });

  it('dato cambiado → cambia_dato', () => {
    expect(causasDeMotivo(leido(), decide({ cambiaDato: true }))).toEqual(['cambia_dato']);
  });

  it('varias a la vez salen en el orden en que se preguntan', () => {
    expect(causasDeMotivo(leido({ sinSello: true, esPago: false }), { placa: 'XYZ789', concepto: 'impuesto', esPago: true, cambiaDato: true }))
      .toEqual(['placa_contradice', 'sin_sello', 'cambia_concepto', 'cambia_dato']);
    expect(causasDeMotivo(leido({ esPago: false }), { placa: 'XYZ789', concepto: 'soat', esPago: true, cambiaDato: true }))
      .toEqual(['placa_contradice', 'cambia_tipo', 'cambia_concepto', 'cambia_dato']);
    expect(CAUSAS_MOTIVO).toEqual(['placa_contradice', 'sin_sello', 'cambia_tipo', 'cambia_concepto', 'cambia_dato']);
  });
});

describe('cambiaDatoSeguro', () => {
  const campo = (nombre: string, valor: string | null, confiable = true) => ({ campo: nombre, valor, confiable });

  it.each([['valorTotal', '96000'], ['fechaPago', '2026-01-02'], ['numeroDocumento', 'R-2'], ['emisor', 'Otro'], ['destino.numeroRecibo', 'R-2']])(
    '%s leído con seguridad y cambiado → sí; con confianza baja o sin leer → no', (nombre, nuevo) => {
      const antes = nombre === 'valorTotal' ? '95000' : 'antes';
      expect(cambiaDatoSeguro([campo(nombre, antes)], { [nombre]: nuevo })).toBe(true);
      expect(cambiaDatoSeguro([campo(nombre, antes, false)], { [nombre]: nuevo })).toBe(false);
      expect(cambiaDatoSeguro([campo(nombre, null)], { [nombre]: nuevo })).toBe(false);
      expect(cambiaDatoSeguro([], { [nombre]: nuevo })).toBe(false);
    });

  it('sin tocar nada, o escribiendo lo mismo → no', () => {
    expect(cambiaDatoSeguro([campo('emisor', 'Antes')], {})).toBe(false);
    expect(cambiaDatoSeguro([campo('emisor', 'Antes')], { emisor: ' Antes ' })).toBe(false);
  });

  it.each(['95.000', '95,000', '$ 95.000', '95000.00', '95.000,00', ' 95000 '])('el valor se compara como número: 95000 y «%s» son el mismo', (escrito) => {
    for (const c of ['valorTotal', 'destino.valorTotal']) expect(cambiaDatoSeguro([campo(c, '95000')], { [c]: escrito })).toBe(false);
  });

  it.each(['95.001', '95.000,50', '950', '95.00', '-95000', 'noventa', ''])('…y «%s» no lo es', (escrito) => {
    expect(cambiaDatoSeguro([campo('valorTotal', '95000')], { valorTotal: escrito })).toBe(true);
  });

  it('un número de documento no se compara como valor: «1.000» y «1000» son distintos', () => {
    expect(cambiaDatoSeguro([campo('numeroDocumento', '1000')], { numeroDocumento: '1.000' })).toBe(true);
  });
});
