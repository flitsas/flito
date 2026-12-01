// Épica #14783 (ADR-0052, sub-decisión «cómo se expresa vigente») — GUARDA del barrido de `descartado`.
//
// Vigente = `descartado = false AND retirado_en IS NULL`, y se escribe en UN solo sitio: `soporteVigente()` /
// `soporteVigenteEn(alias)` de `shared/soportes/soporte-vigente.ts`. Un `descartado = false` suelto sobre
// `flito_soportes` deja pasar los RETIRADOS (Reemplazar/Eliminar/reversa) como si siguieran vigentes: el síntoma es un
// documento retirado que sigue saliendo en un listado, ocupando un hash en el dedup o sosteniendo un estado.
//
// Este test recorre `src/` y falla con cualquier filtro suelto fuera de las excepciones declaradas:
//   · SIN CAMBIO (clasificado en el barrido): consultas que no son de vigencia o sobre tipos que nunca se retiran.
//   · PENDIENTES TRAS REBASE 14815: archivos que la otra sesión (Bug #14815) también toca; se barren tras el rebase y
//     su número exacto de apariciones queda congelado aquí para que no crezca entretanto.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

/** Filtros de vigencia escritos a mano sobre `flito_soportes` (Drizzle y SQL crudo con alias). */
const PATRON = /eq\(flitoSoportes\.descartado,\s*false\)|\$\{flitoSoportes\.descartado\}\s*=\s*false|\b(?:s|sp|fs)\.descartado\s*=\s*false\b|NOT\s+(?:s|sp|fs)\.descartado\b/;

/** El helper mismo y los sitios clasificados «sin cambio» en el barrido B1 (con su motivo). */
const SIN_CAMBIO: Readonly<Record<string, { n: number; porque: string }>> = {
  'shared/soportes/soporte-vigente.ts': { n: 1, porque: 'el helper: es la única definición' },
  'modules/flito-soat/flito-soat-documentos.service.ts': {
    n: 3,
    porque: 'documentos adicionales del alta de SOAT y factura de venta: tipos fuera de TIPOS_SOPORTE_CAMBIABLES (nunca '
      + 'se retiran); el borrado y el índice parcial de hash espejan `descartado = false` literal',
  },
};

// TODO tras rebase 14815: barrer estos archivos (los toca el Bug #14815) y quitar cada entrada al dejarla en 0.
const PENDIENTES_TRAS_REBASE_14815: Readonly<Record<string, number>> = {
  'modules/flito-impuestos/flito-impuestos.service.ts': 2,
  'modules/flito-impuestos/flito-recibos.service.ts': 2,
  'modules/flito-impuestos/flito-recibos.reemplazo.ts': 1,
  'modules/flito-soat/flito-soat.service.ts': 3,
  'modules/flito-derechos/flito-derechos.service.ts': 1,
  'modules/flito-bolsas/flito-bolsas.service.ts': 1,
};

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : p.endsWith('.ts') ? [p] : [];
  });
}

/** Apariciones por archivo, sin contar comentarios. */
function conteo(): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of archivos(SRC)) {
    const rel = path.relative(SRC, f).split(path.sep).join('/');
    if (rel.startsWith('db/')) continue;
    const n = readFileSync(f, 'utf8').split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !/^\s*--/.test(l))
      .filter((l) => PATRON.test(l)).length;
    if (n > 0) m.set(rel, n);
  }
  return m;
}

describe('Épica #14783 — guarda: vigencia de soportes solo con soporteVigente()', () => {
  const real = conteo();

  it('ningún filtro `descartado = false` suelto fuera de las excepciones declaradas', () => {
    const sueltos = [...real.entries()]
      .filter(([f]) => !(f in SIN_CAMBIO) && !(f in PENDIENTES_TRAS_REBASE_14815))
      .map(([f, n]) => `${f} (${n})`);
    expect(sueltos, 'usa soporteVigente() / soporteVigenteEn(alias) de shared/soportes/soporte-vigente.ts').toEqual([]);
  });

  it('las excepciones no crecen (y una que baja a 0 se retira de la lista)', () => {
    for (const [f, { n }] of Object.entries(SIN_CAMBIO)) expect(real.get(f) ?? 0, f).toBe(n);
    for (const [f, n] of Object.entries(PENDIENTES_TRAS_REBASE_14815)) expect(real.get(f) ?? 0, f).toBe(n);
  });

  it('el patrón detecta las formas que se barren (control del propio test)', () => {
    for (const l of ['eq(flitoSoportes.descartado, false),', 'AND ${flitoSoportes.descartado} = false', 'AND s.descartado = false', 'AND NOT s.descartado))']) {
      expect(PATRON.test(l), l).toBe(true);
    }
    expect(PATRON.test("soporteVigente(),")).toBe(false);
  });
});
