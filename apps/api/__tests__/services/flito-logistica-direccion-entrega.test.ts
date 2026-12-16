// Épica #15021 (bloque 4; diseño §7.4; UX `docs/ux/logistica-direcciones-15021.md` §13, cerradas) — la dirección de una
// entrega y su copia al acta:
//   · `resolverDireccionEntrega`: las tres formas del cuerpo, el IDOR de un `direccionId` ajeno, inactivo o mal formado,
//     y `guardar: true` DENTRO del tx del llamador, con su 409 que no deja programar nada;
//   · `direccionPredeterminadaDe` (contrato de B2a): la predeterminada activa de la libreta → null (sin fallback a la ficha,
//     Épica #15055);
//   · `crearTramo`: con `direccionEntrega` el acta copia todo; sin él, el acta queda EXACTAMENTE como en N1;
//   · el Zod de `DireccionEntregaCuerpo` (`direccionEntregaCuerpoSchema`).
// Doble de `tx` por TABLA (lecturas en cola, escrituras registradas). La base real: `db/flito-logistica.direcciones.pg.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const h = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => unknown;
  const nombre = (t: unknown) => (t as Record<symbol, string>)[Symbol.for('drizzle:Name')];
  const estado = {
    lecturas: {} as Record<string, unknown[][]>,
    retornos: {} as Record<string, unknown[][]>,
    wheres: {} as Record<string, unknown[]>,
    escrituras: [] as Array<{ op: 'insert' | 'update'; tabla: string; valores: unknown }>,
    executes: [] as unknown[],
  };
  const cadena = (valor: Promise<unknown>, alWhere?: (w: unknown) => void) => {
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'leftJoin', 'innerJoin', 'limit', 'orderBy', 'returning', 'for', 'onConflictDoNothing']) c[m] = () => c;
    c.where = (w: unknown) => { alWhere?.(w); return c; };
    c.then = (ok: Fn, ko: Fn) => valor.then(ok, ko);
    c.catch = (ko: Fn) => valor.catch(ko);
    return c;
  };
  const sacar = (m: Record<string, unknown[][]>, t: string) => m[t]?.shift() ?? [];
  /** Lo que el núcleo espera de vuelta de cada INSERT (calco de `tramos-nucleo.test.ts`). */
  const retornoInsert = (t: string, valores: unknown): unknown[] => {
    if (t === 'flito_logistica_traslados') return [{ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }];
    if (t === 'flito_logistica_traslado_lts') return (valores as Array<{ id: string; documentoId: string }>).map((v) => ({ id: v.id, documentoId: v.documentoId }));
    if (t === 'flito_logistica_actas') return [{ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }];
    return sacar(estado.retornos, t);
  };
  const tx = {
    select: vi.fn(() => ({
      from: (tabla: unknown) => {
        const t = nombre(tabla);
        return cadena(Promise.resolve(sacar(estado.lecturas, t)), (w) => { (estado.wheres[t] ??= []).push(w); });
      },
    })),
    insert: vi.fn((tabla: unknown) => ({
      values: (valores: unknown) => {
        const t = nombre(tabla);
        estado.escrituras.push({ op: 'insert', tabla: t, valores });
        return cadena(Promise.resolve(retornoInsert(t, valores)));
      },
    })),
    update: vi.fn((tabla: unknown) => ({
      set: (valores: unknown) => {
        const t = nombre(tabla);
        estado.escrituras.push({ op: 'update', tabla: t, valores });
        return cadena(Promise.resolve(sacar(estado.retornos, t)));
      },
    })),
    execute: vi.fn(async (q: unknown) => { estado.executes.push(q); return []; }),
  };
  return { estado, tx, tarifaDeMock: vi.fn() };
});

vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({ tarifaDe: h.tarifaDeMock }));

const { resolverDireccionEntrega, direccionPredeterminadaDe } = await import('../../src/modules/flito-logistica/flito-logistica.direccion-entrega.js');
const { crearTramo } = await import('../../src/modules/flito-logistica/flito-logistica-traslados.nucleo.js');
const { direccionEntregaCuerpoSchema } = await import('../../src/modules/flito-logistica/flito-logistica-direcciones.validacion.js');

