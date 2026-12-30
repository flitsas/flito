// Épica #15147 (ADR-0066) — servicio de la conexión Outlook con la base simulada: desconectar borra el cifrado y es
// idempotente, el callback conecta al usuario del `state` (cifrando el token) y nunca lanza, editar valida existencia,
// los remitentes tocan solo la diferencia y el listado admin deja registro PII y no expone secretos.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  const colas = { select: [] as unknown[], update: [] as unknown[], insert: [] as unknown[] };
  const llamadas = {
    set: [] as Record<string, unknown>[], values: [] as unknown[], deleted: 0,
  };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'innerJoin', 'orderBy', 'limit', 'offset', 'returning', 'onConflictDoUpdate']) t[m] = () => t;
    t.set = (v: Record<string, unknown>) => { llamadas.set.push(v); return t; };
    t.values = (v: unknown) => { llamadas.values.push(v); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultado).then(ok, ko);
    return t;
  };
  const sacar = (cola: unknown[]) => cadena(cola.length > 0 ? cola.shift() : []);
  const tx = { select: vi.fn(() => sacar(colas.select)), insert: vi.fn(() => sacar(colas.insert)), delete: vi.fn(() => { llamadas.deleted++; return cadena([]); }) };
  const db = {
    select: vi.fn(() => sacar(colas.select)),
    update: vi.fn(() => sacar(colas.update)),
    insert: vi.fn(() => sacar(colas.insert)),
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { colas, llamadas, db, tx, audit: vi.fn(), pii: vi.fn(), oauth: { consumir: vi.fn(), cambiar: vi.fn(), buzon: vi.fn(), config: vi.fn() } };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/shared/pii-audit.js', () => ({ logPiiAccess: h.pii }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.oauth.js', () => ({
  configOutlook: h.oauth.config, consumirState: h.oauth.consumir, crearBoleto: vi.fn(), atarNavegador: vi.fn(), intercambiarCodigo: h.oauth.cambiar, leerBuzonUpn: h.oauth.buzon,
  crearUrlAutorizacion: vi.fn(),
}));

