// HU #14119 — Contrato HTTP del catálogo de motivos de llegada a FLIT (AC1–AC4, AC6).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { chain } from '../helpers/db.js';
import { testToken } from '../helpers/auth.js';

const { selectMock, insertMock, updateMock, auditMock } = vi.hoisted(() => ({
  selectMock: vi.fn(), insertMock: vi.fn(), updateMock: vi.fn(), auditMock: vi.fn(),
}));

vi.mock('../../src/db/client.js', () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: vi.fn(), transaction: vi.fn(),
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]) },
  getPoolStats: vi.fn().mockResolvedValue({ utilization: 0, total: 0, idle: 0, waiting: 0 }),
}));
vi.mock('../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));
vi.mock('../../src/shared/redis.js', () => ({
  getRedis: () => null, closeRedis: vi.fn().mockResolvedValue(undefined), redisHealthy: vi.fn().mockResolvedValue(false),
}));

beforeEach(() => {
  selectMock.mockReset(); insertMock.mockReset(); updateMock.mockReset();
  auditMock.mockReset().mockResolvedValue(undefined);
});

async function buildApp() {
  const app = express();
  app.use(express.json());
  const { default: router } = await import('../../src/modules/flito-logistica/flito-logistica-motivos.routes.js');
  app.use('/api/flito/logistica/motivos-llegada', router);
  return app;
}
const URL = '/api/flito/logistica/motivos-llegada';
const ID = 'b0000000-0000-4000-8000-000000014119';
const FUNCION = 'logistica.motivos.gestionar';
const adminToken = () => testToken({ sub: 1, role: 'admin', funciones: [FUNCION] });
const sinFuncion = () => testToken({ sub: 2, role: 'auditor' });
const USOS = { usaEnLlegada: true, usaEnViajeAdicional: false, exigeDetalle: false }; // ADR-0065
const fila = { id: ID, nombre: 'Destino lejano (transportadora externa)', activo: true, orden: 20, ...USOS };

describe('POST /motivos-llegada', () => {
  it('AC1: POST válido → 201, auditoría con id/nombre y sin PII', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockReturnValueOnce(chain([fila]));
    const r = await request(await buildApp()).post(URL).set('Authorization', `Bearer ${await adminToken()}`)
      .send({ nombre: 'Destino lejano (transportadora externa)', orden: 20 });
    expect(r.status).toBe(201);
    // Épica #15021 (G6): el DTO dice si el motivo es del sistema (los de la 0363 tienen `clave`; este no).
    expect(r.body).toEqual({ id: ID, nombre: fila.nombre, activo: true, orden: 20, esSistema: false, ...USOS });
    expect(auditMock).toHaveBeenCalledOnce();
    const args = auditMock.mock.calls[0]![1] as { resourceId: string; detail: string };
    expect(args.resourceId).toBe(ID);
    expect(args.detail).toContain(fila.nombre);
    expect(JSON.stringify(args)).not.toMatch(/cedula|cédula|password|token/i);
  });

  it('AC2: mismo nombre distinta capitalización → 409', async () => {
    selectMock.mockReturnValueOnce(chain([{ id: ID }]));
    const r = await request(await buildApp()).post(URL).set('Authorization', `Bearer ${await adminToken()}`)
      .send({ nombre: 'DESTINO LEJANO (TRANSPORTADORA EXTERNA)' });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain('DESTINO LEJANO (TRANSPORTADORA EXTERNA)');
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('AC2: carrera (23505 del índice lower(nombre)) → 409, nunca 500', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    insertMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('dup'), { code: '23505', constraint_name: 'uq_flito_log_motivos_llegada_nombre' });
    });
    const r = await request(await buildApp()).post(URL).set('Authorization', `Bearer ${await adminToken()}`)
      .send({ nombre: 'Otro' });
    expect(r.status).toBe(409);
    expect(r.status).not.toBe(500);
  });
});

