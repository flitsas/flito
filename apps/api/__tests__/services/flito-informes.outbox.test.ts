// Épica #14911 (ADR-0061, PR c1) — outbox del envío (§4.3, §4.4 fases 2 y 3, D-c5, D-c11, S-c2): desenlace (un fallo
// agotado o terminal NUNCA termina en `enviado`), esperas 1/5/15/60, toma con `intentos < 5` y `SKIP LOCKED`, barrido de
// agotadas, retención de 12 meses, drenaje (sin correo no toma; códigos propios; sin direcciones en el log).
import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const m = vi.hoisted(() => ({
  send: vi.fn(), from: vi.fn(), abrir: vi.fn(), warn: vi.fn(), error: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({ db: { execute: vi.fn(), select: vi.fn(), transaction: vi.fn() }, getPoolStats: vi.fn() }));
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()), sendEmail: m.send,
}));
vi.mock('../../src/modules/flito-informes/flito-informes.correo.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-informes/flito-informes.correo.js')>()),
  correoDisponible: m.from, abrirAdjuntoPdf: m.abrir,
}));
vi.mock('../../src/shared/logger.js', () => ({ loggerFor: () => ({ info: vi.fn(), warn: m.warn, error: m.error, debug: vi.fn() }) }));

const o = await import('../../src/modules/flito-informes/flito-informes.outbox.js');
const { PdfFormatoInvalidoError } = await import('../../src/modules/flito-informes/flito-informes.correo.js');

const dialecto = new PgDialect();
const AHORA = new Date('2026-12-11T15:00:00Z');
const FILA = {
  id: 'o1', informeId: 'i1', informeVersion: 3, para: ['cliente@demo.co'], cc: ['jefe@demo.co'], asunto: 'Informe', cuerpo: 'Hola',
  intentos: 1,
};
const INFORME = { companiaId: 42, version: 3, pdfStorageKey: 'informes/i1/a.pdf', periodoDesde: '2026-11-01', periodoHasta: '2026-11-30' };

beforeEach(() => {
  vi.restoreAllMocks();
  for (const f of Object.values(m)) f.mockReset();
  o.reiniciarEstadoOutboxInformes();
  m.from.mockResolvedValue({ codigo: null, from: 'informes@flit.test' });
  m.abrir.mockResolvedValue(Readable.from([Buffer.from('%PDF-1.7')]));
  m.send.mockResolvedValue({ ok: true, messageId: 'x' });
  vi.spyOn(o.repoOutbox, 'barrerAgotadas').mockResolvedValue(0);
  vi.spyOn(o.repoOutbox, 'informe').mockResolvedValue(INFORME);
  vi.spyOn(o.repoOutbox, 'aplicar').mockResolvedValue(true);
});

describe('esperaReintento (S-c2)', () => {
  it('1, 5, 15 y 60 min tras los intentos 1..4', () => {
    expect([1, 2, 3, 4].map((i) => o.esperaReintento(i) / 60_000)).toEqual([1, 5, 15, 60]);
  });
});

describe('desenlaceEnvioInforme (§4.3, D-c5)', () => {
  it('SMTP ok → outbox `enviado` e informe `enviado`', () => {
    expect(o.desenlaceEnvioInforme({ ok: true }, 1)).toEqual({ outbox: 'enviado', informe: 'enviado', errorCodigo: null, esperaMs: null });
  });
  it.each([1, 2, 3, 4])('transitorio en el intento %i → sigue pendiente, sin tocar el informe', (i) => {
    expect(o.desenlaceEnvioInforme({ ok: false, codigo: 'ERROR_SMTP' }, i))
      .toEqual({ outbox: 'pendiente', informe: null, errorCodigo: 'ERROR_SMTP', esperaMs: o.esperaReintento(i) });
  });
  it('M2: 5.º intento fallido (agotado) → `error_envio`, NUNCA `enviado`', () => {
    for (const codigo of ['ERROR_SMTP', 'ERROR_S3'] as const) {
      const d = o.desenlaceEnvioInforme({ ok: false, codigo }, 5);
      expect(d).toEqual({ outbox: 'error', informe: 'error_envio', errorCodigo: codigo, esperaMs: null });
      expect(d.informe).not.toBe('enviado');
    }
  });
  it.each(['SMTP_RECHAZO_TAMANO', 'PDF_NO_DISPONIBLE', 'PDF_FORMATO_INVALIDO', 'VERSION_CAMBIADA'] as const)(
    'terminal %s en el 1.er intento → `error_envio`', (codigo) => {
      expect(o.desenlaceEnvioInforme({ ok: false, codigo }, 1)).toMatchObject({ outbox: 'error', informe: 'error_envio', errorCodigo: codigo });
    });
});

