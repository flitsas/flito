// Épica #14783 (ADR-0052) — RUTAS de Reemplazar/Eliminar soportes con el núcleo mockeado: traducción de errores a
// `{ error, codigo, … }`, `audit()` de los rechazos (sin cuerpo de la petición ni contraseña), éxito sin audit de ruta
// (lo deja el núcleo en su tx), 404 de frontera, 400 del cuerpo, y `logPiiAccess` en evidencia / «Ver anterior».
// La lógica del núcleo se prueba contra PostgreSQL en `flito-soportes-cambio.{nucleo,contexto,evidencia}.test.ts`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { testToken } from '../helpers/auth.js';
import { chain } from '../helpers/db.js';

const selectMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: vi.fn(), update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn().mockResolvedValue([]) },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const auditMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
const piiMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../src/shared/pii-audit.js', () => ({ logPiiAccess: piiMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const servicio = vi.hoisted(() => ({ cambiarSoporte: vi.fn(), estadoCambio: vi.fn() }));
vi.mock('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js', () => servicio);
const evidencia = vi.hoisted(() => ({ listarEvidencia: vi.fn(), documentoAnterior: vi.fn() }));
vi.mock('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.evidencia.js', () => evidencia);
const fronteraMock = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.contexto.js', () => ({ enFrontera: fronteraMock }));

const { CambioSoporteError } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.js');

const ID = '11111111-1111-4111-8111-111111111111';
const SOP = '22222222-2222-4222-8222-222222222222';
const EVI = '33333333-3333-4333-8333-333333333333';

async function app() {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => { (req as { frontera?: unknown }).frontera = { enlace: 'ninguno' }; next(); });
  const { flitoSoportesCambioRouter } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.routes.js');
  a.use('/api/flito/tramites', flitoSoportesCambioRouter('tramite'));
  return a;
}
const token = () => testToken({ sub: 7, role: 'admin', funciones: ['tramites.soportes.cambiar', 'tramites.tramite.ver_soportes'] });
let cabecera: Record<string, string> = {};
const auth = () => cabecera;

beforeEach(async () => {
  vi.clearAllMocks();
  // La sesión: el middleware de auth comprueba que el usuario sigue activo.
  selectMock.mockImplementation(() => chain([{ active: true }]));
  fronteraMock.mockResolvedValue(true);
  cabecera = { Authorization: `Bearer ${await token()}` };
});

