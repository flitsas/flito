// Épica #15021 (bloque 4; diseño §7.4 y §8; UX `docs/ux/logistica-direcciones-15021.md` §13) — la libreta de direcciones
// de entrega por HTTP, con el servicio real: guardas por enlace y función, alcance del proveedor (404 en lectura, 403 en
// escritura), 409 de alias y de tope, cambio de predeterminada, desactivar la predeterminada (P3), `ficha` (P6), Zod,
// `audit()` sin PII y el registro de la lectura en `pii_access_log`.
//
// Doble de BD por TABLA: cada `select().from(tabla)` saca la siguiente respuesta de la cola de ESA tabla, así la lectura
// de `users` (sesión y alcance del proveedor) no descuadra el orden. Las escrituras quedan registradas en orden con su
// WHERE. Los CHECK y los únicos parciales de verdad van en `db/flito-logistica.direcciones.pg.test.ts`.
import 'express-async-errors';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { conAlcance } from '../helpers/frontera.js';
import { testToken } from '../helpers/auth.js';

const h = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => unknown;
  const nombre = (t: unknown) => (t as Record<symbol, string>)[Symbol.for('drizzle:Name')];
  const estado = {
    lecturas: {} as Record<string, unknown[][]>,
    retornos: {} as Record<string, unknown[][]>,
    wheres: {} as Record<string, unknown[]>,
    escrituras: [] as Array<{ op: 'insert' | 'update'; tabla: string; valores: Record<string, unknown>; where?: unknown }>,
    executes: [] as unknown[],
    errorInsert: null as unknown,
    proveedor: '15021000-0000-4000-8000-0000000000b4',
  };
  /** Cadena thenable de drizzle; `alWhere` recibe la condición. */
  const cadena = (valor: Promise<unknown>, alWhere?: (w: unknown) => void) => {
    const c: Record<string, unknown> = {};
    for (const m of ['from', 'leftJoin', 'innerJoin', 'limit', 'offset', 'orderBy', 'groupBy', 'returning', 'for', 'onConflictDoNothing']) c[m] = () => c;
    c.where = (w: unknown) => { alWhere?.(w); return c; };
    c.then = (ok: Fn, ko: Fn) => valor.then(ok, ko);
    c.catch = (ko: Fn) => valor.catch(ko);
    c.finally = (f: () => void) => valor.finally(f);
    return c;
  };
  const sacar = (m: Record<string, unknown[][]>, t: string) => m[t]?.shift() ?? [];
  const tx = {
    select: vi.fn(() => ({
      from: (tabla: unknown) => {
        const t = nombre(tabla);
        // `users`: la sesión (authMiddleware) y el alcance del proveedor (alcanceDeUsuario).
        const filas = t === 'users' ? [{ s: null, deletedAt: null, c: null, p: estado.proveedor }] : sacar(estado.lecturas, t);
        return cadena(Promise.resolve(filas), (w) => { (estado.wheres[t] ??= []).push(w); });
      },
    })),
    insert: vi.fn((tabla: unknown) => ({
      values: (valores: Record<string, unknown>) => {
        const t = nombre(tabla);
        estado.escrituras.push({ op: 'insert', tabla: t, valores });
        return cadena(estado.errorInsert ? Promise.reject(estado.errorInsert) : Promise.resolve(sacar(estado.retornos, t)));
      },
    })),
    update: vi.fn((tabla: unknown) => ({
      set: (valores: Record<string, unknown>) => {
        const t = nombre(tabla);
        const op: { op: 'update'; tabla: string; valores: Record<string, unknown>; where?: unknown } = { op: 'update', tabla: t, valores };
        estado.escrituras.push(op);
        return cadena(Promise.resolve(sacar(estado.retornos, t)), (w) => { op.where = w; });
      },
    })),
    execute: vi.fn(async (q: unknown) => { estado.executes.push(q); return []; }),
  };
  return { estado, tx, transaction: vi.fn(async (fn: (t: unknown) => unknown) => fn(tx)), auditMock: vi.fn(), piiMock: vi.fn() };
});

vi.mock('../../src/db/client.js', () => ({
  db: { select: h.tx.select, insert: h.tx.insert, update: h.tx.update, execute: h.tx.execute, delete: vi.fn(), transaction: h.transaction },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: h.auditMock }));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.piiMock }));
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: vi.fn().mockResolvedValue(undefined), ventanaActual: () => new Date(), VENTANA_DEDUP_MS: 3_600_000,
}));

