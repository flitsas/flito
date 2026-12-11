/**
 * Épica #14783 (ADR-0052) — NÚCLEO de Reemplazar / Eliminar contra PostgreSQL de verdad (ROLLBACK), con un adaptador
 * FALSO: lo propio de cada tipo (OCR, storage, estados, envío a FLIT, bolsa) lo prueban los adaptadores B2-B4.
 *
 * Cubre: retiro a evidencia + historial + audit (sin nombres de archivo), orden de hooks y de locks (R5: bolsa antes del
 * padre, solo si el efecto mueve dinero), 404 de pertenencia, 409 `soporte_ya_cambiado` / `TRAMITE_NO_VIVO` (solo
 * padre descartado o SOAT sin trámites: desde el 2-dic-2026 NO por estado del trámite) / 422 `motivo_requerido` (trámite
 * Aprobado/Entregado sin motivo) / `derecho_registrado` / `confirmacion_requerida`, 422 de solo consulta y de rechazo del documento, y que un rechazo no
 * deja nada escrito. Se salta sin `TEST_DATABASE_URL`. Datos sintéticos.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { URL_BASE } from '../helpers/base-en-tx.js';
import {
  abrirDrizzle, base, cerrarDrizzle, derecho, enTxDrizzle, filas, impuesto, soat, soporte, tramite, una, vehiculo, type DTx,
} from '../helpers/soportes-cambio-fixtures.js';

vi.mock('../../src/services/storage.js', () => ({ firmarDescargaEntidad: (k: string) => `/api/files?k=${k}` }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { cambiarSoporte } = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.service.js');
const ad = await import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.js');
type Adaptador = import('../../src/modules/flito-soportes-cambio/flito-soportes-cambio.adaptadores.js').AdaptadorSoporte;

const orden: string[] = [];
const fake: Adaptador = {
  tipos: ['factura_soat', 'recibo_impuesto', 'recibo_caja_impuesto', 'recibo_impuesto_sin_marca_agua', 'derecho_tramite'],
  preparar: vi.fn(async (e) => (e.archivo.originalname.includes('ilegible')
    ? { ok: false as const, codigo: 'ilegible' as const }
    : { ok: true as const, preparado: { nombreArchivo: e.archivo.originalname, contentType: 'application/pdf', storageKey: 't14783/nuevo.pdf', hash: 'f'.repeat(64) } })),
  aplicar: vi.fn(async (tx, e) => {
    orden.push('aplicar');
    const [n] = (await tx.execute(sql`INSERT INTO flito_soportes (tipo, nombre_archivo, content_type, tamano_bytes, storage_key, hash, soat_id, impuesto_id, derecho_id, subido_por_nombre)
      VALUES (${e.anterior.tipo}, ${e.preparado.nombreArchivo}, 'application/pdf', 8, ${e.preparado.storageKey}, ${e.preparado.hash},
              ${e.anterior.soatId}, ${e.anterior.impuestoId}, ${e.anterior.derechoId}, ${e.actor.username}) RETURNING id, subido_en`)) as unknown as { id: string; subido_en: string }[];
    return { nuevo: { id: String(n!.id), tipo: e.anterior.tipo, nombreArchivo: e.preparado.nombreArchivo, storageKey: e.preparado.storageKey, subidoEn: new Date(n!.subido_en) } };
  }),
  antesDeBloquearPadre: vi.fn(async () => { orden.push('bolsa'); }),
  antesDeEscribir: vi.fn(async () => { orden.push('antesDeEscribir'); }),
  alRetirar: vi.fn(async () => { orden.push('alRetirar'); }),
};

const describeDb = URL_BASE ? describe : describe.skip;
beforeAll(() => { abrirDrizzle(); ad.registrarAdaptador(fake); });
afterAll(async () => { ad.quitarAdaptadorParaPruebas(fake); await cerrarDrizzle(); });
beforeEach(() => { orden.length = 0; vi.clearAllMocks(); });

const archivo = (nombre = 'nuevo.pdf') => ({ buffer: Buffer.from('%PDF-1.4'), originalname: nombre, mimetype: 'application/pdf', size: 8 });
const actor = (b: { usuarioId: number; usuario: string }) => ({ userId: b.usuarioId, username: b.usuario, role: 'admin' });

async function esperarCodigo(p: Promise<unknown>, status: number, codigo: string): Promise<Record<string, unknown>> {
  try { await p; } catch (e) {
    const err = e as { status?: number; codigo?: string; extra?: Record<string, unknown> };
    expect({ status: err.status, codigo: err.codigo }).toEqual({ status, codigo });
    return err.extra ?? {};
  }
  throw new Error(`se esperaba ${status} ${codigo}`);
}

/** Trámite en curso con SOAT pagado y su factura. */
async function escenarioSoat(tx: DTx, estadoSoat = 'pagado', tramiteOpts: { fechaAprobacion?: string } = {}) {
  const b = await base(tx);
  const v = await vehiculo(tx);
  const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: estadoSoat });
  const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s, ...tramiteOpts });
  const f = await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'factura-vieja.pdf' });
  return { b, v, s, t, f };
}

