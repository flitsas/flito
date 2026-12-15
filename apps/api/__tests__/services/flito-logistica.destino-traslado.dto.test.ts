// HU #14123 — proyección de punto/destino y trasladoId en listado, mi ruta y detalle.
// No filtra por firmar_flit. Null no se omite. Sin cédula ni trazo en estos campos.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chain } from '../helpers/db.js';

const selectMock = vi.fn();

vi.mock('../../src/db/client.js', () => ({
  db: {
    select: selectMock, selectDistinct: vi.fn(), insert: vi.fn(),
    update: vi.fn(), delete: vi.fn(), transaction: vi.fn(), execute: vi.fn(),
  },
  getPoolStats: vi.fn(),
}));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-precios.js', () => ({
  precioTrasladoDe: vi.fn(),
}));
// Épica #15021 (B2a): `miRuta` suma las paradas (`paradasDeRuta`) y los motivos elegibles; los prueban los
// `*.pg.test.ts` de la recogida. Aquí se aíslan para seguir midiendo solo la parte de entregas.
vi.mock('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js', async (original) => ({
  ...(await original<object>()), paradasDeRuta: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../src/modules/flito-logistica/flito-logistica-motivos.service.js', async (original) => ({
  ...(await original<object>()), listarMotivosElegibles: vi.fn().mockResolvedValue([]),
}));

const { listarActas, miRuta, actaDetalle } = await import('../../src/modules/flito-logistica/flito-logistica.consulta.js');

const ACTA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTA2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TRASLADO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CREADO = new Date('2026-10-29T15:00:00Z');
const CTX = { userId: 7, username: 'mensajero', role: 'mensajero', operaAjenas: true };

beforeEach(() => {
  selectMock.mockReset();
});

function clavesDeSelect(n = 0): string[] {
  return Object.keys(selectMock.mock.calls[n]![0] as Record<string, unknown>);
}

describe('GET /actas — ActaFila gana punto y trasladoId', () => {
  it('trae punto y trasladoId (incluido null) y el mismo receptorNombre, sin cédula ni firma', async () => {
    selectMock.mockReturnValueOnce(chain([
      {
        id: ACTA, companiaId: 5, companiaNombre: 'ACME', estado: 'despachada',
        mensajeroId: 9, mensajeroNombre: 'Msj', documentos: 1,
        receptorNombre: 'Ana Ruiz', entregadoEn: null, creadoEn: CREADO,
        punto: 'flit', trasladoId: TRASLADO,
      },
      {
        id: ACTA2, companiaId: 7, companiaNombre: 'Beta', estado: 'despachada',
        mensajeroId: 9, mensajeroNombre: 'Msj', documentos: 1,
        receptorNombre: 'Ana Ruiz', entregadoEn: null, creadoEn: CREADO,
        punto: 'cliente', trasladoId: null,
      },
    ]));

    const filas = await listarActas();
    expect(clavesDeSelect()).toEqual(expect.arrayContaining(['punto', 'trasladoId', 'receptorNombre']));
    expect(clavesDeSelect()).not.toEqual(expect.arrayContaining(['receptorDocumento', 'contactoDocumento', 'firmaEntregaKey', 'firmaRecibeKey']));
    expect(filas[0]).toMatchObject({ punto: 'flit', trasladoId: TRASLADO, receptorNombre: 'Ana Ruiz' });
    expect(filas[1]).toMatchObject({ punto: 'cliente', trasladoId: null, receptorNombre: 'Ana Ruiz' });
    expect(JSON.stringify(filas[1])).toContain('"trasladoId":null');
    expect(filas[1]).not.toHaveProperty('destino');
  });
});