const { default: direccionesRoutes } = await import('../../src/modules/flito-logistica/flito-logistica-direcciones.routes.js');
const { errorHandler } = await import('../../src/shared/middleware/errorHandler.js');

const BASE = '/api/flito/logistica/direcciones';
const VER = 'logistica.direcciones.ver';
const GESTIONAR = 'logistica.direcciones.gestionar';
const ID = '15021000-0000-4000-8000-0000000000d1';
const OTRA = '15021000-0000-4000-8000-0000000000d2';
const D = 'flito_cliente_direcciones';
const DIALECTO = new PgDialect();
const render = (w: unknown) => DIALECTO.sqlToQuery(w as SQL);

const FILA = {
  id: ID, companiaId: 5, alias: 'Sede principal', direccion: 'Calle 10 # 43-20, oficina 501', municipio: 'Loma Verde',
  indicaciones: 'Recepción del piso 5', contactoNombre: 'Laura Demo', contactoTelefono: '3000000101',
  predeterminada: true, activa: true, actualizadoEn: new Date('2026-12-13T15:00:00Z'),
};
const CUERPO = {
  alias: 'Sede principal', direccion: 'Calle 10 # 43-20, oficina 501', municipio: 'Loma Verde',
  indicaciones: 'Recepción del piso 5', contactoNombre: 'Laura Demo', contactoTelefono: '300 000 0101',
};
const PII = [FILA.direccion, FILA.contactoNombre, FILA.contactoTelefono, 'Recepción'];

type Quien = 'admin' | 'proveedor' | 'compania' | 'sinFuncion' | 'soloVer';
const app = express();
app.use(express.json());
app.use(BASE, conAlcance('logistica', direccionesRoutes));
app.use(errorHandler);

const tokens = new Map<Quien, string>();
async function token(quien: Quien): Promise<string> {
  if (!tokens.has(quien)) {
    const opts = {
      admin: { role: 'admin', sub: 1, funciones: [VER, GESTIONAR] },
      proveedor: { role: 'proveedor_x', sub: 77, tipoEnlace: 'proveedor', flitoProveedorId: h.estado.proveedor, funciones: [VER, GESTIONAR] },
      compania: { role: 'cliente', sub: 88, tipoEnlace: 'compania', funciones: [VER, GESTIONAR] },
      sinFuncion: { role: 'auditor', sub: 2 },
      soloVer: { role: 'auditor', sub: 3, funciones: [VER] },
    }[quien];
    tokens.set(quien, await testToken(opts as never));
  }
  return tokens.get(quien)!;
}

type Ruta = readonly ['get' | 'post' | 'patch', string, object?];
async function llamar(quien: Quien, [metodo, ruta, cuerpo]: Ruta) {
  const r = request(app)[metodo](`${BASE}${ruta}`).set('Authorization', `Bearer ${await token(quien)}`);
  return cuerpo === undefined ? r : r.send(cuerpo);
}

const LECTURAS: Ruta[] = [['get', '/companias'], ['get', '/companias/5']];
const ESCRITURAS: Ruta[] = [
  ['post', '/companias/5', CUERPO], ['patch', `/${ID}`, { alias: 'Bodega' }],
  ['post', `/${ID}/predeterminada`], ['post', `/${ID}/desactivar`],
];

const leer = (tabla: string, ...respuestas: unknown[][]) => { (h.estado.lecturas[tabla] ??= []).push(...respuestas); };
const devolver = (tabla: string, ...respuestas: unknown[][]) => { (h.estado.retornos[tabla] ??= []).push(...respuestas); };
const escrituras = (op?: 'insert' | 'update') => h.estado.escrituras.filter((e) => e.tabla === D && (!op || e.op === op));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h.estado, { lecturas: {}, retornos: {}, wheres: {}, escrituras: [], executes: [], errorInsert: null });
  h.auditMock.mockResolvedValue(undefined);
  h.piiMock.mockResolvedValue(undefined);
});

