// Épica #15149 (ADR-0067) — rutas de `/api/flito/drives-secretarias` sobre `createApp()`: guardas por operación (401/403),
// validación (400 con `campos`, sin repetir secretos), traducción de errores (404/409/413/502/503), las operaciones del bloque 2 (probar, resolver-enlace, archivos, procesar) y que ninguna respuesta cargue secretos. El servicio se sustituye; su lógica la prueba `service.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { testToken } from '../../helpers/auth.js';

vi.mock('../../../src/db/client.js', () => ({
  db: { select: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
const svc = vi.hoisted(() => ({
  listar: vi.fn(), crear: vi.fn(), editar: vi.fn(), auto: vi.fn(), historial: vi.fn(), detalle: vi.fn(),
  probar: vi.fn(), enlaceLibre: vi.fn(), enlaceConexion: vi.fn(), archivos: vi.fn(), procesar: vi.fn(),
  desactivar: vi.fn(), reactivar: vi.fn(), buscar: vi.fn(), excluidas: vi.fn(), exclusion: vi.fn(),
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.carpetas.js', () => ({
  buscarArchivos: svc.buscar, listarExcluidas: svc.excluidas, fijarExclusion: svc.exclusion,
}));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.manual.js', () => ({ procesarArchivoManual: svc.procesar }));
vi.mock('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.service.js', async (orig) => {
  const real = await orig<typeof import('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.service.js')>();
  return {
    ...real, listarConexiones: svc.listar, crearConexion: svc.crear, editarConexion: svc.editar, configurarAutomatico: svc.auto,
    listarHistorial: svc.historial, obtenerDetalleArchivo: svc.detalle,
    probarConexion: svc.probar, resolverEnlaceLibre: svc.enlaceLibre, resolverEnlaceDeConexion: svc.enlaceConexion, listarArchivosConexion: svc.archivos,
    desactivarConexion: svc.desactivar, reactivarConexion: svc.reactivar,
  };
});

const E = await import('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.errors.js');
const { DrivesEncKeyError } = await import('../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.cifrado.js');
const { createApp } = await import('../../../src/app.js');
const app = createApp();

const BASE = '/api/flito/drives-secretarias';
const F = {
  ver: 'drives_secretarias.conexion.ver', gestionar: 'drives_secretarias.conexion.gestionar', listar: 'drives_secretarias.conexion.listar_archivos',
  historial: 'drives_secretarias.conexion.ver_historial', procesar: 'drives_secretarias.conexion.procesar',
};
const ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const ARCHIVO = '1c9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e22';
const CARPETA = '2d9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e33';
const SECRETO = 'secreto-que-no-debe-volver';
const DTO = { id: ID, etiqueta: 'Medellín', tieneCredenciales: false };
const ALTA = { proveedor: 'google', modoAcceso: 'identidad_flito', etiqueta: 'Medellín', organismoCodigo: '05001', googleFolderId: 'carpetaG' };

let todo: string;
let sinNada: string;
const tokenCon = (...fs: string[]) => testToken({ role: 'compliance', sub: 9120, funciones: fs });

beforeEach(async () => {
  for (const f of Object.values(svc)) f.mockReset();
  svc.listar.mockResolvedValue({ conexiones: [DTO] });
  svc.crear.mockResolvedValue(DTO);
  svc.editar.mockResolvedValue(DTO);
  svc.auto.mockResolvedValue(DTO);
  svc.historial.mockResolvedValue({ items: [], total: 0 });
  svc.detalle.mockResolvedValue({ id: ARCHIVO, tramites: [] });
  svc.probar.mockResolvedValue({ ok: true, estado: 'activa' });
  svc.enlaceLibre.mockResolvedValue({ driveId: 'D1' });
  svc.enlaceConexion.mockResolvedValue({ driveId: 'D2' });
  svc.archivos.mockResolvedValue({ archivos: [], total: 0 });
  svc.procesar.mockResolvedValue({ archivoId: ARCHIVO, estado: 'completado', clasificacion: 'derechos', numTramites: 1 });
  svc.desactivar.mockResolvedValue({ ...DTO, estado: 'desactivada' });
  svc.reactivar.mockResolvedValue({ ...DTO, estado: 'activa' });
  svc.buscar.mockResolvedValue({ archivos: [], subcarpetas: [], total: 0 });
  svc.excluidas.mockResolvedValue({ carpetas: [], total: 0 });
  svc.exclusion.mockResolvedValue({ carpetaId: CARPETA, excluida: true, excluidaPorAncestro: false });
  todo = await testToken({ role: 'admin', sub: 9101, funciones: Object.values(F) });
  sinNada = await testToken({ role: 'transito', sub: 9103 });
});

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const RUTAS: Array<[string, string, object | undefined, string]> = [
  ['get', '/conexiones', undefined, F.ver],
  ['post', '/conexiones', ALTA, F.gestionar],
  ['patch', `/conexiones/${ID}`, { etiqueta: 'N' }, F.gestionar],
  ['post', '/conexiones/resolver-enlace', { url: 'https://1drv.ms/f/s!abc' }, F.gestionar],
  ['post', `/conexiones/${ID}/probar`, {}, F.gestionar],
  ['post', `/conexiones/${ID}/resolver-enlace`, { url: 'https://1drv.ms/f/s!abc' }, F.gestionar],
  ['get', `/conexiones/${ID}/archivos`, undefined, F.listar],
  ['get', `/conexiones/${ID}/historial`, undefined, F.historial],
  ['get', `/conexiones/${ID}/historial/${ARCHIVO}`, undefined, F.historial],
  ['post', `/conexiones/${ID}/procesar`, { fileId: 'F1' }, F.procesar],
  ['patch', `/conexiones/${ID}/automatico`, { automatico: false }, F.gestionar],
  ['post', `/conexiones/${ID}/desactivar`, {}, F.gestionar],
  ['post', `/conexiones/${ID}/reactivar`, {}, F.gestionar],
  ['post', `/conexiones/${ID}/archivos/buscar`, {}, F.listar],
  ['get', `/conexiones/${ID}/carpetas/excluidas`, undefined, F.listar],
  ['put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: true }, F.gestionar],
];
const llamar = (t: string | null, m: string, ruta: string, body?: object) => {
  const r = (request(app) as unknown as Record<string, (u: string) => request.Test>)[m](`${BASE}${ruta}`);
  if (t) r.set(auth(t));
  return body === undefined ? r : r.send(body);
};

describe('guardas', () => {
  it('sin sesión → 401 en las dieciséis rutas', async () => {
    for (const [m, ruta, body] of RUTAS) expect((await llamar(null, m, ruta, body)).status, `${m} ${ruta}`).toBe(401);
    expect(Object.values(svc).every((f) => f.mock.calls.length === 0)).toBe(true);
  });
  it('sin ninguna operación → 403 en las dieciséis rutas, sin llamar al servicio', async () => {
    for (const [m, ruta, body] of RUTAS) expect((await llamar(sinNada, m, ruta, body)).status, `${m} ${ruta}`).toBe(403);
    expect(Object.values(svc).every((f) => f.mock.calls.length === 0)).toBe(true);
  });
  it('`operar` (cualquiera de sus cuatro operaciones la concede, ADR-0025) abre lo suyo y NO las rutas de gestión → 403', async () => {
    for (const fn of [F.ver, F.listar, F.historial, F.procesar]) {
      const t = await tokenCon(fn);
      for (const [m, ruta, body, exigida] of RUTAS) {
        const r = await llamar(t, m, ruta, body);
        if (exigida === F.gestionar) expect(r.status, `${fn} → ${m} ${ruta}`).toBe(403);
        else expect(r.status, `${fn} → ${m} ${ruta}`).not.toBe(403);
      }
    }
  });
  it('`administrar` (gestionar) abre las rutas de gestión y trae de apoyo las de operar', async () => {
    const t = await tokenCon(F.gestionar);
    for (const [m, ruta, body] of RUTAS) expect((await llamar(t, m, ruta, body)).status, `${m} ${ruta}`).not.toBe(403);
  });
  it('las respuestas llevan `Cache-Control: no-store`', async () => {
    expect((await llamar(todo, 'get', '/conexiones')).headers['cache-control']).toBe('no-store');
  });
});

describe('catálogo', () => {
  it('GET /conexiones → 200 con el DTO del servicio', async () => {
    const r = await llamar(todo, 'get', '/conexiones');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ conexiones: [DTO] });
    expect(svc.listar).toHaveBeenCalledWith(false);
  });
  it('GET /conexiones?incluirDesactivadas=1 → listar(true); desactivar/reactivar → 200', async () => {
    const r = await request(app).get(`${BASE}/conexiones?incluirDesactivadas=1`).set(auth(todo));
    expect(r.status).toBe(200);
    expect(svc.listar).toHaveBeenCalledWith(true);
    expect((await llamar(todo, 'post', `/conexiones/${ID}/desactivar`, {})).status).toBe(200);
    expect(svc.desactivar).toHaveBeenCalledWith(ID, 9101, expect.anything());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/reactivar`, {})).status).toBe(200);
    expect(svc.reactivar).toHaveBeenCalledWith(ID, 9101, expect.anything());
  });
  it('POST /conexiones → 201; el servicio recibe el cuerpo validado y el usuario', async () => {
    const r = await llamar(todo, 'post', '/conexiones', ALTA);
    expect(r.status).toBe(201);
    expect(svc.crear).toHaveBeenCalledWith(expect.objectContaining(ALTA), 9101, expect.anything());
  });
  it('POST /conexiones inválido → 400 con `campos` y SIN repetir el secreto recibido', async () => {
    const r = await llamar(todo, 'post', '/conexiones', { ...ALTA, modoAcceso: 'credenciales_propias', credencialesJson: SECRETO });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Datos inválidos.');
    expect(Array.isArray(r.body.campos)).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain(SECRETO);
    expect(svc.crear).not.toHaveBeenCalled();
  });
  it('PATCH con id no uuid → 400; sin cambios → 400', async () => {
    expect((await llamar(todo, 'patch', '/conexiones/no-uuid', { etiqueta: 'N' })).status).toBe(400);
    expect((await llamar(todo, 'patch', `/conexiones/${ID}`, {})).status).toBe(400);
    expect(svc.editar).not.toHaveBeenCalled();
  });
  it('automático: valida hora e intervalo antes del servicio', async () => {
    expect((await llamar(todo, 'patch', `/conexiones/${ID}/automatico`, { automatico: true, modo: 'hora_fija', hora: 24 })).status).toBe(400);
    expect((await llamar(todo, 'patch', `/conexiones/${ID}/automatico`, { automatico: true, modo: 'intervalo', intervaloMinutos: 5 })).status).toBe(400);
    expect(svc.auto).not.toHaveBeenCalled();
    expect((await llamar(todo, 'patch', `/conexiones/${ID}/automatico`, { automatico: true, modo: 'hora_fija', hora: 9 })).status).toBe(200);
    expect(svc.auto).toHaveBeenCalledWith(ID, { automatico: true, modo: 'hora_fija', hora: 9 }, 9101, expect.anything());
  });
  it('historial: límite > 200 → 400; detalle con ids válidos → 200', async () => {
    expect((await llamar(todo, 'get', `/conexiones/${ID}/historial?limite=201`)).status).toBe(400);
    expect((await llamar(todo, 'get', `/conexiones/${ID}/historial/${ARCHIVO}`)).status).toBe(200);
    expect(svc.detalle).toHaveBeenCalledWith(ID, ARCHIVO, expect.anything());
  });
});

describe('errores de dominio', () => {
  it('POST /conexiones/:id/reactivar → 409 CONEXION_DUPLICADA si la carpeta ya está en otra conexión', async () => {
    svc.reactivar.mockRejectedValueOnce(new E.DriveConexionDuplicadaError());
    const r = await llamar(todo, 'post', `/conexiones/${ID}/reactivar`, {});
    expect([r.status, r.body.motivo]).toEqual([409, 'CONEXION_DUPLICADA']);
  });
  it('404 conexión / archivo, 409 duplicada, 400 campos, 503 sin llave', async () => {
    svc.editar.mockRejectedValueOnce(new E.DriveConexionNoEncontradaError());
    expect((await llamar(todo, 'patch', `/conexiones/${ID}`, { etiqueta: 'N' })).body.motivo).toBe('CONEXION_NO_ENCONTRADA');
    svc.detalle.mockRejectedValueOnce(new E.DriveArchivoNoEncontradoError());
    const a = await llamar(todo, 'get', `/conexiones/${ID}/historial/${ARCHIVO}`);
    expect([a.status, a.body.motivo]).toEqual([404, 'ARCHIVO_NO_ENCONTRADO']);
    svc.crear.mockRejectedValueOnce(new E.DriveConexionDuplicadaError());
    const d = await llamar(todo, 'post', '/conexiones', ALTA);
    expect([d.status, d.body.motivo]).toEqual([409, 'CONEXION_DUPLICADA']);
    svc.editar.mockRejectedValueOnce(new E.DriveConexionDesactivadaError());
    const x = await llamar(todo, 'patch', `/conexiones/${ID}`, { etiqueta: 'N' });
    expect([x.status, x.body.motivo, x.body.error]).toEqual([409, 'CONEXION_DESACTIVADA', 'La conexión está desactivada. Reactívala primero.']);
    svc.editar.mockRejectedValueOnce(new E.DriveDatosInvalidosError([{ campo: 'onedriveItemId', mensaje: 'No aplica.' }]));
    const c = await llamar(todo, 'patch', `/conexiones/${ID}`, { etiqueta: 'N' });
    expect([c.status, c.body.campos]).toEqual([400, [{ campo: 'onedriveItemId', mensaje: 'No aplica.' }]]);
    svc.crear.mockRejectedValueOnce(new DrivesEncKeyError());
    const k = await llamar(todo, 'post', '/conexiones', ALTA);
    expect([k.status, k.body.motivo]).toEqual([503, 'no_disponible']);
    expect(k.body.error).toBe('Este ambiente aún no permite guardar credenciales propias de Drive. Pide al administrador que lo configure.');
    expect(JSON.stringify(k.body)).not.toContain('DRIVES_ENC_KEY');
  });
});

describe('operaciones del bloque 2', () => {
  it('probar → 200 con el resultado del servicio y el id de la ruta', async () => {
    const r = await llamar(todo, 'post', `/conexiones/${ID}/probar`, {});
    expect([r.status, r.body]).toEqual([200, { ok: true, estado: 'activa' }]);
    expect(svc.probar).toHaveBeenCalledWith(ID);
  });
  it('resolver-enlace de colección usa la URL validada (identidad global) y el de conexión usa el id', async () => {
    const a = await llamar(todo, 'post', '/conexiones/resolver-enlace', { url: 'https://1drv.ms/f/s!abc' });
    expect([a.status, a.body]).toEqual([200, { driveId: 'D1' }]);
    expect(svc.enlaceLibre).toHaveBeenCalledWith('https://1drv.ms/f/s!abc', undefined);
    const b = await llamar(todo, 'post', `/conexiones/${ID}/resolver-enlace`, { url: 'https://1drv.ms/f/s!abc' });
    expect([b.status, b.body]).toEqual([200, { driveId: 'D2' }]);
    expect(svc.enlaceConexion).toHaveBeenCalledWith(ID, 'https://1drv.ms/f/s!abc');
  });
  it('resolver-enlace libre con credenciales propias las pasa al servicio (sin loguearlas)', async () => {
    const credenciales = { tenantId: 't.contoso', clientId: '11111111-1111-1111-1111-111111111111', clientSecret: 'secreto-app' };
    const r = await llamar(todo, 'post', '/conexiones/resolver-enlace', { url: 'https://1drv.ms/f/s!abc', credenciales });
    expect(r.status).toBe(200);
    expect(svc.enlaceLibre).toHaveBeenCalledWith('https://1drv.ms/f/s!abc', credenciales);
  });
  it('archivos → 200 con paginación validada (defaults) y la petición para el registro PII', async () => {
    const r = await llamar(todo, 'get', `/conexiones/${ID}/archivos?limite=10&desde=5`);
    expect([r.status, r.body]).toEqual([200, { archivos: [], total: 0 }]);
    expect(svc.archivos).toHaveBeenCalledWith(ID, { limite: 10, desde: 5 }, expect.anything());
  });
  it('procesar → 200 con el DTO (sin trámites ni PII) y el cuerpo validado', async () => {
    const r = await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1' });
    expect([r.status, r.body.estado, r.body.archivoId]).toEqual([200, 'completado', ARCHIVO]);
    expect(svc.procesar).toHaveBeenCalledWith(ID, expect.objectContaining({ fileId: 'F1' }), expect.anything());
  });
  it('validan antes del servicio: enlace fuera de OneDrive, procesar sin fileId y límite excesivo → 400', async () => {
    expect((await llamar(todo, 'post', '/conexiones/resolver-enlace', { url: 'https://evil.com/x' })).status).toBe(400);
    expect((await llamar(todo, 'post', `/conexiones/${ID}/procesar`, {})).status).toBe(400);
    expect((await llamar(todo, 'get', `/conexiones/${ID}/archivos?limite=9999`)).status).toBe(400);
    for (const f of [svc.enlaceLibre, svc.procesar, svc.archivos]) expect(f).not.toHaveBeenCalled();
  });
  it('errores: 502 con motivo = código corto, 409 procesando, 413, 400 no-PDF y 503 sin configurar; 404 en probar', async () => {
    svc.probar.mockRejectedValueOnce(new E.DriveAccesoDenegadoError('carpeta_no_encontrada'));
    const a = await llamar(todo, 'post', `/conexiones/${ID}/probar`, {});
    expect([a.status, a.body.motivo]).toEqual([502, 'carpeta_no_encontrada']);
    svc.procesar.mockRejectedValueOnce(new E.DriveProcesandoError());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1' })).body).toMatchObject({ motivo: 'ARCHIVO_PROCESANDO' });
    svc.procesar.mockRejectedValueOnce(new E.DriveArchivoDemasiadoGrandeError());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1' })).status).toBe(413);
    svc.procesar.mockRejectedValueOnce(new E.DriveArchivoNoPdfError());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1' })).body).toMatchObject({ motivo: 'ARCHIVO_NO_PDF' });
    svc.archivos.mockRejectedValueOnce(new E.DriveSecretariasNoConfiguradoError());
    expect((await llamar(todo, 'get', `/conexiones/${ID}/archivos`)).status).toBe(503);
    svc.probar.mockRejectedValueOnce(new E.DriveConexionNoEncontradaError());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/probar`, {})).status).toBe(404);
  });
});

