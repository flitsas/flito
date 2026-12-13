import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { registrarUsuarioDePrueba, soloEstas, testToken } from '../helpers/auth.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const deleteMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
    transaction: transactionMock,
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));

const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));

// HU #12373: la sonda de capacidades NO debe registrar intentos denegados (no es un intento).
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

// Épica #14713: el retiro y el encolado son de `flito-sync` (con sus propios tests contra PG); aquí se mira la RUTA.
const retirarMock = vi.fn();
const encolarMock = vi.fn();
const leerArranquesMock = vi.fn();
vi.mock('../../src/modules/flito-sync/retirar-pendientes-autogestion.js', () => ({ retirarPendientes: retirarMock }));
vi.mock('../../src/modules/flito-sync/reconciliar-por-modalidad.js', () => ({
  encolarArranque: encolarMock, leerArranques: leerArranquesMock,
}));

beforeEach(() => {
  retirarMock.mockReset();
  encolarMock.mockReset();
  leerArranquesMock.mockReset();
  selectMock.mockReset();
  insertMock.mockReset();
  updateMock.mockReset();
  deleteMock.mockReset();
  transactionMock.mockReset();
  auditMock.mockClear();
  intentoDenegadoMock.mockClear();
});

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.routes.js');
  app.use('/api/flito/parametrizacion', router);
  return app;
}

const auth = async (role: 'admin' | 'auditor' | 'gestor_impuestos' | 'proveedor' | 'financiera') =>
  `Bearer ${await testToken({ sub: 1, username: 'u', role })}`;

// ───────────────────────────── RBAC (D-2: gestores no entran) ────────────────

describe('parametrización — RBAC', () => {
  it('sin token → 401', async () => {
    const app = await buildApp();
    expect((await request(app).get('/api/flito/parametrizacion/companias')).status).toBe(401);
  });

  it('gestor_impuestos → lectura 403 (no entra a parametrización)', async () => {
    const app = await buildApp();
    const r = await request(app).get('/api/flito/parametrizacion/companias').set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(403);
  });

  // HU #14354 (F5), AC3: las rutas antiguas de proveedores ya no existen. Sobre `createApp()` y con el Administrador, que
  // tiene todas las funciones: si alguna siguiera montada respondería 200 (o 404 de «no encontrado» con cuerpo de dominio).
  it.each([
    '/api/flito/parametrizacion/proveedores-soat',
    '/api/flito/parametrizacion/proveedores-soat/b0000000-0000-4000-8000-000000000002/impacto',
    '/api/flito/parametrizacion/proveedores-logistica',
    '/api/flito/parametrizacion/proveedores-logistica/b0000000-0000-4000-8000-000000000002/impacto',
  ])('AC3 (HU #14354): GET %s → 404, la ruta antigua ya no existe', async (url) => {
    selectMock.mockImplementation(() => chain([]));
    const { createApp } = await import('../../src/app.js');
    const r = await request(createApp()).get(url).set('Authorization', await auth('admin'));
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body ?? {})).not.toMatch(/proveedor/i);
  });

  it('auditor → lectura 200 (solo lectura)', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const r = await request(app).get('/api/flito/parametrizacion/companias').set('Authorization', await auth('auditor'));
    expect(r.status).toBe(200);
  });

  it('auditor → escritura 403 (mutaciones solo operaciones)', async () => {
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('auditor')).send({ soatAutogestionable: true });
    expect(r.status).toBe(403);
  });

  it('operaciones → lectura 200', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 1, name: 'Acme', document: '900', soatAutogestionable: false, impuestosAutogestionable: false, logisticaAutogestionable: false, flitoCarpetaStorage: null, flitoToleranciaValorImpuesto: '0' }]));
    const app = await buildApp();
    const r = await request(app).get('/api/flito/parametrizacion/companias').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0].nit).toBe('900');
  });
});

// ───────────────────────────── Validaciones caras ────────────────────────────

describe('parametrización — validaciones', () => {
  it('cambiar modalidad con motivo < 5 → 400 (motivo obligatorio y explicativo)', async () => {
    const app = await buildApp();
    const r = await request(app).post('/api/flito/parametrizacion/organismos/11001/modalidad')
      .set('Authorization', await auth('admin')).send({ modalidad: 'requiere_gestion', motivo: 'x' });
    expect(r.status).toBe(400);
  });

  // Las validaciones de las reglas de enrutamiento se retiran con sus endpoints (HU #10979):
  // el proveedor se elige al enviar el SOAT al gestor, así que ya no hay ámbitos que validar ni
  // una regla global única que proteger.

  it('cambiar a la modalidad ya vigente → 400', async () => {
    // 1) organismo existe, 2) modalidadVigente (DENTRO de la tx, Épica #14713) → requiere_gestion
    selectMock
      .mockReturnValueOnce(chain([{ codigo: '11001', alias: 'Bogotá', activo: true }]))
      .mockReturnValueOnce(chain([{ modalidad: 'requiere_gestion' }]));
    transactionMock.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({ select: selectMock, execute: vi.fn() }));
    const app = await buildApp();
    const r = await request(app).post('/api/flito/parametrizacion/organismos/11001/modalidad')
      .set('Authorization', await auth('admin')).send({ modalidad: 'requiere_gestion', motivo: 'ya está clasificado así' });
    expect(r.status).toBe(400);
  });
});

// ───────── HU #13967: «SOAT sin trámite» ya no es un flag — lo gobierna el PROVEEDOR elegido ─────────
//
// Historia: la HU #11913 (Feature #11912) lo nació como flag INDEPENDIENTE de la autogestión. Desde la
// HU #13967 el interruptor desaparece: el canal está abierto si la compañía tiene proveedor elegido
// (`null` = «Sin proveedor» = cerrado). El PATCH IGNORA `soatSinTramite` en silencio, y el DTO lo
// sigue enviando CALCULADO para no romper la web vieja (@deprecated #13968). Estas pruebas miran el
// objeto que llega al UPDATE, no la respuesta.

const GESTOR = '55555555-5555-4555-8555-555555555555';