const D = 'flito_cliente_direcciones';
const ACTAS = 'flito_logistica_actas';
const DIR = '15021000-0000-4000-8000-0000000000e1';
const NUEVA = '15021000-0000-4000-8000-0000000000e2';
const OT = '15021000-0000-4000-8000-0000000000e3';
const render = (w: unknown) => new PgDialect().sqlToQuery(w as SQL);
const tx = h.tx as never;

const CAMPOS_DIR = {
  direccion: 'Calle 10 # 43-20, oficina 501', municipio: 'Loma Verde', indicaciones: 'Recepción del piso 5',
  contactoNombre: 'Laura Demo', contactoTelefono: '3000000101',
};
/** La fila que lee el resolver de la libreta, y lo que devuelve (y `crearTramo` copia al acta). */
const GUARDADA = { id: DIR, ...CAMPOS_DIR };
const RESUELTA = { direccionId: DIR, ...CAMPOS_DIR };
const LIBRE = { direccion: '  Carrera 7 # 1-2 ', municipio: ' Loma Verde ', indicaciones: '', contactoNombre: null, contactoTelefono: ' 300 111 2233 ' };

const leer = (tabla: string, ...r: unknown[][]) => { (h.estado.lecturas[tabla] ??= []).push(...r); };
const devolver = (tabla: string, ...r: unknown[][]) => { (h.estado.retornos[tabla] ??= []).push(...r); };
const escrituras = (tabla: string, op?: 'insert' | 'update') => h.estado.escrituras.filter((e) => e.tabla === tabla && (!op || e.op === op));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h.estado, { lecturas: {}, retornos: {}, wheres: {}, escrituras: [], executes: [] });
  h.tarifaDeMock.mockResolvedValue({ valor: null, origen: 'generica', vigenciaId: null });
});

