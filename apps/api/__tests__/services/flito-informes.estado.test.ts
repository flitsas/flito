// Épica #14911 (ADR-0061, PR b) — estado con el que nace un informe: la tabla de §3.3 del diseño, fila a fila.
import { describe, expect, it } from 'vitest';
import { estadoAlGenerar } from '../../src/modules/flito-informes/flito-informes.estado.js';

describe('estadoAlGenerar (§3.3)', () => {
  it.each([
    ['manual', false, 'generado'],
    ['manual', true, 'por_revisar'],
    ['programado', false, 'por_revisar'],
    ['programado', true, 'por_revisar'],
  ] as const)('%s + requiereRevision=%s → %s', (origen, requiereRevision, esperado) => {
    expect(estadoAlGenerar({ origen, requiereRevision })).toBe(esperado);
  });

  it('manual + modelo con revisión → por_revisar (no se salta la revisión)', () => {
    expect(estadoAlGenerar({ origen: 'manual', requiereRevision: true })).toBe('por_revisar');
  });
});
