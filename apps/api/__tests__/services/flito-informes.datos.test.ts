// Épica #14911 (ADR-0061, PR b) — `armarDatosInforme`: lista blanca bloque → sección. Nunca lee `porGestor` ni
// `porCompania`; secciones sin fuente (Q-2) y bloques en error → `sin_dato` con motivo; solo las secciones del modelo;
// «sin operación» (D-b2).
import { describe, expect, it } from 'vitest';
import {
  MOTIVO_BLOQUE_EN_ERROR, MOTIVO_SIN_FUENTE_CAUSALES, MOTIVO_SIN_FUENTE_IDENTIDAD, armarDatosInforme, sinOperacion,
} from '../../src/modules/flito-informes/flito-informes.datos.js';
import {
  DOCUMENTO_CLIENTE_FIXTURE, GESTORES_FIXTURE, HIJA_FIXTURE, MODELO_COMPLETO, PERIODO_FIXTURE, PORTADA_FIXTURE, bloquesFixture,
} from '../helpers/flito-informes-fixtures.js';

const armar = (bloques = bloquesFixture(), modelo = MODELO_COMPLETO) => armarDatosInforme({
  bloques, modelo, portada: { ...PORTADA_FIXTURE, companias: [PORTADA_FIXTURE.cliente] }, periodo: PERIODO_FIXTURE,
  armadoEn: '2026-12-01T12:00:00.000Z',
});

describe('lista blanca (RN-INF-3)', () => {
  it('ningún nombre de gestor ni el documento del cliente llega a los datos', () => {
    const json = JSON.stringify(armar());
    for (const g of GESTORES_FIXTURE) expect(json).not.toContain(g);
    expect(json).not.toContain(DOCUMENTO_CLIENTE_FIXTURE);
  });
  it('tampoco lee `porCompania`: la tabla por compañía no entra a ninguna sección', () => {
    expect(JSON.stringify(armar())).not.toContain(HIJA_FIXTURE);
  });
  it('«ANS del equipo» sale de indicadores y porOrganismo, con mediana y p90 (D-b9)', () => {
    const ans = armar().secciones.ans_equipo;
    expect(ans).toEqual({
      estado: 'ok',
      datos: expect.objectContaining({ tasaAprobacionPct: 75, tiempoAprobacionMedianaDias: 6, tiempoAprobacionP90Dias: 14 }),
    });
    if (ans?.estado === 'ok') expect(ans.datos.porOrganismo.map((o) => o.etiqueta)).toEqual(['STT Bogotá']);
  });
});

describe('secciones', () => {
  it('solo las de la instantánea del modelo (y `hallazgos` nunca vive en los datos)', () => {
    const d = armar(bloquesFixture(), { ...MODELO_COMPLETO, secciones: ['portada', 'tipos_tramite', 'hallazgos'], indicadores: [] });
    expect(Object.keys(d.secciones).sort()).toEqual(['portada', 'tipos_tramite']);
  });
  it('causales de rechazo e identidad FLIT 2.0 salen siempre `sin_dato` con su motivo (Q-2)', () => {
    const s = armar().secciones;
    expect(s.causales_rechazo).toEqual({ estado: 'sin_dato', motivo: MOTIVO_SIN_FUENTE_CAUSALES });
    expect(s.identidad_flit).toEqual({ estado: 'sin_dato', motivo: MOTIVO_SIN_FUENTE_IDENTIDAD });
  });
  it('un bloque del motor en error deja su sección `sin_dato`, no una cifra inventada', () => {
    const b = bloquesFixture();
    b.porTipo = { estado: 'error', motivo: 'tiempo_agotado' };
    b.indicadores = { estado: 'error', motivo: 'no_disponible' };
    const s = armar(b).secciones;
    expect(s.tipos_tramite).toEqual({ estado: 'sin_dato', motivo: MOTIVO_BLOQUE_EN_ERROR });
    expect(s.por_ot).toEqual({ estado: 'sin_dato', motivo: MOTIVO_BLOQUE_EN_ERROR });
    expect(s.kpis?.estado === 'ok' && s.kpis.datos.indicadores.find((k) => k.clave === 'creados')?.valor).toBeNull();
  });
  it('KPIs en el orden del catálogo, con valor, anterior y variación del motor', () => {
    const d = armar(bloquesFixture(), { ...MODELO_COMPLETO, indicadores: ['radicados', 'creados', 'tiempo_aprobacion'] });
    const k = d.secciones.kpis;
    expect(k?.estado).toBe('ok');
    if (k?.estado !== 'ok') return;
    expect(k.datos.indicadores.map((x) => x.clave)).toEqual(['creados', 'tiempo_aprobacion', 'radicados']);
    expect(k.datos.indicadores[0]).toMatchObject({ valor: 120, anterior: 100, variacionPct: 20, unidad: 'n' });
    expect(k.datos.indicadores[1]).toMatchObject({ valor: 6, anterior: 8, variacionPct: -25, unidad: 'dias' });
    expect(k.datos.indicadores[2]).toMatchObject({ valor: 110, anterior: null });
  });
  it('«Por OT» = trámites creados del periodo y su estado actual (Q-3)', () => {
    expect(armar().secciones.por_ot).toEqual({
      estado: 'ok',
      datos: { creados: 120, aprobados: 90, enCurso: 30, porEstado: [{ etiqueta: 'Aprobado', n: 90 }, { etiqueta: 'Radicado', n: 30 }] },
    });
  });
});

describe('sinOperacion (D-b2)', () => {
  const vacio = () => {
    const b = bloquesFixture();
    if (b.indicadores.estado === 'ok') {
      b.indicadores.datos.creados.valor = 0;
      b.indicadores.datos.aprobados.valor = 0;
      b.indicadores.datos.enCurso.total.valor = 0;
    }
    return b;
  };
  it('0 creados, 0 aprobados y 0 en curso → sin operación', () => expect(sinOperacion(vacio())).toBe(true));
  it('con un solo trámite en curso hoy ya hay operación', () => {
    const b = vacio();
    if (b.indicadores.estado === 'ok') b.indicadores.datos.enCurso.total.valor = 1;
    expect(sinOperacion(b)).toBe(false);
  });
  it('con trámites creados hay operación', () => expect(sinOperacion(bloquesFixture())).toBe(false));
  it('con el bloque de indicadores en error no se puede afirmar: se genera', () => {
    expect(sinOperacion({ indicadores: { estado: 'error', motivo: 'no_disponible' } })).toBe(false);
  });
});
