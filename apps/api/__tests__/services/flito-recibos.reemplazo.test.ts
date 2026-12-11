process.env.TZ = 'UTC';
// HU #13269 (Feature #13267) — `reemplazarComprobantePago`. Épica #14783 (ADR-0052): pasa a ser un ENVOLTORIO del núcleo
// de cambio de soportes (`cambiarSoporte`). Lo que hace el núcleo con el adaptador del pago (retiro a evidencia, insertar,
// reprogramar el envío, RN-R5 de la bolsa) se prueba contra PostgreSQL en `flito-soportes-cambio.eliminar-bolsa.test.ts`.
// Aquí se afirma lo propio del envoltorio:
//   · el orden de decisión previo (404 / estado / sin vigente) no llama al núcleo;
//   · llama al núcleo con el pago vigente MÁS RECIENTE y el `ImpuestoCtx` del actor;
//   · traduce la respuesta del núcleo a la forma de siempre (`envio` / `envioFlit2`) y sus errores a los de la ruta
//     (rechazos del documento → 200 con `resultado`; `TRAMITE_NO_VIVO`; carrera → `sin_comprobante_vigente`).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EstadoImpuesto } from '@operaciones/shared-types';
import { chain } from '../helpers/db.js';

const selectMock = vi.fn();
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, update: vi.fn(), insert: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
const imp = vi.hoisted(() => ({ buscarConAcceso: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.service.js', () => imp);
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.alcance.js', () => ({ exigirCompaniaPropia: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-recibos.cambio.js', () => ({}));
const nucleo = vi.hoisted(() => ({ cambiarSoporte: vi.fn() }));
vi.mock('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js', () => nucleo);
const comun = vi.hoisted(() => ({ fuenteDelImpuesto: vi.fn(), destinoDeFuente: vi.fn() }));
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-comun.js', async (orig) => ({ ...(await orig() as object), ...comun }));

const { reemplazarComprobantePago, ReemplazoComprobanteError, MENSAJE_SIN_COMPROBANTE_VIGENTE } =
  await import('../../src/modules/flito-impuestos/flito-recibos.reemplazo.js');
const { CambioSoporteError } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.js');

const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const CTX = { userId: 7, username: 'op@flitsas.io', role: 'admin', organismos: [] as string[], alcance: { enlace: 'ninguno' as const } };
const PDF = { originalname: 'nuevo.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7 nuevo'), size: 14 };

const respuestaNucleo = (envio: unknown) => ({
  accion: 'reemplazado', evidenciaId: 'ev-1', soporteAnteriorId: 'sop-viejo', efectoAplicado: null,
  soporteVigente: { id: 'sop-nuevo', tipo: 'recibo_impuesto', nombreArchivo: 'nuevo.pdf', url: '/f', subidoEn: '2026-12-01T00:00:00.000Z' },
  envio,
});
const envioFila = (destino: 'flit1' | 'flit2', estado: string) => ({ destino, estado, intentos: 0, ultimoIntentoEn: null });

function armar(vigente: string | null = 'sop-viejo') {
  imp.buscarConAcceso.mockResolvedValue({ id: ID, estado: EstadoImpuesto.PAGADO });
  selectMock.mockReturnValueOnce(chain(vigente ? [{ id: vigente }] : []));
}

async function rechazo(p: Promise<unknown>): Promise<InstanceType<typeof ReemplazoComprobanteError>> {
  try { await p; } catch (e) { expect(e).toBeInstanceOf(ReemplazoComprobanteError); return e as never; }
  throw new Error('se esperaba ReemplazoComprobanteError');
}

beforeEach(() => { vi.clearAllMocks(); selectMock.mockReset(); });

describe('orden de decisión previo: no llama al núcleo', () => {
  it('404 no_encontrado si el impuesto no existe o está fuera de la frontera', async () => {
    imp.buscarConAcceso.mockResolvedValue(null);
    const e = await rechazo(reemplazarComprobantePago(ID, PDF, CTX));
    expect([e.status, e.codigo]).toEqual([404, 'no_encontrado']);
    expect(nucleo.cambiarSoporte).not.toHaveBeenCalled();
  });

  it('409 estado_no_permitido si no está pagado', async () => {
    imp.buscarConAcceso.mockResolvedValue({ id: ID, estado: EstadoImpuesto.SOLICITADO });
    const e = await rechazo(reemplazarComprobantePago(ID, PDF, CTX));
    expect([e.status, e.codigo]).toEqual([409, 'estado_no_permitido']);
    expect(nucleo.cambiarSoporte).not.toHaveBeenCalled();
  });

  it('409 sin_comprobante_vigente sin pago vigente (AC4)', async () => {
    armar(null);
    const e = await rechazo(reemplazarComprobantePago(ID, PDF, CTX));
    expect([e.status, e.codigo, e.message]).toEqual([409, 'sin_comprobante_vigente', MENSAJE_SIN_COMPROBANTE_VIGENTE]);
    expect(nucleo.cambiarSoporte).not.toHaveBeenCalled();
  });
});

describe('delega en el núcleo y conserva la respuesta de siempre', () => {
  it('llama a cambiarSoporte(reemplazar) con el pago vigente y el ImpuestoCtx del actor', async () => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue(respuestaNucleo(envioFila('flit2', 'pendiente')));
    const r = await reemplazarComprobantePago(ID, PDF, CTX);
    expect(nucleo.cambiarSoporte).toHaveBeenCalledWith({
      accion: 'reemplazar', entrada: { contexto: 'impuesto', id: ID }, soporteId: 'sop-viejo', archivo: PDF,
      actor: { userId: 7, username: 'op@flitsas.io', role: 'admin', ctxModulo: CTX },
    });
    expect(r).toEqual({
      resultado: 'reemplazado', soporteId: 'sop-nuevo', soportesDescartados: ['sop-viejo'],
      envioFlit2: { reenviado: true }, envio: { destino: 'flit2', reenviado: true },
    });
  });

  it.each([
    ['diferencia', { tipo: 'diferencia', documento: 'pago', valorNuevo: 90000, valorContraparte: 100000, contraparte: 'liquidacion' }],
    ['valor_no_leido', { tipo: 'valor_no_leido', documento: 'pago', valorNuevo: null, valorContraparte: 100000, contraparte: 'liquidacion' }],
    ['actualizado', { tipo: 'actualizado', documento: 'pago', valorNuevo: 100000, valorContraparte: 100000, contraparte: 'liquidacion' }],
  ])('(B1 D9) propaga avisoValor %s del núcleo', async (_n, aviso) => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue({ ...respuestaNucleo(envioFila('flit2', 'pendiente')), avisoValor: aviso });
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).toMatchObject({ resultado: 'reemplazado', avisoValor: aviso });
  });

  it.each(['valor_no_coincide', 'valor_no_legible'] as const)('Bug #14908: 422 %s del núcleo → 200 con el mismo resultado y detalle (nada escrito)', async (codigo) => {
    armar();
    const detalle = 'El valor del pago ($1.250.000) no coincide con el de la liquidación ($1.300.000). Carga un pago por el valor liquidado o reemplaza primero la liquidación.';
    nucleo.cambiarSoporte.mockRejectedValue(new CambioSoporteError(422, codigo, detalle));
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).toEqual({ resultado: codigo, detalle });
  });

  it('(B1) sin aviso del núcleo la respuesta no trae la clave avisoValor', async () => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue(respuestaNucleo(envioFila('flit2', 'pendiente')));
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).not.toHaveProperty('avisoValor');
  });

  it.each([
    ['FLIT 1 reprogramado (#13311 AC1)', envioFila('flit1', 'pendiente'), { destino: 'flit1', reenviado: true }, { reenviado: false, motivo: 'no_flit2' }],
    ['ya_cargado_gestor (#13269 AC6)', envioFila('flit2', 'ya_cargado_gestor'), { destino: 'flit2', reenviado: false, motivo: 'ya_cargado_gestor' },
      { reenviado: false, motivo: 'ya_cargado_gestor' }],
  ])('%s → envio y envioFlit2 de la fila', async (_n, fila, envio, envioFlit2) => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue(respuestaNucleo(fila));
    const r = await reemplazarComprobantePago(ID, PDF, CTX);
    expect(r).toMatchObject({ resultado: 'reemplazado', envio, envioFlit2 });
  });

  it('sin fila de envío: sin_envio_previo si la fuente tiene destino; no_aplica si no (#13311 AC3/AC5)', async () => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue(respuestaNucleo(null));
    comun.destinoDeFuente.mockReturnValueOnce('flit1');
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).toMatchObject({ envio: { destino: 'flit1', reenviado: false, motivo: 'sin_envio_previo' } });
    armar();
    comun.destinoDeFuente.mockReturnValueOnce(null);
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).toMatchObject({ envio: { destino: null, reenviado: false, motivo: 'no_aplica' } });
  });
});

