// Épica #15147 (ADR-0066) — servicio de la configuración GLOBAL con la base simulada: lectura de la fila única, kill-switch por tick,
// `entornoCompleto` (solo booleano; secreto, redirect y llave son del ambiente), upsert idempotente con `audit()` sin secretos.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

const h = vi.hoisted(() => {
  const colas = { select: [] as unknown[] };
  const llamadas = { values: [] as Record<string, unknown>[], conflicto: [] as Record<string, unknown>[] };
  const cadena = (resultado: unknown) => {
    const t: Record<string, unknown> = {};
    for (const m of ['from', 'where', 'limit']) t[m] = () => t;
    t.values = (v: Record<string, unknown>) => { llamadas.values.push(v); return t; };
    t.onConflictDoUpdate = (o: Record<string, unknown>) => { llamadas.conflicto.push(o); return t; };
    t.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultado).then(ok, ko);
    return t;
  };
  const db = {
    select: vi.fn(() => cadena(colas.select.length > 0 ? colas.select.shift() : [])),
    insert: vi.fn(() => cadena([])),
  };
  return { colas, llamadas, db, audit: vi.fn(), llave: vi.fn() };
});

vi.mock('../../../src/db/client.js', () => ({ db: h.db }));
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: h.audit }));
vi.mock('../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.cifrado.js', () => ({ llaveOutlookDisponible: h.llave }));

import { env } from '../../../src/config/env.js';
import {
  entornoCompleto, estadoEntorno, guardarConfigGlobal, ingestaActivaEnBd, leerConfigGlobal, obtenerConfigGlobal,
} from '../../../src/modules/flito-outlook-ingesta/flito-outlook-ingesta.config.js';

const e = env as unknown as Record<string, string | undefined>;
const req = {} as Request;
const AHORA = new Date('2035-03-01T10:00:00.000Z');
const GUID = '0b9f4f0e-6f0a-4a39-9d5c-6f2a8c1b7e11';
const GUID_2 = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const fila = (extra: Record<string, unknown> = {}) => ({
  id: 1, clientId: GUID, tenantId: GUID_2, ingestaActiva: true, updatedAt: AHORA, updatedBy: 7, ...extra,
});
const guardado: Record<string, string | undefined> = {};

beforeEach(() => {
  h.colas.select.length = 0; h.llamadas.values.length = 0; h.llamadas.conflicto.length = 0;
  h.db.select.mockClear(); h.db.insert.mockClear(); h.audit.mockReset(); h.llave.mockReset(); h.llave.mockReturnValue(true);
  for (const k of ['OUTLOOK_CLIENT_SECRET', 'OUTLOOK_REDIRECT_URI']) guardado[k] = e[k];
  e.OUTLOOK_CLIENT_SECRET = 'secreto-prueba-no-real'; e.OUTLOOK_REDIRECT_URI = 'https://api.ejemplo.test/api/flito/outlook/oauth/callback';
});
afterEach(() => { for (const k of Object.keys(guardado)) e[k] = guardado[k]; });

describe('leerConfigGlobal / ingestaActivaEnBd', () => {
  it('sin fila equivale a «nada configurado y apagado»', async () => {
    expect(await leerConfigGlobal()).toEqual({ clientId: null, tenantId: null, ingestaActiva: false, actualizadoEn: null, actualizadoPorId: null });
    expect(await ingestaActivaEnBd()).toBe(false);
  });
  it('lee la fila única', async () => {
    h.colas.select.push([fila()]);
    expect(await leerConfigGlobal()).toEqual({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true, actualizadoEn: AHORA, actualizadoPorId: 7 });
  });
  it('el kill-switch se lee de BD en cada llamada: sigue lo que diga la fila en ese momento', async () => {
    h.colas.select.push([{ activa: false }], [{ activa: true }], [{ activa: false }]);
    expect(await ingestaActivaEnBd()).toBe(false);
    expect(await ingestaActivaEnBd()).toBe(true);
    expect(await ingestaActivaEnBd()).toBe(false);
    expect(h.db.select).toHaveBeenCalledTimes(3);
  });
  it('si la BD falla, lanza (el latido lo traduce a `fallo`)', async () => {
    h.db.select.mockImplementationOnce(() => { throw new Error('connection terminated'); });
    await expect(ingestaActivaEnBd()).rejects.toThrow();
  });
});

