// FLITO SOAT — contingencia (Feature #11150): envío a gestión de Operaciones (HU #11152), traspaso
// sobre un SOAT ya enviado (HU #11153) y frontera del proveedor ante la contingencia (HU #11154).
//
// Lo que se prueba aquí no es «se llamó a update», sino QUÉ se escribe: la diferencia entre los dos
// destinos de envío, y la de asumir frente a devolver, vive entera en el payload del `set` y en el
// motivo que va al historial. El helper `chain` no registra argumentos, así que estos tests
// envuelven el chain con un recorder para poder afirmar sobre el contenido.
//
// Los asserts negativos (`not.toHaveProperty`) importan tanto como los positivos: buena parte del
// contrato es lo que el traspaso NO toca — estado, fecha de envío, proveedor de origen.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { conAlcance } from '../helpers/frontera.js';

const selectMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();
// Bug #15126: la compuerta «solo Asignado» del envío se prueba en `flito-soat.fuera-de-asignado.test.ts`; aquí, por
// defecto, nada queda fuera (el chain de `tx.select` devuelve las mismas filas a toda lectura y no sirve de modelo).
const fueraMock = vi.fn();
vi.mock('../../src/modules/flito-soat/flito-soat-fuera-de-asignado.js', () => ({ separarSoatPorAsignado: fueraMock }));

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, update: updateMock, insert: vi.fn(), delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

beforeEach(async () => {
  selectMock.mockReset(); updateMock.mockReset(); transactionMock.mockReset();
  fueraMock.mockReset().mockImplementation(async (_e: unknown, ids: string[]) => ({ aptos: ids, fuera: new Set<string>() }));
  // La bitácora se afirma en AC1/AC2 (desde la HU #11913 es ella, y no la frase del historial,
  // quien guarda el uuid del proveedor): sin limpiarla, `.at(-1)` podría ser de otra prueba.
  const { audit } = await import('../../src/shared/middleware/audit.js');
  (audit as unknown as ReturnType<typeof vi.fn>).mockClear();
});

const SOAT_ID = '00000000-0000-0000-0000-000000000001';
const PROVEEDOR_ID = '00000000-0000-0000-0000-0000000000aa';
const USER_ID = 7;

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-soat/flito-soat.routes.js');
  app.use('/api/flito/soat', conAlcance('soat', router));
  return app;
}
const auth = async (role: string, funciones?: string[]) => `Bearer ${await testToken({ sub: USER_ID, username: 'ops@flitsas.com', role: role as never, funciones })}`;
/**
 * HU #12873 (pérdida aprobada, regla «todos»): el proveedor no tenía todo «Gestionar solicitudes» y pierde
 * rechazar; lo recupera si se le marca la acción. Los casos de frontera que rechazan la marcan.
 */
const CON_GESTIONAR = ['accion.soat.gestionar_solicitudes'];

/**
 * Monta la transacción del envío y devuelve lo que se escribió: los payloads de `update().set()` y
 * las filas de `insert().values()` (que es por donde pasa el historial de estados).
 */
function montarTx(filasBloqueadas: { id: string }[] = [{ id: SOAT_ID }], filaActualizada: unknown = { id: SOAT_ID }) {
  const sets: Record<string, unknown>[] = [];
  const inserts: unknown[] = [];

  const txSelect = vi.fn().mockReturnValue(chain(filasBloqueadas));
  // El chain del update resuelve a la fila actualizada: las rutas de traspaso hacen
  // `const [updated] = await ...returning()` y leen su `id`.
  const txUpdate = vi.fn(() => {
    const c = chain([filaActualizada]);
    return { ...c, set: (v: Record<string, unknown>) => { sets.push(v); return c; } };
  });
  const txInsert = vi.fn(() => {
    const c = chain([]);
    return { ...c, values: (v: unknown) => { inserts.push(v); return c; } };
  });

  transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) =>
    cb({ select: txSelect, update: txUpdate, insert: txInsert }));

  return { sets, inserts, txUpdate, txSelect };
}

