// Bug #15126 — Carga MANUAL de contingencia de SOAT / impuesto desde el trámite (`flito-tramites.registro-manual.ts`).
//
// Se prueba la DECISIÓN del servicio (qué se rechaza, con qué `codigo`, qué se escribe y en qué orden), con los embudos
// reales (`pagarEnTx`, `conciliar`, OCR, storage, BD) simulados: lo que importa aquí es que
//   · el pago pase por los embudos de siempre (descuenta la bolsa) y SIN pasar por `solicitado` ni por un veredicto OCR;
//   · hasta el OCR inclusive NO se escriba nada (ni storage ni base) ante un rechazo;
//   · ningún mensaje de error lleve la placa ni el nombre del archivo.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const M = vi.hoisted(() => {
  class OcrNoDisponibleError extends Error { status = 503; }
  class SoatError extends Error { constructor(public status: number, message: string, public codigo?: string) { super(message); } }
  return {
    OcrNoDisponibleError, SoatError,
    // Colas de resultados de `select`: una para `db` y otra para `tx` (cada select consume la siguiente).
    selDb: [] as unknown[][], selTx: [] as unknown[][],
    txInserts: [] as { tabla: unknown; valores: Record<string, unknown> }[],
    txUpdates: [] as Record<string, unknown>[],
    transaction: vi.fn(),
    tramiteEnAlcance: vi.fn(), soatActualDelVin: vi.fn(), abrirFacturaCifrada: vi.fn(), facturaDuplicada: vi.fn(),
    extraerFacturaSoat: vi.fn(), extraerReciboCaja: vi.fn(), archivarFactura: vi.fn(), pagarEnTx: vi.fn(), auditEnTx: vi.fn(),
    modalidadVigente: vi.fn(), impuestoBloqueante: vi.fn(), archivar: vi.fn(), conciliar: vi.fn(),
    hashReciboYaCargado: vi.fn(), insertarSoporte: vi.fn(), registrarCambio: vi.fn(),
  };
});

/** Chain de drizzle mínimo: `select().from().leftJoin().where().limit().for()` resuelve a la siguiente fila de la cola. */
function chainDe(cola: unknown[][]) {
  const c: Record<string, unknown> = {};
  for (const m of ['from', 'leftJoin', 'innerJoin', 'where', 'limit', 'orderBy', 'for']) c[m] = () => c;
  c.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(cola.shift() ?? []).then(ok, ko);
  return c;
}
const tx = {
  execute: vi.fn(),
  select: () => chainDe(M.selTx),
  insert: (tabla: unknown) => ({
    values: (valores: Record<string, unknown>) => {
      M.txInserts.push({ tabla, valores });
      return Object.assign(Promise.resolve(), { returning: () => Promise.resolve([{ id: 'sop-1' }]) });
    },
  }),
  update: () => ({ set: (v: Record<string, unknown>) => { M.txUpdates.push(v); return { where: () => Promise.resolve() }; } }),
};

