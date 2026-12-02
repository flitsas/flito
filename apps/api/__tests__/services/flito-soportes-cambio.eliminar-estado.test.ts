/**
 * Épica #14783 (ADR-0052, decisión 1) — Eliminar con cambio de estado: IMPUESTO (B2), SOAT (B3) y DERECHO (B4), con los
 * adaptadores reales (`flito-recibos.cambio.ts`, `flito-soat.soporte-cambio.ts`, `flito-derechos.soporte-cambio.ts`),
 * contra PostgreSQL de verdad (ROLLBACK).
 *
 *   · pago único de un `pagado` → `solicitado` (historial «Reversa: Comprobante eliminado: …»), limpia el pago, conserva
 *     la liquidación, cancela el envío pendiente;
 *   · `ya_enviado_a_flit`: sin `confirmarIrreversible` → 409 `confirmacion_requerida`; con ella, outbox intacto y
 *     evidencia `ya_enviado_a_flit`;
 *   · envío en vuelo → 409 `envio_en_curso`, nada escrito;
 *   · P-24 pago + caja: eliminar uno deja el otro (`queda_otro_vigente`, `efectoEliminar = null`) y el outbox pasa al que queda;
 *   · única liquidación de un `solicitado` → `pierde_liquidacion` (limpia `liquidado_en`/`valor_liquidado`);
 *   · liquidación de un `pagado` y pago de un no pagado → solo retiro;
 *   · SOAT: factura única de un `pagado` → `solicitado` (limpia `pagado_en`/`valor_pagado`, conserva la póliza); con otra
 *     factura → `queda_otro_vigente`; con otro SOAT abierto del vehículo → 409 `soat_otro_abierto`, nada escrito;
 *   · derecho: único comprobante → 409 `derecho_registrado` (`eliminable = false`); duplicado → `soporte_id` al otro (D3).
 * Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, derecho, enTxDrizzle, filas, impuesto, soat, soporte, tramite, una, vehiculo, type DTx,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

await import('../../src/modules/flito-impuestos/flito-recibos.cambio.js'); // registra los adaptadores reales
await import('../../src/modules/flito-soat/flito-soat.soporte-cambio.js');
await import('../../src/modules/flito-derechos/flito-derechos.soporte-cambio.js');
const { cambiarSoporte, conCambioSoportes } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => { abrirDrizzle(); });
afterAll(async () => { await cerrarDrizzle(); });

const actor = (b: { usuarioId: number; usuario: string }) => ({ userId: b.usuarioId, username: b.usuario, role: 'admin' });

async function esperarCodigo(p: Promise<unknown>, status: number, codigo: string): Promise<Record<string, unknown>> {
  try { await p; } catch (e) {
    const err = e as { status?: number; codigo?: string; extra?: Record<string, unknown> };
    expect({ status: err.status, codigo: err.codigo }).toEqual({ status, codigo });
    return err.extra ?? {};
  }
  throw new Error(`se esperaba ${status} ${codigo}`);
}

/** Impuesto en `estado` (pagado: con pago y valor), con su liquidación vigente. */
async function escenario(tx: DTx, estado = 'pagado') {
  const b = await base(tx);
  const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
  const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado, liquidado: true });
  await tx.execute(sql`UPDATE flito_impuestos SET valor_liquidado = 250000,
      pagado_en = ${estado === 'pagado' ? new Date().toISOString() : null}::timestamptz,
      valor_pagado = ${estado === 'pagado' ? '250000' : null}, marcado_por_diferencia = ${estado === 'pagado'} WHERE id = ${i}`);
  const liq = await soporte(tx, { tipo: 'recibo_impuesto_sin_marca_agua', impuestoId: i, subido: '2026-11-02T00:00:00Z' });
  return { b, t, i, liq };
}

