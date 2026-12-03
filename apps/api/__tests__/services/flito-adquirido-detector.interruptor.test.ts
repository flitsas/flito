// Épica #14596, bloque 3 — interruptor de sistema del detector nocturno de adquirido: el servicio
// (`flito-adquirido-detector.interruptor.service.ts`, RN-I1..RN-I3) y el estado que ve el panel
// (`flito-adquirido-detector.estado.ts`: interruptor + última corrida). Datos SINTÉTICOS.
//
// El servicio corre de verdad sobre el mock keyed por tabla; la persistencia se lee de lo que el servicio
// pasó a `insert().values()` y `onConflictDoUpdate()`. La última corrida reutiliza `leerEstadoDelDia` del
// cron, así que aquí se afirma la TRADUCCIÓN al DTO (sinVerificar = pendientes del último intento,
// verificados sumados del día, proximoIntentoEn derivado) y el caso «nunca corrió» → null.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({
  db: kdb.db,
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
const registros = vi.hoisted(() => [] as { nivel: string; args: unknown[] }[]);
vi.mock('../../src/shared/logger.js', () => {
  const l = {
    debug: (...a: unknown[]) => registros.push({ nivel: 'debug', args: a }),
    info: (...a: unknown[]) => registros.push({ nivel: 'info', args: a }),
    warn: (...a: unknown[]) => registros.push({ nivel: 'warn', args: a }),
    error: (...a: unknown[]) => registros.push({ nivel: 'error', args: a }),
    child: () => l,
  };
  return { logger: l, loggerFor: () => l };
});
// El cron (de donde sale `leerEstadoDelDia`) importa el recorrido del detector; aquí no se recorre nada.
vi.mock('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.service.js', () => ({
  recorrerDetectorAdquirido: vi.fn(),
}));

const {
  leerConfiguracionDetector, leerInterruptorDetector, guardarInterruptorDetector, detalleAuditoriaDetector,
  guardarHoraDetector, detalleAuditoriaHoraDetector,
} = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-detector.interruptor.service.js');
const { leerEstadoDetector, leerUltimaCorridaDetector } = await import(
  '../../src/modules/flito-adquirido-detector/flito-adquirido-detector.estado.js');

const TABLA = 'flito_adquirido_detector_interruptor';
const CORRIDAS = 'flito_soat_verificacion_corridas';
const EN = new Date('2026-10-01T14:00:00.000Z');

/** Espía de `insert` sobre la tabla del interruptor: guarda lo que el servicio intentó escribir. */
function espiarInsert() {
  const escrito: { tabla: string; values?: Record<string, unknown>; conflicto?: { target: unknown; set: Record<string, unknown> } }[] = [];
  kdb.insert.mockImplementation((t: unknown) => {
    const reg: (typeof escrito)[number] = { tabla: getTableName(t as never) };
    escrito.push(reg);
    const c: Record<string, unknown> = {
      values: (v: Record<string, unknown>) => { reg.values = v; return c; },
      onConflictDoUpdate: (o: { target: unknown; set: Record<string, unknown> }) => { reg.conflicto = o; return c; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve([]).then(ok),
    };
    return c;
  });
  return escrito;
}

beforeEach(() => {
  kdb.reset();
  registros.length = 0;
});

describe('RN-I1/RN-I4 · leerConfiguracionDetector: fila ausente = apagado, hora sembrada', () => {
  it('encendido y hora (el `time` de PostgreSQL llega HH:MM:SS y sale HH:MM)', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '06:30:00' }]);
    expect(await leerConfiguracionDetector()).toEqual({ encendido: true, hora: '06:30' });
    kdb.when.select(TABLA, [{ encendido: false, horaCorrida: '00:10:00' }]);
    expect(await leerConfiguracionDetector()).toEqual({ encendido: false, hora: '00:10' });
  });

  it('sin fila → apagado a las 00:10 y un warn, sin PII', async () => {
    kdb.when.select(TABLA, []);
    expect(await leerConfiguracionDetector()).toEqual({ encendido: false, hora: '00:10' });
    const warns = registros.filter((r) => r.nivel === 'warn');
    expect(warns).toHaveLength(1);
    expect(String(warns[0]!.args.at(-1))).toMatch(/sin fila: se trata como apagado/);
  });

  it('un error de base NO se traga: se propaga (el cron es quien falla cerrado)', async () => {
    kdb.when.select(TABLA, () => { throw new Error('conexión caída'); });
    await expect(leerConfiguracionDetector()).rejects.toThrow('conexión caída');
  });
});

