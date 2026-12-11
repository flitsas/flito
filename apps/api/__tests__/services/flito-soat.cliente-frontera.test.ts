// HU #11913 (Feature #11912) — la frontera del rol `cliente`: qué puede PEDIR y qué se le RESPONDE.
//
// Es la corrección del FAIL de `security-agent` sobre esta misma HU, y son tres cosas distintas que
// se prueban juntas porque las tres nacen del mismo hecho: `cliente` es el primer principal externo
// a FLIT, y hasta este PR «autenticado» significaba «empleado de la operación».
//
//   B1 · Negación por defecto. Un JWT `cliente` alcanzaba `GET /api/vehicles` (nombre y cédula del
//        propietario de TODAS las compañías, 500 por página), `POST /api/runt/consulta-persona` (el
//        RUNT de cualquier cédula colombiana) y siete rutas más, porque esos routers montan
//        `authMiddleware` sin `requireRole`. Ahora solo pasa lo declarado para su enlace (HU #12875).
//   B2 · Proyección por rol. El aislamiento por compañía (probado en
//        `flito-soat.cliente-aislamiento.test.ts`) decide QUÉ FILAS ve; esto decide QUÉ CAMPOS de
//        esas filas. La forma de la respuesta se diseñó para lectores internos.
//   B3 · Registro de acceso a PII (Ley 1581 art. 17, AGENTS.md §16): el módulo no llamaba a
//        `logPiiAccess` en ningún punto y entrega cédulas.
//
// ── Cómo se mide, que es la mitad del asunto ─────────────────────────────────────────────────────
//
// El mock `chain` del repo devuelve la fila ENTERA aunque el `select` pidiera menos, así que un test
// de «el campo no viene» puede pasar sin comprobar nada. Por eso los asertos de B2 se hacen sobre
// `Object.keys()` del objeto que la RUTA SERIALIZA —la respuesta HTTP—, con un mock que devuelve
// deliberadamente la fila completa con todos los campos internos rellenos: si la proyección
// desaparece, esos campos aparecen en la respuesta y el test cae. Comprobado con ONCE mutantes, uno
// por corrección: `sinCamposInternos` sin borrar nada, la guarda de la frontera sustituida por `next()`,
// el patrón `:id` convertido en prefijo laxo, el `registrarAccesoSoat` de la cola quitado, el recorte
// del historial ignorado, el filtro por tipo de los soportes anulado, las facetas volviendo a
// consultar proveedores, el `motivo` del historial sirviéndose verbatim, las tres plantillas
// devueltas a su forma con importe y uuid, y —en `flito-soat.cliente-aislamiento.test.ts`— el saneo
// de los filtros `gestion`/`proveedores` desactivado. Los once mueren.
//
// ── Segunda ronda (los dos bloqueantes que atravesaban la proyección) ────────────────────────────
//
// La proyección del DTO no valía por sí sola: el `motivo` del historial devolvía en texto libre tres
// de los cinco campos quitados —el importe en TODA transición a `pagado`, el uuid del proveedor en
// los dos traspasos—, y los filtros `?gestion=` y `?proveedores=` eran un ORÁCULO que reconstruía
// esos mismos campos fila a fila. Se cierran las dos puntas: la plantilla deja de escribirlos (se
// mide aquí, sobre lo que el servicio INSERTA) y el campo entero se calla para el lector externo.
//
// Y la contraparte, que es el requisito duro de esta corrección: los 11 roles internos no cambian de
// comportamiento. Cada afirmación de negación tiene su pareja de no-regresión con un rol interno.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { catalogoCompleto, repartoDePartida } from '../../src/modules/permisos/catalogo.js';
import { expandir } from '../../src/modules/permisos/arbol/expansion.js';
import { conAlcance } from '../helpers/frontera.js';

const selectMock = vi.fn();

// Bug #14815: el gancho de bolsa del módulo dueño se prueba contra PostgreSQL en flito-bolsas-descuento-pago.test.ts;
// aquí (BD simulada) se sustituye por funciones vacías para no exigirle al stub de la tx las lecturas del libro.
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', () => ({
  cobrarPagoImpuesto: vi.fn(), cobrarPagoSoat: vi.fn(), cobrarPagoDerecho: vi.fn(),
  bolsaAlReversarImpuesto: vi.fn(), bolsaAlReversarSoat: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn(),
  PeriodoCerradoError: class PeriodoCerradoError extends Error {}, cuerpoPeriodoCerrado: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({
  db: {
    // `selectDistinct` comparte el espía con `select`: las facetas lo usan y el conteo de consultas
    // de esta prueba tiene que verlas todas.
    select: selectMock, selectDistinct: selectMock,
    insert: vi.fn(), update: vi.fn(), delete: vi.fn(),
    transaction: vi.fn(), execute: vi.fn().mockResolvedValue([]),
  },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

/** Igual que en `clients-listado.pii.test.ts`: se fija el CONTRATO del helper, no la forma del INSERT. */
const logPiiAccessMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/pii-audit.js', () => ({
  logPiiAccess: (...args: unknown[]) => logPiiAccessMock(...args),
}));

