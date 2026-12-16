/**
 * HU #14128; Épica #15055, B3 (ADR-0065) — Funciones puras del registro de viajes por placa.
 *
 * Corre con Node nativo (sin Vitest en apps/web):
 *   node --experimental-strip-types --test apps/web/src/lib/viajesMasivo.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from './api.ts';
import {
  CODIGOS_CORREGIBLES, COMUN_VACIO, MAX_PLACAS_MASIVO, cuerpoMasivo, erroresDeComun, falloDeSolicitud, parsearPlacas, repartirPegado,
  textoDeRechazo, type ComunMasivo,
} from './viajesMasivo.ts';

const opciones = {
  causales: [{ id: 'm-dev', nombre: 'Devolución', exigeDetalle: false }, { id: 'm-otro', nombre: 'Otro', exigeDetalle: true }],
  proveedores: [{ id: 'p-norte', nombre: 'Transportes Demo Norte' }],
};
const comun = (parte: Partial<ComunMasivo> = {}): ComunMasivo => ({ ...COMUN_VACIO, motivoId: 'm-dev', ...parte });
const items = [{ placa: 'ZZA101', valor: '62.000' }];

describe('lo que se pega', () => {
  it('una placa por línea o separadas; la segunda columna numérica es el valor', () => {
    assert.deepEqual(parsearPlacas('zza101\t$ 62.000\nzzb202, zzc303'), [
      { placa: 'ZZA101', valor: '62000' }, { placa: 'ZZB202', valor: '' }, { placa: 'ZZC303', valor: '' },
    ]);
  });
  it('lo repetido se omite y lo que pasa del tope queda en el cuadro', () => {
    const muchas = Array.from({ length: MAX_PLACAS_MASIVO + 1 }, (_, i) => ({ placa: `P${i}`, valor: '' }));
    const r = repartirPegado([{ placa: 'YA', valor: '' }, ...muchas], ['YA']);
    assert.deepEqual([r.repetidas, r.nuevas.length, r.sobrantes.length], [1, MAX_PLACAS_MASIVO - 1, 2]);
  });
});

describe('quién hizo los viajes de la tanda', () => {
  it('por defecto, el proveedor de cada compañía: no hay nada que elegir', () => {
    assert.deepEqual(erroresDeComun(comun(), opciones), {});
    assert.deepEqual(cuerpoMasivo(items, comun(), opciones.causales),
      { items: [{ placa: 'ZZA101', valor: 62000 }], motivoId: 'm-dev', gestor: 'proveedor_de_la_compania' });
  });
  it('uno para toda la tanda, o un tercero, se tiene que elegir', () => {
    assert.deepEqual(erroresDeComun(comun({ quien: 'proveedor' }), opciones), { proveedor: 'Elija el proveedor.' });
    assert.deepEqual(erroresDeComun(comun({ quien: 'tercero' }), opciones), { transportadora: 'Escriba el nombre de la transportadora.' });
    assert.deepEqual(cuerpoMasivo(items, comun({ quien: 'proveedor', proveedorId: 'p-norte', transportadora: 'no viaja' }), opciones.causales),
      { items: [{ placa: 'ZZA101', valor: 62000 }], motivoId: 'm-dev', gestor: 'proveedor', proveedorId: 'p-norte' });
  });
  it('el motivo que exige texto lo pide', () => {
    assert.deepEqual(erroresDeComun(comun({ motivoId: 'm-otro' }), opciones), { detalle: 'Escriba el motivo.' });
  });
});

describe('el resultado', () => {
  it('cada rechazo dice qué hacer; el desconocido no enseña el motivo del servidor', () => {
    assert.equal(textoDeRechazo({ codigo: 'VARIOS_TRAMITES_APROBADOS', candidatos: [{ tramiteId: 't1', idFlit: 'F-1' }, { tramiteId: 't2', idFlit: 'F-2' }] }),
      'La placa tiene varios trámites (F-1, F-2). Registre el viaje desde el detalle del que corresponda.');
    assert.match(textoDeRechazo({ codigo: 'SIN_PROVEEDOR' }), /eligiendo quién hizo el viaje/);
    assert.equal(textoDeRechazo({ codigo: 'ALGO_NUEVO' }), 'No pudimos registrar este viaje. Intente de nuevo.');
  });
  it('sin proveedor se corrige aquí; liquidado, no', () => {
    assert.equal(CODIGOS_CORREGIBLES.includes('SIN_PROVEEDOR'), true);
    assert.equal(CODIGOS_CORREGIBLES.includes('TRAMITE_LIQUIDADO'), false);
  });
  it('el fallo de toda la solicitud: a su campo si lo tiene; por red, se puede repetir sin duplicar', () => {
    const campo = falloDeSolicitud(new ApiError(422, 'x', undefined, { codigo: 'PROVEEDOR_NO_DISPONIBLE' }));
    assert.deepEqual([campo.campo, campo.releerOpciones, campo.reintentable], ['proveedor', true, false]);
    const red = falloDeSolicitud(new TypeError('red'));
    assert.equal(red.reintentable, true);
    assert.match(red.mensaje, /lo ya registrado no se repite/);
    assert.equal(falloDeSolicitud(new ApiError(403, 'x')).mensaje, 'No tiene permiso para registrar viajes.');
  });
});
