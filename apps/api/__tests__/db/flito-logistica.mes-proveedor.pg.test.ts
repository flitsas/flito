// Épica #15055 B3 PR 2 (ADR-0065) — Mes del proveedor contra PostgreSQL real (R29–R35).
// Se SALTA sin TEST_DATABASE_URL. Sin personas reales.
import { describe, it, expect, vi } from 'vitest';
import type { MundoRecogida } from '../helpers/recogida-mundo.js';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: vi.fn() }));
vi.mock('../../src/services/storage.js', () => ({ uploadEntityDocument: vi.fn().mockResolvedValue('storage/x') }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const { HAY_BASE, compania, conMundo, tramite } = await import('../helpers/recogida-mundo.js');
const { buscarMesProveedor } = await import('../../src/modules/flito-logistica/flito-logistica-mes-proveedor.service.js');
const { proveedorLogistica } = await import('../helpers/proveedor-padre.js');

const MES = '2099-07';
const AHORA = new Date('2099-07-15T17:00:00Z');

/** Instantes en America/Bogota (R29). */
const bog = (isoLocal: string): Date => new Date(`${isoLocal}-05:00`);

async function causal(m: MundoRecogida): Promise<string> {
  const [c] = await m.tx`
    SELECT id FROM flito_logistica_motivos_llegada
    WHERE usa_en_viaje_adicional = true AND activo = true AND clave IS NULL
    ORDER BY orden LIMIT 1`;
  expect(c?.id).toBeTruthy();
  return c!.id as string;
}

async function viaje(
  m: MundoRecogida,
  t: string,
  o: {
    numero: number;
    valor: number;
    registradoEn: Date;
    gestor?: 'proveedor' | 'tercero' | null;
    proveedorId?: string | null;
    transportadora?: string | null;
    motivoId?: string | null;
    motivo?: string | null;
  },
): Promise<string> {
  const motivoId = o.motivoId === undefined ? await causal(m) : o.motivoId;
  const gestor = o.gestor === undefined ? 'proveedor' : o.gestor;
  const [f] = await m.tx`
    INSERT INTO flito_tramite_viajes_logistica
      (tramite_id, numero, modo, valor, motivo, motivo_id, gestor, proveedor_logistica_id, transportadora, registrado_en)
    VALUES (
      ${t}, ${o.numero}, 'manual', ${o.valor.toFixed(2)}, ${o.motivo ?? null}, ${motivoId},
      ${gestor}, ${o.proveedorId ?? null}, ${o.transportadora ?? null}, ${o.registradoEn.toISOString()}
    ) RETURNING id`;
  return f!.id as string;
}

describe.skipIf(!HAY_BASE)('Épica #15055 B3 PR2 — mes del proveedor (R29–R35)', () => {
  it('R29: ventana [00:00 día 1, 00:00 día 1 siguiente) Bogotá; R32 sin gestor fuera; R31 tercero aparte', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m, { aprobado: bog('2099-07-10T10:00:00') });
      const dentro = await viaje(m, t, {
        numero: 2, valor: 10000, registradoEn: bog('2099-07-01T00:00:00'), proveedorId: m.A,
      });
      await viaje(m, t, {
        numero: 3, valor: 20000, registradoEn: bog('2099-06-30T23:59:59'), proveedorId: m.A,
      });
      await viaje(m, t, {
        numero: 4, valor: 30000, registradoEn: bog('2099-08-01T00:00:00'), proveedorId: m.A,
      });
      await viaje(m, t, {
        numero: 5, valor: 40000, registradoEn: bog('2099-07-15T12:00:00'), gestor: null, proveedorId: null,
        motivo: 'devolucion', motivoId: null,
      });
      const terceroId = await viaje(m, t, {
        numero: 6, valor: 50000, registradoEn: bog('2099-07-15T12:00:00'),
        gestor: 'tercero', proveedorId: null, transportadora: 'Envíos Demo',
      });

      const prov = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: m.A, mes: MES },
        { ahora: AHORA },
      );
      expect(prov).toMatchObject({
        mes: MES, gestor: 'proveedor', proveedor: { id: m.A },
        cantidad: 1, totalCobrado: 10000, porPagina: 50, pagina: 1,
      });
      expect(prov.lineas.map((l) => l.viajeId)).toEqual([dentro]);

      const terceros = await buscarMesProveedor({ gestor: 'tercero', mes: MES }, { ahora: AHORA });
      expect(terceros).toMatchObject({ gestor: 'tercero', proveedor: null, cantidad: 1, totalCobrado: 50000 });
      expect(terceros.lineas[0]).toMatchObject({ viajeId: terceroId, transportadora: 'Envíos Demo', valor: 50000 });
    });
  });

  it('R33: noSeCobra (cliente_gestiona, tramite_anulado, fuera_de_liquidacion); revocado sí suma', async () => {
    await conMundo(async (m) => {
      const off = await compania(m.tx, m.A, { autogestionable: true });
      const motivoId = await causal(m);

      const tCliente = await tramite(m, { cia: off, aprobado: bog('2099-07-10T10:00:00') });
      await viaje(m, tCliente, {
        numero: 2, valor: 11000, registradoEn: bog('2099-07-05T10:00:00'), proveedorId: m.A, motivoId,
      });

      const tAnulado = await tramite(m, {
        aprobado: bog('2099-07-10T10:00:00'), estado: 'anulado', flitEstado: 'Anulado',
      });
      await viaje(m, tAnulado, {
        numero: 2, valor: 12000, registradoEn: bog('2099-07-05T11:00:00'), proveedorId: m.A, motivoId,
      });

      const tRevocado = await tramite(m, {
        aprobado: bog('2099-07-10T10:00:00'), estado: 'anulado', flitEstado: 'Revocado',
      });
      await viaje(m, tRevocado, {
        numero: 2, valor: 13000, registradoEn: bog('2099-07-05T12:00:00'), proveedorId: m.A, motivoId,
      });

      const tLiq = await tramite(m, { aprobado: bog('2099-07-10T10:00:00') });
      const enSello = await viaje(m, tLiq, {
        numero: 2, valor: 14000, registradoEn: bog('2099-07-05T13:00:00'), proveedorId: m.A, motivoId,
      });
      const fuera = await viaje(m, tLiq, {
        numero: 3, valor: 15000, registradoEn: bog('2099-07-05T14:00:00'), proveedorId: m.A, motivoId,
      });
      await m.tx`INSERT INTO flito_liquidaciones
        (tramite_id, estado, base_gmf, valor_gmf, total, valor_logistica, detalle)
        VALUES (${tLiq}, 'liquidado', 1000, 4, 1004, 29000, ${JSON.stringify({
          logistica: {
            valor: 29000, origen: 'Tarifa', bloquea: false,
            viajes: [{ id: enSello, valor: 14000 }],
            traslados: [],
          },
        })}::jsonb)`;

      const r = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: m.A, mes: MES },
        { ahora: AHORA },
      );
      const porValor = (v: number) => r.lineas.find((l) => l.valor === v);
      expect(porValor(11000)?.noSeCobra).toBe('cliente_gestiona');
      expect(porValor(12000)?.noSeCobra).toBe('tramite_anulado');
      expect(porValor(13000)?.noSeCobra).toBeUndefined();
      expect(r.lineas.find((l) => l.viajeId === enSello)?.noSeCobra).toBeUndefined();
      expect(r.lineas.find((l) => l.viajeId === fuera)?.noSeCobra).toBe('fuera_de_liquidacion');
      // R33 + R34: solo cobrables suman (revocado 13k + en sello 14k).
      expect(r.totalCobrado).toBe(27000);
      expect(r.cantidad).toBe(5);
    });
  });

  it('R34: total del mes completo con dos páginas; R35: mes vacío 200-equivalente (lista vacía, total 0)', async () => {
    await conMundo(async (m) => {
      const t = await tramite(m, { aprobado: bog('2099-07-10T10:00:00') });
      const motivoId = await causal(m);
      for (let i = 0; i < 51; i++) {
        await viaje(m, t, {
          numero: 2 + i,
          valor: 1000 + i,
          registradoEn: bog(`2099-07-${String((i % 28) + 1).padStart(2, '0')}T10:00:00`),
          proveedorId: m.A,
          motivoId,
        });
      }
      const p1 = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: m.A, mes: MES, pagina: 1 },
        { ahora: AHORA },
      );
      const p2 = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: m.A, mes: MES, pagina: 2 },
        { ahora: AHORA },
      );
      expect(p1.lineas).toHaveLength(50);
      expect(p2.lineas).toHaveLength(1);
      expect(p1.cantidad).toBe(51);
      expect(p2.cantidad).toBe(51);
      const suma = (51 * 1000) + (50 * 51) / 2; // 1000..1050
      expect(p1.totalCobrado).toBe(suma);
      expect(p2.totalCobrado).toBe(suma);

      const vacio = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: m.A, mes: '2098-01' },
        { ahora: AHORA },
      );
      expect(vacio).toMatchObject({ mes: '2098-01', cantidad: 0, totalCobrado: 0, lineas: [] });
    });
  });

  it('proveedores: activos + con líneas en el mes (aunque inactivo)', async () => {
    await conMundo(async (m) => {
      const inactivo = await proveedorLogistica(m.tx, { nombre: `Inactivo mes ${Date.now()}`, nit: `8${Date.now()}`, activo: false });
      const t = await tramite(m, { aprobado: bog('2099-07-10T10:00:00') });
      await viaje(m, t, {
        numero: 2, valor: 9000, registradoEn: bog('2099-07-05T10:00:00'), proveedorId: inactivo,
      });
      const r = await buscarMesProveedor(
        { gestor: 'proveedor', proveedorId: inactivo, mes: MES },
        { ahora: AHORA },
      );
      expect(r.proveedores.some((p) => p.id === inactivo && p.activo === false)).toBe(true);
      expect(r.proveedores.some((p) => p.id === m.A && p.activo === true)).toBe(true);
      expect(r.totalCobrado).toBe(9000);
    });
  });
});