describe('guardas (§7.4 y §8)', () => {
  it('el enlace compañía no entra a ninguna ruta (soloSinEnlaceOProveedor): 403 sin tocar la libreta', async () => {
    for (const ruta of [...LECTURAS, ...ESCRITURAS]) {
      const r = await llamar('compania', ruta);
      expect(r.status, `${ruta[0]} ${ruta[1]}`).toBe(403);
    }
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.estado.escrituras).toEqual([]);
  });

  it('sin la función: 403 que nombra `ver` en la lectura y `gestionar` en la escritura', async () => {
    for (const ruta of LECTURAS) {
      const r = await llamar('sinFuncion', ruta);
      expect(r.status).toBe(403);
      expect(r.body.funcion).toBe(VER);
    }
    for (const ruta of ESCRITURAS) {
      const r = await llamar('soloVer', ruta);
      expect(r.status, `${ruta[0]} ${ruta[1]}`).toBe(403);
      expect(r.body.funcion).toBe(GESTIONAR);
    }
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('con `ver` solo, la libreta se lee', async () => {
    leer('clients', [{ id: 5, address: null, city: null }]);
    leer(D, []);
    const r = await llamar('soloVer', ['get', '/companias/5']);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ direcciones: [], ficha: null, soloLectura: false });
  });
});

describe('GET /companias (P4) y alcance del proveedor', () => {
  it('Operaciones: las compañías gestionadas y vigentes, sin filtro de proveedor; registra la lectura del nombre', async () => {
    leer('clients', [{ id: 5, nombre: 'ACME' }, { id: 9, nombre: 'Beta' }]);
    const r = await llamar('admin', ['get', '/companias']);
    expect(r.status).toBe(200);
    expect(r.body).toEqual([{ id: 5, nombre: 'ACME' }, { id: 9, nombre: 'Beta' }]);
    expect(r.headers['cache-control']).toBe('no-store');
    const q = render(h.estado.wheres.clients![0]);
    expect(q.sql).toContain('"logistica_autogestionable"');
    expect(q.sql).toContain('"deleted_at" is null');
    expect(q.sql).not.toContain('flito_proveedor_logistica_id');
    expect(h.piiMock).toHaveBeenCalledOnce();
    expect(h.piiMock.mock.calls[0]![1]).toMatchObject({ resourceTipo: 'client', accion: 'search', camposAccedidos: ['name'] });
  });

  it('proveedor: solo las compañías cuya logística presta (su id EN EL WHERE)', async () => {
    leer('clients', [{ id: 5, nombre: 'ACME' }]);
    const r = await llamar('proveedor', ['get', '/companias']);
    expect(r.status).toBe(200);
    const q = render(h.estado.wheres.clients![0]);
    expect(q.sql).toContain('"flito_proveedor_logistica_id" = $');
    expect(q.params).toContain(h.estado.proveedor);
  });

  it('proveedor, compañía ajena: 404 en lectura (sin leer la libreta)', async () => {
    leer('clients', []);
    const r = await llamar('proveedor', ['get', '/companias/5']);
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: 'Compañía no encontrada', codigo: 'COMPANIA_NO_ENCONTRADA' });
    expect(h.estado.wheres[D]).toBeUndefined();
    expect(render(h.estado.wheres.clients![0]).params).toContain(h.estado.proveedor);
  });

  it('proveedor, compañía ajena: 403 en escritura, sin oráculo y sin escribir', async () => {
    leer('clients', []);
    const r = await llamar('proveedor', ['post', '/companias/5', CUERPO]);
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: 'Sin permisos' });
    expect(escrituras()).toEqual([]);
  });

  it('proveedor, dirección ajena (o inexistente): 403 antes de abrir la transacción', async () => {
    leer(D, []); // `exigirPropioLogistica('direccion', …)`: la condición del proveedor no la alcanza.
    for (const ruta of ESCRITURAS.slice(1)) {
      const r = await llamar('proveedor', ruta);
      expect(r.status, `${ruta[0]} ${ruta[1]}`).toBe(403);
      leer(D, []);
    }
    expect(h.transaction).not.toHaveBeenCalled();
    const q = render(h.estado.wheres[D]![0]);
    expect(q.sql).toContain('c.flito_proveedor_logistica_id = $');
    expect(q.params).toContain(h.estado.proveedor);
  });

  it('proveedor, dirección propia: edita', async () => {
    leer(D, [{ id: ID }], [{ companiaId: 5, apagada: false }]);
    devolver(D, [{ ...FILA, contactoNombre: 'Pedro' }]);
    const r = await llamar('proveedor', ['patch', `/${ID}`, { contactoNombre: 'Pedro' }]);
    expect(r.status).toBe(200);
    expect(r.body.contactoNombre).toBe('Pedro');
  });
});

