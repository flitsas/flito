// Épica #14911 (ADR-0061, PR b) — hallazgos con IA (§3.5, RN-INF-4): el prompt lleva solo cifras y etiquetas de grupo
// (sin cliente, compañías, gestores ni documento); cualquier fallo, tiempo agotado o respuesta degradada → hallazgos
// vacíos y `sin_ia`, sin propagar el error ni inventar texto; nunca se loguea el prompt ni la respuesta.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatosInforme } from '@operaciones/shared-types';

const logs = vi.hoisted(() => ({ llamadas: [] as unknown[][] }));
vi.mock('../../src/shared/logger.js', async (orig) => {
  const real = await orig<typeof import('../../src/shared/logger.js')>();
  const espia = (...a: unknown[]) => { logs.llamadas.push(a); };
  return { ...real, loggerFor: () => ({ info: espia, warn: espia, error: espia, debug: espia, trace: espia, fatal: espia, child: () => ({}) }) };
});

const { armarPromptHallazgos, redactarHallazgos } = await import('../../src/modules/flito-informes/flito-informes.hallazgos-ia.js');
const { armarDatosInforme } = await import('../../src/modules/flito-informes/flito-informes.datos.js');
const {
  CLIENTE_FIXTURE, DOCUMENTO_CLIENTE_FIXTURE, GESTORES_FIXTURE, HIJA_FIXTURE, MODELO_COMPLETO, PERIODO_FIXTURE, PORTADA_FIXTURE,
  bloquesFixture,
} = await import('../helpers/flito-informes-fixtures.js');

const datos: DatosInforme = armarDatosInforme({
  bloques: bloquesFixture(), modelo: MODELO_COMPLETO, portada: PORTADA_FIXTURE, periodo: PERIODO_FIXTURE, armadoEn: '2026-12-01T00:00:00.000Z',
});
const respuesta = (texto: string, status = 200) => ({ statusCode: status, buffer: Buffer.from(JSON.stringify({ content: [{ type: 'text', text: texto }] })) });
const TEXTO_IA = '- El 75 % de los trámites creados se aprobó.\n- Recomendación: revisar los radicados de STT Bogotá.';

beforeEach(() => { logs.llamadas = []; });

describe('prompt sin PII ni gestores', () => {
  it('no lleva el cliente, sus compañías, los gestores ni el documento; sí las cifras y las etiquetas de grupo', () => {
    const p = armarPromptHallazgos(datos);
    for (const prohibido of [CLIENTE_FIXTURE, HIJA_FIXTURE, DOCUMENTO_CLIENTE_FIXTURE, ...GESTORES_FIXTURE]) expect(p).not.toContain(prohibido);
    expect(p).toContain('Trámites creados: 120');
    expect(p).toContain('Organismo STT Bogotá');
    expect(p).toContain('Tipo Traspaso');
  });
  it('lo que se envía a la API es ese prompt (sin la portada)', async () => {
    const peticion = vi.fn().mockResolvedValue(respuesta(TEXTO_IA));
    await redactarHallazgos(datos, { peticion, apiKey: 'k' });
    const enviado = JSON.stringify(peticion.mock.calls[0]![0]);
    for (const prohibido of [CLIENTE_FIXTURE, HIJA_FIXTURE, ...GESTORES_FIXTURE]) expect(enviado).not.toContain(prohibido);
  });
});

describe('la IA no bloquea', () => {
  it('éxito → texto de la IA y origen `ia`', async () => {
    const r = await redactarHallazgos(datos, { peticion: vi.fn().mockResolvedValue(respuesta(TEXTO_IA)), apiKey: 'k' });
    expect(r).toEqual({ texto: TEXTO_IA, origen: 'ia' });
  });
  it.each([
    ['error de red (la petición lanza)', () => vi.fn().mockRejectedValue(new Error('ECONNRESET'))],
    ['respuesta no-200 (degradada / 529)', () => vi.fn().mockResolvedValue(respuesta('texto que no debe usarse', 529))],
    ['cuerpo de error del proveedor', () => vi.fn().mockResolvedValue({ statusCode: 200, buffer: Buffer.from('{"error":{"type":"overloaded_error"}}') })],
    ['cuerpo ilegible', () => vi.fn().mockResolvedValue({ statusCode: 200, buffer: Buffer.from('<html>') })],
    ['texto vacío', () => vi.fn().mockResolvedValue(respuesta('   '))],
  ])('%s → hallazgos vacíos, origen `sin_ia`, sin lanzar', async (_n, peticion) => {
    await expect(redactarHallazgos(datos, { peticion: peticion(), apiKey: 'k' })).resolves.toEqual({ texto: '', origen: 'sin_ia' });
  });
  it('tiempo agotado → vacío y `sin_ia`', async () => {
    const lenta = vi.fn().mockImplementation(() => new Promise(() => undefined));
    await expect(redactarHallazgos(datos, { peticion: lenta, apiKey: 'k', topeMs: 20 })).resolves.toEqual({ texto: '', origen: 'sin_ia' });
  });
  it('sin llave de Anthropic → vacío y `sin_ia`, sin llamar', async () => {
    const peticion = vi.fn();
    await expect(redactarHallazgos(datos, { peticion, apiKey: undefined })).resolves.toEqual({ texto: '', origen: 'sin_ia' });
    expect(peticion).not.toHaveBeenCalled();
  });
  it('recorta al tope de 4 000 caracteres', async () => {
    const r = await redactarHallazgos(datos, { peticion: vi.fn().mockResolvedValue(respuesta('x'.repeat(5000))), apiKey: 'k' });
    expect(r.texto).toHaveLength(4000);
  });
});

describe('sin log del prompt ni de la respuesta', () => {
  it('ni en éxito ni en fallo el log lleva el prompt o el texto de la IA', async () => {
    await redactarHallazgos(datos, { peticion: vi.fn().mockResolvedValue(respuesta(TEXTO_IA)), apiKey: 'k' });
    await redactarHallazgos(datos, { peticion: vi.fn().mockResolvedValue(respuesta(TEXTO_IA, 500)), apiKey: 'k' });
    await redactarHallazgos(datos, { peticion: vi.fn().mockRejectedValue(new Error(TEXTO_IA)), apiKey: 'k' });
    const volcado = JSON.stringify(logs.llamadas);
    expect(logs.llamadas.length).toBeGreaterThan(0);
    expect(volcado).not.toContain('Trámites creados');
    expect(volcado).not.toContain('STT Bogotá');
    expect(volcado).not.toContain('75 % de los trámites');
  });
});