const estadoSoporte = (tx: DTx, id: string) =>
  una(tx, sql`SELECT descartado, retirado_en IS NOT NULL AS retirado, retiro_accion, retirado_por_id FROM flito_soportes WHERE id = ${id}`);

describeDb('Épica #14783 — núcleo Reemplazar (PostgreSQL real, ROLLBACK)', () => {
  it('retira el anterior a evidencia, inserta el nuevo, deja historial en cada trámite del SOAT y audit sin nombres', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, v, s, t, f } = await escenarioSoat(tx);
      const t2 = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });

      const r = await cambiarSoporte({ accion: 'reemplazar', entrada: { contexto: 'tramite', id: t }, soporteId: f, actor: actor(b), archivo: archivo() }, tx as never);

      expect(r.accion).toBe('reemplazado');
      expect(r.soporteVigente).toMatchObject({ tipo: 'factura_soat', nombreArchivo: 'nuevo.pdf', url: '/api/files?k=t14783/nuevo.pdf' });
      expect(r.efectoAplicado).toBeNull();
      expect(await estadoSoporte(tx, f)).toMatchObject({ descartado: false, retirado: true, retiro_accion: 'reemplazado', retirado_por_id: b.usuarioId });
      const ev = await una(tx, sql`SELECT * FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev).toMatchObject({ accion: 'reemplazado', via: 'cambio', contexto: 'tramite', tramite_id: t, soat_id: s, soporte_anterior_id: f,
        soporte_vigente_id: r.soporteVigente!.id, nombre_anterior: 'factura-vieja.pdf', nombre_vigente: 'nuevo.pdf', ya_enviado_a_flit: false });
      const h = await filas(tx, sql`SELECT tramite_id, valor_anterior, valor_nuevo, origen FROM flito_tramite_historial WHERE campo = 'soporte:factura_soat' AND tramite_id IN (${t}, ${t2})`);
      expect(h).toHaveLength(2);
      expect(h[0]).toMatchObject({ valor_anterior: 'factura-vieja.pdf', valor_nuevo: 'nuevo.pdf', origen: 'usuario' });
      const a = await una(tx, sql`SELECT resource, resource_id, detail FROM audit_logs WHERE resource_id = ${s} ORDER BY id DESC LIMIT 1`);
      expect(a.resource).toBe('flito_soat');
      expect(String(a.detail)).toContain(`Soporte factura_soat reemplazado desde tramite ${t}: ${f} → ${r.soporteVigente!.id}. Hash ${'f'.repeat(64)}.`);
      expect(String(a.detail)).not.toMatch(/factura-vieja|nuevo\.pdf/);
      // Sin efecto que mueva dinero, el hook de bolsa recibe efecto null y nada más; la bolsa va antes que aplicar.
      expect(fake.antesDeBloquearPadre).toHaveBeenCalledWith(expect.anything(), { tipo: 'soat', id: s }, null, 'reemplazar');
      expect(orden).toEqual(['bolsa', 'antesDeEscribir', 'aplicar']);
    });
  });

  it('rechazo del documento → 422 con su código y nada escrito (el soporte sigue vigente, sin evidencia)', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, t, f } = await escenarioSoat(tx);
      await esperarCodigo(cambiarSoporte({ accion: 'reemplazar', entrada: { contexto: 'tramite', id: t }, soporteId: f, actor: actor(b), archivo: archivo('ilegible.pdf') }, tx as never), 422, 'ilegible');
      expect(await estadoSoporte(tx, f)).toMatchObject({ retirado: false });
      expect((await filas(tx, sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${f}`))).toHaveLength(0);
      expect(fake.aplicar).not.toHaveBeenCalled();
    });
  });

  it('el mismo soporte dos veces → la segunda es 409 soporte_ya_cambiado', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, t, f } = await escenarioSoat(tx);
      const p = { accion: 'reemplazar' as const, entrada: { contexto: 'tramite' as const, id: t }, soporteId: f, actor: actor(b), archivo: archivo() };
      await cambiarSoporte(p, tx as never);
      await esperarCodigo(cambiarSoporte(p, tx as never), 409, 'soporte_ya_cambiado');
    });
  });

  // Decisión 2-dic-2026: se cambia en CUALQUIER estado del trámite; Aprobado/Entregado exigen motivo (422 antes de preparar).
  const ESTADOS: [string, { fechaAprobacion?: string; estado?: string; flitEstado?: string }, boolean][] = [
    ['Aprobado (fecha de aprobación)', { fechaAprobacion: '2026-11-20T00:00:00Z' }, true],
    ['Aprobado (flit_estado)', { flitEstado: 'Aprobado' }, true],
    ['Entregado', { estado: 'entregado', flitEstado: 'Entregado' }, true],
    ['Anulado', { estado: 'anulado', flitEstado: 'Anulado' }, false],
    ['Revocado', { estado: 'anulado', flitEstado: 'Revocado' }, false],
    ['Rechazado', { flitEstado: 'Rechazado' }, false],
    ['Asignado', { estado: 'asignado' }, false],
  ];

  for (const [nombre, opts, obligatorio] of ESTADOS) {
    it(`trámite ${nombre}: Reemplazar y Eliminar permitidos${obligatorio ? ' con motivo' : ' (motivo opcional)'}`, async () => {
      await enTxDrizzle(async (tx) => {
        const { b, t, f } = await escenarioSoat(tx, 'pagado', opts);
        const entrada = { contexto: 'tramite' as const, id: t };
        const r = await cambiarSoporte({ accion: 'reemplazar', entrada, soporteId: f, actor: actor(b), archivo: archivo(), motivo: obligatorio ? 'comprobante duplicado' : undefined }, tx as never);
        expect(r.accion).toBe('reemplazado');
        expect(fake.preparar).toHaveBeenCalledTimes(1);
        const a = await una(tx, sql`SELECT detail FROM audit_logs WHERE resource = 'flito_soat' ORDER BY id DESC LIMIT 1`);
        if (obligatorio) expect(String(a.detail)).toContain('Comprobante reemplazado: comprobante duplicado.');
        else expect(String(a.detail)).not.toContain('Comprobante reemplazado');
        const e = await cambiarSoporte({ accion: 'eliminar', entrada, soporteId: r.soporteVigente!.id, actor: actor(b), motivo: obligatorio ? 'sobra el viejo' : undefined }, tx as never);
        expect(e.accion).toBe('eliminado');
      });
    });
  }

  for (const [nombre, opts] of ESTADOS.filter(([, , o]) => o)) {
    it(`trámite ${nombre} sin motivo (vacío o solo espacios) → 422 motivo_requerido; nada escrito ni archivado`, async () => {
      await enTxDrizzle(async (tx) => {
        const { b, t, f } = await escenarioSoat(tx, 'pagado', opts);
        const entrada = { contexto: 'tramite' as const, id: t };
        for (const motivo of [undefined, '', '   ']) {
          await esperarCodigo(cambiarSoporte({ accion: 'reemplazar', entrada, soporteId: f, actor: actor(b), archivo: archivo(), motivo }, tx as never), 422, 'motivo_requerido');
          await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada, soporteId: f, actor: actor(b), motivo }, tx as never), 422, 'motivo_requerido');
        }
        expect(fake.preparar).not.toHaveBeenCalled(); // antes de archivar el archivo nuevo
        expect(fake.aplicar).not.toHaveBeenCalled();
        expect(fake.alRetirar).not.toHaveBeenCalled();
        expect(await estadoSoporte(tx, f)).toMatchObject({ retirado: false });
        expect(await filas(tx, sql`SELECT 1 FROM flito_soporte_evidencias WHERE soporte_anterior_id = ${f}`)).toHaveLength(0);
        expect(await filas(tx, sql`SELECT 1 FROM audit_logs WHERE detail LIKE ${`%${f}%`}`)).toHaveLength(0);
      });
    });
  }

  it('SOAT con un trámite Aprobado entre varios → el motivo es obligatorio también desde el SOAT; el motivo queda en el audit del Reemplazar', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, v, s, f } = await escenarioSoat(tx, 'pagado', { fechaAprobacion: '2026-11-20T00:00:00Z' });
      await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, soatId: s });
      const entrada = { contexto: 'soat' as const, id: s };
      await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada, soporteId: f, actor: actor(b) }, tx as never), 422, 'motivo_requerido');
      await cambiarSoporte({ accion: 'eliminar', entrada, soporteId: f, actor: actor(b), motivo: 'viejo' }, tx as never);
      const a = await una(tx, sql`SELECT detail FROM audit_logs WHERE resource = 'flito_soat' ORDER BY id DESC LIMIT 1`);
      expect(String(a.detail)).toContain('Comprobante eliminado: viejo.');
    });
  });

  it('SOAT sin trámites → 409 TRAMITE_NO_VIVO (sin_tramites sigue siendo solo consulta)', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const s = await soat(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org, estado: 'solicitado' });
      const f = await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'f.pdf' });
      await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b), motivo: 'x' }, tx as never), 409, 'TRAMITE_NO_VIVO');
    });
  });

  it('soporte de otro registro → 404 no_encontrado (pertenencia)', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, t } = await escenarioSoat(tx);
      const otro = await escenarioSoat(tx);
      await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: otro.f, actor: actor(b) }, tx as never), 404, 'no_encontrado');
    });
  });

  it('solo consulta: con una revisión sin resolver → 422 tipo_no_cambiable + en_revision', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s, f } = await escenarioSoat(tx);
      await tx.execute(sql`INSERT INTO flito_revisiones (modulo, motivo, detalle, soporte_id, extraccion) VALUES ('soat', 'placa', 'x', ${f}, '{}'::jsonb)`);
      const extra = await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b) }, tx as never), 422, 'tipo_no_cambiable');
      expect(extra.motivo).toBe('en_revision');
    });
  });
});