import { env } from '../../../src/config/env.js';
import {
  OutlookConexionNoEncontradaError, OutlookIntercambioError, OutlookNoConfiguradoError, OutlookRemitenteInvalidoError,
  OutlookStateInvalidoError,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.errors.js';
import {
  desconectarPropia, editarConexionPropia, guardarRemitentesAjenos, guardarRemitentesPropios, itemHistorialOutlook, listarConexionesAdmin,
  obtenerConexionPropia, procesarCallback, resultadoCorreoOutlook,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.service.js';

const LLAVE = '9e2b4d6f8a0c1e3a5b7d9f1c3e5a7b9d0f2c4e6a8b1d3f5c7e9a0b2d4f6c8e1a';
const req = {} as Request;
const AHORA = new Date('2035-03-01T10:00:00.000Z');
const CONEXION_ID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const fila = (extra: Record<string, unknown> = {}) => ({
  id: CONEXION_ID, usuarioId: 41, estado: 'activa', mailboxUpn: 'ana@empresa.com', intervaloMinutos: 15,
  historicoDesde: AHORA, lastPollAt: null, lastErrorCode: null, conectadoEn: AHORA, actualizadoEn: AHORA,
  refreshCipher: Buffer.from('cifrado-secreto'), refreshIv: Buffer.alloc(12), refreshTag: Buffer.alloc(16), refreshKeyVersion: 1, aadNonce: 'nonce-secreto',
  ...extra,
});

beforeEach(() => {
  h.colas.select.length = 0; h.colas.update.length = 0; h.colas.insert.length = 0;
  h.llamadas.set.length = 0; h.llamadas.values.length = 0; h.llamadas.deleted = 0;
  for (const f of [h.audit, h.pii, h.oauth.consumir, h.oauth.cambiar, h.oauth.buzon, h.oauth.config, h.db.select, h.db.update, h.db.insert, h.db.transaction]) f.mockClear();
  (env as unknown as Record<string, string>).OUTLOOK_ENC_KEY = LLAVE;
  h.oauth.config.mockReturnValue({});
});

describe('obtenerConexionPropia', () => {
  it('sin conexión → null; con conexión, el DTO nunca lleva el paquete cifrado ni el nonce', async () => {
    expect(await obtenerConexionPropia(41)).toBeNull();
    h.colas.select.push([fila()]);
    const dto = await obtenerConexionPropia(41);
    expect(dto).toMatchObject({ id: CONEXION_ID, estado: 'activa', mailbox: 'ana@empresa.com', intervaloMinutos: 15 });
    const texto = JSON.stringify(dto);
    for (const prohibido of ['refresh', 'cipher', 'aadNonce', 'nonce-secreto', 'cifrado-secreto']) expect(texto).not.toContain(prohibido);
  });

  it('una conexión desconectada no expone buzón', async () => {
    h.colas.select.push([fila({ estado: 'desconectada', mailboxUpn: 'residuo@empresa.com' })]);
    expect((await obtenerConexionPropia(41))?.mailbox).toBeNull();
  });
});

describe('desconectarPropia', () => {
  it('anula el token cifrado, el buzón y la marca de lectura, y deja la conexión desconectada', async () => {
    h.colas.update.push([{ id: CONEXION_ID }]);
    await desconectarPropia(41, req);
    const set = h.llamadas.set[0];
    expect(set).toMatchObject({
      estado: 'desconectada', mailboxUpn: null, refreshCipher: null, refreshIv: null, refreshTag: null,
      refreshKeyVersion: null, aadNonce: null, lastPollAt: null, historicoDesde: null,
    });
    expect(h.audit).toHaveBeenCalledOnce();
  });

  it('es idempotente: sin conexión no falla ni audita', async () => {
    h.colas.update.push([]);
    await expect(desconectarPropia(41, req)).resolves.toBeUndefined();
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('editarConexionPropia', () => {
  it('cambia la frecuencia y audita; la respuesta es el DTO', async () => {
    h.colas.update.push([fila({ intervaloMinutos: 30 })]);
    const dto = await editarConexionPropia(41, { intervaloMinutos: 30 }, req);
    expect(h.llamadas.set[0]).toMatchObject({ intervaloMinutos: 30 });
    expect(dto.intervaloMinutos).toBe(30);
    expect(h.audit).toHaveBeenCalledOnce();
  });
  it('sin conexión → 404 de dominio', async () => {
    h.colas.update.push([]);
    await expect(editarConexionPropia(41, { intervaloMinutos: 30 }, req)).rejects.toBeInstanceOf(OutlookConexionNoEncontradaError);
  });
});

describe('procesarCallback', () => {
  const preparar = () => {
    h.oauth.consumir.mockResolvedValue({ userId: 41, verificador: 'v'.repeat(43) });
    h.oauth.cambiar.mockResolvedValue({ accessToken: 'AT-secreto', refreshToken: 'RT-secreto' });
    h.oauth.buzon.mockResolvedValue('ana@empresa.com');
    h.colas.select.push([{ active: true }]);
  };

  it('conecta al usuario del state (no al de ninguna sesión), con el token cifrado y sin guardarlo en claro', async () => {
    preparar();
    expect(await procesarCallback({ code: 'cod', state: 's' }, 'n')).toEqual({ ok: true });
    expect(h.oauth.cambiar).toHaveBeenCalledWith('cod', 'v'.repeat(43));
    const v = h.llamadas.values[0] as Record<string, unknown>;
    expect(v).toMatchObject({ usuarioId: 41, estado: 'activa', mailboxUpn: 'ana@empresa.com', refreshKeyVersion: 1 });
    expect(Buffer.isBuffer(v.refreshCipher)).toBe(true);
    expect(JSON.stringify(v)).not.toContain('RT-secreto');
    expect((v.refreshCipher as Buffer).toString('utf8')).not.toContain('RT-secreto');
    expect((v.historicoDesde as Date).getTime()).toBeLessThan(Date.now() - 6 * 24 * 3600 * 1000);
  });

  it('state inválido/expirado → state_invalido, sin llamar a Entra', async () => {
    h.oauth.consumir.mockRejectedValue(new OutlookStateInvalidoError());
    expect(await procesarCallback({ code: 'c', state: 'x' }, 'n')).toEqual({ ok: false, codigo: 'state_invalido' });
    expect(h.oauth.cambiar).not.toHaveBeenCalled();
  });

  it('el usuario negó el consentimiento → acceso_denegado, sin intercambiar nada', async () => {
    h.oauth.consumir.mockResolvedValue({ userId: 41, verificador: 'v' });
    expect(await procesarCallback({ error: 'access_denied', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'acceso_denegado' });
    expect(h.oauth.cambiar).not.toHaveBeenCalled();
  });

  it('sin code → intercambio_fallido; usuario inactivo → state_invalido', async () => {
    h.oauth.consumir.mockResolvedValue({ userId: 41, verificador: 'v' });
    expect(await procesarCallback({ state: 's' }, 'n')).toEqual({ ok: false, codigo: 'intercambio_fallido' });
    h.colas.select.push([{ active: false }]);
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'state_invalido' });
    expect(h.oauth.cambiar).not.toHaveBeenCalled();
  });

  it('mapea los fallos de Entra a su código corto y nunca lanza', async () => {
    preparar();
    h.oauth.cambiar.mockRejectedValue(new OutlookIntercambioError('sin_refresh'));
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'sin_refresh' });
    h.colas.select.push([{ active: true }]);
    h.oauth.cambiar.mockResolvedValue({ accessToken: 'a', refreshToken: 'r' });
    h.oauth.buzon.mockRejectedValue(new OutlookIntercambioError('buzon_ilegible'));
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'buzon_ilegible' });
    h.oauth.config.mockImplementation(() => { throw new OutlookNoConfiguradoError(); });
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'no_configurado' });
    h.oauth.config.mockReturnValue({});
    h.oauth.consumir.mockRejectedValue(new Error('boom con datos'));
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'intercambio_fallido' });
  });

  it('sin llave de cifrado no guarda nada: no_configurado', async () => {
    preparar();
    (env as unknown as Record<string, string | undefined>).OUTLOOK_ENC_KEY = undefined;
    expect(await procesarCallback({ code: 'c', state: 's' }, 'n')).toEqual({ ok: false, codigo: 'no_configurado' });
    expect(h.db.insert).not.toHaveBeenCalled();
  });
});

