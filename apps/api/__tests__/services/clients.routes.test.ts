import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();
// Bug #14871: el arranque de SOAT/impuestos del re-enlace de trámites; su lógica se prueba en
// `flito-sync.arrancar-tramite-guardado.test.ts`. Aquí solo se afirma que la ruta lo invoca (o no).
const arrancarMock = vi.fn();
// Épica #14821 (RN-JER-15): el vínculo de concesión tras el alta/edición; su lógica se prueba en
// `flito-sync.flit2-jerarquia.resolver-tras-cliente.test.ts`. Aquí solo se afirma cuándo lo invoca la ruta.
const resolverVinculoMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: vi.fn(),
    transaction: transactionMock,
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));

vi.mock('../../src/modules/flito-sync/arrancar-tramite-guardado.js', () => ({
  arrancarTramiteGuardado: arrancarMock,
  COLUMNAS_TRAMITE_GUARDADO: {},
}));

vi.mock('../../src/modules/flito-sync/flit2-jerarquia.js', () => ({
  resolverVinculoTrasCambioDeCliente: resolverVinculoMock,
}));

const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({
  audit: auditMock,
}));

vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null,
  closeRedis: vi.fn().mockResolvedValue(undefined),
  redisHealthy: vi.fn().mockResolvedValue(false),
}));

/**
 * El registro de acceso del listado (HU #11299, AC8) se neutraliza aquí y se prueba en
 * `clients-listado.pii.test.ts`, que es su sitio.
 *
 * Sin este mock, el `db.insert` de arriba —un `vi.fn()` que devuelve `undefined`— hace fallar el
 * INSERT de `pii_access_log`. No rompe nada, porque `logPiiAccess` es best-effort y se traga su
 * error, y ese es justamente el problema: llenaría estas pruebas de un ERROR que no dice nada sobre
 * lo que miran y que se acabaría leyendo como ruido normal.
 */
vi.mock('../../src/shared/pii-audit.js', () => ({
  logPiiAccess: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  selectMock.mockReset();
  // HU #13967 (AC7): `GET /clients` hace UNA lectura más (permisos de usuarios) para las compañías sin
  // proveedor de SOAT sin trámite; por defecto no hay nadie. Los `mockReturnValueOnce` siguen mandando.
  selectMock.mockImplementation(() => chain([]));
  insertMock.mockReset();
  updateMock.mockReset();
  arrancarMock.mockReset();
  resolverVinculoMock.mockReset();
  resolverVinculoMock.mockResolvedValue(undefined);
  // Bug #14871: el alta y la edición corren en `db.transaction`; el callback recibe los mismos mocks como `tx`.
  transactionMock.mockReset();
  transactionMock.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn({ select: selectMock, insert: insertMock, update: updateMock }));
  auditMock.mockClear();
});

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/clients/clients.routes.js');
  app.use('/api/clients', router);
  return app;
}

const adminToken = () => testToken({ sub: 1, role: 'admin' });

/** Cliente previo tal como lo devuelve el SELECT del PATCH. */
function previo(extra: Record<string, unknown> = {}) {
  return {
    id: 1, name: 'Acme SAS', document: '900123456', documentType: 'NIT',
    personType: 'Company', idType: '31', checkDigit: null, fiscalResponsibilities: [],
    countryCode: null, stateCode: null, cityCode: null, commercialName: null,
    branchOffice: 0, contactFirstName: null, contactLastName: null, contactEmail: null,
    phoneIndicative: null, phoneNumber: null,
    ...extra,
  };
}

/**
 * Deja el PATCH listo: primero el SELECT del estado previo, luego el UPDATE.
 *
 * `parejaLibre` añade el SELECT de unicidad que el handler hace solo cuando el cuerpo toca la
 * identidad del tercero (documento o sucursal).
 */
function prepararPatch(
  anterior: Record<string, unknown>,
  resultado: Record<string, unknown> | null,
  parejaLibre = false,
) {
  selectMock.mockReturnValueOnce(chain([anterior]));
  if (parejaLibre) selectMock.mockReturnValueOnce(chain([]));
  updateMock.mockReturnValueOnce({
    set: () => ({ where: () => ({ returning: () => Promise.resolve(resultado ? [resultado] : []) }) }),
  });
}

