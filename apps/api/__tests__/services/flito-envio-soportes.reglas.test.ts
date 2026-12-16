// Épica #14712 (delta D1/D5/D7) — reglas puras del motor: firma de soportes, «listo», desenlace de un intento
// (máx. 5, qué gasta intento) y slots Bogotá.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  desenlaceTrasIntento,
  evaluarSoportes,
  firmaSoportes,
  formatoAdjunto,
  MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES,
  MAX_INTENTOS_ENVIO_SOPORTES,
  type SoporteElegido,
  type TipoSoporteEnvio,
} from '../../src/modules/flito-envio-soportes/flito-envio-soportes.tipos.js';
import { esHoraDeSlot, proximoSlotBogota } from '../../src/modules/flito-envio-soportes/flito-envio-soportes.horas.js';
import { relojBogota } from '../../src/shared/utils/reloj-bogota.js';
import { CONTENT_TYPES_ADJUNTO_ENVIO_SOPORTES, LIMITES_ENVIO_SOPORTES } from '@operaciones/shared-types';
import { relojBogota as relojAvisos } from '../../src/modules/flito-avisos/flito-avisos.cron.js';
import { relojBogota as relojSoat } from '../../src/modules/flito-soat/flito-soat-retencion.cron.js';

const sop = (tipo: TipoSoporteEnvio, hash: string, contentType = 'application/pdf'): SoporteElegido =>
  ({ soporteId: `id-${tipo}`, tipo, hash, contentType, tamanoBytes: 10 });

describe('firmaSoportes (D1)', () => {
  it('es sha256 de `tipo:hash` en orden alfabético de tipo, unidos por |', () => {
    const esperado = createHash('sha256').update('impuesto:h2|soat:h1').digest('hex');
    expect(firmaSoportes([sop('soat', 'h1'), sop('impuesto', 'h2')])).toBe(esperado);
  });
  it('no depende del orden de entrada', () => {
    expect(firmaSoportes([sop('soat', 'a'), sop('derecho_transito', 'b')])).toBe(firmaSoportes([sop('derecho_transito', 'b'), sop('soat', 'a')]));
  });
  it('reemplazar un soporte (otro hash) cambia la firma → reenvío por reemplazo en el siguiente slot', () => {
    expect(firmaSoportes([sop('soat', 'viejo')])).not.toBe(firmaSoportes([sop('soat', 'nuevo')]));
  });
});

describe('evaluarSoportes — «listo según la config» (Q7) y RN-14', () => {
  it('listo con un PDF vigente por cada tipo pedido', () => {
    const m = new Map([['soat', sop('soat', 'a')], ['impuesto', sop('impuesto', 'b')]] as const);
    expect(evaluarSoportes(['soat', 'impuesto'], m)).toEqual({ listo: true, faltan: [], formatoNoAdmitido: [] });
  });
  it('RN-14: un soporte sin trámite asociado no está en el mapa del trámite → el tipo es «falta» y no se envía', () => {
    // La elegibilidad parte del trámite y alcanza los soportes por su padre: el «pendiente de asociar» nunca llega.
    const m = new Map([['soat', sop('soat', 'a')]] as const);
    expect(evaluarSoportes(['soat', 'impuesto'], m)).toEqual({ listo: false, faltan: ['impuesto'], formatoNoAdmitido: [] });
  });
  it('Q3: imágenes JPEG y PNG son adjuntos válidos y cuentan como presentes (junto al PDF)', () => {
    const m = new Map([
      ['soat', sop('soat', 'a', 'image/jpeg')], ['impuesto', sop('impuesto', 'b', 'IMAGE/PNG')],
      ['derecho_transito', sop('derecho_transito', 'c', 'application/pdf; charset=binary')],
    ] as const);
    expect(evaluarSoportes(['soat', 'impuesto', 'derecho_transito'], m)).toEqual({ listo: true, faltan: [], formatoNoAdmitido: [] });
  });
  it('Q3: otro formato (Word, GIF, XML) no se adjunta y su tipo cuenta como falta', () => {
    for (const ct of ['application/msword', 'image/gif', 'application/xml']) {
      const m = new Map([['soat', sop('soat', 'a', ct)]] as const);
      expect(evaluarSoportes(['soat'], m)).toEqual({ listo: false, faltan: [], formatoNoAdmitido: ['soat'] });
    }
  });
  it('Q3: formatoAdjunto normaliza el MIME guardado y solo admite PDF/JPEG/PNG (mismo catálogo que shared-types)', () => {
    expect(formatoAdjunto(' Image/JPEG ')).toBe('image/jpeg');
    expect(formatoAdjunto('application/pdf;name=x')).toBe('application/pdf');
    expect(formatoAdjunto('image/jpg')).toBeNull();
    expect(formatoAdjunto(null)).toBeNull();
    expect(CONTENT_TYPES_ADJUNTO_ENVIO_SOPORTES.map((c) => formatoAdjunto(c))).toEqual([...CONTENT_TYPES_ADJUNTO_ENVIO_SOPORTES]);
  });
  it('sin tipos pedidos nunca está listo', () => {
    expect(evaluarSoportes([], new Map()).listo).toBe(false);
  });
});

