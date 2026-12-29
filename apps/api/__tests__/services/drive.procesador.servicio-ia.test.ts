// Épica #15156: un consolidado que el servicio de IA no pudo leer no se da por procesado.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PDFDocument } from 'pdf-lib';

const crudo = vi.hoisted(() => vi.fn());
vi.mock('../../src/modules/tramites/anthropic.js', () => ({ anthropicMensajesCrudo: crudo }));

const { analizarPdfDeBuffer, ServicioIaNoDisponibleError } = await import('../../src/modules/drive/procesador.service.js');
const { UpstreamError } = await import('../../src/shared/upstream.js');

async function pdf(paginas: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < paginas; i += 1) doc.addPage();
  return Buffer.from(await doc.save());
}
const leida = (texto: string) => ({ statusCode: 200, cuerpo: { content: [{ text: texto }] }, consumoId: null });
const rechazada = (statusCode: number) => ({ statusCode, cuerpo: { type: 'error', error: {} }, consumoId: null });

// Con llaves: una función devuelta por `beforeEach` se ejecuta como limpieza.
beforeEach(() => { crudo.mockReset(); });

describe('analizarPdf — el servicio de IA no responde', () => {
  it.each([429, 500, 529, 401])('todas las páginas con status %i: error, no «sin cuentas»', async (status) => {
    crudo.mockResolvedValue(rechazada(status));
    await expect(analizarPdfDeBuffer(await pdf(2), 'a.pdf', 'f1')).rejects.toBeInstanceOf(ServicioIaNoDisponibleError);
  });

  it('un 200 que no es el cuerpo del modelo (proxy) tampoco cuenta como leído', async () => {
    crudo.mockResolvedValue({ statusCode: 200, cuerpo: '<html>', consumoId: null });
    await expect(analizarPdfDeBuffer(await pdf(1), 'a.pdf', 'f1')).rejects.toBeInstanceOf(ServicioIaNoDisponibleError);
  });

  it('red o timeout se traducen al mismo mensaje', async () => {
    crudo.mockRejectedValue(new UpstreamError('timeout', 'timeout tras 60000 ms'));
    await expect(analizarPdfDeBuffer(await pdf(1), 'a.pdf', 'f1')).rejects.toBeInstanceOf(ServicioIaNoDisponibleError);
  });

  it('leído bien y sin cuentas sigue siendo válido', async () => {
    crudo.mockResolvedValue(leida('{"placa":"","valorTotal":0}'));
    await expect(analizarPdfDeBuffer(await pdf(2), 'a.pdf', 'f1')).resolves.toMatchObject({ totalPaginas: 2, cuentas: [] });
  });

  it('con alguna página leída, una rechazada no tumba el consolidado', async () => {
    crudo.mockResolvedValueOnce(leida('{"placa":"ABC123","valorTotal":100000}')).mockResolvedValueOnce(rechazada(529));
    const r = await analizarPdfDeBuffer(await pdf(2), 'a.pdf', 'f1');
    expect(r.cuentas.map((c) => c.placa)).toEqual(['ABC123']);
  });
});
