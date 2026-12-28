/**
 * Épica #15136 — parse/format/validar del punto de miles (COP entero).
 *
 *   node --experimental-strip-types --test apps/web/src/lib/valorMiles.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MSG_VALOR_AGRUPACION, MSG_VALOR_CARACTERES, MSG_VALOR_CERO, MSG_VALOR_COMA,
  alEscribirValorMiles, agrupacionMilesValida, formatearMiles, rotuloValorMiles,
  pistaValorMiles, textoValorMilesInicial, toastValorGuardado, validarValorMiles,
} from './valorMiles.ts';

describe('formatearMiles', () => {
  it('agrupa de a tres y no deja punto suelto', () => {
    assert.equal(formatearMiles(236700), '236.700');
    assert.equal(formatearMiles('1234567'), '1.234.567');
    assert.equal(formatearMiles(12), '12');
    assert.equal(formatearMiles(236), '236');
    assert.equal(formatearMiles(''), '');
  });
});

describe('alEscribirValorMiles', () => {
  it('formatea al ir escribiendo dígitos', () => {
    assert.equal(alEscribirValorMiles('2'), '2');
    assert.equal(alEscribirValorMiles('2367'), '2.367');
    assert.equal(alEscribirValorMiles('236700'), '236.700');
    assert.equal(alEscribirValorMiles('236.'), '236');
  });
  it('un pegado con agrupación inválida no se reformatea', () => {
    assert.equal(alEscribirValorMiles('236.70', 'insertFromPaste'), '236.70');
  });
  it('un pegado válido o solo dígitos sí se formatea', () => {
    assert.equal(alEscribirValorMiles('236700', 'insertFromPaste'), '236.700');
    assert.equal(alEscribirValorMiles('236.700', 'insertFromPaste'), '236.700');
  });
  it('coma u otros caracteres se dejan para validar al guardar', () => {
    assert.equal(alEscribirValorMiles('236,700'), '236,700');
    assert.equal(alEscribirValorMiles('abc'), 'abc');
  });
});

describe('validarValorMiles', () => {
  it('acepta 236.700 y 236700 como el entero 236700', () => {
    assert.deepEqual(validarValorMiles('236.700'), { ok: true, valor: 236700 });
    assert.deepEqual(validarValorMiles('236700'), { ok: true, valor: 236700 });
    assert.deepEqual(validarValorMiles('1.234.567'), { ok: true, valor: 1234567 });
  });
  it('rechaza vacío o cero', () => {
    assert.deepEqual(validarValorMiles(''), { ok: false, mensaje: MSG_VALOR_CERO });
    assert.deepEqual(validarValorMiles('0'), { ok: false, mensaje: MSG_VALOR_CERO });
    assert.deepEqual(validarValorMiles('  '), { ok: false, mensaje: MSG_VALOR_CERO });
  });
  it('rechaza la coma con la frase de miles', () => {
    assert.deepEqual(validarValorMiles('236,700'), { ok: false, mensaje: MSG_VALOR_COMA });
  });
  it('rechaza un punto que no agrupa de a tres', () => {
    assert.deepEqual(validarValorMiles('236.70'), { ok: false, mensaje: MSG_VALOR_AGRUPACION });
    assert.equal(agrupacionMilesValida('236.70'), false);
  });
  it('rechaza letras y otros caracteres', () => {
    assert.deepEqual(validarValorMiles('$236700'), { ok: false, mensaje: MSG_VALOR_CARACTERES });
    assert.deepEqual(validarValorMiles('23 6700'), { ok: false, mensaje: MSG_VALOR_CARACTERES });
  });
});

describe('copy', () => {
  it('el toast de éxito usa el valor real', () => {
    assert.equal(toastValorGuardado(236700), 'Se guardó 236.700. El número es 236700.');
  });
  it('la pista en vivo nombra entero y pantalla', () => {
    assert.equal(pistaValorMiles('236700'), 'Se guarda 236700. En pantalla: 236.700.');
    assert.equal(pistaValorMiles('236.70'), null);
  });
  it('el rótulo sigue el concepto', () => {
    assert.equal(rotuloValorMiles('derecho'), 'Valor del soporte');
    assert.equal(rotuloValorMiles('soat'), 'Valor del SOAT');
    assert.equal(rotuloValorMiles('impuesto'), 'Valor del impuesto');
  });
  it('el inicial OCR con entero se pinta con punto', () => {
    assert.equal(textoValorMilesInicial('236700'), '236.700');
    assert.equal(textoValorMilesInicial('236.70'), '236.70');
  });
});