describe('entornoCompleto / estadoEntorno (solo booleanos)', () => {
  it('completo solo con secreto, redirect y llave', () => {
    expect(entornoCompleto()).toBe(true);
    e.OUTLOOK_CLIENT_SECRET = undefined; expect(entornoCompleto()).toBe(false);
    e.OUTLOOK_CLIENT_SECRET = 'x'; e.OUTLOOK_REDIRECT_URI = undefined; expect(entornoCompleto()).toBe(false);
    e.OUTLOOK_REDIRECT_URI = 'https://a.test/cb'; h.llave.mockReturnValue(false); expect(entornoCompleto()).toBe(false);
  });
  it('`conectable` exige id y tenant en BD Y el ambiente completo; nunca expone valores', async () => {
    h.colas.select.push([fila({ ingestaActiva: false })]);
    expect(await estadoEntorno()).toEqual({ configurado: true, entornoCompleto: true, ingestaActiva: false, conectable: true });
    h.colas.select.push([fila({ clientId: null, tenantId: null, ingestaActiva: false })]);
    expect(await estadoEntorno()).toMatchObject({ configurado: false, conectable: false });
    h.colas.select.push([fila()]);
    e.OUTLOOK_REDIRECT_URI = undefined;
    const sinRedirect = await estadoEntorno();
    expect(sinRedirect).toMatchObject({ configurado: true, entornoCompleto: false, conectable: false, ingestaActiva: true });
    expect(JSON.stringify(sinRedirect)).not.toContain(GUID);
  });
});

describe('obtenerConfigGlobal', () => {
  it('devuelve id, tenant, interruptor, entorno y cuántas conexiones con autorización hay; sin secretos', async () => {
    h.colas.select.push([fila()], [{ n: 3 }]);
    const dto = await obtenerConfigGlobal();
    expect(dto).toEqual({
      clientId: GUID, tenantId: GUID_2, ingestaActiva: true, entornoCompleto: true, conexionesConAutorizacion: 3,
      actualizadoEn: AHORA.toISOString(), actualizadoPorId: 7,
    });
    expect(JSON.stringify(dto)).not.toContain('secreto-prueba-no-real');
    expect(JSON.stringify(dto)).not.toContain('callback');
  });
});

describe('guardarConfigGlobal', () => {
  it('upsert de la fila única (id 1) con el usuario que edita; devuelve el DTO ya guardado', async () => {
    h.colas.select.push([fila({ clientId: null, tenantId: null, ingestaActiva: false })], [fila()], [{ n: 0 }]);
    const dto = await guardarConfigGlobal({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true }, 7, req);
    expect(h.llamadas.values).toHaveLength(1);
    expect(h.llamadas.values[0]).toMatchObject({ id: 1, clientId: GUID, tenantId: GUID_2, ingestaActiva: true, updatedBy: 7 });
    expect(h.llamadas.conflicto[0]).toHaveProperty('target');
    expect(h.llamadas.conflicto[0].set).toMatchObject({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true, updatedBy: 7 });
    expect(dto).toMatchObject({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true });
  });

  it('`audit()` anota qué cambió, sin valores del id/tenant ni secretos', async () => {
    h.colas.select.push([fila({ clientId: null, tenantId: null, ingestaActiva: false })], [fila()], [{ n: 0 }]);
    await guardarConfigGlobal({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true }, 7, req);
    expect(h.audit).toHaveBeenCalledTimes(1);
    const entrada = h.audit.mock.calls[0][1] as { action: string; resource: string; detail: string };
    expect(entrada).toMatchObject({ action: 'update', resource: 'flito_outlook_config' });
    expect(entrada.detail).toBe('cambió: client_id, tenant_id, ingesta_activa=true');
    expect(JSON.stringify(entrada)).not.toContain(GUID);
    expect(JSON.stringify(entrada)).not.toContain('secreto-prueba-no-real');
  });

  it('repetir el mismo PUT es idempotente: el mismo upsert y «sin cambios» en la auditoría', async () => {
    h.colas.select.push([fila()], [fila()], [{ n: 1 }]);
    await guardarConfigGlobal({ clientId: GUID, tenantId: GUID_2, ingestaActiva: true }, 7, req);
    expect((h.audit.mock.calls[0][1] as { detail: string }).detail).toBe('sin cambios');
  });
});