describe('GET /mi-ruta — destino y trasladoId', () => {
  it('expone el punto como destino, trasladoId (incluido null) y «Dónde entregar» de la copia del acta (B4-UI); sin punto ni cédula', async () => {
    selectMock
      .mockReturnValueOnce(chain([
        {
          actaId: ACTA, companiaNombre: 'ACME', direccionEntrega: 'Calle 1', direccionMunicipio: 'Loma Verde',
          direccionIndicaciones: 'Portería norte', contactoNombre: 'Contacto Demo', contactoTelefono: '3000000000',
          punto: 'flit', trasladoId: TRASLADO,
        },
        // Sin las columnas de B4: el push las normaliza a `null` (viajan siempre).
        {
          actaId: ACTA2, companiaNombre: 'Beta', direccionEntrega: null,
          punto: 'cliente', trasladoId: null,
        },
      ]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));

    const ruta = await miRuta(CTX);
    expect(clavesDeSelect()).toEqual(expect.arrayContaining(['punto', 'trasladoId']));
    // Épica #15021, B4-UI: la copia del acta (dirección, municipio, indicaciones, contacto y teléfono); su lectura va en la
    // fila de `pii_access_log` de `GET /mi-ruta`. Nunca la cédula del contacto ni la referencia a la libreta.
    expect(clavesDeSelect()).toEqual(expect.arrayContaining([
      'direccionEntrega', 'direccionMunicipio', 'direccionIndicaciones', 'contactoNombre', 'contactoTelefono',
    ]));
    for (const k of ['receptorDocumento', 'contactoDocumento', 'receptorNombre', 'direccionId']) expect(clavesDeSelect()).not.toContain(k);
    expect(ruta.entregas[0]).toMatchObject({
      actaId: ACTA, destino: 'flit', trasladoId: TRASLADO, direccionEntrega: 'Calle 1', direccionMunicipio: 'Loma Verde',
      direccionIndicaciones: 'Portería norte', contactoNombre: 'Contacto Demo', contactoTelefono: '3000000000',
    });
    expect(ruta.entregas[0]).not.toHaveProperty('punto');
    expect(ruta.entregas[1]).toMatchObject({ actaId: ACTA2, destino: 'cliente', trasladoId: null });
    expect(JSON.stringify(ruta.entregas[1])).toContain('"trasladoId":null');
    for (const k of ['direccionMunicipio', 'direccionIndicaciones', 'contactoNombre', 'contactoTelefono']) expect(ruta.entregas[1]).toHaveProperty(k, null);
    expect(JSON.stringify(ruta.entregas)).not.toMatch(/cedula|cédula|receptorDocumento|contactoDocumento|direccionId|punto/);
  });
});

describe('GET /actas/:id — acta es ActaFila', () => {
  it('acta.trasladoId (null no se omite) y acta.punto; no añade firmante ni trazo', async () => {
    selectMock
      .mockReturnValueOnce(chain([{
        id: ACTA, companiaId: 5, companiaNombre: 'ACME', estado: 'despachada',
        mensajeroId: 9, mensajeroNombre: 'Msj',
        receptorNombre: 'Ana Ruiz', entregadoEn: null, creadoEn: CREADO,
        pdfStorageKey: null, firmaEntregaKey: null, entregaNombre: null, firmaRecibeKey: null,
        punto: 'cliente', trasladoId: null,
      }]))
      .mockReturnValueOnce(chain([]))
      .mockReturnValueOnce(chain([]));

    const r = await actaDetalle(ACTA);
    expect(r.acta).toMatchObject({ punto: 'cliente', trasladoId: null, receptorNombre: 'Ana Ruiz' });
    expect(JSON.stringify(r.acta)).toContain('"trasladoId":null');
    expect(r.acta).not.toHaveProperty('firmante');
    expect(r.acta).not.toHaveProperty('trazo');
    expect(r.acta).not.toHaveProperty('receptorDocumento');
    expect(r.punto).toBe('cliente');
    expect(clavesDeSelect()).toEqual(expect.arrayContaining(['punto', 'trasladoId', 'receptorNombre']));
    expect(clavesDeSelect()).not.toEqual(expect.arrayContaining(['receptorDocumento', 'contactoDocumento']));
  });
});
