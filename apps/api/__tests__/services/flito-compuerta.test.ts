// FLITO Compuerta (Fase 5 P2). Verifica la tabla de verdad del §10 en decidir() (puro): SOAT resuelto
// = pagado o compañía autogestiona; Impuestos resuelto = pagado o no_aplica; RETENIDO NO resuelve
// (CA-13); habilitado exige estado Asignado; valores null-vs-cero. drizzle mockeado.
// Épica #14782 (ADR-0057): «Entregar» (entregar(), sus rutas y la escritura en FLIT) se retiró; la entrada al lote
// para FLIT 2 (`motivoLote`/`elegibleParaLote`) se prueba en flito-lotes.elegibilidad.test.ts.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../helpers/db.js';
import { EstadoImpuesto, EstadoSoat, EstadoTramiteFlito } from '@operaciones/shared-types';

const selectMock = vi.fn();
const insertMock = vi.fn();
const updateMock = vi.fn();
const transactionMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: transactionMock, execute: vi.fn() },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { decidir, registrarHabilitaciones, motivoLote, elegibleParaLote } = await import('../../src/modules/flito-compuerta/flito-compuerta.service.js');

beforeEach(() => {
  selectMock.mockReset(); insertMock.mockReset(); updateMock.mockReset(); transactionMock.mockReset();
  transactionMock.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) => cb({
    update: () => ({ set: () => ({ where: () => Promise.resolve([]) }) }),
    insert: () => ({ values: () => Promise.resolve([]) }),
  }));
});

// Fila base: SOAT pagado + impuesto pagado + trámite asignado ⇒ habilitado.
const filaOk = () => ({
  tramiteId: 't1', idFlit: 'F1', estadoTramite: EstadoTramiteFlito.ASIGNADO, placa: 'QTQ100', companiaNombre: 'ACME',
  soatAutogestionable: false, impuestosAutogestionable: false,
  soatEstado: EstadoSoat.PAGADO, soatValorPagado: '250000', soatExtraccion: null,
  impuestoEstado: EstadoImpuesto.PAGADO, impuestoValorPagado: '634900', impuestoMarcadoPorDiferencia: false, impuestoExtraccion: null,
});

// ───────────────────────────── decidir — tabla del §10 ──────────────────────

describe('decidir — SOAT resuelto', () => {
  it('SOAT pagado resuelve', () => {
    expect(decidir(filaOk()).soatResuelto).toBe(true);
  });
  it('compañía que autogestiona SOAT resuelve aunque no haya registro', () => {
    const v = decidir({ ...filaOk(), soatAutogestionable: true, soatEstado: null, soatValorPagado: null });
    expect(v.soatResuelto).toBe(true);
    expect(v.soatDetalle).toMatch(/autogestiona/i);
  });
  it('un SOAT desbloqueado a mano SÍ hay que resolverlo, aunque la compañía autogestione', () => {
    // El desbloqueo excepcional (HU #10980) crea el registro justamente para gestionarlo. Si la
    // compuerta lo diera por resuelto por la bandera del cliente, abriría sin el soporte pedido.
    const v = decidir({
      ...filaOk(), soatAutogestionable: true, soatExcepcion: true,
      soatEstado: EstadoSoat.SOLICITADO, soatValorPagado: null,
    });
    expect(v.soatResuelto).toBe(false);
    expect(v.soatDetalle).not.toMatch(/autogestiona/i);
  });
  it('desbloqueado y ya pagado sí resuelve', () => {
    const v = decidir({ ...filaOk(), soatAutogestionable: true, soatExcepcion: true });
    expect(v.soatResuelto).toBe(true);
  });
  it('sin registro de SOAT y sin autogestión → no resuelve', () => {
    expect(decidir({ ...filaOk(), soatEstado: null, soatValorPagado: null }).soatResuelto).toBe(false);
  });
  it('SOAT solicitado (no pagado) → no resuelve', () => {
    expect(decidir({ ...filaOk(), soatEstado: EstadoSoat.SOLICITADO }).soatResuelto).toBe(false);
  });
});

