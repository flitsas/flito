// Épica #14712 (ADR-0060, delta D7) — permisos del envío de soportes: los dos ítems del árbol bajo Operaciones, sus
// acciones y operaciones, el reparto (solo `admin`) y que la 0346 es exactamente la salida del generador.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARBOL_PERMISOS } from '@operaciones/shared-types';
import { ACCIONES_ENVIO_SOPORTES, ACCIONES_ENVIO_SOPORTES_A_MANO, OPERACIONES_ENVIO_SOPORTES } from '../../src/modules/permisos/arbol/acciones-envio-soportes.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../src/modules/permisos/arbol/expansion.js';
import {
  ACCIONES_POR_TRAMO_ENVIO_SOPORTES, paresRepartoEnvioSoportes, sqlRepartoEnvioSoportes, sqlSiembraEnvioSoportes,
} from '../../src/modules/permisos/arbol/sql-envio-soportes.js';
import { catalogoCompleto } from '../../src/modules/permisos/catalogo.js';

const leer = (f: string) => readFileSync(join(__dirname, '../../src/db/migrations', f), 'utf8');
const SQL = leer('0346_permisos_envio_soportes.sql');
const SQL_0348 = leer('0348_permisos_envio_soportes_registro.sql');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES = [
  'accion.envios.ver_bandeja', 'accion.envios.enviar', 'accion.envios.ver_registro', 'accion.envios.reenviar',
  'accion.envios_config.ver', 'accion.envios_config.configurar',
  'accion.envios_config.ajustes', // 0372, exclusiva de admin
];
const OPERACIONES = [
  'envio_soportes.avisos.ver', 'envio_soportes.envios.enviar', 'envio_soportes.avisos.reconocer', 'envio_soportes.config.probar',
  // Bloques 3–5
  'envio_soportes.bandeja.ver', 'envio_soportes.registro.ver', 'envio_soportes.envios.reenviar', 'envio_soportes.config.ver',
  'envio_soportes.config.historial', 'envio_soportes.config.editar', 'envio_soportes.compania.editar_correos',
  'envio_soportes.ajustes.gestionar', // 0372
];

describe('ítems del envío de soportes en el árbol', () => {
  it('los dos ítems cuelgan de Operaciones con sus acciones, y solo esas', () => {
    const cat = catalogoCompleto();
    expect(cat.find((f) => f.codigo === 'pagina.flito_envios')?.padre).toBe('menu.operaciones');
    expect(cat.find((f) => f.codigo === 'pagina.flito_envios_config')?.padre).toBe('menu.operaciones');
    const hijos = ARBOL_PERMISOS.filter((n) => n.padre === 'pagina.flito_envios' || n.padre === 'pagina.flito_envios_config')
      .map((n) => n.codigo).sort();
    expect(hijos).toEqual([...ACCIONES].sort());
    expect(Object.keys(ACCIONES_ENVIO_SOPORTES).sort()).toEqual([...ACCIONES].sort());
  });
  it('solo `admin` tiene por defecto las páginas y las acciones', () => {
    const cat = catalogoCompleto();
    for (const codigo of ['pagina.flito_envios', 'pagina.flito_envios_config', ...ACCIONES]) {
      expect(cat.find((f) => f.codigo === codigo)?.roles, codigo).toEqual(['admin']);
    }
  });
  it('la lectura es «ver bandeja»; enviar la trae de apoyo sin exigirla', () => {
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.ver_bandeja']).toMatchObject({
      lectura: true, operaciones: ['envio_soportes.avisos.ver', 'envio_soportes.bandeja.ver'],
    });
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.enviar'].apoyo).toEqual(['envio_soportes.avisos.ver', 'envio_soportes.bandeja.ver']);
  });
  it('delta D7: el registro (devuelve correos) es una acción aparte; ni la bandeja ni enviar lo conceden', () => {
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.ver_registro'].operaciones).toEqual(['envio_soportes.registro.ver']);
    for (const a of ['accion.envios.ver_bandeja', 'accion.envios.enviar']) {
      const x = ACCIONES_ENVIO_SOPORTES[a];
      expect([...x.operaciones, ...(x.apoyo ?? [])], a).not.toContain('envio_soportes.registro.ver');
    }
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.reenviar']).toMatchObject({
      operaciones: ['envio_soportes.envios.reenviar'], apoyo: ['envio_soportes.registro.ver'],
    });
  });
  it('configurar trae de apoyo la lectura y el historial; ver no concede editar', () => {
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios_config.ver'].operaciones)
      .toEqual(['envio_soportes.config.ver', 'envio_soportes.config.historial']);
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios_config.configurar'].operaciones).toEqual([
      'envio_soportes.config.probar', 'envio_soportes.config.editar', 'envio_soportes.compania.editar_correos',
    ]);
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios_config.configurar'].apoyo)
      .toEqual(['envio_soportes.config.ver', 'envio_soportes.config.historial']);
  });
  it('las operaciones nacen en el árbol y las acciones después de la siembra', () => {
    expect([...OPERACIONES_ENVIO_SOPORTES].sort()).toEqual([...OPERACIONES].sort());
    for (const op of OPERACIONES) expect(OPERACIONES_NACIDAS_EN_EL_ARBOL.has(op), op).toBe(true);
    for (const a of ACCIONES) {
      expect(ACCIONES_NACIDAS_TRAS_LA_SIEMBRA.has(a), a).toBe(true);
      expect(ACCIONES_ARBOL[a], a).toBeDefined();
    }
  });
});

