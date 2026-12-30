// HU #13091 (Feature #13059) — adaptador HTTP del feed de FLIT 2, mapeos puros y adaptador fake.
//
// El pase se sustituye (su RN-04 —renovar una vez ante 401— se prueba en `flito-sync.flit2-pase.test.ts`);
// aquí se afirma que la lectura pasa POR `conPase`, qué URL arma (cursor XOR since), cómo traduce los
// sobres rotos y que un ítem que no cumple el contrato se cuenta sin tumbar la página. `fetch` es un
// stub: ningún host real (el repo es público), el origen es un placeholder `.test`.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const entorno = vi.hoisted(() => ({ base: 'https://flit2.ejemplo.test' as string | undefined, adapter: 'http' }));
vi.mock('../../src/config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/config/env.js')>();
  return {
    ...actual,
    env: new Proxy(actual.env as Record<string, unknown>, {
      get(target, prop) {
        if (prop === 'FLIT2_BASE_URL') return entorno.base;
        if (prop === 'FLIT2_SYNC_ADAPTER') return entorno.adapter;
        return target[prop as string];
      },
    }),
  };
});
const logMock = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ logger: logMock, loggerFor: () => logMock }));
const pase = vi.hoisted(() => ({ authorization: { unwrap: () => 'Bearer pase-de-prueba' }, scope: [], conPii: true, expiraEn: new Date(0) }));
const conPaseMock = vi.hoisted(() => vi.fn(async (fn: (p: unknown) => Promise<Response>) => fn(pase)));
const obtenerPaseMock = vi.hoisted(() => vi.fn(async () => pase));
vi.mock('../../src/modules/flito-sync/flit2-pase.service.js', () => ({ conPase: conPaseMock, obtenerPase: obtenerPaseMock }));
vi.mock('../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const { aItemFlit2, crearFlit2SyncHttp, urlDePagina, urlDeAdjunto } = await import('../../src/modules/flito-sync/flit2-sync-http.adapter.js');
const { crearFlit2SyncFake } = await import('../../src/modules/flito-sync/flit2-sync-fake.adapter.js');
const { estadoDesdeFlit2, familiaATipoTramite, rawSinPii, tipoPropiedadPorConteo } = await import('../../src/modules/flito-sync/flit2-mapeo.js');
const { Flit2NoConfiguradoError, Flit2NoRespondeError, Flit2RespuestaError, Flit2SinAccesoError } =
  await import('../../src/modules/flito-sync/flit2.errors.js');

const U1 = '0192b7c4-5e6a-7d10-9f21-000000000001';
const item = (over: Record<string, unknown> = {}) => ({
  id: U1, radicado: 'FT1-0001234', syncVersion: 10, eliminado: false, estado: 'asignado',
  tramite: { codigo: 'MATRICULA_NUEVA', nombre: 'Matrícula inicial', familia: 'MATRICULAS' },
  fechaCreacion: null, fechaAprobacion: null,
  vehiculo: {
    vin: '9FKTEST0000000001', placa: 'ZZZ001', marca: 'MARCA', linea: 'LINEA', carroceria: 'SUV', cilindraje: 2000,
    cilindrajeTexto: null, numeroMotor: 'MTR1', numeroSerie: 'SER1', tipoServicio: { codigo: 'PARTICULAR', nombre: 'Particular' },
  },
  organismo: { codigoTransito: '76520000', codigoSecretaria: '76520', ciudad: 'PALMIRA', nombre: 'SECRETARIA' },
  compradores: [{ ordinal: 1, porcentajeParticipacion: null, rolActor: 'comprador', tipoPersona: 'natural', tipoDocumento: 'CC',
    numeroDocumento: '1000000000', nombreCompleto: 'PERSONA EJEMPLO', direccion: 'CARRERA 4', ciudad: 'PALMIRA', celular: '3100000000', correo: 'p@ejemplo.test' }],
  factura: { adjuntoId: '0192b7c4-9a1b-7c2d-8e3f-4a5b6c7d8e9f' },
  companiaGestora: { nit: '901000000' },
  ...over,
});

const respuesta = (status: number, cuerpo: unknown) => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  entorno.base = 'https://flit2.ejemplo.test';
  entorno.adapter = 'http';
  conPaseMock.mockClear(); obtenerPaseMock.mockClear();
  for (const m of Object.values(logMock)) m.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('HU #13091 · adaptador HTTP', () => {
  it('since sin cursor, y cursor sin since (nunca los dos), con pageSize', () => {
    const conSince = urlDePagina('https://flit2.ejemplo.test', { since: new Date('2026-09-29T15:00:00Z') }, 500);
    expect(conSince.pathname).toBe('/api/v1/external/tramites/sync');
    expect(conSince.searchParams.get('since')).toBe('2026-09-29T15:00:00.000Z');
    expect(conSince.searchParams.has('cursor')).toBe(false);
    const conCursor = urlDePagina('https://flit2.ejemplo.test', { cursor: 'eyJ2IjoxfQ==' }, 500);
    expect(conCursor.searchParams.get('cursor')).toBe('eyJ2IjoxfQ==');
    expect(conCursor.searchParams.has('since')).toBe(false);
    expect(conCursor.searchParams.get('pageSize')).toBe('500');
  });

  it('pide la página vía conPase con el pase en Authorization y sin seguir redirecciones', async () => {
    fetchMock.mockResolvedValue(respuesta(200, { items: [item()], nextCursor: 'c1', hasMore: false }));
    const p = await crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500);
    expect(conPaseMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toContain('cursor=c0');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer pase-de-prueba');
    expect(init.redirect).toBe('error');
    expect(p).toMatchObject({ nextCursor: 'c1', hasMore: false, invalidos: 0 });
    expect(p.items[0]).toMatchObject({ idFlit2: U1, radicado: 'FT1-0001234', syncVersion: 10, familia: 'MATRICULAS', companiaNit: '901000000' });
  });

  it('un ítem que no cumple el contrato se cuenta en invalidos y el resto de la página sigue', async () => {
    fetchMock.mockResolvedValue(respuesta(200, {
      items: [item(), { id: 'no-uuid', radicado: 'X', syncVersion: 1 }, item({ syncVersion: 1.5 }), item({ radicado: '' })],
      nextCursor: 'c1', hasMore: true,
    }));
    const p = await crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500);
    expect(p.items).toHaveLength(1);
    expect(p.invalidos).toBe(3);
  });

  it.each([
    ['400 invalid_cursor', respuesta(400, { type: 'https://x/errors/invalid_cursor', detail: 'CUERPO-SECRETO' }), 400, 'invalid_cursor'],
    ['429 sin cuerpo', respuesta(429, ''), 429, null],
    ['200 no JSON', respuesta(200, '<html>'), 200, null],
    ['200 sin nextCursor', respuesta(200, { items: [], hasMore: false }), 200, null],
  ])('%s → Flit2RespuestaError (502) con estado y código; el cuerpo no se loguea', async (_n, res, status, codigo) => {
    fetchMock.mockResolvedValue(res);
    const e = await crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Flit2RespuestaError);
    expect((e as InstanceType<typeof Flit2RespuestaError>).status).toBe(502);
    expect((e as InstanceType<typeof Flit2RespuestaError>).statusFlit2).toBe(status);
    expect((e as InstanceType<typeof Flit2RespuestaError>).codigoFlit2).toBe(codigo);
    expect(JSON.stringify(logMock.warn.mock.calls)).not.toContain('CUERPO-SECRETO');
  });

  it('red caída → no_responde, sin la URL (lleva el cursor) en el log', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed https://flit2.ejemplo.test/?cursor=c0'));
    await expect(crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500)).rejects.toBeInstanceOf(Flit2NoRespondeError);
    expect(JSON.stringify(logMock.warn.mock.calls)).not.toContain('cursor=');
  });

  it('los errores del pase (sin acceso…) se propagan tal cual', async () => {
    conPaseMock.mockRejectedValueOnce(new Flit2SinAccesoError());
    await expect(crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500)).rejects.toBeInstanceOf(Flit2SinAccesoError);
  });

  it('sin FLIT2_BASE_URL → no_configurado al usarse, sin llamar a nadie', async () => {
    entorno.base = undefined;
    await expect(crearFlit2SyncHttp().verificarAcceso()).rejects.toBeInstanceOf(Flit2NoConfiguradoError);
    await expect(crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500)).rejects.toBeInstanceOf(Flit2NoConfiguradoError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(obtenerPaseMock).not.toHaveBeenCalled();
  });
});

