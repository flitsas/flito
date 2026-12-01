// FLITO Impuestos — carga de recibos → Pagado (Fase 4 P3). Verifica evaluarReciboImpuesto (puro),
// dedup CA-08 por hash, cruce contra EN_GESTION, conciliación → PAGADO y revisión. drizzle + OCR +
// storage mockeados; invariantes de BD además con smoke.
//
// Desde la HU #12590 la conciliación es la fase PAGO (el pago con marca): los casos de aquí llaman
// a `cargarRecibos` con `FaseRecibo.PAGO`. La fase LIQUIDACION vive en flito-recibos.fases.test.ts;
// aquí solo el dedup por hash en esa fase (AC7).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';
import { CampoImpuesto, FaseRecibo, MotivoRevision, type ExtraccionImpuesto } from '@operaciones/shared-types';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();

// HU #13268: el enganche al outbox de FLIT 2 se prueba en flito-impuestos.envio-flit2.test.ts; el stub
// de `tx` de este spec no trae `select`, así que el módulo se sustituye.
vi.mock('../../src/modules/flito-impuestos/flito-impuestos.envio-flit2.service.js', () => ({
  programarEnvioComprobante: vi.fn(async () => 'sin_destino'), completarComprobanteFlit2: vi.fn(async () => {}), envioDeImpuesto: vi.fn(async () => ({ envioComprobante: null, envioFlit2: null })),
}));
// Bug #14815: el gancho de bolsa del módulo dueño se prueba contra PostgreSQL en flito-bolsas-descuento-pago.test.ts;
// aquí (BD simulada) se sustituye por funciones vacías para no exigirle al stub de la tx las lecturas del libro.
vi.mock('../../src/modules/flito-bolsas/flito-bolsas.descuento-pago.js', () => ({
  cobrarPagoImpuesto: vi.fn(), cobrarPagoSoat: vi.fn(), cobrarPagoDerecho: vi.fn(),
  bolsaAlReversarImpuesto: vi.fn(), bolsaAlReversarSoat: vi.fn(), recobrarAlReemplazarImpuesto: vi.fn(),
  PeriodoCerradoError: class PeriodoCerradoError extends Error {}, cuerpoPeriodoCerrado: vi.fn(),
}));
vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const extraerMock = vi.fn();
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return { ...real, extraerReciboImpuesto: extraerMock };
});
const uploadMock = vi.fn().mockResolvedValue('flito/impuestos/recibos/k.pdf');
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: uploadMock }));

// HU #13207: la compresión real corre por defecto (los buffers de estos specs pesan bytes → BAJO_META);
// los casos de la HU la sustituyen con `mockResolvedValueOnce` para ver qué se guarda.
const comprimirMock = vi.fn();
vi.mock('../../src/modules/flito-impuestos/flito-recibos.compresion.js', async (orig) => {
  const real = await orig() as typeof import('../../src/modules/flito-impuestos/flito-recibos.compresion.js');
  comprimirMock.mockImplementation(real.comprimirComprobante);
  return { ...real, comprimirComprobante: comprimirMock };
});

const { evaluarReciboImpuesto, evaluarDiferencia, cargarRecibos } = await import('../../src/modules/flito-impuestos/flito-recibos.service.js');
// HU #13268: el módulo del outbox está sustituido arriba; aquí se comprueba la LLAMADA.
const envio = await import('../../src/modules/flito-impuestos/flito-impuestos.envio-flit2.service.js');
const { umbralPara } = await import('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js');

beforeEach(() => { selectMock.mockReset(); insertMock.mockReset(); updateMock.mockReset(); transactionMock.mockReset(); extraerMock.mockReset(); uploadMock.mockClear(); });

const campo = (valor: string | null, confianza: number) => ({ valor, confianza, confiable: confianza >= 0.85 });

// ─────────────────────────── evaluarReciboImpuesto (puro) ────────────────────