describe('resolverDireccionEntrega: las tres formas', () => {
  it('`null` → `null`, sin leer ni escribir (AC6: «Sin dirección» no bloquea)', async () => {
    await expect(resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: null, usuarioId: 1, soloLectura: false })).resolves.toBeNull();
    expect(h.tx.select).not.toHaveBeenCalled();
    expect(h.estado.escrituras).toEqual([]);
  });

  it('`{ direccionId }` de la compañía y activa → la dirección completa; compañía y `activa` EN EL WHERE', async () => {
    leer(D, [GUARDADA]);
    const r = await resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { direccionId: DIR }, usuarioId: 1, soloLectura: false });
    expect(r).toEqual(RESUELTA);
    const q = render(h.estado.wheres[D]![0]);
    expect(q.sql).toContain('"compania_id" = $');
    expect(q.sql).toContain('"activa" = $');
    expect(q.params).toEqual([DIR, 5, true]);
  });

  it('IDOR: `direccionId` de otra compañía, inactivo o inexistente → 422 `DIRECCION_ENTREGA_NO_DISPONIBLE`, mismo mensaje', async () => {
    leer(D, []);
    const ajena = resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { direccionId: DIR }, usuarioId: 1, soloLectura: false });
    await expect(ajena).rejects.toMatchObject({
      status: 422, codigo: 'DIRECCION_ENTREGA_NO_DISPONIBLE', message: 'La dirección elegida ya no está disponible para esta compañía. Elija otra.',
    });
    // Mal formado: ni siquiera consulta.
    h.estado.wheres = {};
    await expect(resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { direccionId: 'no-es-uuid' }, usuarioId: 1, soloLectura: false }))
      .rejects.toMatchObject({ status: 422, codigo: 'DIRECCION_ENTREGA_NO_DISPONIBLE' });
    expect(h.estado.wheres[D]).toBeUndefined();
  });

  it('`{ libre, guardar: false }` → la escrita, recortada y con vacíos en null; no toca la libreta', async () => {
    const r = await resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { libre: LIBRE, guardar: false }, usuarioId: 1, soloLectura: false });
    expect(r).toEqual({
      direccionId: null, direccion: 'Carrera 7 # 1-2', municipio: 'Loma Verde', indicaciones: null,
      contactoNombre: null, contactoTelefono: '300 111 2233',
    });
    expect(h.estado.escrituras).toEqual([]);
    expect(h.estado.executes).toEqual([]);
  });

  it('`{ libre, guardar: true }` → la agrega a la libreta EN EL TX DEL LLAMADOR; sin predeterminada activa queda predeterminada', async () => {
    leer(D, [{ activas: 2, hayPredeterminada: false, aliasTomado: false }]);
    devolver(D, [{ ...GUARDADA, id: NUEVA, direccion: 'Carrera 7 # 1-2', indicaciones: null, contactoNombre: null, contactoTelefono: '300 111 2233' }]);
    const r = await resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { libre: { ...LIBRE, alias: ' Bodega ' }, guardar: true }, usuarioId: 9, soloLectura: false });
    expect(r).toMatchObject({ direccionId: NUEVA, direccion: 'Carrera 7 # 1-2' });
    expect(h.tx.insert).toHaveBeenCalledOnce(); // el `tx` recibido: no abre una transacción propia
    expect(escrituras(D, 'insert')[0]!.valores).toEqual({
      companiaId: 5, alias: 'Bodega', direccion: 'Carrera 7 # 1-2', municipio: 'Loma Verde', indicaciones: null,
      contactoNombre: null, contactoTelefono: '300 111 2233', predeterminada: true, activa: true, creadoPorId: 9,
    });
    expect(render(h.estado.executes[0]).params).toEqual(['flito_cliente_direcciones:5']);
  });

  it('`guardar: true` con predeterminada activa → entra sin marca y no toca la otra', async () => {
    leer(D, [{ activas: 2, hayPredeterminada: true, aliasTomado: false }]);
    devolver(D, [{ ...GUARDADA, id: NUEVA }]);
    await resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { libre: { ...LIBRE, alias: 'Bodega' }, guardar: true }, usuarioId: 9, soloLectura: false });
    expect(escrituras(D, 'insert')[0]!.valores).toMatchObject({ predeterminada: false });
    expect(escrituras(D, 'update')).toEqual([]);
  });

  it('`guardar: true` sin alias (llamador interno) → 422, sin escribir', async () => {
    await expect(resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { libre: LIBRE, guardar: true }, usuarioId: 9, soloLectura: false }))
      .rejects.toMatchObject({ status: 422, codigo: 'DIRECCION_ENTREGA_INCOMPLETA' });
    expect(h.estado.escrituras).toEqual([]);
  });
});

describe('R41 (ADR-0065) — libreta de solo lectura: el proveedor de una compañía apagada', () => {
  const con = (cuerpo: Parameters<typeof resolverDireccionEntrega>[1]['cuerpo']) =>
    resolverDireccionEntrega(tx, { companiaId: 5, cuerpo, usuarioId: 9, soloLectura: true });

  it('`guardar: true` → 403 `LIBRETA_SOLO_LECTURA`, sin tomar el candado ni escribir', async () => {
    await expect(con({ libre: { ...LIBRE, alias: 'Bodega' }, guardar: true })).rejects.toMatchObject({ status: 403, codigo: 'LIBRETA_SOLO_LECTURA' });
    expect(h.estado.executes).toEqual([]);
    expect(h.estado.escrituras).toEqual([]);
  });

  it('sigue programando: con una de la libreta, con una escrita sin guardar y sin dirección', async () => {
    leer(D, [GUARDADA]);
    await expect(con({ direccionId: DIR })).resolves.toEqual(RESUELTA);
    await expect(con({ libre: LIBRE, guardar: false })).resolves.toMatchObject({ direccionId: null, direccion: 'Carrera 7 # 1-2' });
    await expect(con(null)).resolves.toBeNull();
  });
});