describe('remitentes propios', () => {
  it('sin conexión → 404 de dominio; patrones inválidos → error con índices ANTES de tocar la base', async () => {
    await expect(guardarRemitentesPropios(41, ['ana@empresa.com'], req)).rejects.toBeInstanceOf(OutlookConexionNoEncontradaError);
    h.db.select.mockClear();
    const err = await guardarRemitentesPropios(41, ['ok@empresa.com', 'no-es-correo', '@@'], req).catch((x: unknown) => x);
    expect(err).toBeInstanceOf(OutlookRemitenteInvalidoError);
    expect((err as OutlookRemitenteInvalidoError).indices).toEqual([1, 2]);
    expect(h.db.select).not.toHaveBeenCalled();
  });

  it('normaliza, deduplica y solo inserta/borra la diferencia', async () => {
    h.colas.select.push([fila()]);                                           // filaPropia
    h.colas.select.push([{ patron: 'viejo@empresa.com' }, { patron: '@aliado.com' }]); // existentes (tx)
    h.colas.select.push([{ id: 'r1', patron: '@aliado.com', creadoEn: AHORA }, { id: 'r2', patron: 'nuevo@empresa.com', creadoEn: AHORA }]);
    const lista = await guardarRemitentesPropios(41, ['  NUEVO@Empresa.com', 'nuevo@empresa.com', '@aliado.com'], req);
    expect(h.llamadas.deleted).toBe(1);
    expect(h.llamadas.values).toEqual([[{ conexionId: CONEXION_ID, patron: 'nuevo@empresa.com', creadoPorId: 41 }]]);
    expect(lista.map((r) => r.patron)).toEqual(['@aliado.com', 'nuevo@empresa.com']);
    expect(h.audit).toHaveBeenCalledOnce();
  });

  it('repetir el mismo PUT no inserta ni borra nada', async () => {
    h.colas.select.push([fila()]);
    h.colas.select.push([{ patron: 'a@empresa.com' }]);
    h.colas.select.push([{ id: 'r1', patron: 'a@empresa.com', creadoEn: AHORA }]);
    await guardarRemitentesPropios(41, ['a@empresa.com'], req);
    expect(h.llamadas.deleted).toBe(0);
    expect(h.llamadas.values).toEqual([]);
  });

  it('más de 100 patrones distintos → error de dominio', async () => {
    const muchos = Array.from({ length: 101 }, (_, i) => `u${i}@empresa.com`);
    await expect(guardarRemitentesPropios(41, muchos, req)).rejects.toBeInstanceOf(OutlookRemitenteInvalidoError);
  });
});

