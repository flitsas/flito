// Épica #14596 (Bloque 3) · Bug #15126: predicado único de soportes de SOAT e impuestos. Lógica pura, sin BD.
// Regla: arranque y solicitud SOLO en Asignado; la carga manual de contingencia admite Asignado, Entregado y Aprobado.

import { describe, it, expect } from 'vitest';
import {
  ESTADOS_FLIT_ADMITEN_CARGA, ESTADOS_FLIT_CON_SOPORTES, admiteCargaSoportes, habilitaSoportes,
} from '../../src/modules/flito-tramites/flito-tramites.soportes.js';

describe('habilitaSoportes — solo Asignado (Bug #15126)', () => {
  it('el conjunto es exactamente asignado', () => {
    expect([...ESTADOS_FLIT_CON_SOPORTES]).toEqual(['asignado']);
  });

  it('"asignado" habilita soportes', () => {
    expect(habilitaSoportes('asignado')).toBe(true);
  });

  it.each(['entregado', 'Entregado', 'aprobado', '  APROBADO '])('"%s" YA NO habilita soportes (Bug #15126)', (estado) => {
    expect(habilitaSoportes(estado)).toBe(false);
  });

  it('tolera mayúsculas, espacios y blancos Unicode que manda FLIT', () => {
    expect(habilitaSoportes('Asignado')).toBe(true);
    expect(habilitaSoportes('  ASIGNADO ')).toBe(true);
    expect(habilitaSoportes('\tAsignado\n')).toBe(true);
    expect(habilitaSoportes(' asignado')).toBe(true);
  });

  it.each(['anulado', 'Anulado', ' Rechazado ', 'rechazado'])('"%s" NO habilita soportes (excluido explícitamente)', (estado) => {
    expect(habilitaSoportes(estado)).toBe(false);
  });

  it.each(['borrador', 'nuevo', 'abortado', 'revocado', 'Pendiente', 'asignado-x', ''])('"%s" no habilita soportes', (estado) => {
    expect(habilitaSoportes(estado)).toBe(false);
  });

  it('null y undefined no habilitan', () => {
    expect(habilitaSoportes(null)).toBe(false);
    expect(habilitaSoportes(undefined)).toBe(false);
  });
});

describe('admiteCargaSoportes — carga manual de contingencia (Bug #15126)', () => {
  it('el conjunto es exactamente asignado, entregado y aprobado', () => {
    expect([...ESTADOS_FLIT_ADMITEN_CARGA]).toEqual(['asignado', 'entregado', 'aprobado']);
  });

  it.each(['asignado', 'entregado', 'aprobado'])('"%s" admite la carga', (estado) => {
    expect(admiteCargaSoportes(estado)).toBe(true);
  });

  it('tolera mayúsculas, espacios y blancos Unicode que manda FLIT', () => {
    expect(admiteCargaSoportes('Asignado')).toBe(true);
    expect(admiteCargaSoportes('  ENTREGADO ')).toBe(true);
    expect(admiteCargaSoportes('\tAprobado\n')).toBe(true);
  });

  it.each(['anulado', 'Anulado', ' Rechazado ', 'rechazado', 'borrador', 'nuevo', 'abortado', 'revocado', 'asignado-x', ''])(
    '"%s" no admite la carga', (estado) => {
      expect(admiteCargaSoportes(estado)).toBe(false);
    },
  );

  it('null y undefined no admiten', () => {
    expect(admiteCargaSoportes(null)).toBe(false);
    expect(admiteCargaSoportes(undefined)).toBe(false);
  });

  it('todo estado que habilita la solicitud también admite la carga (el conjunto de solicitud está contenido)', () => {
    for (const e of ESTADOS_FLIT_CON_SOPORTES) expect(admiteCargaSoportes(e)).toBe(true);
  });
});
