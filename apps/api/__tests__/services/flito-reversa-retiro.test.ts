/**
 * Épica #14783 (ADR-0052, decisión 2) — la reversa RETIRA a evidencia lo que deja de sostener el estado. Parte del
 * IMPUESTO (B2) y del SOAT (B3), con `reversarConRetiroEnTx` de cada módulo contra PostgreSQL de verdad (ROLLBACK):
 *
 *   · tabla origen → destino (qué se retira y qué se limpia; P-18: hacia `pendiente` también la liquidación);
 *   · motivo vacío → «(sin motivo)» en el historial y en el audit;
 *   · envío ya salido sin / con `confirmarIrreversible`; envío en vuelo → 409 `envio_en_curso`;
 *   · la desaplicación (HU #13903) llama a `reversarEnTx` directo y NO retira;
 *   · SOAT: `pagado` → `solicitado`/`pendiente` retira las facturas (vía reversa, sin trámite) y limpia el pago; otro → otro
 *     no retira; sin motivo → «Reversa (sin motivo)»; mismo estado → 400.
 * La devolución a la bolsa (R5) con un descuento real va en `flito-soportes-cambio.eliminar-bolsa.test.ts`.
 * Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, enTxDrizzle, filas, impuesto, soat, soporte, tramite, una, vehiculo, type DTx,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

await import('../../src/modules/flito-impuestos/flito-recibos.cambio.js'); // adaptadores reales: definen qué es cambiable
const { reversarConRetiroEnTx } = await import('../../src/modules/flito-impuestos/flito-impuestos.reversa-retiro.js');
const { reversarEnTx } = await import('../../src/modules/flito-impuestos/flito-impuestos.service.js');
await import('../../src/modules/flito-soat/flito-soat.soporte-cambio.js'); // la factura del SOAT es cambiable
const soatRetiro = await import('../../src/modules/flito-soat/flito-soat.reversa-retiro.js');
const soatSvc = await import('../../src/modules/flito-soat/flito-soat.service.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => { abrirDrizzle(); });
afterAll(async () => { await cerrarDrizzle(); });

/** Impuesto en `estado` con liquidación (y pago + caja si está pagado), y la fila del outbox si se pide. */
async function escenario(tx: DTx, estado: string, envio?: { estado: string; enviado?: boolean; tomadoHaceMin?: number }) {
  const b = await base(tx);
  const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
  const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado, liquidado: true });
  const pagado = estado === 'pagado';
  await tx.execute(sql`UPDATE flito_impuestos SET valor_liquidado = 250000, pagado_en = ${pagado ? new Date().toISOString() : null}::timestamptz,
      valor_pagado = ${pagado ? '250000' : null} WHERE id = ${i}`);
  const liq = await soporte(tx, { tipo: 'recibo_impuesto_sin_marca_agua', impuestoId: i });
  const pago = pagado ? await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i }) : null;
  const caja = pagado ? await soporte(tx, { tipo: 'recibo_caja_impuesto', impuestoId: i }) : null;
  if (envio) {
    const tomado = envio.tomadoHaceMin === undefined ? null : new Date(Date.now() - envio.tomadoHaceMin * 60_000).toISOString();
    await tx.execute(sql`INSERT INTO flito_impuesto_envios_flit2 (impuesto_id, estado, destino, soporte_id, tomado_en, soporte_enviado_id, version)
      VALUES (${i}, ${envio.estado}, 'flit2', ${pago}, ${tomado}::timestamptz, ${envio.enviado ? pago : null}, 2)`);
  }
  const ctx = { userId: b.usuarioId, username: b.usuario, role: 'admin', organismos: [] as string[], alcance: { enlace: null } as const };
  const [fila] = await tx.execute(sql`SELECT id, estado, tramite_id AS "tramiteId" FROM flito_impuestos WHERE id = ${i}`) as unknown as
    { id: string; estado: string; tramiteId: string }[];
  return { b, t, i, liq, pago, caja, ctx, imp: fila! };
}

const retirados = async (tx: DTx, i: string) => (await filas(tx, sql`SELECT id, tipo FROM flito_soportes
  WHERE impuesto_id = ${i} AND retirado_en IS NOT NULL ORDER BY tipo`)).map((f) => f.tipo);
const imp = (tx: DTx, i: string) => una(tx, sql`SELECT estado, pagado_en, valor_pagado, liquidado_en, valor_liquidado FROM flito_impuestos WHERE id = ${i}`);
const reversa = (tx: DTx, e: Awaited<ReturnType<typeof escenario>>, destino: string, motivo: string | null, o = {}) =>
  reversarConRetiroEnTx(tx as never, e.imp as never, destino as never, motivo, e.ctx as never, o);

