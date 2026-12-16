// Épica #14712 — ajustes globales del motor: interruptor BD > entorno, remitente SOLO de la BD, caché de ~15 s y upsert.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { filaRef, insertMock, envRef } = vi.hoisted(() => ({
  filaRef: { current: [] as unknown[] },
  insertMock: vi.fn(),
  envRef: { ENVIO_SOPORTES_CRON: false } as { ENVIO_SOPORTES_CRON: boolean; SMTP_FROM?: string; SMTP_USER?: string },
}));
const selectMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => { selectMock(); return Promise.resolve(filaRef.current); } }) }) }),
    insert: () => ({ values: (v: unknown) => ({ onConflictDoUpdate: (o: unknown) => { insertMock(v, o); return Promise.resolve(); } }) }),
  },
}));
vi.mock('../../src/config/env.js', () => ({ env: envRef }));

const m = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js');
const { bodyAjustesMotor } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.esquemas.js');

const FILA = { habilitado: true, remitente: 'envios@flit.co', actualizadoPor: null, actualizadoEn: new Date('2026-12-15T10:00:00Z') };

beforeEach(() => {
  vi.clearAllMocks();
  m.invalidarCacheAjustesMotor();
  filaRef.current = [];
  envRef.ENVIO_SOPORTES_CRON = false;
  delete envRef.SMTP_FROM;
  delete envRef.SMTP_USER;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('interruptor: prioridad BD > entorno', () => {
  it('sin registro ni variables: apagado y sin remitente, origen entorno', async () => {
    expect(await m.motorEnvioHabilitado()).toBe(false);
    expect(await m.remitenteEnvioSoportes()).toBeNull();
    expect(await m.leerAjustesMotor()).toMatchObject({ habilitado: false, remitente: null, origen: 'entorno', actualizadoEn: null });
  });

  it('sin registro vale la variable', async () => {
    envRef.ENVIO_SOPORTES_CRON = true;
    expect(await m.motorEnvioHabilitado()).toBe(true);
  });

  it('con registro manda el registro aunque la variable diga otra cosa', async () => {
    envRef.ENVIO_SOPORTES_CRON = true;
    filaRef.current = [{ ...FILA, habilitado: false }];
    expect(await m.motorEnvioHabilitado()).toBe(false);
    expect((await m.leerAjustesMotor()).origen).toBe('sistema');
  });
});

describe('remitente: solo el guardado', () => {
  /** Un ambiente que aún conserve la variable retirada. */
  const conVariableRetirada = () => {
    vi.stubEnv('SMTP_FROM', 'env@flit.co');
    envRef.SMTP_FROM = 'env@flit.co';
  };

  it('con SMTP_FROM en el entorno y sin fila: null (ya no se lee)', async () => {
    conVariableRetirada();
    expect(await m.remitenteEnvioSoportes()).toBeNull();
    expect((await m.leerAjustesMotor()).remitente).toBeNull();
  });
  it('con fila y remitente null: null aunque exista la variable', async () => {
    conVariableRetirada();
    filaRef.current = [{ ...FILA, remitente: null }];
    expect(await m.remitenteEnvioSoportes()).toBeNull();
    expect((await m.leerAjustesMotor()).remitente).toBeNull();
  });
  it('con fila y remitente: el guardado, y es el único remitente del DTO', async () => {
    conVariableRetirada();
    filaRef.current = [FILA];
    expect(await m.remitenteEnvioSoportes()).toBe('envios@flit.co');
    const ajustes = await m.leerAjustesMotor();
    expect(ajustes.remitente).toBe('envios@flit.co');
    expect(Object.keys(ajustes).sort()).toEqual(['actualizadoEn', 'actualizadoPor', 'habilitado', 'origen', 'remitente']);
  });
  it.each([['sin fila', []], ['con remitente null', [{ ...FILA, remitente: null }]]])('%s: no cae a la cuenta SMTP_USER', async (_t, filas) => {
    vi.stubEnv('SMTP_USER', 'cuenta@flit.co');
    envRef.SMTP_USER = 'cuenta@flit.co';
    filaRef.current = filas;
    expect(await m.remitenteEnvioSoportes()).toBeNull();
    expect((await m.leerAjustesMotor()).remitente).toBeNull();
  });
  it('un valor guardado que no es correo no se usa como From', async () => {
    filaRef.current = [{ ...FILA, remitente: 'roto' }];
    expect(await m.remitenteEnvioSoportes()).toBeNull();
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