/** Fila de `clients` tal como sale del `returning()` del PATCH (`soatSinTramite` ya calculado). */
const compania = (over: Record<string, unknown> = {}) => ({
  id: 1, name: 'Acme', document: '900', soatAutogestionable: false, soatSinTramite: false,
  impuestosAutogestionable: false, logisticaAutogestionable: false, logisticaPermiteParcial: false,
  flitoCarpetaStorage: null, flitoToleranciaValorImpuesto: '0',
  flitoProveedorSoatSinTramiteId: null, ...over,
});

/** Captura el objeto del `.set(...)` del UPDATE y devuelve la fila que se le pida (tras la fila PREVIA). */
function capturarUpdate(devuelve: Record<string, unknown>, previo: Record<string, unknown> = {}) {
  const capturado: { set?: Record<string, unknown> } = {};
  selectMock.mockReturnValueOnce(chain([{ id: 1, proveedorSinTramiteId: null, ...previo }]));
  // Épica #14713: banderas de autogestión previas, leídas dentro de la tx. Por defecto iguales a las resultantes (sin
  // transición → `reconciliacion: null`).
  selectMock.mockReturnValueOnce(chain([{
    soatAutogestionable: previo.soatAutogestionable ?? devuelve.soatAutogestionable,
    impuestosAutogestionable: previo.impuestosAutogestionable ?? devuelve.impuestosAutogestionable,
  }]));
  updateMock.mockReturnValueOnce({
    set: (v: Record<string, unknown>) => {
      capturado.set = v;
      return { where: () => ({ returning: () => Promise.resolve([devuelve]) }) };
    },
  });
  // HU #13959: el UPDATE de la compañía corre dentro de `db.transaction` (RN-PROV-5); el tx delega en los mocks.
  transactionMock.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({ select: selectMock, update: updateMock, execute: vi.fn() }));
  return capturado;
}

describe('compañías — «SOAT sin trámite» por proveedor (HU #13967 AC6)', () => {
  it('GET /companias sigue enviando `soatSinTramite` (calculado), separado de la autogestión', async () => {
    selectMock.mockReturnValueOnce(chain([compania({ soatAutogestionable: true, soatSinTramite: false })]));
    const app = await buildApp();
    const r = await request(app).get('/api/flito/parametrizacion/companias').set('Authorization', await auth('admin'));
    expect(r.status).toBe(200);
    expect(r.body[0].soatAutogestionable).toBe(true);
    expect(r.body[0].soatSinTramite).toBe(false);
    expect(r.body[0].proveedorSoatSinTramiteId).toBeNull();
  });

  it('**un PATCH que trae SOLO `soatSinTramite` → 400 «Nada que actualizar» y ningún UPDATE**', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 1, proveedorSinTramiteId: GESTOR }]));
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin')).send({ soatSinTramite: false });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Nada que actualizar');
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('PATCH de la autogestión → NO toca el proveedor', async () => {
    const cap = capturarUpdate(
      compania({ soatAutogestionable: true, soatSinTramite: true, flitoProveedorSoatSinTramiteId: GESTOR }),
      { proveedorSinTramiteId: GESTOR },
    );
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin')).send({ soatAutogestionable: true });
    expect(r.status).toBe(200);
    expect(cap.set).toEqual({ soatAutogestionable: true });
    expect(r.body.soatSinTramite).toBe(true);
  });

  it('**`soatSinTramite` junto a otro campo se IGNORA en silencio**: no llega al UPDATE ni da 400', async () => {
    const cap = capturarUpdate(compania({ soatAutogestionable: true }));
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin'))
      .send({ soatAutogestionable: true, soatSinTramite: true });
    expect(r.status).toBe(200);
    expect(cap.set).toEqual({ soatAutogestionable: true });
  });

  it('**proveedor `null` («Sin proveedor») se guarda, aunque venga `soatSinTramite: true`**', async () => {
    const cap = capturarUpdate(compania(), { proveedorSinTramiteId: GESTOR });
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin'))
      .send({ soatSinTramite: true, proveedorSoatSinTramiteId: null });
    expect(r.status).toBe(200);
    expect(cap.set).toEqual({ flitoProveedorSoatSinTramiteId: null });
    expect(r.body.soatSinTramite).toBe(false);
  });

  it('el proveedor es de ESCRITURA de Operaciones: auditor → 403', async () => {
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('auditor')).send({ proveedorSoatSinTramiteId: GESTOR });
    expect(r.status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });
});

// ───────── HU #12373 (Feature #12365): tarifas como VIGENCIAS — contrato HTTP ─────────
//
// Lo que se prueba aquí es el CONTRATO: códigos, forma de la respuesta y, sobre todo, que las
// `capacidades` de la vista salen del MOTOR de permisos (AC12) y que el acceso se decide por REPARTO
// (AC16): se le quita la función a un rol y cae el 200, sin mirar el nombre del rol. El servicio va
// mockeado a nivel de `db`; la lógica de vigencias se prueba en flito-tarifas.test.ts.

const BASE = '/api/flito/parametrizacion';
const AHORA_ISO = '2026-09-10T15:00:00.000Z';
const compania7 = { id: 7, name: 'ACME', logisticaAutogestionable: false };
const abierta = (over: Record<string, unknown> = {}) => ({
  id: 'v-1', concepto: 'tramite_digital', tipoTramite: 'MATRICULA', valor: '270000.00',
  vigenteDesde: new Date(AHORA_ISO), fijadoPorId: 2, fijadoPorNombre: 'Ana P.', ...over,
});
const filaTarifa = (over: Record<string, unknown> = {}) => ({
  id: 'v-2', companiaId: 7, companiaNombre: 'ACME', concepto: 'tramite_digital', tipoTramite: 'TRASPASO',
  valor: '320000.00', vigenteDesde: new Date(AHORA_ISO), vigenteHasta: null, fijadoEn: new Date(AHORA_ISO), ...over,
});