describe('HU #13091 · aItemFlit2 (normalización del ítem)', () => {
  it('vehículo: cilindraje int → texto; tipoServicio = nombre; VIN null/vacío/demasiado largo → bloque con vin null (Bug #15288)', () => {
    expect(aItemFlit2(item())?.vehiculo).toMatchObject({ vin: '9FKTEST0000000001', cilindraje: '2000', tipoServicio: 'Particular' });
    expect(aItemFlit2(item({ vehiculo: { ...item().vehiculo, cilindraje: null, cilindrajeTexto: '1.6L' } }))?.vehiculo?.cilindraje).toBe('1.6L');
    expect(aItemFlit2(item({ vehiculo: null }))?.vehiculo).toBeNull();
    expect(aItemFlit2(item({ vehiculo: { ...item().vehiculo, vin: null } }))?.vehiculo).toMatchObject({ vin: null, placa: 'ZZZ001' });
    expect(aItemFlit2(item({ vehiculo: { ...item().vehiculo, vin: '  ' } }))?.vehiculo).toMatchObject({ vin: null, placa: 'ZZZ001' });
    const largo = '9FKTEST00000000000001';
    const conLargo = aItemFlit2(item({ vehiculo: { ...item().vehiculo, vin: largo } }));
    expect(conLargo?.vehiculo).toMatchObject({ vin: null, placa: 'ZZZ001' });
    expect(logMock.warn).toHaveBeenCalledWith(
      expect.objectContaining({ idFlit2: U1, campo: 'vin', longitud: largo.length }),
      expect.any(String),
    );
    expect(JSON.stringify(logMock.warn.mock.calls)).not.toContain(largo);
  });

  it('gestor: nombreGestor/correoGestor planos se mapean; ausentes → undefined, vacíos → null (Épica #14713); nunca en raw (PII)', () => {
    const con = aItemFlit2(item({ nombreGestor: '  Marta Gómez ', correoGestor: 'marta@gestora.co' }))!;
    expect(con).toMatchObject({ nombreGestor: 'Marta Gómez', correoGestor: 'marta@gestora.co' });
    expect(JSON.stringify(con.raw)).not.toContain('Marta');
    expect(JSON.stringify(con.raw)).not.toContain('marta@gestora.co');
    const sin = aItemFlit2(item())!;
    expect([sin.nombreGestor, sin.correoGestor]).toEqual([undefined, undefined]);
    const vacios = aItemFlit2(item({ nombreGestor: '  ', correoGestor: null }))!;
    expect([vacios.nombreGestor, vacios.correoGestor]).toEqual([null, null]);
  });

  it('tombstone con payload mínimo es válido', () => {
    const t = aItemFlit2({ id: U1, radicado: 'FT1-0001234', syncVersion: 11, eliminado: true, estado: 'anulado', vehiculo: null, organismo: null, factura: null, compradores: [] });
    expect(t).toMatchObject({ eliminado: true, vehiculo: null, organismo: null, compradores: [] });
  });

  it('raw sin PII: compradores por lista blanca', () => {
    const raw = JSON.stringify(aItemFlit2(item())?.raw);
    for (const v of ['1000000000', 'PERSONA EJEMPLO', 'CARRERA 4', '3100000000', 'p@ejemplo.test']) expect(raw).not.toContain(v);
  });
});

