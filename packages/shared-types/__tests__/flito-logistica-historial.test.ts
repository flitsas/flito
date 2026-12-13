// Épica #15021, bloque 5 (delta §5.1, [P-B5-2]) — una sola regla de placa en logística: `RE_PLACA_EXTRA` (B2a) es alias
// de `RE_PLACA_LOGISTICA` (historial por placa), y la normalización del servidor es la de la consola.
import { describe, it, expect } from 'vitest';
import { RE_PLACA_EXTRA, RE_PLACA_LOGISTICA, normalizarPlacaLogistica } from '../src/index.js';

describe('[P-B5-2] una sola regla de placa', () => {
  it('`RE_PLACA_EXTRA` es la MISMA regex que `RE_PLACA_LOGISTICA` (alias, no copia)', () => {
    expect(RE_PLACA_EXTRA).toBe(RE_PLACA_LOGISTICA);
    expect(RE_PLACA_LOGISTICA.source).toBe('^[A-Z0-9]{5,7}$');
  });

  it('acepta carro, moto y especiales de 5 a 7; rechaza 4, 8 y signos', () => {
    for (const ok of ['ZZA123', 'ZZA12D', 'ZZA12', 'R12345', 'CD1234']) expect([ok, RE_PLACA_LOGISTICA.test(ok)]).toEqual([ok, true]);
    for (const no of ['', 'ZZA1', 'ZZA12345', 'ZZ#123', 'zza123']) expect([no, RE_PLACA_LOGISTICA.test(no)]).toEqual([no, false]);
  });

  it('normaliza como el buscador de la consola: mayúsculas, sin espacios ni guion', () => {
    expect(normalizarPlacaLogistica(' zza-12 3 ')).toBe('ZZA123');
    expect(normalizarPlacaLogistica('zza\t12d')).toBe('ZZA12D');
  });
});
