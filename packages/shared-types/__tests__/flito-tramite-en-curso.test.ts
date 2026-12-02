// Épica #14783 (ADR-0052, Decisión 2) — `tramiteEnCurso` / `motivoNoEnCurso`: espejo puro de `TRAMITE_EN_CURSO()` del API
// (EN_CURSO de Torre + ADR-0049: un muerto nunca está en curso, aunque `flit_estado` venga vacío).
import { describe, it, expect } from 'vitest';
import {
  CODIGO_TRAMITE_NO_VIVO, ESTADOS_FLIT_CERRADOS, motivoNoEnCurso, tramiteEnCurso,
} from '../src/flito-tramite-vigencia';
import { CodigoErrorCambioSoporte, TIPOS_SOPORTE_CAMBIABLES } from '../src/flito-soportes-cambio';

describe('tramiteEnCurso / motivoNoEnCurso', () => {
  it('sin fecha de aprobación, sin flit_estado cerrado y vivo → en curso', () => {
    for (const flitEstado of [null, '', 'En trámite', 'radicado']) {
      const t = { fechaAprobacion: null, flitEstado, estado: 'en_proceso' };
      expect(tramiteEnCurso(t), String(flitEstado)).toBe(true);
      expect(motivoNoEnCurso(t)).toBeNull();
    }
  });

  it('con fecha de aprobación → aprobado, aunque flit_estado diga otra cosa', () => {
    const t = { fechaAprobacion: '2026-11-30', flitEstado: 'revocado', estado: null };
    expect(tramiteEnCurso(t)).toBe(false);
    expect(motivoNoEnCurso(t)).toBe('aprobado');
  });

  it('cada flit_estado cerrado (sin importar mayúsculas) es su motivo', () => {
    for (const cerrado of ESTADOS_FLIT_CERRADOS) {
      const t = { fechaAprobacion: null, flitEstado: cerrado.toUpperCase(), estado: null };
      expect(motivoNoEnCurso(t)).toBe(cerrado);
      expect(tramiteEnCurso(t)).toBe(false);
    }
  });

  it('muerto (estado anulado) sin flit_estado cerrado → anulado (ADR-0049)', () => {
    expect(motivoNoEnCurso({ fechaAprobacion: null, flitEstado: null, estado: 'anulado' })).toBe('anulado');
    expect(motivoNoEnCurso({ fechaAprobacion: null, flitEstado: 'En trámite', estado: 'anulado' })).toBe('anulado');
  });

  it('rechazado sí cierra el «en curso» (aunque no sea muerte, D1 de ADR-0049)', () => {
    expect(tramiteEnCurso({ fechaAprobacion: null, flitEstado: 'Rechazado' })).toBe(false);
  });
});

describe('contrato de cambio de soportes', () => {
  it('el 409 de trámite no vivo usa el mismo código en vigencia y en el catálogo de errores', () => {
    expect(CODIGO_TRAMITE_NO_VIVO).toBe('TRAMITE_NO_VIVO');
    expect(CodigoErrorCambioSoporte.TRAMITE_NO_VIVO).toBe(CODIGO_TRAMITE_NO_VIVO);
  });

  it('los tipos cambiables son exactamente los cinco del diseño', () => {
    expect([...TIPOS_SOPORTE_CAMBIABLES].sort()).toEqual([
      'derecho_tramite', 'factura_soat', 'recibo_caja_impuesto', 'recibo_impuesto', 'recibo_impuesto_sin_marca_agua',
    ]);
  });
});