describe('HU #13091 · mapeos puros', () => {
  it('estadoDesdeFlit2: comunes, revocado, retrocesos, desconocidos y otra grafía', () => {
    expect(estadoDesdeFlit2('aprobado')).toEqual({ estado: 'aprobado', flitEstado: 'Aprobado', desconocido: false });
    expect(estadoDesdeFlit2('revocado')).toEqual({ estado: 'anulado', flitEstado: 'Revocado', desconocido: false });
    expect(estadoDesdeFlit2('preasignacion')).toEqual({ estado: null, flitEstado: 'Preasignacion', desconocido: false });
    expect(estadoDesdeFlit2('APROBADO')).toEqual({ estado: null, flitEstado: 'APROBADO', desconocido: true });
    expect(estadoDesdeFlit2('toString')).toMatchObject({ estado: null, desconocido: true });
    expect(estadoDesdeFlit2(null)).toEqual({ estado: null, flitEstado: 'Desconocido', desconocido: true });
    expect(estadoDesdeFlit2('x'.repeat(80)).flitEstado).toHaveLength(60);
  });

  it('familiaATipoTramite exacto; tipoPropiedadPorConteo', () => {
    expect([familiaATipoTramite('MATRICULAS'), familiaATipoTramite('TRASPASO'), familiaATipoTramite('OTROS')]).toEqual(['Matricula', 'Traspaso', 'Otros']);
    expect([familiaATipoTramite('matriculas'), familiaATipoTramite(null)]).toEqual([null, null]);
    expect([tipoPropiedadPorConteo(0), tipoPropiedadPorConteo(1), tipoPropiedadPorConteo(3)]).toEqual([null, 'unico_propietario', 'multiple_propietario']);
  });

  it('rawSinPii: una clave nueva de comprador no entra (lista blanca, no negra)', () => {
    const r = rawSinPii({ id: U1, compradores: [{ ordinal: 1, rolActor: 'comprador', cedulaNueva: '123' }] });
    expect(r.compradores).toEqual([{ ordinal: 1, porcentajeParticipacion: null, rolActor: 'comprador', tipoPersona: null, tipoDocumento: null }]);
  });
});

