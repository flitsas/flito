// Épica #14596 (Bloque 3) · Bug #15126: el sync arranca SOAT e impuesto SOLO en trámites Asignados, con compañía y
// organismo emparejados. Entregado, Aprobado, Anulado y Rechazado no arrancan (el Bug #15126 retiró Entregado y Aprobado
// del alcance: antes sí arrancaban). El trámite igual se sincroniza; solo cambia lo que cuelga de él.
//
// Mismo montaje que flito-sync.impuesto-vehiculo.test.ts: `sincronizar` con un puerto FLIT de mentira y
// el mock keyed de drizzle. Se cuentan las altas, que es lo que cambia el efecto del sync.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));

const companiaPorNitMock = vi.fn();
const organismoPorCodigoMock = vi.fn();
const modalidadVigenteMock = vi.fn();
vi.mock('../../src/modules/flito-parametrizacion/flito-parametrizacion.service.js', async (orig) => {
  const real = await orig() as Record<string, unknown>;
  return {
    ...real,
    companiaPorNit: companiaPorNitMock,
    organismoPorCodigo: organismoPorCodigoMock,
    modalidadVigente: modalidadVigenteMock,
  };
});

const { sincronizar, estadoEnumDesdeFlit } = await import('../../src/modules/flito-sync/flito-sync.service.js');
const { encolarDerechoAprobado } = await import('../../src/modules/flito-adquirido-detector/flito-adquirido-derechos.cola.js');
const { flitoSoat, flitoImpuestos, flitoDerechosPorVerificar } = await import('../../src/db/schema.js');
const TABLA_SOAT = getTableName(flitoSoat);
const TABLA_IMPUESTO = getTableName(flitoImpuestos);
const TABLA_DERECHOS = getTableName(flitoDerechosPorVerificar);

const RANGO = { initialDate: '20260701', finalDate: '20260730' };
const VIN = '9FKRG2222T2042405';

/** Trámite de FLIT 1 con compañía y secretaría reconocibles; el estado lo fija cada caso. */
const tramiteFlit = {
  idFlit: 'FLIT-055001', estadoFlit: 'Asignado', vin: VIN, placa: 'JNH38H',
  ciudad: 'FUNZA', tipoTramite: 'Otros', facturaVentaFlitId: 'F-1', companiaNit: '901789698',
  transitoNombre: 'STRIA TTOyTTE MCPAL FUNZA', organismoCodigo: '25286',
  fechaAprobacion: null, fechaCreacionFlit: null, tipoPropiedad: 'unico_propietario',
  compradores: [{ nombreCompleto: 'Ana', numeroDocumento: '1', correo: null, celular: null, direccion: null }],
  valorImpuestoLiquidado: 250000, raw: {},
};

function puertoCon(estadoFlit: string) {
  return {
    obtenerTramites: async () => [{ ...tramiteFlit, estadoFlit }],
    obtenerUrlFactura: async () => null,
  } as never;
}

/** Cuántas filas de cada tabla se dieron de alta en la corrida. */
function altasPorTabla() {
  const altas: Record<string, number> = {};
  const base = kdb.insert.getMockImplementation()!;
  kdb.insert.mockImplementation((tabla: unknown) => {
    const nombre = getTableName(tabla as never);
    const c = base(tabla) as Record<string, unknown>;
    const values = c.values as (v: unknown) => unknown;
    c.values = (v: unknown) => {
      altas[nombre] = (altas[nombre] ?? 0) + 1;
      return values(v);
    };
    return c;
  });
  return altas;
}

