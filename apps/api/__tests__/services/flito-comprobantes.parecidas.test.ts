// Bug #15217 — placas parecidas a una mal leída: qué variantes salen, en qué orden, y que nunca deciden un cruce.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));

const { elegirParecidas, variantesDePlaca, MAX_PLACAS_SUGERIDAS } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.parecidas.js');
const { cruzarLectura } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.cruce.js');
const { flitoTramites } = await import('../../src/db/schema.js');

const t = (...placas: string[]) => placas.map((placa) => ({ placa }));
const elegidas = (leida: string, ...placas: string[]) => elegirParecidas([leida], t(...placas)).map((x) => x.placa);

beforeEach(() => kdb.reset());

describe('variantesDePlaca', () => {
  it('un número confundido con otro parecido es una confusión típica: QZX461 → QZX481', () => {
    expect(variantesDePlaca('QZX461').get('QZX481')).toBe(1);
  });

  it('una letra donde va un número se arregla por posición, y al revés: ABCI23 → ABC123, 0BC123 → OBC123', () => {
    expect(variantesDePlaca('ABCI23').get('ABC123')).toBe(1);
    expect(variantesDePlaca('0BC123').get('OBC123')).toBe(1);
    expect(variantesDePlaca('A8CO23').get('ABC023')).toBe(1); // dos arreglos
  });

  it('más de dos arreglos, o un carácter que no se confunde con nada, no dan nada de nivel 1', () => {
    expect([...variantesDePlaca('080OO1').values()]).not.toContain(1);
    expect([...variantesDePlaca('ABCX23').values()]).not.toContain(1);
  });

  it('el sexto carácter puede ser letra (moto) y no se «arregla»', () => {
    expect(variantesDePlaca('ABC12O').get('ABC120')).toBe(2);
    expect(variantesDePlaca('ABC12D').get('ABC12O')).toBe(1);
  });

  it('solo con seis caracteres tras normalizar; la leída no se sugiere a sí misma', () => {
    for (const v of ['ABC12', 'ABC1234', '', null]) expect(variantesDePlaca(v).size).toBe(0);
    expect(variantesDePlaca('qzx-461').get('QZX481')).toBe(1);
    expect(variantesDePlaca('QZX461').has('QZX461')).toBe(false);
  });
});

describe('elegirParecidas', () => {
  it('con una confusión típica, las demás no se ofrecen', () => {
    expect(elegidas('QZX461', 'QZX561', 'QZX481')).toEqual(['QZX481']);
  });

  it('sin típicas, ofrece cualquier otro cambio solo si son tres placas o menos', () => {
    expect(elegidas('QZX461', 'QZX561', 'QZX261', 'QWX461')).toEqual(['QZX561', 'QZX261', 'QWX461']);
    expect(elegidas('QZX461', 'QZX561', 'QZX261', 'QWX461', 'QAX461')).toEqual([]);
  });

  it('tope de tres placas, las del trámite más reciente, con todos sus trámites', () => {
    const r = elegidas('DBC368', 'OBC368', 'QBC368', 'DBC388', 'DBC888', 'OBC368');
    expect(new Set(r).size).toBe(MAX_PLACAS_SUGERIDAS);
    expect(r).toEqual(['OBC368', 'OBC368', 'QBC368', 'DBC388']);
  });

  it('una placa a dos cambios no es parecida', () => {
    expect(elegidas('QZX461', 'QZX489')).toEqual([]);
  });
});

describe('una parecida nunca decide', () => {
  it('cruzarLectura con una placa que no existe sigue en llave_no_cruza y solo consulta por la placa leída', async () => {
    kdb.when.select(getTableName(flitoTramites), []);
    const r = await cruzarLectura({ placa: { valor: 'QZX461', confianza: 0.95, confiable: true } } as never);
    expect(r).toMatchObject({ tramiteId: null, cruce: null, motivo: 'llave_no_cruza', candidatos: [] });
    expect(kdb.select).toHaveBeenCalledTimes(1);
  });

  it('solo la resolución de la pantalla importa las parecidas', () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/modules/flito-comprobantes');
    const quienes = readdirSync(dir).filter((f) => readFileSync(path.join(dir, f), 'utf8').includes('flito-comprobantes.parecidas.js'));
    expect(quienes).toEqual(['flito-comprobantes.resolucion.ts']);
  });
});