async function outbox(tx: DTx, i: string, soporteId: string | null, estado: string, o: { tomadoHaceMin?: number; enviado?: boolean } = {}) {
  const tomado = o.tomadoHaceMin === undefined ? null : new Date(Date.now() - o.tomadoHaceMin * 60_000).toISOString();
  await tx.execute(sql`INSERT INTO flito_impuesto_envios_flit2 (impuesto_id, estado, destino, soporte_id, tomado_en, soporte_enviado_id, version)
    VALUES (${i}, ${estado}, 'flit2', ${soporteId}, ${tomado}::timestamptz, ${o.enviado ? soporteId : null}, 2)`);
}

const imp = (tx: DTx, i: string) => una(tx, sql`SELECT estado, pagado_en, valor_pagado, marcado_por_diferencia, liquidado_en, valor_liquidado,
  enviado_en FROM flito_impuestos WHERE id = ${i}`);
const envio = (tx: DTx, i: string) => una(tx, sql`SELECT estado, soporte_id, version FROM flito_impuesto_envios_flit2 WHERE impuesto_id = ${i}`);
const retirado = async (tx: DTx, id: string) => (await una(tx, sql`SELECT retirado_en IS NOT NULL AS r FROM flito_soportes WHERE id = ${id}`)).r;
const eliminar = (tx: DTx, b: { usuarioId: number; usuario: string }, i: string, soporteId: string, o: { motivo?: string; confirmarIrreversible?: boolean } = {}) =>
  cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'impuesto', id: i }, soporteId, actor: actor(b), ...o }, tx as never);

