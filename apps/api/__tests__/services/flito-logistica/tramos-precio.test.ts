// Épica #15021 (N1, ADR-0062 (b), diseño §3.9, AC5) — precio de un tramo por (origen, destino, medio) y vigencia.
// `tarifaDe` es un doble: aquí se prueba qué concepto se pide, con qué fecha, y qué se congela. Sin vigencia, el
// camino automático marca `sin_tarifa` y el manual responde 422 (eso, contra `crearTramo`, en `tramos-nucleo.test.ts`).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MEDIOS_TRAMO, type MedioTramo } from '@operaciones/shared-types';

const { tarifaDeMock } = vi.hoisted(() => ({ tarifaDeMock: vi.fn() }));
vi.mock('../../../src/db/client.js', () => ({ db: {}, getPoolStats: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../../src/modules/flito-parametrizacion/flito-tarifas.service.js', () => ({ tarifaDe: tarifaDeMock }));

const { precioTramoDe, precioTrasladoDe, conceptoTarifaDeRuta } = await import('../../../src/modules/flito-logistica/flito-logistica-precios.js');

const CIA = 5;
const CORTE = new Date('2026-12-01T05:00:00Z');
const ANTES = new Date('2026-11-20T15:00:00Z');
const DESPUES = new Date('2026-12-10T15:00:00Z');

/** Dos vigencias por concepto: la vieja hasta el corte, la nueva desde él (lo que resuelve `tarifaDe` con `enFecha`). */
const VALOR: Record<string, [number, number]> = {
  logistica_cliente: [15000, 16000], logistica_flit: [9000, 9500], logistica_flit_cliente: [11000, 11800],
};

beforeEach(() => {
  tarifaDeMock.mockReset().mockImplementation(async (_cia: number, concepto: string, _tipo: null, fecha: Date) => {
    const par = VALOR[concepto];
    if (!par) return { valor: null, origen: 'generica', vigenciaId: null };
    const nueva = fecha >= CORTE;
    return { valor: par[nueva ? 1 : 0], origen: 'generica', vigenciaId: `${concepto}-${nueva ? 'nueva' : 'vieja'}` };
  });
});

type Ruta = { origen: 'organismo' | 'flit'; destino: 'cliente' | 'flit' };
const RUTAS: Ruta[] = [
  { origen: 'organismo', destino: 'cliente' }, { origen: 'organismo', destino: 'flit' },
  { origen: 'flit', destino: 'cliente' }, { origen: 'flit', destino: 'flit' },
];

/** La matriz de §3.9: lo que no está, la ruta no lo admite (`ck_flito_log_traslados_medio_ruta`). */
const ESPERADO: Record<string, string> = {
  'organismo>cliente>mensajero': 'logistica_cliente',
  'organismo>flit>mensajero': 'logistica_flit',
  'organismo>flit>correo_externo': 'costo_externo',
  'flit>cliente>mensajero': 'logistica_flit_cliente',
  'flit>cliente>paqueteria': 'costo_externo',
  'flit>cliente>tercero': 'sin_cobro',
};

describe('matriz origen × destino × medio (AC5)', () => {
  for (const r of RUTAS) {
    for (const medio of MEDIOS_TRAMO) {
      const llave = `${r.origen}>${r.destino}>${medio}`;
      const concepto = ESPERADO[llave];
      it(`${llave} → ${concepto ?? '422 MEDIO_TRAMO_NO_ADMITIDO'}`, async () => {
        const ruta = { ...r, medio: medio as MedioTramo, costo: 23000 };
        if (!concepto) {
          await expect(precioTramoDe(CIA, ruta, DESPUES)).rejects.toMatchObject({ status: 422, codigo: 'MEDIO_TRAMO_NO_ADMITIDO' });
          expect(tarifaDeMock).not.toHaveBeenCalled();
          return;
        }
        const p = await precioTramoDe(CIA, ruta, DESPUES);
        expect(p?.concepto).toBe(concepto);
        if (concepto === 'costo_externo') expect(p).toEqual({ concepto, valor: 23000, vigenciaId: null });
        else if (concepto === 'sin_cobro') expect(p).toEqual({ concepto, valor: 0, vigenciaId: null });
        else {
          expect(p).toEqual({ concepto, valor: VALOR[concepto]![1], vigenciaId: `${concepto}-nueva` });
          expect(tarifaDeMock).toHaveBeenCalledWith(CIA, concepto, null, DESPUES);
        }
        // Correo, paquetería y tercero no consultan Tarifas: su precio es el digitado o cero.
        if (concepto === 'costo_externo' || concepto === 'sin_cobro') expect(tarifaDeMock).not.toHaveBeenCalled();
      });
    }
  }
});

describe('vigencias: se congela la vigente en la fecha del tramo', () => {
  it('antes y después del corte: otro valor y otra vigencia, para cada concepto con tarifa', async () => {
    for (const [origen, destino, concepto] of [
      ['organismo', 'cliente', 'logistica_cliente'], ['organismo', 'flit', 'logistica_flit'], ['flit', 'cliente', 'logistica_flit_cliente'],
    ] as const) {
      const ruta = { origen, destino, medio: 'mensajero' as const };
      expect(await precioTramoDe(CIA, ruta, ANTES)).toEqual({ concepto, valor: VALOR[concepto]![0], vigenciaId: `${concepto}-vieja` });
      expect(await precioTramoDe(CIA, ruta, DESPUES)).toEqual({ concepto, valor: VALOR[concepto]![1], vigenciaId: `${concepto}-nueva` });
    }
  });

  it('FLIT → cliente pide su propia tarifa, nunca la de cliente (ya no es $0: decisión 12)', async () => {
    expect(conceptoTarifaDeRuta('flit', 'cliente')).toBe('logistica_flit_cliente');
    expect(conceptoTarifaDeRuta('organismo', 'cliente')).toBe('logistica_cliente');
    expect(conceptoTarifaDeRuta('organismo', 'flit')).toBe('logistica_flit');
    await precioTramoDe(CIA, { origen: 'flit', destino: 'cliente', medio: 'mensajero' }, DESPUES);
    expect(tarifaDeMock.mock.calls.map((c) => c[1])).toEqual(['logistica_flit_cliente']);
  });

  it('sin vigencia → null (decide el llamador); un precio 0 configurado es un precio', async () => {
    tarifaDeMock.mockResolvedValueOnce({ valor: null, origen: 'generica', vigenciaId: null });
    expect(await precioTramoDe(CIA, { origen: 'flit', destino: 'cliente', medio: 'mensajero' }, DESPUES)).toBeNull();
    tarifaDeMock.mockResolvedValueOnce({ valor: 0, origen: 'generica', vigenciaId: 'cero' });
    expect(await precioTramoDe(CIA, { origen: 'organismo', destino: 'flit', medio: 'mensajero' }, DESPUES))
      .toEqual({ concepto: 'logistica_flit', valor: 0, vigenciaId: 'cero' });
  });
});

describe('medios externos', () => {
  it('correo o paquetería sin costo → 422 DATOS_MEDIO_TRAMO_INCOMPLETOS (campo costo)', async () => {
    await expect(precioTramoDe(CIA, { origen: 'organismo', destino: 'flit', medio: 'correo_externo' }, DESPUES))
      .rejects.toMatchObject({ status: 422, codigo: 'DATOS_MEDIO_TRAMO_INCOMPLETOS', extra: { campos: ['costo'] } });
    await expect(precioTramoDe(CIA, { origen: 'flit', destino: 'cliente', medio: 'paqueteria', costo: null }, DESPUES))
      .rejects.toMatchObject({ codigo: 'DATOS_MEDIO_TRAMO_INCOMPLETOS' });
  });

  it('costo 0 es un costo (el envío lo asumió el cliente): `costo_externo` con 0', async () => {
    expect(await precioTramoDe(CIA, { origen: 'flit', destino: 'cliente', medio: 'paqueteria', costo: 0 }, DESPUES))
      .toEqual({ concepto: 'costo_externo', valor: 0, vigenciaId: null });
  });
});

describe('precioTrasladoDe conserva su firma (la usa consulta.ts)', () => {
  it('(compañía, destino, fecha) → { valor, vigenciaId } del tramo desde el organismo con mensajero', async () => {
    expect(await precioTrasladoDe(CIA, 'cliente', ANTES)).toEqual({ valor: 15000, vigenciaId: 'logistica_cliente-vieja' });
    expect(await precioTrasladoDe(CIA, 'flit', DESPUES)).toEqual({ valor: 9500, vigenciaId: 'logistica_flit-nueva' });
    tarifaDeMock.mockResolvedValueOnce({ valor: null, origen: 'generica', vigenciaId: null });
    expect(await precioTrasladoDe(CIA, 'cliente', DESPUES)).toBeNull();
    expect(precioTrasladoDe.length).toBe(3);
  });
});