describe('R41 y R42 (ADR-0065) — la logística de la compañía está apagada', () => {
  const SOLO_LECTURA = {
    error: 'La logística de esta compañía está apagada: puede ver sus direcciones, pero no cambiarlas.', codigo: 'LIBRETA_SOLO_LECTURA',
  };
  /** La compañía 5 y su dirección, en lo que lee cada escritura. */
  const preparar = (quien: Quien, [, ruta]: Ruta, apagada: boolean) => {
    if (ruta.startsWith('/companias')) {
      leer('clients', [{ id: 5, apagada, address: null, city: null }]);
      leer(D, [{ activas: 0, hayPredeterminada: false, aliasTomado: false }]);
    } else {
      if (quien === 'proveedor') leer(D, [{ id: ID }]); // `exigirPropioLogistica`: es suya
      leer(D, [{ companiaId: 5, apagada }]);
    }
  };

  it.each(ESCRITURAS)('%s %s: al proveedor, 403 sin escribir ni auditar', async (...ruta) => {
    preparar('proveedor', ruta, true);
    const r = await llamar('proveedor', ruta);
    expect([r.status, r.body]).toEqual([403, SOLO_LECTURA]);
    expect(h.estado.executes).toEqual([]); // ni toma el candado de la libreta
    expect(h.estado.escrituras).toEqual([]);
    expect(h.auditMock).not.toHaveBeenCalled();
  });

  it.each(ESCRITURAS)('%s %s: Operaciones con la compañía apagada, y el proveedor con ella encendida, escriben como siempre', async (...ruta) => {
    for (const [quien, apagada] of [['admin', true], ['proveedor', false]] as const) {
      Object.assign(h.estado, { lecturas: {}, retornos: {}, escrituras: [] });
      preparar(quien, ruta, apagada);
      // Marcar la predeterminada quita antes la anterior: su retorno no se usa.
      devolver(D, ...(ruta[1].endsWith('/predeterminada') ? [[], [FILA]] : [[FILA]]));
      const r = await llamar(quien, ruta);
      expect(r.status, quien).toBe(ruta[1].startsWith('/companias') ? 201 : 200);
      expect(escrituras().length, quien).toBeGreaterThan(0);
    }
  });

  it('el GET lo dice en `soloLectura`: solo al proveedor, y solo con la compañía apagada', async () => {
    for (const [quien, apagada, soloLectura] of [['proveedor', true, true], ['proveedor', false, false], ['admin', true, false]] as const) {
      leer('clients', [{ id: 5, apagada, address: null, city: null }]);
      leer(D, [FILA]);
      const r = await llamar(quien, ['get', '/companias/5']);
      expect(r.status).toBe(200);
      expect(r.body.soloLectura, `${quien}, apagada: ${apagada}`).toBe(soloLectura);
      expect(r.body.direcciones).toHaveLength(1); // la sigue viendo
    }
  });
});

