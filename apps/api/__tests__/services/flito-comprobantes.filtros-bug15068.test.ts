process.env.TZ = 'UTC';
/** Bug #15068 — filtros del listado (trámite, placa, sin descuento en bolsa) y sugerencia de concepto. SQL renderizado. */
import { describe, it, expect, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
vi.mock('../../src/db/client.js', () => ({ db: {} }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn(), presignedGetEntityDocument: vi.fn(), getEntityDocumentStream: vi.fn() }));

const { condicionesListado, condicionSinDescuentoBolsa, normalizarLlave, sugerenciaDe } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
const render = (q: ReturnType<typeof condicionesListado>) => new PgDialect().sqlToQuery(q!);

describe('filtros del listado', () => {
  it('«sin descuento en bolsa»: aplicado + pago + trámite + valor > 0 y NOT EXISTS de salida/consumo vivos (comprobante o trámite×concepto)', () => {
    const { sql, params } = render(condicionSinDescuentoBolsa());
    expect(sql).toMatch(/not exists \(select 1 from "flito_bolsas_unicas_movimientos"/i);
    expect(sql).toContain("like 'salida:%'");
    expect(sql).toContain("like 'consumo:%'");
    expect(sql).toMatch(/"comprobante_id" = "flito_comprobantes"\."id"/);
    expect(sql).toMatch(/"tramite_id" = "flito_comprobantes"\."tramite_id" and .*"concepto" = "flito_comprobantes"\."concepto"/);
    expect(sql).toMatch(/coalesce\("flito_comprobantes"\."valor", 0\) > 0/);
    expect(sql).toContain("\"tipo\" = 'salida'");
    expect(params).toEqual(['aplicado', true]);
  });

  it('trámite y placa combinados con el resto: prefijo normalizado y con LIKE escapado', () => {
    const { sql, params } = render(condicionesListado({ estado: 'aplicado', concepto: 'derecho', idFlit: 'F-1_%', placa: 'ABC', sinDescuentoBolsa: true, page: 1, pageSize: 50 }));
    expect(sql).toMatch(/upper\(replace\("flito_tramites"\."id_flit"/);
    expect(sql).toMatch(/regexp_replace\("vehicles"\."plate"/);
    expect(sql).toContain('not exists');
    expect(params).toEqual(expect.arrayContaining(['aplicado', 'derecho', 'F-1\\_\\%%', 'ABC%']));
  });

  it('normalizarLlave: mayúsculas y solo A-Z0-9', () => expect(normalizarLlave(' ab-c 123 ')).toBe('ABC123'));
});

describe('sugerenciaConcepto', () => {
  const base = { estado: 'aplicado', esPago: true, concepto: 'tramite_digital', ocrConcepto: null };
  it('el tipo de documento manda: recibo de derecho aplicado como otro concepto → derecho', () => {
    expect(sugerenciaDe({ ...base, tipoDocumento: 'recibo_derecho' })).toBe('derecho');
    expect(sugerenciaDe({ ...base, tipoDocumento: 'factura_soat' })).toBe('soat');
    expect(sugerenciaDe({ ...base, tipoDocumento: 'recibo_caja_impuesto' })).toBe('impuesto');
  });
  it('sin evidencia, coincidente, documentación o descartado → null', () => {
    expect(sugerenciaDe({ ...base, tipoDocumento: 'cuenta_cobro' })).toBeNull();
    expect(sugerenciaDe({ ...base, concepto: 'derecho', tipoDocumento: 'recibo_derecho' })).toBeNull();
    expect(sugerenciaDe({ ...base, esPago: false, tipoDocumento: 'recibo_derecho' })).toBeNull();
    expect(sugerenciaDe({ ...base, estado: 'descartado', tipoDocumento: 'recibo_derecho' })).toBeNull();
  });
  it('si el tipo no concluye, el concepto leído por el OCR con confianza; uno desconocido se ignora', () => {
    expect(sugerenciaDe({ ...base, tipoDocumento: 'cuenta_cobro', ocrConcepto: 'logistica' })).toBe('logistica');
    expect(sugerenciaDe({ ...base, tipoDocumento: 'cuenta_cobro', ocrConcepto: 'inventado' })).toBeNull();
  });
});