describe('subcarpetas (D14)', () => {
  it('POST archivos/buscar → 200; `q`/filtro/página por CUERPO con defaults (25, 0) y la petición para el registro PII', async () => {
    const r = await llamar(todo, 'post', `/conexiones/${ID}/archivos/buscar`, { carpetaId: CARPETA, estado: 'nuevo', q: '  acta ' });
    expect(r.status).toBe(200);
    expect(svc.buscar).toHaveBeenCalledWith(ID, { carpetaId: CARPETA, estado: 'nuevo', q: 'acta', limite: 25, desde: 0 }, expect.anything());
  });
  it('POST archivos/buscar valida antes del servicio: q > 100, carpetaId no uuid, estado desconocido, campo extra, limite > 100 → 400', async () => {
    for (const body of [{ q: 'x'.repeat(101) }, { carpetaId: 'no-uuid' }, { estado: 'procesando' }, { otro: 1 }, { limite: 101 }, { desde: 10_001 }]) {
      expect((await llamar(todo, 'post', `/conexiones/${ID}/archivos/buscar`, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(svc.buscar).not.toHaveBeenCalled();
  });
  it('POST archivos/buscar: carpeta ajena → 404 CARPETA_NO_ENCONTRADA; proveedor caído → 502 con motivo', async () => {
    svc.buscar.mockRejectedValueOnce(new E.DriveCarpetaNoEncontradaError());
    const a = await llamar(todo, 'post', `/conexiones/${ID}/archivos/buscar`, { carpetaId: CARPETA });
    expect([a.status, a.body.motivo]).toEqual([404, 'CARPETA_NO_ENCONTRADA']);
    svc.buscar.mockRejectedValueOnce(new E.DriveAccesoDenegadoError('acceso_denegado'));
    const b = await llamar(todo, 'post', `/conexiones/${ID}/archivos/buscar`, {});
    expect([b.status, b.body.motivo]).toEqual([502, 'acceso_denegado']);
  });
  it('PUT exclusión → 200 con el estado; el servicio recibe ids, valor y usuario; raíz → 400 CARPETA_RAIZ', async () => {
    const r = await llamar(todo, 'put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: true });
    expect([r.status, r.body]).toEqual([200, { carpetaId: CARPETA, excluida: true, excluidaPorAncestro: false }]);
    expect(svc.exclusion).toHaveBeenCalledWith(ID, CARPETA, true, 9101, expect.anything());
    svc.exclusion.mockRejectedValueOnce(new E.DriveCarpetaRaizError());
    const raiz = await llamar(todo, 'put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: true });
    expect([raiz.status, raiz.body.motivo]).toEqual([400, 'CARPETA_RAIZ']);
  });
  it('PUT exclusión: carpetaId no uuid o cuerpo inválido → 400 sin llamar al servicio; sin `gestionar` → 403', async () => {
    expect((await llamar(todo, 'put', `/conexiones/${ID}/carpetas/x/exclusion`, { excluida: true })).status).toBe(400);
    expect((await llamar(todo, 'put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: 'si' })).status).toBe(400);
    expect((await llamar(todo, 'put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: true, nombre: 'x' })).status).toBe(400);
    const t = await tokenCon(F.listar, F.procesar, F.historial, F.ver);
    expect((await llamar(t, 'put', `/conexiones/${ID}/carpetas/${CARPETA}/exclusion`, { excluida: true })).status).toBe(403);
    expect(svc.exclusion).not.toHaveBeenCalled();
  });
  it('GET carpetas/excluidas → 200; procesar acepta `carpetaId` uuid y rechaza uno inválido', async () => {
    const r = await llamar(todo, 'get', `/conexiones/${ID}/carpetas/excluidas`);
    expect([r.status, r.body]).toEqual([200, { carpetas: [], total: 0 }]);
    expect(svc.excluidas).toHaveBeenCalledWith(ID, expect.anything());
    const p = await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1', carpetaId: CARPETA });
    expect(p.status).toBe(200);
    expect(svc.procesar).toHaveBeenCalledWith(ID, expect.objectContaining({ fileId: 'F1', carpetaId: CARPETA }), expect.anything());
    expect((await llamar(todo, 'post', `/conexiones/${ID}/procesar`, { fileId: 'F1', carpetaId: 'x' })).status).toBe(400);
  });
});
