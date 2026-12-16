// FLITO «adquirido» — la proyección del CLIENTE de autogestión (ADR-0055 §Consecuencias, Épica #14596).
//
// `adquiridoEn` y `sinSoporte` son internos: al cliente no se le enseña «falta comprobante» (decisión por
// defecto de Bloque 2, declarada en el HANDOFF). Se mide la función que quita los campos internos de la fila
// (`sinCamposInternos`, la misma que aplica la cola del cliente) con una fila que ya trae los dos campos.
//
// B3 (AC7): además se mide la RESPUESTA REAL de `cola()` y `detalle()` con `proyeccionCliente: true`, con el
// drizzle keyed por tabla (`helpers/keyed-db.ts`). Cada aserto negativo va acompañado de un control interno
// sobre la MISMA fila: si el interno no trajera `adquiridoEn` / `sinSoporte`, la ausencia en el cliente
// sería verde vacío.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createKeyedDb } from '../helpers/keyed-db.js';

const kdb = createKeyedDb();

vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn() }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));

const { sinCamposInternos, cola, detalle } = await import('../../src/modules/flito-soat/flito-soat.service.js');

describe('sinCamposInternos — el cliente no ve «adquirido» ni «sin soporte»', () => {
  const fila = {
    id: 'soat-1',
    estado: 'solicitado',
    valorPagado: 150000,
    adquiridoEn: '2026-11-25T10:00:00.000Z',
    sinSoporte: true,
  } as unknown as Parameters<typeof sinCamposInternos>[0];

  it('quita adquiridoEn y sinSoporte', () => {
    const visible = sinCamposInternos(fila);
    expect(visible).not.toHaveProperty('adquiridoEn');
    expect(visible).not.toHaveProperty('sinSoporte');
  });

  it('no toca el resto de la fila: estado y id siguen', () => {
    const visible = sinCamposInternos(fila);
    expect(visible).toMatchObject({ id: 'soat-1', estado: 'solicitado' });
  });
});

// ── B3 (AC7): la respuesta real de `cola()` y `detalle()` con la proyección del cliente ────────────

const SOAT_ID = '50a70000-0000-4000-8000-00000000aa77';
const COMPANIA = 7;
const AHORA = new Date('2026-11-25T10:00:00.000Z');

/** Una solicitud de trámite del cliente, en `solicitado`, ya con `adquirido_en` poblado: el caso que el cliente NO debe ver. */
const fila = {
  id: SOAT_ID, vin: '9BWZZZ377VT004251', estado: 'solicitado', origen: 'tramite', tipoSoat: 'inicial',
  proveedorSoatId: null, proveedorSoatNombre: null, proveedorSlaHoras: null, gestionOperaciones: false,
  enviadoPorNombre: null, enviadoEn: AHORA, pagadoEn: null, adquiridoEn: AHORA, valorPagado: null,
  motivoRechazo: null, createdAt: AHORA, extraccion: null, companiaId: COMPANIA, organismoCodigo: null,
  placa: 'ABC123', marca: 'MAZDA', linea: 'CX-30', cilindraje: 2000, carroceria: null, tipoServicio: 'particular',
  companiaNombre: 'Compañía de prueba', organismoNombre: null, tieneVigencia: false,
  estadoVigencia: null, venceEl: null, verificadaEn: null, polizaRunt: null,
};

/** Cliente de autogestión: la proyección la decide el enlace (`alcance: compania`), no el literal del rol. */
const CTX_CLIENTE = {
  userId: 9, username: 'cliente', role: 'cliente', proyeccionCliente: true,
  alcance: 'compania', proveedorSoatId: null, companiaId: COMPANIA,
} as never;

/** Interno sin proyección: el control. Ve el mismo registro con los campos internos. */
const CTX_INTERNO = {
  userId: 1, username: 'admin', role: 'admin', proyeccionCliente: false,
  alcance: 'todo', proveedorSoatId: null, companiaId: null,
} as never;

/**
 * `detalle()` pasa por DOS lecturas de `flito_soat` con la misma tabla: `buscarConAcceso` (que selecciona
 * `{ soat, dentroDeFrontera }` y exige la frontera) y la fila plana del armado. El mock keyed devuelve
 * una sola fila a las dos, así que el fixture lleva las dos formas: los campos planos para `cola()` y el
 * detalle, y `dentroDeFrontera` + `soat` para el acceso. Sin `dentroDeFrontera: true`, `detalle()` devuelve
 * `null` antes de llegar a la proyección y los asertos de abajo no dirían nada.
 */
const filaConsulta = { ...fila, dentroDeFrontera: true, soat: fila };

beforeEach(() => {
  kdb.reset();
  kdb.when.select('flito_soat', [filaConsulta]);
});

describe('AC7 — `cola()` con proyección de cliente no devuelve campos internos en ningún item', () => {
  it('cliente: ningún item trae `adquiridoEn` ni `sinSoporte`', async () => {
    const r = await cola(CTX_CLIENTE, {});

    expect(r.items.length).toBeGreaterThan(0);
    for (const item of r.items) {
      expect(item).not.toHaveProperty('adquiridoEn');
      expect(item).not.toHaveProperty('sinSoporte');
    }
  });

  it('control: el interno SÍ recibe `adquiridoEn` y `sinSoporte` del mismo registro (la ausencia de arriba no es vacía)', async () => {
    const r = await cola(CTX_INTERNO, {});

    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items[0]).toHaveProperty('adquiridoEn');
    expect(r.items[0]).toHaveProperty('sinSoporte');
  });
});

describe('AC7 — `detalle()` con proyección de cliente no devuelve campos internos', () => {
  it('cliente: el detalle no trae `adquiridoEn` ni `sinSoporte`', async () => {
    const d = await detalle(SOAT_ID, CTX_CLIENTE);

    expect(d).not.toBeNull();
    expect(d).not.toHaveProperty('adquiridoEn');
    expect(d).not.toHaveProperty('sinSoporte');
  });

  it('control: el detalle interno SÍ trae `adquiridoEn` y `sinSoporte`', async () => {
    const d = await detalle(SOAT_ID, CTX_INTERNO);

    expect(d).not.toBeNull();
    expect(d).toHaveProperty('adquiridoEn');
    expect(d).toHaveProperty('sinSoporte');
  });
});