describe('0346 = salida del generador (tramo base, congelada: ya aplicada)', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto del tramo base', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraEnvioSoportes()}\n\n${sqlRepartoEnvioSoportes()}\n`);
    expect(generado).toBe(`${sqlSiembraEnvioSoportes(undefined, 'base')}\n\n${sqlRepartoEnvioSoportes('base')}\n`);
  });
  it('el reparto es solo de `admin`', () => {
    expect(new Set(paresRepartoEnvioSoportes().map(([rol]) => rol))).toEqual(new Set(['admin']));
  });
});

describe('0348 = salida del generador (tramo registro, bloques 3–5)', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto del tramo registro', () => {
    const generado = SQL_0348.slice(SQL_0348.indexOf(INICIO) + INICIO.length, SQL_0348.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraEnvioSoportes(undefined, 'registro')}\n\n${sqlRepartoEnvioSoportes('registro')}\n`);
  });
  it('siembra solo las tres acciones nuevas (ni ítems ni acciones de la 0346) y las reparte solo a `admin`', () => {
    const codigos = [...SQL_0348.matchAll(/^\s+\('(accion\.[a-z_.]+|pagina\.[a-z_]+)'/gm)].map((m) => m[1]);
    expect(codigos.sort()).toEqual(['accion.envios.reenviar', 'accion.envios.ver_registro', 'accion.envios_config.ver']);
    expect(paresRepartoEnvioSoportes('registro')).toEqual([
      ['admin', 'accion.envios_config.ver'], ['admin', 'accion.envios.reenviar'], ['admin', 'accion.envios.ver_registro'],
    ]);
  });
  it('cada acción está en exactamente un tramo, y entre los dos están todas', () => {
    const enTramos = Object.values(ACCIONES_POR_TRAMO_ENVIO_SOPORTES).flat();
    expect(new Set(enTramos).size).toBe(enTramos.length);
    expect([...enTramos, ...ACCIONES_ENVIO_SOPORTES_A_MANO].sort()).toEqual(Object.keys(ACCIONES_ENVIO_SOPORTES).sort());
  });
  it('la 0346 no cambia: sigue con sus tres acciones originales', () => {
    expect(ACCIONES_POR_TRAMO_ENVIO_SOPORTES.base)
      .toEqual(['accion.envios.ver_bandeja', 'accion.envios.enviar', 'accion.envios_config.configurar']);
  });
});
