// Bug #15243 — a cada destinatario solo lo suyo: agrupado por destinatario, override de Para/CC que sigue sumando al
// comprador, organismos solo con sus trámites, reintentos sin duplicar. BD doble que responde según tabla y WHERE.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { getTableName, type SQL, type Table } from 'drizzle-orm';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const PLACAS: Record<string, string> = { [T1]: 'AAA111', [T2]: 'BBB222' };

const mundo = {
  compradores: {} as Record<string, string | null>,
  compania: ['ops@cia.co'] as string[],
  organismos: {} as Record<string, string>,
  organismoDe: {} as Record<string, string>,
  actas: [] as Array<Record<string, unknown>>,
};
const sets: Array<Record<string, unknown>> = [];
const executeMock = vi.fn();
const dialecto = new PgDialect();

function filas(tabla: string, cond: SQL): unknown[] {
  const params = dialecto.sqlToQuery(cond).params;
  if (tabla === 'flito_compradores') return [{ correo: mundo.compradores[String(params[0])] ?? null }];
  if (tabla === 'clients') return [{ correos: mundo.compania }];
  if (tabla === 'users') return [{ email: 'prueba@flit.co' }];
  if (tabla === 'flito_tramites') return [{ codigo: mundo.organismoDe[String(params[0])] ?? null }];
  if (tabla === 'organismos_transito_config') {
    return Object.entries(mundo.organismos)
      .filter(([codigo]) => params.length === 0 || params.includes(codigo))
      .map(([codigo, correo]) => ({ codigo, correo }));
  }
  if (tabla === 'flito_envio_soportes_registro') {
    return mundo.actas.filter((a) => params.includes(a.outboxId) && a.resultado === 'enviado' && params.includes(a.modo));
  }
  throw new Error(`tabla no prevista ${tabla}`);
}

function updateChain() {
  return {
    set: (v: Record<string, unknown>) => {
      sets.push(v);
      return {
        where: () => Object.assign(Promise.resolve(undefined), { returning: () => Promise.resolve([{ id: 'o1' }]) }),
      };
    },
  };
}
vi.mock('../../src/db/client.js', () => ({
  db: {
    select: vi.fn(() => ({
      from: (t: Table) => ({
        where: (c: SQL) => {
          const limit = () => Promise.resolve(filas(getTableName(t), c));
          return { limit, orderBy: () => ({ limit }) };
        },
      }),
    })),
    update: vi.fn(() => updateChain()),
    execute: (...a: unknown[]) => executeMock(...a),
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({ update: () => updateChain() })),
  },
  getPoolStats: vi.fn(),
}));
const configAbiertaMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js')>()),
  configAbierta: (...a: unknown[]) => configAbiertaMock(...a),
  configAbiertaPorId: (...a: unknown[]) => configAbiertaMock(...a),
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js')>()),
  soportesDeTramite: async (id: string) => ({
    tramiteId: id, companiaId: 7, placa: PLACAS[id], idFlit: `FL-${PLACAS[id]}`, tipoTramite: 'Traspaso', compania: 'Demo',
    porTipo: new Map([['soat', {
      soporteId: `s-${PLACAS[id]}`, tipo: 'soat', hash: `h-${PLACAS[id]}`, contentType: 'application/pdf',
      tamanoBytes: 10, storageKey: 'k', nombreArchivo: 'soat.pdf',
    }]]),
  }),
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js')>()),
  abrirAdjuntos: vi.fn(async (soportes: Array<{ soporteId: string }>) => ({
    adjuntos: soportes.map((s) => ({ filename: s.soporteId })),
    estado: { excedeTope: false, errorS3: false, formatoInvalido: false }, cerrar: vi.fn(),
  })),
}));
const sendEmailMock = vi.fn();
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()),
  sendEmail: (...a: unknown[]) => sendEmailMock(...a),
  isSmtpConfigured: () => true,
}));
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js', () => ({
  remitenteEnvioSoportes: async () => 'soportes@flit.co',
  motorEnvioHabilitado: async () => true,
}));
const historialMock = vi.fn();
vi.mock('../../src/modules/flito-envio-soportes/flito-envio-soportes.registro.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-envio-soportes/flito-envio-soportes.registro.js')>()),
  escribirRegistro: async (_tx: unknown, e: Record<string, unknown>) => { mundo.actas.push(e); return 'r'; },
  escribirHistorialTramite: (...a: unknown[]) => historialMock(...a),
}));

