// Épica #14782 (ADR-0057 §1, R1) — Regla de entrada al lote «entregado» para FLIT 2: `motivoLote()`/`elegibleParaLote()`
// (TS, junto a `decidir()`) y su espejo SQL `MOTIVO_LOTE` (`flito-lotes.elegibilidad.ts`).
//   · Unidad (siempre): la precedencia del motivo, rama por rama.
//   · Paridad (Postgres real, con TEST_DATABASE_URL): cada rama de §1 sembrada en una transacción que se revierte; el
//     motivo SQL y el TS deben coincidir trámite a trámite.
import { describe, it, expect, vi } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { abrirBase, enTx, URL_BASE } from '../helpers/base-en-tx.js';
import {
  actual, compania, dbProxy, drizzleSobre, impuesto, loteManual, organismo, soat, SQL_0339, tramite, tramiteListo, type TramiteFx,
} from '../helpers/lotes-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => ({ db: (await import('../helpers/lotes-fixtures.js')).dbProxy, getPoolStats: vi.fn() }));

const { motivoLote, elegibleParaLote, tieneConceptoFlito, proyeccionCompuerta } = await import('../../src/modules/flito-compuerta/flito-compuerta.service.js');
const { MOTIVO_LOTE, EN_LOTE_ABIERTO } = await import('../../src/modules/flito-lotes/flito-lotes.elegibilidad.js');
const schema = await import('../../src/db/schema.js');
void dbProxy;

type Fila = Parameters<typeof motivoLote>[0];
const BASE: Fila = {
  tramiteId: 't', idFlit: 'R-1', estadoTramite: 'asignado', placa: null, companiaNombre: 'C', companiaId: 1,
  soatAutogestionable: false, impuestosAutogestionable: false, soatEstado: 'pagado', soatExcepcion: false, soatValorPagado: null,
  soatExtraccion: null, impuestoEstado: null, impuestoValorPagado: null, impuestoMarcadoPorDiferencia: null, impuestoExtraccion: null,
  soatRegistroId: 's', impuestoRegistroId: null, idFlit2: 'g', flitEstado: 'Asignado', retenido: false,
};
const f = (o: Partial<Fila>): Fila => ({ ...BASE, ...o });