describeDb('Épica #14783 — reversa del impuesto con retiro (PostgreSQL real, ROLLBACK)', () => {
  it('pagado → solicitado: retira pago y caja (evidencia vía reversa), limpia el pago, conserva la liquidación; cancela el envío', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado', { estado: 'pendiente' });
      const fin = await reversa(tx, e, 'solicitado', 'Recibo de otro trámite');
      expect(fin.estado).toBe('solicitado');
      expect(await retirados(tx, e.i)).toEqual(['recibo_caja_impuesto', 'recibo_impuesto']);
      expect(await imp(tx, e.i)).toMatchObject({ estado: 'solicitado', pagado_en: null, valor_pagado: null, valor_liquidado: '250000.00' });
      const ev = await filas(tx, sql`SELECT accion, via, contexto, tramite_id FROM flito_soporte_evidencias WHERE impuesto_id = ${e.i}`);
      expect(ev).toHaveLength(2);
      expect(ev[0]).toMatchObject({ accion: 'eliminado', via: 'reversa', contexto: 'impuesto', tramite_id: e.t });
      expect((await una(tx, sql`SELECT estado, soporte_id FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${e.i}`)))
        .toMatchObject({ estado: 'sin_comprobante', soporte_id: null });
    });
  });

  it('pagado → pendiente (P-18): retira pago, caja Y la liquidación; limpia liquidado_en/valor_liquidado', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado');
      await reversa(tx, e, 'pendiente', 'Mal liquidado');
      expect(await retirados(tx, e.i)).toEqual(['recibo_caja_impuesto', 'recibo_impuesto', 'recibo_impuesto_sin_marca_agua']);
      expect(await imp(tx, e.i)).toMatchObject({ estado: 'pendiente', pagado_en: null, valor_pagado: null, liquidado_en: null, valor_liquidado: null });
      expect(await filas(tx, sql`SELECT 1 FROM flito_tramite_historial WHERE tramite_id = ${e.t} AND campo = 'liquidado_en'`)).toHaveLength(1);
    });
  });

  it('solicitado → pendiente (P-18): retira la liquidación y limpia sus valores', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'solicitado');
      await reversa(tx, e, 'pendiente', null);
      expect(await retirados(tx, e.i)).toEqual(['recibo_impuesto_sin_marca_agua']);
      expect(await imp(tx, e.i)).toMatchObject({ estado: 'pendiente', liquidado_en: null, valor_liquidado: null });
    });
  });

  it('solicitado → con_novedad: no retira nada ni limpia valores', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'solicitado');
      await reversa(tx, e, 'con_novedad', 'Novedad');
      expect(await retirados(tx, e.i)).toEqual([]);
      expect((await imp(tx, e.i)).liquidado_en).not.toBeNull();
    });
  });

  it('motivo vacío → historial «Reversa (sin motivo)» y audit «Reversa pagado→solicitado (sin motivo)»', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado');
      await reversa(tx, e, 'solicitado', null);
      const h = await una(tx, sql`SELECT motivo FROM flito_estado_historial WHERE registro_id = ${e.i} ORDER BY id DESC LIMIT 1`);
      expect(h.motivo).toBe('Reversa (sin motivo)');
      const a = await filas(tx, sql`SELECT detail FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id = ${e.i}`);
      expect(a.map((x) => x.detail)).toContain('Reversa pagado→solicitado (sin motivo)');
    });
  });

  it('envío ya salido: sin confirmarIrreversible → 409 confirmacion_requerida y nada cambia; con ella → retira, outbox intacto', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado', { estado: 'enviado', enviado: true });
      await expect(reversa(tx, e, 'solicitado', 'x')).rejects.toMatchObject({
        status: 409, codigo: 'confirmacion_requerida', extra: { advertencias: ['ya_enviado_a_flit'] },
      });
      expect(await retirados(tx, e.i)).toEqual([]);
      expect((await imp(tx, e.i)).estado).toBe('pagado');

      await reversa(tx, e, 'solicitado', 'x', { confirmarIrreversible: true });
      expect(await retirados(tx, e.i)).toEqual(['recibo_caja_impuesto', 'recibo_impuesto']);
      expect((await una(tx, sql`SELECT estado, version FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${e.i}`))).toMatchObject({ estado: 'enviado', version: 2 });
      const ev = await filas(tx, sql`SELECT tipo, ya_enviado_a_flit FROM flito_soporte_evidencias WHERE impuesto_id = ${e.i} ORDER BY tipo`);
      expect(ev).toEqual([{ tipo: 'recibo_caja_impuesto', ya_enviado_a_flit: true }, { tipo: 'recibo_impuesto', ya_enviado_a_flit: true }]);
    });
  });

  it('envío en vuelo → 409 envio_en_curso, nada escrito', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado', { estado: 'pendiente', tomadoHaceMin: 1 });
      await expect(reversa(tx, e, 'solicitado', 'x')).rejects.toMatchObject({ status: 409, codigo: 'envio_en_curso' });
      expect(await retirados(tx, e.i)).toEqual([]);
      expect((await imp(tx, e.i)).estado).toBe('pagado');
    });
  });

  it('mismo estado → 400; la desaplicación (reversarEnTx directo, HU #13903) no retira nada', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenario(tx, 'pagado');
      await expect(reversa(tx, e, 'pagado', 'x')).rejects.toMatchObject({ status: 400 });
      await reversarEnTx(tx as never, e.imp as never, 'solicitado' as never, 'Desaplicación', e.ctx as never);
      expect(await retirados(tx, e.i)).toEqual([]);
    });
  });
});