/** Las filas de historial son el único insert del envío; se aplana porque va en lote. */
const historial = (inserts: unknown[]) => inserts.flat() as Array<Record<string, unknown>>;

describe('flito-soat — envío a gestión de Operaciones (HU #11152)', () => {
  it('AC1 — marca la contingencia, deja el SOAT sin proveedor y anota quién la asumió', async () => {
    const { sets, inserts, txUpdate } = montarTx();

    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID], gestionOperaciones: true });

    expect(r.status).toBe(200);
    expect(r.body.enviados).toEqual([SOAT_ID]);
    expect(txUpdate).toHaveBeenCalledTimes(1);

    expect(sets[0]).toMatchObject({
      estado: 'solicitado',
      gestionOperaciones: true,
      gestionOperacionesPorId: USER_ID,
      // Sin proveedor, y explícitamente a null: una reversa previa pudo dejar un resto.
      proveedorSoatId: null,
      proveedorSobrescrito: false,
      enviadoPorId: USER_ID,
    });
    expect(sets[0].gestionOperacionesEn).toBeInstanceOf(Date);

    expect(historial(inserts)[0]).toMatchObject({
      concepto: 'soat',
      registroId: SOAT_ID,
      estadoAnterior: 'pendiente',
      estadoNuevo: 'solicitado',
      motivo: 'Envío a gestión de Operaciones',
      usuarioId: USER_ID,
    });
  });

  it('AC2 — el envío con proveedor no queda marcado como contingencia', async () => {
    const { sets, inserts, txSelect } = montarTx();
    // HU #13959 (RN-PROV-5): la primera lectura del tx es el proveedor `FOR SHARE`; activo y vigente.
    txSelect.mockReturnValueOnce(chain([{ nombre: 'Gestora Andina', activo: true, deletedAt: null }]));

    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID], proveedorSoatId: PROVEEDOR_ID });

    expect(r.status).toBe(200);
    expect(sets[0]).toMatchObject({
      estado: 'solicitado',
      proveedorSoatId: PROVEEDOR_ID,
      proveedorSobrescrito: true,
    });
    // Ni siquiera se toca la columna: el default de la tabla ya es false.
    expect(sets[0]).not.toHaveProperty('gestionOperaciones');
    expect(historial(inserts)[0]).toMatchObject({ motivo: 'Envío al gestor' });
  });

  it('AC3 — sin destino → 400 y no se escribe nada', async () => {
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID] });

    expect(r.status).toBe(400);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC3 — con los dos destinos a la vez → 400 y no se escribe nada', async () => {
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID], proveedorSoatId: PROVEEDOR_ID, gestionOperaciones: true });

    expect(r.status).toBe(400);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC3 — `gestionOperaciones: false` no cuenta como destino', async () => {
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID], gestionOperaciones: false });

    expect(r.status).toBe(400);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  for (const rol of ['proveedor', 'gestor_impuestos', 'auditor']) {
    it(`AC4 — ${rol} no puede enviar a gestión de Operaciones → 403`, async () => {
      const { txUpdate } = montarTx();
      const r = await request(await buildApp()).post('/api/flito/soat/enviar')
        .set('Authorization', await auth(rol))
        .send({ ids: [SOAT_ID], gestionOperaciones: true });

      expect(r.status).toBe(403);
      expect(txUpdate).not.toHaveBeenCalled();
    });
  }

  it('AC6 — el envío sigue siendo un solo update sobre lo que el lock dejó pasar', async () => {
    // El segundo id no vuelve del SELECT ... FOR UPDATE SKIP LOCKED: otro usuario lo tenía.
    const otro = '00000000-0000-0000-0000-000000000002';
    const { sets, inserts, txUpdate } = montarTx([{ id: SOAT_ID }]);

    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID, otro], gestionOperaciones: true });

    expect(r.status).toBe(200);
    expect(r.body.enviados).toEqual([SOAT_ID]);
    expect(r.body.yaEnviados).toEqual([otro]);
    expect(txUpdate).toHaveBeenCalledTimes(1);
    // El historial cuenta lo que pasó, no lo que se intentó.
    expect(historial(inserts)).toHaveLength(1);
    // Y en ningún caso la fila queda con las dos formas de gestión.
    expect(sets[0].proveedorSoatId).toBeNull();
    expect(sets[0].gestionOperaciones).toBe(true);
  });

  it('Bug #15126 — un SOAT cuyos trámites ya no están en Asignado se omite del envío y se cuenta en `fueraDeAsignado`', async () => {
    const fuera = '00000000-0000-0000-0000-000000000002';
    const noBloqueado = '00000000-0000-0000-0000-000000000003';
    fueraMock.mockImplementation(async (_e: unknown, ids: string[]) => ({ aptos: ids.filter((i) => i !== fuera), fuera: new Set([fuera]) }));
    const { sets, inserts, txUpdate } = montarTx([{ id: SOAT_ID }, { id: fuera }]);

    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID, fuera, noBloqueado], gestionOperaciones: true });

    expect(r.status).toBe(200);
    expect(r.body.enviados).toEqual([SOAT_ID]);
    expect(r.body.fueraDeAsignado).toEqual([fuera]);
    // `yaEnviados` es solo lo que el lock no devolvió: lo omitido por estado no se cuenta dos veces.
    expect(r.body.yaEnviados).toEqual([noBloqueado]);
    // La compuerta mira SOLO lo que el lock dejó pasar (frontera y estado ya aplicados): sin oráculo de ids ajenos.
    expect(fueraMock).toHaveBeenCalledWith(expect.anything(), [SOAT_ID, fuera]);
    expect(txUpdate).toHaveBeenCalledTimes(1);
    expect(historial(inserts)).toHaveLength(1);
    expect(historial(inserts)[0]).toMatchObject({ registroId: SOAT_ID });
    expect(sets[0].gestionOperaciones).toBe(true);
  });

  it('Bug #15126 — si todo el lote está fuera de Asignado: sin UPDATE ni historial, todo en `fueraDeAsignado`', async () => {
    fueraMock.mockImplementation(async () => ({ aptos: [], fuera: new Set([SOAT_ID]) }));
    const { inserts, txUpdate } = montarTx([{ id: SOAT_ID }]);

    const r = await request(await buildApp()).post('/api/flito/soat/enviar')
      .set('Authorization', await auth('admin'))
      .send({ ids: [SOAT_ID], gestionOperaciones: true });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({ enviados: [], yaEnviados: [], fueraDeAsignado: [SOAT_ID] });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// HU #11153 — traspaso de gestión sobre un SOAT YA enviado: Operaciones lo asume, y se lo devuelve
// al proveedor cuando este puede retomarlo. Sin reversar el estado y sin perder de quién se retomó.

const PROVEEDOR_DESTINO = '00000000-0000-0000-0000-0000000000bb';

/** Fila de `flito_soat` tal como la lee el servicio antes de decidir. */
const soatEn = (over: Record<string, unknown> = {}) => ({
  id: SOAT_ID,
  estado: 'solicitado',
  gestionOperaciones: false,
  proveedorSoatId: PROVEEDOR_ID,
  enviadoEn: new Date('2026-07-01T10:00:00Z'),
  motivoRechazo: null,
  ...over,
});

const asumir = async (rol: string, body: unknown) =>
  request(await buildApp()).post(`/api/flito/soat/${SOAT_ID}/asumir-operaciones`)
    .set('Authorization', await auth(rol)).send(body as object);

const devolver = async (rol: string, body: unknown) =>
  request(await buildApp()).post(`/api/flito/soat/${SOAT_ID}/devolver-gestor`)
    .set('Authorization', await auth(rol)).send(body as object);

describe('flito-soat — asumir y devolver la gestión (HU #11153)', () => {
  it('AC1 — asumir marca la contingencia, conserva estado, fecha de envío y proveedor de origen', async () => {
    selectMock.mockReturnValueOnce(chain([soatEn()]));
    selectMock.mockReturnValue(chain([])); // el detalle de la respuesta
    // La fila que devuelve el `returning()` conserva su proveedor, como en la base: el traspaso no
    // toca esa columna. La ruta lee de ahí el uuid que anota en la bitácora (AC8).
    const { sets, inserts } = montarTx([{ id: SOAT_ID }], { id: SOAT_ID, proveedorSoatId: PROVEEDOR_ID });

    const r = await asumir('admin', { motivo: 'el proveedor no responde desde el lunes' });

    expect(r.status).toBe(200);
    expect(sets[0]).toMatchObject({
      gestionOperaciones: true,
      gestionOperacionesMotivo: 'el proveedor no responde desde el lunes',
      gestionOperacionesPorId: USER_ID,
    });
    // Ni el estado, ni la fecha de envío, ni el proveedor se tocan.
    expect(sets[0]).not.toHaveProperty('estado');
    expect(sets[0]).not.toHaveProperty('enviadoEn');
    expect(sets[0]).not.toHaveProperty('proveedorSoatId');

    expect(historial(inserts)[0]).toMatchObject({
      concepto: 'soat',
      estadoAnterior: 'solicitado',
      estadoNuevo: 'solicitado',
      usuarioId: USER_ID,
    });
    // El historial conserva la explicación de la persona, que es lo que nadie más guarda.
    expect(historial(inserts)[0].motivo).toContain('el proveedor no responde desde el lunes');

    // ── AC8 — «de quién se retomó», después de la corrección de seguridad de la HU #11913 ────────
    //
    // El uuid del proveedor SALE de la frase del historial. No se pierde el dato: sigue en la
    // COLUMNA `proveedor_soat_id` —que este mismo test comprueba arriba que el traspaso no toca— y
    // en la bitácora, que es donde se audita. Estaba en los tres sitios, y el historial es el único
    // de los tres que un lector EXTERNO llega a pedir (`GET /:id/historial`, abierto al rol
    // `cliente` desde el Feature #11912): un identificador de proveedor metido en una frase viaja
    // fuera del DTO que precisamente se lo quita a ese rol. Mismo criterio que con el importe del
    // pago: que el dato viva en su columna y no también en un texto.
    const { audit } = await import('../../src/shared/middleware/audit.js');
    const detalleAuditado = (audit as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1]?.detail as string;
    expect(detalleAuditado).toContain(PROVEEDOR_ID);
  });

  it('AC2 — devolver limpia las marcas y asigna el proveedor de destino', async () => {
    selectMock.mockReturnValueOnce(chain([soatEn({ gestionOperaciones: true, proveedorSoatId: PROVEEDOR_ID })]));
    selectMock.mockReturnValue(chain([]));
    const { sets, inserts, txSelect } = montarTx();
    txSelect.mockReturnValue(chain([{ nombre: 'Destino', activo: true, deletedAt: null }])); // padre y perfil FOR SHARE

    const r = await devolver('admin', { proveedorSoatId: PROVEEDOR_DESTINO, motivo: 'el proveedor ya puede retomarlo' });

    expect(r.status).toBe(200);
    expect(sets[0]).toMatchObject({
      gestionOperaciones: false,
      gestionOperacionesMotivo: null,
      gestionOperacionesPorId: null,
      gestionOperacionesEn: null,
      proveedorSoatId: PROVEEDOR_DESTINO,
      proveedorSobrescrito: true,
    });
    // El destino ya está afirmado arriba, en la columna que lo guarda. La frase del historial no lo
    // repite desde la HU #11913 (ver AC8, más arriba); la bitácora sí lo anota.
    expect(historial(inserts)[0].motivo).toContain('el proveedor ya puede retomarlo');
    expect(historial(inserts)[0].motivo).not.toContain(PROVEEDOR_DESTINO);
    const { audit } = await import('../../src/shared/middleware/audit.js');
    const detalleAuditado = (audit as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[1]?.detail as string;
    expect(detalleAuditado).toContain(PROVEEDOR_DESTINO);
  });

  it('AC3 — un SOAT Con novedad también se puede asumir, y conserva su estado', async () => {
    selectMock.mockReturnValueOnce(chain([soatEn({ estado: 'con_novedad', motivoRechazo: 'placa ilegible' })]));
    selectMock.mockReturnValue(chain([]));
    const { sets, inserts } = montarTx();

    const r = await asumir('admin', { motivo: 'lo corrige Operaciones' });

    expect(r.status).toBe(200);
    expect(sets[0]).not.toHaveProperty('estado');
    expect(sets[0]).not.toHaveProperty('motivoRechazo'); // el porqué del rechazo no se pierde
    expect(historial(inserts)[0]).toMatchObject({ estadoAnterior: 'con_novedad', estadoNuevo: 'con_novedad' });
  });

  it('AC4 — motivo corto o vacío → 400, sin escribir', async () => {
    const { txUpdate } = montarTx();
    expect((await asumir('admin', { motivo: 'x' })).status).toBe(400);
    expect((await asumir('admin', { motivo: '' })).status).toBe(400);
    expect((await devolver('admin', { proveedorSoatId: PROVEEDOR_DESTINO, motivo: 'x' })).status).toBe(400);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC5 — un SOAT Pagado no se asume, y lo dice', async () => {
    selectMock.mockReturnValueOnce(chain([soatEn({ estado: 'pagado' })]));
    const { txUpdate } = montarTx();

    const r = await asumir('admin', { motivo: 'quiero rehacerlo' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/pagado/i);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC5 — un SOAT Pendiente tampoco, y el mensaje es otro', async () => {
    selectMock.mockReturnValueOnce(chain([soatEn({ estado: 'pendiente' })]));
    const { txUpdate } = montarTx();

    const r = await asumir('admin', { motivo: 'lo asumo desde ya' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/no se ha enviado a gestión/i);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC6 — asumir dos veces, devolver lo que no gestiona Operaciones, y proveedor inexistente', async () => {
    const { txUpdate, txSelect } = montarTx();

    selectMock.mockReturnValueOnce(chain([soatEn({ gestionOperaciones: true })]));
    const yaAsumido = await asumir('admin', { motivo: 'otra vez por si acaso' });
    expect(yaAsumido.status).toBe(400);
    expect(yaAsumido.body.error).toMatch(/ya lo gestiona Operaciones/i);

    selectMock.mockReturnValueOnce(chain([soatEn({ gestionOperaciones: false })]));
    const noAsumido = await devolver('admin', { proveedorSoatId: PROVEEDOR_DESTINO, motivo: 'devolver sin haberlo tomado' });
    expect(noAsumido.status).toBe(400);
    expect(noAsumido.body.error).toMatch(/no lo gestiona Operaciones/i);

    selectMock.mockReturnValueOnce(chain([soatEn({ gestionOperaciones: true })]));
    txSelect.mockReturnValueOnce(chain([])); // el proveedor no existe: RN-PROV-5, dentro de la tx
    const sinProveedor = await devolver('admin', { proveedorSoatId: PROVEEDOR_DESTINO, motivo: 'a un proveedor fantasma' });
    expect(sinProveedor.status).toBe(409);
    expect(sinProveedor.body).toEqual({ error: 'El gestor seleccionado no existe o fue eliminado.' });

    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC6 — un SOAT inexistente → 404', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    expect((await asumir('admin', { motivo: 'no existe este id' })).status).toBe(404);
  });

  for (const rol of ['proveedor', 'gestor_impuestos', 'auditor']) {
    it(`AC7 — ${rol} no puede asumir ni devolver → 403`, async () => {
      const { txUpdate } = montarTx();
      expect((await asumir(rol, { motivo: 'me lo quedo yo' })).status).toBe(403);
      expect((await devolver(rol, { proveedorSoatId: PROVEEDOR_DESTINO, motivo: 'me lo quedo yo' })).status).toBe(403);
      expect(txUpdate).not.toHaveBeenCalled();
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// HU #11154 — lo que asume Operaciones sale de la cola del proveedor.
//
// La frontera vive en dos capas y hay que probar las dos: la cola la aplica en SQL (condición
// compartida por página, conteo y facetas) y el acceso puntual la aplica en JS dentro de
// `buscarConAcceso`, que es lo que sostiene el 404-no-403 del detalle, el historial y las acciones.

/**
 * Columnas referenciadas por una condición de drizzle. El espía compartido (`paramsDe`) solo
 * recoge valores string, así que un `eq(columna, false)` le pasa desapercibido; aquí se mira la
 * COLUMNA y no el valor, que además es más estable frente a cómo se escriba la condición.
 */
function columnasDe(cond: unknown): string[] {
  const out: string[] = [];
  const visto = new WeakSet<object>();
  const visitar = (n: unknown): void => {
    if (n === null || typeof n !== 'object') return;
    if (visto.has(n as object)) return;
    visto.add(n as object);
    if (Array.isArray(n)) { n.forEach(visitar); return; }
    const o = n as Record<string, unknown>;
    // Al identificar una columna se para: cada columna guarda una referencia a SU TABLA, y seguir
    // bajando arrastraría las 151 columnas de `flito_soat` a cualquier condición que la mencione.
    if (typeof o.name === 'string' && typeof o.columnType === 'string') { out.push(o.name); return; }
    for (const [clave, valor] of Object.entries(o)) {
      if (clave === 'table' || clave === 'schema') continue;
      visitar(valor);
    }
  };
  visitar(cond);
  return out;
}

/** Captura las condiciones `where` de la cola (conteo y página comparten función). */
function capturarCola(rows: unknown[] = [], total = 0) {
  const wheres: unknown[] = [];
  // Se parchea `where` sobre el propio chain, no con un spread: todos sus métodos devuelven el
  // mismo objeto, así que `.innerJoin(...).where(...)` volvería al `where` original.
  const mk = (data: unknown[]) => {
    const c = chain(data) as unknown as Record<string, unknown>;
    const orig = c.where as (v: unknown) => unknown;
    c.where = (cond: unknown) => { wheres.push(cond); return orig(cond); };
    return c;
  };
  selectMock.mockReturnValueOnce(mk([{ total }]) as never); // conteo
  selectMock.mockReturnValueOnce(mk(rows) as never);        // página
  return { wheres, columnas: () => wheres.flatMap(columnasDe) };
}

const COL_FLAG = 'gestion_operaciones';

describe('flito-soat — frontera del proveedor ante la contingencia (HU #11154)', () => {
  it('AC1 — la cola del gestor filtra por la bandera, en la condición compartida con el conteo', async () => {
    selectMock.mockReturnValueOnce(chain([{ p: PROVEEDOR_ID }])); // contextoSoat
    const { wheres, columnas } = capturarCola();

    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('proveedor'));

    expect(r.status).toBe(200);
    // Dos where: el del conteo y el de la página. Si la condición viviera solo en la consulta de
    // filas, el total seguiría contando lo que ya no se ve.
    expect(wheres).toHaveLength(2);
    expect(columnas()).toContain(COL_FLAG);
    expect(wheres.map((w) => columnasDe(w).includes(COL_FLAG))).toEqual([true, true]);
  });

  it('AC5 — a Operaciones no se le aplica: sin filtro, la cola no menciona la bandera', async () => {
    const { columnas } = capturarCola();
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(columnas()).not.toContain(COL_FLAG);
  });

  it('AC6 — a auditoría tampoco', async () => {
    const { columnas } = capturarCola();
    const r = await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('auditor'));
    expect(r.status).toBe(200);
    expect(columnas()).not.toContain(COL_FLAG);
  });

  for (const valor of ['operaciones', 'proveedor']) {
    it(`AC5 — Operaciones puede acotar por «gestiona: ${valor}»`, async () => {
      const { columnas } = capturarCola();
      const r = await request(await buildApp()).get(`/api/flito/soat?gestion=${valor}`).set('Authorization', await auth('admin'));
      expect(r.status).toBe(200);
      expect(columnas()).toContain(COL_FLAG);
    });
  }

  it('un valor de filtro desconocido se ignora, no rompe la pantalla', async () => {
    const { columnas } = capturarCola();
    const r = await request(await buildApp()).get('/api/flito/soat?gestion=cualquiera').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(columnas()).not.toContain(COL_FLAG);
  });

  // ── Acceso puntual: 404-no-403 ──
  const comoGestor = (soatFila: Record<string, unknown>) => {
    selectMock.mockReturnValueOnce(chain([{ p: PROVEEDOR_ID }])); // contextoSoat
    selectMock.mockReturnValueOnce(chain([{ soat: soatFila, dentroDeFrontera: true }])); // buscarConAcceso
    selectMock.mockReturnValue(chain([]));
  };
  const suyo = (over: Record<string, unknown> = {}) => ({
    id: SOAT_ID, estado: 'solicitado', proveedorSoatId: PROVEEDOR_ID, gestionOperaciones: false,
    motivoRechazo: null, ...over,
  });

  it('AC2 — el detalle de lo asumido por Operaciones responde «no existe», no «no puedes»', async () => {
    comoGestor(suyo({ gestionOperaciones: true }));
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`).set('Authorization', await auth('proveedor'));
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/no existe/i);
  });

  it('AC2 — su historial tampoco', async () => {
    comoGestor(suyo({ gestionOperaciones: true }));
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/historial`).set('Authorization', await auth('proveedor'));
    expect(r.status).toBe(404);
  });

  it('AC3 — y no puede actuar: rechazarlo también es 404, sin tocar nada', async () => {
    comoGestor(suyo({ gestionOperaciones: true }));
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post(`/api/flito/soat/${SOAT_ID}/rechazar`)
      .set('Authorization', await auth('proveedor', CON_GESTIONAR)).send({ motivo: 'no me consta' });
    expect(r.status).toBe(404);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('AC7 — devuelto al proveedor, vuelve a ser suyo y puede rechazarlo', async () => {
    comoGestor(suyo({ gestionOperaciones: false }));
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post(`/api/flito/soat/${SOAT_ID}/rechazar`)
      .set('Authorization', await auth('proveedor', CON_GESTIONAR)).send({ motivo: 'la póliza no corresponde' });
    expect(r.status).toBe(200);
    expect(txUpdate).toHaveBeenCalledTimes(1);
  });

  it('HU #12873 (pérdida aprobada): SIN «Gestionar solicitudes», el proveedor de partida ya no rechaza (403, sin tocar nada)', async () => {
    comoGestor(suyo({ gestionOperaciones: false }));
    const { txUpdate } = montarTx();
    const r = await request(await buildApp()).post(`/api/flito/soat/${SOAT_ID}/rechazar`)
      .set('Authorization', await auth('proveedor')).send({ motivo: 'la póliza no corresponde' });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ funcion: 'soat.solicitud.rechazar', motivo: 'sin_funcion' });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('la bandera decide, no el proveedor: sigue siendo suyo y aun así no lo ve', async () => {
    // Mismo proveedorSoatId que el gestor —el proveedor se conserva a propósito (HU #11153)— y aun
    // así queda fuera. Es exactamente lo que rompería si la frontera mirase el proveedor.
    comoGestor(suyo({ gestionOperaciones: true, proveedorSoatId: PROVEEDOR_ID }));
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`).set('Authorization', await auth('proveedor'));
    expect(r.status).toBe(404);
  });
});
