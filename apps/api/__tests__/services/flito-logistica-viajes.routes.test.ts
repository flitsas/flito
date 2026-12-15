// HU #12619 — rutas de los viajes adicionales de logística (AC2, AC3, AC5, AC6, AC7, AC8, AC9, AC10, AC11, AC13).
//
// Calco de finanzas-servicios-adicionales.routes.test.ts: `db`, `audit`, intentos denegados, redis y
// `tarifaDe` mockeados; `testToken` registra al usuario con las funciones que la foto
// (`inventario.generado.ts`) reparte a su rol, así que el 200/201/204 del admin y el 403 de TODOS los
// demás salen del MOTOR, no de un stub. `db.transaction` ejecuta el callback con un `tx` propio.
//
// Épica #15055, B3 (ADR-0065, R1–R8, R11): el cuerpo con causal y gestor, el `codigo` y el mensaje de cada 400 y 422, la
// `Idempotency-Key` y lo que no ve un usuario de compañía.
//
// Mutantes: cambiar `exigirFuncion('…quitar')` por `…registrar` en el DELETE → cae la paridad
// (fixture ≠ código, permisos-catalogo.test.ts); quitar el `audit` → 0 llamadas; aceptar `valor` en
// `inicial` → cae «inicial con valor → 400»; quitar el 404 del uuid → 500/22P02 en vez de 404.
process.env.TZ = 'UTC';

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import type { ViajeLogistica, ViajesLogisticaDeTramite } from '@operaciones/shared-types';
import { chain } from '../helpers/db.js';
import { testToken, type TestRole } from '../helpers/auth.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const deleteMock = vi.fn();
const transactionMock = vi.fn();
const txSelect = vi.fn();
const txInsert = vi.fn();
const txDelete = vi.fn();
const tx = { select: txSelect, insert: txInsert, delete: txDelete };

vi.mock('../../src/db/client.js', () => ({
  db: {
    select: selectMock, insert: insertMock, update: vi.fn(), delete: deleteMock, transaction: transactionMock,
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));

const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));

const intentoDenegadoMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/historial/permisos-intentos-denegados.js', () => ({
  registrarIntentoDenegado: intentoDenegadoMock,
  ventanaActual: () => new Date(),
  VENTANA_DEDUP_MS: 3_600_000,
}));

vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null,
  closeRedis: vi.fn().mockResolvedValue(undefined),
  redisHealthy: vi.fn().mockResolvedValue(false),
}));

// El alcance de las FILAS se prueba aparte (flito-logistica.alcance.test.ts); aquí, con un enlace de compañía, pasa de largo.
vi.mock('../../src/modules/flito-logistica/flito-logistica.alcance.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()), enAlcanceLogistica: async () => true, exigirPropioLogistica: async () => {},
}));

const tarifaDeMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({ tarifaDe: tarifaDeMock }));

const TRAMITE = '7d2f4a10-0b1c-4d2e-9f30-a1b2c3d4e5f6';
const VIAJE = 'c0ffee00-1111-4222-8333-444455556666';
const T0 = new Date('2026-09-16T15:00:00.000Z');
const BASE = `/api/flito/logistica/tramites/${TRAMITE}/viajes`;
const FILA_TRAMITE = { id: TRAMITE, idFlit: 'FLIT-0001' };
const CTX_GESTIONA = { id: TRAMITE, idFlit: 'FLIT-0001', companiaId: 12, logisticaAutogestionable: false, excepcionViva: false };
const CTX_AUTOGESTIONA = { ...CTX_GESTIONA, logisticaAutogestionable: true };
const CTX_CON_EXCEPCION = { ...CTX_AUTOGESTIONA, excepcionViva: true };
const CAUSAL = 'ca05a100-1111-4222-8333-444455556666';
const PROVEEDOR = 'b0b0b0b0-1111-4222-8333-444455556666';
/** Un viaje de antes de B3 (ADR-0065): «Sin registrar». */
const SIN_GESTOR = { gestor: null, proveedorId: null, proveedorNombre: null, transportadora: null };
const FILA_VIEJA = {
  id: VIAJE, numero: 2, modo: 'inicial', valor: '45000.00', tarifaVigente: '45000.00', motivo: 'devolucion',
  motivoId: null, motivoNombreCatalogo: null, motivoDetalle: null, ...SIN_GESTOR, registradoPorId: 7, registradoPorNombre: 'Ana Pérez', registradoEn: T0,
};
const DEL_PROVEEDOR = { gestor: 'proveedor', proveedorId: PROVEEDOR, proveedorNombre: 'Mensajería Demo', transportadora: null };
const FILA_VIAJE = { ...FILA_VIEJA, motivo: null, motivoId: CAUSAL, motivoNombreCatalogo: 'Segunda visita', ...DEL_PROVEEDOR };
const TARIFA_45 = { valor: 45000, origen: 'generica' };
const SIN_TARIFA = { valor: null, origen: 'no_configurada' };
const INICIAL = { modo: 'inicial', motivoId: CAUSAL, gestor: 'proveedor', proveedorId: PROVEEDOR };
const MANUAL = { ...INICIAL, modo: 'manual', valor: 62000 };
/** El cuerpo sin esos campos. */
const sin = (cuerpo: Record<string, unknown>, ...campos: string[]) => Object.fromEntries(Object.entries(cuerpo).filter(([k]) => !campos.includes(k)));
const ROLES_SIN_FUNCION: TestRole[] = ['financiera', 'auditor', 'mensajero', 'cliente', 'gestor_impuestos', 'transito', 'proveedor'];