describe('GET /companias/:companiaId (P6)', () => {
  it('activas + ficha recortada; registra la libreta y la ficha en `pii_access_log` sin PII en el motivo', async () => {
    leer('clients', [{ id: 5, address: '  Carrera 7 # 1-2 ', city: ' Loma Verde ' }]);
    leer(D, [FILA, { ...FILA, id: OTRA, alias: 'Bodega', predeterminada: false, contactoNombre: null, contactoTelefono: null }]);
    const r = await llamar('admin', ['get', '/companias/5']);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.ficha).toEqual({ direccion: 'Carrera 7 # 1-2', municipio: 'Loma Verde' });
    expect(r.body.direcciones.map((d: { id: string }) => d.id)).toEqual([ID, OTRA]);
    expect(r.body.direcciones[0]).toEqual({ ...FILA, actualizadoEn: '2026-12-13T15:00:00.000Z' });
    // Solo activas de ESA compañía.
    const q = render(h.estado.wheres[D]![0]);
    expect(q.sql).toContain('"compania_id" = $');
    expect(q.sql).toContain('"activa" = $');
    expect(q.params).toEqual([5, true]);

    const llamadas = h.piiMock.mock.calls.map((c) => c[1] as Record<string, unknown>);
    expect(llamadas).toEqual([
      expect.objectContaining({
        resourceTipo: 'flito_cliente_direcciones', resourceId: 5, accion: 'read', motivo: 'filas=2',
        camposAccedidos: ['direccion', 'municipio', 'indicaciones', 'contacto_nombre', 'contacto_telefono'],
      }),
      expect.objectContaining({ resourceTipo: 'client', resourceId: 5, accion: 'read', camposAccedidos: ['address', 'city'] }),
    ]);
    for (const l of llamadas) for (const dato of PII) expect(JSON.stringify(l)).not.toContain(dato);
  });

  it('sin dirección en la ficha → `ficha: null`; libreta vacía → nada que registrar', async () => {
    leer('clients', [{ id: 5, address: '   ', city: 'Loma Verde' }]);
    leer(D, []);
    const r = await llamar('admin', ['get', '/companias/5']);
    expect(r.body).toEqual({ direcciones: [], ficha: null, soloLectura: false });
    expect(h.piiMock).not.toHaveBeenCalled();
  });

  it('compañía inexistente o id mal formado → 404', async () => {
    leer('clients', []);
    expect((await llamar('admin', ['get', '/companias/5'])).status).toBe(404);
    for (const malo of ['abc', '0', '-3', '1.5', '99999999999']) {
      const r = await llamar('admin', ['get', `/companias/${malo}`]);
      expect(r.status, malo).toBe(404);
      expect(r.body.codigo).toBe('COMPANIA_NO_ENCONTRADA');
    }
  });
});

describe('POST /companias/:companiaId', () => {
  /** `quitaAnterior`: antes del INSERT va el UPDATE que quita la predeterminada anterior (su retorno no se usa). */
  const alta = (estado: Record<string, unknown>, fila: Record<string, unknown> = FILA, quitaAnterior = false) => {
    leer('clients', [{ id: 5, address: null, city: null }]);
    leer(D, [{ activas: 0, hayPredeterminada: false, aliasTomado: false, ...estado }]);
    if (quitaAnterior) devolver(D, []);
    devolver(D, [fila]);
  };

  it('201: crea bajo el candado de la libreta; la primera queda predeterminada (D7); `audit()` sin PII', async () => {
    alta({});
    const r = await llamar('admin', ['post', '/companias/5', { ...CUERPO, indicaciones: '', contactoNombre: null }]);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: ID, alias: 'Sede principal', predeterminada: true });
    expect(escrituras('update')).toEqual([]);
    expect(escrituras('insert')[0]!.valores).toEqual({
      companiaId: 5, alias: 'Sede principal', direccion: CUERPO.direccion, municipio: 'Loma Verde', indicaciones: null,
      contactoNombre: null, contactoTelefono: '300 000 0101', predeterminada: true, activa: true, creadoPorId: 1,
    });
    expect(h.estado.executes).toHaveLength(1);
    const candado = render(h.estado.executes[0]);
    expect(candado.sql).toContain('pg_advisory_xact_lock');
    expect(candado.params).toEqual(['flito_cliente_direcciones:5']);
    expect(h.auditMock).toHaveBeenCalledOnce();
    const audit = h.auditMock.mock.calls[0]![1] as { resource: string; resourceId: string; detail: string };
    expect(audit).toMatchObject({ action: 'create', resource: 'flito_cliente_direcciones', resourceId: ID });
    expect(audit.detail).toContain('Sede principal');
    for (const dato of PII) expect(audit.detail).not.toContain(dato);
  });

  it('con predeterminada activa y sin marcar: entra sin marca y no toca la otra', async () => {
    alta({ activas: 3, hayPredeterminada: true }, { ...FILA, predeterminada: false });
    const r = await llamar('admin', ['post', '/companias/5', CUERPO]);
    expect(r.status).toBe(201);
    expect(escrituras('insert')[0]!.valores.predeterminada).toBe(false);
    expect(escrituras('update')).toEqual([]);
  });

  it('`predeterminada: true` (P5): quita la anterior ANTES de insertar, en la misma transacción', async () => {
    alta({ activas: 3, hayPredeterminada: true }, FILA, true);
    const r = await llamar('admin', ['post', '/companias/5', { ...CUERPO, predeterminada: true }]);
    expect(r.status).toBe(201);
    expect(escrituras().map((e) => e.op)).toEqual(['update', 'insert']);
    const [quitar] = escrituras('update');
    expect(quitar!.valores).toMatchObject({ predeterminada: false, actualizadoPorId: 1 });
    const q = render(quitar!.where);
    expect(q.sql).toContain('"predeterminada" = $');
    expect(q.params).toEqual([5, true]);
    expect(escrituras('insert')[0]!.valores.predeterminada).toBe(true);
    expect(h.transaction).toHaveBeenCalledOnce();
  });

  it('`predeterminada: false` sin ninguna marcada: la compañía sigue sin predeterminada', async () => {
    alta({}, { ...FILA, predeterminada: false });
    await llamar('admin', ['post', '/companias/5', { ...CUERPO, predeterminada: false }]);
    expect(escrituras('insert')[0]!.valores.predeterminada).toBe(false);
  });

  it('alias repetido entre las activas (sin distinguir mayúsculas) → 409 `DIRECCION_ALIAS_REPETIDO`, sin insertar', async () => {
    alta({ activas: 3, aliasTomado: true });
    const r = await llamar('admin', ['post', '/companias/5', { ...CUERPO, alias: 'SEDE PRINCIPAL' }]);
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: 'Ya hay una dirección activa con el alias «SEDE PRINCIPAL».', codigo: 'DIRECCION_ALIAS_REPETIDO' });
    expect(escrituras()).toEqual([]);
    expect(h.auditMock).not.toHaveBeenCalled();
  });

  it('50 activas → 409 `DIRECCIONES_TOPE` (código distinto del de alias), sin insertar', async () => {
    alta({ activas: 50, hayPredeterminada: true });
    const r = await llamar('admin', ['post', '/companias/5', CUERPO]);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('DIRECCIONES_TOPE');
    expect(escrituras()).toEqual([]);
  });

  it('carrera contra el único de alias (23505) → 409, nunca 500', async () => {
    alta({});
    h.estado.errorInsert = Object.assign(new Error('dup'), { code: '23505', constraint_name: 'uq_flito_cli_dir_alias' });
    const r = await llamar('admin', ['post', '/companias/5', CUERPO]);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('DIRECCION_ALIAS_REPETIDO');
  });

  it('compañía inexistente o eliminada (Operaciones) → 404', async () => {
    leer('clients', []);
    const r = await llamar('admin', ['post', '/companias/5', CUERPO]);
    expect(r.status).toBe(404);
    expect(r.body.codigo).toBe('COMPANIA_NO_ENCONTRADA');
    expect(escrituras()).toEqual([]);
  });
});

