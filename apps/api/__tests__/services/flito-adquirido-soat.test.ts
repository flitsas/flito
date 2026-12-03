// FLITO «adquirido» del SOAT — la regla de los 30 días y la escritura con COALESCE (ADR-0055, Bloque 2).
//
// Lo que se mide: la regla sobre respuestas del RUNT con la forma de `soat[0]` (la que lee
// `soatActivoRunt`), con `hoy` fijo para que la frontera no dependa del reloj. Y el payload que escribe el
// detector: el COALESCE se afirma sobre el SQL renderizado, porque el mock de drizzle no ve la expresión.

import { describe, it, expect } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { renderizar } from '../helpers/sql-ligado.js';
import {
  payloadAdquiridoSoat, soatAdquiridoPorRunt,
} from '../../src/modules/flito-adquirido-detector/flito-adquirido-soat.js';

const HOY = '2026-12-02';

/** Respuesta del RUNT con el SOAT más reciente en `soat[0]`. */
const conSoat = (soat: Record<string, unknown>) => ({ vehiculo: { placa: 'ABC123' }, soat: [soat] });

describe('soatAdquiridoPorRunt — RN-A1: VIGENTE con más de 30 días por correr', () => {
  it('VIGENTE con vencimiento lejano cuenta como adquirido', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2027-06-30' }), HOY)).toBe(true);
  });

  it('frontera: vence exactamente a 30 días (2027-01-01) NO cuenta — ya es el que se renueva', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2027-01-01' }), HOY)).toBe(false);
  });

  it('frontera: vence a 31 días (2027-01-02) SÍ cuenta', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2027-01-02' }), HOY)).toBe(true);
  });

  it('una vigencia que vence dentro de 30 días no cuenta', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2026-12-20' }), HOY)).toBe(false);
  });

  it('una vigencia ya vencida no cuenta', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2026-01-10' }), HOY)).toBe(false);
  });

  it('el campo `estado` manda: EMITIDA con vencimiento lejano NO cuenta (no es vigencia)', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'EMITIDA', estadoSoat: 'EMITIDA', fechaVencimSoat: '2027-06-30' }), HOY)).toBe(false);
  });

  it('sin fecha de vencimiento legible no cuenta', () => {
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE', fechaVencimSoat: 'no-es-fecha' }), HOY)).toBe(false);
    expect(soatAdquiridoPorRunt(conSoat({ estado: 'VIGENTE' }), HOY)).toBe(false);
  });

  it('sin nodo soat en la respuesta no cuenta', () => {
    expect(soatAdquiridoPorRunt({ vehiculo: { placa: 'ABC123' } }, HOY)).toBe(false);
    expect(soatAdquiridoPorRunt(null, HOY)).toBe(false);
  });

  it('el día de hoy sale de la fecha de Bogotá que recibe la regla, no del reloj del proceso', () => {
    // Con `hoy` = 2026-12-02 el límite es 2027-01-01. Un `hoy` distinto mueve la frontera.
    const soat = conSoat({ estado: 'VIGENTE', fechaVencimSoat: '2027-01-02' });
    expect(soatAdquiridoPorRunt(soat, '2026-12-02')).toBe(true);
    expect(soatAdquiridoPorRunt(soat, '2026-12-03')).toBe(false);
  });
});

describe('payloadAdquiridoSoat — I3: la primera marca gana (COALESCE)', () => {
  const ahora = new Date('2026-12-02T05:10:00.000Z');

  it('sin marca no escribe nada: el payload es vacío (I2)', () => {
    expect(payloadAdquiridoSoat(false, ahora)).toEqual({});
  });

  it('con marca escribe fuente e instante, y cada uno con COALESCE sobre su columna', () => {
    const p = payloadAdquiridoSoat(true, ahora);
    expect(Object.keys(p).sort()).toEqual(['adquiridoEn', 'adquiridoFuente']);

    const fuente = renderizar(p.adquiridoFuente as SQL);
    expect(fuente.sql).toMatch(/coalesce\("flito_soat"\."adquirido_fuente"/i);
    expect(fuente.params).toContain('runt_vigencia');

    const en = renderizar(p.adquiridoEn as SQL);
    expect(en.sql).toMatch(/coalesce\("flito_soat"\."adquirido_en"/i);
    expect(en.params).toContain(ahora.toISOString());
  });

  it('el instante viaja serializado por la columna, nunca como Date crudo (postgres-js lo rechaza en el cliente)', () => {
    // Regresión DEV 2026-12-03: `${ahora}` crudo dentro del COALESCE llegaba como Date a postgres-js y la
    // corrida lanzaba `TypeError [ERR_INVALID_ARG_TYPE]` en cuanto un vehículo cumplía RN-A1.
    const p = payloadAdquiridoSoat(true, ahora);
    for (const clave of ['adquiridoEn', 'adquiridoFuente'] as const) {
      const { params } = renderizar(p[clave] as SQL);
      expect(params.some((v) => v instanceof Date), `${clave} liga un Date crudo`).toBe(false);
    }
  });

  it('no toca estado, valor_pagado ni pagado_en (I1)', () => {
    const p = payloadAdquiridoSoat(true, ahora);
    expect(p).not.toHaveProperty('estado');
    expect(p).not.toHaveProperty('valorPagado');
    expect(p).not.toHaveProperty('pagadoEn');
    expect(p).not.toHaveProperty('updatedAt');
  });
});
