// Épica #15149 (ADR-0067 D14) — registro de carpetas y navegación manual (RN-DRVK-1…5): carpeta de otra conexión → 404, alta
// pendiente (regla 2), migas y ruta truncada, la raíz no se excluye, reincluir vuelve pendiente el subárbol, lista P1 (filtro,
// búsqueda sin tildes, página, total, conteos, truncado), OneDrive fuera de la raíz → 404, registro PII sin nombres en el log,
// desligue de hijas ausentes tras un listado completo (RN-DRVK-6; truncado no borra).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  const colas = { select: [] as unknown[], insert: [] as unknown[], execute: [] as unknown[], delete: [] as unknown[] };
  const llamadas = {
    set: [] as Record<string, unknown>[], values: [] as unknown[], conflicto: [] as unknown[], execute: [] as unknown[],
    borrado: [] as unknown[],
  };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'orderBy', 'limit', 'offset', 'returning', 'onConflictDoNothing']) t[m] = () => t;
    t.set = (v: Record<string, unknown>) => { llamadas.set.push(v); return t; };
    t.values = (v: unknown) => { llamadas.values.push(v); return t; };
    t.onConflictDoUpdate = (v: unknown) => { llamadas.conflicto.push(v); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultado).then(ok, ko);
    return t;
  };
  const sacar = (cola: unknown[]) => cadena(cola.length > 0 ? cola.shift() : []);
  const db: Record<string, unknown> = {
    select: vi.fn(() => sacar(colas.select)),
    insert: vi.fn(() => sacar(colas.insert)),
    update: vi.fn(() => cadena([])),
    delete: vi.fn(() => {
      const t = cadena(colas.delete.length > 0 ? colas.delete.shift() : []);
      t.where = (w: unknown) => { llamadas.borrado.push(w); return t; };
      return t;
    }),
    execute: vi.fn(async (q: unknown) => { llamadas.execute.push(q); return colas.execute.length > 0 ? colas.execute.shift() : []; }),
  };
  db.transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db));
  return {
    colas, llamadas, db, audit: vi.fn(), pii: vi.fn(), cargarFila: vi.fn(), cargarFilaActiva: vi.fn(),
    listarHijos: vi.fn(), rutaRaizConocida: vi.fn(() => null as string | null), crearAdaptador: vi.fn(),
  };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.pii }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.service.js', () => ({
  cargarFila: h.cargarFila, cargarFilaActiva: h.cargarFilaActiva,
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.adapters.js', async (orig) => ({
  ...(await orig<object>()), crearAdaptador: h.crearAdaptador,
}));

import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import {
  asegurarRaiz, buscarArchivos, desligarAusentes, fijarExclusion, filaDeCarpeta, filtroDeEstado, hijaNacePendiente, listarExcluidas,
  normalizarBusqueda, rutaDeCadena, upsertHijas, type FilaCarpeta,
} from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js';
import { DriveCarpetaNoEncontradaError, DriveCarpetaRaizError } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js';

const req = {} as Request;
/** SQL y parámetros de una condición `where` capturada. */
const aSql = (w: unknown) => new PgDialect().sqlToQuery(w as SQL);
const AHORA = new Date('2035-03-01T10:00:00.000Z');
const CX = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const conexion = (extra: Record<string, unknown> = {}) => ({
  id: CX, proveedor: 'google', googleFolderId: 'RAIZ', onedriveItemId: null, autoArrancadoEn: AHORA, subcarpetasArrancadoEn: AHORA, ...extra,
});
const carpeta = (extra: Partial<FilaCarpeta> = {}): FilaCarpeta => ({
  id: 'R0', conexionId: CX, proveedorCarpetaId: 'RAIZ', padreId: null, nombre: 'Raíz', profundidad: 0, excluida: false,
  lineaBaseEn: AHORA, vistaEn: AHORA, listadaEn: null, rutaProveedor: null, ...extra,
} as FilaCarpeta);
const pdf = (fileId: string, nombre: string) => ({ fileId, nombre, tamanoBytes: 10, modificadoEn: AHORA.toISOString(), creadoEn: null, modificadoPor: 'Ana' });

