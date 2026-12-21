// Épica #15149 (ADR-0067 D14) — recorrido del árbol (RN-DRVR-1…5): profundidad ≤ 2, la excluida no se baja, topes y orden de
// ronda, 429 corta sin tocar el estado, 403/404 salta la carpeta y sigue, la raíz propaga su fallo y `completo` para el sello.
// RN-DRVR-6: cada listado completo (raíz, nivel 1 y nivel 2) desliga las hijas ausentes; fallido o fuera de la raíz, no.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  execute: vi.fn(),
  set: vi.fn(),
  upsert: vi.fn(),
  desligar: vi.fn(),
}));

vi.mock('../../../src/db/client.js', () => ({
  db: {
    execute: h.execute,
    update: () => ({ set: (v: unknown) => { h.set(v); return { where: async () => [] }; } }),
  },
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js', () => ({
  upsertHijas: h.upsert,
  desligarAusentes: h.desligar,
  rutaDeCadena: (c: Array<{ nombre: string }>) => (c.length <= 1 ? null : c.map((e) => e.nombre).join(' › ')),
}));

import { DriveAccesoDenegadoError } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';
import {
  LIMITE_BARRIDO, MAX_CARPETAS_POR_BARRIDO, porRonda, recorrerArbol,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.recorrido.js';
import type { FilaCarpeta } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js';
import type { ResultadoListarHijos } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js';

const AHORA = new Date('2035-03-01T10:00:00.000Z');
const conexion = { id: 'CX' } as never;

/** Árbol simulado: id del proveedor → hijos (carpetas y PDF). */
interface Nodo { carpetas?: string[]; pdfs?: number; error?: DriveAccesoDenegadoError; fueraDeRaiz?: boolean; truncado?: boolean }
let arbol: Record<string, Nodo> = {};
let excluidas = new Set<string>();
let listadaEn: Record<string, Date | null> = {};
let profundidad: Record<string, number> = {};

const filaDe = (pid: string, prof: number): FilaCarpeta => ({
  id: `reg-${pid}`, conexionId: 'CX', proveedorCarpetaId: pid, padreId: prof === 0 ? null : 'x', nombre: pid, profundidad: prof,
  excluida: excluidas.has(pid), lineaBaseEn: null, vistaEn: AHORA, listadaEn: listadaEn[pid] ?? null, rutaProveedor: null,
  creadoEn: AHORA, actualizadoEn: AHORA,
} as unknown as FilaCarpeta);

const raiz = () => filaDe('RAIZ', 0);
const pdfs = (pid: string, n: number) => Array.from({ length: n }, (_, i) => ({
  fileId: `${pid}-f${i}`, nombre: `${i}.pdf`, tamanoBytes: 10, modificadoEn: AHORA.toISOString(), creadoEn: null, modificadoPor: null,
}));

const listado: string[] = [];
const adaptador = {
  listarHijos: vi.fn(async (pid: string): Promise<ResultadoListarHijos> => {
    listado.push(pid);
    const n = arbol[pid] ?? {};
    if (n.error) throw n.error;
    return {
      pdfs: pdfs(pid, n.pdfs ?? 0),
      carpetas: (n.carpetas ?? []).map((c, i) => ({ carpetaId: c, nombre: c, modificadoEn: `2035-01-0${(i % 9) + 1}T00:00:00Z` })),
      truncado: n.truncado ?? false, paginas: 1, fueraDeRaiz: n.fueraDeRaiz ?? false,
    } as ResultadoListarHijos;
  }),
};

beforeEach(() => {
  arbol = {}; excluidas = new Set(); listadaEn = {}; profundidad = { RAIZ: 0 };
  listado.length = 0;
  adaptador.listarHijos.mockClear();
  h.set.mockReset();
  h.execute.mockReset().mockResolvedValue([]);
  h.desligar.mockReset().mockResolvedValue(0);
  h.upsert.mockReset().mockImplementation(async (_cx: unknown, padre: FilaCarpeta, hijas: Array<{ carpetaId: string }>) =>
    hijas.map((c) => {
      profundidad[c.carpetaId] = padre.profundidad + 1;
      return filaDe(c.carpetaId, padre.profundidad + 1);
    }));
});

describe('recorrerArbol — profundidad y exclusión', () => {
  it('lee raíz, nivel 1 y nivel 2; NUNCA lista el nivel 3 en automático', async () => {
    arbol = { RAIZ: { carpetas: ['A'], pdfs: 1 }, A: { carpetas: ['B'], pdfs: 2 }, B: { carpetas: ['C'], pdfs: 3 }, C: { pdfs: 4 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(listado).toEqual(['RAIZ', 'A', 'B']);
    expect(r.raiz.pdfs).toHaveLength(1);
    expect(r.subcarpetas.map((s) => [s.fila.proveedorCarpetaId, s.ruta, s.pdfs.length])).toEqual([['A', 'RAIZ › A', 2], ['B', 'RAIZ › A › B', 3]]);
    // El nivel 2 no registra hijas (el nivel 3 nunca entra al registro desde el automático).
    expect(h.upsert).toHaveBeenCalledTimes(2);
    expect(r.completo).toBe(true);
    expect(r.corte).toBeNull();
    expect(h.set).toHaveBeenCalledWith({ listadaEn: AHORA });
  });
  it('una carpeta excluida no se lista ni se baja a sus hijas', async () => {
    excluidas = new Set(['A']);
    arbol = { RAIZ: { carpetas: ['A', 'B'] }, A: { carpetas: ['A1'] }, B: { carpetas: ['B1'] } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(listado).toEqual(['RAIZ', 'B', 'B1']);
    expect(r.subcarpetas.map((s) => s.fila.proveedorCarpetaId)).toEqual(['B', 'B1']);
  });
  it('hija excluida de nivel 2 tampoco se lista', async () => {
    excluidas = new Set(['A2']);
    arbol = { RAIZ: { carpetas: ['A'] }, A: { carpetas: ['A1', 'A2'] } };
    await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(listado).toEqual(['RAIZ', 'A', 'A1']);
  });
});

describe('recorrerArbol — desligue (RN-DRVR-6)', () => {
  const desligados = () => h.desligar.mock.calls.map(([padre, hijas, truncado]: [FilaCarpeta, Array<{ carpetaId: string }>, boolean]) =>
    [padre.proveedorCarpetaId, hijas.map((c) => c.carpetaId), truncado]);
  it('cada carpeta listada (raíz, nivel 1 y nivel 2) pasa su listado al desligue con su `truncado`', async () => {
    arbol = { RAIZ: { carpetas: ['A'] }, A: { carpetas: ['B'], truncado: true }, B: { carpetas: ['C'] } };
    await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(desligados()).toEqual([['RAIZ', ['A'], false], ['A', ['B'], true], ['B', ['C'], false]]);
  });
  it('subcarpeta fallida (403/404 o 429) o FUERA de la raíz: no se desliga nada bajo ella', async () => {
    arbol = {
      RAIZ: { carpetas: ['A', 'B', 'C'] }, A: { error: new DriveAccesoDenegadoError('acceso_denegado') }, B: { fueraDeRaiz: true },
      C: { error: new DriveAccesoDenegadoError('proveedor_no_disponible') },
    };
    await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(desligados()).toEqual([['RAIZ', ['A', 'B', 'C'], false]]);
  });
  it('el fallo de la RAÍZ no desliga nada', async () => {
    arbol = { RAIZ: { error: new DriveAccesoDenegadoError('proveedor_no_disponible') } };
    await expect(recorrerArbol(conexion, adaptador, raiz(), AHORA)).rejects.toBeInstanceOf(DriveAccesoDenegadoError);
    expect(h.desligar).not.toHaveBeenCalled();
  });
});

describe('recorrerArbol — fallos (RN-DRVR-4)', () => {
  it('el fallo de la RAÍZ se propaga (el cron decide el estado)', async () => {
    arbol = { RAIZ: { error: new DriveAccesoDenegadoError('acceso_denegado') } };
    await expect(recorrerArbol(conexion, adaptador, raiz(), AHORA)).rejects.toBeInstanceOf(DriveAccesoDenegadoError);
    expect(h.set).not.toHaveBeenCalled();
  });
  it('429/5xx en una subcarpeta CORTA el recorrido (no sigue golpeando) y el barrido no es completo', async () => {
    arbol = { RAIZ: { carpetas: ['A', 'B'] }, A: { error: new DriveAccesoDenegadoError('proveedor_no_disponible') }, B: {} };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    // A primero (orden por modificación desc: B es más reciente → B, luego A); tras el 429 no se lista nada más.
    expect(r.corte).toBe('proveedor_no_disponible');
    expect(r.completo).toBe(false);
    expect(listado[listado.length - 1]).toBe('A');
  });
  it('timeout también es transitorio', async () => {
    arbol = { RAIZ: { carpetas: ['A'] }, A: { error: new DriveAccesoDenegadoError('timeout') } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.corte).toBe('proveedor_no_disponible');
  });
  it('403/404 en una subcarpeta la SALTA y sigue con las demás; cuenta como leída (no bloquea el sello)', async () => {
    arbol = { RAIZ: { carpetas: ['A', 'B'] }, A: { error: new DriveAccesoDenegadoError('acceso_denegado') }, B: { pdfs: 1 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.saltadas).toBe(1);
    expect(r.corte).toBeNull();
    expect(r.completo).toBe(true);
    expect(r.subcarpetas.map((s) => s.fila.proveedorCarpetaId)).toEqual(['B']);
  });
  it('OneDrive: subcarpeta que resuelve FUERA de la raíz se salta sin aportar PDF', async () => {
    arbol = { RAIZ: { carpetas: ['A'] }, A: { fueraDeRaiz: true, pdfs: 5 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.saltadas).toBe(1);
    expect(r.subcarpetas).toEqual([]);
  });
  it('un error que no es del proveedor se propaga', async () => {
    arbol = { RAIZ: { carpetas: ['A'] } };
    adaptador.listarHijos.mockImplementationOnce(async () => ({ pdfs: [], carpetas: [{ carpetaId: 'A', nombre: 'A', modificadoEn: null }], truncado: false, paginas: 1, fueraDeRaiz: false } as never))
      .mockImplementationOnce(async () => { throw new Error('bug'); });
    await expect(recorrerArbol(conexion, adaptador, raiz(), AHORA)).rejects.toThrow('bug');
  });
});

describe('recorrerArbol — topes y ronda (RN-DRVR-1/3)', () => {
  it(`tope de ${MAX_CARPETAS_POR_BARRIDO} listados: corta con 'tope'; en el nivel 1 el barrido no es completo`, async () => {
    const hijas = Array.from({ length: MAX_CARPETAS_POR_BARRIDO + 5 }, (_, i) => `N${i}`);
    arbol = { RAIZ: { carpetas: hijas } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.listados).toBe(MAX_CARPETAS_POR_BARRIDO);
    expect(r.corte).toBe('tope');
    expect(r.completo).toBe(false);
  });
  it('tope en el nivel 2: corta pero el barrido puede sellar (la ronda avanza entre barridos)', async () => {
    const n2 = Array.from({ length: MAX_CARPETAS_POR_BARRIDO }, (_, i) => `M${i}`);
    arbol = { RAIZ: { carpetas: ['A'] }, A: { carpetas: n2 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.corte).toBe('tope');
    expect(r.completo).toBe(true);
  });
  it('quedan carpetas 1–2 vistas y nunca listadas → no completo', async () => {
    arbol = { RAIZ: { carpetas: ['A'] } };
    h.execute.mockResolvedValue([{ '?column?': 1 }]);
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.completo).toBe(false);
  });
  it(`tope de ${LIMITE_BARRIDO} PDF: lo que pasa del tope se recorta y la carpeta queda 'recortado'`, async () => {
    arbol = { RAIZ: { carpetas: ['A'], pdfs: LIMITE_BARRIDO - 2 }, A: { pdfs: 5 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.raiz.recortado).toBe(false);
    expect(r.subcarpetas[0]!.pdfs).toHaveLength(2);
    expect(r.subcarpetas[0]!.recortado).toBe(true);
  });
  it('carpeta truncada (más de 10.000 elementos) se marca `truncado`', async () => {
    arbol = { RAIZ: { carpetas: ['A'] }, A: { truncado: true, pdfs: 1 } };
    const r = await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(r.subcarpetas[0]!.truncado).toBe(true);
  });
  it('nivel 2 por ronda: nunca listadas primero, luego la de lectura más antigua', async () => {
    listadaEn = { M1: new Date('2035-02-01T00:00:00Z'), M2: new Date('2035-01-01T00:00:00Z'), M3: null };
    arbol = { RAIZ: { carpetas: ['A'] }, A: { carpetas: ['M1', 'M2', 'M3'] } };
    await recorrerArbol(conexion, adaptador, raiz(), AHORA);
    expect(listado).toEqual(['RAIZ', 'A', 'M3', 'M2', 'M1']);
  });
  it('porRonda es un orden estable de nulos primero', () => {
    const a = filaDe('X', 2); const b = { ...filaDe('Y', 2), listadaEn: AHORA } as FilaCarpeta;
    expect(porRonda(a, b)).toBeLessThan(0);
    expect(porRonda(b, a)).toBeGreaterThan(0);
    expect(porRonda(a, a)).toBe(0);
  });
});