beforeEach(() => {
  kdb.reset();
  companiaPorNitMock.mockReset().mockResolvedValue({
    id: 7, document: '901789698', active: true, soatAutogestionable: false, impuestosAutogestionable: false,
  });
  organismoPorCodigoMock.mockReset().mockResolvedValue({ codigo: '25286' });
  modalidadVigenteMock.mockReset().mockResolvedValue('requiere_gestion');

  // Alta limpia: vehículo y trámite nuevos, sin SOAT previo para el VIN y sin impuesto previo.
  kdb.when
    .select('vehicles', [])
    .select('flito_tramites', [])
    .select('flito_soat', [])
    .select('flito_impuestos', [])
    .insert('vehicles', [{ id: 42 }])
    .insert('flito_tramites', [{ id: 'tttt0000-0000-0000-0000-000000000001', soatId: null }])
    .insert('flito_soat', [{ id: 'soat-nuevo' }])
    .insert('flito_impuestos', [{ id: 'imp-nuevo' }]);
});

describe('sincronizar — arranque de SOAT e impuesto solo desde Asignado (Bug #15126)', () => {
  it('trámite Asignado con compañía y organismo emparejados → arranca SOAT e impuesto', async () => {
    const altas = altasPorTabla();

    const r = await sincronizar(RANGO, puertoCon('Asignado'));

    expect(r.soatCreados).toBe(1);
    expect(r.impuestosCreados).toBe(1);
    expect(altas[TABLA_SOAT]).toBe(1);
    expect(altas[TABLA_IMPUESTO]).toBe(1);
  });

  it.each(['Entregado', 'Aprobado'])('trámite %s con compañía y organismo emparejados → NO arranca SOAT ni impuesto (Bug #15126)', async (estado) => {
    const altas = altasPorTabla();

    const r = await sincronizar(RANGO, puertoCon(estado));

    expect(r.soatCreados).toBe(0);
    expect(r.impuestosCreados).toBe(0);
    expect(altas[TABLA_SOAT] ?? 0).toBe(0);
    expect(altas[TABLA_IMPUESTO] ?? 0).toBe(0);
    // Control: el trámite SÍ se dio de alta (la ausencia de SOAT/impuesto no viene de una corrida vacía).
    expect(altas['flito_tramites']).toBe(1);
  });

  it('Asignado sin compañía emparejada → no arranca (la condición se mantiene)', async () => {
    companiaPorNitMock.mockResolvedValue(null);

    const r = await sincronizar(RANGO, puertoCon('Asignado'));

    expect(r.soatCreados).toBe(0);
    expect(r.impuestosCreados).toBe(0);
  });

  it('Asignado con SOAT ya vigente en el VIN → solo vincula, no crea un SOAT nuevo (ADR-0031)', async () => {
    // Efecto colateral real: un trámite que se re-sincroniza no debe generar un SOAT duplicado si el VIN
    // ya tiene uno; la regla por VIN de `resolverSoat` lo impide.
    kdb.when.select('flito_soat', [{ id: 'soat-vigente', vin: VIN, estado: 'pagado' }]);
    const altas = altasPorTabla();

    const r = await sincronizar(RANGO, puertoCon('Asignado'));

    expect(r.soatCreados).toBe(0);
    expect(altas[TABLA_SOAT] ?? 0).toBe(0);
  });
});

describe('sincronizar — anulado y rechazado no arrancan', () => {
  it.each(['Anulado', 'Rechazado'])('trámite %s → no crea SOAT ni impuesto', async (estado) => {
    const altas = altasPorTabla();

    const r = await sincronizar(RANGO, puertoCon(estado));

    expect(r.soatCreados).toBe(0);
    expect(r.impuestosCreados).toBe(0);
    expect(altas[TABLA_SOAT] ?? 0).toBe(0);
    expect(altas[TABLA_IMPUESTO] ?? 0).toBe(0);
  });
});

