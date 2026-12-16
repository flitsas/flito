// Épica #14911 (ADR-0061, PR c1) — servicio de envío (§4.2–§4.3, D-c1, D-c3): estados desde los que se envía
// (`por_revisar` → 409, M3), versión, PDF, envío en curso (también por el único parcial), 503 sin SMTP o sin remitente, asunto/cuerpo
// LITERALES, `audit()` sin direcciones, drenaje inmediato; propuesta programación → último del informe → último al
// cliente → plantilla; resumen sin direcciones.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const m = vi.hoisted(() => ({ audit: vi.fn(), drenar: vi.fn(), from: vi.fn() }));
vi.mock('../../src/db/client.js', () => ({ db: { select: vi.fn(), transaction: vi.fn() }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: m.audit }));
// Mismo motivo que en `flito-informes.cron.test.ts`: el grafo de `flito-informes.errors.js` llega a `shared/redis.js` y,
// sin Redis (CI), el cliente ioredis real deja «Unhandled Rejection MaxRetriesPerRequestError».
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-informes/flito-informes.outbox.js', () => ({ drenarColaInformes: m.drenar }));
vi.mock('../../src/modules/flito-informes/flito-informes.correo.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-informes/flito-informes.correo.js')>()), correoDisponible: m.from,
}));

const svc = await import('../../src/modules/flito-informes/flito-informes.envio.service.js');
const E = await import('../../src/modules/flito-informes/flito-informes.errors.js');

const ID = '5b0e8f3c-1d2a-4f6b-8c9d-0e1f2a3b4c5d';
const PROG = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';
const req = { user: { sub: 7 }, headers: {}, ip: '127.0.0.1' } as unknown as Request;
const BODY = { version: 2, para: ['a@cliente.co'], cc: ['b@cliente.co'], asunto: 'Asunto {cliente} literal', cuerpo: 'Cuerpo {periodo}' };
const filaInf = (c: Partial<import('../../src/modules/flito-informes/flito-informes.envio.service.js').FilaParaEnviar> = {}) => ({
  id: ID, estado: 'generado' as const, version: 2, pdfStorageKey: 'informes/x.pdf', actualizadoPorId: 9, actualizadoPorNombre: 'Beto',
  actualizadoEn: new Date('2026-12-10T10:00:00Z'), ...c,
});
const filaOutbox = (c: Record<string, unknown> = {}) => ({
  id: 'o1', informeId: ID, informeVersion: 2, para: ['a@cliente.co'], cc: ['b@cliente.co'], asunto: 'A', cuerpo: 'C',
  estado: 'pendiente', intentos: 0, proximoIntentoEn: new Date('2026-12-11T15:00:00Z'), errorCodigo: null, creadoPorId: 7,
  creadoEn: new Date('2026-12-11T15:00:00Z'), enviadoEn: null, ...c,
}) as never;

/** `encolar` falso: llama a `decidir` con la fila dada (como la transacción real) y devuelve la fila del outbox. */
const encolarCon = (f: ReturnType<typeof filaInf>, pendiente = false) => vi.spyOn(svc.repoEnvio, 'encolar')
  .mockImplementation(async (_id, decidir, v) => {
    decidir(f, pendiente);
    return filaOutbox({ para: v.para, cc: v.cc, asunto: v.asunto, cuerpo: v.cuerpo });
  });

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  m.from.mockResolvedValue({ codigo: null, from: 'informes@flit.test' });
  m.drenar.mockResolvedValue({});
});