/** Enlaces firmados: lo que importa aquí es QUÉ soportes salen, no cómo se firma su URL. */
vi.mock('../../src/services/storage.js', () => ({
  firmarDescargaEntidad: (key: string) => `/api/files?k=${key}`,
  uploadEntityDocument: vi.fn(),
  presignedGetEntityDocument: vi.fn(),
}));

/** El RUNT es una dependencia externa de pago: se afirma si se LLAMA, no lo que devuelve. */
const consultarPersonaRuntMock = vi.fn().mockResolvedValue({ ok: true, data: {} });
const consultarVehiculoRuntMock = vi.fn().mockResolvedValue({ ok: true, data: {} });
vi.mock('../../src/modules/runt/runt.service.js', () => ({
  consultarPersonaRunt: (...a: unknown[]) => consultarPersonaRuntMock(...a),
  consultarVehiculoRunt: (...a: unknown[]) => consultarVehiculoRuntMock(...a),
}));

const { RUTAS_TRANSVERSALES, esRutaTransversal } =
  await import('../../src/shared/middleware/frontera-enlace.js');
const { CAMPOS_PII_SOAT, CAMPOS_PII_SOAT_SIN_PROPIETARIO, RECURSO_SOAT } = await import('../../src/modules/flito-soat/flito-soat.pii.js');
const { AUTOR_INTERNO_ANONIMO } = await import('../../src/shared/historial/estado-historial.js');

beforeEach(() => {
  selectMock.mockReset();
  logPiiAccessMock.mockClear();
  consultarPersonaRuntMock.mockClear();
  consultarVehiculoRuntMock.mockClear();
});

/**
 * Los routers REALES, montados en sus prefijos REALES.
 *
 * Los prefijos importan: el guarda compara `req.originalUrl` contra patrones absolutos, así que
 * montar el router de SOAT en otro sitio probaría otra cosa. Son los mismos de `app.ts`.
 */
async function buildApp() {
  const app = express();
  app.use(express.json());
  const [vehiculos, runt, soat] = await Promise.all([
    import('../../src/modules/vehicles/vehicles.routes.js'),
    import('../../src/modules/runt/runt.routes.js'),
    import('../../src/modules/flito-soat/flito-soat.routes.js'),
  ]);
  app.use('/api/vehicles', vehiculos.default);
  app.use('/api/runt', runt.default);
  app.use('/api/flito/soat', conAlcance('soat', soat.default));
  return app;
}

const auth = async (role: string, sub = 1) => `Bearer ${await testToken({ sub, username: 'u', role: role as never })}`;

const SOAT_ID = '00000000-0000-0000-0000-0000000000aa';

/**
 * Los roles a los que la foto del catálogo concede un código (lo que `testToken` les da por rol). HU #13588: con el
 * resolutor, porque `vehicles.vehiculos.consultar` ya no es fila propia: la da el ítem (Vehículos, SOAT, Flota, Trámite).
 */
const operacionesDePartidaDe = (codigo: string) => {
  const porRol = new Map<string, string[]>();
  for (const [r, c] of repartoDePartida(catalogoCompleto())) porRol.set(r, [...(porRol.get(r) ?? []), c]);
  return [...porRol].filter(([, cs]) => expandir(cs).has(codigo)).map(([r]) => r);
};

/** Los 11 roles que YA existían. Ninguno puede cambiar de comportamiento por esta corrección. */
const ROLES_INTERNOS = [
  'admin', 'proveedor', 'transito', 'compliance', 'lider_pesv', 'supervisor_flota',
  'conductor', 'auditor', 'gestor_impuestos', 'mensajero', 'financiera',
] as const;

// ─────────────────────────── B1 · negación por defecto ──────────────────────────────────────────

