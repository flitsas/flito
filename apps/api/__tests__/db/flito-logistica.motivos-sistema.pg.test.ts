// Épica #15021, bloque 2 (B2a; delta §2 G3, G6 y [P7]) — Los motivos de llegada del sistema contra PostgreSQL de verdad,
// dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL):
//   · `esSistema` en el DTO (G6): `true` solo en los que crea la 0363 (tienen `clave`); la `clave` no viaja.
//   · `listarMotivosElegibles()` (G3, [P7]): los activos SIN `clave`, en su orden; ni los del sistema ni los desactivados.
//     Es lo que ofrecen «Mi ruta», el selector del viaje a FLIT (`?soloActivos=true`) y la validación del viaje manual.
//   · `listarCausalesViaje()` (ADR-0065, R5 y R24): solo los activos de viaje adicional, en su orden.
// El 409 al renombrar o desactivar uno del sistema ya lo cubre N1 (`services/flito-logistica/motivos-clave.test.ts`).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, conMundo, sello } = await import('../helpers/recogida-mundo.js');
const { listarCausalesViaje, listarMotivos, listarMotivosElegibles, motivoLlegadaDto } = await import('../../src/modules/flito-logistica/flito-logistica-motivos.service.js');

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
    });
  });
});
