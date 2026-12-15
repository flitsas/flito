// Épica #14911 (ADR-0061, PR c1) — piezas del correo (§4.3, D-c9, N-c5, S-c1): variables en una sola pasada, formato de
// fechas, asunto en una línea y recortado a 200 con «…», cuerpo escapado (`<script>` inerte), From solo del ajuste
// del sistema (resolutor real, BD doble), adjunto con `%PDF-` real (si no, error terminal).
import { Readable } from 'node:stream';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASUNTO_INFORME_MAX, ASUNTO_INFORME_POR_DEFECTO, CUERPO_INFORME_POR_DEFECTO } from '@operaciones/shared-types';

const m = vi.hoisted(() => {
  // Antes de cargar `config/env.ts` (real): un ambiente que aún conserve la variable retirada debe arrancar igual.
  process.env.SMTP_FROM = 'viejo@flit.test';
  return { leer: vi.fn(), smtp: vi.fn(), filas: [] as unknown[], consultas: vi.fn() };
});
vi.mock('../../src/db/client.js', () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => { m.consultas(); return m.filas; } }) }) }) },
}));
vi.mock('../../src/modules/flito-informes/flito-informes.almacenamiento.js', () => ({ leerPdf: m.leer }));
vi.mock('../../src/services/email.js', async (orig) => ({
  ...(await orig<typeof import('../../src/services/email.js')>()), isSmtpConfigured: m.smtp,
}));

const c = await import('../../src/modules/flito-informes/flito-informes.correo.js');
const { invalidarCacheAjustesMotor } = await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.ajustes.js');

const VARS = { cliente: 'Vehículos Demo', desde: '2026-11-01', hasta: '2026-11-30' };

beforeEach(() => {
  m.leer.mockReset();
  m.consultas.mockReset();
  m.smtp.mockReset().mockReturnValue(true);
  m.filas = [{ habilitado: false, remitente: 'informes@flit.test', actualizadoPor: null, actualizadoEn: new Date() }];
  invalidarCacheAjustesMotor();
});
afterEach(() => invalidarCacheAjustesMotor());
afterAll(() => { delete process.env.SMTP_FROM; });

describe('fechas (D-c9, N-c5)', () => {
  it('`{desde}`/`{hasta}` con el formato corto «1 nov 2026»', () => {
    expect(c.fechaCortaInforme('2026-11-01')).toBe('1 nov 2026');
    expect(c.fechaCortaInforme('2027-01-31')).toBe('31 ene 2027');
  });
  it.each([
    ['2026-11-01', '2026-11-30', '1 al 30 de noviembre de 2026'],
    ['2026-10-01', '2026-12-31', '1 de octubre al 31 de diciembre de 2026'],
    ['2026-07-01', '2027-06-30', '1 de julio de 2026 al 30 de junio de 2027'],
    ['2026-12-10', '2026-12-10', '10 de diciembre de 2026'],
  ])('periodo %s…%s → «%s»', (d, h, esperado) => {
    expect(c.periodoLegible(d, h)).toBe(esperado);
  });
});

describe('renderPlantilla', () => {
  it('sustituye las cuatro variables y deja lo desconocido literal', () => {
    expect(c.renderPlantilla('{cliente} · {periodo} · {desde}–{hasta} · {otra}', VARS))
      .toBe('Vehículos Demo · 1 al 30 de noviembre de 2026 · 1 nov 2026–30 nov 2026 · {otra}');
  });
  it('una sola pasada: un valor con llaves no se vuelve a interpretar', () => {
    expect(c.renderPlantilla('Hola {cliente}', { ...VARS, cliente: 'ACME {periodo}' })).toBe('Hola ACME {periodo}');
  });
  it('plantillas por defecto si la programación no trae', () => {
    const t = c.textosDePlantilla({ asunto: null, cuerpo: null }, VARS);
    expect(t.asunto).toBe(c.renderPlantilla(ASUNTO_INFORME_POR_DEFECTO, VARS));
    expect(t.cuerpo).toBe(c.renderPlantilla(CUERPO_INFORME_POR_DEFECTO, VARS));
    expect(t.asunto).toBe('Informe de operación — Vehículos Demo — 1 al 30 de noviembre de 2026');
  });
});