describe('B1 — lo que el `cliente` NO puede pedir (y los internos sí siguen pudiendo)', () => {
  it('GET /api/vehicles → 403 para `cliente`, y la consulta ni se emite', async () => {
    const r = await request(await buildApp()).get('/api/vehicles?limit=500')
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(403);
    // El mismo cuerpo que `requireRole`: quien sondea no puede distinguir «no está en mi lista» de
    // «exige otro rol», y por tanto no puede usar la diferencia para mapear la API.
    expect(r.body).toEqual({ error: 'Sin permisos' });
    // Lo que de verdad se comprueba: el handler NUNCA corrió. Un 403 emitido después de leer el
    // padrón seguiría siendo una lectura del padrón.
    expect(selectMock).not.toHaveBeenCalled();
  });

  // HU #13423: GET /api/vehicles dejó de bastar con la sesión y pide `vehicles.vehiculos.consultar`
  // (copia viva de las páginas que lo llaman). La frontera sigue igual para los internos: los que
  // tienen la función entran como antes; los que no, reciben el 403 del MOTOR (con `funcion`), no el
  // de la frontera.
  it('los roles SIN enlace con `vehicles.vehiculos.consultar` siguen entrando a GET /api/vehicles; los de enlace reciben el 403 de la frontera; el resto, el del motor', async () => {
    const app = await buildApp();
    const conFuncion = new Set(operacionesDePartidaDe('vehicles.vehiculos.consultar'));
    expect([...conFuncion].sort()).toEqual(['admin', 'auditor', 'lider_pesv', 'proveedor', 'supervisor_flota']);
    // HU #12875 (AC2/AC7): los roles de fábrica con enlace no alcanzan `/api/vehicles` (montaje sin
    // `conAlcance`), aunque tengan la función: `proveedor` la pierde hasta que un módulo la declare.
    const conEnlace = new Set(['proveedor', 'transito', 'gestor_impuestos']);
    for (const rol of ROLES_INTERNOS) {
      selectMock.mockReturnValue(chain([
        { id: 1, vin: 'VIN1', plate: 'ABC123', ownerName: 'PEDRO GÓMEZ', ownerDocument: '79345612' },
      ]));
      const r = await request(app).get('/api/vehicles').set('Authorization', await auth(rol));
      if (conEnlace.has(rol)) {
        expect(r.status, `rol ${rol}`).toBe(403);
        expect(r.body, `rol ${rol}`).toEqual({ error: 'Sin permisos' });
      } else if (conFuncion.has(rol)) {
        expect(r.status, `rol ${rol}`).toBe(200);
        expect(r.body[0].vin, `rol ${rol}`).toBe('VIN1');
      } else {
        expect(r.status, `rol ${rol}`).toBe(403);
        expect(r.body, `rol ${rol}`).toMatchObject({ funcion: 'vehicles.vehiculos.consultar' });
      }
    }
  });

  it('POST /api/runt/consulta-persona → 403 y el RUNT no se consulta (modelo de pago)', async () => {
    const r = await request(await buildApp()).post('/api/runt/consulta-persona')
      .set('Authorization', await auth('cliente'))
      .send({ documento: '79345612', tipoDocumento: 'CC' });

    expect(r.status).toBe(403);
    expect(consultarPersonaRuntMock).not.toHaveBeenCalled();
  });

  it('un rol interno SÍ consulta el RUNT: la corrección no toca esa puerta', async () => {
    const r = await request(await buildApp()).post('/api/runt/consulta-persona')
      .set('Authorization', await auth('admin'))
      .send({ documento: '79345612', tipoDocumento: 'CC' });

    expect(r.status).not.toBe(403);
    expect(consultarPersonaRuntMock).toHaveBeenCalledTimes(1);
  });

  it('las 9 mutaciones de flito-soat quedan negadas DOS veces (guarda + requireRole)', async () => {
    const app = await buildApp();
    const mutaciones: Array<[string, unknown]> = [
      ['/api/flito/soat/enviar', { ids: [SOAT_ID], gestionOperaciones: true }],
      [`/api/flito/soat/${SOAT_ID}/rechazar`, { motivo: 'x' }],
      [`/api/flito/soat/${SOAT_ID}/reactivar`, { motivo: 'x' }],
      [`/api/flito/soat/${SOAT_ID}/reversar`, { estadoDestino: 'pendiente', motivo: 'motivo' }],
      [`/api/flito/soat/${SOAT_ID}/proveedor`, { proveedorSoatId: SOAT_ID, motivo: 'x' }],
      [`/api/flito/soat/${SOAT_ID}/asumir-operaciones`, { motivo: 'motivo' }],
      [`/api/flito/soat/${SOAT_ID}/devolver-gestor`, { proveedorSoatId: SOAT_ID, motivo: 'motivo' }],
      [`/api/flito/soat/${SOAT_ID}/factura`, {}],
      ['/api/flito/soat/facturas', {}],
    ];
    for (const [ruta, cuerpo] of mutaciones) {
      const r = await request(app).post(ruta).set('Authorization', await auth('cliente')).send(cuerpo);
      expect(r.status, ruta).toBe(403);
      expect(selectMock, ruta).not.toHaveBeenCalled();
    }
  });
});

describe('B1 — lo que el `cliente` SÍ puede pedir: su única pantalla, entera', () => {
  /** Encola lo que la cola consulta: `contextoSoat`, el conteo, la página y los trámites. */
  const colaVacia = () => {
    selectMock.mockReturnValueOnce(chain([{ c: 7 }]));
    selectMock.mockReturnValueOnce(chain([{ total: 0 }]));
    selectMock.mockReturnValueOnce(chain([]));
  };

  it('GET /api/flito/soat → 200', async () => {
    colaVacia();
    const r = await request(await buildApp()).get('/api/flito/soat?estado=pagado')
      .set('Authorization', await auth('cliente'));
    expect(r.status).toBe(200);
  });

  it('GET /api/flito/soat/facetas → 200', async () => {
    selectMock.mockReturnValueOnce(chain([{ c: 7 }]));
    selectMock.mockReturnValue(chain([]));
    const r = await request(await buildApp()).get('/api/flito/soat/facetas')
      .set('Authorization', await auth('cliente'));
    expect(r.status).toBe(200);
  });

  it('detalle, historial y soportes llegan al handler (404 del aislamiento, NUNCA 403 del guarda)', async () => {
    const app = await buildApp();
    for (const ruta of [`/api/flito/soat/${SOAT_ID}`, `/api/flito/soat/${SOAT_ID}/historial`, `/api/flito/soat/${SOAT_ID}/soportes`]) {
      selectMock.mockReset();
      selectMock.mockReturnValueOnce(chain([{ c: 7 }])); // contextoSoat
      selectMock.mockReturnValueOnce(chain([]));         // buscarConAcceso → no existe
      const r = await request(app).get(ruta).set('Authorization', await auth('cliente'));
      // 404 y no 403: la pertenencia la resuelve `buscarConAcceso`, y el guarda ya lo dejó pasar.
      expect(r.status, ruta).toBe(404);
    }
  });
});