/** Un usuario cuyo ROL tiene exactamente estas funciones de tarifas (y nada más): la prueba por reparto. */
async function tokenConFunciones(sub: number, role: 'financiera' | 'auditor' | 'admin', funciones: string[]) {
  const token = `Bearer ${await testToken({ sub, role })}`;
  // HU #13429: «tiene EXACTAMENTE estas operaciones» (su acción con su cadena, y las hermanas revocadas).
  await registrarUsuarioDePrueba(sub, { rol: role, tipoEnlace: 'ninguno', ...soloEstas(funciones) });
  return token;
}

describe('tarifas — vista por cliente y capacidades por motor (AC12, AC16)', () => {
  it('financiera (reparto de partida) → 200 con las 6 filas fijas, null donde no hay vigencia y capacidades true', async () => {
    selectMock
      .mockReturnValueOnce(chain([compania7]))
      .mockReturnValueOnce(chain([abierta(), abierta({ id: 'v-lg', concepto: 'logistica', tipoTramite: null, valor: '45000.00' })]));
    const app = await buildApp();
    const r = await request(app).get(`${BASE}/tarifas/companias/7`).set('Authorization', await auth('financiera'));
    expect(r.status).toBe(200);
    expect(r.body.companiaId).toBe(7);
    expect(r.body.tarifas.map((t: { concepto: string; tipoTramite: string | null }) => `${t.concepto}:${t.tipoTramite}`)).toEqual([
      'tramite_digital:MATRICULA', 'tramite_digital:TRASPASO', 'tramite_digital:OTROS', 'logistica:null',
      // HU #14118: la vista añade la fila del precio FLIT (`logistica_flit`), sin vigencia aquí → valor null.
      'logistica_flit:null',
      // Épica #15021: y la del tramo FLIT → cliente (`logistica_flit_cliente`), también sin vigencia → valor null.
      'logistica_flit_cliente:null',
    ]);
    expect(r.body.tarifas[0]).toEqual({
      concepto: 'tramite_digital', tipoTramite: 'MATRICULA', vigenciaId: 'v-1', valor: 270000,
      vigenteDesde: AHORA_ISO, fijadoPor: { id: 2, nombre: 'Ana P.' },
    });
    expect(r.body.tarifas[1]).toMatchObject({ tipoTramite: 'TRASPASO', vigenciaId: null, valor: null, vigenteDesde: null, fijadoPor: null });
    expect(r.body.tarifas[2].valor).toBeNull();
    expect(r.body.tarifas[3]).toMatchObject({ concepto: 'logistica', valor: 45000, flitoGestionaLogistica: true });
    // Ningún «no configurado» viene como 0.
    expect(r.body.tarifas.filter((t: { valor: number | null }) => t.valor === 0)).toHaveLength(0);
    expect(r.body.capacidades).toEqual({ editar: true, verHistorial: true });
    expect(intentoDenegadoMock).not.toHaveBeenCalled();
  });

  it('las capacidades salen del motor, no del nombre del rol: financiera con SOLO ver_por_cliente → false/false (mutante M3)', async () => {
    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([]));
    const token = await tokenConFunciones(71, 'financiera', ['parametrizacion.tarifas.ver_por_cliente']);
    const app = await buildApp();
    const r = await request(app).get(`${BASE}/tarifas/companias/7`).set('Authorization', token);
    expect(r.status).toBe(200);
    expect(r.body.capacidades).toEqual({ editar: false, verHistorial: false });
    // Una sonda de capacidad no es un intento: nada en la bitácora de denegados.
    expect(intentoDenegadoMock).not.toHaveBeenCalled();
  });

  it('`editar` exige las DOS funciones de escritura (la vista fija por POST y cambia por PATCH)', async () => {
    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([]));
    const token = await tokenConFunciones(72, 'admin', ['parametrizacion.tarifas.ver_por_cliente', 'parametrizacion.tarifas.editar', 'parametrizacion.tarifas.historial']);
    const app = await buildApp();
    const r = await request(app).get(`${BASE}/tarifas/companias/7`).set('Authorization', token);
    expect(r.body.capacidades).toEqual({ editar: false, verHistorial: true });
  });

  it('por REPARTO: quitarle la función al rol hace caer el 200 a 403 con el motivo del motor', async () => {
    const token = await tokenConFunciones(73, 'financiera', ['parametrizacion.tarifas.listar']);
    const app = await buildApp();
    const r = await request(app).get(`${BASE}/tarifas/companias/7`).set('Authorization', token);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ funcion: 'parametrizacion.tarifas.ver_por_cliente', motivo: 'sin_funcion' });
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('auditor (reparto tras la 0182) → 403 también en la LECTURA del cuadro de tarifas', async () => {
    const app = await buildApp();
    const lista = await request(app).get(`${BASE}/tarifas`).set('Authorization', await auth('auditor'));
    expect(lista.status).toBe(403);
    const vista = await request(app).get(`${BASE}/tarifas/companias/7`).set('Authorization', await auth('auditor'));
    expect(vista.status).toBe(403);
    expect(vista.body.motivo).toBeDefined();
  });

  it('compañía inexistente → 404; id no numérico → 400', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const app = await buildApp();
    expect((await request(app).get(`${BASE}/tarifas/companias/999`).set('Authorization', await auth('admin'))).status).toBe(404);
    expect((await request(app).get(`${BASE}/tarifas/companias/abc`).set('Authorization', await auth('admin'))).status).toBe(400);
  });
});

