// Épica #14821 (D4) — faceta «Concesión» con alcance compañía: no se ofrece ninguna cabeza de red.
//
// Cada módulo lleva un CONTROL con alcance amplio y la MISMA fixture: si el control no devuelve concesiones, la
// fixture está mal y el aserto de `[]` del alcance compañía pasaría en vacío. Por eso la fixture tiene la forma
// que la consulta de la faceta necesita (id, nombre, concesionId, concesionNombre), no solo `v`.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { renderizar } from '../helpers/sql-ligado.js';

const kdb = createKeyedDb();
const espia = crearEspia(kdb);

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const COMPANIA = 7;
// Una fila por consulta: el harness devuelve la misma fila a cada `select`/`selectDistinct` de la tabla.
const FILA = {
  v: 'valor', id: 3, nombre: 'Concesión Norte', codigo: 'ORG', alias: 'Org', concesionId: 3, concesionNombre: 'Concesión Norte',
};
const CONCESION = [{ id: 3, nombre: 'Concesión Norte' }];

beforeEach(() => {
  // El harness con clave no trae `selectDistinct`: las facetas lo usan. Se enruta al mismo `select`.
  Object.assign(kdb.db as unknown as Record<string, unknown>, { selectDistinct: kdb.db.select });
  kdb.when.select('flito_soat', [FILA]);
  kdb.when.select('flito_impuestos', [FILA]);
  kdb.when.select('flito_tramites', [FILA]);
});

afterEach(() => kdb.reset());

describe('faceta «Concesión» de SOAT', () => {
  it('control: con alcance todo la faceta trae la cabeza de red de la fixture', async () => {
    const { facetasCola } = await import('../../src/modules/flito-soat/flito-soat.service.js');
    const f = await facetasCola({ alcance: 'todo', companiaId: null, enlace: 'ninguno' } as never);
    // El harness devuelve la fila entera; la faceta conserva id y nombre de ella.
    expect(f.concesiones).toEqual([expect.objectContaining(CONCESION[0]!)]);
  });

  it('con alcance compañía no se ofrece ninguna concesión, aunque el universo tenga cabezas', async () => {
    const { facetasCola } = await import('../../src/modules/flito-soat/flito-soat.service.js');
    const f = await facetasCola({ alcance: 'compania', companiaId: COMPANIA, enlace: 'compania' } as never);
    expect(f.concesiones).toEqual([]);
  });
});

describe('faceta «Concesión» de Impuestos', () => {
  it('control: con alcance amplio la faceta trae la cabeza de red de la fixture', async () => {
    const { facetasColaImpuestos } = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
    const f = await facetasColaImpuestos({ alcance: { enlace: 'ninguno' } } as never);
    // El harness devuelve la fila entera; la faceta conserva id y nombre de ella.
    expect(f.concesiones).toEqual([expect.objectContaining(CONCESION[0]!)]);
  });

  it('con alcance compañía no se ofrece ninguna concesión', async () => {
    const { facetasColaImpuestos } = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
    const f = await facetasColaImpuestos({ alcance: { enlace: 'compania', companiaId: COMPANIA } } as never);
    expect(f.concesiones).toEqual([]);
  });
});

// Las facetas de compañía no reciben filtros: `facetasCola(ctx)` y `facetasColaImpuestos(ctx)` solo ven el alcance,
// así que el `where` de su lista de compañías no puede heredar «Concesión». Se afirma sobre el SQL real que ejecuta
// Drizzle (`espia.condicionesLeidas()`), no sobre las filas del mock, que no filtra.
const sinConcesionEnWhere = (): string[] => espia.condicionesLeidas()
  .map((c) => renderizar(c as SQL).sql);

describe('listas de compañías: no se acotan por «Concesión»', () => {
  beforeEach(() => espia.reiniciar());

  it('SOAT: la lista de compañías viene completa y su where no menciona la concesión', async () => {
    const { facetasCola } = await import('../../src/modules/flito-soat/flito-soat.service.js');
    expect(facetasCola.length).toBe(1); // la firma no admite `concesiones` ni `sinConcesion`
    const f = await facetasCola({ alcance: 'compania', companiaId: COMPANIA, enlace: 'compania' } as never);
    expect(f.companias).toEqual([expect.objectContaining({ id: 3 })]);
    const sqls = sinConcesionEnWhere();
    expect(sqls.length).toBeGreaterThan(0);
    expect(sqls.some((s) => /concesion|jer_/i.test(s))).toBe(false);
  });

  it('Impuestos: la lista de compañías viene completa y su where no menciona la concesión', async () => {
    const { facetasColaImpuestos } = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
    expect(facetasColaImpuestos.length).toBe(1);
    const f = await facetasColaImpuestos({ alcance: { enlace: 'ninguno' } } as never);
    expect(f.companias).toEqual([expect.objectContaining({ id: 3 })]);
    const sqls = sinConcesionEnWhere();
    expect(sqls.length).toBeGreaterThan(0);
    expect(sqls.some((s) => /concesion|jer_/i.test(s))).toBe(false);
  });

  it('Trámites: la respuesta de facetas no trae lista de compañías y su where no menciona la concesión', async () => {
    const { facetas } = await import('../../src/modules/flito-tramites/flito-tramites.service.js');
    const f = await facetas({ enlace: 'ninguno' });
    expect('companias' in f).toBe(false);
    const sqls = sinConcesionEnWhere();
    expect(sqls.length).toBeGreaterThan(0);
    expect(sqls.some((s) => /concesion|jer_/i.test(s))).toBe(false);
  });
});

describe('faceta «Concesión» de Trámites', () => {
  it('control: con alcance amplio la faceta trae la cabeza de red de la fixture', async () => {
    const { facetas } = await import('../../src/modules/flito-tramites/flito-tramites.service.js');
    const f = await facetas({ enlace: 'ninguno' });
    // El harness devuelve la fila entera; la faceta conserva id y nombre de ella.
    expect(f.concesiones).toEqual([expect.objectContaining(CONCESION[0]!)]);
  });

  it('con enlace compañía no se ofrece ninguna concesión (y el resto de facetas sigue igual)', async () => {
    const { facetas } = await import('../../src/modules/flito-tramites/flito-tramites.service.js');
    const f = await facetas({ enlace: 'compania', companiaId: COMPANIA });
    expect(f.concesiones).toEqual([]);
    expect(f.estados).toEqual(['valor']);
  });
});