describe('Zod (400 `DATOS_INVALIDOS` con `campo`)', () => {
  const casos: Array<[string, Record<string, unknown>, string]> = [
    ['sin alias', { ...CUERPO, alias: undefined }, 'alias'],
    ['alias en blanco', { ...CUERPO, alias: '   ' }, 'alias'],
    ['alias de 81', { ...CUERPO, alias: 'a'.repeat(81) }, 'alias'],
    ['dirección de 301', { ...CUERPO, direccion: 'd'.repeat(301) }, 'direccion'],
    ['sin municipio', { ...CUERPO, municipio: undefined }, 'municipio'],
    ['indicaciones de 301', { ...CUERPO, indicaciones: 'i'.repeat(301) }, 'indicaciones'],
    ['contacto de 151', { ...CUERPO, contactoNombre: 'c'.repeat(151) }, 'contactoNombre'],
    ['teléfono con letras', { ...CUERPO, contactoTelefono: 'llamar a Laura' }, 'contactoTelefono'],
    ['teléfono sin dígitos', { ...CUERPO, contactoTelefono: '+ ( )' }, 'contactoTelefono'],
    ['teléfono de 31', { ...CUERPO, contactoTelefono: '3'.repeat(31) }, 'contactoTelefono'],
    ['predeterminada no booleana', { ...CUERPO, predeterminada: 'si' }, 'predeterminada'],
    ['campo desconocido', { ...CUERPO, companiaId: 9 }, ''],
  ];
  it.each(casos)('POST: %s', async (_n, cuerpo, campo) => {
    const r = await llamar('admin', ['post', '/companias/5', cuerpo]);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ codigo: 'DATOS_INVALIDOS', campo });
    expect(typeof r.body.error).toBe('string');
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('PATCH vacío o con un obligatorio en blanco → 400; los opcionales sí se vacían', async () => {
    let r = await llamar('admin', ['patch', `/${ID}`, {}]);
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('No hay datos para actualizar');
    r = await llamar('admin', ['patch', `/${ID}`, { direccion: '  ' }]);
    expect(r.body).toMatchObject({ codigo: 'DATOS_INVALIDOS', campo: 'direccion' });
    expect(h.transaction).not.toHaveBeenCalled();
  });
});