// HU #12875: la lista por ruta del canal externo se retiró. SOAT se abre por MONTAJE
// (`conAlcance('soat', …)`, probado en `frontera-por-enlace.test.ts`); lo que queda como lista por
// ruta son las TRANSVERSALES de sesión, y su forma (patrón anclado, `:id` de un segmento, porqué
// escrito) se sigue fijando aquí.
describe('B1 — las rutas transversales, como función pura (el patrón, no el prefijo)', () => {
  it('ninguna ruta de SOAT es transversal: el módulo entra por su montaje, no por la lista', () => {
    expect(esRutaTransversal('POST', '/api/flito/soat/enviar')).toBe(false);
    expect(esRutaTransversal('GET', '/api/flito/soat')).toBe(false);
    expect(esRutaTransversal('GET', `/api/flito/soat/${SOAT_ID}`)).toBe(false);
  });

  it('`:id` casa UN segmento y no una cola entera; el patrón está anclado por los dos extremos', () => {
    expect(esRutaTransversal('PATCH', '/api/users/5/password')).toBe(true);
    expect(esRutaTransversal('PATCH', '/api/users/5/password/otra')).toBe(false);
    expect(esRutaTransversal('PATCH', '/api/users/5')).toBe(false);
    expect(esRutaTransversal('GET', '/api/auth/me-interno')).toBe(false);
    expect(esRutaTransversal('GET', '/otra/api/auth/me')).toBe(false);
  });

  it('las nueve rutas que el auditor midió como alcanzables no son transversales', () => {
    const auditadas: Array<[string, string]> = [
      ['GET', '/api/vehicles'],
      ['GET', '/api/vehicles/1HGCM82633A004352/historial'],
      ['GET', '/api/vehicles/1HGCM82633A004352/certificado'],
      ['POST', '/api/runt/consulta-persona'],
      ['POST', '/api/runt/consulta-vehiculo'],
      ['POST', '/api/runt/ocr-cedula'],
      ['POST', '/api/simit/consulta'],
      ['GET', '/api/fasecolda/buscar'],
      ['GET', '/api/mercadolibre/precio'],
    ];
    for (const [metodo, ruta] of auditadas) {
      expect(esRutaTransversal(metodo, ruta), `${metodo} ${ruta}`).toBe(false);
    }
  });

  it('la sesión de la SPA entra entera: `/auth/me` y `/auth/logout` incluidos', () => {
    expect(esRutaTransversal('GET', '/api/auth/me')).toBe(true);
    expect(esRutaTransversal('POST', '/api/auth/logout')).toBe(true);
    // Y nada más de `auth`: el resto del router no se abre por vecindad.
    expect(esRutaTransversal('POST', '/api/auth/login')).toBe(false);
    expect(esRutaTransversal('GET', '/api/auth/logout')).toBe(false);
  });

  it('cada entrada declarada casa con su propio patrón y lleva escrito su porqué', () => {
    expect(RUTAS_TRANSVERSALES.length).toBeGreaterThan(0);
    for (const r of RUTAS_TRANSVERSALES) {
      const concreta = r.patron.replace(':id', '5');
      expect(esRutaTransversal(r.metodo, concreta), `${r.metodo} ${concreta}`).toBe(true);
      expect(r.porque.trim().length, `${r.metodo} ${r.patron}`).toBeGreaterThan(20);
      expect(r.patron.startsWith('/api/'), r.patron).toBe(true);
    }
  });
});

// ─────────────────────────── B2 · proyección por rol ────────────────────────────────────────────

/** Una fila COMPLETA, con todos los campos internos rellenos: el mock no esconde nada. */
const FILA_COLA = {
  id: SOAT_ID, vin: 'VIN0001', estado: 'pagado', proveedorSoatId: 'prov-uuid',
  gestionOperaciones: false, enviadoEn: new Date('2026-08-01T10:00:00Z'),
  pagadoEn: new Date('2026-08-05T10:00:00Z'), valorPagado: '412300', motivoRechazo: null,
  createdAt: new Date('2026-07-30T10:00:00Z'), placa: 'ABC123', marca: 'MAZDA', linea: 'CX-30',
  cilindraje: '2000', carroceria: 'CAMIONETA', tipoServicio: 'PARTICULAR',
  companiaNombre: 'ACME S.A.S.', organismoNombre: 'Chía', proveedorSoatNombre: 'SEGUROS XYZ',
  proveedorSlaHoras: 24, enviadoPorNombre: 'Ana Gómez',
};

/** Los cinco campos que la operación se queda para sí. */
const SOLO_INTERNOS = ['proveedorSoatId', 'proveedorSoatNombre', 'gestionOperaciones', 'enviadoPorNombre', 'valorPagado'];

