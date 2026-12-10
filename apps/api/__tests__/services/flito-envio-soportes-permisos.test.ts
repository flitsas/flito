// Épica #14712 (ADR-0060, delta D7) — permisos del envío de soportes: los dos ítems del árbol bajo Operaciones, sus
// acciones y operaciones, el reparto (solo `admin`) y que la 0346 es exactamente la salida del generador.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARBOL_PERMISOS } from '@operaciones/shared-types';
import { ACCIONES_ENVIO_SOPORTES, OPERACIONES_ENVIO_SOPORTES } from '../../src/modules/permisos/arbol/acciones-envio-soportes.js';
import { ACCIONES_NACIDAS_TRAS_LA_SIEMBRA, OPERACIONES_NACIDAS_EN_EL_ARBOL } from '../../src/modules/permisos/arbol/acciones-finanzas.js';
import { ACCIONES_ARBOL } from '../../src/modules/permisos/arbol/expansion.js';
import {
  paresRepartoEnvioSoportes, sqlRepartoEnvioSoportes, sqlSiembraEnvioSoportes,
} from '../../src/modules/permisos/arbol/sql-envio-soportes.js';
import { catalogoCompleto } from '../../src/modules/permisos/catalogo.js';

const SQL = readFileSync(join(__dirname, '../../src/db/migrations/0346_permisos_envio_soportes.sql'), 'utf8');
const INICIO = '-- ÁRBOL GENERADO (inicio)\n';
const FIN = '-- ÁRBOL GENERADO (fin)';
const ACCIONES = ['accion.envios.ver_bandeja', 'accion.envios.enviar', 'accion.envios_config.configurar'];
const OPERACIONES = [
  'envio_soportes.avisos.ver', 'envio_soportes.envios.enviar', 'envio_soportes.avisos.reconocer', 'envio_soportes.config.probar',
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
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.ver_bandeja']).toMatchObject({ lectura: true, operaciones: ['envio_soportes.avisos.ver'] });
    expect(ACCIONES_ENVIO_SOPORTES['accion.envios.enviar'].apoyo).toEqual(['envio_soportes.avisos.ver']);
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

describe('0346 = salida del generador', () => {
  it('lo pegado entre las marcas es exactamente siembra + reparto', () => {
    const generado = SQL.slice(SQL.indexOf(INICIO) + INICIO.length, SQL.indexOf(FIN));
    expect(generado).toBe(`${sqlSiembraEnvioSoportes()}\n\n${sqlRepartoEnvioSoportes()}\n`);
  });
  it('el reparto es solo de `admin`', () => {
    expect(new Set(paresRepartoEnvioSoportes().map(([rol]) => rol))).toEqual(new Set(['admin']));
  });
});