describe('PATCH /:id, predeterminada y desactivar', () => {
  it('PATCH parcial: solo lo que llega; `\'\'` vacía el teléfono; quién y cuándo', async () => {
    leer(D, [{ companiaId: 5 }], []);
    devolver(D, [{ ...FILA, alias: 'Bodega', contactoTelefono: null }]);
    const r = await llamar('admin', ['patch', `/${ID}`, { alias: 'Bodega', contactoTelefono: '' }]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ alias: 'Bodega', contactoTelefono: null });
    const [u] = escrituras('update');
    expect(Object.keys(u!.valores).sort()).toEqual(['actualizadoEn', 'actualizadoPorId', 'alias', 'contactoTelefono']);
    expect(u!.valores).toMatchObject({ alias: 'Bodega', contactoTelefono: null, actualizadoPorId: 1 });
    expect(render(u!.where).params).toEqual([ID, true]);
    expect(h.estado.executes).toHaveLength(1);
  });

  it('PATCH con un alias de otra activa → 409, sin escribir', async () => {
    leer(D, [{ companiaId: 5 }], [{ id: OTRA }]);
    const r = await llamar('admin', ['patch', `/${ID}`, { alias: 'bodega' }]);
    expect(r.status).toBe(409);
    expect(r.body.codigo).toBe('DIRECCION_ALIAS_REPETIDO');
    expect(escrituras()).toEqual([]);
  });

  it('POST /:id/predeterminada (P5): quita la anterior (salvo ella) y la marca, en la misma transacción', async () => {
    leer(D, [{ companiaId: 5 }]);
    devolver(D, [], [FILA]);
    const r = await llamar('admin', ['post', `/${ID}/predeterminada`]);
    expect(r.status).toBe(200);
    expect(r.body.predeterminada).toBe(true);
    const [quitar, marcar] = escrituras('update');
    expect(quitar!.valores).toMatchObject({ predeterminada: false });
    const q = render(quitar!.where);
    expect(q.sql).toContain('"id" <> $');
    expect(q.params).toEqual([5, true, ID]);
    expect(marcar!.valores).toMatchObject({ predeterminada: true, actualizadoPorId: 1 });
    expect(h.transaction).toHaveBeenCalledOnce();
  });

  it('desactivar la predeterminada (P3): UN UPDATE que la desactiva y le quita la marca y el contacto; nunca DELETE', async () => {
    leer(D, [{ companiaId: 5 }]);
    devolver(D, [{ ...FILA, activa: false, predeterminada: false }]);
    const r = await llamar('admin', ['post', `/${ID}/desactivar`]);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: ID, activa: false, predeterminada: false });
    expect(escrituras()).toHaveLength(1);
    expect(escrituras('update')[0]!.valores).toMatchObject({
      activa: false, predeterminada: false, contactoNombre: null, contactoTelefono: null, actualizadoPorId: 1,
    });
    const audit = h.auditMock.mock.calls[0]![1] as { action: string; detail: string };
    expect(audit.action).toBe('update');
    expect(audit.detail).toContain('desactivada');
  });

  it('inactiva o inexistente → 404 «ya no está» en las tres acciones; id mal formado ni consulta', async () => {
    for (const ruta of ESCRITURAS.slice(1)) {
      leer(D, []);
      const r = await llamar('admin', ruta);
      expect(r.status, `${ruta[0]} ${ruta[1]}`).toBe(404);
      expect(r.body).toEqual({ error: 'Esa dirección ya no está.', codigo: 'DIRECCION_NO_ENCONTRADA' });
    }
    h.estado.wheres = {};
    const r = await llamar('admin', ['post', '/no-es-uuid/desactivar']);
    expect(r.status).toBe(404);
    expect(h.estado.wheres[D]).toBeUndefined();
    expect(escrituras()).toEqual([]);
  });

  it('desactivada entre la lectura y el candado → 404 (el UPDATE no la encuentra)', async () => {
    leer(D, [{ companiaId: 5 }]);
    devolver(D, []);
    const r = await llamar('admin', ['post', `/${ID}/desactivar`]);
    expect(r.status).toBe(404);
  });
});
