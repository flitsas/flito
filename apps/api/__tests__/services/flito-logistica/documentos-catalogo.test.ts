// Épica #15055, B1a (ADR-0063 rev. 2) — Catálogo de documentos que se recogen: `/api/flito/logistica/documentos-recogida`.
//   · Sin función o con enlace: 403; cuerpo inválido (o con `clave`): 422. No tocan la base.
//   · Contra PostgreSQL de verdad, en una transacción con ROLLBACK (se SALTA sin TEST_DATABASE_URL): CRUD, clave generada
//     por el servidor, 409 del sistema, invariante «al menos uno activo y por defecto», desactivar quita la marca y
//     `documentosAbiertos`.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const { auditMock } = vi.hoisted(() => ({ auditMock: vi.fn() }));
vi.mock('../../../src/shared/redis.js', () => ({ getRedis: () => null, closeRedis: vi.fn(), redisHealthy: vi.fn() }));
vi.mock('../../../src/db/client.js', async () => (await import('../../helpers/recogida-mundo.js')).clienteDbDePrueba);
vi.mock('../../../src/shared/middleware/audit.js', () => ({ audit: auditMock }));

const { HAY_BASE, conMundo, documento, sello, tramite } = await import('../../helpers/recogida-mundo.js');
const { testToken } = await import('../../helpers/auth.js');
const { claveDesdeNombre } = await import('../../../src/modules/flito-logistica/flito-logistica-documentos-catalogo.service.js');
const { default: router } = await import('../../../src/modules/flito-logistica/flito-logistica-documentos-catalogo.routes.js');

const URL = '/api/flito/logistica/documentos-recogida';
const FUNCION = 'logistica.motivos.gestionar';
const ID = 'b0000000-0000-4000-8000-000000015055';
const app = express();
app.use(express.json());
app.use(URL, router);
const conFuncion = async () => `Bearer ${await testToken({ sub: 1, role: 'admin', funciones: [FUNCION] })}`;
const sinFuncion = async () => `Bearer ${await testToken({ sub: 2, role: 'auditor' })}`;
const proveedor = async () => `Bearer ${await testToken({ sub: 3, role: 'x' as never, tipoEnlace: 'proveedor', funciones: [FUNCION] })}`;

beforeEach(() => { auditMock.mockReset().mockResolvedValue(undefined); });

