/**
 * HU #12620; Épica #15055, B3 (ADR-0065) — Funciones puras de los viajes adicionales de logística.
 *
 * Corre con Node nativo (sin Vitest en apps/web):
 *   node --experimental-strip-types --test apps/web/src/lib/viajesLogistica.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from './api.ts';
import {
  SIN_MOTIVOS, SIN_PROVEEDORES, cuerpoRegistro, errorDeCarga, errorDeOpciones, errorDeValor, erroresDeFormulario, etiquetaFijacion,
  falloDeEscritura, limpiarValor, textoConfirmarQuitar, textoLoHizo, textoMotivo, type FormularioViaje,
} from './viajesLogistica.ts';

const opciones = {
  causales: [{ id: 'm-dev', nombre: 'Devolución', exigeDetalle: false }, { id: 'm-otro', nombre: 'Otro', exigeDetalle: true }],
  proveedores: [{ id: 'p-norte', nombre: 'Transportes Demo Norte' }],
};
const base: FormularioViaje = {
  motivoId: 'm-dev', detalle: '', gestor: 'proveedor', proveedorId: 'p-norte', transportadora: '', modo: 'inicial', valor: '',
};
const fallo = (status: number, codigo?: string) => new ApiError(status, 'Mensaje del servidor', undefined, codigo ? { codigo } : undefined);
const errores = (parte: Partial<FormularioViaje>) => erroresDeFormulario({ ...base, ...parte }, opciones);
/** `Intl` mete un espacio duro tras el signo. */
const plano = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

describe('lo que falta en el formulario', () => {
  it('completo no falta nada; sin motivo o con uno que ya no está en el catálogo, se pide', () => {
    assert.deepEqual(errores({}), {});
    assert.deepEqual(errores({ motivoId: '' }), { motivo: 'Elija el motivo.' });
    assert.deepEqual(errores({ motivoId: 'm-retirado' }), { motivo: 'Elija el motivo.' });
  });
  it('el motivo que exige texto lo pide; los demás no', () => {
    assert.deepEqual(errores({ motivoId: 'm-otro', detalle: '   ' }), { detalle: 'Escriba el motivo.' });
    assert.deepEqual(errores({ motivoId: 'm-otro', detalle: 'sede norte' }), {});
  });
  it('con proveedor, uno de los activos; con tercero, la transportadora', () => {
    assert.deepEqual(errores({ proveedorId: 'p-inactivo' }), { proveedor: 'Elija el proveedor.' });
    assert.deepEqual(errores({ gestor: 'tercero', transportadora: ' ' }), { transportadora: 'Escriba el nombre de la transportadora.' });
    assert.deepEqual(errores({ gestor: 'tercero', proveedorId: '', transportadora: 'Paquetería Demo' }), {});
  });
  it('sin motivos o sin proveedores activos lo dice en vez de pedir que elija', () => {
    assert.deepEqual(erroresDeFormulario(base, { causales: [], proveedores: [] }), { motivo: SIN_MOTIVOS, proveedor: SIN_PROVEEDORES });
  });
  it('a mano, el valor es un entero mayor que cero; con la tarifa no se mira', () => {
    assert.deepEqual(errores({ modo: 'inicial', valor: 'x' }), {});
    assert.equal(plano(errores({ modo: 'manual' }).valor ?? null), 'Escriba un valor mayor que $ 0.');
    assert.equal(plano(errorDeValor('0')), 'Escriba un valor mayor que $ 0.');
    for (const malo of ['-1', '1.5', '12,50', 'abc', '45000.00']) assert.equal(errorDeValor(malo), 'Use solo números, sin decimales.', malo);
    for (const bueno of ['62000', '62.000', '$ 1.350.000']) assert.equal(errorDeValor(bueno), null, bueno);
  });
  it('los puntos de miles se quitan; «1.5» no se vuelve 15', () => {
    assert.equal(limpiarValor('$ 1.350.000'), '1350000');
    assert.equal(limpiarValor('1.5'), '1.5');
  });
});

describe('cuerpoRegistro', () => {
  it('con la tarifa el cuerpo no lleva valor', () => {
    assert.deepEqual(cuerpoRegistro({ ...base, valor: '62000' }, opciones.causales),
      { modo: 'inicial', gestor: 'proveedor', proveedorId: 'p-norte', motivoId: 'm-dev' });
  });
  it('a mano lleva el número, y el texto solo con el motivo que lo exige', () => {
    assert.deepEqual(
      cuerpoRegistro({ ...base, motivoId: 'm-otro', detalle: '  sede norte ', modo: 'manual', valor: ' 62.000' }, opciones.causales),
      { modo: 'manual', valor: 62000, gestor: 'proveedor', proveedorId: 'p-norte', motivoId: 'm-otro', motivoDetalle: 'sede norte' },
    );
    assert.equal('motivoDetalle' in cuerpoRegistro({ ...base, detalle: 'escrito antes de cambiar' }, opciones.causales), false);
  });
  it('un tercero va con su transportadora y sin proveedor', () => {
    assert.deepEqual(cuerpoRegistro({ ...base, gestor: 'tercero', transportadora: ' Paquetería Demo ' }, opciones.causales),
      { modo: 'inicial', gestor: 'tercero', transportadora: 'Paquetería Demo', motivoId: 'm-dev' });
  });
});

