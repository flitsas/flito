// Épica #14712 (Q3/Q4) — adjuntos por stream: PDF/JPEG/PNG con su extensión y contentType; los primeros bytes deben
// ser del formato que dice el registro (MIME real); tope agregado de 25 MB contado sobre el stream.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'node:stream';

const streamMock = vi.fn();
vi.mock('../../src/services/storage.js', () => ({ getEntityDocumentStream: (...a: unknown[]) => streamMock(...a) }));

const { abrirAdjuntos, nombreAdjunto, FormatoAdjuntoInvalidoError, renderAsunto, renderCuerpo } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.correo.js');
const { MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.tipos.js');

const PDF = Buffer.from('%PDF-1.7\n...');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

const sop = (tipo: 'soat' | 'impuesto' | 'derecho_transito', contentType: string, tamanoBytes = 10) => ({
  soporteId: `id-${tipo}`, tipo, hash: 'h', contentType, tamanoBytes, storageKey: `k-${tipo}`, nombreArchivo: 'x',
});

async function leer(s: Readable): Promise<Buffer> {
  const partes: Buffer[] = [];
  for await (const c of s) partes.push(Buffer.from(c as Buffer));
  return Buffer.concat(partes);
}

/** Stream en trozos de 2 bytes: la firma del formato se verifica aunque llegue partida. */
const enTrozos = (b: Buffer) => Readable.from(Array.from({ length: Math.ceil(b.length / 2) }, (_, i) => b.subarray(i * 2, i * 2 + 2)));

beforeEach(() => {
  streamMock.mockReset();
});

describe('nombre del adjunto (Q3)', () => {
  it('`<PLACA>-<tipo>.<ext>` con la extensión del formato real; placa saneada; tipo en kebab-case; sin placa `<tipo>.<ext>`', () => {
    expect(nombreAdjunto('soat', 'application/pdf', 'abc123')).toBe('ABC123-soat.pdf');
    expect(nombreAdjunto('impuesto', 'image/jpeg', 'ABC-123')).toBe('ABC123-impuesto.jpg');
    expect(nombreAdjunto('derecho_transito', 'image/png', '../x/ÑQ1')).toBe('XQ1-derecho-transito.png');
    expect(nombreAdjunto('derecho_transito', 'application/pdf', null)).toBe('derecho-transito.pdf');
    expect(nombreAdjunto('soat', 'image/png', null)).toBe('soat.png');
  });
});

describe('abrirAdjuntos', () => {
  it('PDF, JPEG y PNG pasan íntegros, con contentType canónico y nombre por placa', async () => {
    streamMock.mockImplementation(async (k: string) => enTrozos(
      k === 'k-soat' ? PDF : k === 'k-impuesto' ? JPEG : PNG));
    const r = await abrirAdjuntos(
      [sop('soat', 'application/pdf'), sop('impuesto', 'IMAGE/JPEG'), sop('derecho_transito', 'image/png')], 'ABC123');
    expect(r.adjuntos.map((a) => [a.filename, a.contentType])).toEqual([
      ['ABC123-soat.pdf', 'application/pdf'], ['ABC123-impuesto.jpg', 'image/jpeg'], ['ABC123-derecho-transito.png', 'image/png'],
    ]);
    expect(await leer(r.adjuntos[0].content as Readable)).toEqual(PDF);
    expect(await leer(r.adjuntos[1].content as Readable)).toEqual(JPEG);
    expect(await leer(r.adjuntos[2].content as Readable)).toEqual(PNG);
    expect(r.estado).toEqual({ excedeTope: false, errorS3: false, formatoInvalido: false });
  });
  it('MIME real distinto del registro (dice PDF, son bytes PNG) → falla al abrir, antes del SMTP, y cierra lo abierto', async () => {
    const pdf = enTrozos(PDF);
    const png = enTrozos(PNG);
    streamMock.mockResolvedValueOnce(pdf).mockResolvedValueOnce(png);
    await expect(abrirAdjuntos([sop('soat', 'application/pdf'), sop('impuesto', 'application/pdf')], 'ABC123'))
      .rejects.toBeInstanceOf(FormatoAdjuntoInvalidoError);
    expect(pdf.destroyed).toBe(true);
    expect(png.destroyed).toBe(true);
  });
  it('objeto más corto que la firma de su formato → FormatoAdjuntoInvalidoError', async () => {
    streamMock.mockResolvedValue(Readable.from([Buffer.from([0x89, 0x50])]));
    await expect(abrirAdjuntos([sop('soat', 'image/png')], null)).rejects.toBeInstanceOf(FormatoAdjuntoInvalidoError);
  });
  it('formato no adjuntable en el registro → no abre S3', async () => {
    await expect(abrirAdjuntos([sop('soat', 'image/gif')], 'ABC123')).rejects.toBeInstanceOf(FormatoAdjuntoInvalidoError);
    expect(streamMock).not.toHaveBeenCalled();
  });
  it('Q4: el contador del stream corta al pasar el tope agregado (25 MB por defecto)', async () => {
    expect(MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES).toBe(25 * 1024 * 1024);
    streamMock.mockImplementation(async () => Readable.from([PDF, Buffer.alloc(20)]));
    const r = await abrirAdjuntos([sop('soat', 'application/pdf'), sop('impuesto', 'application/pdf')], 'ABC123', 40);
    await leer(r.adjuntos[0].content as Readable);
    await expect(leer(r.adjuntos[1].content as Readable)).rejects.toThrow('excede_tope');
    expect(r.estado.excedeTope).toBe(true);
  });
  it('S3 falla al abrir → errorS3 y relanza', async () => {
    streamMock.mockRejectedValue(new Error('NoSuchKey'));
    await expect(abrirAdjuntos([sop('soat', 'application/pdf')], 'ABC123')).rejects.toThrow('NoSuchKey');
  });
});

describe('D3 — cuerpo fijo de FLITO y asunto con fecha Bogotá', () => {
  const DATOS = { placa: 'ABC123', tramite: 'FL2-0042', compania: 'Demo S.A.S.', tipoTramite: 'Traspaso' };
  const SIN_DATOS = { placa: null, tramite: null, compania: null, tipoTramite: null };
  it('asunto: plantilla de la fila con la placa + fecha Bogotá (DD/MM/AAAA); 03:00 UTC del 11 = 10 en Bogotá', () => {
    expect(renderAsunto('Soportes {placa}', DATOS, false, new Date('2026-12-11T03:00:00Z'))).toBe('Soportes ABC123 - 10/12/2026');
  });
  it('asunto: las cuatro variables de la maqueta con los datos del trámite que se envía', () => {
    expect(renderAsunto('{compania}: {tipoTramite} {tramite} ({placa})', DATOS, false, new Date('2026-12-11T15:00:00Z')))
      .toBe('Demo S.A.S.: Traspaso FL2-0042 (ABC123) - 11/12/2026');
  });
  it('asunto en prueba: «[PRUEBA] » delante, también con las variables y sin saltos de línea', () => {
    expect(renderAsunto('Soportes\r\n{placa} {tramite}', DATOS, true, new Date('2026-12-11T15:00:00Z')))
      .toBe('[PRUEBA] Soportes ABC123 FL2-0042 - 11/12/2026');
  });
  it('asunto: dato ausente queda vacío; un valor con llaves no se vuelve a sustituir; `{{placa}}` antiguo aún se entiende', () => {
    expect(renderAsunto('{tipoTramite} {placa}', SIN_DATOS, false, new Date('2026-12-11T15:00:00Z'))).toBe(' - 11/12/2026');
    expect(renderAsunto('{compania} {placa}', { ...DATOS, compania: 'Cia {placa}' }, false, new Date('2026-12-11T15:00:00Z')))
      .toBe('Cia {placa} ABC123 - 11/12/2026');
    expect(renderAsunto('Soportes {{placa}}', DATOS, false, new Date('2026-12-11T15:00:00Z'))).toBe('Soportes ABC123 - 11/12/2026');
    expect(renderAsunto('Soportes {cliente}', DATOS, false, new Date('2026-12-11T15:00:00Z'))).toBe('Soportes {cliente} - 11/12/2026');
  });
  it('asunto: nunca pasa de 200 y la fecha no se corta', () => {
    const a = renderAsunto('x'.repeat(300), SIN_DATOS, false, new Date('2026-12-11T15:00:00Z'));
    expect(a).toHaveLength(200);
    expect(a.endsWith(' - 11/12/2026')).toBe(true);
  });
  it('cuerpo: español, placa escapada y lista de adjuntos; sin plantilla de la compañía', () => {
    const html = renderCuerpo('<b>X</b>', [{ tipo: 'soat', nombre: 'X-soat.pdf' }, { tipo: 'impuesto', nombre: 'X-impuesto.pdf' }], false);
    expect(html).toContain('Adjuntamos los soportes del trámite del vehículo de placa <strong>&lt;b&gt;X&lt;/b&gt;</strong>');
    expect(html).toContain('<li>SOAT: X-soat.pdf</li><li>Impuesto vehicular: X-impuesto.pdf</li>');
    expect(html).not.toContain('<b>X</b>');
    expect(html).not.toContain('Envío de prueba');
  });
  it('cuerpo en prueba: avisa que no salió al cliente; sin placa no inventa una', () => {
    const html = renderCuerpo(null, [{ tipo: 'derecho_transito', nombre: 'derecho-transito.pdf' }], true);
    expect(html).toContain('Envío de prueba');
    expect(html).toContain('Adjuntamos los soportes del trámite:');
    expect(html).toContain('<li>Derecho de tránsito: derecho-transito.pdf</li>');
    expect(html).not.toMatch(/derecho de trámite/i);
  });
});