// ── B2 (AC5/AC6, ADR-0055 §2): el disparo de la cola de derechos solo en Aprobado ────────────────
describe('ADR-0055 §2 — la cola de derechos se dispara solo con el trámite en Aprobado', () => {
  const ID_TRAMITE = 'tttt0000-0000-0000-0000-000000000001';

  /**
   * El `returning()` del insert devuelve la fila TAL COMO la guardó el sync: el estado interno sale
   * de `estadoEnumDesdeFlit`, el mismo mapa que usa `escribirTramite`. Sin ese campo `row.estado` no
   * existe en el mock y el disparo `if (row.estado === APROBADO)` nunca se ejercería: las negativas
   * pasarían en vacío.
   */
  function insertarTramiteEn(estadoFlit: string) {
    kdb.when.insert('flito_tramites', [{ id: ID_TRAMITE, soatId: null, estado: estadoEnumDesdeFlit(estadoFlit) }]);
  }

  /** Cada `values(...)` de insert, con la tabla y lo que se le pasó. Solo observa; no cambia el mock. */
  function insertsCapturados() {
    const capturados: Array<{ tabla: string; valores: unknown }> = [];
    const base = kdb.insert.getMockImplementation()!;
    kdb.insert.mockImplementation((tabla: unknown) => {
      const nombre = getTableName(tabla as never);
      const c = base(tabla) as Record<string, unknown>;
      const values = c.values as (v: unknown) => unknown;
      c.values = (v: unknown) => {
        capturados.push({ tabla: nombre, valores: v });
        return values(v);
      };
      return c;
    });
    return capturados;
  }

  it('Aprobado → encola el derecho del trámite en la cola (una fila `{ tramiteId }`)', async () => {
    insertarTramiteEn('Aprobado');
    const capturados = insertsCapturados();

    const r = await sincronizar(RANGO, puertoCon('Aprobado'));

    expect(r.soatCreados).toBe(0); // Bug #15126: Aprobado ya no arranca SOAT, pero el derecho sí se encola
    expect(capturados.filter((c) => c.tabla === 'flito_tramites')).not.toHaveLength(0); // control: la corrida sí dio de alta el trámite
    expect(capturados.filter((c) => c.tabla === TABLA_DERECHOS)).toEqual([
      { tabla: TABLA_DERECHOS, valores: { tramiteId: ID_TRAMITE } },
    ]);
  });

  it.each(['Entregado', 'Asignado'])('%s → NO encola el derecho (el disparo es solo Aprobado)', async (estadoFlit) => {
    insertarTramiteEn(estadoFlit);
    const capturados = insertsCapturados();

    await sincronizar(RANGO, puertoCon(estadoFlit));

    // Control de que el trámite SÍ se dio de alta: sin esto, la ausencia de la cola podría venir de
    // que la corrida no escribió nada.
    expect(capturados.filter((c) => c.tabla === 'flito_tramites')).not.toHaveLength(0);
    expect(capturados.filter((c) => c.tabla === TABLA_DERECHOS)).toEqual([]);
  });

  it.each(['Anulado', 'Rechazado'])('%s → NO encola el derecho', async (estadoFlit) => {
    insertarTramiteEn(estadoFlit);
    const capturados = insertsCapturados();

    await sincronizar(RANGO, puertoCon(estadoFlit));

    expect(capturados.filter((c) => c.tabla === 'flito_tramites')).not.toHaveLength(0);
    expect(capturados.filter((c) => c.tabla === TABLA_DERECHOS)).toEqual([]);
  });

  it('la cola es IDEMPOTENTE por `tramite_id`: `ON CONFLICT DO NOTHING` sobre esa columna', async () => {
    // Una re-sincronización del mismo trámite aprobado no puede duplicar el derecho: el conflicto se
    // resuelve en la BD sobre `tramite_id`, no en la aplicación.
    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));

    await encolarDerechoAprobado({ insert } as never, ID_TRAMITE);

    expect(insert).toHaveBeenCalledWith(flitoDerechosPorVerificar);
    expect(values).toHaveBeenCalledWith({ tramiteId: ID_TRAMITE });
    expect(onConflictDoNothing).toHaveBeenCalledWith({ target: flitoDerechosPorVerificar.tramiteId });
  });
});