describe('motivoLote() — precedencia fija (RN-LOT-02)', () => {
  it.each<[string, Partial<Fila>, string]>([
    ['listo: SOAT pagado, sin impuesto', {}, 'elegible'],
    ['FLIT 1 (sin id_flit2) gana a todo', { idFlit2: null, estadoTramite: 'entregado', retenido: true }, 'no_flit2'],
    ['estado FLITO ≠ asignado', { estadoTramite: 'entregado' }, 'no_asignado'],
    ['retenido', { retenido: true }, 'no_asignado'],
    ['R1: FLIT 2 en Preparado aunque FLITO diga asignado', { flitEstado: 'Preparado' }, 'flit2_no_asignado'],
    ['R1: flit_estado nulo', { flitEstado: null }, 'flit2_no_asignado'],
    ['«  asignado » con espacios y minúsculas sí cuenta', { flitEstado: '  asignado ' }, 'elegible'],
    ['ya en otro lote abierto (antes que conceptos)', { enLoteAbierto: true, soatEstado: 'pendiente' }, 'en_lote_abierto'],
    ['sin compañía', { companiaId: null }, 'sin_concepto_flito'],
    ['autogestión pura sin conceptos', { soatAutogestionable: true, impuestosAutogestionable: true, soatRegistroId: null, soatEstado: null }, 'sin_concepto_flito'],
    ['SOAT de compañía autogestionada SIN excepción no es concepto', { soatAutogestionable: true, soatExcepcion: false }, 'sin_concepto_flito'],
    ['SOAT con excepción pagado', { soatAutogestionable: true, soatExcepcion: true }, 'elegible'],
    ['SOAT con excepción pendiente', { soatAutogestionable: true, soatExcepcion: true, soatEstado: 'pendiente' }, 'soat_pendiente'],
    ['SOAT pendiente', { soatEstado: 'pendiente' }, 'soat_pendiente'],
    // Bug #15143: basta con «solicitado» en los conceptos que FLITO gestiona.
    ['(d) SOAT pagado sigue siendo elegible', { soatEstado: 'pagado' }, 'elegible'],
    ['(a) SOAT e impuesto solicitados → elegible', { soatEstado: 'solicitado', impuestoRegistroId: 'i', impuestoEstado: 'solicitado' }, 'elegible'],
    ['(a2) SOAT solicitado e impuesto pagado → elegible', { soatEstado: 'solicitado', impuestoRegistroId: 'i', impuestoEstado: 'pagado' }, 'elegible'],
    ['(b) SOAT solicitado e impuesto pendiente (gestiona ambos) → impuesto_pendiente', { soatEstado: 'solicitado', impuestoRegistroId: 'i', impuestoEstado: 'pendiente', tipoServicio: 'Particular', facturaVentaFlitId: null }, 'impuesto_pendiente'],
    ['(b2) impuesto solicitado y SOAT pendiente (gestiona ambos) → soat_pendiente', { soatEstado: 'pendiente', impuestoRegistroId: 'i', impuestoEstado: 'solicitado' }, 'soat_pendiente'],
    ['(c) gestiona solo SOAT y está solicitado → elegible (sin fila de impuesto)', { soatEstado: 'solicitado' }, 'elegible'],
    ['(c2) gestiona solo impuesto (SOAT autogestionado) y está solicitado → elegible', { soatAutogestionable: true, soatRegistroId: null, soatEstado: null, impuestoRegistroId: 'i', impuestoEstado: 'solicitado' }, 'elegible'],
    ['(e) SOAT con_novedad → soat_pendiente', { soatEstado: 'con_novedad' }, 'soat_pendiente'],
    ['(e2) impuesto con_novedad con SOAT solicitado → impuesto_pendiente', { soatEstado: 'solicitado', impuestoRegistroId: 'i', impuestoEstado: 'con_novedad' }, 'impuesto_pendiente'],
    ['SOAT descartado → soat_pendiente', { soatEstado: 'descartado' }, 'soat_pendiente'],
    ['(f) impuesto «No aplica» + SOAT solicitado → elegible', { soatEstado: 'solicitado', impuestoRegistroId: 'i', impuestoEstado: 'pendiente', tipoServicio: 'Público' }, 'elegible'],
    ['SOAT solicitado sigue sujeto a las demás condiciones (retenido)', { soatEstado: 'solicitado', retenido: true }, 'no_asignado'],
    ['solo impuesto (sin registro SOAT, compañía no autogestiona) → SOAT pendiente', { soatRegistroId: null, soatEstado: null, impuestoRegistroId: 'i', impuestoEstado: 'pagado' }, 'soat_pendiente'],
    ['impuesto pagado', { impuestoRegistroId: 'i', impuestoEstado: 'pagado' }, 'elegible'],
    ['impuesto solicitado (SOAT pagado) → elegible (Bug #15143)', { impuestoRegistroId: 'i', impuestoEstado: 'solicitado' }, 'elegible'],
    ['impuesto con_novedad no entra', { impuestoRegistroId: 'i', impuestoEstado: 'con_novedad' }, 'impuesto_pendiente'],
    ['impuesto pendiente «No aplica» (servicio público) es resuelto', { impuestoRegistroId: 'i', impuestoEstado: 'pendiente', tipoServicio: 'Público' }, 'elegible'],
    ['impuesto pendiente sin factura no lo es', { impuestoRegistroId: 'i', impuestoEstado: 'pendiente', tipoServicio: 'Particular', facturaVentaFlitId: null }, 'impuesto_pendiente'],
  ])('%s → %s', (_n, o, esperado) => {
    expect(motivoLote(f(o))).toBe(esperado);
    expect(elegibleParaLote(f(o))).toBe(esperado === 'elegible');
  });

  it('tieneConceptoFlito: SOAT de FLITO o fila de impuesto', () => {
    expect(tieneConceptoFlito({ soatRegistroId: 's', soatAutogestionable: false, soatExcepcion: false, impuestoRegistroId: null })).toBe(true);
    expect(tieneConceptoFlito({ soatRegistroId: 's', soatAutogestionable: true, soatExcepcion: false, impuestoRegistroId: null })).toBe(false);
    expect(tieneConceptoFlito({ soatRegistroId: 's', soatAutogestionable: true, soatExcepcion: true, impuestoRegistroId: null })).toBe(true);
    expect(tieneConceptoFlito({ soatRegistroId: null, soatAutogestionable: true, soatExcepcion: null, impuestoRegistroId: 'i' })).toBe(true);
    expect(tieneConceptoFlito({ soatRegistroId: null, soatAutogestionable: false, soatExcepcion: null, impuestoRegistroId: null })).toBe(false);
  });
});

