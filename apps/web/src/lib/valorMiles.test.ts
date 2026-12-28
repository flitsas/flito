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
  pistaValorMiles, textoValorMilesInicial, toastValorGuardado, validarValorMiles, avisoConValorGuardado,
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

/** Teclea al final, carácter a carácter, encadenando el valor anterior como hace el campo. */
const teclear = (teclas: string, inicial = '') =>
  [...teclas].reduce((valor, tecla) => alEscribirValorMiles(valor + tecla, valor, 'insertText'), inicial);
const borrar = (valor: string) => alEscribirValorMiles(valor.slice(0, -1), valor, 'deleteContentBackward');
const pegar = (texto: string, anterior = '') => alEscribirValorMiles(texto, anterior, 'insertFromPaste');

describe('alEscribirValorMiles', () => {
  it('formatea al ir escribiendo dígitos', () => {
    assert.equal(teclear('2'), '2');
    assert.equal(teclear('2367'), '2.367');
    assert.equal(teclear('236700'), '236.700');
    assert.equal(teclear('1234567'), '1.234.567');
  });
  it('teclear 236.70 conserva el punto escrito y se rechaza al validar', () => {
    assert.equal(teclear('236.'), '236.');
    const valor = teclear('236.70');
    assert.equal(valor, '236.70');
    assert.deepEqual(validarValorMiles(valor), { ok: false, mensaje: MSG_VALOR_AGRUPACION });
    assert.equal(pistaValorMiles(valor), null);
  });
  it('teclear con los puntos en su sitio queda válido', () => {
    assert.equal(teclear('236.700'), '236.700');
    assert.deepEqual(validarValorMiles(teclear('236.700')), { ok: true, valor: 236700 });
    assert.equal(teclear('1.234.567'), '1.234.567');
    assert.deepEqual(validarValorMiles(teclear('1.234.567')), { ok: true, valor: 1234567 });
  });
  it('un punto escrito sobre los que puso el campo no se reinterpreta', () => {
    assert.equal(teclear('.00', teclear('2367')), '2.367.00');
  });
  it('añadir y borrar dígitos sobre 236.700 reagrupa', () => {
    assert.equal(teclear('0', '236.700'), '2.367.000');
    assert.equal(borrar('236.700'), '23.670');
    assert.equal(borrar(borrar('236.700')), '2.367');
  });
  it('quien borra su punto mal puesto recupera el formato', () => {
    let valor = teclear('236.70');
    while (valor !== '236') valor = borrar(valor);
    assert.equal(teclear('700', valor), '236.700');
  });
  it('completar un valor mal agrupado lo deja válido', () => {
    assert.equal(teclear('0', '236.70'), '236.700');
  });
  it('un pegado con agrupación inválida no se reformatea', () => {
    assert.equal(pegar('236.70'), '236.70');
    assert.equal(pegar('236.70', '236.700'), '236.70');
  });
  it('un pegado válido o solo dígitos sí se formatea', () => {
    assert.equal(pegar('236700'), '236.700');
    assert.equal(pegar('236.700'), '236.700');
    assert.equal(pegar('236700', '236.70'), '236.700');
  });
  it('coma u otros caracteres se dejan para validar al guardar', () => {
    assert.equal(teclear('236,700'), '236,700');
    assert.equal(teclear('abc'), 'abc');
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
  it('antepone el aviso en SOAT, impuesto y derecho y conserva el texto', () => {
    for (const concepto of ['soat', 'impuesto', 'derecho']) {
      assert.equal(
        avisoConValorGuardado(concepto, '236.700', 'Comprobante aplicado.'),
        'Se guardó 236.700. El número es 236700. Comprobante aplicado.',
      );
    }
  });
  it('no toca el aviso de otros conceptos ni con un valor inválido', () => {
    for (const concepto of ['tramite_digital', 'logistica', 'servicios_adicionales']) {
      assert.equal(avisoConValorGuardado(concepto, '236.700', 'Aplicado.'), 'Aplicado.');
    }
    assert.equal(avisoConValorGuardado('impuesto', '236.70', 'Aplicado.'), 'Aplicado.');
    assert.equal(avisoConValorGuardado('impuesto', undefined, 'Aplicado.'), 'Aplicado.');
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