describe('HU #13091 · adaptador fake', () => {
  it('sirve dos páginas ficticias por defecto y registra las llamadas', async () => {
    const fake = crearFlit2SyncFake();
    const p1 = await fake.leerPagina({ since: new Date('2026-09-29T15:00:00Z') }, 500);
    const p2 = await fake.leerPagina({ cursor: p1.nextCursor }, 500);
    expect(p1.hasMore).toBe(true);
    expect(p2.hasMore).toBe(false);
    expect(p1.items.length + p2.items.length).toBe(5);
    expect(fake.llamadas).toEqual([{ since: '2026-09-29T15:00:00.000Z', pageSize: 500 }, { cursor: 'fake-c1', pageSize: 500 }]);
    const p3 = await fake.leerPagina({ cursor: p2.nextCursor }, 500);
    expect(p3).toEqual({ items: [], invalidos: 0, nextCursor: 'fake-c2', hasMore: false, conPii: true });
  });

  it('HU #13094: el scope simulado se puede quitar y viaja en el acceso y en cada página', async () => {
    const fake = crearFlit2SyncFake();
    fake.conPii = false;
    expect(await fake.verificarAcceso()).toEqual({ conPii: false });
    expect((await fake.leerPagina({ since: new Date('2026-09-29T15:00:00Z') }, 500)).conPii).toBe(false);
  });
});

describe('HU #13094 · el scope de datos personales viaja con el acceso y con la página', () => {
  it('verificarAcceso devuelve el conPii del pase', async () => {
    pase.conPii = false;
    try {
      expect(await crearFlit2SyncHttp().verificarAcceso()).toEqual({ conPii: false });
    } finally { pase.conPii = true; }
    expect(await crearFlit2SyncHttp().verificarAcceso()).toEqual({ conPii: true });
  });

  it('la página lleva el conPii del pase con que salió (no el de otro momento)', async () => {
    fetchMock.mockImplementation(async () => respuesta(200, { items: [item()], nextCursor: 'c1', hasMore: false }));
    conPaseMock.mockImplementationOnce(async (fn: (p: unknown) => Promise<Response>) => fn({ ...pase, conPii: false }));
    expect((await crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500)).conPii).toBe(false);
    expect((await crearFlit2SyncHttp().leerPagina({ cursor: 'c0' }, 500)).conPii).toBe(true);
  });
});

