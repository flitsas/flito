// Bug #15217 — la regla de fuentes: pura, sin mocks.

import { describe, it, expect } from 'vitest';
import {
  impuestoConPagoAfirmado, placaEstrictaDeNombre, valorContradicho, veredictoPlaca, type EvidenciaLectura,
} from '../../src/modules/flito-comprobantes/flito-comprobantes.evidencia.js';

const A = 'ABC123';
const B = 'XYZ987';
const evidencia = (placas: Partial<EvidenciaLectura['placas']>, over: Partial<EvidenciaLectura['local']> = {}, claudeInconsistente = false): EvidenciaLectura => ({
  v: 1, placas: { claude: null, local: null, nombre: null, ...placas }, claudeInconsistente,
  local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago: null, ...over },
});

describe('veredictoPlaca', () => {
  it.each([
    ['claude + local', { claude: A, local: A }, 'coinciden'],
    ['claude + nombre', { claude: A, nombre: A }, 'coinciden'],
    ['local + nombre (Claude caído)', { local: A, nombre: A }, 'coinciden'],
    ['las tres', { claude: A, local: A, nombre: A }, 'coinciden'],
    ['con distinto formato', { claude: 'abc-123', local: A }, 'coinciden'],
    ['solo claude', { claude: A }, 'insuficiente'],
    ['solo nombre', { nombre: A }, 'insuficiente'],
    ['ninguna', {}, 'insuficiente'],
    ['dos distintas', { claude: A, local: B }, 'contradicen'],
    ['dos coinciden y la tercera contradice', { claude: A, local: A, nombre: B }, 'contradicen'],
  ])('%s → %s', (_caso, placas, esperado) => {
    expect(veredictoPlaca(evidencia(placas), A)).toBe(esperado);
  });

  it('Claude inconsistente contradice aunque las demás coincidan', () => {
    expect(veredictoPlaca(evidencia({ claude: A, local: A }, {}, true), A)).toBe('contradicen');
  });
  it('la placa acordada debe ser la del trámite; un trámite sin placa no la confirma; sin trámite solo se comparan las fuentes', () => {
    const e = evidencia({ claude: A, local: A });
    expect(veredictoPlaca(e, B)).toBe('contradicen');
    expect(veredictoPlaca(e, null)).toBe('contradicen');
    expect(veredictoPlaca(e)).toBe('coinciden');
  });
});

describe('placaEstrictaDeNombre', () => {
  it.each([
    ['ABC123.pdf', 'ABC123'], ['abc-123.pdf', 'ABC123'], ['recibo_ABC12D_final.pdf', 'ABC12D'], ['QWE456-2.pdf', 'QWE456'], ['ABC123 y ABC-123.pdf', 'ABC123'],
    ['Recibos 23072024.pdf', null], ['REC 001.pdf', null], ['REC-001.pdf', null], ['IMG001.jpg', null], ['ABC123 XYZ987.pdf', null], ['ABC1234.pdf', null], ['escaneo.pdf', null],
  ])('%s → %s', (nombre, esperado) => { expect(placaEstrictaDeNombre(nombre)).toBe(esperado); });
});

describe('impuestoConPagoAfirmado', () => {
  const sello = (valor: string | null, confianza = 0.95) => ({ selloPagado: { valor, confianza, confiable: confianza >= 0.85 } }) as never;
  it.each([
    ['sello confiable', sello('true'), null, true],
    ['constancia local', null, true, true],
    ['sello dudoso sin local', sello('true', 0.6), null, false],
    ['nadie lo dice', sello(null, 0), null, false],
    ['el local lo niega', sello('true'), false, false],
    ['el sello lo niega, aunque dude', sello('false', 0.6), true, false],
  ])('%s → %s', (_caso, destino, esPago, esperado) => {
    expect(impuestoConPagoAfirmado(evidencia({}, { esPago }), destino, 0.85)).toBe(esperado);
  });
});

describe('valorContradicho', () => {
  it('solo un valor local VERIFICADO y distinto contradice', () => {
    expect(valorContradicho(evidencia({}, { valor: '90000', valorVerificado: true }), '98000')).toBe(true);
    expect(valorContradicho(evidencia({}, { valor: '90000', valorVerificado: true }), '90000')).toBe(false);
    expect(valorContradicho(evidencia({}, { valor: '90000', valorVerificado: false }), '98000')).toBe(false);
  });
});