describe('clients — auth', () => {
  it('sin token → 401', async () => {
    const app = await buildApp();
    const r = await request(app).get('/api/clients');
    expect(r.status).toBe(401);
  });

  it('proveedor → POST 403 (admin only)', async () => {
    const token = await testToken({ sub: 1, role: 'proveedor' });
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X' });
    expect(r.status).toBe(403);
  });
});

describe('GET /', () => {
  it('admin → 200 con array', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 1, name: 'Cliente A' }]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).get('/api/clients').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(1);
  });

  it('limit y offset query params', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).get('/api/clients?limit=50&offset=10').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
  });

  it('devuelve los campos fiscales nuevos (AC6)', async () => {
    selectMock.mockReturnValueOnce(chain([previo()]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).get('/api/clients').set('Authorization', `Bearer ${token}`);
    expect(r.status).toBe(200);
    expect(r.body[0]).toMatchObject({ personType: 'Company', idType: '31', branchOffice: 0 });
  });

  // `facturacionBloqueos` se afirmaba aquí hasta la HU #11299 y era una prueba que mentía: el mock
  // devuelve lo que el test le dé, así que pasaba tanto con proyección como sin ella. Desde el AC8
  // la ruta proyecta y esa columna ya NO se entrega —ninguna pantalla la lee—, y quien lo comprueba
  // de verdad es `clients-listado.pii.test.ts`, que afirma sobre la proyección que recibe
  // `db.select()` y no sobre la fila que el propio test fabricó.
});

describe('POST /', () => {
  it('name vacío → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: '' });
    expect(r.status).toBe(400);
  });

  it('email inválido → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', email: 'no-arroba' });
    expect(r.status).toBe(400);
  });

  it('éxito → 201 + audit', async () => {
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 100, name: 'Acme SAS' }]) }),
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Acme SAS', email: 'admin@acme.com' });
    expect(r.status).toBe(201);
    expect(r.body.id).toBe(100);
    expect(auditMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'create', resource: 'client' }),
    );
  });

  it('sin ningún dato fiscal sigue creándose: nada nuevo es obligatorio (AC1)', async () => {
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 101, name: 'Mínimo' }]) }),
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Mínimo' });
    expect(r.status).toBe(201);
  });

  it('sin banderas de autogestión no fija ninguna: hereda el DEFAULT true de la BD (HU #13937 AC1)', async () => {
    let valores: Record<string, unknown> = {};
    insertMock.mockReturnValueOnce({
      values: (v: Record<string, unknown>) => {
        valores = v;
        return { returning: () => Promise.resolve([{ id: 102, name: 'Nueva' }]) };
      },
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nueva' });
    expect(r.status).toBe(201);
    for (const k of ['soatAutogestionable', 'impuestosAutogestionable', 'logisticaAutogestionable']) {
      expect(valores).not.toHaveProperty(k);
    }
    const { clients } = await import('../../src/db/schema.js');
    expect(clients.soatAutogestionable.default).toBe(true);
    expect(clients.impuestosAutogestionable.default).toBe(true);
    expect(clients.logisticaAutogestionable.default).toBe(true);
  });
});