describe('asunto (una línea, ≤ 200)', () => {
  it('CR/LF → espacio', () => {
    expect(c.asuntoEnUnaLinea('Informe\r\nBcc: x@y.z\nfin')).toBe('Informe Bcc: x@y.z fin');
  });
  it('plantilla sustituida que se pasa de 200 → recortada a 200 y termina en «…»', () => {
    const t = c.textosDePlantilla({ asunto: 'Informe de {cliente} — {periodo}', cuerpo: 'x' }, { ...VARS, cliente: 'A'.repeat(250) });
    expect(t.asunto).toHaveLength(ASUNTO_INFORME_MAX);
    expect(t.asunto.endsWith('…')).toBe(true);
    expect(t.asunto.startsWith('Informe de AAAA')).toBe(true);
  });
  it('justo en 200 no se recorta', () => {
    expect(c.asuntoEnUnaLinea('b'.repeat(200))).toBe('b'.repeat(200));
  });
});

describe('cuerpoHtml', () => {
  it('escapa todo: `<script>` queda inerte; párrafos por línea en blanco y `<br>` por salto simple', () => {
    const html = c.cuerpoHtml('Hola <script>alert(1)</script>\nlínea dos\n\nOtro "párrafo" & más');
    expect(html).toBe('<p>Hola &lt;script&gt;alert(1)&lt;/script&gt;<br>línea dos</p>\n<p>Otro &quot;párrafo&quot; &amp; más</p>');
    expect(html).not.toContain('<script>');
  });
});

describe('From y adjunto', () => {
  it('con remitente guardado sale con ese From (aunque el interruptor de soportes esté apagado)', async () => {
    expect(await c.correoDisponible()).toEqual({ codigo: null, from: 'informes@flit.test' });
  });
  it('con SMTP_FROM en el entorno y sin fila → `sin_remitente` (la variable ya no se lee)', async () => {
    m.filas = [];
    expect(process.env.SMTP_FROM).toBe('viejo@flit.test');
    expect(await c.fromInformes()).toBeNull();
    expect(await c.correoDisponible()).toEqual({ codigo: 'sin_remitente' });
  });
  it('sin SMTP → `sin_smtp`, sin consultar el remitente', async () => {
    m.smtp.mockReturnValue(false);
    expect(await c.correoDisponible()).toEqual({ codigo: 'sin_smtp' });
    expect(m.consultas).not.toHaveBeenCalled();
  });
  it('S-c1: nombre opaco sin el cliente', () => {
    expect(c.nombreAdjunto('2026-11-01', '2026-11-30')).toBe('Informe-2026-11-01_2026-11-30.pdf');
  });
  it('PDF real: devuelve el stream sin perder la cabecera', async () => {
    m.leer.mockResolvedValue(Readable.from([Buffer.from('%PDF-1.7\n'), Buffer.from('resto')]));
    const s = await c.abrirAdjuntoPdf('k');
    const partes: Buffer[] = [];
    for await (const ch of s) partes.push(Buffer.from(ch));
    expect(Buffer.concat(partes).toString()).toBe('%PDF-1.7\nresto');
  });
  it('objeto que no es PDF → `PdfFormatoInvalidoError` (terminal) y el stream se cierra', async () => {
    const s = Readable.from([Buffer.from('<html>no</html>')]);
    m.leer.mockResolvedValue(s);
    await expect(c.abrirAdjuntoPdf('k')).rejects.toBeInstanceOf(c.PdfFormatoInvalidoError);
    expect(s.destroyed).toBe(true);
  });
  it('objeto vacío → formato inválido', async () => {
    m.leer.mockResolvedValue(Readable.from([]));
    await expect(c.abrirAdjuntoPdf('k')).rejects.toBeInstanceOf(c.PdfFormatoInvalidoError);
  });
});
