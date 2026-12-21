// Épica #14712 (delta D1/D2/D5/D7) — motor con BD y SMTP dobles: sin From no toma nada; en_prueba solo al usuario
// de prueba con «[PRUEBA]»; 5.º fallo ⇒ error; transitorio ⇒ próximo slot; tope ⇒ omitido sin enviar; idempotencia
// al enviar; «Probar envío» va al usuario de prueba de la config (anti-relé).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const selectQueue: unknown[][] = [];
const sets: Array<Record<string, unknown>> = [];
const executeMock = vi.fn();
function updateChain() {
  return {
    set: (v: Record<string, unknown>) => {
      sets.push(v);
      return {
        where: () => {
          const p = Promise.resolve(undefined) as Promise<undefined> & { returning: () => Promise<Array<{ id: string }>> };
          p.returning = () => Promise.resolve([{ id: 'o1' }]);
          return p;
        },
      };
    },
  };
}
function selectChain() {
  const limit = () => Promise.resolve(selectQueue.shift() ?? []);
  const where = () => ({ limit, orderBy: () => ({ limit }) });
  return { from: () => ({ where }) };
}
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: vi.fn(() => selectChain()),
    update: vi.fn(() => updateChain()),
    execute: (...a: unknown[]) => executeMock(...a),
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({ update: () => updateChain() })),
  },
  getPoolStats: vi.fn(),
}));
const configAbiertaMock = vi.fn();
const configAbiertaPorIdMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js')>()),
  configAbierta: (...a: unknown[]) => configAbiertaMock(...a),
  configAbiertaPorId: (...a: unknown[]) => configAbiertaPorIdMock(...a),
}));
const soportesDeTramiteMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js')>()),
  soportesDeTramite: (...a: unknown[]) => soportesDeTramiteMock(...a),
}));
const tomarMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js')>()),
  tomarLoteEnvioSoportes: (...a: unknown[]) => tomarMock(...a),
  liberarEnvioSoportes: vi.fn().mockResolvedValue(undefined),
}));
const cerrarMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js')>()),
  abrirAdjuntos: vi.fn(async () => ({ adjuntos: [], estado: { excedeTope: false, errorS3: false }, cerrar: cerrarMock })),
}));
const sendEmailMock = vi.fn();
const fromMock = vi.fn();
const habilitadoMock = vi.fn().mockResolvedValue(true);
const smtpMock = vi.fn();
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()),
  sendEmail: (...a: unknown[]) => sendEmailMock(...a),
  isSmtpConfigured: () => smtpMock(),
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  remitenteEnvioSoportes: async () => fromMock(),
  motorEnvioHabilitado: async () => habilitadoMock(),
}));
const registroMock = vi.fn();
const historialMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.registro.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.registro.js')>()),
  escribirRegistro: (...a: unknown[]) => registroMock(...a),
  escribirHistorialTramite: (...a: unknown[]) => historialMock(...a),
}));

const motor = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.motor.js');

const TRAMITE = '11111111-1111-4111-8111-111111111111';
const config = (over: Record<string, unknown> = {}) => ({
  id: 'cfg-1', lineaId: 'cfg-1', companiaId: 7, estado: 'activa', tiposSoporte: ['soat'], horas: [8, 14],
  paraOrigenes: ['comprador'], ccOrigenes: [], paraLibres: [], ccLibres: [], organismosCodigos: [],
  usuarioPruebaId: 9, asuntoPlantilla: 'Soportes {placa}',
  elegibleDesde: new Date('2026-12-01T00:00:00Z'), ...over,
});
const tramite = (tamanoBytes = 1000) => ({
  tramiteId: TRAMITE, companiaId: 7, placa: 'ABC123', idFlit: 'FL2-0042', tipoTramite: 'Traspaso', compania: 'Demo S.A.S.',
  porTipo: new Map([['soat', {
    soporteId: 's1', tipo: 'soat', hash: 'h1', contentType: 'application/pdf', tamanoBytes, storageKey: 'k', nombreArchivo: 'soat.pdf',
  }]]),
});
const fila = (over: Record<string, unknown> = {}) => ({
  id: 'o1', tramiteId: TRAMITE, companiaId: 7, configId: 'cfg-1', origenCola: 'automatico' as const,
  firmaSoportes: 'f', intentos: 0, version: 2,
  solicitadoPorId: null, tiposSoporte: null, destinatariosOverride: null, tramitesAgrupados: null, ...over,
});
const AHORA = new Date('2026-12-10T13:30:00Z'); // 08:30 Bogotá

