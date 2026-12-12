// Épica #14911 (ADR-0061, PR b) — `generarInforme` (§3.9) con el motor, el render, S3 y la BD SUSTITUIDOS: estado de
// §3.3, instantánea del modelo, 422 Q-4 (sin documento o nombre), 422 D-b2 (sin operación), IA degradada → PDF igual con
// hallazgos vacíos (RN-INF-4), IA solo si el modelo lleva «Hallazgos», objeto huérfano borrado si el INSERT falla, y el
// rango validado antes de leer la base.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CuerpoModeloInforme, RespuestaTorreCliente } from '@operaciones/shared-types';

const m = vi.hoisted(() => ({
  insert: vi.fn(), values: vi.fn(), concesion: vi.fn(), tablero: vi.fn(), modelo: vi.fn(), subir: vi.fn(), obtener: vi.fn(),
  borrar: vi.fn(), peticionIa: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({
  db: { insert: m.insert, select: vi.fn(), update: vi.fn(), execute: vi.fn(), transaction: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js', async (orig) => ({
  ...(await orig<typeof import('../../src/modules/flito-jerarquia/flito-jerarquia.concesion-sql.js')>()), companiasDeConcesion: m.concesion,
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-torre-cliente/flito-torre-cliente.tablero.service.js')>();
  return { ...real, consultarTableroCliente: m.tablero };
});
vi.mock('../../src/modules/flito-informes/flito-informes.modelos.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-informes/flito-informes.modelos.service.js')>();
  return { ...real, modeloVigente: m.modelo };
});
vi.mock('../../src/modules/flito-informes/flito-informes.service.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-informes/flito-informes.service.js')>();
  return { ...real, renderizarYSubir: m.subir, obtenerInforme: m.obtener };
});
vi.mock('../../src/modules/flito-informes/flito-informes.almacenamiento.js', () => ({
  borrarPdfHuerfano: m.borrar, subirPdf: vi.fn(), leerPdf: vi.fn(),
}));
// La IA real, con la llamada HTTP sustituida: así se prueba el camino «IA degradada» de punta a punta.
vi.mock('../../src/modules/flito-informes/flito-informes.hallazgos-ia.js', async (orig) => {
  const real = await orig<typeof import('../../src/modules/flito-informes/flito-informes.hallazgos-ia.js')>();
  return { ...real, redactarHallazgos: (d: Parameters<typeof real.redactarHallazgos>[0]) => real.redactarHallazgos(d, { apiKey: 'k', peticion: m.peticionIa }) };
});

const { generarInforme, repoGenerar } = await import('../../src/modules/flito-informes/flito-informes.generar.service.js');
const {
  ClienteNoEncontradoError, ClienteSinDatosFiscalesError, InformeSinDatosError, RangoTorreExcedidoError,
} = await import('../../src/modules/flito-informes/flito-informes.errors.js');
const { CLIENTE_FIXTURE, GESTORES_FIXTURE, MODELO_COMPLETO, bloquesFixture } = await import('../helpers/flito-informes-fixtures.js');

const MODELO_ID = '0d6f5d8e-4c39-4a1b-9a63-3c2bb7b0d001';
const PEDIDO = { companiaId: 42, modeloId: MODELO_ID, desde: '2026-11-01', hasta: '2026-11-30', origen: 'manual' as const, usuarioId: 7, hoy: '2026-12-11' };
const modeloVivo = (c: Partial<CuerpoModeloInforme> = {}) => ({
  ...MODELO_COMPLETO, ...c, id: MODELO_ID, creadoEn: '2026-12-01T00:00:00.000Z', actualizadoEn: '2026-12-01T00:00:00.000Z',
});
const activa = (bloques = bloquesFixture()): RespuestaTorreCliente => ({
  estado: 'activa', cliente: { nombre: CLIENTE_FIXTURE, esCabeza: false, companias: [] }, rango: { desde: '2026-11-01', hasta: '2026-11-30' },
  periodoAnterior: { desde: '2026-10-02', hasta: '2026-10-31' }, hoy: '2026-12-11', generadoEn: '2026-12-11T00:00:00.000Z', bloques,
});
const respuestaIa = (texto: string) => ({ statusCode: 200, buffer: Buffer.from(JSON.stringify({ content: [{ type: 'text', text: texto }] })) });
const insertado = () => m.values.mock.calls[0]![0] as Record<string, unknown>;

let cliente: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.values.mockResolvedValue(undefined);
  m.insert.mockReturnValue({ values: m.values });
  m.concesion.mockResolvedValue({ esCabeza: false, companias: [{ id: 42, nombre: CLIENTE_FIXTURE }] });
  m.tablero.mockResolvedValue(activa());
  m.modelo.mockResolvedValue(modeloVivo());
  m.subir.mockResolvedValue({ key: 'informes/x/1_a.pdf', sha256: 'a'.repeat(64) });
  m.obtener.mockImplementation(async (id: string) => ({ id }));
  m.peticionIa.mockResolvedValue(respuestaIa('- Hallazgo de la IA.'));
  cliente = vi.spyOn(repoGenerar, 'cliente').mockReset().mockResolvedValue({ id: 42, nombre: CLIENTE_FIXTURE, conDocumento: true });
});