vi.mock('../../src/db/client.js', () => ({ db: { select: () => chainDe(M.selDb), transaction: M.transaction }, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/logger.js', () => ({ loggerFor: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) }));
vi.mock('../../src/shared/historial/estado-historial.js', () => ({ registrarCambio: M.registrarCambio }));
vi.mock('../../src/modules/flito-ocr/flito-ocr.service.js', () => ({
  extraerFacturaSoat: M.extraerFacturaSoat, extraerReciboCaja: M.extraerReciboCaja, OcrNoDisponibleError: M.OcrNoDisponibleError,
}));
vi.mock('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js', () => ({
  modalidadVigente: M.modalidadVigente, umbralPara: () => 0.8,
}));
vi.mock('../../src/modules/flito-soat/flito-soat-actual.js', () => ({ soatActualDelVin: M.soatActualDelVin }));
vi.mock('../../src/modules/flito-soat/flito-soat-censo.js', () => ({ TIPO_FACTURA_SOAT: 'factura_soat' }));
vi.mock('../../src/modules/flito-soat/flito-soat-factura-cifrada.js', () => ({ abrirFacturaCifrada: M.abrirFacturaCifrada }));
vi.mock('../../src/modules/flito-soat/flito-soat-factura-datos.js', () => ({
  archivarFactura: M.archivarFactura, facturaDuplicada: M.facturaDuplicada, docDe: (a: unknown) => a,
}));
vi.mock('../../src/modules/flito-soat/flito-soat-vigente.js', () => ({ SoatError: M.SoatError, auditEnTx: M.auditEnTx }));
vi.mock('../../src/modules/flito-soat/flito-soat.service.js', () => ({ pagarEnTx: M.pagarEnTx }));
vi.mock('../../src/modules/flito-impuestos/impuesto-por-vehiculo.js', () => ({
  anioGravableEnCurso: () => 2026, impuestoBloqueantePorVehiculo: M.impuestoBloqueante,
}));
vi.mock('../../src/modules/flito-impuestos/flito-recibos.service.js', () => ({
  archivar: M.archivar, conciliar: M.conciliar, hashReciboYaCargado: M.hashReciboYaCargado, insertarSoporte: M.insertarSoporte,
  remarcarConfiable: (e: unknown) => e,
}));
vi.mock('../../src/modules/flito-sync/flito-sync.service.js', () => ({ CLAVE_CANDADO_ARRANQUE: 'flito-arranque' }));
vi.mock('../../src/modules/flito-tramites/flito-tramites.alcance.js', () => ({ tramiteEnAlcance: M.tramiteEnAlcance }));
vi.mock('../../src/modules/flito-tramites/flito-tramites.service.js', () => ({ soatCtx: (c: unknown) => c, impuestoCtx: (c: unknown) => c }));

const {
  registrarSoatManual, registrarImpuestoManual, responderErrorRegistroManual, RegistroManualError, recibirArchivoManual,
  soatContradiceLlave, tipoRealDe,
} = await import('../../src/modules/flito-tramites/flito-tramites.registro-manual.js');
const { flitoSoat, flitoImpuestos, flitoTramites } = await import('../../src/db/schema.js');

const TRAMITE_ID = '11111111-1111-4111-8111-111111111111';
const SOAT_ID = '22222222-2222-4222-8222-222222222222';
const IMP_ID = '33333333-3333-4333-8333-333333333333';
const PLACA = 'ABC123';
const VIN = '9BWZZZ377VT004251';
const PDF = Buffer.from('%PDF-1.4 contenido de prueba');
const ctx = { userId: 7, username: 'ana', role: 'admin', alcance: { enlace: 'ninguno' } } as never;

const archivo = (buffer: Buffer = PDF) => ({ originalname: 'secreto-ABC123.pdf', mimetype: 'text/html', buffer, size: buffer.length });
const tramite = (o: Record<string, unknown> = {}) => ({
  id: TRAMITE_ID, idFlit: 'F-100', estado: 'activo', flitEstado: 'Entregado', vehiculoId: 5, vin: VIN, placa: PLACA,
  companiaId: 9, carpeta: 'carpeta-9', organismoCodigo: '25286', organismoEmparejado: '25286', soatId: null,
  soatAutogestionable: false, impuestosAutogestionable: false, diferenciaActiva: false, tolerancia: '1000', ...o,
});
const lectura = (valor: string | null, confianza = 0.95) => ({ valor, confianza, confiable: confianza >= 0.8 });

async function codigoDe(p: Promise<unknown>): Promise<{ status: number; codigo: string; message: string }> {
  try { await p; } catch (e) {
    if (e instanceof RegistroManualError) return { status: e.status, codigo: e.codigo, message: e.message };
    throw e;
  }
  throw new Error('se esperaba un RegistroManualError');
}

beforeEach(() => {
  vi.clearAllMocks();
  M.selDb.length = 0; M.selTx.length = 0; M.txInserts.length = 0; M.txUpdates.length = 0;
  M.transaction.mockImplementation(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx));
  M.tramiteEnAlcance.mockResolvedValue(true);
  M.soatActualDelVin.mockResolvedValue(null);
  M.abrirFacturaCifrada.mockImplementation(async (a: { buffer: Buffer; originalname: string; mimetype: string }) => ({ ...a, size: a.buffer.length }));
  M.facturaDuplicada.mockResolvedValue(false);
  M.extraerFacturaSoat.mockResolvedValue({ placa: lectura(PLACA), vin: lectura(VIN), valorTotal: lectura('500000') });
  M.archivarFactura.mockResolvedValue('storage/soat.pdf');
  M.pagarEnTx.mockResolvedValue(undefined);
  M.modalidadVigente.mockResolvedValue('requiere_gestion');
  M.impuestoBloqueante.mockResolvedValue(undefined);
  M.hashReciboYaCargado.mockResolvedValue(null);
  M.extraerReciboCaja.mockResolvedValue({ placa: lectura(PLACA), valorTotal: lectura('250000') });
  M.archivar.mockResolvedValue({ storageKey: 'storage/recibo.pdf', tamanoBytes: 10 });
  M.insertarSoporte.mockResolvedValue('sop-imp-1');
  M.conciliar.mockResolvedValue({ valorPagado: '250000', marcadoPorDiferencia: false });
});

describe('MIME real y llave del comprobante (funciones puras)', () => {
  it('detecta PDF, JPEG y PNG por su firma y rechaza todo lo demás (aunque el cliente diga application/pdf)', () => {
    expect(tipoRealDe(PDF)).toBe('application/pdf');
    expect(tipoRealDe(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg');
    expect(tipoRealDe(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(tipoRealDe(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(tipoRealDe(Buffer.alloc(0))).toBeNull();
  });

  it('soatContradiceLlave: cruza por placa O por VIN → no contradice; sin llave legible → no contradice; llave firme distinta → contradice', () => {
    const esp = { vin: VIN, placa: PLACA };
    expect(soatContradiceLlave({ placa: lectura('abc-123') } as never, esp, 0.8)).toBe(false); // normaliza
    expect(soatContradiceLlave({ placa: lectura('ZZZ999'), vin: lectura(VIN) } as never, esp, 0.8)).toBe(false); // VIN cruza
    expect(soatContradiceLlave({} as never, esp, 0.8)).toBe(false); // SIN_LLAVE_DE_CRUCE se acepta
    expect(soatContradiceLlave({ placa: lectura('ZZZ999', 0.3) } as never, esp, 0.8)).toBe(false); // lectura dudosa no basta para rechazar
    expect(soatContradiceLlave({ placa: lectura('ZZZ999') } as never, esp, 0.8)).toBe(true);
  });
});

describe('registrarSoatManual', () => {
  it('camino feliz: sin SOAT previo lo crea pendiente, guarda la factura y lo paga por `pagarEnTx` (descuenta la bolsa); no pide veredicto OCR', async () => {
    M.selDb.push([tramite()]);
    const r = await registrarSoatManual(TRAMITE_ID, archivo(), ctx);

    expect(r).toMatchObject({ concepto: 'soat', tramiteId: TRAMITE_ID, estado: 'pagado', soporteId: 'sop-1' });
    expect(r.registroId).toMatch(/^[0-9a-f-]{36}$/);
    const soat = M.txInserts.find((i) => i.tabla === flitoSoat)!.valores;
    expect(soat).toMatchObject({ estado: 'pendiente', vin: VIN, companiaId: 9, tramiteOrigenId: TRAMITE_ID, proveedorSoatId: null });
    expect(M.txUpdates).toContainEqual(expect.objectContaining({ soatId: r.registroId })); // vínculo trámite → soat
    // El archivo se archiva ANTES de la tx y se guarda con el MIME REAL, no el que dijo el cliente.
    expect(M.archivarFactura).toHaveBeenCalledOnce();
    expect(M.abrirFacturaCifrada).toHaveBeenCalledWith(expect.objectContaining({ mimetype: 'application/pdf' }));
    const soporte = M.txInserts.find((i) => i.tabla !== flitoSoat && i.tabla !== flitoTramites)!.valores;
    expect(soporte).toMatchObject({ soatId: r.registroId, contentType: 'application/pdf', storageKey: 'storage/soat.pdf', subidoPorId: 7 });
    expect(M.pagarEnTx).toHaveBeenCalledWith(tx, r.registroId, VIN, 'pendiente', expect.anything(), ctx, 'sop-1');
    expect(M.auditEnTx).toHaveBeenCalledWith(tx, ctx, r.registroId, expect.stringContaining('Registro manual de contingencia'));
    expect(tx.execute).toHaveBeenCalledOnce(); // candado compartido del arranque
  });

  it('toma el SOAT `pendiente` que ya existe (RN-01, uno por VIN): no inserta otro y lo paga', async () => {
    M.selDb.push([tramite({ soatId: SOAT_ID })]);
    M.soatActualDelVin.mockResolvedValue({ id: SOAT_ID, estado: 'pendiente' });
    M.selTx.push([{ estado: 'pendiente' }]);
    const r = await registrarSoatManual(TRAMITE_ID, archivo(), ctx);
    expect(r.registroId).toBe(SOAT_ID);
    expect(M.txInserts.some((i) => i.tabla === flitoSoat)).toBe(false);
    expect(M.pagarEnTx).toHaveBeenCalledWith(tx, SOAT_ID, VIN, 'pendiente', expect.anything(), ctx, 'sop-1');
  });

  it('SOAT sin llave legible (con valor) en el comprobante: se ACEPTA (OCR best-effort, sin compuerta de veredicto)', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockResolvedValue({ valorTotal: lectura('500000') }); // sin placa ni VIN legibles, pero con valor
    await expect(registrarSoatManual(TRAMITE_ID, archivo(), ctx)).resolves.toMatchObject({ estado: 'pagado' });
    expect(M.pagarEnTx).toHaveBeenCalledOnce();
  });

  it.each(['Asignado', 'Entregado', 'Aprobado', ' aprobado '])('trámite vigente en «%s» admite el registro', async (flitEstado) => {
    M.selDb.push([tramite({ flitEstado })]);
    await expect(registrarSoatManual(TRAMITE_ID, archivo(), ctx)).resolves.toMatchObject({ estado: 'pagado' });
  });

  it.each([['rechazado', 'activo'], [null, 'activo'], ['Entregado', 'anulado']])(
    'flitEstado %s con trámite %s → 409 estado_no_permitido, sin OCR ni escritura', async (flitEstado, estado) => {
      M.selDb.push([tramite({ flitEstado, estado })]);
      expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'estado_no_permitido' });
      expect(M.extraerFacturaSoat).not.toHaveBeenCalled();
      expect(M.archivarFactura).not.toHaveBeenCalled();
      expect(M.transaction).not.toHaveBeenCalled();
    });

  it('404 no_encontrado si el trámite está fuera del alcance del usuario (sin consultar nada más)', async () => {
    M.tramiteEnAlcance.mockResolvedValue(false);
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 404, codigo: 'no_encontrado' });
    expect(M.extraerFacturaSoat).not.toHaveBeenCalled();
  });

  it('409 no_emparejado (sin empresa o secretaría no emparejada) y 409 autogestionado', async () => {
    M.selDb.push([tramite({ companiaId: null })]);
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'no_emparejado' });
    M.selDb.push([tramite({ organismoEmparejado: null })]);
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'no_emparejado' });
    M.selDb.push([tramite({ soatAutogestionable: true })]);
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'autogestionado' });
  });

  it('409 ya_registrado si el SOAT del VIN existe y no está pendiente; no gasta OCR ni storage', async () => {
    M.selDb.push([tramite()]);
    M.soatActualDelVin.mockResolvedValue({ id: SOAT_ID, estado: 'pagado' });
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'ya_registrado' });
    expect(M.extraerFacturaSoat).not.toHaveBeenCalled();
    expect(M.archivarFactura).not.toHaveBeenCalled();
  });

  it('carrera: si dentro de la tx el SOAT del VIN ya no es el esperado → 409 ya_registrado, sin pagar', async () => {
    M.selDb.push([tramite()]);
    M.soatActualDelVin.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: SOAT_ID, estado: 'pendiente' });
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'ya_registrado' });
    expect(M.pagarEnTx).not.toHaveBeenCalled();
  });

  it('409 duplicado por hash, antes del OCR', async () => {
    M.selDb.push([tramite()]);
    M.facturaDuplicada.mockResolvedValue(true);
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'duplicado' });
    expect(M.extraerFacturaSoat).not.toHaveBeenCalled();
  });

  it('422 comprobante_otro_vehiculo si lo leído contradice la llave; no archiva nada y el mensaje no repite placa ni archivo', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockResolvedValue({ placa: lectura('ZZZ999'), vin: lectura('1HGCM82633A004352') });
    const e = await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx));
    expect(e).toMatchObject({ status: 422, codigo: 'comprobante_otro_vehiculo' });
    expect(e.message).not.toMatch(/ZZZ999|ABC123|secreto/);
    expect(M.archivarFactura).not.toHaveBeenCalled();
    expect(M.transaction).not.toHaveBeenCalled();
  });

  it.each([['null', null], ['vacío', ''], ['cero', '0'], ['cero con decimales', '0.00'], ['negativo', '-5'], ['no numérico', 'abc']])(
    'SOAT con valor total %s en el OCR → 422 comprobante_sin_valor: no archiva, no abre transacción ni paga (la bolsa no se descontaría)', async (_n, valor) => {
      M.selDb.push([tramite()]);
      M.extraerFacturaSoat.mockResolvedValue({ placa: lectura(PLACA), vin: lectura(VIN), valorTotal: lectura(valor) });
      const e = await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx));
      expect(e).toMatchObject({ status: 422, codigo: 'comprobante_sin_valor' });
      expect(e.message).not.toMatch(/ABC123|secreto|9BWZZZ/);
      expect(M.archivarFactura).not.toHaveBeenCalled();
      expect(M.transaction).not.toHaveBeenCalled();
      expect(M.pagarEnTx).not.toHaveBeenCalled();
    });

  it('SOAT sin el campo valorTotal en la lectura → 422 comprobante_sin_valor sin escribir nada', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockResolvedValue({ placa: lectura(PLACA), vin: lectura(VIN) });
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 422, codigo: 'comprobante_sin_valor' });
    expect(M.archivarFactura).not.toHaveBeenCalled();
    expect(M.transaction).not.toHaveBeenCalled();
  });

  it('SOAT con valor presente pero de confianza BAJA (>0) SÍ pasa y se paga (best-effort, sin compuerta de confianza)', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockResolvedValue({ placa: lectura(PLACA), vin: lectura(VIN), valorTotal: lectura('500000', 0.1) });
    await expect(registrarSoatManual(TRAMITE_ID, archivo(), ctx)).resolves.toMatchObject({ estado: 'pagado' });
    expect(M.pagarEnTx).toHaveBeenCalledOnce();
  });

  it('el chequeo de otro vehículo va ANTES que el de valor: comprobante ajeno y sin valor → comprobante_otro_vehiculo', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockResolvedValue({ placa: lectura('ZZZ999'), vin: lectura('1HGCM82633A004352') });
    expect(await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 422, codigo: 'comprobante_otro_vehiculo' });
  });

  it('OCR caído → no se escribe NADA (ni storage ni tx) y el manejador responde 503 ocr_no_disponible', async () => {
    M.selDb.push([tramite()]);
    M.extraerFacturaSoat.mockRejectedValue(new M.OcrNoDisponibleError('caído'));
    const falla = await registrarSoatManual(TRAMITE_ID, archivo(), ctx).catch((e: unknown) => e);
    expect(M.archivarFactura).not.toHaveBeenCalled();
    expect(M.transaction).not.toHaveBeenCalled();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    expect(responderErrorRegistroManual(res as never, falla)).toBe(true);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ codigo: 'ocr_no_disponible' }));
  });

  it('400 archivo_invalido si los bytes no son PDF/JPEG/PNG (aunque el cliente diga otra cosa); no consulta nada', async () => {
    const e = await codigoDe(registrarSoatManual(TRAMITE_ID, archivo(Buffer.from('<html>')), ctx));
    expect(e).toMatchObject({ status: 400, codigo: 'archivo_invalido' });
    expect(e.message).not.toMatch(/secreto|ABC123/);
    expect(M.tramiteEnAlcance).not.toHaveBeenCalled();
  });
});