describe('`guardar: true` con 409 dentro del tx del llamador: no se programa nada', () => {
  const programar = async (estadoLibreta: Record<string, unknown>) => {
    leer(D, [{ activas: 3, hayPredeterminada: true, aliasTomado: false, ...estadoLibreta }]);
    // Lo que hará N2: resolver y crear el tramo en la MISMA transacción.
    const direccionEntrega = await resolverDireccionEntrega(tx, { companiaId: 5, cuerpo: { libre: { ...LIBRE, alias: 'Sede principal' }, guardar: true }, usuarioId: 9, soloLectura: false });
    return crearTramo(tx, { ...entrega(), direccionEntrega: direccionEntrega ?? undefined }, CTX);
  };

  it('alias repetido → 409 `DIRECCION_ALIAS_REPETIDO`; ni libreta, ni traslado, ni acta', async () => {
    await expect(programar({ aliasTomado: true })).rejects.toMatchObject({ status: 409, codigo: 'DIRECCION_ALIAS_REPETIDO' });
    expect(h.estado.escrituras).toEqual([]);
  });

  it('tope de 50 → 409 `DIRECCIONES_TOPE`; ni libreta, ni traslado, ni acta', async () => {
    await expect(programar({ activas: 50 })).rejects.toMatchObject({ status: 409, codigo: 'DIRECCIONES_TOPE' });
    expect(h.estado.escrituras).toEqual([]);
  });
});

describe('direccionPredeterminadaDe (contrato para B2a)', () => {
  it('la predeterminada activa de la libreta', async () => {
    leer(D, [GUARDADA]);
    await expect(direccionPredeterminadaDe(tx, 5)).resolves.toMatchObject({ direccionId: DIR, contactoTelefono: '3000000101' });
    expect(render(h.estado.wheres[D]![0]).params).toEqual([5, true, true]);
    expect(h.estado.wheres.clients).toBeUndefined();
  });

  it('sin predeterminada activa → `null` aunque la ficha tenga dirección: no cae a `clients` (Épica #15055)', async () => {
    leer(D, []);
    leer('clients', [{ address: ' Carrera 50 # 10-20 ', city: ' Medellín ' }]);
    await expect(direccionPredeterminadaDe(tx, 5)).resolves.toBeNull();
    expect(render(h.estado.wheres[D]![0]).params).toEqual([5, true, true]); // predeterminada Y activa, de ESA compañía
    expect(h.estado.wheres.clients).toBeUndefined(); // la ficha ni se consulta
  });
});

// ── La copia al acta ────────────────────────────────────────────────────────────────────────────────────────────────

const CTX = { userId: 1, username: 'op', role: 'admin', operaAjenas: true, alcance: { enlace: 'ninguno' } as const };
const LT = { id: '00000002-1111-4111-8111-111111111111', estado: 'en_flit', tipo: 'licencia_transito', tramiteId: 'tram-1', proveedorId: 'prov' };

/** Una entrega programada desde FLITO (N2) por paquetería, como la pide la UX (§2). */
const entrega = () => ({
  companiaId: 5, compania: { nombre: 'ACME S.A.S.', documento: '900123', proveedorId: 'prov' }, proveedorLogisticaId: 'prov',
  origen: 'flit' as const, destino: 'cliente' as const, medio: 'paqueteria' as const,
  transportadora: 'Envia', guia: 'G-1', costo: 18000,
  documentos: [LT], mensajeroId: null, aNombreDeId: 1,
  evento: { origen: 'entrega_programada' as const, ref: OT },
  direccion: 'Calle vieja de la ficha', estadoInicial: 'registrado' as const,
});
const acta = () => escrituras(ACTAS, 'insert')[0]!.valores as Record<string, unknown>;