describe('tarifas — cuadro compat de la ventana de Clientes (AC17)', () => {
  it('GET /tarifas?companiaId con rol autorizado → 200 con las vigencias ABIERTAS en la forma que la modal entiende', async () => {
    selectMock.mockReturnValueOnce(chain([
      filaTarifa({ id: 'v-1', tipoTramite: 'MATRICULA', valor: '270000.00' }),
      filaTarifa({ id: 'v-lg', concepto: 'logistica', tipoTramite: null, valor: '45000.00' }),
    ]));
    const app = await buildApp();
    const r = await request(app).get(`${BASE}/tarifas?companiaId=7`).set('Authorization', await auth('financiera'));
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(2);
    // Lo que `ModalTarifas`/`FormTarifa` leen: id (de la vigencia, para el PATCH), tipoTramite, valor, activo.
    expect(r.body[0]).toMatchObject({ id: 'v-1', companiaId: 7, companiaNombre: 'ACME', concepto: 'tramite_digital', tipoTramite: 'MATRICULA', valor: 270000, activo: true });
    expect(r.body[1]).toMatchObject({ id: 'v-lg', concepto: 'logistica', tipoTramite: null, valor: 45000, activo: true });
    for (const t of r.body) {
      expect(typeof t.actualizadoEn).toBe('string');
      expect(t.vigenteDesde).toBe(AHORA_ISO);
    }
    expect(intentoDenegadoMock).not.toHaveBeenCalled();
  });
});

