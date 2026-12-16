// FLITO «adquirido» de DERECHOS — el parser de `solicitudes[]`, la regla de ±3 días y la cola (ADR-0055 §2).
//
// Las respuestas son sintéticas: el repo no trae una respuesta real del RUNT con `solicitudes[]`. Los
// nombres de campo (`estado`, `fechaSolicitud`, `tipo`…) están por confirmar; por eso el parser lee alias
// y el caso de «campo que no llega» también se mide.

import { describe, it, expect, vi } from 'vitest';
import {
  derechoAdquiridoPorRunt, solicitudesRuntDerecho, VENTANA_DERECHOS_DIAS,
} from '../../src/modules/flito-adquirido-detector/flito-adquirido-derechos.regla.js';
import { encolarDerechoAprobado } from '../../src/modules/flito-adquirido-detector/flito-adquirido-derechos.cola.js';

/** Aprobación del trámite FLIT: 25 de noviembre de 2026 a las 15:00 de Bogotá (dia = 2026-11-25). */
const APROBADO = new Date('2026-11-25T20:00:00.000Z');
const activo = { vehiculo: { estadoAutomotor: 'ACTIVO' } };
const solicitud = (over: Record<string, unknown>) => ({ tipo: 'TRASPASO', estado: 'AUTORIZADA', fechaSolicitud: '2026-11-25', ...over });

describe('solicitudesRuntDerecho — parser de data.solicitudes[]', () => {
  it('normaliza estado, día y tipo, y marca las preasignaciones', () => {
    const data = {
      solicitudes: [
        { tipo: 'TRASPASO', estado: 'AUTORIZADA', fechaSolicitud: '2026-11-25T10:30:00' },
        { tipoSolicitud: 'PREASIGNACION', estadoSolicitud: 'AUTORIZADA', fechaRadicacion: '2026-11-20' },
      ],
    };
    expect(solicitudesRuntDerecho(data)).toEqual([
      { tipo: 'TRASPASO', estado: 'AUTORIZADA', dia: '2026-11-25', preasignacion: false },
      { tipo: 'PREASIGNACION', estado: 'AUTORIZADA', dia: '2026-11-20', preasignacion: true },
    ]);
  });

  it('sin el arreglo, o con entradas que no son objetos, devuelve solo las válidas', () => {
    expect(solicitudesRuntDerecho({})).toEqual([]);
    expect(solicitudesRuntDerecho({ solicitudes: 'no es lista' })).toEqual([]);
    expect(solicitudesRuntDerecho({ solicitudes: [null, 7, 'x', solicitud({})] })).toHaveLength(1);
    expect(solicitudesRuntDerecho(null)).toEqual([]);
  });

  it('una fecha que no empieza por yyyy-mm-dd queda sin día (y no se inventa)', () => {
    const [s] = solicitudesRuntDerecho({ solicitudes: [solicitud({ fechaSolicitud: '25/11/2026' })] });
    expect(s!.dia).toBeNull();
  });
});

describe('derechoAdquiridoPorRunt — ±3 días sobre la solicitud más reciente', () => {
  it('ACTIVO y la solicitud AUTORIZADA el mismo día de la aprobación → adquirido', () => {
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [solicitud({})] }, APROBADO)).toEqual({ estado: 'adquirido' });
  });

  it(`frontera inclusiva: ±${VENTANA_DERECHOS_DIAS} días → adquirido (antes y después)`, () => {
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [solicitud({ fechaSolicitud: '2026-11-28' })] }, APROBADO))
      .toEqual({ estado: 'adquirido' });
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [solicitud({ fechaSolicitud: '2026-11-22' })] }, APROBADO))
      .toEqual({ estado: 'adquirido' });
  });

  it('a 4 días de la aprobación no cuenta (RUNT respondió: no adquirido, no no-concluyente)', () => {
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [solicitud({ fechaSolicitud: '2026-11-29' })] }, APROBADO))
      .toEqual({ estado: 'no_adquirido' });
  });

  it('una preasignación MÁS reciente se ignora: decide la AUTORIZADA anterior', () => {
    const data = {
      ...activo,
      solicitudes: [
        solicitud({ tipo: 'PREASIGNACION', fechaSolicitud: '2026-12-01' }),
        solicitud({ fechaSolicitud: '2026-11-25' }),
      ],
    };
    expect(derechoAdquiridoPorRunt(data, APROBADO)).toEqual({ estado: 'adquirido' });
  });

  it('solo la más reciente decide: una AUTORIZADA antigua en ventana no salva una RADICADA reciente', () => {
    const data = {
      ...activo,
      solicitudes: [
        solicitud({ estado: 'AUTORIZADA', fechaSolicitud: '2026-11-25' }),
        solicitud({ estado: 'RADICADA', fechaSolicitud: '2026-11-27' }),
      ],
    };
    expect(derechoAdquiridoPorRunt(data, APROBADO)).toEqual({ estado: 'no_adquirido' });
  });

  it('un vehículo que no está ACTIVO no cuenta, aunque la solicitud sea buena', () => {
    const data = { vehiculo: { estadoAutomotor: 'INACTIVO' }, solicitudes: [solicitud({})] };
    expect(derechoAdquiridoPorRunt(data, APROBADO)).toEqual({ estado: 'no_adquirido' });
  });

  it('sin vehículo en la respuesta, o sin solicitudes, no cuenta', () => {
    expect(derechoAdquiridoPorRunt({ solicitudes: [solicitud({})] }, APROBADO)).toEqual({ estado: 'no_adquirido' });
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [] }, APROBADO)).toEqual({ estado: 'no_adquirido' });
  });

  it('solo preasignaciones equivale a no tener solicitudes: no adquirido', () => {
    const data = { ...activo, solicitudes: [solicitud({ tipo: 'PREASIGNACION' })] };
    expect(derechoAdquiridoPorRunt(data, APROBADO)).toEqual({ estado: 'no_adquirido' });
  });

  it('sin fecha de aprobación del trámite no hay ventana: no concluyente, nunca adquirido', () => {
    expect(derechoAdquiridoPorRunt({ ...activo, solicitudes: [solicitud({})] }, null))
      .toEqual({ estado: 'no_concluyente', motivo: 'sin_fecha_aprobacion' });
  });

  it('una solicitud sin fecha legible deja la regla no concluyente (no se adivina cuál es la más reciente)', () => {
    const data = {
      ...activo,
      solicitudes: [solicitud({ fechaSolicitud: undefined }), solicitud({ fechaSolicitud: '2026-11-25' })],
    };
    expect(derechoAdquiridoPorRunt(data, APROBADO)).toEqual({ estado: 'no_concluyente', motivo: 'sin_fecha_solicitud' });
  });
});

describe('encolarDerechoAprobado — la cola se alimenta una vez por trámite', () => {
  it('inserta con tramite_id y deja que el UNIQUE de tramite_id absorba el segundo intento', async () => {
    const onConflictDoNothing = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));
    const tx = { insert } as unknown as Parameters<typeof encolarDerechoAprobado>[0];

    await encolarDerechoAprobado(tx, '11111111-1111-4111-8111-111111111111');

    expect(values).toHaveBeenCalledWith({ tramiteId: '11111111-1111-4111-8111-111111111111' });
    expect(onConflictDoNothing).toHaveBeenCalledWith({ target: expect.anything() });
  });
});