beforeEach(() => {
  for (const m of [selectMock, insertMock, deleteMock, transactionMock, txSelect, txInsert, txDelete, tarifaDeMock]) m.mockReset();
  auditMock.mockClear();
  intentoDenegadoMock.mockClear();
  transactionMock.mockImplementation(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  tarifaDeMock.mockResolvedValue(TARIFA_45);
});

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-logistica/flito-logistica-viajes.routes.js');
  const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
  app.use('/api/flito/logistica', conAlcance('logistica', router)); // como en app.ts: sin él, un usuario con enlace no llega a la ruta
  return app;
}

const auth = async (role: TestRole, sub = 7) => `Bearer ${await testToken({ sub, username: 'u', role })}`;
/** Un usuario de compañía, distinto en cada llamada (la sesión se memoriza por usuario); su compañía es la primera lectura. */
let subCompania = 8800;
const authCompania = async (...funciones: string[]) => {
  selectMock.mockReturnValueOnce(chain([{ c: 12, p: null }]));
  return `Bearer ${await testToken({ sub: subCompania++, username: 'u', role: 'rol_compania' as never, tipoEnlace: 'compania', funciones })}`;
};

/** Grabador de `values()` para el INSERT de la transacción. */
function grabando(rows: unknown[], sobre: { values?: unknown }) {
  const c = chain(rows) as unknown as Record<string, (a: unknown) => unknown>;
  c.values = (a: unknown) => { sobre.values = a; return c; };
  return c;
}

/** El GET: contexto, liquidación (vacía), proveedor sugerido, envío externo y viajes. */
function armarGet(o: { ctx?: unknown; liquidacion?: unknown[]; sugerido?: unknown[]; envio?: unknown[]; viajes?: unknown[] } = {}) {
  selectMock.mockReturnValueOnce(chain([o.ctx ?? CTX_GESTIONA])).mockReturnValueOnce(chain(o.liquidacion ?? []))
    .mockReturnValueOnce(chain(o.sugerido ?? [])).mockReturnValueOnce(chain(o.envio ?? []));
  if (o.viajes !== undefined) selectMock.mockReturnValueOnce(chain(o.viajes));
}
/**
 * La transacción del POST: compañía (FOR SHARE), trámite (FOR UPDATE), [clave], liquidación, contexto, causal, [proveedor y
 * su perfil], MAX y la relectura; y el INSERT, con lo que escribe. Devuelve lo escrito.
 */