beforeEach(() => {
  vi.clearAllMocks();
  selectQueue.length = 0;
  sets.length = 0;
  motor.reiniciarEstadoMotorEnvioSoportes();
  executeMock.mockResolvedValue([]);
  fromMock.mockReturnValue('soportes@flit.co');
  habilitadoMock.mockResolvedValue(true);
  smtpMock.mockReturnValue(true);
  const cfg = config();
  configAbiertaMock.mockResolvedValue(cfg);
  configAbiertaPorIdMock.mockResolvedValue(cfg);
  soportesDeTramiteMock.mockResolvedValue(tramite());
  sendEmailMock.mockResolvedValue({ ok: true, messageId: 'm-1' });
});

describe('interruptor apagado — la toma excluye los automáticos', () => {
  it('apagado: pide la toma SIN automáticos (manual y reenvío sí salen)', async () => {
    habilitadoMock.mockResolvedValue(false);
    tomarMock.mockResolvedValue([]);
    await motor.drenarColaEnvioSoportes({ tomadoPor: 'h', ahora: AHORA });
    expect(tomarMock.mock.calls[0][0]).toMatchObject({ incluirAutomaticos: false });
  });
  it('encendido: la toma incluye todo', async () => {
    tomarMock.mockResolvedValue([]);
    await motor.drenarColaEnvioSoportes({ tomadoPor: 'h', ahora: AHORA });
    expect(tomarMock.mock.calls[0][0]).toMatchObject({ incluirAutomaticos: true });
  });
});

describe('D5 — sin remitente guardado el motor falla cerrado', () => {
  it('sin remitente guardado no toma filas (no gasta intentos)', async () => {
    fromMock.mockReturnValue(null);
    const r = await motor.drenarColaEnvioSoportes({ tomadoPor: 'h', ahora: AHORA });
    expect(r.bloqueado).toBe('sin_from');
    expect(tomarMock).not.toHaveBeenCalled();
  });
  it('sin SMTP configurado tampoco', async () => {
    smtpMock.mockReturnValue(false);
    expect((await motor.drenarColaEnvioSoportes({ tomadoPor: 'h', ahora: AHORA })).bloqueado).toBe('smtp_off');
    expect(tomarMock).not.toHaveBeenCalled();
  });
  it('el envío usa el From del módulo, no SMTP_USER', async () => {
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(sendEmailMock.mock.calls[0][0].from).toBe('soportes@flit.co');
  });
});