describe.skipIf(!URL_BASE)('MOTIVO_LOTE ↔ motivoLote() — paridad en Postgres real (todas las ramas de §1)', () => {
  it('el motivo SQL y el TS coinciden trámite a trámite', async () => {
    const sqlBase = abrirBase();
    try {
      await enTx(sqlBase, async (tx) => {
        await tx.unsafe(SQL_0339);
        actual.db = drizzleSobre(tx, sqlBase.options);
        const org = await organismo(tx);
        const normal = await compania(tx);
        const autog = await compania(tx, { soat: true, impuestos: true });
        const casos: Record<string, [TramiteFx, string]> = {};
        const caso = (k: string, t: TramiteFx, esperado: string) => { casos[k] = [t, esperado]; };

        caso('listo', await tramiteListo(tx, normal, org), 'elegible');
        caso('autogestion_pura', await tramite(tx, { companiaId: autog, organismo: org }), 'sin_concepto_flito');
        const exc = await tramite(tx, { companiaId: autog, organismo: org }); await soat(tx, exc, 'pagado', { excepcion: true });
        caso('soat_excepcion_pagado', exc, 'elegible');
        const excP = await tramite(tx, { companiaId: autog, organismo: org }); await soat(tx, excP, 'pendiente', { excepcion: true });
        caso('soat_excepcion_pendiente', excP, 'soat_pendiente');
        const sinExc = await tramite(tx, { companiaId: autog, organismo: org }); await soat(tx, sinExc, 'pagado');
        caso('soat_autogestionado_sin_excepcion', sinExc, 'sin_concepto_flito');
        const sp = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, sp, 'pendiente');
        caso('soat_pendiente', sp, 'soat_pendiente');
        const noAplica = await tramite(tx, { companiaId: autog, organismo: org, tipoServicio: 'Público' }); await impuesto(tx, noAplica, 'pendiente');
        caso('impuesto_no_aplica', noAplica, 'elegible');
        const sinFactura = await tramite(tx, { companiaId: autog, organismo: org, factura: null }); await impuesto(tx, sinFactura, 'pendiente');
        caso('impuesto_sin_factura', sinFactura, 'impuesto_pendiente');
        const pag = await tramite(tx, { companiaId: autog, organismo: org }); await impuesto(tx, pag, 'pagado');
        caso('impuesto_pagado', pag, 'elegible');
        // Bug #15143: «solicitado» basta en los conceptos que FLITO gestiona (paridad SQL↔TS de cada caso nuevo).
        const ambosSol = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, ambosSol, 'solicitado'); await impuesto(tx, ambosSol, 'solicitado');
        caso('b15143_ambos_solicitados', ambosSol, 'elegible');
        const soatSolImpPag = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, soatSolImpPag, 'solicitado'); await impuesto(tx, soatSolImpPag, 'pagado');
        caso('b15143_soat_solicitado_impuesto_pagado', soatSolImpPag, 'elegible');
        const soatSolImpPend = await tramite(tx, { companiaId: normal, organismo: org, factura: null }); await soat(tx, soatSolImpPend, 'solicitado'); await impuesto(tx, soatSolImpPend, 'pendiente');
        caso('b15143_soat_solicitado_impuesto_pendiente', soatSolImpPend, 'impuesto_pendiente');
        const impSolSoatPend = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, impSolSoatPend, 'pendiente'); await impuesto(tx, impSolSoatPend, 'solicitado');
        caso('b15143_impuesto_solicitado_soat_pendiente', impSolSoatPend, 'soat_pendiente');
        const soloSoatSol = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, soloSoatSol, 'solicitado');
        caso('b15143_solo_soat_solicitado', soloSoatSol, 'elegible');
        const soloImpSol = await tramite(tx, { companiaId: autog, organismo: org }); await impuesto(tx, soloImpSol, 'solicitado');
        caso('b15143_solo_impuesto_solicitado', soloImpSol, 'elegible');
        const soatNovedad = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, soatNovedad, 'con_novedad');
        caso('b15143_soat_con_novedad', soatNovedad, 'soat_pendiente');
        const impNovedad = await tramite(tx, { companiaId: normal, organismo: org }); await soat(tx, impNovedad, 'solicitado'); await impuesto(tx, impNovedad, 'con_novedad');
        caso('b15143_impuesto_con_novedad', impNovedad, 'impuesto_pendiente');
        const noAplicaSol = await tramite(tx, { companiaId: normal, organismo: org, tipoServicio: 'Público' }); await soat(tx, noAplicaSol, 'solicitado'); await impuesto(tx, noAplicaSol, 'pendiente');
        caso('b15143_no_aplica_con_soat_solicitado', noAplicaSol, 'elegible');
        const soloImp = await tramite(tx, { companiaId: normal, organismo: org }); await impuesto(tx, soloImp, 'pagado');
        caso('solo_impuesto_sin_soat', soloImp, 'soat_pendiente');
        caso('flit1', await tramiteListo(tx, normal, org, { flit2: false }), 'no_flit2');
        caso('preparado', await tramiteListo(tx, normal, org, { flitEstado: 'Preparado' }), 'flit2_no_asignado');
        caso('entregado', await tramiteListo(tx, normal, org, { estado: 'entregado', flitEstado: 'Entregado' }), 'no_asignado');
        caso('retenido', await tramiteListo(tx, normal, org, { retenido: true }), 'no_asignado');
        const enLote = await tramiteListo(tx, normal, org); await loteManual(tx, [enLote]);
        caso('en_lote_abierto', enLote, 'en_lote_abierto');
        const vencido = await tramiteListo(tx, normal, org); await loteManual(tx, [vencido], { vencido: true });
        caso('en_lote_vencido_sin_barrer', vencido, 'elegible');
        caso('sin_compania', await tramite(tx, { companiaId: null, organismo: org }), 'sin_concepto_flito'); // flito_soat/impuestos exigen compañía

        const ids = Object.values(casos).map(([t]) => t.id);
        const db = actual.db!;
        const T = schema.flitoTramites;
        const porSql = new Map((await db.select({ id: T.id, motivo: MOTIVO_LOTE, enLote: EN_LOTE_ABIERTO }).from(T)
          .leftJoin(schema.clients, eq(T.companiaId, schema.clients.id))
          .innerJoin(schema.vehicles, eq(T.vehiculoId, schema.vehicles.id))
          .leftJoin(schema.flitoSoat, eq(T.soatId, schema.flitoSoat.id))
          .leftJoin(schema.flitoImpuestos, eq(schema.flitoImpuestos.tramiteId, T.id))
          .where(inArray(T.id, ids))).map((r) => [r.id, r]));
        // `proyeccionCompuerta` une clients con LEFT JOIN: el trámite sin compañía también sale.
        const filas = await proyeccionCompuerta(db).where(and(inArray(T.id, ids)));
        const porTs = new Map(filas.map((r) => [r.tramiteId, motivoLote({ ...r, enLoteAbierto: porSql.get(r.tramiteId)!.enLote })]));

        const divergencias = Object.entries(casos)
          .map(([k, [t, esperado]]) => ({ k, esperado, sql: porSql.get(t.id)?.motivo, ts: porTs.get(t.id) }))
          .filter((d) => d.sql !== d.esperado || d.ts !== d.esperado);
        expect(divergencias).toEqual([]);
      });
    } finally {
      actual.db = null;
      await sqlBase.end();
    }
  });
});