function encolarCola(rolCliente: boolean) {
  if (rolCliente) selectMock.mockReturnValueOnce(chain([{ c: 7 }])); // contextoSoat
  selectMock.mockReturnValueOnce(chain([{ total: 1 }]));             // conteo
  selectMock.mockReturnValueOnce(chain([FILA_COLA]));                // página
  selectMock.mockReturnValueOnce(chain([]));                         // trámites (→ sin compradores)
}

describe('B2 — la cola servida al `cliente` no lleva la trastienda de FLITO', () => {
  it('cliente: ni proveedor, ni SLA, ni valorPagado, ni el empleado que lo despachó', async () => {
    encolarCola(true);
    const r = await request(await buildApp()).get('/api/flito/soat')
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    const item = r.body.items[0];
    // Sobre las CLAVES del objeto serializado, no sobre lo que el mock devolvió: `chain` entrega la
    // fila entera aunque el `select` pidiera menos, así que un `toBeUndefined()` sobre un valor no
    // demostraría que la proyección existe.
    for (const campo of [...SOLO_INTERNOS, 'proveedorSlaHoras']) {
      expect(Object.keys(item), campo).not.toContain(campo);
    }
    // Y lo suyo sigue llegando: sin esto, «no ve nada» pasaría el test igual.
    expect(item).toMatchObject({ id: SOAT_ID, placa: 'ABC123', estado: 'pagado', companiaNombre: 'ACME S.A.S.' });
  });

  it('admin: la misma fila con TODO, como antes de la corrección (no-regresión)', async () => {
    encolarCola(false);
    const r = await request(await buildApp()).get('/api/flito/soat')
      .set('Authorization', await auth('admin'));

    expect(r.status).toBe(200);
    const item = r.body.items[0];
    for (const campo of SOLO_INTERNOS) expect(Object.keys(item), campo).toContain(campo);
    expect(item.proveedorSoatNombre).toBe('SEGUROS XYZ');
    expect(item.valorPagado).toBe(412300);
    expect(item.enviadoPorNombre).toBe('Ana Gómez');
  });

  it('las facetas del `cliente` no listan proveedores, y esa consulta ni se emite', async () => {
    selectMock.mockReturnValueOnce(chain([{ c: 7 }]));  // contextoSoat
    selectMock.mockReturnValue(chain([]));              // compañías y organismos
    const r = await request(await buildApp()).get('/api/flito/soat/facetas')
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    expect(r.body.proveedores).toEqual([]);
    // `contextoSoat` + compañías + organismos. La cuarta sería la de proveedores: no se lee lo que
    // no se va a devolver.
    expect(selectMock).toHaveBeenCalledTimes(3);
  });
});

describe('B2 — el detalle y su volcado de OCR', () => {
  const encolarDetalle = (rolCliente: boolean, companiaId = 7) => {
    if (rolCliente) selectMock.mockReturnValueOnce(chain([{ c: 7 }]));
    selectMock.mockReturnValueOnce(chain([{
      soat: { id: SOAT_ID, companiaId, estado: 'pagado', proveedorSoatId: 'prov-uuid', gestionOperaciones: false, pagadoEn: new Date('2026-08-05T10:00:00Z'), extraccion: { valor: 412300, nitProveedor: '900123456' } },
      dentroDeFrontera: true,
    }]));
    selectMock.mockReturnValueOnce(chain([FILA_COLA])); // filas del detalle
    selectMock.mockReturnValueOnce(chain([{ concesion: null }])); // concesión de la compañía (Épica #14821)
    selectMock.mockReturnValueOnce(chain([]));          // trámites
  };

  it('cliente: sin campos internos y SIN `extraccion` (que es la factura de la aseguradora)', async () => {
    encolarDetalle(true);
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`)
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    for (const campo of [...SOLO_INTERNOS, 'extraccion']) {
      expect(Object.keys(r.body), campo).not.toContain(campo);
    }
    expect(r.body.pagadoEn).toBe('2026-08-05T10:00:00.000Z');
  });

  it('admin: el detalle completo, con `extraccion` (no-regresión)', async () => {
    encolarDetalle(false);
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`)
      .set('Authorization', await auth('admin'));

    expect(r.status).toBe(200);
    expect(r.body.extraccion).toEqual({ valor: 412300, nitProveedor: '900123456' });
    expect(r.body.valorPagado).toBe(412300);
  });
});

