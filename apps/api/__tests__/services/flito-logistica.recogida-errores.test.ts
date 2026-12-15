// Épica #15021, bloque 2 (B2a), revisión pre-PR:
// - N2: `conOtraParadaBloqueada` repite UNA vez la operación completa (lectura previa + transacción) cuando la licencia
//   cambió de parada entre la lectura y el bloqueo; si vuelve a cambiar, 409 `VERSION_OT` con `ErrorRutaDto`.
// - N7: cada `codigo` que emiten las rutas del bloque 2 está en un catálogo exportado de shared-types, con su cuerpo.
//   El de las escrituras del mensajero se arma desde los exports del módulo: una subclase nueva de `ErrorRutaRecogida`
//   con un código fuera del catálogo rompe este test (y el compilador, por `ErrorRutaDto['codigo']`).
import { describe, it, expect, vi } from 'vitest';
import {
  CODIGOS_ERROR_MODULO_RECOGIDA, CODIGOS_ERROR_OT_EN_RUTA, CODIGOS_ERROR_RUTA, CODIGOS_LECTURA_ESCANEO,
} from '@operaciones/shared-types';

vi.mock('../../src/db/client.js', () => ({ db: {} }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../src/modules/flito-avisos/flito-avisos-push.despacho.js', () => ({ patearDespachoPush: vi.fn() }));

const errores = await import('../../src/modules/flito-logistica/flito-logistica-recogida.errors.js');
const { conOtraParadaBloqueada } = await import('../../src/modules/flito-logistica/flito-logistica-recogida.ruta.js');
const { ImagenInvalidaError } = await import('../../src/modules/flito-logistica/flito-logistica.imagen.js');
const { MotivoLlegadaDelSistemaError, MotivoSinUsoError } = await import('../../src/modules/flito-logistica/flito-logistica-motivos.service.js');
const { leerEscaneo } = await import('../../src/modules/flito-logistica/flito-logistica.escaneo.js');
const { LogisticaError } = await import('../../src/modules/flito-logistica/flito-logistica.base.js');

const OT = '00000000-0000-4000-8000-000000000001';

describe('Épica #15021 bloque 2 — [N2] la otra parada cambió entre la lectura y el bloqueo', () => {
  it('se repite una sola vez la operación completa y responde lo del segundo intento', async () => {
    const operar = vi.fn()
      .mockRejectedValueOnce(new errores.OtraParadaSinBloquearError())
      .mockResolvedValueOnce('ok');
    await expect(conOtraParadaBloqueada(OT, operar)).resolves.toBe('ok');
    expect(operar).toHaveBeenCalledTimes(2);
  });

  it('si vuelve a cambiar: 409 `VERSION_OT` de la ruta, con el id de la OT; no hay tercer intento', async () => {
    const operar = vi.fn().mockRejectedValue(new errores.OtraParadaSinBloquearError());
    const e = await conOtraParadaBloqueada(OT, operar).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(errores.ParadaCambiadaError);
    expect(e).toBeInstanceOf(errores.ErrorRutaRecogida);
    expect(e).toMatchObject({ status: 409, codigo: 'VERSION_OT', otId: OT });
    expect(operar).toHaveBeenCalledTimes(2);
  });

  it('cualquier otro error (y el éxito) pasa sin repetir', async () => {
    const otro = new errores.ItemReubicadoError(OT, 'item-1');
    const falla = vi.fn().mockRejectedValue(otro);
    await expect(conOtraParadaBloqueada(OT, falla)).rejects.toBe(otro);
    expect(falla).toHaveBeenCalledTimes(1);
    const bien = vi.fn().mockResolvedValue(7);
    await expect(conOtraParadaBloqueada(OT, bien)).resolves.toBe(7);
    expect(bien).toHaveBeenCalledTimes(1);
  });
});

describe('Épica #15021 bloque 2 — [N7] catálogo de errores de las rutas', () => {
  it('`ErrorRutaDto`: los códigos de todas las subclases de `ErrorRutaRecogida` son exactamente los del catálogo', () => {
    type SubclaseDeRuta = new (otId: string, itemId: string) => InstanceType<typeof errores.ErrorRutaRecogida>;
    const subclases = (Object.values(errores) as unknown[]).filter((x): x is SubclaseDeRuta =>
      typeof x === 'function' && x.prototype instanceof errores.ErrorRutaRecogida);
    expect(subclases.length).toBeGreaterThan(0);
    const codigos = subclases.map((C) => {
      const e = new C(OT, 'item-1');
      expect(e.otId).toBe(OT);
      return e.codigo;
    });
    expect(new Set(codigos)).toEqual(new Set([...CODIGOS_ERROR_RUTA, ...CODIGOS_ERROR_OT_EN_RUTA]));
  });

  it('`ErrorModuloRecogidaDto`: los del módulo, más el 400 `DATOS_INVALIDOS` de la forma (lo arma la ruta)', () => {
    const delModulo = [
      new errores.OtNoEncontradaError(), new errores.ItemNoEncontradoError(), new errores.NovedadNoEncontradaError(),
      new errores.NovedadResueltaError(), new errores.ResolucionNoPermitidaError(), new ImagenInvalidaError('firma'),
      new MotivoLlegadaDelSistemaError(), new MotivoSinUsoError(),
    ].map((e) => e.codigo);
    expect(new Set([...delModulo, 'DATOS_INVALIDOS'])).toEqual(new Set(CODIGOS_ERROR_MODULO_RECOGIDA));
  });

  it('`ErrorLecturaEscaneoDto`: el 422 del ingreso manual del extra trae `detalle.code` del catálogo', () => {
    const codigo = (c: { placa: string; numeroLicencia: string; numeroLt: string }) => {
      try { leerEscaneo(c); } catch (e) {
        if (e instanceof LogisticaError) return [e.status, (e.extra as { code: string }).code];
      }
      throw new Error('se esperaba un 422 de lectura');
    };
    const leidos = [
      codigo({ placa: 'ABC123', numeroLicencia: 'L1', numeroLt: 'SIN-PREFIJO' }),
      codigo({ placa: 'ABC123', numeroLicencia: '  ', numeroLt: 'LT123' }),
    ];
    expect(leidos).toEqual(CODIGOS_LECTURA_ESCANEO.map((c) => [422, c]));
  });
});
