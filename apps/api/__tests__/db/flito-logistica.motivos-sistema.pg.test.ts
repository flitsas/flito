// Épica #15021, bloque 2 (B2a; delta §2 G3, G6 y [P7]) — Los motivos de llegada del sistema contra PostgreSQL de verdad,
// dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · `esSistema` en el DTO (G6): `true` solo en los que crea la 0363 (tienen `clave`); la `clave` no viaja.
//   · `listarMotivosElegibles()` (G3, [P7]): los activos SIN `clave`, en su orden; ni los del sistema ni los desactivados.
//     Es lo que ofrecen «Mi ruta», el selector del viaje a FLIT (`?soloActivos=true`) y la validación del viaje manual.
//   · ADR-0065 (R5, R24): cada selector, solo lo suyo. `listarCausalesViaje()`, los activos de viaje adicional, en su orden;
//     `listarMotivosElegibles()`, los del paso por FLIT. Al menos un uso (R23) y los del sistema no cambian de uso (R25).
// El 409 al renombrar o desactivar uno del sistema ya lo cubre N1 (`services/flito-logistica/motivos-clave.test.ts`).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, conMundo, sello } = await import('../helpers/recogida-mundo.js');
const { actualizarMotivoLlegada, crearMotivoLlegada, listarCausalesViaje, listarMotivos, listarMotivosElegibles, motivoLlegadaDto } = await import('../../src/modules/flito-logistica/flito-logistica-motivos.service.js');

describe.skipIf(!HAY_BASE)('Épica #15021 bloque 2 — motivos de llegada del sistema (G3, G6)', () => {
  it('`esSistema` solo en los de la 0363; los elegibles son los activos sin clave, en su orden', async () => {
    await conMundo(async (m) => {
      const [activo] = await m.tx`INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden) VALUES (${`Elegible ${sello()}`}, true, -50) RETURNING id`;
      const [inactivo] = await m.tx`INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden) VALUES (${`Apagado ${sello()}`}, false, -60) RETURNING id`;
      const sistema = (await m.tx`SELECT id FROM flito_logistica_motivos_llegada WHERE clave IN ('ruta_por_flit', 'correo_externo')`).map((s) => s.id as string);
      expect(sistema).toHaveLength(2);

      const todos = (await listarMotivos()).map(motivoLlegadaDto);
      expect(todos.filter((x) => x.esSistema).map((x) => x.id).sort()).toEqual([...sistema].sort());
      expect(todos.find((x) => x.id === activo!.id)).toMatchObject({ esSistema: false, activo: true });
      expect(todos.every((x) => !('clave' in x))).toBe(true);

      const elegibles = (await listarMotivosElegibles()).map((x) => x.id);
      expect(elegibles[0]).toBe(activo!.id); // orden -50: el primero
      expect(elegibles).not.toContain(inactivo!.id);
      expect(elegibles.filter((id) => sistema.includes(id))).toEqual([]);
    });
  });

  it('ADR-0065: las causales de viaje adicional son las activas de ese uso, en su orden, con `exigeDetalle`', async () => {
    await conMundo(async (m) => {
      const poner = async (nombre: string, orden: number, activo: boolean, llegada: boolean, viaje: boolean, detalle = false) => (await m.tx`
        INSERT INTO flito_logistica_motivos_llegada (nombre, activo, orden, usa_en_llegada, usa_en_viaje_adicional, exige_detalle)
        VALUES (${`${nombre} ${sello()}`}, ${activo}, ${orden}, ${llegada}, ${viaje}, ${detalle}) RETURNING id, nombre`)[0]!;
      const ambos = await poner('Ambos usos', -49, true, true, true, true);
      const soloViaje = await poner('Solo viaje', -50, true, false, true);
      const soloLlegada = await poner('Solo llegada', -51, true, true, false);
      const apagada = await poner('Apagada', -52, false, false, true);

      const causales = await listarCausalesViaje();
      expect(causales.slice(0, 2)).toEqual([
        { id: soloViaje.id, nombre: soloViaje.nombre, exigeDetalle: false },
        { id: ambos.id, nombre: ambos.nombre, exigeDetalle: true },
      ]);
      const ids = causales.map((c) => c.id);
      expect(ids).not.toContain(soloLlegada.id);
      expect(ids).not.toContain(apagada.id);
      const elegibles = (await listarMotivosElegibles()).map((x) => x.id);
      expect(elegibles.slice(0, 2)).toEqual([soloLlegada.id, ambos.id]);
      expect(elegibles).not.toContain(soloViaje.id);
    });
  });

  it('ADR-0065: un motivo no se queda sin uso, y a uno del sistema no se le cambia (los mismos valores sí pasan)', async () => {
    await conMundo(async (m) => {
      const nuevo = await crearMotivoLlegada({ nombre: `Con usos ${sello()}`, usaEnLlegada: true, usaEnViajeAdicional: false, creadoPorId: m.operador });
      // Cada rechazo va en su SAVEPOINT: en la transacción del test, el 23514 la dejaría abortada.
      const enSavepoint = async (fn: () => Promise<unknown>) => {
        await m.tx.unsafe('SAVEPOINT uso');
        try { await fn(); return null; } catch (e) { await m.tx.unsafe('ROLLBACK TO SAVEPOINT uso'); return (e as { codigo?: string }).codigo; }
      };
      expect(await enSavepoint(() => actualizarMotivoLlegada(nuevo.id, { usaEnLlegada: false }))).toBe('MOTIVO_SIN_USO');
      const cambiado = await actualizarMotivoLlegada(nuevo.id, { usaEnLlegada: false, usaEnViajeAdicional: true });
      expect([cambiado.usaEnLlegada, cambiado.usaEnViajeAdicional]).toEqual([false, true]);

      const [sistema] = await m.tx`SELECT id, nombre FROM flito_logistica_motivos_llegada WHERE clave = 'correo_externo'`;
      const id = sistema!.id as string;
      for (const d of [{ usaEnViajeAdicional: true }, { usaEnLlegada: false, usaEnViajeAdicional: true }, { nombre: `Otro nombre ${sello()}` }]) {
        expect(await enSavepoint(() => actualizarMotivoLlegada(id, d))).toBe('MOTIVO_LLEGADA_DEL_SISTEMA');
      }
      const igual = await actualizarMotivoLlegada(id, { nombre: sistema!.nombre as string, usaEnLlegada: true, usaEnViajeAdicional: false, orden: 55 });
      expect([igual.orden, igual.usaEnLlegada, igual.usaEnViajeAdicional]).toEqual([55, true, false]);
    });
  });
});
