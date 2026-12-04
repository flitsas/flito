// Épica #14821 (ADR-0054 enmienda) — `flito-jerarquia.concesion-sql`: forma del SQL y validación del filtro «Concesión».
// Sin base: comprueba el SQL compilado (PgDialect), que la columna no toca NIT y que el filtro valida su entrada.
// El comportamiento contra Postgres real (hija, cabeza, Marca Blanca, sin_padre, hijo_sin_cliente, sin vínculo, sin
// duplicar filas) está en `__tests__/db/flito-jerarquia.concesion-sql.pg.test.ts`.
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { clients } from '../../src/db/schema.js';

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));

const {
  expresionesConcesion, condicionConcesion, parseFiltroConcesion, FiltroConcesionInvalidoError,
} = await import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js');

const dialecto = new PgDialect();
const compilar = (fragmento: ReturnType<typeof sql>) => dialecto.sqlToQuery(fragmento);

describe('expresionesConcesion', () => {
  it('la columna no selecciona NIT: ni `nit`, ni `parent_nit`, ni `document` en ninguna de las dos expresiones', () => {
    const { concesionId, concesionNombre } = expresionesConcesion();
    for (const expr of [concesionId, concesionNombre]) {
      const { sql: texto } = compilar(expr);
      expect(texto).not.toMatch(/nit/i);
      expect(texto).not.toMatch(/document/i);
    }
  });

  it('usa los alias fijos del espejo (jer_fc, jer_pcli, jer_pten) y los nombres de clients de cabeza e hijo', () => {
    const { sql: id } = compilar(expresionesConcesion().concesionId);
    const { sql: nombre } = compilar(expresionesConcesion().concesionNombre);
    expect(id).toContain('"jer_fc"."padre_cliente_id"');
    expect(nombre).toContain('"jer_cli_padre"."name"');
    expect(nombre).toContain('"jer_pten"."nombre"');
    // Una cabeza no es su propia concesión: la columna nunca sale del propio cliente (columna «—»).
    expect(id).not.toContain('"jer_fc"."cliente_id"');
    expect(nombre).not.toContain('"jer_cli_f"."name"');
  });

  it('solo `CONCESION` cuenta como cabeza: la comparación de tipo va normalizada y parametrizada', () => {
    const { sql: texto, params } = compilar(expresionesConcesion().concesionId);
    expect(texto).toContain('upper(trim("jer_pcli"."tipo")) = $');
    expect(params).toContain('CONCESION');
    expect(params).toContain('vinculado');
    // El nombre además admite al padre sin cliente (nombre desde el espejo del padre).
    const { params: paramsNombre } = compilar(expresionesConcesion().concesionNombre);
    expect(paramsNombre).toContain('padre_sin_cliente');
    expect(paramsNombre).toContain('CONCESION');
  });

  it('no concatena valores en el texto: los literales van como parámetros', () => {
    const { sql: texto } = compilar(expresionesConcesion().concesionNombre);
    expect(texto).not.toContain('CONCESION');
    expect(texto).not.toContain('vinculado');
  });
});

describe('condicionConcesion', () => {
  const compania = clients.id;

  it('sin filtro devuelve null (no restringe la lista)', () => {
    expect(condicionConcesion({}, compania)).toBeNull();
    expect(condicionConcesion({ concesiones: [] }, compania)).toBeNull();
    expect(condicionConcesion({ sinConcesion: false }, compania)).toBeNull();
  });

  it('con ids de cabeza genera IN parametrizado sobre la expresión de concesión', () => {
    const cond = condicionConcesion({ concesiones: [10, 20] }, compania);
    expect(cond).not.toBeNull();
    const { sql: texto, params } = compilar(cond!);
    expect(texto).toMatch(/in \(\$\d+, \$\d+\)/);
    expect(params).toEqual(expect.arrayContaining([10, 20]));
  });

  it('con «sin concesión» exige compañía presente y concesión nula', () => {
    const cond = condicionConcesion({ sinConcesion: true }, compania);
    const { sql: texto } = compilar(cond!);
    expect(texto).toContain('is not null');
    expect(texto).toContain('is null');
  });

  it('ids y «sin concesión» a la vez se combinan con OR', () => {
    const cond = condicionConcesion({ concesiones: [5], sinConcesion: true }, compania);
    const { sql: texto } = compilar(cond!);
    expect(texto).toMatch(/ or /);
  });
});

describe('parseFiltroConcesion', () => {
  it('acepta ausencia de filtro y un filtro válido', () => {
    expect(parseFiltroConcesion(undefined)).toEqual({});
    expect(parseFiltroConcesion({ concesiones: [3, 4], sinConcesion: true })).toEqual({ concesiones: [3, 4], sinConcesion: true });
  });

  it('rechaza ids no enteros positivos, más de 50 ids y tipos incorrectos con 400', () => {
    const rechazos: unknown[] = [
      { concesiones: [0] },
      { concesiones: [-1] },
      { concesiones: [1.5] },
      { concesiones: ['12'] },
      { concesiones: Array.from({ length: 51 }, (_, i) => i + 1) },
      { sinConcesion: 'si' },
    ];
    for (const entrada of rechazos) {
      expect(() => parseFiltroConcesion(entrada)).toThrow(FiltroConcesionInvalidoError);
    }
    expect(new FiltroConcesionInvalidoError().status).toBe(400);
  });
});