describe('evaluarReciboImpuesto — solo placa (llave) + valorTotal bloquean', () => {
  it('placa y valorTotal confiables → aprobada', () => {
    const e = { [CampoImpuesto.PLACA]: campo('QTQ100', 0.95), [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.95) };
    expect(evaluarReciboImpuesto(e, 0.85)).toEqual({ aprobada: true });
  });
  it('placa bajo umbral → CONFIANZA_INSUFICIENTE', () => {
    const e = { [CampoImpuesto.PLACA]: campo('QTQ100', 0.3), [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.95) };
    expect(evaluarReciboImpuesto(e, 0.85).motivo).toBe(MotivoRevision.CONFIANZA_INSUFICIENTE);
  });
  it('valorTotal bajo umbral → CONFIANZA_INSUFICIENTE', () => {
    const e = { [CampoImpuesto.PLACA]: campo('QTQ100', 0.95), [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.3) };
    const v = evaluarReciboImpuesto(e, 0.85);
    expect(v.aprobada).toBe(false);
    expect(v.detalle).toContain(CampoImpuesto.VALOR_TOTAL);
  });
  it('placa ausente → CONFIANZA_INSUFICIENTE', () => {
    const e = { [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.95) };
    expect(evaluarReciboImpuesto(e, 0.85).aprobada).toBe(false);
  });
});

// ─────────────────────── evaluarDiferencia (D-5, Fase 7) ─────────────────────

describe('evaluarDiferencia — marca de diferencia de valor por organismo (D-5)', () => {
  it('organismo con flag apagado → nunca marca, aunque haya diferencia', () => {
    expect(evaluarDiferencia({ diferenciaActiva: false, valorLiquidado: '100000', tolerancia: '0' }, '999999')).toBe(false);
  });
  it('flag encendido + diferencia sobre tolerancia → marca', () => {
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: '100000', tolerancia: '1000' }, '105000')).toBe(true);
  });
  it('flag encendido pero diferencia dentro de la tolerancia → no marca', () => {
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: '100000', tolerancia: '5000' }, '104000')).toBe(false);
  });
  it('flag encendido pero sin valorLiquidado fiable → no marca', () => {
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: null, tolerancia: '0' }, '104000')).toBe(false);
  });
  it('flag encendido pero sin valorPagado → no marca', () => {
    expect(evaluarDiferencia({ diferenciaActiva: true, valorLiquidado: '100000', tolerancia: '0' }, null)).toBe(false);
  });
});

// ─────────────────────────── Ruta POST /recibos ──────────────────────────────

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-impuestos/flito-impuestos.routes.js');
  const { conAlcance } = await import('../../src/shared/middleware/frontera-enlace.js');
  app.use('/api/flito/impuestos', conAlcance('impuestos', router)); // HU #13426: como en app.ts
  return app;
}
const auth = async (role: string) => `Bearer ${await testToken({ sub: 5, username: 'g@x.io', role: role as never })}`;
const UUID = '00000000-0000-0000-0000-0000000000dd';

const candidato = {
  impuestoId: UUID, estado: 'solicitado', organismoCodigo: '08001', tramiteIdFlit: 'FLIT-1', placa: 'QTQ100',
  companiaId: 1, document: '900', carpeta: null, valorLiquidado: '500000', liquidadoEn: null,
};
const reciboOk = { [CampoImpuesto.PLACA]: campo('QTQ100', 0.95), [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.95), [CampoImpuesto.NUMERO_RECIBO]: campo('R-1', 0.95) };

describe('recibos — RBAC', () => {
  it('auditor → POST /recibos 403', async () => {
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('auditor')).attach('archivos', Buffer.from('%PDF'), 'r.pdf');
    expect(r.status).toBe(403);
  });
});