describe('Épica #14783 — rutas de cambio de soportes', () => {
  it('rechazo de negocio → código, advertencias y audit SIN cuerpo de la petición', async () => {
    servicio.cambiarSoporte.mockRejectedValue(new CambioSoporteError(409, 'confirmacion_requerida', 'x', { advertencias: ['ya_enviado_a_flit'] }));
    const r = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/eliminar`).set(auth())
      .send({ motivo: 'nota interna 123' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ codigo: 'confirmacion_requerida', advertencias: ['ya_enviado_a_flit'] });
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), {
      action: 'update', resource: 'flito_soporte', resourceId: SOP,
      detail: `Cambio de soporte rechazado (eliminar, confirmacion_requerida) desde tramite ${ID}.`,
    });
    expect(JSON.stringify(auditMock.mock.calls[0]![1])).not.toContain('nota interna');
    expect(servicio.cambiarSoporte).toHaveBeenCalledWith(expect.objectContaining({
      accion: 'eliminar', entrada: { contexto: 'tramite', id: ID }, soporteId: SOP, motivo: 'nota interna 123', confirmarIrreversible: false,
      actor: expect.objectContaining({ userId: 7 }),
    }));
  });

  it('reemplazar: la contraseña llega al núcleo y NUNCA al audit del rechazo (422 contrasena_incorrecta)', async () => {
    servicio.cambiarSoporte.mockRejectedValue(new CambioSoporteError(422, 'contrasena_incorrecta', 'La contraseña no abre el PDF'));
    const r = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/reemplazar`).set(auth())
      .field('contrasena', 'Clave-Sintetica-99')
      .attach('archivo', Buffer.from('%PDF-1.4\n%%EOF\n'), { filename: 'factura.pdf', contentType: 'application/pdf' });
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('contrasena_incorrecta');
    expect(servicio.cambiarSoporte).toHaveBeenCalledWith(expect.objectContaining({ accion: 'reemplazar', contrasena: 'Clave-Sintetica-99' }));
    const registrado = JSON.stringify(auditMock.mock.calls.map((c) => c[1]));
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(registrado).not.toContain('Clave-Sintetica-99');
    expect(registrado).not.toContain('factura.pdf');
  });

  it('reemplazar: el `motivo` del multipart llega al núcleo (recortado; vacío → undefined) y uno de > 500 caracteres es 400', async () => {
    servicio.cambiarSoporte.mockResolvedValue({ accion: 'reemplazado', evidenciaId: EVI, soporteAnteriorId: SOP, soporteVigente: null, efectoAplicado: null });
    const a = await app();
    const url = `/api/flito/tramites/${ID}/soportes/${SOP}/reemplazar`;
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    await request(a).post(url).set(auth()).field('motivo', '  comprobante duplicado ').attach('archivo', pdf, { filename: 'f.pdf', contentType: 'application/pdf' });
    expect(servicio.cambiarSoporte).toHaveBeenLastCalledWith(expect.objectContaining({ accion: 'reemplazar', motivo: 'comprobante duplicado' }));
    await request(a).post(url).set(auth()).field('motivo', '   ').attach('archivo', pdf, { filename: 'f.pdf', contentType: 'application/pdf' });
    expect(servicio.cambiarSoporte).toHaveBeenLastCalledWith(expect.objectContaining({ motivo: undefined }));
    servicio.cambiarSoporte.mockClear();
    const r = await request(a).post(url).set(auth()).field('motivo', 'x'.repeat(501)).attach('archivo', pdf, { filename: 'f.pdf', contentType: 'application/pdf' });
    expect(r.status).toBe(400);
    expect(servicio.cambiarSoporte).not.toHaveBeenCalled();
  });

  it('422 motivo_requerido del núcleo → 422 con su código y rechazo auditado (sin el motivo)', async () => {
    servicio.cambiarSoporte.mockRejectedValue(new CambioSoporteError(422, 'motivo_requerido', 'indica el motivo'));
    const r = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/eliminar`).set(auth()).send({});
    expect(r.status).toBe(422);
    expect(r.body.codigo).toBe('motivo_requerido');
    expect(auditMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ detail: `Cambio de soporte rechazado (eliminar, motivo_requerido) desde tramite ${ID}.` }));
  });

  it('éxito → 200 con la respuesta del núcleo y sin audit de ruta (el núcleo lo dejó en su tx)', async () => {
    servicio.cambiarSoporte.mockResolvedValue({ accion: 'eliminado', evidenciaId: EVI, soporteAnteriorId: SOP, soporteVigente: null, efectoAplicado: null });
    const r = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/eliminar`).set(auth()).send({});
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ accion: 'eliminado', evidenciaId: EVI });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('fuera de frontera → 404 no_encontrado sin llamar al núcleo; cuerpo con campos de más → 400 sin audit', async () => {
    fronteraMock.mockResolvedValue(false);
    const r = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/eliminar`).set(auth()).send({});
    expect(r.status).toBe(404);
    expect(r.body.codigo).toBe('no_encontrado');
    const r2 = await request(await app()).post(`/api/flito/tramites/${ID}/soportes/${SOP}/eliminar`).set(auth()).send({ usarNombreComoClave: true });
    expect(r2.status).toBe(400);
    expect(r2.body.codigo).toBe('archivo_invalido');
    expect(servicio.cambiarSoporte).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('evidencia y «Ver anterior» registran logPiiAccess; un 404 no registra nada', async () => {
    evidencia.listarEvidencia.mockResolvedValue([]);
    evidencia.documentoAnterior.mockResolvedValue({ url: '/api/files?x', nombreArchivo: 'a.pdf', contentType: 'application/pdf' });
    const a = await app();
    expect((await request(a).get(`/api/flito/tramites/${ID}/soportes/evidencia`).set(auth())).status).toBe(200);
    expect(piiMock).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      resourceTipo: 'flito_soporte_evidencia', resourceId: null, accion: 'read', camposAccedidos: ['evidencia_soportes'], motivo: `tramite:${ID}`,
    }));
    const r = await request(a).get(`/api/flito/tramites/${ID}/soportes/evidencia/${EVI}/anterior`).set(auth());
    expect(r.status).toBe(200);
    expect(piiMock).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      camposAccedidos: ['documento_anterior'], motivo: `evidencia:${EVI}`,
    }));
    piiMock.mockClear();
    evidencia.documentoAnterior.mockResolvedValue(null);
    expect((await request(a).get(`/api/flito/tramites/${ID}/soportes/evidencia/${EVI}/anterior`).set(auth())).status).toBe(404);
    expect(piiMock).not.toHaveBeenCalled();
  });

  it('GET cambio → el estado del núcleo; inexistente → 404', async () => {
    servicio.estadoCambio.mockResolvedValueOnce({ contexto: 'tramite', vivo: true, motivoNoVivo: null, motivoObligatorio: true, tramite: null, tramitesTotal: null, tramitesEnCurso: null, reversa: null });
    const a = await app();
    const r = await request(a).get(`/api/flito/tramites/${ID}/soportes/cambio`).set(auth());
    expect(r.status).toBe(200);
    expect(r.body.vivo).toBe(true);
    expect(r.body.motivoObligatorio).toBe(true);
    servicio.estadoCambio.mockResolvedValueOnce(null);
    expect((await request(a).get(`/api/flito/tramites/${ID}/soportes/cambio`).set(auth())).status).toBe(404);
  });
});
