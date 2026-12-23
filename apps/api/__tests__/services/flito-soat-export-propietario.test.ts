// Épica #14821 (R3) — columnas del Excel de SOAT según `propietario`. Sin base de datos.
import { describe, expect, it } from 'vitest';
import { columnasColaExport, CLAVES_PROPIETARIO_EXPORT, COLUMNAS_COLA_EXPORT } from '../../src/shared/export/cola-flito-excel.js';

const claves = (cols: { key: string }[]) => cols.map((c) => c.key);

describe('columnasColaExport (SOAT) y el titular', () => {
  it('con propietario (por defecto) el archivo suma Prenda a las 27 columnas del gestor', () => {
    expect(columnasColaExport('soat', false)).toHaveLength(COLUMNAS_COLA_EXPORT.length + 1);
    expect(columnasColaExport('soat', false, true).map((c) => c.key)).toEqual([
      ...COLUMNAS_COLA_EXPORT.map((c) => c.key), 'prenda',
    ]);
  });

  it('sin propietario quita cabecera y celda de todo el titular y deja el vehículo', () => {
    const cols = columnasColaExport('soat', false, false);
    const keys = claves(cols);
    for (const k of CLAVES_PROPIETARIO_EXPORT) expect(keys).not.toContain(k);
    expect(keys).toEqual(expect.arrayContaining(['vin', 'placa', 'marca', 'linea', 'numeroMotor', 'numeroSerie']));
    expect(cols.length).toBe(COLUMNAS_COLA_EXPORT.length - CLAVES_PROPIETARIO_EXPORT.size + 1);
    expect(keys).toContain('prenda');
  });

  it('sin propietario y con pago conserva las columnas de pago', () => {
    const sinPago = columnasColaExport('soat', false, false);
    const conPago = columnasColaExport('soat', true, false);
    expect(conPago.length).toBeGreaterThan(sinPago.length);
    expect(claves(conPago)).not.toContain('numeroId');
  });

  it('Impuestos no cambia con el flag: el parámetro solo afecta a SOAT', () => {
    expect(columnasColaExport('impuestos', false, false)).toEqual(columnasColaExport('impuestos', false));
  });
});
