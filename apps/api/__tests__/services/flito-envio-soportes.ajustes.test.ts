// Épica #14712 — ajustes globales del motor: prioridad BD > entorno, caché de ~15 s, remitente efectivo y upsert.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { filaRef, insertMock, envRef, fromRef } = vi.hoisted(() => ({
  filaRef: { current: [] as unknown[] },
  insertMock: vi.fn(),
  envRef: { ENVIO_SOPORTES_CRON: false },
  fromRef: { current: null as string | null },
}));
const selectMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => { selectMock(); return Promise.resolve(filaRef.current); } }) }) }),
    insert: () => ({ values: (v: unknown) => ({ onConflictDoUpdate: (o: unknown) => { insertMock(v, o); return Promise.resolve(); } }) }),
  },
}));
vi.mock('../../src/config/env.js', () => ({ env: envRef }));
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()),
  fromEnvioSoportes: () => fromRef.current,
}));

const m = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js');
const { bodyAjustesMotor } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.esquemas.js');

const FILA = { habilitado: true, remitente: 'envios@flit.co', actualizadoPor: null, actualizadoEn: new Date('2026-12-15T10:00:00Z') };

beforeEach(() => {
  vi.clearAllMocks();
  m.invalidarCacheAjustesMotor();
  filaRef.current = [];
  envRef.ENVIO_SOPORTES_CRON = false;
  fromRef.current = null;
});
afterEach(() => vi.useRealTimers());

describe('prioridad BD > entorno', () => {
  it('sin registro ni variables: apagado y sin remitente, origen entorno', async () => {
    expect(await m.motorEnvioHabilitado()).toBe(false);
    expect(await m.remitenteEnvioSoportes()).toBeNull();
    expect(await m.leerAjustesMotor()).toMatchObject({ habilitado: false, remitente: null, origen: 'entorno', actualizadoEn: null });
  });

  it('sin registro vale la variable', async () => {
    envRef.ENVIO_SOPORTES_CRON = true;
    fromRef.current = 'env@flit.co';
    expect(await m.motorEnvioHabilitado()).toBe(true);
    expect(await m.remitenteEnvioSoportes()).toBe('env@flit.co');
  });

  it('con registro manda el registro aunque la variable diga otra cosa', async () => {
    envRef.ENVIO_SOPORTES_CRON = true;
    fromRef.current = 'env@flit.co';
    filaRef.current = [{ ...FILA, habilitado: false }];
    expect(await m.motorEnvioHabilitado()).toBe(false);
    expect(await m.remitenteEnvioSoportes()).toBe('envios@flit.co');
    expect((await m.leerAjustesMotor()).origen).toBe('sistema');
  });

  it('registro sin remitente cae a SMTP_FROM', async () => {
    fromRef.current = 'env@flit.co';
    filaRef.current = [{ ...FILA, remitente: null }];
    expect(await m.remitenteEnvioSoportes()).toBe('env@flit.co');
  });
});

describe('remitentePropio', () => {
  it('sin fila: null aunque haya SMTP_FROM (el efectivo sí lo trae)', async () => {
    fromRef.current = 'env@flit.co';
    expect(await m.leerAjustesMotor()).toMatchObject({ remitente: 'env@flit.co', remitentePropio: null });
  });
  it('con fila y remitente: el guardado', async () => {
    fromRef.current = 'env@flit.co';
    filaRef.current = [FILA];
    expect(await m.leerAjustesMotor()).toMatchObject({ remitente: 'envios@flit.co', remitentePropio: 'envios@flit.co' });
  });
  it('fila con remitente null: propio null y efectivo SMTP_FROM', async () => {
    fromRef.current = 'env@flit.co';
    filaRef.current = [{ ...FILA, remitente: null }];
    expect(await m.leerAjustesMotor()).toMatchObject({ remitente: 'env@flit.co', remitentePropio: null });
  });
});

describe('caché', () => {
  it('una sola consulta dentro de 15 s y otra pasado el TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T10:00:00Z'));
    await m.motorEnvioHabilitado();
    await m.remitenteEnvioSoportes();
    expect(selectMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-12-15T10:00:16Z'));
    await m.motorEnvioHabilitado();
    expect(selectMock).toHaveBeenCalledTimes(2);
  });

  it('guardar invalida la caché', async () => {
    await m.motorEnvioHabilitado();
    filaRef.current = [FILA];
    await m.guardarAjustesMotor({ habilitado: true, remitente: ' envios@flit.co ' }, 7);
    expect(await m.motorEnvioHabilitado()).toBe(true);
  });
});

describe('guardarAjustesMotor', () => {
  it('upsert del singleton con trim, vacío = null y autor', async () => {
    filaRef.current = [FILA];
    await m.guardarAjustesMotor({ habilitado: true, remitente: '  envios@flit.co ' }, 7);
    expect(insertMock.mock.calls[0][0]).toMatchObject({ id: 1, habilitado: true, remitente: 'envios@flit.co', actualizadoPor: 7 });
    await m.guardarAjustesMotor({ habilitado: false, remitente: '   ' }, 7);
    expect(insertMock.mock.calls[1][0]).toMatchObject({ id: 1, habilitado: false, remitente: null });
  });
});

describe('validación del body', () => {
  it('acepta correo, vacío y null', () => {
    expect(bodyAjustesMotor.parse({ habilitado: true, remitente: ' a@b.co ' }).remitente).toBe('a@b.co');
    expect(bodyAjustesMotor.parse({ habilitado: true, remitente: '' }).remitente).toBeNull();
    expect(bodyAjustesMotor.parse({ habilitado: false, remitente: null }).remitente).toBeNull();
  });
  it('rechaza correo inválido, >254, habilitado ausente y campos extra', () => {
    expect(bodyAjustesMotor.safeParse({ habilitado: true, remitente: 'no-es-correo' }).success).toBe(false);
    expect(bodyAjustesMotor.safeParse({ habilitado: true, remitente: `${'a'.repeat(250)}@b.co` }).success).toBe(false);
    expect(bodyAjustesMotor.safeParse({ remitente: null }).success).toBe(false);
    expect(bodyAjustesMotor.safeParse({ habilitado: true, remitente: null, otro: 1 }).success).toBe(false);
  });
});