describe('recibos — flujo', () => {
  it('archivo idéntico ya cargado → duplicado (CA-08 por hash), sin OCR', async () => {
    selectMock.mockReturnValueOnce(chain([{ impuestoId: UUID }])); // dedup por hash
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', Buffer.from('%PDF'), 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.duplicados).toHaveLength(1);
    expect(extraerMock).not.toHaveBeenCalled();
  });

  it("AC7 (HU #12590): el mismo hash con fase='liquidacion' también es duplicado, sin OCR ni transacción", async () => {
    selectMock.mockReturnValueOnce(chain([{ impuestoId: UUID }])); // dedup por hash, antes de bifurcar por fase
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin'))
      .field('fase', 'liquidacion').attach('archivos', Buffer.from('%PDF'), 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.duplicados).toHaveLength(1);
    expect(r.body.liquidados).toHaveLength(0);
    expect(extraerMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('placa que no cruza con ningún en gestión (ni pagado) → se DESCARTA', async () => {
    // La HU #10982 lo archivaba en una bandeja para que un reintento lo cruzara al llegar el impuesto
    // desde FLIT. Se retiró: la bandeja acumulaba recibos que no llegaban a cruzar. El aviso queda, y
    // el fichero original sigue en manos de quien lo cargó, así que se puede reintentar.
    selectMock.mockReturnValueOnce(chain([]));  // dedup hash
    extraerMock.mockResolvedValueOnce(reciboOk);
    selectMock.mockReturnValueOnce(chain([]));  // candidato EN_GESTION
    selectMock.mockReturnValueOnce(chain([]));  // adjuntarComplemento: PAGADO
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', Buffer.from('%PDF'), 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.noAsociados).toHaveLength(1);
    expect(r.body.noAsociados[0].detalle).toMatch(/se descarta/i);
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('cruza y confiable → concilia a PAGADO (RN-03 impuestos)', async () => {
    selectMock.mockReturnValueOnce(chain([]));           // dedup hash
    extraerMock.mockResolvedValueOnce(reciboOk);
    selectMock.mockReturnValueOnce(chain([candidato]));  // candidato EN_GESTION
    selectMock.mockReturnValueOnce(chain([]));           // dedup por número de recibo
    // El primero devuelve el soporte; los demás (bitácora, historial de estado) no se leen. Con
    // `mockReturnValue` de respaldo, añadir una escritura más a la transacción no vuelve a romper
    // este test por una razón que no tiene que ver con lo que comprueba.
    const txInsert = vi.fn().mockReturnValueOnce(chain([{ id: 'sop1' }])).mockReturnValue(chain([]));
    const txUpdate = vi.fn().mockReturnValue(chain([]));
    const tx = { insert: txInsert, update: txUpdate };
    transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(tx));
    vi.mocked(envio.programarEnvioComprobante).mockClear();

    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', Buffer.from('%PDF'), 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.conciliados).toHaveLength(1);
    expect(txUpdate).toHaveBeenCalledTimes(1); // → PAGADO
    // HU #13268 (AC1): la carga masiva programa el envío a FLIT 2 DENTRO de la tx del pago.
    expect(vi.mocked(envio.programarEnvioComprobante).mock.calls).toEqual([[tx, candidato.impuestoId]]);
  });

  it('cruza pero baja confianza en valorTotal → revisión (CA-06), no paga', async () => {
    vi.mocked(envio.programarEnvioComprobante).mockClear();
    selectMock.mockReturnValueOnce(chain([]));           // dedup hash
    extraerMock.mockResolvedValueOnce({ ...reciboOk, [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.3) });
    selectMock.mockReturnValueOnce(chain([candidato]));  // candidato EN_GESTION
    selectMock.mockReturnValueOnce(chain([]));           // dedup por número de recibo
    // HU #12591: `aRevision` devuelve el id de la revisión (RETURNING), como el soporte.
    const txInsert = vi.fn().mockReturnValueOnce(chain([{ id: 'sop1' }])).mockReturnValueOnce(chain([{ id: 'rev1' }])).mockReturnValueOnce(chain([])); // soporte + revisión + audit
    const txUpdate = vi.fn().mockReturnValue(chain([]));
    transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) => cb({ insert: txInsert, update: txUpdate }));

    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', Buffer.from('%PDF'), 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.enRevision).toHaveLength(1);
    expect(txUpdate).not.toHaveBeenCalled(); // NO pasó a pagado
  });
});

// ───────── Umbral de OCR por organismo del CANDIDATO (HU #12053, diseño §6(b)) ────────────────────
//
// Lo que se vigila aquí es la lógica que introdujo la HU #12053 y que ningún test tocaba: el umbral
// con el que se marca `confiable` y se decide si un recibo se concilia solo sale del organismo del
// IMPUESTO CANDIDATO —quien EMITE el documento— y no de quién sube el archivo. Para un gestor de un
// solo organismo es indistinguible del viejo `umbralDelGestor`, así que la frontera solo aparece con
// DOS organismos de umbral distinto: el MISMO recibo, con la MISMA confianza, sale «confiable» bajo
// uno y «no confiable» bajo el otro. Sin estos casos, `umbralDelCandidato` se puede sustituir entera
// por `lote.porDefecto` sin que nada se ponga rojo (mutante superviviente del gate de QA).
//
// Se llama a `cargarRecibos` directo y no por HTTP a propósito: por la ruta, `contextoImpuesto`
// consume un `selectMock` más y la atadura del gestor pasaría a ser parte de lo probado. Aquí la
// lista de organismos se le ENTREGA al servicio y lo que se mide es qué hace con ella.
//
// Los mocks de este repo mienten: el `chain` de los helpers devuelve la fila entera aunque el
// `select` pidiera menos y se traga los argumentos de `.values()` / `.set()`. Por eso los asertos no
// se hacen sobre lo que el mock devuelve, sino sobre lo que el servicio ESCRIBE (capturado abajo) y
// sobre el detalle que produce `evaluarReciboImpuesto`.

const ORG_LAXO = '05001';      // flito_umbral_ocr = 0.600
const ORG_ESTRICTO = '11001';  // flito_umbral_ocr = 0.950
const UMBRAL_LAXO = 0.6;
const UMBRAL_ESTRICTO = 0.95;
const POR_DEFECTO = umbralPara(null); // OCR_UMBRAL_DEFECTO: con el que se EXTRAE siempre

const GESTOR = { userId: 5, username: 'gestor@flito.co', role: 'gestor_impuestos', organismos: [ORG_LAXO, ORG_ESTRICTO], alcance: { enlace: 'organismos_transito' as const, organismos: [ORG_LAXO, ORG_ESTRICTO] } };

/** Filas de `organismos_transito_config` como las devuelve `abrirLote` (numeric → string). */
const umbralesDelLote = () => chain([{ codigo: ORG_LAXO, u: '0.600' }, { codigo: ORG_ESTRICTO, u: '0.950' }]);

const candidatoDe = (organismoCodigo: string, impuestoId = UUID) => ({
  impuestoId, estado: 'solicitado', organismoCodigo, tramiteIdFlit: 'FLIT-1', tramiteId: 'TR-1',
  placa: 'QTQ100', companiaId: 1, carpeta: null, valorLiquidado: '500000',
  diferenciaActiva: false, tolerancia: '0', liquidadoEn: null,
});

const pdf = (nombre: string, contenido: string) => ({ originalname: nombre, mimetype: 'application/pdf', buffer: Buffer.from(contenido), size: contenido.length });

/**
 * El recibo que el OCR devuelve, extraído SIEMPRE con el umbral por defecto (0.85): placa y
 * valorTotal —los dos que bloquean— quedan en 0.90 (`confiable: true` con el defecto), y el año
 * gravable, que NO bloquea, en 0.70 (`confiable: false` con el defecto). Ese tercer campo es lo que
 * hace observable el umbral incluso cuando la decisión de conciliar no cambia.
 */
const reciboMedio = () => ({
  [CampoImpuesto.PLACA]: campo('QTQ100', 0.9),
  [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.9),
  [CampoImpuesto.NUMERO_RECIBO]: campo('R-9', 0.9),
  [CampoImpuesto.ANIO_GRAVABLE]: campo('2026', 0.7),
});

/**
 * Transacción que CAPTURA lo que se escribe. Hace falta porque el `chain` de los helpers descarta
 * los argumentos de `.values()` y `.set()`: sin esto, el aserto sobre la extracción persistida no
 * tendría de dónde leerla y quedaría verde por vacío.
 */
function txQueCaptura() {
  const escrituras: Record<string, unknown>[] = [];
  const c = chain([{ id: 'sop-1' }]) as unknown as Record<string, unknown>;
  const captura = (v: Record<string, unknown>) => { escrituras.push(v); return c; };
  c.values = captura; c.set = captura;
  const insert = vi.fn().mockReturnValue(c);
  const update = vi.fn().mockReturnValue(c);
  transactionMock.mockImplementation(async (cb: (tx: unknown) => unknown) => cb({ insert, update }));
  /** La extracción tal cual se persistió: en `flito_impuestos.extraccion` o en `flito_revisiones`. */
  const persistida = (): ExtraccionImpuesto => {
    const fila = escrituras.find((e) => 'extraccion' in e);
    expect(fila, 'ninguna escritura llevó `extraccion`: el aserto no tendría qué mirar').toBeDefined();
    return fila!.extraccion as ExtraccionImpuesto;
  };
  return { escrituras, insert, update, persistida };
}

describe('recibos — el umbral de OCR es el del organismo del candidato (HU #12053, §6(b))', () => {
  it('la premisa del archivo: el umbral por defecto cae ENTRE los dos organismos', () => {
    // Si esto deja de ser cierto (cambia OCR_UMBRAL_DEFECTO), los tres casos de abajo dejarían de
    // distinguir el umbral del organismo del umbral por defecto y se volverían verdes vacíos.
    expect(POR_DEFECTO).toBeGreaterThan(UMBRAL_LAXO);
    expect(POR_DEFECTO).toBeLessThan(UMBRAL_ESTRICTO);
  });

  it('TC-12053-26: bajo el organismo ESTRICTO el recibo NO es confiable y va a revisión con SU umbral', async () => {
    selectMock.mockReturnValueOnce(umbralesDelLote());                    // abrirLote
    selectMock.mockReturnValueOnce(chain([]));                            // dedup por hash
    selectMock.mockReturnValueOnce(chain([candidatoDe(ORG_ESTRICTO)]));   // candidato EN GESTION
    selectMock.mockReturnValueOnce(chain([]));                            // dedup por número de recibo
    extraerMock.mockResolvedValueOnce(reciboMedio());
    const { update, persistida } = txQueCaptura();

    const res = await cargarRecibos([pdf('QTQ100.pdf', '%PDF-estricto')], FaseRecibo.PAGO, GESTOR);

    // Con el umbral por defecto (0.85) este recibo se habría pagado solo. El organismo que emite el
    // documento pide 0.95, así que va a revisión: es dinero que no se mueve sin que alguien mire.
    expect(res.conciliados).toHaveLength(0);
    expect(res.enRevision).toHaveLength(1);
    expect(update).not.toHaveBeenCalled(); // NO pasó a PAGADO
    // El umbral que recibió `evaluarReciboImpuesto` es observable en su propio detalle.
    expect(res.enRevision[0].detalle).toContain(`umbral de ${UMBRAL_ESTRICTO}`);
    expect(res.enRevision[0].detalle).not.toContain(`umbral de ${POR_DEFECTO}`);
    // Y lo que se PERSISTE —el chip «confiable / no confiable» que pinta `FlitoRevisiones.tsx`— se
    // re-marcó con ese mismo umbral: el OCR lo había marcado confiable con el defecto.
    const e = persistida();
    expect(e[CampoImpuesto.PLACA]!.confiable).toBe(false);
    expect(e[CampoImpuesto.VALOR_TOTAL]!.confiable).toBe(false);
    // Re-marcar es recalcular un booleano: ni el valor ni la confianza se tocan.
    expect(e[CampoImpuesto.PLACA]!.confianza).toBe(0.9);
    expect(e[CampoImpuesto.PLACA]!.valor).toBe('QTQ100');
  });

  it('TC-12053-26 (bis): el MISMO recibo, con la MISMA confianza, bajo el organismo LAXO sí es confiable', async () => {
    selectMock.mockReturnValueOnce(umbralesDelLote());                 // abrirLote
    selectMock.mockReturnValueOnce(chain([]));                         // dedup por hash
    selectMock.mockReturnValueOnce(chain([candidatoDe(ORG_LAXO)]));    // candidato EN GESTION
    selectMock.mockReturnValueOnce(chain([]));                         // dedup por número de recibo
    extraerMock.mockResolvedValueOnce(reciboMedio());
    const { update, persistida } = txQueCaptura();

    const res = await cargarRecibos([pdf('QTQ100.pdf', '%PDF-laxo')], FaseRecibo.PAGO, GESTOR);

    expect(res.enRevision).toHaveLength(0);
    expect(res.conciliados).toHaveLength(1);
    expect(update).toHaveBeenCalledTimes(1); // → PAGADO
    const e = persistida();
    expect(e[CampoImpuesto.PLACA]!.confiable).toBe(true);
    // El aserto que separa 0.60 de 0.85: el año gravable no bloquea el pago, así que la decisión de
    // conciliar sale igual con los dos umbrales; su `confiable`, NO. Con el umbral por defecto este
    // campo se persistiría como no confiable y la pantalla lo pintaría en rojo sin razón.
    expect(e[CampoImpuesto.ANIO_GRAVABLE]!.confianza).toBe(0.7);
    expect(e[CampoImpuesto.ANIO_GRAVABLE]!.confiable).toBe(true);
  });

  it('TC-12053-27: un recibo BAJO el umbral por defecto se concilia igual si su organismo lo admite', async () => {
    selectMock.mockReturnValueOnce(umbralesDelLote());                 // abrirLote
    selectMock.mockReturnValueOnce(chain([]));                         // dedup por hash
    selectMock.mockReturnValueOnce(chain([candidatoDe(ORG_LAXO)]));    // candidato EN GESTION
    selectMock.mockReturnValueOnce(chain([]));                         // dedup por número de recibo
    // 0.70 en los DOS campos que bloquean: bajo el defecto (0.85) esto es revisión; bajo el 0.60 del
    // organismo que emitió el recibo, es un pago que se concilia solo.
    extraerMock.mockResolvedValueOnce({
      [CampoImpuesto.PLACA]: campo('QTQ100', 0.7),
      [CampoImpuesto.VALOR_TOTAL]: campo('634900', 0.7),
      [CampoImpuesto.NUMERO_RECIBO]: campo('R-7', 0.7),
    });
    const { update, persistida } = txQueCaptura();

    const res = await cargarRecibos([pdf('QTQ100.pdf', '%PDF-bajo-defecto')], FaseRecibo.PAGO, GESTOR);

    expect(res.enRevision).toHaveLength(0);
    expect(res.conciliados).toHaveLength(1);
    expect(update).toHaveBeenCalledTimes(1); // → PAGADO
    const e = persistida();
    expect(e[CampoImpuesto.VALOR_TOTAL]!.confiable).toBe(true); // el OCR lo trajo en `false`
  });

  it('TC-12053-28: el mapa de umbrales se carga UNA vez por lote, no una por archivo', async () => {
    selectMock.mockReturnValueOnce(umbralesDelLote());                  // abrirLote (la única)
    // El dedup por hash es un pre-paso de TODO el lote (HU #12051): los dos archivos pasan por él
    // ANTES de que arranque el OCR en tandas, así que sus dos consultas van seguidas y el candidato
    // de cada archivo se busca después, ya en el bucle que persiste.
    selectMock.mockReturnValueOnce(chain([]));                          // archivo 1: dedup hash
    selectMock.mockReturnValueOnce(chain([]));                          // archivo 2: dedup hash
    selectMock.mockReturnValueOnce(chain([candidatoDe(ORG_LAXO)]));     // archivo 1: candidato
    selectMock.mockReturnValueOnce(chain([]));                          // archivo 1: dedup nº recibo
    selectMock.mockReturnValueOnce(chain([candidatoDe(ORG_ESTRICTO, '00000000-0000-0000-0000-0000000000de')]));
    selectMock.mockReturnValueOnce(chain([]));                          // archivo 2: dedup nº recibo
    // Dos placas distintas: con la misma, la HU #12614 (AC5) los trataría como el par de un impuesto.
    extraerMock.mockImplementation(async (doc: { nombreArchivo: string }) => ({
      ...reciboMedio(), [CampoImpuesto.PLACA]: campo(doc.nombreArchivo === 'a.pdf' ? 'QTQ100' : 'QTQ200', 0.9),
    }));
    txQueCaptura();

    const res = await cargarRecibos([pdf('a.pdf', '%PDF-a'), pdf('b.pdf', '%PDF-b')], FaseRecibo.PAGO, GESTOR);

    // Los dos archivos se procesaron —y con umbral distinto cada uno, que es lo que hace que el
    // conteo signifique algo: el mapa sirvió para los dos sin volver a la BD.
    expect(res.conciliados).toHaveLength(1);
    expect(res.enRevision).toHaveLength(1);
    // Decisión explícita del diseño §6(b): UNA consulta a `organismos_transito_config` por lote. Se
    // cuenta por las columnas pedidas y no por la posición, que el `chain` no distingue.
    const consultasDeUmbral = selectMock.mock.calls.filter(([cols]) => cols !== null && typeof cols === 'object' && 'u' in cols);
    expect(consultasDeUmbral).toHaveLength(1);
    expect(selectMock).toHaveBeenCalledTimes(7); // 1 del lote + 3 por archivo
  });
});

// ═════════════════ HU #12630 · lo que comprobantes reutiliza de recibos (ADR-0018 §4, D1) ═══════════

describe('HU #12630 — candidatoPorImpuestoId, conciliar y remarcarConfiable exportadas para comprobantes', () => {
  it('candidatoPorImpuestoId(id): la consulta de candidatos (flito_impuestos ⋈ trámite ⋈ vehículo ⋈ compañía ⋈ organismo) filtrada por flito_impuestos.id = $; null si no hay fila', async () => {
    const { candidatoPorImpuestoId, conciliar, remarcarConfiable } = await import('../../src/modules/flito-impuestos/flito-recibos.service.js');
    const { renderizar, ligadoA } = await import('../helpers/sql-ligado.js');
    expect(typeof conciliar).toBe('function');
    expect(typeof remarcarConfiable).toBe('function');
    const joins: string[] = [];
    let condicion: unknown;
    const fila = { impuestoId: 'imp-9', estado: 'solicitado', organismoCodigo: 'BOG', tramiteIdFlit: 'FLIT-1', tramiteId: 't-1', placa: 'QTQ100', companiaId: 1, carpeta: null, valorLiquidado: '10', diferenciaActiva: false, tolerancia: '0', liquidadoEn: null };
    const armar = (rows: unknown[]) => {
      const c: Record<string, unknown> = {
        from: () => c, innerJoin: () => { joins.push('inner'); return c; }, leftJoin: () => { joins.push('left'); return c; },
        where: (w: unknown) => { condicion = w; return c; }, limit: () => Promise.resolve(rows),
      };
      return c;
    };
    selectMock.mockReturnValueOnce(armar([fila]));
    expect(await candidatoPorImpuestoId('imp-9')).toEqual(fila);
    expect(joins).toEqual(['inner', 'inner', 'inner', 'inner']);
    const q = renderizar(condicion as never);
    expect(q.sql).toContain('"flito_impuestos"."id" = $');
    expect(ligadoA(q, '"flito_impuestos"."id"')).toBe('imp-9');

    selectMock.mockReturnValueOnce(armar([]));
    expect(await candidatoPorImpuestoId('imp-0')).toBeNull();
  });
});

/** Lo que devolvería la compresión de un original grande: otro buffer, más chico. */
const comprimido = (original: Buffer) => {
  const buffer = Buffer.from('%PDF-comprimido-hu-13207');
  return { buffer, escalon: 1 as const, bytesAntes: original.length, bytesDespues: buffer.length, motivo: 'MAS_LIVIANO' as const };
};

describe('HU #13207 — carga masiva: se guarda lo comprimido; hash y OCR sobre el original', () => {
  beforeEach(() => { comprimirMock.mockClear(); });
  const ORIGINAL = Buffer.from('%PDF-original-grande-hu-13207');

  it('AC6/AC8 — storage recibe el comprimido; el soporte lleva sha256(original) y tamanoBytes del comprimido', async () => {
    selectMock.mockReturnValueOnce(chain([]));           // dedup hash
    extraerMock.mockResolvedValueOnce(reciboOk);
    selectMock.mockReturnValueOnce(chain([candidato]));  // candidato EN_GESTION
    selectMock.mockReturnValueOnce(chain([]));           // dedup por número de recibo
    const c = comprimido(ORIGINAL);
    comprimirMock.mockResolvedValueOnce(c);
    const { escrituras } = txQueCaptura();

    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', ORIGINAL, 'QTQ100.pdf');
    expect(r.status).toBe(200);
    expect(r.body.conciliados).toHaveLength(1);

    expect(comprimirMock).toHaveBeenCalledTimes(1);
    expect((comprimirMock.mock.calls[0]![0] as { buffer: Buffer }).buffer.equals(ORIGINAL)).toBe(true);
    // El OCR vio el original, no el comprimido.
    expect((extraerMock.mock.calls[0]![0] as { contenido: Buffer }).contenido.equals(ORIGINAL)).toBe(true);
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect((uploadMock.mock.calls[0]![3] as Buffer).equals(c.buffer)).toBe(true);

    const soporte = escrituras.find((e) => 'storageKey' in e);
    expect(soporte, 'no se escribió el soporte').toBeDefined();
    expect(soporte).toMatchObject({
      storageKey: 'flito/impuestos/recibos/k.pdf',
      hash: createHash('sha256').update(ORIGINAL).digest('hex'),
      tamanoBytes: c.buffer.length,
    });
    expect(c.buffer.length).not.toBe(ORIGINAL.length); // premisa: si coincidieran, el aserto no distinguiría
  });

  it('AC7 — duplicado por hash: no se comprime ni se guarda', async () => {
    selectMock.mockReturnValueOnce(chain([{ impuestoId: UUID }]));
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', ORIGINAL, 'QTQ100.pdf');
    expect(r.body.duplicados).toHaveLength(1);
    expect(comprimirMock).not.toHaveBeenCalled();
    expect(uploadMock).not.toHaveBeenCalled();
  });

  it('AC7 — liquidación con el mismo hash (fase): no se comprime', async () => {
    selectMock.mockReturnValueOnce(chain([{ impuestoId: UUID }]));
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin'))
      .field('fase', 'liquidacion').attach('archivos', ORIGINAL, 'QTQ100.pdf');
    expect(r.body.duplicados).toHaveLength(1);
    expect(comprimirMock).not.toHaveBeenCalled();
  });

  it('AC7 — recibo que no cruza (se descarta): no se comprime', async () => {
    selectMock.mockReturnValueOnce(chain([]));  // dedup hash
    extraerMock.mockResolvedValueOnce(reciboOk);
    selectMock.mockReturnValueOnce(chain([]));  // candidato EN_GESTION
    selectMock.mockReturnValueOnce(chain([]));  // adjuntarComplemento: PAGADO
    const r = await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', ORIGINAL, 'QTQ100.pdf');
    expect(r.body.noAsociados).toHaveLength(1);
    expect(comprimirMock).not.toHaveBeenCalled();
  });

  it('AC1 — PDF pequeño por la vía real (sin mock): se guarda el MISMO contenido', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    extraerMock.mockResolvedValueOnce(reciboOk);
    selectMock.mockReturnValueOnce(chain([candidato]));
    selectMock.mockReturnValueOnce(chain([]));
    const { escrituras } = txQueCaptura();
    await request(await buildApp()).post('/api/flito/impuestos/recibos').set('Authorization', await auth('admin')).attach('archivos', ORIGINAL, 'QTQ100.pdf');
    expect(comprimirMock).toHaveBeenCalledTimes(1);
    expect((uploadMock.mock.calls[0]![3] as Buffer).equals(ORIGINAL)).toBe(true);
    expect(escrituras.find((e) => 'storageKey' in e)).toMatchObject({ tamanoBytes: ORIGINAL.length });
  });
});