function armarPost(o: {
  clave?: boolean; previa?: unknown[]; liquidacion?: unknown[]; ctx?: unknown; causal?: unknown[]; padre?: unknown[]; tercero?: boolean; fila?: unknown;
} = {}): { values?: unknown } {
  const lecturas: unknown[][] = [
    [{ id: 12, proveedorId: PROVEEDOR }], [FILA_TRAMITE], ...(o.clave ? [o.previa ?? []] : []), o.liquidacion ?? [], [o.ctx ?? CTX_GESTIONA],
    o.causal ?? [{ exigeDetalle: false }], ...(o.tercero ? [] : [o.padre ?? [{ nombre: 'Mensajería Demo', activo: true }], [{ id: PROVEEDOR }]]),
    [{ siguiente: 2 }], [o.fila ?? FILA_VIAJE],
  ];
  for (const filas of lecturas) txSelect.mockReturnValueOnce(chain(filas));
  const grabado: { values?: unknown } = {};
  txInsert.mockReturnValueOnce(grabando([{ id: VIAJE }], grabado)).mockReturnValueOnce(chain([]));
  return grabado;
}
/** tx.select del DELETE: trámite (FOR UPDATE), liquidación. */
function armarDelete(liquidacion: unknown[] = []) {
  txSelect.mockReturnValueOnce(chain([FILA_TRAMITE])).mockReturnValueOnce(chain(liquidacion));
}

describe('AC11 — acceso por función: admin las tres; ningún otro rol; 403 sin tocar la base', () => {
  it('sin token → 401 en los tres', async () => {
    const app = await buildApp();
    expect((await request(app).get(BASE)).status).toBe(401);
    expect((await request(app).post(BASE).send(INICIAL)).status).toBe(401);
    expect((await request(app).delete(`${BASE}/${VIAJE}`)).status).toBe(401);
  });

  it('admin → GET 200 (no-store), POST 201 y DELETE 204', async () => {
    const app = await buildApp();
    armarGet({ viajes: [FILA_VIAJE] });
    const g = await request(app).get(BASE).set('Authorization', await auth('admin'));
    expect(g.status).toBe(200);
    expect(g.headers['cache-control']).toBe('no-store');
    armarPost();
    expect((await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL)).status).toBe(201);
    armarDelete();
    txDelete.mockReturnValueOnce(chain([{ numero: 2, modo: 'inicial', valor: '45000.00' }]));
    expect((await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin'))).status).toBe(204);
  });

  for (const rol of ROLES_SIN_FUNCION) {
    it(`${rol} → 403 en los tres, sin tocar la base (el reparto de la 0199 es solo admin)`, async () => {
      const app = await buildApp();
      expect((await request(app).get(BASE).set('Authorization', await auth(rol))).status).toBe(403);
      expect((await request(app).post(BASE).set('Authorization', await auth(rol)).send(INICIAL)).status).toBe(403);
      expect((await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth(rol))).status).toBe(403);
      expect(selectMock).not.toHaveBeenCalled();
      expect(transactionMock).not.toHaveBeenCalled();
      expect(auditMock).not.toHaveBeenCalled();
    });
  }
});