describe('envío real', () => {
  it('camino feliz: comprador principal en Para; outbox enviado + registro real + historial en una transacción', async () => {
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    const r = await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('enviado');
    const envio = sendEmailMock.mock.calls[0][0];
    expect(envio.to).toEqual(['comprador@x.co']);
    expect(envio.subject).toMatch(/^Soportes ABC123 - \d{2}\/\d{2}\/\d{4}$/);
    // D3: cuerpo fijo de FLITO, con la placa y la lista de adjuntos; sin plantilla de la compañía.
    expect(envio.html).toContain('Adjuntamos los soportes del trámite del vehículo de placa <strong>ABC123</strong>');
    expect(envio.html).toContain('<li>SOAT: ABC123-soat.pdf</li>');
    expect(envio.html).not.toContain('Envío de prueba');
    expect(sets.at(-1)).toMatchObject({ estado: 'enviado', intentos: 1, tomadoPor: null });
    const reg = registroMock.mock.calls[0][1];
    expect(reg).toMatchObject({ resultado: 'enviado', modo: 'real', origen: 'automatico', messageId: 'm-1', configId: 'cfg-1' });
    expect(reg.firmaSoportes).toMatch(/^[0-9a-f]{64}$/);
    expect(reg.soportes).toEqual([{ soporteId: 's1', tipo: 'soat', hash: 'h1', tamanoBytes: 1000 }]);
    expect(historialMock).toHaveBeenCalledTimes(1);
    expect(cerrarMock).toHaveBeenCalled();
  });
  it('asunto: el motor pasa placa, ID FLIT, compañía y tipo de trámite del trámite que envía (misma lectura, sin N+1)', async () => {
    configAbiertaMock.mockResolvedValue(config({ asuntoPlantilla: '{compania} | {tipoTramite} {tramite} | {placa}' }));
    configAbiertaPorIdMock.mockResolvedValue(config({ asuntoPlantilla: '{compania} | {tipoTramite} {tramite} | {placa}' }));
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(sendEmailMock.mock.calls[0][0].subject).toBe('Demo S.A.S. | Traspaso FL2-0042 | ABC123 - 10/12/2026');
    expect(soportesDeTramiteMock).toHaveBeenCalledTimes(1);
  });
  it('D1: ya hay un envío real con la misma firma → omitido reconocido, sin correo ni acta', async () => {
    executeMock.mockResolvedValue([{ si: 1 }]);
    const r = await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('ya_enviado');
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(registroMock).not.toHaveBeenCalled();
    expect(sets.at(-1)).toMatchObject({ estado: 'omitido', reconocidoEn: AHORA });
  });
  it('sin destinatarios Para → omitido con acta, sin enviar', async () => {
    selectQueue.push([]); // sin comprador
    const r = await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('sin_destinatarios');
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(registroMock.mock.calls[0][1]).toMatchObject({ resultado: 'omitido', codigo: 'sin_destinatarios' });
  });
  it('Q4: más de 25 MB → omitido excede_tope, sin abrir S3 ni enviar', async () => {
    soportesDeTramiteMock.mockResolvedValue(tramite(25 * 1024 * 1024 + 1));
    const r = await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('excede_tope');
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(sets.at(-1)).toMatchObject({ estado: 'omitido', intentos: 0 });
  });
  it('soporte retirado entre el encolado y el envío → omitido soportes_incompletos', async () => {
    soportesDeTramiteMock.mockResolvedValue({ ...tramite(), porTipo: new Map() });
    expect((await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA)).codigo).toBe('soportes_incompletos');
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
  it('config pausada entre la toma y el envío → la fila queda pendiente sin gastar intento', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'pausada' }));
    configAbiertaPorIdMock.mockResolvedValue(config({ estado: 'pausada' }));
    expect((await motor.procesarFilaEnvioSoportes(fila({ intentos: 2 }), 'soportes@flit.co', AHORA)).codigo).toBe('config_pausada');
    expect(sets.at(-1)).not.toHaveProperty('estado');
    expect(sets.at(-1)).not.toHaveProperty('intentos');
  });
});