describeDb('Épica #14783 — núcleo Eliminar (PostgreSQL real, ROLLBACK)', () => {
  it('factura única de un SOAT pagado: efecto vuelve_a_solicitado → bolsa ANTES del padre, alRetirar con el efecto y motivo', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s, t, f } = await escenarioSoat(tx);
      const r = await cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b), motivo: 'factura anulada' }, tx as never);
      expect(r).toMatchObject({ accion: 'eliminado', efectoAplicado: 'vuelve_a_solicitado', soporteVigente: null });
      expect(orden).toEqual(['bolsa', 'antesDeEscribir', 'alRetirar']);
      expect(fake.antesDeBloquearPadre).toHaveBeenCalledWith(expect.anything(), { tipo: 'soat', id: s }, 'vuelve_a_solicitado', 'eliminar');
      expect(fake.alRetirar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        efecto: 'vuelve_a_solicitado', quedaVigente: null, motivoTexto: 'Comprobante eliminado: factura anulada',
      }));
      const ev = await una(tx, sql`SELECT accion, soporte_vigente_id, contexto, tramite_id FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev).toMatchObject({ accion: 'eliminado', soporte_vigente_id: null, contexto: 'soat', tramite_id: null });
      const h = await una(tx, sql`SELECT valor_nuevo FROM flito_tramite_historial WHERE tramite_id = ${t} AND campo = 'soporte:factura_soat'`);
      expect(h.valor_nuevo).toBeNull();
      const a = await una(tx, sql`SELECT detail FROM audit_logs WHERE resource_id = ${s} ORDER BY id DESC LIMIT 1`);
      expect(String(a.detail)).toContain('Estado pagado→solicitado.');
      expect(String(a.detail)).toContain('Comprobante eliminado: factura anulada.');
    });
  });

  it('con otra factura vigente: efecto null y quedaVigente es la otra; sin motivo → «(sin motivo)»', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s, f } = await escenarioSoat(tx);
      const otra = await soporte(tx, { tipo: 'factura_soat', soatId: s, nombre: 'factura-dup.pdf' });
      const r = await cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b) }, tx as never);
      expect(r.efectoAplicado).toBeNull();
      expect(fake.antesDeBloquearPadre).toHaveBeenCalledWith(expect.anything(), { tipo: 'soat', id: s }, null, 'eliminar');
      expect(fake.alRetirar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        efecto: null, quedaVigente: { id: otra, tipo: 'factura_soat' }, motivoTexto: 'Comprobante eliminado (sin motivo)',
      }));
    });
  });

  it('único comprobante de un derecho registrado → 409 derecho_registrado; con otro vigente se elimina', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const d = await derecho(tx, t);
      const s1 = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: s1, actor: actor(b) }, tx as never), 409, 'derecho_registrado');
      const s2 = await soporte(tx, { tipo: 'derecho_tramite', derechoId: d });
      const r = await cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'tramite', id: t }, soporteId: s1, actor: actor(b) }, tx as never);
      expect(r.accion).toBe('eliminado');
      expect(fake.alRetirar).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ quedaVigente: { id: s2, tipo: 'derecho_tramite' } }));
    });
  });

  it('pago de un impuesto pagado ya enviado a FLIT: sin confirmar → 409 confirmacion_requerida y nada cambia; confirmado → evidencia ya_enviado_a_flit', async () => {
    await enTxDrizzle(async (tx) => {
      const b = await base(tx);
      const v = await vehiculo(tx);
      const t = await tramite(tx, { vehiculoId: v, companiaId: b.companiaA, org: b.org });
      const i = await impuesto(tx, { tramiteId: t, companiaId: b.companiaA, org: b.org, estado: 'pagado' });
      const p = await soporte(tx, { tipo: 'recibo_impuesto', impuestoId: i });
      await tx.execute(sql`INSERT INTO flito_impuesto_envios_flit2 (impuesto_id, estado, soporte_id, destino, enviado_en)
        VALUES (${i}, 'enviado', ${p}, 'flit2', now())`);
      const peticion = { accion: 'eliminar' as const, entrada: { contexto: 'impuesto' as const, id: i }, soporteId: p, actor: actor(b) };

      const extra = await esperarCodigo(cambiarSoporte(peticion, tx as never), 409, 'confirmacion_requerida');
      expect(extra.advertencias).toEqual(['ya_enviado_a_flit']);
      expect(await estadoSoporte(tx, p)).toMatchObject({ retirado: false });

      const r = await cambiarSoporte({ ...peticion, confirmarIrreversible: true }, tx as never);
      expect(r.efectoAplicado).toBe('vuelve_a_solicitado');
      const ev = await una(tx, sql`SELECT ya_enviado_a_flit, tramite_id FROM flito_soporte_evidencias WHERE id = ${r.evidenciaId}`);
      expect(ev).toMatchObject({ ya_enviado_a_flit: true, tramite_id: t });
      const a = await una(tx, sql`SELECT resource, detail FROM audit_logs WHERE resource_id = ${i} ORDER BY id DESC LIMIT 1`);
      expect(a.resource).toBe('flito_impuesto');
      expect(String(a.detail)).toContain('Comprobante ya enviado a FLIT');
    });
  });

  it('tipo cambiable SIN adaptador registrado (transición B2-B4) → 422 tipo_no_cambiable / tipo_no_admitido', async () => {
    ad.quitarAdaptadorParaPruebas(fake);
    try {
      await enTxDrizzle(async (tx) => {
        const { b, s, f } = await escenarioSoat(tx);
        const extra = await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b) }, tx as never), 422, 'tipo_no_cambiable');
        expect(extra.motivo).toBe('tipo_no_admitido');
      });
    } finally { ad.registrarAdaptador(fake); }
  });

  it('SOAT descartado → 409 TRAMITE_NO_VIVO', async () => {
    await enTxDrizzle(async (tx) => {
      const { b, s, f } = await escenarioSoat(tx, 'solicitado');
      await tx.execute(sql`UPDATE flito_soat SET estado = 'descartado', descartado_en = now(), motivo_descarte = 'anulado' WHERE id = ${s}`);
      await esperarCodigo(cambiarSoporte({ accion: 'eliminar', entrada: { contexto: 'soat', id: s }, soporteId: f, actor: actor(b) }, tx as never), 409, 'TRAMITE_NO_VIVO');
    });
  });
});