// ── AC6 — enumeraciones cerradas ───────────────────────────────────────────
//
// `documentType` es cadena libre porque cerrarlo rompería filas existentes; los campos fiscales
// nuevos NO tienen esa excusa. Un `id_type` inventado no se descubre al guardarlo: se descubre
// cuando Siigo rechaza la factura, que es varios pasos y varios días más tarde.
describe('POST / — validación de los datos fiscales (AC6)', () => {
  const CASOS: { caso: string; cuerpo: Record<string, unknown> }[] = [
    { caso: 'tipo de persona fuera de los dos admitidos', cuerpo: { personType: 'Empresa' } },
    { caso: 'tipo de identificación que no es de Siigo', cuerpo: { idType: '99' } },
    { caso: 'dígito de verificación de dos cifras', cuerpo: { checkDigit: 12 } },
    { caso: 'dígito de verificación negativo', cuerpo: { checkDigit: -1 } },
    { caso: 'responsabilidad fiscal inventada', cuerpo: { fiscalResponsibilities: ['O-99'] } },
    { caso: 'sucursal por encima de 999', cuerpo: { branchOffice: 1000 } },
    { caso: 'sucursal negativa', cuerpo: { branchOffice: -1 } },
    { caso: 'sucursal con decimales', cuerpo: { branchOffice: 1.5 } },
    { caso: 'indicativo con letras', cuerpo: { phoneIndicative: '+57' } },
    { caso: 'número de teléfono de más de 10 dígitos', cuerpo: { phoneNumber: '31112223334' } },
    { caso: 'correo de contacto mal formado', cuerpo: { contactEmail: 'sin-arroba' } },
  ];

  for (const { caso, cuerpo } of CASOS) {
    it(`${caso} → 400 señalando el campo`, async () => {
      const token = await adminToken();
      const app = await buildApp();
      const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
        .send({ name: 'X', ...cuerpo });
      expect(r.status).toBe(400);
      // «señalando el campo»: un 400 sin decir cuál no sirve para corregirlo.
      expect(Object.keys(r.body.details?.fieldErrors ?? {})).toEqual(
        expect.arrayContaining([Object.keys(cuerpo)[0]]),
      );
      expect(insertMock).not.toHaveBeenCalled();
    });
  }

  it('los valores válidos sí pasan', async () => {
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 5, name: 'Válido' }]) }),
    });
    selectMock.mockReturnValueOnce(chain([]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Válido', document: '900123456',
        personType: 'Company', idType: '31', checkDigit: 7,
        fiscalResponsibilities: ['R-99-PN', 'O-15'],
        countryCode: 'CO', stateCode: '11', cityCode: '11001',
        branchOffice: 3, phoneIndicative: '57', phoneNumber: '3001234567',
        contactFirstName: 'Ana', contactEmail: 'ana@acme.com',
      });
    expect(r.status).toBe(201);
  });

  it('un dato fiscal se puede BORRAR mandando null, no solo omitirlo', async () => {
    prepararPatch(previo({ idType: '31' }), { ...previo(), idType: null });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ idType: null });
    expect(r.status).toBe(200);
  });
});

// ── AC5 — la identidad del tercero es (identificación, sucursal) ────────────
describe('identificación y sucursal (AC5)', () => {
  it('crear repitiendo la pareja → 409, sin insertar', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 7 }]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Repetido', document: '900123456', branchOffice: 0 });
    expect(r.status).toBe(409);
    expect(r.body.campo).toBe('document');
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('el mismo documento en OTRA sucursal sí se permite: en Siigo son terceros distintos', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 8, name: 'Sucursal 2' }]) }),
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sucursal 2', document: '900123456', branchOffice: 2 });
    expect(r.status).toBe(201);
  });

  it('un cliente sin documento no se compara contra nada', async () => {
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 9, name: 'Sin documento' }]) }),
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sin documento' });
    expect(r.status).toBe(201);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it('mover a una sucursal ya ocupada → 409, sin actualizar', async () => {
    selectMock.mockReturnValueOnce(chain([previo()]));   // estado previo
    selectMock.mockReturnValueOnce(chain([{ id: 42 }])); // la pareja ya existe en otro cliente
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ branchOffice: 5 });
    expect(r.status).toBe(409);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('editar algo que no es la identidad no gasta una consulta de unicidad', async () => {
    prepararPatch(previo(), { ...previo(), name: 'Otro nombre' });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Otro nombre' });
    expect(r.status).toBe(200);
    expect(selectMock).toHaveBeenCalledTimes(1); // solo el del estado previo
  });
});