const motor = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.motor.js');

const config = (over: Record<string, unknown> = {}) => ({
  id: 'cfg-1', lineaId: 'cfg-1', companiaId: 7, estado: 'activa', tiposSoporte: ['soat'], horas: [8],
  paraOrigenes: ['comprador'], ccOrigenes: ['compania'], paraLibres: [], ccLibres: [], organismosCodigos: [],
  usuarioPruebaId: 9, asuntoPlantilla: 'Soportes {placa}', elegibleDesde: new Date('2026-12-01T00:00:00Z'), ...over,
});
const fila = (over: Record<string, unknown> = {}) => ({
  id: 'o1', tramiteId: T1, companiaId: 7, configId: 'cfg-1', origenCola: 'manual' as const, firmaSoportes: 'f',
  intentos: 0, version: 2, solicitadoPorId: 3, tiposSoporte: ['soat'], destinatariosOverride: null,
  tramitesAgrupados: [T1, T2], ...over,
});
const libre = (over: Record<string, unknown> = {}) => fila({ configId: null, ...over });
const AHORA = new Date('2026-12-10T13:30:00Z');
const procesar = (f: ReturnType<typeof fila>) => motor.procesarFilaEnvioSoportes(f, 'soportes@flit.co', AHORA);

interface Correo { to: string[]; cc?: string[]; attachments: Array<{ filename: string }>; html: string }
const correos = (): Correo[] => sendEmailMock.mock.calls.map((c) => c[0] as Correo);
/** Qué trámites (placas) le llegaron a cada dirección, en total. */
function recibido(): Record<string, string[]> {
  const r: Record<string, Set<string>> = {};
  for (const m of correos()) {
    for (const d of [...m.to, ...(m.cc ?? [])]) {
      for (const a of m.attachments) (r[d] ??= new Set()).add(a.filename.replace('s-', ''));
    }
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [...v].sort()]));
}

beforeEach(() => {
  vi.clearAllMocks();
  sets.length = 0;
  mundo.actas.length = 0;
  mundo.compradores = { [T1]: 'ana@x.co', [T2]: 'beto@x.co' };
  mundo.compania = ['ops@cia.co'];
  mundo.organismos = {};
  mundo.organismoDe = {};
  executeMock.mockResolvedValue([]);
  configAbiertaMock.mockResolvedValue(config());
  sendEmailMock.mockResolvedValue({ ok: true, messageId: 'm' });
});