describe('ADR-0065 — GET /viajes/opciones: las causales y los proveedores del registro', () => {
  const OPCIONES = '/api/flito/logistica/viajes/opciones';

  it('admin → 200 no-store con `{ causales, proveedores }`', async () => {
    const causales = [{ id: 'm-1', nombre: 'Devolución', exigeDetalle: false }, { id: 'm-2', nombre: 'Otro', exigeDetalle: true }];
    const proveedores = [{ id: 'p-1', nombre: 'Mensajería Demo' }];
    selectMock.mockReturnValueOnce(chain(causales)).mockReturnValueOnce(chain(proveedores));
    const r = await request(await buildApp()).get(OPCIONES).set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toEqual({ causales, proveedores });
  });

  it('sin token → 401; sin la función → 403 sin leer nada', async () => {
    const app = await buildApp();
    expect((await request(app).get(OPCIONES)).status).toBe(401);
    expect((await request(app).get(OPCIONES).set('Authorization', await auth('financiera'))).status).toBe(403);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it.each(['compania', 'proveedor'] as const)('enlace %s, con la función → 403 sin leer nada: la lista de proveedores no sale de FLITO', async (tipoEnlace) => {
    const token = await testToken({ sub: tipoEnlace === 'compania' ? 8701 : 8702, username: 'u', role: 'rol_con_enlace' as never, tipoEnlace, funciones: ['logistica.viajes.registrar'] });
    const r = await request(await buildApp()).get(OPCIONES).set('Authorization', `Bearer ${token}`);
    expect([r.status, r.body]).toEqual([403, { error: 'Sin permisos' }]);
    expect(selectMock).not.toHaveBeenCalled();
  });
});

describe('AC5 — GET: la forma exacta del contrato', () => {
  it('200 con las 11 claves: un viaje de antes de B3 sin gestor, uno nuevo con el suyo, el proveedor sugerido y el envío externo', async () => {
    armarGet({
      viajes: [FILA_VIEJA, { ...FILA_VIAJE, id: 'b', numero: 3, modo: 'manual', valor: '62000.00' }],
      sugerido: [{ id: PROVEEDOR, nombre: 'Mensajería Demo' }], envio: [{ medio: 'paqueteria', transportadora: 'Envíos del Sur', valor: '18500.00' }],
    });
    const app = await buildApp();
    const r = await request(app).get(BASE).set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    const cuerpo = r.body as ViajesLogisticaDeTramite;
    expect(cuerpo).toEqual({
      tramiteId: TRAMITE, idFlit: 'FLIT-0001', gestionaLogistica: true, liquidado: false, bloqueo: null, tarifaVigente: 45000,
      items: [
        { id: VIAJE, numero: 2, modo: 'inicial', valor: 45000, tarifaVigente: 45000, motivoId: null, motivoNombre: 'Devolución', motivoDetalle: null, ...SIN_GESTOR, registradoPorId: 7, registradoPorNombre: 'Ana Pérez', registradoEn: '2026-09-16T15:00:00.000Z' },
        { id: 'b', numero: 3, modo: 'manual', valor: 62000, tarifaVigente: 45000, motivoId: CAUSAL, motivoNombre: 'Segunda visita', motivoDetalle: null, ...DEL_PROVEEDOR, registradoPorId: 7, registradoPorNombre: 'Ana Pérez', registradoEn: '2026-09-16T15:00:00.000Z' },
      ],
      totalViajes: 3, totalAdicionales: 107000,
      proveedorSugerido: { id: PROVEEDOR, nombre: 'Mensajería Demo' }, envioExterno: { medio: 'paqueteria', transportadora: 'Envíos del Sur', valor: 18500 },
    });
  });

  it('un usuario de compañía ve el viaje y lo que se le cobra, pero no quién lo hizo, ni el proveedor sugerido, ni el envío externo', async () => {
    const sesion = await authCompania('logistica.viajes.ver');
    armarGet({
      viajes: [{ ...FILA_VIAJE, gestor: 'tercero', proveedorId: null, proveedorNombre: null, transportadora: 'Envíos del Sur' }],
      sugerido: [{ id: PROVEEDOR, nombre: 'Mensajería Demo' }], envio: [{ medio: 'paqueteria', transportadora: 'Envíos del Sur', valor: '18500.00' }],
    });
    const r = await request(await buildApp()).get(BASE).set('Authorization', sesion);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ proveedorSugerido: null, envioExterno: null, totalAdicionales: 45000 });
    expect(r.body.items[0]).toMatchObject({ valor: 45000, motivoNombre: 'Segunda visita', ...SIN_GESTOR, registradoPorNombre: null });
    expect(JSON.stringify(r.body)).not.toMatch(/Mensajería Demo|Envíos del Sur|Ana Pérez/);
  });

  it('cero viajes → items [], totalViajes 1, totalAdicionales 0; sin tarifa → tarifaVigente null (nunca 0)', async () => {
    tarifaDeMock.mockResolvedValue(SIN_TARIFA);
    armarGet({ viajes: [] });
    const app = await buildApp();
    const r = await request(app).get(BASE).set('Authorization', await auth('admin'));
    expect(r.body).toMatchObject({ items: [], totalViajes: 1, totalAdicionales: 0, tarifaVigente: null });
    expect(r.body.tarifaVigente).not.toBe(0);
  });

  it('AC8: compañía que autogestiona sin excepción → gestionaLogistica false, items [], totalViajes 0', async () => {
    armarGet({ ctx: CTX_AUTOGESTIONA });
    const app = await buildApp();
    const r = await request(app).get(BASE).set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ gestionaLogistica: false, items: [], totalViajes: 0, totalAdicionales: 0 });
  });

  it.each(['liquidado', 'facturado'])('con fila en flito_liquidaciones en «%s»: liquidado true y ese bloqueo (ADR-0065)', async (estado) => {
    armarGet({ liquidacion: [{ estado }], viajes: [] });
    const app = await buildApp();
    expect((await request(app).get(BASE).set('Authorization', await auth('admin'))).body).toMatchObject({ liquidado: true, bloqueo: estado });
  });
});

