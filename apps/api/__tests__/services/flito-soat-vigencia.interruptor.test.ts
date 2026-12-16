// Épica #14596, bloque 6 (D6) — interruptor y hora de la verificación diaria de vigencia SOAT: el servicio
// `flito-soat-vigencia.interruptor.service.ts` (RN-V1..RN-V4). Réplica de
// `flito-adquirido-detector.interruptor.test.ts` sobre la tabla `flito_soat_vigencia_interruptor` (0335).
// Datos SINTÉTICOS. El servicio corre de verdad sobre el mock keyed por tabla; la persistencia se lee de lo que
// pasó a `insert().values()` y `onConflictDoUpdate()`.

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

const {
  leerConfiguracionVigencia, leerInterruptorVigencia, guardarInterruptorVigencia, guardarHoraVigencia,
  detalleAuditoriaVigencia, detalleAuditoriaHoraVigencia, HORA_VIGENCIA_POR_DEFECTO,
} = await import('../../src/modules/flito-soat/flito-soat-vigencia.interruptor.service.js');

const TABLA = 'flito_soat_vigencia_interruptor';
const DETECTOR = 'flito_adquirido_detector_interruptor';
const EN = new Date('2026-12-03T14:00:00.000Z');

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

describe('RN-V1/RN-V4 · leerConfiguracionVigencia: fila ausente = apagado, hora sembrada', () => {
  it('lee SU tabla (no la del detector): encendido y hora HH:MM', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '02:30:00' }]);
    kdb.when.select(DETECTOR, [{ encendido: false, horaCorrida: '08:40:00' }]);
    expect(await leerConfiguracionVigencia()).toEqual({ encendido: true, hora: '02:30' });
  });

  it('sin fila → apagado a las 00:10 y un warn, sin PII', async () => {
    kdb.when.select(TABLA, []);
    expect(HORA_VIGENCIA_POR_DEFECTO).toBe('00:10');
    expect(await leerConfiguracionVigencia()).toEqual({ encendido: false, hora: '00:10' });
    const warns = registros.filter((r) => r.nivel === 'warn');
    expect(warns).toHaveLength(1);
    expect(String(warns[0]!.args.at(-1))).toMatch(/vigencia SOAT sin fila: se trata como apagado/);
  });

  it('un error de base NO se traga: se propaga (el cron es quien falla cerrado)', async () => {
    kdb.when.select(TABLA, () => { throw new Error('conexión caída'); });
    await expect(leerConfiguracionVigencia()).rejects.toThrow('conexión caída');
  });
});

describe('leerInterruptorVigencia', () => {
  it('valor, hora, cuándo y el NOMBRE visible de quién; nada más del usuario', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '02:00:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo', email: 'x@flit.io' }]);
    const r = await leerInterruptorVigencia();
    expect(r).toEqual({ encendido: true, hora: '02:00', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo' });
    expect(JSON.stringify(r)).not.toContain('x@flit.io');
  });

  it('fila ausente → se informa apagado a las 00:10, sin autor, con warn', async () => {
    kdb.when.select(TABLA, []);
    expect(await leerInterruptorVigencia()).toEqual({ encendido: false, hora: '00:10', actualizadoEn: null, actualizadoPor: null });
    expect(registros.some((r) => r.nivel === 'warn')).toBe(true);
  });
});

describe('RN-V3 · guardarInterruptorVigencia', () => {
  it('upsert por PK id=1 en SU tabla con valor, autor y hora; devuelve el ANTERIOR y el releído', async () => {
    kdb.when.select(TABLA, [{ encendido: false, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'Usuaria Ejemplo' }]);
    const escrito = espiarInsert();
    const r = await guardarInterruptorVigencia(true, 7);
    expect(r.anterior).toBe(false);
    expect(escrito).toHaveLength(1);
    expect(escrito[0]!.tabla).toBe(TABLA);
    expect(escrito[0]!.values).toMatchObject({ id: 1, encendido: true, updatedBy: 7 });
    expect(escrito[0]!.values!.updatedAt).toBeInstanceOf(Date);
    expect((escrito[0]!.conflicto!.target as { name: string }).name).toBe('id');
    expect(Object.keys(escrito[0]!.conflicto!.set).sort()).toEqual(['encendido', 'updatedAt', 'updatedBy']);
    expect(r.actual).toEqual({ encendido: false, hora: '00:10', actualizadoEn: EN.toISOString(), actualizadoPor: 'Usuaria Ejemplo' });
  });

  it('fila ausente al guardar → se recrea; el anterior es el default sembrado (apagado)', async () => {
    kdb.when.select(TABLA, []);
    const escrito = espiarInsert();
    expect((await guardarInterruptorVigencia(true, null)).anterior).toBe(false);
    expect(escrito[0]!.values).toMatchObject({ id: 1, encendido: true, updatedBy: null });
  });
});

describe('RN-V4 · guardarHoraVigencia', () => {
  it('upsert por PK id=1 SOLO de la hora (no toca encendido); devuelve la hora anterior en HH:MM', async () => {
    kdb.when.select(TABLA, [{ encendido: true, horaCorrida: '00:10:00', updatedAt: EN, autorNombre: 'U' }]);
    const escrito = espiarInsert();
    const r = await guardarHoraVigencia('02:00', 7);
    expect(r.anterior).toBe('00:10');
    expect(escrito[0]!.tabla).toBe(TABLA);
    expect(escrito[0]!.values).toMatchObject({ id: 1, horaCorrida: '02:00', updatedBy: 7 });
    expect(escrito[0]!.values).not.toHaveProperty('encendido');
    expect(Object.keys(escrito[0]!.conflicto!.set).sort()).toEqual(['horaCorrida', 'updatedAt', 'updatedBy']);
  });

  it('fila ausente → se recrea (apagada por default) y el anterior es la hora sembrada', async () => {
    kdb.when.select(TABLA, []);
    espiarInsert();
    expect((await guardarHoraVigencia('03:00', null)).anterior).toBe('00:10');
  });
});

describe('detalle de auditoría (sin datos de persona)', () => {
  it('interruptor: par anterior → nuevo, y «sin cambio»', () => {
    expect(detalleAuditoriaVigencia(false, true)).toBe('Verificación de vigencia SOAT: apagada → encendida');
    expect(detalleAuditoriaVigencia(true, false)).toBe('Verificación de vigencia SOAT: encendida → apagada');
    expect(detalleAuditoriaVigencia(true, true)).toBe('Verificación de vigencia SOAT: encendida → encendida (sin cambio)');
  });

  it('hora: «hh:mm → hh:mm», y «sin cambio»', () => {
    expect(detalleAuditoriaHoraVigencia('00:10', '02:00')).toBe('Hora de la verificación de vigencia SOAT: 00:10 → 02:00');
    expect(detalleAuditoriaHoraVigencia('02:00', '02:00')).toBe('Hora de la verificación de vigencia SOAT: 02:00 → 02:00 (sin cambio)');
  });
});