// ── Épica #14712 (delta D7): el PATCH legacy no puede pisar los correos del envío de soportes ──────
// `clients.correos_envio_soportes` solo se cambia por `PUT /api/flito/envio-soportes/companias/:id/correos`, que deja el
// historial (`audit_logs`, resource='client'). El esquema del PATCH no declara el campo: Zod lo descarta y no llega
// al UPDATE, aunque venga solo o junto con campos válidos.
describe('PATCH /:id — correos del envío de soportes (Épica #14712)', () => {
  function capturarSet(): { valores: Array<Record<string, unknown>> } {
    const captura = { valores: [] as Array<Record<string, unknown>> };
    selectMock.mockReturnValueOnce(chain([previo()]));
    updateMock.mockReturnValueOnce({
      set: (v: Record<string, unknown>) => {
        captura.valores.push(v);
        return { where: () => ({ returning: () => Promise.resolve([previo({ name: 'Otro nombre' })]) }) };
      },
    });
    return captura;
  }

  it('junto con un campo válido: el UPDATE lleva el campo válido y NO los correos', async () => {
    const captura = capturarSet();
    const r = await request(await buildApp()).patch('/api/clients/1').set('Authorization', `Bearer ${await adminToken()}`)
      .send({ name: 'Otro nombre', correosEnvioSoportes: ['intruso@example.com'], correos_envio_soportes: ['x@example.com'] });
    expect(r.status).toBe(200);
    expect(captura.valores).toHaveLength(1);
    expect(captura.valores[0]).toMatchObject({ name: 'Otro nombre' });
    expect(captura.valores[0]).not.toHaveProperty('correosEnvioSoportes');
    expect(captura.valores[0]).not.toHaveProperty('correos_envio_soportes');
  });

  it('solo los correos: el UPDATE no recibe ninguna clave de correos', async () => {
    const captura = capturarSet();
    await request(await buildApp()).patch('/api/clients/1').set('Authorization', `Bearer ${await adminToken()}`)
      .send({ correosEnvioSoportes: ['intruso@example.com'] });
    for (const v of captura.valores) expect(v).not.toHaveProperty('correosEnvioSoportes');
  });
});

// ── Coherencia entre los tres campos de identidad fiscal ───────────────────
//
// Los CHECK son por columna: cada campo puede ser válido por separado y el conjunto ser mentira.
// El daño no se ve aquí, se ve cuando la factura sale ante la DIAN con el tipo de identificación
// equivocado.
describe('coherencia fiscal', () => {
  it('NIT declarado como persona natural → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', documentType: 'NIT', personType: 'Person' });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Datos fiscales incoherentes');
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('tipo de identificación que no corresponde al tipo de documento → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', documentType: 'CC', idType: '31' });
    expect(r.status).toBe(400);
  });

  it('un NIT de Siigo no puede ser persona natural aunque no haya documentType', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', idType: '31', personType: 'Person' });
    expect(r.status).toBe(400);
  });

  it('cambiar SOLO el tipo de documento por PATCH no puede dejar la fila incoherente', async () => {
    // Es el caso real: alguien corrige en pantalla lo único que ve. Sin esta guarda la fila queda
    // con tipo de identificación de NIT sobre un número de cédula.
    selectMock.mockReturnValueOnce(chain([previo({ documentType: 'NIT', personType: 'Company', idType: '31' })]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ documentType: 'CC' });
    expect(r.status).toBe(400);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('cambiar el tipo de documento junto con los otros dos sí se acepta', async () => {
    prepararPatch(
      previo({ documentType: 'NIT', personType: 'Company', idType: '31' }),
      { ...previo(), documentType: 'CC', personType: 'Person', idType: '13' },
    );
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ documentType: 'CC', personType: 'Person', idType: '13' });
    expect(r.status).toBe(200);
  });

  it('un tipo de documento desconocido no impone nada: no se inventan reglas', async () => {
    insertMock.mockReturnValueOnce({
      values: () => ({ returning: () => Promise.resolve([{ id: 12, name: 'Pasaporte' }]) }),
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Pasaporte', documentType: 'PA', personType: 'Person', idType: '41' });
    expect(r.status).toBe(201);
  });
});

