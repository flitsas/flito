process.env.TZ = 'UTC';
// Bug #15217 — cuándo `POST /:id/aplicar` exige motivo: lo decide el API con lo guardado, antes de tocar S3.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { testToken } from '../helpers/auth.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
const auditMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const s3 = vi.hoisted(() => ({ subir: vi.fn(), leer: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: s3.subir, presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: s3.leer }));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.ocr.js', () => ({ particionar: vi.fn(), leerSubDocumento: vi.fn() }));
// Los dueños se espían: aquí se prueba si se llega o no a pagar, no cómo paga cada uno.
const duenos = vi.hoisted(() => ({ comprobar: vi.fn(), pagar: vi.fn() }));
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.duenos.js', async (orig) => ({
  ...await orig() as Record<string, unknown>, comprobarDestinoPago: duenos.comprobar, asegurarAltaImpuesto: vi.fn(), pagarEnTx: duenos.pagar, pagarTrasCommit: vi.fn(),
}));
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento.js', () => ({ descontarComprobante: vi.fn().mockResolvedValue(null), revertirDescuentoComprobante: vi.fn() }));
const lineas = vi.hoisted(() => [] as unknown[]);
vi.mock('../../src/shared/logger.js', () => {
  const l = { info: (...a: unknown[]) => lineas.push(a), warn: (...a: unknown[]) => lineas.push(a), error: (...a: unknown[]) => lineas.push(a), debug: (...a: unknown[]) => lineas.push(a), child: () => l };
  return { loggerFor: () => l, logger: l };
});

const { flitoComprobantes, flitoSoportes, flitoTramites } = await import('../../src/db/schema.js');
const { aplicar } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js');
const { lecturaSeguraDe } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.motivo.js');
const T_COMP = getTableName(flitoComprobantes);
const T_SOP = getTableName(flitoSoportes);
const T_TRAM = getTableName(flitoTramites);
const ID = '71030cce-1a4c-4fb6-855d-fcc80aadc4e9';
const TRAMITE = '5a3c4c2e-0f9b-4e6e-9a1d-2c3b4a5d6e7f';
const ctx = { userId: 7, username: 'u', role: 'financiera' };
const PLACA = 'QZX481';

const campo = (valor: string | null, confianza = 0.95) => ({ valor, confianza, confiable: valor !== null && confianza >= 0.85 });
const evidencia = (o: { claude?: string | null; local?: string | null; esPago?: boolean | null } = {}) => ({
  v: 1, placas: { claude: o.claude === undefined ? PLACA : o.claude, local: o.local === undefined ? PLACA : o.local, nombre: null }, claudeInconsistente: false,
  local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago: o.esPago ?? null },
});
/** Un recibo de impuesto con todo bien leído, salvo que nadie vio el sello. */
const fila = (over: Record<string, unknown> = {}) => ({
  id: ID, estado: 'pendiente', soporteId: 'sop-1', paginas: [2], tramiteId: TRAMITE, cruce: 'placa', tipoDocumento: 'recibo_impuesto', concepto: 'impuesto', esPago: true,
  extraccion: {
    tipoDocumento: campo('recibo_impuesto'), esComprobantePago: campo('true'), concepto: campo('impuesto'), placa: campo(PLACA), valorTotal: campo('95000'),
    fechaPago: campo('2026-12-01'), numeroDocumento: campo('R-1', 0.5), emisor: campo('Secretaría'),
  },
  extraccionDestino: { valorTotal: campo('95000') }, evidencia: evidencia(), ...over,
});
const recibo = { id: 'sop-1', storageKey: 'k', nombreArchivo: 'a.pdf', contentType: 'application/pdf' };
const espia = crearEspia(kdb);
/** `selectOnce` para la fila; lo demás, estable. Sin páginas para que aplicar no recorte. */
function armar(over: Record<string, unknown> = {}, placaTramite: string | null = PLACA) {
  kdb.when.selectOnce(T_COMP, [fila(over)]).selectOnce(T_COMP, [{ estado: 'pendiente' }])
    .select(T_COMP, [{ id: ID, loteId: ID, estado: 'aplicado', esPago: true, concepto: 'impuesto', cruce: 'placa', tramiteId: TRAMITE, tramiteIdFlit: 'FLIT-1', tramitePlaca: placaTramite, createdAt: new Date() }])
    .select(T_SOP, [recibo]).select(T_TRAM, [{ id: TRAMITE, idFlit: 'FLIT-1', placa: placaTramite, estado: 'activo' }]).update(T_COMP, [{ id: ID }]);
}
const cuerpo = (over: Record<string, unknown> = {}) => ({ tramiteId: TRAMITE, concepto: 'impuesto', esPago: true, ...over });
const rechazo = (causas: string[]) => ({ status: 400, codigo: 'motivo_requerido', extra: { causas } });
const cierre = () => espia.updatesEn(T_COMP).at(-1)!.datos;