describe('enviarInforme (RN-INF-E1)', () => {
  it.each(['generado', 'enviado', 'error_envio'] as const)('desde `%s` encola, audita sin direcciones y drena', async (estado) => {
    const enc = encolarCon(filaInf({ estado }));
    const r = await svc.enviarInforme(ID, BODY, req);
    expect(r).toMatchObject({ estado: 'pendiente', destinatarios: 2, version: 2, intentos: 0, errorCodigo: null });
    expect(r).not.toHaveProperty('para');
    // Decisión (b) del hilo: asunto y cuerpo LITERALES, sin re-aplicar la plantilla.
    expect(enc.mock.calls[0]![2]).toEqual({ ...BODY, usuarioId: 7, version: undefined });
    expect(m.audit).toHaveBeenCalledWith(req, expect.objectContaining({ detail: 'envío encolado: 2 destinatarios, v2' }));
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain('cliente.co');
    expect(m.drenar).toHaveBeenCalledOnce();
  });
  it('M3: `por_revisar` → 409 `ESTADO_INVALIDO` con el estado vigente (N5), sin encolar', async () => {
    encolarCon(filaInf({ estado: 'por_revisar' }));
    const e = await svc.enviarInforme(ID, BODY, req).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(E.ConflictoInformeError);
    expect((e as InstanceType<typeof E.ConflictoInformeError>).cuerpo).toMatchObject({
      error: 'ESTADO_INVALIDO', estado: 'por_revisar', version: 2, actualizadoPor: { id: 9, nombre: 'Beto' },
    });
    expect(m.audit).not.toHaveBeenCalled();
    expect(m.drenar).not.toHaveBeenCalled();
  });
  it('versión vieja → 409 `VERSION_DESACTUALIZADA`', async () => {
    encolarCon(filaInf({ version: 3 }));
    const e = await svc.enviarInforme(ID, BODY, req).catch((x: unknown) => x);
    expect((e as InstanceType<typeof E.ConflictoInformeError>).cuerpo.error).toBe('VERSION_DESACTUALIZADA');
  });
  it('sin PDF → 404 `PDF_NO_DISPONIBLE`', async () => {
    encolarCon(filaInf({ pdfStorageKey: null }));
    await expect(svc.enviarInforme(ID, BODY, req)).rejects.toBeInstanceOf(E.PdfNoDisponibleError);
  });
  it('envío pendiente → 409 `ENVIO_EN_CURSO`', async () => {
    encolarCon(filaInf(), true);
    await expect(svc.enviarInforme(ID, BODY, req)).rejects.toBeInstanceOf(E.EnvioEnCursoError);
  });
  it('carrera entre pods: 23505 del único parcial → 409 `ENVIO_EN_CURSO`', async () => {
    vi.spyOn(svc.repoEnvio, 'encolar').mockRejectedValue(Object.assign(new Error('dup'), {
      code: '23505', constraint: 'uq_flito_informe_outbox_pendiente',
    }));
    await expect(svc.enviarInforme(ID, BODY, req)).rejects.toBeInstanceOf(E.EnvioEnCursoError);
  });
  it.each([
    ['sin SMTP', 'sin_smtp', 'CORREO_NO_DISPONIBLE'],
    ['con SMTP y sin remitente guardado', 'sin_remitente', 'CORREO_SIN_REMITENTE'],
  ])('%s → 503 y no se encola, audita ni drena nada', async (_t, codigo, esperado) => {
    m.from.mockResolvedValue({ codigo });
    const enc = vi.spyOn(svc.repoEnvio, 'encolar');
    await expect(svc.enviarInforme(ID, BODY, req)).rejects.toMatchObject({ status: 503, codigo: esperado });
    expect(enc).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
    expect(m.drenar).not.toHaveBeenCalled();
  });
});

describe('validarEnvio (pura)', () => {
  it('ESTADOS_ENVIABLES = generado, enviado, error_envio', () => {
    expect(svc.ESTADOS_ENVIABLES).toEqual(['generado', 'enviado', 'error_envio']);
    expect(() => svc.validarEnvio(filaInf({ estado: 'por_revisar' }), { version: 2 }, false)).toThrow(E.ConflictoInformeError);
    expect(() => svc.validarEnvio(filaInf(), { version: 2 }, false)).not.toThrow();
  });
});