// ── El origen del tipo de persona ───────────────────────────────────────────
describe('clasificación manual del tipo de persona', () => {
  it('fijar el tipo de persona lo marca como manual: la migración no debe volver a derivarlo', async () => {
    let guardado: Record<string, unknown> | undefined;
    selectMock.mockReturnValueOnce(chain([previo({ documentType: 'CC', personType: null, idType: null })]));
    updateMock.mockReturnValueOnce({
      set: (payload: Record<string, unknown>) => {
        guardado = payload;
        return { where: () => ({ returning: () => Promise.resolve([{ ...previo(), personType: 'Person' }]) }) };
      },
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ personType: 'Person' });
    expect(r.status).toBe(200);
    expect(guardado).toMatchObject({ personType: 'Person', personTypeOrigen: 'manual' });
  });

  it('editar cualquier otra cosa NO toca el origen', async () => {
    let guardado: Record<string, unknown> | undefined;
    selectMock.mockReturnValueOnce(chain([previo()]));
    updateMock.mockReturnValueOnce({
      set: (payload: Record<string, unknown>) => {
        guardado = payload;
        return { where: () => ({ returning: () => Promise.resolve([previo()]) }) };
      },
    });
    const token = await adminToken();
    const app = await buildApp();
    await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Otro' });
    expect(guardado).not.toHaveProperty('personTypeOrigen');
  });

  it('el origen NO es escribible desde fuera', async () => {
    let guardado: Record<string, unknown> | undefined;
    insertMock.mockReturnValueOnce({
      values: (payload: Record<string, unknown>) => {
        guardado = payload;
        return { returning: () => Promise.resolve([{ id: 30, name: 'X' }]) };
      },
    });
    const token = await adminToken();
    const app = await buildApp();
    await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', personTypeOrigen: 'derivado', facturacionBloqueos: [] });
    // Zod descarta lo desconocido: ni el origen ni los bloqueos llegan a la base desde la petición.
    expect(guardado).not.toHaveProperty('facturacionBloqueos');
    expect(guardado?.personTypeOrigen).toBeUndefined();
  });
});

// ── El documento se guarda normalizado ──────────────────────────────────────
describe('normalización del documento', () => {
  it('se guarda sin espacios y en mayúsculas, no solo se compara así', async () => {
    let guardado: Record<string, unknown> | undefined;
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockReturnValueOnce({
      values: (payload: Record<string, unknown>) => {
        guardado = payload;
        return { returning: () => Promise.resolve([{ id: 20, name: 'Con espacios' }]) };
      },
    });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Con espacios', document: '  ab998877  ' });
    expect(r.status).toBe(201);
    // Guardarlo con espacios dejaba dos clientes que esta ruta ve como uno y que
    // `companiaPorNit` no encuentra, con sus trámites huérfanos de compañía.
    expect(guardado?.document).toBe('AB998877');
  });
});

describe('PATCH /:id', () => {
  it('id inválido → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/abc').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X' });
    expect(r.status).toBe(400);
  });

  it('no encontrado → 404', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/999').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nuevo' });
    expect(r.status).toBe(404);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('actualizar nombre → 200', async () => {
    prepararPatch(previo(), { id: 1, name: 'Nuevo' });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Nuevo' });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Nuevo');
  });

  it('email inválido → 400', async () => {
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ email: 'mal-formato' });
    expect(r.status).toBe(400);
  });
});