describe('bloque 5 — reenvío manual: Para/CC ACTUALES y mismo camino de registro', () => {
  it('fila de reenvío: no la frena la idempotencia por firma y sale a los destinatarios de la config abierta AL ENVIAR', async () => {
    executeMock.mockResolvedValue([{ si: 1 }]); // ya hubo un envío real con esta misma firma
    // La config cambió después del primer envío: ahora Para = otro correo libre y CC = correos de la compañía.
    const cfgReenvio = config({
      paraOrigenes: ['libre'], paraLibres: ['nuevo@x.co'], ccOrigenes: ['compania'],
    });
    configAbiertaMock.mockResolvedValue(cfgReenvio);
    configAbiertaPorIdMock.mockResolvedValue(cfgReenvio);
    selectQueue.push([{ correos: ['ops@x.co'] }]);
    const r = await motor.procesarFilaEnvioSoportes(fila({ origenCola: 'reenvio', solicitadoPorId: 9 }), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('enviado');
    const envio = sendEmailMock.mock.calls[0][0];
    expect(envio.to).toEqual(['nuevo@x.co']);
    expect(envio.cc).toEqual(['ops@x.co']);
    expect(registroMock.mock.calls[0][1]).toMatchObject({
      origen: 'reenvio', modo: 'real', resultado: 'enviado', solicitadoPor: 9,
      destinatarios: [
        { correo: 'nuevo@x.co', origen: 'libre', rol: 'para' }, { correo: 'ops@x.co', origen: 'compania', rol: 'cc' },
      ],
    });
    expect(historialMock).toHaveBeenCalledTimes(1);
  });
});

describe('reintentos (D7)', () => {
  it('fallo SMTP transitorio → +1 intento y próximo slot de la config (14:00 Bogotá), sin acta', async () => {
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    sendEmailMock.mockResolvedValue({ ok: false, error: 'timeout', code: 'error_smtp' });
    expect((await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA)).codigo).toBe('smtp_error');
    expect(sets.at(-1)).toMatchObject({ intentos: 1, proximoIntentoEn: new Date('2026-12-10T19:00:00Z') });
    expect(sets.at(-1)).not.toHaveProperty('estado');
    expect(registroMock).not.toHaveBeenCalled();
  });
  it('el 5.º fallo pasa a error con acta (aviso derivado)', async () => {
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    sendEmailMock.mockResolvedValue({ ok: false, error: 'x', code: 'error_smtp' });
    await motor.procesarFilaEnvioSoportes(fila({ intentos: 4 }), 'soportes@flit.co', AHORA);
    expect(sets.at(-1)).toMatchObject({ estado: 'error', intentos: 5 });
    expect(registroMock.mock.calls[0][1]).toMatchObject({ resultado: 'error', codigo: 'smtp_error', motivo: 'error_smtp' });
  });
  it('rechazo de tamaño del servidor es terminal sin gastar intento', async () => {
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    sendEmailMock.mockResolvedValue({ ok: false, error: '552', code: 'smtp_rechazo_tamano' });
    await motor.procesarFilaEnvioSoportes(fila({ intentos: 1 }), 'soportes@flit.co', AHORA);
    expect(sets.at(-1)).toMatchObject({ estado: 'error', intentos: 1 });
  });
});

describe('D2 — en_prueba', () => {
  it('solo al usuario de prueba, asunto «[PRUEBA]», acta modo prueba; no consulta comprador ni compañía', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'en_prueba', paraOrigenes: ['comprador'], ccOrigenes: ['compania'] }));
    configAbiertaPorIdMock.mockResolvedValue(config({ estado: 'en_prueba', paraOrigenes: ['comprador'], ccOrigenes: ['compania'] }));
    selectQueue.push([{ email: 'prueba@flit.co' }]);
    expect((await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA)).codigo).toBe('enviado');
    const envio = sendEmailMock.mock.calls[0][0];
    expect(envio.to).toEqual(['prueba@flit.co']);
    expect(envio.cc).toBeUndefined();
    expect(envio.subject).toMatch(/^\[PRUEBA\] Soportes ABC123 - \d{2}\/\d{2}\/\d{4}$/);
    expect(envio.html).toContain('Envío de prueba');
    expect(registroMock.mock.calls[0][1]).toMatchObject({ modo: 'prueba', resultado: 'enviado' });
    expect(selectQueue).toHaveLength(0); // una sola lectura (el usuario de prueba)
  });
});

