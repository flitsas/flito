// Bug #15068 — la ventana de «Recuperar movimientos» es el mes calendario de Colombia (UTC−5).
import { describe, it, expect } from 'vitest';
import { ventanaMesActual } from '../../src/modules/flito-bolsas/flito-bolsas.recuperar-movimientos.js';

describe('ventanaMesActual', () => {
  it('usa el día de Colombia: 1-ene 02:00 UTC todavía es diciembre', () => {
    const v = ventanaMesActual(new Date('2027-01-01T02:00:00Z'));
    expect(v.periodo).toBe('2026-12');
    expect(v.inicio.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(v.fin.toISOString()).toBe('2027-01-01T05:00:00.000Z');
  });
  it('un mes cualquiera', () => {
    const v = ventanaMesActual(new Date('2026-05-15T12:00:00Z'));
    expect(v.periodo).toBe('2026-05');
    expect(v.fin.toISOString()).toBe('2026-06-01T05:00:00.000Z');
  });
});