beforeEach(() => {
  kdb.reset(); espia.reiniciar(); auditMock.mockClear(); s3.subir.mockReset(); s3.leer.mockReset(); lineas.length = 0;
  duenos.comprobar.mockReset().mockResolvedValue({ concepto: 'impuesto', fk: { impuestoId: 'imp-1' }, tipoSoporte: 'recibo_impuesto', candidato: null });
  duenos.pagar.mockReset().mockResolvedValue(null);
});

function nadaTocado() {
  expect(s3.subir).not.toHaveBeenCalled();
  expect(s3.leer).not.toHaveBeenCalled();
  expect(kdb.transaction).not.toHaveBeenCalled();
  expect(espia.updatesEn(T_COMP)).toEqual([]);
}

describe('impuesto sin sello', () => {
  it('sin motivo → 400 motivo_requerido y nada en S3 ni en la base', async () => {
    armar();
    await expect(aplicar(ID, cuerpo(), ctx)).rejects.toMatchObject(rechazo(['sin_sello']));
    nadaTocado();
  });

  it('con motivo → se aplica; la auditoría lleva la causa y el motivo, y ni ella ni los logs la placa', async () => {
    armar({ paginas: null });
    const app = express();
    app.use(express.json());
    app.use('/c', (await import('../../src/modules/flito-comprobantes/flito-comprobantes.routes.js')).default);
    const res = await request(app).post(`/c/${ID}/aplicar`).set('Authorization', `Bearer ${await testToken({ sub: 7, username: 'u', role: 'financiera' })}`)
      .send(cuerpo({ motivo: 'Pagado en línea' }));
    expect(res.status).toBe(200);
    expect(cierre()).toMatchObject({ estado: 'aplicado', aplicadoMotivo: 'Pagado en línea' });
    const detail = (auditMock.mock.calls[0]![1] as { detail: string }).detail;
    expect(detail).toContain('Causas: sin_sello. Motivo: Pagado en línea');
    expect(detail + JSON.stringify(lineas)).not.toContain(PLACA);
  });

  it('automático → se rechaza siempre, aunque traiga motivo', async () => {
    for (const motivo of [undefined, 'Lo pide el sistema']) {
      kdb.reset(); espia.reiniciar(); armar();
      await expect(aplicar(ID, cuerpo({ motivo }), ctx, { automatico: true })).rejects.toMatchObject(rechazo(['sin_sello']));
      nadaTocado();
    }
  });

  it('el cliente no puede declararlo sellado ni cambiarle el tipo para esquivarlo', async () => {
    armar();
    await expect(aplicar(ID, cuerpo({ campos: { 'destino.selloPagado': 'true', tipoDocumento: 'recibo_caja_impuesto' } }), ctx))
      .rejects.toMatchObject(rechazo(['sin_sello', 'cambia_dato']));
    nadaTocado();
  });

  it('con el sello visto, o adjuntado como documentación, no se pide', async () => {
    armar({ paginas: null, evidencia: evidencia({ esPago: true }) });
    await expect(aplicar(ID, cuerpo(), ctx)).resolves.toMatchObject({ id: ID });
    kdb.reset(); armar({ paginas: null });
    await expect(aplicar(ID, cuerpo({ esPago: false }), ctx)).resolves.toMatchObject({ id: ID });
  });
});