describe('D2 — «Probar envío» (anti-relé)', () => {
  it('va al usuario de prueba guardado en la config, no al de la sesión', async () => {
    selectQueue.push([{ email: 'prueba@flit.co' }]);
    const r = await motor.probarEnvioSoportes({ companiaId: 7, tramiteId: TRAMITE, userId: 77 });
    expect(r).toMatchObject({ ok: true, codigo: 'enviado' });
    expect(sendEmailMock.mock.calls[0][0].to).toEqual(['prueba@flit.co']);
    expect(sendEmailMock.mock.calls[0][0].subject.startsWith('[PRUEBA] ')).toBe(true);
    expect(registroMock.mock.calls[0][1]).toMatchObject({ origen: 'probar', modo: 'prueba', solicitadoPor: 77, outboxId: null });
  });
  it('B2-6: con la config PAUSADA también se puede probar (decisión de David) → envío al usuario de prueba guardado', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'pausada' }));
    configAbiertaPorIdMock.mockResolvedValue(config({ estado: 'pausada' }));
    selectQueue.push([{ email: 'prueba@flit.co' }]);
    const r = await motor.probarEnvioSoportes({ companiaId: 7, tramiteId: TRAMITE, userId: 77 });
    expect(r).toMatchObject({ ok: true, codigo: 'enviado' });
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][0].to).toEqual(['prueba@flit.co']);
    expect(sendEmailMock.mock.calls[0][0].subject.startsWith('[PRUEBA] ')).toBe(true);
    expect(registroMock.mock.calls[0][1]).toMatchObject({ origen: 'probar', modo: 'prueba', solicitadoPor: 77, outboxId: null });
  });
  it('sin usuario de prueba en la config → 422 sin enviar', async () => {
    configAbiertaMock.mockResolvedValue(config({ usuarioPruebaId: null }));
    configAbiertaPorIdMock.mockResolvedValue(config({ usuarioPruebaId: null }));
    await expect(motor.probarEnvioSoportes({ companiaId: 7, tramiteId: TRAMITE, userId: 77 }))
      .rejects.toMatchObject({ status: 422, code: 'sin_usuario_prueba' });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });
  it('trámite de otra compañía → 404', async () => {
    selectQueue.push([{ email: 'prueba@flit.co' }]);
    soportesDeTramiteMock.mockResolvedValue({ ...tramite(), companiaId: 99 });
    await expect(motor.probarEnvioSoportes({ companiaId: 7, tramiteId: TRAMITE, userId: 77 }))
      .rejects.toMatchObject({ status: 404 });
  });
  it('sin remitente guardado → 503', async () => {
    fromMock.mockReturnValue(null);
    await expect(motor.probarEnvioSoportes({ companiaId: 7, tramiteId: TRAMITE, userId: 77 }))
      .rejects.toMatchObject({ status: 503, code: 'sin_from' });
  });
});

