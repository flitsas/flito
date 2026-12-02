/**
 * Épica #14783 (ADR-0052) — regla de vivo, contexto y cambiabilidad.
 *   · Puro: el orden de los motivos de solo consulta; el EN_CURSO de Torre sigue siendo `TRAMITE_EN_CURSO()` (guarda: Torre no se movió).
 *   · PostgreSQL real (ROLLBACK; se salta sin `TEST_DATABASE_URL`): `TRAMITE_EN_CURSO()` ≡ `tramiteEnCurso` (shared-types)
 *     fila a fila, incluido el anulado con `flit_estado` vacío (P-11, nuevo para Torre); `estadoCambio` por contexto
 *     (2-dic-2026: vivo en cualquier estado del trámite; SOAT sin trámites y descartado siguen cerrados; `motivoObligatorio`
 *     si algún trámite está Aprobado o Entregado); y el bloque `cambio` de la lista.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { tramiteEnCurso } from '@operaciones/shared-types';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, filas, impuesto, soat, soporte, tramite, una, vehiculo,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/services/storage.js', () => ({ firmarDescargaEntidad: (k: string) => `/api/files?k=${k}` }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { TRAMITE_EN_CURSO } = await import('../../src/shared/tramite-vigente.js');
const { EN_CURSO } = await import('../../src/modules/flito-torre/flito-torre.catalogo.js');
const { motivoNoCambiableDe, motivoPorOrigen, conCambio } = await import('../../src/shared/soportes/soportes-cambiabilidad.js');
const { estadoCambio } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');
const { heredadoDelSoat } = await import('../../src/shared/soportes/soportes-consulta.js');

const fila = (o: Partial<Parameters<typeof motivoNoCambiableDe>[0]>) => ({
  id: 'x', tipo: 'factura_soat', nombreArchivo: 'a.pdf', subidoEn: new Date(), soatId: 's', impuestoId: null, derechoId: null,
  vigente: true, siigo: false, deConciliacion: false, enRevision: false, padreEstado: 'pagado', padreDescartado: false,
  liquidadoEn: null, envioSalio: false, envioReprogramable: false, ...o,
});

describe('Épica #14783 — cambiabilidad (pura)', () => {
  it('motivos en orden: siigo → conciliación → revisión → tipo no admitido; sin adaptador = tipo_no_admitido', () => {
    expect(motivoNoCambiableDe(fila({ siigo: true, deConciliacion: true, enRevision: true }))).toBe('siigo');
    expect(motivoNoCambiableDe(fila({ deConciliacion: true, enRevision: true }))).toBe('conciliacion');
    expect(motivoNoCambiableDe(fila({ enRevision: true }))).toBe('en_revision');
    expect(motivoNoCambiableDe(fila({ tipo: 'factura_venta' }))).toBe('tipo_no_admitido');
    expect(motivoNoCambiableDe(fila({}))).toBeNull();
    expect(motivoNoCambiableDe(fila({}), new Set(['recibo_impuesto']))).toBe('tipo_no_admitido');
    expect(motivoPorOrigen('logistica')).toBe('logistica');
    expect(motivoPorOrigen('comprobante')).toBe('conciliacion');
    expect(motivoPorOrigen('factura_electronica')).toBe('siigo');
    expect(motivoPorOrigen('soat')).toBeNull();
  });

  it('Guarda de Torre: su EN_CURSO sigue siendo la cláusula compartida `TRAMITE_EN_CURSO()` (los conteos no se mueven; soportes ya no la usa)', () => {
    const d = new PgDialect();
    const texto = (q: Parameters<PgDialect['sqlToQuery']>[0]) => JSON.stringify(d.sqlToQuery(q));
    expect(texto(EN_CURSO)).toBe(texto(TRAMITE_EN_CURSO()));
    expect(texto(EN_CURSO)).toContain("IS DISTINCT FROM 'anulado'");
  });
});

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => abrirDrizzle());
afterAll(async () => cerrarDrizzle());

describeDb('Épica #14783 — regla de vivo y contexto (PostgreSQL real, ROLLBACK)', () => {
  it('TRAMITE_EN_CURSO() coincide con tramiteEnCurso fila a fila (anulado con flit_estado vacío: NO en curso)', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const casos = [
        { estado: null, flitEstado: 'Asignado', fechaAprobacion: null },
        { estado: null, flitEstado: 'Aprobado', fechaAprobacion: null },
        { estado: null, flitEstado: 'En trámite', fechaAprobacion: '2026-11-20T00:00:00Z' },
        { estado: 'anulado', flitEstado: '', fechaAprobacion: null },
        { estado: 'anulado', flitEstado: 'Revocado', fechaAprobacion: null },
        { estado: null, flitEstado: 'RECHAZADO', fechaAprobacion: null },
        { estado: null, flitEstado: null, fechaAprobacion: null },
      ];
      const ids: string[] = [];
      for (const c of casos) ids.push(await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, ...c }));
      const r = await filas(tx, sql`SELECT id, ${TRAMITE_EN_CURSO()} AS en_curso FROM flito_tramites WHERE id = ANY(${sql`ARRAY[${sql.join(ids.map((i) => sql`${i}`), sql`, `)}]::uuid[]`})`);
      for (const [k, c] of casos.entries()) {
        const sqlEnCurso = r.find((x) => x.id === ids[k])!.en_curso;
        expect(sqlEnCurso, JSON.stringify(c)).toBe(tramiteEnCurso({ ...c, estado: c.estado }));
      }
      expect(r.find((x) => x.id === ids[3])!.en_curso).toBe(false);
      expect(r.find((x) => x.id === ids[0])!.en_curso).toBe(true);
    });
  });

  it('SOAT sin trámites ligados → no vivo, `sin_tramites`; con dos (uno aprobado) → vivo, franja 2/1 y motivo obligatorio', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
      expect(await estadoCambio({ contexto: 'soat', id: s }, tx as never)).toMatchObject({
        contexto: 'soat', vivo: false, motivoNoVivo: 'sin_tramites', motivoObligatorio: false, tramitesTotal: 0, tramitesEnCurso: 0, tramite: null,
      });
      await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s, fechaAprobacion: '2026-11-20T00:00:00Z' });
      await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });
      expect(await estadoCambio({ contexto: 'soat', id: s }, tx as never)).toMatchObject({
        vivo: true, motivoNoVivo: null, tramitesTotal: 2, tramitesEnCurso: 1, motivoObligatorio: true,
      });
    });
  });

  it('impuesto: dueño aprobado → vivo con motivo obligatorio (ya no depende del estado); hermano en curso suma a la franja; descartado → `descartado`', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const dueno = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, fechaAprobacion: '2026-11-20T00:00:00Z' });
      const i = await impuesto(tx, { tramiteId: dueno, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      expect(await estadoCambio({ contexto: 'impuesto', id: i }, tx as never)).toMatchObject({
        vivo: true, motivoNoVivo: null, motivoObligatorio: true, tramitesTotal: 1, tramitesEnCurso: 0,
      });
      await tramite(tx, { vehiculoId: v, companiaId: b.companiaB, org: b.org });
      const e = await estadoCambio({ contexto: 'impuesto', id: i }, tx as never);
      expect(e).toMatchObject({ vivo: true, tramitesTotal: 2, tramitesEnCurso: 1, motivoObligatorio: true });
      expect(e!.reversa).toEqual(expect.arrayContaining([expect.objectContaining({ destino: 'solicitado' })]));
      await tx.execute(sql`UPDATE flito_impuestos SET estado = 'descartado', descartado_en = now(), motivo_descarte = 'anulado' WHERE id = ${i}`);
      expect(await estadoCambio({ contexto: 'impuesto', id: i }, tx as never)).toMatchObject({ vivo: false, motivoNoVivo: 'descartado' });
    });
  });

  it('`motivoObligatorio`: Aprobado y Entregado sí; Asignado, Anulado, Revocado y Rechazado no (contexto trámite)', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const casos: [Parameters<typeof tramite>[1] extends infer O ? Partial<O> : never, boolean][] = [
        [{ fechaAprobacion: '2026-11-20T00:00:00Z' }, true], [{ flitEstado: 'Aprobado' }, true],
        [{ estado: 'entregado', flitEstado: 'Entregado' }, true],
        [{ estado: 'asignado' }, false], [{ estado: 'anulado', flitEstado: 'Anulado' }, false],
        [{ estado: 'anulado', flitEstado: 'Revocado' }, false], [{ flitEstado: 'Rechazado' }, false],
      ];
      for (const [c, obligatorio] of casos) {
        const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, ...c });
        expect(await estadoCambio({ contexto: 'tramite', id: t }, tx as never), JSON.stringify(c))
          .toMatchObject({ vivo: true, motivoNoVivo: null, motivoObligatorio: obligatorio });
      }
    });
  });

  it('contexto inexistente → null (la ruta responde 404)', async () => {
    await enTxDrizzle(async (tx) => {
      expect(await estadoCambio({ contexto: 'tramite', id: '00000000-0000-4000-8000-000000000000' }, tx as never)).toBeNull();
    });
  });

  it('bloque `cambio`: efecto vuelve_a_solicitado solo con la factura única; con dos → queda_otro_vigente; anteriores cuenta retirados', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      const f1 = await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'f1.pdf', subido: '2026-11-01T00:00:00Z' });
      const vista = (id: string, origen = 'soat') => ({ id, origen, tipo: 'factura_soat' });
      const devolucionBolsa = vi.fn(async () => ({ valor: 512000 }));
      const [solo] = await conCambio([vista(f1)], { lector: tx as never, devolucionBolsa });
      expect(solo!.cambio).toMatchObject({
        cambiable: true, eliminable: true, efectoEliminar: 'vuelve_a_solicitado', advertenciasEliminar: [], quedaVigente: null,
        devolucionBolsa: { valor: 512000 }, anteriores: 0,
      });
      const f2 = await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'f2.pdf', subido: '2026-11-02T00:00:00Z' });
      await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'vieja.pdf' }).then((id) =>
        tx.execute(sql`UPDATE flito_soportes SET retirado_en = now(), retiro_accion = 'eliminado' WHERE id = ${id}`));
      const [a, c] = await conCambio([vista(f1), vista('00000000-0000-4000-8000-000000000001', 'logistica')], { lector: tx as never, devolucionBolsa });
      expect(a!.cambio).toMatchObject({
        efectoEliminar: null, advertenciasEliminar: ['queda_otro_vigente'], quedaVigente: { id: f2, tipo: 'factura_soat', archivo: 'f2.pdf' },
        devolucionBolsa: null, anteriores: 1,
      });
      expect(c!.cambio).toMatchObject({ cambiable: false, motivoNoCambiable: 'logistica', eliminable: false });
    });
  });

  it('P-29 `avisoReemplazo`: se_reenvia_a_flit solo para el pago/caja de un impuesto pagado cuyo envío salió y es reprogramable', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      // Un impuesto por caso (el outbox es único por impuesto). `envio`: estado + si ya salió (soporte_enviado_id).
      const caso = async (o: { estadoImpuesto: string; tipo: string; envio: { estado: string; salio: boolean } | null }) => {
        const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
        const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado: o.estadoImpuesto });
        const sp = await soporte(tx, { tipo: o.tipo, impuestoId: i });
        if (o.envio) {
          await tx.execute(sql`INSERT INTO flito_impuesto_envios_flit2 (impuesto_id, estado, soporte_id, soporte_enviado_id, destino)
            VALUES (${i}, ${o.envio.estado}, ${sp}, ${o.envio.salio ? sp : null}, 'flit2')`);
        }
        const [r] = await conCambio([{ id: sp, origen: 'impuesto', tipo: o.tipo }], { lector: tx as never });
        return r!.cambio.avisoReemplazo;
      };
      // Sale (ENVIO_SALIO) y es reprogramable (REPROGRAMABLES): `enviado`, o `error` con un soporte ya enviado.
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto', envio: { estado: 'enviado', salio: true } })).toBe('se_reenvia_a_flit');
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto', envio: { estado: 'error', salio: true } })).toBe('se_reenvia_a_flit');
      // Caja ≡ pago (P-24, diseño §P-29: «el pago o recibo de caja»): mismo papel, mismo aviso.
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_caja_impuesto', envio: { estado: 'enviado', salio: true } })).toBe('se_reenvia_a_flit');
      // Liquidación: otro papel → sin aviso aunque el envío haya salido.
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto_sin_marca_agua', envio: { estado: 'enviado', salio: true } })).toBeNull();
      // Impuesto que no está `pagado` → sin aviso.
      expect(await caso({ estadoImpuesto: 'solicitado', tipo: 'recibo_impuesto', envio: { estado: 'enviado', salio: true } })).toBeNull();
      // Envío que no ha salido (pendiente sin nada enviado) o sin fila de outbox → sin aviso.
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto', envio: { estado: 'pendiente', salio: false } })).toBeNull();
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto', envio: null })).toBeNull();
      // `ya_cargado_gestor`: salió (ENVIO_SALIO) pero NO es reprogramable (gana el gestor) → sin aviso.
      expect(await caso({ estadoImpuesto: 'pagado', tipo: 'recibo_impuesto', envio: { estado: 'ya_cargado_gestor', salio: false } })).toBeNull();
    });
  });

  it('D5 `heredadoDelSoat`: SOAT compartido → origen de OTRA compañía = null; de la MISMA = { tramiteId, idFlit }; el propio origen = null', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      const origen = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s, creado: '2026-11-01T00:00:00Z' });
      const otraCia = await tramite(tx, { vehiculoId: v, companiaId: b.companiaB, org: b.org, soatId: s, creado: '2026-11-02T00:00:00Z' });
      const mismaCia = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s, creado: '2026-11-03T00:00:00Z' });
      const idFlit = String((await una(tx, sql`SELECT id_flit FROM flito_tramites WHERE id = ${origen}`)).id_flit);

      expect(await heredadoDelSoat(s, otraCia, b.companiaB, tx as never)).toBeNull();
      expect(await heredadoDelSoat(s, mismaCia, b.companiaA, tx as never)).toEqual({ tramiteId: origen, idFlit });
      expect(await heredadoDelSoat(s, origen, b.companiaA, tx as never)).toBeNull();
    });
  });
});