describe('AC2/AC3/AC9 — POST: inicial copia la tarifa, manual fija el precio', () => {
  it('inicial → 201 no-store con numero 2, valor = tarifaVigente = 45000; values() lleva el snapshot, la causal y el gestor; auditoría create sin PII', async () => {
    const grabado = armarPost();
    const app = await buildApp();
    const r = await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL);
    expect(r.status).toBe(201);
    expect(r.headers['cache-control']).toBe('no-store');
    const v = r.body as ViajeLogistica;
    expect(v).toMatchObject({
      id: VIAJE, numero: 2, modo: 'inicial', valor: 45000, tarifaVigente: 45000, motivoId: CAUSAL, motivoNombre: 'Segunda visita', ...DEL_PROVEEDOR, registradoPorNombre: 'Ana Pérez',
    });
    expect(grabado.values).toEqual({
      tramiteId: TRAMITE, numero: 2, modo: 'inicial', valor: '45000.00', tarifaVigente: '45000.00',
      motivoId: CAUSAL, motivoDetalle: null, gestor: 'proveedor', proveedorLogisticaId: PROVEEDOR, transportadora: null, registradoPorId: 7,
    });
    expect(tarifaDeMock).toHaveBeenCalledWith(12, 'logistica', null, null);
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]![1]).toEqual({
      action: 'create', resource: 'flito_tramite_viaje_logistica', resourceId: VIAJE,
      detail: 'Viaje adicional #2 (inicial, 45000) registrado en el trámite FLIT-0001',
    });
  });

  it('manual 62000 de un tercero, con detalle → 201; los textos van recortados y ninguno llega a la auditoría', async () => {
    const tercero = { gestor: 'tercero', proveedorId: null, proveedorNombre: null, transportadora: 'Envíos del Sur' };
    const grabado = armarPost({ tercero: true, fila: { ...FILA_VIAJE, modo: 'manual', valor: '62000.00', motivoDetalle: 'Portería cerrada', ...tercero } });
    const app = await buildApp();
    const r = await request(app).post(BASE).set('Authorization', await auth('admin'))
      .send({ modo: 'manual', valor: 62000, motivoId: CAUSAL, motivoDetalle: '  Portería cerrada  ', gestor: 'tercero', transportadora: '  Envíos del Sur ' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ modo: 'manual', valor: 62000, tarifaVigente: 45000, motivoDetalle: 'Portería cerrada', ...tercero });
    expect(grabado.values).toMatchObject({
      modo: 'manual', valor: '62000.00', tarifaVigente: '45000.00', motivoDetalle: 'Portería cerrada',
      gestor: 'tercero', proveedorLogisticaId: null, transportadora: 'Envíos del Sur',
    });
    expect(JSON.stringify(auditMock.mock.calls[0]![1])).not.toMatch(/Portería|Envíos/);
  });

  it.each([[0.01, '0.01'], [62000.55, '62000.55'], [1e9, '1000000000.00']])('manual valor %s → 201 (grabado %s)', async (valor, numeric) => {
    const grabado = armarPost({ fila: { ...FILA_VIAJE, modo: 'manual', valor: numeric } });
    const app = await buildApp();
    const r = await request(app).post(BASE).set('Authorization', await auth('admin')).send({ ...MANUAL, valor });
    expect(r.status).toBe(201);
    expect(grabado.values).toMatchObject({ valor: numeric });
  });

  it('manual sin tarifa configurada → 201 con tarifaVigente null', async () => {
    tarifaDeMock.mockResolvedValue(SIN_TARIFA);
    armarPost({ fila: { ...FILA_VIAJE, modo: 'manual', valor: '30000.00', tarifaVigente: null } });
    const app = await buildApp();
    const r = await request(app).post(BASE).set('Authorization', await auth('admin')).send({ ...MANUAL, valor: 30000 });
    expect(r.status).toBe(201);
    expect(r.body.tarifaVigente).toBeNull();
  });

  it.each([
    ['R3: inicial sin tarifa', 422, { error: 'La compañía no tiene tarifa de logística vigente; fija el precio a mano o configura la tarifa', codigo: 'TARIFA_LOGISTICA_NO_CONFIGURADA' }, {}, SIN_TARIFA],
    ['R4: inicial con la tarifa en cero', 422, { error: 'La tarifa de la compañía está en $0. Escriba el valor', codigo: 'TARIFA_EN_CERO' }, {}, { valor: 0, origen: 'generica' }],
    ['R5: causal que no se puede usar', 422, { error: 'La causal no está disponible. Elija otra', codigo: 'CAUSAL_NO_DISPONIBLE' }, { causal: [] }, TARIFA_45],
    ['R6: causal que pide texto, sin él', 400, { error: 'Escriba la causal', codigo: 'CAUSAL_REQUERIDA' }, { causal: [{ exigeDetalle: true }] }, TARIFA_45],
    ['R7: proveedor inactivo', 422, { error: 'El proveedor de logística no está disponible. Elija otro', codigo: 'PROVEEDOR_NO_DISPONIBLE' }, { padre: [{ nombre: 'X', activo: false }] }, TARIFA_45],
  ])('%s → %s con su mensaje y su código, sin INSERT ni auditoría', async (_n, status, cuerpo, o, tarifa) => {
    tarifaDeMock.mockResolvedValue(tarifa);
    armarPost(o);
    const app = await buildApp();
    const r = await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL);
    expect([r.status, r.body]).toEqual([status, cuerpo]);
    expect(txInsert).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('AC8: autogestiona sin excepción → 409 LOGISTICA_AUTOGESTIONADA; con excepción viva → 201', async () => {
    const app = await buildApp();
    armarPost({ ctx: CTX_AUTOGESTIONA });
    const r = await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL);
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: 'La logística de esta compañía la gestiona el cliente; FLITO no registra viajes', codigo: 'LOGISTICA_AUTOGESTIONADA' });
    expect(txInsert).not.toHaveBeenCalled();
    // El 409 salió sin consumir toda la cola: se vacía antes de armar el caso feliz.
    txSelect.mockReset(); txInsert.mockReset();
    armarPost({ ctx: CTX_CON_EXCEPCION });
    expect((await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL)).status).toBe(201);
  });

  it('un usuario de compañía que registra no recibe quién hizo el viaje ni el nombre de quien lo registró', async () => {
    armarPost();
    const r = await request(await buildApp()).post(BASE).set('Authorization', await authCompania('logistica.viajes.registrar')).send(INICIAL);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: VIAJE, valor: 45000, ...SIN_GESTOR, registradoPorNombre: null });
  });
});