describe('registrarImpuestoManual', () => {
  const base = { id: IMP_ID, estado: 'pendiente', valorLiquidado: '240000', liquidadoEn: null };

  it('camino feliz: crea el impuesto pendiente y lo paga por `conciliar` (descuenta la bolsa) SIN exigir liquidación', async () => {
    M.selDb.push([tramite()], []); // trámite; sin impuesto previo
    M.selTx.push([]); // dentro de la tx: sigue sin haber impuesto
    const r = await registrarImpuestoManual(TRAMITE_ID, archivo(), ctx);

    expect(r).toMatchObject({ concepto: 'impuesto', tramiteId: TRAMITE_ID, estado: 'pagado', soporteId: 'sop-imp-1' });
    const imp = M.txInserts.find((i) => i.tabla === flitoImpuestos)!.valores;
    expect(imp).toMatchObject({ estado: 'pendiente', tramiteId: TRAMITE_ID, companiaId: 9, organismoCodigo: '25286', modalidadAplicada: 'requiere_gestion' });
    const cand = M.conciliar.mock.calls[0][1];
    expect(cand).toMatchObject({ impuestoId: r.registroId, estado: 'pendiente', liquidadoEn: null, placa: PLACA, tramiteIdFlit: 'F-100' });
    expect(M.conciliar).toHaveBeenCalledWith(tx, cand, expect.anything(), 'sop-imp-1', ctx, expect.any(Date));
    expect(M.insertarSoporte).toHaveBeenCalledWith(tx, r.registroId, expect.anything(), 'recibo_caja_impuesto', ctx, { storageKey: 'storage/recibo.pdf', tamanoBytes: 10 }, expect.any(String));
    expect(M.archivar).toHaveBeenCalledOnce();
  });

  it('toma el impuesto `pendiente` del trámite: no inserta otro, conserva su valor liquidado y lo concilia', async () => {
    M.selDb.push([tramite()], [base]);
    M.selTx.push([{ estado: 'pendiente' }]);
    const r = await registrarImpuestoManual(TRAMITE_ID, archivo(), ctx);
    expect(r.registroId).toBe(IMP_ID);
    expect(M.txInserts.some((i) => i.tabla === flitoImpuestos)).toBe(false);
    expect(M.conciliar.mock.calls[0][1]).toMatchObject({ impuestoId: IMP_ID, valorLiquidado: '240000' });
    expect(M.impuestoBloqueante).not.toHaveBeenCalled(); // con registro propio no hay nada que bloquear
  });

  it('409 ya_registrado si el impuesto del trámite no está pendiente; sin OCR ni storage', async () => {
    M.selDb.push([tramite()], [{ ...base, estado: 'solicitado' }]);
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'ya_registrado' });
    expect(M.extraerReciboCaja).not.toHaveBeenCalled();
    expect(M.archivar).not.toHaveBeenCalled();
  });

  it('409 autogestionado cuando la compañía o la modalidad del organismo lo autogestionan', async () => {
    M.selDb.push([tramite({ impuestosAutogestionable: true })]);
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'autogestionado' });
    M.selDb.push([tramite()]);
    M.modalidadVigente.mockResolvedValue('autogestionado');
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'autogestionado' });
  });

  it('409 impuesto_vehiculo_anio si otro trámite del mismo vehículo ya tiene el impuesto del año', async () => {
    M.selDb.push([tramite()], []);
    M.impuestoBloqueante.mockResolvedValue({ id: 'otro', estado: 'pagado', tramiteId: 'otro-tramite' });
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'impuesto_vehiculo_anio' });
    expect(M.impuestoBloqueante).toHaveBeenCalledWith(expect.anything(), 5, 2026, TRAMITE_ID);
    expect(M.archivar).not.toHaveBeenCalled();
  });

  it('409 duplicado por hash, antes del OCR', async () => {
    M.selDb.push([tramite()], []);
    M.hashReciboYaCargado.mockResolvedValue('otro-impuesto');
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 409, codigo: 'duplicado' });
    expect(M.extraerReciboCaja).not.toHaveBeenCalled();
  });

  it('422 si la placa leída CON confianza es distinta; con la placa dudosa o ausente se acepta', async () => {
    M.selDb.push([tramite()], []);
    M.extraerReciboCaja.mockResolvedValue({ placa: lectura('ZZZ999'), valorTotal: lectura('1') });
    const e = await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx));
    expect(e).toMatchObject({ status: 422, codigo: 'comprobante_otro_vehiculo' });
    expect(e.message).not.toMatch(/ZZZ999|ABC123/);
    expect(M.archivar).not.toHaveBeenCalled();

    M.selDb.push([tramite()], []);
    M.selTx.push([]);
    M.extraerReciboCaja.mockResolvedValue({ placa: lectura('ZZZ999', 0.2), valorTotal: lectura('250000') });
    await expect(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx)).resolves.toMatchObject({ estado: 'pagado' });
  });

  it.each([['null', null], ['vacío', ''], ['cero', '0'], ['negativo', '-5']])(
    'impuesto con valor total %s en el OCR → 422 comprobante_sin_valor: no archiva, no abre transacción ni concilia', async (_n, valor) => {
      M.selDb.push([tramite()], []);
      M.extraerReciboCaja.mockResolvedValue({ placa: lectura(PLACA), valorTotal: lectura(valor) });
      const e = await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx));
      expect(e).toMatchObject({ status: 422, codigo: 'comprobante_sin_valor' });
      expect(e.message).not.toMatch(/ABC123|secreto/);
      expect(M.archivar).not.toHaveBeenCalled();
      expect(M.transaction).not.toHaveBeenCalled();
      expect(M.conciliar).not.toHaveBeenCalled();
    });

  it('impuesto sin el campo valorTotal en la lectura → 422 comprobante_sin_valor sin escribir nada', async () => {
    M.selDb.push([tramite()], []);
    M.extraerReciboCaja.mockResolvedValue({ placa: lectura(PLACA) });
    expect(await codigoDe(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx))).toMatchObject({ status: 422, codigo: 'comprobante_sin_valor' });
    expect(M.archivar).not.toHaveBeenCalled();
    expect(M.transaction).not.toHaveBeenCalled();
  });

  it('impuesto con valor presente pero de confianza BAJA (>0) SÍ pasa y se concilia (best-effort)', async () => {
    M.selDb.push([tramite()], []);
    M.selTx.push([]);
    M.extraerReciboCaja.mockResolvedValue({ placa: lectura(PLACA), valorTotal: lectura('250000', 0.1) });
    await expect(registrarImpuestoManual(TRAMITE_ID, archivo(), ctx)).resolves.toMatchObject({ estado: 'pagado' });
    expect(M.conciliar).toHaveBeenCalledOnce();
  });

  it('OCR caído → nada escrito (ni storage ni tx) y 503 ocr_no_disponible por el manejador', async () => {
    M.selDb.push([tramite()], []);
    M.extraerReciboCaja.mockRejectedValue(new M.OcrNoDisponibleError('caído'));
    const falla = await registrarImpuestoManual(TRAMITE_ID, archivo(), ctx).catch((e: unknown) => e);
    expect(M.archivar).not.toHaveBeenCalled();
    expect(M.transaction).not.toHaveBeenCalled();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    expect(responderErrorRegistroManual(res as never, falla)).toBe(true);
    expect(res.status).toHaveBeenCalledWith(503);
  });
});