describe('B2 — el historial no entrega nombres, correos NI el motivo interno', () => {
  /**
   * El motivo es el REAL, el que escribe `marcarPagado()` en toda transición a `pagado`: hasta la
   * segunda ronda de seguridad llevaba el importe dentro, así que el `valorPagado` que el DTO le
   * quitaba al cliente volvía a salir por aquí, en texto y por el camino feliz. La plantilla ya no
   * lo mete —y esa mitad se prueba abajo, sobre el servicio— pero el texto libre que un empleado
   * escribe a mano no lo sanea ninguna plantilla: por eso el campo entero se calla.
   */
  const FILA_HISTORIAL = {
    id: 1, estadoAnterior: 'solicitado', estadoNuevo: 'pagado',
    motivo: 'Pago confirmado por factura. Valor 412300.',
    origen: 'usuario', usuarioNombre: 'Ana Gómez', usuarioEmail: 'ana.gomez@flit.com.co',
    creadoEn: new Date('2026-08-01T10:00:00Z'),
  };

  /**
   * Dos consultas y no cinco desde la HU #12078: la ruta ya no arma el detalle entero para tirarlo,
   * llama a `historialConAcceso()`, que aplica la MISMA frontera (`buscarConAcceso`) y de paso lee de
   * esa fila el `origen` que decide la proyección. Lo que se prueba aquí no cambia ni una línea.
   */
  const encolar = (rolCliente: boolean) => {
    if (rolCliente) selectMock.mockReturnValueOnce(chain([{ c: 7 }]));
    selectMock.mockReturnValueOnce(chain([{
      soat: {
        id: SOAT_ID, companiaId: 7, estado: 'pagado', origen: 'cliente',
        gestionOperaciones: false, proveedorSoatId: null, pagadoEn: null, extraccion: null,
      },
      dentroDeFrontera: true,
    }]));
    selectMock.mockReturnValueOnce(chain([FILA_HISTORIAL]));
  };

  it('cliente: el actor es la EMPRESA, y el motivo interno NO viaja (ni el importe que lleva dentro)', async () => {
    encolar(true);
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/historial`)
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    expect(r.body[0].usuario).toBe(AUTOR_INTERNO_ANONIMO);
    expect(r.body[0].motivo).toBeNull();
    // Lo que se persigue no es «el campo va vacío», es que el IMPORTE no salga por ninguna rendija
    // de esta respuesta. `valorPagado` está fuera del DTO; si el motivo lo reintroduce, da igual.
    expect(JSON.stringify(r.body)).not.toContain('412300');
    // El correo corporativo y el nombre tampoco se cuelan por ningún otro campo.
    expect(JSON.stringify(r.body)).not.toContain('ana.gomez@flit.com.co');
    expect(JSON.stringify(r.body)).not.toContain('Ana Gómez');
    // Y la línea de tiempo sigue siendo suya: qué pasó, desde dónde y cuándo.
    expect(r.body[0]).toMatchObject({
      estadoAnterior: 'solicitado', estadoNuevo: 'pagado', origen: 'usuario',
      creadoEn: '2026-08-01T10:00:00.000Z',
    });
  });

  it('admin: sigue viendo quién movió cada estado Y por qué (no-regresión)', async () => {
    encolar(false);
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/historial`)
      .set('Authorization', await auth('admin'));

    expect(r.status).toBe(200);
    expect(r.body[0].usuario).toBe('Ana Gómez');
    // El motivo NO se recorta para los internos: el historial es su herramienta de diagnóstico.
    expect(r.body[0].motivo).toBe('Pago confirmado por factura. Valor 412300.');
  });
});

describe('B2 — las plantillas del historial dejan de escribir datos internos en la frase', () => {
  /**
   * La otra punta del mismo bloqueante, y hace falta APARTE: callar el campo protege al cliente de
   * HOY, pero mientras la plantilla siga metiendo el importe en la frase, el dato queda ESCRITO en
   * `flito_estado_historial` y basta con que mañana alguien sirva ese campo a alguien de fuera —o
   * exporte la tabla— para que vuelva a salir. Se mide sobre lo que el servicio ESCRIBE en la fila
   * del historial, no sobre lo que la ruta responde: es la única forma de distinguir las dos mitades.
   *
   * `marcarPagado` es el camino feliz: TODA transición a `pagado` pasa por aquí.
   */
  it('`marcarPagado` no escribe el importe en el motivo del historial', async () => {
    const { db } = await import('../../src/db/client.js');
    const { marcarPagado } = await import('../../src/modules/flito-soat/flito-soat.service.js');

    const insertados: Record<string, unknown>[] = [];
    const tx = {
      select: vi.fn()
        .mockReturnValueOnce(chain([{ id: SOAT_ID, vin: 'VIN0001', estado: 'solicitado' }])) // el SOAT
        .mockReturnValueOnce(chain([{ id: 'sop-1' }]))                                        // su factura
        .mockReturnValueOnce(chain([{ n: 1 }])),                                              // el recuento de CA-11
      update: () => ({ set: () => ({ where: () => Promise.resolve(undefined) }) }),
      insert: () => ({ values: (v: Record<string, unknown>) => { insertados.push(v); return Promise.resolve(undefined); } }),
    };
    (db.transaction as unknown as ReturnType<typeof vi.fn>)
      .mockImplementation((cb: (t: unknown) => Promise<unknown>) => cb(tx));

    await marcarPagado(
      SOAT_ID,
      { valorTotal: { valor: '412300', confiable: true }, numeroPoliza: { valor: '999', confiable: true } } as never,
      { userId: 1, username: 'ana@flit.com.co', role: 'admin', proyeccionCliente: false, alcance: 'todo' as const, proveedorSoatId: null, companiaId: null },
    );

    const fila = insertados.find((v) => 'estadoNuevo' in v);
    expect(fila?.estadoNuevo).toBe('pagado');
    expect(fila?.motivo).toBe('Pago confirmado por factura.');
    expect(String(fila?.motivo)).not.toContain('412300');

    // Y no se ha perdido: la bitácora interna —que no se sirve a nadie de fuera— lo sigue guardando
    // con la póliza y la aseguradora. El importe además está en su columna, `valor_pagado`.
    const bitacora = insertados.find((v) => 'detail' in v);
    expect(String(bitacora?.detail)).toContain('412300');
  });

  /**
   * Los otros dos: el uuid del proveedor. Menos frecuentes que el pago, pero escriben en la misma
   * tabla y su frase viajaba con `proveedorSoatId` dentro — el campo que el DTO del cliente quita.
   */
  it('los traspasos de gestión no escriben el uuid del proveedor en el motivo', async () => {
    const { db } = await import('../../src/db/client.js');
    const { asumirEnOperaciones, devolverAlGestor } = await import('../../src/modules/flito-soat/flito-soat.service.js');
    const PROV = '11111111-1111-1111-1111-111111111111';

    const insertados: Record<string, unknown>[] = [];
    const tx = {
      select: () => chain([{ id: PROV, nombre: 'Gestora', activo: true, deletedAt: null }]), // padre y perfil FOR SHARE (RN-PROV-5)
      update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([{ id: SOAT_ID }]) }) }) }),
      insert: () => ({ values: (v: Record<string, unknown>) => { insertados.push(v); return Promise.resolve(undefined); } }),
    };
    (db.transaction as unknown as ReturnType<typeof vi.fn>)
      .mockImplementation((cb: (t: unknown) => Promise<unknown>) => cb(tx));
    const ctx = { userId: 1, username: 'u', role: 'admin', proyeccionCliente: false, alcance: 'todo' as const, proveedorSoatId: null, companiaId: null };

    // Asumir: el SOAT está con un proveedor y en un estado que admite traspaso.
    selectMock.mockReturnValueOnce(chain([{ id: SOAT_ID, estado: 'solicitado', gestionOperaciones: false, proveedorSoatId: PROV }]));
    await asumirEnOperaciones(SOAT_ID, 'el proveedor no responde', ctx);

    // Devolver: ya lo gestiona Operaciones; el proveedor destino se valida dentro de la tx.
    selectMock.mockReturnValueOnce(chain([{ id: SOAT_ID, estado: 'solicitado', gestionOperaciones: true, proveedorSoatId: null }]));
    await devolverAlGestor(SOAT_ID, PROV, 'ya puede retomarlo', ctx);

    const motivos = insertados.filter((v) => 'estadoNuevo' in v).map((v) => String(v.motivo));
    expect(motivos).toEqual([
      'Gestión asumida por Operaciones: el proveedor no responde',
      'Gestión devuelta al proveedor: ya puede retomarlo',
    ]);
    for (const m of motivos) expect(m).not.toContain(PROV);
  });
});

