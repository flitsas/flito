// Épica #15021 (ADR-0062, bloque 1; diseño §7.1) — `GET /organismos`: la lectura de «Organismos en ruta».
//   · Solo los organismos ACTIVOS, con su bandera `logistica_en_ruta` y sin PII (`{ codigo, nombre, enRuta }`).
//   · Por nombre (el alias); los que no tienen alias van al final, por código.
//   · El cambio de bandera (`cambiarOrganismoEnRuta`, `PUT /organismos/:codigo/en-ruta`) se ve en la siguiente lectura.
// Contra PostgreSQL de verdad, dentro de una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL).
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/db/client.js', async () => (await import('../helpers/recogida-mundo.js')).clienteDbDePrueba);

const { HAY_BASE, conMundo, sello } = await import('../helpers/recogida-mundo.js');
const { cambiarOrganismoEnRuta, listarOrganismosRuta } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.service.js');

describe.skipIf(!HAY_BASE)('Épica #15021 §7.1 — `listarOrganismosRuta`', () => {
  it('lista los activos con su bandera, por nombre y sin alias al final; el cambio de bandera se lee después', async () => {
    await conMundo(async (m) => {
      const codigo = (): string => `Z${sello().slice(-4)}`;
      const [beta, alfa, inactivo, sinAlias] = [codigo(), codigo(), codigo(), codigo()];
      const organismo = (c: string, alias: string | null, activo: boolean, enRuta: boolean) => m.tx`
        INSERT INTO organismos_transito_config (codigo, alias, activo, logistica_en_ruta) VALUES (${c}, ${alias}, ${activo}, ${enRuta})
        ON CONFLICT (codigo) DO UPDATE SET alias = EXCLUDED.alias, activo = EXCLUDED.activo, logistica_en_ruta = EXCLUDED.logistica_en_ruta`;
      await organismo(beta, 'Organismo e15021 Beta', true, true);
      await organismo(alfa, 'Organismo e15021 Alfa', true, false);
      await organismo(inactivo, 'Organismo e15021 Inactivo', false, true);
      await organismo(sinAlias, null, true, true);

      const lista = await listarOrganismosRuta();
      const mios = [alfa, beta, inactivo, sinAlias];
      // El inactivo no sale; Alfa antes que Beta; el que no tiene alias, después de todos los que sí.
      expect(lista.filter((o) => mios.includes(o.codigo))).toEqual([
        { codigo: alfa, nombre: 'Organismo e15021 Alfa', enRuta: false },
        { codigo: beta, nombre: 'Organismo e15021 Beta', enRuta: true },
        { codigo: sinAlias, nombre: null, enRuta: true },
      ]);
      expect(lista.map((o) => o.nombre !== null).lastIndexOf(true)).toBeLessThan(lista.findIndex((o) => o.codigo === sinAlias));
      // Sin PII: solo código, nombre del organismo y la bandera.
      expect(Object.keys(lista[0]!).sort()).toEqual(['codigo', 'enRuta', 'nombre']);

      await cambiarOrganismoEnRuta(alfa, true);
      expect((await listarOrganismosRuta()).find((o) => o.codigo === alfa)?.enRuta).toBe(true);
    });
  });
});