describe('responderErrorRegistroManual y multer', () => {
  it('traduce RegistroManualError a { error, codigo } y los SoatError de PDF cifrado con su propio codigo; lo desconocido no lo toca', () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    expect(responderErrorRegistroManual(res as never, new RegistroManualError(409, 'duplicado', 'x'))).toBe(true);
    expect(res.json).toHaveBeenLastCalledWith({ error: 'x', codigo: 'duplicado' });
    expect(responderErrorRegistroManual(res as never, new M.SoatError(422, 'clave', 'PDF_CIFRADO'))).toBe(true);
    expect(res.json).toHaveBeenLastCalledWith({ error: 'clave', codigo: 'PDF_CIFRADO' });
    expect(responderErrorRegistroManual(res as never, new Error('boom'))).toBe(false);
  });

  it('multer: tipo declarado no permitido y archivo ausente/extra → 400 archivo_invalido sin eco del nombre; PDF pasa', async () => {
    const app = express();
    app.post('/x', recibirArchivoManual, (req, res) => { res.json({ conArchivo: !!req.file }); });
    const malo = await request(app).post('/x').attach('archivo', Buffer.from('<html>'), { filename: 'secreto.html', contentType: 'text/html' });
    expect(malo.status).toBe(400);
    expect(malo.body).toMatchObject({ codigo: 'archivo_invalido' });
    expect(JSON.stringify(malo.body)).not.toMatch(/secreto|text\/html/);
    const extra = await request(app).post('/x').attach('archivo', PDF, { filename: 'a.pdf', contentType: 'application/pdf' }).attach('otro', PDF, { filename: 'b.pdf', contentType: 'application/pdf' });
    expect(extra.status).toBe(400);
    const bueno = await request(app).post('/x').attach('archivo', PDF, { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(bueno.status).toBe(200);
    expect(bueno.body).toEqual({ conArchivo: true });
  });
});