describe('camino feliz', () => {
  it('manual + modelo con revisión → `por_revisar`, instantánea del modelo, hallazgos de la IA, PDF subido', async () => {
    const r = await generarInforme(PEDIDO);
    const fila = insertado();
    expect(fila).toMatchObject({
      companiaId: 42, modeloId: MODELO_ID, estado: 'por_revisar', origen: 'manual', programacionId: null, generadoPorId: 7,
      actualizadoPorId: 7, hallazgos: '- Hallazgo de la IA.', hallazgosOrigen: 'ia', version: 1, pdfStorageKey: 'informes/x/1_a.pdf',
      periodoDesde: '2026-11-01', periodoHasta: '2026-11-30',
    });
    expect(fila.modeloSnapshot).toEqual(MODELO_COMPLETO);
    expect(r).toEqual({ id: fila.id });
    expect(m.subir).toHaveBeenCalledWith(fila.id, expect.objectContaining({ hallazgos: '- Hallazgo de la IA.' }));
  });
  it('manual + modelo sin revisión → `generado`', async () => {
    m.modelo.mockResolvedValue(modeloVivo({ requiereRevision: false }));
    await generarInforme(PEDIDO);
    expect(insertado().estado).toBe('generado');
  });
  it('los datos que van al molde y a la fila no llevan gestores', async () => {
    await generarInforme(PEDIDO);
    const json = JSON.stringify([insertado().datos, m.subir.mock.calls[0]![1]]);
    for (const g of GESTORES_FIXTURE) expect(json).not.toContain(g);
  });
});

describe('IA (RN-INF-4)', () => {
  it('IA degradada → hallazgos vacíos, origen `sin_ia`, y el PDF se genera igual', async () => {
    m.peticionIa.mockRejectedValue(new Error('overloaded'));
    await generarInforme(PEDIDO);
    expect(insertado()).toMatchObject({ hallazgos: '', hallazgosOrigen: 'sin_ia' });
    expect(m.subir).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ hallazgos: '' }));
  });
  it('modelo sin la sección «Hallazgos» → no se llama a la IA', async () => {
    m.modelo.mockResolvedValue(modeloVivo({ secciones: ['portada', 'kpis'] }));
    await generarInforme(PEDIDO);
    expect(m.peticionIa).not.toHaveBeenCalled();
    expect(insertado()).toMatchObject({ hallazgos: '', hallazgosOrigen: 'sin_ia' });
  });
});

describe('422 y 404', () => {
  it('Q-4: cliente sin documento → `ClienteSinDatosFiscalesError`, sin motor ni render', async () => {
    cliente.mockResolvedValue({ id: 42, nombre: CLIENTE_FIXTURE, conDocumento: false });
    await expect(generarInforme(PEDIDO)).rejects.toBeInstanceOf(ClienteSinDatosFiscalesError);
    expect(m.tablero).not.toHaveBeenCalled();
    expect(m.subir).not.toHaveBeenCalled();
  });
  it('Q-4: cliente sin nombre → `ClienteSinDatosFiscalesError`', async () => {
    cliente.mockResolvedValue({ id: 42, nombre: '  ', conDocumento: true });
    await expect(generarInforme(PEDIDO)).rejects.toBeInstanceOf(ClienteSinDatosFiscalesError);
  });
  it('cliente inexistente o borrado → `ClienteNoEncontradoError`', async () => {
    cliente.mockResolvedValue(null);
    await expect(generarInforme(PEDIDO)).rejects.toBeInstanceOf(ClienteNoEncontradoError);
  });
  it('D-b2: el motor dice `sin_datos` → `InformeSinDatosError`, sin PDF', async () => {
    m.tablero.mockResolvedValue({ estado: 'sin_datos', cliente: { nombre: 'x', esCabeza: false, companias: [] }, rango: { desde: '2026-11-01', hasta: '2026-11-30' }, hoy: '2026-12-11' });
    await expect(generarInforme(PEDIDO)).rejects.toBeInstanceOf(InformeSinDatosError);
    expect(m.subir).not.toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
  });
  it('D-b2: 0 creados, 0 aprobados y 0 en curso en el periodo → `InformeSinDatosError`, sin IA ni PDF', async () => {
    const b = bloquesFixture();
    if (b.indicadores.estado === 'ok') {
      b.indicadores.datos.creados.valor = 0; b.indicadores.datos.aprobados.valor = 0; b.indicadores.datos.enCurso.total.valor = 0;
    }
    m.tablero.mockResolvedValue(activa(b));
    await expect(generarInforme(PEDIDO)).rejects.toBeInstanceOf(InformeSinDatosError);
    expect(m.peticionIa).not.toHaveBeenCalled();
    expect(m.subir).not.toHaveBeenCalled();
  });
  it('rango de más de 24 meses → error del motor ANTES de leer la base', async () => {
    await expect(generarInforme({ ...PEDIDO, desde: '2023-01-01', hasta: '2026-11-30' })).rejects.toBeInstanceOf(RangoTorreExcedidoError);
    expect(cliente).not.toHaveBeenCalled();
  });
});

describe('objeto huérfano', () => {
  it('si el INSERT falla tras subir el PDF, se borra el objeto (mejor esfuerzo) y el error sube', async () => {
    m.values.mockRejectedValue(new Error('fk'));
    m.borrar.mockResolvedValue(true);
    await expect(generarInforme(PEDIDO)).rejects.toThrow('fk');
    expect(m.borrar).toHaveBeenCalledWith('informes/x/1_a.pdf');
  });
});