describe('sentencias', () => {
  it('toma: solo pendientes vencidas con `intentos < 5`, `SKIP LOCKED`, suma el intento y empuja el plazo 10 min', () => {
    const q = dialecto.sqlToQuery(o.sentenciaToma({ limite: 10, ahora: AHORA }));
    expect(q.sql).toMatch(/estado = 'pendiente' AND proximo_intento_en <= \$1::timestamptz AND intentos < \$2/);
    expect(q.sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(q.sql).toContain('SET intentos = o.intentos + 1, proximo_intento_en = $4::timestamptz');
    expect(q.params).toEqual([AHORA.toISOString(), 5, 10, '2026-12-11T15:10:00.000Z']);
  });
  it('barrido: pendiente con 5 intentos y plazo vencido → `error` `INTENTOS_AGOTADOS` e informe `error_envio`', () => {
    const q = dialecto.sqlToQuery(o.sentenciaBarridoAgotadas(AHORA));
    expect(q.sql).toContain("SET estado = 'error', error_codigo = 'INTENTOS_AGOTADOS'");
    expect(q.sql).toMatch(/intentos >= \$1 AND proximo_intento_en <= \$2/);
    expect(q.sql).toContain("SET estado = 'error_envio'");
    expect(q.sql).not.toContain('enviado_en');
  });
  it('retención (D-c11): solo terminales de más de 12 meses; vacía destinatarios, asunto y cuerpo', () => {
    const q = dialecto.sqlToQuery(o.sentenciaRetencion(AHORA));
    expect(q.sql).toContain("SET para = '{}'::text[], cc = '{}'::text[], asunto = '', cuerpo = ''");
    expect(q.sql).toContain("WHERE estado <> 'pendiente'");
    expect(q.sql).toMatch(/creado_en < \(\$1::timestamptz - make_interval\(months => \$2\)\)/);
    expect(q.params).toEqual([AHORA.toISOString(), 12]);
  });
});

describe('drenarColaInformes', () => {
  it.each(['sin_smtp', 'sin_remitente'] as const)('`%s`: no barre ni toma nada (no gasta intentos) y no queda en vuelo', async (codigo) => {
    m.from.mockResolvedValue({ codigo });
    const tomar = vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([]);
    expect(await o.drenarColaInformes()).toMatchObject({ bloqueado: codigo, tomadas: 0 });
    expect(tomar).not.toHaveBeenCalled();
    expect(o.repoOutbox.barrerAgotadas).not.toHaveBeenCalled();
    m.from.mockResolvedValue({ codigo: null, from: 'informes@flit.test' });
    expect((await o.drenarColaInformes()).bloqueado).toBeNull();
  });
  it('dos drenajes a la vez en el proceso: solo uno toma (la guarda va antes de resolver el remitente)', async () => {
    const tomar = vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([]);
    const r = await Promise.all([o.drenarColaInformes(), o.drenarColaInformes()]);
    expect(r.map((x) => x.bloqueado)).toEqual([null, 'en_vuelo']);
    expect(tomar).toHaveBeenCalledOnce();
  });
  it.each(['remitente', 'toma'])('la guarda se libera si falla: %s', async (donde) => {
    const tomar = vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([]);
    if (donde === 'remitente') m.from.mockRejectedValueOnce(new Error('BD caída'));
    else tomar.mockRejectedValueOnce(new Error('BD caída'));
    await expect(o.drenarColaInformes()).rejects.toThrow('BD caída');
    expect((await o.drenarColaInformes()).bloqueado).toBeNull();
  });
  it('ok: manda con From fijo, PDF adjunto con nombre opaco, cuerpo escapado y texto plano; aplica `enviado`', async () => {
    vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([{ ...FILA, cuerpo: 'Hola <b>x</b>' }]);
    const r = await o.drenarColaInformes({ ahora: () => AHORA });
    expect(r).toMatchObject({ bloqueado: null, tomadas: 1, enviadas: 1, errores: 0 });
    const args = m.send.mock.calls[0]![0];
    expect(args).toMatchObject({
      from: 'informes@flit.test', to: ['cliente@demo.co'], cc: ['jefe@demo.co'], subject: 'Informe',
      html: '<p>Hola &lt;b&gt;x&lt;/b&gt;</p>', text: 'Hola <b>x</b>',
    });
    expect(args.attachments[0]).toMatchObject({ filename: 'Informe-2026-11-01_2026-11-30.pdf', contentType: 'application/pdf' });
    expect(args).not.toHaveProperty('replyTo');
    expect(o.repoOutbox.aplicar).toHaveBeenCalledWith(expect.objectContaining({ id: 'o1' }),
      expect.objectContaining({ outbox: 'enviado', informe: 'enviado' }), AHORA);
  });
  it('SMTP falla en el 5.º intento → `error_envio`; el log lleva ids y código, nunca direcciones, asunto ni cuerpo', async () => {
    vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([{ ...FILA, intentos: 5 }]);
    m.send.mockResolvedValue({ ok: false, error: 'rechazado para cliente@demo.co', code: 'error_smtp' });
    const r = await o.drenarColaInformes({ ahora: () => AHORA });
    expect(r).toMatchObject({ errores: 1, enviadas: 0 });
    expect(o.repoOutbox.aplicar).toHaveBeenCalledWith(expect.anything(),
      expect.objectContaining({ outbox: 'error', informe: 'error_envio', errorCodigo: 'ERROR_SMTP' }), AHORA);
    const log = JSON.stringify(m.warn.mock.calls);
    expect(log).toContain('o1');
    expect(log).not.toMatch(/demo\.co|Informe"|Hola/);
  });
  it('rechazo por tamaño → terminal `SMTP_RECHAZO_TAMANO`', async () => {
    vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([FILA]);
    m.send.mockResolvedValue({ ok: false, code: 'smtp_rechazo_tamano' });
    await o.drenarColaInformes({ ahora: () => AHORA });
    expect(o.repoOutbox.aplicar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ outbox: 'error', errorCodigo: 'SMTP_RECHAZO_TAMANO' }), AHORA);
  });
  it('S3 falla → transitorio `ERROR_S3` (reintento); no es PDF → terminal `PDF_FORMATO_INVALIDO`', async () => {
    vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([FILA]);
    m.abrir.mockRejectedValueOnce(new Error('NoSuchKey'));
    await o.drenarColaInformes({ ahora: () => AHORA });
    expect(o.repoOutbox.aplicar).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ outbox: 'pendiente', errorCodigo: 'ERROR_S3' }), AHORA);
    m.abrir.mockRejectedValueOnce(new PdfFormatoInvalidoError());
    await o.drenarColaInformes({ ahora: () => AHORA });
    expect(o.repoOutbox.aplicar).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ outbox: 'error', errorCodigo: 'PDF_FORMATO_INVALIDO' }), AHORA);
    expect(m.send).not.toHaveBeenCalled();
  });
  it('versión cambiada o sin PDF → terminal, sin mandar', async () => {
    vi.spyOn(o.repoOutbox, 'tomar').mockResolvedValue([FILA]);
    vi.spyOn(o.repoOutbox, 'informe').mockResolvedValueOnce({ ...INFORME, version: 4 });
    await o.drenarColaInformes({ ahora: () => AHORA });
    expect(o.repoOutbox.aplicar).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ errorCodigo: 'VERSION_CAMBIADA', informe: 'error_envio' }), AHORA);
    vi.spyOn(o.repoOutbox, 'informe').mockResolvedValueOnce({ ...INFORME, pdfStorageKey: null });
    await o.drenarColaInformes({ ahora: () => AHORA });
    expect(o.repoOutbox.aplicar).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ errorCodigo: 'PDF_NO_DISPONIBLE' }), AHORA);
    expect(m.send).not.toHaveBeenCalled();
  });
  it('primero barre las agotadas, luego toma; un drenaje a la vez por proceso', async () => {
    const orden: string[] = [];
    vi.spyOn(o.repoOutbox, 'barrerAgotadas').mockImplementation(async () => { orden.push('barrer'); return 2; });
    let soltar!: () => void;
    vi.spyOn(o.repoOutbox, 'tomar').mockImplementation(async () => {
      orden.push('tomar');
      await new Promise<void>((r) => { soltar = r; });
      return [];
    });
    const primero = o.drenarColaInformes();
    await vi.waitFor(() => expect(orden).toEqual(['barrer', 'tomar']));
    expect(await o.drenarColaInformes()).toMatchObject({ bloqueado: 'en_vuelo' });
    soltar();
    expect(await primero).toMatchObject({ agotadas: 2, tomadas: 0 });
  });
});
