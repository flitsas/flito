// Épica #15147 (ADR-0066) — validación en el servidor de los remitentes y la frecuencia: patrón de correo exacto o
// `@dominio`, normalización a minúsculas, deduplicado sin distinguir mayúsculas, índices inválidos sin repetir el valor,
// tope de patrones y límites del intervalo (≥ 5, ≤ 1440).
import { describe, expect, it } from 'vitest';
import { REMITENTES_OUTLOOK_MAX } from '@operaciones/shared-types';
import {
  editarConexionBodySchema, esPatronValido, guardarRemitentesBodySchema, normalizarPatron, queryAdminConexionesSchema,
  validarPatrones,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.esquemas.js';
import { OutlookRemitenteInvalidoError } from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.errors.js';

describe('patrones de remitente', () => {
  it.each([
    'ana@proveedor.com', 'ana.perez+facturas@sub.proveedor.com.co', "o'brien@empresa.co", 'a_b%c@x-y.io', '@proveedor.com',
    '@mail.proveedor.com.co',
  ])('válido: %s', (p) => { expect(esPatronValido(p)).toBe(true); });

  it.each([
    '', '@', 'ana', 'ana@', '@com', '@proveedor', 'ana@proveedor', 'ana@@proveedor.com', 'a na@proveedor.com', 'ana@proveedor .com',
    '*@proveedor.com', 'ana@*.com', '.ana@proveedor.com', 'ana.@proveedor.com', 'a..na@proveedor.com', 'ana@-proveedor.com',
    'ana@proveedor-.com', 'ana@proveedor..com', 'ana@proveedor.c', '@@proveedor.com', 'ana@192.168.0.1',
    'ana,beto@proveedor.com', 'ana@proveedor.com;beto@proveedor.com', '<ana@proveedor.com>', 'ana@proveedor.com\n',
    `${'a'.repeat(65)}@proveedor.com`, `ana@${'a'.repeat(250)}.com`,
  ])('inválido: %j', (p) => { expect(esPatronValido(p)).toBe(false); });

  it('normaliza: recorta espacios y pasa a minúsculas', () => {
    expect(normalizarPatron('  Ana.Perez@Proveedor.COM ')).toBe('ana.perez@proveedor.com');
    expect(normalizarPatron('@PROVEEDOR.com')).toBe('@proveedor.com');
  });
});

describe('validarPatrones', () => {
  it('normaliza y deduplica sin distinguir mayúsculas, conservando el orden', () => {
    expect(validarPatrones(['Ana@Proveedor.com', 'ana@proveedor.COM', '@Otro.com', ' @otro.com '])).toEqual(['ana@proveedor.com', '@otro.com']);
  });
  it('una lista vacía es válida (quita todos los remitentes)', () => {
    expect(validarPatrones([])).toEqual([]);
  });
  it('rechaza con los ÍNDICES inválidos y sin repetir el valor en el mensaje', () => {
    let error: unknown;
    try { validarPatrones(['ok@proveedor.com', 'secreto-no-es-correo', '@bien.com', 'otro malo']); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(OutlookRemitenteInvalidoError);
    expect((error as OutlookRemitenteInvalidoError).indices).toEqual([1, 3]);
    expect((error as Error).message).not.toContain('secreto');
  });
  it(`rechaza más de ${REMITENTES_OUTLOOK_MAX} patrones únicos`, () => {
    const muchos = Array.from({ length: REMITENTES_OUTLOOK_MAX + 1 }, (_, i) => `u${i}@proveedor.com`);
    expect(() => validarPatrones(muchos)).toThrow(OutlookRemitenteInvalidoError);
    expect(validarPatrones(muchos.slice(0, REMITENTES_OUTLOOK_MAX))).toHaveLength(REMITENTES_OUTLOOK_MAX);
  });
});

describe('cuerpos y query (Zod)', () => {
  it('PUT remitentes: `.strict()`, `patrones` obligatorio y lista de strings', () => {
    expect(guardarRemitentesBodySchema.safeParse({ patrones: ['a@b.co'] }).success).toBe(true);
    expect(guardarRemitentesBodySchema.safeParse({}).success).toBe(false);
    expect(guardarRemitentesBodySchema.safeParse({ patrones: 'a@b.co' }).success).toBe(false);
    expect(guardarRemitentesBodySchema.safeParse({ patrones: [1] }).success).toBe(false);
    expect(guardarRemitentesBodySchema.safeParse({ patrones: [], extra: 1 }).success).toBe(false);
    expect(guardarRemitentesBodySchema.safeParse({ patrones: Array(REMITENTES_OUTLOOK_MAX + 1).fill('a@b.co') }).success).toBe(false);
  });

  it.each([[4, false], [5, true], [15, true], [1440, true], [1441, false], [0, false], [-5, false], [7.5, false]])(
    'PATCH intervalo %s → válido: %s', (n, ok) => { expect(editarConexionBodySchema.safeParse({ intervaloMinutos: n }).success).toBe(ok); },
  );
  it('PATCH: no admite texto, null ni campos extra', () => {
    expect(editarConexionBodySchema.safeParse({ intervaloMinutos: '15' }).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({ intervaloMinutos: null }).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({ estado: 'activa' }).success).toBe(false);
    expect(editarConexionBodySchema.safeParse({}).success).toBe(true);
  });

  it('listado admin: paginación acotada (defecto 50, máximo 100)', () => {
    expect(queryAdminConexionesSchema.parse({})).toEqual({ limite: 50, desde: 0 });
    expect(queryAdminConexionesSchema.parse({ limite: '20', desde: '40' })).toEqual({ limite: 20, desde: 40 });
    expect(queryAdminConexionesSchema.safeParse({ limite: '101' }).success).toBe(false);
    expect(queryAdminConexionesSchema.safeParse({ limite: '0' }).success).toBe(false);
    expect(queryAdminConexionesSchema.safeParse({ desde: '-1' }).success).toBe(false);
  });
});