describe('la placa del trámite sale de la base', () => {
  const sellado = { paginas: null, evidencia: evidencia({ esPago: true }) };
  it('contradice dos lecturas iguales → placa_contradice', async () => {
    armar({ ...sellado, paginas: [2] }, 'ABC123');
    await expect(aplicar(ID, cuerpo(), ctx)).rejects.toMatchObject(rechazo(['placa_contradice']));
    nadaTocado();
  });

  it('una placa en el cuerpo no tapa la contradicción', async () => {
    armar({ ...sellado, paginas: [2] }, 'ABC123');
    await expect(aplicar(ID, { ...cuerpo(), placa: PLACA }, ctx)).rejects.toMatchObject(rechazo(['placa_contradice']));
  });

  it('un trámite sin placa, o una sola lectura, no contradice', async () => {
    armar(sellado, null);
    await expect(aplicar(ID, cuerpo(), ctx)).resolves.toMatchObject({ id: ID });
    kdb.reset(); armar({ paginas: null, evidencia: evidencia({ local: null, esPago: true }) }, 'ABC123');
    await expect(aplicar(ID, cuerpo(), ctx)).resolves.toMatchObject({ id: ID });
  });
});

describe('dato cambiado', () => {
  const sellado = { paginas: null, evidencia: evidencia({ esPago: true }) };
  it('cambiar algo leído con seguridad exige motivo; lo leído con confianza baja, no', async () => {
    armar(sellado);
    await expect(aplicar(ID, cuerpo({ campos: { valorTotal: '96000' } }), ctx)).rejects.toMatchObject(rechazo(['cambia_dato']));
    kdb.reset(); armar(sellado);
    await expect(aplicar(ID, cuerpo({ campos: { numeroDocumento: 'R-2' } }), ctx)).resolves.toMatchObject({ id: ID });
  });

  it('«95.000» es el mismo valor que 95000: no pide motivo y se guarda como número, no se pierde', async () => {
    armar(sellado);
    await aplicar(ID, cuerpo({ campos: { valorTotal: '95.000', 'destino.valorTotal': '$ 95.000' } }), ctx);
    const c = cierre() as unknown as { valor: string; extraccion: Record<string, { valor: string }>; extraccionDestino: Record<string, { valor: string }> };
    expect(c.valor).toBe('95000');
    expect(c.extraccion.valorTotal).toMatchObject({ valor: '95000', confirmadoPor: '7' });
    expect(c.extraccionDestino.valorTotal!.valor).toBe('95000');
  });
});

describe('lecturaSeguraDe', () => {
  const leida = (over: Record<string, unknown> = {}) => lecturaSeguraDe(fila(over) as never);
  it('placa: dos fuentes iguales y ninguna distinta', () => {
    expect(leida().placa).toBe(PLACA);
    expect(leida({ evidencia: evidencia({ local: 'ABC123' }) }).placa).toBeNull();
    expect(leida({ evidencia: evidencia({ local: null }) }).placa).toBeNull();
    expect(leida({ evidencia: { ...evidencia(), claudeInconsistente: true } }).placa).toBeNull();
    expect(leida({ evidencia: null }).placa).toBeNull();
  });

  it('sello: desconocido también cuenta como sin sello (incluido un documento anterior a la evidencia); negado solo si alguna lectura lo niega', () => {
    expect(leida()).toMatchObject({ sinSello: true, selloNegado: false });
    expect(leida({ evidencia: null })).toMatchObject({ sinSello: true, selloNegado: false });
    expect(leida({ evidencia: evidencia({ esPago: false }) })).toMatchObject({ sinSello: true, selloNegado: true });
    expect(leida({ extraccionDestino: { selloPagado: campo('false') } })).toMatchObject({ sinSello: true, selloNegado: true });
    expect(leida({ evidencia: null, extraccionDestino: { selloPagado: campo('true', 1) } })).toMatchObject({ sinSello: false, selloNegado: false });
  });

  it('recibo de caja de impuesto: exento, aunque una lectura niegue el pago', () => {
    expect(leida({ tipoDocumento: 'recibo_caja_impuesto', evidencia: evidencia({ esPago: false }) })).toMatchObject({ sinSello: false, selloNegado: false });
  });

  it('concepto: solo confiable y sin nada que lo discuta', () => {
    expect(leida().concepto).toBe('impuesto');
    expect(leida({ tipoDocumento: 'recibo_derecho' }).concepto).toBeNull();
    expect(leida({ concepto: 'derecho' }).concepto).toBeNull();
    expect(leida({ extraccion: { concepto: campo('impuesto', 0.5) } }).concepto).toBeNull();
  });
});