describe('decidir — Impuestos resueltos', () => {
  it('impuesto pagado resuelve', () => {
    expect(decidir(filaOk()).impuestosResueltos).toBe(true);
  });
  it('sin registro de impuesto (exento por autogestión) → resuelve', () => {
    expect(decidir({ ...filaOk(), impuestoEstado: null, impuestoValorPagado: null }).impuestosResueltos).toBe(true);
  });
  it('impuesto con registro no pagado (solicitado) NO resuelve', () => {
    const v = decidir({ ...filaOk(), impuestoEstado: EstadoImpuesto.SOLICITADO, impuestoValorPagado: null });
    expect(v.impuestosResueltos).toBe(false);
    expect(v.impuestosDetalle).toMatch(/solicitado/i);
  });
  it('pagado marcado por diferencia igual resuelve, con detalle', () => {
    const v = decidir({ ...filaOk(), impuestoMarcadoPorDiferencia: true });
    expect(v.impuestosResueltos).toBe(true);
    expect(v.impuestosDetalle).toMatch(/diferencia/i);
  });
});

// Épica #14713 (ADR-0056, decisión 1 del humano): un `pendiente` que «No aplica» cuenta como RESUELTO;
// `verificar` y `sin_factura` no. La condición la da la función pura sobre los campos de la fila.
describe('decidir — condición del impuesto (Épica #14713)', () => {
  const pendiente = (over: Record<string, unknown>) => ({
    ...filaOk(), impuestoEstado: EstadoImpuesto.PENDIENTE, impuestoValorPagado: null,
    tipoServicio: 'Particular', cilindraje: null, claseEnListaBlanca: false, facturaVentaFlitId: 'FV-1', ...over,
  });
  it('moto de 125 cc o menos → resuelto, detalle «No aplica: moto de 125 cc o menos»', () => {
    const v = decidir(pendiente({ claseEnListaBlanca: true, cilindraje: '110' }));
    expect(v.impuestosResueltos).toBe(true);
    expect(v.impuestosDetalle).toBe('No aplica: moto de 125 cc o menos');
    expect(v.habilitado).toBe(true);
    expect(v.valorImpuesto).toBeNull();
  });
  it('servicio público SIN factura → resuelto (la precedencia gana a sin_factura)', () => {
    const v = decidir(pendiente({ tipoServicio: 'Servicio Público', facturaVentaFlitId: null }));
    expect(v.impuestosResueltos).toBe(true);
    expect(v.impuestosDetalle).toBe('No aplica: servicio público');
  });
  it('verificar (moto sin cilindraje) NO resuelve', () => {
    const v = decidir(pendiente({ claseEnListaBlanca: true, cilindraje: '0' }));
    expect(v.impuestosResueltos).toBe(false);
    expect(v.impuestosDetalle).toMatch(/pendiente/);
  });
  it('sin factura NO resuelve', () => {
    expect(decidir(pendiente({ facturaVentaFlitId: null })).impuestosResueltos).toBe(false);
  });
  it('habilitado (moto de 200 cc con factura) NO resuelve: hay que pagarlo', () => {
    expect(decidir(pendiente({ claseEnListaBlanca: true, cilindraje: '200' })).impuestosResueltos).toBe(false);
  });
  it('solo con `pendiente`: un `solicitado` de servicio público sigue sin resolver (no se reinterpreta)', () => {
    const v = decidir(pendiente({ impuestoEstado: EstadoImpuesto.SOLICITADO, tipoServicio: 'Público' }));
    expect(v.impuestosResueltos).toBe(false);
  });
});

