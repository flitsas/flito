// Épica #15149 (ADR-0067 D10, bloque 2) — clasificación de un PDF de Drive con el OCR universal de Comprobantes: sondeo de hasta 3
// páginas (una portada no decide), derechos vs impuestos, suelto vs consolidado (por la partición), desconocido y concepto forzado.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

const m = vi.hoisted(() => ({ universal: vi.fn(), particionar: vi.fn(), recortar: vi.fn() }));
vi.mock('../../../src/modules/flito-ocr/flito-ocr.service.js', () => ({ extraerComprobanteUniversal: m.universal }));
vi.mock('../../../src/modules/flito-comprobantes/flito-comprobantes.ocr.js', () => ({ particionar: m.particionar }));
vi.mock('../../../src/shared/pdf/separar-paginas.js', () => ({ recortarPaginas: m.recortar }));
vi.mock('../../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js', () => ({ umbralPara: () => 0.85 }));

import { clasificarPdf, PAGINAS_DE_SONDEO } from '../../../src/modules/flito-drives-secretarias/flito-drives-secretarias.clasificador.js';

async function pdfDe(paginas: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) doc.addPage();
  return Buffer.from(await doc.save());
}
const campo = (valor: string | null, confiable = true) => ({ valor, confianza: confiable ? 0.95 : 0.3, confiable });
const lectura = (tipo: string | null, concepto: string | null = null, confiable = true) => ({ tipoDocumento: campo(tipo, confiable), concepto: campo(concepto) });
const subdocs = (n: number) => Array.from({ length: n }, (_, i) => ({ buffer: Buffer.from(`%PDF-${i}`), nombre: `x - pág ${i + 1}.pdf`, contentType: 'application/pdf', paginas: [i + 1] }));

beforeEach(() => {
  m.universal.mockReset(); m.particionar.mockReset(); m.recortar.mockReset();
  m.recortar.mockImplementation(async (_b: Buffer, p: number[]) => Buffer.from(`pagina-${p[0]}`));
});

describe('clasificarPdf', () => {
  it('recibo_derecho en la primera página → derechos, SIN partir y con una sola llamada de OCR', async () => {
    m.universal.mockResolvedValueOnce(lectura('recibo_derecho', 'derecho'));
    const r = await clasificarPdf(await pdfDe(13), 'dia.pdf');
    expect(r).toEqual({ clasificacion: 'derechos', documentos: null, paginas: 13 });
    expect(m.universal).toHaveBeenCalledTimes(1);
    expect(m.particionar).not.toHaveBeenCalled();
  });
  it('una portada/resumen no decide: se sondea la siguiente página (hasta el tope)', async () => {
    m.universal.mockResolvedValueOnce(lectura('documento_no_pago')).mockResolvedValueOnce(lectura(null, null, false)).mockResolvedValueOnce(lectura('recibo_derecho'));
    expect((await clasificarPdf(await pdfDe(13), 'dia.pdf')).clasificacion).toBe('derechos');
    expect(m.universal).toHaveBeenCalledTimes(PAGINAS_DE_SONDEO);
    expect(m.recortar).toHaveBeenCalledWith(expect.anything(), [3]);
  });
  it('cuenta_cobro solo cuenta como derechos si el concepto confiable es «derecho»', async () => {
    m.universal.mockResolvedValueOnce(lectura('cuenta_cobro', 'derecho'));
    expect((await clasificarPdf(await pdfDe(1), 'a.pdf')).clasificacion).toBe('derechos');
    m.universal.mockReset();
    m.universal.mockResolvedValue(lectura('cuenta_cobro', 'logistica'));
    expect((await clasificarPdf(await pdfDe(1), 'a.pdf')).clasificacion).toBe('desconocido');
  });
  it('un PDF de una página se lee ENTERO (sin recortar ni reserializar)', async () => {
    m.universal.mockResolvedValueOnce(lectura('recibo_derecho'));
    const pdf = await pdfDe(1);
    await clasificarPdf(pdf, 'a.pdf');
    expect(m.recortar).not.toHaveBeenCalled();
    expect(m.universal.mock.calls[0]![0].contenido).toBe(pdf);
  });
  it('recibo de impuesto con UN documento → impuestos_suelto; con varios → impuestos_consolidado (reusa los sub-documentos)', async () => {
    m.universal.mockResolvedValue(lectura('recibo_impuesto', 'impuesto'));
    m.particionar.mockResolvedValueOnce({ documentos: subdocs(1), paginasNoLeidas: [], metodo: 'unico' });
    expect(await clasificarPdf(await pdfDe(1), 'a.pdf')).toMatchObject({ clasificacion: 'impuestos_suelto', paginas: 1 });
    const docs = subdocs(4);
    m.particionar.mockResolvedValueOnce({ documentos: docs, paginasNoLeidas: [], metodo: 'modelo' });
    const r = await clasificarPdf(await pdfDe(4), 'b.pdf');
    expect(r.clasificacion).toBe('impuestos_consolidado');
    expect(r.documentos).toBe(docs);
  });
  it('recibo de caja también es impuestos', async () => {
    m.universal.mockResolvedValue(lectura('recibo_caja_impuesto'));
    m.particionar.mockResolvedValueOnce({ documentos: subdocs(1), paginasNoLeidas: [], metodo: 'unico' });
    expect((await clasificarPdf(await pdfDe(1), 'a.pdf')).clasificacion).toBe('impuestos_suelto');
  });
  it('lectura NO confiable del tipo no decide → desconocido tras sondear 3 páginas; no se parte ni se gasta más', async () => {
    m.universal.mockResolvedValue(lectura('recibo_impuesto', 'impuesto', false));
    const r = await clasificarPdf(await pdfDe(5), 'a.pdf');
    expect(r).toEqual({ clasificacion: 'desconocido', documentos: null, paginas: 5 });
    expect(m.universal).toHaveBeenCalledTimes(3);
    expect(m.particionar).not.toHaveBeenCalled();
  });
  it('otro tipo (factura de SOAT, no pago) → desconocido', async () => {
    m.universal.mockResolvedValue(lectura('factura_soat', 'soat'));
    expect((await clasificarPdf(await pdfDe(1), 'a.pdf')).clasificacion).toBe('desconocido');
  });
  it('concepto forzado: derechos no sondea ni parte; impuestos solo parte (sin sondear)', async () => {
    expect((await clasificarPdf(await pdfDe(3), 'a.pdf', 'derechos')).clasificacion).toBe('derechos');
    m.particionar.mockResolvedValueOnce({ documentos: subdocs(3), paginasNoLeidas: [], metodo: 'por_pagina' });
    expect((await clasificarPdf(await pdfDe(3), 'a.pdf', 'impuestos')).clasificacion).toBe('impuestos_consolidado');
    expect(m.universal).not.toHaveBeenCalled();
  });
  it('un fallo del OCR se propaga (el pipeline lo asienta como error del archivo)', async () => {
    m.universal.mockRejectedValue(new Error('OCR caído'));
    await expect(clasificarPdf(await pdfDe(1), 'a.pdf')).rejects.toThrow('OCR caído');
  });
});