describe('encolado manual', () => {
  it('config pausada → 422', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'pausada' }));
    configAbiertaPorIdMock.mockResolvedValue(config({ estado: 'pausada' }));
    await expect(motor.encolarManual({
      companiaId: 7, tramiteIds: [TRAMITE], tiposSoporte: ['soat'], userId: 1,
    })).rejects.toMatchObject({ status: 422, code: 'config_pausada' });
  });
  it('sin config pero con Para en el body → evalúa solo los tipos pedidos', async () => {
    configAbiertaMock.mockResolvedValue(null);
    configAbiertaPorIdMock.mockResolvedValue(null);
    const cola = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js');
    const encolarMock = vi.spyOn(cola, 'encolarEnvioSoportes').mockResolvedValue({ insertado: true, id: 'o-new' });
    vi.spyOn(cola, 'hayPendienteEnvioSoportes').mockResolvedValue(false);
    const r = await motor.encolarManual({
      companiaId: 7, tramiteIds: [TRAMITE], tiposSoporte: ['soat'], para: ['cli@x.co'], userId: 1,
    });
    expect(r.encolados).toBe(1);
    expect(encolarMock).toHaveBeenCalledWith(expect.objectContaining({
      tiposSoporte: ['soat'], destinatariosOverride: { para: ['cli@x.co'], cc: [] },
    }));
    encolarMock.mockRestore();
  });

  it('empaquetado un_correo_varios_tramites → una fila outbox con tramitesAgrupados', async () => {
    const t2 = '22222222-2222-4222-8222-222222222222';
    configAbiertaMock.mockResolvedValue(null);
    configAbiertaPorIdMock.mockResolvedValue(null);
    const cola = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js');
    const encolarMock = vi.spyOn(cola, 'encolarEnvioSoportes').mockResolvedValue({ insertado: true, id: 'o-agr' });
    vi.spyOn(cola, 'hayPendienteEnvioSoportes').mockResolvedValue(false);
    soportesDeTramiteMock.mockImplementation(async (id: string) => ({
      ...tramite(),
      tramiteId: id,
    }));
    const r = await motor.encolarManual({
      companiaId: 7,
      tramiteIds: [TRAMITE, t2],
      tiposSoporte: ['soat'],
      para: ['cli@x.co'],
      empaquetado: 'un_correo_varios_tramites',
      userId: 1,
    });
    expect(r.encolados).toBe(2);
    expect(encolarMock).toHaveBeenCalledTimes(1);
    expect(encolarMock).toHaveBeenCalledWith(expect.objectContaining({
      tramiteId: TRAMITE,
      tramitesAgrupados: [TRAMITE, t2],
      tiposSoporte: ['soat'],
      destinatariosOverride: { para: ['cli@x.co'], cc: [] },
    }));
    encolarMock.mockRestore();
  });

  it('empaquetado un_correo_por_tramite (default) → una fila outbox por trámite', async () => {
    const t2 = '22222222-2222-4222-8222-222222222222';
    configAbiertaMock.mockResolvedValue(null);
    configAbiertaPorIdMock.mockResolvedValue(null);
    const cola = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js');
    const encolarMock = vi.spyOn(cola, 'encolarEnvioSoportes').mockResolvedValue({ insertado: true, id: 'o-n' });
    vi.spyOn(cola, 'hayPendienteEnvioSoportes').mockResolvedValue(false);
    soportesDeTramiteMock.mockImplementation(async (id: string) => ({
      ...tramite(),
      tramiteId: id,
    }));
    const r = await motor.encolarManual({
      companiaId: 7,
      tramiteIds: [TRAMITE, t2],
      tiposSoporte: ['soat'],
      para: ['cli@x.co'],
      empaquetado: 'un_correo_por_tramite',
      userId: 1,
    });
    expect(r.encolados).toBe(2);
    expect(encolarMock).toHaveBeenCalledTimes(2);
    expect(encolarMock.mock.calls.every((c) => c[0].tramitesAgrupados == null)).toBe(true);
    encolarMock.mockRestore();
  });
});

describe('Q6 — en_prueba también gobierna el envío MANUAL', () => {
  it('fila manual con la config en_prueba → solo al usuario de prueba, «[PRUEBA]», acta modo prueba (no cuenta como enviado al cliente)', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'en_prueba', paraOrigenes: ['comprador'], ccOrigenes: ['compania'] }));
    configAbiertaPorIdMock.mockResolvedValue(config({ estado: 'en_prueba', paraOrigenes: ['comprador'], ccOrigenes: ['compania'] }));
    selectQueue.push([{ email: 'prueba@flit.co' }]);
    const r = await motor.procesarFilaEnvioSoportes(fila({ origenCola: 'manual', solicitadoPorId: 77 }), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('enviado');
    const envio = sendEmailMock.mock.calls[0][0];
    expect(envio.to).toEqual(['prueba@flit.co']);
    expect(envio.cc).toBeUndefined();
    expect(envio.subject).toMatch(/^\[PRUEBA\] Soportes ABC123 - \d{2}\/\d{2}\/\d{4}$/);
    expect(envio.html).toContain('Envío de prueba');
    expect(registroMock.mock.calls[0][1]).toMatchObject({ origen: 'manual', modo: 'prueba', resultado: 'enviado' });
    expect(executeMock).not.toHaveBeenCalled(); // ni siquiera mira «ya enviado real»
  });
});