describe('R11 — POST con `Idempotency-Key`', () => {
  it('la primera vez registra y audita; repetida devuelve el mismo 201 sin crear ni auditar otra vez', async () => {
    const app = await buildApp();
    const enviar = async () => request(app).post(BASE).set('Authorization', await auth('admin')).set('Idempotency-Key', '  k1 ').send(INICIAL);
    armarPost({ clave: true });
    const respuesta: { values?: unknown } = {};
    txInsert.mockReset();
    txInsert.mockReturnValueOnce(chain([{ id: VIAJE }])).mockReturnValueOnce(grabando([], respuesta));
    const primera = await enviar();
    expect(primera.status).toBe(201);
    // La clave lleva el usuario y el trámite: la misma en otro trámite, o de otra persona, no es la misma petición.
    expect(respuesta.values).toEqual({ idempotencyKey: `viaje:7:${TRAMITE}:k1`, status: 201, response: primera.body });

    txSelect.mockReset(); txInsert.mockReset(); auditMock.mockClear();
    armarPost({ clave: true, previa: [{ status: 201, response: primera.body }] });
    const segunda = await enviar();
    expect([segunda.status, segunda.body]).toEqual([201, primera.body]);
    expect(txInsert).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('una clave en blanco es como no mandarla', async () => {
    armarPost();
    const r = await request(await buildApp()).post(BASE).set('Authorization', await auth('admin')).set('Idempotency-Key', '   ').send(INICIAL);
    expect(r.status).toBe(201);
    expect(txInsert).toHaveBeenCalledTimes(1);
  });
});

describe('AC10 y R1, R2, R8 — 400 con `codigo`; nada llega a la base', () => {
  const enviar = async (body: unknown) => {
    const r = await request(await buildApp()).post(BASE).set('Authorization', await auth('admin')).send(body as object);
    expect(r.status).toBe(400);
    expect(transactionMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
    return r.body as { error: string; codigo: string };
  };

  const malFormados: [string, Record<string, unknown>, RegExp][] = [
    ['sin causal', sin(INICIAL, 'motivoId'), /motivoId es obligatorio/],
    ['causal que no es un id', { ...INICIAL, motivoId: 'devolucion' }, /motivoId no es un id válido/],
    ['el cuerpo de antes, con `motivo` por clave', { modo: 'inicial', motivo: 'devolucion' }, /gestor debe ser uno de: proveedor, tercero/],
    ['`motivo` de más (strict)', { ...INICIAL, motivo: 'devolucion' }, /motivo/],
    ['detalle en blanco', { ...INICIAL, motivoDetalle: '   ' }, /motivoDetalle no puede estar en blanco/],
    ['detalle de 301 caracteres', { ...INICIAL, motivoDetalle: 'x'.repeat(301) }, /motivoDetalle no puede superar 300 caracteres/],
    ['inicial con valor (strict)', { ...INICIAL, valor: 1000 }, /valor/],
    ['valor con 3 decimales', { ...MANUAL, valor: 10.005 }, /valor admite máximo 2 decimales/],
    ['valor que no cabe', { ...MANUAL, valor: 1e12 }, /valor supera el máximo/],
    ['sin modo', sin(INICIAL, 'modo'), /modo debe ser uno de: inicial, manual/],
    ['modo desconocido', { ...INICIAL, modo: 'gratis' }, /modo debe ser uno de: inicial, manual/],
    ['sin gestor', sin(INICIAL, 'gestor', 'proveedorId'), /gestor debe ser uno de: proveedor, tercero/],
    ['el gestor del masivo', { ...sin(INICIAL, 'proveedorId'), gestor: 'proveedor_de_la_compania' }, /gestor debe ser uno de: proveedor, tercero/],
    ['proveedor sin decir cuál', sin(INICIAL, 'proveedorId'), /proveedorId es obligatorio/],
    ['proveedor y transportadora a la vez (R8)', { ...INICIAL, transportadora: 'Envíos del Sur' }, /transportadora/],
    ['transportadora de 121 caracteres', { ...sin(INICIAL, 'proveedorId'), gestor: 'tercero', transportadora: 'x'.repeat(121) }, /transportadora no puede superar 120 caracteres/],
    ['falta el valor y además la causal', sin(MANUAL, 'valor', 'motivoId'), /valor es obligatorio.*motivoId es obligatorio|motivoId es obligatorio.*valor es obligatorio/],
  ];
  it.each(malFormados)('%s → DATOS_INVALIDOS, diciendo el campo y la regla', async (_n, body, patron) => {
    const { error, codigo } = await enviar(body);
    expect(codigo).toBe('DATOS_INVALIDOS');
    expect(error).toMatch(/^Datos inválidos: /);
    expect(error).toMatch(patron);
  });

  it.each([
    ['sin valor', sin(MANUAL, 'valor')], ['en cero', { ...MANUAL, valor: 0 }], ['negativo', { ...MANUAL, valor: -1 }],
    ['vacío', { ...MANUAL, valor: null }], ['como texto', { ...MANUAL, valor: '62000' }],
  ])('R2: manual %s → VALOR_REQUERIDO «Escriba el valor»', async (_n, body) => {
    expect(await enviar(body)).toEqual({ error: 'Escriba el valor', codigo: 'VALOR_REQUERIDO' });
  });

  it.each([['sin nombre', {}], ['en blanco', { transportadora: '   ' }]])('R8: tercero %s → TRANSPORTADORA_REQUERIDA', async (_n, o) => {
    expect(await enviar({ ...sin(INICIAL, 'proveedorId'), gestor: 'tercero', ...o }))
      .toEqual({ error: 'Escriba el nombre de la transportadora', codigo: 'TRANSPORTADORA_REQUERIDA' });
  });

  it('detalle de 300 y transportadora de 120 caracteres exactos → 201', async () => {
    armarPost({ tercero: true });
    const r = await request(await buildApp()).post(BASE).set('Authorization', await auth('admin'))
      .send({ modo: 'inicial', motivoId: CAUSAL, motivoDetalle: 'x'.repeat(300), gestor: 'tercero', transportadora: 'y'.repeat(120) });
    expect(r.status).toBe(201);
  });
});

describe('AC7 — trámite liquidado: 409 TRAMITE_LIQUIDADO en POST y DELETE, dentro de la transacción', () => {
  it('POST → 409 sin INSERT; DELETE → 409 sin DELETE; sin auditoría', async () => {
    const app = await buildApp();
    armarPost({ liquidacion: [{ id: 'liq-1' }] });
    const p = await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL);
    expect(p.status).toBe(409);
    expect(p.body).toEqual({ error: 'Reversa la liquidación para cambiar los viajes', codigo: 'TRAMITE_LIQUIDADO' });
    txSelect.mockReset();
    armarDelete([{ id: 'liq-1' }]);
    const d = await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin'));
    expect(d.status).toBe(409);
    expect(d.body.codigo).toBe('TRAMITE_LIQUIDADO');
    expect(txInsert).not.toHaveBeenCalled();
    expect(txDelete).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
    expect(transactionMock).toHaveBeenCalledTimes(2);
    expect(selectMock).not.toHaveBeenCalled();
  });
});

describe('AC6 — DELETE: 204 físico con auditoría; 404 VIAJE_NO_ENCONTRADO; sin PUT/PATCH', () => {
  it('204 y auditoría delete con número, modo y valor', async () => {
    armarDelete();
    txDelete.mockReturnValueOnce(chain([{ numero: 3, modo: 'manual', valor: '62000.00' }]));
    const app = await buildApp();
    const r = await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(204);
    expect(auditMock.mock.calls[0]![1]).toEqual({
      action: 'delete', resource: 'flito_tramite_viaje_logistica', resourceId: VIAJE,
      detail: 'Viaje adicional #3 (manual, 62000) quitado del trámite FLIT-0001',
    });
  });

  it('viaje inexistente o de otro trámite (cero filas) → 404 VIAJE_NO_ENCONTRADO sin auditoría', async () => {
    armarDelete();
    txDelete.mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const r = await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: 'El viaje no existe en este trámite', codigo: 'VIAJE_NO_ENCONTRADO' });
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('viajeId que no es uuid → 404 VIAJE_NO_ENCONTRADO sin abrir transacción', async () => {
    const app = await buildApp();
    const r = await request(app).delete(`${BASE}/no-es-uuid`).set('Authorization', await auth('admin'));
    expect(r.status).toBe(404);
    expect(r.body.codigo).toBe('VIAJE_NO_ENCONTRADO');
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('PUT y PATCH no existen (404 de Express)', async () => {
    const app = await buildApp();
    expect((await request(app).put(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin')).send({})).status).toBe(404);
    expect((await request(app).patch(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin')).send({})).status).toBe(404);
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe('AC13 — tramiteId inexistente o que no es uuid → 404 «El trámite no existe» en las tres', () => {
  it('no-uuid → 404 en GET/POST/DELETE sin tocar la base', async () => {
    const app = await buildApp();
    const base = '/api/flito/logistica/tramites/FLIT-0001/viajes';
    for (const r of [
      await request(app).get(base).set('Authorization', await auth('admin')),
      await request(app).post(base).set('Authorization', await auth('admin')).send(INICIAL),
      await request(app).delete(`${base}/${VIAJE}`).set('Authorization', await auth('admin')),
    ]) {
      expect(r.status).toBe(404);
      expect(r.body).toEqual({ error: 'El trámite no existe' });
    }
    expect(selectMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it('uuid inexistente → 404 en GET (sin fila de contexto), POST y DELETE (sin fila al bloquear)', async () => {
    const app = await buildApp();
    selectMock.mockReturnValueOnce(chain([]));
    expect((await request(app).get(BASE).set('Authorization', await auth('admin'))).body).toEqual({ error: 'El trámite no existe' });
    txSelect.mockReturnValueOnce(chain([])).mockReturnValueOnce(chain([]));
    expect((await request(app).post(BASE).set('Authorization', await auth('admin')).send(INICIAL)).status).toBe(404);
    txSelect.mockReturnValueOnce(chain([]));
    expect((await request(app).delete(`${BASE}/${VIAJE}`).set('Authorization', await auth('admin'))).status).toBe(404);
    expect(auditMock).not.toHaveBeenCalled();
  });
});