describe('copy de la fila', () => {
  it('cómo se fijó el valor', () => {
    assert.equal(etiquetaFijacion({ modo: 'inicial', tarifaVigente: 45000 }), 'Tarifa de la compañía');
    assert.equal(plano(etiquetaFijacion({ modo: 'manual', tarifaVigente: 45000 })), 'Valor escrito · la tarifa era $ 45.000');
    assert.equal(etiquetaFijacion({ modo: 'manual', tarifaVigente: null }), 'Valor escrito · sin tarifa');
  });
  it('el motivo del catálogo va por su nombre; el de antes de B3 conserva su etiqueta (ADR-0065, R28)', () => {
    assert.equal(textoMotivo({ motivoNombre: 'Cambio de sede', motivoDetalle: null }), 'Cambio de sede');
    assert.equal(textoMotivo({ motivo: 'devolucion', motivoNombre: 'Renombrada', motivoDetalle: null }), 'Devolución');
    assert.equal(textoMotivo({ motivo: 'otro', motivoDetalle: 'sede norte' }), 'Otro: sede norte');
  });
  it('quién lo hizo: el proveedor, el tercero o «Sin registrar» en los viajes y sellos viejos', () => {
    assert.equal(textoLoHizo({ gestor: 'proveedor', proveedorNombre: 'Transportes Demo Norte', transportadora: null }), 'Transportes Demo Norte');
    assert.equal(textoLoHizo({ gestor: 'tercero', proveedorNombre: null, transportadora: 'Paquetería Demo' }), 'Paquetería Demo (tercero)');
    assert.equal(textoLoHizo({}), 'Sin registrar');
  });
  it('la confirmación de quitar dice qué deja de cobrarse', () => {
    assert.equal(plano(textoConfirmarQuitar({ numero: 3, valor: 62000 })),
      'Se quita el viaje 3, de $ 62.000, y deja de cobrarse. Un viaje no se edita: para corregirlo, quítelo y regístrelo de nuevo.');
  });
});

describe('errores: se escribe por código, nunca el mensaje del servidor', () => {
  it('403 al cargar no ofrece reintentar; lo demás sí', () => {
    assert.deepEqual(errorDeCarga(fallo(403)), { mensaje: 'No tiene permiso para ver los viajes.', reintentable: false });
    assert.deepEqual(errorDeOpciones(fallo(403)), { mensaje: 'No tiene permiso para registrar viajes.', reintentable: false });
    assert.equal(errorDeCarga(fallo(500)).reintentable, true);
    assert.equal(errorDeOpciones(new TypeError('red')).reintentable, true);
  });
  it('liquidado: solo queda cerrar, se relee y la lista se bloquea', () => {
    const f = falloDeEscritura(fallo(409, 'TRAMITE_LIQUIDADO'), 'registrar');
    assert.deepEqual([f.definitivo, f.recargarLista, f.bloquea], [true, true, true]);
    assert.equal(f.mensaje, 'El trámite ya está liquidado: no se pueden registrar ni quitar viajes.');
  });
  it('autogestionada: se relee sin bloquear', () => {
    const f = falloDeEscritura(fallo(409, 'LOGISTICA_AUTOGESTIONADA'), 'quitar');
    assert.deepEqual([f.definitivo, f.recargarLista, f.bloquea], [true, true, false]);
  });
  it('la tarifa que ya no se puede copiar va al valor: falta (null) o está en cero', () => {
    const sin = falloDeEscritura(fallo(422, 'TARIFA_LOGISTICA_NO_CONFIGURADA'), 'registrar');
    const cero = falloDeEscritura(fallo(422, 'TARIFA_EN_CERO'), 'registrar');
    assert.deepEqual([sin.campo, sin.tarifaAhora, cero.campo, cero.tarifaAhora], ['valor', null, 'valor', 0]);
    assert.equal(plano(cero.mensaje), 'La tarifa de la compañía está en $ 0 y no se puede copiar. Escriba el valor.');
  });
  it('motivo y proveedor que ya no valen van a su campo y releen las opciones', () => {
    const motivo = falloDeEscritura(fallo(422, 'CAUSAL_NO_DISPONIBLE'), 'registrar');
    const proveedor = falloDeEscritura(fallo(422, 'PROVEEDOR_NO_DISPONIBLE'), 'registrar');
    assert.deepEqual([motivo.campo, motivo.releerOpciones, proveedor.campo, proveedor.releerOpciones], ['motivo', true, 'proveedor', true]);
  });
  it('red, 429 y 403 se quedan en el formulario; ninguno enseña el texto del servidor', () => {
    const casos = [new TypeError('red'), fallo(500), fallo(429), fallo(403), fallo(400, 'DATOS_INVALIDOS')].map((e) => falloDeEscritura(e, 'registrar'));
    assert.equal(casos[0].mensaje, 'No pudimos registrar el viaje. Revise la conexión e intente de nuevo: no quedará repetido.');
    assert.equal(casos[3].mensaje, 'No tiene permiso para registrar viajes.');
    for (const f of casos) { assert.equal(f.definitivo, false); assert.doesNotMatch(f.mensaje, /servidor/); }
  });
});