beforeEach(() => {
  h.colas.select.length = 0; h.colas.insert.length = 0; h.colas.execute.length = 0; h.colas.delete.length = 0;
  h.llamadas.set.length = 0; h.llamadas.values.length = 0; h.llamadas.conflicto.length = 0; h.llamadas.execute.length = 0;
  h.llamadas.borrado.length = 0;
  for (const f of [h.audit, h.pii, h.cargarFila, h.cargarFilaActiva, h.listarHijos, h.crearAdaptador]) f.mockReset();
  for (const k of ['select', 'insert', 'update', 'delete', 'execute', 'transaction']) (h.db[k] as ReturnType<typeof vi.fn>).mockClear();
  h.cargarFilaActiva.mockResolvedValue(conexion());
  h.cargarFila.mockResolvedValue(conexion());
  h.crearAdaptador.mockResolvedValue({ listarHijos: h.listarHijos, rutaRaizConocida: h.rutaRaizConocida });
});

describe('registro (RN-DRVK-1/2)', () => {
  it('filaDeCarpeta: un uuid que no es de ESTA conexión → 404 CARPETA_NO_ENCONTRADA', async () => {
    h.colas.select.push([]);
    await expect(filaDeCarpeta(CX, 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22')).rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
  });
  it('asegurarRaiz: la crea perezosamente con el id de la conexión; un registro de OTRA raíz se descarta', async () => {
    h.colas.select.push([carpeta({ proveedorCarpetaId: 'VIEJA' })], [carpeta()]);
    const r = await asegurarRaiz(conexion() as never);
    expect(h.db.delete).toHaveBeenCalledTimes(1);
    expect(h.llamadas.values[0]).toMatchObject({ conexionId: CX, proveedorCarpetaId: 'RAIZ', padreId: null, profundidad: 0 });
    expect(r.id).toBe('R0');
  });
  it('regla 2: conexión sin sellar → toda hija nace pendiente; sellada → nace con línea base salvo padre pendiente', () => {
    expect(hijaNacePendiente({ autoArrancadoEn: AHORA, subcarpetasArrancadoEn: null }, { profundidad: 0, lineaBaseEn: null })).toBe(true);
    expect(hijaNacePendiente({ autoArrancadoEn: null, subcarpetasArrancadoEn: AHORA }, { profundidad: 0, lineaBaseEn: null })).toBe(true);
    expect(hijaNacePendiente({ autoArrancadoEn: AHORA, subcarpetasArrancadoEn: AHORA }, { profundidad: 0, lineaBaseEn: null })).toBe(false);
    expect(hijaNacePendiente({ autoArrancadoEn: AHORA, subcarpetasArrancadoEn: AHORA }, { profundidad: 1, lineaBaseEn: null })).toBe(true);
    expect(hijaNacePendiente({ autoArrancadoEn: AHORA, subcarpetasArrancadoEn: AHORA }, { profundidad: 1, lineaBaseEn: AHORA })).toBe(false);
  });
  it('upsertHijas: inserta con padre/profundidad, deduplica, descarta la propia carpeta y NUNCA pisa excluida ni linea_base_en', async () => {
    h.colas.insert.push([carpeta({ id: 'H1', padreId: 'R0', profundidad: 1 })]);
    const out = await upsertHijas(conexion() as never, carpeta(), [
      { carpetaId: 'A', nombre: ' 2026 ', modificadoEn: null }, { carpetaId: 'A', nombre: '2026', modificadoEn: null },
      { carpetaId: 'RAIZ', nombre: 'yo', modificadoEn: null },
    ], AHORA);
    expect(out).toHaveLength(1);
    const filas = h.llamadas.values[0] as Array<Record<string, unknown>>;
    expect(filas).toEqual([expect.objectContaining({ proveedorCarpetaId: 'A', padreId: 'R0', profundidad: 1, nombre: '2026', lineaBaseEn: AHORA })]);
    const set = (h.llamadas.conflicto[0] as { set: Record<string, unknown> }).set;
    expect(Object.keys(set).sort()).toEqual(['nombre', 'padreId', 'profundidad', 'vistaEn']);
  });
  it('upsertHijas: padre de otra conexión → 404 sin escribir', async () => {
    await expect(upsertHijas(conexion() as never, carpeta({ conexionId: 'otra' }), [{ carpetaId: 'A', nombre: 'a', modificadoEn: null }]))
      .rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
    expect(h.db.insert).not.toHaveBeenCalled();
  });
});

describe('desligue (RN-DRVK-6)', () => {
  const padre = carpeta({ id: 'S', proveedorCarpetaId: 'PS', padreId: 'R0', profundidad: 1 });
  const hija = (id: string) => ({ carpetaId: id, nombre: 'x', modificadoEn: null });
  it('listado COMPLETO: borra las hijas de ESTE padre y conexión cuyo id del proveedor no vino (el CASCADE se lleva su subárbol)', async () => {
    h.colas.delete.push([{ id: 'VIEJA' }]);
    expect(await desligarAusentes(padre, [hija('A'), hija('B'), hija('A')], false)).toBe(1);
    const { sql, params } = aSql(h.llamadas.borrado[0]);
    expect(sql).toMatch(/"conexion_id" = \$1 and "flito_drive_carpetas"\."padre_id" = \$2 and "flito_drive_carpetas"\."proveedor_carpeta_id" not in \(\$3, \$4\)/);
    expect(params).toEqual([CX, 'S', 'A', 'B']);
  });
  it('listado completo SIN subcarpetas: borra todas las hijas registradas del padre (sin NOT IN)', async () => {
    await desligarAusentes(padre, [], false);
    const { sql, params } = aSql(h.llamadas.borrado[0]);
    expect(sql).not.toMatch(/not in/);
    expect(params).toEqual([CX, 'S']);
  });
  it('listado TRUNCADO: no borra nada (falla segura, no se pierden exclusiones)', async () => {
    expect(await desligarAusentes(padre, [hija('A')], true)).toBe(0);
    expect(h.db.delete).not.toHaveBeenCalled();
  });
});

describe('ruta y filtros', () => {
  it('rutaDeCadena: raíz → null; «Raíz › 2026 › Diciembre»; > 500 se trunca por la IZQUIERDA con «… › »', () => {
    expect(rutaDeCadena([{ nombre: 'Raíz' }])).toBeNull();
    expect(rutaDeCadena([{ nombre: 'Raíz' }, { nombre: '2026' }, { nombre: 'Diciembre' }])).toBe('Raíz › 2026 › Diciembre');
    const larga = [{ nombre: 'Raíz' }, ...Array.from({ length: 10 }, (_, i) => ({ nombre: `${i}`.repeat(80) }))];
    const r = rutaDeCadena(larga)!;
    expect(r.length).toBeLessThanOrEqual(500);
    expect(r.startsWith('… › ')).toBe(true);
    expect(r.endsWith('9'.repeat(80))).toBe(true);
  });
  it('normalizarBusqueda quita tildes y mayúsculas; filtroDeEstado mapea el ledger', () => {
    expect(normalizarBusqueda('RESOLUCIÓN Pérez')).toBe('resolucion perez');
    expect([undefined, 'completado', 'error', 'omitido', 'procesando'].map(filtroDeEstado)).toEqual(['nuevo', 'procesado', 'error', 'omitido', null]);
  });
});

describe('buscarArchivos (P1)', () => {
  const preparar = (extra: { truncado?: boolean; fueraDeRaiz?: boolean } = {}) => {
    h.colas.select.push([carpeta()]); // asegurarRaiz
    h.listarHijos.mockResolvedValue({
      pdfs: [pdf('F1', 'Resolución 1.pdf'), pdf('F2', 'resolucion 2.pdf'), pdf('F3', 'acta.pdf'), pdf('F4', 'RESOLUCION 3.pdf')],
      carpetas: [{ carpetaId: 'S1', nombre: 'Resoluciones', modificadoEn: '2035-01-01T00:00:00Z' }],
      truncado: extra.truncado ?? false, paginas: 1, fueraDeRaiz: extra.fueraDeRaiz ?? false,
    });
    h.colas.insert.push([carpeta({ id: 'H1', proveedorCarpetaId: 'S1', padreId: 'R0', nombre: 'Resoluciones', profundidad: 1 })]);
    h.colas.select.push([{ fileId: 'F1', estado: 'completado', id: 'L1' }, { fileId: 'F2', estado: 'error', id: 'L2' }]); // ledger
    h.colas.execute.push([{ id: 'R0', nombre: 'Raíz', excluida: false }]); // migas
  };
  it('búsqueda sin tildes en esta carpeta, conteos por estado del subconjunto, filtro y paginación en el servidor', async () => {
    preparar();
    const r = await buscarArchivos(CX, { q: 'resolucion', estado: 'nuevo', limite: 1, desde: 0 }, req);
    expect(h.listarHijos).toHaveBeenCalledWith('RAIZ', { maxElementos: 2000 });
    expect(r.conteos).toEqual({ nuevo: 1, procesado: 1, error: 1, omitido: 0 });
    expect(r.total).toBe(1);
    expect(r.archivos.map((a) => a.fileId)).toEqual(['F4']);
    expect(r.subcarpetas).toEqual([expect.objectContaining({ id: 'H1', nombre: 'Resoluciones', excluida: false, modificadoEn: '2035-01-01T00:00:00Z' })]);
    expect(r.migas).toEqual([{ id: 'R0', nombre: 'Raíz' }]);
    expect(r.carpeta).toMatchObject({ id: 'R0', profundidad: 0 });
    expect(r.truncado).toBe(false);
  });
  it('página 25 por defecto: `desde` y `limite` cortan sobre el total filtrado; `truncado` se propaga', async () => {
    preparar({ truncado: true });
    const r = await buscarArchivos(CX, { limite: 2, desde: 2, }, req);
    expect(r.total).toBe(4);
    expect(r.archivos.map((a) => a.fileId)).toEqual(['F3', 'F4']);
    expect(r.archivos[0]).toMatchObject({ estado: null, procesado: false, archivoId: null });
    expect(r.truncado).toBe(true);
  });
  it('registro PII con nombres de archivo y carpeta; el motivo no lleva `q` ni nombres', async () => {
    preparar();
    await buscarArchivos(CX, { q: 'acta', limite: 25, desde: 0 }, req);
    const [, entrada] = h.pii.mock.calls[0]!;
    expect(entrada).toMatchObject({ camposAccedidos: ['nombre_archivo', 'modificado_por', 'nombre_carpeta'] });
    expect(JSON.stringify(entrada)).not.toMatch(/acta|Resoluci/);
  });
  it('RN-DRVK-6: listado completo desliga las hijas ausentes de la carpeta listada; truncado no borra nada', async () => {
    preparar();
    await buscarArchivos(CX, { limite: 25, desde: 0 }, req);
    expect(h.db.delete).toHaveBeenCalledTimes(1);
    expect(aSql(h.llamadas.borrado[0]).params).toEqual([CX, 'R0', 'S1']);
    (h.db.delete as ReturnType<typeof vi.fn>).mockClear();
    preparar({ truncado: true });
    await buscarArchivos(CX, { limite: 25, desde: 0 }, req);
    expect(h.db.delete).not.toHaveBeenCalled();
  });
  it('carpetaId de otra conexión → 404 sin llamar al proveedor', async () => {
    h.colas.select.push([carpeta()], []);
    await expect(buscarArchivos(CX, { carpetaId: 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22', limite: 25, desde: 0 }, req))
      .rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
    expect(h.listarHijos).not.toHaveBeenCalled();
  });
  it('OneDrive: la carpeta resuelve FUERA de la raíz → 404, sin registrar hijas ni PII', async () => {
    preparar({ fueraDeRaiz: true });
    await expect(buscarArchivos(CX, { limite: 25, desde: 0 }, req)).rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
    expect(h.db.insert).not.toHaveBeenCalled();
    expect(h.db.delete).not.toHaveBeenCalled();
    expect(h.pii).not.toHaveBeenCalled();
  });
  it('subcarpeta dentro de una excluida: sus hijas salen `excluidaPorAncestro`', async () => {
    h.colas.select.push([carpeta()], [carpeta({ id: 'S', proveedorCarpetaId: 'PS', profundidad: 1, excluida: true, padreId: 'R0', nombre: 'Viejo' })]);
    h.listarHijos.mockResolvedValue({ pdfs: [], carpetas: [{ carpetaId: 'PX', nombre: 'Hija', modificadoEn: null }], truncado: false, paginas: 1, fueraDeRaiz: false });
    h.colas.insert.push([carpeta({ id: 'X', proveedorCarpetaId: 'PX', padreId: 'S', profundidad: 2, nombre: 'Hija' })]);
    h.colas.execute.push([{ id: 'R0', nombre: 'Raíz', excluida: false }, { id: 'S', nombre: 'Viejo', excluida: true }]);
    const r = await buscarArchivos(CX, { carpetaId: 'c0a8f4f0-6f0a-4a39-9d5c-6f2a8c1b7e22', limite: 25, desde: 0 }, req);
    expect(h.listarHijos).toHaveBeenCalledWith('PS', { maxElementos: 2000 });
    expect(r.carpeta).toMatchObject({ id: 'S', excluida: true, excluidaPorAncestro: false });
    expect(r.subcarpetas[0]).toMatchObject({ id: 'X', excluidaPorAncestro: true });
    expect(r.migas.map((m) => m.nombre)).toEqual(['Raíz', 'Viejo']);
  });
});

describe('exclusión (RN-DRVK-4)', () => {
  it('la raíz no se excluye → 400 CARPETA_RAIZ', async () => {
    h.colas.select.push([carpeta()]);
    await expect(fijarExclusion(CX, 'R0', true, 7, req)).rejects.toBeInstanceOf(DriveCarpetaRaizError);
    expect(h.db.update).not.toHaveBeenCalled();
  });
  it('excluir: marca quién y cuándo; audit con el uuid y SIN el nombre', async () => {
    h.colas.select.push([carpeta({ id: 'S', profundidad: 1, nombre: 'Archivo muerto', padreId: 'R0' })]);
    h.colas.execute.push([{ id: 'R0', nombre: 'Raíz', excluida: false }, { id: 'S', nombre: 'Archivo muerto', excluida: true }]);
    const r = await fijarExclusion(CX, 'S', true, 7, req);
    expect(r).toEqual({ carpetaId: 'S', excluida: true, excluidaPorAncestro: false });
    expect(h.llamadas.set[0]).toMatchObject({ excluida: true, excluidaPorId: 7 });
    expect(h.audit).toHaveBeenCalledWith(req, expect.objectContaining({ resource: 'flito_drive_carpetas', resourceId: 'S' }));
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain('Archivo muerto');
  });
  it('reincluir: en UNA transacción quita la marca y vuelve pendiente la carpeta y su subárbol (CTE)', async () => {
    h.colas.select.push([carpeta({ id: 'S', profundidad: 1, excluida: true, padreId: 'R0' })]);
    await fijarExclusion(CX, 'S', false, 7, req);
    expect(h.db.transaction).toHaveBeenCalledTimes(1);
    expect(h.llamadas.set[0]).toMatchObject({ excluida: false, excluidaPorId: null, excluidaEn: null });
    const sqlTexto = JSON.stringify(h.llamadas.execute[0]);
    expect(sqlTexto).toContain('WITH RECURSIVE sub');
    expect(sqlTexto).toContain('linea_base_en = NULL');
    expect(h.audit).toHaveBeenCalledTimes(1);
  });
  it('idempotente: pedir el estado que ya tiene no escribe ni audita', async () => {
    h.colas.select.push([carpeta({ id: 'S', profundidad: 1, excluida: true, padreId: 'R0' })]);
    const r = await fijarExclusion(CX, 'S', true, 7, req);
    expect(r.excluida).toBe(true);
    expect(h.db.update).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
  it('carpeta de otra conexión → 404', async () => {
    h.colas.select.push([]);
    await expect(fijarExclusion(CX, 'S', true, 7, req)).rejects.toBeInstanceOf(DriveCarpetaNoEncontradaError);
  });
  it('listarExcluidas: id, nombre y ruta; total; registro PII de nombres de carpeta', async () => {
    h.colas.select.push([{ id: 'S', nombre: 'Viejo' }], [{ total: 1 }]);
    h.colas.execute.push([{ id: 'R0', nombre: 'Raíz', excluida: false }, { id: 'S', nombre: 'Viejo', excluida: true }]);
    const r = await listarExcluidas(CX, req);
    expect(r).toEqual({ carpetas: [{ id: 'S', nombre: 'Viejo', ruta: 'Raíz › Viejo' }], total: 1 });
    expect(h.pii).toHaveBeenCalledWith(req, expect.objectContaining({ resourceTipo: 'flito_drive_carpetas', camposAccedidos: ['nombre_carpeta'] }));
  });
});