describe('administración', () => {
  it('lista paginada: sin secretos, con registro PII y total numérico', async () => {
    h.colas.select.push([{ total: 3 }]);
    h.colas.select.push([{ c: fila(), nombre: 'Ana Pérez' }]);
    h.colas.select.push([{ id: 'r1', conexionId: CONEXION_ID, patron: '@aliado.com', creadoEn: AHORA }]);
    const r = await listarConexionesAdmin(50, 0, req);
    expect(r).toMatchObject({ total: 3, limite: 50, desde: 0 });
    expect(r.conexiones[0]).toMatchObject({ usuarioId: 41, usuarioNombre: 'Ana Pérez' });
    expect(r.conexiones[0].remitentes.map((x) => x.patron)).toEqual(['@aliado.com']);
    const texto = JSON.stringify(r);
    for (const prohibido of ['refresh', 'cipher', 'nonce']) expect(texto).not.toContain(prohibido);
    expect(h.pii).toHaveBeenCalledWith(req, expect.objectContaining({ resourceTipo: 'flito_outlook_conexiones', accion: 'read' }));
  });

  it('página vacía: no consulta remitentes y también registra el acceso', async () => {
    h.colas.select.push([{ total: 0 }]);
    h.colas.select.push([]);
    const r = await listarConexionesAdmin(50, 100, req);
    expect(r.conexiones).toEqual([]);
    expect(h.db.select).toHaveBeenCalledTimes(2);
    expect(h.pii).toHaveBeenCalledOnce();
  });

  it('editar remitentes de otra conexión inexistente → 404 de dominio, sin tocar nada', async () => {
    h.colas.select.push([]);
    await expect(guardarRemitentesAjenos(CONEXION_ID, ['a@empresa.com'], 1, req)).rejects.toBeInstanceOf(OutlookConexionNoEncontradaError);
    expect(h.db.transaction).not.toHaveBeenCalled();
  });

  it('editar remitentes ajenos registra al actor como creador, deja PII y auditoría', async () => {
    h.colas.select.push([{ id: CONEXION_ID }]);
    h.colas.select.push([]);
    h.colas.select.push([{ id: 'r1', patron: 'a@empresa.com', creadoEn: AHORA }]);
    const lista = await guardarRemitentesAjenos(CONEXION_ID, ['a@empresa.com'], 9, req);
    expect(h.llamadas.values).toEqual([[{ conexionId: CONEXION_ID, patron: 'a@empresa.com', creadoPorId: 9 }]]);
    expect(lista).toHaveLength(1);
    expect(h.pii).toHaveBeenCalledOnce();
    expect(h.audit).toHaveBeenCalledOnce();
  });
});

describe('historial: resultado por correo (RN-OUT-9, 0392)', () => {
  const filaH = (extra: Record<string, unknown>) => ({
    mensajeId: 'AAMk-1', fecha: AHORA, remitente: ' ana@empresa.com ', asunto: 'SOAT', pdfs: 2, rechazados: 0, motivos: null, ...extra,
  });

  it('resultadoCorreoOutlook: sin rechazos → cargado; todos → rechazado; mezcla → parcial', () => {
    expect(resultadoCorreoOutlook(3, 0)).toBe('cargado');
    expect(resultadoCorreoOutlook(2, 2)).toBe('rechazado');
    expect(resultadoCorreoOutlook(2, 1)).toBe('parcial');
  });

  it('itemHistorialOutlook: cargado sin motivos; rechazado y parcial con sus motivos distintos y ordenados; pdfs es el total', () => {
    expect(itemHistorialOutlook(filaH({}))).toEqual({
      mensajeId: 'AAMk-1', fecha: AHORA.toISOString(), remitente: 'ana@empresa.com', asunto: 'SOAT', pdfs: 2, resultado: 'cargado', motivos: [],
    });
    expect(itemHistorialOutlook(filaH({ rechazados: 2, motivos: ['No es un PDF válido', 'El archivo está dañado o cifrado', 'No es un PDF válido'] })))
      .toMatchObject({ pdfs: 2, resultado: 'rechazado', motivos: ['El archivo está dañado o cifrado', 'No es un PDF válido'] });
    expect(itemHistorialOutlook(filaH({ pdfs: '3', rechazados: '1', motivos: '["El archivo está dañado o cifrado"]' })))
      .toMatchObject({ pdfs: 3, resultado: 'parcial', motivos: ['El archivo está dañado o cifrado'] });
  });
});
