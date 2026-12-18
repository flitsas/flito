// Épica #14712 (delta D1 + RN-14) — la elegibilidad es SQL (motor pull). Se comprueba el texto de la sentencia: de
// dónde parte, por dónde alcanza los soportes y qué excluye para la idempotencia. La paridad de la firma SQL ↔ TS se
// verificó además contra Postgres local (P6, HANDOFF).
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { TIPOS_BD_POR_TIPO_ENVIO_SOPORTES } from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({ db: { execute: vi.fn() }, getPoolStats: vi.fn() }));

const { sentenciaCandidatos, sentenciaSoportesDeTramite, firmaSql, MAPEO_TIPOS_SOPORTE_ENVIO } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.elegibilidad.js');
const { sentenciaTomaEnvioSoportes, sentenciaEncolar } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.cola.js');

const dialecto = new PgDialect();
const texto = (q: Parameters<PgDialect['sqlToQuery']>[0]) => dialecto.sqlToQuery(q);
const plano = (s: string) => s.replace(/\s+/g, ' ');
const CONFIG = '22222222-2222-4222-8222-222222222222';
const REF = new Date('2026-12-01T05:00:00Z');

describe('RN-14 — un soporte sin trámite asociado no es elegible por construcción', () => {
  const q = plano(texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat', 'impuesto', 'derecho_transito'], modo: 'real', elegibleDesde: REF })).sql);
  it('la consulta parte de flito_tramites de la compañía', () => {
    expect(q).toContain('FROM flito_tramites t');
    expect(q).toContain('WHERE t.compania_id = $');
  });
  it('cada soporte se alcanza SOLO por su padre ligado al trámite (soat_id / impuesto / derecho)', () => {
    expect(q).toContain('JOIN flito_soportes sp ON sp.soat_id = s.id');
    expect(q).toContain('s.id = t.soat_id');
    expect(q).toContain('JOIN flito_soportes sp ON sp.impuesto_id = i.id');
    expect(q).toContain('i.tramite_id = t.id');
    expect(q).toContain('JOIN flito_soportes sp ON sp.derecho_id = d.id');
    expect(q).toContain('d.tramite_id = t.id');
    // Ningún camino lee flito_soportes suelto (sin padre): los tres FROM de soportes van por JOIN a su padre.
    expect(q.match(/FROM flito_soportes/g)).toBeNull();
  });
  it('soporte vigente (ni descartado ni retirado), padre no descartado, y adjuntable: PDF, JPEG o PNG (Q3)', () => {
    expect(q).toContain('sp.descartado = false AND sp.retirado_en IS NULL');
    expect(q).toContain("s.estado <> 'descartado'");
    expect(q).toContain("i.estado <> 'descartado'");
    expect(q).toContain("lower(btrim(split_part(so.content_type, ';', 1))) IN ('application/pdf', 'image/jpeg', 'image/png')");
  });
  it('Q7: el estado del trámite no filtra (solo padre descartado y los tipos de BD del mapeo)', () => {
    expect(q).not.toMatch(/\bt\.estado\b/);
    expect(q).not.toMatch(/\bt\.descartado\b/);
  });
  it('decisión B: SOAT = solo factura_soat; impuesto = solo el pago; derecho de tránsito = valor BD derecho_tramite', () => {
    expect(q).toContain("s.id = t.soat_id AND sp.tipo IN ('factura_soat') AND s.estado <> 'descartado'");
    expect(q).toContain("i.tramite_id = t.id AND sp.tipo IN ('recibo_caja_impuesto') AND i.estado <> 'descartado'");
    expect(q).toContain("d.tramite_id = t.id AND sp.tipo IN ('derecho_tramite')");
  });
  it('DESV-1: el anexo del SOAT (documento_adicional_soat) no cuenta como «SOAT presente»', () => {
    expect(TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.soat).toEqual(['factura_soat']);
    expect(q).not.toContain("'documento_adicional_soat'");
  });
  it('P-1: impuesto presente exige el pago; la liquidación y el recibo con marca de agua no cuentan', () => {
    expect(TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.impuesto).toEqual(['recibo_caja_impuesto']);
    expect(q).not.toContain("'recibo_impuesto'");
    expect(q).not.toContain("'recibo_impuesto_sin_marca_agua'");
  });
  it('DESV-2: el tipo del envío es derecho_transito y mapea al valor almacenado derecho_tramite', () => {
    expect(TIPOS_BD_POR_TIPO_ENVIO_SOPORTES.derecho_transito).toEqual(['derecho_tramite']);
  });
  it('decisión B: factura_venta, comprobante_pago, documento_tramite y el anexo del SOAT no cuentan', () => {
    for (const tipo of ['factura_venta', 'comprobante_pago', 'documento_tramite', 'documento_adicional_soat']) {
      expect(q).not.toContain(`'${tipo}'`);
    }
  });
  it('el mapeo tipo → dominio vive en un único lugar (MAPEO_TIPOS_SOPORTE_ENVIO), del que salen las sentencias', () => {
    expect(MAPEO_TIPOS_SOPORTE_ENVIO.map((m) => m.tipo)).toEqual(['soat', 'impuesto', 'derecho_transito']);
    for (const m of MAPEO_TIPOS_SOPORTE_ENVIO) {
      expect(q).toContain(m.padre);
      expect(q).toContain(m.atadoAlTramite);
    }
  });
});

describe('idempotencia (D1 + Bug #15200)', () => {
  it('modo real: pendiente y enviado anclados a config_id (multi-programación = dos correos)', () => {
    const { sql: s, params } = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat'], modo: 'real', elegibleDesde: REF }));
    const q = plano(s);
    expect(q).toContain("o.estado = 'pendiente'");
    expect(q).toMatch(/o\.config_id = \$\d+::uuid/);
    expect(q).toMatch(/r\.config_id = \$\d+::uuid\s+AND r\.firma_soportes = l\.firma AND r\.resultado = 'enviado'/);
    expect(q).toMatch(/r\.resultado IN \('error','omitido'\) AND r\.modo = \$\d+ AND r\.config_id = \$\d+::uuid/);
    expect(params).toContain('real');
  });
  it('modo prueba: el envío previo solo cuenta si fue con ESTA versión de la config', () => {
    const q = plano(texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat'], modo: 'prueba', elegibleDesde: REF })).sql);
    expect(q).toMatch(/r\.config_id = \$\d+::uuid\s+AND r\.firma_soportes = l\.firma AND r\.resultado = 'enviado'/);
  });
  it('la firma SQL concatena `tipo:hash` en orden alfabético (misma fórmula que firmaSoportes)', () => {
    const q = plano(texto(firmaSql(['soat', 'derecho_transito', 'impuesto'])).sql);
    expect(q).toContain("encode(sha256(convert_to(concat_ws('|', 'derecho_transito:' || de.hash, 'impuesto:' || im.hash, 'soat:' || so.hash), 'UTF8')), 'hex')");
  });
  it('un tipo que la config no pide ni se consulta (interruptor en el WHERE del LATERAL)', () => {
    const { params } = texto(sentenciaSoportesDeTramite('11111111-1111-4111-8111-111111111111', ['soat']));
    expect(params.filter((p) => p === true)).toHaveLength(1);
    expect(params.filter((p) => p === false)).toHaveLength(2);
  });
  it('la misma lectura trae los datos del asunto: placa, ID FLIT, tipo de trámite y nombre de la compañía (sin N+1)', () => {
    const q = plano(texto(sentenciaSoportesDeTramite('11111111-1111-4111-8111-111111111111', ['soat'])).sql);
    expect(q).toContain('SELECT t.id AS tramite_id, t.compania_id, t.plate_complete, t.id_flit, t.tipo_tramite, '
      + '(SELECT cl.name FROM clients cl WHERE cl.id = t.compania_id) AS compania_nombre,');
  });
});

describe('Q2 — disparo al asociar: pasada incremental', () => {
  const DESDE = new Date('2026-12-10T13:25:00Z');
  const conDesde = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat', 'impuesto'], modo: 'real', elegibleDesde: REF, desde: DESDE }));
  const q = plano(conDesde.sql);
  it('solo evalúa trámites de la compañía con un soporte cuyo vínculo cambió desde la pasada anterior', () => {
    expect(q).toContain('AND t.id IN (');
    expect(q.match(/sp\.vinculo_cambiado_en >= \$\d+::timestamptz/g)).toHaveLength(2);
    expect(conDesde.params).toContain(DESDE.toISOString());
  });
  it('sube al trámite por el padre (RN-14): ningún soporte suelto, y solo los tipos que la config pide', () => {
    expect(q.match(/FROM flito_soportes/g)).toBeNull();
    expect(q).toContain('JOIN flito_tramites t ON s.id = t.soat_id');
    expect(q).toContain('JOIN flito_tramites t ON i.tramite_id = t.id');
    expect(q).not.toContain('JOIN flito_tramites t ON d.tramite_id = t.id');
  });
  it('conserva la idempotencia del slot (pendiente viva, enviado con la misma firma, error/omitido de la config)', () => {
    expect(q).toContain("o.estado = 'pendiente'");
    expect(q).toContain("r.resultado = 'enviado'");
    expect(q).toContain("r.resultado IN ('error','omitido')");
  });
  it('el latido solo mira cambios de los tipos de BD que cuentan (un factura_venta nuevo no re-evalúa)', () => {
    expect(q).toMatch(/sp\.vinculo_cambiado_en >= \$\d+::timestamptz AND sp\.tipo IN \('factura_soat'\) AND t\.compania_id = \$\d+/);
  });
});

describe('decisión A — histórico: solo lo que quedó listo desde la referencia de la config', () => {
  it('«quedó listo» = GREATEST de COALESCE(vinculo_cambiado_en, subido_en) de los soportes pedidos ≥ elegibleDesde', () => {
    const { sql: s, params } = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat', 'impuesto'], modo: 'real', elegibleDesde: REF }));
    const q = plano(s);
    expect(q).toContain('COALESCE(sp.vinculo_cambiado_en, sp.subido_en) AS listo_en');
    expect(q).toMatch(/AND GREATEST\(so\.listo_en, im\.listo_en\) >= \$\d+::timestamptz/);
    expect(params).toContain(REF.toISOString());
  });
  it('sin `desde` (barrido del slot) busca entre los tocados DESDE LA REFERENCIA, no el histórico entero', () => {
    const { sql: s, params } = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat'], modo: 'real', elegibleDesde: REF }));
    const q = plano(s);
    expect(q).toContain('AND t.id IN (');
    expect(q.match(/sp\.vinculo_cambiado_en >= \$\d+::timestamptz/g)).toHaveLength(1);
    expect(params.filter((p) => p === REF.toISOString())).toHaveLength(2);
  });
  it('un `desde` anterior a la referencia no abre la ventana hacia atrás (manda la referencia)', () => {
    const ANTES = new Date('2026-11-20T00:00:00Z');
    const { params } = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat'], modo: 'real', elegibleDesde: REF, desde: ANTES }));
    expect(params).not.toContain(ANTES.toISOString());
    expect(params.filter((p) => p === REF.toISOString())).toHaveLength(2);
  });
  it('con `desde` posterior, la ventana del latido es `desde` y la referencia sigue filtrando lo listo', () => {
    const DESDE = new Date('2026-12-10T13:25:00Z');
    const { params } = texto(sentenciaCandidatos({ companiaId: 7, configId: CONFIG, tipos: ['soat'], modo: 'real', elegibleDesde: REF, desde: DESDE }));
    expect(params).toContain(DESDE.toISOString());
    expect(params).toContain(REF.toISOString());
  });
});

describe('cola (D1/D7 + Bug #15200)', () => {
  it('encolar automático: ON CONFLICT (tramite_id, config_id) pendiente', () => {
    const q = plano(texto(sentenciaEncolar({
      tramiteId: CONFIG, companiaId: 7, configId: CONFIG, firmaSoportes: 'f'.repeat(64), origenCola: 'automatico',
    })).sql);
    expect(q).toContain("ON CONFLICT (tramite_id, config_id) WHERE estado = 'pendiente' AND config_id IS NOT NULL DO NOTHING");
  });
  it('encolar manual libre: ON CONFLICT (tramite_id, compania_id) pendiente sin config_id', () => {
    const q = plano(texto(sentenciaEncolar({
      tramiteId: CONFIG, companiaId: 7, firmaSoportes: 'f'.repeat(64), origenCola: 'manual',
    })).sql);
    expect(q).toContain("ON CONFLICT (tramite_id, compania_id) WHERE estado = 'pendiente' AND config_id IS NULL DO NOTHING");
  });
  it('la toma usa SKIP LOCKED + arrendamiento; con config_id exige abierta activa|en_prueba; manual sin config_id pasa', () => {
    const q = plano(texto(sentenciaTomaEnvioSoportes({ limite: 5, tomadoPor: 'h', ahora: new Date('2026-12-10T13:00:00Z') })).sql);
    expect(q).toContain('FOR UPDATE OF o SKIP LOCKED');
    expect(q).toContain("c.estado IN ('activa', 'en_prueba')");
    expect(q).toContain("o.config_id IS NULL AND o.origen_cola IN ('manual', 'reenvio')");
    expect(q).toContain('version = x.version + 1');
  });
  it('la toma con el motor apagado excluye `automatico`; encendida (o por defecto) incluye todo', () => {
    const base = { limite: 5, tomadoPor: 'h', ahora: new Date('2026-12-10T13:00:00Z') };
    const apagado = texto(sentenciaTomaEnvioSoportes({ ...base, incluirAutomaticos: false }));
    expect(plano(apagado.sql)).toContain("OR o.origen_cola <> 'automatico'");
    expect(apagado.params).toContain(false);
    expect(texto(sentenciaTomaEnvioSoportes({ ...base, incluirAutomaticos: true })).params).toContain(true);
    expect(texto(sentenciaTomaEnvioSoportes(base)).params).toContain(true);
  });
  it('encolar con promoción solo pisa una pendiente `automatico` (rama sin config_id)', () => {
    const e = { tramiteId: CONFIG, companiaId: 7, firmaSoportes: 'f'.repeat(64), origenCola: 'manual' as const, promoverAutomatica: true };
    const q = plano(texto(sentenciaEncolar(e)).sql);
    expect(q).toContain('DO UPDATE');
    expect(q).toContain("WHERE flito_envio_soportes_outbox.origen_cola = 'automatico'");
  });
  // Bug #15151 — array JS suelto en drizzle → ($1,$2) record → 500 en /enviar (manual masa)
  it('encolar manual enlaza tipos_soporte y tramites_agrupados con sql.param (::text[] / ::uuid[])', () => {
    const t2 = '33333333-3333-4333-8333-333333333333';
    const q = texto(sentenciaEncolar({
      tramiteId: CONFIG,
      companiaId: 7,
      firmaSoportes: 'f'.repeat(64),
      origenCola: 'manual',
      tiposSoporte: ['derecho_transito', 'soat'],
      tramitesAgrupados: [CONFIG, t2],
      destinatariosOverride: { para: ['a@x.co'], cc: [] },
    }));
    const sql = plano(q.sql);
    expect(sql).toContain('::text[]');
    expect(sql).toContain('::uuid[]');
    expect(sql).toContain('::jsonb');
    expect(q.params).toEqual(expect.arrayContaining([
      ['derecho_transito', 'soat'],
      [CONFIG, t2],
    ]));
  });
});