describe('Q3 — adjuntos', () => {
  it('abre los adjuntos con la placa del trámite (nombre `<placa>-<tipo>.<ext>`)', async () => {
    const correo = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js');
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA);
    expect(vi.mocked(correo.abrirAdjuntos)).toHaveBeenCalledWith(expect.any(Array), 'ABC123');
  });
  it('objeto cuyo formato real no coincide → error terminal formato_invalido, sin gastar intento ni enviar', async () => {
    const correo = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js');
    vi.mocked(correo.abrirAdjuntos).mockRejectedValueOnce(new correo.FormatoAdjuntoInvalidoError());
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    const r = await motor.procesarFilaEnvioSoportes(fila({ intentos: 1 }), 'soportes@flit.co', AHORA);
    expect(r.codigo).toBe('formato_invalido');
    expect(sendEmailMock).not.toHaveBeenCalled();
    expect(sets.at(-1)).toMatchObject({ estado: 'error', intentos: 1 });
    expect(registroMock.mock.calls[0][1]).toMatchObject({ resultado: 'error', codigo: 'formato_invalido' });
  });
  it('codigoDeFalloEnvio: el formato inválido detectado en el stream manda sobre el código SMTP', () => {
    expect(motor.codigoDeFalloEnvio({ code: 'smtp_error' }, { excedeTope: false, errorS3: true, formatoInvalido: true }))
      .toBe('formato_invalido');
  });
  it('un soporte JPEG cuenta como presente y se envía', async () => {
    const t = tramite();
    t.porTipo.get('soat')!.contentType = 'image/jpeg';
    soportesDeTramiteMock.mockResolvedValue(t);
    selectQueue.push([{ correo: 'comprador@x.co' }]);
    expect((await motor.procesarFilaEnvioSoportes(fila(), 'soportes@flit.co', AHORA)).codigo).toBe('enviado');
  });
});

describe('Q2 — encolado incremental (disparo al asociar)', () => {
  it('encola para ya los candidatos tocados desde `desde`, como automáticos', async () => {
    const desde = new Date('2026-12-10T13:24:00Z');
    executeMock
      .mockResolvedValueOnce([{ tramite_id: TRAMITE, firma: 'f-nueva' }])
      .mockResolvedValueOnce([{ id: 'o9' }]);
    const r = await motor.encolarIncremental(config() as never, desde, AHORA);
    expect(r).toEqual({ encolados: 1, completo: true });
    const { PgDialect } = await import('drizzle-orm/pg-core');
    const d = new PgDialect();
    const consulta = d.sqlToQuery(executeMock.mock.calls[0][0]);
    expect(consulta.sql).toContain('vinculo_cambiado_en');
    expect(consulta.params).toContain(desde.toISOString());
    const insert = d.sqlToQuery(executeMock.mock.calls[1][0]);
    expect(insert.params).toEqual(expect.arrayContaining([TRAMITE, 'automatico', 'f-nueva', AHORA.toISOString()]));
  });
  it('lote lleno → completo=false (el cron no avanza su marca)', async () => {
    const lleno = Array.from({ length: 500 }, (_, i) => ({ tramite_id: `t-${i}`, firma: 'f' }));
    executeMock.mockResolvedValueOnce(lleno);
    const r = await motor.encolarIncremental(config() as never, new Date(AHORA.getTime() - 60_000), AHORA);
    expect(r.completo).toBe(false);
  });
});
