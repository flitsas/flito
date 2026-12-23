process.env.TZ = 'UTC';
// Bug #15217 — script de los pendientes anteriores al bug: informe en seco y aplicación de la lista aprobada. La relectura
// (OCR, descarga y cruce) y `aplicar` se mockean: aquí se prueba qué se decide, qué se escribe y qué se imprime.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getTableName } from 'drizzle-orm';
import type { Relectura } from '../../src/modules/flito-comprobantes/flito-comprobantes.relectura.js';
import { createKeyedDb } from '../helpers/keyed-db.js';
import { crearEspia } from '../helpers/espia-drizzle.js';
import { renderizar, ligadoA } from '../helpers/sql-ligado.js';

const kdb = createKeyedDb();
vi.mock('../../src/db/client.js', () => ({ db: kdb.db, getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }) }));
vi.mock('../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn().mockResolvedValue(false) }));
const lineas = vi.hoisted(() => [] as unknown[][]);
vi.mock('../../src/shared/logger.js', () => {
  const anotar = (...a: unknown[]) => { lineas.push(a); };
  const l = { info: anotar, warn: anotar, error: anotar, debug: anotar, fatal: anotar, child: () => l };
  return { loggerFor: () => l, logger: l };
});
const leerDeNuevoMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.relectura.js', async (orig) => ({ ...await orig() as Record<string, unknown>, leerDeNuevo: leerDeNuevoMock }));
const aplicarMock = vi.fn();
vi.mock('../../src/modules/flito-comprobantes/flito-comprobantes.aplicar.js', async (orig) => ({ ...await orig() as Record<string, unknown>, aplicar: aplicarMock }));

const { env } = await import('../../src/config/env.js');
const { ComprobanteError } = await import('../../src/modules/flito-comprobantes/flito-comprobantes.service.js');
const s = await import('../../src/scripts/flito-comprobantes-pendientes.js');
const { auditLogs, flitoComprobantes, users } = await import('../../src/db/schema.js');

const [T_COMP, T_AUD, T_USR] = [flitoComprobantes, auditLogs, users].map((t) => getTableName(t)) as [string, string, string];
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T1 = uuid(901);
const T2 = uuid(902);
const PLACA = 'XYZ987';
const HOY = Date.now();
const hace = (dias: number) => new Date(HOY - dias * 86_400_000 - 1000);
const campo = (valor: string | null, confianza = 0.95) => ({ valor, confianza: valor === null ? 0 : confianza, confiable: valor !== null });

interface Opciones { tramiteId?: string | null; motivo?: string | null; admite?: string; dias?: number; valor?: string; placa?: string; placaLocal?: string | null; fila?: Record<string, unknown> }
const relectura = (id: string, o: Opciones = {}): Relectura => {
  const { tramiteId = T1, motivo = null, admite = 'admite', dias = 10, valor = '90000', placa = PLACA, placaLocal = placa } = o;
  return {
    fila: { id, tramiteId: null, cruce: null, autoEstado: null, detallePendiente: null, conConfirmados: false, createdAt: hace(dias), ...o.fila },
    lectura: {
      extraccion: {
        tipoDocumento: campo('recibo_derecho'), esComprobantePago: campo('true'), concepto: campo('derecho'), placa: campo(placa), vin: campo(null),
        idFlit: campo(null), valorTotal: campo(valor), fechaPago: campo('2026-12-01'), numeroDocumento: campo('R-1'), emisor: campo('EMISOR SINTETICO'),
      },
      tipoDestino: 'recibo_derecho', extraccionDestino: { placa: campo(placa), valorTotal: campo(valor) }, claudeFallo: false,
      evidencia: { v: 1, placas: { claude: placa, local: placaLocal, nombre: null }, claudeInconsistente: false, local: { estado: 'corrida', formato: null, valor: null, valorVerificado: false, esPago: null } },
    },
    cruce: {
      tramiteId, cruce: tramiteId ? 'placa' : null, motivo,
      candidatos: tramiteId ? [{ tramiteId, idFlit: `FLIT-${tramiteId}`, placa, vin: null, admite: { derecho: admite } }] : [],
    },
  } as unknown as Relectura;
};
const LLAVE_NO_CRUZA = { tramiteId: null, motivo: 'llave_no_cruza' };
const SIN_APROBAR = { motivo: 'destino_no_admite', admite: 'estado_no_permitido' };

const espia = crearEspia(kdb);
const pendiente = (n: number, dias = 10, motivoPendiente = 'leido') => ({ id: uuid(n), motivoPendiente, createdAt: hace(dias) });
const relecturas = (porId: Record<string, Relectura | Error>) => leerDeNuevoMock.mockImplementation(async (id: string) => {
  const r = porId[id]!;
  if (r instanceof Error) throw r;
  return r;
});

beforeEach(() => {
  kdb.reset(); espia.reiniciar(); lineas.length = 0;
  leerDeNuevoMock.mockReset(); aplicarMock.mockReset().mockResolvedValue({});
  env.COMPROBANTES_AUTO_APLICAR = '1';
});

describe('clasificar', () => {
  const grupoDe = (o: Opciones) => { const { grupo, razon } = s.clasificar(relectura(uuid(1), o)); return `${grupo}: ${razon}`; };

  it('se aplicaría, espera a su trámite o lo decide una persona', () => {
    expect(grupoDe({})).toBe('aplicar: cumple');
    expect(grupoDe(SIN_APROBAR)).toBe('espera: destino_no_admite');
    expect(grupoDe(LLAVE_NO_CRUZA)).toBe('espera: llave_no_cruza');
    expect(grupoDe({ placaLocal: null })).toBe('no_procede: placa_insuficiente');
  });
  it('no espera lo que no se aplicaría ni con el trámite listo, ni lo que pasó de 60 días', () => {
    expect(grupoDe({ ...LLAVE_NO_CRUZA, placaLocal: null })).toBe('no_procede: placa_insuficiente');
    expect(grupoDe({ ...SIN_APROBAR, placaLocal: 'QWE456' })).toBe('no_procede: placa_contradicen');
    expect(grupoDe({ ...LLAVE_NO_CRUZA, dias: 59 })).toBe('espera: llave_no_cruza');
    expect(grupoDe({ ...LLAVE_NO_CRUZA, dias: 61 })).toBe('no_procede: fuera_de_ventana');
  });
  it('lo que una persona ya decidió no se toca', () => {
    for (const fila of [{ conConfirmados: true }, { cruce: 'manual' }, { autoEstado: 'bloqueado' }]) expect(grupoDe({ fila })).toBe('no_procede: decidido_a_mano');
  });
});

describe('informe en seco', () => {
  it('cero escrituras; solo mira pendientes sin marca; avisa cuántos leerá antes de leerlos', async () => {
    kdb.when.selectOnce(T_COMP, [pendiente(1), pendiente(2)]);
    relecturas({ [uuid(1)]: relectura(uuid(1)), [uuid(2)]: relectura(uuid(2), { tramiteId: T2, placa: 'QWE456', ...SIN_APROBAR }) });
    const avisar = vi.fn();
    const filas = await s.informar({ avisar });
    expect(filas.map((f) => f.grupo)).toEqual(['aplicar', 'espera']);
    expect(avisar).toHaveBeenCalledExactlyOnceWith(2);
    expect(avisar.mock.invocationCallOrder[0]!).toBeLessThan(leerDeNuevoMock.mock.invocationCallOrder[0]!);
    expect([espia.inserts, espia.updates, kdb.delete.mock.calls, aplicarMock.mock.calls]).toEqual([[], [], [], []]);
    const universo = renderizar(espia.condicionesLeidas()[0] as never);
    expect(ligadoA(universo, '"flito_comprobantes"."estado"')).toBe('pendiente');
    expect(universo.sql).toContain('"auto_estado" is null');
  });

  it('con otro recibo igual no procede: entre los releídos (aunque el otro tampoco proceda) o ya guardado', async () => {
    kdb.when.selectOnce(T_COMP, [pendiente(1), pendiente(2)]);
    relecturas({ [uuid(1)]: relectura(uuid(1)), [uuid(2)]: relectura(uuid(2), SIN_APROBAR) });
    expect((await s.informar()).map((f) => `${f.grupo}: ${f.razon}`)).toEqual(Array(2).fill('no_procede: otro_recibo_igual'));

    kdb.when.selectOnce(T_COMP, [pendiente(1), pendiente(2)]);
    relecturas({ [uuid(1)]: relectura(uuid(1)), [uuid(2)]: relectura(uuid(2), { ...LLAVE_NO_CRUZA, placaLocal: null }) });
    expect((await s.informar()).map((f) => f.razon)).toEqual(['otro_recibo_igual', 'placa_insuficiente']);

    kdb.when.selectOnce(T_COMP, [pendiente(1)]).selectOnce(T_COMP, [{ id: uuid(3) }]);
    expect((await s.informar()).map((f) => f.razon)).toEqual(['otro_recibo_igual']);
  });

  it('un documento que no se pudo leer se informa con su código y no detiene a los demás', async () => {
    kdb.when.selectOnce(T_COMP, [pendiente(1), pendiente(2)]);
    relecturas({ [uuid(1)]: new ComprobanteError(503, 'ocr_no_disponible' as never, 'caído'), [uuid(2)]: relectura(uuid(2)) });
    expect((await s.informar()).map((f) => f.razon)).toEqual(['ocr_no_disponible', 'cumple']);
  });

  it('ni el texto, ni la lista, ni los logs llevan placa, emisor o nombre de archivo', async () => {
    kdb.when.selectOnce(T_COMP, [pendiente(1), pendiente(2, 45, 'llave_no_cruza'), pendiente(3, 120), pendiente(4)]);
    relecturas({
      [uuid(1)]: relectura(uuid(1)), [uuid(2)]: relectura(uuid(2), { ...LLAVE_NO_CRUZA, dias: 45, placa: 'QWE456' }), [uuid(3)]: relectura(uuid(3), { ...LLAVE_NO_CRUZA, dias: 120, placa: 'ABC123' }),
      [uuid(4)]: new Error(`recibo ${PLACA}.pdf`),
    });
    const filas = await s.informar();
    const lista = s.contenidoLista(filas);
    const texto = s.formatearInforme(filas).join('\n');
    for (const salida of [texto, lista.texto, JSON.stringify(lineas)]) {
      for (const dato of [PLACA, 'QWE456', 'ABC123', 'EMISOR SINTETICO', '.pdf']) expect(salida).not.toContain(dato);
    }
    expect(Object.keys(JSON.parse(lista.texto).filas[0])).toEqual(['id', 'grupo', 'tramiteId', 'concepto', 'valor']);
    expect(texto).toContain('Pendientes anteriores al Bug #15217: 4');
    expect(texto).toContain('leido → se_aplicaria (cumple): 1 por $ 90.000');
    expect(texto).toContain('llave_no_cruza → en_espera (llave_no_cruza): 1');
    expect(texto).toContain('derecho · en_espera: 1 por $ 90.000');
    for (const rango of ['≤30 días · se_aplicaria: 1', '31-90 días · en_espera: 1', '>90 días · no_procede: 1']) expect(texto).toContain(rango);
  });
});

describe('aplicar la lista aprobada', () => {
  const listaDe = (...filas: Partial<import('../../src/scripts/flito-comprobantes-pendientes.js').FilaLista>[]) => {
    const completas = filas.map((f) => ({ id: uuid(1), grupo: 'aplicar' as const, tramiteId: T1, concepto: 'derecho' as const, valor: '90000', ...f }));
    return { lista: JSON.stringify({ huella: s.huellaDe(completas), filas: completas }), huella: s.huellaDe(completas) };
  };
  const cero = { aplicado: 0, habilitado: 0, cambio_el_resultado: 0, omitido: 0, fallido: 0 };
  const AMBOS = ['aplicar', 'espera'] as const;
  const conAutor = () => kdb.when.select(T_USR, [{ id: 9, username: 'autoriza', role: 'financiera', active: true }]).update(T_COMP, [{ id: uuid(1) }]);
  const vigente = () => kdb.when.selectOnce(T_COMP, [{ id: uuid(1) }]);

  it('huella distinta, lista alterada o usuario inactivo: aborta sin leer ni escribir', async () => {
    const { lista, huella } = listaDe({});
    kdb.when.select(T_USR, [{ id: 9, username: 'autoriza', role: 'financiera', active: false }]);
    await expect(s.aplicarLista({ lista, huella: 'otra', grupos: AMBOS, usuarioId: 9 })).rejects.toThrow('La huella no corresponde');
    await expect(s.aplicarLista({ lista: lista.replace('90000', '99000'), huella, grupos: AMBOS, usuarioId: 9 })).rejects.toThrow('La huella no corresponde');
    await expect(s.aplicarLista({ lista, huella, grupos: AMBOS, usuarioId: 9 })).rejects.toThrow('usuario activo');
    expect(leerDeNuevoMock).not.toHaveBeenCalled();
    expect(espia.updates).toEqual([]);
  });

  it('`aplicar`: guarda la lectura sin habilitar, aplica como automático y la auditoría nombra a quien autorizó', async () => {
    conAutor(); vigente();
    relecturas({ [uuid(1)]: relectura(uuid(1)) });
    expect(await s.aplicarLista({ ...listaDe({}), grupos: ['aplicar'], usuarioId: 9 })).toEqual({ ...cero, aplicado: 1 });
    expect(espia.updatesEn(T_COMP)).toHaveLength(1);
    expect(espia.updatesEn(T_COMP)[0]!.datos).not.toHaveProperty('autoEstado');
    expect(kdb.update.mock.invocationCallOrder[0]!).toBeLessThan(aplicarMock.mock.invocationCallOrder[0]!);
    expect(aplicarMock).toHaveBeenCalledExactlyOnceWith(uuid(1), { tramiteId: T1, concepto: 'derecho', esPago: true, campos: {} }, { userId: 9, username: 'autoriza', role: 'financiera' }, { automatico: true });
    const audit = espia.insertsEn(T_AUD)[0]!.datos;
    expect(audit).toMatchObject({ userId: 9, userEmail: 'autoriza', resourceId: uuid(1) });
    expect(audit.detail).toContain('autorizó el usuario 9');
    expect(audit.detail).not.toContain(PLACA);
  });

  it('`espera`: guarda la lectura y habilita, solo si seguía sin marca; no aplica', async () => {
    conAutor(); vigente();
    relecturas({ [uuid(1)]: relectura(uuid(1), LLAVE_NO_CRUZA) });
    expect(await s.aplicarLista({ ...listaDe({ grupo: 'espera', tramiteId: null }), grupos: AMBOS, usuarioId: 9 })).toEqual({ ...cero, habilitado: 1 });
    const [u] = espia.updatesEn(T_COMP);
    expect(u!.datos).toMatchObject({ autoEstado: 'habilitado', motivoPendiente: 'llave_no_cruza' });
    expect(renderizar(u!.condiciones[0] as never).sql).toContain('"auto_estado" is null');
    expect(aplicarMock).not.toHaveBeenCalled();
    expect(espia.insertsEn(T_AUD)).toHaveLength(1);
  });

  it.each<[string, Opciones]>([['trámite', { tramiteId: T2 }], ['valor', { valor: '91000' }], ['grupo', SIN_APROBAR]])(
    'si al releer cambió el %s, la fila queda intacta y se cuenta', async (_q, cambio) => {
      conAutor(); vigente();
      relecturas({ [uuid(1)]: relectura(uuid(1), cambio) });
      expect(await s.aplicarLista({ ...listaDe({}), grupos: AMBOS, usuarioId: 9 })).toEqual({ ...cero, cambio_el_resultado: 1 });
      expect([espia.updates, espia.inserts, aplicarMock.mock.calls]).toEqual([[], [], []]);
    });

  it('repetir no duplica: lo ya resuelto o habilitado se omite antes de gastar OCR', async () => {
    conAutor();
    expect(await s.aplicarLista({ ...listaDe({}), grupos: AMBOS, usuarioId: 9 })).toEqual({ ...cero, omitido: 1 });
    expect(leerDeNuevoMock).not.toHaveBeenCalled();
    const q = renderizar(espia.condicionesLeidas().at(-1) as never);
    expect(ligadoA(q, '"flito_comprobantes"."estado"')).toBe('pendiente');
    expect(q.sql).toContain('"auto_estado" is null');
  });

  it('solo los grupos pedidos, y un fallo no detiene a la siguiente', async () => {
    conAutor(); vigente(); kdb.when.selectOnce(T_COMP, []); vigente(); // vigente 1 · choque 1 · vigente 2
    relecturas({ [uuid(1)]: relectura(uuid(1)), [uuid(2)]: relectura(uuid(2), { tramiteId: T2 }) });
    aplicarMock.mockRejectedValueOnce(new Error(`placa ${PLACA}`));
    const filas = listaDe({}, { id: uuid(2), tramiteId: T2 }, { id: uuid(3), grupo: 'espera' }, { id: uuid(4), grupo: 'no_procede' });
    expect(await s.aplicarLista({ ...filas, grupos: ['aplicar'], usuarioId: 9 })).toEqual({ ...cero, fallido: 1, aplicado: 1 });
    expect(leerDeNuevoMock.mock.calls.map(([id]) => id)).toEqual([uuid(1), uuid(2)]);
    expect(JSON.stringify(lineas)).not.toContain(PLACA);
  });
});

describe('argumentos', () => {
  it('en seco por defecto; aplicar exige todo y no admite `no_procede`', () => {
    expect(s.leerArgumentos(['--salida=/tmp/l.json', '--limite=5'])).toEqual({ modo: 'informe', salida: '/tmp/l.json', limite: 5 });
    expect(s.leerArgumentos(['--aplicar', '--lista=l', '--huella=h', '--grupos=aplicar,espera', '--usuario=9']))
      .toEqual({ modo: 'aplicar', lista: 'l', huella: 'h', grupos: ['aplicar', 'espera'], usuarioId: 9 });
    for (const malo of [[], ['--salida=x', '--limite=0'], ['--aplicar', '--lista=l', '--huella=h', '--grupos=aplicar'],
      ['--aplicar', '--lista=l', '--huella=h', '--usuario=9'], ['--aplicar', '--lista=l', '--huella=h', '--usuario=9', '--grupos=no_procede']]) {
      expect(() => s.leerArgumentos(malo), malo.join(' ')).toThrow(s.ErrorDeUso);
    }
  });
});