describe('desenlaceTrasIntento (D7: máx. 5, solo lo transitorio gasta intento)', () => {
  it('enviado cierra la fila', () => {
    expect(desenlaceTrasIntento({ codigo: 'enviado', intentosActuales: 0 })).toEqual({ accion: 'enviado' });
  });
  it.each(['smtp_error', 's3_error'] as const)('%s reintenta y gasta intento', (codigo) => {
    expect(desenlaceTrasIntento({ codigo, intentosActuales: 0 })).toEqual({ accion: 'reintentar', intentos: 1 });
    expect(desenlaceTrasIntento({ codigo, intentosActuales: 3 })).toEqual({ accion: 'reintentar', intentos: 4 });
  });
  it('el 5.º fallo transitorio pasa a error', () => {
    expect(MAX_INTENTOS_ENVIO_SOPORTES).toBe(5);
    expect(desenlaceTrasIntento({ codigo: 'smtp_error', intentosActuales: 4 })).toEqual({ accion: 'error', intentos: 5 });
  });
  it.each(['sin_from', 'smtp_off', 'config_pausada'] as const)('%s deja la fila pendiente sin gastar intento', (codigo) => {
    expect(desenlaceTrasIntento({ codigo, intentosActuales: 2 })).toEqual({ accion: 'pendiente_sin_intento' });
  });
  it.each(['excede_tope', 'sin_destinatarios', 'soportes_incompletos', 'ya_enviado', 'sin_usuario_prueba'] as const)(
    '%s se omite sin gastar intento', (codigo) => {
      expect(desenlaceTrasIntento({ codigo, intentosActuales: 1 })).toEqual({ accion: 'omitido' });
    });
  it('el rechazo de tamaño del servidor es error terminal sin gastar intento', () => {
    expect(desenlaceTrasIntento({ codigo: 'smtp_rechazo_tamano', intentosActuales: 1 })).toEqual({ accion: 'error', intentos: 1 });
  });
  it('Q3: bytes que no son del formato declarado → error terminal sin gastar intento', () => {
    expect(desenlaceTrasIntento({ codigo: 'formato_invalido', intentosActuales: 2 })).toEqual({ accion: 'error', intentos: 2 });
  });
});

describe('tope de adjuntos (Q4)', () => {
  it('25 MB en el motor y en el contrato compartido', () => {
    expect(MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES).toBe(25 * 1024 * 1024);
    expect(LIMITES_ENVIO_SOPORTES.maxBytesAdjuntos).toBe(MAX_BYTES_ADJUNTOS_ENVIO_SOPORTES);
  });
});

describe('slots Bogotá (D7)', () => {
  it('reloj compartido: los crons que lo tenían copiado lo re-exportan (mismo valor)', () => {
    const t = new Date('2026-12-10T13:30:00Z');
    expect(relojBogota(t)).toEqual({ dia: '2026-12-10', hora: 8 });
    expect(relojAvisos(t)).toEqual(relojBogota(t));
    expect(relojSoat(t)).toEqual(relojBogota(t));
  });
  it('esHoraDeSlot mira la hora Bogotá, no la del proceso', () => {
    expect(esHoraDeSlot([8, 14], new Date('2026-12-10T13:59:00Z'))).toBe(true); // 08:59 Bogotá
    expect(esHoraDeSlot([8, 14], new Date('2026-12-10T14:00:00Z'))).toBe(false); // 09:00 Bogotá
  });
  it('próximo slot: siguiente hora de la lista, estrictamente posterior a la hora en curso', () => {
    // 08:30 Bogotá con horas [8, 14] → 14:00 Bogotá = 19:00Z
    expect(proximoSlotBogota([8, 14], new Date('2026-12-10T13:30:00Z')).toISOString()).toBe('2026-12-10T19:00:00.000Z');
  });
  it('próximo slot cruza al día siguiente', () => {
    // 15:00 Bogotá con horas [8, 14] → 08:00 Bogotá del día siguiente = 13:00Z
    expect(proximoSlotBogota([14, 8], new Date('2026-12-10T20:00:00Z')).toISOString()).toBe('2026-12-11T13:00:00.000Z');
  });
  it('una sola hora: el mismo slot al día siguiente', () => {
    expect(proximoSlotBogota([8], new Date('2026-12-10T13:10:00Z')).toISOString()).toBe('2026-12-11T13:00:00.000Z');
  });
});