describe('tarifas — historial (AC13, AC14, AC15)', () => {
  it('admin → 200 con las vigencias; un rango con día inválido → 400 nombrando el campo', async () => {
    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const ok = await request(app).get(`${BASE}/tarifas/companias/7/historial?concepto=tramite_digital&tipoTramite=traspaso&desde=2026-08-01&hasta=2026-08-31`)
      .set('Authorization', await auth('admin'));
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual([]);
    const mal = await request(app).get(`${BASE}/tarifas/companias/7/historial?desde=2026-13-01`).set('Authorization', await auth('admin'));
    expect(mal.status).toBe(400);
    expect(mal.body.error).toMatch(/desde/);
    const tipo = await request(app).get(`${BASE}/tarifas/companias/7/historial?concepto=tramite_digital&tipoTramite=Cancelacion`).set('Authorization', await auth('admin'));
    expect(tipo.status).toBe(400);
    expect(tipo.body.error).toMatch(/Matricula, Traspaso u Otros/);
  });

  it('el historial no se edita ni se borra: no existe ruta (404) y nada se escribe', async () => {
    const app = await buildApp();
    const token = await auth('admin');
    for (const [metodo, ruta] of [
      ['delete', `${BASE}/tarifas/v-1`], ['delete', `${BASE}/tarifas/companias/7/historial/v-1`],
      ['patch', `${BASE}/tarifas/companias/7/historial/v-1`], ['put', `${BASE}/tarifas/companias/7/historial/v-1`],
    ] as const) {
      const r = await request(app)[metodo](ruta).set('Authorization', token).send({ valor: 1 });
      expect(r.status, `${metodo.toUpperCase()} ${ruta}`).toBe(404);
    }
    expect(updateMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe('tarifas — fijar (POST) y cambiar/cerrar (PATCH) (AC4, AC5, AC8, AC9, AC10, AC11)', () => {
  it('financiera fija Traspaso en 320000 → 201 con la vigencia y auditoría create', async () => {
    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([{ ultimoCierre: null }])).mockReturnValueOnce(chain([filaTarifa()]));
    insertMock.mockReturnValueOnce(chain([{ id: 'v-2' }]));
    const app = await buildApp();
    const r = await request(app).post(`${BASE}/tarifas`).set('Authorization', await auth('financiera'))
      .send({ companiaId: 7, concepto: 'tramite_digital', tipoTramite: 'Traspaso', valor: 320000 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: 'v-2', tipoTramite: 'TRASPASO', valor: 320000, activo: true, vigenteDesde: AHORA_ISO });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'create', resourceId: 'v-2', detail: expect.stringContaining('320000') }));
  });

  it('valores inválidos → 400 que nombra `valor` y la regla; nada se inserta (AC9)', async () => {
    const app = await buildApp();
    const token = await auth('financiera');
    const base = { companiaId: 7, concepto: 'tramite_digital', tipoTramite: 'Matricula' };
    for (const [cuerpo, regla] of [
      [{ ...base, valor: -1 }, /mayor o igual a cero/],
      [{ ...base, valor: 'texto' }, /debe ser un número/],
      [{ ...base, valor: 1.005 }, /dos decimales/],
      [{ ...base }, /obligatorio/],
    ] as const) {
      const r = await request(app).post(`${BASE}/tarifas`).set('Authorization', token).send(cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(400);
      expect(r.body.error).toMatch(/valor/);
      expect(r.body.error).toMatch(regla);
    }
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('cero exige confirmación explícita (AC10)', async () => {
    const app = await buildApp();
    const sin = await request(app).post(`${BASE}/tarifas`).set('Authorization', await auth('admin'))
      .send({ companiaId: 7, concepto: 'logistica', valor: 0 });
    expect(sin.status).toBe(400);
    expect(sin.body).toMatchObject({ requiereConfirmacion: 'cero' });
    expect(insertMock).not.toHaveBeenCalled();

    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([{ ultimoCierre: null }])).mockReturnValueOnce(chain([filaTarifa({ concepto: 'logistica', tipoTramite: null, valor: '0.00' })]));
    insertMock.mockReturnValueOnce(chain([{ id: 'v-2' }]));
    const con = await request(app).post(`${BASE}/tarifas`).set('Authorization', await auth('admin'))
      .send({ companiaId: 7, concepto: 'logistica', valor: 0, confirmarCero: true });
    expect(con.status).toBe(201);
    expect(con.body.valor).toBe(0);
  });

  it('tipo fuera del catálogo o vacío → 400; «matrícula» se acepta y se guarda como MATRICULA (AC11)', async () => {
    const app = await buildApp();
    const token = await auth('admin');
    for (const tipoTramite of ['Cancelacion', '']) {
      const r = await request(app).post(`${BASE}/tarifas`).set('Authorization', token)
        .send({ companiaId: 7, concepto: 'tramite_digital', tipoTramite, valor: 1000 });
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/Matricula, Traspaso u Otros/);
    }
    selectMock.mockReturnValueOnce(chain([compania7])).mockReturnValueOnce(chain([{ ultimoCierre: null }])).mockReturnValueOnce(chain([filaTarifa({ tipoTramite: 'MATRICULA' })]));
    let grabado: unknown;
    insertMock.mockReturnValueOnce({ values: (v: unknown) => { grabado = v; return chain([{ id: 'v-2' }]); } });
    const ok = await request(app).post(`${BASE}/tarifas`).set('Authorization', token)
      .send({ companiaId: 7, concepto: 'tramite_digital', tipoTramite: 'matrícula', valor: 1000 });
    expect(ok.status).toBe(201);
    expect(grabado).toMatchObject({ tipoTramite: 'MATRICULA' });
  });

  it('PATCH cambia el valor → 200 con valorAnterior/valorNuevo y auditoría update (AC5)', async () => {
    const tx = {
      select: vi.fn().mockReturnValueOnce(chain([{ id: 'v-1', companiaId: 7, concepto: 'tramite_digital', tipoTramite: 'MATRICULA', valor: '270000.00', vigenteHasta: null }])),
      update: vi.fn().mockReturnValueOnce(chain([])),
      insert: vi.fn().mockReturnValueOnce(chain([{ id: 'v-2' }])),
    };
    transactionMock.mockImplementationOnce(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
    selectMock.mockReturnValueOnce(chain([filaTarifa({ tipoTramite: 'MATRICULA', valor: '300000.00' })]));
    const app = await buildApp();
    const r = await request(app).patch(`${BASE}/tarifas/v-1`).set('Authorization', await auth('admin')).send({ valor: 300000, activo: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 'v-2', valor: 300000, valorAnterior: 270000, valorNuevo: 300000, activo: true });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'update', detail: expect.stringMatching(/de 270000 a 300000/) }));
  });

  it('PATCH sobre una vigencia ya cerrada → 409 con la abierta de su llave', async () => {
    const tx = {
      select: vi.fn()
        .mockReturnValueOnce(chain([{ id: 'v-1', companiaId: 7, concepto: 'logistica', tipoTramite: null, valor: '45000.00', vigenteHasta: new Date(AHORA_ISO) }]))
        .mockReturnValueOnce(chain([{ id: 'v-viva' }])),
      update: vi.fn(), insert: vi.fn(),
    };
    transactionMock.mockImplementationOnce(async (cb: (t: unknown) => Promise<unknown>) => cb(tx));
    const app = await buildApp();
    const r = await request(app).patch(`${BASE}/tarifas/v-1`).set('Authorization', await auth('financiera')).send({ valor: 50000 });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: expect.stringMatching(/cerrada/), vigenciaId: 'v-viva' });
    expect(tx.update).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('PATCH inexistente → 404; cuerpo vacío → 400; DELETE → 404 (la operación no existe, AC8)', async () => {
    transactionMock.mockImplementationOnce(async (cb: (t: unknown) => Promise<unknown>) => cb({ select: vi.fn().mockReturnValueOnce(chain([])), update: vi.fn(), insert: vi.fn() }));
    const app = await buildApp();
    const token = await auth('admin');
    expect((await request(app).patch(`${BASE}/tarifas/nada`).set('Authorization', token).send({ valor: 1 })).status).toBe(404);
    expect((await request(app).patch(`${BASE}/tarifas/v-1`).set('Authorization', token).send({})).status).toBe(400);
    expect((await request(app).delete(`${BASE}/tarifas/v-1`).set('Authorization', token)).status).toBe(404);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('escritura por reparto: financiera sin `crear` → 403 en POST; auditor → 403 en PATCH', async () => {
    const app = await buildApp();
    const sinCrear = await tokenConFunciones(74, 'financiera', ['parametrizacion.tarifas.listar', 'parametrizacion.tarifas.editar']);
    const post = await request(app).post(`${BASE}/tarifas`).set('Authorization', sinCrear)
      .send({ companiaId: 7, concepto: 'logistica', valor: 1000 });
    expect(post.status).toBe(403);
    expect(post.body.funcion).toBe('parametrizacion.tarifas.crear');
    const patch = await request(app).patch(`${BASE}/tarifas/v-1`).set('Authorization', await auth('auditor')).send({ valor: 1 });
    expect(patch.status).toBe(403);
    expect(insertMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

// ───────── HU #12541 (Feature #12540): catálogo de tipos de servicio adicional — contrato HTTP ─────────
//
// Códigos, forma de la respuesta, auditoría y, sobre todo, que el acceso se decide por FUNCIÓN (AC9):
// admin y financiera entran por el reparto de la 0191; auditor y cliente reciben 403 ANTES de tocar la
// base. La lógica del servicio (plegado, 23505, baja lógica) está en flito-servicios-adicionales.test.ts.

const SA = `${BASE}/servicios-adicionales`;
const ID_SA = '3f1c2b7e-9d4a-4c8e-8f0b-1a2b3c4d5e6f';
const filaTipo = (over: Record<string, unknown> = {}) => ({
  id: ID_SA, nombre: 'Peritaje', descripcion: 'Avalúo técnico', valor: '85000.00', activo: true,
  dadoDeBajaEn: null, dadoDeBajaPorId: null, creadoPorId: 1, creadoEn: new Date(AHORA_ISO),
  actualizadoPorId: 1, actualizadoEn: new Date(AHORA_ISO), ...over,
});
const rechazo23505 = () => {
  const p = Promise.reject(Object.assign(new Error('dup'), { code: '23505' }));
  p.catch(() => { /* noop */ });
  return { values: () => ({ returning: () => p }), set: () => ({ where: () => ({ returning: () => p }) }) };
};

describe('servicios adicionales — listar y crear (AC4, AC5, AC6)', () => {
  it('financiera lista → 200 con el DTO (valor numérico, fechas ISO); ?incluirBajas=1 devuelve también las bajas', async () => {
    selectMock.mockReturnValueOnce(chain([filaTipo()]));
    const app = await buildApp();
    const r = await request(app).get(SA).set('Authorization', await auth('financiera'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual([{
      id: ID_SA, nombre: 'Peritaje', descripcion: 'Avalúo técnico', valor: 85000, activo: true,
      dadoDeBajaEn: null, dadoDeBajaPorId: null, creadoEn: AHORA_ISO, creadoPorId: 1, actualizadoEn: AHORA_ISO, actualizadoPorId: 1,
    }]);
    selectMock.mockReturnValueOnce(chain([filaTipo(), filaTipo({ id: 'b', nombre: 'Viejo', activo: false, dadoDeBajaEn: new Date(AHORA_ISO), dadoDeBajaPorId: 1 })]));
    const conBajas = await request(app).get(`${SA}?incluirBajas=1`).set('Authorization', await auth('admin'));
    expect(conBajas.status).toBe(200);
    expect(conBajas.body).toHaveLength(2);
    expect(conBajas.body[1]).toMatchObject({ activo: false, dadoDeBajaEn: AHORA_ISO });
  });

  it('financiera crea → 201 con el tipo y auditoría create sobre flito_servicio_adicional_tipo', async () => {
    insertMock.mockReturnValueOnce(chain([filaTipo()]));
    const app = await buildApp();
    const r = await request(app).post(SA).set('Authorization', await auth('financiera'))
      .send({ nombre: 'Peritaje', descripcion: 'Avalúo técnico', valor: 85000 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ id: ID_SA, nombre: 'Peritaje', valor: 85000, activo: true, creadoPorId: 1 });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'create', resource: 'flito_servicio_adicional_tipo', resourceId: ID_SA,
    }));
  });

  it('400 nombra el campo: nombre vacío, nombre de 121, valor -1, valor con 3 decimales, descripcion numérica; nada se inserta', async () => {
    const app = await buildApp();
    const token = await auth('financiera');
    for (const [cuerpo, campo] of [
      [{ nombre: '   ', valor: 1 }, 'nombre'],
      [{ nombre: 'x'.repeat(121), valor: 1 }, 'nombre'],
      [{ valor: 1 }, 'nombre'],
      [{ nombre: 'Peritaje', valor: -1 }, 'valor'],
      [{ nombre: 'Peritaje', valor: 1.005 }, 'valor'],
      [{ nombre: 'Peritaje', valor: '100' }, 'valor'],
      [{ nombre: 'Peritaje' }, 'valor'],
      [{ nombre: 'Peritaje', valor: 1, descripcion: 5 }, 'descripcion'],
    ] as const) {
      const r = await request(app).post(SA).set('Authorization', token).send(cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(400);
      expect(r.body.error, JSON.stringify(cuerpo)).toMatch(new RegExp(`Datos inválidos: .*${campo} `));
    }
    expect(insertMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('el nombre llega RECORTADO al servicio y descripcion: null se acepta', async () => {
    let values: unknown;
    insertMock.mockReturnValueOnce({ values: (v: unknown) => { values = v; return chain([filaTipo({ descripcion: null })]); } });
    const app = await buildApp();
    const r = await request(app).post(SA).set('Authorization', await auth('admin')).send({ nombre: '  Peritaje  ', descripcion: null, valor: 0 });
    expect(r.status).toBe(201);
    expect(values).toMatchObject({ nombre: 'Peritaje', descripcion: null, valor: '0' });
  });

  it('nombre duplicado entre activos → 409 NOMBRE_DUPLICADO con el tipo que choca, sin auditoría', async () => {
    insertMock.mockReturnValueOnce(rechazo23505());
    selectMock.mockReturnValueOnce(chain([{ id: 'd-1', nombre: 'Diagnóstico' }]));
    const app = await buildApp();
    const r = await request(app).post(SA).set('Authorization', await auth('financiera')).send({ nombre: 'DIAGNÓSTICO', valor: 1 });
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: expect.stringMatching(/ese nombre/), codigo: 'NOMBRE_DUPLICADO', choca: { id: 'd-1', nombre: 'Diagnóstico' } });
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('servicios adicionales — editar y dar de baja (AC7, AC8)', () => {
  it('PATCH {valor} → 200 con el tipo refrescado y auditoría update', async () => {
    updateMock.mockReturnValueOnce(chain([filaTipo({ valor: '90000.00' })]));
    const app = await buildApp();
    const r = await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', await auth('financiera')).send({ valor: 90000 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: ID_SA, valor: 90000, actualizadoPorId: 1 });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'update', resource: 'flito_servicio_adicional_tipo', resourceId: ID_SA, detail: expect.stringMatching(/valor/),
    }));
  });

  it('PATCH con cuerpo vacío → 400 «Nada que actualizar»; con nombre de 121 → 400 nombre; nada se escribe', async () => {
    const app = await buildApp();
    const token = await auth('admin');
    const vacio = await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', token).send({});
    expect(vacio.status).toBe(400);
    expect(vacio.body.error).toMatch(/Nada que actualizar/);
    const largo = await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', token).send({ nombre: 'x'.repeat(121) });
    expect(largo.status).toBe(400);
    expect(largo.body.error).toMatch(/nombre /);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('PATCH a un nombre que ya usa otro activo → 409 NOMBRE_DUPLICADO', async () => {
    updateMock.mockReturnValueOnce(rechazo23505());
    selectMock.mockReturnValueOnce(chain([{ id: 'd-1', nombre: 'Diagnóstico' }]));
    const app = await buildApp();
    const r = await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', await auth('financiera')).send({ nombre: 'diagnostico' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'NOMBRE_DUPLICADO', choca: { id: 'd-1' } });
  });

  it('PATCH a inexistente o dado de baja → 404 (cero filas); a un id que no es uuid → 404 SIN tocar la base', async () => {
    updateMock.mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const token = await auth('admin');
    const noHay = await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', token).send({ valor: 1 });
    expect(noHay.status).toBe(404);
    expect(updateMock).toHaveBeenCalledTimes(1);
    const noUuid = await request(app).patch(`${SA}/no-es-uuid`).set('Authorization', token).send({ valor: 1 });
    expect(noUuid.status).toBe(404);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('POST /:id/baja → 200 con activo=false y dadoDeBajaEn; auditoría update «dado de baja»; segunda baja → 404', async () => {
    updateMock
      .mockReturnValueOnce(chain([filaTipo({ activo: false, dadoDeBajaEn: new Date(AHORA_ISO), dadoDeBajaPorId: 1 })]))
      .mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const token = await auth('financiera');
    const r = await request(app).post(`${SA}/${ID_SA}/baja`).set('Authorization', token);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: ID_SA, activo: false, dadoDeBajaEn: AHORA_ISO, dadoDeBajaPorId: 1 });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'update', resource: 'flito_servicio_adicional_tipo', resourceId: ID_SA, detail: expect.stringMatching(/dado de baja/),
    }));
    const otraVez = await request(app).post(`${SA}/${ID_SA}/baja`).set('Authorization', token);
    expect(otraVez.status).toBe(404);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('baja sobre un id que no es uuid → 404 sin tocar la base; DELETE y reactivar NO existen (404 de ruta)', async () => {
    const app = await buildApp();
    const token = await auth('admin');
    expect((await request(app).post(`${SA}/nada/baja`).set('Authorization', token)).status).toBe(404);
    expect((await request(app).delete(`${SA}/${ID_SA}`).set('Authorization', token)).status).toBe(404);
    expect((await request(app).post(`${SA}/${ID_SA}/reactivar`).set('Authorization', token)).status).toBe(404);
    expect((await request(app).patch(`${SA}/${ID_SA}`).set('Authorization', token).send({ activo: true })).status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });
});

describe('servicios adicionales — acceso por función, no por rol (AC9)', () => {
  const llamadas = (app: express.Express, token: string) => [
    ['GET', request(app).get(SA).set('Authorization', token)],
    ['POST', request(app).post(SA).set('Authorization', token).send({ nombre: 'X', valor: 1 })],
    ['PATCH', request(app).patch(`${SA}/${ID_SA}`).set('Authorization', token).send({ valor: 1 })],
    ['BAJA', request(app).post(`${SA}/${ID_SA}/baja`).set('Authorization', token)],
  ] as const;

  it('auditor y cliente → 403 en los cuatro endpoints, antes de tocar la base', async () => {
    const app = await buildApp();
    const cliente = `Bearer ${await testToken({ sub: 1, username: 'u', role: 'cliente' })}`;
    for (const token of [await auth('auditor'), cliente]) {
      for (const [nombre, req] of llamadas(app, token)) {
        const r = await req;
        expect(r.status, nombre).toBe(403);
        expect(r.body.funcion, nombre).toMatch(/^parametrizacion\.servicios_adicionales\./);
      }
    }
    expect(selectMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('cada ruta exige SU función: financiera con solo `listar` → 200 en GET y 403 con la función exacta en las escrituras', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const app = await buildApp();
    const soloListar = await tokenConFunciones(75, 'financiera', ['parametrizacion.servicios_adicionales.listar']);
    const [[, get], [, post], [, patch], [, baja]] = llamadas(app, soloListar);
    expect((await get).status).toBe(200);
    expect((await post).body).toMatchObject({ funcion: 'parametrizacion.servicios_adicionales.crear' });
    expect((await patch).body).toMatchObject({ funcion: 'parametrizacion.servicios_adicionales.editar' });
    expect((await baja).body).toMatchObject({ funcion: 'parametrizacion.servicios_adicionales.dar_de_baja' });
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('admin (reparto de la 0191) → nunca 403: 200 en GET, 201 en POST, 200 en PATCH y en baja', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockReturnValueOnce(chain([filaTipo()]));
    updateMock.mockReturnValueOnce(chain([filaTipo()])).mockReturnValueOnce(chain([filaTipo({ activo: false, dadoDeBajaEn: new Date(AHORA_ISO), dadoDeBajaPorId: 1 })]));
    const app = await buildApp();
    const [[, get], [, post], [, patch], [, baja]] = llamadas(app, await auth('admin'));
    expect((await get).status).toBe(200);
    expect((await post).status).toBe(201);
    expect((await patch).status).toBe(200);
    expect((await baja).status).toBe(200);
  });
});

// ───────── Épica #14713: reconciliación al cambiar modalidad o autogestión ─────────

const RETIRO = { concepto: 'impuesto', revisados: 3, borrados: 2, conservados: { conDatos: 1, excepcion: 0, compartido: 0 } };
const ARRANQUE = {
  id: 'a0000000-0000-4000-8000-000000000001', concepto: 'impuesto', estado: 'en_curso', revisados: 0, creados: 0,
  bloqueados: 0, fallidos: 0, reintentando: false, creadoEn: '2026-12-03T10:00:00.000Z', terminadoEn: null,
};

/** POST de modalidad: organismo existe, vigente `anterior` dentro de la tx, DTO al final. */
function modalidadDesde(anterior: string, despues: string) {
  selectMock
    .mockReturnValueOnce(chain([{ codigo: '25286' }]))
    .mockReturnValueOnce(chain(anterior === 'autogestionado' ? [] : [{ modalidad: anterior }]))
    .mockReturnValueOnce(chain([{ codigo: '25286', alias: 'Funza', activo: true, flitoUmbralOcr: null }]))
    .mockReturnValueOnce(chain([{ modalidad: despues }]));
  const execute = vi.fn();
  const tx = { select: selectMock, execute, update: () => chain([]), insert: () => chain([]) };
  transactionMock.mockImplementationOnce(async (fn: (t: unknown) => unknown) => fn(tx));
  return { tx, execute };
}

describe('Épica #14713 — POST /organismos/:codigo/modalidad reconcilia en el guardado', () => {
  it('a autogestionado → retira en la tx y responde `reconciliacion.retiros`; auditoría con contadores', async () => {
    const { tx, execute } = modalidadDesde('requiere_gestion', 'autogestionado');
    retirarMock.mockResolvedValueOnce(RETIRO);
    const app = await buildApp();
    const r = await request(app).post('/api/flito/parametrizacion/organismos/25286/modalidad')
      .set('Authorization', await auth('admin')).send({ modalidad: 'autogestionado', motivo: 'la secretaría lo cobra directo' });
    expect(r.status).toBe(200);
    expect(r.body.modalidadVigente).toBe('autogestionado');
    expect(r.body.reconciliacion).toEqual({ retiros: [RETIRO], arranques: [] });
    expect(execute).toHaveBeenCalledTimes(1); // candado del organismo
    expect(retirarMock).toHaveBeenCalledWith(tx, expect.objectContaining({
      concepto: 'impuesto', ambito: { tipo: 'organismo', organismoCodigo: '25286' },
    }));
    expect(encolarMock).not.toHaveBeenCalled();
    expect(auditMock.mock.calls[0]![1].detail).toContain('retiro impuesto: 2 borrados de 3');
  });

  it('a requiere_gestion → encola el arranque y responde `reconciliacion.arranques`', async () => {
    modalidadDesde('autogestionado', 'requiere_gestion');
    encolarMock.mockResolvedValueOnce(ARRANQUE);
    const app = await buildApp();
    const r = await request(app).post('/api/flito/parametrizacion/organismos/25286/modalidad')
      .set('Authorization', await auth('admin')).send({ modalidad: 'requiere_gestion', motivo: 'FLITO gestiona desde hoy' });
    expect(r.status).toBe(200);
    expect(r.body.reconciliacion).toEqual({ retiros: [], arranques: [ARRANQUE] });
    expect(retirarMock).not.toHaveBeenCalled();
  });

  it('sin permiso (auditor) → 403 y no reconcilia', async () => {
    const app = await buildApp();
    const r = await request(app).post('/api/flito/parametrizacion/organismos/25286/modalidad')
      .set('Authorization', await auth('auditor')).send({ modalidad: 'autogestionado', motivo: 'la secretaría lo cobra directo' });
    expect(r.status).toBe(403);
    expect(retirarMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe('Épica #14713 — PATCH /companias/:id reconcilia la autogestión de SOAT e impuestos', () => {
  it('impuestos false → true retira y SOAT true → false encola; respuesta con `reconciliacion`', async () => {
    capturarUpdate(
      compania({ impuestosAutogestionable: true, soatAutogestionable: false }),
      { impuestosAutogestionable: false, soatAutogestionable: true },
    );
    retirarMock.mockResolvedValueOnce(RETIRO);
    encolarMock.mockResolvedValueOnce({ ...ARRANQUE, concepto: 'soat' });
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin')).send({ impuestosAutogestionable: true, soatAutogestionable: false });
    expect(r.status).toBe(200);
    expect(r.body.reconciliacion).toEqual({ retiros: [RETIRO], arranques: [{ ...ARRANQUE, concepto: 'soat' }] });
    expect(retirarMock.mock.calls[0]![1]).toMatchObject({ concepto: 'impuesto', ambito: { tipo: 'compania', companiaId: 1 } });
    expect(encolarMock.mock.calls[0]![1]).toMatchObject({ concepto: 'soat', ambito: { tipo: 'compania', companiaId: 1 } });
  });

  it('un fallo de la reconciliación revierte el guardado: 500 y sin auditoría', async () => {
    capturarUpdate(compania({ impuestosAutogestionable: true }), { impuestosAutogestionable: false });
    retirarMock.mockRejectedValueOnce(new Error('falla'));
    const app = await buildApp();
    app.use((_e: unknown, _q: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }, _n: unknown) => res.status(500).json({}));
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin')).send({ impuestosAutogestionable: true });
    expect(r.status).toBe(500);
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('PATCH que reenvía el mismo valor → `reconciliacion: null` y no reconcilia', async () => {
    capturarUpdate(compania({ soatAutogestionable: true }), { soatAutogestionable: true });
    const app = await buildApp();
    const r = await request(app).patch('/api/flito/parametrizacion/companias/1')
      .set('Authorization', await auth('admin')).send({ soatAutogestionable: true });
    expect(r.status).toBe(200);
    expect(r.body.reconciliacion).toBeNull();
    expect(retirarMock).not.toHaveBeenCalled();
    expect(encolarMock).not.toHaveBeenCalled();
  });
});

describe('Épica #14713 — avance de la reconciliación, una ruta por ámbito', () => {
  const ORG = '/api/flito/parametrizacion/organismos';
  const CIA = '/api/flito/parametrizacion/companias';

  it.each([
    ['código de organismo con guion', `${ORG}/25-28/reconciliaciones`],
    ['código de organismo de más de 5', `${ORG}/252860/reconciliaciones`],
    ['id de compañía no numérico', `${CIA}/abc/reconciliaciones`],
    ['id de compañía cero', `${CIA}/0/reconciliaciones`],
    ['id de compañía negativo', `${CIA}/-3/reconciliaciones`],
    ['id de compañía decimal', `${CIA}/1.5/reconciliaciones`],
  ])('%s → 400', async (_n, url) => {
    const app = await buildApp();
    const r = await request(app).get(url).set('Authorization', await auth('admin'));
    expect(r.status).toBe(400);
    expect(leerArranquesMock).not.toHaveBeenCalled();
  });

  it.each([
    ['organismo', `${ORG}/25286/reconciliaciones`],
    ['compañía', `${CIA}/7/reconciliaciones`],
  ])('%s sin la función del ámbito → 403', async (_n, url) => {
    const app = await buildApp();
    const r = await request(app).get(url).set('Authorization', await auth('gestor_impuestos'));
    expect(r.status).toBe(403);
    expect(leerArranquesMock).not.toHaveBeenCalled();
  });

  it.each([
    [`${ORG}/25286/reconciliaciones`, { tipo: 'organismo', organismoCodigo: '25286' }],
    [`${CIA}/7/reconciliaciones`, { tipo: 'compania', companiaId: 7 }],
  ])('%s con permiso → 200 con los arranques del ámbito', async (url, ambito) => {
    leerArranquesMock.mockResolvedValueOnce([ARRANQUE]);
    const app = await buildApp();
    const r = await request(app).get(url).set('Authorization', await auth('auditor'));
    expect(r.status).toBe(200);
    expect(r.body).toEqual([ARRANQUE]);
    expect(leerArranquesMock).toHaveBeenCalledWith(ambito);
  });
});
