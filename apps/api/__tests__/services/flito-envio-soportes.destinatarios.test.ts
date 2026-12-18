// Épica #14712 (delta D2) — Para/CC por fila con orígenes combinables: comprador principal (no correo_gestor),
// correos de la compañía y texto libre. Dedupe, Para gana a CC, compañía sin correos, usuario de prueba.
import { describe, it, expect } from 'vitest';
import {
  destinatarioUsuarioPrueba,
  destinatariosDesdeManual,
  resolverDestinatarios,
} from '../../src/modules/flito-envio-soportes/flito-envio-soportes.destinatarios.js';

const base = { paraOrigenes: [], ccOrigenes: [], paraLibres: [], ccLibres: [] };

describe('resolverDestinatarios (Épica #14712)', () => {
  it('comprador en Para y compañía en CC (orígenes combinables)', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['comprador'], ccOrigenes: ['compania'] }, {
      correoComprador: 'Comprador@Mail.co', correosCompania: ['ops@cia.co', 'gerencia@cia.co'],
    });
    expect(r.para).toEqual(['comprador@mail.co']);
    expect(r.cc).toEqual(['ops@cia.co', 'gerencia@cia.co']);
    expect(r.destinatarios.map((d) => d.origen)).toEqual(['comprador', 'compania', 'compania']);
  });
  it('varios orígenes en Para a la vez, con texto libre', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['comprador', 'libre'], paraLibres: ['extra@x.co'] }, {
      correoComprador: 'c@x.co', correosCompania: ['no-se-usa@cia.co'],
    });
    expect(r.para).toEqual(['c@x.co', 'extra@x.co']);
    expect(r.cc).toEqual([]);
  });
  it('mismo correo en Para y CC → se queda en Para (dedupe sin distinguir mayúsculas)', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['compania'], ccOrigenes: ['libre'], ccLibres: ['OPS@cia.co', 'otro@cia.co'] }, {
      correoComprador: null, correosCompania: ['ops@cia.co'],
    });
    expect(r.para).toEqual(['ops@cia.co']);
    expect(r.cc).toEqual(['otro@cia.co']);
  });
  it('0349: «otros correos» en Para y en CC a la vez, con correos distintos', () => {
    const r = resolverDestinatarios({
      paraOrigenes: ['comprador', 'libre'], ccOrigenes: ['compania', 'libre'],
      paraLibres: ['jefe@x.co'], ccLibres: ['Archivo@X.co', 'auditoria@x.co'],
    }, { correoComprador: 'c@x.co', correosCompania: ['ops@cia.co'] });
    expect(r.para).toEqual(['c@x.co', 'jefe@x.co']);
    expect(r.cc).toEqual(['ops@cia.co', 'archivo@x.co', 'auditoria@x.co']);
    expect(r.destinatarios.filter((d) => d.origen === 'libre').map((d) => [d.correo, d.rol])).toEqual([
      ['jefe@x.co', 'para'], ['archivo@x.co', 'cc'], ['auditoria@x.co', 'cc'],
    ]);
  });
  it('compañía sin correos y comprador sin correo → Para vacío (el motor lo omite con sin_destinatarios)', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['comprador', 'compania'] }, { correoComprador: null, correosCompania: [] });
    expect(r.para).toEqual([]);
  });
  it('un origen que la config no pide no aporta aunque tenga correos', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['comprador'] }, {
      correoComprador: 'c@x.co', correosCompania: ['ops@cia.co'],
    });
    expect(r.destinatarios).toEqual([{ correo: 'c@x.co', origen: 'comprador', rol: 'para' }]);
  });
  it('correos inválidos se descartan', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['libre'], paraLibres: ['no-es-correo', 'ok@x.co'] }, {
      correoComprador: null, correosCompania: [],
    });
    expect(r.para).toEqual(['ok@x.co']);
  });
  it('Bug #15200: origen organismo aporta correos OT; sin correo se omite (no falla)', () => {
    const r = resolverDestinatarios({
      ...base, paraOrigenes: ['organismo'], ccOrigenes: ['organismo'],
    }, {
      correoComprador: null, correosCompania: [],
      correosOrganismos: ['Ot@Transito.gov.co', 'invalido', 'otro@ot.gov.co'],
    });
    expect(r.para).toEqual(['ot@transito.gov.co', 'otro@ot.gov.co']);
    expect(r.cc).toEqual([]);
    expect(r.destinatarios.every((d) => d.origen === 'organismo')).toBe(true);
  });
  it('Bug #15200: organismo sin correos → Para vacío (motor omite con sin_destinatarios)', () => {
    const r = resolverDestinatarios({ ...base, paraOrigenes: ['organismo'] }, {
      correoComprador: null, correosCompania: [], correosOrganismos: [],
    });
    expect(r.para).toEqual([]);
  });
});

describe('destinatariosDesdeManual', () => {
  it('Para y CC del body con origen libre', () => {
    const r = destinatariosDesdeManual({ para: ['A@x.co', 'A@x.co'], cc: ['b@x.co'] });
    expect(r.para).toEqual(['a@x.co']);
    expect(r.cc).toEqual(['b@x.co']);
    expect(r.destinatarios.every((d) => d.origen === 'libre')).toBe(true);
  });
});

describe('destinatarioUsuarioPrueba (anti-relé)', () => {
  it('un único Para con origen usuario_prueba', () => {
    expect(destinatarioUsuarioPrueba(' Prueba@Flit.co ')).toEqual({
      para: ['prueba@flit.co'], cc: [], destinatarios: [{ correo: 'prueba@flit.co', origen: 'usuario_prueba', rol: 'para' }],
    });
  });
  it('sin correo válido → vacío', () => {
    expect(destinatarioUsuarioPrueba(null).para).toEqual([]);
    expect(destinatarioUsuarioPrueba('x').para).toEqual([]);
  });
});