describe('leerInterruptorDetector', () => {
  it('valor, cuándo y el NOMBRE visible de quién; nada más del usuario', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '06:00:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo', email: 'x@flit.io' }]);
    const r = await leerInterruptorDetector();
    expect(r).toEqual({ encendido: true, hora: '06:00', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo' });
    expect(JSON.stringify(r)).not.toContain('x@flit.io');
  });

  it('sembrado (nadie lo ha cambiado) → apagado sin autor', async () => {
    kdb.when.select(TABLA, [{ encendido: false, horaCorrida: '00:10:00', updatedAt: null, autorNombre: null }]);
    expect(await leerInterruptorDetector()).toEqual({ encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null });
  });

  it('fila ausente → se informa apagado, sin autor, con warn', async () => {
    kdb.when.select(TABLA, []);
    expect(await leerInterruptorDetector()).toEqual({ encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null });
    expect(registros.some((r) => r.nivel === 'warn')).toBe(true);
  });
});

describe('RN-I3 · guardarInterruptorDetector', () => {
  it('upsert por PK id=1 con valor, autor y hora; devuelve el ANTERIOR y el releído', async () => {
    kdb.when.select(TABLA, [{ encendido: false, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo' }]);
    const escrito = espiarInsert();
    const r = await guardarInterruptorDetector(true, 7);
    expect(r.anterior).toBe(false);
    expect(escrito).toHaveLength(1);
    expect(escrito[0]!.tabla).toBe(TABLA);
    expect(escrito[0]!.values).toMatchObject({ id: 1, encendido: true, updatedBy: 7 });
    expect(escrito[0]!.values!.updatedAt).toBeInstanceOf(Date);
    expect((escrito[0]!.conflicto!.target as { name: string }).name).toBe('id');
    expect(escrito[0]!.conflicto!.set).toMatchObject({ encendido: true, updatedBy: 7 });
    expect(Object.keys(escrito[0]!.conflicto!.set).sort()).toEqual(['encendido', 'updatedAt', 'updatedBy']);
    expect(r.actual).toEqual({ encendido: false, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo' });
  });

  it('anterior encendido → lo reporta encendido', async () => {
    kdb.when.select(TABLA, [{ encendido: true, updatedAt: EN, autorNombre: 'U' }]);
    espiarInsert();
    expect((await guardarInterruptorDetector(false, 7)).anterior).toBe(true);
  });

  it('fila ausente al guardar → se recrea; el anterior es el default sembrado (apagado)', async () => {
    kdb.when.select(TABLA, []);
    const escrito = espiarInsert();
    expect((await guardarInterruptorDetector(true, null)).anterior).toBe(false);
    expect(escrito[0]!.values).toMatchObject({ id: 1, encendido: true, updatedBy: null });
  });
});

describe('RN-I4 · guardarHoraDetector', () => {
  it('upsert por PK id=1 SOLO de la hora (no toca encendido); devuelve la hora anterior en HH:MM', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'U' }]);
    const escrito = espiarInsert();
    const r = await guardarHoraDetector('06:00', 7);
    expect(r.anterior).toBe('00:10');
    expect(escrito[0]!.values).toMatchObject({ id: 1, horaCorrida: '06:00', updatedBy: 7 });
    expect(escrito[0]!.values).not.toHaveProperty('encendido');
    expect((escrito[0]!.conflicto!.target as { name: string }).name).toBe('id');
    expect(Object.keys(escrito[0]!.conflicto!.set).sort()).toEqual(['horaCorrida', 'updatedAt', 'updatedBy']);
  });

  it('fila ausente → se recrea (apagada por default) y el anterior es la hora sembrada', async () => {
    kdb.when.select(TABLA, []);
    espiarInsert();
    expect((await guardarHoraDetector('03:00', null)).anterior).toBe('00:10');
  });

  it('detalle de auditoría «hh:mm → hh:mm», y «sin cambio» si es la misma', () => {
    expect(detalleAuditoriaHoraDetector('00:10', '06:00')).toBe('Hora del detector nocturno de adquirido: 00:10 → 06:00');
    expect(detalleAuditoriaHoraDetector('06:00', '06:00')).toBe('Hora del detector nocturno de adquirido: 06:00 → 06:00 (sin cambio)');
  });
});

describe('detalleAuditoriaDetector', () => {
  it('par anterior → nuevo, y «sin cambio» cuando no cambió; sin datos de persona', () => {
    expect(detalleAuditoriaDetector(false, true)).toBe('Detector nocturno de adquirido: apagado → encendido');
    expect(detalleAuditoriaDetector(true, false)).toBe('Detector nocturno de adquirido: encendido → apagado');
    expect(detalleAuditoriaDetector(true, true)).toBe('Detector nocturno de adquirido: encendido → encendido (sin cambio)');
  });
});

describe('última corrida del detector (flito_soat_verificacion_corridas)', () => {
  /**
   * El mock enruta por tabla, no por proyección: las tres consultas (max(dia), el agregado del día y la
   * fila del último intento) reciben la misma fila, que trae las columnas de las tres.
   */
  const corrida = (o: Record<string, unknown>) => kdb.when.select(CORRIDAS, [o]);
  /**
   * Épica #14596, bloque 5: los seis campos nuevos del DTO. Estas filas son anteriores a la 0333 (sin
   * `adquiridos`): sin desglose, cerradas y de días pasados → neutros y sin reintento manual.
   */
  const NUEVOS = {
    ejecutando: false, intentoEnEjecucion: null, conteos: null, universo: null, falloInterno: false,
    reintentoManualDisponible: false, desglose: null,
  };

  it('nunca corrió (max(dia) nulo) → null', async () => {
    corrida({ dia: null });
    expect(await leerUltimaCorridaDetector(true)).toBeNull();
  });

  it('día parcial con varios intentos: verificados del día, sinVerificar del último, sin próximo intento', async () => {
    corrida({
      dia: '2026-09-04', ultimoIntento: 4, verificados: 12, corridas: 4,
      estado: 'parcial', fallidos: 3, iniciadaEn: new Date('2026-09-04T08:10:00Z'), cerradaEn: new Date('2026-09-04T08:20:00Z'),
    });
    expect(await leerUltimaCorridaDetector(true)).toEqual({
      dia: '2026-09-04', estado: 'parcial', verificados: 12, sinVerificar: 3, proximoIntentoEn: null, ...NUEVOS,
    });
  });

  it('en curso con reintento pendiente → proximoIntentoEn = arranque del intento + 1 h', async () => {
    corrida({
      dia: '2026-09-05', ultimoIntento: 1, verificados: 4, corridas: 1,
      estado: 'en_curso', fallidos: 2, iniciadaEn: new Date('2026-09-05T05:10:00Z'), cerradaEn: new Date('2026-09-05T05:12:00Z'),
    });
    // Bloque 6 (D4): el próximo intento solo se anuncia si la corrida es de HOY en Bogotá, así que el reloj
    // se fija en ese día (00:30 de Bogotá). Siendo de hoy, con pendientes y cerrada, el reintento manual
    // también queda disponible.
    expect(await leerUltimaCorridaDetector(true, new Date('2026-09-05T05:30:00Z'))).toEqual({
      dia: '2026-09-05', estado: 'en_curso', verificados: 4, sinVerificar: 2, proximoIntentoEn: '2026-09-05T06:10:00.000Z',
      ...NUEVOS, reintentoManualDisponible: true,
    });
  });

  it('el estado completo compone el interruptor con la última corrida; claves exactas del contrato', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo' }]);
    corrida({
      dia: '2026-09-04', ultimoIntento: 1, verificados: 9, corridas: 1,
      estado: 'completa', fallidos: 0, iniciadaEn: new Date('2026-09-04T05:10:00Z'), cerradaEn: new Date('2026-09-04T05:30:00Z'),
    });
    const r = await leerEstadoDetector();
    expect(Object.keys(r).sort()).toEqual(['actualizadoEn', 'actualizadoPor', 'encendido', 'hora', 'ultimaCorrida']);
    expect(r).toEqual({
      encendido: true, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo',
      ultimaCorrida: { dia: '2026-09-04', estado: 'completa', verificados: 9, sinVerificar: 0, proximoIntentoEn: null, ...NUEVOS },
    });
  });
});