describe('ADR-0065 — dónde se usa cada motivo (R23, R27)', () => {
  const ERROR_SIN_USO = { error: 'Marque al menos un lugar donde se usa el motivo.', codigo: 'MOTIVO_SIN_USO' };
  /** Un chain que anota lo que recibe `values()` (INSERT) o `set()` (UPDATE). */
  const anotado = (filas: unknown[]) => {
    const c = chain(filas) as unknown as Record<string, unknown>;
    const datos: Record<string, unknown>[] = [];
    for (const m of ['values', 'set']) c[m] = (d: Record<string, unknown>) => { datos.push(d); return c; };
    return { c, datos };
  };
  const enviar = async (metodo: 'post' | 'patch', url: string, cuerpo: Record<string, unknown>) =>
    request(await buildApp())[metodo](url).set('Authorization', `Bearer ${await adminToken()}`).send(cuerpo);

  it('crear con los usos: se guardan los recibidos; sin ellos, el motivo nace solo para el paso por FLIT', async () => {
    for (const [cuerpo, guardado] of [
      [{ usaEnLlegada: false, usaEnViajeAdicional: true }, { usaEnLlegada: false, usaEnViajeAdicional: true }],
      [{ usaEnLlegada: true, usaEnViajeAdicional: true }, { usaEnLlegada: true, usaEnViajeAdicional: true }],
      [{ usaEnViajeAdicional: true }, { usaEnLlegada: true, usaEnViajeAdicional: true }],
      [{}, { usaEnLlegada: true, usaEnViajeAdicional: false }],
    ] as const) {
      insertMock.mockReset();
      selectMock.mockReturnValueOnce(chain([]));
      const alta = anotado([{ ...fila, ...guardado }]);
      insertMock.mockReturnValueOnce(alta.c);
      const r = await enviar('post', URL, { nombre: 'Segunda entrega', ...cuerpo });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject(guardado);
      expect(alta.datos).toEqual([expect.objectContaining(guardado)]);
    }
  });

  it('sin ningún uso → 422 MOTIVO_SIN_USO y nada se escribe', async () => {
    const alta = await enviar('post', URL, { nombre: 'Sin uso', usaEnLlegada: false });
    expect([alta.status, alta.body]).toEqual([422, ERROR_SIN_USO]);
    const edicion = await enviar('patch', `${URL}/${ID}`, { usaEnLlegada: false, usaEnViajeAdicional: false });
    expect([edicion.status, edicion.body]).toEqual([422, ERROR_SIN_USO]);
    expect(insertMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('quitar el último uso que le queda → lo dice el CHECK de la tabla: 422 MOTIVO_SIN_USO, nunca 500', async () => {
    updateMock.mockImplementationOnce(() => {
      throw Object.assign(new Error('Failed query'), { cause: { code: '23514', constraint_name: 'ck_flito_log_motivos_uso' } });
    });
    const r = await enviar('patch', `${URL}/${ID}`, { usaEnLlegada: false });
    expect([r.status, r.body]).toEqual([422, ERROR_SIN_USO]);
  });

  it('`exigeDetalle` no se edita desde la pantalla: se ignora al crear y al editar', async () => {
    selectMock.mockReturnValueOnce(chain([]));
    const alta = anotado([fila]);
    insertMock.mockReturnValueOnce(alta.c);
    expect((await enviar('post', URL, { nombre: 'Otro más', exigeDetalle: true })).status).toBe(201);
    expect(alta.datos[0]).not.toHaveProperty('exigeDetalle');

    expect((await enviar('patch', `${URL}/${ID}`, { exigeDetalle: true })).status).toBe(422);
    expect(updateMock).not.toHaveBeenCalled();
    const edicion = anotado([{ ...fila, usaEnViajeAdicional: true }]);
    updateMock.mockReturnValueOnce(edicion.c);
    expect((await enviar('patch', `${URL}/${ID}`, { usaEnViajeAdicional: true, exigeDetalle: true })).status).toBe(200);
    expect(edicion.datos[0]).toMatchObject({ usaEnViajeAdicional: true });
    expect(edicion.datos[0]).not.toHaveProperty('exigeDetalle');
  });

  it('un uso que no es booleano → 422 con su campo', async () => {
    const r = await enviar('patch', `${URL}/${ID}`, { usaEnLlegada: 'sí' });
    expect(r.status).toBe(422);
    expect(r.body.campo).toBe('usaEnLlegada');
  });
});

describe('GET /motivos-llegada y PATCH estado', () => {
  it('AC3: desactivar → no aparece en ?soloActivos=true; el listado completo sí lo conserva', async () => {
    const inactivo = { ...fila, activo: false };
    updateMock.mockReturnValueOnce(chain([inactivo]));
    const app = await buildApp();
    const token = await adminToken();
    const patch = await request(app).patch(`${URL}/${ID}/estado`).set('Authorization', `Bearer ${token}`).send({ activo: false });
    expect(patch.status).toBe(200);
    expect(patch.body).toMatchObject({ id: ID, activo: false });

    selectMock.mockReturnValueOnce(chain([]));
    const solo = await request(app).get(`${URL}?soloActivos=true`).set('Authorization', `Bearer ${token}`);
    expect(solo.status).toBe(200);
    expect(solo.body.find((m: { id: string }) => m.id === ID)).toBeUndefined();

    selectMock.mockReturnValueOnce(chain([inactivo]));
    const todos = await request(app).get(URL).set('Authorization', `Bearer ${token}`);
    expect(todos.status).toBe(200);
    expect(todos.body.find((m: { id: string }) => m.id === ID)).toMatchObject({ id: ID, activo: false });
  });
});

describe('AC4: no existe DELETE', () => {
  it('router.stack sin DELETE; request.delete → 404', async () => {
    const { default: router } = await import('../../src/modules/flito-logistica/flito-logistica-motivos.routes.js');
    const conDelete = router.stack.filter((l: { route?: { methods?: { delete?: boolean } } }) => l.route?.methods?.delete);
    expect(conDelete).toHaveLength(0);
    const r = await request(await buildApp()).delete(`${URL}/${ID}`).set('Authorization', `Bearer ${await adminToken()}`);
    expect(r.status).toBe(404);
  });
});

describe('HU #14123 — ?soloActivos=true también lo abre quien registra el viaje', () => {
  const registrar = () => testToken({ sub: 3, role: 'auditor', funciones: ['logistica.traslado.registrar'] });

  it('solo logistica.traslado.registrar: 200 con ?soloActivos=true; 403 sin ese query, con false/TRUE, y en POST/PATCH', async () => {
    const app = await buildApp();
    const token = await registrar();
    selectMock.mockReturnValue(chain([fila]));
    const ok = await request(app).get(`${URL}?soloActivos=true`).set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual([{ id: ID, nombre: fila.nombre, activo: true, orden: 20, esSistema: false, ...USOS }]);

    const sinQuery = await request(app).get(URL).set('Authorization', `Bearer ${token}`);
    expect(sinQuery.status).toBe(403);
    // Épica #15055 (ADR-0063 Q3): la función se llama ahora «Gestionar catálogos de Logística».
    expect(sinQuery.body.error).toContain('«Gestionar catálogos de Logística»');
    expect(sinQuery.body.funcion).toBe(FUNCION);

    const falso = await request(app).get(`${URL}?soloActivos=false`).set('Authorization', `Bearer ${token}`);
    expect(falso.status).toBe(403);
    expect(falso.body.funcion).toBe(FUNCION);

    const mayus = await request(app).get(`${URL}?soloActivos=TRUE`).set('Authorization', `Bearer ${token}`);
    expect(mayus.status).toBe(403);
    expect(mayus.body.funcion).toBe(FUNCION);

    const post = await request(app).post(URL).set('Authorization', `Bearer ${token}`).send({ nombre: 'X' });
    expect(post.status).toBe(403);
    const patch = await request(app).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${token}`).send({ nombre: 'Z' });
    expect(patch.status).toBe(403);
    const estado = await request(app).patch(`${URL}/${ID}/estado`).set('Authorization', `Bearer ${token}`).send({ activo: false });
    expect(estado.status).toBe(403);
  });

  it('sin token, ?soloActivos=true sigue en 401', async () => {
    const r = await request(await buildApp()).get(`${URL}?soloActivos=true`);
    expect(r.status).toBe(401);
  });
});

describe('AC6: sin función → 403', () => {
  it('sin token 401; con token sin la función 403 en GET/POST/PATCH', async () => {
    const app = await buildApp();
    expect((await request(app).get(URL)).status).toBe(401);
    expect((await request(app).post(URL).send({ nombre: 'X' })).status).toBe(401);
    expect((await request(app).get(URL).set('Authorization', `Bearer ${await sinFuncion()}`)).status).toBe(403);
    expect((await request(app).post(URL).set('Authorization', `Bearer ${await sinFuncion()}`).send({ nombre: 'X' })).status).toBe(403);
    expect((await request(app).patch(`${URL}/${ID}`).set('Authorization', `Bearer ${await sinFuncion()}`).send({ nombre: 'Z' })).status).toBe(403);
    expect((await request(app).patch(`${URL}/${ID}/estado`).set('Authorization', `Bearer ${await sinFuncion()}`).send({ activo: false })).status).toBe(403);
  });
});
