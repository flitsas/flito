/**
 * Épica #14783 (ADR-0052, decisión 4 y D5) — impuesto compartido entre trámites hermanos, contra PostgreSQL de verdad
 * (ROLLBACK; se salta sin `TEST_DATABASE_URL`). Llaves: vehículo + organismo + documento del comprador principal (sin
 * puntos ni guiones; tipo comodín si es NULL) + año gravable. Visibilidad y D5: solo la MISMA compañía. Datos sintéticos.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { URL_BASE } from '../helpers/base-en-tx.js';
import { abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, impuesto, tramite, vehiculo } from '../helpers/soportes-cambio-fixtures.js';

const h = await import('../../src/modules/flito-impuestos/impuesto-hermanos.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => abrirDrizzle());
afterAll(async () => cerrarDrizzle());

describeDb('Épica #14783 — impuesto-hermanos (PostgreSQL real, ROLLBACK)', () => {
  it('misma compañía sí (documento con puntos), otra compañía solo en el conteo de vivo, otro año y sin comprador no', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const a = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, documento: '1.000.000.001' });
      const i = await impuesto(tx, { tramiteId: a, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      const misma = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, documento: '1000000001' });
      const otraCia = await tramite(tx, { vehiculoId: v, companiaId: b.companiaB, org: b.org });
      const otroAnio = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, creado: '2025-06-01T00:00:00Z' });
      const sinComprador = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, documento: null });
      const otroDoc = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, documento: '2000000002' });

      expect((await h.tramitesHermanosDeImpuesto(tx as never, i)).sort()).toEqual([misma, otraCia].sort());
      expect(await h.tramitesHermanosMismaCompania(tx as never, i)).toEqual([misma]);
      expect(await h.impuestosCompartidosConTramite(tx as never, misma)).toEqual([{ impuestoId: i, tramiteDuenoId: a, idFlitDueno: expect.any(String) }]);
      expect(await h.impuestosCompartidosConTramite(tx as never, otraCia)).toEqual([]);
      for (const t of [otroAnio, sinComprador, otroDoc]) expect(await h.impuestosCompartidosConTramite(tx as never, t)).toEqual([]);
    });
  });

  it('tipo de documento: NULL es comodín; dos tipos distintos no son la misma persona', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const a = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const i = await impuesto(tx, { tramiteId: a, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      const bT = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      expect(await h.tramitesHermanosMismaCompania(tx as never, i)).toEqual([bT]);
      await tx.execute(sql`UPDATE flito_compradores SET tipo_documento = 'CC' WHERE tramite_id = ${a}`);
      await tx.execute(sql`UPDATE flito_compradores SET tipo_documento = 'NIT' WHERE tramite_id = ${bT}`);
      expect(await h.tramitesHermanosMismaCompania(tx as never, i)).toEqual([]);
    });
  });

  it('D5 impuestoConHermanoNoMuerto: hermano vivo o completado de la misma compañía → true; anulado u otra compañía → false', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const a = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const i = await impuesto(tx, { tramiteId: a, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      expect(await h.impuestoConHermanoNoMuerto(tx as never, i)).toBe(false);
      await tramite(tx, { vehiculoId: v, companiaId: b.companiaB, org: b.org });
      expect(await h.impuestoConHermanoNoMuerto(tx as never, i)).toBe(false);
      const hermano = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, fechaAprobacion: '2026-11-20T00:00:00Z', estado: 'aprobado' });
      expect(await h.impuestoConHermanoNoMuerto(tx as never, i)).toBe(true);
      await tx.execute(sql`UPDATE flito_tramites SET estado = 'anulado', flit_estado = 'Anulado' WHERE id = ${hermano}`);
      expect(await h.impuestoConHermanoNoMuerto(tx as never, i)).toBe(false);
    });
  });
});
