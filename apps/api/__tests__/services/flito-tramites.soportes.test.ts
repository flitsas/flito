// Épica #14596 (Bloque 3): predicado único de soportes de SOAT e impuestos. Lógica pura, sin BD.
// Regla: desde Asignado en adelante (asignado, entregado, aprobado). Anulado y rechazado no.

import { describe, it, expect } from 'vitest';
import { ESTADOS_FLIT_CON_SOPORTES, habilitaSoportes } from '../../src/modules/flito-tramites/flito-tramites.soportes.js';

describe('habilitaSoportes — desde Asignado en adelante', () => {
  it('el conjunto es exactamente asignado, entregado y aprobado', () => {
    expect([...ESTADOS_FLIT_CON_SOPORTES]).toEqual(['asignado', 'entregado', 'aprobado']);
  });

  it.each(['asignado', 'entregado', 'aprobado'])('"%s" habilita soportes', (estado) => {
    expect(habilitaSoportes(estado)).toBe(true);
  });

  it('tolera mayúsculas, espacios y blancos Unicode que manda FLIT', () => {
    expect(habilitaSoportes('Asignado')).toBe(true);
    expect(habilitaSoportes('  ENTREGADO ')).toBe(true);
    expect(habilitaSoportes('\tAprobado\n')).toBe(true);
    expect(habilitaSoportes(' aprobado')).toBe(true);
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