describe('agrupado: por destinatario', () => {
  it('cada comprador recibe solo su trámite y sin ver al otro; la compañía el consolidado', async () => {
    expect((await procesar(fila())).codigo).toBe('enviado');
    expect(recibido()).toEqual({ 'ana@x.co': ['AAA111'], 'beto@x.co': ['BBB222'], 'ops@cia.co': ['AAA111', 'BBB222'] });
    for (const m of correos()) {
      expect(m.to.length).toBeGreaterThan(0);
      const todos = [...m.to, ...(m.cc ?? [])];
      expect(todos.includes('ana@x.co') && todos.includes('beto@x.co')).toBe(false);
      if (todos.includes('ana@x.co')) expect(m.html).not.toContain('BBB222');
    }
    expect(sets.at(-1)).toMatchObject({ estado: 'enviado' });
    // Acta por trámite y correo; el historial, una vez por trámite.
    const porTramite = (t: string) => mundo.actas.filter((a) => a.tramiteId === t)
      .flatMap((a) => (a.destinatarios as Array<{ correo: string }>).map((d) => d.correo)).sort();
    expect(porTramite(T1)).toEqual(['ana@x.co', 'ops@cia.co']);
    expect(porTramite(T2)).toEqual(['beto@x.co', 'ops@cia.co']);
    expect(historialMock).toHaveBeenCalledTimes(2);
  });

  it('mismo comprador en todos los trámites → un solo correo', async () => {
    mundo.compradores = { [T1]: 'ana@x.co', [T2]: 'ana@x.co' };
    await procesar(fila());
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(correos()[0]).toMatchObject({ to: ['ana@x.co'], cc: ['ops@cia.co'] });
  });

  it('trámite sin comprador (única Para) queda omitido sin_destinatarios; los demás salen', async () => {
    mundo.compradores = { [T1]: 'ana@x.co', [T2]: null };
    expect((await procesar(fila())).codigo).toBe('enviado');
    expect(recibido()).toEqual({ 'ana@x.co': ['AAA111'], 'ops@cia.co': ['AAA111'] });
    expect(mundo.actas.filter((a) => a.tramiteId === T2)).toMatchObject([{ resultado: 'omitido', codigo: 'sin_destinatarios' }]);
  });

  it('fallo parcial → el reintento solo manda lo que faltó', async () => {
    sendEmailMock.mockImplementation(async (m: Correo) => (m.to.includes('beto@x.co')
      ? { ok: false, code: 'error_smtp' } : { ok: true, messageId: 'm' }));
    expect((await procesar(fila())).codigo).toBe('smtp_error');
    expect(sets.at(-1)).toMatchObject({ intentos: 1 });
    expect(sets.at(-1)).not.toHaveProperty('estado');
    expect(mundo.actas.filter((a) => a.tramiteId === T2 && a.resultado === 'error')).toHaveLength(1);

    sendEmailMock.mockClear();
    sendEmailMock.mockResolvedValue({ ok: true, messageId: 'm2' });
    expect((await procesar(fila({ intentos: 1 }))).codigo).toBe('enviado');
    expect(correos().map((m) => m.to)).toEqual([['beto@x.co']]);
    expect(historialMock).toHaveBeenCalledTimes(2);
  });

  it('en_prueba: un solo correo al usuario de prueba', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'en_prueba' }));
    await procesar(fila());
    expect(correos().map((m) => m.to)).toEqual([['prueba@flit.co']]);
    expect(correos()[0].cc).toBeUndefined();
  });

  it('cada adjunto se nombra con la placa de su trámite', async () => {
    const correo = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js');
    await procesar(fila());
    const consolidado = vi.mocked(correo.abrirAdjuntos).mock.calls.map((c) => c[0]).find((s) => s.length === 2)!;
    expect(consolidado.map((s) => s.placa)).toEqual(['AAA111', 'BBB222']);
  });
});

describe('override Para/CC: cuándo se suma el comprador', () => {
  it('agrupado: lo escrito a mano recibe todo; cada comprador lo suyo', async () => {
    await procesar(libre({ destinatariosOverride: { para: ['mano@x.co'], cc: [] } }));
    expect(recibido()).toEqual({ 'mano@x.co': ['AAA111', 'BBB222'], 'ana@x.co': ['AAA111'], 'beto@x.co': ['BBB222'] });
  });

  it('un trámite: suma el comprador en su rol (CC) sin duplicar el que ya venía escrito', async () => {
    configAbiertaMock.mockResolvedValue(config({ paraOrigenes: ['compania'], ccOrigenes: ['comprador'] }));
    await procesar(libre({ tramitesAgrupados: null, destinatariosOverride: { para: ['ops@cia.co'], cc: [] } }));
    expect(correos()).toMatchObject([{ to: ['ops@cia.co'], cc: ['ana@x.co'] }]);

    sendEmailMock.mockClear();
    await procesar(libre({ tramitesAgrupados: null, destinatariosOverride: { para: ['ANA@x.co'], cc: [] } }));
    expect(correos()).toMatchObject([{ to: ['ana@x.co'] }]);
    expect(correos()[0].cc).toBeUndefined();
  });

  it('reenvío sin el comprador en Para: no le envía (el operador lo quitó)', async () => {
    await procesar(libre({ origenCola: 'reenvio', tramitesAgrupados: null, destinatariosOverride: { para: ['mano@x.co'], cc: [] } }));
    expect(Object.keys(recibido())).toEqual(['mano@x.co']);
  });

  it('programación pausada: el manual con Para escrito no suma al comprador', async () => {
    configAbiertaMock.mockResolvedValue(config({ estado: 'pausada' }));
    await procesar(libre({ destinatariosOverride: { para: ['mano@x.co'], cc: [] } }));
    expect(Object.keys(recibido())).toEqual(['mano@x.co']);
  });

  it('sin origen comprador no se suma nadie', async () => {
    configAbiertaMock.mockResolvedValue(config({ paraOrigenes: ['compania'], ccOrigenes: [] }));
    await procesar(libre({ destinatariosOverride: { para: ['mano@x.co'], cc: [] } }));
    expect(Object.keys(recibido())).toEqual(['mano@x.co']);
  });
});