describe('HU #13095 · obtenerUrlAdjunto (URL firmada de la factura)', () => {
  const ADJ = '0192b7c4-9a1b-7c2d-8e3f-4a5b6c7d8e9f';
  const FIRMADA = 'https://almacen.ejemplo.test/f/factura.pdf?X-Amz-Signature=secreta-13095';
  const ok = () => respuesta(200, { url: FIRMADA, expiraEn: '2026-09-29T15:10:00Z', nombreArchivo: 'FV-777.pdf', contentType: 'application/pdf' });
  const todoElLog = () => JSON.stringify(Object.values(logMock).flatMap((m) => m.mock.calls));

  it('200 → UrlAdjuntoFlit2, pasando POR conPase, con redirect error y sin loguear url/ruta/nombre/expiraEn', async () => {
    fetchMock.mockResolvedValue(ok());
    const r = await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ);
    expect(r).toEqual({ url: FIRMADA, expiraEn: '2026-09-29T15:10:00Z', nombreArchivo: 'FV-777.pdf', contentType: 'application/pdf' });
    expect(conPaseMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe(`https://flit2.ejemplo.test/api/v1/external/tramites/${U1}/adjuntos/${ADJ}/url`);
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer pase-de-prueba');
    expect(todoElLog()).not.toMatch(/secreta-13095|almacen\.ejemplo|FV-777|2026-09-29T15:10|adjuntos\//);
  });

  it('escapa los ids en la ruta', () => {
    const u = urlDeAdjunto('https://flit2.ejemplo.test', 'a/b', 'c?d#e')!;
    expect(u.pathname).toBe('/api/v1/external/tramites/a%2Fb/adjuntos/c%3Fd%23e/url');
    expect(u.search).toBe('');
  });

  it.each(['..', '.', '', '  '])('adjuntoId %j → null SIN llamar a FLIT 2', async (adj) => {
    expect(await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, adj)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(conPaseMock).not.toHaveBeenCalled();
  });

  it.each([
    ['attachment_not_found', { code: 'attachment_not_found' }],
    ['tramite_not_found', { code: 'tramite_not_found' }],
    ['sin cuerpo', ''],
  ])('404 (%s) → null, cualquiera sea el code', async (_n, cuerpo) => {
    fetchMock.mockResolvedValue(respuesta(404, cuerpo));
    expect(await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ)).toBeNull();
  });

  it('401 que sobrevive a conPase → Flit2RespuestaError(401) (la renovación única es RN-04 del pase)', async () => {
    fetchMock.mockResolvedValue(respuesta(401, { code: 'invalid_token' }));
    const e = await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ).catch((x) => x);
    expect(e).toBeInstanceOf(Flit2RespuestaError);
    expect(e.statusFlit2).toBe(401);
    expect(conPaseMock).toHaveBeenCalledTimes(1);
  });

  it('429 con Retry-After → Flit2RespuestaError(429, código, segundos)', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ code: 'rate_limited' }), { status: 429, headers: { 'retry-after': '17' } }));
    const e = await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ).catch((x) => x);
    expect(e).toBeInstanceOf(Flit2RespuestaError);
    expect([e.statusFlit2, e.codigoFlit2, e.reintentarEnS]).toEqual([429, 'rate_limited', 17]);
  });

  it('500 → Flit2RespuestaError(500)', async () => {
    fetchMock.mockResolvedValue(respuesta(500, ''));
    const e = await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ).catch((x) => x);
    expect(e).toBeInstanceOf(Flit2RespuestaError);
    expect(e.statusFlit2).toBe(500);
  });

  it('timeout/red → Flit2NoRespondeError, sin el mensaje (lleva la ruta) en el log', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed https://flit2.ejemplo.test/api/v1/external/tramites/${U1}/adjuntos/${ADJ}/url`));
    await expect(crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ)).rejects.toBeInstanceOf(Flit2NoRespondeError);
    expect(todoElLog()).not.toMatch(/fetch failed|adjuntos\//);
  });

  it.each([
    ['url no es URL', { url: 'no-es-url' }],
    ['sin url', { expiraEn: 'x' }],
    ['no JSON', '<html>'],
  ])('200 fuera de contrato (%s) → Flit2RespuestaError(200)', async (_n, cuerpo) => {
    fetchMock.mockResolvedValue(respuesta(200, cuerpo));
    const e = await crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ).catch((x) => x);
    expect(e).toBeInstanceOf(Flit2RespuestaError);
    expect(e.statusFlit2).toBe(200);
  });

  it('sin FLIT2_BASE_URL → Flit2NoConfiguradoError sin llamar', async () => {
    entorno.base = undefined;
    await expect(crearFlit2SyncHttp().obtenerUrlAdjunto(U1, ADJ)).rejects.toBeInstanceOf(Flit2NoConfiguradoError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fake: mapa vacío por defecto → null (404) y registra la llamada; con la clave → la URL', async () => {
    const fake = crearFlit2SyncFake();
    expect(await fake.obtenerUrlAdjunto(U1, ADJ)).toBeNull();
    expect(fake.llamadasAdjunto).toEqual([{ idFlit2: U1, adjuntoId: ADJ }]);
    const u = { url: FIRMADA, contentType: null, nombreArchivo: null, expiraEn: null };
    fake.adjuntos.set(`${U1}/${ADJ}`, u);
    expect(await fake.obtenerUrlAdjunto(U1, ADJ)).toBe(u);
  });
});