describe('B2 — los soportes de origen interno no se sirven al `cliente`', () => {
  // ── Lo que la HU #11916 cambió aquí, y por qué el cambio ES el AC y no una regresión ────────────
  //
  // Este bloque afirmaba «lista VACÍA, y la consulta de soportes ni se emite». Era la verdad
  // mientras `TIPOS_SOPORTE_VISIBLES_CLIENTE` estaba vacía —y la #11913 escribió que la #11916
  // sería quien la abriera—. El AC2 le da al cliente DOS tipos: la póliza (`factura_soat`), y solo
  // con el SOAT en `pagado`, y la factura de venta que él mismo subió. La lista deja de ser vacía,
  // así que la consulta sí se emite; lo que no cambia es que va ACOTADA por tipo en el `where`.
  //
  // Lo que este bloque sigue guardando: la póliza no sale antes de `pagado`, el comprobante del pago
  // PSE sigue fuera (su consulta ni se emite) y el `admin` no pierde nada.
  const SOPORTE_INTERNO = {
    id: 'sop-1', tipo: 'factura_soat', nombreArchivo: 'factura-aseguradora.pdf',
    storageKey: 'flito/soat/factura.pdf', subidoEn: new Date('2026-08-05T10:00:00Z'),
  };

  const encolar = (rolCliente: boolean, estado = 'pagado') => {
    if (rolCliente) selectMock.mockReturnValueOnce(chain([{ c: 7 }]));
    selectMock.mockReturnValueOnce(chain([{
      soat: { id: SOAT_ID, companiaId: 7, estado, gestionOperaciones: false, proveedorSoatId: null, pagadoEn: null, extraccion: null },
      dentroDeFrontera: true,
    }]));
    selectMock.mockReturnValueOnce(chain([{ ...FILA_COLA, estado }]));
    selectMock.mockReturnValueOnce(chain([{ concesion: null }])); // concesión de la compañía (Épica #14821)
    selectMock.mockReturnValueOnce(chain([]));
  };

  it('cliente con el SOAT EN ADQUISICIÓN: la póliza no sale (AC3 de la #11916)', async () => {
    encolar(true, 'solicitado');
    // El mock devuelve la factura de la aseguradora aunque la consulta la excluya —el doble no
    // filtra por `where`—, así que una respuesta vacía prueba el recorte en memoria; que la consulta
    // tampoco la habría traído lo prueba el filtro por tipo del `where`, medido en
    // `flito-soat.poliza-cliente.test.ts`.
    selectMock.mockReturnValueOnce(chain([SOPORTE_INTERNO]));
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/soportes`)
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    expect(r.body).toEqual([]);
    // contextoSoat + buscarConAcceso + detalle + concesión + trámites + soportes del registro. La SÉPTIMA —el
    // comprobante PSE de la boleta— sigue sin emitirse: ese bloque no es suyo en ningún estado.
    expect(selectMock).toHaveBeenCalledTimes(6);
  });

  it('cliente con el SOAT PAGADO: recibe su póliza (AC2 de la #11916)', async () => {
    encolar(true, 'pagado');
    selectMock.mockReturnValueOnce(chain([SOPORTE_INTERNO]));
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/soportes`)
      .set('Authorization', await auth('cliente'));

    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ origen: 'soat', tipo: 'factura_soat' });
    // Y abrir la póliza no abrió el otro bloque: la del comprobante PSE sigue sin emitirse.
    expect(selectMock).toHaveBeenCalledTimes(6);
  });

  it('admin: sigue recibiendo la factura de la aseguradora con su enlace firmado (no-regresión)', async () => {
    encolar(false);
    selectMock.mockReturnValueOnce(chain([SOPORTE_INTERNO])); // porRegistro
    selectMock.mockReturnValueOnce(chain([]));                // comprobante PSE de la boleta
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}/soportes`)
      .set('Authorization', await auth('admin'));

    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
    expect(r.body[0]).toMatchObject({ origen: 'soat', tipo: 'factura_soat', nombreArchivo: 'factura-aseguradora.pdf' });
  });
});

// ─────────────────────────── B3 · registro de acceso a PII ──────────────────────────────────────

describe('B3 — leer SOAT deja rastro (Ley 1581 art. 17, AGENTS.md §16)', () => {
  const ultimo = () => logPiiAccessMock.mock.calls.at(-1)?.[1] as Record<string, unknown>;

  it('la cola registra `search` con los campos entregados y cuántas filas salieron (sin propietario: placa y VIN)', async () => {
    encolarCola(false);
    await request(await buildApp()).get('/api/flito/soat').set('Authorization', await auth('admin'));

    expect(logPiiAccessMock).toHaveBeenCalledTimes(1);
    // Épica #14821 (R3, B1): sin `propietario=1` la cola entrega solo el vehículo; el rastro declara lo que salió.
    expect(ultimo()).toMatchObject({
      resourceTipo: RECURSO_SOAT, accion: 'search', camposAccedidos: [...CAMPOS_PII_SOAT_SIN_PROPIETARIO],
    });
    expect(ultimo().motivo).toContain('filas=1');
  });

  it('la cola con `propietario=1` registra también los campos del titular', async () => {
    encolarCola(false);
    await request(await buildApp()).get('/api/flito/soat?propietario=1').set('Authorization', await auth('admin'));

    expect(ultimo()).toMatchObject({ resourceTipo: RECURSO_SOAT, accion: 'search', camposAccedidos: [...CAMPOS_PII_SOAT] });
  });

  it('el detalle registra `read` y el uuid del SOAT — nunca la placa ni la cédula', async () => {
    selectMock.mockReturnValueOnce(chain([{
      soat: { id: SOAT_ID, companiaId: 7, estado: 'pagado', gestionOperaciones: false, proveedorSoatId: null, pagadoEn: null, extraccion: null },
      dentroDeFrontera: true,
    }]));
    selectMock.mockReturnValueOnce(chain([FILA_COLA]));
    selectMock.mockReturnValueOnce(chain([{ concesion: null }])); // concesión de la compañía (Épica #14821)
    selectMock.mockReturnValueOnce(chain([]));
    await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`).set('Authorization', await auth('admin'));

    expect(ultimo()).toMatchObject({ resourceTipo: RECURSO_SOAT, accion: 'read' });
    expect(ultimo().motivo).toContain(SOAT_ID);
    // El motivo es texto que se guarda: meter ahí la placa sería registrar el dato que se protege.
    expect(ultimo().motivo).not.toContain('ABC123');
    expect(ultimo().camposAccedidos).toEqual([...CAMPOS_PII_SOAT]);
  });

  it('un SOAT que no existe (o fuera de la frontera) NO registra acceso: nadie miró nada', async () => {
    selectMock.mockReturnValueOnce(chain([])); // buscarConAcceso → null
    const r = await request(await buildApp()).get(`/api/flito/soat/${SOAT_ID}`)
      .set('Authorization', await auth('admin'));

    expect(r.status).toBe(404);
    expect(logPiiAccessMock).not.toHaveBeenCalled();
  });

  it('un 403 tampoco registra: el guarda corta antes de que haya lectura', async () => {
    await request(await buildApp()).get('/api/vehicles').set('Authorization', await auth('cliente'));
    expect(logPiiAccessMock).not.toHaveBeenCalled();
  });

  it('el rastro declara NOMBRES DE COLUMNA, nunca los valores leídos', async () => {
    encolarCola(false);
    await request(await buildApp()).get('/api/flito/soat?propietario=1').set('Authorization', await auth('admin'));

    const campos = ultimo().camposAccedidos as string[];
    for (const valor of ['ABC123', 'VIN0001', 'ACME S.A.S.', 'Ana Gómez']) {
      expect(campos.join(' '), valor).not.toContain(valor);
    }
    expect(campos).toContain('numero_documento');
  });
});