describe('decidir — habilitado y valores', () => {
  it('resuelto+resuelto+asignado ⇒ habilitado', () => {
    expect(decidir(filaOk()).habilitado).toBe(true);
  });
  it('trámite ya entregado nunca habilita, aunque todo esté resuelto', () => {
    expect(decidir({ ...filaOk(), estadoTramite: EstadoTramiteFlito.ENTREGADO }).habilitado).toBe(false);
  });
  it('B4 (AC6) — trámite en Aprobado NO habilita Entrega, aunque todo esté resuelto: la compuerta sigue solo en Asignado', () => {
    // Control en la MISMA fila base: con Asignado sí habilita. Así el `false` de Aprobado no sale de que
    // `filaOk()` ya esté mal armada.
    expect(decidir(filaOk()).habilitado).toBe(true);
    expect(decidir({ ...filaOk(), estadoTramite: EstadoTramiteFlito.APROBADO }).habilitado).toBe(false);
  });
  it('valores solo si hubo pago; null (no cero) para exento/no pagado', () => {
    const v = decidir({ ...filaOk(), soatAutogestionable: true, soatEstado: null, soatValorPagado: null, impuestoEstado: null, impuestoValorPagado: null });
    expect(v.valorSoat).toBeNull();
    expect(v.valorImpuesto).toBeNull();
  });
  it('valores numéricos cuando se pagó', () => {
    const v = decidir(filaOk());
    expect(v.valorSoat).toBe(250000);
    expect(v.valorImpuesto).toBe(634900);
  });
});

// ─────────────────── registrarHabilitaciones — llamada directa (§4.4) ───────

describe('registrarHabilitaciones — deja constancia solo de los habilitados (actor sistema)', () => {
  it('escribe audit para el trámite habilitado', async () => {
    selectMock.mockReturnValueOnce(chain([filaOk()]));
    const insertValues = vi.fn().mockResolvedValue([]);
    const exec = { insert: () => ({ values: insertValues }) } as never;
    await registrarHabilitaciones({ tramiteId: 't1' }, exec);
    expect(insertValues).toHaveBeenCalledOnce();
    expect(insertValues.mock.calls[0][0]).toMatchObject({ userId: null, userEmail: 'sistema', resource: 'flito_tramite' });
  });

  it('no escribe nada si el trámite no queda habilitado', async () => {
    selectMock.mockReturnValueOnce(chain([{ ...filaOk(), impuestoEstado: EstadoImpuesto.SOLICITADO }]));
    const insertValues = vi.fn().mockResolvedValue([]);
    const exec = { insert: () => ({ values: insertValues }) } as never;
    await registrarHabilitaciones({ tramiteId: 't1' }, exec);
    expect(insertValues).not.toHaveBeenCalled();
  });

  it('carga vacía no consulta ni escribe', async () => {
    await registrarHabilitaciones({});
    expect(selectMock).not.toHaveBeenCalled();
  });
});

// ─────────────── Bug #15143 — entrada al lote: solicitado basta, decidir() sigue en «pagado» ───────────────

describe('Bug #15143 — elegibleParaLote() vs decidir()', () => {
  const lote = (o: Record<string, unknown>) => ({
    ...filaOk(), companiaId: 1, idFlit2: 'g', flitEstado: 'Asignado', retenido: false,
    soatRegistroId: 's', impuestoRegistroId: 'i', ...o,
  });

  it('SOAT e impuesto solicitados: entran al lote aunque decidir() no los dé por resueltos', () => {
    const f = lote({ soatEstado: EstadoSoat.SOLICITADO, impuestoEstado: EstadoImpuesto.SOLICITADO });
    expect(motivoLote(f)).toBe('elegible');
    expect(elegibleParaLote(f)).toBe(true);
    expect(decidir(f).habilitado).toBe(false); // semáforo y `listoParaEntregar` de la bandeja siguen siendo «pagado»
  });

  it('pagado sigue entrando al lote', () => {
    expect(elegibleParaLote(lote({}))).toBe(true);
  });

  it('SOAT solicitado e impuesto pendiente (FLITO gestiona ambos): no entra, falta solicitar el impuesto', () => {
    const f = lote({ soatEstado: EstadoSoat.SOLICITADO, impuestoEstado: EstadoImpuesto.PENDIENTE, tipoServicio: 'Particular', facturaVentaFlitId: 'FV' });
    expect(motivoLote(f)).toBe('impuesto_pendiente');
    expect(elegibleParaLote(f)).toBe(false);
  });

  it('un trámite no asignado no entra aunque sus conceptos estén solicitados', () => {
    const f = lote({ soatEstado: EstadoSoat.SOLICITADO, impuestoEstado: null, estadoTramite: EstadoTramiteFlito.ENTREGADO });
    expect(elegibleParaLote(f)).toBe(false);
  });
});