describe('crearTramo copia la dirección al acta', () => {
  it('con `direccionEntrega`: dirección, municipio, indicaciones, `direccion_id`, contacto y teléfono de la dirección', async () => {
    await crearTramo(tx, { ...entrega(), direccionEntrega: RESUELTA }, CTX);
    expect(acta()).toMatchObject({
      direccionEntrega: CAMPOS_DIR.direccion, direccionMunicipio: 'Loma Verde', direccionIndicaciones: 'Recepción del piso 5',
      direccionId: DIR, contactoNombre: 'Laura Demo', contactoTelefono: '3000000101',
      contactoDocumento: '900123', // no cambia
    });
  });

  it('la dirección sin contacto → el nombre de la compañía, como en N1; teléfono null', async () => {
    const sinContacto = { direccionId: null, direccion: 'Carrera 7 # 1-2', municipio: 'Loma Verde', indicaciones: null, contactoNombre: null, contactoTelefono: null };
    await crearTramo(tx, { ...entrega(), direccionEntrega: sinContacto }, CTX);
    expect(acta()).toMatchObject({
      direccionEntrega: 'Carrera 7 # 1-2', direccionId: null, contactoNombre: 'ACME S.A.S.', contactoTelefono: null, contactoDocumento: '900123',
    });
  });

  it('sin `direccionEntrega`: el acta EXACTAMENTE como en N1 (ninguna columna nueva en el INSERT)', async () => {
    await crearTramo(tx, entrega(), CTX);
    const a = acta();
    expect(a).toMatchObject({ direccionEntrega: 'Calle vieja de la ficha', contactoNombre: 'ACME S.A.S.', contactoDocumento: '900123' });
    for (const nueva of ['direccionMunicipio', 'direccionIndicaciones', 'direccionId', 'contactoTelefono']) expect(a).not.toHaveProperty(nueva);
  });
});

describe('Zod de `DireccionEntregaCuerpo`', () => {
  const ok = (v: unknown) => direccionEntregaCuerpoSchema.safeParse(v);
  const primero = (v: unknown) => { const r = ok(v); return r.success ? null : { campo: r.error.issues[0]!.path.join('.'), error: r.error.issues[0]!.message }; };

  it('las tres formas', () => {
    expect(ok(null)).toMatchObject({ success: true, data: null });
    expect(ok({ direccionId: DIR })).toMatchObject({ success: true, data: { direccionId: DIR } });
    expect(ok({ libre: { direccion: 'Calle 1', municipio: 'Loma Verde' }, guardar: false }))
      .toMatchObject({ success: true, data: { libre: { direccion: 'Calle 1', municipio: 'Loma Verde' }, guardar: false } });
    expect(ok({ libre: { direccion: 'Calle 1', municipio: 'Loma Verde', alias: 'Bodega' }, guardar: true }).success).toBe(true);
  });

  it('cada error dice qué falta (P1: alias obligatorio con `guardar: true`)', () => {
    expect(primero({ libre: { direccion: 'Calle 1', municipio: 'Loma Verde' }, guardar: true }))
      .toEqual({ campo: 'libre.alias', error: 'El alias es obligatorio para guardar la dirección' });
    expect(primero({ direccionId: DIR, libre: { direccion: 'Calle 1', municipio: 'X' }, guardar: false })?.error).toMatch(/no las dos/);
    expect(primero({})?.campo).toBe('direccionId');
    expect(primero({ direccionId: 'no-es-uuid' })).toEqual({ campo: 'direccionId', error: 'La dirección elegida no es válida' });
    expect(primero({ direccionId: DIR, guardar: true })?.campo).toBe('guardar');
    expect(primero({ libre: { direccion: 'Calle 1', municipio: 'X' } })?.campo).toBe('guardar');
    expect(primero({ libre: { direccion: ' ', municipio: 'X' }, guardar: false })?.campo).toBe('libre.direccion');
    expect(primero({ libre: { direccion: 'Calle 1', municipio: 'X', contactoTelefono: 'abc' }, guardar: false })?.campo).toBe('libre.contactoTelefono');
    expect(primero({ direccionId: DIR, extra: 1 })).not.toBeNull();
  });
});