describe('leerEnvio (propuesta, D-c1/D-c3)', () => {
  const informe = (programacionId: string | null = null) => vi.spyOn(svc.repoEnvio, 'informe').mockResolvedValue({
    companiaId: 42, cliente: 'Vehículos Demo', periodoDesde: '2026-11-01', periodoHasta: '2026-11-30', programacionId,
  });
  beforeEach(() => {
    vi.spyOn(svc.repoEnvio, 'hayPendiente').mockResolvedValue(false);
    vi.spyOn(svc.repoEnvio, 'ultimaFila').mockResolvedValue(null);
    vi.spyOn(svc.repoEnvio, 'ultimoEnvioCliente').mockResolvedValue(null);
  });

  it('404 si el informe no existe', async () => {
    vi.spyOn(svc.repoEnvio, 'informe').mockResolvedValue(null);
    await expect(svc.leerEnvio(ID)).rejects.toBeInstanceOf(E.InformeNoEncontradoError);
  });
  it('programado: destinatarios y plantillas de la programación, con las variables sustituidas', async () => {
    informe(PROG);
    vi.spyOn(svc.repoEnvio, 'programacion').mockResolvedValue({
      para: ['p@cliente.co'], cc: [], asunto: 'Mensual {cliente} {desde}', cuerpo: 'Periodo: {periodo}',
    });
    const r = await svc.leerEnvio(ID);
    expect(r.companiaId).toBe(42);
    expect(r.detalle.propuesta).toEqual({
      para: ['p@cliente.co'], cc: [], asunto: 'Mensual Vehículos Demo 1 nov 2026', cuerpo: 'Periodo: 1 al 30 de noviembre de 2026',
      fuente: 'programacion',
    });
  });
  it('reintento: el último envío del informe (destinatarios y texto)', async () => {
    informe();
    vi.spyOn(svc.repoEnvio, 'ultimaFila').mockResolvedValue(filaOutbox({
      estado: 'error', errorCodigo: 'ERROR_SMTP', intentos: 5, asunto: 'Asunto previo', cuerpo: 'Cuerpo previo',
    }));
    const r = await svc.leerEnvio(ID);
    expect(r.detalle.propuesta).toMatchObject({ para: ['a@cliente.co'], asunto: 'Asunto previo', fuente: 'ultimo_envio_informe' });
    expect(r.detalle.ultimo).toEqual({
      version: 2, para: ['a@cliente.co'], cc: ['b@cliente.co'], estado: 'error', enviadoEn: null, errorCodigo: 'ERROR_SMTP',
    });
  });
  it('D-c3: manual sin envíos propios → los del último envío a ese cliente, con el texto por defecto', async () => {
    informe();
    vi.spyOn(svc.repoEnvio, 'ultimoEnvioCliente').mockResolvedValue({ para: ['c@cliente.co'], cc: ['d@cliente.co'] });
    const r = await svc.leerEnvio(ID);
    expect(r.detalle.propuesta).toMatchObject({
      para: ['c@cliente.co'], cc: ['d@cliente.co'], fuente: 'ultimo_envio_cliente',
      asunto: 'Informe de operación — Vehículos Demo — 1 al 30 de noviembre de 2026',
    });
    expect(svc.repoEnvio.ultimoEnvioCliente).toHaveBeenCalledWith(42, ID);
  });
  it('primer envío al cliente → plantilla con Para vacío', async () => {
    informe();
    const r = await svc.leerEnvio(ID);
    expect(r.detalle).toMatchObject({ enCurso: false, ultimo: null, propuesta: { para: [], cc: [], fuente: 'plantilla' } });
  });
});

describe('resumenEnvio (sin direcciones)', () => {
  it('última fila → estado, cuántos, versión, intentos, próximo intento y código', async () => {
    vi.spyOn(svc.repoEnvio, 'ultimaFila').mockResolvedValue(filaOutbox({ intentos: 2, errorCodigo: 'ERROR_SMTP' }));
    expect(await svc.resumenEnvio(ID)).toEqual({
      estado: 'pendiente', destinatarios: 2, version: 2, intentos: 2, proximoIntentoEn: '2026-12-11T15:00:00.000Z',
      errorCodigo: 'ERROR_SMTP', actualizadoEn: '2026-12-11T15:00:00.000Z',
    });
  });
  it('enviado: sin próximo intento; actualizado = enviado_en', async () => {
    vi.spyOn(svc.repoEnvio, 'ultimaFila').mockResolvedValue(filaOutbox({ estado: 'enviado', enviadoEn: new Date('2026-12-11T15:01:00Z') }));
    expect(await svc.resumenEnvio(ID)).toMatchObject({ estado: 'enviado', proximoIntentoEn: null, actualizadoEn: '2026-12-11T15:01:00.000Z' });
  });
  it('nunca enviado → null', async () => {
    vi.spyOn(svc.repoEnvio, 'ultimaFila').mockResolvedValue(null);
    expect(await svc.resumenEnvio(ID)).toBeNull();
  });
});