// ─────────────────────────── SOAT (B3) ───────────────────────────

/** SOAT en `estado` (pagado: con pago y valor) con dos facturas vigentes, ligado a un trámite. */
async function escenarioSoat(tx: DTx, estado: string) {
  const b = await base(tx);
  const v = await vehiculo(tx);
  const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado });
  await tx.execute(sql`UPDATE flito_soat SET pagado_en = ${estado === 'pagado' ? new Date().toISOString() : null}::timestamptz,
      valor_pagado = ${estado === 'pagado' ? '480000' : null} WHERE id = ${s}`);
  const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });
  await soporte(tx, { tipo: 'factura_soat', soatId: s });
  await soporte(tx, { tipo: 'factura_soat', soatId: s });
  const ctx = { userId: b.usuarioId, username: b.usuario };
  return { b, s, t, ctx, fila: { id: s, estado } };
}
const facturasRetiradas = async (tx: DTx, s: string) =>
  (await filas(tx, sql`SELECT 1 FROM flito_soportes WHERE soat_id = ${s} AND retirado_en IS NOT NULL`)).length;
const soatFila = (tx: DTx, s: string) => una(tx, sql`SELECT estado, pagado_en, valor_pagado FROM flito_soat WHERE id = ${s}`);
const reversaSoat = (tx: DTx, e: Awaited<ReturnType<typeof escenarioSoat>>, destino: string, motivo: string | null) =>
  soatRetiro.reversarConRetiroEnTx(tx as never, e.fila as never, destino as never, motivo, e.ctx);

describeDb('Épica #14783 — reversa del SOAT con retiro (PostgreSQL real, ROLLBACK)', () => {
  it('pagado → solicitado: retira todas las facturas (evidencia vía reversa, sin trámite) y limpia pagado_en/valor_pagado', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenarioSoat(tx, 'pagado');
      const fin = await reversaSoat(tx, e, 'solicitado', 'Factura de otro vehículo');
      expect(fin.estado).toBe('solicitado');
      expect(await facturasRetiradas(tx, e.s)).toBe(2);
      expect(await soatFila(tx, e.s)).toMatchObject({ estado: 'solicitado', pagado_en: null, valor_pagado: null });
      const ev = await filas(tx, sql`SELECT accion, via, contexto, tramite_id FROM flito_soporte_evidencias WHERE soat_id = ${e.s}`);
      expect(ev).toHaveLength(2);
      expect(ev[0]).toMatchObject({ accion: 'eliminado', via: 'reversa', contexto: 'soat', tramite_id: null });
      const h = await una(tx, sql`SELECT motivo FROM flito_estado_historial WHERE registro_id = ${e.s} ORDER BY id DESC LIMIT 1`);
      expect(h.motivo).toBe('Reversa: Factura de otro vehículo');
    });
  });

  it('pagado → pendiente: retira las facturas y queda sin pago', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenarioSoat(tx, 'pagado');
      await reversaSoat(tx, e, 'pendiente', null);
      expect(await facturasRetiradas(tx, e.s)).toBe(2);
      expect(await soatFila(tx, e.s)).toMatchObject({ estado: 'pendiente', pagado_en: null, valor_pagado: null });
    });
  });

  it('solicitado → con_novedad: no retira nada', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenarioSoat(tx, 'solicitado');
      await reversaSoat(tx, e, 'con_novedad', 'Novedad');
      expect(await facturasRetiradas(tx, e.s)).toBe(0);
    });
  });

  it('sin motivo → historial «Reversa (sin motivo)»', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenarioSoat(tx, 'pagado');
      await reversaSoat(tx, e, 'solicitado', null);
      const h = await una(tx, sql`SELECT motivo FROM flito_estado_historial WHERE registro_id = ${e.s} ORDER BY id DESC LIMIT 1`);
      expect(h.motivo).toBe('Reversa (sin motivo)');
    });
  });

  it('mismo estado → 400 sin retirar; la desaplicación (reversarEnTx directo) no retira', async () => {
    await enTxDrizzle(async (tx) => {
      const e = await escenarioSoat(tx, 'pagado');
      await expect(reversaSoat(tx, e, 'pagado', 'x')).rejects.toMatchObject({ status: 400 });
      await soatSvc.reversarEnTx(tx as never, e.fila as never, 'solicitado' as never, 'Desaplicación', e.ctx);
      expect(await facturasRetiradas(tx, e.s)).toBe(0);
    });
  });
});
