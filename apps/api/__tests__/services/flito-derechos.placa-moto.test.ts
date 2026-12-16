/** Bug #15068 (Ítem 5) — corrección determinista de la placa de moto y regla de «consolidado se omite». */
import { describe, it, expect } from 'vitest';
import { CampoDerechoTramite } from '@operaciones/shared-types';
import { claseEsMoto, corregirPlacaPorClase, placaMotoEquivalente } from '../../src/modules/flito-derechos/flito-derechos.placa-moto.js';
import { esPaginaSinContenido } from '../../src/modules/flito-derechos/flito-derechos.service.js';
import { PROMPT_DERECHO_TRAMITE } from '../../src/modules/flito-ocr/flito-ocr.prompts.js';

describe('placa de moto — corrección determinista', () => {
  it('IXC151 con clase motocicleta → IXC15I (1→I)', () => {
    expect(corregirPlacaPorClase('IXC151', 'MOTOCICLETA')).toMatchObject({ placa: 'IXC15I', original: 'IXC151', corregida: true, dudosa: false });
  });
  it('O/0, B/8, S/5, Z/2, G/6 en la última posición, con clase moto', () => {
    for (const [d, l] of [['0', 'O'], ['8', 'B'], ['5', 'S'], ['2', 'Z'], ['6', 'G']]) {
      expect(corregirPlacaPorClase(`ABC12${d}`, 'Motocicleta').placa).toBe(`ABC12${l}`);
    }
  });
  it('placa de moto ya válida (IXC15I, QZK15I) no se toca', () => {
    expect(corregirPlacaPorClase('QZK15I', 'MOTOCICLETA')).toMatchObject({ placa: 'QZK15I', corregida: false, dudosa: false });
    expect(corregirPlacaPorClase('ixc-15i', null).placa).toBe('IXC15I');
  });
  it('auto: sin evidencia de moto NO se adivina; queda como salió y dudosa', () => {
    expect(corregirPlacaPorClase('IXC151', null)).toMatchObject({ placa: 'IXC151', corregida: false, dudosa: true });
    expect(corregirPlacaPorClase('QTP701', 'AUTOMOVIL')).toMatchObject({ placa: 'QTP701', corregida: false, dudosa: true });
  });
  it('un dígito que no se parece a letra (3, 4, 7, 9) no propone nada', () => {
    expect(placaMotoEquivalente('QTP703')).toBeNull();
    expect(corregirPlacaPorClase('QTP709', 'MOTOCICLETA')).toMatchObject({ corregida: false, dudosa: false });
  });
  it('solo LLLDD + dígito: los cinco primeros deben tener la forma de placa', () => {
    expect(placaMotoEquivalente('1XC151')).toBeNull();
    expect(placaMotoEquivalente('IXC1515')).toBeNull();
  });
  it('clase: motocicleta sí; automóvil o motocarro no', () => {
    expect(claseEsMoto('MOTOCICLETA')).toBe(true);
    expect(claseEsMoto('moto')).toBe(true);
    expect(claseEsMoto('AUTOMOVIL')).toBe(false);
    expect(claseEsMoto('MOTOCARRO')).toBe(false);
    expect(claseEsMoto(null)).toBe(false);
  });
});

describe('derechos — prompt y consolidado', () => {
  it('el prompt exige letra final en motos, extrae la clase y reconoce «factura de venta»', () => {
    expect(PROMPT_DERECHO_TRAMITE).toMatch(/ÚLTIMA posición es una LETRA/);
    expect(PROMPT_DERECHO_TRAMITE).toContain('"clase"');
    expect(PROMPT_DERECHO_TRAMITE).toMatch(/FACTURA DE VENTA/);
  });
  it('un consolidado (placa y valor null) sigue siendo «sin contenido»: se omite, no va a revisión', () => {
    expect(esPaginaSinContenido({
      [CampoDerechoTramite.PLACA]: { valor: null, confianza: 0, confiable: false },
      [CampoDerechoTramite.VALOR_TOTAL]: { valor: null, confianza: 0, confiable: false },
    })).toBe(true);
  });
});