describe('Bug #14491 · aItemFlit2 lee clase, modeloAno y capacidad del vehículo', () => {
  const conVehiculo = (extra: Record<string, unknown>) => aItemFlit2(item({ vehiculo: { ...item().vehiculo, ...extra } }))?.vehiculo;

  it('el contrato §4: clase (texto), modeloAno (int) y capacidad (int → texto de su columna)', () => {
    expect(conVehiculo({ clase: ' CAMIONETA ', modeloAno: 2026, capacidad: 5 }))
      .toMatchObject({ clase: 'CAMIONETA', modeloAno: 2026, capacidad: '5' });
    expect(conVehiculo({ modeloAno: '2024', capacidad: '7' })).toMatchObject({ modeloAno: 2024, capacidad: '7' });
  });

  // Épica #14713 (decisión 8): tres estados — ausente → undefined (conserva), vacío → null (limpia), inválido → undefined.
  it('ausentes → undefined (se conserva lo guardado); null o vacío explícito → null (se limpia)', () => {
    const sin = conVehiculo({})!;
    expect([sin.clase, sin.modeloAno, sin.capacidad]).toEqual([undefined, undefined, undefined]);
    expect(conVehiculo({ clase: null, modeloAno: null, capacidad: null })).toMatchObject({ clase: null, modeloAno: null, capacidad: null });
    expect(conVehiculo({ clase: '   ', modeloAno: '', capacidad: ' ' })).toMatchObject({ clase: null, modeloAno: null, capacidad: null });
  });

  it('valores inválidos → undefined (no borran lo guardado), y el ítem sigue siendo válido', () => {
    const v = conVehiculo({ clase: 42, modeloAno: 2021.5, capacidad: -1 })!;
    expect(v.vin).toBe('9FKTEST0000000001');
    expect([v.clase, v.modeloAno, v.capacidad]).toEqual([undefined, undefined, undefined]);
    expect(conVehiculo({ modeloAno: 1899 })?.modeloAno).toBeUndefined();
    expect(conVehiculo({ modeloAno: 2101 })?.modeloAno).toBeUndefined();
    const nan = conVehiculo({ modeloAno: Number.NaN, capacidad: Infinity })!;
    expect([nan.modeloAno, nan.capacidad]).toEqual([undefined, undefined]);
    const raro = conVehiculo({ modeloAno: { a: 1 }, capacidad: ['5'] })!;
    expect([raro.modeloAno, raro.capacidad]).toEqual([undefined, undefined]);
    const texto = conVehiculo({ modeloAno: '20x4', capacidad: '5 pasajeros' })!;
    expect([texto.modeloAno, texto.capacidad]).toEqual([undefined, undefined]);
  });

  it('lo que no cabe en la columna se descarta (undefined: no borra), no se trunca', () => {
    expect(conVehiculo({ clase: 'C'.repeat(51) })?.clase).toBeUndefined();
    expect(conVehiculo({ clase: 'C'.repeat(50) })?.clase).toBe('C'.repeat(50));
    expect(conVehiculo({ capacidad: 12345678901 })?.capacidad).toBeUndefined();
  });

  it('cilindraje y tipo de servicio en tres estados (Épica #14713)', () => {
    expect(conVehiculo({ cilindraje: 125, cilindrajeTexto: undefined })?.cilindraje).toBe('125');
    expect(conVehiculo({ cilindraje: null, cilindrajeTexto: null })?.cilindraje).toBeNull();
    expect(conVehiculo({ cilindraje: null, cilindrajeTexto: '' })?.cilindraje).toBeNull();
    expect(conVehiculo({ cilindraje: undefined, cilindrajeTexto: undefined })?.cilindraje).toBeUndefined();
    expect(conVehiculo({ tipoServicio: { codigo: 'PUBLICO', nombre: 'Público' } })?.tipoServicio).toBe('Público');
    expect(conVehiculo({ tipoServicio: null })?.tipoServicio).toBeNull();
    expect(conVehiculo({ tipoServicio: { codigo: 'X', nombre: '  ' } })?.tipoServicio).toBeNull();
    expect(conVehiculo({ tipoServicio: undefined })?.tipoServicio).toBeUndefined();
  });

  it('los extremos del rango del año entran', () => {
    expect(conVehiculo({ modeloAno: 1900 })?.modeloAno).toBe(1900);
    expect(conVehiculo({ modeloAno: 2100 })?.modeloAno).toBe(2100);
  });
});