describe('organismos: cada uno solo sus trámites', () => {
  beforeEach(() => {
    mundo.organismos = { '05001': 'ot1@transito.co', '11001': 'ot2@transito.co', '76001': 'ot3@transito.co' };
    mundo.organismoDe = { [T1]: '05001', [T2]: '11001' };
  });
  const conOt = (over: Record<string, unknown> = {}) => config({
    paraOrigenes: ['organismo'], ccOrigenes: ['compania'], organismosCodigos: ['05001', '11001', '76001'], ...over,
  });

  it('agrupado desde la config', async () => {
    configAbiertaMock.mockResolvedValue(conOt());
    await procesar(fila());
    expect(recibido()).toEqual({
      'ot1@transito.co': ['AAA111'], 'ot2@transito.co': ['BBB222'], 'ops@cia.co': ['AAA111', 'BBB222'],
    });
  });

  it('manual con los correos OT precargados en Para: ninguno recibe lo ajeno, y el que no tiene trámites nada', async () => {
    configAbiertaMock.mockResolvedValue(conOt());
    await procesar(libre({
      destinatariosOverride: { para: ['OT1@transito.co', 'ot2@transito.co', 'ot3@transito.co'], cc: ['ops@cia.co'] },
    }));
    expect(recibido()).toEqual({
      'ot1@transito.co': ['AAA111'], 'ot2@transito.co': ['BBB222'], 'ops@cia.co': ['AAA111', 'BBB222'],
    });
    expect(mundo.actas.flatMap((a) => a.destinatarios as Array<{ correo: string; origen: string }>)
      .find((d) => d.correo === 'ot1@transito.co')?.origen).toBe('organismo');
  });

  it('reenvío con el correo de otro organismo en Para: no sale a él (la copia pasa a Para)', async () => {
    configAbiertaMock.mockResolvedValue(conOt({ ccOrigenes: [] }));
    await procesar(libre({
      origenCola: 'reenvio', tramitesAgrupados: null,
      destinatariosOverride: { para: ['ot2@transito.co'], cc: ['mano@x.co'] },
    }));
    expect(correos()).toMatchObject([{ to: ['mano@x.co'] }]);
  });

  it('automático de un trámite cuyo organismo no está en la programación: sale a la compañía (CC pasa a Para)', async () => {
    configAbiertaMock.mockResolvedValue(conOt({ organismosCodigos: ['11001'] }));
    await procesar(fila({ origenCola: 'automatico', tramitesAgrupados: null }));
    expect(correos()).toMatchObject([{ to: ['ops@cia.co'] }]);
  });

  it('organismo de la programación sin correo: la compañía en CC sigue recibiendo', async () => {
    delete mundo.organismos['05001'];
    configAbiertaMock.mockResolvedValue(conOt());
    await procesar(fila({ origenCola: 'automatico', tramitesAgrupados: null }));
    expect(correos()).toMatchObject([{ to: ['ops@cia.co'] }]);
  });

  it('solo-organismo: el automático no toma como candidatos trámites de otros organismos', async () => {
    const consulta = async (over: Record<string, unknown>) => {
      executeMock.mockClear();
      await motor.encolarIncremental(config(over) as never, new Date('2026-12-10T13:00:00Z'), AHORA);
      return dialecto.sqlToQuery(executeMock.mock.calls[0][0]);
    };
    const solo = await consulta({ paraOrigenes: ['organismo'], ccOrigenes: [], organismosCodigos: ['05001'] });
    expect(solo.sql).toContain('t.organismo_codigo = ANY(');
    expect(solo.params).toContainEqual(['05001']);
    const mixta = await consulta({ paraOrigenes: ['organismo'], ccOrigenes: ['compania'], organismosCodigos: ['05001'] });
    expect(mixta.sql).not.toContain('t.organismo_codigo = ANY(');
  });
});