describe('errores del núcleo → los de la ruta', () => {
  it.each([
    ['duplicado', 'duplicado'], ['placa_no_coincide', 'placa_no_coincide'], ['tipo_distinto', 'fase_no_coincide'],
  ])('422 %s → 200 %s con el texto del rechazo (AC3)', async (codigo, resultado) => {
    armar();
    nucleo.cambiarSoporte.mockRejectedValue(new CambioSoporteError(422, codigo as never, 'texto del rechazo'));
    expect(await reemplazarComprobantePago(ID, PDF, CTX)).toEqual({ resultado, detalle: 'texto del rechazo' });
  });

  it('Épica #14783: registro descartado → 409 TRAMITE_NO_VIVO (el estado del trámite ya no cierra el reemplazo, 2-dic-2026)', async () => {
    armar();
    nucleo.cambiarSoporte.mockRejectedValue(new CambioSoporteError(409, 'TRAMITE_NO_VIVO', 'El registro está descartado'));
    const e = await rechazo(reemplazarComprobantePago(ID, PDF, CTX));
    expect([e.status, e.codigo]).toEqual([409, 'TRAMITE_NO_VIVO']);
  });

  it('2-dic-2026: el `motivo` llega al núcleo; sin él, undefined', async () => {
    armar();
    nucleo.cambiarSoporte.mockResolvedValue({ soporteVigente: { id: 'n' }, soporteAnteriorId: 'v' } as never);
    await reemplazarComprobantePago(ID, PDF, CTX, 'pago duplicado');
    expect(nucleo.cambiarSoporte).toHaveBeenLastCalledWith(expect.objectContaining({ accion: 'reemplazar', motivo: 'pago duplicado' }));
    armar();
    nucleo.cambiarSoporte.mockResolvedValue({ soporteVigente: { id: 'n' }, soporteAnteriorId: 'v' } as never);
    await reemplazarComprobantePago(ID, PDF, CTX);
    expect(nucleo.cambiarSoporte).toHaveBeenLastCalledWith(expect.objectContaining({ motivo: undefined }));
  });

  it('2-dic-2026: trámite Aprobado/Entregado sin motivo → el 422 motivo_requerido del núcleo sube tal cual', async () => {
    armar();
    const err = new CambioSoporteError(422, 'motivo_requerido', 'indica el motivo');
    nucleo.cambiarSoporte.mockRejectedValue(err);
    await expect(reemplazarComprobantePago(ID, PDF, CTX)).rejects.toBe(err);
  });

  it('carrera (otro cambio se llevó el vigente) → 409 sin_comprobante_vigente', async () => {
    armar();
    nucleo.cambiarSoporte.mockRejectedValue(new CambioSoporteError(409, 'soporte_ya_cambiado', 'ya no'));
    const e = await rechazo(reemplazarComprobantePago(ID, PDF, CTX));
    expect([e.status, e.codigo]).toEqual([409, 'sin_comprobante_vigente']);
  });

  it('otro error del núcleo (p. ej. 503 ocr_no_disponible, periodo cerrado) sube tal cual', async () => {
    armar();
    const ocr = new CambioSoporteError(503, 'ocr_no_disponible', 'OCR caído');
    nucleo.cambiarSoporte.mockRejectedValue(ocr);
    await expect(reemplazarComprobantePago(ID, PDF, CTX)).rejects.toBe(ocr);
  });
});
