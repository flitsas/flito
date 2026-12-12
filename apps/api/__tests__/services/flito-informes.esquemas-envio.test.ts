// Épica #14911 (ADR-0061, PR c1, bloque C0) — Esquemas Zod del envío por correo y de las programaciones (§4.2):
// correos normalizados y válidos, topes de destinatarios, asunto sin CR/LF, cuerpo ≤ 5000, `.strict()`, día del mes
// solo fuera de la frecuencia diaria y `PUT` sin `companiaId`.
import { describe, expect, it } from 'vitest';
import {
  actualizarProgramacionSchema, buscarProgramacionesBodySchema, cuerpoProgramacionSchema, enviarInformeBodySchema,
} from '../../src/modules/flito-informes/flito-informes.esquemas.js';

const MODELO = '7d0c2f2e-4a3b-4c5d-9e8f-0a1b2c3d4e5f';
const envio = { version: 1, para: ['a@cliente.co'], cc: [], asunto: 'Informe', cuerpo: 'Hola' };
const prog = {
  companiaId: 7, modeloId: MODELO, frecuencia: 'mensual', diaDelMes: 5, hora: 7, activa: true,
  para: ['a@cliente.co'], cc: [], asunto: 'Informe {cliente}', cuerpo: 'Adjunto {periodo}',
};
const correosN = (n: number) => Array.from({ length: n }, (_, i) => `p${i}@cliente.co`);

describe('enviarInformeBodySchema', () => {
  it('normaliza los correos (trim + minúsculas), saca de cc lo que ya está en para y admite cc omitido', () => {
    const r = enviarInformeBodySchema.parse({ ...envio, para: ['  Ana@Cliente.CO '], cc: ['ana@cliente.co', 'B@x.co'] });
    expect(r.para).toEqual(['ana@cliente.co']);
    expect(r.cc).toEqual(['b@x.co']);
    const { cc: _cc, ...sinCc } = envio;
    expect(enviarInformeBodySchema.parse(sinCc).cc).toEqual([]);
  });
  it.each([
    ['para vacío', { para: [] }],
    ['11 en para', { para: correosN(11) }],
    ['11 en cc', { cc: correosN(11) }],
    ['correo inválido', { para: ['no-es-correo'] }],
    ['correo de más de 254', { para: [`${'a'.repeat(250)}@x.co`] }],
    ['repetidos tras normalizar', { para: ['a@x.co', 'A@X.CO'] }],
    ['asunto con salto de línea', { asunto: 'Hola\nBcc: x@y.co' }],
    ['asunto de 201', { asunto: 'a'.repeat(201) }],
    ['asunto vacío', { asunto: '   ' }],
    ['cuerpo de 5001', { cuerpo: 'a'.repeat(5001) }],
    ['versión 0', { version: 0 }],
    ['campo de más (.strict)', { replyTo: 'x@y.co' }],
  ])('rechaza %s', (_caso, delta) => {
    expect(enviarInformeBodySchema.safeParse({ ...envio, ...delta }).success).toBe(false);
  });
  it('acepta 10 en para y 10 en cc, y un cuerpo de 5000', () => {
    expect(enviarInformeBodySchema.safeParse({
      ...envio, para: correosN(10), cc: correosN(10).map((c) => `cc.${c}`), cuerpo: 'a'.repeat(5000),
    }).success).toBe(true);
  });
});

describe('cuerpoProgramacionSchema y actualizarProgramacionSchema', () => {
  it('acepta una mensual con día y una diaria sin día', () => {
    expect(cuerpoProgramacionSchema.safeParse(prog).success).toBe(true);
    expect(cuerpoProgramacionSchema.safeParse({ ...prog, frecuencia: 'diaria', diaDelMes: null }).success).toBe(true);
  });
  it.each([
    ['diaria con día', { frecuencia: 'diaria', diaDelMes: 5 }],
    ['mensual sin día', { diaDelMes: null }],
    ['día 29', { diaDelMes: 29 }],
    ['día 0', { diaDelMes: 0 }],
    ['hora 24', { hora: 24 }],
    ['frecuencia fuera del catálogo', { frecuencia: 'semanal' }],
    ['para vacío', { para: [] }],
    ['modelo que no es uuid', { modeloId: 'x' }],
    ['campo de más (.strict)', { vigenteDesde: '2026-12-01' }],
  ])('POST rechaza %s', (_caso, delta) => {
    expect(cuerpoProgramacionSchema.safeParse({ ...prog, ...delta }).success).toBe(false);
  });
  it('PUT no admite companiaId (la compañía no cambia) y sí el resto del cuerpo', () => {
    const { companiaId: _c, ...sinCompania } = prog;
    expect(actualizarProgramacionSchema.safeParse(sinCompania).success).toBe(true);
    expect(actualizarProgramacionSchema.safeParse(prog).success).toBe(false);
  });
});

describe('buscarProgramacionesBodySchema', () => {
  it('filtros opcionales en el body, tamaño del catálogo y .strict()', () => {
    expect(buscarProgramacionesBodySchema.safeParse({ pagina: 1, tamano: 25, activa: true }).success).toBe(true);
    expect(buscarProgramacionesBodySchema.safeParse({ pagina: 1, tamano: 30 }).success).toBe(false);
    expect(buscarProgramacionesBodySchema.safeParse({ pagina: 1, tamano: 10, correo: 'a@x.co' }).success).toBe(false);
  });
});