// ── Épica #14821 (ADR-0054, RN-JER-3): `companiaGestora` con la jerarquía de v3.5 ──────────────────
describe('Épica #14821 · aItemFlit2 lee tipo y padre de la compañía gestora (RN-JER-3)', () => {
  const TH = '0189a0b1-c2d3-7e4f-a5b6-c7d8e9f0a1b2';
  const TP = '0189a0b1-c2d3-7e4f-a5b6-0000000000aa';
  const gestora = (extra: Record<string, unknown>) => aItemFlit2(item({
    companiaGestora: { tenantId: TH, nit: '901000000', nombre: 'HIJO SAS', ...extra },
  }));

  it('v3.4 (sin `tipo` ni `parentTenantId`): companiaGestora null y el NIT sigue en companiaNit', () => {
    const it = gestora({});
    expect(it).not.toBeNull();
    expect(it!.companiaGestora).toBeNull();
    expect(it!.companiaNit).toBe('901000000');
  });

  it('v3.5 con padre: tipo crudo, padre y NIT del padre; la clave presente cuenta como «informa»', () => {
    expect(gestora({ tipo: 'CONCESIONARIO', parentTenantId: TP.toUpperCase(), parentNit: ' 900500000 ' })!.companiaGestora).toEqual({
      tenantId: TH, nit: '901000000', nombre: 'HIJO SAS', tipo: 'CONCESIONARIO',
      padreInformado: true, parentTenantId: TP, parentNit: '900500000',
    });
  });

  it('clave presente con null = sin padre (informa y desvincula); el tipo null no pisa', () => {
    expect(gestora({ tipo: null, parentTenantId: null, parentNit: null })!.companiaGestora)
      .toMatchObject({ tipo: null, padreInformado: true, parentTenantId: null, parentNit: null });
  });

  it('solo `tipo` (v3.5 a medias): guarda el tipo y NO informa el padre', () => {
    expect(gestora({ tipo: 'MARCA_BLANCA' })!.companiaGestora)
      .toMatchObject({ tipo: 'MARCA_BLANCA', padreInformado: false, parentTenantId: null });
  });

  it.each([
    ['no uuid', 'no-es-uuid'], ['número', 42], ['objeto', { a: 1 }], ['vacío', ''],
  ])('`parentTenantId` mal formado (%s): el ítem sigue válido y NO cuenta como «informa» (no desvincula por un dato feo)', (_n, malo) => {
    const it = gestora({ tipo: 'RENTING', parentTenantId: malo, parentNit: '900500000' });
    expect(it).not.toBeNull();
    expect(it!.companiaGestora).toMatchObject({ padreInformado: false, parentTenantId: null, parentNit: null });
  });

  it('tipo / parentNit con un tipo inesperado se normalizan a null sin invalidar el ítem', () => {
    const it = gestora({ tipo: 7, parentTenantId: TP, parentNit: { x: 1 } });
    expect(it).not.toBeNull();
    expect(it!.companiaGestora).toMatchObject({ tipo: null, padreInformado: true, parentTenantId: TP, parentNit: null });
  });

  it('sin tenantId uuid no hay bloque de jerarquía, pero el ítem sigue siendo válido', () => {
    const it = aItemFlit2(item({ companiaGestora: { tenantId: 'x', nit: '901000000', tipo: 'RENTING', parentTenantId: null } }));
    expect(it).not.toBeNull();
    expect(it!.companiaGestora).toBeNull();
  });

  it('sin `companiaGestora` o con un valor que no es objeto: null, sin invalidar', () => {
    expect(aItemFlit2(item({ companiaGestora: null }))!.companiaGestora).toBeNull();
    expect(aItemFlit2(item({ companiaGestora: undefined }))!.companiaGestora).toBeNull();
  });

  it('`raw` conserva `companiaGestora` completo (passthrough) para auditoría', () => {
    const raw = gestora({ tipo: 'RENTING', parentTenantId: TP, parentNit: '900500000' })!.raw as { companiaGestora?: Record<string, unknown> };
    expect(raw.companiaGestora).toMatchObject({ tipo: 'RENTING', parentTenantId: TP });
  });
});