describeDb('Épica #14783 — Eliminar con cambio de estado: impuesto (PostgreSQL real, ROLLBACK)', () => {
  it('pago único de un pagado → solicitado; limpia el pago, conserva la liquidación; envío pendiente cancelado', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i, liq } = await escenario(tx);
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await outbox(tx, i, pago, 'pendiente');
      const [vista] = (await conCambioSoportes([{ id: pago, origen: 'impuesto', tipo: 'recibo_impuesto' }], tx as never));
      expect(vista!.cambio).toMatchObject({ cambiable: true, eliminable: true, efectoEliminar: 'vuelve_a_solicitado' });

      const r = await eliminar(tx, b, i, pago, { motivo: 'Recibo de otro trámite' });

      expect(r.efectoAplicado).toBe('vuelve_a_solicitado');
      expect(await retirado(tx, pago)).toBe(true);
      expect(await retirado(tx, liq)).toBe(false);
      expect(await imp(tx, i)).toMatchObject({ estado: 'solicitado', pagado_en: null, valor_pagado: null, marcado_por_diferencia: false });
      expect((await imp(tx, i)).liquidado_en).not.toBeNull();
      expect(await envio(tx, i)).toMatchObject({ estado: 'sin_comprobante', soporte_id: null, version: 3 });
      const h = await una(tx, sql`SELECT estado_anterior, estado_nuevo, motivo FROM flito_estado_historial WHERE registro_id = ${i} ORDER BY id DESC LIMIT 1`);
      expect(h).toMatchObject({ estado_anterior: 'pagado', estado_nuevo: 'solicitado', motivo: 'Reversa: Comprobante eliminado: Recibo de otro trámite' });
      const ev = await una(tx, sql`SELECT accion, via, ya_enviado_a_flit FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev).toMatchObject({ accion: 'eliminado', via: 'cambio', ya_enviado_a_flit: false });
    });
  });

  it('sin motivo → «Comprobante eliminado (sin motivo)» en el historial de estado', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i } = await escenario(tx);
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await eliminar(tx, b, i, pago);
      const h = await una(tx, sql`SELECT motivo FROM flito_estado_historial WHERE registro_id = ${i} ORDER BY id DESC LIMIT 1`);
      expect(h.motivo).toBe('Reversa: Comprobante eliminado (sin motivo)');
    });
  });

  it('ya_enviado_a_flit: sin confirmarIrreversible → 409 confirmacion_requerida y nada cambia; con ella → solicitado, outbox intacto', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i } = await escenario(tx);
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await outbox(tx, i, pago, 'enviado', { enviado: true });
      const extra = await esperarCodigo(eliminar(tx, b, i, pago), 409, 'confirmacion_requerida');
      expect(extra.advertencias).toContain('ya_enviado_a_flit');
      expect(await retirado(tx, pago)).toBe(false);
      expect((await imp(tx, i)).estado).toBe('pagado');

      const r = await eliminar(tx, b, i, pago, { confirmarIrreversible: true });
      expect(r.efectoAplicado).toBe('vuelve_a_solicitado');
      expect((await imp(tx, i)).estado).toBe('solicitado');
      expect(await envio(tx, i)).toMatchObject({ estado: 'enviado', soporte_id: pago, version: 2 });
      const ev = await una(tx, sql`SELECT ya_enviado_a_flit FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev.ya_enviado_a_flit).toBe(true);
      const a = await una(tx, sql`SELECT detail FROM audit_logs WHERE resource = 'flito_impuesto' AND resource_id = ${i} AND detail LIKE 'Soporte %' ORDER BY id DESC LIMIT 1`);
      expect(String(a.detail)).toContain('ya enviado a FLIT');
    });
  });

  it('envío en vuelo (arriendo vigente) → 409 envio_en_curso, nada escrito', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i } = await escenario(tx);
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await outbox(tx, i, pago, 'pendiente', { tomadoHaceMin: 1 });
      await esperarCodigo(eliminar(tx, b, i, pago), 409, 'envio_en_curso');
      expect(await retirado(tx, pago)).toBe(false);
      expect((await imp(tx, i)).estado).toBe('pagado');
      expect(await filas(tx, sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${pago}`)).toHaveLength(0);
    });
  });

  it('P-24 pago + caja: eliminar el pago deja la caja (queda_otro_vigente), sigue pagado y el outbox pasa a la caja', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i } = await escenario(tx);
      const caja = await soporte(tx, { tipo: 'recibo_caja_impuesto', impuestoId: i, subido: '2026-11-03T00:00:00Z' });
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i, subido: '2026-11-04T00:00:00Z' });
      await outbox(tx, i, pago, 'pendiente');
      const [vista] = await conCambioSoportes([{ id: pago, origen: 'impuesto', tipo: 'recibo_impuesto' }], tx as never);
      expect(vista!.cambio).toMatchObject({ efectoEliminar: null, advertenciasEliminar: ['queda_otro_vigente'], devolucionBolsa: null });

      const r = await eliminar(tx, b, i, pago);
      expect(r.efectoAplicado).toBeNull();
      expect(await imp(tx, i)).toMatchObject({ estado: 'pagado', valor_pagado: '250000.00' });
      expect(await envio(tx, i)).toMatchObject({ estado: 'pendiente', soporte_id: caja, version: 3 });
      expect(await retirado(tx, caja)).toBe(false);
    });
  });

  it('P-24 al revés: eliminar la caja con el outbox en el pago → el outbox no cambia', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i } = await escenario(tx);
      const caja = await soporte(tx, { tipo: 'recibo_caja_impuesto', impuestoId: i });
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await outbox(tx, i, pago, 'pendiente');
      await eliminar(tx, b, i, caja);
      expect(await envio(tx, i)).toMatchObject({ estado: 'pendiente', soporte_id: pago, version: 2 });
      expect((await imp(tx, i)).estado).toBe('pagado');
    });
  });

  it('única liquidación de un solicitado → pierde_liquidacion: sigue solicitado, limpia liquidado_en/valor_liquidado, historial', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, t, i, liq } = await escenario(tx, 'solicitado');
      const r = await eliminar(tx, b, i, liq);
      expect(r.efectoAplicado).toBe('pierde_liquidacion');
      expect(await imp(tx, i)).toMatchObject({ estado: 'solicitado', liquidado_en: null, valor_liquidado: null });
      const h = await filas(tx, sql`SELECT valor_nuevo FROM flito_tramite_historial WHERE tramite_id = ${t} AND campo = 'liquidado_en'`);
      expect(h).toEqual([{ valor_nuevo: null }]);
    });
  });

  it('liquidación de un pagado y pago de un solicitado → solo retiro (estado y valores intactos)', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, i, liq } = await escenario(tx);
      await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      const r = await eliminar(tx, b, i, liq);
      expect(r.efectoAplicado).toBeNull();
      expect((await imp(tx, i)).estado).toBe('pagado');
      expect((await imp(tx, i)).liquidado_en).not.toBeNull();

      const s = await escenario(tx, 'solicitado');
      const pago = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: s.i });
      const r2 = await eliminar(tx, s.b, s.i, pago);
      expect(r2.efectoAplicado).toBeNull();
      expect((await imp(tx, s.i)).estado).toBe('solicitado');
    });
  });
});

// ─────────────────────────── SOAT (B3) y derecho (B4) ───────────────────────────

/** SOAT en `estado` (pagado: con pago, valor y póliza) ligado a un trámite en curso. */
async function escenarioSoat(tx: DTx, estado = 'pagado') {
  const b = await base(tx);
  const v = await vehiculo(tx);
  const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado });
  await tx.execute(sql`UPDATE flito_soat SET numero_poliza = 'POL14783',
      pagado_en = ${estado === 'pagado' ? new Date().toISOString() : null}::timestamptz,
      valor_pagado = ${estado === 'pagado' ? '480000' : null} WHERE id = ${s}`);
  const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });
  return { b, v, s, t };
}
const soatFila = (tx: DTx, s: string) => una(tx, sql`SELECT estado, pagado_en, valor_pagado, numero_poliza FROM flito_soat WHERE id = ${s}`);
const eliminarSoat = (tx: DTx, b: { usuarioId: number; usuario: string }, s: string, soporteId: string, motivo?: string) =>
  cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId, actor: actor(b), motivo }, tx as never);

describeDb('Épica #14783 — Eliminar con cambio de estado: SOAT y derecho (PostgreSQL real, ROLLBACK)', () => {
  it('SOAT: factura única de un pagado → solicitado; limpia pagado_en/valor_pagado, conserva la póliza; historial y evidencia', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s } = await escenarioSoat(tx);
      const f = await soporte(tx, { tipo: 'factura_soat', soatId: s });
      const [vista] = await conCambioSoportes([{ id: f, origen: 'soat', tipo: 'factura_soat' }], tx as never);
      expect(vista!.cambio).toMatchObject({ cambiable: true, eliminable: true, efectoEliminar: 'vuelve_a_solicitado' });

      const r = await eliminarSoat(tx, b, s, f, 'Factura de otra placa');
      expect(r.efectoAplicado).toBe('vuelve_a_solicitado');
      expect(await retirado(tx, f)).toBe(true);
      expect(await soatFila(tx, s)).toMatchObject({ estado: 'solicitado', pagado_en: null, valor_pagado: null, numero_poliza: 'POL14783' });
      const h = await una(tx, sql`SELECT estado_anterior, estado_nuevo, motivo FROM flito_estado_historial WHERE registro_id = ${s} ORDER BY id DESC LIMIT 1`);
      expect(h).toMatchObject({ estado_anterior: 'pagado', estado_nuevo: 'solicitado', motivo: 'Reversa: Comprobante eliminado: Factura de otra placa' });
      const ev = await una(tx, sql`SELECT accion, via, contexto FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev).toMatchObject({ accion: 'eliminado', via: 'cambio', contexto: 'soat' });
    });
  });

  it('SOAT: con otra factura vigente → queda_otro_vigente, efecto null, sigue pagado con su valor', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s } = await escenarioSoat(tx);
      const otra = await soporte(tx, { tipo: 'factura_soat', soatId: s, subido: '2026-11-02T00:00:00Z' });
      const f = await soporte(tx, { tipo: 'factura_soat', soatId: s });
      const [vista] = await conCambioSoportes([{ id: f, origen: 'soat', tipo: 'factura_soat' }], tx as never);
      expect(vista!.cambio).toMatchObject({ efectoEliminar: null, advertenciasEliminar: ['queda_otro_vigente'], devolucionBolsa: null });
      const r = await eliminarSoat(tx, b, s, f);
      expect(r.efectoAplicado).toBeNull();
      expect(await soatFila(tx, s)).toMatchObject({ estado: 'pagado', valor_pagado: '480000.00' });
      expect(await retirado(tx, otra)).toBe(false);
    });
  });

  it('SOAT: con otro SOAT abierto del mismo vehículo → 409 soat_otro_abierto; nada retirado, sigue pagado', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, v, s } = await escenarioSoat(tx);
      const f = await soporte(tx, { tipo: 'factura_soat', soatId: s });
      await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
      await esperarCodigo(eliminarSoat(tx, b, s, f), 409, 'soat_otro_abierto');
      expect(await retirado(tx, f)).toBe(false);
      expect((await soatFila(tx, s)).estado).toBe('pagado');
      expect(await filas(tx, sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${f}`)).toHaveLength(0);
    });
  });

  it('SOAT no pagado: eliminar la factura solo la retira (estado intacto)', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s } = await escenarioSoat(tx, 'solicitado');
      const f = await soporte(tx, { tipo: 'factura_soat', soatId: s });
      const r = await eliminarSoat(tx, b, s, f);
      expect(r.efectoAplicado).toBeNull();
      expect((await soatFila(tx, s)).estado).toBe('solicitado');
      expect(await retirado(tx, f)).toBe(true);
    });
  });

  it('derecho registrado: único comprobante → eliminable=false (derecho_registrado) y el POST responde 409; nada retirado', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
      const d = await derecho(tx, t);
      const f = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      await tx.execute(sql`UPDATE flito_derechos_tramite SET soporte_id = ${f} WHERE id = ${d}`);
      const [vista] = await conCambioSoportes([{ id: f, origen: 'derecho', tipo: 'derecho_tramite' }], tx as never);
      expect(vista!.cambio).toMatchObject({ cambiable: true, eliminable: false, motivoNoEliminable: 'derecho_registrado' });
      await esperarCodigo(
        cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: f, actor: actor(b) }, tx as never),
        409, 'derecho_registrado');
      expect(await retirado(tx, f)).toBe(false);
    });
  });

  it('derecho duplicado (D3): eliminar el que apunta soporte_id → queda_otro_vigente y soporte_id pasa al otro', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
      const d = await derecho(tx, t);
      const otro = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d, subido: '2026-11-02T00:00:00Z' });
      const f = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      await tx.execute(sql`UPDATE flito_derechos_tramite SET soporte_id = ${f} WHERE id = ${d}`);
      const [vista] = await conCambioSoportes([{ id: f, origen: 'derecho', tipo: 'derecho_tramite' }], tx as never);
      expect(vista!.cambio).toMatchObject({ eliminable: true, efectoEliminar: null, advertenciasEliminar: ['queda_otro_vigente'] });

      const r = await cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: f, actor: actor(b) }, tx as never);
      expect(r.efectoAplicado).toBeNull();
      expect(await retirado(tx, f)).toBe(true);
      expect((await una(tx, sql`SELECT soporte_id FROM flito_derechos_tramite WHERE id = ${d}`)).soporte_id).toBe(otro);
    });
  });

  it('derecho duplicado: eliminar el que NO apunta soporte_id → soporte_id no cambia', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const t = await tramite(tx, { vehiculoId: await vehiculo(tx), companiaId: b.companiaA, org: b.org });
      const d = await derecho(tx, t);
      const principal = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      const copia = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      await tx.execute(sql`UPDATE flito_derechos_tramite SET soporte_id = ${principal} WHERE id = ${d}`);
      await cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: copia, actor: actor(b) }, tx as never);
      expect((await una(tx, sql`SELECT soporte_id FROM flito_derechos_tramite WHERE id = ${d}`)).soporte_id).toBe(principal);
    });
  });
});