// ── AC7 — escritura restringida y auditada ─────────────────────────────────
describe('auditoría de los datos fiscales (AC7)', () => {
  it('un rol de solo lectura los consulta pero no los guarda', async () => {
    selectMock.mockReturnValueOnce(chain([previo()]));
    const auditor = await testToken({ sub: 2, role: 'auditor' });
    const app = await buildApp();

    const lectura = await request(app).get('/api/clients').set('Authorization', `Bearer ${auditor}`);
    expect(lectura.status).toBe(200);

    const escritura = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${auditor}`)
      .send({ personType: 'Person' });
    expect(escritura.status).toBe(403);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('registra el valor anterior y el nuevo de cada campo fiscal', async () => {
    prepararPatch(
      previo({ personType: 'Company', idType: '31', branchOffice: 0, fiscalResponsibilities: ['R-99-PN'] }),
      { ...previo(), personType: 'Person', idType: '13', branchOffice: 2, fiscalResponsibilities: ['O-15'] },
      true, // cambia la sucursal: el handler comprueba antes que la pareja esté libre
    );
    const token = await adminToken();
    const app = await buildApp();
    // `documentType` viaja también: sin él la fila quedaría con tipo de identificación de cédula
    // sobre un documento declarado NIT, y la guarda de coherencia lo rechaza con razón.
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ documentType: 'CC', personType: 'Person', idType: '13', branchOffice: 2, fiscalResponsibilities: ['O-15'] });
    expect(r.status).toBe(200);

    const detalle = auditMock.mock.calls.at(-1)?.[1].detail as string;
    expect(detalle).toContain('personType: Company → Person');
    expect(detalle).toContain('idType: 31 → 13');
    expect(detalle).toContain('branchOffice: 0 → 2');
    expect(detalle).toContain('fiscalResponsibilities: R-99-PN → O-15');
  });

  it('NO escribe el contacto en la auditoría: dice que cambió, no a qué', async () => {
    prepararPatch(
      previo({ contactEmail: null, contactFirstName: null }),
      { ...previo(), contactEmail: 'ana.ramirez@acme.com', contactFirstName: 'Ana' },
    );
    const token = await adminToken();
    const app = await buildApp();
    await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ contactEmail: 'ana.ramirez@acme.com', contactFirstName: 'Ana' });

    const detalle = auditMock.mock.calls.at(-1)?.[1].detail as string;
    // `audit_logs` no la purga ningún cron: un correo ahí sobrevive al derecho al olvido.
    expect(detalle).not.toContain('ana.ramirez@acme.com');
    expect(detalle).not.toContain('Ana');
    expect(detalle).toContain('contactEmail: modificado');
    expect(detalle).toContain('contactFirstName: modificado');
  });

  it('editar un cliente sin tocar lo fiscal no ensucia la auditoría con ruido de facturación', async () => {
    prepararPatch(previo(), { ...previo(), name: 'Acme SAS renombrada' });
    const token = await adminToken();
    const app = await buildApp();
    await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Acme SAS renombrada' });

    const detalle = auditMock.mock.calls.at(-1)?.[1].detail as string;
    expect(detalle).not.toContain('Datos fiscales');
  });
});

// ── Bug #14871 — crear o editar un cliente re-enlaza los trámites que decían «Empresa no existe» ──────────────
// El re-enlace (RN-VINC-1…4) vive en `flito-tramites/vincular-empresa.ts`; aquí se prueba su disparo desde las rutas.
describe('Bug #14871 — re-enlace de trámites sin empresa', () => {
  const TRAMITE = { id: 'tr-1', idFlit: 'RAD-1', flitEstado: 'Asignado', organismoCodigo: '11001', vehiculoId: 3 };
  const COMPANIA = { id: 100, active: true };

  /** El INSERT del cliente, capturando lo que se escribe. */
  function insertCliente(fila: Record<string, unknown>) {
    insertMock.mockReturnValueOnce({ values: () => ({ returning: () => Promise.resolve([fila]) }) });
  }
  /** El INSERT del historial: devuelve donde queda lo escrito. */
  function insertHistorial() {
    const escrito: { filas?: Array<Record<string, unknown>> } = {};
    insertMock.mockReturnValueOnce({ values: (v: Array<Record<string, unknown>>) => { escrito.filas = v; return Promise.resolve(); } });
    return escrito;
  }
  /** El UPDATE de `flito_tramites.compania_id`. */
  function updateTramites() {
    const escrito: { set?: Record<string, unknown> } = {};
    updateMock.mockReturnValueOnce({ set: (v: Record<string, unknown>) => { escrito.set = v; return { where: () => Promise.resolve() }; } });
    return escrito;
  }

  it('POST con el NIT de trámites sin empresa → quedan enlazados, con historial de usuario y arranque', async () => {
    selectMock.mockReturnValueOnce(chain([]));                // unicidad NIT + sucursal
    insertCliente({ id: 100, name: 'Acme SAS' });
    selectMock.mockReturnValueOnce(chain([{ id: 100 }]));     // cliente de referencia del NIT: es este
    selectMock.mockReturnValueOnce(chain([TRAMITE]));         // trámites con ese NIT y compania_id nulo
    const upd = updateTramites();
    const hist = insertHistorial();
    selectMock.mockReturnValueOnce(chain([COMPANIA]));        // la compañía para el arranque
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Acme SAS', document: '900555111', branchOffice: 0 });
    expect(r.status).toBe(201);
    expect(r.body.id).toBe(100);
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(upd.set).toEqual({ companiaId: 100 });
    expect(hist.filas).toEqual([{
      tramiteId: 'tr-1', campo: 'compania_id', valorAnterior: null, valorNuevo: '100', origen: 'usuario', usuarioId: 1,
    }]);
    expect(arrancarMock).toHaveBeenCalledTimes(1);
    expect(arrancarMock.mock.calls[0]![1]).toBe(TRAMITE);
    expect(arrancarMock.mock.calls[0]![2]).toBe(COMPANIA);
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'create', resource: 'client' }));
  });

  it('POST con un NIT sin trámites pendientes → 201 igual, 0 re-enlazados y nada arrancado', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertCliente({ id: 101, name: 'Sin trámites' });
    selectMock.mockReturnValueOnce(chain([{ id: 101 }]));
    selectMock.mockReturnValueOnce(chain([]));                // ningún trámite pendiente
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sin trámites', document: '900555222' });
    expect(r.status).toBe(201);
    expect(updateMock).not.toHaveBeenCalled();
    expect(insertMock).toHaveBeenCalledTimes(1);              // solo el cliente: sin historial
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it('POST de una sucursal que NO es el cliente de referencia del NIT → no re-enlaza (RN-VINC-3)', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertCliente({ id: 103, name: 'Sucursal 2' });
    selectMock.mockReturnValueOnce(chain([{ id: 5 }]));       // la lectura del feed escogería el cliente 5
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sucursal 2', document: '900555111', branchOffice: 2 });
    expect(r.status).toBe(201);
    expect(selectMock).toHaveBeenCalledTimes(2);              // unicidad + referencia; ni siquiera lee trámites
    expect(updateMock).not.toHaveBeenCalled();
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it('POST sin documento no consulta ni toca trámites', async () => {
    insertCliente({ id: 104, name: 'Sin NIT' });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sin NIT' });
    expect(r.status).toBe(201);
    expect(selectMock).not.toHaveBeenCalled();
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it('POST duplicado NIT + sucursal → 409 y no re-enlaza nada', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 7 }]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Repetido', document: '900555111', branchOffice: 0 });
    expect(r.status).toBe(409);
    expect(transactionMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(arrancarMock).not.toHaveBeenCalled();
  });

  it('PATCH que cambia el documento a un NIT con trámites sin empresa → los enlaza y los arranca', async () => {
    prepararPatch(previo({ document: '900123456' }), { ...previo(), document: '900555111' }, true);
    selectMock.mockReturnValueOnce(chain([{ id: 1 }]));       // el cliente editado es el de referencia del NIT nuevo
    selectMock.mockReturnValueOnce(chain([TRAMITE]));
    const upd = updateTramites();
    const hist = insertHistorial();
    selectMock.mockReturnValueOnce(chain([{ ...COMPANIA, id: 1 }]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ document: ' 900555111 ' });
    expect(r.status).toBe(200);
    expect(upd.set).toEqual({ companiaId: 1 });
    expect(hist.filas).toEqual([expect.objectContaining({ tramiteId: 'tr-1', campo: 'compania_id', valorNuevo: '1', origen: 'usuario', usuarioId: 1 })]);
    expect(arrancarMock).toHaveBeenCalledTimes(1);
  });

  it('PATCH que NO cambia el documento (otro dato, o el mismo NIT normalizado) no toca trámites', async () => {
    prepararPatch(previo(), { ...previo(), name: 'Otro nombre' });
    const token = await adminToken();
    const app = await buildApp();
    const r1 = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Otro nombre' });
    expect(r1.status).toBe(200);
    expect(selectMock).toHaveBeenCalledTimes(1);              // solo el estado previo

    selectMock.mockReset();
    selectMock.mockImplementation(() => chain([]));
    updateMock.mockReset();
    prepararPatch(previo(), previo(), true);
    const r2 = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ document: ' 900123456 ' });                    // mismo NIT, solo con espacios
    expect(r2.status).toBe(200);
    expect(selectMock).toHaveBeenCalledTimes(2);              // previo + unicidad; sin referencia ni trámites
    expect(updateMock).toHaveBeenCalledTimes(1);              // solo el UPDATE del cliente
    expect(arrancarMock).not.toHaveBeenCalled();
  });
});

// ── Épica #14821 (RN-JER-15) — el vínculo de concesión se resuelve al crear o cambiar el NIT de un cliente ───────
describe('RN-JER-15 — vínculo de concesión tras crear o cambiar el NIT', () => {
  it('POST con NIT → crea el cliente y, YA confirmada la transacción, resuelve el vínculo', async () => {
    selectMock.mockReturnValueOnce(chain([]));                // unicidad NIT + sucursal
    insertMock.mockReturnValueOnce({ values: () => ({ returning: () => Promise.resolve([{ id: 200, name: 'Hijo SAS' }]) }) });
    selectMock.mockReturnValueOnce(chain([{ id: 200 }]));     // cliente de referencia del NIT (Bug #14871)
    selectMock.mockReturnValueOnce(chain([]));                // sin trámites pendientes
    let confirmada = false;
    transactionMock.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const r = await fn({ select: selectMock, insert: insertMock, update: updateMock });
      confirmada = true;
      return r;
    });
    resolverVinculoMock.mockImplementation(async () => { expect(confirmada).toBe(true); });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Hijo SAS', document: '900777111', branchOffice: 0 });
    expect(r.status).toBe(201);
    expect(resolverVinculoMock).toHaveBeenCalledTimes(1);
  });

  it('POST sin documento no resuelve vínculos (no hay NIT que cruzar)', async () => {
    insertMock.mockReturnValueOnce({ values: () => ({ returning: () => Promise.resolve([{ id: 201, name: 'Sin NIT' }]) }) });
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`).send({ name: 'Sin NIT' });
    expect(r.status).toBe(201);
    expect(resolverVinculoMock).not.toHaveBeenCalled();
  });

  it('POST duplicado → 409 y no resuelve vínculos', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: 7 }]));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'Repetido', document: '900555111', branchOffice: 0 });
    expect(r.status).toBe(409);
    expect(resolverVinculoMock).not.toHaveBeenCalled();
  });

  it('PATCH con un NIT distinto → resuelve el vínculo tras confirmar la edición', async () => {
    prepararPatch(previo({ document: '900123456' }), { ...previo(), document: '900777222' }, true);
    selectMock.mockReturnValueOnce(chain([{ id: 1 }]));       // referencia del NIT nuevo
    selectMock.mockReturnValueOnce(chain([]));                // sin trámites pendientes
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`)
      .send({ document: '900777222' });
    expect(r.status).toBe(200);
    expect(resolverVinculoMock).toHaveBeenCalledTimes(1);
  });

  it('PATCH sin cambio de documento (otro dato, o el mismo NIT normalizado) NO resuelve vínculos', async () => {
    prepararPatch(previo(), { ...previo(), name: 'Otro nombre' });
    const token = await adminToken();
    const app = await buildApp();
    const r1 = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`).send({ name: 'Otro nombre' });
    expect(r1.status).toBe(200);
    prepararPatch(previo(), previo(), true);
    const r2 = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`).send({ document: ' 900123456 ' });
    expect(r2.status).toBe(200);
    expect(resolverVinculoMock).not.toHaveBeenCalled();
  });

  it('PATCH de un cliente inexistente → 404 y no resuelve vínculos', async () => {
    prepararPatch(previo(), null, true);
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).patch('/api/clients/1').set('Authorization', `Bearer ${token}`).send({ document: '900777333' });
    expect(r.status).toBe(404);
    expect(resolverVinculoMock).not.toHaveBeenCalled();
  });

  it('si resolver el vínculo falla (BD caída), el 201 no cambia y el error no se propaga (RN-JER-9)', async () => {
    // Se usa el helper REAL: su `resolverVinculos` abre `db.transaction`, que aquí falla en la SEGUNDA llamada
    // (la primera es la del alta, ya confirmada).
    const real = await vi.importActual<typeof import('../../src/modules/flito-sync/flit2-jerarquia.js')>(
      '../../src/modules/flito-sync/flit2-jerarquia.js');
    resolverVinculoMock.mockImplementation(real.resolverVinculoTrasCambioDeCliente);
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockReturnValueOnce({ values: () => ({ returning: () => Promise.resolve([{ id: 202, name: 'X' }]) }) });
    selectMock.mockReturnValueOnce(chain([{ id: 202 }]));
    selectMock.mockReturnValueOnce(chain([]));
    transactionMock.mockImplementationOnce((fn: (tx: unknown) => unknown) =>
      fn({ select: selectMock, insert: insertMock, update: updateMock }));
    transactionMock.mockRejectedValueOnce(new Error('conexión caída 900777444'));
    const token = await adminToken();
    const app = await buildApp();
    const r = await request(app).post('/api/clients').set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', document: '900777444', branchOffice: 0 });
    expect(r.status).toBe(201);
    expect(r.body.id).toBe(202);
    expect(transactionMock).toHaveBeenCalledTimes(2);
  });
});