describe('documentos que se recogen — guardas y validación (sin base)', () => {
  it('sin token 401; sin la función 403 en las cuatro rutas; un usuario de proveedor tampoco entra', async () => {
    expect((await request(app).get(URL)).status).toBe(401);
    const auth = await sinFuncion();
    expect((await request(app).get(URL).set('Authorization', auth)).status).toBe(403);
    expect((await request(app).post(URL).set('Authorization', auth).send({ nombre: 'SOAT' })).status).toBe(403);
    expect((await request(app).patch(`${URL}/${ID}`).set('Authorization', auth).send({ orden: 1 })).status).toBe(403);
    expect((await request(app).patch(`${URL}/${ID}/estado`).set('Authorization', auth).send({ activo: false })).status).toBe(403);
    expect((await request(app).get(URL).set('Authorization', await proveedor())).status).toBe(403);
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('422: nombre vacío o de más de 120, la `clave` la pone el servidor (cuerpo estricto), PATCH vacío, id no uuid, activo no booleano', async () => {
    const auth = await conFuncion();
    const vacio = await request(app).post(URL).set('Authorization', auth).send({ nombre: '   ' });
    expect(vacio.status).toBe(422);
    expect(vacio.body).toMatchObject({ error: 'El nombre es obligatorio', campo: 'nombre' });
    expect((await request(app).post(URL).set('Authorization', auth).send({ nombre: 'x'.repeat(121) })).status).toBe(422);
    expect((await request(app).post(URL).set('Authorization', auth).send({ nombre: 'SOAT', clave: 'soat' })).status).toBe(422);
    expect((await request(app).post(URL).set('Authorization', auth).send({ nombre: 'SOAT', orden: 1.5 })).status).toBe(422);
    const sinDatos = await request(app).patch(`${URL}/${ID}`).set('Authorization', auth).send({});
    expect(sinDatos.status).toBe(422);
    expect(sinDatos.body.error).toBe('No hay datos para actualizar');
    expect((await request(app).patch(`${URL}/no-es-uuid`).set('Authorization', auth).send({ orden: 1 })).status).toBe(422);
    expect((await request(app).patch(`${URL}/${ID}/estado`).set('Authorization', auth).send({ activo: 'no' })).status).toBe(422);
    expect(auditMock).not.toHaveBeenCalled();
  });

  it('la clave sale del nombre: minúsculas, sin tildes ni signos, `[a-z0-9_]`, hasta 36', () => {
    expect(claveDesdeNombre('Tarjeta de operación')).toBe('tarjeta_de_operacion');
    expect(claveDesdeNombre('  SOAT (póliza) / 2026  ')).toBe('soat_poliza_2026');
    expect(claveDesdeNombre('¿?')).toBe('documento');
    expect(claveDesdeNombre('a'.repeat(50))).toHaveLength(36);
  });
});

describe.skipIf(!HAY_BASE)('documentos que se recogen — contra la base', () => {
  it('GET: semillas de la 0369 (LT por defecto y placa no), del sistema, por `orden`; `?soloActivos=true` filtra', async () => {
    await conMundo(async (m) => {
      await m.tx`INSERT INTO flito_logistica_documentos_catalogo (clave, nombre, activo, orden) VALUES (${`apagado_${sello()}`}, ${`Apagado ${sello()}`}, false, 15)`;
      const auth = await conFuncion();
      const r = await request(app).get(URL).set('Authorization', auth).expect(200);
      expect(r.headers['cache-control']).toBe('no-store');
      const lt = r.body.find((d: { clave: string }) => d.clave === 'licencia_transito');
      const pl = r.body.find((d: { clave: string }) => d.clave === 'placa');
      expect(lt).toMatchObject({ nombre: 'Licencia de tránsito', activo: true, porDefecto: true, esSistema: true, orden: 10 });
      expect(pl).toMatchObject({ nombre: 'Placa', activo: true, porDefecto: false, esSistema: true, orden: 20 });
      expect(typeof lt.actualizadoEn).toBe('string');
      const ordenes = r.body.map((d: { orden: number }) => d.orden);
      expect(ordenes).toEqual([...ordenes].sort((a, b) => a - b));
      const activos = await request(app).get(`${URL}?soloActivos=true`).set('Authorization', auth).expect(200);
      expect(activos.body.every((d: { activo: boolean }) => d.activo)).toBe(true);
      expect(activos.body.length).toBe(r.body.length - 1);
    });
  });

  it('POST: 201 con la clave generada (sufijo si choca), auditado; nombre repetido sin importar mayúsculas → 409', async () => {
    await conMundo(async (m) => {
      const auth = await conFuncion();
      const nombre = `Tarjeta de operación ${sello()}`;
      const r = await request(app).post(URL).set('Authorization', auth).send({ nombre, orden: 30, porDefecto: true }).expect(201);
      expect(r.body).toMatchObject({ nombre, orden: 30, porDefecto: true, activo: true, esSistema: false, clave: claveDesdeNombre(nombre) });
      expect(auditMock).toHaveBeenCalledOnce();
      expect(auditMock.mock.calls[0]![1]).toMatchObject({ action: 'create', resource: 'flito_logistica_documento_catalogo', resourceId: r.body.id });

      const dup = await request(app).post(URL).set('Authorization', auth).send({ nombre: nombre.toUpperCase() });
      expect(dup.status).toBe(409);
      expect(dup.body.codigo).toBe('DOCUMENTO_RECOGIDA_DUPLICADO');

      // Otro nombre que da la misma clave: sufijo `_2`.
      const otro = await request(app).post(URL).set('Authorization', auth).send({ nombre: `${nombre}!` }).expect(201);
      expect(otro.body.clave).toBe(`${claveDesdeNombre(nombre)}_2`);
      const [fila] = await m.tx`SELECT creado_por_id FROM flito_logistica_documentos_catalogo WHERE id = ${otro.body.id}`;
      expect(fila!.creado_por_id).toBe(1);
    });
  });

  it('PATCH: LT y placa no se renombran (409), su orden sí; una de Operaciones se renombra; 404 si no existe', async () => {
    await conMundo(async (m) => {
      const auth = await conFuncion();
      const [lt] = await m.tx`SELECT id, nombre FROM flito_logistica_documentos_catalogo WHERE clave = 'licencia_transito'`;
      const renombrar = await request(app).patch(`${URL}/${lt!.id}`).set('Authorization', auth).send({ nombre: 'Licencia' });
      expect(renombrar.status).toBe(409);
      expect(renombrar.body.codigo).toBe('DOCUMENTO_RECOGIDA_DEL_SISTEMA');
      await request(app).patch(`${URL}/${lt!.id}`).set('Authorization', auth).send({ nombre: lt!.nombre, orden: 5 }).expect(200);

      const creado = await request(app).post(URL).set('Authorization', auth).send({ nombre: `SOAT ${sello()}` }).expect(201);
      const nuevo = `SOAT vigente ${sello()}`;
      const r = await request(app).patch(`${URL}/${creado.body.id}`).set('Authorization', auth).send({ nombre: nuevo }).expect(200);
      expect(r.body).toMatchObject({ nombre: nuevo, clave: creado.body.clave }); // la clave no cambia
      expect((await request(app).patch(`${URL}/${ID}`).set('Authorization', auth).send({ orden: 1 })).status).toBe(404);
    });
  });

  it('invariante: no se quita la última entrada por defecto (409); con otra por defecto, sí; una inactiva no se marca (409)', async () => {
    await conMundo(async (m) => {
      const auth = await conFuncion();
      const [lt] = await m.tx`SELECT id FROM flito_logistica_documentos_catalogo WHERE clave = 'licencia_transito'`;
      const [pl] = await m.tx`SELECT id FROM flito_logistica_documentos_catalogo WHERE clave = 'placa'`;
      await m.tx`UPDATE flito_logistica_documentos_catalogo SET por_defecto = false WHERE clave NOT IN ('licencia_transito')`;

      const ultima = await request(app).patch(`${URL}/${lt!.id}`).set('Authorization', auth).send({ porDefecto: false });
      expect(ultima.status).toBe(409);
      expect(ultima.body).toMatchObject({ codigo: 'ULTIMO_POR_DEFECTO', error: 'Debe quedar al menos un documento que se recoja por defecto.' });
      const desactivar = await request(app).patch(`${URL}/${lt!.id}/estado`).set('Authorization', auth).send({ activo: false });
      expect(desactivar.status).toBe(409);
      expect(desactivar.body.codigo).toBe('ULTIMO_POR_DEFECTO');
      // El 409 deshace todo: la LT sigue activa y por defecto.
      expect((await m.tx`SELECT activo, por_defecto FROM flito_logistica_documentos_catalogo WHERE id = ${lt!.id}`)[0]).toEqual({ activo: true, por_defecto: true });

      await request(app).patch(`${URL}/${pl!.id}`).set('Authorization', auth).send({ porDefecto: true }).expect(200);
      const quitada = await request(app).patch(`${URL}/${lt!.id}`).set('Authorization', auth).send({ porDefecto: false }).expect(200);
      expect(quitada.body).toMatchObject({ porDefecto: false, activo: true });

      const creado = await request(app).post(URL).set('Authorization', auth).send({ nombre: `Inactivo ${sello()}` }).expect(201);
      await request(app).patch(`${URL}/${creado.body.id}/estado`).set('Authorization', auth).send({ activo: false }).expect(200);
      const marcar = await request(app).patch(`${URL}/${creado.body.id}`).set('Authorization', auth).send({ porDefecto: true });
      expect(marcar.status).toBe(409);
      expect(marcar.body.codigo).toBe('DOCUMENTO_RECOGIDA_INACTIVO');
    });
  });

  it('desactivar una por defecto le quita la marca, no toca lo que está en curso y devuelve `documentosAbiertos`; activar no la vuelve a marcar', async () => {
    await conMundo(async (m) => {
      const auth = await conFuncion();
      const [pl] = await m.tx`SELECT id FROM flito_logistica_documentos_catalogo WHERE clave = 'placa'`;
      await m.tx`UPDATE flito_logistica_documentos_catalogo SET por_defecto = true WHERE clave = 'placa'`;
      const [{ antes }] = await m.tx`SELECT count(*)::int AS antes FROM flito_logistica_documentos
        WHERE tipo = 'placa' AND estado NOT IN ('entregado', 'devuelto')` as unknown as [{ antes: number }];
      const t1 = await tramite(m);
      const t2 = await tramite(m);
      const t3 = await tramite(m);
      const enCurso = await documento(m, t1, { tipo: 'placa', estado: 'generado' });
      await documento(m, t2, { tipo: 'placa', estado: 'recogido' });
      await documento(m, t3, { tipo: 'placa', estado: 'entregado' });

      const r = await request(app).patch(`${URL}/${pl!.id}/estado`).set('Authorization', auth).send({ activo: false }).expect(200);
      expect(r.body.documento).toMatchObject({ clave: 'placa', activo: false, porDefecto: false });
      expect(r.body.documentosAbiertos).toBe(antes + 2);
      expect(auditMock.mock.calls.at(-1)![1]).toMatchObject({ action: 'update', resourceId: pl!.id });
      // Lo que está en curso sigue igual.
      expect((await m.tx`SELECT estado FROM flito_logistica_documentos WHERE id = ${enCurso}`)[0]!.estado).toBe('generado');

      const activar = await request(app).patch(`${URL}/${pl!.id}/estado`).set('Authorization', auth).send({ activo: true }).expect(200);
      expect(activar.body.documento).toMatchObject({ activo: true, porDefecto: false });
    });
  });
});
