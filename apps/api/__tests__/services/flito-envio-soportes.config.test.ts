// Épica #14712 — decisiones de David del bloque 2: A2 (toda config nueva arranca en_prueba), A + P-2 (la referencia
// del histórico se fija al estrenar config, se mueve al pasar de prueba a activa y si no se hereda) y D4 (correos de la compañía: validación,
// normalización e historial sin PII). Reglas puras, sin BD.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/db/client.js', () => ({ db: { execute: vi.fn(), transaction: vi.fn() }, getPoolStats: vi.fn() }));

const { resolverVersionConfig } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.config.js');
const { normalizarCorreosCompania, detalleCambioCorreosCompania } =
  await import('../../src/modules/flito-envio-soportes/flito-envio-soportes.compania.js');

const AHORA = new Date('2026-12-10T15:00:00Z');
const ESTRENO = new Date('2026-12-01T05:00:00Z');

describe('A2 — toda config nueva arranca en prueba', () => {
  it('sin config abierta y sin estado pedido → en_prueba, con referencia = ahora', () => {
    expect(resolverVersionConfig({ abierta: null, estadoPedido: undefined, usuarioPruebaId: 9, ahora: AHORA }))
      .toEqual({ estado: 'en_prueba', elegibleDesde: AHORA });
  });
  it('sin config abierta, pedir activa o pausada → 422 config_nueva_en_prueba', () => {
    for (const estadoPedido of ['activa', 'pausada'] as const) {
      expect(() => resolverVersionConfig({ abierta: null, estadoPedido, usuarioPruebaId: 9, ahora: AHORA }))
        .toThrow(expect.objectContaining({ code: 'config_nueva_en_prueba', status: 422 }));
    }
  });
  it('en prueba sin usuario de prueba → 422 sin_usuario_prueba', () => {
    expect(() => resolverVersionConfig({ abierta: null, estadoPedido: undefined, usuarioPruebaId: null, ahora: AHORA }))
      .toThrow(expect.objectContaining({ code: 'sin_usuario_prueba', status: 422 }));
  });
});

describe('A + P-2 — la referencia del histórico: se mueve al activar tras la prueba, si no se hereda', () => {
  const enPrueba = { estado: 'en_prueba' as const, elegibleDesde: ESTRENO };
  const activa = { estado: 'activa' as const, elegibleDesde: ESTRENO };
  it('P-2: pasar de en_prueba a activa MUEVE la referencia al instante de activar', () => {
    expect(resolverVersionConfig({ abierta: enPrueba, estadoPedido: 'activa', usuarioPruebaId: null, ahora: AHORA }))
      .toEqual({ estado: 'activa', elegibleDesde: AHORA });
  });
  it('P-2: prueba → pausada → activa también es la primera activación y la mueve', () => {
    const pausada = resolverVersionConfig({ abierta: enPrueba, estadoPedido: 'pausada', usuarioPruebaId: null, ahora: AHORA });
    expect(pausada).toEqual({ estado: 'pausada', elegibleDesde: ESTRENO });
    const activar = new Date('2026-12-20T00:00:00Z');
    expect(resolverVersionConfig({ abierta: pausada, ultimoEstadoNoPausado: 'en_prueba', estadoPedido: 'activa', usuarioPruebaId: null, ahora: activar }))
      .toEqual({ estado: 'activa', elegibleDesde: activar });
  });
  it('editar Para/CC/horas/asunto en prueba (estado omitido) conserva estado y referencia', () => {
    expect(resolverVersionConfig({ abierta: enPrueba, estadoPedido: undefined, usuarioPruebaId: 9, ahora: AHORA }))
      .toEqual({ estado: 'en_prueba', elegibleDesde: ESTRENO });
  });
  it('editar Para/CC/horas/asunto ya activa (estado omitido o activa) conserva estado y referencia', () => {
    for (const estadoPedido of [undefined, 'activa'] as const) {
      expect(resolverVersionConfig({ abierta: activa, estadoPedido, usuarioPruebaId: null, ahora: AHORA }))
        .toEqual({ estado: 'activa', elegibleDesde: ESTRENO });
    }
  });
  it('pausar y reanudar (activa ↔ pausada) no la mueve', () => {
    const pausada = resolverVersionConfig({ abierta: activa, estadoPedido: 'pausada', usuarioPruebaId: null, ahora: AHORA });
    expect(pausada.elegibleDesde).toBe(ESTRENO);
    const reanudada = resolverVersionConfig({ abierta: pausada, ultimoEstadoNoPausado: 'activa', estadoPedido: 'activa', usuarioPruebaId: null, ahora: new Date('2026-12-20T00:00:00Z') });
    expect(reanudada.elegibleDesde).toBe(ESTRENO);
  });
  it('volver de activa a en_prueba la hereda; activar otra vez la mueve de nuevo', () => {
    const otraPrueba = resolverVersionConfig({ abierta: activa, estadoPedido: 'en_prueba', usuarioPruebaId: 9, ahora: AHORA });
    expect(otraPrueba).toEqual({ estado: 'en_prueba', elegibleDesde: ESTRENO });
    const reactivar = new Date('2026-12-22T00:00:00Z');
    expect(resolverVersionConfig({ abierta: otraPrueba, estadoPedido: 'activa', usuarioPruebaId: null, ahora: reactivar }).elegibleDesde)
      .toBe(reactivar);
  });
  it('sin config abierta (la compañía pasó por «sin config») la referencia vuelve a ser ahora', () => {
    expect(resolverVersionConfig({ abierta: null, estadoPedido: 'en_prueba', usuarioPruebaId: 9, ahora: AHORA }).elegibleDesde)
      .toBe(AHORA);
  });
});

describe('D4 — correos de la compañía', () => {
  it('normaliza a minúsculas sin espacios y quita repetidos conservando el orden', () => {
    expect(normalizarCorreosCompania([' Ops@Cia.co ', 'ops@cia.co', 'b@cia.co'])).toEqual(['ops@cia.co', 'b@cia.co']);
  });
  it('lista vacía es válida (deshabilita el origen «compañía»)', () => {
    expect(normalizarCorreosCompania([])).toEqual([]);
  });
  it('formato inválido → 400 DATOS_INVALIDOS', () => {
    expect(() => normalizarCorreosCompania(['no-es-correo'])).toThrow(expect.objectContaining({ code: 'DATOS_INVALIDOS', status: 400 }));
  });
  it('más de 10 → 400 DATOS_INVALIDOS', () => {
    const once = Array.from({ length: 11 }, (_, i) => `c${i}@cia.co`);
    expect(() => normalizarCorreosCompania(once)).toThrow(expect.objectContaining({ code: 'DATOS_INVALIDOS', status: 400 }));
  });
  it('el detalle del historial cuenta agregados y quitados sin escribir ningún correo (PII)', () => {
    const detalle = detalleCambioCorreosCompania(['a@cia.co', 'b@cia.co'], ['b@cia.co', 'c@cia.co', 'd@cia.co']);
    expect(detalle).toBe('Correos para envío de soportes: 2 → 3 (agregados 2, quitados 1)');
    expect(detalle).not.toMatch(/@/);
  });
});
