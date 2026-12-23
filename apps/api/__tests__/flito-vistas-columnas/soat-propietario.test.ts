// Épica #14821 — catálogo de vistas de SOAT: «Propietario» es PII y opt-in (no visible por defecto).
// Sin base de datos: solo el catálogo y `visiblePorDefecto`.
import { describe, expect, it } from 'vitest';
import { funcionesDeColumnas, TABLAS_VISTAS } from '../../src/modules/flito-vistas-columnas/flito-vistas-columnas.catalogo.js';

const soat = TABLAS_VISTAS['flito-soat'];
const impuestos = TABLAS_VISTAS['flito-impuestos'];

describe('catálogo flito-soat: columna Propietario', () => {
  it('lista vehículo, concesión y propietario, en ese orden', () => {
    expect(soat.columnas.map((c) => c.clave)).toEqual(['vehiculo', 'prenda', 'concesion', 'propietario']);
  });

  it('propietario es PII, con la etiqueta «Propietario» y sin función adicional (la tabla basta)', () => {
    const p = soat.columnas.find((c) => c.clave === 'propietario');
    expect(p).toEqual({ clave: 'propietario', etiqueta: 'Propietario', pii: true, fija: false, visiblePorDefecto: false });
    expect(funcionesDeColumnas(soat)).toEqual([]);
  });

  it('la vista del sistema NO incluye propietario (opt-in)', () => {
    expect(soat.columnasSistema).toEqual(['vehiculo', 'prenda', 'concesion']);
  });
});

describe('visiblePorDefecto en el resto de catálogos', () => {
  it('Impuestos sigue entero por defecto: ninguna columna marca visiblePorDefecto', () => {
    expect(impuestos.columnas.every((c) => c.visiblePorDefecto === undefined)).toBe(true);
    expect(impuestos.columnasSistema).toEqual(impuestos.columnas.map((c) => c.clave));
  });

  it('Trámites no cambia: todas sus columnas siguen en la vista del sistema', () => {
    const tramites = TABLAS_VISTAS['flito-tramites'];
    expect(tramites.columnasSistema).toEqual(tramites.columnas.map((c) => c.clave));
  });
});
